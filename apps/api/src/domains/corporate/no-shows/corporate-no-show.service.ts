import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { NotificationType } from '@adhocx/contracts';
import { DatabaseService } from '../../../database/database.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { NotificationsService } from '../../../modules/notifications/notifications.service';
import { IST_OFFSET_MINUTES } from '../replanning/cutoff-policy';

export const NO_SHOW_MONTHLY_LIMIT = 3;
const MAX_REASON_LENGTH = 1000;
const MIN_REASON_LENGTH = 10;
const MAX_REMARKS_LENGTH = 500;

export interface NoShowReactivationDecisionDto {
  remarks?: string;
  rejectionReason?: string;
  reason?: string;
}

export interface ListReactivationQuery {
  status?: string;
  employeeId?: string;
  monthKey?: string;
  officeId?: string;
  page?: number;
  limit?: number;
  officeScope?: string[] | null;
  managerUserId?: string;
}

/**
 * Monthly no-show policy (IST calendar month):
 *
 *  - Actual no-shows are `CorporateRouteStop` rows with status `NO_SHOW`.
 *    The event instant is `actualDepartureTime` (set by `markNoShow` when the
 *    driver records the no-show after the 5-minute dwell window); `updatedAt`
 *    is the fallback for legacy rows.
 *  - An employee is blocked when EITHER the durable flag
 *    `CorporateEmployee.noShowAccessBlocked` is set (persists across IST
 *    month boundaries until an APPROVED reactivation decision clears it)
 *    OR the effective monthly count reaches 3 within the current month.
 *  - The monthly counter is derived from NO_SHOW stops inside the current
 *    IST month, so it resets to zero at every calendar-month boundary for
 *    unblocked employees. An APPROVED reactivation resets it immediately:
 *    the approval snapshots the raw count into `noShowCountAtDecision` and
 *    the effective count becomes `rawCount - baseline` (count since the
 *    last approval), so the employee starts again from zero and re-blocks
 *    after 3 *additional* no-shows. Pending/rejected/expired requests never
 *    create a baseline, so they cannot reset the count. While blocked, the
 *    durable flag preserves the restriction across month boundaries even
 *    though the new month's counter reads zero; historical NO_SHOW stops
 *    are always retained.
 *  - Reactivation requests are scoped to an IST `monthKey`; PENDING requests
 *    from earlier months are lazily persisted as EXPIRED. Expiry never
 *    lifts the block — only an approval does.
 */
@Injectable()
export class CorporateNoShowService {
  private readonly logger = new Logger(CorporateNoShowService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  // ---------------------------------------------------------------------------
  // IST calendar-month helpers
  // ---------------------------------------------------------------------------

  /** IST calendar month key ("YYYY-MM") for an instant. */
  static istMonthKey(at: Date = new Date()): string {
    const shifted = new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000);
    return shifted.toISOString().slice(0, 7);
  }

  /** UTC instants [start, end) covering the given IST month key. */
  static istMonthBounds(monthKey: string): { start: Date; end: Date } {
    const [y, m] = monthKey.split("-").map(Number);
    if (!y || !m || m < 1 || m > 12) {
      throw new BadRequestException(`Invalid monthKey ${monthKey}`);
    }
    const start = new Date(Date.UTC(y, m - 1, 1) - IST_OFFSET_MINUTES * 60_000);
    const end = new Date(Date.UTC(y, m, 1) - IST_OFFSET_MINUTES * 60_000);
    return { start, end };
  }

