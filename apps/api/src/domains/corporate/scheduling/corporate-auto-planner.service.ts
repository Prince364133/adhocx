import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import { RedisService } from '../../../redis/redis.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { RouteSolverService } from '../routing/route-solver.service';
import { VehicleCategory } from '../routing/routing.types';
import { CorporateReplanningService } from '../replanning/corporate-replanning.service';
import { IST_OFFSET_MINUTES, istWallClockToUtc, toDateOnly } from '../replanning/cutoff-policy';
import { CorporateTenantPolicyService, EffectiveTenantPolicy } from '../tenants/corporate-tenant-policy.service';
import { CorporateShiftDemandService } from './corporate-shift-demand.service';
import { addDays } from './shift-calendar';

export interface CorporateAutoPlannerConfig {
  enabled: boolean;
  pollIntervalMs: number;
  /** Retained for deployment compatibility; route planning is no longer gated by dispatch/cancel timing. */
  leadHours: number;
  /** Look this many IST days ahead for unplanned demand. */
  horizonDays: number;
  pageSize: number;
  tickLockTtlSeconds: number;
  groupLockTtlSeconds: number;
}

const envNumber = (name: string, fallback: number, min = 0): number => {
  const raw = process.env[name];
  const n = raw !== undefined && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= min ? n : fallback;
};

export function loadAutoPlannerConfig(): CorporateAutoPlannerConfig {
  const enabledRaw = (process.env.CORPORATE_AUTOPLAN_ENABLED ?? 'true').toLowerCase();
  return {
    enabled: !['false', '0', 'no', 'off'].includes(enabledRaw),
    pollIntervalMs: envNumber('CORPORATE_AUTOPLAN_POLL_MS', 60_000, 1000),
    leadHours: envNumber('CORPORATE_AUTOPLAN_LEAD_HOURS', 1, 0),
    horizonDays: envNumber('CORPORATE_AUTOPLAN_HORIZON_DAYS', 3, 1),
    pageSize: envNumber('CORPORATE_AUTOPLAN_PAGE_SIZE', 2000, 1),
    tickLockTtlSeconds: envNumber('CORPORATE_AUTOPLAN_LOCK_TTL_S', 300, 1),
    groupLockTtlSeconds: envNumber('CORPORATE_AUTOPLAN_GROUP_LOCK_TTL_S', 120, 1),
  };
}

export interface AutoPlanGroup {
  tenantId: string;
  officeId: string;
  shiftDate: string;
  shiftTime: string;
  direction: 'LOGIN' | 'LOGOUT';
  pendingRequests: number;
}

export interface AutoPlanGroupOutcome extends AutoPlanGroup {
  /** INITIAL: first plan of the shift. INCREMENTAL: demand approved after routes already existed. */
  mode: 'INITIAL' | 'INCREMENTAL';
  routesCreated: number;
  passengersAssigned: number;
  unassignedRequests: number;
  blockedRequests: number;
  plannedAt: Date;
}

export interface AutoPlanTickResult {
  /** Another instance held the tick lock, a tick was already running, or shutdown is in progress. */
  skipped: boolean;
  groupsEvaluated: number;
  groupsPlanned: AutoPlanGroupOutcome[];
  routesCreated: number;
  /** Kept for response compatibility; future requests are now planned as soon as they are ready. */
  notDue: number;
  /** Shift already started: left for ops (not planned autonomously). */
  expired: number;
  /** Group lock held elsewhere (manual optimise / reschedule in progress). */
  busy: number;
  failed: number;
  noRoutesReason?: string;
}

export interface AutoPlanGroupScope {
  tenantId: string;
  officeId: string;
  shiftDate: string;
  shiftTime: string;
  direction: 'LOGIN' | 'LOGOUT';
}

export interface AutoPlannerTickOptions {
  /** Restrict planning to the groups materialized by a newly created shift template. */
  groups?: AutoPlanGroupScope[];
}

