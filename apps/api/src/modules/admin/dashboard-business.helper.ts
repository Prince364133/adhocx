import { DatabaseService } from '../../database/database.service';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const ACTIVE_REQ_STATUSES = new Set([
  'POSTED',
  'DISPATCHING',
  'PARTIALLY_FULFILLED',
  'FULFILLED',
  'IN_PROGRESS',
]);
const FULFILLED_REQ_STATUSES = new Set([
  'FULFILLED',
  'IN_PROGRESS',
  'COMPLETED',
]);
const ONGOING_TRIP_STATUSES = new Set(['ASSIGNED', 'ARRIVED', 'IN_PROGRESS']);
const ONGOING_ROUTE_STATUSES = new Set(['ASSIGNED', 'IN_TRANSIT']);

export interface BusinessAlertItem {
  code:
    | 'DORMANT_CORPORATES'
    | 'DRIVER_SUPPLY_SHORTAGE'
    | 'CANCELLATION_SPIKE'
    | 'UNFULFILLED_REQUIREMENTS'
    | 'INACTIVE_FLEETS'
    | 'INACTIVE_VENDORS'
    | 'KYC_BACKLOG_SLA'
    | 'DECLINING_ACTIVITY'
    | 'PARTICIPATION_SHIFT';
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  description: string;
  count: number;
  thresholdLabel: string;
  href: string;
}

export interface BusinessDashboardResponse {
  generatedAt: string;
  timezone: 'Asia/Kolkata';
  range: string;
  startDate: string;
  endDate: string;
  thresholds: {
    idleCorporateDays: number;
    kycPendingHours: number;
    cancellationAlertPct: number;
    minSupplyRatio: number;
  };
  overview: {
    totalDrivers: number;
    activeDrivers: number;
    totalFleets: number;
    activeFleets: number;
    totalVendors: number;
    activeVendors: number;
    totalCorporateClients: number;
    activeCorporateClients: number;
    totalEmployees: number;
    dailyCabBookings: number;
    completedBookings: number;
    activeRequirements: number;
    requirementFulfilmentRatePct: number;
    bookingCompletionRatePct: number;
    pendingDriverFleetPayoutsInr: number;
    completedTripMarginInr: number;
  };
  marketplaceHealth: {
    drivers: {
      registered: number;
      verified: number;
      availableNow: number;
      busyNow: number;
      inactiveOrOffline: number;
      pendingKyc: number;
      zeroCompletedTrips: number;
    };
    fleets: {
      total: number;
      active: number;
      inactive: number;
      noActiveDrivers: number;
    };
    vendors: {
      total: number;
      active: number;
      inactive: number;
    };
    corporates: {
      total: number;
      active: number;
      inactive: number;
      noRecentBookings: number;
    };
  };
  demandSupply: {
    openDemandQty: number;
    availableDriversNow: number;
    supplyCoverageRatio: number;
    unfulfilledRequirementsCount: number;
    byVehicleCategory: Array<{
      category: string;
      demandQty: number;
      totalDrivers: number;
      availableDrivers: number;
      coverageRatio: number;
    }>;
    byLocation: Array<{
      corridor: string;
      demandCount: number;
      fulfilledCount: number;
      fulfilmentRatePct: number;
    }>;
    byShift: Array<{
      shift: string;
      windowLabel: string;
      demandCount: number;
      bookingCount: number;
    }>;
  };
  bookingPerformance: {
    totalBookings: number;
    completedBookings: number;
    ongoingBookings: number;
    cancelledBookings: number;
    noShowBookings: number;
    completionRatePct: number;
    cancellationRatePct: number;
    avgDailyBookings: number;
    requirementFulfilmentRatePct: number;
    trend: Array<{
      date: string;
      label: string;
      bookings: number;
      completed: number;
      cancelled: number;
      requirementsRaised: number;
      requirementsFulfilled: number;
    }>;
  };
  growthContribution: {
    momBookingGrowthPct: number;
    activeParticipantGrowthPct: number;
    registrationToActivationFunnel: {
      registeredDrivers: number;
      kycSubmitted: number;
      kycVerified: number;
      firstTripCompleted: number;
      verifiedPct: number;
      activationPct: number;
    };
    corporateWiseBookings: Array<{
      id: string;
      name: string;
      completedBookings: number;
      totalBookings: number;
      totalValueInr: number;
    }>;
    topFleets: Array<{
      id: string;
      name: string;
      completedTrips: number;
      activeDrivers: number;
    }>;
    topVendors: Array<{
      id: string;
      name: string;
      fulfilledRequirements: number;
      totalRequirements: number;
    }>;
    topDrivers: Array<{
      id: string;
      name: string;
      completedTrips: number;
      earningsInr: number;
    }>;
    decliningParticipants: Array<{
      entityType: 'CORPORATE' | 'VENDOR';
      id: string;
      name: string;
      previousCount: number;
      currentCount: number;
      dropPct: number;
    }>;
    noRecentActivityParticipants: Array<{
      entityType: 'CORPORATE' | 'VENDOR' | 'FLEET';
      id: string;
      name: string;
      detail: string;
    }>;
  };
  businessAlerts: BusinessAlertItem[];
}

function toIstDateKey(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toIstShortLabel(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[(m || 1) - 1] || ''}`;
}

function istStartOfDayUtc(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
}

function istEndOfDayUtc(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T23:59:59.999Z`).getTime() - IST_OFFSET_MS);
}

function normalizeCorridor(address?: string | null): string {
  const raw = (address || '').trim();
  if (!raw) return 'Unspecified Corridor';
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 1 && !/^\d{5,6}$/.test(p) && !/^india$/i.test(p));
  if (parts.length >= 2) return `${parts[0]}, ${parts[parts.length - 1]}`.slice(0, 48);
  return parts[0]?.slice(0, 48) || 'Unspecified Corridor';
}

function getIstHour(date: Date): number {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours();
}

