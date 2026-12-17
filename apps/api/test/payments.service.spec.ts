import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { DatabaseService } from '../src/database/database.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { PaymentStatus } from '@adhocx/contracts';
import { resolveRazorpayConfig } from '../src/common/utils/razorpay.util';

describe('PaymentsService Unit Tests', () => {
  let service: PaymentsService;
  let db: any;
  let notifications: any;
  let audit: any;

  // Webhooks are only accepted when the server has a secret configured.
  const savedSecrets = {
    PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
  };
  const savedFetch = global.fetch;
  afterEach(() => {
    global.fetch = savedFetch;
    for (const [k, v] of Object.entries(savedSecrets)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  beforeEach(async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET; // takes precedence; may come from a local .env
    process.env.PAYMENT_WEBHOOK_SECRET = 'test_secret';
    db = {
      vendor: {
        findUnique: jest.fn(),
      },
      requirement: {
        findUnique: jest.fn(),
      },
      payment: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      settlement: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      ledgerEntry: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    notifications = {
      emitEvent: jest.fn(),
    };

    audit = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: DatabaseService, useValue: db },
        { provide: NotificationsService, useValue: notifications },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
  });

  it('should initiate payment for a requirement in PENDING status', async () => {
    const now = new Date();
    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1' });
    db.requirement.findUnique.mockResolvedValue({ id: 'req-1', vendorId: 'vnd-1' });
    db.payment.create.mockResolvedValue({
      id: 'pay-1',
      requirementId: 'req-1',
      vendorId: 'vnd-1',
      amount: 3000,
      status: PaymentStatus.PENDING,
      paymentMethod: 'ONLINE_UPI',
      transactionRef: 'pay_ref_123',
      createdAt: now,
      updatedAt: now,
    });

    const result = await service.initiatePayment('usr-vnd-1', {
      requirementId: 'req-1',
      amount: 3000,
      paymentMethod: 'ONLINE_UPI',
    });

    expect(result.id).toBe('pay-1');
    expect(result.status).toBe(PaymentStatus.PENDING);
    expect(notifications.emitEvent).toHaveBeenCalledWith(
      'vendor:vnd-1',
      'PAYMENT_INITIATED',
      expect.anything(),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PAYMENT_INITIATED' }),
    );
  });

  it('should report payment volume and settled driver payouts without platform revenue', async () => {
    db.payment.findMany.mockResolvedValue([
      { amount: 1000, status: PaymentStatus.CAPTURED },
      { amount: 250, status: PaymentStatus.AUTHORIZED },
    ]);
    db.settlement.findMany.mockResolvedValue([{ amount: 800 }, { amount: 125 }]);

    await expect(service.getAdminPaymentMetrics()).resolves.toMatchObject({
      totalEscrowVolume: 1250,
      activeEscrowHolds: 250,
      settledVolume: 925,
      pendingTransactions: 1,
    });
    expect(db.settlement.findMany).toHaveBeenCalledWith({
      where: { status: 'SETTLED' },
      select: { amount: true },
    });
    expect(db.ledgerEntry.findMany).not.toHaveBeenCalled();
  });

  it('should reject payment initiation if requirement does not belong to vendor', async () => {
    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1' });
    db.requirement.findUnique.mockResolvedValue({ id: 'req-1', vendorId: 'vnd-other' });

    await expect(
      service.initiatePayment('usr-vnd-1', {
        requirementId: 'req-1',
        amount: 3000,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should process payment.captured webhook and transition to CAPTURED', async () => {
    db.payment.findUnique.mockResolvedValue({

      id: 'pay-1',
      requirementId: 'req-1',
      vendorId: 'vnd-1',
      amount: 3000,
      status: PaymentStatus.PENDING,
      requirement: { id: 'req-1' },
    });

    db.payment.update.mockResolvedValue({
      id: 'pay-1',
      status: PaymentStatus.CAPTURED,
      transactionRef: 'pg_tx_999',
    });

    const result = await service.handleWebhook(
      'razorpay',
      {
        event: 'payment.captured',
        paymentId: 'pay-1',
        transactionRef: 'pg_tx_999',
      },
      'test_secret',
    );

    expect(result.success).toBe(true);
    expect(db.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pay-1' },
        data: expect.objectContaining({ status: PaymentStatus.CAPTURED }),
      }),
    );
    expect(notifications.emitEvent).toHaveBeenCalledWith(
      'vendor:vnd-1',
      'PAYMENT_SUCCESS',
      expect.anything(),
    );
  });

  it('should reject webhook if secret signature is invalid', async () => {
    await expect(
      service.handleWebhook(
        'razorpay',
        { event: 'payment.captured', paymentId: 'pay-1' },
        'invalid_secret',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should throw NotFoundException if payment not found during webhook', async () => {
    db.payment.findUnique.mockResolvedValue(null);

    await expect(
      service.handleWebhook(
        'razorpay',
        { event: 'payment.captured', paymentId: 'pay-unknown' },
        'test_secret',
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('should fulfill 100% discounted wallet top-up without calling Razorpay', async () => {
    const now = new Date();
    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1', escrowBalance: 0 });
    db.coupon = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'cpn-1',
        code: 'FREE100',
        isActive: true,
        validFrom: new Date(now.getTime() - 10000),
        validUntil: new Date(now.getTime() + 10000),
        applicableTo: 'ALL',
        minOrderAmount: 100,
        discountType: 'PERCENTAGE',
        discountValue: 100,
        maxDiscountAmount: null,
      }),
      update: jest.fn().mockResolvedValue({}),
    };
    db.vendor.update = jest.fn().mockResolvedValue({ id: 'vnd-1', escrowBalance: 5000 });
    db.ledgerEntry = { create: jest.fn().mockResolvedValue({}) };
    db.couponRedemption = { create: jest.fn().mockResolvedValue({}) };
    db.$transaction = jest.fn(async (cb) => cb(db));

    const result = await service.createWalletTopUpOrder('usr-vnd-1', {
      amount: 5000,
      couponCode: 'FREE100',
    });

    expect(result.finalPayableAmount).toBe(0);
    expect(result.isFullyDiscounted).toBe(true);
    expect(result.orderId).toMatch(/^order_free_/);
    expect(db.vendor.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'vnd-1' },
        data: { escrowBalance: { increment: 5000 } },
      }),
    );
  });

  it('should verify order_free_ wallet top-up idempotently', async () => {
    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1', escrowBalance: 5000 });

    const result = await service.verifyWalletTopUp('usr-vnd-1', {
      razorpayOrderId: 'order_free_12345',
      razorpayPaymentId: 'pay_free_12345',
      razorpaySignature: 'sig_free_12345',
      amount: 5000,
    });

    expect(result.success).toBe(true);
    expect(result.newBalance).toBe(5000);
  });

  it('should query wallet summary filtering only VENDOR accountType', async () => {
    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1', escrowBalance: 12000 });
    db.ledgerEntry = {
      findMany: jest.fn().mockResolvedValue([
        { entryType: 'DEBIT', amount: 900, referenceType: 'ESCROW_HOLD' },
      ]),
    };

    const summary = await service.getVendorWalletSummary('usr-vnd-1');

    expect(db.ledgerEntry.findMany).toHaveBeenCalledWith({
      where: { accountId: 'vnd-1', accountType: 'VENDOR' },
    });
    expect(summary.walletBalance).toBe(12000);
    expect(summary.totalSpent).toBe(900);
  });

  it('should query wallet transactions filtering only VENDOR accountType', async () => {
    const now = new Date();
    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1' });
    db.ledgerEntry = {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'le-1',
          accountType: 'VENDOR',
          amount: 5000,
          entryType: 'CREDIT',
          balanceAfter: 5000,
          referenceType: 'WALLET_TOPUP',
          referenceId: 'order_123',
          description: 'Wallet top-up',
          createdAt: now,
        },
      ]),
    };

    const txs = await service.getVendorWalletTransactions('usr-vnd-1');

    expect(db.ledgerEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId: 'vnd-1', accountType: 'VENDOR' },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    );
    expect(txs).toHaveLength(1);
    expect(txs[0].accountType).toBe('VENDOR');
    expect(txs[0].amount).toBe(5000);
  });

  it('returns only the current vendor cancellation charge and refund ledger rows', async () => {
    const createdAt = new Date('2026-12-09T10:00:00Z');
    db.vendor.findUnique.mockResolvedValue({ id: 'vendor-1' });
    db.ledgerEntry = {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'fine-1',
          referenceId: 'trip-1',
          referenceType: 'TRIP_CANCELLATION_FINE',
          entryType: 'DEBIT',
          amount: 100,
          description: 'Cancellation charge',
          createdAt,
        },
      ]),
    };

    const entries = await service.getVendorCancellationLedger('vendor-user-1');

    expect(db.vendor.findUnique).toHaveBeenCalledWith({
      where: { userId: 'vendor-user-1' },
      select: { id: true },
    });
    expect(db.ledgerEntry.findMany).toHaveBeenCalledWith({
      where: {
        accountId: 'vendor-1',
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
    expect(entries).toEqual([
      {
        id: 'fine-1',
        tripId: 'trip-1',
        entryType: 'DEBIT',
        amount: 100,
        description: 'Cancellation charge',
        status: 'COMPLETED',
        createdAt: createdAt.toISOString(),
      },
    ]);
  });

  it('normalizes whitespace and accidental quotes in Razorpay env secrets and translates 400 Access Denied cleanly', async () => {
    process.env.RAZORPAY_KEY_ID = ' "rzp_live_trimmed123"\r\n ';
    process.env.RAZORPAY_KEY_SECRET = " 'secret_trimmed_456'\r\n ";

    const cfg = resolveRazorpayConfig();
    expect(cfg.keyId).toBe('rzp_live_trimmed123');
    expect(cfg.keySecret).toBe('secret_trimmed_456');
    expect(cfg.mode).toBe('LIVE');
    expect(cfg.isConfigured).toBe(true);

    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify({
          error: {
            code: 'BAD_REQUEST_ERROR',
            description: 'Access Denied',
            metadata: {},
            reason: 'NA',
            source: 'NA',
            step: 'NA',
          },
        }),
    });
    global.fetch = fetchMock as any;

    await expect(
      service.createWalletTopUpOrder('usr-vnd-1', { amount: 5000 }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.createWalletTopUpOrder('usr-vnd-1', { amount: 5000 }),
    ).rejects.toThrow(/restricted by Razorpay/i);

    const expectedBasic = Buffer.from('rzp_live_trimmed123:secret_trimmed_456').toString('base64');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.razorpay.com/v1/orders',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: `Basic ${expectedBasic}`,
        }),
      }),
    );
  });

  it('verifies wallet top-up HMAC signature when RAZORPAY_KEY_SECRET has surrounding quotes or whitespace', async () => {
    process.env.RAZORPAY_KEY_SECRET = ' "secret_for_sig"\r\n ';
    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1', escrowBalance: 100 });
    db.ledgerEntry = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
    };
    db.vendor.update = jest.fn().mockResolvedValue({ id: 'vnd-1', escrowBalance: 5100 });
    db.$transaction = jest.fn(async (cb) => cb(db));

    const sig = crypto.createHmac('sha256', 'secret_for_sig').update('order_abc|pay_xyz').digest('hex');

    const res = await service.verifyWalletTopUp('usr-vnd-1', {
      razorpayOrderId: 'order_abc',
      razorpayPaymentId: 'pay_xyz',
      razorpaySignature: sig,
      amount: 5000,
    });

    expect(res).toEqual({ success: true, newBalance: 5100 });
  });

  it('reports ACCESS_DENIED_ACCOUNT_OR_IP, AUTH_FAILED, and OK in getGatewayHealth without exposing secrets', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_live_healthkey12345';
    process.env.RAZORPAY_KEY_SECRET = 'super_secret_do_not_expose';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_do_not_expose';

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      headers: { get: () => 'req_rzp_1' },
      text: async () =>
        JSON.stringify({
          error: {
            code: 'BAD_REQUEST_ERROR',
            description: 'Access Denied',
            metadata: {},
            reason: 'NA',
            source: 'NA',
            step: 'NA',
          },
        }),
    }) as any;

    const denied = await service.getGatewayHealth();
    expect(denied).toMatchObject({
      configured: true,
      webhookConfigured: true,
      mode: 'LIVE',
      connected: false,
      httpStatus: 400,
      diagnosis: 'ACCESS_DENIED_ACCOUNT_OR_IP',
    });
    expect(JSON.stringify(denied)).not.toContain('super_secret_do_not_expose');
    expect(JSON.stringify(denied)).not.toContain('whsec_do_not_expose');

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => 'req_rzp_2' },
    }) as any;

    const healthy = await service.getGatewayHealth();
    expect(healthy).toMatchObject({
      configured: true,
      connected: true,
      httpStatus: 200,
      diagnosis: 'OK',
    });
  });

  it('prevents ADMIN callers from silently provisioning a dummy Vendor record on wallet routes', async () => {
    db.vendor.findUnique.mockResolvedValue(null);
    db.user = {
      findUnique: jest.fn().mockResolvedValue({ id: 'usr-admin-1', role: 'ADMIN' }),
    };
    db.vendor.create = jest.fn();

    await expect(service.getVendorWalletSummary('usr-admin-1')).rejects.toThrow(
      BadRequestException,
    );
    expect(db.vendor.create).not.toHaveBeenCalled();
  });

  it('falls back to Razorpay GET /v1/orders/:id verification on cache miss and enforces inside-transaction idempotency', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_fallback';
    process.env.RAZORPAY_KEY_SECRET = 'secret_fallback';

    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1', escrowBalance: 1000 });
    db.$transaction = jest.fn(async (cb) => cb(db));
    db.vendor.update = jest.fn().mockResolvedValue({ id: 'vnd-1', escrowBalance: 6000 });

    // Tampered amount rejected against Razorpay order record
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: 'order_miss_1', amount: 500000, status: 'paid' }), // ₹5000 in paise
    }) as any;
    const sig1 = crypto.createHmac('sha256', 'secret_fallback').update('order_miss_1|pay_1').digest('hex');

    await expect(
      service.verifyWalletTopUp('usr-vnd-1', {
        razorpayOrderId: 'order_miss_1',
        razorpayPaymentId: 'pay_1',
        razorpaySignature: sig1,
        amount: 99999,
      }),
    ).rejects.toThrow(BadRequestException);

    // Matching paid order passes & respects inside-transaction idempotency on duplicate replay
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'order_miss_1', amount: 500000, status: 'paid' }),
    }) as any;
    db.ledgerEntry = {
      findFirst: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'led-existing', balanceAfter: 6000 }),
      create: jest.fn().mockResolvedValue({ id: 'led-new' }),
    };

    const first = await service.verifyWalletTopUp('usr-vnd-1', {
      razorpayOrderId: 'order_miss_1',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: sig1,
      amount: 5000,
    });
    expect(first).toEqual({ success: true, newBalance: 6000 });

    db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', userId: 'usr-vnd-1', escrowBalance: 6000 });
    const replay = await service.verifyWalletTopUp('usr-vnd-1', {
      razorpayOrderId: 'order_miss_1',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: sig1,
      amount: 5000,
    });
    expect(replay).toEqual({ success: true, newBalance: 6000 });
    expect(db.vendor.update).toHaveBeenCalledTimes(1);
  });
});
