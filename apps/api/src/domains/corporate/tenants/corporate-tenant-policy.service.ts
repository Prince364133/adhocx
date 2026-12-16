import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { RedisService } from '../../../redis/redis.service';
import { RESCHEDULE_CUTOFF_HOURS, isValidShiftTime } from '../replanning/cutoff-policy';
import { calculateTierMaxSeats } from '../../../modules/pricing/pricing.service';

export type TenantRoutingPreference = 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE' | 'TRAFFIC_AWARE_OPTIMAL';

/** Operating policy of a corporate tenant at a point in time (CP-ROS-03, CP-ADM-03). */
export interface CorporateTenantPolicyValues {
  cancelCutoffHours: number;
  defaultVehicleCategory: string;
  defaultCapacity: number;
  officeRadiusKm: number;
  maxRouteDistanceKm: number;
  maxDetourRatio: number;
  maxRideMinutes: number;
  routingPreference: TenantRoutingPreference;
  avoidTolls: boolean;
  avoidHighways: boolean;
  escalationLeadMinutes: number;
  officeArrivalBufferMinutes: number;
  nightShiftStart: string;
  nightShiftEnd: string;
  stopDwellMinutes: number;
  approachLeadMinutes: number;
  dispatchWindowMinutes: number;
  dispatchRetryIntervalMinutes: number;
  searchRadiusKm: number;
}

export interface EffectiveTenantPolicy extends CorporateTenantPolicyValues {
  tenantId: string;
  /** null when no policy row applies and the platform defaults are used. */
  version: number | null;
  effectiveFrom: Date | null;
  source: 'TENANT_POLICY' | 'DEFAULT';
}

export type CreateTenantPolicyInput = Partial<CorporateTenantPolicyValues> & { effectiveFrom?: string | Date };

/** Platform defaults. They match the constants the planner, replanner, and 30m+30m dispatch lifecycle use. */
export const DEFAULT_TENANT_POLICY: Readonly<CorporateTenantPolicyValues> = Object.freeze({
  cancelCutoffHours: RESCHEDULE_CUTOFF_HOURS,
  defaultVehicleCategory: 'ALL',
  defaultCapacity: 6,
  officeRadiusKm: 50,
  maxRouteDistanceKm: 50,
  maxDetourRatio: 1.45,
  maxRideMinutes: 120,
  routingPreference: 'TRAFFIC_UNAWARE',
  avoidTolls: true,
  avoidHighways: false,
  escalationLeadMinutes: 30,
  officeArrivalBufferMinutes: 10,
  nightShiftStart: '20:00',
  nightShiftEnd: '06:00',
  stopDwellMinutes: 3,
  approachLeadMinutes: 30,
  dispatchWindowMinutes: 30,
  dispatchRetryIntervalMinutes: 5,
  searchRadiusKm: 10,
});

type IntegerPolicyKey =
  | 'cancelCutoffHours'
  | 'defaultCapacity'
  | 'officeRadiusKm'
  | 'maxRouteDistanceKm'
  | 'maxRideMinutes'
  | 'escalationLeadMinutes'
  | 'officeArrivalBufferMinutes'
  | 'stopDwellMinutes'
  | 'approachLeadMinutes'
  | 'dispatchWindowMinutes'
  | 'dispatchRetryIntervalMinutes'
  | 'searchRadiusKm';

const INT_RANGES: Record<IntegerPolicyKey, [number, number]> = {
  cancelCutoffHours: [0, 72],
  defaultCapacity: [1, 12],
  officeRadiusKm: [1, 50],
  maxRouteDistanceKm: [1, 50],
  maxRideMinutes: [15, 240],
  escalationLeadMinutes: [0, 240],
  officeArrivalBufferMinutes: [0, 120],
  stopDwellMinutes: [1, 10],
  approachLeadMinutes: [5, 120],
  dispatchWindowMinutes: [5, 120],
  dispatchRetryIntervalMinutes: [1, 30],
  searchRadiusKm: [1, 25],
};
/** effectiveFrom may lag `now` by this much (clock skew between client and server). */
const PAST_EFFECTIVE_TOLERANCE_MS = 5 * 60_000;
const MAX_VERSION_ATTEMPTS = 3;