  /** Prisma `where` fragment matching NO_SHOW stops whose event instant falls in the month. */
  static noShowMonthWhere(
    employeeId: string | { in: string[] },
    tenantId: string,
    monthKey: string,
  ) {
    const { start, end } = CorporateNoShowService.istMonthBounds(monthKey);
    return {
      employeeId,
      status: "NO_SHOW" as const,
      route: { tenantId },
      OR: [
        { actualDepartureTime: { gte: start, lt: end } },
        {
          actualDepartureTime: null,
          updatedAt: { gte: start, lt: end },
        },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // Counting & block state
  // ---------------------------------------------------------------------------

  /** Number of actual NO_SHOW stops for the employee in the given IST month. */
  async getMonthlyNoShowCount(
    tenantId: string,
    employeeId: string,
    monthKey: string,
    db: any = this.db,
  ): Promise<number> {
    return db.corporateRouteStop.count({
      where: CorporateNoShowService.noShowMonthWhere(
        employeeId,
        tenantId,
        monthKey,
      ),
    });
  }

  /** `noShowCountAtDecision` of the latest APPROVED request in the month (0 if none). */
  private async getApprovalBaseline(
    tenantId: string,
    employeeId: string,
    monthKey: string,
    db: any = this.db,
  ): Promise<number> {
    const latest = await db.corporateNoShowReactivationRequest.findFirst({
      where: {
        tenantId,
        employeeId,
        monthKey,
        status: "APPROVED",
      },
      orderBy: { reviewedAt: "desc" },
      select: { noShowCountAtDecision: true },
    });
    return latest?.noShowCountAtDecision ?? 0;
  }

  /**
   * Current block state for one employee.
   *
   * Two independent signals combine into `blocked`:
   *  - `persistentBlock`: `CorporateEmployee.noShowAccessBlocked` — set the
   *    moment the monthly limit is reached and cleared ONLY by an APPROVED
   *    reactivation request. Survives calendar-month rollover.
   *  - monthly trigger: the EFFECTIVE monthly count
   *    (`monthlyCount - baseline`, floored at 0) reaches
   *    NO_SHOW_MONTHLY_LIMIT within the current IST month. The baseline is
   *    the raw count snapshotted by the latest APPROVED reactivation this
   *    month, so an approval resets the counter to zero immediately while
   *    the raw NO_SHOW history stays intact.
   *
   * The returned `monthlyCount` is the effective (post-reset) count: 0 right
   * after an approval or at a month boundary, growing with each new no-show.
   *
   * When the monthly trigger fires, the persistent flag is written through
   * (best-effort, skipped inside caller transactions) so the block carries
   * into future months even if no further reads happen before rollover.
   */
  async getBlockState(
    tenantId: string,
    employeeId: string,
    at: Date = new Date(),
    db: any = this.db,
  ): Promise<{
    monthKey: string;
    monthlyCount: number;
    limit: number;
    baseline: number;
    persistentBlock: boolean;
    blocked: boolean;
  }> {
    const monthKey = CorporateNoShowService.istMonthKey(at);
    const [monthlyCount, baseline, employee] = await Promise.all([
      this.getMonthlyNoShowCount(tenantId, employeeId, monthKey, db),
      this.getApprovalBaseline(tenantId, employeeId, monthKey, db),
      db.corporateEmployee.findFirst({
        where: { id: employeeId, tenantId },
        select: { noShowAccessBlocked: true },
      }),
    ]);
    const persistentBlock = employee?.noShowAccessBlocked === true;
    // Effective count = no-shows since the latest approval this month
    // (baseline). Approval therefore resets the counter to zero; the raw
    // per-month count keeps accruing underneath for audit/history.
    const effectiveCount = Math.max(0, monthlyCount - baseline);
    const monthlyTriggered = effectiveCount >= NO_SHOW_MONTHLY_LIMIT;
    const blocked = persistentBlock || monthlyTriggered;

    if (monthlyTriggered && !persistentBlock && db === this.db) {
      // Persist the block now so it survives month rollover even if nothing
      // evaluates this employee again before the boundary.
      await this.persistBlockFlag(tenantId, employeeId, db).catch((err) => {
        // Block evaluation must never fail because of the flag write.
        this.logger.warn(
          `Failed to persist no-show block for employee ${employeeId}: ${err}`,
        );
      });
    }

    return {
      monthKey,
      monthlyCount: effectiveCount,
      limit: NO_SHOW_MONTHLY_LIMIT,
      baseline,
      persistentBlock,
      blocked,
    };
  }

  /** Sets the durable block flag (idempotent; keeps the earliest blockedAt). */
  private async persistBlockFlag(
    tenantId: string,
    employeeId: string,
    db: any = this.db,
  ): Promise<void> {
    await db.corporateEmployee.updateMany({
      where: { id: employeeId, tenantId, noShowAccessBlocked: false },
      data: {
        noShowAccessBlocked: true,
        noShowBlockedAt: new Date(),
        accessBlockedByNoShows: true,
      },
    });
  }

  /** Clears the durable block flag — called only on APPROVED decisions. */
  private async clearBlockFlag(
    tenantId: string,
    employeeId: string,
    db: any = this.db,
  ): Promise<void> {
    await db.corporateEmployee.updateMany({
      where: { id: employeeId, tenantId, noShowAccessBlocked: true },
      data: {
        noShowAccessBlocked: false,
        noShowBlockedAt: null,
        accessBlockedByNoShows: false,
        isActive: true,
      },
    });
  }

  /**
   * Batch variant of {@link getBlockState} for allocation paths.
   * Returns the set of employeeIds (from `employeeIds`) currently blocked.
   */
  async getBlockedEmployeeIds(
    tenantId: string,
    employeeIds: string[],
    at: Date = new Date(),
    db: any = this.db,
  ): Promise<Set<string>> {
    const unique = [...new Set(employeeIds.filter(Boolean))];
    if (unique.length === 0) return new Set();
    const monthKey = CorporateNoShowService.istMonthKey(at);

    const [counts, approvals, flaggedEmployees] = await Promise.all([
      db.corporateRouteStop.groupBy({
        by: ["employeeId"],
        where: CorporateNoShowService.noShowMonthWhere(
          { in: unique },
          tenantId,
          monthKey,
        ) as any,
        _count: { _all: true },
      }),
      db.corporateNoShowReactivationRequest.findMany({
        where: {
          tenantId,
          employeeId: { in: unique },
          monthKey,
          status: "APPROVED",
        },
        orderBy: { reviewedAt: "desc" },
        select: {
          employeeId: true,
          noShowCountAtDecision: true,
          reviewedAt: true,
        },
      }),
      db.corporateEmployee.findMany({
        where: { tenantId, id: { in: unique }, noShowAccessBlocked: true },
        select: { id: true },
      }),
    ]);

    const baselineByEmployee = new Map<string, number>();
    for (const approval of approvals) {
      // Rows are ordered decidedAt desc; first seen per employee is latest.
      if (!baselineByEmployee.has(approval.employeeId)) {
        baselineByEmployee.set(
          approval.employeeId,
          approval.noShowCountAtDecision ?? 0,
        );
      }
    }
    const countByEmployee = new Map<string, number>(
      counts.map((c: any) => [c.employeeId, c._count?._all ?? c._count ?? 0]),
    );

    const blocked = new Set<string>(
      (flaggedEmployees ?? []).map((e: any) => e.id),
    );
    const newlyTriggered: string[] = [];
    for (const employeeId of unique) {
      const monthlyCount = countByEmployee.get(employeeId) ?? 0;
      const baseline = baselineByEmployee.get(employeeId) ?? 0;
      if (monthlyCount >= baseline + NO_SHOW_MONTHLY_LIMIT) {
        if (!blocked.has(employeeId)) newlyTriggered.push(employeeId);
        blocked.add(employeeId);
      }
    }

    // Persist newly triggered blocks so they survive month rollover even if
    // nothing evaluates these employees again before the boundary.
    if (newlyTriggered.length > 0 && db === this.db) {
      await this.db.corporateEmployee
        .updateMany({
          where: {
            tenantId,
            id: { in: newlyTriggered },
            noShowAccessBlocked: false,
          },
          data: {
            noShowAccessBlocked: true,
            noShowBlockedAt: new Date(),
            accessBlockedByNoShows: true,
          },
        })
        .catch((err) => {
          this.logger.warn(`Failed to persist batch no-show blocks: ${err}`);
        });
    }
    return blocked;
  }

  /** Throws ForbiddenException when the employee is currently blocked. */
  async assertEmployeeAllocatable(
    tenantId: string,
    employeeId: string | null | undefined,
    at: Date = new Date(),
  ): Promise<void> {
    if (!employeeId) return;
    const state = await this.getBlockState(tenantId, employeeId, at);
    if (state.blocked) {
      throw new ForbiddenException(
        `Employee ${employeeId} is blocked from trip allocation: ${state.monthlyCount} no-shows this month (limit ${state.limit}). Manager reactivation approval is required.`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // No-show history (derived from actual NO_SHOW stops)
  // ---------------------------------------------------------------------------

  private serializeNoShowStop(stop: any) {
    const eventAt = stop.actualDepartureTime ?? stop.updatedAt;
    return {
      id: stop.id,
      date: eventAt ? new Date(eventAt).toISOString().slice(0, 10) : null,
      time: eventAt ? new Date(eventAt).toISOString().slice(11, 16) : null,
      tripType: stop.stopType,
      direction: stop.route?.direction ?? null,
      routeId: stop.routeId,
      shiftDate: stop.route?.shiftDate ?? null,
      reason: stop.noShowReason ?? null,
      status: "NO_SHOW",
    };
  }

  async listMyNoShows(userId: string) {
    const emp = await this.resolveEmployee(userId);
    const currentMonthKey = CorporateNoShowService.istMonthKey();
    await this.expireStalePending(emp.tenantId, emp.id);

    const [state, stops, latestRequest, reactivationRequests] =
      await Promise.all([
        this.getBlockState(emp.tenantId, emp.id),
        this.db.corporateRouteStop.findMany({
          where: CorporateNoShowService.noShowMonthWhere(
            emp.id,
            emp.tenantId,
            currentMonthKey,
          ) as any,
          orderBy: { actualDepartureTime: "desc" },
          take: 100,
          include: { route: { select: { direction: true, shiftDate: true } } },
        }),
        this.db.corporateNoShowReactivationRequest.findFirst({
          where: {
            tenantId: emp.tenantId,
            employeeId: emp.id,
            monthKey: currentMonthKey,
          },
          orderBy: { submittedAt: "desc" },
        }),
        this.db.corporateNoShowReactivationRequest.findMany({
          where: { tenantId: emp.tenantId, employeeId: emp.id },
          orderBy: { submittedAt: "desc" },
          take: 100,
        }),
      ]);

    return {
      monthKey: state.monthKey,
      monthlyCount: state.monthlyCount,
      limit: state.limit,
      blocked: state.blocked,
      persistentBlock: state.persistentBlock,
      history: stops.map((s: any) => this.serializeNoShowStop(s)),
      reactivation: latestRequest ? this.serializeRequest(latestRequest) : null,
      reactivationRequests: reactivationRequests.map((request: any) =>
        this.serializeRequest(request),
      ),
    };
  }

  // ---------------------------------------------------------------------------
  // Reactivation requests — employee side
  // ---------------------------------------------------------------------------

  private async resolveEmployee(userId: string) {
    const employee = await this.db.corporateEmployee.findFirst({
      where: {
        userId,
        isActive: true,
        tenant: { status: "ACTIVE" },
      },
      select: { id: true, tenantId: true, officeId: true, managerUserId: true, fullName: true },
    });
    if (!employee) {
      throw new NotFoundException(
        `Employee profile not found for user ${userId}`,
      );
    }
    return employee;
  }

  private serializeRequest(request: any) {
    const explanation = request.explanation ?? request.reason ?? null;
    const submittedAt = request.submittedAt ?? request.createdAt ?? null;
    const reviewedAt = request.reviewedAt ?? request.decidedAt ?? null;
    const reviewedById = request.reviewedById ?? request.decidedById ?? null;
    const managerNotes =
      request.managerNotes ?? request.decisionRemarks ?? null;
    return {
      id: request.id,
      tenantId: request.tenantId,
      employeeId: request.employeeId,
      monthKey: request.monthKey,
      reason: explanation,
      explanation,
      status: request.status,
      noShowCountAtDecision: request.noShowCountAtDecision,
      decidedById: reviewedById,
      reviewedById,
      decidedAt: reviewedAt,
      reviewedAt,
      decisionRemarks: managerNotes,
      managerNotes,
      createdAt: submittedAt,
      submittedAt,
      updatedAt: request.updatedAt,
    };
  }

  /** Marks PENDING requests whose monthKey is no longer current as EXPIRED. */
  async expireStalePending(
    tenantId: string,
    employeeId?: string,
    db: any = this.db,
  ): Promise<number> {
    const currentMonthKey = CorporateNoShowService.istMonthKey();
    const result = await db.corporateNoShowReactivationRequest.updateMany({
      where: {
        tenantId,
        ...(employeeId ? { employeeId } : {}),
        status: "PENDING",
        monthKey: { not: currentMonthKey },
      },
      data: { status: "EXPIRED", pendingEmployeeId: null },
    });
    return result.count;
  }

  /** POST /corporate/me/no-show-reactivation */
  async submitReactivation(userId: string, reason: string) {
    const emp = await this.resolveEmployee(userId);
    const trimmed = (reason ?? "").trim();
    if (trimmed.length < MIN_REASON_LENGTH) {
      throw new BadRequestException(
        `reason must be at least ${MIN_REASON_LENGTH} characters`,
      );
    }
    if (trimmed.length > MAX_REASON_LENGTH) {
      throw new BadRequestException(
        `reason must be at most ${MAX_REASON_LENGTH} characters`,
      );
    }

    await this.expireStalePending(emp.tenantId, emp.id);

    const state = await this.getBlockState(emp.tenantId, emp.id);
    if (!state.blocked) {
      throw new BadRequestException(
        "Reactivation can only be requested while transportation access is blocked",
      );
    }

    const existingPending =
      await this.db.corporateNoShowReactivationRequest.findFirst({
        where: {
          tenantId: emp.tenantId,
          employeeId: emp.id,
          monthKey: state.monthKey,
          status: "PENDING",
        },
      });
    if (existingPending) {
      throw new ConflictException(
        "A reactivation request is already pending for this month",
      );
    }

    const created = await this.db.corporateNoShowReactivationRequest.create({
      data: {
        tenantId: emp.tenantId,
        employeeId: emp.id,
        pendingEmployeeId: emp.id,
        monthKey: state.monthKey,
        explanation: trimmed,
        status: "PENDING",
      },
    });

    await this.audit.log({
      action: "CORPORATE_NO_SHOW_REACTIVATION_SUBMITTED",
      userId,
      entityId: created.id,
      entityType: "CORPORATE_NO_SHOW_REACTIVATION_REQUEST",
      metadata: {
        employeeId: emp.id,
        tenantId: emp.tenantId,
        monthKey: state.monthKey,
      },
    });

    if (emp.managerUserId && this.notifications) {
      await this.notifications
        .sendPushToUser(emp.managerUserId, {
          title: 'No-show reactivation request',
          body: `${emp.fullName ?? 'An employee'} requested no-show access reactivation for ${state.monthKey}.`,
          type: NotificationType.SYSTEM,
          saveInApp: true,
          actionUrl: '/manager/updates-approvals',
          data: { requestId: created.id, monthKey: state.monthKey, employeeId: emp.id },
        })
        .catch((err) => this.logger.warn(`Failed to notify manager of reactivation request: ${err?.message ?? err}`));
    }

    return this.serializeRequest(created);
  }

  // ---------------------------------------------------------------------------
  // Reactivation requests — manager side
  // ---------------------------------------------------------------------------

  /** GET /corporate/tenants/:id/no-show-reactivations */
  async listTenantRequests(tenantId: string, query?: ListReactivationQuery) {
    await this.expireStalePending(tenantId);

    const where: any = { tenantId };
    if (query?.status) {
      const status = String(query.status).toUpperCase();
      if (!["PENDING", "APPROVED", "REJECTED", "EXPIRED"].includes(status)) {
        throw new BadRequestException(`Invalid status ${query.status}`);
      }
      where.status = status;
    }
    if (query?.employeeId) where.employeeId = query.employeeId;
    if (query?.monthKey) where.monthKey = String(query.monthKey);

    const employeeWhere: Record<string, unknown> = {};
    if (query?.managerUserId) employeeWhere.managerUserId = query.managerUserId;
    const officeScope = query?.officeScope ?? null;
    if (officeScope) {
      if (query?.officeId && !officeScope.includes(query.officeId)) {
        throw new ForbiddenException(
          "Office is outside your corporate office scope",
        );
      }
      employeeWhere.officeId = query?.officeId ? query.officeId : { in: officeScope };
    } else if (query?.officeId) {
      employeeWhere.officeId = query.officeId;
    }
    if (Object.keys(employeeWhere).length > 0) where.employee = employeeWhere;

    const page = Math.max(1, query?.page ?? 1);
    const limit = Math.min(100, Math.max(1, query?.limit ?? 20));
    const [total, items] = await Promise.all([
      this.db.corporateNoShowReactivationRequest.count({ where }),
      this.db.corporateNoShowReactivationRequest.findMany({
        where,
        orderBy: { submittedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              officeId: true,
              office: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    return {
      items: items.map((r: any) => ({
        ...this.serializeRequest(r),
        employee: r.employee
          ? {
              id: r.employee.id,
              employeeCode: r.employee.employeeCode,
              fullName: r.employee.fullName,
              officeId: r.employee.officeId,
              officeName: r.employee.office?.name ?? null,
            }
          : null,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  private async loadRequestForDecision(
    tenantId: string,
    requestId: string,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const request = await this.db.corporateNoShowReactivationRequest.findFirst({
      where: { id: requestId, tenantId },
      include: { employee: { select: { id: true, officeId: true, managerUserId: true, userId: true, fullName: true } } },
    });
    if (!request) {
      throw new NotFoundException(
        `Reactivation request ${requestId} not found under tenant ${tenantId}`,
      );
    }
    if (
      officeScope &&
      request.employee?.officeId &&
      !officeScope.includes(request.employee.officeId)
    ) {
      throw new ForbiddenException(
        "Request belongs to an office outside your corporate office scope",
      );
    }
    if (managerUserId && request.employee?.managerUserId !== managerUserId) {
      throw new ForbiddenException(
        'Request belongs to an employee outside your team',
      );
    }
    return request;
  }

  private cleanRemarks(dto?: NoShowReactivationDecisionDto): string | null {
    const raw = dto?.remarks ?? dto?.rejectionReason ?? dto?.reason;
    if (raw === undefined || raw === null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    if (trimmed.length > MAX_REMARKS_LENGTH) {
      throw new BadRequestException(
        `remarks must be at most ${MAX_REMARKS_LENGTH} characters`,
      );
    }
    return trimmed;
  }

  /**
   * PATCH .../no-show-reactivations/:requestId/approve
   * Atomically (single transaction): claims the PENDING request, snapshots
   * the raw monthly count into `noShowCountAtDecision` — which resets the
   * effective monthly counter to zero — and clears the persistent block
   * flag. The employee re-blocks only after NO_SHOW_MONTHLY_LIMIT *new*
   * no-shows in the same IST month.
   */
  async approveRequest(
    tenantId: string,
    requestId: string,
    actorUserId: string,
    dto?: NoShowReactivationDecisionDto,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const request = await this.loadRequestForDecision(tenantId, requestId, officeScope, managerUserId);
    const currentMonthKey = CorporateNoShowService.istMonthKey();

    if (request.monthKey !== currentMonthKey) {
      // Persist the expiry, then refuse the stale decision.
      await this.db.corporateNoShowReactivationRequest.updateMany({
        where: { id: request.id, status: "PENDING" },
        data: { status: "EXPIRED", pendingEmployeeId: null },
      });
      throw new ConflictException(
        `Reactivation request ${requestId} expired at the end of month ${request.monthKey}`,
      );
    }
    if (request.status !== "PENDING") {
      throw new ConflictException(
        `Reactivation request ${requestId} is already ${request.status}`,
      );
    }

    const remarks = this.cleanRemarks(dto);

    const updated = await this.db.$transaction(async (tx: any) => {
      // Atomic claim: only one concurrent decision can move PENDING -> APPROVED.
      const claim = await tx.corporateNoShowReactivationRequest.updateMany({
        where: { id: request.id, status: "PENDING" },
        data: {
          status: "APPROVED",
          pendingEmployeeId: null,
          reviewedById: actorUserId,
          reviewedAt: new Date(),
          managerNotes: remarks,
        },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          `Reactivation request ${requestId} was already decided`,
        );
      }
      const monthlyCount = await this.getMonthlyNoShowCount(
        tenantId,
        request.employeeId,
        currentMonthKey,
        tx,
      );
      const updatedRequest = await tx.corporateNoShowReactivationRequest.update(
        {
          where: { id: request.id },
          data: { noShowCountAtDecision: monthlyCount },
        },
      );
      // Approval is the ONLY action that lifts the persistent block.
      await this.clearBlockFlag(tenantId, request.employeeId, tx);
      return updatedRequest;
    });

    await this.audit.log({
      action: "CORPORATE_NO_SHOW_REACTIVATION_APPROVED",
      userId: actorUserId,
      entityId: request.id,
      entityType: "CORPORATE_NO_SHOW_REACTIVATION_REQUEST",
      metadata: {
        tenantId,
        employeeId: request.employeeId,
        monthKey: request.monthKey,
        noShowCountAtDecision: updated.noShowCountAtDecision,
      },
    });

    await this.notifyRequestEmployee(request, 'APPROVED', remarks);

    return this.serializeRequest(updated);
  }

  /** PATCH .../no-show-reactivations/:requestId/reject */
  async rejectRequest(
    tenantId: string,
    requestId: string,
    actorUserId: string,
    dto?: NoShowReactivationDecisionDto,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const request = await this.loadRequestForDecision(tenantId, requestId, officeScope, managerUserId);
    const currentMonthKey = CorporateNoShowService.istMonthKey();

    if (request.monthKey !== currentMonthKey) {
      await this.db.corporateNoShowReactivationRequest.updateMany({
        where: { id: request.id, status: "PENDING" },
        data: { status: "EXPIRED", pendingEmployeeId: null },
      });
      throw new ConflictException(
        `Reactivation request ${requestId} expired at the end of month ${request.monthKey}`,
      );
    }
    if (request.status !== "PENDING") {
      throw new ConflictException(
        `Reactivation request ${requestId} is already ${request.status}`,
      );
    }

    const remarks = this.cleanRemarks(dto);

    const claim = await this.db.corporateNoShowReactivationRequest.updateMany({
      where: { id: request.id, status: "PENDING" },
      data: {
        status: "REJECTED",
        pendingEmployeeId: null,
        reviewedById: actorUserId,
        reviewedAt: new Date(),
        managerNotes: remarks,
      },
    });
    if (claim.count === 0) {
      throw new ConflictException(
        `Reactivation request ${requestId} was already decided`,
      );
    }
    const updated = await this.db.corporateNoShowReactivationRequest.findUnique(
      {
        where: { id: request.id },
      },
    );

    await this.audit.log({
      action: "CORPORATE_NO_SHOW_REACTIVATION_REJECTED",
      userId: actorUserId,
      entityId: request.id,
      entityType: "CORPORATE_NO_SHOW_REACTIVATION_REQUEST",
      metadata: {
        tenantId,
        employeeId: request.employeeId,
        monthKey: request.monthKey,
      },
    });

    await this.notifyRequestEmployee(request, 'REJECTED', remarks);

    return this.serializeRequest(updated);
  }

  private async notifyRequestEmployee(
    request: { id: string; monthKey?: string | null; employee?: { userId?: string | null; fullName?: string | null } | null },
    decision: 'APPROVED' | 'REJECTED',
    remarks?: string | null,
  ) {
    const userId = request.employee?.userId;
    if (!userId || !this.notifications) return;
    const approved = decision === 'APPROVED';
    await this.notifications
      .sendPushToUser(userId, {
        title: approved ? 'Reactivation approved' : 'Reactivation rejected',
        body: approved
          ? `Your no-show reactivation request for ${request.monthKey ?? 'this month'} was approved.`
          : `Your no-show reactivation request was rejected${remarks ? `: ${remarks}` : '.'}`,
        type: NotificationType.SYSTEM,
        saveInApp: true,
        actionUrl: `/no-shows/reactivation-requests?requestId=${encodeURIComponent(request.id)}`,
        data: {
          kind: 'no-show-reactivation',
          requestId: request.id,
          monthKey: request.monthKey,
          status: decision,
        },
      })
      .catch((err) => this.logger.warn(`Failed to notify employee of reactivation decision: ${err?.message ?? err}`));
  }
}
