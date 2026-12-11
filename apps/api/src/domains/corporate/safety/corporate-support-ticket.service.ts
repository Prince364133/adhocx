import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import {
  CorporateTicketCategory,
  CorporateTicketCommentVisibility,
  CorporateTicketPriority,
  CorporateTicketStatus,
  NotificationType,
  UserRole,
} from '@adhocx/contracts';
import { DatabaseService } from '../../../database/database.service';
import { NotificationsService } from '../../../modules/notifications/notifications.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { RedisService } from '../../../redis/redis.service';
import { StorageService } from '../../../common/storage/storage.service';
import { isCorporateManagerRole } from '../../../common/utils/corporate-manager';
import { CreateSupportTicketDto, SupportTicketResponse } from '../rider/corporate-rider.types';
import {
  AssignCorporateTicketDto,
  CorporateTicketActivityResponse,
  CorporateTicketMessageResponse,
  CreateCorporateTicketMessageDto,
  ReopenCorporateTicketDto,
  SupportTicketListQuery,
  TicketAttachmentInput,
  TICKET_ALLOWED_TRANSITIONS,
} from "./safety.types";

export interface SupportTicketActor {
  userId?: string;
  role: string;
  corporateTenantId?: string;
  corporateEmployeeId?: string;
  managerUserId?: string;
}

const TICKET_STATUSES = new Set<string>(Object.values(CorporateTicketStatus));

/**
 * Single owner of CorporateSupportTicket writes (doc 19 §0: safety/ owns support tickets).
 * Used by the rider self-service API (/corporate/me/tickets) and the corporate / admin support
 * desk (/corporate/support/tickets).
 */
@Injectable()
export class CorporateSupportTicketService {
  private readonly logger = new Logger(CorporateSupportTicketService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional()
    private readonly redis?: RedisService,
    @Optional()
    private readonly storage?: StorageService,
  ) {}

  /** SLA by priority: CRITICAL = 30m, HIGH = 60m, others = 240m (4h). */
  static slaMinutesFor(priority: CorporateTicketPriority): number {
    if (priority === CorporateTicketPriority.CRITICAL) return 30;
    if (priority === CorporateTicketPriority.HIGH) return 60;
    return 240;
  }

  /**
   * Creates a ticket for an already-resolved employee (tenant comes from the employee row), or
   * for corporate staff with no linked employee when `tenantId` is supplied explicitly.
   */
  async createTicket(
    employee: { id: string; tenantId: string } | null,
    dto: CreateSupportTicketDto,
    actor?: SupportTicketActor,
    attachments: TicketAttachmentInput[] = [],
    idempotencyKey?: string,
    tenantId?: string,
  ): Promise<SupportTicketResponse> {
    const ticketTenantId = employee?.tenantId ?? tenantId;
    if (!ticketTenantId) {
      throw new BadRequestException(
        "tenantId is required to create a support ticket",
      );
    }
    const subject = dto.subject?.trim();
    const description = dto.description?.trim();
    if (!subject) {
      throw new BadRequestException("Ticket title is required");
    }
    if (subject.length > 200) {
      throw new BadRequestException(
        "Ticket title must be 200 characters or fewer",
      );
    }
    if (!description) {
      throw new BadRequestException("Description is required");
    }
    const isEmployee = actor?.role === UserRole.EMPLOYEE;
    if (isEmployee && description.length < 15) {
      throw new BadRequestException(
        "Description must be at least 15 characters",
      );
    }
    const maxDescriptionLength = isEmployee ? 500 : 10_000;
    if (description.length > maxDescriptionLength) {
      const maxDescriptionLabel = isEmployee ? "500" : "10,000";
      throw new BadRequestException(
        `Description must be ${maxDescriptionLabel} characters or fewer`,
      );
    }
    if (!Object.values(CorporateTicketCategory).includes(dto.category)) {
      throw new BadRequestException("A valid ticket category is required");
    }
    if (
      !Object.values(CorporateTicketPriority).includes(
        dto.priority || CorporateTicketPriority.MEDIUM,
      )
    ) {
      throw new BadRequestException("A valid ticket priority is required");
    }
    if (attachments.length > 5) {
      throw new BadRequestException("A ticket can have at most 5 images");
    }
    if (actor?.userId) {
      await this.consumeRateLimit(
        `support:create:${actor.userId}`,
        "SUPPORT_TICKET_CREATE_LIMIT",
        5,
        3600,
      );
    }

    if (idempotencyKey) {
      const prior = await this.db.corporateSupportTicket.findUnique({
        where: { idempotencyKey },
      });
      if (prior) {
        if (prior.tenantId !== ticketTenantId)
          throw new ConflictException("Idempotency key already used");
        if (attachments.length)
          throw new ConflictException(
            "Ticket submission already processed; retry without attachments",
          );
        const safePrior: any = { ...prior };
        if (actor?.role !== "ADMIN" && actor?.role !== "OPS")
          delete safePrior.adminNotes;
        return safePrior as SupportTicketResponse;
      }
    }

    if (actor?.role === UserRole.EMPLOYEE && employee) {
      const activeTicket = await this.db.corporateSupportTicket.findFirst({
        where: {
          employeeId: employee.id,
          status: {
            notIn: [
              CorporateTicketStatus.RESOLVED,
              CorporateTicketStatus.CLOSED,
            ],
          },
        },
        select: { id: true },
      });
      if (activeTicket) {
        throw new ConflictException(
          "You already have an open support ticket. Wait until it is closed before creating another.",
        );
      }
    }

    if (
      dto.routeId &&
      typeof this.db.corporateRoute?.findUnique === "function"
    ) {
      const targetRoute: any = await this.db.corporateRoute.findUnique({
        where: { id: dto.routeId },
        select: { id: true, tenantId: true },
      });
      if (!targetRoute || targetRoute.tenantId !== ticketTenantId) {
        throw new ForbiddenException(
          "Selected route does not belong to this corporate tenant",
        );
      }
      if (
        actor?.role === "EMPLOYEE" &&
        employee?.id &&
        typeof this.db.corporateRouteStop?.findFirst === "function"
      ) {
        const ownStop = await this.db.corporateRouteStop.findFirst({
          where: { routeId: dto.routeId, employeeId: employee.id },
          select: { id: true },
        });
        if (!ownStop) {
          throw new ForbiddenException(
            "You can only link tickets to your own assigned routes",
          );
        }
      }
    }

    const priority = dto.priority || CorporateTicketPriority.MEDIUM;
    const slaMinutes = CorporateSupportTicketService.slaMinutesFor(priority);
    const ticketNumber = `TCK-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 8).toUpperCase()}`;

    const ticket = await this.db.$transaction(async (tx) => {
      const created = await tx.corporateSupportTicket.create({
        data: {
          ticketNumber,
          tenantId: ticketTenantId,
          employeeId: employee?.id ?? null,
          routeId: dto.routeId ?? null,
          stopId: dto.stopId ?? null,
          category: dto.category,
          priority,
          status: "OPEN",
          subject,
          description,
          raisedByUserId: actor?.userId,
          idempotencyKey,
          slaMinutes,
        },
      });
      if (actor?.userId) {
        await tx.corporateSupportTicketActivity.create({
          data: {
            ticketId: created.id,
            performedBy: actor.userId,
            action: "CREATED",
            description: "Ticket created",
            visibility: CorporateTicketCommentVisibility.PUBLIC,
          },
        });
      }
      if (attachments.length) {
        await tx.corporateSupportTicketAttachment.createMany({
          data: attachments.map((attachment) => ({
            ...attachment,
            ticketId: created.id,
          })),
        });
      }
      return created;
    });

    this.notifications.emitEvent("admin:support", "CORPORATE_TICKET_CREATED", {
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      tenantId: ticketTenantId,
      employeeId: employee?.id ?? null,
      priority,
      category: dto.category,
      subject: ticket.subject,
    });
    this.notifyTenantSupportUsers(
      ticketTenantId,
      `New support ticket ${ticket.ticketNumber}`,
      ticket.subject || "A new support ticket was raised.",
      {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        kind: "ticket_created",
      },
      actor?.role,
      employee?.id,
    );

    if (!actor || actor.role === UserRole.EMPLOYEE) {
      await this.notifyTicketCounterparty(
        {
          id: ticket.id,
          ticketNumber: ticket.ticketNumber,
          tenantId: ticketTenantId,
          employeeId: employee?.id ?? null,
        },
        actor ?? { role: UserRole.EMPLOYEE },
        {
          title: `New support ticket ${ticket.ticketNumber}`,
          body: ticket.subject,
          data: { category: dto.category, priority },
          idempotencyKey: `ticket-created:${ticket.id}`,
        },
      );
    }

    if (actor) {
      await this.audit.log({
        action: "CORPORATE_SUPPORT_TICKET_CREATED",
        userId: actor.userId,
        actorRole: actor.role,
        entityId: ticket.id,
        entityType: "CORPORATE_SUPPORT_TICKET",
        metadata: {
          tenantId: ticketTenantId,
          employeeId: employee?.id ?? null,
          priority,
          category: dto.category,
        },
      });
    }

    return this.getTicket(ticket.id, actor);
  }