/**
 * Autonomous planner (doc 19 WS-F 4): closes the "Excel upload -> fully autonomous" gap.
 *
 * Each poll reconciles missing commute demand from saved active shift templates, then plans every
 * future unrouted request in the configured horizon with the existing route solver. Dispatch timing
 * remains owned by CorporateDispatchSchedulerService and is based on targetPickup1Time.
 *
 * Idempotency / multi-instance safety (lock pattern of CorporateDispatchSchedulerService):
 *  - Tick lock `corporate:autoplan:tick` (SET NX EX, owner token): one instance scans per poll.
 *  - Per-group lock = the replanning shift lock `corporate:replan:shift:<tenant>:<date>:<time>:<dir>`,
 *    so a planner run never overlaps a cancel / reschedule re-plan of the same shift.
 *  - The solver only plans APPROVED requests and flips them to PLANNED in its transaction, so a
 *    second run (or a second instance after the lock expired) finds nothing to plan.
 *  - Requests that become APPROVED after the shift already has routes (a newer roster version, an
 *    admin re-approval) are planned the same way into additional routes (mode INCREMENTAL); the
 *    existing, possibly dispatched, routes are never touched. CorporateReplanningService only
 *    handles cancel / reschedule of requests that already have a stop, so it does not cover this.
 */
