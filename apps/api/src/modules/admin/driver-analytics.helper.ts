import { BadRequestException } from '@nestjs/common';
import type {
  DriverAnalyticsBucket,
  DriverAnalyticsResponse,
  DriverAvailabilityLogItem,
  DriverClientSummaryItem,
  DriverKpiSummary,
  DriverReviewItem,
  DriverTripPassengerItem,
  DriverUnifiedTripItem,
} from '@adhocx/contracts';
import type { DatabaseService } from '../../database/database.service';

export interface ParsedDateRange {
  isCustom: boolean;
  start: Date | null;
  end: Date | null;
  startIso: string | null;
  endIso: string | null;
}

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const IST_OFFSET = '+05:30';

export function parseDriverDateRange(
  startDate?: string,
  endDate?: string,
): ParsedDateRange {
  const rawStart = startDate?.trim() || '';
  const rawEnd = endDate?.trim() || '';

  if (!rawStart && !rawEnd) {
    return {
      isCustom: false,
      start: null,
      end: null,
      startIso: null,
      endIso: null,
    };
  }

  let start: Date | null = null;
  let end: Date | null = null;

  if (rawStart) {
    start = DATE_ONLY_REGEX.test(rawStart)
      ? new Date(`${rawStart}T00:00:00.000${IST_OFFSET}`)
      : new Date(rawStart);
    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException(`Invalid startDate: ${rawStart}`);
    }
  }

  if (rawEnd) {
    end = DATE_ONLY_REGEX.test(rawEnd)
      ? new Date(`${rawEnd}T23:59:59.999${IST_OFFSET}`)
      : new Date(rawEnd);
    if (Number.isNaN(end.getTime())) {
      throw new BadRequestException(`Invalid endDate: ${rawEnd}`);
    }
  }

  if (start && end && start.getTime() > end.getTime()) {
    throw new BadRequestException('startDate cannot be after endDate');
  }

  return {
    isCustom: true,
    start,
    end,
    startIso: start ? start.toISOString() : null,
    endIso: end ? end.toISOString() : null,
  };
}

function isWithinRange(dateInput: Date | string | null | undefined, range: ParsedDateRange): boolean {
  if (!range.isCustom) return true;
  if (!dateInput) return false;
  const ts = dateInput instanceof Date ? dateInput.getTime() : new Date(dateInput).getTime();
  if (Number.isNaN(ts)) return false;
  if (range.start && ts < range.start.getTime()) return false;
  if (range.end && ts > range.end.getTime()) return false;
  return true;
}

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function toIstDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatBucketLabel(dateKey: string, granularity: 'day' | 'month' | 'year'): string {
  if (granularity === 'year') return dateKey;
  if (granularity === 'month') {
    const [y, m] = dateKey.split('-').map(Number);
    const d = new Date(Date.UTC(y, (m || 1) - 1, 1));
    return new Intl.DateTimeFormat('en-IN', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  }
  const [y, m, day] = dateKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 1, day || 1));
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(d);
}

function computeActiveLogSeconds(
  log: { newStatus?: string | null; durationSec?: number | null; startedAt: Date | string; endedAt?: Date | string | null },
  nowMs: number,
  range: ParsedDateRange,
): number {
  const status = String(log.newStatus || '').toUpperCase();
  if (status !== 'AVAILABLE' && status !== 'BUSY') return 0;

  if (typeof log.durationSec === 'number' && Number.isFinite(log.durationSec) && log.durationSec >= 0) {
    return log.durationSec;
  }

  const startMs = new Date(log.startedAt).getTime();
  if (Number.isNaN(startMs)) return 0;

  let endMs = log.endedAt ? new Date(log.endedAt).getTime() : nowMs;
  if (Number.isNaN(endMs)) endMs = nowMs;
  if (range.end && endMs > range.end.getTime()) {
    endMs = range.end.getTime();
  }
  // Cap open-ended stale logs at 24 hours so abandoned sessions don't inflate active time
  const maxOpenMs = 24 * 3600 * 1000;
  const diffMs = Math.max(0, endMs - startMs);
  return Math.round((!log.endedAt && diffMs > maxOpenMs ? maxOpenMs : diffMs) / 1000);
}