/**
 * Versioned tenant policy. A new version never edits an old one: it applies from its
 * effectiveFrom, so a cutoff change can't retroactively change already-evaluated requests.
 */
@Injectable()
export class CorporateTenantPolicyService {
  private readonly logger = new Logger(CorporateTenantPolicyService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async getEffectivePolicy(tenantId: string, at: Date = new Date()): Promise<EffectiveTenantPolicy> {
    const row: any = this.db.corporateTenantPolicy
      ? await this.db.corporateTenantPolicy.findFirst({
          where: { tenantId, effectiveFrom: { lte: at } },
          orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
        })
      : null;
    if (!row) {
      const categories = await this.getActiveCategoryCapacities();
      const defaultVehicleCategory = DEFAULT_TENANT_POLICY.defaultVehicleCategory;
      const categoryCapacity = this.resolvePolicyCategoryCapacity(defaultVehicleCategory, categories);
      return {
        tenantId,
        version: null,
        effectiveFrom: null,
        source: 'DEFAULT',
        ...DEFAULT_TENANT_POLICY,
        defaultCapacity: Math.min(DEFAULT_TENANT_POLICY.defaultCapacity, categoryCapacity),
      };
    }
    const defaultVehicleCategory = String(row.defaultVehicleCategory).trim().toUpperCase();
    const storedCapacity = Number(row.defaultCapacity);
    if (!Number.isInteger(storedCapacity) || storedCapacity < 1) {
      throw new BadRequestException('Stored tenant policy defaultCapacity must be a positive integer');
    }
    const categories = await this.getActiveCategoryCapacities();
    const categoryCapacity = this.resolvePolicyCategoryCapacity(defaultVehicleCategory, categories);
    // Stored versions are immutable history: if the vehicle catalogue capacity shrank after
    // the policy was written, clamp to what the active category can actually seat instead of
    // failing every read (and every corrective write, which loads this as its base).
    const effectiveCapacity = Math.min(storedCapacity, categoryCapacity);
    if (effectiveCapacity !== storedCapacity) {
      this.logger.warn(
        `Tenant ${tenantId} policy v${row.version} capacity ${storedCapacity} clamped to ${effectiveCapacity} for ${defaultVehicleCategory}`,
      );
    }
    return {
      tenantId,
      version: row.version,
      effectiveFrom: row.effectiveFrom,
      source: 'TENANT_POLICY',
      cancelCutoffHours: row.cancelCutoffHours,
      defaultVehicleCategory,
      defaultCapacity: effectiveCapacity,
      officeRadiusKm: row.officeRadiusKm ?? DEFAULT_TENANT_POLICY.officeRadiusKm,
      maxRouteDistanceKm: row.maxRouteDistanceKm ?? DEFAULT_TENANT_POLICY.maxRouteDistanceKm,
      maxDetourRatio: row.maxDetourRatio ?? DEFAULT_TENANT_POLICY.maxDetourRatio,
      maxRideMinutes: row.maxRideMinutes ?? DEFAULT_TENANT_POLICY.maxRideMinutes,
      routingPreference: row.routingPreference ?? DEFAULT_TENANT_POLICY.routingPreference,
      avoidTolls: row.avoidTolls ?? DEFAULT_TENANT_POLICY.avoidTolls,
      avoidHighways: row.avoidHighways ?? DEFAULT_TENANT_POLICY.avoidHighways,
      escalationLeadMinutes: row.escalationLeadMinutes,
      officeArrivalBufferMinutes: row.officeArrivalBufferMinutes,
      nightShiftStart: row.nightShiftStart ?? DEFAULT_TENANT_POLICY.nightShiftStart,
      nightShiftEnd: row.nightShiftEnd ?? DEFAULT_TENANT_POLICY.nightShiftEnd,
      stopDwellMinutes: row.stopDwellMinutes ?? DEFAULT_TENANT_POLICY.stopDwellMinutes,
      approachLeadMinutes: row.approachLeadMinutes ?? DEFAULT_TENANT_POLICY.approachLeadMinutes,
      dispatchWindowMinutes: row.dispatchWindowMinutes ?? DEFAULT_TENANT_POLICY.dispatchWindowMinutes,
      dispatchRetryIntervalMinutes: row.dispatchRetryIntervalMinutes ?? DEFAULT_TENANT_POLICY.dispatchRetryIntervalMinutes,
      searchRadiusKm: row.searchRadiusKm ?? DEFAULT_TENANT_POLICY.searchRadiusKm,
    };
  }

  async listPolicyVersions(tenantId: string) {
    if (!this.db.corporateTenantPolicy) return [];
    return this.db.corporateTenantPolicy.findMany({
      where: { tenantId },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    });
  }

  /** Adds a policy version. Omitted fields inherit from the policy effective at effectiveFrom. */
  async createPolicyVersion(tenantId: string, input: CreateTenantPolicyInput, actorUserId?: string, now: Date = new Date()) {
    const tenant = await this.db.corporateTenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) throw new NotFoundException(`Corporate tenant ${tenantId} not found`);

    const effectiveFrom = input?.effectiveFrom !== undefined ? new Date(input.effectiveFrom) : now;
    if (Number.isNaN(effectiveFrom.getTime())) {
      throw new BadRequestException('effectiveFrom must be an ISO date-time');
    }
    if (effectiveFrom.getTime() < now.getTime() - PAST_EFFECTIVE_TOLERANCE_MS) {
      throw new BadRequestException('effectiveFrom cannot be in the past (policies are never applied retroactively)');
    }

    // An explicit category/capacity pair must be able to repair a stale effective policy.
    const hasExplicitVehicleCapacity =
      input?.defaultVehicleCategory != null && input?.defaultCapacity != null;
    const storedBase =
      hasExplicitVehicleCapacity && this.db.corporateTenantPolicy
        ? await this.db.corporateTenantPolicy.findFirst({
            where: { tenantId, effectiveFrom: { lte: effectiveFrom } },
            orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
          })
        : null;
    const base: EffectiveTenantPolicy = storedBase
      ? {
          tenantId,
          version: storedBase.version,
          effectiveFrom: storedBase.effectiveFrom,
          source: 'TENANT_POLICY',
          ...DEFAULT_TENANT_POLICY,
          ...this.pickValues(storedBase),
        }
      : await this.getEffectivePolicy(tenantId, effectiveFrom);
    const values = this.validate({ ...this.pickValues(base), ...this.pickValues(input ?? {}) });
    const categories = await this.getActiveCategoryCapacities();
    const categoryCapacity = this.resolvePolicyCategoryCapacity(values.defaultVehicleCategory, categories);
    if (values.defaultCapacity > categoryCapacity) {
      throw new BadRequestException(
        `defaultCapacity ${values.defaultCapacity} exceeds the ${categoryCapacity} seats available for ${values.defaultVehicleCategory}`,
      );
    }

    for (let attempt = 1; ; attempt++) {
      try {
        const created = await this.db.$transaction(async (tx: any) => {
          const latest = await tx.corporateTenantPolicy.findFirst({
            where: { tenantId },
            orderBy: { version: 'desc' },
            select: { version: true },
          });
          return tx.corporateTenantPolicy.create({
            data: {
              tenantId,
              version: (latest?.version ?? 0) + 1,
              effectiveFrom,
              createdById: actorUserId ?? null,
              ...values,
            },
          });
        });
        await this.audit.log({
          action: 'CORPORATE_TENANT_POLICY_VERSIONED',
          userId: actorUserId,
          entityId: created.id,
          entityType: 'CORPORATE_TENANT_POLICY',
          metadata: { tenantId, version: created.version, effectiveFrom, previousVersion: base.version, values } as any,
        });
        this.logger.log(`Tenant ${tenantId} policy v${created.version} effective ${effectiveFrom.toISOString()}`);
        if (effectiveFrom.getTime() <= now.getTime()) {
          const routingPrefsChanged =
            values.avoidTolls !== base.avoidTolls ||
            values.avoidHighways !== base.avoidHighways ||
            values.routingPreference !== base.routingPreference;
          await this.syncPendingRoutesDwell(tenantId, values.stopDwellMinutes, routingPrefsChanged);
        }
        return created;
      } catch (err: any) {
        // Two concurrent writers picked the same version number: (tenantId, version) is unique.
        if (err?.code === 'P2002' && attempt < MAX_VERSION_ATTEMPTS) continue;
        if (err?.code === 'P2002') throw new ConflictException('Tenant policy changed concurrently; please retry');
        throw err;
      }
    }
  }

