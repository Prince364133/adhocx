import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AdminFleetPayoutQueryDto,
  AdminFleetSupportQueryDto,
  AdminReplyFleetSupportDto,
  AdminUpdateFleetSupportStatusDto,
  AdminVerifyFleetBankDto,
  AuthUserDto,
  CreateFleetAdminUserDto,
  CreateFleetShortfallDto,
  UpdateFleetShortfallDto,
  AdminFleetShortfallQueryDto,
  FleetAdminRole,
  FleetBankAccountDto,
  FleetNotificationEventType,
  FleetPayoutStatus,
  FleetSupportTicketStatus,
  ProcessFleetPayoutDto,
  UpdateFleetAdminUserDto,
} from '@adhocx/contracts';
import { hashPassword } from '../../common/utils/password.util';
import { DatabaseService } from '../../database/database.service';
import { buildFleetPhoneVariants, normalizeFleetPhone } from './fleet-phone.util';
import { FleetFinanceService } from './portal/earnings-payouts/fleet-finance.service';
import { FleetNotificationsService } from './portal/notifications/fleet-notifications.service';
import { FleetSupportService } from './portal/support/fleet-support.service';
import { getFleetIntelligence } from '../../modules/admin/ecosystem-intelligence.helper';
import { NotificationsService } from '../../modules/notifications/notifications.service';

const VALID_PAYOUT_TRANSITIONS: Record<FleetPayoutStatus, FleetPayoutStatus[]> = {
  [FleetPayoutStatus.REQUESTED]: [
    FleetPayoutStatus.UNDER_REVIEW,
    FleetPayoutStatus.APPROVED,
    FleetPayoutStatus.SETTLED,
    FleetPayoutStatus.REJECTED,
  ],
  [FleetPayoutStatus.UNDER_REVIEW]: [
    FleetPayoutStatus.APPROVED,
    FleetPayoutStatus.SETTLED,
    FleetPayoutStatus.REJECTED,
  ],
  [FleetPayoutStatus.APPROVED]: [
    FleetPayoutStatus.SETTLED,
    FleetPayoutStatus.REJECTED,
  ],
  [FleetPayoutStatus.SETTLED]: [],
  [FleetPayoutStatus.REJECTED]: [],
};

