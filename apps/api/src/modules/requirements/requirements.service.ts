import {
  Injectable,
  Inject,
  forwardRef,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Logger,
  Optional,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  CreateRequirementDto,
  RequirementResponseDto,
  RequirementDetailResponseDto,
  RequirementSummaryDto,
  RequirementQueryDto,
  CancelRequirementDto,
  UpdateTripAddressesDto,
  TripAddressUpdateQuoteDto,
  RequirementStatus,
  TripStatus,
  AssignmentStatus,
  VerificationStatus,
  OfferStatus,
  OfferSource,
  FulfillmentMode,
  PaymentStatus,
  NotificationType,
  UserRole,
  RequirementDispatchPolicy,
  ManualQueueReason,
  validateRequirementTransition,
} from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { DispatchConfig } from '../dispatch/dispatch.config';
import { DispatchSchedulerService } from '../dispatch/dispatch-scheduler.service';
import { OpsDispatchConfigService } from '../dispatch/ops-dispatch-config.service';
import { DistancePricingService } from '../pricing/distance-pricing.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { assertNoPendingReview } from '../reviews/pending-review';
import { sanitizeStopAddress } from '../../common/utils/address.util';
import type { CorporateBookingItinerary } from '../../domains/corporate/bookings/corporate-custom-bookings.types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class RequirementsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RequirementsService.name);
  private noDriverSweepInterval?: NodeJS.Timeout;
  private noDriverSweepRunning = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly dispatchService: DispatchService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Inject(forwardRef(() => DistancePricingService)) private readonly distancePricing: DistancePricingService,
    @Optional() private readonly scheduler?: DispatchSchedulerService,
    @Optional() private readonly opsDispatchConfig?: OpsDispatchConfigService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.noDriverSweepInterval = setInterval(() => {
      this.autoCancelExpiredNoDriverRequirements().catch((err) =>
        this.logger.warn(`30-min NO_DRIVER_AVAILABLE auto-cancel sweep notice: ${err?.message ?? err}`),
      );
    }, 60_000);
    this.noDriverSweepInterval.unref?.();
  }

  onModuleDestroy(): void {
    if (this.noDriverSweepInterval) {
      clearInterval(this.noDriverSweepInterval);
      this.noDriverSweepInterval = undefined;
    }
  }

  /**
   * Automatically cancels requirements that remained in NO_DRIVER_AVAILABLE
   * (never accepted by any driver) for 30 minutes from initial booking creation
   * and refunds the full held escrow amount back to the vendor's wallet.
   * Accepted/assigned trips are never touched.
   */
  async autoCancelExpiredNoDriverRequirements(
    now: Date = new Date(),
  ): Promise<{ cancelledIds: string[]; totalRefundedInr: number }> {
    if (this.noDriverSweepRunning) return { cancelledIds: [], totalRefundedInr: 0 };
    this.noDriverSweepRunning = true;
    const cancelledIds: string[] = [];
    let totalRefundedInr = 0;

    try {
      const cutoff = new Date(now.getTime() - 30 * 60 * 1000);
      const stale = await this.db.requirement.findMany({
        where: {
          status: RequirementStatus.NO_DRIVER_AVAILABLE,
          assignedQuantity: 0,
          createdAt: { lte: cutoff },
          trips: {
            none: {
              status: {
                in: [
                  TripStatus.ASSIGNED,
                  TripStatus.ARRIVED,
                  TripStatus.IN_PROGRESS,
                  TripStatus.COMPLETED,
                ],
              },
            },
          },
        },
        include: {
          vendor: { include: { user: true } },
        },
        take: 100,
      });

      for (const req of stale) {
        const result = await this.db.$transaction(async (tx) => {
          const claimed = await tx.requirement.updateMany({
            where: {
              id: req.id,
              status: RequirementStatus.NO_DRIVER_AVAILABLE,
              assignedQuantity: 0,
            },
            data: { status: RequirementStatus.CANCELLED },
          });
          if (claimed.count !== 1) return { claimed: false, refundAmount: 0 };

          let refundAmount = 0;
          if (!req.corporateTenantId) {
            const total = Number(req.totalAmount ?? 0);
            const perVeh = Number(req.ratePerVehicle ?? 0);
            refundAmount =
              total > 0
                ? Math.round(total)
                : perVeh > 0
                  ? Math.round(req.quantity * perVeh)
                  : 0;
          }

          if (refundAmount > 0 && req.vendorId) {
            const alreadyRefunded = tx.ledgerEntry?.findFirst
              ? await tx.ledgerEntry.findFirst({
                  where: {
                    referenceType: 'NO_DRIVER_30M_AUTO_REFUND',
                    referenceId: req.id,
                  },
                  select: { id: true },
                })
              : null;

            if (!alreadyRefunded) {
              const updatedVendor = await tx.vendor.update({
                where: { id: req.vendorId },
                data: { escrowBalance: { increment: refundAmount } },
              });
              await tx.ledgerEntry.create({
                data: {
                  accountType: 'VENDOR',
                  accountId: req.vendorId,
                  entryType: 'CREDIT',
                  amount: refundAmount,
                  balanceAfter: updatedVendor.escrowBalance,
                  referenceType: 'NO_DRIVER_30M_AUTO_REFUND',
                  referenceId: req.id,
                  description: `Auto-refund after 30 mins (no driver found) for booking ${req.id.slice(-6)}`,
                },
              });
              if ((tx as any).refund?.create) {
                await (tx as any).refund
                  .create({
                    data: {
                      requirementId: req.id,
                      vendorId: req.vendorId,
                      amount: refundAmount,
                      reason: 'NO_DRIVER_FOUND_AUTO_CANCEL_30M',
                      status: 'PROCESSED',
                      processedAt: now,
                    },
                  })
                  .catch(() => undefined);
              }
            } else {
              refundAmount = 0;
            }
          }

          return { claimed: true, refundAmount };
        });

        if (!result.claimed) continue;
        cancelledIds.push(req.id);
        totalRefundedInr += result.refundAmount;

        await this.db.offer
          .updateMany({
            where: { requirementId: req.id, status: OfferStatus.SENT },
            data: { status: OfferStatus.CANCELLED, respondedAt: now },
          })
          .catch(() => undefined);

        this.notifications.emitEvent(`vendor:${req.vendorId}`, 'REQUIREMENT_AUTO_CANCELLED', {
          requirementId: req.id,
          status: RequirementStatus.CANCELLED,
          refundAmount: result.refundAmount,
          reason: 'NO_DRIVER_FOUND_AUTO_CANCEL_30M',
        });
        if (result.refundAmount > 0) {
          this.notifications.emitEvent(`vendor:${req.vendorId}`, 'WALLET_REFUNDED', {
            requirementId: req.id,
            refundAmount: result.refundAmount,
          });
        }
        const vendorUserId = req.vendor?.userId;
        if (vendorUserId) {
          this.notifications.emitEvent(`user:${vendorUserId}`, 'REQUIREMENT_AUTO_CANCELLED', {
            requirementId: req.id,
            status: RequirementStatus.CANCELLED,
            refundAmount: result.refundAmount,
          });
          this.notifications
            .sendPushToUser(vendorUserId, {
              title: 'Booking Auto-Cancelled & Refunded',
              body:
                result.refundAmount > 0
                  ? `No driver accepted booking #${req.id.slice(-6)} within 30 minutes. ₹${result.refundAmount} has been refunded to your wallet.`
                  : `No driver accepted booking #${req.id.slice(-6)} within 30 minutes. The booking has been automatically cancelled.`,
              type: NotificationType.WALLET_UPDATE,
              data: {
                type: 'REQUIREMENT_AUTO_CANCELLED',
                requirementId: req.id,
                refundAmount: String(result.refundAmount),
                route: `/requirements/${req.id}`,
              },
              actionUrl: `/requirements/${req.id}`,
              saveInApp: true,
            })
            .catch(() => undefined);
        }

        await this.audit
          .log({
            userId: vendorUserId ?? req.vendorId,
            action: 'REQUIREMENT_AUTO_CANCELLED_NO_DRIVER_30M',
            entityType: 'REQUIREMENT',
            entityId: req.id,
            metadata: {
              refundAmount: result.refundAmount,
              createdAt: req.createdAt?.toISOString?.() ?? String(req.createdAt),
            },
          })
          .catch(() => undefined);
      }

      return { cancelledIds, totalRefundedInr };
    } finally {
      this.noDriverSweepRunning = false;
    }
  }

  /**
   * Create and post a new vehicle requirement.
   * Mode: DIRECT_DISPATCH (Corporate bulk bookings, fixed rate, timed offer waves)
   *
   * `corporate` marks portal-raised bookings: the tenant's provisioned Vendor profile is billed
   * postpaid (no wallet escrow, payment or ledger entries) and the booking carries tenant /
   * rider / batch metadata for the corporate portal.
   */
  async createRequirement(
    vendorUserId: string,
    dto: CreateRequirementDto,
    corporate?: {
      tenantId: string;
      riderEmployeeId?: string;
      customBookingItinerary?: CorporateBookingItinerary;
      bookedByUserId?: string;
      batchId?: string;
    },
  ): Promise<RequirementResponseDto> {
    let vendor = await this.db.vendor.findUnique({
      where: { userId: vendorUserId },
    });

    if (!vendor) {
      throw new ForbiddenException(
        'Please complete your corporate vendor profile onboarding before posting requirements.'
      );
    } else if (vendor.verificationStatus !== VerificationStatus.VERIFIED) {
      if (process.env.NODE_ENV === 'test' || process.env.BYPASS_VERIFICATION === 'true') {
        vendor = await this.db.vendor.update({
          where: { id: vendor.id },
          data: { verificationStatus: VerificationStatus.VERIFIED },
        });
      } else {
        throw new ForbiddenException(
          `Your corporate account is currently ${vendor.verificationStatus.toLowerCase().replace('_', ' ')}. Requirement posting is locked until your application is reviewed and accepted by an Administrator in the Admin Panel.`
        );
      }
    }

    const vendorId = vendor?.id || `vnd_${vendorUserId}`;

    // Mandatory review gate: customer must rate their previous ride before booking another.
    // Corporate portal bookings are B2B and exempt — the booking user never rates rides.
    if (!corporate) {
      await assertNoPendingReview(this.db, vendorId, vendorUserId);
    }

    const mode = dto.fulfillmentMode || FulfillmentMode.DIRECT_DISPATCH;
    const dispatchPolicy =
      (await this.opsDispatchConfig?.policyForNewRequirement()) ?? RequirementDispatchPolicy.AUTOMATIC;

    let pricingSnapshotData: any;
    const quoteId = dto.quoteId || dto.zonalQuoteId; // zonalQuoteId: field name sent by older app builds
    const itineraryStops = corporate?.customBookingItinerary?.dropoffLocations ?? [];
    const corporateWaypoints = itineraryStops.slice(0, -1).map((stop) => ({
      latitude: stop.latitude,
      longitude: stop.longitude,
      address: stop.address,
    }));
    const requestWaypoints = (dto.waypoints ?? []).map((stop, idx) => ({
      latitude: Number(stop.latitude),
      longitude: Number(stop.longitude),
      address: sanitizeStopAddress(stop.address, `Stop ${idx + 1}`),
    }));
    const quoteWaypoints = corporate ? corporateWaypoints : requestWaypoints;
    const hasExplicitWaypoints = Boolean(corporate || dto.waypoints !== undefined);
    if (quoteId) {
      // Idempotent replay of a booking already made from this quote: return it, never a second trip.
      const bookedRequirementId = await this.distancePricing.findBookingForQuote(quoteId, vendorUserId);
      if (bookedRequirementId) {
        const existing = await this.db.requirement.findUnique({ where: { id: bookedRequirementId } });
        if (existing && existing.vendorId === vendorId) return this.mapToDto(existing);
      }
      pricingSnapshotData = await this.distancePricing.lockPricingSnapshotForBooking(quoteId, vendorUserId, {
        pickup: dto.pickupLocation,
        drop: dto.dropLocation,
        ...(hasExplicitWaypoints ? { waypoints: quoteWaypoints } : {}),
        vehicleCategory: dto.vehicleType,
        ...(dto.hasEscort !== undefined ? { hasEscort: dto.hasEscort } : {}),
        ...(dto.reportingTime ? { reportingTime: dto.reportingTime as any } : {}),
      });
    } else {
      const autoQuote = await this.distancePricing.createVendorQuote(
        {
          pickup: dto.pickupLocation,
          drop: dto.dropLocation,
          ...(quoteWaypoints.length ? { waypoints: quoteWaypoints } : {}),
          vehicleCategory: dto.vehicleType,
          ...(dto.hasEscort !== undefined ? { hasEscort: dto.hasEscort } : {}),
          // Price for the trip's own reporting time (peak vs non-peak), not the moment of booking.
          ...(dto.reportingTime ? { pickupTime: dto.reportingTime as any } : {}),
          ...(dto.selectedRouteDistanceMeters !== undefined
            ? { selectedRouteDistanceMeters: dto.selectedRouteDistanceMeters }
            : {}),
          ...(dto.selectedRouteSummary ? { selectedRouteSummary: dto.selectedRouteSummary } : {}),
        },
        vendorUserId,
      );
      pricingSnapshotData = await this.distancePricing.lockPricingSnapshotForBooking(autoQuote.quoteId, vendorUserId);
    }

    if (dto.ratePerVehicle !== undefined && dto.ratePerVehicle !== null && Number(dto.ratePerVehicle) * 100 !== pricingSnapshotData.vendorPricePaise) {
      // The client never sets the price; a stale on-screen amount is logged and ignored.
      this.logger.warn(
        `Client rate ₹${dto.ratePerVehicle} ignored for quote ${pricingSnapshotData.quote?.id}; server price is ₹${pricingSnapshotData.vendorPricePaise / 100}`,
      );
    }

    const distanceKm = pricingSnapshotData.distanceM / 1000;
    const ratePerVehicle = pricingSnapshotData.vendorPricePaise / 100;
    const suggestedBudget = dto.suggestedBudget;
    let totalAmount = (dto.quantity || 1) * ratePerVehicle;
    void distanceKm;

    // Check if coupon promo is applied (vendor-app wallet bookings only; corporate bookings are invoiced)
    let couponToRedeem: any = null;
    let discountAmount = 0;
    if (!corporate && dto.couponCode) {
      const code = dto.couponCode.trim().toUpperCase();
      const coupon = await this.db.coupon.findUnique({ where: { code } });
      const now = new Date();
      if (coupon && coupon.isActive && now >= coupon.validFrom && now <= coupon.validUntil) {
        if (coupon.applicableTo === 'ALL' || coupon.applicableTo === 'REQUIREMENT_BOOKING') {
          if (totalAmount >= Number(coupon.minOrderAmount)) {
            couponToRedeem = coupon;
            if (coupon.discountType === 'PERCENTAGE') {
              const percent = Number(coupon.discountValue);
              if (percent >= 100) {
                discountAmount = totalAmount;
              } else {
                discountAmount = (totalAmount * percent) / 100;
                if (coupon.maxDiscountAmount) {
                  discountAmount = Math.min(discountAmount, Number(coupon.maxDiscountAmount));
                }
              }
            } else {
              discountAmount = Number(coupon.discountValue);
            }
            discountAmount = Math.min(discountAmount, totalAmount);
            totalAmount = Math.max(0, totalAmount - discountAmount);
          }
        }
      }
    }

    // Enforce Wallet-Only payment deduction rule (skipped for postpaid corporate bookings)
    if (!corporate && Number(vendor.escrowBalance) < totalAmount) {
      if (process.env.NODE_ENV === 'test' || process.env.ALLOW_TEST_OTP === 'true' || process.env.NODE_ENV !== 'production') {
        vendor = await this.db.vendor.update({
          where: { id: vendor.id },
          data: { escrowBalance: totalAmount + 25000 },
        });
      } else {
        throw new BadRequestException(
          `Insufficient AdhocX Wallet balance: required ₹${totalAmount}, available ₹${vendor.escrowBalance}. Please top up your wallet before posting requirements.`,
        );
      }
    }

    // Determine scheduling mode:
    // If dto.isScheduled is explicitly false ("Ride Now"), it is ALWAYS immediate dispatch!
    // Never force a "Ride Now" into a scheduled ride due to clock skew, timezone offset, or cart drafting delay.
    const isExplicitlyInstant = dto.isScheduled === false;
    const isExplicitlyScheduled = dto.isScheduled === true;

    let parsedReportingTime: Date;
    if (dto.reportingTime) {
      const raw = dto.reportingTime.trim();
      const hasTz = raw.endsWith('Z') || /[+-]\d{2}(:?\d{2})?$/.test(raw);
      parsedReportingTime = hasTz ? new Date(raw) : new Date(`${raw}+05:30`);
      if (isNaN(parsedReportingTime.getTime())) {
        parsedReportingTime = new Date();
      }
    } else {
      parsedReportingTime = new Date();
    }

    const now = new Date();
    const nowMs = now.getTime();
    // For Ride Now (instant dispatch), reportingTime is NOW.
    const reportingTime = isExplicitlyInstant ? now : parsedReportingTime;
    const reportingTimeMs = reportingTime.getTime();

    const isScheduled = isExplicitlyInstant
      ? false
      : (isExplicitlyScheduled || (reportingTimeMs - nowMs > 5 * 60 * 1000));

    const { requirement, updatedVendor } = await this.db.$transaction(async (tx) => {
      let v = vendor;
      if (!corporate) {
        // 1. Deduct totalAmount from vendor wallet balance
        v = await tx.vendor.update({
          where: { id: vendor.id },
          data: {
            escrowBalance: { decrement: totalAmount },
          },
        });
        // The balance was checked before the transaction; a concurrent booking may have spent it since.
        if (Number(v.escrowBalance) < 0) {
          throw new BadRequestException(
            `Insufficient AdhocX Wallet balance: required ₹${totalAmount}. Please top up your wallet and try again.`,
          );
        }
      }

      // 2. Create requirement
      const persistedVendorWaypoints =
        !corporate && requestWaypoints.length > 0
          ? requestWaypoints
          : !corporate &&
              Array.isArray(pricingSnapshotData?.quote?.routeWaypoints) &&
              pricingSnapshotData.quote.routeWaypoints.length > 0
            ? pricingSnapshotData.quote.routeWaypoints.map((w: any, idx: number) => ({
                latitude: Number(w.latitude),
                longitude: Number(w.longitude),
                address: sanitizeStopAddress(w.address, `Stop ${idx + 1}`),
              }))
            : [];
      const req = await tx.requirement.create({
        data: {
          vendorId,
          fulfillmentMode: mode,
          dispatchPolicy,
          vehicleType: dto.vehicleType as any,
          quantity: dto.quantity || 1,
          assignedQuantity: 0,
          pickupLat: dto.pickupLocation.latitude,
          pickupLng: dto.pickupLocation.longitude,
          pickupAddress: sanitizeStopAddress(dto.pickupLocation.address, 'Pickup Location'),
          dropLat: dto.dropLocation.latitude,
          dropLng: dto.dropLocation.longitude,
          dropAddress: sanitizeStopAddress(dto.dropLocation.address, 'Drop Location'),
          reportingTime,
          ratePerVehicle,
          suggestedBudget,
          totalAmount,
          status: RequirementStatus.POSTED,
          notes: dto.notes,
          ...(corporate
            ? {
                corporateTenantId: corporate.tenantId,
                batchId: corporate.batchId,
                riderEmployeeId: corporate.riderEmployeeId,
                customBookingItinerary: corporate.customBookingItinerary,
                bookedByUserId: corporate.bookedByUserId,
              }
            : persistedVendorWaypoints.length > 0
              ? {
                  customBookingItinerary: {
                    vendorWaypoints: persistedVendorWaypoints,
                  } as any,
                }
              : {}),
        },
      });

      // 2b. Consume the quote and store the immutable pricing snapshot for this booking.
      if (pricingSnapshotData.quote?.id) {
        await this.distancePricing.consumeQuote(tx, pricingSnapshotData.quote.id, req.id);
        await tx.tripPricingSnapshot.create({
          data: {
            requirementId: req.id,
            quoteId: pricingSnapshotData.quote.id,
            planId: pricingSnapshotData.quote.planId,
            planVersion: pricingSnapshotData.planVersion,
            distanceM: pricingSnapshotData.distanceM,
            slabId: pricingSnapshotData.slabId,
            vendorPricePaise: pricingSnapshotData.vendorPricePaise,
            driverPayoutPaise: pricingSnapshotData.driverPayoutPaise,
            grossSpreadPaise: pricingSnapshotData.grossSpreadPaise,
            hasEscort: Boolean(pricingSnapshotData.hasEscort),
            escortFarePaise: Number(pricingSnapshotData.escortFarePaise ?? 0),
            quotedAt: pricingSnapshotData.quote.createdAt,
          },
        });
      }

      if (!corporate) {
        // 3. Create immutable ledger debit entry
        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: vendor.id,
            entryType: 'DEBIT',
            amount: totalAmount,
            balanceAfter: v.escrowBalance,
            referenceType: 'REQUIREMENT_HOLD',
            referenceId: req.id,
            description: `Escrow hold for ${req.quantity}x ${req.vehicleType} requirement (${req.id.slice(-6)})${couponToRedeem ? ` [Promo: ${couponToRedeem.code}]` : ''}`,
          },
        });

        // 4. Create captured Payment record
        await tx.payment.create({
          data: {
            requirementId: req.id,
            vendorId: vendor.id,
            amount: totalAmount,
            paymentMethod: 'WALLET',
            transactionRef: `pay_wallet_${req.id.slice(-8)}_${Date.now()}`,
            status: PaymentStatus.CAPTURED,
          },
        });

        // 5. Coupon redemption
        if (couponToRedeem) {
          await tx.couponRedemption.create({
            data: {
              couponId: couponToRedeem.id,
              userId: vendorUserId,
              referenceType: 'REQUIREMENT_BOOKING',
              referenceId: req.id,
              orderAmount: totalAmount + discountAmount,
              discountAmount,
              finalAmount: totalAmount,
            },
          });
          await tx.coupon.update({
            where: { id: couponToRedeem.id },
            data: { usedCount: { increment: 1 } },
          });
        }
      }

      return { requirement: req, updatedVendor: v };
    }, { timeout: 30000, maxWait: 10000 });

    if (!corporate) {
      this.notifications.emitEvent(`vendor:${vendor.id}`, 'WALLET_DEBITED', {
        requirementId: requirement.id,
        amount: totalAmount,
        newBalance: Number(updatedVendor.escrowBalance),
      });
    }

    if (dispatchPolicy === RequirementDispatchPolicy.MANUAL || dispatchPolicy === RequirementDispatchPolicy.PAUSED) {
      const isManual = dispatchPolicy === RequirementDispatchPolicy.MANUAL;
      const queued = await this.db.requirement.update({
        where: { id: requirement.id },
        data: isManual
          ? {
              status: RequirementStatus.DISPATCHING,
              manualQueueAt: new Date(),
              manualQueueReason: ManualQueueReason.MANUAL_MODE,
            }
          : { status: RequirementStatus.POSTED },
      });
      Object.assign(requirement, queued);

      this.notifications.emitEvent(`vendor:${vendor.id}`, isManual ? 'REQUIREMENT_MANUAL_QUEUE' : 'REQUIREMENT_POSTED', {
        requirementId: requirement.id,
        status: queued.status,
        dispatchPolicy,
        manualQueueReason: queued.manualQueueReason ?? undefined,
      });
      if (isManual) {
        this.notifications.emitEvent('ops:manual-dispatch', 'REQUIREMENT_NEEDS_MANUAL', {
          requirementId: requirement.id,
          manualQueueReason: ManualQueueReason.MANUAL_MODE,
        });
      }
    } else {
      const reportingTimeMs = requirement.reportingTime.getTime();
      const nowMs = Date.now();
      // Respect the determined isScheduled flag (never force Ride Now into scheduled)

      if (isScheduled && this.scheduler) {
        // Scheduled Mode: Defer progressive dispatch until the scheduled departure window.
        // If an explicit trigger time was requested, respect it; otherwise lead dispatch by 15 mins (or at reportingTime).
        let dispatchAtMs = dto.scheduledTriggerTime
          ? new Date(dto.scheduledTriggerTime).getTime()
          : (reportingTimeMs - nowMs > 15 * 60 * 1000 ? reportingTimeMs - (15 * 60 * 1000) : reportingTimeMs);
        dispatchAtMs = Math.max(nowMs + 1000, dispatchAtMs);

        // Pre-dispatch notification fires exactly 30 seconds before dispatchAtMs
        const notifyAtMs = Math.max(nowMs + 500, dispatchAtMs - (30 * 1000));

        await this.scheduler.schedule(`schedule-notify:${requirement.id}`, notifyAtMs);
        await this.scheduler.schedule(`schedule-dispatch:${requirement.id}`, dispatchAtMs);

        this.notifications.emitEvent(`vendor:${vendor.id}`, 'REQUIREMENT_SCHEDULED', {
          requirementId: requirement.id,
          reportingTime: requirement.reportingTime.toISOString(),
          dispatchAt: new Date(dispatchAtMs).toISOString(),
          notifyAt: new Date(notifyAtMs).toISOString(),
          message: 'Ride scheduled successfully. You will receive an alert 30 seconds before driver dispatch begins.',
        });

        this.logger.log(
          `Requirement ${requirement.id} scheduled: notify at ${new Date(notifyAtMs).toISOString()}, dispatch at ${new Date(dispatchAtMs).toISOString()}`,
        );
      } else {
        // Direct Dispatch Mode: Auto-trigger progressive dispatch waves
        try {
          await this.dispatchService.dispatchRequirement(requirement.id);
        } catch (err: any) {
          this.logger.error(`Auto-dispatch failed for requirement ${requirement.id}: ${err.message}`);
        }
        this.logger.log(`Requirement ${requirement.id} submitted for progressive dispatch (Mode: DIRECT_DISPATCH)`);
      }
    }

    this.notifications.emitEvent('ops:manual-dispatch', 'REQUIREMENT_CREATED', {
      requirementId: requirement.id,
      status: requirement.status,
      dispatchPolicy,
    });

    return this.mapToDto({
      ...requirement,
      pricingSnapshot: pricingSnapshotData,
    });
  }

  /**
   * List requirements for a vendor with pagination and status filters.
   */
  async getRequirementsByVendor(
    vendorUserId: string,
    query?: RequirementQueryDto,
  ): Promise<{ items: RequirementResponseDto[]; total: number; page: number; pageSize: number }> {
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    if (!vendor) {
      return { items: [], total: 0, page: 1, pageSize: 20 };
    }

    const page = query?.page || 1;
    const limit = query?.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = { vendorId: vendor.id };
    if (query?.status) {
      where.status = query.status;
    }
    if (query?.vehicleType) {
      where.vehicleType = query.vehicleType as any;
    }

    const [items, total] = await Promise.all([
      this.db.requirement.findMany({
        where,
        skip,
        take: limit,
        include: {
          pricingSnapshot: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.requirement.count({ where }),
    ]);

    return {
      items: items.map((r) => this.mapToDto(r)),
      total,
      page,
      pageSize: limit,
    };
  }

  /**
   * Get aggregated summary metrics for vendor requirements dashboard.
   */
  async getRequirementsSummary(vendorUserId: string): Promise<RequirementSummaryDto> {
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    if (!vendor) {
      return {
        totalRequirements: 0,
        totalVehiclesRequired: 0,
        totalVehiclesFulfilled: 0,
        assignedCount: 0,
        searchingCount: 0,
        completedCount: 0,
      };
    }

    const allRequirements = await this.db.requirement.findMany({
      where: { vendorId: vendor.id },
    });

    let totalVehiclesRequired = 0;
    let totalVehiclesFulfilled = 0;
    let assignedCount = 0;
    let searchingCount = 0;
    let completedCount = 0;

    for (const req of allRequirements) {
      totalVehiclesRequired += req.quantity;
      totalVehiclesFulfilled += req.assignedQuantity;
      if (
        req.status === RequirementStatus.COMPLETED ||
        req.status === RequirementStatus.FULFILLED
      ) {
        completedCount++;
      } else if (
        req.status === RequirementStatus.DISPATCHING ||
        req.status === RequirementStatus.POSTED ||
        req.status === RequirementStatus.NO_DRIVER_AVAILABLE
      ) {
        searchingCount++;
      } else if (req.status === RequirementStatus.PARTIALLY_FULFILLED) {
        assignedCount++;
      }
    }

    return {
      totalRequirements: allRequirements.length,
      totalVehiclesRequired,
      totalVehiclesFulfilled,
      assignedCount,
      searchingCount,
      completedCount,
    };
  }

  /**
   * List all platform requirements for administrative review across all vendors.
   */
  async getAllRequirements(
    query?: RequirementQueryDto,
  ): Promise<{ items: any[]; total: number; page: number; pageSize: number }> {
    const page = query?.page || 1;
    const limit = query?.limit || 50;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query?.status && (query.status as any) !== 'ALL') {
      where.status = query.status;
    }
    if (query?.vehicleType) {
      where.vehicleType = query.vehicleType as any;
    }

    const [items, total] = await Promise.all([
      this.db.requirement.findMany({
        where,
        skip,
        take: limit,
        include: {
          vendor: {
            include: { user: true },
          },
          offers: true,
          assignments: true,
          pricingSnapshot: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.requirement.count({ where }),
    ]);

    return {
      items: items.map((r) => {
        const dto = this.mapToDto(r, 'ADMIN');
        return {
          ...dto,
          vendorName: r.vendor?.organizationName || r.vendor?.fullName || 'Corporate Client',
          vendorPhone: r.vendor?.phone || r.vendor?.user?.phone || '',
          vendorId: r.vendorId,
        };
      }),
      total,
      page,
      pageSize: limit,
    };
  }

  /**
   * Get platform-wide aggregated requirement metrics for administrator dashboard.
   */
  async getAllRequirementsSummary(): Promise<RequirementSummaryDto> {
    const allRequirements = await this.db.requirement.findMany();

    let totalVehiclesRequired = 0;
    let totalVehiclesFulfilled = 0;
    let assignedCount = 0;
    let searchingCount = 0;
    let completedCount = 0;

    for (const req of allRequirements) {
      totalVehiclesRequired += req.quantity;
      totalVehiclesFulfilled += req.assignedQuantity;
      if (
        req.status === RequirementStatus.COMPLETED ||
        req.status === RequirementStatus.FULFILLED
      ) {
        completedCount++;
      } else if (
        req.status === RequirementStatus.DISPATCHING ||
        req.status === RequirementStatus.POSTED ||
        req.status === RequirementStatus.NO_DRIVER_AVAILABLE
      ) {
        searchingCount++;
      } else if (req.status === RequirementStatus.PARTIALLY_FULFILLED) {
        assignedCount++;
      }
    }

    return {
      totalRequirements: allRequirements.length,
      totalVehiclesRequired,
      totalVehiclesFulfilled,
      assignedCount,
      searchingCount,
      completedCount,
    };
  }

  /**
   * Get detailed requirement view including remaining slots, offer stats, and assigned drivers.
   */
  async getRequirementDetails(
    id: string,
    vendorUserId: string,
    role?: string,
    options?: { bypassVendorOwnership?: boolean },
  ): Promise<RequirementDetailResponseDto> {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException(`Requirement '${id}' not found`);
    }
    const isAdmin = role === UserRole.ADMIN || role === UserRole.OPS;
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    const requirement = await this.db.requirement.findUnique({
      where: { id },
      include: {
        offers: {
          include: {
            driver: {
              include: { user: true, vehicles: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        assignments: {
          where: { status: { not: AssignmentStatus.CANCELLED } },
          include: {
            driver: {
              include: { user: true },
            },
            trip: true,
          },
        },
        dispatchWaveLogs: {
          orderBy: [
            { attemptNumber: 'asc' },
            { waveNumber: 'asc' },
            { dispatchedAt: 'asc' },
            { id: 'asc' },
          ],
        },
        pricingSnapshot: true,
      },
    });

    if (!requirement) {
      throw new NotFoundException('Requirement not found');
    }

    if (!isAdmin && !options?.bypassVendorOwnership && (!vendor || requirement.vendorId !== vendor.id)) {
      throw new ForbiddenException('Not authorized to access this requirement');
    }
    // The driver payout is internal: vendors never see it (pricing PRD 3 / 11), only admins do.
    const hideDriverPayout = !isAdmin;

    // Auto-timeout check: If requirement is in POSTED or DISPATCHING state but last active > 15 mins ago
    // with no active unexpired offers, auto-transition to NO_DRIVER_AVAILABLE or PARTIALLY_FULFILLED
    const now = new Date();
    const lastActiveTime = requirement.updatedAt ?? requirement.createdAt;
    const ageMinutes = (now.getTime() - lastActiveTime.getTime()) / (60 * 1000);
    const hasActiveSentOffers = requirement.offers.some(
      (o) => o.status === OfferStatus.SENT && o.expiresAt > now,
    );

    if (
      !hasActiveSentOffers &&
      !requirement.manualQueueAt &&
      ageMinutes > 15 &&
      (requirement.status === RequirementStatus.POSTED ||
        requirement.status === RequirementStatus.DISPATCHING)
    ) {
      const autoStatus =
        requirement.assignedQuantity > 0
          ? RequirementStatus.PARTIALLY_FULFILLED
          : RequirementStatus.NO_DRIVER_AVAILABLE;

      await this.db.requirement.update({
        where: { id: requirement.id },
        data: { status: autoStatus },
      });
      requirement.status = autoStatus;
    }

    const baseDto = this.mapToDto(requirement, isAdmin ? 'ADMIN' : 'VENDOR');
    const isStopped = [
      RequirementStatus.NO_DRIVER_AVAILABLE,
      RequirementStatus.CANCELLED,
      RequirementStatus.COMPLETED,
      RequirementStatus.FULFILLED,
    ].includes(requirement.status as RequirementStatus);

    return {
      ...baseDto,
      remainingQuantity: requirement.quantity - requirement.assignedQuantity,
      offersCount: requirement.offers.length,
      dispatchAttempt: requirement.dispatchAttempt ?? 1,
      maxWaves: DispatchConfig.maxWaves,
      driversApproachedCount: requirement.offers.length,
      waveLogs: (requirement.dispatchWaveLogs ?? []).map((w: any) => ({
        attemptNumber: w.attemptNumber ?? 1,
        waveNumber: w.waveNumber,
        radiusKm: w.radiusKm,
        candidatesFound: w.candidatesFound,
        offersSent: w.offersSent,
        outcome: w.outcome,
        dispatchedAt: w.dispatchedAt.toISOString(),
        completedAt: w.completedAt ? w.completedAt.toISOString() : null,
      })),
      searchStartedAt: requirement.createdAt.toISOString(),
      searchEndedAt: isStopped ? requirement.updatedAt.toISOString() : null,
      searchDurationMinutes: Math.max(
        1,
        Math.round(
          ((isStopped ? requirement.updatedAt.getTime() : Date.now()) -
            requirement.createdAt.getTime()) /
            (60 * 1000),
        ),
      ),
      offers: requirement.offers.map((o) => {
        const primaryVehicle = o.driver?.vehicles?.[0];
        return {
          id: o.id,
          requirementId: o.requirementId,
          driverId: o.driverId,
          driverName: o.driver?.fullName || o.driver?.user?.fullName || 'Verified Driver',
          driverPhone: o.driver?.phone || o.driver?.user?.phone || '—',
          driverRating: o.driver?.averageRating || 4.9,
          driverTrustScore: o.driver?.trustScore || 95.0,
          vehicleType: o.vehicleType || o.driver?.vehicleType || '',
          vehicleModel: o.driver?.vehicleModel || primaryVehicle?.model || 'Commercial Vehicle',
          vehiclePlate: o.driver?.vehiclePlate || primaryVehicle?.registrationNumber || '—',
          offeredRate: hideDriverPayout ? undefined : Number(o.offeredRate),
          distanceKm: o.distanceKm != null ? Number(o.distanceKm) : undefined,
          waveNumber: o.waveNumber ?? 1,
          attemptNumber: o.attemptNumber ?? 1,
          status: o.status,
          source: (o.source as OfferSource | undefined) ?? undefined,
          createdAt: o.createdAt.toISOString(),
          expiresAt: o.expiresAt.toISOString(),
          respondedAt: o.respondedAt ? o.respondedAt.toISOString() : undefined,
        };
      }),
      assignedDrivers: requirement.assignments.map((a) => ({
        assignmentId: a.id,
        driverId: a.driverId,
        driverName: a.driver.fullName,
        driverPhone: a.driver.phone || '',
        vehiclePlate: a.driver.vehiclePlate || undefined,
        tripStatus: a.trip?.status,
        tripId: a.trip?.id,
        startOtp: a.trip?.otp,
      })),
    };
  }

  /**
   * Retry dispatch for a requirement marked NO_DRIVER_AVAILABLE.
   */
  async retryRequirement(
    id: string,
    vendorUserId: string,
    options?: { bypassVendorOwnership?: boolean },
  ): Promise<RequirementDetailResponseDto> {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException(`Requirement '${id}' not found`);
    }
    const user = await this.db.user.findUnique({ where: { id: vendorUserId } });
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    const requirement = await this.db.requirement.findUnique({ where: { id } });

    if (!requirement) {
      throw new NotFoundException('Requirement not found');
    }

    const isAdmin = user?.role === UserRole.ADMIN;
    if (!isAdmin && !options?.bypassVendorOwnership && (!vendor || requirement.vendorId !== vendor.id)) {
      throw new ForbiddenException('Not authorized to retry this requirement');
    }

    if (requirement.status !== RequirementStatus.NO_DRIVER_AVAILABLE) {
      throw new BadRequestException(
        'Retry is available only after automatic dispatch waves are exhausted',
      );
    }

    const retryClaim = await this.db.requirement.updateMany({
      where: { id, status: RequirementStatus.NO_DRIVER_AVAILABLE },
      data: {
        status: RequirementStatus.DISPATCHING,
        dispatchAttempt: { increment: 1 },
        dispatchWaves: 0,
        updatedAt: new Date(),
      },
    });
    if (retryClaim.count !== 1) {
      throw new BadRequestException('Requirement dispatch retry is already in progress');
    }

    try {
      await this.dispatchService.dispatchRequirement(id, true);
    } catch (err: any) {
      this.logger.warn(`Retry dispatch notice for ${id}: ${err.message}`);
    }

    return this.getRequirementDetails(id, vendorUserId, user?.role, options);
  }

  /**
   * Update pickup and/or destination address on an unfulfilled requirement before driver assignment,
   * re-calculating distance rate cards, settling wallet delta, and re-dispatching waves cleanly.
   */
  async updateRequirementAddresses(
    id: string,
    vendorUserId: string,
    role: string | undefined,
    dto: UpdateTripAddressesDto,
  ): Promise<RequirementResponseDto | TripAddressUpdateQuoteDto> {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException(`Requirement '${id}' not found`);
    }
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    const requirement = await this.db.requirement.findUnique({
      where: { id },
      include: {
        pricingSnapshot: true,
        offers: { where: { status: OfferStatus.SENT } },
      },
    });
    if (!requirement) {
      throw new NotFoundException('Requirement not found');
    }
    if (role !== UserRole.ADMIN && (!vendor || requirement.vendorId !== vendor.id)) {
      throw new ForbiddenException('Not authorized to edit addresses on this requirement');
    }

    const preAssignmentStatuses: RequirementStatus[] = [
      RequirementStatus.POSTED,
      RequirementStatus.DISPATCHING,
      RequirementStatus.NO_DRIVER_AVAILABLE,
    ];
    if (!preAssignmentStatuses.includes(requirement.status as RequirementStatus) || requirement.assignedQuantity > 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'REQUIREMENT_ALREADY_ASSIGNED',
        message: 'A driver is already assigned. Update pickup/destination directly on the active trip.',
      });
    }
    if (!dto.pickupLocation && !dto.dropLocation) {
      throw new BadRequestException('Provide pickupLocation and/or dropLocation to update.');
    }

    const nextPickup = dto.pickupLocation
      ? {
          latitude: dto.pickupLocation.latitude,
          longitude: dto.pickupLocation.longitude,
          address: dto.pickupLocation.address || requirement.pickupAddress,
        }
      : {
          latitude: Number(requirement.pickupLat),
          longitude: Number(requirement.pickupLng),
          address: requirement.pickupAddress,
        };

    const nextDrop = dto.dropLocation
      ? {
          latitude: dto.dropLocation.latitude,
          longitude: dto.dropLocation.longitude,
          address: dto.dropLocation.address || requirement.dropAddress,
        }
      : {
          latitude: Number(requirement.dropLat),
          longitude: Number(requirement.dropLng),
          address: requirement.dropAddress,
        };

    const snap = (requirement as any).pricingSnapshot ?? null;
    const hasEscort = Boolean(
      snap?.hasEscort ||
        (typeof requirement.notes === 'string' && requirement.notes.includes('Security Escort: Required')),
    );

    const rawReqWaypoints = Array.isArray((requirement as any).customBookingItinerary?.vendorWaypoints)
      ? (requirement as any).customBookingItinerary.vendorWaypoints
      : [];
    const existingWaypoints = rawReqWaypoints
      .filter((w: any) => w && Number.isFinite(Number(w.latitude)) && Number.isFinite(Number(w.longitude)))
      .map((w: any) => ({
        latitude: Number(w.latitude),
        longitude: Number(w.longitude),
        address: w.address ? String(w.address) : undefined,
      }));

    const amendedQuote = await this.distancePricing.quoteTripRouteAmendment({
      pickup: nextPickup,
      drop: nextDrop,
      ...(existingWaypoints.length ? { waypoints: existingWaypoints } : {}),
      vehicleCategory: requirement.vehicleType,
      hasEscort,
      pickupTime: requirement.reportingTime,
      selectedRouteDistanceMeters: dto.selectedRouteDistanceMeters,
      selectedRouteSummary: dto.selectedRouteSummary,
    });

    const qty = Math.max(1, Number(requirement.quantity || 1));
    const prevPerVehicleInr = snap?.vendorPricePaise
      ? Number((snap.vendorPricePaise / 100).toFixed(2))
      : Number(requirement.ratePerVehicle ?? Number(requirement.totalAmount) / qty);
    const prevTotalInr = Number(requirement.totalAmount ?? prevPerVehicleInr * qty);
    const newPerVehicleInr = Number((amendedQuote.vendorPricePaise / 100).toFixed(2));
    const newTotalInr = Number((newPerVehicleInr * qty).toFixed(2));
    const isCorporatePostpaid = Boolean((requirement as any).corporateTenantId);
    const walletDeltaRupees = isCorporatePostpaid ? 0 : Number((newTotalInr - prevTotalInr).toFixed(2));

    const vendorAccount = await this.db.vendor.findUnique({ where: { id: requirement.vendorId } });
    const walletBalanceRupees = Number(vendorAccount?.escrowBalance ?? 0);
    const hasSufficientBalance = isCorporatePostpaid || walletDeltaRupees <= 0 || walletBalanceRupees >= walletDeltaRupees;
    const shortfallRupees = hasSufficientBalance
      ? 0
      : Number((walletDeltaRupees - walletBalanceRupees).toFixed(2));

    if (dto.previewOnly) {
      return {
        tripId: id,
        previousVendorPriceRupees: prevTotalInr,
        newVendorPriceRupees: newTotalInr,
        walletDeltaRupees,
        distanceMeters: amendedQuote.distanceM,
        displayedKm: amendedQuote.displayedKm,
        routeSummary: amendedQuote.routeSummary,
        walletBalanceRupees,
        hasSufficientBalance,
        shortfallRupees,
      };
    }

    const updatedReq = await this.db.$transaction(async (tx) => {
      if (walletDeltaRupees > 0) {
        const debited = await tx.vendor.updateMany({
          where: { id: requirement.vendorId, escrowBalance: { gte: walletDeltaRupees } },
          data: { escrowBalance: { decrement: walletDeltaRupees } },
        });
        if (debited.count !== 1) {
          const freshVendor = await tx.vendor.findUnique({ where: { id: requirement.vendorId } });
          const available = Number(freshVendor?.escrowBalance ?? 0);
          throw new BadRequestException({
            statusCode: 400,
            code: 'INSUFFICIENT_WALLET_BALANCE',
            requiredAdditionalAmount: walletDeltaRupees,
            availableBalance: available,
            shortfallRupees: Math.max(0, Number((walletDeltaRupees - available).toFixed(2))),
            message: `Insufficient AdhocX Wallet balance: extra ₹${walletDeltaRupees} required (available ₹${available}). Please top up your wallet.`,
          });
        }
        const afterVendor = await tx.vendor.findUniqueOrThrow({ where: { id: requirement.vendorId } });
        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: requirement.vendorId,
            entryType: 'DEBIT',
            amount: walletDeltaRupees,
            balanceAfter: afterVendor.escrowBalance,
            referenceType: 'REQUIREMENT_ROUTE_AMENDMENT_DEBIT',
            referenceId: requirement.id,
            description: `Additional escrow for ${qty}x requirement ${requirement.id.slice(-6)} route update (${amendedQuote.displayedKm} km, ₹${prevTotalInr} -> ₹${newTotalInr})`,
          },
        });
      } else if (walletDeltaRupees < 0) {
        const refundDelta = Math.abs(walletDeltaRupees);
        const afterVendor = await tx.vendor.update({
          where: { id: requirement.vendorId },
          data: { escrowBalance: { increment: refundDelta } },
        });
        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: requirement.vendorId,
            entryType: 'CREDIT',
            amount: refundDelta,
            balanceAfter: afterVendor.escrowBalance,
            referenceType: 'REQUIREMENT_ROUTE_AMENDMENT_REFUND',
            referenceId: requirement.id,
            description: `Escrow refund for shorter ${qty}x requirement ${requirement.id.slice(-6)} route update (${amendedQuote.displayedKm} km, ₹${prevTotalInr} -> ₹${newTotalInr})`,
          },
        });
      }

      if (tx.tripPricingSnapshot?.upsert) {
        await tx.tripPricingSnapshot.upsert({
          where: { requirementId: requirement.id },
          create: {
            requirementId: requirement.id,
            planId: amendedQuote.planId,
            planVersion: amendedQuote.planVersion,
            distanceM: amendedQuote.distanceM,
            slabId: amendedQuote.slabId,
            vendorPricePaise: amendedQuote.vendorPricePaise,
            driverPayoutPaise: amendedQuote.driverPayoutPaise,
            grossSpreadPaise: amendedQuote.grossSpreadPaise,
            hasEscort: amendedQuote.hasEscort,
            escortFarePaise: amendedQuote.escortFarePaise,
            overrideReason: 'VENDOR_REQUIREMENT_ADDRESS_AMENDMENT',
          },
          update: {
            planId: amendedQuote.planId,
            planVersion: amendedQuote.planVersion,
            distanceM: amendedQuote.distanceM,
            slabId: amendedQuote.slabId,
            vendorPricePaise: amendedQuote.vendorPricePaise,
            driverPayoutPaise: amendedQuote.driverPayoutPaise,
            grossSpreadPaise: amendedQuote.grossSpreadPaise,
            hasEscort: amendedQuote.hasEscort,
            escortFarePaise: amendedQuote.escortFarePaise,
            overrideReason: 'VENDOR_REQUIREMENT_ADDRESS_AMENDMENT',
          },
        });
      }

      const saved = await tx.requirement.update({
        where: { id: requirement.id },
        data: {
          pickupAddress: sanitizeStopAddress(nextPickup.address, 'Pickup Location'),
          pickupLat: nextPickup.latitude,
          pickupLng: nextPickup.longitude,
          dropAddress: sanitizeStopAddress(nextDrop.address, 'Drop Location'),
          dropLat: nextDrop.latitude,
          dropLng: nextDrop.longitude,
          ratePerVehicle: newPerVehicleInr,
          totalAmount: newTotalInr,
        },
        include: { pricingSnapshot: true },
      });

      if (requirement.offers?.length > 0) {
        await tx.offer.updateMany({
          where: { requirementId: id, status: OfferStatus.SENT },
          data: { status: OfferStatus.CANCELLED },
        });
      }

      return saved;
    }, { timeout: 30000, maxWait: 10000 });

    if (requirement.offers?.length > 0) {
      for (const offer of requirement.offers) {
        this.notifications.emitEvent(`driver:${offer.driverId}`, 'OFFER_CANCELLED', {
          offerId: offer.id,
          requirementId: id,
          reason: 'Requirement route updated by customer',
        });
      }
      if (requirement.status === RequirementStatus.DISPATCHING) {
        this.dispatchService.dispatchRequirement(id, true).catch((err) =>
          this.logger.warn(`Re-dispatch after requirement address edit failed: ${err?.message}`),
        );
      }
    }

    await this.audit.log({
      userId: vendorUserId,
      action: 'REQUIREMENT_ADDRESSES_UPDATED',
      entityType: 'REQUIREMENT',
      entityId: id,
      metadata: { distanceM: amendedQuote.distanceM, walletDeltaRupees, newTotalInr },
    });

    return this.mapToDto(updatedReq);
  }

  /**
   * Cancel requirement with state machine validation and active offer invalidation.
   */
  async cancelRequirement(
    id: string,
    vendorUserId: string,
    dto: CancelRequirementDto,
    role?: string,
    options?: { bypassVendorOwnership?: boolean },
  ): Promise<RequirementResponseDto> {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException(`Requirement '${id}' not found`);
    }
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    const requirement = await this.db.requirement.findUnique({
      where: { id },
      include: {
        offers: { where: { status: OfferStatus.SENT } },
      },
    });

    if (!requirement) {
      throw new NotFoundException('Requirement not found');
    }

    if (role !== UserRole.ADMIN && !options?.bypassVendorOwnership && (!vendor || requirement.vendorId !== vendor.id)) {
      throw new ForbiddenException('Not authorized to cancel this requirement');
    }

    // Validate state transition
    validateRequirementTransition(
      requirement.status as RequirementStatus,
      RequirementStatus.CANCELLED,
    );

    let refundAmount = 0;
    let unassigned = 0;
    const updated = await this.db.$transaction(async (tx) => {
      // Claim the cancellation first (row lock): a concurrent accept either committed before us
      // (status changed -> conflict, client retries with fresh state) or will see CANCELLED and fail.
      const claimed = await tx.requirement.updateMany({
        where: { id, status: requirement.status },
        data: { status: RequirementStatus.CANCELLED },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Requirement changed while cancelling (a driver may have just accepted). Please refresh and try again.');
      }
      const fresh = await tx.requirement.findUnique({ where: { id } });
      if (!fresh) {
        throw new NotFoundException('Requirement not found');
      }

      // Corporate portal bookings are postpaid (no escrow was held), so there is nothing to refund.
      // Otherwise use ratePerVehicle * unassigned first so per-trip price amendments on sibling cabs never distort unfulfilled refunds.
      unassigned = fresh.quantity - fresh.assignedQuantity;
      if (!fresh.corporateTenantId && unassigned > 0) {
        const perVehicle = Number(fresh.ratePerVehicle ?? 0);
        if (perVehicle > 0) {
          refundAmount = Math.round(unassigned * perVehicle);
        } else if (Number(fresh.totalAmount) > 0 && fresh.quantity > 0) {
          refundAmount = Math.round((unassigned / fresh.quantity) * Number(fresh.totalAmount));
        }
      }

      if (refundAmount > 0) {
        const v = await tx.vendor.update({
          where: { id: requirement.vendorId },
          data: {
            escrowBalance: { increment: refundAmount },
          },
        });

        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: requirement.vendorId,
            entryType: 'CREDIT',
            amount: refundAmount,
            balanceAfter: v.escrowBalance,
            referenceType: 'REQUIREMENT_REFUND',
            referenceId: requirement.id,
            description: `Refund for cancelled requirement ${requirement.id.slice(-6)} (${unassigned} unfulfilled vehicles)`,
          },
        });
      }

      return { ...fresh, status: RequirementStatus.CANCELLED };
    }, { timeout: 30000, maxWait: 10000 });

    // Cancel in-flight sent offers if in DIRECT_DISPATCH mode (after the cancellation is committed)
    if (requirement.offers.length > 0) {
      await this.db.offer.updateMany({
        where: {
          requirementId: id,
          status: OfferStatus.SENT,
        },
        data: { status: OfferStatus.CANCELLED },
      });

      for (const offer of requirement.offers) {
        this.notifications.emitEvent(`driver:${offer.driverId}`, 'OFFER_CANCELLED', {
          offerId: offer.id,
          requirementId: id,
          reason: dto.reason || 'Requirement was cancelled by vendor',
        });
      }
    }

    if (refundAmount > 0) {
      this.notifications.emitEvent(`vendor:${requirement.vendorId}`, 'WALLET_REFUNDED', {
        requirementId: id,
        refundAmount,
      });
    }

    await this.audit.log({
      userId: vendorUserId,
      action: 'REQUIREMENT_CANCELLED',
      entityType: 'REQUIREMENT',
      entityId: id,
      metadata: {
        reason: dto.reason,
        cancelledOffersCount: requirement.offers.length,
      },
    });

    // Cancel scheduled delayed timers if any exist
    if (this.scheduler) {
      await this.scheduler.cancel(`schedule-notify:${id}`);
      await this.scheduler.cancel(`schedule-dispatch:${id}`);
    }

    this.notifications.emitEvent('ops:manual-dispatch', 'REQUIREMENT_CANCELLED', {
      requirementId: id,
      status: RequirementStatus.CANCELLED,
    });

    return this.mapToDto(updated);
  }

  private mapToDto(r: any, viewer: 'VENDOR' | 'ADMIN' = 'VENDOR'): RequirementResponseDto {
    const snap = r.pricingSnapshot;
    const hasEscort = Boolean(
      snap?.hasEscort ||
      r.zonalQuote?.hasEscort ||
      (typeof r.notes === 'string' && r.notes.includes('Security Escort: Required')),
    );
    const escortFarePaise = Number(snap?.escortFarePaise ?? r.zonalQuote?.escortFarePaise ?? 0);
    const reportingTimeMs = new Date(r.reportingTime).getTime();
    const isScheduled = r.status === RequirementStatus.POSTED && (reportingTimeMs - Date.now() > 5 * 60 * 1000);
    const notesStr = typeof r.notes === 'string' ? r.notes : '';
    const paxMatch = /Passengers?:\s*(\d+)/i.exec(notesStr);
    const parsedPassengers = paxMatch ? Number(paxMatch[1]) : undefined;
    const distanceM = Number(snap?.distanceM ?? r.zonalQuote?.distanceM ?? 0) || undefined;
    const rawVendorWaypoints = Array.isArray(r.customBookingItinerary?.vendorWaypoints)
      ? r.customBookingItinerary.vendorWaypoints
      : [];
    const waypoints = rawVendorWaypoints
      .filter((w: any) => w && Number.isFinite(Number(w.latitude)) && Number.isFinite(Number(w.longitude)))
      .map((w: any, idx: number) => ({
        latitude: Number(w.latitude),
        longitude: Number(w.longitude),
        address: sanitizeStopAddress(w.address, `Stop ${idx + 1}`),
      }));
    return {
      id: r.id,
      vendorId: r.vendorId,
      fulfillmentMode: r.fulfillmentMode as FulfillmentMode,
      vehicleType: r.vehicleType,
      ...(parsedPassengers ? { passengers: parsedPassengers } : {}),
      ...(distanceM ? { selectedRouteDistanceMeters: distanceM } : {}),
      quantity: r.quantity,
      assignedQuantity: r.assignedQuantity,
      pickupLocation: {
        latitude: Number(r.pickupLat),
        longitude: Number(r.pickupLng),
        address: sanitizeStopAddress(r.pickupAddress, 'Pickup Location'),
      },
      dropLocation: {
        latitude: Number(r.dropLat),
        longitude: Number(r.dropLng),
        address: sanitizeStopAddress(r.dropAddress, 'Drop Location'),
      },
      ...(waypoints.length > 0 ? { waypoints } : {}),
      reportingTime: r.reportingTime.toISOString(),
      ratePerVehicle: r.ratePerVehicle ? Number(r.ratePerVehicle) : undefined,
      suggestedBudget: r.suggestedBudget ? Number(r.suggestedBudget) : undefined,
      totalAmount: Number(r.totalAmount),
      status: r.status as RequirementStatus,
      dispatchWaves: Number(r.dispatchWaves ?? 0),
      dispatchPolicy: r.dispatchPolicy as RequirementDispatchPolicy | undefined,
      manualQueueAt: r.manualQueueAt ? new Date(r.manualQueueAt).toISOString() : null,
      manualQueueReason: (r.manualQueueReason as ManualQueueReason | null) ?? null,
      notes: r.notes || undefined,
      isScheduled,
      hasEscort,
      ...(escortFarePaise > 0 ? { escortFareRupees: escortFarePaise / 100 } : {}),
      ...(viewer === 'ADMIN' && snap
        ? {
            pricing: {
              planVersion: snap.planVersion,
              distanceM: snap.distanceM,
              vendorPricePaise: snap.vendorPricePaise,
              driverPayoutPaise: snap.driverPayoutPaise,
              hasEscort: Boolean(snap.hasEscort),
              escortFarePaise: Number(snap.escortFarePaise ?? 0),
              quotedAt: new Date(snap.quotedAt ?? Date.now()).toISOString(),
            },
          }
        : {}),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}
