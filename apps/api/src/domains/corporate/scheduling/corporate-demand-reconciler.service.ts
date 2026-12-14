import { Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../../../database/database.service';
import { RedisService } from '../../../redis/redis.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { H3Service } from '../../../modules/locations/h3.service';
import { NotificationsService } from '../../../modules/notifications/notifications.service';
import { RouteSolverService } from '../routing/route-solver.service';
import { VehicleCategory } from '../routing/routing.types';
import { CorporateReplanningService } from '../replanning/corporate-replanning.service';
import { CorporateTenantPolicyService, DEFAULT_TENANT_POLICY } from '../tenants/corporate-tenant-policy.service';
import { CorporateAutoPlannerService } from './corporate-auto-planner.service';
import { CorporateShiftDemandService } from './corporate-shift-demand.service';

export type DemandPlanGroup = {
  tenantId: string;
  officeId: string;
  shiftDate: string;
  shiftTime: string;
  direction: 'LOGIN' | 'LOGOUT';
};
import { addDays } from './shift-calendar';
import {
  evaluateCutoff,
  IST_OFFSET_MINUTES,
  resolveCancelCutoffHours,
  resolvePickupTime,
  toDateOnly,
} from '../replanning/cutoff-policy';

export interface ReconcileSummary {
  rebuiltGroups: number;
  routesCreated: number;
  cancelledRequests: number;
  updatedRequests: number;
  preservedWithinCutoffCount: number;
}

export interface ShiftSnapshot {
  id: string;
  name: string;
  loginTime: string;
  logoutTime: string;
  weekdays: number[];
  employeeIds: string[];
  isOvernight: boolean;
  isActive: boolean;
}

const PRE_DISPATCH_STATUS = 'PLANNED';
const DISPATCHED_STATUSES = ['DISPATCHING', 'ASSIGNED', 'IN_TRANSIT', 'COMPLETED'];

/**
 * Keeps generated transport demand and PLANNED pre-dispatch routes automatically synchronized
 * whenever employees (status, home address, office, gender), approved address requests, or
 * shift templates/assignments change — while strictly preserving rides within the 6-hour cutoff.
 */
@Injectable()
export class CorporateDemandReconcilerService {
  private readonly logger = new Logger(CorporateDemandReconcilerService.name);
  private readonly LOCK_TTL_SEC = 60;

  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly h3Service?: H3Service,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly demand?: CorporateShiftDemandService,
    @Optional() private readonly autoPlanner?: CorporateAutoPlannerService,
    @Optional() private readonly routeSolver?: RouteSolverService,
    @Optional() private readonly tenantPolicy?: CorporateTenantPolicyService,
  ) {}

  async reconcileEmployeeChange(
    tenantId: string,
    employeeId: string,
    options: {
      reason: string;
      actorUserId?: string;
      addressChanged?: boolean;
      officeChanged?: boolean;
      genderChanged?: boolean;
      activeChanged?: boolean;
      now?: Date;
    },
  ): Promise<ReconcileSummary> {
    const now = options.now ?? new Date();
    const cutoffHours = await resolveCancelCutoffHours(this.db, tenantId, now);
    const horizonDays = this.autoPlanner?.plannerConfig?.horizonDays ?? 3;
    const istToday = toDateOnly(new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000));
    const minDate = new Date(`${addDays(istToday, -1)}T00:00:00.000Z`);

    const employee: any = await this.db.corporateEmployee.findFirst({
      where: { id: employeeId, tenantId },
      include: {
        office: true,
        locations: { where: { isDefault: true }, orderBy: { updatedAt: 'desc' }, take: 1 },
      },
    });

    const requests: any[] =
      typeof (this.db as any).corporateTransportRequest?.findMany === 'function'
        ? await this.db.corporateTransportRequest.findMany({
            where: {
              tenantId,
              employeeId,
              scheduledDate: { gte: minDate },
              status: { in: ['APPROVED', 'PLANNED', 'ASSIGNED'] as any },
            },
            include: {
              routeStop: { include: { route: true } },
            },
          })
        : [];

    const groups = new Map<string, DemandPlanGroup>();
    let cancelledRequests = 0;
    let updatedRequests = 0;
    let preservedWithinCutoffCount = 0;

    const home = employee?.locations?.[0];
    const homeLat = home?.latitude != null ? Number(home.latitude) : null;
    const homeLng = home?.longitude != null ? Number(home.longitude) : null;
    const officeLat = employee?.office?.latitude != null ? Number(employee.office.latitude) : null;
    const officeLng = employee?.office?.longitude != null ? Number(employee.office.longitude) : null;
    const hasCoords =
      homeLat != null &&
      homeLng != null &&
      officeLat != null &&
      officeLng != null &&
      Number.isFinite(homeLat) &&
      Number.isFinite(homeLng) &&
      Number.isFinite(officeLat) &&
      Number.isFinite(officeLng);

    const homeH3 =
      hasCoords && this.h3Service ? this.h3Service.latLngToCell(homeLat!, homeLng!, 8) : home?.h3Res8Index ?? null;
    const officeH3 =
      hasCoords && this.h3Service
        ? this.h3Service.latLngToCell(officeLat!, officeLng!, 8)
        : employee?.office?.h3Res8Index ?? null;

    for (const req of requests) {
      const route = req.routeStop?.route ?? null;
      const { pickupAt, source } = resolvePickupTime(req);
      const cutoff = evaluateCutoff(pickupAt, source, now, undefined, cutoffHours);

      if (!cutoff.allowed || (route && (DISPATCHED_STATUSES.includes(route.status) || route.isEnabled === false))) {
        preservedWithinCutoffCount++;
        continue;
      }

      const officeId = route?.officeId ?? employee?.officeId;
      const shiftDate = toDateOnly(req.scheduledDate);
      if (officeId) {
        this.addGroup(groups, {
          tenantId,
          officeId,
          shiftDate,
          shiftTime: req.shiftTime,
          direction: req.direction,
        });
      }

      if (!employee || !employee.isActive || !hasCoords) {
        await this.cancelUnstartedRequestAndStop(req);
        cancelledRequests++;
        continue;
      }

      if (options.addressChanged || options.officeChanged) {
        const isLogin = req.direction === 'LOGIN';
        const data: Record<string, any> = isLogin
          ? {
              pickupLat: homeLat,
              pickupLng: homeLng,
              dropoffLat: officeLat,
              dropoffLng: officeLng,
              ...(homeH3 ? { h3PickupIndex: homeH3 } : {}),
            }
          : {
              pickupLat: officeLat,
              pickupLng: officeLng,
              dropoffLat: homeLat,
              dropoffLng: homeLng,
              ...(officeH3 ? { h3PickupIndex: officeH3 } : {}),
            };
        await this.db.corporateTransportRequest.update({ where: { id: req.id }, data });
        updatedRequests++;
      }
    }

    // Regenerate any missing demand for shift templates that include this employee.
    if (
      employee?.isActive &&
      hasCoords &&
      typeof (this.db as any).corporateShiftTemplate?.findMany === 'function' &&
      this.demand
    ) {
      const templates: any[] = await this.db.corporateShiftTemplate.findMany({
        where: { tenantId, isActive: true, employeeIds: { has: employeeId } },
      });
      for (const tpl of templates) {
        await this.db.corporateShiftTemplate.updateMany({
          where: { id: tpl.id, tenantId },
          data: { demandGeneratedThrough: null },
        });
        const sync = await this.demand.syncTemplateById(tpl.id, now, horizonDays);
        for (const g of sync.planGroups) {
          this.addGroup(groups, g);
        }
      }
    }

    const rebuildOutcome = await this.rebuildGroups(groups, now, cutoffHours);
    await this.emitRebuiltNotice(tenantId, options.reason, rebuildOutcome, preservedWithinCutoffCount, options.actorUserId);

    return {
      rebuiltGroups: rebuildOutcome.rebuiltGroups,
      routesCreated: rebuildOutcome.routesCreated,
      cancelledRequests,
      updatedRequests,
      preservedWithinCutoffCount,
    };
  }

  async reconcileShiftTemplateChange(
    tenantId: string,
    shiftId: string,
    options: {
      action: 'CREATED' | 'UPDATED' | 'DELETED';
      previous?: ShiftSnapshot;
      current?: ShiftSnapshot;
      actorUserId?: string;
      now?: Date;
    },
  ): Promise<ReconcileSummary> {
    const now = options.now ?? new Date();
    const cutoffHours = await resolveCancelCutoffHours(this.db, tenantId, now);
    const horizonDays = this.autoPlanner?.plannerConfig?.horizonDays ?? 3;
    const istToday = toDateOnly(new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000));
    const minDate = new Date(`${addDays(istToday, -1)}T00:00:00.000Z`);

    const groups = new Map<string, DemandPlanGroup>();
    let cancelledRequests = 0;
    let preservedWithinCutoffCount = 0;

    // 1. Cancel stale future requests from previous shift configuration if strictly >= cutoffHours ahead.
    const prev = options.previous;
    const curr = options.current;
    if (prev && typeof (this.db as any).corporateTransportRequest?.findMany === 'function') {
      const targetEmployeeIds = Array.from(new Set([...(prev.employeeIds ?? []), ...(curr?.employeeIds ?? [])]));
      const targetTimes = Array.from(new Set([prev.loginTime, prev.logoutTime].filter(Boolean)));
      if (targetEmployeeIds.length > 0 && targetTimes.length > 0) {
        const existingReqs: any[] = await this.db.corporateTransportRequest.findMany({
          where: {
            tenantId,
            employeeId: { in: targetEmployeeIds },
            scheduledDate: { gte: minDate },
            shiftTime: { in: targetTimes },
            status: { in: ['APPROVED', 'PLANNED'] as any },
          },
          include: {
            employee: { select: { id: true, officeId: true } },
            routeStop: { include: { route: true } },
          },
        });

        const currentEmpSet = new Set(curr?.employeeIds ?? []);
        const currentWeekdays = new Set(curr?.weekdays ?? []);

        for (const req of existingReqs) {
          const day = toDateOnly(req.scheduledDate);
          const stillCoveredByCurrent =
            options.action !== 'DELETED' &&
            curr?.isActive &&
            currentEmpSet.has(req.employeeId) &&
            this.doesShiftMatchRequest(curr, day, req.shiftTime, req.direction);

          if (stillCoveredByCurrent) {
            if (req.employee?.officeId) {
              this.addGroup(groups, {
                tenantId,
                officeId: req.employee.officeId,
                shiftDate: day,
                shiftTime: req.shiftTime,
                direction: req.direction,
              });
            }
            continue;
          }

          // Check whether it belonged to `previous`
          const belongedToPrev =
            new Set(prev.employeeIds ?? []).has(req.employeeId) &&
            this.doesShiftMatchRequest(prev, day, req.shiftTime, req.direction);
          if (!belongedToPrev) continue;

          const route = req.routeStop?.route ?? null;
          const { pickupAt, source } = resolvePickupTime(req);
          const cutoff = evaluateCutoff(pickupAt, source, now, undefined, cutoffHours);

          if (!cutoff.allowed || (route && (DISPATCHED_STATUSES.includes(route.status) || route.isEnabled === false))) {
            preservedWithinCutoffCount++;
            continue;
          }

          await this.cancelUnstartedRequestAndStop(req);
          cancelledRequests++;
          const officeId = route?.officeId ?? req.employee?.officeId;
          if (officeId) {
            this.addGroup(groups, {
              tenantId,
              officeId,
              shiftDate: day,
              shiftTime: req.shiftTime,
              direction: req.direction,
            });
          }
        }
        void currentWeekdays;
      }
    }

    // 2. Materialize new/updated shift demand and ensure full co-optimization on PLANNED routes.
    if (options.action !== 'DELETED' && curr?.isActive && curr.employeeIds.length > 0 && this.demand) {
      await this.db.corporateShiftTemplate.updateMany({
        where: { id: shiftId, tenantId },
        data: { demandGeneratedThrough: null },
      });
      const sync = await this.demand.syncTemplateById(shiftId, now, horizonDays);
      for (const g of sync.planGroups) {
        this.addGroup(groups, g);
      }
    }

    const rebuildOutcome = await this.rebuildGroups(groups, now, cutoffHours);
    await this.emitRebuiltNotice(
      tenantId,
      `SHIFT_${options.action}`,
      rebuildOutcome,
      preservedWithinCutoffCount,
      options.actorUserId,
    );

    return {
      rebuiltGroups: rebuildOutcome.rebuiltGroups,
      routesCreated: rebuildOutcome.routesCreated,
      cancelledRequests,
      updatedRequests: 0,
      preservedWithinCutoffCount,
    };
  }

  /**
   * Re-coordinates unstarted (>= cutoff) transport requests and rebuilds PLANNED routes when an
   * office's latitude/longitude change.
   */
  async reconcileOfficeCoordinatesChange(
    tenantId: string,
    officeId: string,
    options: {
      latitude: number;
      longitude: number;
      h3Res8Index?: string;
      actorUserId?: string;
      now?: Date;
    },
  ): Promise<ReconcileSummary> {
    const now = options.now ?? new Date();
    const cutoffHours = await resolveCancelCutoffHours(this.db, tenantId, now);
    const istToday = toDateOnly(new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000));
    const minDate = new Date(`${addDays(istToday, -1)}T00:00:00.000Z`);

    const [requests, plannedRoutes]: [any[], any[]] = await Promise.all([
      typeof (this.db as any).corporateTransportRequest?.findMany === 'function'
        ? this.db.corporateTransportRequest.findMany({
            where: {
              tenantId,
              scheduledDate: { gte: minDate },
              status: { in: ['APPROVED', 'PLANNED', 'ASSIGNED'] as any },
              OR: [
                { employee: { officeId } },
                { routeStop: { is: { route: { is: { officeId } } } } },
              ],
            },
            include: {
              employee: { select: { officeId: true } },
              routeStop: { include: { route: true } },
            },
          })
        : Promise.resolve([]),
      typeof (this.db as any).corporateRoute?.findMany === 'function'
        ? this.db.corporateRoute.findMany({
            where: {
              tenantId,
              officeId,
              status: 'PLANNED',
              shiftDate: { gte: minDate },
            },
            select: {
              id: true,
              tenantId: true,
              officeId: true,
              shiftDate: true,
              shiftTime: true,
              direction: true,
              status: true,
              isEnabled: true,
              targetPickup1Time: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const groups = new Map<string, DemandPlanGroup>();
    let updatedRequests = 0;
    let preservedWithinCutoffCount = 0;

    for (const req of requests) {
      const route = req.routeStop?.route ?? null;
      const { pickupAt, source } = resolvePickupTime(req);
      const cutoff = evaluateCutoff(pickupAt, source, now, undefined, cutoffHours);

      if (!cutoff.allowed || (route && (DISPATCHED_STATUSES.includes(route.status) || route.isEnabled === false))) {
        preservedWithinCutoffCount++;
        continue;
      }

      const targetOfficeId = route?.officeId ?? req.employee?.officeId ?? officeId;
      this.addGroup(groups, {
        tenantId,
        officeId: targetOfficeId,
        shiftDate: toDateOnly(req.scheduledDate),
        shiftTime: req.shiftTime,
        direction: req.direction,
      });

      const isLogin = req.direction === 'LOGIN';
      const data: Record<string, any> = isLogin
        ? { dropoffLat: options.latitude, dropoffLng: options.longitude }
        : {
            pickupLat: options.latitude,
            pickupLng: options.longitude,
            ...(options.h3Res8Index ? { h3PickupIndex: options.h3Res8Index } : {}),
          };
      await this.db.corporateTransportRequest.update({ where: { id: req.id }, data });
      updatedRequests++;
    }

    for (const route of plannedRoutes) {
      if (route.isEnabled === false) continue;
      if (route.targetPickup1Time) {
        const cutoff = evaluateCutoff(new Date(route.targetPickup1Time), 'ROUTE_DEPARTURE', now, undefined, cutoffHours);
        if (!cutoff.allowed) continue;
      }
      this.addGroup(groups, {
        tenantId: route.tenantId ?? tenantId,
        officeId: route.officeId ?? officeId,
        shiftDate: toDateOnly(route.shiftDate),
        shiftTime: route.shiftTime,
        direction: route.direction,
      });
    }

    const rebuildOutcome = await this.rebuildGroups(groups, now, cutoffHours);
    await this.emitRebuiltNotice(
      tenantId,
      'OFFICE_COORDINATES_UPDATED',
      rebuildOutcome,
      preservedWithinCutoffCount,
      options.actorUserId,
    );

    return {
      rebuiltGroups: rebuildOutcome.rebuiltGroups,
      routesCreated: rebuildOutcome.routesCreated,
      cancelledRequests: 0,
      updatedRequests,
      preservedWithinCutoffCount,
    };
  }

  /**
   * Re-optimizes pre-dispatch PLANNED routes (strictly >= cutoffHours away) together with any
   * unrouted APPROVED requests in each `(tenantId, officeId, shiftDate, shiftTime, direction)` group.
   */
  async rebuildPlannedRoutesForGroup(
    group: DemandPlanGroup,
    now: Date = new Date(),
    cutoffHours?: number,
  ): Promise<{ routesCreated: number; skippedNearCutoff: boolean }> {
    const effectiveCutoff = cutoffHours ?? (await resolveCancelCutoffHours(this.db, group.tenantId, now));
    const lockKey = CorporateReplanningService.shiftLockKey(
      group.tenantId,
      group.shiftDate,
      group.shiftTime,
      group.direction,
    );
    const token = await this.acquireLock(lockKey);
    if (token === null) return { routesCreated: 0, skippedNearCutoff: false };

    try {
      const shiftDate = new Date(`${group.shiftDate}T00:00:00.000Z`);
      const existingRoutes: any[] =
        typeof (this.db as any).corporateRoute?.findMany === 'function'
          ? await this.db.corporateRoute.findMany({
              where: {
                tenantId: group.tenantId,
                officeId: group.officeId,
                shiftDate,
                shiftTime: group.shiftTime,
                direction: group.direction,
                status: { not: 'CANCELLED' },
              },
              include: {
                stops: { include: { transportRequest: true } },
                _count: { select: { driverOffers: true, invoiceLines: true, driverEarnings: true, sosAlerts: true } },
              },
            })
          : [];

      const rebuildable: any[] = [];
      for (const r of existingRoutes) {
        if (r.status !== PRE_DISPATCH_STATUS || r.driverId != null || r.isEnabled === false) continue;
        const pickupAt = r.targetPickup1Time ? new Date(r.targetPickup1Time) : null;
        if (pickupAt && !evaluateCutoff(pickupAt, 'ROUTE_DEPARTURE', now, undefined, effectiveCutoff).allowed) {
          continue;
        }
        rebuildable.push(r);
      }

      if (rebuildable.length > 0) {
        await this.db.$transaction(async (tx: any) => {
          for (const route of rebuildable) {
            const activeReqIds = (route.stops ?? [])
              .map((s: any) => s.transportRequest)
              .filter((tr: any) => tr && tr.status !== 'CANCELLED')
              .map((tr: any) => tr.id);

            if (activeReqIds.length > 0) {
              await tx.corporateTransportRequest.updateMany({
                where: { id: { in: activeReqIds }, status: { not: 'CANCELLED' } },
                data: { status: 'APPROVED' as any },
              });
            }

            const hasChildren =
              (route._count?.driverOffers ?? 0) > 0 ||
              (route._count?.invoiceLines ?? 0) > 0 ||
              (route._count?.driverEarnings ?? 0) > 0 ||
              (route._count?.sosAlerts ?? 0) > 0;

            if (hasChildren) {
              await tx.corporateRouteStop.deleteMany({ where: { routeId: route.id } });
              await tx.corporateRoute.update({
                where: { id: route.id },
                data: { status: 'CANCELLED' as any, assignedPassengerCount: 0 },
              });
            } else {
              await tx.corporateRouteStop.deleteMany({ where: { routeId: route.id } });
              await tx.corporateRoute.delete({ where: { id: route.id } });
            }
          }
        });
      }

      if (!this.routeSolver) {
        return { routesCreated: 0, skippedNearCutoff: false };
      }

      const policy = this.tenantPolicy
        ? await this.tenantPolicy.getEffectivePolicy(group.tenantId, now)
        : DEFAULT_TENANT_POLICY;

      const summary = await this.routeSolver.optimizeAndCreateRoutes({
        tenantId: group.tenantId,
        officeId: group.officeId,
        shiftDate: group.shiftDate,
        shiftTime: group.shiftTime,
        direction: group.direction,
        vehicleCategory: policy.defaultVehicleCategory as VehicleCategory,
        maxCapacity: policy.defaultCapacity,
        maxRideTimeMinutes: policy.maxRideMinutes,
        officeBufferMinutes: policy.officeArrivalBufferMinutes,
        stopDwellMinutes: policy.stopDwellMinutes,
        routingPreference: policy.routingPreference,
        avoidTolls: policy.avoidTolls,
        avoidHighways: policy.avoidHighways,
        officeRadiusKm: policy.officeRadiusKm,
        maxRouteDistanceKm: policy.maxRouteDistanceKm,
        maxDetourRatio: policy.maxDetourRatio,
        nightShiftStart: policy.nightShiftStart,
        nightShiftEnd: policy.nightShiftEnd,
      });

      return {
        routesCreated: summary.routesCreated,
        skippedNearCutoff: false,
      };
    } finally {
      await this.releaseLock(lockKey, token);
    }
  }

  private async cancelUnstartedRequestAndStop(req: any) {
    if (typeof (this.db as any).$transaction === 'function') {
      await this.db.$transaction(async (tx: any) => {
        await tx.corporateTransportRequest.update({
          where: { id: req.id },
          data: { status: 'CANCELLED' as any },
        });
        if (req.routeStop?.id) {
          await tx.corporateRouteStop.delete({ where: { id: req.routeStop.id } }).catch(async () => {
            await tx.corporateRouteStop.update({
              where: { id: req.routeStop.id },
              data: { status: 'CANCELLED' as any, transportRequestId: null },
            });
          });
        }
      });
    } else {
      await this.db.corporateTransportRequest.update({
        where: { id: req.id },
        data: { status: 'CANCELLED' as any },
      });
    }
  }

  private async rebuildGroups(groups: Map<string, DemandPlanGroup>, now: Date, cutoffHours: number) {
    let rebuiltGroups = 0;
    let routesCreated = 0;
    for (const group of groups.values()) {
      try {
        const res = await this.rebuildPlannedRoutesForGroup(group, now, cutoffHours);
        rebuiltGroups++;
        routesCreated += res.routesCreated;
      } catch (err: any) {
        this.logger.warn(
          `Demand reconciler failed for ${group.tenantId}/${group.shiftDate}/${group.shiftTime}/${group.direction}: ${
            err?.message ?? err
          }`,
        );
      }
    }
    return { rebuiltGroups, routesCreated };
  }

  private doesShiftMatchRequest(shift: ShiftSnapshot, shiftDay: string, reqTime: string, direction: string): boolean {
    const weekday = isoWeekdayUtc(shiftDay);
    if (direction === 'LOGIN') {
      return shift.loginTime === reqTime && (shift.weekdays ?? []).includes(weekday);
    }
    if (direction === 'LOGOUT') {
      if (shift.logoutTime !== reqTime) return false;
      const relevantLoginDay = shift.isOvernight ? addDays(shiftDay, -1) : shiftDay;
      return (shift.weekdays ?? []).includes(isoWeekdayUtc(relevantLoginDay));
    }
    return false;
  }

  private addGroup(map: Map<string, DemandPlanGroup>, group: DemandPlanGroup) {
    const key = `${group.officeId}:${group.shiftDate}:${group.shiftTime}:${group.direction}`;
    if (!map.has(key)) map.set(key, group);
  }

  private async emitRebuiltNotice(
    tenantId: string,
    reason: string,
    outcome: { rebuiltGroups: number; routesCreated: number },
    preservedWithinCutoffCount: number,
    actorUserId?: string,
  ) {
    if (outcome.rebuiltGroups === 0 && preservedWithinCutoffCount === 0) return;
    if (this.audit) {
      await this.audit
        .log({
          action: 'CORPORATE_ROUTES_AUTO_RECONCILED',
          userId: actorUserId,
          entityId: tenantId,
          entityType: 'CORPORATE_TENANT',
          metadata: { reason, ...outcome, preservedWithinCutoffCount },
        })
        .catch(() => undefined);
    }
    if (this.notifications) {
      this.notifications.emitEvent(`corporate:${tenantId}`, 'ROUTES_RECREATED', {
        tenantId,
        reason,
        rebuiltGroups: outcome.rebuiltGroups,
        routesCreated: outcome.routesCreated,
        preservedWithinCutoffCount,
        timestamp: new Date().toISOString(),
      });
    }
  }

  private async acquireLock(key: string): Promise<string | null> {
    if (!this.redis) return 'no-redis';
    if (typeof (this.redis as any).acquireLockToken === 'function') {
      return (this.redis as any).acquireLockToken(key, this.LOCK_TTL_SEC);
    }
    const token = randomUUID();
    if (typeof (this.redis as any).acquireLock === 'function') {
      const ok = await (this.redis as any).acquireLock(key, this.LOCK_TTL_SEC);
      return ok ? token : null;
    }
    return token;
  }

  private async releaseLock(key: string, token: string): Promise<void> {
    if (!this.redis || token === 'no-redis') return;
    if (typeof (this.redis as any).releaseLockToken === 'function') {
      await (this.redis as any).releaseLockToken(key, token).catch(() => undefined);
    } else if (typeof (this.redis as any).releaseLock === 'function') {
      await (this.redis as any).releaseLock(key).catch(() => undefined);
    }
  }
}

function isoWeekdayUtc(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return js === 0 ? 7 : js;
}
