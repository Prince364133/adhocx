import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import * as crypto from 'crypto';

import {
  InitiatePaymentDto,
  PaymentResponseDto,
  PaymentStatus,
  UserWalletSummaryDto,
  WalletTopUpOrderDto,
  WalletTopUpOrderResponseDto,
  WalletTopUpVerifyDto,
} from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { runSafeTelemetry } from '../../common/utils/telemetry-safe.util';
import {
  checkRazorpayGatewayHealth,
  createRazorpayOrder,
  RazorpayGatewayHealthReport,
  resolveRazorpayConfig,
  verifyRazorpayPaymentSignature,
} from '../../common/utils/razorpay.util';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  // In-memory cache for tamper-proof order verification (orderId -> order metadata)
  private readonly topUpOrders = new Map<
    string,
    { vendorUserId: string; amount: number; finalPayableAmount: number; couponCode?: string; createdAt: number }
  >();

  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {
    // Periodically clean up stale pending orders older than 2 hours
    setInterval(() => {
      const now = Date.now();
      for (const [orderId, data] of this.topUpOrders.entries()) {
        if (now - data.createdAt > 2 * 60 * 60 * 1000) {
          this.topUpOrders.delete(orderId);
        }
      }
    }, 15 * 60 * 1000).unref(); // housekeeping must not keep the process alive at shutdown
  }

  /**
   * Initiate a vendor payment for a requirement.
   */
  async initiatePayment(vendorUserId: string, dto: InitiatePaymentDto): Promise<PaymentResponseDto> {
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    if (!vendor) {
      throw new ForbiddenException('Vendor not found');
    }

    const requirement = await this.db.requirement.findUnique({
      where: { id: dto.requirementId },
    });

    if (!requirement) {
      throw new NotFoundException('Requirement not found');
    }

    if (requirement.vendorId !== vendor.id) {
      throw new ForbiddenException('Not authorized to pay for this requirement');
    }

    const transactionRef = `pay_ref_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    const payment = await this.db.payment.create({
      data: {
        requirementId: requirement.id,
        vendorId: vendor.id,
        amount: dto.amount,
        paymentMethod: dto.paymentMethod || 'ONLINE_UPI',
        transactionRef,
        status: PaymentStatus.PENDING,
      },
    });

    this.notifications.emitEvent(`vendor:${vendor.id}`, 'PAYMENT_INITIATED', {
      paymentId: payment.id,
      amount: Number(payment.amount),
      transactionRef,
    });

    await this.audit.log({
      userId: vendorUserId,
      action: 'PAYMENT_INITIATED',
      entityType: 'PAYMENT',
      entityId: payment.id,
      metadata: { amount: dto.amount, requirementId: requirement.id },
    });

    this.logger.log(`Payment ${payment.id} initiated for requirement ${requirement.id} by vendor ${vendor.id}`);
    return this.mapToDto(payment);
  }

  /**
   * Handle webhook from external payment provider (e.g. Razorpay, Stripe, or test mock).
   */
  async handleWebhook(
    _provider: string,
    payload: any,
    webhookSecret?: string,
    rawBody?: Buffer | string,
  ): Promise<{ success: boolean; message: string }> {
    // Every webhook must be authenticated: it can credit wallets and capture payments.
    // Accepted: `x-razorpay-signature` = HMAC-SHA256(rawBody, secret), or `x-webhook-secret` = the secret itself.
    const expectedSecret = resolveRazorpayConfig().webhookSecret;
    if (!expectedSecret) {
      this.logger.error('Payment webhook rejected: RAZORPAY_WEBHOOK_SECRET / PAYMENT_WEBHOOK_SECRET is not configured');
      throw new ForbiddenException('Payment webhook verification is not configured on the server');
    }
    if (!webhookSecret) {
      throw new ForbiddenException('Missing webhook signature');
    }
    const signatureInput =
      rawBody !== undefined && rawBody !== null
        ? rawBody
        : typeof payload === 'string'
          ? payload
          : JSON.stringify(payload);
    const computedHmac = crypto.createHmac('sha256', expectedSecret).update(signatureInput).digest('hex');
    if (!constantTimeEquals(webhookSecret, computedHmac) && !constantTimeEquals(webhookSecret, expectedSecret)) {
      throw new ForbiddenException('Invalid webhook signature');
    }

    const event = payload?.event || payload?.status || 'UNKNOWN';
    const providerEventId =
      payload?.id || payload?.event_id || payload?.payload?.payment?.entity?.id || undefined;
    let webhookRecordId: string | null = null;
    await runSafeTelemetry(this.logger, `PaymentWebhookEvent(${event})`, async () => {
      const saved = await (this.db as any).paymentWebhookEvent?.upsert({
        where: providerEventId ? { eventId: String(providerEventId) } : { id: '00000000-0000-0000-0000-000000000000' },
        update: {
          status: 'RECEIVED',
          payload: payload ?? {},
          retryCount: { increment: 1 },
        },
        create: {
          provider: String(_provider || 'RAZORPAY').toUpperCase().slice(0, 32),
          ...(providerEventId ? { eventId: String(providerEventId).slice(0, 120) } : {}),
          eventType: String(event).slice(0, 80),
          payload: payload ?? {},
          status: 'RECEIVED',
        },
      }).catch(() =>
        (this.db as any).paymentWebhookEvent?.create({
          data: {
            provider: String(_provider || 'RAZORPAY').toUpperCase().slice(0, 32),
            eventType: String(event).slice(0, 80),
            payload: payload ?? {},
            status: 'RECEIVED',
          },
        }),
      );
      webhookRecordId = saved?.id ?? null;
    });
    const markWebhookOutcome = async (status: 'PROCESSED' | 'FAILED', errorMessage?: string) => {
      if (!webhookRecordId) return;
      await runSafeTelemetry(this.logger, `PaymentWebhookOutcome(${status})`, () =>
        (this.db as any).paymentWebhookEvent?.update({
          where: { id: webhookRecordId },
          data: {
            status,
            processedAt: new Date(),
            ...(errorMessage ? { errorMessage: errorMessage.slice(0, 500) } : {}),
          },
        }),
      );
    };
    const isSuccess =
      event === 'payment.captured' ||
      event === 'payment.success' ||
      event === 'order.paid' ||
      payload?.status === 'PAID' ||
      payload?.status === 'CAPTURED';

    // 1. Handle Razorpay Top-up Webhook Event
    const paymentEntity = payload?.payload?.payment?.entity || payload?.payment || payload;
    const notes = paymentEntity?.notes || {};
    let vendorUserId = notes.vendorUserId || notes.userId;

    if (!vendorUserId && notes.vendorId) {
      const v = await this.db.vendor.findUnique({ where: { id: notes.vendorId }, select: { userId: true } });
      if (v) vendorUserId = v.userId;
    }

    if (vendorUserId && isSuccess) {
      const amountPaise = paymentEntity.amount || (paymentEntity.finalPayableAmount ? paymentEntity.finalPayableAmount * 100 : 0);
      const topUpAmount = notes.originalAmount ? Number(notes.originalAmount) : (amountPaise > 0 ? amountPaise / 100 : 0);
      const refId = paymentEntity.id || paymentEntity.order_id || payload.paymentId || `topup_wh_${Date.now()}`;

      if (topUpAmount > 0) {
        // The webhook itself was authenticated above, so the client-side checkout signature is not needed.
        await this.verifyWalletTopUp(
          vendorUserId,
          {
            razorpayOrderId: paymentEntity.order_id || refId,
            razorpayPaymentId: paymentEntity.id || refId,
            razorpaySignature: 'verified-by-webhook',
            amount: topUpAmount,
            couponCode: notes.couponCode,
          },
          { verifiedByWebhook: true },
        );

        this.logger.log(`Razorpay webhook auto-credited wallet for vendor user ${vendorUserId}: ₹${topUpAmount}`);
        await markWebhookOutcome('PROCESSED');
        return { success: true, message: `Wallet top-up of ₹${topUpAmount} credited successfully via webhook` };
      }
    }

    // 2. Handle Direct Payment ID Update
    if (payload.paymentId) {
      const payment = await this.db.payment.findUnique({
        where: { id: payload.paymentId },
        include: { requirement: true },
      });

      if (!payment) {
        throw new NotFoundException(`Payment ${payload.paymentId} not found`);
      }

      const newStatus = isSuccess ? PaymentStatus.CAPTURED : PaymentStatus.FAILED;

      const updated = await this.db.payment.update({
        where: { id: payment.id },
        data: {
          status: newStatus,
          transactionRef: payload.transactionRef || payment.transactionRef,
        },
      });

      // Notify vendor
      this.notifications.emitEvent(`vendor:${payment.vendorId}`, isSuccess ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED', {
        paymentId: payment.id,
        requirementId: payment.requirementId,
        amount: Number(payment.amount),
        status: newStatus,
      });

      await this.audit.log({
        userId: payment.vendorId,
        action: isSuccess ? 'PAYMENT_CAPTURED' : 'PAYMENT_FAILED',
        entityType: 'PAYMENT',
        entityId: payment.id,
        metadata: { transactionRef: payload.transactionRef, status: newStatus },
      });

      this.logger.log(`Webhook processed for payment ${payment.id}: ${newStatus}`);
      await markWebhookOutcome(isSuccess ? 'PROCESSED' : 'FAILED', isSuccess ? undefined : `Payment status ${newStatus}`);
      return { success: true, message: `Payment status updated to ${updated.status}` };
    }

    await markWebhookOutcome('PROCESSED');
    return { success: true, message: 'Webhook received and acknowledged' };
  }

  /**
   * Get payment by ID.
   */
  async getPayment(id: string, vendorUserId: string): Promise<PaymentResponseDto> {
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    const payment = await this.db.payment.findUnique({ where: { id } });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    if (vendor && payment.vendorId !== vendor.id) {
      throw new ForbiddenException('Not authorized to access this payment');
    }

    return this.mapToDto(payment);
  }

  /**
   * Get payments for a vendor.
   */
  async getPaymentsByVendor(vendorUserId: string): Promise<PaymentResponseDto[]> {
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    if (!vendor) {
      return [];
    }

    const payments = await this.db.payment.findMany({
      where: { vendorId: vendor.id },
      orderBy: { createdAt: 'desc' },
    });

    return payments.map((p) => this.mapToDto(p));
  }

  /**
   * Resolves a Vendor wallet row for a real vendor/partner user without ever creating
   * a synthetic dummy Vendor record for an ADMIN caller.
   */
  private async findOrProvisionVendorForUser(vendorUserId: string) {
    const existing = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    if (existing) return existing;

    const user = await this.db.user.findUnique({ where: { id: vendorUserId } });
    if (user?.role === 'ADMIN') {
      throw new BadRequestException(
        'Admin accounts manage vendor balances via /admin/vendors/:id/wallet-adjustment rather than personal checkout.',
      );
    }
    return this.db.vendor.create({
      data: {
        userId: vendorUserId,
        fullName: user?.fullName || 'User',
        organizationName: user?.fullName || 'Corporate Partner',
        phone: user?.phone || '',
        verificationStatus: 'VERIFIED',
        escrowBalance: 0,
      },
    });
  }

  /**
   * Get vendor wallet summary.
   */
  async getVendorWalletSummary(vendorUserId: string): Promise<UserWalletSummaryDto> {
    const vendor = await this.findOrProvisionVendorForUser(vendorUserId);

    const entries = await this.db.ledgerEntry.findMany({
      where: { accountId: vendor.id, accountType: 'VENDOR' },
    });

    let totalSpent = 0;
    for (const e of entries) {
      // TRIP_CANCELLATION_FINE is an informational debit: the spend was already counted
      // in the original booking debit, so it must not be double-counted here.
      if (
        e.entryType === 'DEBIT' &&
        e.referenceType !== 'WALLET_TOPUP_CANCELLED' &&
        e.referenceType !== 'WALLET_TOPUP_FAILED' &&
        e.referenceType !== 'TRIP_CANCELLATION_FINE'
      ) {
        totalSpent += Number(e.amount);
      }
    }

    return {
      walletBalance: Number(vendor.escrowBalance),
      escrowBalance: Number(vendor.escrowBalance),
      balance: Number(vendor.escrowBalance),
      escrowHeld: Number(vendor.escrowBalance),
      totalSpent,
      currency: 'INR',
    } as any;
  }

  /**
   * Create Razorpay Order for Wallet Top-Up.
   */
  async createWalletTopUpOrder(vendorUserId: string, dto: WalletTopUpOrderDto): Promise<WalletTopUpOrderResponseDto> {
    let discountAmount = 0;
    let finalPayableAmount = dto.amount;
    let couponToRedeem: any = null;

    if (dto.couponCode) {
      const code = dto.couponCode.trim().toUpperCase();
      const coupon = await this.db.coupon.findUnique({ where: { code } });
      const now = new Date();
      if (coupon && coupon.isActive && now >= coupon.validFrom && now <= coupon.validUntil) {
        if (coupon.applicableTo === 'ALL' || coupon.applicableTo === 'WALLET_TOPUP') {
          if (dto.amount >= Number(coupon.minOrderAmount)) {
            couponToRedeem = coupon;
            if (coupon.discountType === 'PERCENTAGE') {
              discountAmount = (dto.amount * Number(coupon.discountValue)) / 100;
              if (coupon.maxDiscountAmount) {
                discountAmount = Math.min(discountAmount, Number(coupon.maxDiscountAmount));
              }
            } else {
              discountAmount = Number(coupon.discountValue);
            }
            discountAmount = Math.min(discountAmount, dto.amount);
            finalPayableAmount = Math.max(0, dto.amount - discountAmount);
          }
        }
      }
    }

    const razorpayCfg = resolveRazorpayConfig();

    // Handle 100% discount / free top-up bypass (Razorpay rejects 0-amount orders)
    if (finalPayableAmount <= 0) {
      const vendor = await this.findOrProvisionVendorForUser(vendorUserId);

      const freeOrderId = `order_free_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const cleanDescription = `Wallet Top-up${couponToRedeem ? ` [Promo: ${couponToRedeem.code}]` : ''}`;

      await this.db.$transaction(async (tx) => {
        const v = await tx.vendor.update({
          where: { id: vendor.id },
          data: {
            escrowBalance: { increment: dto.amount },
          },
        });

        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: vendor.id,
            entryType: 'CREDIT',
            amount: dto.amount,
            balanceAfter: v.escrowBalance,
            referenceType: 'WALLET_TOPUP',
            referenceId: freeOrderId,
            description: cleanDescription,
          },
        });

        if (couponToRedeem) {
          await tx.couponRedemption.create({
            data: {
              couponId: couponToRedeem.id,
              userId: vendorUserId,
              referenceType: 'WALLET_TOPUP',
              referenceId: freeOrderId,
              orderAmount: dto.amount,
              discountAmount: discountAmount,
              finalAmount: 0,
            },
          });

          await tx.coupon.update({
            where: { id: couponToRedeem.id },
            data: { usedCount: { increment: 1 } },
          });
        }
      }, { timeout: 30000, maxWait: 10000 });

      this.logger.log(`Promotional 100% wallet top-up fulfilled for vendor ${vendor.id}: ₹${dto.amount} credited (coupon: ${couponToRedeem?.code})`);

      return {
        orderId: freeOrderId,
        amount: dto.amount,
        currency: 'INR',
        keyId: razorpayCfg.keyId || 'rzp_free_topup',
        discountAmount,
        finalPayableAmount: 0,
        isFullyDiscounted: true,
      };
    }

    // Razorpay requires a minimum amount of 100 paise (₹1.00) for INR
    if (finalPayableAmount > 0 && finalPayableAmount < 1) {
      finalPayableAmount = 1;
      discountAmount = Math.max(0, dto.amount - finalPayableAmount);
    }

    const { orderId, keyId } = await createRazorpayOrder(
      {
        amountInr: finalPayableAmount,
        receipt: `rcpt_topup_${Date.now()}`,
        notes: {
          vendorUserId,
          originalAmount: dto.amount,
          couponCode: dto.couponCode || '',
        },
        contextLabel: 'wallet top-up order',
      },
      this.logger,
    );

    // Cache order details for tamper-proof validation upon verification
    this.topUpOrders.set(orderId, {
      vendorUserId,
      amount: dto.amount,
      finalPayableAmount,
      couponCode: dto.couponCode,
      createdAt: Date.now(),
    });

    return {
      orderId,
      amount: dto.amount,
      currency: 'INR',
      keyId,
      discountAmount,
      finalPayableAmount,
    };
  }

  /**
   * Verify Razorpay Payment Signature and Credit Wallet.
   */
  /**
   * Credits a wallet top-up after checking Razorpay's checkout signature.
   * `verifiedByWebhook` is internal only (never reachable from a request body): set by handleWebhook
   * after it authenticated the webhook itself.
   */
  async verifyWalletTopUp(
    vendorUserId: string,
    dto: WalletTopUpVerifyDto,
    opts: { verifiedByWebhook?: boolean } = {},
  ): Promise<{ success: boolean; newBalance: number }> {
    const vendor = await this.findOrProvisionVendorForUser(vendorUserId);

    const anyDto = dto as any;
    const paymentId = anyDto.razorpayPaymentId || anyDto.razorpay_payment_id || anyDto.paymentId;
    const orderId = anyDto.razorpayOrderId || anyDto.razorpay_order_id || anyDto.orderId;
    const signature = anyDto.razorpaySignature || anyDto.razorpay_signature || anyDto.signature;

    if (orderId && orderId.startsWith('order_free_')) {
      return { success: true, newBalance: Number(vendor.escrowBalance) };
    }

    if (!paymentId || !orderId || !signature) {
      throw new BadRequestException('Razorpay Payment ID, Order ID, and cryptographic Signature are strictly required for top-up verification');
    }

    const refId = paymentId || orderId;

    // Tamper-proof amount verification against registered server order (or Razorpay REST fallback after restarts)
    const cachedOrder = this.topUpOrders.get(orderId);
    const razorpayCfg = resolveRazorpayConfig();
    if (cachedOrder) {
      if (cachedOrder.vendorUserId !== vendorUserId) {
        throw new ForbiddenException('Order was generated for a different vendor account');
      }
      if (Math.abs(cachedOrder.amount - dto.amount) > 0.01) {
        this.logger.error(`Tamper alert: Client amount ₹${dto.amount} does not match server order amount ₹${cachedOrder.amount}`);
        throw new BadRequestException('Amount tampering detected: submitted amount does not match registered order amount');
      }
    } else if (!opts.verifiedByWebhook && razorpayCfg.isConfigured) {
      try {
        const authHeader = `Basic ${Buffer.from(`${razorpayCfg.keyId}:${razorpayCfg.keySecret}`).toString('base64')}`;
        const rzpRes = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, {
          method: 'GET',
          headers: { Authorization: authHeader, Accept: 'application/json' },
        });
        if (rzpRes.ok) {
          const rzpOrder: any = await rzpRes.json().catch(() => null);
          const expectedPaise = Number(rzpOrder?.amount || 0);
          const originalInr = Number(rzpOrder?.notes?.originalAmount || 0);
          if (originalInr > 0 && Math.abs(originalInr - dto.amount) > 0.01) {
            throw new BadRequestException('Amount tampering detected: submitted amount does not match Razorpay order amount');
          } else if (originalInr === 0 && expectedPaise > 0 && dto.amount - expectedPaise / 100 > 0.01) {
            throw new BadRequestException('Amount tampering detected: submitted amount exceeds Razorpay order amount');
          }
        }
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        this.logger.warn(`Razorpay order verification fallback skipped for ${orderId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Razorpay cryptographic HMAC SHA-256 constant-time signature verification
    const secret = razorpayCfg.keySecret;
    if (opts.verifiedByWebhook) {
      // Authenticated by handleWebhook.
    } else if (secret) {
      const isValid = verifyRazorpayPaymentSignature(orderId, paymentId, signature, secret);
      if (!isValid) {
        this.logger.error(`Razorpay signature mismatch for order ${orderId} and payment ${paymentId}`);
        throw new BadRequestException('Invalid Razorpay payment signature verification');
      }
    } else {
      throw new BadRequestException('RAZORPAY_KEY_SECRET is not configured on the server. Cannot verify payment.');
    }

    // Check if coupon is attached
    let couponToRedeem: any = null;
    let discountAmount = 0;
    const couponCodeToUse = dto.couponCode || cachedOrder?.couponCode;
    if (couponCodeToUse) {
      const code = couponCodeToUse.trim().toUpperCase();
      const coupon = await this.db.coupon.findUnique({ where: { code } });
      const now = new Date();
      if (coupon && coupon.isActive && now >= coupon.validFrom && now <= coupon.validUntil) {
        if (coupon.applicableTo === 'ALL' || coupon.applicableTo === 'WALLET_TOPUP') {
          if (dto.amount >= Number(coupon.minOrderAmount)) {
            couponToRedeem = coupon;
            if (coupon.discountType === 'PERCENTAGE') {
              discountAmount = (dto.amount * Number(coupon.discountValue)) / 100;
              if (coupon.maxDiscountAmount) {
                discountAmount = Math.min(discountAmount, Number(coupon.maxDiscountAmount));
              }
            } else {
              discountAmount = Number(coupon.discountValue);
            }
            discountAmount = Math.min(discountAmount, dto.amount);
          }
        }
      }
    }

    const cleanDescription = `Wallet Top-up${couponToRedeem ? ` [Promo: ${couponToRedeem.code}]` : ''}`;

    const txResult = await this.db.$transaction(async (tx) => {
      // Atomic in-transaction idempotency guard against concurrent verify + webhook double-credit
      const existingLedgerEntry = await tx.ledgerEntry.findFirst({
        where: {
          accountId: vendor.id,
          referenceType: 'WALLET_TOPUP',
          referenceId: refId,
        },
      });
      if (existingLedgerEntry) {
        const freshVendor = await tx.vendor.findUnique({ where: { id: vendor.id } });
        return { alreadyCredited: true, vendor: freshVendor || vendor };
      }

      const v = await tx.vendor.update({
        where: { id: vendor.id },
        data: {
          escrowBalance: { increment: dto.amount },
        },
      });

      await tx.ledgerEntry.create({
        data: {
          accountType: 'VENDOR',
          accountId: vendor.id,
          entryType: 'CREDIT',
          amount: dto.amount,
          balanceAfter: v.escrowBalance,
          referenceType: 'WALLET_TOPUP',
          referenceId: refId,
          description: cleanDescription,
        },
      });

      if (couponToRedeem) {
        await tx.couponRedemption.create({
          data: {
            couponId: couponToRedeem.id,
            userId: vendorUserId,
            referenceType: 'WALLET_TOPUP',
            referenceId: refId,
            orderAmount: dto.amount,
            discountAmount: discountAmount,
            finalAmount: dto.amount - discountAmount,
          },
        });

        await tx.coupon.update({
          where: { id: couponToRedeem.id },
          data: { usedCount: { increment: 1 } },
        });
      }

      return { alreadyCredited: false, vendor: v };
    }, { timeout: 30000, maxWait: 10000 });

    const updated = txResult.vendor;
    if (txResult.alreadyCredited) {
      this.logger.log(`Idempotency: Wallet top-up ${refId} already credited for vendor ${vendor.id}`);
      return { success: true, newBalance: Number(updated.escrowBalance) };
    }

    // Remove from pending cache once verified
    this.topUpOrders.delete(orderId);

    this.notifications.emitEvent(`vendor:${vendor.id}`, 'WALLET_TOPPED_UP', {
      amount: dto.amount,
      newBalance: Number(updated.escrowBalance),
      referenceId: refId,
    });

    await this.audit.log({
      userId: vendorUserId,
      action: 'WALLET_TOPPED_UP',
      entityType: 'VENDOR_WALLET',
      entityId: vendor.id,
      metadata: {
        amount: dto.amount,
        referenceId: refId,
        couponCode: couponToRedeem?.code,
        discountAmount,
      },
    });

    return {
      success: true,
      newBalance: Number(updated.escrowBalance),
    };
  }

  /**
   * Record top-up status (e.g. Cancelled by user, or Gateway failure).
   */
  async recordTopUpStatus(
    vendorUserId: string,
    dto: { orderId?: string; amount?: number; status: string; reason?: string },
  ): Promise<{ success: boolean; message: string }> {
    const vendor = await this.findOrProvisionVendorForUser(vendorUserId);

    const rawReason = (dto.reason || '').trim();
    const cleanReason =
      !rawReason || rawReason.toLowerCase() === 'undefined' || rawReason.toLowerCase() === 'null'
        ? (dto.status === 'CANCELLED' ? 'Cancelled by user' : 'Payment failed at gateway')
        : rawReason;
    const isCancelled =
      dto.status === 'CANCELLED' ||
      cleanReason.toLowerCase().includes('cancel') ||
      cleanReason.toLowerCase() === 'undefined';
    const statusDesc = isCancelled ? 'Wallet Top-up (Cancelled by user)' : 'Wallet Top-up (Failed)';
    const refType = isCancelled ? 'WALLET_TOPUP_CANCELLED' : 'WALLET_TOPUP_FAILED';
    const amountVal = dto.amount || (dto.orderId && this.topUpOrders.get(dto.orderId)?.amount) || 0;

    await this.db.ledgerEntry.create({
      data: {
        accountType: 'VENDOR',
        accountId: vendor.id,
        entryType: 'DEBIT',
        amount: amountVal,
        balanceAfter: vendor.escrowBalance,
        referenceType: refType,
        referenceId: dto.orderId || `topup_status_${Date.now()}`,
        description: statusDesc,
      },
    });

    await this.audit.log({
      userId: vendorUserId,
      action: isCancelled ? 'WALLET_TOPUP_CANCELLED' : 'WALLET_TOPUP_FAILED',
      entityType: 'VENDOR_WALLET',
      entityId: vendor.id,
      metadata: {
        orderId: dto.orderId,
        amount: amountVal,
        reason: cleanReason,
      },
    });

    this.logger.log(`Recorded wallet top-up ${isCancelled ? 'CANCELLED' : 'FAILED'} for vendor ${vendor.id} (order: ${dto.orderId})`);
    return { success: true, message: `Recorded ${isCancelled ? 'CANCELLED' : 'FAILED'} status successfully` };
  }

  /**
   * Get ledger transactions for vendor wallet with clean formatting and full status auditability.
   */
  async getVendorWalletTransactions(vendorUserId: string) {
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    if (!vendor) return [];

    const entries = await this.db.ledgerEntry.findMany({
      where: {
        accountId: vendor.id,
        accountType: 'VENDOR',
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return entries.map((e) => {
      // Clean up legacy text strings (remove vendor branding like "via Razorpay" or raw token strings)
      let cleanDesc = e.description
        .replace(/via Razorpay\s*/gi, '')
        .replace(/\(order_[^)]+\)/g, '')
        .replace(/\(pay_[^)]+\)/g, '')
        .replace(/\(undefined\)/gi, '(Cancelled by user)')
        .replace(/undefined/gi, 'Cancelled')
        .replace(/\s+/g, ' ')
        .trim();

      if (e.referenceType === 'WALLET_TOPUP' && (cleanDesc.toLowerCase() === 'wallet top-up' || cleanDesc.startsWith('Wallet top-up'))) {
        cleanDesc = cleanDesc.replace(/Wallet top-up/i, 'Wallet Top-up');
      }

      // Only wallet top-up lifecycle entries can be CANCELLED/FAILED; trip cancellation
      // charges and refunds are completed ledger movements, not failed/cancelled payments.
      const isTopUpEntry = typeof e.referenceType === 'string' && e.referenceType.startsWith('WALLET_TOPUP');
      let status = 'COMPLETED';
      if (isTopUpEntry && (e.referenceType === 'WALLET_TOPUP_CANCELLED' || cleanDesc.toLowerCase().includes('cancel'))) {
        status = 'CANCELLED';
      } else if (isTopUpEntry && (e.referenceType === 'WALLET_TOPUP_FAILED' || cleanDesc.toLowerCase().includes('fail'))) {
        status = 'FAILED';
      }

      return {
        id: e.id,
        accountType: e.accountType,
        amount: Number(e.amount),
        entryType: e.entryType,
        type: e.entryType,
        status,
        balanceAfter: Number(e.balanceAfter),
        referenceType: e.referenceType,
        referenceId: e.referenceId,
        description: cleanDesc,
        createdAt: e.createdAt.toISOString(),
      };
    });
  }

  async getVendorCancellationLedger(vendorUserId: string) {
    const vendor = await this.db.vendor.findUnique({
      where: { userId: vendorUserId },
      select: { id: true },
    });
    if (!vendor) return [];

    const entries = await this.db.ledgerEntry.findMany({
      where: {
        accountId: vendor.id,
        accountType: 'VENDOR',
        referenceType: {
          in: [
            'TRIP_CANCELLATION_FINE',
            'TRIP_POST_OTP_CANCEL_REFUND',
            'TRIP_PRE_OTP_CANCEL_REFUND',
          ],
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return entries.map((entry) => ({
      id: entry.id,
      tripId: entry.referenceId,
      entryType: entry.entryType,
      amount: Number(entry.amount),
      description: entry.description,
      status: 'COMPLETED',
      createdAt: entry.createdAt.toISOString(),
    }));
  }

  /**
   * Get all payments across the platform for administrative audit.
   */
  async getAllAdminPayments(query?: { status?: string; search?: string; limit?: number; page?: number }) {
    const where: any = {};

    if (query?.status && query.status !== 'ALL') {
      where.status = query.status as PaymentStatus;
    }

    if (query?.search && query.search.trim().length > 0) {
      const q = query.search.trim();
      where.OR = [
        { id: { contains: q, mode: 'insensitive' } },
        { transactionRef: { contains: q, mode: 'insensitive' } },
        { requirementId: { contains: q, mode: 'insensitive' } },
        { vendor: { organizationName: { contains: q, mode: 'insensitive' } } },
        { vendor: { fullName: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const payments = await this.db.payment.findMany({
      where,
      include: {
        vendor: true,
        requirement: true,
      },
      orderBy: { createdAt: 'desc' },
      take: query?.limit ? Number(query.limit) : 50,
      skip: query?.page && query?.limit ? (Number(query.page) - 1) * Number(query.limit) : 0,
    });

    return payments.map((p) => {
      const amount = Number(p.amount);
      const gatewayFee = p.paymentMethod?.includes('CARD') ? Math.round(amount * 0.02 * 100) / 100 : 0;
      const netSettlement = amount - gatewayFee;

      return {
        id: p.id,
        vendorId: p.vendorId,
        vendorName: p.vendor?.organizationName || p.vendor?.fullName || 'Enterprise Client',
        requirementId: p.requirementId,
        amount,
        status: p.status,
        paymentMethod: p.paymentMethod || 'CORPORATE_NETBANKING',
        transactionRef: p.transactionRef || `TXN_${p.id.slice(0, 8).toUpperCase()}`,
        gatewayFee,
        netSettlement,
        createdAt: p.createdAt.toISOString(),
      };
    });
  }

  /**
   * Read-only diagnostic check for Razorpay credentials & EC2 outbound connectivity.
   */
  async getGatewayHealth(): Promise<RazorpayGatewayHealthReport> {
    return checkRazorpayGatewayHealth(this.logger);
  }

  /**
   * Get aggregate payment metrics for admin overview.
   */
  async getAdminPaymentMetrics() {
    const [all, settledPayouts] = await Promise.all([
      this.db.payment.findMany(),
      this.db.settlement.findMany({
        where: { status: 'SETTLED' },
        select: { amount: true },
      }),
    ]);

    let captured = 0;
    let escrow = 0;
    let refunded = 0;

    for (const p of all) {
      const amt = Number(p.amount);
      if (p.status === 'CAPTURED') {
        captured += amt;
      } else if (p.status === 'AUTHORIZED' || p.status === 'PENDING') {
        escrow += amt;
      } else if (p.status === 'REFUNDED') {
        refunded += amt;
      }
    }
    const settledVolume = settledPayouts.reduce((total, payout) => total + Number(payout.amount), 0);

    return {
      totalVolume: captured + escrow,
      captured,
      escrow,
      refunded,
      totalEscrowVolume: captured + escrow,
      activeEscrowHolds: escrow,
      settledVolume,
      pendingTransactions: all.filter((p) => p.status === 'AUTHORIZED' || p.status === 'PENDING').length,
    };
  }

  private mapToDto(p: any): PaymentResponseDto {
    return {
      id: p.id,
      requirementId: p.requirementId,
      vendorId: p.vendorId,
      amount: Number(p.amount),
      status: p.status as PaymentStatus,
      paymentMethod: p.paymentMethod || undefined,
      transactionRef: p.transactionRef || undefined,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }
}

/** Constant-time string comparison (false for different lengths). */
function constantTimeEquals(a: string, b: string): boolean {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