  private async syncPendingRoutesDwell(
    tenantId: string,
    stopDwellMinutes: number,
    invalidateAllUnstartedDirections = false,
  ): Promise<void> {
    if (typeof (this.db as any)?.corporateRoute?.findMany !== 'function') return;
    const targetDwellSeconds = Math.max(60, Math.min(600, Math.round(stopDwellMinutes) * 60));
    try {
      const unstartedRoutes: any[] = await this.db.corporateRoute.findMany({
        where: {
          tenantId,
          status: { in: ['PLANNED', 'DISPATCHING', 'ASSIGNED'] },
        },
        select: {
          id: true,
          estDurationSeconds: true,
          stops: {
            select: {
              id: true,
              employeeId: true,
              employeeName: true,
              status: true,
              dwellBufferSeconds: true,
            },
          },
        },
      });
      for (const route of unstartedRoutes) {
        if (invalidateAllUnstartedDirections && this.redis) {
          await this.redis.del(`corp:route:dir:${route.id}`).catch(() => undefined);
        }
        const stops: any[] = Array.isArray(route.stops) ? route.stops : [];
        if (stops.some((s) => s.status === 'ARRIVED' || s.status === 'BOARDED' || s.status === 'NO_SHOW')) {
          continue;
        }
        const pendingEmpStops = stops.filter(
          (s) => s.status === 'PENDING' && Boolean(s.employeeId || s.employeeName),
        );
        const outdatedStops = pendingEmpStops.filter(
          (s) => Number(s.dwellBufferSeconds ?? 0) !== targetDwellSeconds,
        );
        if (outdatedStops.length === 0) continue;

        const oldDwell = outdatedStops.reduce((sum, s) => sum + Math.max(0, Number(s.dwellBufferSeconds ?? 0)), 0);
        const newDwell = outdatedStops.length * targetDwellSeconds;
        const delta = newDwell - oldDwell;

        if (typeof (this.db as any)?.corporateRouteStop?.updateMany === 'function') {
          await this.db.corporateRouteStop.updateMany({
            where: { id: { in: outdatedStops.map((s) => s.id) }, status: 'PENDING' },
            data: { dwellBufferSeconds: targetDwellSeconds },
          });
        }
        if (
          delta !== 0 &&
          typeof route.estDurationSeconds === 'number' &&
          route.estDurationSeconds > 0 &&
          typeof (this.db as any)?.corporateRoute?.update === 'function'
        ) {
          await this.db.corporateRoute.update({
            where: { id: route.id },
            data: { estDurationSeconds: Math.max(0, route.estDurationSeconds + delta) },
          });
        }
        if (this.redis) {
          await this.redis.del(`corp:route:dir:${route.id}`).catch(() => undefined);
        }
      }
    } catch (err: any) {
      this.logger.warn(`Failed to sync dwellBufferSeconds on pending routes for tenant ${tenantId}: ${err?.message}`);
    }
  }