@Injectable()
export class CorporateAutoPlannerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CorporateAutoPlannerService.name);
  static readonly TICK_LOCK_KEY = 'corporate:autoplan:tick';

  private readonly config: CorporateAutoPlannerConfig;
  private poller?: NodeJS.Timeout;
  private isTicking = false;
  private shuttingDown = false;
  private currentTick?: Promise<AutoPlanTickResult>;

  constructor(
    private readonly db: DatabaseService,
    private readonly routeSolver: RouteSolverService,
    private readonly policies: CorporateTenantPolicyService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() config?: Partial<CorporateAutoPlannerConfig>,
    @Optional() private readonly shiftDemand?: CorporateShiftDemandService,
  ) {
    this.config = { ...loadAutoPlannerConfig(), ...(config ?? {}) };
  }

  get plannerConfig(): Readonly<CorporateAutoPlannerConfig> {
    return this.config;
  }

  onModuleInit(): void {
    if (!this.config.enabled) {
      this.logger.log('Corporate auto-planner disabled (CORPORATE_AUTOPLAN_ENABLED=false)');
      return;
    }
    this.poller = setInterval(() => {
      this.tick().catch((err) => this.logger.error(JSON.stringify({
        event: 'corporate_auto_plan.tick_failed',
        error: err?.message ?? String(err),
      })));
    }, this.config.pollIntervalMs);
    this.poller.unref();
    this.tick().catch((err) => this.logger.error(JSON.stringify({
      event: 'corporate_auto_plan.startup_tick_failed',
      error: err?.message ?? String(err),
    })));
    this.logger.log(
      `Corporate auto-planner initialized (${this.config.pollIntervalMs}ms poll, horizon ${this.config.horizonDays}d)`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.poller) {
      clearInterval(this.poller);
      this.poller = undefined;
    }
    if (this.currentTick) await this.currentTick.catch(() => undefined);
  }

  /** One planning pass. Public so tests and ops can drive time deterministically. */
  async tick(
    nowMs: number = Date.now(),
    onFailure?: (message: string) => void,
    options?: AutoPlannerTickOptions,
  ): Promise<AutoPlanTickResult> {
    const result: AutoPlanTickResult = {
      skipped: true,
      groupsEvaluated: 0,
      groupsPlanned: [],
      routesCreated: 0,
      notDue: 0,
      expired: 0,
      busy: 0,
      failed: 0,
    };
    if (this.isTicking || this.shuttingDown) return result;
    this.isTicking = true;
    const run = (async () => {
      const tickToken = await this.acquire(CorporateAutoPlannerService.TICK_LOCK_KEY, this.config.tickLockTtlSeconds);
      if (tickToken === null) return result;
      try {
        result.skipped = false;
        await this.planDueGroups(new Date(nowMs), result, onFailure, options);
        return result;
      } finally {
        await this.release(CorporateAutoPlannerService.TICK_LOCK_KEY, tickToken);
      }
    })();
    this.currentTick = run;
    try {
      return await run;
    } finally {
      this.isTicking = false;
      this.currentTick = undefined;
    }
  }

  private async planDueGroups(
    now: Date,
    result: AutoPlanTickResult,
    onFailure?: (message: string) => void,
    options?: AutoPlannerTickOptions,
  ): Promise<void> {
    if (!options?.groups && this.shiftDemand) {
      try {
        const sync = await this.shiftDemand.syncUpcomingTemplates(now, this.config.horizonDays);
        result.failed += sync.failed;
        if (sync.failed > 0) onFailure?.(`${sync.failed} shift-demand sync operation(s) failed.`);
      } catch (error: any) {
        result.failed++;
        onFailure?.(error?.message ?? String(error));
        this.logger.error(JSON.stringify({
          event: 'corporate_auto_plan.demand_reconciliation_failed',
          stage: 'demand_reconciliation',
          error: error?.message ?? String(error),
        }));
      }
    }

    const scopedKeys = options?.groups
      ? new Set(options.groups.map((group) =>
        `${group.tenantId}|${group.officeId}|${group.shiftDate}|${group.shiftTime}|${group.direction}`,
      ))
      : undefined;
    const groups = await this.findPendingGroups(now, result, scopedKeys);
    result.groupsEvaluated = groups.length;
    if (groups.length === 0) return;

    const tenantIds = [...new Set(groups.map((g) => g.tenantId))];
    const tenants = await this.db.corporateTenant.findMany({
      where: { id: { in: tenantIds } },
      select: { id: true, status: true },
    });
    const active = new Set(tenants.filter((t: any) => t.status === 'ACTIVE').map((t: any) => t.id));
    const policyCache = new Map<string, EffectiveTenantPolicy>();

    for (const group of groups) {
      if (this.shuttingDown) break;
      if (!active.has(group.tenantId)) continue;
      try {
        const shiftAt = istWallClockToUtc(group.shiftDate, group.shiftTime);
        if (now.getTime() >= shiftAt.getTime()) {
          result.expired++;
          continue;
        }
        const policyKey = `${group.tenantId}:${group.shiftDate}:${group.shiftTime}`;
        let policy = policyCache.get(policyKey);
        if (!policy) {
          policy = await this.policies.getEffectivePolicy(group.tenantId, shiftAt);
          policyCache.set(policyKey, policy);
        }
        const outcome = await this.planGroup(group, policy, now);
        if (outcome === 'BUSY') {
          result.busy++;
          continue;
        }
        this.logger.log(JSON.stringify({
          event: 'corporate_auto_plan.group_completed',
          ...outcome,
          policyVersion: policy.version,
          status: outcome.unassignedRequests > 0
            ? 'PARTIAL'
            : outcome.blockedRequests > 0
              ? 'BLOCKED'
              : 'COMPLETE',
        }));
        if (outcome.routesCreated > 0) {
          result.groupsPlanned.push(outcome);
          result.routesCreated += outcome.routesCreated;
        } else if (scopedKeys) {
          result.noRoutesReason = outcome.blockedRequests > 0
            ? 'No routes were created because one or more requests are blocked by the no-show policy.'
            : outcome.unassignedRequests > 0
              ? 'No routes could be created for the pending requests with the current vehicle and route settings.'
              : 'No routes were created because the requests were no longer pending. Refresh and retry.';
        }
      } catch (err: any) {
        result.failed++;
        onFailure?.(err?.message ?? String(err));
        this.logger.error(JSON.stringify({
          event: 'corporate_auto_plan.group_failed',
          stage: 'policy_or_optimization_or_persistence',
          tenantId: group.tenantId,
          officeId: group.officeId,
          shiftDate: group.shiftDate,
          shiftTime: group.shiftTime,
          direction: group.direction,
          error: err?.message ?? String(err),
        }));
      }
    }
    if (result.routesCreated > 0) {
      this.logger.log(`Auto-planner created ${result.routesCreated} routes for ${result.groupsPlanned.length} shift groups`);
    }
  }

  private async planGroup(
    group: AutoPlanGroup,
    policy: EffectiveTenantPolicy,
    plannedAt: Date,
  ): Promise<AutoPlanGroupOutcome | 'BUSY'> {
    const lockKey = CorporateReplanningService.shiftLockKey(group.tenantId, group.shiftDate, group.shiftTime, group.direction);
    const token = await this.acquire(lockKey, this.config.groupLockTtlSeconds);
    if (token === null) return 'BUSY';
    try {
      const shiftDate = new Date(`${group.shiftDate}T00:00:00.000Z`);
      const existingRoutes = await this.db.corporateRoute.count({
        where: {
          tenantId: group.tenantId,
          officeId: group.officeId,
          shiftDate,
          shiftTime: group.shiftTime,
          direction: group.direction,
          status: { not: 'CANCELLED' },
        },
      });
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
      const outcome: AutoPlanGroupOutcome = {
        ...group,
        mode: existingRoutes > 0 ? 'INCREMENTAL' : 'INITIAL',
        routesCreated: summary.routesCreated,
        passengersAssigned: summary.passengersAssigned,
        unassignedRequests: summary.unassignedRequests,
        blockedRequests: summary.blockedRequests ?? 0,
        plannedAt,
      };
      if (summary.routesCreated > 0) {
        await this.audit.log({
          action: 'CORPORATE_AUTOPLAN_GROUP_PLANNED',
          actorRole: 'SYSTEM',
          entityId: `${group.tenantId}_${group.officeId}_${group.shiftDate}_${group.shiftTime}_${group.direction}`,
          entityType: 'CORPORATE_ROUTE_BATCH',
          metadata: { ...outcome, policyVersion: policy.version, cutoffHours: policy.cancelCutoffHours } as any,
        });
      }
      return outcome;
    } finally {
      await this.release(lockKey, token);
    }
  }

  /**
   * Distinct groups of APPROVED, un-routed requests in the IST window [yesterday, today + horizon].
   * Keyset-paginated by id; in steady state this set is small because planned requests leave it.
   */
  private async findPendingGroups(
    now: Date,
    result: AutoPlanTickResult,
    scopedKeys?: Set<string>,
  ): Promise<AutoPlanGroup[]> {
    const istToday = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
    const from = new Date(`${addDays(istToday, -1)}T00:00:00.000Z`);
    const to = new Date(`${addDays(istToday, this.config.horizonDays)}T00:00:00.000Z`);
    const groups = new Map<string, AutoPlanGroup>();
    let cursor: string | undefined;
    for (;;) {
      const page: any[] = await this.db.corporateTransportRequest.findMany({
        where: {
          status: 'APPROVED',
          routeStop: { is: null },
          scheduledDate: { gte: from, lte: to },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: {
          id: true,
          tenantId: true,
          scheduledDate: true,
          shiftTime: true,
          direction: true,
          employee: { select: { officeId: true } },
        },
        orderBy: { id: 'asc' },
        take: this.config.pageSize,
      });
      for (const r of page) {
        const officeId = r.employee?.officeId;
        if (!officeId) {
          if (!scopedKeys) result.failed++;
          this.logger.warn(JSON.stringify({
            event: 'corporate_auto_plan.request_without_office',
            requestId: r.id,
            tenantId: r.tenantId,
            scheduledDate: toDateOnly(r.scheduledDate),
            shiftTime: r.shiftTime,
            direction: r.direction,
          }));
          continue;
        }
        const shiftDate = toDateOnly(r.scheduledDate);
        const key = `${r.tenantId}|${officeId}|${shiftDate}|${r.shiftTime}|${r.direction}`;
        if (scopedKeys && !scopedKeys.has(key)) continue;
        const g = groups.get(key);
        if (g) g.pendingRequests++;
        else
          groups.set(key, {
            tenantId: r.tenantId,
            officeId,
            shiftDate,
            shiftTime: r.shiftTime,
            direction: r.direction,
            pendingRequests: 1,
          });
      }
      if (page.length < this.config.pageSize) break;
      cursor = page[page.length - 1].id;
    }
    // Earliest shifts first, so a backlog never starves the most urgent group.
    return [...groups.values()].sort((a, b) =>
      `${a.shiftDate} ${a.shiftTime}`.localeCompare(`${b.shiftDate} ${b.shiftTime}`),
    );
  }

  /** Returns the lock token, '' when running without Redis (single instance), or null when held elsewhere. */
  private async acquire(key: string, ttlSeconds: number): Promise<string | null> {
    if (!this.redis) return '';
    return this.redis.acquireLockToken(key, ttlSeconds);
  }

  private async release(key: string, token: string): Promise<void> {
    if (!this.redis || !token) return;
    try {
      await this.redis.releaseLockToken(key, token);
    } catch (err: any) {
      this.logger.warn(`Failed to release auto-planner lock ${key}: ${err.message}`);
    }
  }
}