  /**
   * Corporate portal create, optionally on behalf of an employee. `tenantId` is the caller's
   * tenant for corporate roles (forced by CorporateAccessGuard) and optional for ADMIN; when an
   * employee is selected they must belong to it. Corporate staff may omit the employee entirely.
   */
  async createForEmployee(
    employeeId: string | undefined,
    tenantId: string | undefined,
    dto: CreateSupportTicketDto,
    actor: SupportTicketActor,
    attachments: TicketAttachmentInput[] = [],
    idempotencyKey?: string,
  ): Promise<SupportTicketResponse> {
    const employee = employeeId
      ? await this.db.corporateEmployee.findUnique({
          where: { id: employeeId },
          select: { id: true, tenantId: true, userId: true },
        })
      : actor.role === UserRole.EMPLOYEE && actor.userId
        ? await this.db.corporateEmployee.findUnique({
            where: { userId: actor.userId },
            select: { id: true, tenantId: true, userId: true },
          })
        : null;
    if (employeeId && !employee) {
      throw new BadRequestException(
        "A valid employee must be selected for this ticket",
      );
    }
    if (actor.role === "EMPLOYEE") {
      if (!employee) {
        throw new ForbiddenException(
          "No corporate employee profile is linked to this account",
        );
      }
      if (employee.userId !== actor.userId) {
        throw new ForbiddenException(
          "Employees may only raise tickets for themselves",
        );
      }
    }
    if (tenantId && employee && employee.tenantId !== tenantId) {
      throw new ForbiddenException("Employee belongs to another tenant");
    }
    const effectiveTenantId =
      employee?.tenantId ?? tenantId ?? actor.corporateTenantId;
    if (!effectiveTenantId) {
      throw new BadRequestException("tenantId is required for this ticket");
    }
    if (
      !employee &&
      actor.role !== UserRole.ADMIN &&
      actor.role !== UserRole.OPS &&
      actor.role !== UserRole.CORPORATE_ADMIN &&
      actor.role !== UserRole.CORPORATE_MANAGER
    ) {
      throw new ForbiddenException(
        "This role cannot create company-wide tickets",
      );
    }
    return this.createTicket(
      employee,
      dto,
      actor,
      attachments,
      idempotencyKey,
      effectiveTenantId,
    );
  }

  async findIdempotentTicket(
    key: string | undefined,
    tenantId: string | undefined,
    actor: SupportTicketActor,
  ) {
    if (!key) return null;
    if (key.length > 64)
      throw new BadRequestException(
        "Idempotency-Key must be 64 characters or fewer",
      );
    const prior = await this.db.corporateSupportTicket.findUnique({
      where: { idempotencyKey: key },
    });
    if (!prior) return null;
    if (
      prior.tenantId !== tenantId ||
      (actor.role === "EMPLOYEE" && prior.raisedByUserId !== actor.userId)
    ) {
      throw new ConflictException("Idempotency key already used");
    }
    return this.getTicket(prior.id, actor);
  }