  private pickValues(src: any): Partial<CorporateTenantPolicyValues> {
    const out: any = {};
    for (const key of Object.keys(DEFAULT_TENANT_POLICY)) {
      if (src[key] !== undefined && src[key] !== null) out[key] = src[key];
    }
    return out;
  }

  private validate(v: Partial<CorporateTenantPolicyValues>): CorporateTenantPolicyValues {
    return validateTenantPolicyValues(v);
  }

  async listActiveVehicleCategories(): Promise<Array<{ vehicleType: string; maxSeats: number }>> {
    return this.getActiveCategoryCapacities();
  }

  async getActiveCategoryCapacities(): Promise<Array<{ vehicleType: string; maxSeats: number }>> {
    const rows = this.db.vehiclePricingTier
      ? await this.db.vehiclePricingTier.findMany({
          where: { isActive: true },
          orderBy: { vehicleType: 'asc' },
          select: { vehicleType: true, seatingCapacity: true },
        })
      : [];
    const mapped = rows
      .filter((row) => row.vehicleType?.trim())
      .map((row) => ({
        vehicleType: row.vehicleType.trim().toUpperCase(),
        maxSeats: calculateTierMaxSeats(row.vehicleType, row.seatingCapacity),
      }));
    if (mapped.length > 0) return mapped;
    return [
      { vehicleType: 'SEDAN', maxSeats: 3 },
      { vehicleType: 'SUV', maxSeats: 6 },
    ];
  }

