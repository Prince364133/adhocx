import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import {
  FleetBankAccountDto,
  FleetBankVerificationStatus,
  FleetEarningsQueryDto,
  FleetEarningsResponseDto,
  FleetPayoutQueryDto,
  FleetPayoutRecordDto,
  FleetPayoutStatus,
  FleetShortfallRecordDto,
  RequestFleetPayoutDto,
  SubmitFleetBankAccountDto,
} from '@adhocx/contracts';
import { DatabaseService } from '../../../../database/database.service';
import { FleetRequestContext } from '../guards/fleet.decorators';

const IFSC_BANK_MAP: Record<string, string> = {
  HDFC: 'HDFC Bank',
  SBIN: 'State Bank of India',
  ICIC: 'ICICI Bank',
  UTIB: 'Axis Bank',
  KKBK: 'Kotak Mahindra Bank',
  PUNB: 'Punjab National Bank',
  BARB: 'Bank of Baroda',
  CNRB: 'Canara Bank',
  UBIN: 'Union Bank of India',
  BKID: 'Bank of India',
  IBKL: 'IDBI Bank',
  YESB: 'Yes Bank',
  INDB: 'IndusInd Bank',
  IDFB: 'IDFC First Bank',
  FDRL: 'Federal Bank',
};

function inferBankNameFromIfsc(ifsc?: string | null): string | undefined {
  if (!ifsc || ifsc.length < 4) return undefined;
  const prefix = ifsc.slice(0, 4).toUpperCase();
  return IFSC_BANK_MAP[prefix] || `${prefix} Bank`;
}

