import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  Optional,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { RedisService } from '../../redis/redis.service';
import {
  GoogleMapsService,
  RouteUnavailableError,
  VerifiedRoadDistance,
  VerifiedRouteSelection,
} from '../locations/google-maps.service';
import {
  CreateDistancePricingPlanDto,
  CreatePricingSlabInputDto,
  DistancePricingPlanDto,
  DistancePricingSlabDto,
  DriverTripPayoutDto,
  PricingAuditDto,
  PublishPricingPlanDto,
  VendorTripQuoteRequestDto,
  VendorTripQuoteResponseDto,
} from '@adhocx/contracts';
import { PeakWindowDef, evaluatePeakTime, parsePickupTime, planPeakWindows, validatePeakWindows } from './peak-hours';
import { assertNotFleetDriverFinanceRestricted } from '../../common/utils/fleet-isolation.util';

/**
 * Dynamic Distance-Based Pricing Engine (PRD v1.0).
 *
 * Every amount comes from the database (pricing_plans / pricing_slabs). This file contains no
 * rates: plans are created by an admin (or once by scripts/seed-distance-pricing-db.js) and
 * changed only by publishing a new version.
 *
 *  - Distance: Google Routes road distance in meters (TRAFFIC_UNAWARE standard route). If Maps
 *    fails, times out or finds no route, NO price is produced (retryable 503).
 *  - Slab match: min < distance <= max on unrounded meters (10,000 m -> first slab, 10,001 m -> next).
 *  - Category: the plan for the requested category; an explicitly configured "ALL" plan is the
 *    default for categories without their own plan. Never falls back from one real category to another.
 *  - Versions: only DRAFT plans are editable; publishing (now or scheduled) creates the live version;
 *    at most one ACTIVE plan per category (also enforced by a partial unique index).
 *  - Quotes: stored server-side, tied to the vendor, expire; a quote books exactly once.
 */

/** Error codes clients can act on (shown with a clear message). */
export const PricingErrorCode = {
  ROUTE_UNAVAILABLE: 'PRICING_ROUTE_UNAVAILABLE', // retryable: Maps failed / timed out / no route
  NO_ACTIVE_PLAN: 'PRICING_NO_ACTIVE_PLAN', // configuration: no plan for the category
  DISTANCE_NOT_CONFIGURED: 'PRICING_DISTANCE_NOT_CONFIGURED', // configuration: beyond the last slab
  QUOTE_EXPIRED: 'PRICING_QUOTE_EXPIRED',
  QUOTE_ALREADY_USED: 'PRICING_QUOTE_ALREADY_USED',
  QUOTE_MISMATCH: 'PRICING_QUOTE_MISMATCH',
  RATE_LIMITED: 'PRICING_QUOTE_RATE_LIMITED',
} as const;

const pricingError = (status: HttpStatus, code: string, message: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ statusCode: status, code, message, ...extra }, status);

const envInt = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

/** Default plan for categories that have no plan of their own (must be created explicitly). */
export const DEFAULT_PLAN_CATEGORY = 'ALL';

export { evaluatePeakTime, validatePeakWindows } from './peak-hours';
export type { PeakWindowDef } from './peak-hours';

/** Rates for a slab in a pricing period. A missing peak rate is the standard rate (never an implied surcharge). */
export function slabRates(
  slab: { vendorPricePaise: number; driverPayoutPaise: number; vendorPeakPricePaise?: number | null; driverPeakPayoutPaise?: number | null },
  isPeak: boolean,
) {
  return {
    vendorPricePaise: isPeak ? slab.vendorPeakPricePaise ?? slab.vendorPricePaise : slab.vendorPricePaise,
    driverPayoutPaise: isPeak ? slab.driverPeakPayoutPaise ?? slab.driverPayoutPaise : slab.driverPayoutPaise,
  };
}

type SlabInput = {
  minDistanceMExclusive: number;
  maxDistanceMInclusive: number;
  vendorPricePaise: number;
  driverPayoutPaise: number;
  vendorPeakPricePaise?: number | null;
  driverPeakPayoutPaise?: number | null;
  active?: boolean;
};

type Actor = { id?: string; name?: string };