  private resolvePolicyCategoryCapacity(
    vehicleCategory: string,
    categories: Array<{ vehicleType: string; maxSeats: number }>,
  ): number {
    if (categories.length === 0) {
      throw new BadRequestException('No active vehicle categories are configured');
    }
    if (vehicleCategory === 'ALL') return Math.max(...categories.map((category) => category.maxSeats));
    const category = categories.find((item) => item.vehicleType === vehicleCategory);
    if (!category) {
      throw new BadRequestException(`defaultVehicleCategory '${vehicleCategory}' is not active in the vehicle catalogue`);
    }
    return category.maxSeats;
  }
}

/** Shared validation for every policy write (versioned updates and company onboarding). */
export function validateTenantPolicyValues(v: Partial<CorporateTenantPolicyValues>): CorporateTenantPolicyValues {
  const out = { ...DEFAULT_TENANT_POLICY, ...v };
  for (const key of Object.keys(INT_RANGES) as IntegerPolicyKey[]) {
    const [min, max] = INT_RANGES[key];
    const n = Number(out[key]);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new BadRequestException(`${key} must be an integer between ${min} and ${max}`);
    }
    out[key] = n;
  }
  out.defaultVehicleCategory = String(out.defaultVehicleCategory).trim().toUpperCase();
  if (!out.defaultVehicleCategory) {
    throw new BadRequestException('defaultVehicleCategory must not be empty');
  }
  for (const key of ['avoidTolls', 'avoidHighways'] as const) {
    if (typeof out[key] !== 'boolean') throw new BadRequestException(`${key} must be a boolean`);
  }
  if (!Number.isFinite(out.maxDetourRatio) || out.maxDetourRatio < 1 || out.maxDetourRatio > 2.5) {
    throw new BadRequestException('maxDetourRatio must be a number between 1 and 2.5');
  }
  out.maxDetourRatio = Number(out.maxDetourRatio.toFixed(2));
  if (
    out.routingPreference !== 'TRAFFIC_UNAWARE' &&
    out.routingPreference !== 'TRAFFIC_AWARE' &&
    out.routingPreference !== 'TRAFFIC_AWARE_OPTIMAL'
  ) {
    throw new BadRequestException('routingPreference is not supported');
  }
  for (const key of ['nightShiftStart', 'nightShiftEnd'] as const) {
    if (!isValidShiftTime(out[key])) throw new BadRequestException(`${key} must be a valid HH:mm time`);
  }
  if (out.nightShiftStart === out.nightShiftEnd) {
    throw new BadRequestException('nightShiftStart and nightShiftEnd must be different');
  }
  return out;
}