function getShiftBucket(date: Date): { key: string; label: string } {
  const h = getIstHour(date);
  if (h >= 6 && h < 12) return { key: 'Morning', label: '06:00 – 12:00 IST' };
  if (h >= 12 && h < 17) return { key: 'Afternoon', label: '12:00 – 17:00 IST' };
  if (h >= 17 && h < 22) return { key: 'Evening', label: '17:00 – 22:00 IST' };
  return { key: 'Night', label: '22:00 – 06:00 IST' };
}

export async function buildBusinessDashboard(
  db: DatabaseService,
  options?: {
    range?: string;
    startDate?: string;
    endDate?: string;
    idleCorporateDays?: number;
    kycPendingHours?: number;
    cancellationAlertPct?: number;
    minSupplyRatio?: number;
  },
): Promise<BusinessDashboardResponse> {
  const range = (options?.range || '30D').toUpperCase();
  const thresholds = {
    idleCorporateDays: options?.idleCorporateDays ?? 14,
    kycPendingHours: options?.kycPendingHours ?? 48,
    cancellationAlertPct: options?.cancellationAlertPct ?? 15,
    minSupplyRatio: options?.minSupplyRatio ?? 1.2,
  };

  const now = new Date();
  const todayIstKey = toIstDateKey(now);
  let startKey: string;
  let endKey = todayIstKey;

  if (range === 'CUSTOM' && options?.startDate && options?.endDate) {
    startKey = options.startDate.slice(0, 10);
    endKey = options.endDate.slice(0, 10);
  } else if (range === '7D') {
    startKey = toIstDateKey(new Date(now.getTime() - 6 * 86_400_000));
  } else if (range === 'THIS_MONTH') {
    startKey = `${todayIstKey.slice(0, 7)}-01`;
  } else {
    startKey = toIstDateKey(new Date(now.getTime() - 29 * 86_400_000));
  }

  const periodStart = istStartOfDayUtc(startKey);
  const periodEnd = istEndOfDayUtc(endKey);
  const periodMs = Math.max(86_400_000, periodEnd.getTime() - periodStart.getTime());
  const prevStart = new Date(periodStart.getTime() - periodMs);
  const activeWindow14d = new Date(now.getTime() - 14 * 86_400_000);
  const idleCorporateCutoff = new Date(now.getTime() - thresholds.idleCorporateDays * 86_400_000);
  const kycSlaCutoff = new Date(now.getTime() - thresholds.kycPendingHours * 3_600_000);

  const client = db as any;

  const [
    drivers,
    fleets,
    vendors,
    corporates,
    employeeCount,
    requirements,
    trips,
    corporateRoutes,
    pendingSettlements,
    pendingFleetPayouts,
    pendingCorpPayouts,
    corpEarningsInPeriod,
    corpInvoiceLinesInPeriod,
  ] = await Promise.all([
    db.driver.findMany({
      select: {
        id: true,
        fullName: true,
        verificationStatus: true,
        availabilityStatus: true,
        totalTrips: true,
        lastLocationAt: true,
        vehicleType: true,
        fleetId: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    client.fleet?.findMany
      ? client.fleet.findMany({
          select: {
            id: true,
            name: true,
            status: true,
            drivers: {
              select: {
                id: true,
                verificationStatus: true,
                availabilityStatus: true,
                lastLocationAt: true,
                totalTrips: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    db.vendor.findMany({
      select: {
        id: true,
        organizationName: true,
        fullName: true,
        verificationStatus: true,
        createdAt: true,
        corporateTenantId: true,
      },
    }),
    db.corporateTenant.findMany({
      select: { id: true, name: true, status: true, createdAt: true },
    }),
    db.user.count({ where: { role: 'EMPLOYEE' } }),
    db.requirement.findMany({
      where: { createdAt: { gte: prevStart, lte: periodEnd } },
      select: {
        id: true,
        vendorId: true,
        corporateTenantId: true,
        vehicleType: true,
        quantity: true,
        assignedQuantity: true,
        status: true,
        pickupAddress: true,
        reportingTime: true,
        totalAmount: true,
        createdAt: true,
      },
    }),
    db.trip.findMany({
      where: { createdAt: { gte: prevStart, lte: periodEnd } },
      select: {
        id: true,
        driverId: true,
        vendorId: true,
        vehicleType: true,
        status: true,
        driverRate: true,
        tollCharges: true,
        parkingCharges: true,
        totalDriverEarnings: true,
        reportingTime: true,
        createdAt: true,
        completedAt: true,
        pricingSnapshot: {
          select: { grossSpreadPaise: true, vendorPricePaise: true, driverPayoutPaise: true },
        },
        requirement: {
          select: {
            corporateTenantId: true,
            totalAmount: true,
            quantity: true,
          },
        },
      },
    }),
    client.corporateRoute?.findMany
      ? client.corporateRoute.findMany({
          where: { createdAt: { gte: prevStart, lte: periodEnd } },
          select: {
            id: true,
            tenantId: true,
            driverId: true,
            vehicleCategory: true,
            status: true,
            shiftTime: true,
            createdAt: true,
            updatedAt: true,
          },
        }).catch((e: any) => (e?.code === 'P2021' || e?.code === 'P2022' ? [] : Promise.reject(e)))
      : Promise.resolve([]),
    db.settlement.findMany({
      where: { status: { in: ['PENDING', 'PROCESSING'] } },
      select: { amount: true },
    }),
    client.fleetPayoutRequest?.findMany
      ? client.fleetPayoutRequest.findMany({
          where: { status: { in: ['REQUESTED', 'UNDER_REVIEW', 'APPROVED'] } },
          select: { amount: true },
        }).catch((e: any) => (e?.code === 'P2021' || e?.code === 'P2022' ? [] : Promise.reject(e)))
      : Promise.resolve([]),
    client.corporatePayout?.findMany
      ? client.corporatePayout.findMany({
          where: { kind: 'PAYOUT', status: { in: ['PENDING', 'PROCESSING'] } },
          select: { netPaise: true },
        }).catch((e: any) => (e?.code === 'P2021' || e?.code === 'P2022' ? [] : Promise.reject(e)))
      : Promise.resolve([]),
    client.corporateDriverEarning?.findMany
      ? client.corporateDriverEarning.findMany({
          where: { createdAt: { gte: periodStart, lte: periodEnd }, voidedAt: null },
          select: { driverId: true, totalEarnedPaise: true, route: { select: { tenantId: true } } },
        }).catch((e: any) => (e?.code === 'P2021' || e?.code === 'P2022' ? [] : Promise.reject(e)))
      : Promise.resolve([]),
    client.corporateInvoiceLine?.findMany
      ? client.corporateInvoiceLine.findMany({
          where: { createdAt: { gte: periodStart, lte: periodEnd } },
          select: { amountPaise: true, invoice: { select: { tenantId: true } } },
        }).catch((e: any) => (e?.code === 'P2021' || e?.code === 'P2022' ? [] : Promise.reject(e)))
      : Promise.resolve([]),
  ]);

  // Split period vs previous period cleanly
  const reqsPeriod = requirements.filter((r) => r.createdAt >= periodStart);
  const reqsPrev = requirements.filter((r) => r.createdAt < periodStart);
  const tripsPeriod = trips.filter((t) => t.createdAt >= periodStart);
  const tripsPrev = trips.filter((t) => t.createdAt < periodStart);
  const routesPeriod = corporateRoutes.filter((r: any) => r.createdAt >= periodStart);
  const routesPrev = corporateRoutes.filter((r: any) => r.createdAt < periodStart);

  const recentTripDriverIds = new Set(
    tripsPeriod
      .filter((t) => t.completedAt && t.completedAt >= activeWindow14d)
      .map((t) => t.driverId),
  );
  const recentRouteDriverIds = new Set(
    routesPeriod
      .filter((r: any) => r.driverId && r.status === 'COMPLETED' && (r.updatedAt || r.createdAt) >= activeWindow14d)
      .map((r: any) => r.driverId),
  );

  // Driver classification
  let verifiedDrivers = 0;
  let activeDrivers = 0;
  let availableNow = 0;
  let busyNow = 0;
  let pendingKycDrivers = 0;
  let kycSlaBreachCount = 0;
  let zeroCompletedTripsDrivers = 0;
  let kycSubmittedCount = 0;

  for (const d of drivers) {
    if (d.verificationStatus !== 'PENDING') kycSubmittedCount++;
    if (d.verificationStatus === 'VERIFIED') verifiedDrivers++;
    if (d.verificationStatus === 'UNDER_REVIEW') {
      pendingKycDrivers++;
      if ((d.updatedAt || d.createdAt) <= kycSlaCutoff) kycSlaBreachCount++;
    }
    if ((d.totalTrips || 0) === 0) zeroCompletedTripsDrivers++;
    if (d.availabilityStatus === 'AVAILABLE') availableNow++;
    if (d.availabilityStatus === 'BUSY') busyNow++;

    const hasRecentPresence =
      (d.lastLocationAt && d.lastLocationAt >= activeWindow14d) ||
      recentTripDriverIds.has(d.id) ||
      recentRouteDriverIds.has(d.id);
    if (d.verificationStatus === 'VERIFIED' && hasRecentPresence) {
      activeDrivers++;
    }
  }

  // Fleets classification
  const driverFleetMap = new Map<string, string>();
  for (const d of drivers) {
    if (d.fleetId) driverFleetMap.set(d.id, d.fleetId);
  }
  const activeFleetIdsInPeriod = new Set<string>();
  for (const t of tripsPeriod) {
    const fId = driverFleetMap.get(t.driverId);
    if (fId) activeFleetIdsInPeriod.add(fId);
  }
  for (const r of routesPeriod as any[]) {
    if (r.driverId) {
      const fId = driverFleetMap.get(r.driverId);
      if (fId) activeFleetIdsInPeriod.add(fId);
    }
  }

  let activeFleetsCount = 0;
  let fleetsNoActiveDrivers = 0;
  const noRecentActivity: Array<{ entityType: 'CORPORATE' | 'VENDOR' | 'FLEET'; id: string; name: string; detail: string }> = [];
  for (const f of fleets as any[]) {
    const fleetDrivers: any[] = f.drivers || [];
    const hasVerifiedOnlineDriver = fleetDrivers.some(
      (fd) => fd.verificationStatus === 'VERIFIED' && (fd.availabilityStatus !== 'OFFLINE' || (fd.lastLocationAt && fd.lastLocationAt >= activeWindow14d)),
    );
    if (!hasVerifiedOnlineDriver) fleetsNoActiveDrivers++;
    const isFleetActive =
      f.status === 'ACTIVE' && (hasVerifiedOnlineDriver || activeFleetIdsInPeriod.has(f.id));
    if (isFleetActive) {
      activeFleetsCount++;
    } else if (f.status === 'ACTIVE') {
      noRecentActivity.push({
        entityType: 'FLEET',
        id: f.id,
        name: f.name,
        detail: 'No active drivers or trips in selected window',
      });
    }
  }

  // Vendors & Corporates classification
  const reqVendorIds = new Set(reqsPeriod.map((r) => r.vendorId));
  const tripVendorIds = new Set(tripsPeriod.map((t) => t.vendorId));
  let activeVendorsCount = 0;
  for (const v of vendors) {
    if (v.corporateTenantId) continue; // exclude auto-provisioned corporate proxy vendor rows from standalone vendor count
    const isAct = v.verificationStatus === 'VERIFIED' && (reqVendorIds.has(v.id) || tripVendorIds.has(v.id));
    if (isAct) activeVendorsCount++;
    else if (v.verificationStatus === 'VERIFIED') {
      noRecentActivity.push({
        entityType: 'VENDOR',
        id: v.id,
        name: v.organizationName || v.fullName,
        detail: 'Verified vendor with zero bookings in period',
      });
    }
  }
  const standaloneVendorsTotal = vendors.filter((v) => !v.corporateTenantId).length;

  const activeCorpIds = new Set<string>();
  const corpRecent14dIds = new Set<string>();
  for (const r of reqsPeriod) {
    if (r.corporateTenantId) {
      activeCorpIds.add(r.corporateTenantId);
      if (r.createdAt >= idleCorporateCutoff) corpRecent14dIds.add(r.corporateTenantId);
    }
  }
  for (const r of routesPeriod as any[]) {
    activeCorpIds.add(r.tenantId);
    if (r.createdAt >= idleCorporateCutoff) corpRecent14dIds.add(r.tenantId);
  }
  const activeCorporatesCount = corporates.filter(
    (c) => c.status === 'ACTIVE' && activeCorpIds.has(c.id),
  ).length;
  const dormantCorporates = corporates.filter(
    (c) => c.status === 'ACTIVE' && !corpRecent14dIds.has(c.id),
  );
  for (const c of dormantCorporates.slice(0, 12)) {
    noRecentActivity.push({
      entityType: 'CORPORATE',
      id: c.id,
      name: c.name,
      detail: `No bookings in last ${thresholds.idleCorporateDays} days`,
    });
  }

  // Bookings & Requirements metrics
  const allActiveRequirements = requirements.filter((r) => ACTIVE_REQ_STATUSES.has(r.status));
  const nonDraftPeriodReqs = reqsPeriod.filter((r) => r.status !== 'DRAFT' && r.status !== 'CANCELLED');
  const fulfilledPeriodReqs = nonDraftPeriodReqs.filter((r) => FULFILLED_REQ_STATUSES.has(r.status));
  const unfulfilledPeriodReqs = nonDraftPeriodReqs.filter(
    (r) => r.status === 'NO_DRIVER_AVAILABLE' || (r.assignedQuantity < r.quantity && ACTIVE_REQ_STATUSES.has(r.status)),
  );
  const requirementFulfilmentRatePct =
    nonDraftPeriodReqs.length > 0
      ? Math.round((fulfilledPeriodReqs.length / nonDraftPeriodReqs.length) * 1000) / 10
      : 0;

  const completedTripsPeriod = tripsPeriod.filter((t) => t.status === 'COMPLETED');
  const cancelledTripsPeriod = tripsPeriod.filter((t) => t.status === 'CANCELLED');
  const noShowTripsPeriod = tripsPeriod.filter((t) => t.status === 'NO_SHOW');
  const ongoingTripsPeriod = tripsPeriod.filter((t) => ONGOING_TRIP_STATUSES.has(t.status));

  const completedRoutesPeriod = (routesPeriod as any[]).filter((r) => r.status === 'COMPLETED');
  const cancelledRoutesPeriod = (routesPeriod as any[]).filter((r) => r.status === 'CANCELLED');
  const ongoingRoutesPeriod = (routesPeriod as any[]).filter((r) => ONGOING_ROUTE_STATUSES.has(r.status));

  const totalBookingsPeriod = tripsPeriod.length + routesPeriod.length;
  const completedBookingsPeriod = completedTripsPeriod.length + completedRoutesPeriod.length;
  const ongoingBookingsPeriod = ongoingTripsPeriod.length + ongoingRoutesPeriod.length;
  const cancelledBookingsPeriod = cancelledTripsPeriod.length + cancelledRoutesPeriod.length;
  const noShowBookingsPeriod = noShowTripsPeriod.length;

  const bookingCompletionRatePct =
    totalBookingsPeriod > 0
      ? Math.round((completedBookingsPeriod / totalBookingsPeriod) * 1000) / 10
      : 0;
  const cancellationRatePct =
    totalBookingsPeriod > 0
      ? Math.round((cancelledBookingsPeriod / totalBookingsPeriod) * 1000) / 10
      : 0;

  const dailyCabBookings =
    tripsPeriod.filter((t) => toIstDateKey(t.createdAt) === todayIstKey).length +
    (routesPeriod as any[]).filter((r) => toIstDateKey(r.createdAt) === todayIstKey).length;

  const daysSpan = Math.max(1, Math.round(periodMs / 86_400_000));
  const avgDailyBookings = Math.round((totalBookingsPeriod / daysSpan) * 10) / 10;

  // Unified Payout Obligations (Doc 1 §10)
  const pendingDriverSettInr = pendingSettlements.reduce((s, r) => s + Number(r.amount || 0), 0);
  const pendingFleetInr = (pendingFleetPayouts as any[]).reduce((s, r) => s + Number(r.amount || 0), 0);
  const pendingCorpInr = (pendingCorpPayouts as any[]).reduce(
    (s, r) => s + Number(r.netPaise || 0) / 100,
    0,
  );
  const pendingDriverFleetPayoutsInr = Math.round(
    pendingDriverSettInr + pendingFleetInr + pendingCorpInr,
  );

  // Completed-Trip Reconciled Margin (Doc 1 §10)
  let onDemandMarginInr = 0;
  for (const t of completedTripsPeriod) {
    if (t.pricingSnapshot?.grossSpreadPaise != null) {
      onDemandMarginInr += Number(t.pricingSnapshot.grossSpreadPaise) / 100;
    } else if (t.requirement?.totalAmount != null) {
      const qty = Math.max(1, Number(t.requirement.quantity || 1));
      const perTripCustomerPrice = Number(t.requirement.totalAmount) / qty;
      const driverPay = Number(t.totalDriverEarnings || t.driverRate || 0);
      onDemandMarginInr += perTripCustomerPrice - driverPay;
    }
  }
  const corpBilledInr = (corpInvoiceLinesInPeriod as any[]).reduce(
    (s, l) => s + Number(l.amountPaise || 0) / 100,
    0,
  );
  const corpEarnedInr = (corpEarningsInPeriod as any[]).reduce(
    (s, e) => s + Number(e.totalEarnedPaise || 0) / 100,
    0,
  );
  const completedTripMarginInr = Math.round(onDemandMarginInr + (corpBilledInr - corpEarnedInr));

  // Section 3: Demand vs Supply breakdowns
  const openDemandQty = allActiveRequirements.reduce(
    (s, r) => s + Math.max(0, r.quantity - r.assignedQuantity),
    0,
  );
  const supplyCoverageRatio =
    openDemandQty > 0 ? Math.round((availableNow / openDemandQty) * 100) / 100 : availableNow;

  const categoryDemandMap = new Map<string, number>();
  for (const r of reqsPeriod) {
    const cat = (r.vehicleType || 'OTHER').toUpperCase();
    categoryDemandMap.set(cat, (categoryDemandMap.get(cat) || 0) + r.quantity);
  }
  for (const r of routesPeriod as any[]) {
    const cat = (r.vehicleCategory || 'OTHER').toUpperCase();
    categoryDemandMap.set(cat, (categoryDemandMap.get(cat) || 0) + 1);
  }
  const categoryDriverMap = new Map<string, { total: number; available: number }>();
  for (const d of drivers) {
    const cat = (d.vehicleType || 'UNASSIGNED').toUpperCase();
    const cur = categoryDriverMap.get(cat) || { total: 0, available: 0 };
    cur.total++;
    if (d.availabilityStatus === 'AVAILABLE') cur.available++;
    categoryDriverMap.set(cat, cur);
  }
  const allCategories = new Set([...categoryDemandMap.keys(), ...categoryDriverMap.keys()]);
  const byVehicleCategory = Array.from(allCategories)
    .map((category) => {
      const demandQty = categoryDemandMap.get(category) || 0;
      const drv = categoryDriverMap.get(category) || { total: 0, available: 0 };
      return {
        category,
        demandQty,
        totalDrivers: drv.total,
        availableDrivers: drv.available,
        coverageRatio:
          demandQty > 0 ? Math.round((drv.available / demandQty) * 100) / 100 : drv.available,
      };
    })
    .sort((a, b) => b.demandQty - a.demandQty || b.totalDrivers - a.totalDrivers);

  const corridorMap = new Map<string, { demandCount: number; fulfilledCount: number }>();
  for (const r of reqsPeriod) {
    const corridor = normalizeCorridor(r.pickupAddress);
    const cur = corridorMap.get(corridor) || { demandCount: 0, fulfilledCount: 0 };
    cur.demandCount++;
    if (FULFILLED_REQ_STATUSES.has(r.status)) cur.fulfilledCount++;
    corridorMap.set(corridor, cur);
  }
  const byLocation = Array.from(corridorMap.entries())
    .map(([corridor, val]) => ({
      corridor,
      demandCount: val.demandCount,
      fulfilledCount: val.fulfilledCount,
      fulfilmentRatePct:
        val.demandCount > 0 ? Math.round((val.fulfilledCount / val.demandCount) * 100) : 0,
    }))
    .sort((a, b) => b.demandCount - a.demandCount)
    .slice(0, 10);

  const shiftStats = new Map<string, { windowLabel: string; demandCount: number; bookingCount: number }>([
    ['Morning', { windowLabel: '06:00 – 12:00 IST', demandCount: 0, bookingCount: 0 }],
    ['Afternoon', { windowLabel: '12:00 – 17:00 IST', demandCount: 0, bookingCount: 0 }],
    ['Evening', { windowLabel: '17:00 – 22:00 IST', demandCount: 0, bookingCount: 0 }],
    ['Night', { windowLabel: '22:00 – 06:00 IST', demandCount: 0, bookingCount: 0 }],
  ]);
  for (const r of reqsPeriod) {
    const b = getShiftBucket(r.reportingTime || r.createdAt);
    const cur = shiftStats.get(b.key)!;
    cur.demandCount += r.quantity;
  }
  for (const t of tripsPeriod) {
    const b = getShiftBucket(t.reportingTime || t.createdAt);
    const cur = shiftStats.get(b.key)!;
    cur.bookingCount += 1;
  }
  for (const r of routesPeriod as any[]) {
    const hour = Number(String(r.shiftTime || '09:00').split(':')[0]);
    const key =
      hour >= 6 && hour < 12
        ? 'Morning'
        : hour >= 12 && hour < 17
          ? 'Afternoon'
          : hour >= 17 && hour < 22
            ? 'Evening'
            : 'Night';
    const cur = shiftStats.get(key)!;
    cur.demandCount += 1;
    cur.bookingCount += 1;
  }
  const byShift = Array.from(shiftStats.entries()).map(([shift, val]) => ({
    shift,
    ...val,
  }));

  // Section 4: Daily Trend (Bookings + Requirements Growth)
  const dayBuckets = new Map<
    string,
    { bookings: number; completed: number; cancelled: number; requirementsRaised: number; requirementsFulfilled: number }
  >();
  for (
    let cursor = new Date(periodStart.getTime());
    cursor <= periodEnd;
    cursor = new Date(cursor.getTime() + 86_400_000)
  ) {
    const key = toIstDateKey(cursor);
    if (!dayBuckets.has(key)) {
      dayBuckets.set(key, {
        bookings: 0,
        completed: 0,
        cancelled: 0,
        requirementsRaised: 0,
        requirementsFulfilled: 0,
      });
    }
  }
  for (const r of reqsPeriod) {
    const key = toIstDateKey(r.createdAt);
    const b = dayBuckets.get(key);
    if (b) {
      b.requirementsRaised += 1;
      if (FULFILLED_REQ_STATUSES.has(r.status)) b.requirementsFulfilled += 1;
    }
  }
  for (const t of tripsPeriod) {
    const key = toIstDateKey(t.createdAt);
    const b = dayBuckets.get(key);
    if (b) {
      b.bookings += 1;
      if (t.status === 'COMPLETED') b.completed += 1;
      if (t.status === 'CANCELLED') b.cancelled += 1;
    }
  }
  for (const r of routesPeriod as any[]) {
    const key = toIstDateKey(r.createdAt);
    const b = dayBuckets.get(key);
    if (b) {
      b.bookings += 1;
      if (r.status === 'COMPLETED') b.completed += 1;
      if (r.status === 'CANCELLED') b.cancelled += 1;
    }
  }
  const trend = Array.from(dayBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, val]) => ({
      date,
      label: toIstShortLabel(date),
      ...val,
    }));

  // Section 5: Growth & Contributions
  const prevTotalBookings = tripsPrev.length + routesPrev.length;
  const momBookingGrowthPct =
    prevTotalBookings > 0
      ? Math.round(((totalBookingsPeriod - prevTotalBookings) / prevTotalBookings) * 1000) / 10
      : totalBookingsPeriod > 0
        ? 100
        : 0;

  const prevParticipants = new Set<string>([
    ...tripsPrev.map((t) => t.driverId),
    ...reqsPrev.map((r) => r.vendorId),
  ]);
  const curParticipants = new Set<string>([
    ...tripsPeriod.map((t) => t.driverId),
    ...reqsPeriod.map((r) => r.vendorId),
  ]);
  const activeParticipantGrowthPct =
    prevParticipants.size > 0
      ? Math.round(((curParticipants.size - prevParticipants.size) / prevParticipants.size) * 1000) / 10
      : curParticipants.size > 0
        ? 100
        : 0;

  const firstTripCompletedDrivers = drivers.filter((d) => (d.totalTrips || 0) >= 1).length;

  // Leaderboards
  const corpNameMap = new Map(corporates.map((c) => [c.id, c.name]));
  const corpStats = new Map<string, { completed: number; total: number; valueInr: number }>();
  for (const r of routesPeriod as any[]) {
    const cur = corpStats.get(r.tenantId) || { completed: 0, total: 0, valueInr: 0 };
    cur.total++;
    if (r.status === 'COMPLETED') cur.completed++;
    corpStats.set(r.tenantId, cur);
  }
  for (const t of tripsPeriod) {
    const tId = t.requirement?.corporateTenantId;
    if (!tId) continue;
    const cur = corpStats.get(tId) || { completed: 0, total: 0, valueInr: 0 };
    cur.total++;
    if (t.status === 'COMPLETED') {
      cur.completed++;
      cur.valueInr += Number(t.requirement?.totalAmount || t.totalDriverEarnings || 0);
    }
    corpStats.set(tId, cur);
  }
  for (const inv of corpInvoiceLinesInPeriod as any[]) {
    const tId = inv.invoice?.tenantId;
    if (!tId) continue;
    const cur = corpStats.get(tId) || { completed: 0, total: 0, valueInr: 0 };
    cur.valueInr += Number(inv.amountPaise || 0) / 100;
    corpStats.set(tId, cur);
  }
  const corporateWiseBookings = Array.from(corpStats.entries())
    .map(([id, s]) => ({
      id,
      name: corpNameMap.get(id) || 'Corporate Client',
      completedBookings: s.completed,
      totalBookings: s.total,
      totalValueInr: Math.round(s.valueInr),
    }))
    .sort((a, b) => b.completedBookings - a.completedBookings || b.totalBookings - a.totalBookings)
    .slice(0, 8);

  const fleetCompletedMap = new Map<string, number>();
  for (const t of completedTripsPeriod) {
    const fId = driverFleetMap.get(t.driverId);
    if (fId) fleetCompletedMap.set(fId, (fleetCompletedMap.get(fId) || 0) + 1);
  }
  for (const r of completedRoutesPeriod as any[]) {
    if (r.driverId) {
      const fId = driverFleetMap.get(r.driverId);
      if (fId) fleetCompletedMap.set(fId, (fleetCompletedMap.get(fId) || 0) + 1);
    }
  }
  const topFleets = (fleets as any[])
    .map((f) => ({
      id: f.id,
      name: f.name,
      completedTrips: fleetCompletedMap.get(f.id) || 0,
      activeDrivers: (f.drivers || []).filter((fd: any) => fd.verificationStatus === 'VERIFIED').length,
    }))
    .sort((a, b) => b.completedTrips - a.completedTrips || b.activeDrivers - a.activeDrivers)
    .slice(0, 6);

  const vendorStats = new Map<string, { fulfilled: number; total: number }>();
  for (const r of reqsPeriod) {
    const cur = vendorStats.get(r.vendorId) || { fulfilled: 0, total: 0 };
    cur.total++;
    if (FULFILLED_REQ_STATUSES.has(r.status)) cur.fulfilled++;
    vendorStats.set(r.vendorId, cur);
  }
  const topVendors = vendors
    .filter((v) => !v.corporateTenantId)
    .map((v) => {
      const s = vendorStats.get(v.id) || { fulfilled: 0, total: 0 };
      return {
        id: v.id,
        name: v.organizationName || v.fullName,
        fulfilledRequirements: s.fulfilled,
        totalRequirements: s.total,
      };
    })
    .sort((a, b) => b.fulfilledRequirements - a.fulfilledRequirements || b.totalRequirements - a.totalRequirements)
    .slice(0, 6);

  const driverPeriodStats = new Map<string, { trips: number; earningsInr: number }>();
  for (const t of completedTripsPeriod) {
    const cur = driverPeriodStats.get(t.driverId) || { trips: 0, earningsInr: 0 };
    cur.trips++;
    cur.earningsInr += Number(t.totalDriverEarnings || 0);
    driverPeriodStats.set(t.driverId, cur);
  }
  for (const e of corpEarningsInPeriod as any[]) {
    const cur = driverPeriodStats.get(e.driverId) || { trips: 0, earningsInr: 0 };
    cur.trips++;
    cur.earningsInr += Number(e.totalEarnedPaise || 0) / 100;
    driverPeriodStats.set(e.driverId, cur);
  }
  const driverNameMap = new Map(drivers.map((d) => [d.id, d.fullName]));
  const topDrivers = Array.from(driverPeriodStats.entries())
    .map(([id, s]) => ({
      id,
      name: driverNameMap.get(id) || 'Driver',
      completedTrips: s.trips,
      earningsInr: Math.round(s.earningsInr),
    }))
    .sort((a, b) => b.completedTrips - a.completedTrips || b.earningsInr - a.earningsInr)
    .slice(0, 6);

  // Declining participants (>30% period-over-period drop)
  const prevVendorCount = new Map<string, number>();
  const curVendorCount = new Map<string, number>();
  for (const r of reqsPrev) prevVendorCount.set(r.vendorId, (prevVendorCount.get(r.vendorId) || 0) + 1);
  for (const r of reqsPeriod) curVendorCount.set(r.vendorId, (curVendorCount.get(r.vendorId) || 0) + 1);
  const vendorNameMap = new Map(vendors.map((v) => [v.id, v.organizationName || v.fullName]));
  const decliningParticipants: Array<{
    entityType: 'CORPORATE' | 'VENDOR';
    id: string;
    name: string;
    previousCount: number;
    currentCount: number;
    dropPct: number;
  }> = [];
  for (const [vId, prev] of prevVendorCount.entries()) {
    if (prev < 2) continue;
    const cur = curVendorCount.get(vId) || 0;
    const dropPct = Math.round(((prev - cur) / prev) * 100);
    if (dropPct >= 30) {
      decliningParticipants.push({
        entityType: 'VENDOR',
        id: vId,
        name: vendorNameMap.get(vId) || 'Vendor',
        previousCount: prev,
        currentCount: cur,
        dropPct,
      });
    }
  }

  const prevCorpCount = new Map<string, number>();
  const curCorpCount = new Map<string, number>();
  for (const r of routesPrev as any[]) {
    if (r.tenantId) prevCorpCount.set(r.tenantId, (prevCorpCount.get(r.tenantId) || 0) + 1);
  }
  for (const r of routesPeriod as any[]) {
    if (r.tenantId) curCorpCount.set(r.tenantId, (curCorpCount.get(r.tenantId) || 0) + 1);
  }
  const declineCorpNameMap = new Map(corporates.map((c) => [c.id, c.name]));
  for (const [cId, prev] of prevCorpCount.entries()) {
    if (prev < 2) continue;
    const cur = curCorpCount.get(cId) || 0;
    const dropPct = Math.round(((prev - cur) / prev) * 100);
    if (dropPct >= 30) {
      decliningParticipants.push({
        entityType: 'CORPORATE',
        id: cId,
        name: declineCorpNameMap.get(cId) || 'Corporate Client',
        previousCount: prev,
        currentCount: cur,
        dropPct,
      });
    }
  }

  // Section 6: Actionable Business Alerts (9 alert classes)
  const businessAlerts: BusinessAlertItem[] = [];

  if (dormantCorporates.length > 0) {
    businessAlerts.push({
      code: 'DORMANT_CORPORATES',
      severity: dormantCorporates.length >= 3 ? 'CRITICAL' : 'WARNING',
      title: `${dormantCorporates.length} Corporate Client${dormantCorporates.length === 1 ? '' : 's'} with No Recent Bookings`,
      description: `Active corporate tenants with zero shift routes or custom requests in the past ${thresholds.idleCorporateDays} days.`,
      count: dormantCorporates.length,
      thresholdLabel: `>${thresholds.idleCorporateDays}d idle`,
      href: '/companies',
    });
  }

  if (openDemandQty > 0 && supplyCoverageRatio < thresholds.minSupplyRatio) {
    businessAlerts.push({
      code: 'DRIVER_SUPPLY_SHORTAGE',
      severity: supplyCoverageRatio < 0.8 ? 'CRITICAL' : 'WARNING',
      title: `Driver Supply Coverage Low (${supplyCoverageRatio.toFixed(2)}x)`,
      description: `${availableNow} drivers currently online/available against ${openDemandQty} open requested cabs.`,
      count: openDemandQty,
      thresholdLabel: `<${thresholds.minSupplyRatio}x ratio`,
      href: '/drivers',
    });
  }

  if (totalBookingsPeriod >= 5 && cancellationRatePct > thresholds.cancellationAlertPct) {
    businessAlerts.push({
      code: 'CANCELLATION_SPIKE',
      severity: cancellationRatePct >= 25 ? 'CRITICAL' : 'WARNING',
      title: `Booking Cancellation Rate at ${cancellationRatePct}%`,
      description: `${cancelledBookingsPeriod} cancelled bookings across ${totalBookingsPeriod} total period trips.`,
      count: cancelledBookingsPeriod,
      thresholdLabel: `>${thresholds.cancellationAlertPct}% threshold`,
      href: '/trips',
    });
  }

  if (unfulfilledPeriodReqs.length > 0) {
    businessAlerts.push({
      code: 'UNFULFILLED_REQUIREMENTS',
      severity: unfulfilledPeriodReqs.length >= 5 ? 'CRITICAL' : 'WARNING',
      title: `${unfulfilledPeriodReqs.length} Unfulfilled or Supply-Exhausted Requirements`,
      description: 'Vendor/corporate booking requests with open capacity awaiting driver assignment.',
      count: unfulfilledPeriodReqs.length,
      thresholdLabel: 'Open / No Supply',
      href: '/requirements',
    });
  }

  if (fleetsNoActiveDrivers > 0) {
    businessAlerts.push({
      code: 'INACTIVE_FLEETS',
      severity: 'WARNING',
      title: `${fleetsNoActiveDrivers} Fleet Partner${fleetsNoActiveDrivers === 1 ? '' : 's'} Without Active Drivers`,
      description: 'Fleets with zero verified online or recently active drivers.',
      count: fleetsNoActiveDrivers,
      thresholdLabel: '0 active drivers',
      href: '/fleets',
    });
  }

  const inactiveVendorsCount = Math.max(0, standaloneVendorsTotal - activeVendorsCount);
  if (inactiveVendorsCount > 0) {
    businessAlerts.push({
      code: 'INACTIVE_VENDORS',
      severity: 'INFO',
      title: `${inactiveVendorsCount} Inactive Vendor Account${inactiveVendorsCount === 1 ? '' : 's'}`,
      description: 'Registered or verified vendors with zero booking requests in the current window.',
      count: inactiveVendorsCount,
      thresholdLabel: '0 period requests',
      href: '/vendors',
    });
  }

  if (kycSlaBreachCount > 0 || pendingKycDrivers > 0) {
    businessAlerts.push({
      code: 'KYC_BACKLOG_SLA',
      severity: kycSlaBreachCount > 0 ? 'CRITICAL' : 'INFO',
      title: `${pendingKycDrivers} Driver KYC Verification${pendingKycDrivers === 1 ? '' : 's'} Pending (${kycSlaBreachCount} >${thresholds.kycPendingHours}h SLA)`,
      description: 'Drivers awaiting compliance review before they can enter active supply.',
      count: pendingKycDrivers,
      thresholdLabel: `>${thresholds.kycPendingHours}h SLA`,
      href: '/verifications',
    });
  }

  if (decliningParticipants.length > 0) {
    businessAlerts.push({
      code: 'DECLINING_ACTIVITY',
      severity: 'WARNING',
      title: `${decliningParticipants.length} Account${decliningParticipants.length === 1 ? '' : 's'} Showing >30% Booking Drop`,
      description: 'Accounts with steep period-over-period drop in cab request volume.',
      count: decliningParticipants.length,
      thresholdLabel: '>=30% drop',
      href: '/business-insights',
    });
  }

  if (activeParticipantGrowthPct < -15 && prevParticipants.size > 0) {
    businessAlerts.push({
      code: 'PARTICIPATION_SHIFT',
      severity: 'WARNING',
      title: `Marketplace Participation Down ${Math.abs(activeParticipantGrowthPct)}%`,
      description: `Active unique drivers and vendors dropped from ${prevParticipants.size} to ${curParticipants.size}.`,
      count: Math.max(0, prevParticipants.size - curParticipants.size),
      thresholdLabel: '<-15% period shift',
      href: '/analytics',
    });
  }

  return {
    generatedAt: now.toISOString(),
    timezone: 'Asia/Kolkata',
    range,
    startDate: startKey,
    endDate: endKey,
    thresholds,
    overview: {
      totalDrivers: drivers.length,
      activeDrivers,
      totalFleets: fleets.length,
      activeFleets: activeFleetsCount,
      totalVendors: standaloneVendorsTotal,
      activeVendors: activeVendorsCount,
      totalCorporateClients: corporates.length,
      activeCorporateClients: activeCorporatesCount,
      totalEmployees: employeeCount,
      dailyCabBookings,
      completedBookings: completedBookingsPeriod,
      activeRequirements: allActiveRequirements.length,
      requirementFulfilmentRatePct,
      bookingCompletionRatePct,
      pendingDriverFleetPayoutsInr,
      completedTripMarginInr,
    },
    marketplaceHealth: {
      drivers: {
        registered: drivers.length,
        verified: verifiedDrivers,
        availableNow,
        busyNow,
        inactiveOrOffline: Math.max(0, verifiedDrivers - availableNow - busyNow),
        pendingKyc: pendingKycDrivers,
        zeroCompletedTrips: zeroCompletedTripsDrivers,
      },
      fleets: {
        total: fleets.length,
        active: activeFleetsCount,
        inactive: Math.max(0, fleets.length - activeFleetsCount),
        noActiveDrivers: fleetsNoActiveDrivers,
      },
      vendors: {
        total: standaloneVendorsTotal,
        active: activeVendorsCount,
        inactive: inactiveVendorsCount,
      },
      corporates: {
        total: corporates.length,
        active: activeCorporatesCount,
        inactive: Math.max(0, corporates.length - activeCorporatesCount),
        noRecentBookings: dormantCorporates.length,
      },
    },
    demandSupply: {
      openDemandQty,
      availableDriversNow: availableNow,
      supplyCoverageRatio,
      unfulfilledRequirementsCount: unfulfilledPeriodReqs.length,
      byVehicleCategory,
      byLocation,
      byShift,
    },
    bookingPerformance: {
      totalBookings: totalBookingsPeriod,
      completedBookings: completedBookingsPeriod,
      ongoingBookings: ongoingBookingsPeriod,
      cancelledBookings: cancelledBookingsPeriod,
      noShowBookings: noShowBookingsPeriod,
      completionRatePct: bookingCompletionRatePct,
      cancellationRatePct,
      avgDailyBookings,
      requirementFulfilmentRatePct,
      trend,
    },
    growthContribution: {
      momBookingGrowthPct,
      activeParticipantGrowthPct,
      registrationToActivationFunnel: {
        registeredDrivers: drivers.length,
        kycSubmitted: kycSubmittedCount,
        kycVerified: verifiedDrivers,
        firstTripCompleted: firstTripCompletedDrivers,
        verifiedPct: drivers.length > 0 ? Math.round((verifiedDrivers / drivers.length) * 100) : 0,
        activationPct:
          drivers.length > 0 ? Math.round((firstTripCompletedDrivers / drivers.length) * 100) : 0,
      },
      corporateWiseBookings,
      topFleets,
      topVendors,
      topDrivers,
      decliningParticipants: decliningParticipants.sort((a, b) => b.dropPct - a.dropPct).slice(0, 8),
      noRecentActivityParticipants: noRecentActivity.slice(0, 12),
    },
    businessAlerts,
  };
}