  private async consumeRateLimit(
    key: string,
    envName: string,
    defaultLimit: number,
    defaultWindow: number,
  ) {
    if (!this.redis) return;
    const limit = Number(process.env[envName] || defaultLimit);
    const windowSeconds = Number(
      process.env.SUPPORT_RATE_LIMIT_WINDOW_SECONDS || defaultWindow,
    );
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      !Number.isInteger(windowSeconds) ||
      windowSeconds < 1
    ) {
      throw new Error(
        "Support rate-limit configuration must use positive integer limits and windows",
      );
    }
    const result = await this.redis.checkRateLimit(key, limit, windowSeconds);
    if (!result.allowed) {
      throw new HttpException(
        `Too many support requests. Try again in ${result.resetAfter} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async listTickets(
    query: SupportTicketListQuery = {},
    actor?: SupportTicketActor,
  ): Promise<SupportTicketResponse[]> {
    const where: Record<string, unknown> = {};
    if (query.tenantId) where.tenantId = query.tenantId;
    if (actor?.role === UserRole.CORPORATE_MANAGER && !actor.managerUserId) {
      throw new ForbiddenException('Manager identity is required to list support tickets');
    }
    if (actor?.role === UserRole.CORPORATE_MANAGER) {
      where.employee = { managerUserId: actor.managerUserId };
    }
    if (query.employeeId) where.employeeId = query.employeeId;
    else if (query.employeeTickets === "only") where.employeeId = { not: null };
    else if (query.employeeTickets === "exclude") where.employeeId = null;
    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.category) where.category = query.category;
    if (query.search && query.search.trim()) {
      const q = query.search.trim();
      where.OR = [
        { ticketNumber: { contains: q, mode: "insensitive" } },
        { subject: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
        { tenant: { name: { contains: q, mode: "insensitive" } } },
        { tenant: { code: { contains: q, mode: "insensitive" } } },
        { employee: { fullName: { contains: q, mode: "insensitive" } } },
        { employee: { phoneNumber: { contains: q } } },
        { employee: { employeeCode: { contains: q, mode: "insensitive" } } },
      ];
    }
    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    const limit = Number.isFinite(query.limit)
      ? Math.min(200, Math.max(1, Number(query.limit)))
      : 50;
    const offset = Number.isFinite(query.offset)
      ? Math.max(0, Number(query.offset))
      : 0;

    const tickets: any[] = await this.db.corporateSupportTicket.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
      include: {
        tenant: { select: { id: true, name: true, code: true } },
        employee: {
          select: {
            id: true,
            fullName: true,
            employeeCode: true,
            phoneNumber: true,
            email: true,
          },
        },
      },
    });

    const assigneeIds = Array.from(
      new Set(tickets.map((t) => t.assignedToUserId).filter(Boolean)),
    );
    const assignees =
      assigneeIds.length > 0 && this.db.user?.findMany
        ? await this.db.user.findMany({
            where: { id: { in: assigneeIds } },
            select: { id: true, fullName: true, email: true, role: true },
          })
        : [];
    const assigneeMap = new Map((assignees || []).map((u: any) => [u.id, u]));

    const raisedByIds = Array.from(
      new Set(tickets.map((t) => t.raisedByUserId).filter(Boolean)),
    );
    const raisedByUsers =
      raisedByIds.length > 0 && this.db.user?.findMany
        ? await this.db.user.findMany({
            where: { id: { in: raisedByIds } },
            select: { id: true, fullName: true, email: true, role: true },
          })
        : [];
    const raisedByMap = new Map(
      (raisedByUsers || []).map((u: any) => [u.id, u]),
    );

    const resolvedByIds = Array.from(
      new Set(tickets.map((t) => t.resolvedByUserId).filter(Boolean)),
    );
    const resolvedByUsers =
      resolvedByIds.length > 0 && this.db.user?.findMany
        ? await this.db.user.findMany({
            where: { id: { in: resolvedByIds } },
            select: { id: true, fullName: true, email: true, role: true },
          })
        : [];
    const resolvedByMap = new Map(
      (resolvedByUsers || []).map((u: any) => [u.id, u]),
    );

    const canSeeInternal = actor?.role === "ADMIN" || actor?.role === "OPS";
    const routeIds = Array.from(
      new Set(tickets.map((t) => t.routeId).filter(Boolean)),
    );
    const routes =
      routeIds.length > 0 && this.db.corporateRoute?.findMany
        ? await this.db.corporateRoute.findMany({
            where: { id: { in: routeIds } },
            include: {
              driver: {
                select: {
                  id: true,
                  fullName: true,
                  vehiclePlate: true,
                  user: {
                    select: {
                      fullName: true,
                      ...(canSeeInternal ? { phone: true, email: true } : {}),
                    },
                  },
                },
              },
              vehicle: {
                select: {
                  id: true,
                  registrationNumber: true,
                  model: true,
                  make: true,
                },
              },
              office: {
                select: { id: true, name: true, code: true, addressText: true },
              },
            },
          })
        : [];
    const routeMap = new Map((routes || []).map((r: any) => [r.id, r]));

    const stopIds = Array.from(
      new Set(tickets.map((t) => t.stopId).filter(Boolean)),
    );
    const stops =
      stopIds.length > 0 && this.db.corporateRouteStop?.findMany
        ? await this.db.corporateRouteStop.findMany({
            where: { id: { in: stopIds } },
            select: {
              id: true,
              routeId: true,
              stopSequence: true,
              stopType: true,
              employeeId: true,
              addressText: true,
              employeeName: true,
              employeePhone: true,
              plannedEta: true,
              actualArrivalTime: true,
              actualDepartureTime: true,
              status: true,
              employee: {
                select: {
                  id: true,
                  fullName: true,
                  employeeCode: true,
                  phoneNumber: true,
                  email: true,
                },
              },
            },
          })
        : [];
    const stopMap = new Map((stops || []).map((s: any) => [s.id, s]));

    const mapped = tickets.map((t) => {
      const rawRoute = t.routeId ? routeMap.get(t.routeId) || null : null;
      const route =
        rawRoute && rawRoute.tenantId === t.tenantId ? rawRoute : null;
      const driver = route?.driver
        ? {
            id: route.driver.id,
            name:
              route.driver.user?.fullName || route.driver.fullName || "Driver",
            phone: canSeeInternal ? route.driver.user?.phone || null : null,
            email: canSeeInternal ? route.driver.user?.email || null : null,
            vehiclePlate:
              route.vehicle?.registrationNumber ||
              route.driver.vehiclePlate ||
              null,
          }
        : null;

      const stopRec = t.stopId ? stopMap.get(t.stopId) || null : null;
      const stop =
        stopRec && route && stopRec.routeId === t.routeId ? stopRec : null;

      const item: any = {
        ...t,
        assignedToUser: t.assignedToUserId
          ? assigneeMap.get(t.assignedToUserId) || null
          : null,
        raisedByUser: t.raisedByUserId
          ? raisedByMap.get(t.raisedByUserId) || null
          : null,
        resolvedByUser: t.resolvedByUserId
          ? resolvedByMap.get(t.resolvedByUserId) || null
          : null,
        route: route ? { ...route, driver } : null,
        driver,
        stop,
      };
      if (!canSeeInternal) {
        delete item.adminNotes;
      }
      return item;
    });

    const unreadFlags = await this.computeTicketUnreadFlags(tickets);
    mapped.forEach((item: any, index: number) => {
      const flags = unreadFlags.get(tickets[index].id);
      item.unreadForCorporate = flags?.corporate === true;
      item.unreadForAdmin = flags?.admin === true;
    });

    return mapped as SupportTicketResponse[];
  }

  async ticketSummary(query: Pick<SupportTicketListQuery, 'tenantId' | 'employeeId'> & { managerUserId?: string } = {}) {
    const where = {
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.employeeId ? { employeeId: query.employeeId } : {}),
      ...(query.managerUserId ? { employee: { managerUserId: query.managerUserId } } : {}),
    };
    const [
      total,
      open,
      reopened,
      assigned,
      inProgress,
      waitingForCorporate,
      resolved,
      closed,
    ] = await Promise.all([
      this.db.corporateSupportTicket.count({ where }),
      this.db.corporateSupportTicket.count({
        where: { ...where, status: CorporateTicketStatus.OPEN },
      }),
      this.db.corporateSupportTicket.count({
        where: { ...where, status: CorporateTicketStatus.REOPENED },
      }),
      this.db.corporateSupportTicket.count({
        where: { ...where, status: CorporateTicketStatus.ASSIGNED },
      }),
      this.db.corporateSupportTicket.count({
        where: { ...where, status: CorporateTicketStatus.IN_PROGRESS },
      }),
      this.db.corporateSupportTicket.count({
        where: {
          ...where,
          status: CorporateTicketStatus.WAITING_FOR_CORPORATE,
        },
      }),
      this.db.corporateSupportTicket.count({
        where: { ...where, status: CorporateTicketStatus.RESOLVED },
      }),
      this.db.corporateSupportTicket.count({
        where: { ...where, status: CorporateTicketStatus.CLOSED },
      }),
    ]);
    return {
      total,
      open: open + reopened + assigned,
      assigned,
      unassigned: await this.db.corporateSupportTicket.count({
        where: {
          ...where,
          assignedTeam: null,
          assignedToUserId: null,
          status: {
            notIn: [
              CorporateTicketStatus.RESOLVED,
              CorporateTicketStatus.CLOSED,
            ],
          },
        },
      }),
      inProgress,
      waitingForCorporate,
      resolved,
      closed,
    };
  }

  /** Tickets of one employee, newest first (rider self-service). */
  async listEmployeeTickets(
    employeeId: string,
  ): Promise<SupportTicketResponse[]> {
    const tickets = await this.db.corporateSupportTicket.findMany({
      where: { employeeId },
      orderBy: { createdAt: "desc" },
    });
    const unreadFlags = await this.computeTicketUnreadFlags(tickets);
    return tickets.map(({ adminNotes: _adminNotes, ...ticket }) => ({
      ...ticket,
      unreadForCorporate: unreadFlags.get(ticket.id)?.corporate === true,
      unreadForAdmin: unreadFlags.get(ticket.id)?.admin === true,
    })) as SupportTicketResponse[];
  }

  /**
   * Computes per-audience unread flags for a set of tickets. Replies can live in
   * either corporate_ticket_messages or the legacy corporate_support_ticket_comments
   * table, so both are considered. Corporate audience never sees internal items.
   */
  private async computeTicketUnreadFlags(
    tickets: Array<{
      id: string;
      corporateMessagesReadAt?: Date | null;
      adminMessagesReadAt?: Date | null;
    }>,
  ): Promise<Map<string, { corporate: boolean; admin: boolean }>> {
    const result = new Map<string, { corporate: boolean; admin: boolean }>();
    if (!tickets.length) return result;
    const ticketIds = tickets.map((t) => t.id);
    const [messageRows, commentRows] = await Promise.all([
      this.db.corporateTicketMessage?.findMany
        ? this.db.corporateTicketMessage.findMany({
            where: { ticketId: { in: ticketIds } },
            select: { ticketId: true, isInternal: true, createdAt: true },
          })
        : [],
      typeof (this.db as any).corporateSupportTicketComment?.findMany ===
      "function"
        ? (this.db as any).corporateSupportTicketComment.findMany({
            where: { ticketId: { in: ticketIds } },
            select: { ticketId: true, visibility: true, createdAt: true },
          })
        : [],
    ]);

    const isPublicComment = (row: any) =>
      row.visibility === CorporateTicketCommentVisibility.PUBLIC;
    for (const ticket of tickets) {
      result.set(ticket.id, {
        corporate:
          this.hasUnreadRow(
            messageRows,
            ticket.id,
            ticket.corporateMessagesReadAt,
            (row: any) => !row.isInternal,
          ) ||
          this.hasUnreadRow(
            commentRows,
            ticket.id,
            ticket.corporateMessagesReadAt,
            isPublicComment,
          ),
        admin:
          this.hasUnreadRow(
            messageRows,
            ticket.id,
            ticket.adminMessagesReadAt,
            () => true,
          ) ||
          this.hasUnreadRow(
            commentRows,
            ticket.id,
            ticket.adminMessagesReadAt,
            () => true,
          ),
      });
    }
    return result;
  }

  private hasUnreadRow<T extends { ticketId: string; createdAt: Date }>(
    rows: T[],
    ticketId: string,
    cursor: Date | null | undefined,
    predicate: (row: T) => boolean,
  ): boolean {
    const threshold = cursor ? cursor.getTime() : 0;
    return rows.some(
      (row) =>
        row.ticketId === ticketId &&
        row.createdAt.getTime() > threshold &&
        predicate(row),
    );
  }

  async getEmployeeIdForUser(userId: string): Promise<string> {
    const employee = await this.db.corporateEmployee.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!employee)
      throw new ForbiddenException(
        "No corporate employee profile is linked to this account",
      );
    return employee.id;
  }

  async assertOpsTicket(id: string, actor: SupportTicketActor) {
    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id },
      select: { id: true, assignedTeam: true, assignedToUserId: true },
    });
    if (!ticket) throw new NotFoundException(`Support ticket ${id} not found`);
    if (
      ticket.assignedToUserId !== actor.userId &&
      ticket.assignedTeam?.toUpperCase() !== "OPS"
    ) {
      throw new ForbiddenException(
        "This ticket is not assigned to your operational team",
      );
    }
    return ticket;
  }

  async getOpsTicket(
    id: string,
    actor: SupportTicketActor,
  ): Promise<SupportTicketResponse> {
    await this.assertOpsTicket(id, actor);
    return this.getTicket(id, actor);
  }

  async getTicket(
    id: string,
    actor?: SupportTicketActor,
  ): Promise<SupportTicketResponse> {
    const ticket: any = await this.db.corporateSupportTicket.findUnique({
      where: { id },
      include: {
        tenant: { select: { id: true, name: true, code: true } },
        employee: {
          select: {
            id: true,
            fullName: true,
            employeeCode: true,
            phoneNumber: true,
            email: true,
          },
        },
        comments: { orderBy: { createdAt: "asc" } },
        activities: { orderBy: { createdAt: "asc" } },
        attachments: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!ticket) {
      throw new NotFoundException(`Support ticket ${id} not found`);
    }
    if (actor) await this.assertTicketAccess(ticket, actor);

    const userSelect = {
      id: true,
      fullName: true,
      email: true,
      role: true,
    } as const;
    const findTicketUser = (userId?: string | null) =>
      userId && this.db.user?.findUnique
        ? this.db.user.findUnique({ where: { id: userId }, select: userSelect })
        : Promise.resolve(null);
    const [assignedToUser, raisedByUser, resolvedByUser] = await Promise.all([
      findTicketUser(ticket.assignedToUserId),
      findTicketUser(ticket.raisedByUserId),
      findTicketUser(ticket.resolvedByUserId),
    ]);
    ticket.assignedToUser = assignedToUser;
    ticket.raisedByUser = raisedByUser;
    ticket.resolvedByUser = resolvedByUser;

    const canSeeInternal = actor?.role === "ADMIN" || actor?.role === "OPS";
    if (ticket.routeId && this.db.corporateRoute?.findUnique) {
      const routeRec: any = await this.db.corporateRoute.findUnique({
        where: { id: ticket.routeId },
        include: {
          driver: {
            select: {
              id: true,
              fullName: true,
              vehiclePlate: true,
              user: {
                select: {
                  fullName: true,
                  ...(canSeeInternal ? { phone: true, email: true } : {}),
                },
              },
            },
          },
          vehicle: {
            select: {
              id: true,
              registrationNumber: true,
              model: true,
              make: true,
            },
          },
          office: {
            select: { id: true, name: true, code: true, addressText: true },
          },
        },
      });
      if (routeRec && routeRec.tenantId === ticket.tenantId) {
        const driver = routeRec.driver
          ? {
              id: routeRec.driver.id,
              name:
                routeRec.driver.user?.fullName ||
                routeRec.driver.fullName ||
                "Driver",
              phone: canSeeInternal
                ? routeRec.driver.user?.phone || null
                : null,
              email: canSeeInternal
                ? routeRec.driver.user?.email || null
                : null,
              vehiclePlate:
                routeRec.vehicle?.registrationNumber ||
                routeRec.driver.vehiclePlate ||
                null,
            }
          : null;
        ticket.route = { ...routeRec, driver };
        ticket.driver = driver;

        if (
          ticket.stopId &&
          typeof this.db.corporateRouteStop?.findUnique === "function"
        ) {
          const stopRec: any = await this.db.corporateRouteStop.findUnique({
            where: { id: ticket.stopId },
            select: {
              id: true,
              routeId: true,
              stopSequence: true,
              stopType: true,
              employeeId: true,
              addressText: true,
              employeeName: true,
              employeePhone: true,
              plannedEta: true,
              actualArrivalTime: true,
              actualDepartureTime: true,
              status: true,
              employee: {
                select: {
                  id: true,
                  fullName: true,
                  employeeCode: true,
                  phoneNumber: true,
                  email: true,
                },
              },
            },
          });
          if (stopRec && stopRec.routeId === ticket.routeId) {
            ticket.stop = stopRec;
          }
        }
      }
    }

    const allComments = ticket.comments ?? [];
    const allActivities = ticket.activities ?? [];
    const ticketAttachments = ticket.attachments ?? [];
    const comments = canSeeInternal
      ? allComments
      : allComments.filter(
          (comment: any) =>
            comment.visibility === CorporateTicketCommentVisibility.PUBLIC,
        );
    const activities = canSeeInternal
      ? allActivities
      : allActivities.filter(
          (activity: any) =>
            activity.visibility === CorporateTicketCommentVisibility.PUBLIC,
        );
    const attachments = await Promise.all(
      ticketAttachments.map(async (attachment: any) => {
        let url = "";
        if (this.storage) {
          try {
            url = await this.storage.getPrivateDocumentAccessUrl(
              attachment.storageReference,
            );
          } catch (error) {
            this.logger.warn(
              `Failed to sign support ticket attachment ${attachment.id}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        return { ...attachment, url, storageReference: undefined };
      }),
    );
    const result = { ...ticket, comments, activities, attachments };
    if (!canSeeInternal) delete (result as Partial<typeof result>).adminNotes;
    return result as unknown as SupportTicketResponse;
  }

  /**
   * Persist in-app notifications for the tenant's corporate users (admins/managers)
   * so support-ticket activity shows up in the portal notification bell.
   */
  private notifyTenantSupportUsers(
    tenantId: string | null | undefined,
    title: string,
    body: string,
    data: Record<string, any> = {},
    actorRole?: UserRole | string | null,
    employeeId?: string | null,
  ): void {
    // Only notify for actions coming from other portals (employee app, admin/ops).
    // Corporate portal users already see their own actions — skip self-portal noise.
    if (
      actorRole === UserRole.CORPORATE_ADMIN ||
      actorRole === UserRole.CORPORATE_MANAGER
    )
      return;
    if (!tenantId || typeof this.db?.user?.findMany !== "function") {
      this.logger.warn(
        `Support notification skipped: tenantId=${tenantId} db.user=${Boolean(this.db?.user)}`,
      );
      return;
    }
    void Promise.resolve(
      this.db.user.findMany({
        where: {
          corporateTenantId: tenantId,
          role: { in: [UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER] },
          status: "ACTIVE",
        },
        select: { id: true, role: true },
      }),
    )
      .then(async (users) => {
        if (!Array.isArray(users) || users.length === 0) return;
        // Employee-linked tickets only reach the employee's own manager;
        // CORPORATE_ADMIN accounts always see every ticket event.
        let managerUserId: string | null | undefined;
        if (employeeId && typeof this.db?.corporateEmployee?.findUnique === 'function') {
          const employee = await this.db.corporateEmployee.findUnique({
            where: { id: employeeId },
            select: { managerUserId: true },
          });
          managerUserId = employee?.managerUserId ?? null;
        }
        const recipients = users.filter(
          (user: any) =>
            user.role === UserRole.CORPORATE_ADMIN ||
            (isCorporateManagerRole(user.role) && user.id === managerUserId),
        );
        if (recipients.length === 0) return;
        this.logger.log(`Support notification '${title}' -> ${recipients.length} tenant user(s)`);
        for (const user of recipients) {
          void Promise.resolve(
            this.notifications?.sendPushToUser?.(user.id, {
              title,
              body,
              type: NotificationType.SYSTEM,
              data: { ...data, actionUrl: this.supportNotificationUrl(data) },
              saveInApp: true,
            }),
          ).catch((err) => {
            this.logger.warn(
              `Support notification send failed for user ${user.id}: ${err instanceof Error ? err.message : String(err)}`,
            );
          });
        }
      })
      .catch((error) => {
        this.logger.warn(
          `Failed to load tenant users for support notification: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }

  /**
   * Deep link into the corporate portal's Employee Support drawer for a ticket
   * notification, including the exact conversation message or activity entry
   * when the payload carries one. Falls back to the module root.
   */
  private supportNotificationUrl(data: Record<string, any>): string {
    const ticketId = typeof data?.ticketId === "string" ? data.ticketId : "";
    if (!ticketId) return "/employee-support";
    const params = new URLSearchParams({ ticket: ticketId });
    if (typeof data?.messageId === "string" && data.messageId)
      params.set("message", data.messageId);
    if (typeof data?.activityId === "string" && data.activityId)
      params.set("activity", data.activityId);
    return `/employee-support?${params.toString()}`;
  }

  async addComment(
    id: string,
    message: string,
    actor: SupportTicketActor,
    visibility: CorporateTicketCommentVisibility,
    attachments: TicketAttachmentInput[] = [],
  ): Promise<SupportTicketResponse> {
    const trimmed = message?.trim();
    if (!trimmed) throw new BadRequestException("Reply is required");
    if (trimmed.length > 1000)
      throw new BadRequestException("Reply must be 1,000 characters or fewer");
    if (!actor.userId)
      throw new ForbiddenException(
        "An authenticated user is required to reply",
      );
    if (attachments.length > 5)
      throw new BadRequestException("A reply can have at most 5 images");
    await this.consumeRateLimit(
      `support:comment:${actor.userId}`,
      "SUPPORT_COMMENT_LIMIT",
      30,
      3600,
    );

    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id },
      select: {
        id: true,
        tenantId: true,
        employeeId: true,
        raisedByUserId: true,
        ticketNumber: true,
      },
    });
    if (!ticket) throw new NotFoundException(`Support ticket ${id} not found`);
    const [, ticketActivity] = await this.db.$transaction([
      this.db.corporateSupportTicketComment.create({
        data: {
          ticketId: id,
          userId: actor.userId,
          message: trimmed,
          visibility,
        },
      }),
      this.db.corporateSupportTicketActivity.create({
        data: {
          ticketId: id,
          performedBy: actor.userId,
          action:
            visibility === CorporateTicketCommentVisibility.INTERNAL
              ? "INTERNAL_NOTE"
              : "REPLY",
          description:
            visibility === CorporateTicketCommentVisibility.INTERNAL
              ? "Internal note added"
              : "Ticket reply added",
          visibility,
        },
      }),
      ...(attachments.length
        ? [
            this.db.corporateSupportTicketAttachment.createMany({
              data: attachments.map((attachment) => ({
                ...attachment,
                ticketId: id,
              })),
            }),
          ]
        : []),
    ]);
    await this.db.corporateSupportTicket.update({
      where: { id },
      data: { updatedAt: new Date() },
    });
    await this.markSenderAudienceRead(id, actor);
    const audience =
      visibility === CorporateTicketCommentVisibility.INTERNAL
        ? "admin:support"
        : `corporate:${ticket.tenantId}:support`;
    this.notifications.emitEvent(audience, "CORPORATE_TICKET_UPDATED", {
      ticketId: id,
      ticketNumber: ticket.ticketNumber,
    });
    if (
      visibility === CorporateTicketCommentVisibility.PUBLIC &&
      actor.role !== UserRole.EMPLOYEE
    ) {
      await this.notifyTicketOwner(
        ticket,
        `New reply on support ticket ${ticket.ticketNumber}`,
        `Support team: ${trimmed.slice(0, 120)}`,
        { event: "SUPPORT_TICKET_REPLY_ADDED" },
      );
    }
    if (visibility !== CorporateTicketCommentVisibility.INTERNAL) {
      const preview =
        trimmed.length > 10 ? `${trimmed.slice(0, 10).trimEnd()}…` : trimmed;
      this.notifyTenantSupportUsers(
        ticket.tenantId,
        `New reply on ticket ${ticket.ticketNumber}`,
        preview,
        {
          ticketId: id,
          ticketNumber: ticket.ticketNumber,
          kind: "ticket_reply",
          activityId: ticketActivity?.id,
        },
        actor.role,
        ticket.employeeId,
      );
    }
    return this.getTicket(id, actor);
  }

  async assignTicket(
    id: string,
    teamOrDto: string | null | undefined | AssignCorporateTicketDto,
    userIdOrActor?: string | null | undefined | SupportTicketActor,
    maybeActor?: SupportTicketActor,
  ): Promise<SupportTicketResponse> {
    if (
      teamOrDto &&
      typeof teamOrDto === "object" &&
      ("assignedToUserId" in teamOrDto || "notes" in teamOrDto)
    ) {
      const dto = teamOrDto as AssignCorporateTicketDto;
      const actor = (userIdOrActor as SupportTicketActor) || { role: "ADMIN" };
      const isPlatformStaff =
        actor.role === UserRole.ADMIN || actor.role === UserRole.OPS;
      if (!isPlatformStaff) {
        throw new ForbiddenException(
          "Only platform administrators and ops staff can assign tickets",
        );
      }

      const ticket = await this.db.corporateSupportTicket.findUnique({
        where: { id },
      });
      if (!ticket) {
        throw new NotFoundException(`Support ticket ${id} not found`);
      }

      if (dto.assignedToUserId) {
        const assignee = await this.db.user.findUnique({
          where: { id: dto.assignedToUserId },
          select: { id: true, fullName: true, email: true, role: true },
        });
        if (!assignee) {
          throw new NotFoundException(
            `Assignee user ${dto.assignedToUserId} not found`,
          );
        }
      }

      const trimmedNotes = dto.notes?.trim() || undefined;
      const data: Record<string, unknown> = {
        assignedToUserId: dto.assignedToUserId ?? null,
      };
      if (trimmedNotes) {
        data.adminNotes = trimmedNotes;
      }
      if (
        ticket.status === CorporateTicketStatus.OPEN &&
        dto.assignedToUserId
      ) {
        data.status = CorporateTicketStatus.IN_PROGRESS;
      }

      const updated = await this.db.corporateSupportTicket.update({
        where: { id },
        data: data as any,
      });

      this.logger.log(
        `Support ticket ${ticket.ticketNumber} assigned to ${dto.assignedToUserId} by ${actor.userId}`,
      );

      await this.audit.log({
        action: "CORPORATE_SUPPORT_TICKET_ASSIGNED",
        userId: actor.userId,
        actorRole: actor.role,
        entityId: id,
        entityType: "CORPORATE_SUPPORT_TICKET",
        metadata: {
          ticketId: id,
          ticketNumber: ticket.ticketNumber,
          tenantId: ticket.tenantId,
          previousAssignee: ticket.assignedToUserId,
          newAssignee: dto.assignedToUserId,
          notes: trimmedNotes,
        },
      });

      this.notifications.emitEvent(
        "admin:support",
        "CORPORATE_TICKET_ASSIGNED",
        {
          ticketId: id,
          ticketNumber: ticket.ticketNumber,
          assignedToUserId: dto.assignedToUserId,
          status: updated.status,
        },
      );
      if (updated.status !== ticket.status) {
        await this.notifyTicketStatus(ticket, ticket.status, updated.status);
      }

      const safeUpdated: any = { ...updated };
      if (actor.role !== "ADMIN" && actor.role !== "OPS") {
        delete safeUpdated.adminNotes;
      }
      return safeUpdated as SupportTicketResponse;
    }

    const team = teamOrDto as string | null | undefined;
    const userId = userIdOrActor as string | null | undefined;
    const actor = maybeActor || { role: "ADMIN" };
    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id },
    });
    if (!ticket) throw new NotFoundException(`Support ticket ${id} not found`);
    const assignedTeam = team?.trim() || null;
    if (assignedTeam && assignedTeam.length > 64)
      throw new BadRequestException(
        "Assigned team must be 64 characters or fewer",
      );
    const assignedToUserId = userId || null;
    if (assignedToUserId) {
      const assignee = await this.db.user.findUnique({
        where: { id: assignedToUserId },
        select: { id: true, role: true },
      });
      if (!assignee || !["ADMIN", "OPS"].includes(assignee.role)) {
        throw new BadRequestException(
          "Assignee must be an authorized Admin or OPS user",
        );
      }
    }
    const status =
      assignedTeam || assignedToUserId
        ? ticket.status === CorporateTicketStatus.OPEN
          ? CorporateTicketStatus.ASSIGNED
          : ticket.status
        : ticket.status === CorporateTicketStatus.ASSIGNED
          ? CorporateTicketStatus.OPEN
          : ticket.status;
    await this.db.$transaction([
      this.db.corporateSupportTicket.update({
        where: { id },
        data: { assignedTeam, assignedToUserId, status },
      }),
      this.db.corporateSupportTicketActivity.create({
        data: {
          ticketId: id,
          performedBy: actor.userId!,
          action: "ASSIGNED",
          previousValue: ticket.assignedTeam,
          newValue: assignedTeam,
          description: `Ticket assigned${assignedTeam ? ` to ${assignedTeam}` : ""}`,
        },
      }),
    ]);
    this.notifications.emitEvent("admin:support", "CORPORATE_TICKET_ASSIGNED", {
      ticketId: id,
      ticketNumber: ticket.ticketNumber,
      assignedTeam,
    });
    this.notifications.emitEvent(
      `corporate:${ticket.tenantId}:support`,
      "CORPORATE_TICKET_UPDATED",
      { ticketId: id },
    );
    if (status !== ticket.status) {
      await this.notifyTicketStatus(ticket, ticket.status, status);
    }
    return this.getTicket(id, actor);
  }

  async changePriority(
    id: string,
    priority: CorporateTicketPriority,
    actor: SupportTicketActor,
  ) {
    if (!Object.values(CorporateTicketPriority).includes(priority))
      throw new BadRequestException("Invalid priority");
    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id },
    });
    if (!ticket) throw new NotFoundException(`Support ticket ${id} not found`);
    await this.db.$transaction([
      this.db.corporateSupportTicket.update({
        where: { id },
        data: {
          priority,
          slaMinutes: CorporateSupportTicketService.slaMinutesFor(priority),
        },
      }),
      this.db.corporateSupportTicketActivity.create({
        data: {
          ticketId: id,
          performedBy: actor.userId!,
          action: "PRIORITY_CHANGED",
          previousValue: ticket.priority,
          newValue: priority,
          description: `Priority changed to ${priority}`,
        },
      }),
    ]);
    return this.getTicket(id, actor);
  }

  async listOpsTickets(actor: SupportTicketActor) {
    if (!actor.userId) throw new ForbiddenException();
    const tickets = await this.db.corporateSupportTicket.findMany({
      where: {
        OR: [
          { assignedTeam: { equals: "OPS", mode: "insensitive" } },
          { assignedToUserId: actor.userId },
        ],
      },
      include: {
        tenant: { select: { id: true, name: true } },
        employee: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    return tickets as SupportTicketResponse[];
  }

  private async notifyTicketStatus(
    ticket: {
      id: string;
      employeeId?: string | null;
      raisedByUserId?: string | null;
      ticketNumber: string;
    },
    fromStatus: string,
    toStatus: string,
    resolutionNotes?: string,
  ): Promise<void> {
    const statusLabel = toStatus.toLowerCase().replace(/_/g, " ");
    const resolved = toStatus === CorporateTicketStatus.RESOLVED;
    const body = resolved
      ? `Your support ticket ${ticket.ticketNumber} has been resolved.${resolutionNotes ? ` ${resolutionNotes}` : ""}`
      : `Your support ticket ${ticket.ticketNumber} is now ${statusLabel}.`;

    await this.notifyTicketOwner(
      ticket,
      resolved ? "Support ticket resolved" : "Support ticket updated",
      body,
      {
        event: "SUPPORT_TICKET_STATUS_CHANGED",
        fromStatus,
        toStatus,
      },
    );
  }

  private async notifyTicketOwner(
    ticket: {
      id: string;
      employeeId?: string | null;
      raisedByUserId?: string | null;
      ticketNumber: string;
    },
    title: string,
    body: string,
    data: Record<string, string>,
  ): Promise<void> {
    try {
      let recipientUserId = ticket.raisedByUserId;
      if (!recipientUserId && ticket.employeeId) {
        const employee = await this.db.corporateEmployee.findUnique({
          where: { id: ticket.employeeId },
          select: { userId: true },
        });
        recipientUserId = employee?.userId;
      }
      if (!recipientUserId) {
        this.logger.warn(
          `Could not notify support ticket owner for ${ticket.ticketNumber}: employee has no linked user`,
        );
        return;
      }

      await this.notifications.sendPushToUser(recipientUserId, {
        title,
        body,
        type: NotificationType.SYSTEM,
        data: {
          category: "SUPPORT",
          ...data,
          ticketId: ticket.id,
          ticketNumber: ticket.ticketNumber,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Could not send support notification for ${ticket.ticketNumber}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async updateTicketStatus(
    id: string,
    toStatus: CorporateTicketStatus,
    actor: SupportTicketActor,
    notes?: string,
    allowedStatuses?: CorporateTicketStatus[],
  ): Promise<SupportTicketResponse> {
    if (!toStatus || !TICKET_STATUSES.has(toStatus)) {
      throw new BadRequestException(
        `status must be one of ${[...TICKET_STATUSES].join(", ")}`,
      );
    }
    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id },
    });
    if (!ticket) throw new NotFoundException(`Support ticket ${id} not found`);
    if (allowedStatuses && !allowedStatuses.includes(toStatus))
      throw new ForbiddenException("OPS cannot set this ticket status");
    const from = ticket.status as CorporateTicketStatus;

    // CLOSED is terminal: no transitions and no "same status" note edits either.
    if (from === CorporateTicketStatus.CLOSED) {
      throw new ConflictException(
        "Ticket is closed and can no longer be changed",
      );
    }
    if (
      !TICKET_ALLOWED_TRANSITIONS[from]?.includes(toStatus) &&
      from !== toStatus
    ) {
      throw new ConflictException(
        `Illegal ticket transition ${from} -> ${toStatus}`,
      );
    }
    const now = new Date();
    const resolution = notes?.trim() || undefined;

    if (from === toStatus) {
      if (resolution) {
        const updateData: Record<string, unknown> = {};
        if (toStatus === CorporateTicketStatus.RESOLVED) {
          updateData.resolutionNotes = resolution;
        } else {
          updateData.adminNotes = resolution;
        }
        await this.db.corporateSupportTicket.update({
          where: { id },
          data: updateData as any,
        });
      }
      return this.getTicket(id, actor);
    }

    if (toStatus === CorporateTicketStatus.RESOLVED && !resolution) {
      throw new BadRequestException(
        "Resolution details are required when resolving a ticket",
      );
    }
    await this.db.$transaction(async (tx) => {
      const updated = await tx.corporateSupportTicket.updateMany({
        where: { id, status: from },
        data: {
          status: toStatus,
          ...(toStatus === CorporateTicketStatus.IN_PROGRESS &&
          (actor.role === "ADMIN" || actor.role === "OPS")
            ? { assignedToUserId: actor.userId ?? ticket.assignedToUserId }
            : {}),
          ...(toStatus === CorporateTicketStatus.IN_PROGRESS && resolution
            ? { adminNotes: resolution }
            : {}),
          ...(toStatus === CorporateTicketStatus.RESOLVED
            ? {
                resolvedAt: now,
                resolvedByUserId: actor.userId ?? null,
                resolutionNotes: resolution,
              }
            : toStatus === CorporateTicketStatus.REOPENED
              ? {
                  resolvedAt: null,
                  resolvedByUserId: null,
                  resolutionNotes: null,
                }
              : {}),
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException(
          `Support ticket ${id} changed concurrently; reload and retry`,
        );
      }
      await tx.corporateSupportTicketActivity.create({
        data: {
          ticketId: id,
          performedBy: actor.userId!,
          action: "STATUS_CHANGED",
          previousValue: from,
          newValue: toStatus,
          description: `Status changed from ${from} to ${toStatus}`,
        },
      });
    });

    this.logger.log(
      `Support ticket ${ticket.ticketNumber} ${from} -> ${toStatus} by ${actor.userId}`,
    );
    this.notifications.emitEvent(
      `corporate:${ticket.tenantId}:support`,
      "CORPORATE_TICKET_STATUS_CHANGED",
      {
        ticketId: id,
        ticketNumber: ticket.ticketNumber,
        employeeId: ticket.employeeId,
        fromStatus: from,
        toStatus,
      },
    );
    this.notifyTenantSupportUsers(
      ticket.tenantId,
      `Ticket ${ticket.ticketNumber} status changed`,
      `Status changed from ${from} to ${toStatus}.`,
      {
        ticketId: id,
        ticketNumber: ticket.ticketNumber,
        kind: "ticket_status",
        toStatus,
      },
      actor.role,
      ticket.employeeId,
    );
    if (actor.role === UserRole.EMPLOYEE) {
      await this.notifyTicketCounterparty(
        {
          id: ticket.id,
          ticketNumber: ticket.ticketNumber,
          tenantId: ticket.tenantId,
          employeeId: ticket.employeeId,
        },
        actor,
        {
          title: `Ticket ${ticket.ticketNumber} updated`,
          body: `Status changed from ${from} to ${toStatus}${resolution ? ` — ${resolution.slice(0, 140)}` : ""}`,
          data: { fromStatus: from, toStatus },
          idempotencyKey: `ticket-status:${id}:${toStatus}:${now.getTime()}`,
        },
      );
    }
    await this.audit.log({
      action: "CORPORATE_SUPPORT_TICKET_STATUS_CHANGED",
      userId: actor.userId,
      actorRole: actor.role,
      entityId: id,
      entityType: "CORPORATE_SUPPORT_TICKET",
      metadata: {
        tenantId: ticket.tenantId,
        fromStatus: from,
        toStatus,
        notes: resolution,
      },
    });
    if (actor.role !== UserRole.EMPLOYEE) {
      await this.notifyTicketStatus(ticket, from, toStatus, resolution);
    }
    return this.getTicket(id, actor);
  }

  /**
   * Legacy call site retained for compatibility; workflow validation is centralized above.
   */
  async transitionStatus(
    id: string,
    toStatus: CorporateTicketStatus,
    actor: SupportTicketActor,
    notes?: string,
  ): Promise<SupportTicketResponse> {
    return this.updateTicketStatus(id, toStatus, actor, notes);
  }

  /**
   * Sends an in-app/push notification to the counterparty of a ticket event:
   * employee actors notify their assigned manager; staff/manager actors notify
   * the ticket's employee. Delivery respects the recipient's notification
   * preferences (SUPPORT type honours `supportComplaints`). Never throws.
   */
  private async notifyTicketCounterparty(
    ticket: {
      id: string;
      ticketNumber: string;
      tenantId: string;
      employeeId?: string | null;
    },
    actor: SupportTicketActor,
    opts: {
      title: string;
      body: string;
      data?: Record<string, any>;
      idempotencyKey?: string;
    },
  ): Promise<void> {
    try {
      if (!ticket.employeeId) return;
      const employee = await this.db.corporateEmployee.findUnique({
        where: { id: ticket.employeeId },
        select: { userId: true, managerUserId: true },
      });
      if (!employee) return;
      const targetUserId =
        actor.role === UserRole.EMPLOYEE
          ? employee.managerUserId
          : employee.userId;
      if (!targetUserId) {
        this.logger.debug(
          `No ticket notification target for ${ticket.ticketNumber} (actor ${actor.role})`,
        );
        return;
      }
      const notificationData: Record<string, any> = {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        tenantId: ticket.tenantId,
        ...(opts.data ?? {}),
      };
      // Employee actors notify their manager — a corporate portal user who
      // needs a portal deep link. Employee recipients use the mobile app and
      // must not receive portal paths.
      if (actor.role === UserRole.EMPLOYEE) {
        notificationData.actionUrl =
          this.supportNotificationUrl(notificationData);
      }
      await this.notifications.sendPushToUser(targetUserId, {
        title: opts.title,
        body: opts.body,
        type: NotificationType.SUPPORT,
        data: notificationData,
        idempotencyKey: opts.idempotencyKey,
      });
    } catch (err: any) {
      this.logger.warn(
        `Ticket notification failed for ${ticket.ticketNumber}: ${err?.message ?? err}`,
      );
    }
  }

  /**
   * Enforces tenant and employee ownership for non-platform staff.
   */
  private async assertTicketAccess(
    ticket: { id: string; tenantId: string; employeeId: string | null },
    actor: SupportTicketActor,
  ): Promise<void> {
    const isPlatformStaff = actor.role === UserRole.ADMIN || actor.role === UserRole.OPS;
    if (isPlatformStaff) return;

    if (
      actor.corporateTenantId &&
      ticket.tenantId !== actor.corporateTenantId
    ) {
      throw new ForbiddenException("Cross-tenant ticket access denied");
    }
    if (
      actor.role === UserRole.EMPLOYEE &&
      actor.corporateEmployeeId &&
      ticket.employeeId !== actor.corporateEmployeeId
    ) {
      throw new ForbiddenException("Access denied to this ticket");
    }
    if (actor.role === UserRole.CORPORATE_MANAGER) {
      const employee = ticket.employeeId && actor.managerUserId
        ? await this.db.corporateEmployee.findFirst({
            where: {
              id: ticket.employeeId,
              tenantId: ticket.tenantId,
              managerUserId: actor.managerUserId,
            },
            select: { id: true },
          })
        : null;
      if (!employee) throw new ForbiddenException('Access denied to this ticket');
    }
  }

  /**
   * Fetches conversation messages for a ticket. Non-platform actors never see internal notes.
   */
  async listMessages(
    ticketId: string,
    actor: SupportTicketActor,
  ): Promise<CorporateTicketMessageResponse[]> {
    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, tenantId: true, employeeId: true },
    });
    if (!ticket) {
      throw new NotFoundException(`Support ticket ${ticketId} not found`);
    }
    await this.assertTicketAccess(ticket, actor);

    const isPlatformStaff =
      actor.role === UserRole.ADMIN || actor.role === UserRole.OPS;
    const where: Record<string, unknown> = { ticketId };
    if (!isPlatformStaff) {
      where.isInternal = false;
    }

    const [messages, comments] = await Promise.all([
      this.db.corporateTicketMessage.findMany({
        where: where as any,
        orderBy: { createdAt: "asc" },
        include: {
          sender: {
            select: { id: true, fullName: true, email: true, role: true },
          },
        },
      }),
      typeof (this.db as any).corporateSupportTicketComment?.findMany ===
      "function"
        ? this.db.corporateSupportTicketComment.findMany({
            where: {
              ticketId,
              ...(isPlatformStaff ? {} : { visibility: "PUBLIC" }),
            },
            orderBy: { createdAt: "asc" },
          })
        : Promise.resolve([]),
    ]);

    const mappedMessages: CorporateTicketMessageResponse[] = messages.map(
      (m) => ({
        id: m.id,
        ticketId: m.ticketId,
        senderId: m.senderId,
        senderRole: m.senderRole,
        senderName:
          m.senderName ||
          m.sender?.fullName ||
          m.sender?.email ||
          "Support User",
        message: m.message,
        isInternal: m.isInternal,
        createdAt: m.createdAt.toISOString(),
      }),
    );

    const mappedComments: CorporateTicketMessageResponse[] = (
      comments ?? []
    ).map((c: any) => ({
      id: `cmt-${c.id}`,
      ticketId: c.ticketId,
      senderId: c.userId,
      senderRole: c.user?.role || "CORPORATE_ADMIN",
      senderName: c.user?.fullName || c.user?.email || "Support User",
      message: c.message,
      isInternal: c.visibility === "INTERNAL",
      createdAt: new Date(c.createdAt).toISOString(),
    }));

    return [...mappedMessages, ...mappedComments].sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }

  async markMessagesRead(
    ticketId: string,
    actor: SupportTicketActor,
  ): Promise<void> {
    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, tenantId: true, employeeId: true },
    });
    if (!ticket) throw new NotFoundException(`Support ticket ${ticketId} not found`);
    await this.assertTicketAccess(ticket, actor);

    const isPlatformStaff =
      actor.role === UserRole.ADMIN || actor.role === UserRole.OPS;
    await this.db.corporateSupportTicket.update({
      where: { id: ticketId },
      data: {
        ...(isPlatformStaff
          ? { adminMessagesReadAt: new Date() }
          : { corporateMessagesReadAt: new Date() }),
      },
    });
  }

  /** Advances the sender's own audience read cursor so their reply is not unread to themselves. */
  private async markSenderAudienceRead(
    ticketId: string,
    actor: SupportTicketActor,
  ): Promise<void> {
    const isPlatformStaff =
      actor.role === UserRole.ADMIN || actor.role === UserRole.OPS;
    try {
      await this.db.corporateSupportTicket.update({
        where: { id: ticketId },
        data: isPlatformStaff
          ? { adminMessagesReadAt: new Date() }
          : { corporateMessagesReadAt: new Date() },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to advance ticket read cursor: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Posts a reply on a ticket. Only ADMIN/OPS can post internal notes.
   */
  async createMessage(
    ticketId: string,
    dto: CreateCorporateTicketMessageDto,
    actor: SupportTicketActor,
  ): Promise<CorporateTicketMessageResponse> {
    if (!dto?.message || dto.message.trim() === "") {
      throw new BadRequestException("Message is required and cannot be empty");
    }

    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id: ticketId },
      select: {
        id: true,
        tenantId: true,
        employeeId: true,
        raisedByUserId: true,
        ticketNumber: true,
      },
    });
    if (!ticket) {
      throw new NotFoundException(`Support ticket ${ticketId} not found`);
    }
    await this.assertTicketAccess(ticket, actor);

    const isPlatformStaff =
      actor.role === UserRole.ADMIN || actor.role === UserRole.OPS;
    const isInternal = isPlatformStaff && Boolean(dto.isInternal);

    let senderName: string | undefined;
    let senderUserId: string | undefined = actor.userId || undefined;

    if (actor.userId && this.db.user?.findUnique) {
      const u = await this.db.user.findUnique({
        where: { id: actor.userId },
        select: { id: true, fullName: true, email: true },
      });
      if (u) {
        senderName = u.fullName || u.email || undefined;
      }
    }

    if (!senderUserId) {
      if (ticket.employeeId && this.db.corporateEmployee?.findUnique) {
        const emp = await this.db.corporateEmployee.findUnique({
          where: { id: ticket.employeeId },
          select: { userId: true, fullName: true },
        });
        if (emp?.userId) {
          senderUserId = emp.userId;
          if (!senderName) senderName = emp.fullName;
        }
      }
      if (!senderUserId && this.db.user?.findFirst) {
        const fallbackUser = await this.db.user.findFirst({
          where: { role: { in: ["ADMIN", "OPS", "CORPORATE_ADMIN"] } },
          select: { id: true, fullName: true },
        });
        senderUserId = fallbackUser?.id;
        if (!senderName)
          senderName = isPlatformStaff
            ? "AdhocX Support Desk"
            : "Corporate User";
      }
    }
    if (!senderUserId && ticket.employeeId) {
      senderUserId = ticket.employeeId;
    }
    if (!senderUserId) {
      throw new ForbiddenException(
        "An authenticated user is required to reply to this ticket",
      );
    }

    const created = await this.db.corporateTicketMessage.create({
      data: {
        ticketId,
        senderId: senderUserId!,
        senderRole: actor.role,
        senderName,
        message: dto.message.trim(),
        isInternal,
      },
    });
    await this.markSenderAudienceRead(ticketId, actor);

    await this.audit.log({
      action: "CORPORATE_SUPPORT_TICKET_MESSAGE_ADDED",
      userId: actor.userId,
      actorRole: actor.role,
      entityId: ticket.id,
      entityType: "CORPORATE_SUPPORT_TICKET",
      metadata: {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        tenantId: ticket.tenantId,
        messageId: created.id,
        isInternal,
      },
    });

    if (!isInternal) {
      this.notifications.emitEvent(
        `corporate:${ticket.tenantId}:support`,
        "CORPORATE_TICKET_REPLY_ADDED",
        {
          ticketId: ticket.id,
          ticketNumber: ticket.ticketNumber,
          senderRole: actor.role,
          senderName,
        },
      );
      if (actor.role !== UserRole.EMPLOYEE) {
        const messagePreview = dto.message.trim().slice(0, 120);
        await this.notifyTicketOwner(
          ticket,
          `New reply on support ticket ${ticket.ticketNumber}`,
          `${senderName || "Support team"}: ${messagePreview}`,
          {
            event: "SUPPORT_TICKET_REPLY_ADDED",
            messageId: created.id,
          },
        );
      } else {
        await this.notifyTicketCounterparty(
          {
            id: ticket.id,
            ticketNumber: ticket.ticketNumber,
            tenantId: ticket.tenantId,
            employeeId: ticket.employeeId,
          },
          actor,
          {
            title: `New reply on ticket ${ticket.ticketNumber}`,
            body: `${senderName ?? "Support"}: ${dto.message.trim().slice(0, 140)}`,
            data: { messageId: created.id, senderRole: actor.role, senderName },
            idempotencyKey: `ticket-reply:${created.id}`,
          },
        );
      }
      const replyText = dto.message.trim();
      const preview =
        replyText.length > 10
          ? `${replyText.slice(0, 10).trimEnd()}…`
          : replyText;
      this.notifyTenantSupportUsers(
        ticket.tenantId,
        `New reply on ticket ${ticket.ticketNumber}`,
        `${senderName || "Someone"}: ${preview}`,
        {
          ticketId: ticket.id,
          ticketNumber: ticket.ticketNumber,
          kind: "ticket_reply",
          messageId: created.id,
        },
        actor.role,
        ticket.employeeId,
      );
    }

    return {
      id: created.id,
      ticketId: created.ticketId,
      senderId: created.senderId,
      senderRole: created.senderRole,
      senderName: created.senderName,
      message: created.message,
      isInternal: created.isInternal,
      createdAt: created.createdAt.toISOString(),
    };
  }

  /**
   * Reopens an eligible ticket from RESOLVED or CLOSED status into IN_PROGRESS.
   */
  async reopenTicket(
    ticketId: string,
    dto: ReopenCorporateTicketDto,
    actor: SupportTicketActor,
  ): Promise<SupportTicketResponse> {
    if (!dto?.reason || dto.reason.trim() === "") {
      throw new BadRequestException("Reopen reason is required");
    }

    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id: ticketId },
    });
    if (!ticket) {
      throw new NotFoundException(`Support ticket ${ticketId} not found`);
    }
    await this.assertTicketAccess(ticket, actor);

    if (
      ticket.status !== CorporateTicketStatus.RESOLVED &&
      ticket.status !== CorporateTicketStatus.CLOSED
    ) {
      throw new ConflictException(
        `Cannot reopen ticket in ${ticket.status} status; only RESOLVED or CLOSED tickets can be reopened`,
      );
    }

    const fromStatus = ticket.status;
    const reopenNote = `[REOPENED by ${actor.role} on ${new Date().toISOString()}]: ${dto.reason.trim()}`;
    const newAdminNotes = ticket.adminNotes
      ? `${ticket.adminNotes}\n\n${reopenNote}`
      : reopenNote;

    const updated = await this.db.corporateSupportTicket.update({
      where: { id: ticketId },
      data: {
        status: CorporateTicketStatus.IN_PROGRESS,
        resolvedAt: null,
        resolvedByUserId: null,
        adminNotes: newAdminNotes,
      },
    });

    this.logger.log(
      `Support ticket ${ticket.ticketNumber} reopened from ${fromStatus} by ${actor.userId}`,
    );

    await this.audit.log({
      action: "CORPORATE_SUPPORT_TICKET_REOPENED",
      userId: actor.userId,
      actorRole: actor.role,
      entityId: ticketId,
      entityType: "CORPORATE_SUPPORT_TICKET",
      metadata: {
        ticketId,
        ticketNumber: ticket.ticketNumber,
        tenantId: ticket.tenantId,
        fromStatus,
        toStatus: CorporateTicketStatus.IN_PROGRESS,
        reason: dto.reason.trim(),
      },
    });

    this.notifications.emitEvent(
      `corporate:${ticket.tenantId}:support`,
      "CORPORATE_TICKET_STATUS_CHANGED",
      {
        ticketId,
        ticketNumber: ticket.ticketNumber,
        employeeId: ticket.employeeId,
        fromStatus,
        toStatus: CorporateTicketStatus.IN_PROGRESS,
        reopened: true,
      },
    );
    if (actor.role !== UserRole.EMPLOYEE) {
      await this.notifyTicketStatus(
        ticket,
        fromStatus,
        CorporateTicketStatus.IN_PROGRESS,
      );
    }
    this.notifyTenantSupportUsers(
      ticket.tenantId,
      `Ticket ${ticket.ticketNumber} reopened`,
      "A resolved ticket was reopened.",
      { ticketId, ticketNumber: ticket.ticketNumber, kind: "ticket_reopened" },
      actor.role,
      ticket.employeeId,
    );

    const safeUpdated: any = { ...updated };
    if (actor.role !== "ADMIN" && actor.role !== "OPS") {
      delete safeUpdated.adminNotes;
    }
    return safeUpdated as SupportTicketResponse;
  }

  /**
   * Fetches chronological activity and audit history for a support ticket.
   */
  async getActivity(
    ticketId: string,
    actor: SupportTicketActor,
  ): Promise<CorporateTicketActivityResponse[]> {
    const ticket = await this.db.corporateSupportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, tenantId: true, employeeId: true },
    });
    if (!ticket) {
      throw new NotFoundException(`Support ticket ${ticketId} not found`);
    }
    await this.assertTicketAccess(ticket, actor);

    const isPlatformStaff =
      actor.role === UserRole.ADMIN || actor.role === UserRole.OPS;

    const logs = await this.db.auditLog.findMany({
      where: {
        entityName: "CORPORATE_SUPPORT_TICKET",
        entityId: ticketId,
      },
      orderBy: { createdAt: "desc" },
      include: {
        actor: {
          select: { id: true, fullName: true, email: true, role: true },
        },
      },
      take: 100,
    });

    return logs.map((log) => {
      let metadata = log.payload as Record<string, unknown> | undefined;
      if (!isPlatformStaff && metadata) {
        const sanitized = { ...metadata };
        delete sanitized.adminNotes;
        delete sanitized.notes;
        metadata = sanitized;
      }

      return {
        id: log.id,
        action: log.action,
        actorId: log.actorId,
        actorName: log.actor?.fullName || log.actor?.email || null,
        actorRole: log.actorRole || log.actor?.role || null,
        timestamp: log.createdAt.toISOString(),
        metadata,
      };
    });
  }
}