function maskAccountNumber(acc?: string | null): string | undefined {
  if (!acc) return undefined;
  const clean = acc.trim();
  if (clean.length <= 4) return clean;
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

@Injectable()
export class FleetFinanceService {
  constructor(private readonly db: DatabaseService) {}

  async getBankAccount(fleetId: string): Promise<FleetBankAccountDto> {
    const rec = await this.db.digioVerification.findFirst({
      where: {
        tenantId: fleetId,
        verificationType: 'FLEET_BANK_ACCOUNT',
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!rec) {
      return { status: 'NOT_SUBMITTED' };
    }

    const summary =
      rec.summary && typeof rec.summary === 'object'
        ? (rec.summary as Record<string, any>)
        : {};
    const rawAccount = summary.accountNumber ? String(summary.accountNumber) : undefined;
    const status = (
      rec.status === 'VERIFIED' || rec.verified
        ? 'VERIFIED'
        : rec.status === 'REJECTED'
          ? 'REJECTED'
          : 'PENDING'
    ) as FleetBankVerificationStatus;

    return {
      status,
      accountNumber: rawAccount,
      maskedAccountNumber:
        summary.maskedAccountNumber || maskAccountNumber(rawAccount) || rec.identifier || undefined,
      ifsc: summary.ifsc ? String(summary.ifsc) : undefined,
      accountHolderName:
        summary.accountHolderName || rec.verifiedName || undefined,
      bankName: summary.bankName || rec.complianceNotes || undefined,
      branchName: summary.branchName || undefined,
      upiId: summary.upiId || undefined,
      rejectionReason: rec.errorMessage || summary.rejectionReason || undefined,
      submittedAt: rec.createdAt.toISOString(),
      verifiedAt: rec.verifiedAt ? rec.verifiedAt.toISOString() : undefined,
    };
  }

  async submitBankAccount(
    ctx: FleetRequestContext,
    dto: SubmitFleetBankAccountDto,
  ): Promise<FleetBankAccountDto> {
    const accountNumber = dto.accountNumber.trim().replace(/\s+/g, '');
    const ifsc = dto.ifsc.trim().toUpperCase();
    const accountHolderName = dto.accountHolderName.trim();
    const bankName = dto.bankName?.trim() || inferBankNameFromIfsc(ifsc) || 'Bank Account';
    const branchName = dto.branchName?.trim() || undefined;
    const upiId = dto.upiId?.trim() || undefined;
    const masked = maskAccountNumber(accountNumber) || accountNumber;

    const created = await this.db.digioVerification.create({
      data: {
        tenantId: ctx.fleetId,
        userId: ctx.userId,
        verificationType: 'FLEET_BANK_ACCOUNT',
        category: 'PAYOUT',
        status: 'PENDING',
        verified: false,
        identifier: masked,
        uniqueRequestId: `fleet-bank-${ctx.fleetId}-${randomUUID()}`,
        verifiedName: accountHolderName,
        complianceOk: null,
        complianceNotes: bankName,
        summary: {
          fleetId: ctx.fleetId,
          accountNumber,
          maskedAccountNumber: masked,
          ifsc,
          accountHolderName,
          bankName,
          branchName,
          upiId,
          submittedBy: ctx.userId,
        },
      },
    });

    if (this.db.auditLog?.create) {
      await this.db.auditLog
        .create({
          data: {
            actorId: ctx.userId,
            actorRole: ctx.role,
            action: 'FLEET_BANK_ACCOUNT_SUBMITTED',
            entityName: 'Fleet',
            entityId: ctx.fleetId,
            payload: {
              maskedAccountNumber: masked,
              ifsc,
              bankName,
              accountHolderName,
            },
          },
        })
        .catch(() => null);
    }

    return {
      status: 'PENDING',
      accountNumber,
      maskedAccountNumber: masked,
      ifsc,
      accountHolderName,
      bankName,
      branchName,
      upiId,
      submittedAt: created.createdAt.toISOString(),
    };
  }

  async getEarnings(
    fleetId: string,
    query: FleetEarningsQueryDto,
  ): Promise<FleetEarningsResponseDto> {
    const drivers = await this.db.driver.findMany({
      where: { fleetId },
      select: {
        id: true,
        fullName: true,
        phone: true,
        vehiclePlate: true,
        vehicleType: true,
      },
    });
    const driverIds = drivers.map((d) => d.id);
    const driverMap = new Map(drivers.map((d) => [d.id, d]));

    const dateFilter =
      query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
            },
          }
        : {};

    const [periodTrips, cancelledTrips, lifetimeTrips, payoutRequests, shortfalls, bankAccount, cancelCompEntries] =
      await Promise.all([
        driverIds.length
          ? this.db.trip.findMany({
              where: {
                driverId: { in: driverIds },
                status: 'COMPLETED',
                ...dateFilter,
              },
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                driverId: true,
                pickupAddress: true,
                dropAddress: true,
                totalDriverEarnings: true,
                driverRate: true,
                completedAt: true,
                createdAt: true,
                pricingSnapshot: {
                  select: {
                    distanceM: true,
                    vendorPricePaise: true,
                  },
                },
              },
            })
          : Promise.resolve([]),
        driverIds.length
          ? this.db.trip.findMany({
              where: {
                driverId: { in: driverIds },
                status: 'CANCELLED',
                ...dateFilter,
              },
              select: { driverId: true },
            })
          : Promise.resolve([]),
        driverIds.length
          ? this.db.trip.findMany({
              where: {
                driverId: { in: driverIds },
                status: 'COMPLETED',
              },
              select: { totalDriverEarnings: true, driverRate: true },
            })
          : Promise.resolve([]),
        this.db.fleetPayoutRequest.findMany({
          where: { fleetId },
          select: { status: true, amount: true },
        }),
        this.db.fleetShortfallRecord.findMany({
          where: { fleetId },
          select: { compensationAmount: true },
        }),
        this.getBankAccount(fleetId),
        // Cancellation-charge compensation is credited to the FLEET ledger account;
        // resolve each entry's trip to attribute the earnings to the right driver.
        (this.db as any).ledgerEntry?.findMany
          ? (this.db as any).ledgerEntry.findMany({
              where: {
                accountType: 'FLEET',
                accountId: fleetId,
                referenceType: 'DRIVER_CANCEL_COMPENSATION',
                ...dateFilter,
              },
            })
          : Promise.resolve([]),
      ]);

    const cancelledByDriver = new Map<string, number>();
    for (const c of cancelledTrips) {
      cancelledByDriver.set(c.driverId, (cancelledByDriver.get(c.driverId) || 0) + 1);
    }

    // Attribute fleet-ledger cancellation compensation entries to drivers via their trips.
    const cancellationEarningsByDriver = new Map<string, number>();
    const cancellationDriverByTrip = new Map<string, string>();
    if (cancelCompEntries.length > 0) {
      const compTripIds = cancelCompEntries.map((e: any) => e.referenceId).filter(Boolean);
      const compTrips: Array<{ id: string; driverId: string }> = compTripIds.length
        ? await this.db.trip.findMany({
            where: { id: { in: compTripIds }, driverId: { in: driverIds } },
            select: { id: true, driverId: true },
          })
        : [];
      for (const trip of compTrips) {
        cancellationDriverByTrip.set(trip.id, trip.driverId);
      }
      for (const e of cancelCompEntries as any[]) {
        const driverId = cancellationDriverByTrip.get(e.referenceId);
        if (!driverId) continue;
        const amt = Number(e.amount || 0);
        cancellationEarningsByDriver.set(
          driverId,
          (cancellationEarningsByDriver.get(driverId) || 0) + amt,
        );
      }
    }
    const totalCancellationEarnings = Array.from(cancellationEarningsByDriver.values()).reduce(
      (sum, v) => sum + v,
      0,
    );
    const cancellationCompensations = cancelCompEntries.flatMap((entry: any) => {
      const driverId = cancellationDriverByTrip.get(entry.referenceId);
      if (!driverId) return [];
      const driver = driverMap.get(driverId);
      return [{
        tripId: entry.referenceId,
        driverId,
        driverName: driver?.fullName || 'Fleet Driver',
        amount: Number(entry.amount || 0),
        receivedAt: entry.createdAt.toISOString(),
      }];
    });

    const monthlyMap = new Map<string, { grossEarnings: number; trips: number }>();
    const driverTotals = new Map<
      string,
      {
        trips: number;
        grossFare: number;
        earnings: number;
        onDemandEarnings: number;
        corporateEtsEarnings: number;
        lastTripAt?: string;
      }
    >();
    let totalEarnings = 0;
    let onDemandTotal = 0;
    let corporateEtsTotal = 0;

    if (query.source !== 'CORPORATE_ETS') {
      for (const t of periodTrips) {
        const amt = Number(t.totalDriverEarnings ?? t.driverRate ?? 0);
        const fare =
          t.pricingSnapshot?.vendorPricePaise != null
            ? Number((t.pricingSnapshot.vendorPricePaise / 100).toFixed(2))
            : amt;
        totalEarnings += amt;
        onDemandTotal += amt;

        const month = t.createdAt.toISOString().slice(0, 7);
        const mEntry = monthlyMap.get(month) || { grossEarnings: 0, trips: 0 };
        mEntry.grossEarnings += amt;
        mEntry.trips++;
        monthlyMap.set(month, mEntry);

        const tripIso = (t.completedAt || t.createdAt).toISOString();
        const dEntry = driverTotals.get(t.driverId) || {
          trips: 0,
          grossFare: 0,
          earnings: 0,
          onDemandEarnings: 0,
          corporateEtsEarnings: 0,
          lastTripAt: tripIso,
        };
        dEntry.trips++;
        dEntry.grossFare += fare;
        dEntry.earnings += amt;
        dEntry.onDemandEarnings += amt;
        if (!dEntry.lastTripAt || tripIso > dEntry.lastTripAt) {
          dEntry.lastTripAt = tripIso;
        }
        driverTotals.set(t.driverId, dEntry);
      }
    }

    if (
      query.source !== 'ON_DEMAND' &&
      driverIds.length > 0 &&
      (this.db as any).corporateDriverEarning?.findMany
    ) {
      const corpEarnings: any[] = await (this.db as any).corporateDriverEarning.findMany({
        where: {
          driverId: { in: driverIds },
          payoutStatus: { not: 'VOIDED' },
          route: { status: 'COMPLETED' },
          ...(query.from || query.to
            ? {
                createdAt: {
                  ...(query.from ? { gte: new Date(query.from) } : {}),
                  ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
                },
              }
            : {}),
        },
        select: {
          driverId: true,
          totalEarnedPaise: true,
          createdAt: true,
        },
      });
      for (const e of corpEarnings) {
        const amt = Number(e.totalEarnedPaise || 0) / 100;
        totalEarnings += amt;
        corporateEtsTotal += amt;

        const month = new Date(e.createdAt).toISOString().slice(0, 7);
        const mEntry = monthlyMap.get(month) || { grossEarnings: 0, trips: 0 };
        mEntry.grossEarnings += amt;
        mEntry.trips++;
        monthlyMap.set(month, mEntry);

        const tripIso = new Date(e.createdAt).toISOString();
        const dEntry = driverTotals.get(e.driverId) || {
          trips: 0,
          grossFare: 0,
          earnings: 0,
          onDemandEarnings: 0,
          corporateEtsEarnings: 0,
          lastTripAt: tripIso,
        };
        dEntry.trips++;
        dEntry.grossFare += amt;
        dEntry.earnings += amt;
        dEntry.corporateEtsEarnings += amt;
        if (!dEntry.lastTripAt || tripIso > dEntry.lastTripAt) {
          dEntry.lastTripAt = tripIso;
        }
        driverTotals.set(e.driverId, dEntry);
      }
    }

    const lifetimeEarned = lifetimeTrips.reduce(
      (sum, t) => sum + Number(t.totalDriverEarnings ?? t.driverRate ?? 0),
      0,
    );

    let pendingAmount = 0;
    let settledAmount = 0;
    let totalCommitted = 0;
    for (const p of payoutRequests) {
      const amt = Number(p.amount || 0);
      if (p.status === 'SETTLED') {
        settledAmount += amt;
        totalCommitted += amt;
      } else if (
        p.status === 'REQUESTED' ||
        p.status === 'UNDER_REVIEW' ||
        p.status === 'APPROVED'
      ) {
        pendingAmount += amt;
        totalCommitted += amt;
      }
    }

    const availableBalance = Math.max(0, lifetimeEarned - totalCommitted);
    const shortfallCompensationTotal = shortfalls.reduce(
      (sum, s) => sum + Number(s.compensationAmount || 0),
      0,
    );
    // Ensure drivers whose only fleet income is cancellation compensation still appear.
    for (const driverId of cancellationEarningsByDriver.keys()) {
      if (!driverTotals.has(driverId)) {
        driverTotals.set(driverId, {
          trips: 0,
          grossFare: 0,
          earnings: 0,
          onDemandEarnings: 0,
          corporateEtsEarnings: 0,
        });
      }
    }

    const completedTrips = periodTrips.length;
    const activeDrivers = driverTotals.size;
    const averageEarningPerTrip =
      completedTrips > 0 ? totalEarnings / completedTrips : 0;

    const recentTrips = periodTrips.slice(0, 50).map((t) => {
      const drv = driverMap.get(t.driverId);
      const driverEarnings = Number(t.totalDriverEarnings ?? t.driverRate ?? 0);
      return {
        tripId: t.id,
        driverId: t.driverId,
        driverName: drv?.fullName || 'Fleet Driver',
        vehiclePlate: drv?.vehiclePlate || undefined,
        pickupAddress: t.pickupAddress || '—',
        dropAddress: t.dropAddress || '—',
        distanceKm:
          t.pricingSnapshot?.distanceM != null
            ? Number((t.pricingSnapshot.distanceM / 1000).toFixed(2))
            : undefined,
        fare:
          t.pricingSnapshot?.vendorPricePaise != null
            ? Number((t.pricingSnapshot.vendorPricePaise / 100).toFixed(2))
            : driverEarnings,
        driverEarnings,
        completedAt: (t.completedAt || t.createdAt).toISOString(),
      };
    });

    return {
      totalEarnings,
      netAmount: totalEarnings,
      pendingAmount,
      settledAmount,
      availableBalance,
      completedTrips,
      activeDrivers,
      averageEarningPerTrip,
      shortfallCompensationTotal,
      totalCancellationEarnings,
      cancellationCompensations,
      bankAccount,
      sourceBreakdown: {
        onDemand: onDemandTotal,
        corporateEts: corporateEtsTotal,
      },
      monthlySummary: Array.from(monthlyMap.entries())
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([month, v]) => ({ month, ...v })),
      driverBreakdown: Array.from(driverTotals.entries())
        .map(([driverId, v]) => {
          const drv = driverMap.get(driverId);
          return {
            driverId,
            driverName: drv?.fullName || 'Fleet Driver',
            phone: drv?.phone || undefined,
            vehiclePlate: drv?.vehiclePlate || undefined,
            vehicleType: drv?.vehicleType || undefined,
            trips: v.trips,
            cancelledTrips: cancelledByDriver.get(driverId) || 0,
            grossFare: v.grossFare,
            earnings: v.earnings,
            avgPerTrip: v.trips > 0 ? v.earnings / v.trips : 0,
            lastTripAt: v.lastTripAt,
            onDemandEarnings: v.onDemandEarnings,
            corporateEtsEarnings: v.corporateEtsEarnings,
            cancellationEarnings: cancellationEarningsByDriver.get(driverId) || 0,
          };
        })
        .sort((a, b) => b.earnings - a.earnings),
      recentTrips,
    };
  }

  async exportEarningsCsv(fleetId: string, query: FleetEarningsQueryDto): Promise<string> {
    const earnings = await this.getEarnings(fleetId, query);
    const header = [
      'Driver ID',
      'Driver Name',
      'Phone',
      'Vehicle Plate',
      'Completed Trips',
      'Cancelled Trips',
      'Gross Fare (INR)',
      'On-Demand Earnings (INR)',
      'Corporate ETS Earnings (INR)',
      'Net Earnings (INR)',
    ];
    const rows = earnings.driverBreakdown.map((d) =>
      [
        d.driverId,
        `"${(d.driverName || '').replace(/"/g, '""')}"`,
        d.phone || '',
        d.vehiclePlate || '',
        String(d.trips),
        String(d.cancelledTrips ?? 0),
        (d.grossFare ?? d.earnings).toFixed(2),
        (d.onDemandEarnings ?? d.earnings).toFixed(2),
        (d.corporateEtsEarnings ?? 0).toFixed(2),
        d.earnings.toFixed(2),
      ].join(','),
    );
    return [header.join(','), ...rows].join('\n');
  }

  async listPayouts(
    fleetId: string,
    query: FleetPayoutQueryDto,
  ): Promise<{ items: FleetPayoutRecordDto[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = { fleetId };
    if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }

    const [rows, total] = await Promise.all([
      this.db.fleetPayoutRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.fleetPayoutRequest.count({ where }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        referenceCode: r.referenceCode,
        amount: Number(r.amount),
        currency: r.currency,
        status: r.status as FleetPayoutStatus,
        rejectionReason: r.rejectionReason || undefined,
        notes: r.notes || undefined,
        periodStart: r.periodStart?.toISOString(),
        periodEnd: r.periodEnd?.toISOString(),
        settledAt: r.settledAt?.toISOString(),
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
    };
  }

  async requestPayout(
    ctx: FleetRequestContext,
    dto: RequestFleetPayoutDto,
  ): Promise<FleetPayoutRecordDto> {
    if (!Number.isFinite(dto.amount) || dto.amount <= 0) {
      throw new BadRequestException({
        errorCode: 'INVALID_PAYOUT_AMOUNT',
        message: 'Payout amount must be greater than zero.',
      });
    }

    const bank = await this.getBankAccount(ctx.fleetId);
    const refCode = `FPR-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;

    const bankSnapshot =
      bank.status !== 'NOT_SUBMITTED'
        ? `[Bank: ${bank.bankName || 'Bank'} ${bank.maskedAccountNumber || ''} | IFSC: ${bank.ifsc || ''} | Status: ${bank.status}]`
        : '';
    const mergedNotes = [dto.notes?.trim(), bankSnapshot].filter(Boolean).join('\n') || null;

    const created = await this.db.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function') {
        await (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ctx.fleetId}))`;
      }
      const fleetDrivers = await tx.driver.findMany({
        where: { fleetId: ctx.fleetId },
        select: { id: true },
      });
      const driverIds = fleetDrivers.map((d) => d.id);
      const completedTrips = driverIds.length
        ? await tx.trip.findMany({
            where: { driverId: { in: driverIds }, status: 'COMPLETED' },
            select: { totalDriverEarnings: true, driverRate: true },
          })
        : [];
      const tripEarned = completedTrips.reduce(
        (sum, t) => sum + Number(t.totalDriverEarnings ?? t.driverRate ?? 0),
        0,
      );

      let corpEarned = 0;
      if (driverIds.length > 0 && (tx as any).corporateDriverEarning?.findMany) {
        const corpEarnings: any[] = await (tx as any).corporateDriverEarning.findMany({
          where: {
            driverId: { in: driverIds },
            payoutStatus: { not: 'VOIDED' },
            route: { status: 'COMPLETED' },
          },
          select: { totalEarnedPaise: true },
        });
        corpEarned = corpEarnings.reduce(
          (sum, e) => sum + Number(e.totalEarnedPaise || 0) / 100,
          0,
        );
      }
      const totalEarned = tripEarned + corpEarned;

      const committedPayouts = await tx.fleetPayoutRequest.findMany({
        where: {
          fleetId: ctx.fleetId,
          status: { in: ['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'SETTLED'] },
        },
        select: { amount: true },
      });
      const totalCommitted = committedPayouts.reduce(
        (sum, p) => sum + Number(p.amount),
        0,
      );

      const eligibleBalance = Math.max(0, totalEarned - totalCommitted);
      if (dto.amount > eligibleBalance) {
        throw new BadRequestException({
          errorCode: 'INSUFFICIENT_FLEET_BALANCE',
          message: `Requested payout (₹${dto.amount}) exceeds eligible fleet balance (₹${eligibleBalance.toFixed(2)}).`,
        });
      }

      return tx.fleetPayoutRequest.create({
        data: {
          fleetId: ctx.fleetId,
          requestedById: ctx.userId,
          referenceCode: refCode,
          amount: dto.amount,
          periodStart: dto.periodStart ? new Date(dto.periodStart) : null,
          periodEnd: dto.periodEnd ? new Date(dto.periodEnd) : null,
          notes: mergedNotes,
          status: 'REQUESTED',
        },
      });
    });

    if (this.db.auditLog?.create) {
      await this.db.auditLog
        .create({
          data: {
            actorId: ctx.userId,
            actorRole: ctx.role,
            action: 'FLEET_PAYOUT_REQUESTED',
            entityName: 'FleetPayoutRequest',
            entityId: created.id,
            payload: {
              fleetId: ctx.fleetId,
              referenceCode: created.referenceCode,
              amount: Number(created.amount),
              bankStatus: bank.status,
            },
          },
        })
        .catch(() => null);
    }

    return {
      id: created.id,
      referenceCode: created.referenceCode,
      amount: Number(created.amount),
      currency: created.currency,
      status: created.status as FleetPayoutStatus,
      notes: created.notes || undefined,
      periodStart: created.periodStart?.toISOString(),
      periodEnd: created.periodEnd?.toISOString(),
      createdAt: created.createdAt.toISOString(),
    };
  }

  async listShortfallClaims(fleetId: string): Promise<FleetShortfallRecordDto[]> {
    const records = await this.db.fleetShortfallRecord.findMany({
      where: { fleetId },
      orderBy: { periodEnd: 'desc' },
    });

    return records.map((r) => ({
      id: r.id,
      periodStart: r.periodStart.toISOString(),
      periodEnd: r.periodEnd.toISOString(),
      minimumTripsRequired: r.minimumTripsRequired,
      actualTripsOffered: r.actualTripsOffered,
      shortfallTrips: r.shortfallTrips,
      compensationAmount: r.compensationAmount != null ? Number(r.compensationAmount) : undefined,
      status: r.status,
      notes: r.notes || undefined,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