function normalizeCorporateStatus(status?: string | null): string {
  const upper = String(status || '').toUpperCase();
  if (upper === 'COMPLETED') return 'COMPLETED';
  if (upper === 'CANCELLED') return 'CANCELLED';
  if (upper === 'IN_TRANSIT' || upper === 'IN_PROGRESS') return 'IN_PROGRESS';
  return upper || 'PENDING';
}

export async function buildDriverKpiAndClients(
  db: DatabaseService,
  driverId: string,
  range: ParsedDateRange,
): Promise<{
  kpiSummary: DriverKpiSummary;
  clientsSummary: DriverClientSummaryItem[];
}> {
  const client = db as any;
  const [trips, corporateRoutes, corporateEarnings, availabilityLogs] = await Promise.all([
    client.trip?.findMany
      ? client.trip
          .findMany({
            where: { driverId },
            select: {
              id: true,
              status: true,
              actualDistanceM: true,
              selectedRouteDistanceM: true,
              actualDurationSeconds: true,
              totalDriverEarnings: true,
              driverRate: true,
              startedAt: true,
              completedAt: true,
              createdAt: true,
              vendorId: true,
              vendor: { select: { id: true, organizationName: true, fullName: true, phone: true } },
              requirement: {
                select: {
                  vendor: { select: { id: true, organizationName: true, fullName: true, phone: true } },
                },
              },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateRoute?.findMany
      ? client.corporateRoute
          .findMany({
            where: { driverId },
            select: {
              id: true,
              status: true,
              shiftDate: true,
              actualDistanceMeters: true,
              estDistanceMeters: true,
              actualDurationSeconds: true,
              estDurationSeconds: true,
              startedAt: true,
              completedAt: true,
              createdAt: true,
              tenantId: true,
              tenant: { select: { id: true, name: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateDriverEarning?.findMany
      ? client.corporateDriverEarning
          .findMany({
            where: { driverId, voidedAt: null },
            select: { routeId: true, totalEarnedPaise: true, createdAt: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.driverAvailabilityLog?.findMany
      ? client.driverAvailabilityLog
          .findMany({
            where: { driverId },
            select: {
              id: true,
              newStatus: true,
              durationSec: true,
              startedAt: true,
              endedAt: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const earningByRouteId = new Map<string, number>();
  for (const row of corporateEarnings || []) {
    if (!row?.routeId) continue;
    const prev = earningByRouteId.get(row.routeId) || 0;
    earningByRouteId.set(row.routeId, prev + Number(row.totalEarnedPaise || 0) / 100);
  }

  let totalTrips = 0;
  let completedTrips = 0;
  let cancelledTrips = 0;
  let inProgressTrips = 0;
  let onDemandTrips = 0;
  let corporateRouteCount = 0;
  let totalDistanceMeters = 0;
  let totalEarnings = 0;
  let totalTripSeconds = 0;

  const activeDayKeys = new Set<string>();
  const clientMap = new Map<string, DriverClientSummaryItem>();

  const recordClient = (
    key: string,
    type: 'CORPORATE' | 'VENDOR',
    name: string,
    isCompleted: boolean,
    earnings: number,
    refDate: Date,
  ) => {
    const existing = clientMap.get(key) || {
      clientKey: key,
      type,
      name,
      tripsCount: 0,
      completedCount: 0,
      totalEarnings: 0,
      lastTripAt: null,
    };
    existing.tripsCount += 1;
    if (isCompleted) existing.completedCount += 1;
    existing.totalEarnings = roundTo(existing.totalEarnings + earnings, 2);
    const iso = refDate.toISOString();
    if (!existing.lastTripAt || iso > existing.lastTripAt) {
      existing.lastTripAt = iso;
    }
    clientMap.set(key, existing);
  };

  for (const t of trips || []) {
    const refDate = new Date(t.completedAt || t.startedAt || t.createdAt);
    if (!isWithinRange(refDate, range)) continue;

    totalTrips += 1;
    onDemandTrips += 1;
    activeDayKeys.add(toIstDateKey(refDate));

    const status = String(t.status || '').toUpperCase();
    const isCompleted = status === 'COMPLETED';
    if (isCompleted) completedTrips += 1;
    else if (status === 'CANCELLED' || status === 'NO_SHOW') cancelledTrips += 1;
    else if (status === 'IN_PROGRESS' || status === 'ARRIVED') inProgressTrips += 1;

    totalDistanceMeters += Number(t.actualDistanceM ?? t.selectedRouteDistanceM ?? 0);
    totalTripSeconds += Number(t.actualDurationSeconds ?? 0);

    const tripEarnings = isCompleted
      ? Number(t.totalDriverEarnings || t.driverRate || 0)
      : 0;
    totalEarnings += tripEarnings;

    const vendor = t.vendor || t.requirement?.vendor;
    if (vendor?.id) {
      recordClient(
        `VENDOR:${vendor.id}`,
        'VENDOR',
        vendor.organizationName || vendor.fullName || 'Vendor',
        isCompleted,
        tripEarnings,
        refDate,
      );
    }
  }

  for (const r of corporateRoutes || []) {
    const refDate = new Date(r.completedAt || r.startedAt || r.shiftDate || r.createdAt);
    if (!isWithinRange(refDate, range)) continue;

    totalTrips += 1;
    corporateRouteCount += 1;
    activeDayKeys.add(toIstDateKey(refDate));

    const status = normalizeCorporateStatus(r.status);
    const isCompleted = status === 'COMPLETED';
    if (isCompleted) completedTrips += 1;
    else if (status === 'CANCELLED') cancelledTrips += 1;
    else if (status === 'IN_PROGRESS') inProgressTrips += 1;

    totalDistanceMeters += Number(r.actualDistanceMeters ?? r.estDistanceMeters ?? 0);
    totalTripSeconds += Number(r.actualDurationSeconds ?? r.estDurationSeconds ?? 0);

    const routeEarnings = earningByRouteId.get(r.id) || 0;
    totalEarnings += routeEarnings;

    if (r.tenant?.id) {
      recordClient(
        `CORPORATE:${r.tenant.id}`,
        'CORPORATE',
        r.tenant.name || 'Corporate Client',
        isCompleted,
        routeEarnings,
        refDate,
      );
    }
  }

  const nowMs = Date.now();
  let totalActiveSeconds = 0;
  for (const log of availabilityLogs || []) {
    if (!isWithinRange(log.startedAt, range)) continue;
    const sec = computeActiveLogSeconds(log, nowMs, range);
    if (sec > 0) {
      totalActiveSeconds += sec;
      activeDayKeys.add(toIstDateKey(new Date(log.startedAt)));
    }
  }

  // If a custom date range is selected, use calendar days in range if >= 1, else active days
  let avgDenominator = activeDayKeys.size;
  if (range.isCustom && range.start && range.end) {
    const spanDays = Math.max(
      1,
      Math.ceil((range.end.getTime() - range.start.getTime()) / (24 * 3600 * 1000)),
    );
    avgDenominator = Math.max(activeDayKeys.size, spanDays);
  }

  const totalDistanceKm = roundTo(totalDistanceMeters / 1000, 1);
  const roundedEarnings = roundTo(totalEarnings, 2);
  const totalActiveHours = roundTo(totalActiveSeconds / 3600, 1);
  const totalTripHours = roundTo(totalTripSeconds / 3600, 1);

  const safeDiv = (num: number, decimals: number) =>
    avgDenominator > 0 ? roundTo(num / avgDenominator, decimals) : 0;

  return {
    kpiSummary: {
      range: {
        isCustom: range.isCustom,
        startDate: range.startIso,
        endDate: range.endIso,
      },
      totalTrips,
      completedTrips,
      cancelledTrips,
      inProgressTrips,
      onDemandTrips,
      corporateRoutes: corporateRouteCount,
      totalDistanceKm,
      totalEarnings: roundedEarnings,
      totalActiveHours,
      totalTripHours,
      activeDaysCount: activeDayKeys.size,
      dailyAvgTrips: safeDiv(totalTrips, 1),
      dailyAvgDistanceKm: safeDiv(totalDistanceKm, 1),
      dailyAvgEarnings: safeDiv(roundedEarnings, 0),
      dailyAvgActiveHours: safeDiv(totalActiveHours, 1),
    },
    clientsSummary: Array.from(clientMap.values()).sort((a, b) => b.tripsCount - a.tripsCount),
  };
}

export async function buildDriverAnalytics(
  db: DatabaseService,
  driverId: string,
  granularity: 'day' | 'month' | 'year',
  range: ParsedDateRange,
): Promise<DriverAnalyticsResponse> {
  const client = db as any;
  const [trips, corporateRoutes, corporateEarnings] = await Promise.all([
    client.trip?.findMany
      ? client.trip
          .findMany({
            where: { driverId },
            select: {
              id: true,
              status: true,
              actualDistanceM: true,
              selectedRouteDistanceM: true,
              actualDurationSeconds: true,
              totalDriverEarnings: true,
              driverRate: true,
              startedAt: true,
              completedAt: true,
              createdAt: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateRoute?.findMany
      ? client.corporateRoute
          .findMany({
            where: { driverId },
            select: {
              id: true,
              status: true,
              shiftDate: true,
              actualDistanceMeters: true,
              estDistanceMeters: true,
              actualDurationSeconds: true,
              estDurationSeconds: true,
              startedAt: true,
              completedAt: true,
              createdAt: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateDriverEarning?.findMany
      ? client.corporateDriverEarning
          .findMany({
            where: { driverId, voidedAt: null },
            select: { routeId: true, totalEarnedPaise: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const earningByRouteId = new Map<string, number>();
  for (const row of corporateEarnings || []) {
    if (!row?.routeId) continue;
    earningByRouteId.set(
      row.routeId,
      (earningByRouteId.get(row.routeId) || 0) + Number(row.totalEarnedPaise || 0) / 100,
    );
  }

  const bucketMap = new Map<string, DriverAnalyticsBucket>();

  const getKey = (d: Date): string => {
    const ymd = toIstDateKey(d);
    if (granularity === 'year') return ymd.slice(0, 4);
    if (granularity === 'month') return ymd.slice(0, 7);
    return ymd;
  };

  const addSample = (
    refDate: Date,
    isCompleted: boolean,
    distanceM: number,
    durationSec: number,
    earnings: number,
  ) => {
    const key = getKey(refDate);
    const bucket = bucketMap.get(key) || {
      dateKey: key,
      label: formatBucketLabel(key, granularity),
      tripsCount: 0,
      completedCount: 0,
      distanceKm: 0,
      durationMinutes: 0,
      earnings: 0,
    };
    bucket.tripsCount += 1;
    if (isCompleted) bucket.completedCount += 1;
    bucket.distanceKm = roundTo(bucket.distanceKm + distanceM / 1000, 1);
    bucket.durationMinutes = Math.round(bucket.durationMinutes + durationSec / 60);
    bucket.earnings = roundTo(bucket.earnings + earnings, 2);
    bucketMap.set(key, bucket);
  };

  for (const t of trips || []) {
    const refDate = new Date(t.completedAt || t.startedAt || t.createdAt);
    if (!isWithinRange(refDate, range)) continue;
    const isCompleted = String(t.status || '').toUpperCase() === 'COMPLETED';
    addSample(
      refDate,
      isCompleted,
      Number(t.actualDistanceM ?? t.selectedRouteDistanceM ?? 0),
      Number(t.actualDurationSeconds ?? 0),
      isCompleted ? Number(t.totalDriverEarnings || t.driverRate || 0) : 0,
    );
  }

  for (const r of corporateRoutes || []) {
    const refDate = new Date(r.completedAt || r.startedAt || r.shiftDate || r.createdAt);
    if (!isWithinRange(refDate, range)) continue;
    const isCompleted = normalizeCorporateStatus(r.status) === 'COMPLETED';
    addSample(
      refDate,
      isCompleted,
      Number(r.actualDistanceMeters ?? r.estDistanceMeters ?? 0),
      Number(r.actualDurationSeconds ?? r.estDurationSeconds ?? 0),
      earningByRouteId.get(r.id) || 0,
    );
  }

  const buckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
  );

  const totals = buckets.reduce(
    (acc, b) => ({
      tripsCount: acc.tripsCount + b.tripsCount,
      completedCount: acc.completedCount + b.completedCount,
      distanceKm: roundTo(acc.distanceKm + b.distanceKm, 1),
      durationMinutes: acc.durationMinutes + b.durationMinutes,
      earnings: roundTo(acc.earnings + b.earnings, 2),
    }),
    { tripsCount: 0, completedCount: 0, distanceKm: 0, durationMinutes: 0, earnings: 0 },
  );

  return {
    driverId,
    granularity,
    range: {
      isCustom: range.isCustom,
      startDate: range.startIso,
      endDate: range.endIso,
    },
    buckets,
    totals,
  };
}

export async function buildDriverAvailabilityLogs(
  db: DatabaseService,
  driverId: string,
  range: ParsedDateRange,
): Promise<{
  totalActiveHours: number;
  dailyAvgActiveHours: number;
  activeDaysCount: number;
  logs: DriverAvailabilityLogItem[];
}> {
  const client = db as any;
  const rows = client.driverAvailabilityLog?.findMany
    ? await client.driverAvailabilityLog
        .findMany({
          where: { driverId },
          orderBy: { startedAt: 'desc' },
          take: 200,
        })
        .catch(() => [])
    : [];

  const nowMs = Date.now();
  let totalActiveSec = 0;
  const activeDays = new Set<string>();

  const logs: DriverAvailabilityLogItem[] = [];
  for (const row of rows || []) {
    if (!isWithinRange(row.startedAt, range)) continue;
    const sec = computeActiveLogSeconds(row, nowMs, range);
    if (sec > 0) {
      totalActiveSec += sec;
      activeDays.add(toIstDateKey(new Date(row.startedAt)));
    }
    logs.push({
      id: row.id,
      previousStatus: row.previousStatus || null,
      newStatus: row.newStatus,
      durationSec: typeof row.durationSec === 'number' ? row.durationSec : sec,
      source: row.source || null,
      startedAt: new Date(row.startedAt).toISOString(),
      endedAt: row.endedAt ? new Date(row.endedAt).toISOString() : null,
    });
  }

  const totalActiveHours = roundTo(totalActiveSec / 3600, 1);
  const activeDaysCount = activeDays.size;
  const dailyAvgActiveHours =
    activeDaysCount > 0 ? roundTo(totalActiveHours / activeDaysCount, 1) : 0;

  return {
    totalActiveHours,
    dailyAvgActiveHours,
    activeDaysCount,
    logs,
  };
}

export async function buildDriverReviews(
  db: DatabaseService,
  driverId: string,
): Promise<{
  reviews: DriverReviewItem[];
  safetySummary: { feltSafeCount: number; totalFeedbacks: number };
}> {
  const client = db as any;
  const [tripReviews, corporateFeedbacks] = await Promise.all([
    client.review?.findMany
      ? client.review
          .findMany({
            where: { driverId },
            include: { reviewer: { select: { fullName: true } } },
            orderBy: { createdAt: 'desc' },
            take: 30,
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateTripFeedback?.findMany
      ? client.corporateTripFeedback
          .findMany({
            where: { driverId },
            include: { employee: { select: { fullName: true } } },
            orderBy: { createdAt: 'desc' },
            take: 30,
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const mappedReviews: DriverReviewItem[] = [
    ...(tripReviews || []).map((r: any) => ({
      id: r.id,
      source: 'ON_DEMAND' as const,
      rating: Number(r.rating || 0),
      comment: r.feedback || null,
      reviewerName: r.reviewer?.fullName || 'Passenger',
      tripOrRouteId: r.tripId,
      createdAt: new Date(r.createdAt).toISOString(),
    })),
    ...(corporateFeedbacks || []).map((f: any) => ({
      id: f.id,
      source: 'CORPORATE' as const,
      rating: Number(f.rating || 0),
      comment: f.comment || null,
      feltSafe: typeof f.feltSafe === 'boolean' ? f.feltSafe : null,
      tags: Array.isArray(f.tags) ? f.tags : [],
      reviewerName: f.employee?.fullName || 'Corporate Employee',
      tripOrRouteId: f.routeId,
      createdAt: new Date(f.createdAt).toISOString(),
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const feltSafeCount = (corporateFeedbacks || []).filter((f: any) => f.feltSafe === true).length;
  const totalFeedbacks = (corporateFeedbacks || []).filter((f: any) => typeof f.feltSafe === 'boolean').length;

  return {
    reviews: mappedReviews.slice(0, 30),
    safetySummary: { feltSafeCount, totalFeedbacks },
  };
}

export async function buildDriverUnifiedTrips(
  db: DatabaseService,
  driverId: string,
  params: {
    range: ParsedDateRange;
    status?: string;
    page?: number;
    limit?: number;
  },
): Promise<{
  items: DriverUnifiedTripItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const client = db as any;
  const [trips, corporateRoutes, corporateEarnings] = await Promise.all([
    client.trip?.findMany
      ? client.trip
          .findMany({
            where: { driverId },
            include: {
              vendor: {
                select: {
                  id: true,
                  organizationName: true,
                  fullName: true,
                  phone: true,
                  user: { select: { email: true } },
                },
              },
              requirement: {
                select: {
                  vendor: {
                    select: {
                      id: true,
                      organizationName: true,
                      fullName: true,
                      phone: true,
                      user: { select: { email: true } },
                    },
                  },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateRoute?.findMany
      ? client.corporateRoute
          .findMany({
            where: { driverId },
            include: {
              tenant: { select: { id: true, name: true } },
              office: { select: { id: true, name: true, addressText: true } },
              stops: {
                orderBy: { stopSequence: 'asc' },
                select: {
                  id: true,
                  stopSequence: true,
                  stopType: true,
                  addressText: true,
                  latitude: true,
                  longitude: true,
                  employeeName: true,
                  employeePhone: true,
                  status: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateDriverEarning?.findMany
      ? client.corporateDriverEarning
          .findMany({
            where: { driverId, voidedAt: null },
            select: { routeId: true, totalEarnedPaise: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const earningByRouteId = new Map<string, number>();
  for (const row of corporateEarnings || []) {
    if (!row?.routeId) continue;
    earningByRouteId.set(
      row.routeId,
      (earningByRouteId.get(row.routeId) || 0) + Number(row.totalEarnedPaise || 0) / 100,
    );
  }

  const items: DriverUnifiedTripItem[] = [];

  for (const t of trips || []) {
    const refDate = new Date(t.completedAt || t.startedAt || t.createdAt);
    if (!isWithinRange(refDate, params.range)) continue;
    const status = String(t.status || 'ASSIGNED').toUpperCase();
    if (params.status && params.status !== 'ALL' && status !== params.status.toUpperCase()) {
      continue;
    }

    const vendor = t.vendor || t.requirement?.vendor;
    const customPassengers: DriverTripPassengerItem[] = Array.isArray(t.customPassengerDetails)
      ? t.customPassengerDetails.map((p: any, idx: number) => ({
          name: p?.name || p?.fullName || `Passenger ${idx + 1}`,
          phone: p?.phone || null,
          stopAddress: p?.pickupAddress || p?.address || null,
          status: null,
        }))
      : [];

    items.push({
      id: t.id,
      sourceType: 'ON_DEMAND',
      tripCode: `TRP-${String(t.id).slice(0, 8).toUpperCase()}`,
      status,
      tripDate: refDate.toISOString(),
      startedAt: t.startedAt ? new Date(t.startedAt).toISOString() : null,
      completedAt: t.completedAt ? new Date(t.completedAt).toISOString() : null,
      pickupAddress: t.pickupAddress || 'Pickup Location',
      dropAddress: t.dropAddress || 'Drop-off Location',
      pickupLat: t.pickupLat !== null && t.pickupLat !== undefined ? Number(t.pickupLat) : null,
      pickupLng: t.pickupLng !== null && t.pickupLng !== undefined ? Number(t.pickupLng) : null,
      dropLat: t.dropLat !== null && t.dropLat !== undefined ? Number(t.dropLat) : null,
      dropLng: t.dropLng !== null && t.dropLng !== undefined ? Number(t.dropLng) : null,
      distanceKm: roundTo(Number(t.actualDistanceM ?? t.selectedRouteDistanceM ?? 0) / 1000, 1),
      durationMinutes: Math.round(Number(t.actualDurationSeconds ?? 0) / 60),
      earnings: status === 'COMPLETED' ? roundTo(Number(t.totalDriverEarnings || t.driverRate || 0), 2) : 0,
      customer: {
        type: vendor ? 'VENDOR' : 'PASSENGER',
        name: vendor?.organizationName || vendor?.fullName || 'Direct / Custom Booking',
        phone: vendor?.phone || null,
        email: vendor?.user?.email || null,
        passengerCount: Number(t.customGuestCount || customPassengers.length || 1),
        passengers: customPassengers,
      },
    });
  }

  for (const r of corporateRoutes || []) {
    const refDate = new Date(r.completedAt || r.startedAt || r.shiftDate || r.createdAt);
    if (!isWithinRange(refDate, params.range)) continue;
    const status = normalizeCorporateStatus(r.status);
    if (params.status && params.status !== 'ALL' && status !== params.status.toUpperCase()) {
      continue;
    }

    const stops = Array.isArray(r.stops) ? r.stops : [];
    const firstStop = stops[0];
    const lastStop = stops[stops.length - 1];
    const passengers: DriverTripPassengerItem[] = stops.map((s: any) => ({
      name: s.employeeName || 'Employee',
      phone: s.employeePhone || null,
      stopAddress: s.addressText || null,
      status: s.status || null,
      stopSequence: s.stopSequence,
    }));

    items.push({
      id: r.id,
      sourceType: 'CORPORATE',
      tripCode: `CRP-${String(r.id).slice(0, 8).toUpperCase()}`,
      status,
      tripDate: refDate.toISOString(),
      startedAt: r.startedAt ? new Date(r.startedAt).toISOString() : null,
      completedAt: r.completedAt ? new Date(r.completedAt).toISOString() : null,
      pickupAddress: firstStop?.addressText || r.office?.addressText || 'Route Origin',
      dropAddress:
        r.office?.name || lastStop?.addressText || 'Corporate Office',
      pickupLat: firstStop?.latitude !== null && firstStop?.latitude !== undefined ? Number(firstStop.latitude) : null,
      pickupLng: firstStop?.longitude !== null && firstStop?.longitude !== undefined ? Number(firstStop.longitude) : null,
      dropLat: lastStop?.latitude !== null && lastStop?.latitude !== undefined ? Number(lastStop.latitude) : null,
      dropLng: lastStop?.longitude !== null && lastStop?.longitude !== undefined ? Number(lastStop.longitude) : null,
      distanceKm: roundTo(Number(r.actualDistanceMeters ?? r.estDistanceMeters ?? 0) / 1000, 1),
      durationMinutes: Math.round(Number(r.actualDurationSeconds ?? r.estDurationSeconds ?? 0) / 60),
      earnings: roundTo(earningByRouteId.get(r.id) || 0, 2),
      customer: {
        type: 'CORPORATE',
        name: r.tenant?.name || 'Corporate Client',
        officeName: r.office?.name || null,
        passengerCount: Number(r.assignedPassengerCount || stops.length || 0),
        passengers,
      },
    });
  }

  items.sort((a, b) => new Date(b.tripDate).getTime() - new Date(a.tripDate).getTime());

  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(params.limit) || 25));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = items.slice((page - 1) * limit, page * limit);

  return {
    items: paged,
    total,
    page,
    limit,
    totalPages,
  };
}