@Injectable()
export class FleetAdminOperationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly fleetNotifications: FleetNotificationsService,
    private readonly fleetSupport: FleetSupportService,
    private readonly fleetFinance: FleetFinanceService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async ensureFleetExists(fleetId: string) {
    const fleet = await this.db.fleet.findUnique({ where: { id: fleetId } });
    if (!fleet) {
      throw new NotFoundException({
        errorCode: 'FLEET_NOT_FOUND',
        message: `Fleet with ID ${fleetId} not found`,
      });
    }
    return fleet;
  }

  private async writeAudit(
    actor: Pick<AuthUserDto, 'id' | 'role'> | undefined,
    action: string,
    entityName: string,
    entityId: string,
    payload: Record<string, unknown>,
  ) {
    if (!this.db.auditLog?.create) return;
    await this.db.auditLog
      .create({
        data: {
          actorId: actor?.id || null,
          actorRole: actor?.role || 'ADMIN',
          action,
          entityName,
          entityId,
          payload: payload as any,
        },
      })
      .catch(() => null);
  }

  private mapPortalUser(user: any) {
    return {
      id: user.id,
      fleetId: user.fleetId,
      fullName: user.fullName,
      email: user.email || undefined,
      phone: user.phone,
      role: user.role as FleetAdminRole,
      status: user.status,
      permissions: Array.isArray(user.permissions) ? user.permissions : [],
      lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : undefined,
      createdAt: new Date(user.createdAt).toISOString(),
      updatedAt: new Date(user.updatedAt).toISOString(),
    };
  }

  // ── Fleet Portal Users (FleetAdminUser) ──────────────────────────────────────

  async listFleetUsers(fleetId: string) {
    await this.ensureFleetExists(fleetId);
    const users = await this.db.fleetAdminUser.findMany({
      where: { fleetId },
      orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
    });
    return users.map((u) => this.mapPortalUser(u));
  }

  async createFleetUser(
    fleetId: string,
    dto: CreateFleetAdminUserDto,
    admin?: AuthUserDto,
  ) {
    await this.ensureFleetExists(fleetId);

    const fullName = dto.fullName.trim();
    const cleanPhone = normalizeFleetPhone(dto.phone);
    const digits = cleanPhone.replace(/\D/g, '');
    const email = dto.email ? dto.email.trim().toLowerCase() : null;
    const password = dto.password.trim();

    if (!fullName || digits.length < 10) {
      throw new BadRequestException({
        errorCode: 'INVALID_FLEET_USER',
        message: 'A valid full name and 10+ digit phone number are required.',
      });
    }
    if (password.length < 8) {
      throw new BadRequestException({
        errorCode: 'WEAK_PASSWORD',
        message: 'Portal password must be at least 8 characters.',
      });
    }

    const variants = buildFleetPhoneVariants(cleanPhone);
    const existing = await this.db.fleetAdminUser.findFirst({
      where: {
        OR: [
          { phone: { in: variants } },
          ...(email ? [{ email }] : []),
        ],
      },
      select: { id: true, phone: true, email: true },
    });

    if (existing) {
      throw new ConflictException({
        errorCode: 'FLEET_USER_CONFLICT',
        message: 'A Fleet Portal user with this phone number or email already exists.',
      });
    }

    const passwordHash = await hashPassword(password);
    try {
      const created = await this.db.fleetAdminUser.create({
        data: {
          fleetId,
          fullName,
          phone: cleanPhone,
          email,
          passwordHash,
          role: dto.role || FleetAdminRole.FLEET_OWNER,
          status: 'ACTIVE',
          permissions: dto.permissions || [],
        },
      });

      await this.writeAudit(admin, 'FLEET_PORTAL_USER_CREATED', 'FleetAdminUser', created.id, {
        fleetId,
        role: created.role,
        phone: created.phone,
        email: created.email,
      });

      return this.mapPortalUser(created);
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException({
          errorCode: 'FLEET_USER_CONFLICT',
          message: 'A Fleet Portal user with this phone number or email already exists.',
        });
      }
      throw err;
    }
  }

  async updateFleetUser(
    fleetId: string,
    userId: string,
    dto: UpdateFleetAdminUserDto,
    admin?: AuthUserDto,
  ) {
    const existing = await this.db.fleetAdminUser.findFirst({
      where: { id: userId, fleetId },
    });
    if (!existing) {
      throw new NotFoundException({
        errorCode: 'FLEET_USER_NOT_FOUND',
        message: 'Fleet Portal user not found for this fleet.',
      });
    }

    const data: Record<string, unknown> = {};
    if (dto.fullName !== undefined) {
      const trimmed = dto.fullName.trim();
      if (!trimmed) {
        throw new BadRequestException({
          errorCode: 'INVALID_FLEET_USER',
          message: 'Full name cannot be empty.',
        });
      }
      data.fullName = trimmed;
    }
    if (dto.status !== undefined) {
      data.status = dto.status;
    }
    if (dto.role !== undefined) {
      data.role = dto.role;
    }
    if (dto.permissions !== undefined) {
      data.permissions = dto.permissions;
    }
    if (dto.password !== undefined) {
      const pwd = dto.password.trim();
      if (pwd.length < 8) {
        throw new BadRequestException({
          errorCode: 'WEAK_PASSWORD',
          message: 'Portal password must be at least 8 characters.',
        });
      }
      data.passwordHash = await hashPassword(pwd);
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException({
        errorCode: 'EMPTY_UPDATE',
        message: 'Provide at least one field to update.',
      });
    }

    const updated = await this.db.fleetAdminUser.update({
      where: { id: existing.id },
      data,
    });

    await this.writeAudit(admin, 'FLEET_PORTAL_USER_UPDATED', 'FleetAdminUser', updated.id, {
      fleetId,
      updatedFields: Object.keys(data).filter((k) => k !== 'passwordHash'),
      passwordReset: Boolean(data.passwordHash),
    });

    return this.mapPortalUser(updated);
  }

  async deleteFleetUser(
    fleetId: string,
    userId: string,
    admin?: AuthUserDto,
  ) {
    const existing = await this.db.fleetAdminUser.findFirst({
      where: { id: userId, fleetId },
    });
    if (!existing) {
      throw new NotFoundException({
        errorCode: 'FLEET_USER_NOT_FOUND',
        message: 'Fleet Portal user not found for this fleet.',
      });
    }

    const [payoutCount, ticketCount] = await Promise.all([
      this.db.fleetPayoutRequest?.count
        ? this.db.fleetPayoutRequest.count({ where: { requestedById: userId } })
        : Promise.resolve(0),
      this.db.fleetSupportTicket?.count
        ? this.db.fleetSupportTicket.count({ where: { createdById: userId } })
        : Promise.resolve(0),
    ]);

    if (payoutCount > 0 || ticketCount > 0) {
      throw new ConflictException({
        errorCode: 'FLEET_USER_HAS_HISTORY',
        message:
          'Cannot permanently delete this portal user because payout requests or support tickets are linked to them. Deactivate access instead, or delete the entire fleet.',
      });
    }

    await this.db.fleetAdminUser.delete({
      where: { id: existing.id },
    });

    await this.writeAudit(admin, 'FLEET_PORTAL_USER_DELETED', 'FleetAdminUser', existing.id, {
      fleetId,
      fullName: existing.fullName,
      phone: existing.phone,
      email: existing.email,
      role: existing.role,
    });

    return {
      success: true,
      id: existing.id,
      message: `Portal user "${existing.fullName}" permanently deleted.`,
    };
  }

  // ── Fleet Payout Requests (FleetPayoutRequest) ───────────────────────────────

  private mapAdminPayout(
    r: any,
    bankAccount?: FleetBankAccountDto,
    fleetFinancials?: {
      lifetimeEarnings: number;
      availableBalance: number;
      settledTotal: number;
      pendingTotal: number;
      completedTrips: number;
      activeDrivers: number;
    },
  ) {
    return {
      id: r.id,
      fleetId: r.fleetId,
      referenceCode: r.referenceCode,
      amount: Number(r.amount),
      currency: r.currency,
      status: r.status as FleetPayoutStatus,
      rejectionReason: r.rejectionReason || undefined,
      notes: r.notes || undefined,
      periodStart: r.periodStart ? new Date(r.periodStart).toISOString() : undefined,
      periodEnd: r.periodEnd ? new Date(r.periodEnd).toISOString() : undefined,
      settledAt: r.settledAt ? new Date(r.settledAt).toISOString() : undefined,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
      fleet: r.fleet
        ? {
            id: r.fleet.id,
            name: r.fleet.name,
            code: r.fleet.code,
            ownerName: r.fleet.ownerName,
            phone: r.fleet.phone,
          }
        : undefined,
      requestedBy: r.requestedBy
        ? {
            id: r.requestedBy.id,
            fullName: r.requestedBy.fullName,
            phone: r.requestedBy.phone,
            email: r.requestedBy.email || undefined,
          }
        : undefined,
      ...(bankAccount ? { bankAccount } : {}),
      ...(fleetFinancials ? { fleetFinancials } : {}),
    };
  }

  private async getFleetFinancialSnapshot(fleetId: string) {
    const [bankAccount, earnings] = await Promise.all([
      this.fleetFinance.getBankAccount(fleetId),
      this.fleetFinance.getEarnings(fleetId, {}),
    ]);
    return {
      bankAccount,
      fleetFinancials: {
        lifetimeEarnings: earnings.totalEarnings,
        availableBalance: earnings.availableBalance ?? earnings.netAmount,
        settledTotal: earnings.settledAmount ?? 0,
        pendingTotal: earnings.pendingAmount ?? 0,
        completedTrips: earnings.completedTrips ?? 0,
        activeDrivers: earnings.activeDrivers ?? 0,
      },
    };
  }

  async listPayouts(query: AdminFleetPayoutQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query.fleetId) {
      where.fleetId = query.fleetId;
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { referenceCode: { contains: q, mode: 'insensitive' } },
        { fleet: { name: { contains: q, mode: 'insensitive' } } },
        { fleet: { code: { contains: q, mode: 'insensitive' } } },
        { fleet: { ownerName: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const baseWhere = query.fleetId ? { fleetId: query.fleetId } : {};

    const [rows, total, allForMetrics] = await Promise.all([
      this.db.fleetPayoutRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          fleet: {
            select: { id: true, name: true, code: true, ownerName: true, phone: true },
          },
          requestedBy: {
            select: { id: true, fullName: true, phone: true, email: true },
          },
        },
      }),
      this.db.fleetPayoutRequest.count({ where }),
      this.db.fleetPayoutRequest.findMany({
        where: baseWhere,
        select: { status: true, amount: true },
      }),
    ]);

    const metrics = {
      pendingCount: 0,
      pendingAmount: 0,
      settledCount: 0,
      settledAmount: 0,
      rejectedCount: 0,
    };
    for (const row of allForMetrics) {
      const amt = Number(row.amount || 0);
      if (row.status === 'SETTLED') {
        metrics.settledCount++;
        metrics.settledAmount += amt;
      } else if (row.status === 'REJECTED') {
        metrics.rejectedCount++;
      } else {
        metrics.pendingCount++;
        metrics.pendingAmount += amt;
      }
    }

    const uniqueFleetIds = Array.from(new Set(rows.map((r) => r.fleetId)));
    const snapshots = new Map<string, Awaited<ReturnType<typeof this.getFleetFinancialSnapshot>>>();
    await Promise.all(
      uniqueFleetIds.map(async (fid) => {
        const snap = await this.getFleetFinancialSnapshot(fid).catch(() => null);
        if (snap) snapshots.set(fid, snap);
      }),
    );

    return {
      items: rows.map((r) => {
        const snap = snapshots.get(r.fleetId);
        return this.mapAdminPayout(r, snap?.bankAccount, snap?.fleetFinancials);
      }),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      metrics,
    };
  }

  /**
   * Itemized trip-wise earnings (Trip 1, Trip 2, ...) inside a Fleet payout period (Doc 2 §4).
   */
  async getPayoutTrips(payoutId: string) {
    const payout = await this.db.fleetPayoutRequest.findUnique({
      where: { id: payoutId },
      include: {
        fleet: { select: { id: true, name: true, code: true } },
      },
    });
    if (!payout) {
      throw new NotFoundException({
        errorCode: 'FLEET_PAYOUT_NOT_FOUND',
        message: 'Fleet payout request not found.',
      });
    }

    const fleetDrivers = await this.db.driver.findMany({
      where: { fleetId: payout.fleetId },
      select: { id: true, fullName: true, phone: true },
    });
    const driverIds = fleetDrivers.map((d) => d.id);
    const driverNameMap = new Map(fleetDrivers.map((d) => [d.id, d.fullName || d.phone || 'Fleet Driver']));

    if (driverIds.length === 0) {
      return {
        payoutId: payout.id,
        referenceCode: payout.referenceCode,
        totalAmount: Number(payout.amount || 0),
        trips: [],
      };
    }

    const dateFilter: Record<string, Date> = {};
    if (payout.periodStart) dateFilter.gte = payout.periodStart;
    if (payout.periodEnd) dateFilter.lte = payout.periodEnd;

    const [onDemandTrips, corpEarnings] = await Promise.all([
      this.db.trip.findMany({
        where: {
          driverId: { in: driverIds },
          status: 'COMPLETED',
          ...(Object.keys(dateFilter).length ? { completedAt: dateFilter } : {}),
        },
        orderBy: { completedAt: 'desc' },
        take: 100,
      }),
      (this.db as any).corporateDriverEarning?.findMany
        ? (this.db as any).corporateDriverEarning
            .findMany({
              where: {
                fleetId: payout.fleetId,
                ...(Object.keys(dateFilter).length ? { createdAt: dateFilter } : {}),
              },
              include: {
                route: {
                  include: { office: true },
                },
              },
              orderBy: { createdAt: 'desc' },
              take: 100,
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const rawItems = [
      ...onDemandTrips.map((t) => ({
        id: t.id,
        source: 'ON_DEMAND' as const,
        orderId: t.requirementId ? `ORD-${t.requirementId.slice(0, 8).toUpperCase()}` : `TRP-${t.id.slice(0, 8).toUpperCase()}`,
        driverName: driverNameMap.get(t.driverId) || 'Fleet Driver',
        pickupAddress: t.pickupAddress,
        dropAddress: t.dropAddress,
        completedAt: (t.completedAt || t.createdAt).toISOString(),
        baseFare: Number(t.driverRate || 0),
        toll: Number(t.tollCharges || 0),
        parking: Number(t.parkingCharges || 0),
        totalEarning: Number(t.totalDriverEarnings || t.driverRate || 0),
        paymentStatus: payout.status,
      })),
      ...(corpEarnings || []).map((ce: any) => ({
        id: ce.id,
        source: 'CORPORATE_ETS' as const,
        orderId: ce.routeId ? `RTE-${String(ce.routeId).slice(0, 8).toUpperCase()}` : `CE-${String(ce.id).slice(0, 8).toUpperCase()}`,
        driverName: driverNameMap.get(ce.driverId) || 'Fleet Driver',
        pickupAddress: ce.route?.office?.name || 'Corporate ETS Shift',
        dropAddress: ce.route?.direction || 'Route',
        completedAt: (ce.createdAt instanceof Date ? ce.createdAt : new Date(ce.createdAt)).toISOString(),
        baseFare: Math.round(Number(ce.routeFarePaise || 0) / 100),
        toll: Math.round(Number(ce.tollReimbursementPaise || 0) / 100),
        parking: Math.round(Number(ce.approachBonusPaise || 0) / 100),
        totalEarning: Math.round(Number(ce.totalEarnedPaise || 0) / 100),
        paymentStatus: payout.status === 'SETTLED' ? 'SETTLED' : ce.payoutStatus || payout.status,
      })),
    ].sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());

    const totalCount = rawItems.length;
    const trips = rawItems.map((item, idx) => ({
      ...item,
      tripLabel: `Trip ${totalCount - idx}`,
    }));

    return {
      payoutId: payout.id,
      referenceCode: payout.referenceCode,
      totalAmount: Number(payout.amount || 0),
      trips,
    };
  }

  async processPayout(
    payoutId: string,
    dto: ProcessFleetPayoutDto,
    admin?: AuthUserDto,
  ) {
    const existing = await this.db.fleetPayoutRequest.findUnique({
      where: { id: payoutId },
      include: {
        fleet: {
          select: { id: true, name: true, code: true, ownerName: true, phone: true },
        },
        requestedBy: {
          select: { id: true, fullName: true, phone: true, email: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException({
        errorCode: 'FLEET_PAYOUT_NOT_FOUND',
        message: 'Fleet payout request not found.',
      });
    }

    const currentStatus = existing.status as FleetPayoutStatus;
    if (dto.status === currentStatus) {
      throw new BadRequestException({
        errorCode: 'PAYOUT_STATUS_UNCHANGED',
        message: `Payout request is already in ${currentStatus} state.`,
      });
    }

    const allowedNext = VALID_PAYOUT_TRANSITIONS[currentStatus] || [];
    if (!allowedNext.includes(dto.status)) {
      throw new BadRequestException({
        errorCode: 'INVALID_PAYOUT_TRANSITION',
        message: `Cannot transition fleet payout from ${currentStatus} to ${dto.status}.`,
      });
    }

    const rejectionReason = dto.rejectionReason?.trim() || null;
    if (dto.status === FleetPayoutStatus.REJECTED && !rejectionReason) {
      throw new BadRequestException({
        errorCode: 'REJECTION_REASON_REQUIRED',
        message: 'A rejection reason is required when rejecting a fleet payout.',
      });
    }

    const mergedNotes = dto.notes?.trim()
      ? existing.notes
        ? `${existing.notes}\n[Admin] ${dto.notes.trim()}`
        : dto.notes.trim()
      : existing.notes;

    const updated = await this.db.fleetPayoutRequest.update({
      where: { id: existing.id },
      data: {
        status: dto.status,
        rejectionReason: dto.status === FleetPayoutStatus.REJECTED ? rejectionReason : null,
        notes: mergedNotes,
        settledAt: dto.status === FleetPayoutStatus.SETTLED ? new Date() : existing.settledAt,
      },
      include: {
        fleet: {
          select: { id: true, name: true, code: true, ownerName: true, phone: true },
        },
        requestedBy: {
          select: { id: true, fullName: true, phone: true, email: true },
        },
      },
    });

    await this.writeAudit(admin, 'FLEET_PAYOUT_PROCESSED', 'FleetPayoutRequest', updated.id, {
      fleetId: updated.fleetId,
      referenceCode: updated.referenceCode,
      fromStatus: currentStatus,
      toStatus: dto.status,
      amount: Number(updated.amount),
      rejectionReason,
    });

    const formattedAmount = Number(updated.amount).toLocaleString('en-IN');
    await this.fleetNotifications
      .createNotification({
        fleetId: updated.fleetId,
        eventType: FleetNotificationEventType.FLEET_ANNOUNCEMENT,
        title: `Payout ${updated.referenceCode} ${dto.status.replace(/_/g, ' ')}`,
        message:
          dto.status === FleetPayoutStatus.REJECTED
            ? `Your payout request of ₹${formattedAmount} was rejected: ${rejectionReason}`
            : `Your payout request of ₹${formattedAmount} is now ${dto.status.replace(/_/g, ' ')}.`,
        entityType: 'PAYOUT',
        entityId: updated.id,
        actionUrl: '/earnings',
      })
      .catch(() => null);

    const snap = await this.getFleetFinancialSnapshot(updated.fleetId).catch(() => null);
    return this.mapAdminPayout(updated, snap?.bankAccount, snap?.fleetFinancials);
  }

  // ── Fleet Bank Account Verification (Admin) ──────────────────────────────────

  async listFleetBankAccounts(query?: { status?: string; search?: string }) {
    const recs = await this.db.digioVerification.findMany({
      where: { verificationType: 'FLEET_BANK_ACCOUNT' },
      orderBy: { createdAt: 'desc' },
    });

    const latestByFleet = new Map<string, any>();
    for (const rec of recs) {
      const fid = rec.tenantId ? String(rec.tenantId).trim() : '';
      if (!fid || latestByFleet.has(fid)) continue;
      latestByFleet.set(fid, rec);
    }

    const fleetIds = Array.from(latestByFleet.keys());
    const fleets = fleetIds.length
      ? await this.db.fleet.findMany({
          where: { id: { in: fleetIds } },
          select: {
            id: true,
            name: true,
            code: true,
            ownerName: true,
            phone: true,
            email: true,
            city: true,
            status: true,
          },
        })
      : [];
    const fleetMap = new Map(fleets.map((f) => [f.id, f]));

    const mapped = fleetIds
      .map((fid) => {
        const rec = latestByFleet.get(fid);
        const fleet = fleetMap.get(fid);
        if (!rec || !fleet) return null;
        const summary =
          rec.summary && typeof rec.summary === 'object'
            ? (rec.summary as Record<string, any>)
            : {};
        const rawAccount = summary.accountNumber ? String(summary.accountNumber) : '';
        const maskedAccountNumber =
          summary.maskedAccountNumber ||
          (rawAccount.length >= 4 ? `••••${rawAccount.slice(-4)}` : rawAccount || rec.identifier || '');
        const status: 'VERIFIED' | 'REJECTED' | 'PENDING' =
          rec.status === 'VERIFIED' || rec.verified
            ? 'VERIFIED'
            : rec.status === 'REJECTED'
              ? 'REJECTED'
              : 'PENDING';
        return {
          id: fleet.id,
          fleetId: fleet.id,
          fleetName: fleet.name,
          fleetCode: fleet.code,
          ownerName: fleet.ownerName,
          phone: fleet.phone || '',
          email: fleet.email || '',
          city: fleet.city || '',
          fleetStatus: fleet.status,
          status,
          accountNumber: rawAccount,
          maskedAccountNumber,
          ifsc: summary.ifsc ? String(summary.ifsc).toUpperCase() : '',
          accountHolderName: summary.accountHolderName || rec.verifiedName || fleet.ownerName || '',
          bankName: summary.bankName || rec.complianceNotes || '',
          branchName: summary.branchName || '',
          upiId: summary.upiId || '',
          rejectionReason: rec.errorMessage || summary.rejectionReason || undefined,
          submittedAt: rec.createdAt instanceof Date ? rec.createdAt.toISOString() : String(rec.createdAt),
          verifiedAt:
            rec.verifiedAt instanceof Date
              ? rec.verifiedAt.toISOString()
              : rec.verifiedAt
                ? String(rec.verifiedAt)
                : undefined,
        };
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row));

    const counts = {
      ALL: mapped.length,
      PENDING: mapped.filter((m) => m.status === 'PENDING').length,
      VERIFIED: mapped.filter((m) => m.status === 'VERIFIED').length,
      REJECTED: mapped.filter((m) => m.status === 'REJECTED').length,
    };

    const statusFilter = query?.status?.trim().toUpperCase();
    const search = query?.search?.trim().toLowerCase();
    const items = mapped.filter((m) => {
      if (statusFilter && statusFilter !== 'ALL' && m.status !== statusFilter) {
        return false;
      }
      if (search) {
        return (
          m.fleetName.toLowerCase().includes(search) ||
          m.fleetCode.toLowerCase().includes(search) ||
          m.ownerName.toLowerCase().includes(search) ||
          m.phone.toLowerCase().includes(search) ||
          m.accountHolderName.toLowerCase().includes(search) ||
          m.ifsc.toLowerCase().includes(search) ||
          m.bankName.toLowerCase().includes(search) ||
          m.maskedAccountNumber.toLowerCase().includes(search)
        );
      }
      return true;
    });

    return { items, counts };
  }

  async getFleetBankAccount(fleetId: string): Promise<FleetBankAccountDto> {
    await this.ensureFleetExists(fleetId);
    return this.fleetFinance.getBankAccount(fleetId);
  }

  async verifyFleetBankAccount(
    fleetId: string,
    dto: AdminVerifyFleetBankDto,
    admin?: AuthUserDto,
  ): Promise<FleetBankAccountDto> {
    await this.ensureFleetExists(fleetId);
    const latest = await this.db.digioVerification.findFirst({
      where: {
        tenantId: fleetId,
        verificationType: 'FLEET_BANK_ACCOUNT',
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latest) {
      throw new NotFoundException({
        errorCode: 'FLEET_BANK_NOT_FOUND',
        message: 'This fleet has not submitted a bank account yet.',
      });
    }

    if (dto.action === 'REJECT' && !dto.rejectionReason?.trim()) {
      throw new BadRequestException({
        errorCode: 'REJECTION_REASON_REQUIRED',
        message: 'Please provide a rejection reason when rejecting a bank account.',
      });
    }

    const isApprove = dto.action === 'APPROVE' || dto.action === 'DIGIO_VERIFY';
    const nextStatus = isApprove ? 'VERIFIED' : 'REJECTED';
    const prevSummary =
      latest.summary && typeof latest.summary === 'object'
        ? (latest.summary as Record<string, any>)
        : {};

    await this.db.digioVerification.update({
      where: { id: latest.id },
      data: {
        status: nextStatus,
        verified: isApprove,
        complianceOk: isApprove,
        complianceNotes: dto.notes?.trim() || latest.complianceNotes,
        errorMessage: isApprove ? null : dto.rejectionReason?.trim() || 'Rejected by Admin',
        verifiedAt: isApprove ? new Date() : null,
        summary: {
          ...prevSummary,
          verifiedByAdminId: admin?.id || null,
          verificationMode: dto.action,
          ...(dto.rejectionReason?.trim()
            ? { rejectionReason: dto.rejectionReason.trim() }
            : {}),
        },
      },
    });

    await this.writeAudit(admin, 'FLEET_BANK_ACCOUNT_PROCESSED', 'Fleet', fleetId, {
      action: dto.action,
      status: nextStatus,
      maskedAccountNumber: latest.identifier,
      rejectionReason: dto.rejectionReason?.trim() || null,
    });

    await this.fleetNotifications
      .createNotification({
        fleetId,
        eventType: FleetNotificationEventType.FLEET_ANNOUNCEMENT,
        title: isApprove
          ? 'Fleet Bank Account Verified'
          : 'Fleet Bank Account Rejected',
        message: isApprove
          ? `Your bank account (${latest.identifier}) has been verified and is ready for payout settlements.`
          : `Your bank account (${latest.identifier}) was rejected: ${dto.rejectionReason?.trim()}`,
        entityType: 'PAYOUT',
        entityId: latest.id,
        actionUrl: '/earnings',
      })
      .catch(() => null);

    return this.fleetFinance.getBankAccount(fleetId);
  }

  // ── Fleet Support Tickets (FleetSupportTicket & FleetSupportMessage) ─────────

  private async mapAdminTicketSummary(r: any) {
    return {
      id: r.id,
      ticketNumber: r.ticketNumber,
      fleetId: r.fleetId,
      category: r.category,
      subject: r.subject,
      description: r.description,
      status: r.status as FleetSupportTicketStatus,
      slaMinutes: r.slaMinutes ?? null,
      assignedToUserId: r.assignedToUserId ?? null,
      assignedToName: r.assignedToName ?? null,
      assignedAt: r.assignedAt ? new Date(r.assignedAt).toISOString() : null,
      lastUpdatedByName: r.lastUpdatedByName ?? null,
      attachments: await this.fleetSupport.enrichAttachmentLinks(r.attachments),
      messageCount: r._count?.messages ?? undefined,
      fleet: r.fleet
        ? {
            id: r.fleet.id,
            name: r.fleet.name,
            code: r.fleet.code,
            ownerName: r.fleet.ownerName,
            phone: r.fleet.phone,
          }
        : undefined,
      createdBy: r.createdBy
        ? {
            id: r.createdBy.id,
            fullName: r.createdBy.fullName,
            phone: r.createdBy.phone,
            email: r.createdBy.email || undefined,
          }
        : undefined,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    };
  }

  async listSupportTickets(query: AdminFleetSupportQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query.category && query.category !== 'ALL') {
      where.category = query.category.trim();
    }
    if (query.fleetId) {
      where.fleetId = query.fleetId;
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { ticketNumber: { contains: q, mode: 'insensitive' } },
        { subject: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { fleet: { name: { contains: q, mode: 'insensitive' } } },
        { fleet: { code: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [rows, total, allStatuses] = await Promise.all([
      this.db.fleetSupportTicket.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        include: {
          fleet: {
            select: { id: true, name: true, code: true, ownerName: true, phone: true },
          },
          createdBy: {
            select: { id: true, fullName: true, phone: true, email: true },
          },
          _count: { select: { messages: true } },
        },
      }),
      this.db.fleetSupportTicket.count({ where }),
      this.db.fleetSupportTicket.findMany({ select: { status: true } }),
    ]);

    const metrics = {
      total: allStatuses.length,
      open: allStatuses.filter((t) => t.status === 'OPEN').length,
      inProgress: allStatuses.filter((t) => t.status === 'IN_PROGRESS').length,
      resolved: allStatuses.filter(
        (t) => t.status === 'RESOLVED' || t.status === 'CLOSED',
      ).length,
    };

    const ticketIds = rows.map((r) => r.id);
    const supportAudits =
      ticketIds.length > 0 && this.db.auditLog?.findMany
        ? await this.db.auditLog
            .findMany({
              where: {
                entityId: { in: ticketIds },
                action: { in: ['ADMIN_SUPPORT_ASSIGNED', 'FLEET_SUPPORT_TICKET_REPLIED', 'FLEET_SUPPORT_TICKET_STATUS'] },
              },
              include: { actor: { select: { id: true, fullName: true, phone: true } } },
              orderBy: { createdAt: 'desc' },
            })
            .catch(() => [])
        : [];
    const assignMap = new Map<string, { id?: string; name: string }>();
    const updateMap = new Map<string, { name: string; at: string }>();
    for (const log of supportAudits as any[]) {
      const meta = log.payload && typeof log.payload === 'object' ? (log.payload as Record<string, any>) : {};
      if (!updateMap.has(log.entityId)) {
        updateMap.set(log.entityId, {
          name: log.actor?.fullName || log.actor?.phone || 'AdhocX Support',
          at: log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt),
        });
      }
      if (log.action === 'ADMIN_SUPPORT_ASSIGNED' && !assignMap.has(log.entityId)) {
        assignMap.set(log.entityId, {
          id: meta.assigneeId || log.actorId || undefined,
          name: meta.assigneeName || log.actor?.fullName || log.actor?.phone || 'Support Handler',
        });
      }
    }

    const items = await Promise.all(
      rows.map(async (r) => {
        const summary = await this.mapAdminTicketSummary(r);
        const assigned = assignMap.get(r.id);
        const updated = updateMap.get(r.id);
        return {
          ...summary,
          assignedToUserId: assigned?.id,
          assignedToName: assigned?.name,
          lastUpdatedByName: updated?.name,
          lastUpdatedAt: updated?.at || summary.updatedAt,
        };
      }),
    );

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      metrics,
    };
  }

  async getSupportTicketDetail(ticketId: string) {
    const ticket = await this.db.fleetSupportTicket.findUnique({
      where: { id: ticketId },
      include: {
        fleet: {
          select: { id: true, name: true, code: true, ownerName: true, phone: true },
        },
        createdBy: {
          select: { id: true, fullName: true, phone: true, email: true },
        },
        messages: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!ticket) {
      throw new NotFoundException({
        errorCode: 'FLEET_SUPPORT_TICKET_NOT_FOUND',
        message: 'Fleet support ticket not found.',
      });
    }

    const summary = await this.mapAdminTicketSummary(ticket);
    const messages = await Promise.all(
      (ticket.messages || []).map(async (m: any) => ({
        id: m.id,
        ticketId: m.ticketId,
        senderRole: m.senderRole,
        senderName: m.senderName || undefined,
        body: m.body,
        attachments: await this.fleetSupport.enrichAttachmentLinks(m.attachments),
        createdAt: new Date(m.createdAt).toISOString(),
      })),
    );

    return {
      ...summary,
      messages,
    };
  }

  async replySupportTicket(
    ticketId: string,
    dto: AdminReplyFleetSupportDto,
    admin?: AuthUserDto,
  ) {
    const existing = await this.db.fleetSupportTicket.findUnique({
      where: { id: ticketId },
    });
    if (!existing) {
      throw new NotFoundException({
        errorCode: 'FLEET_SUPPORT_TICKET_NOT_FOUND',
        message: 'Fleet support ticket not found.',
      });
    }

    if (existing.status === FleetSupportTicketStatus.CLOSED) {
      throw new BadRequestException({
        errorCode: 'SUPPORT_TICKET_CLOSED',
        message: `Ticket ${existing.ticketNumber} is CLOSED. Reopen or update its status before replying.`,
      });
    }

    const body = dto.body.trim();
    if (!body) {
      throw new BadRequestException({
        errorCode: 'EMPTY_TICKET_REPLY',
        message: 'Reply message cannot be empty.',
      });
    }

    const nextStatus =
      existing.status === FleetSupportTicketStatus.OPEN ||
      existing.status === FleetSupportTicketStatus.RESOLVED
        ? FleetSupportTicketStatus.IN_PROGRESS
        : existing.status;

    const { message } = await this.db.$transaction(async (tx) => {
      const msg = await tx.fleetSupportMessage.create({
        data: {
          ticketId: existing.id,
          senderRole: admin?.role || 'ADMIN',
          senderName: admin?.fullName || 'AdhocX Support',
          body,
          attachments: (dto.attachments ?? []) as any,
        },
      });

      await tx.fleetSupportTicket.update({
        where: { id: existing.id },
        data: { status: nextStatus, updatedAt: new Date() },
      });

      return { message: msg };
    });

    await this.writeAudit(admin, 'FLEET_SUPPORT_ADMIN_REPLIED', 'FleetSupportTicket', existing.id, {
      fleetId: existing.fleetId,
      ticketNumber: existing.ticketNumber,
      messageId: message.id,
      status: nextStatus,
    });

    await this.fleetNotifications
      .createNotification({
        fleetId: existing.fleetId,
        eventType: FleetNotificationEventType.SUPPORT_TICKET_REPLY,
        title: `AdhocX Support replied on ${existing.ticketNumber}`,
        message: `${admin?.fullName || 'AdhocX Support'} responded on "${existing.subject}".`,
        entityType: 'SUPPORT_TICKET',
        entityId: existing.id,
        actionUrl: `/support?ticketId=${existing.id}`,
      })
      .catch(() => null);

    return this.getSupportTicketDetail(existing.id);
  }

  async updateSupportTicketStatus(
    ticketId: string,
    dto: AdminUpdateFleetSupportStatusDto,
    admin?: AuthUserDto,
  ) {
    const existing = await this.db.fleetSupportTicket.findUnique({
      where: { id: ticketId },
    });
    if (!existing) {
      throw new NotFoundException({
        errorCode: 'FLEET_SUPPORT_TICKET_NOT_FOUND',
        message: 'Fleet support ticket not found.',
      });
    }

    if (existing.status === dto.status) {
      throw new BadRequestException({
        errorCode: 'SUPPORT_STATUS_UNCHANGED',
        message: `Ticket ${existing.ticketNumber} is already ${dto.status}.`,
      });
    }

    const note = dto.resolutionNote?.trim();

    await this.db.$transaction(async (tx) => {
      await tx.fleetSupportTicket.update({
        where: { id: existing.id },
        data: { status: dto.status, updatedAt: new Date() },
      });

      if (note) {
        await tx.fleetSupportMessage.create({
          data: {
            ticketId: existing.id,
            senderRole: admin?.role || 'ADMIN',
            senderName: admin?.fullName || 'AdhocX Support',
            body: `[Status updated to ${dto.status}] ${note}`,
            attachments: [] as any,
          },
        });
      }
    });

    await this.writeAudit(admin, 'FLEET_SUPPORT_STATUS_UPDATED', 'FleetSupportTicket', existing.id, {
      fleetId: existing.fleetId,
      ticketNumber: existing.ticketNumber,
      fromStatus: existing.status,
      toStatus: dto.status,
      hasNote: Boolean(note),
    });

    await this.fleetNotifications
      .createNotification({
        fleetId: existing.fleetId,
        eventType: FleetNotificationEventType.SUPPORT_TICKET_REPLY,
        title: `Ticket ${existing.ticketNumber} marked ${dto.status}`,
        message: note
          ? `Status changed to ${dto.status}: ${note}`
          : `Ticket "${existing.subject}" status changed to ${dto.status}.`,
        entityType: 'SUPPORT_TICKET',
        entityId: existing.id,
        actionUrl: `/support?ticketId=${existing.id}`,
      })
      .catch(() => null);

    if (this.notifications) {
      const fleetCreator = existing.createdById
        ? await this.db.fleetAdminUser
            ?.findUnique({
              where: { id: existing.createdById },
              select: { email: true, phone: true },
            })
            .catch(() => null)
        : null;
      const linkedUser =
        fleetCreator && (fleetCreator.email || fleetCreator.phone)
          ? await this.db.user
              ?.findFirst({
                where: {
                  OR: [
                    ...(fleetCreator.email ? [{ email: fleetCreator.email }] : []),
                    ...(fleetCreator.phone ? [{ phone: fleetCreator.phone }] : []),
                  ],
                },
                select: { id: true },
              })
              .catch(() => null)
          : null;
      if (linkedUser?.id) {
        this.notifications.emitEvent(`user:${linkedUser.id}`, 'TICKET_STATUS_UPDATED', {
          ticketId: existing.id,
          status: dto.status,
          resolutionText: note ?? '',
        });
        await this.notifications
          .sendPushToUser(linkedUser.id, {
            title: `Ticket ${existing.ticketNumber} ${dto.status}`,
            body: note
              ? `Status changed to ${dto.status}: ${note}`
              : `Your support ticket status is now ${dto.status}.`,
            type: 'SUPPORT' as any,
            data: {
              type: 'TICKET_STATUS_UPDATED',
              ticketId: existing.id,
              status: dto.status,
              resolutionText: note ?? '',
              route: `/support/tickets/${existing.id}`,
            },
            actionUrl: `/support/tickets/${existing.id}`,
            saveInApp: true,
          })
          .catch(() => null);
      }
    }

    return this.getSupportTicketDetail(existing.id);
  }

  // ── Fleet Shortfall Compensation (FleetShortfallRecord) ────────────────────

  private mapShortfall(r: any) {
    return {
      id: r.id,
      fleetId: r.fleetId,
      periodStart: new Date(r.periodStart).toISOString(),
      periodEnd: new Date(r.periodEnd).toISOString(),
      minimumTripsRequired: r.minimumTripsRequired,
      actualTripsOffered: r.actualTripsOffered,
      shortfallTrips: r.shortfallTrips,
      compensationAmount:
        r.compensationAmount != null ? Number(r.compensationAmount) : undefined,
      status: r.status,
      notes: r.notes || undefined,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    };
  }

  async listShortfalls(fleetId: string) {
    await this.ensureFleetExists(fleetId);
    const records = await this.db.fleetShortfallRecord.findMany({
      where: { fleetId },
      orderBy: { periodEnd: 'desc' },
    });
    return records.map((r) => this.mapShortfall(r));
  }

  async createShortfall(
    fleetId: string,
    dto: CreateFleetShortfallDto,
    admin?: AuthUserDto,
  ) {
    await this.ensureFleetExists(fleetId);

    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) {
      throw new BadRequestException({
        errorCode: 'INVALID_SHORTFALL_DATES',
        message: 'Valid periodStart and periodEnd dates are required.',
      });
    }
    if (periodStart > periodEnd) {
      throw new BadRequestException({
        errorCode: 'INVALID_DATE_RANGE',
        message: 'Period start date must be on or before period end date.',
      });
    }

    if (dto.minimumTripsRequired < 0 || dto.actualTripsOffered < 0) {
      throw new BadRequestException({
        errorCode: 'INVALID_TRIP_COUNTS',
        message: 'Minimum trips and actual trips cannot be negative.',
      });
    }

    if (dto.compensationAmount != null && dto.compensationAmount < 0) {
      throw new BadRequestException({
        errorCode: 'INVALID_COMPENSATION_AMOUNT',
        message: 'Compensation amount cannot be negative.',
      });
    }

    const minimumTripsRequired = Math.floor(dto.minimumTripsRequired);
    const actualTripsOffered = Math.floor(dto.actualTripsOffered);
    const shortfallTrips = Math.max(0, minimumTripsRequired - actualTripsOffered);

    const created = await this.db.fleetShortfallRecord.create({
      data: {
        fleetId,
        periodStart,
        periodEnd,
        minimumTripsRequired,
        actualTripsOffered,
        shortfallTrips,
        compensationAmount: dto.compensationAmount ?? null,
        status: dto.status || 'RECORDED',
        notes: dto.notes?.trim() || null,
      },
    });

    await this.writeAudit(admin, 'FLEET_SHORTFALL_RECORDED', 'FleetShortfallRecord', created.id, {
      fleetId,
      shortfallTrips,
      compensationAmount: created.compensationAmount != null ? Number(created.compensationAmount) : null,
      status: created.status,
    });

    await this.fleetNotifications
      .createNotification({
        fleetId,
        eventType: FleetNotificationEventType.FLEET_ANNOUNCEMENT,
        title: 'Fleet Shortfall Claim Recorded',
        message: `Shortfall of ${shortfallTrips} trips logged for period ending ${periodEnd.toISOString().slice(0, 10)}.`,
        entityType: 'SHORTFALL',
        entityId: created.id,
        actionUrl: '/earnings',
      })
      .catch(() => null);

    return this.mapShortfall(created);
  }

  async listAllShortfalls(query: AdminFleetShortfallQueryDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.status && query.status !== 'ALL') where.status = query.status;
    if (query.fleetId) where.fleetId = query.fleetId;

    const [rows, total] = await Promise.all([
      this.db.fleetShortfallRecord.findMany({
        where,
        skip,
        take: limit,
        orderBy: { periodEnd: 'desc' },
        include: {
          fleet: { select: { id: true, name: true, code: true, ownerName: true } },
        },
      }),
      this.db.fleetShortfallRecord.count({ where }),
    ]);

    return {
      items: rows.map((r) => ({ ...this.mapShortfall(r), fleet: (r as any).fleet })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async updateShortfall(
    shortfallId: string,
    dto: UpdateFleetShortfallDto,
    admin?: AuthUserDto,
  ) {
    const existing = await this.db.fleetShortfallRecord.findUnique({
      where: { id: shortfallId },
    });
    if (!existing) {
      throw new NotFoundException({
        errorCode: 'FLEET_SHORTFALL_NOT_FOUND',
        message: 'Shortfall record not found.',
      });
    }

    const VALID_TRANSITIONS: Record<string, string[]> = {
      RECORDED: ['APPROVED', 'WAIVED', 'SETTLED'],
      APPROVED: ['SETTLED', 'WAIVED'],
      SETTLED: [],
      WAIVED: [],
    };
    if (dto.status && dto.status !== existing.status) {
      const allowed = VALID_TRANSITIONS[existing.status] || [];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException({
          errorCode: 'INVALID_SHORTFALL_TRANSITION',
          message: `Cannot transition shortfall from ${existing.status} to ${dto.status}.`,
        });
      }
    }

    const actualOffered =
      dto.actualTripsOffered !== undefined
        ? Math.floor(dto.actualTripsOffered)
        : existing.actualTripsOffered;
    const shortfallTrips = Math.max(0, existing.minimumTripsRequired - actualOffered);

    const updated = await this.db.fleetShortfallRecord.update({
      where: { id: shortfallId },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.status === 'APPROVED' && admin?.id
          ? { approvedByAdminId: admin.id }
          : {}),
        ...(dto.status === 'SETTLED'
          ? {
              settledAt: new Date(),
              ...(admin?.id && !existing.approvedByAdminId
                ? { approvedByAdminId: admin.id }
                : {}),
            }
          : {}),
        ...(dto.compensationAmount !== undefined
          ? { compensationAmount: dto.compensationAmount }
          : {}),
        ...(dto.actualTripsOffered !== undefined
          ? { actualTripsOffered: actualOffered, shortfallTrips }
          : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
      },
    });

    await this.writeAudit(admin, 'FLEET_SHORTFALL_UPDATED', 'FleetShortfallRecord', updated.id, {
      fleetId: updated.fleetId,
      fromStatus: existing.status,
      toStatus: updated.status,
      compensationAmount: updated.compensationAmount != null ? Number(updated.compensationAmount) : null,
    });

    if (dto.status && dto.status !== existing.status) {
      await this.fleetNotifications
        .createNotification({
          fleetId: updated.fleetId,
          eventType: FleetNotificationEventType.FLEET_ANNOUNCEMENT,
          title: `Shortfall Claim ${updated.status}`,
          message: `Shortfall record for period ending ${updated.periodEnd.toISOString().slice(0, 10)} is now ${updated.status}.`,
          entityType: 'SHORTFALL',
          entityId: updated.id,
          actionUrl: '/earnings',
        })
        .catch(() => null);
    }

    return this.mapShortfall(updated);
  }

  async getActualTripsOfferedForPeriod(
    fleetId: string,
    periodStart?: string,
    periodEnd?: string,
  ) {
    const fleet = await this.db.fleet.findUnique({ where: { id: fleetId }, select: { id: true } });
    if (!fleet) {
      throw new NotFoundException({ errorCode: 'FLEET_NOT_FOUND', message: 'Fleet not found.' });
    }
    const start = periodStart ? new Date(periodStart) : new Date(Date.now() - 30 * 86400_000);
    const end = periodEnd ? new Date(periodEnd) : new Date();
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      throw new BadRequestException({
        errorCode: 'INVALID_SHORTFALL_PERIOD',
        message: 'Valid periodStart and periodEnd are required.',
      });
    }

    const fleetDrivers = await this.db.driver.findMany({
      where: { fleetId },
      select: { id: true },
    });
    const driverIds = fleetDrivers.map((d) => d.id);
    if (driverIds.length === 0) {
      return { actualTripsOffered: 0, onDemandOffered: 0, corporateEtsOffered: 0 };
    }

    const [onDemandOffered, corporateEtsOffered] = await Promise.all([
      this.db.offer?.count
        ? this.db.offer.count({
            where: {
              driverId: { in: driverIds },
              createdAt: { gte: start, lte: end },
            },
          })
        : Promise.resolve(0),
      (this.db as any).corporateRouteOffer?.count
        ? (this.db as any).corporateRouteOffer.count({
            where: {
              driverId: { in: driverIds },
              createdAt: { gte: start, lte: end },
            },
          })
        : Promise.resolve(0),
    ]);

    return {
      actualTripsOffered: onDemandOffered + corporateEtsOffered,
      onDemandOffered,
      corporateEtsOffered,
    };
  }

  async getFleetIntelligence(fleetId: string) {
    return getFleetIntelligence(this.db, fleetId);
  }
}