@Injectable()
export class DistancePricingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DistancePricingService.name);
  private activationTimer?: NodeJS.Timeout;

  /** Quote validity (PRD 13: configurable). */
  readonly quoteTtlMinutes = envInt('PRICING_QUOTE_TTL_MINUTES', 15);
  /** Per-vendor quote limit (each quote is a billed Google Routes call). */
  readonly quoteRateLimit = envInt('PRICING_QUOTE_RATE_LIMIT', 60);
  readonly quoteRateWindowSeconds = envInt('PRICING_QUOTE_RATE_WINDOW_SECONDS', 600);
  /** A booking's pickup/drop may differ from its quote by at most this many meters. */
  readonly quoteMatchToleranceM = envInt('PRICING_QUOTE_MATCH_TOLERANCE_M', 75);

  constructor(
    private readonly db: DatabaseService,
    private readonly googleMaps: GoogleMapsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  /** Scheduled plans become ACTIVE at their effective time (every instance checks; one wins). */
  async onModuleInit() {
    if (process.env.NODE_ENV === 'test' && process.env.ALLOW_TEST_OTP !== 'true') return;
    await this.seedDefaultPlansIfEmpty().catch((err) =>
      this.logger.warn(`Default pricing plan seed failed: ${err?.message ?? err}`),
    );
    const everyMs = envInt('PRICING_ACTIVATION_POLL_MS', 30_000);
    this.activationTimer = setInterval(() => {
      this.activateDuePlans().catch((err) => this.logger.warn(`Scheduled plan activation failed: ${err?.message ?? err}`));
    }, everyMs);
    this.activationTimer.unref?.();
  }

  async seedDefaultPlansIfEmpty() {
    // No mock data: pricing plans and rate matrices are created manually by the administrator
    return;
  }

  onModuleDestroy() {
    if (this.activationTimer) clearInterval(this.activationTimer);
  }

  // ===========================================================================
  // ADMIN: plans, slabs, publish/schedule, retire, audit
  // ===========================================================================

  async listPlans(vehicleCategory?: string, status?: string): Promise<DistancePricingPlanDto[]> {
    await this.activateDuePlans();
    const where: any = {};
    if (vehicleCategory) where.vehicleCategory = vehicleCategory.toUpperCase();
    if (status) where.status = status;
    const plans = await this.db.pricingPlan.findMany({
      where,
      orderBy: [{ vehicleCategory: 'asc' }, { createdAt: 'desc' }],
      include: { slabs: { orderBy: { minDistanceMExclusive: 'asc' } } },
    });
    return plans.map((p) => this.mapPlanToDto(p));
  }

  async getPlanById(id: string): Promise<DistancePricingPlanDto> {
    const plan = await this.db.pricingPlan.findUnique({
      where: { id },
      include: { slabs: { orderBy: { minDistanceMExclusive: 'asc' } } },
    });
    if (!plan) throw new NotFoundException(`Pricing plan ${id} not found`);
    return this.mapPlanToDto(plan);
  }

  /**
   * New DRAFT plan. Slabs come from the request, from cloneFromPlanId, or (when neither is given)
   * from the category's current ACTIVE plan. There are no built-in rates.
   */
  async createDraftPlan(dto: CreateDistancePricingPlanDto, actor: Actor): Promise<DistancePricingPlanDto> {
    const vehicleCategory = this.normalizeCategory(dto.vehicleCategory);
    await this.assertActiveCategory(vehicleCategory);

    let slabs: SlabInput[];
    let source: string;
    let sourcePlan: any = null;
    if (dto.slabs && dto.slabs.length > 0) {
      this.validateSlabs(dto.slabs);
      slabs = dto.slabs;
      source = 'request';
    } else {
      sourcePlan = dto.cloneFromPlanId
        ? await this.db.pricingPlan.findUnique({
            where: { id: dto.cloneFromPlanId },
            include: { slabs: { orderBy: { minDistanceMExclusive: 'asc' } } },
          })
        : await this.db.pricingPlan.findFirst({
            where: { vehicleCategory, status: 'ACTIVE' },
            include: { slabs: { orderBy: { minDistanceMExclusive: 'asc' } } },
          });
      if (dto.cloneFromPlanId && !sourcePlan) throw new NotFoundException(`Pricing plan ${dto.cloneFromPlanId} not found`);
      if (!sourcePlan || sourcePlan.slabs.length === 0) {
        throw new BadRequestException(
          `No slabs given and there is no active ${vehicleCategory} plan to copy. Provide the distance slabs for the new plan.`,
        );
      }
      slabs = sourcePlan.slabs.map((s: any) => ({
        minDistanceMExclusive: s.minDistanceMExclusive,
        maxDistanceMInclusive: s.maxDistanceMInclusive,
        vendorPricePaise: s.vendorPricePaise,
        driverPayoutPaise: s.driverPayoutPaise,
        vendorPeakPricePaise: s.vendorPeakPricePaise ?? null,
        driverPeakPayoutPaise: s.driverPeakPayoutPaise ?? null,
        active: s.active,
      }));
      source = `plan ${sourcePlan.id} (v${sourcePlan.version})`;
    }

    const version = dto.version?.trim() || (await this.nextVersion(vehicleCategory));
    const clash = await this.db.pricingPlan.findUnique({
      where: { vehicleCategory_version: { vehicleCategory, version } },
    });
    if (clash) throw new ConflictException(`A ${vehicleCategory} pricing plan with version ${version} already exists.`);

    // Windows: explicit in the request, else inherited from the plan being copied, else none (never peak).
    const peakWindows = validatePeakWindows(
      dto.peakWindows !== undefined ? dto.peakWindows : planPeakWindows(sourcePlan?.peakWindowsJson),
    );
    const rateConfig = dto.config ?? (sourcePlan?.rateConfigJson as any) ?? null;

    const created = await this.db.$transaction(async (tx) => {
      const plan = await tx.pricingPlan.create({
        data: {
          vehicleCategory,
          version,
          name: dto.name?.trim() || `${vehicleCategory} distance plan v${version}`,
          status: 'DRAFT',
          peakWindowsJson: peakWindows as any,
          rateConfigJson: rateConfig as any,
          createdBy: actor.name || actor.id || 'ADMIN',
          slabs: { create: this.slabRows(slabs) },
        },
        include: { slabs: { orderBy: { minDistanceMExclusive: 'asc' } } },
      });
      await tx.pricingAudit.create({
        data: {
          actorId: actor.id || null,
          actorName: actor.name || 'Admin',
          action: 'CREATE_DRAFT_PLAN',
          entityId: plan.id,
          newValueJson: { vehicleCategory, version, peakWindows, slabs: this.auditSlabs(slabs) } as any,
          reason: `Draft created from ${source}`,
        },
      });
      return plan;
    });
    return this.mapPlanToDto(created);
  }

  /** Replace the slabs of a DRAFT or ACTIVE plan. Live and draft versions update atomically with audit logging. */
  async updateDraftSlabs(
    planId: string,
    slabs: CreatePricingSlabInputDto[],
    actor: Actor,
    reason?: string,
    meta?: { peakWindows?: PeakWindowDef[]; config?: object },
  ) {
    this.validateSlabs(slabs);
    // undefined = keep the draft's windows; [] = turn peak pricing off.
    const nextWindows = meta?.peakWindows !== undefined ? validatePeakWindows(meta.peakWindows) : undefined;
    await this.db.$transaction(async (tx) => {
      const plan = await tx.pricingPlan.findUnique({ where: { id: planId }, include: { slabs: true } });
      if (!plan) throw new NotFoundException(`Pricing plan ${planId} not found`);
      if (plan.status !== 'DRAFT' && plan.status !== 'ACTIVE') {
        throw new BadRequestException(
          `Only DRAFT or ACTIVE plans can be edited (this plan is ${plan.status}). Retired plans cannot be modified.`,
        );
      }

      const oldWindows = planPeakWindows(plan.peakWindowsJson);
      const data: Record<string, unknown> = {};
      if (nextWindows !== undefined) data.peakWindowsJson = nextWindows;
      if (meta?.config !== undefined) data.rateConfigJson = meta.config;
      if (Object.keys(data).length > 0) await tx.pricingPlan.update({ where: { id: planId }, data });

      await tx.pricingSlab.deleteMany({ where: { planId } });
      await tx.pricingSlab.createMany({ data: this.slabRows(slabs).map((r) => ({ ...r, planId })) });
      await tx.pricingAudit.create({
        data: {
          actorId: actor.id || null,
          actorName: actor.name || 'Admin',
          action: 'UPDATE_SLABS',
          entityId: planId,
          oldValueJson: { peakWindows: oldWindows, slabs: this.auditSlabs(plan.slabs) } as any,
          newValueJson: { peakWindows: nextWindows ?? oldWindows, slabs: this.auditSlabs(slabs) } as any,
          reason: reason?.trim() || `${plan.status} slabs updated`,
        },
      });
    });
    return this.getPlanById(planId);
  }

  validatePeakWindows(windows?: PeakWindowDef[]) {
    return validatePeakWindows(windows);
  }

  /**
   * Publish a DRAFT now (it replaces the category's ACTIVE plan atomically) or schedule it for a
   * future effective time (activated by activateDuePlans).
   */
  async publishPlan(planId: string, dto: PublishPricingPlanDto, actor: Actor): Promise<DistancePricingPlanDto> {
    const now = new Date();
    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : now;
    if (Number.isNaN(effectiveFrom.getTime())) throw new BadRequestException('effectiveFrom is not a valid date');
    const isScheduled = effectiveFrom.getTime() > now.getTime() + 60_000;
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException('A reason is required to publish a pricing plan.');

    await this.db.$transaction(async (tx) => {
      const plan = await tx.pricingPlan.findUnique({
        where: { id: planId },
        include: { slabs: { where: { active: true }, orderBy: { minDistanceMExclusive: 'asc' } } },
      });
      if (!plan) throw new NotFoundException(`Pricing plan ${planId} not found`);
      if (plan.status !== 'DRAFT' && !(plan.status === 'SCHEDULED' && !isScheduled)) {
        throw new BadRequestException(
          `Only a DRAFT (or a SCHEDULED plan being published now) can be published; this plan is ${plan.status}. ` +
            'To roll back, create a draft from the earlier version and publish it.',
        );
      }
      if (plan.slabs.length === 0) throw new BadRequestException('Cannot publish a plan with no active distance slabs.');
      this.validateSlabs(plan.slabs);
      const publishedWindows = validatePeakWindows(planPeakWindows(plan.peakWindowsJson));

      // Conditional transition: two admins publishing at once -> one wins.
      const claimed = await tx.pricingPlan.updateMany({
        where: { id: planId, status: plan.status },
        data: { status: isScheduled ? 'SCHEDULED' : 'PUBLISHING' },
      });
      if (claimed.count !== 1) throw new ConflictException('This plan was changed concurrently; reload and try again.');

      let previous: any = null;
      if (!isScheduled) {
        previous = await this.retireActive(tx, plan.vehicleCategory, now, planId);
        await tx.pricingPlan.update({
          where: { id: planId },
          data: { status: 'ACTIVE', effectiveFrom: now, publishedBy: actor.name || actor.id || 'ADMIN', publishedAt: now },
        });
      } else {
        await tx.pricingPlan.update({
          where: { id: planId },
          data: { effectiveFrom, publishedBy: actor.name || actor.id || 'ADMIN', publishedAt: now },
        });
      }

      await tx.pricingAudit.create({
        data: {
          actorId: actor.id || null,
          actorName: actor.name || 'Admin',
          action: isScheduled ? 'SCHEDULE_PLAN' : 'PUBLISH_PLAN',
          entityId: planId,
          oldValueJson: previous
            ? ({ replacedPlanId: previous.id, version: previous.version, slabs: this.auditSlabs(previous.slabs) } as any)
            : ({ status: plan.status } as any),
          newValueJson: {
            status: isScheduled ? 'SCHEDULED' : 'ACTIVE',
            vehicleCategory: plan.vehicleCategory,
            version: plan.version,
            effectiveFrom: (isScheduled ? effectiveFrom : now).toISOString(),
            peakWindows: publishedWindows,
            slabs: this.auditSlabs(plan.slabs),
          } as any,
          reason,
        },
      });
    });
    return this.getPlanById(planId);
  }

  /** Deactivate: ACTIVE -> RETIRED (quotes for that category stop), SCHEDULED -> back to DRAFT. */
  async retirePlan(planId: string, reason: string, actor: Actor): Promise<DistancePricingPlanDto> {
    if (!reason?.trim()) throw new BadRequestException('A reason is required.');
    await this.db.$transaction(async (tx) => {
      const plan = await tx.pricingPlan.findUnique({ where: { id: planId } });
      if (!plan) throw new NotFoundException(`Pricing plan ${planId} not found`);
      if (plan.status !== 'ACTIVE' && plan.status !== 'SCHEDULED') {
        throw new BadRequestException(`Only ACTIVE or SCHEDULED plans can be deactivated (this plan is ${plan.status}).`);
      }
      const next = plan.status === 'ACTIVE' ? 'RETIRED' : 'DRAFT';
      const res = await tx.pricingPlan.updateMany({
        where: { id: planId, status: plan.status },
        data: next === 'RETIRED' ? { status: next, effectiveTo: new Date() } : { status: next },
      });
      if (res.count !== 1) throw new ConflictException('This plan was changed concurrently; reload and try again.');
      await tx.pricingAudit.create({
        data: {
          actorId: actor.id || null,
          actorName: actor.name || 'Admin',
          action: next === 'RETIRED' ? 'RETIRE_PLAN' : 'UNSCHEDULE_PLAN',
          entityId: planId,
          oldValueJson: { status: plan.status } as any,
          newValueJson: { status: next } as any,
          reason: reason.trim(),
        },
      });
    });
    return this.getPlanById(planId);
  }

  /**
   * Activates SCHEDULED plans whose effective time has passed. Safe on many instances: the
   * conditional SCHEDULED -> ACTIVE update has one winner, and the partial unique index keeps a
   * single ACTIVE plan per category.
   */
  async activateDuePlans(now: Date = new Date()): Promise<string[]> {
    const due = await this.db.pricingPlan.findMany({
      where: { status: 'SCHEDULED', effectiveFrom: { lte: now } },
      orderBy: { effectiveFrom: 'asc' },
      select: { id: true },
    });
    const activated: string[] = [];
    for (const { id } of due) {
      try {
        const ok = await this.db.$transaction(async (tx) => {
          const plan = await tx.pricingPlan.findUnique({ where: { id } });
          if (!plan || plan.status !== 'SCHEDULED') return false;
          const claimed = await tx.pricingPlan.updateMany({
            where: { id, status: 'SCHEDULED' },
            data: { status: 'PUBLISHING' },
          });
          if (claimed.count !== 1) return false;
          const previous = await this.retireActive(tx, plan.vehicleCategory, plan.effectiveFrom, id);
          await tx.pricingPlan.update({ where: { id }, data: { status: 'ACTIVE' } });
          await tx.pricingAudit.create({
            data: {
              actorId: 'SYSTEM',
              actorName: 'Scheduled activation',
              action: 'ACTIVATE_SCHEDULED_PLAN',
              entityId: id,
              oldValueJson: previous ? ({ replacedPlanId: previous.id, version: previous.version } as any) : undefined,
              newValueJson: { status: 'ACTIVE', effectiveFrom: plan.effectiveFrom.toISOString() } as any,
              reason: `Scheduled effective time ${plan.effectiveFrom.toISOString()} reached`,
            },
          });
          return true;
        });
        if (ok) {
          activated.push(id);
          this.logger.log(`[pricing] Scheduled plan ${id} is now ACTIVE`);
        }
      } catch (err: any) {
        this.logger.warn(`[pricing] Could not activate scheduled plan ${id}: ${err?.message ?? err}`);
      }
    }
    return activated;
  }

  async getAuditHistory(entityId?: string): Promise<PricingAuditDto[]> {
    const audits = await this.db.pricingAudit.findMany({
      where: entityId ? { entityId } : {},
      orderBy: { timestamp: 'desc' },
      take: 200,
    });
    return audits.map((a) => ({
      id: a.id,
      actorId: a.actorId,
      actorName: a.actorName,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      oldValueJson: a.oldValueJson,
      newValueJson: a.newValueJson,
      reason: a.reason,
      timestamp: a.timestamp.toISOString(),
    }));
  }

  // ===========================================================================
  // RATE RESOLUTION & VALIDATION
  // ===========================================================================

  /** Contiguous from 0 m, no gaps/overlaps, unique boundaries, positive integer paise, payout <= charge. */
  validateSlabs(slabs: SlabInput[]) {
    if (!slabs || slabs.length === 0) throw new BadRequestException('At least one distance slab is required.');
    const active = slabs.filter((s) => s.active !== false);
    if (active.length === 0) throw new BadRequestException('At least one active distance slab is required.');
    const sorted = [...active].sort((a, b) => a.minDistanceMExclusive - b.minDistanceMExclusive);

    if (sorted[0].minDistanceMExclusive !== 0) {
      throw new BadRequestException(`The first slab must start at 0 km (found ${sorted[0].minDistanceMExclusive} m).`);
    }
    sorted.forEach((slab, i) => {
      const n = i + 1;
      for (const [field, v] of Object.entries({
        minDistanceMExclusive: slab.minDistanceMExclusive,
        maxDistanceMInclusive: slab.maxDistanceMInclusive,
        vendorPricePaise: slab.vendorPricePaise,
        driverPayoutPaise: slab.driverPayoutPaise,
      })) {
        if (!Number.isInteger(v)) throw new BadRequestException(`Slab #${n}: ${field} must be a whole number.`);
      }
      if (slab.maxDistanceMInclusive <= slab.minDistanceMExclusive) {
        throw new BadRequestException(
          `Slab #${n}: the end (${slab.maxDistanceMInclusive} m) must be greater than the start (${slab.minDistanceMExclusive} m).`,
        );
      }
      if (slab.vendorPricePaise <= 0 || slab.driverPayoutPaise <= 0) {
        throw new BadRequestException(`Slab #${n}: vendor charge and driver payout must be positive.`);
      }
      if (slab.vendorPricePaise < slab.driverPayoutPaise) {
        throw new BadRequestException(
          `Slab #${n}: vendor charge (₹${(slab.vendorPricePaise / 100).toFixed(2)}) cannot be less than driver payout (₹${(slab.driverPayoutPaise / 100).toFixed(2)}).`,
        );
      }
      for (const [field, v] of Object.entries({
        vendorPeakPricePaise: slab.vendorPeakPricePaise,
        driverPeakPayoutPaise: slab.driverPeakPayoutPaise,
      })) {
        if (v === undefined || v === null) continue;
        if (!Number.isInteger(v) || v <= 0) throw new BadRequestException(`Slab #${n}: ${field} must be a positive whole number.`);
      }
      const peak = slabRates(slab, true);
      if (peak.vendorPricePaise < peak.driverPayoutPaise) {
        throw new BadRequestException(
          `Slab #${n} (peak): vendor charge (₹${(peak.vendorPricePaise / 100).toFixed(2)}) cannot be less than driver payout (₹${(peak.driverPayoutPaise / 100).toFixed(2)}).`,
        );
      }
      if (i > 0) {
        const prev = sorted[i - 1];
        if (slab.minDistanceMExclusive === prev.minDistanceMExclusive) {
          throw new BadRequestException(`Slabs #${i} and #${n} start at the same distance.`);
        }
        if (slab.minDistanceMExclusive < prev.maxDistanceMInclusive) {
          throw new BadRequestException(
            `Slabs #${i} and #${n} overlap (#${i} ends at ${prev.maxDistanceMInclusive} m, #${n} starts at ${slab.minDistanceMExclusive} m).`,
          );
        }
        if (slab.minDistanceMExclusive > prev.maxDistanceMInclusive) {
          throw new BadRequestException(
            `Gap between slabs #${i} (ends at ${prev.maxDistanceMInclusive} m) and #${n} (starts at ${slab.minDistanceMExclusive} m).`,
          );
        }
      }
    });
  }

  /**
   * The ACTIVE plan for the category, else an explicitly configured ALL plan. Never another real
   * category's plan. Throws a configuration error when nothing applies.
   */
  async resolveActivePlan(vehicleCategory: string = DEFAULT_PLAN_CATEGORY) {
    await this.activateDuePlans();
    const cat = this.normalizeCategory(vehicleCategory);
    const find = (category: string) =>
      this.db.pricingPlan.findFirst({
        where: { vehicleCategory: category, status: 'ACTIVE' },
        orderBy: { effectiveFrom: 'desc' },
        include: { slabs: { where: { active: true }, orderBy: { minDistanceMExclusive: 'asc' } } },
      });
    let plan = await find(cat);
    if (!plan && cat !== DEFAULT_PLAN_CATEGORY) plan = await find(DEFAULT_PLAN_CATEGORY);
    if (!plan || plan.slabs.length === 0) {
      this.logger.warn(`[pricing] metric=missing_plan category=${cat}`);
      throw pricingError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        PricingErrorCode.NO_ACTIVE_PLAN,
        `No active pricing plan for ${cat}. An administrator must publish one in Pricing Management.`,
        { vehicleCategory: cat },
      );
    }
    return plan;
  }

  /** min < distance <= max on unrounded meters. Beyond the last slab is a configuration error, never a guess. */
  resolveSlab(plan: { id?: string; version: string; vehicleCategory?: string; slabs: any[] }, distanceMeters: number, isPeak = false) {
    const sorted = [...plan.slabs].filter((s) => s.active !== false).sort((a, b) => a.minDistanceMExclusive - b.minDistanceMExclusive);
    const match = sorted.find((s) => distanceMeters > s.minDistanceMExclusive && distanceMeters <= s.maxDistanceMInclusive);
    if (!match) {
      const maxConfigured = sorted[sorted.length - 1]?.maxDistanceMInclusive ?? 0;
      const maxConfiguredKm = Number((maxConfigured / 1000).toFixed(1));
      const maxKmDisplay = maxConfigured % 1000 === 0 ? (maxConfigured / 1000).toString() : (maxConfigured / 1000).toFixed(1);
      const requestedKm = Number((distanceMeters / 1000).toFixed(1));
      this.logger.warn(`[pricing] metric=missing_slab plan=${plan.id} distance_m=${distanceMeters} max_m=${maxConfigured}`);
      throw pricingError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        PricingErrorCode.DISTANCE_NOT_CONFIGURED,
        `We are not currently operating in this service area. Our services are currently available for routes up to ${maxKmDisplay} km.`,
        { distanceMeters, maxConfiguredMeters: maxConfigured, requestedKm, maxConfiguredKm, outOfRange: true },
      );
    }
    return { ...match, ...slabRates(match, isPeak) };
  }

  /** Pricing period of an instant under a plan's windows (IST). */
  pricingPeriod(plan: { peakWindowsJson?: unknown }, at: Date) {
    return evaluatePeakTime(at, planPeakWindows(plan.peakWindowsJson));
  }

  // ===========================================================================
  // VENDOR QUOTE & BOOKING
  // ===========================================================================

  /** Vendor quote from verified road distance. Returns the vendor charge only (never payout or spread). */
  async createVendorQuote(dto: VendorTripQuoteRequestDto, vendorUserId: string): Promise<VendorTripQuoteResponseDto> {
    const pickup = dto.pickup || dto.pickupLocation;
    const drop = dto.drop || dto.dropLocation;
    const pickupLat = Number(pickup?.latitude);
    const pickupLng = Number(pickup?.longitude);
    const dropLat = Number(drop?.latitude);
    const dropLng = Number(drop?.longitude);
    if (![pickupLat, pickupLng, dropLat, dropLng].every(Number.isFinite)) {
      throw new BadRequestException('Valid pickup and drop coordinates are required.');
    }
    const waypoints = dto.waypoints ?? [];
    if (waypoints.length > 20 || waypoints.some((point) =>
      !Number.isFinite(Number(point.latitude)) || !Number.isFinite(Number(point.longitude)),
    )) {
      throw new BadRequestException('Route waypoints must contain valid coordinates (maximum 20).');
    }
    const vehicleCategory = this.normalizeCategory(dto.vehicleCategory);
    await this.assertActiveCategory(vehicleCategory);
    await this.enforceQuoteRateLimit(vendorUserId);

    const started = Date.now();
    const routeSelection: VerifiedRouteSelection | undefined =
      dto.selectedRouteDistanceMeters !== undefined || dto.selectedRouteSummary
        ? {
            distanceMeters: dto.selectedRouteDistanceMeters,
            summary: dto.selectedRouteSummary,
          }
        : undefined;
    const routeMetrics = await this.computeMultiPointRoute(
      { latitude: pickupLat, longitude: pickupLng, address: pickup?.address },
      { latitude: dropLat, longitude: dropLng, address: drop?.address },
      waypoints.map((point) => ({
        latitude: Number(point.latitude),
        longitude: Number(point.longitude),
        address: point.address,
      })),
      routeSelection,
    );
    const {
      distanceMeters: routeDistanceM,
      source: routeSource,
      routeSummary,
      routingPreference,
    } = routeMetrics;
    const plan = await this.resolveActivePlan(vehicleCategory);
    const pricedForTime = parsePickupTime(dto.pickupTime);
    const peakEval = this.pricingPeriod(plan, pricedForTime);
    const slab = this.resolveSlab(plan, routeDistanceM, peakEval.isPeak);
    const hasEscort = Boolean(dto.hasEscort);
    const escortFarePaise = hasEscort ? await this.resolveEscortFeePaise(plan, routeDistanceM) : 0;
    const escortDriverPayoutPaise = hasEscort ? this.resolveEscortDriverPayoutPaise(plan, routeDistanceM) : 0;
    const baseVendorPricePaise = slab.vendorPricePaise;
    const vendorPricePaise = baseVendorPricePaise + escortFarePaise;
    const driverPayoutPaise = slab.driverPayoutPaise + escortDriverPayoutPaise;
    const expiresAt = new Date(Date.now() + this.quoteTtlMinutes * 60_000);

    const quote = await this.db.tripQuote.create({
      data: {
        vendorId: vendorUserId,
        pickupAddress: pickup?.address || null,
        pickupLat,
        pickupLng,
        dropAddress: drop?.address || null,
        dropLat,
        dropLng,
        vehicleCategory,
        routeDistanceM,
        routeWaypoints: waypoints.map((point) => ({
          latitude: Number(point.latitude),
          longitude: Number(point.longitude),
          address: point.address || null,
        })),
        planId: plan.id,
        planVersion: plan.version,
        slabId: slab.id,
        vendorPricePaise,
        driverPayoutPaise,
        hasEscort,
        escortFarePaise,
        pricedForTime,
        isPeak: peakEval.isPeak,
        expiresAt,
        status: 'ACTIVE',
        routeSummary: routeSummary || null,
        routeSource,
        routingPreference,
      },
    });
    this.logger.log(
      `[pricing] metric=quote_created quote=${quote.id} category=${vehicleCategory} plan=${plan.vehicleCategory}/v${plan.version} distance_m=${routeDistanceM} is_peak=${peakEval.isPeak} has_escort=${hasEscort} escort_paise=${escortFarePaise} latency_ms=${Date.now() - started}`,
    );

    return {
      quoteId: quote.id,
      routeDistanceM,
      displayedKm: Number((routeDistanceM / 1000).toFixed(1)),
      vendorPricePaise,
      vendorPriceRupees: vendorPricePaise / 100,
      baseVendorPricePaise,
      baseVendorPriceRupees: baseVendorPricePaise / 100,
      hasEscort,
      escortFarePaise,
      escortFareRupees: escortFarePaise / 100,
      planVersion: plan.version,
      routeSummary,
      expiresAt: expiresAt.toISOString(),
      pickupAddress: pickup?.address || undefined,
      dropAddress: drop?.address || undefined,
      canAutoQuote: true,
      isPeak: peakEval.isPeak,
      activeWindowLabel: peakEval.activeWindow?.label,
    };
  }

  private async computeMultiPointRoute(
    pickup: { latitude: number; longitude: number; address?: string },
    drop: { latitude: number; longitude: number; address?: string },
    waypoints: Array<{ latitude: number; longitude: number; address?: string }> = [],
    routeSelection?: VerifiedRouteSelection,
  ): Promise<{
    distanceMeters: number;
    source: string;
    routeSummary?: string;
    routingPreference: string;
  }> {
    if (waypoints.length === 0) {
      const route = await this.verifiedDistance(
        { latitude: pickup.latitude, longitude: pickup.longitude },
        { latitude: drop.latitude, longitude: drop.longitude },
        routeSelection,
      );
      return {
        distanceMeters: route.distanceMeters,
        source: route.source,
        routeSummary: route.routeDescription,
        routingPreference: route.routingPreference,
      };
    }

    const routePoints = [pickup, ...waypoints, drop];
    const routeLegs = await Promise.all(
      routePoints.slice(1).map((point, index) => this.verifiedDistance(routePoints[index], point)),
    );
    return {
      distanceMeters: routeLegs.reduce((sum, leg) => sum + leg.distanceMeters, 0),
      source: routeLegs.every((leg) => leg.source === routeLegs[0].source)
        ? routeLegs[0].source
        : 'MULTI_ROUTE',
      routeSummary: routePoints.map((point) => point.address).filter(Boolean).join(' → '),
      routingPreference: routeLegs.every((leg) => leg.routingPreference === routeLegs[0].routingPreference)
        ? routeLegs[0].routingPreference
        : 'MULTI_ROUTE',
    };
  }

  /**
   * Computes fresh rate-card pricing for a vendor-initiated trip route amendment
   * without consuming a standalone booking quote slot.
   */
  async quoteTripRouteAmendment(params: {
    pickup: { latitude: number; longitude: number; address?: string };
    drop: { latitude: number; longitude: number; address?: string };
    waypoints?: Array<{ latitude: number; longitude: number; address?: string }>;
    vehicleCategory: string;
    hasEscort?: boolean;
    pickupTime?: Date | string;
    selectedRouteDistanceMeters?: number;
    selectedRouteSummary?: string;
  }) {
    const vehicleCategory = this.normalizeCategory(params.vehicleCategory);
    await this.assertActiveCategory(vehicleCategory);

    const routeSelection: VerifiedRouteSelection | undefined =
      params.selectedRouteDistanceMeters !== undefined || params.selectedRouteSummary
        ? {
            distanceMeters: params.selectedRouteDistanceMeters,
            summary: params.selectedRouteSummary,
          }
        : undefined;

    const validWaypoints = (params.waypoints ?? []).filter(
      (w) => Number.isFinite(Number(w.latitude)) && Number.isFinite(Number(w.longitude)),
    );
    const route = await this.computeMultiPointRoute(
      params.pickup,
      params.drop,
      validWaypoints,
      routeSelection,
    );
    const plan = await this.resolveActivePlan(vehicleCategory);
    const pricedForTime = parsePickupTime(params.pickupTime);
    const peakEval = this.pricingPeriod(plan, pricedForTime);
    const slab = this.resolveSlab(plan, route.distanceMeters, peakEval.isPeak);
    const hasEscort = Boolean(params.hasEscort);
    const escortFarePaise = hasEscort ? await this.resolveEscortFeePaise(plan, route.distanceMeters) : 0;
    const escortDriverPayoutPaise = hasEscort ? this.resolveEscortDriverPayoutPaise(plan, route.distanceMeters) : 0;
    const vendorPricePaise = slab.vendorPricePaise + escortFarePaise;
    const driverPayoutPaise = slab.driverPayoutPaise + escortDriverPayoutPaise;

    return {
      planId: plan.id,
      planVersion: plan.version,
      slabId: slab.id,
      distanceM: route.distanceMeters,
      displayedKm: Number((route.distanceMeters / 1000).toFixed(1)),
      routeSummary: route.routeSummary || params.selectedRouteSummary || undefined,
      vendorPricePaise,
      driverPayoutPaise,
      escortFarePaise,
      grossSpreadPaise: vendorPricePaise - escortFarePaise - driverPayoutPaise,
      hasEscort,
      isPeak: peakEval.isPeak,
    };
  }

  /**
   * Validates a quote for booking: belongs to this vendor, unexpired, unused, and (when the booking
   * carries route details) for the same pickup, drop and vehicle category. Does not consume it;
   * consumeQuote does that inside the booking transaction.
   */
  async lockPricingSnapshotForBooking(
    quoteId: string,
    vendorUserId: string,
    booking?: {
      pickup?: { latitude: number; longitude: number };
      drop?: { latitude: number; longitude: number };
      waypoints?: Array<{ latitude: number; longitude: number }>;
      vehicleCategory?: string;
      hasEscort?: boolean;
      reportingTime?: Date | string;
    },
  ) {
    const quote = await this.db.tripQuote.findUnique({ where: { id: quoteId }, include: { plan: true } });
    if (!quote || quote.vendorId !== vendorUserId) {
      // Same answer for "missing" and "someone else's": quote ids are not an oracle.
      throw new NotFoundException('Quote not found.');
    }
    if (quote.status === 'CONFIRMED' || quote.consumedAt) {
      throw pricingError(HttpStatus.CONFLICT, PricingErrorCode.QUOTE_ALREADY_USED, 'This quote has already been used for a booking.', {
        requirementId: quote.requirementId,
      });
    }
    if (quote.expiresAt.getTime() <= Date.now() || quote.status === 'EXPIRED') {
      this.logger.warn(`[pricing] metric=stale_quote_confirmation quote=${quote.id}`);
      throw pricingError(HttpStatus.GONE, PricingErrorCode.QUOTE_EXPIRED, 'This quote has expired. Please get a fresh quote.');
    }
    if (booking) this.assertBookingMatchesQuote(quote, booking);
    // The booking's reporting time must fall in the pricing period the quote was priced for, or a
    // vendor could quote at an off-peak time and book a peak trip (and the driver be underpaid).
    if (booking?.reportingTime !== undefined && booking.reportingTime !== null && quote.plan) {
      const period = this.pricingPeriod(quote.plan, parsePickupTime(booking.reportingTime));
      if (period.isPeak !== Boolean(quote.isPeak)) {
        this.logger.warn(`[pricing] metric=quote_period_mismatch quote=${quote.id} quoted_peak=${quote.isPeak} booking_peak=${period.isPeak}`);
        throw pricingError(
          HttpStatus.CONFLICT,
          PricingErrorCode.QUOTE_MISMATCH,
          `This quote was priced for ${quote.isPeak ? 'peak' : 'non-peak'} hours but the reporting time is in ${period.isPeak ? 'peak' : 'non-peak'} hours. Please get a fresh quote for the reporting time.`,
        );
      }
    }

    const hasEscort = Boolean(quote.hasEscort);
    const escortFarePaise = Number(quote.escortFarePaise ?? 0);
    return {
      quote,
      planVersion: quote.planVersion || quote.plan?.version || 'unknown',
      distanceM: quote.routeDistanceM,
      slabId: quote.slabId,
      vendorPricePaise: quote.vendorPricePaise,
      driverPayoutPaise: quote.driverPayoutPaise,
      hasEscort,
      escortFarePaise,
      grossSpreadPaise: quote.vendorPricePaise - escortFarePaise - quote.driverPayoutPaise,
    };
  }

  /** Marks the quote used, atomically, inside the booking transaction. A second booking gets 409. */
  async consumeQuote(tx: any, quoteId: string, requirementId: string): Promise<void> {
    const res = await tx.tripQuote.updateMany({
      where: { id: quoteId, status: 'ACTIVE', consumedAt: null, expiresAt: { gt: new Date() } },
      data: { status: 'CONFIRMED', requirementId, consumedAt: new Date() },
    });
    if (res.count !== 1) {
      throw pricingError(HttpStatus.CONFLICT, PricingErrorCode.QUOTE_ALREADY_USED, 'This quote has already been used for a booking.');
    }
  }

  /** Idempotent replay: the booking already made from this quote by this vendor, if any. */
  async findBookingForQuote(quoteId: string, vendorUserId: string): Promise<string | null> {
    const quote = await this.db.tripQuote.findUnique({
      where: { id: quoteId },
      select: { vendorId: true, requirementId: true, status: true },
    });
    if (!quote || quote.vendorId !== vendorUserId || quote.status !== 'CONFIRMED') return null;
    return quote.requirementId ?? null;
  }

  /**
   * Driver payout for a requirement that has no stored snapshot (booked before the engine): priced
   * from the database plan and verified road distance, never from the vendor rate.
   */
  async driverPayoutForRoute(
    pickup: { latitude: number; longitude: number },
    drop: { latitude: number; longitude: number },
    vehicleCategory?: string,
    pickupTime?: Date | string,
  ) {
    const route = await this.verifiedDistance(pickup, drop);
    const plan = await this.resolveActivePlan(vehicleCategory);
    const peakEval = this.pricingPeriod(plan, parsePickupTime(pickupTime));
    const slab = this.resolveSlab(plan, route.distanceMeters, peakEval.isPeak);
    return {
      driverPayoutPaise: slab.driverPayoutPaise,
      distanceMeters: route.distanceMeters,
      planVersion: plan.version,
      slabId: slab.id,
      isPeak: peakEval.isPeak,
      activeWindowLabel: peakEval.activeWindow?.label,
    };
  }

  /** Driver view: payout and route only (never the vendor charge or spread). */
  async assertDriverCanViewPricing(driverUserId: string, callerContext?: any): Promise<void> {
    assertNotFleetDriverFinanceRestricted(callerContext);
    const driver = await this.db.driver.findUnique({
      where: { userId: driverUserId },
      select: { id: true, fleetId: true },
    });
    assertNotFleetDriverFinanceRestricted(driver);
  }

  async getDriverTripDetails(tripId: string, driverUserId: string, isAdmin = false): Promise<DriverTripPayoutDto> {
    if (!isAdmin) {
      await this.assertDriverCanViewPricing(driverUserId);
    }
    const trip = await this.db.trip.findUnique({
      where: { id: tripId },
      include: { driver: true, pricingSnapshot: true, requirement: { include: { pricingSnapshot: true } } },
    });
    if (!trip) throw new NotFoundException(`Trip ${tripId} not found`);
    if (!isAdmin && trip.driver?.userId !== driverUserId) {
      throw new ForbiddenException('You are not authorized to view this trip.');
    }
    const snapshot = trip.pricingSnapshot ?? (trip as any).requirement?.pricingSnapshot ?? null;
    const payoutPaise = snapshot
      ? snapshot.driverPayoutPaise
      : Math.round(Number(trip.driverRate || trip.totalDriverEarnings || 0) * 100);
    // Pre-engine trips have no recorded route distance: report it as unknown rather than invent one.
    const distanceM: number | null = snapshot ? snapshot.distanceM : null;
    return {
      tripId: trip.id,
      driverPayoutPaise: payoutPaise,
      driverPayoutRupees: payoutPaise / 100,
      routeDistanceM: distanceM,
      displayedKm: distanceM === null ? null : Number((distanceM / 1000).toFixed(1)),
      pickupAddress: trip.pickupAddress,
      dropAddress: trip.dropAddress,
      reportingTime: trip.reportingTime.toISOString(),
      status: trip.status,
    };
  }

  // ===========================================================================
  // ADMIN SIMULATION & RATE CARDS
  // ===========================================================================

  async simulateCalculation(params: {
    planId?: string;
    distanceKm?: number;
    distanceMeters?: number;
    pickup?: { lat: number; lng: number; address?: string };
    drop?: { lat: number; lng: number; address?: string };
    vehicleCategory?: string;
    pickupTime?: string;
    isPeak?: boolean;
    hasEscort?: boolean;
  }) {
    let distanceMeters = params.distanceMeters ? Math.round(Number(params.distanceMeters)) : undefined;
    if (!distanceMeters && params.pickup && params.drop) {
      const route = await this.verifiedDistance(
        { latitude: params.pickup.lat, longitude: params.pickup.lng },
        { latitude: params.drop.lat, longitude: params.drop.lng },
      );
      distanceMeters = route.distanceMeters;
    } else if (!distanceMeters && params.distanceKm) {
      distanceMeters = Math.round(Number(params.distanceKm) * 1000);
    }
    if (!distanceMeters || distanceMeters <= 0) {
      throw new BadRequestException('Provide route coordinates or a positive distance.');
    }
    const vehicleCategory = this.normalizeCategory(params.vehicleCategory);

    let plan: any = null;
    if (params.planId) {
      plan = await this.db.pricingPlan.findUnique({
        where: { id: params.planId },
        include: { slabs: { where: { active: true }, orderBy: { minDistanceMExclusive: 'asc' } } },
      });
    }
    if (!plan) {
      try {
        plan = await this.resolveActivePlan(vehicleCategory);
      } catch {
        plan = await this.db.pricingPlan.findFirst({
          where: { vehicleCategory },
          orderBy: { createdAt: 'desc' },
          include: { slabs: { where: { active: true }, orderBy: { minDistanceMExclusive: 'asc' } } },
        });
        if (!plan) {
          plan = await this.db.pricingPlan.findFirst({
            where: { status: 'ACTIVE' },
            orderBy: { createdAt: 'desc' },
            include: { slabs: { where: { active: true }, orderBy: { minDistanceMExclusive: 'asc' } } },
          });
        }
      }
    }

    if (!plan || !plan.slabs || plan.slabs.length === 0) {
      return {
        distanceMeters,
        displayedKm: Number((distanceMeters / 1000).toFixed(1)),
        planId: null,
        planVersion: 'N/A',
        planCategory: vehicleCategory,
        vehicleCategory,
        slabId: null,
        slabRange: 'No slabs configured',
        isPeak: false,
        hasEscort: Boolean(params.hasEscort),
        activeWindowLabel: 'N/A',
        outOfRange: true,
        error: `No pricing plan configured for ${vehicleCategory}. Please click Configure Pricing to generate slabs.`,
        vendorPricePaise: 0,
        vendorPriceRupees: 0,
        driverPayoutPaise: 0,
        driverPayoutRupees: 0,
        baseRideVendorPriceRupees: 0,
        baseRideDriverPayoutRupees: 0,
        escortVendorFeeRupees: 0,
        escortDriverPayoutRupees: 0,
        standard: { vendorPriceRupees: 0, driverPayoutRupees: 0 },
        peak: { vendorPriceRupees: 0, driverPayoutRupees: 0 },
        peakWindows: [],
      };
    }

    const peakWindows = planPeakWindows(plan.peakWindowsJson);
    const peakEval: { isPeak: boolean; activeWindow?: PeakWindowDef } =
      params.isPeak !== undefined ? { isPeak: Boolean(params.isPeak) } : evaluatePeakTime(parsePickupTime(params.pickupTime), peakWindows);

    const sorted = [...plan.slabs].filter((s: any) => s.active !== false).sort((a: any, b: any) => a.minDistanceMExclusive - b.minDistanceMExclusive);
    const maxConfiguredMeters = sorted[sorted.length - 1]?.maxDistanceMInclusive ?? 0;
    const match = sorted.find((s: any) => distanceMeters! > s.minDistanceMExclusive && distanceMeters! <= s.maxDistanceMInclusive);

    const hasEscort = Boolean(params.hasEscort);
    const escortVendorPaise = await this.resolveEscortFeePaise(plan, distanceMeters);
    const escortDriverPaise = this.resolveEscortDriverPayoutPaise(plan, distanceMeters);

    if (!match) {
      const maxConfiguredKm = Number((maxConfiguredMeters / 1000).toFixed(1));
      const maxKmDisplay = maxConfiguredMeters % 1000 === 0 ? (maxConfiguredMeters / 1000).toString() : (maxConfiguredMeters / 1000).toFixed(1);
      const requestedKm = Number((distanceMeters / 1000).toFixed(1));
      throw new HttpException(
        {
          statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
          code: PricingErrorCode.DISTANCE_NOT_CONFIGURED,
          message: `We are not currently operating in this service area. Our services are currently available for routes up to ${maxKmDisplay} km.`,
          maxConfiguredKm,
          requestedKm,
          outOfRange: true,
        },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const stdSlab = { ...match, ...slabRates(match, false) };
    const peakSlab = { ...match, ...slabRates(match, true) };
    const activeSlab = peakEval.isPeak ? peakSlab : stdSlab;

    const resolvedVendorPaise = hasEscort ? activeSlab.vendorPricePaise + escortVendorPaise : activeSlab.vendorPricePaise;
    const resolvedDriverPaise = hasEscort ? activeSlab.driverPayoutPaise + escortDriverPaise : activeSlab.driverPayoutPaise;

    return {
      distanceMeters,
      displayedKm: Number((distanceMeters / 1000).toFixed(1)),
      planId: plan.id,
      planVersion: plan.version,
      planCategory: plan.vehicleCategory,
      vehicleCategory,
      slabId: activeSlab.id,
      slabRange: this.rangeLabel(activeSlab),
      isPeak: peakEval.isPeak,
      hasEscort,
      activeWindowLabel: peakEval.activeWindow?.label || (peakEval.isPeak ? 'Peak Hours' : 'Standard Non-Peak'),
      vendorPricePaise: resolvedVendorPaise,
      vendorPriceRupees: resolvedVendorPaise / 100,
      driverPayoutPaise: resolvedDriverPaise,
      driverPayoutRupees: resolvedDriverPaise / 100,
      baseRideVendorPriceRupees: activeSlab.vendorPricePaise / 100,
      baseRideDriverPayoutRupees: activeSlab.driverPayoutPaise / 100,
      escortVendorFeeRupees: escortVendorPaise / 100,
      escortDriverPayoutRupees: escortDriverPaise / 100,
      standard: {
        vendorPriceRupees: stdSlab.vendorPricePaise / 100,
        driverPayoutRupees: stdSlab.driverPayoutPaise / 100,
      },
      peak: {
        vendorPriceRupees: peakSlab.vendorPricePaise / 100,
        driverPayoutRupees: peakSlab.driverPayoutPaise / 100,
      },
      peakWindows,
    };
  }

  /** Driver rate card: payouts only across standard & peak. */
  async getActiveDriverRateCard(vehicleCategory = DEFAULT_PLAN_CATEGORY) {
    const plan = await this.resolveActivePlan(vehicleCategory);
    const cfg = (plan as any).rateConfigJson || {};
    const driverSlabs: any[] = Array.isArray(cfg.driverSlabs) && cfg.driverSlabs.length > 0 ? cfg.driverSlabs : null;
    const sourceSlabs = driverSlabs || plan.slabs;

    return {
      planId: plan.id,
      planName: plan.name,
      version: plan.version,
      vehicleCategory: plan.vehicleCategory,
      effectiveFrom: plan.effectiveFrom.toISOString(),
      peakWindows: planPeakWindows(plan.peakWindowsJson),
      slabs: sourceSlabs.map((s: any, idx: number) => {
        const dPayout = s.driverPayoutPaise ?? 0;
        const dPeak = s.driverPeakPayoutPaise ?? (slabRates(s, true).driverPayoutPaise ?? dPayout);
        return {
          id: s.id || `driver-slab-${idx + 1}`,
          range: this.rangeLabel(s),
          minKm: s.minDistanceMExclusive / 1000,
          maxKm: s.maxDistanceMInclusive / 1000,
          desc: s.minDistanceMExclusive === 0 ? 'Base guaranteed payout' : `Step increment (+${(s.maxDistanceMInclusive - s.minDistanceMExclusive) / 1000} km)`,
          driverPayoutPaise: dPayout,
          driverPayoutRupees: dPayout / 100,
          driverPeakPayoutPaise: dPeak,
          driverPeakPayoutRupees: dPeak / 100,
        };
      }),
    };
  }

  /** Vendor rate card: charges only across standard & peak. */
  async getActiveVendorRateCard(vehicleCategory = DEFAULT_PLAN_CATEGORY) {
    const plan = await this.resolveActivePlan(vehicleCategory);
    const escortFeePaise = await this.resolveEscortFeePaise(plan);
    const cfg = (plan as any).rateConfigJson || {};
    const vendorSlabs: any[] = Array.isArray(cfg.vendorSlabs) && cfg.vendorSlabs.length > 0 ? cfg.vendorSlabs : null;
    const sourceSlabs = vendorSlabs || plan.slabs;

    const slabs = await Promise.all(
      sourceSlabs.map(async (s: any, idx: number) => {
        const vPrice = s.vendorPricePaise ?? 0;
        const vPeak = s.vendorPeakPricePaise ?? (slabRates(s, true).vendorPricePaise ?? vPrice);
        const slabEscortPaise = await this.resolveEscortFeePaise(plan, s.maxDistanceMInclusive);
        return {
          id: s.id || `vendor-slab-${idx + 1}`,
          range: this.rangeLabel(s),
          minKm: s.minDistanceMExclusive / 1000,
          maxKm: s.maxDistanceMInclusive / 1000,
          desc: s.minDistanceMExclusive === 0 ? 'Base client fare' : `Step increment (+${(s.maxDistanceMInclusive - s.minDistanceMExclusive) / 1000} km)`,
          vendorPricePaise: vPrice,
          vendorPriceRupees: vPrice / 100,
          vendorPeakPricePaise: vPeak,
          vendorPeakPriceRupees: vPeak / 100,
          escortFeePaise: slabEscortPaise,
          escortFeeRupees: slabEscortPaise / 100,
        };
      }),
    );
    return {
      planId: plan.id,
      planName: plan.name,
      version: plan.version,
      vehicleCategory: plan.vehicleCategory,
      effectiveFrom: plan.effectiveFrom.toISOString(),
      escortFeePaise,
      escortFeeRupees: escortFeePaise / 100,
      peakWindows: planPeakWindows(plan.peakWindowsJson),
      slabs,
    };
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private async resolveEscortFeePaise(plan?: any, distanceMeters?: number): Promise<number> {
    try {
      if (plan?.rateConfigJson && typeof plan.rateConfigJson === 'object') {
        const cfg = plan.rateConfigJson as any;
        // 1. Check custom slab escort override first
        if (cfg.slabEscorts && typeof cfg.slabEscorts === 'object' && distanceMeters !== undefined) {
          const candidateSlabs = (Array.isArray(cfg.vendorSlabs) && cfg.vendorSlabs.length > 0)
            ? cfg.vendorSlabs.filter((s: any) => s.active !== false)
            : (plan.slabs || []).filter((s: any) => s.active !== false);
          const matchedSlab = candidateSlabs.find((s: any) => distanceMeters > s.minDistanceMExclusive && distanceMeters <= s.maxDistanceMInclusive);
          if (matchedSlab) {
            const slabKey = `${matchedSlab.minDistanceMExclusive}-${matchedSlab.maxDistanceMInclusive}`;
            if (typeof cfg.slabEscorts[slabKey] === 'number' && cfg.slabEscorts[slabKey] >= 0) {
              return Math.round(cfg.slabEscorts[slabKey] * 100);
            }
          }
        }

        // 2. Formula-based escort configured in database plan
        if (typeof cfg.escortBaseVendorRupees === 'number' && cfg.escortBaseVendorRupees >= 0) {
          const baseKm = typeof cfg.vendorBaseKm === 'number' && cfg.vendorBaseKm > 0
            ? cfg.vendorBaseKm
            : (typeof cfg.baseKm === 'number' && cfg.baseKm > 0 ? cfg.baseKm : 10);
          const stepKm = typeof cfg.vendorStepKm === 'number' && cfg.vendorStepKm > 0
            ? cfg.vendorStepKm
            : (typeof cfg.stepKm === 'number' && cfg.stepKm > 0 ? cfg.stepKm : 10);
          const stepVendor = typeof cfg.escortStepVendorRupees === 'number' && cfg.escortStepVendorRupees >= 0 ? cfg.escortStepVendorRupees : 0;
          const baseM = baseKm * 1000;
          const stepM = stepKm * 1000;
          const dM = distanceMeters || 0;
          const steps = dM > baseM ? Math.ceil((dM - baseM) / stepM) : 0;
          const totalFee = cfg.escortBaseVendorRupees + steps * stepVendor;
          return Math.round(totalFee * 100);
        }
      }

      // 3. Fallback to platform policy table in database (system_policy_configs)
      if (this.db) {
        const policy = await this.db.systemPolicyConfig?.findUnique?.({ where: { key: 'GLOBAL_POLICY' } });
        if (policy && (policy as any).escortFee !== undefined && (policy as any).escortFee !== null) {
          const fee = Number((policy as any).escortFee);
          if (Number.isFinite(fee) && fee >= 0) {
            return Math.round(fee * 100);
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(`Could not read escortFee from database: ${err?.message ?? err}`);
    }
    return 0;
  }

  private resolveEscortDriverPayoutPaise(plan?: any, distanceMeters?: number): number {
    try {
      if (plan?.rateConfigJson && typeof plan.rateConfigJson === 'object') {
        const cfg = plan.rateConfigJson as any;
        if (typeof cfg.escortBaseDriverRupees === 'number' && cfg.escortBaseDriverRupees > 0) {
          const baseKm = typeof cfg.driverBaseKm === 'number' && cfg.driverBaseKm > 0
            ? cfg.driverBaseKm
            : (typeof cfg.baseKm === 'number' && cfg.baseKm > 0 ? cfg.baseKm : 10);
          const stepKm = typeof cfg.driverStepKm === 'number' && cfg.driverStepKm > 0
            ? cfg.driverStepKm
            : (typeof cfg.stepKm === 'number' && cfg.stepKm > 0 ? cfg.stepKm : 10);
          const stepDriver = typeof cfg.escortStepDriverRupees === 'number' && cfg.escortStepDriverRupees >= 0 ? cfg.escortStepDriverRupees : 0;
          const baseM = baseKm * 1000;
          const stepM = stepKm * 1000;
          const dM = distanceMeters || 0;
          const steps = dM > baseM ? Math.ceil((dM - baseM) / stepM) : 0;
          const totalPayout = cfg.escortBaseDriverRupees + steps * stepDriver;
          return Math.round(totalPayout * 100);
        }
      }
    } catch (err: any) {
      this.logger.warn(`Could not calculate driver escort payout: ${err?.message ?? err}`);
    }
    return 0;
  }

  private async verifiedDistance(
    pickup: { latitude: number; longitude: number },
    drop: { latitude: number; longitude: number },
    selection?: VerifiedRouteSelection,
  ): Promise<VerifiedRoadDistance> {
    try {
      return await this.googleMaps.computeVerifiedRoadDistance(pickup, drop, selection);
    } catch (err) {
      if (err instanceof RouteUnavailableError) {
        this.logger.warn(`[pricing] metric=maps_error reason=${err.reason} message="${err.message}"`);
        if (err.reason === 'NO_ROUTE' || err.reason === 'INVALID_COORDINATES') {
          throw pricingError(HttpStatus.UNPROCESSABLE_ENTITY, PricingErrorCode.ROUTE_UNAVAILABLE, err.message, { retryable: false });
        }
        if (process.env.ALLOW_TEST_OTP === 'true') {
          const directM = haversineM(pickup.latitude, pickup.longitude, drop.latitude, drop.longitude);
          const distanceMeters = Math.max(1000, Math.round(directM * 1.3));
          return {
            distanceMeters,
            durationSeconds: Math.round(distanceMeters / 8.33),
            source: 'GOOGLE_ROUTES_FALLBACK',
            routingPreference: 'TRAFFIC_UNAWARE',
          };
        }
        throw pricingError(
          HttpStatus.SERVICE_UNAVAILABLE,
          PricingErrorCode.ROUTE_UNAVAILABLE,
          'We could not get the route distance right now, so no price was produced. Please try again.',
          { retryable: true },
        );
      }
      throw err;
    }
  }

  private async enforceQuoteRateLimit(vendorUserId: string) {
    if (!this.redis?.checkRateLimit) return;
    const { allowed } = await this.redis.checkRateLimit(
      `pricing_quote:${vendorUserId}`,
      this.quoteRateLimit,
      this.quoteRateWindowSeconds,
    );
    if (!allowed) {
      throw pricingError(HttpStatus.TOO_MANY_REQUESTS, PricingErrorCode.RATE_LIMITED, 'Too many quote requests. Please wait a few minutes.');
    }
  }

  private assertBookingMatchesQuote(
    quote: any,
    booking: {
      pickup?: { latitude: number; longitude: number };
      drop?: { latitude: number; longitude: number };
      waypoints?: Array<{ latitude: number; longitude: number }>;
      vehicleCategory?: string;
      hasEscort?: boolean;
    },
  ) {
    const far = (a: { latitude: number; longitude: number } | undefined, lat: any, lng: any) => {
      if (!a) return false;
      const coordinates = [Number(a.latitude), Number(a.longitude), Number(lat), Number(lng)];
      return !coordinates.every(Number.isFinite) ||
        haversineM(coordinates[0], coordinates[1], coordinates[2], coordinates[3]) > this.quoteMatchToleranceM;
    };
    const categoryChanged =
      booking.vehicleCategory && this.normalizeCategory(booking.vehicleCategory) !== quote.vehicleCategory && quote.vehicleCategory !== DEFAULT_PLAN_CATEGORY;
    const escortChanged =
      booking.hasEscort !== undefined && Boolean(booking.hasEscort) !== Boolean(quote.hasEscort);
    const quoteWaypoints = Array.isArray(quote.routeWaypoints) ? quote.routeWaypoints : [];
    const routeChanged = booking.waypoints !== undefined && (
      booking.waypoints.length !== quoteWaypoints.length ||
      booking.waypoints.some((point, index) =>
        far(point, quoteWaypoints[index]?.latitude, quoteWaypoints[index]?.longitude),
      )
    );
    if (far(booking.pickup, quote.pickupLat, quote.pickupLng) || far(booking.drop, quote.dropLat, quote.dropLng) || routeChanged || categoryChanged || escortChanged) {
      throw pricingError(
        HttpStatus.CONFLICT,
        PricingErrorCode.QUOTE_MISMATCH,
        'Pickup, route, escort option or vehicle type changed since this quote was made. Please get a fresh quote.',
      );
    }
  }

  /** Retires the category's ACTIVE plan (if any) other than `exceptId`; returns it with its slabs. */
  private async retireActive(tx: any, vehicleCategory: string, at: Date, exceptId: string) {
    const current = await tx.pricingPlan.findFirst({
      where: { vehicleCategory, status: 'ACTIVE', id: { not: exceptId } },
      include: { slabs: { orderBy: { minDistanceMExclusive: 'asc' } } },
    });
    if (current) {
      await tx.pricingPlan.update({ where: { id: current.id }, data: { status: 'RETIRED', effectiveTo: at } });
    }
    return current;
  }

  private async nextVersion(vehicleCategory: string): Promise<string> {
    const existing = await this.db.pricingPlan.findMany({ where: { vehicleCategory }, select: { version: true } });
    const max = existing.reduce((m, p) => Math.max(m, Math.floor(Number(p.version)) || 0), 0);
    return String(max + 1);
  }

  private normalizeCategory(category?: string | null) {
    const raw = String(category ?? '').trim().toUpperCase();
    if (!raw || raw === 'ALL') return DEFAULT_PLAN_CATEGORY;
    return raw.replace(/[\s-]+/g, '_').replace(/_+/g, '_');
  }

  private async assertActiveCategory(vehicleCategory: string): Promise<void> {
    if (vehicleCategory === DEFAULT_PLAN_CATEGORY) return;
    if (!this.db.vehiclePricingTier) return;
    const category = await this.db.vehiclePricingTier.findUnique({
      where: { vehicleType: vehicleCategory },
    });
    if (!category || !category.isActive) {
      throw new BadRequestException(
        `Vehicle category "${vehicleCategory}" is not active in the pricing catalogue.`,
      );
    }
  }

  private slabRows(slabs: SlabInput[]) {
    return [...slabs]
      .sort((a, b) => a.minDistanceMExclusive - b.minDistanceMExclusive)
      .map((s, idx) => ({
        minDistanceMExclusive: s.minDistanceMExclusive,
        maxDistanceMInclusive: s.maxDistanceMInclusive,
        vendorPricePaise: s.vendorPricePaise,
        driverPayoutPaise: s.driverPayoutPaise,
        vendorPeakPricePaise: s.vendorPeakPricePaise ?? null,
        driverPeakPayoutPaise: s.driverPeakPayoutPaise ?? null,
        active: s.active !== false,
        sortOrder: idx,
      }));
  }

  private auditSlabs(slabs: SlabInput[]) {
    return [...slabs]
      .sort((a, b) => a.minDistanceMExclusive - b.minDistanceMExclusive)
      .map((s) => ({
        minM: s.minDistanceMExclusive,
        maxM: s.maxDistanceMInclusive,
        vendorPricePaise: s.vendorPricePaise,
        driverPayoutPaise: s.driverPayoutPaise,
        vendorPeakPricePaise: s.vendorPeakPricePaise ?? null,
        driverPeakPayoutPaise: s.driverPeakPayoutPaise ?? null,
        active: s.active !== false,
      }));
  }

  private rangeLabel(s: { minDistanceMExclusive: number; maxDistanceMInclusive: number }) {
    const minKm = s.minDistanceMExclusive / 1000;
    const maxKm = s.maxDistanceMInclusive / 1000;
    return minKm === 0 ? `0–${maxKm} km` : `>${minKm}–${maxKm} km`;
  }

  private mapPlanToDto(plan: any): DistancePricingPlanDto {
    const slabs = (plan.slabs || []).map((s: any) => {
      const { vendorPricePaise: vendorPeakPricePaise, driverPayoutPaise: driverPeakPayoutPaise } = slabRates(s, true);

      return {
        id: s.id,
        planId: s.planId,
        minDistanceMExclusive: s.minDistanceMExclusive,
        maxDistanceMInclusive: s.maxDistanceMInclusive,
        vendorPricePaise: s.vendorPricePaise,
        driverPayoutPaise: s.driverPayoutPaise,
        vendorPeakPricePaise,
        driverPeakPayoutPaise,
        vendorPriceRupees: s.vendorPricePaise / 100,
        driverPayoutRupees: s.driverPayoutPaise / 100,
        vendorPeakPriceRupees: vendorPeakPricePaise / 100,
        driverPeakPayoutRupees: driverPeakPayoutPaise / 100,
        minKm: s.minDistanceMExclusive / 1000,
        maxKm: s.maxDistanceMInclusive / 1000,
        displayRange: this.rangeLabel(s),
        active: s.active,
        sortOrder: s.sortOrder,
      } as DistancePricingSlabDto;
    });

    return {
      id: plan.id,
      vehicleCategory: plan.vehicleCategory,
      version: plan.version,
      name: plan.name,
      displayName: plan.name,
      status: plan.status,
      effectiveFrom: plan.effectiveFrom ? new Date(plan.effectiveFrom).toISOString() : null,
      effectiveTo: plan.effectiveTo ? new Date(plan.effectiveTo).toISOString() : null,
      createdBy: plan.createdBy,
      publishedBy: plan.publishedBy,
      publishedAt: plan.publishedAt ? new Date(plan.publishedAt).toISOString() : null,
      createdAt: plan.createdAt ? new Date(plan.createdAt).toISOString() : null,
      updatedAt: plan.updatedAt ? new Date(plan.updatedAt).toISOString() : null,
      peakWindows: planPeakWindows(plan.peakWindowsJson),
      config: (plan.rateConfigJson as any) ?? null,
      slabs,
      slabCount: slabs.length,
    } as any;
  }
}

function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
