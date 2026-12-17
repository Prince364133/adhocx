import type { TripsAnalyticsReport } from '../../lib/api/corporate';
import type {
  CustomBookingListItem,
  Dashboard,
  RouteListItem,
  ShiftTemplate,
} from '../../lib/api/types';

export const MAX_RANGE_DAYS = 93;

export interface DateRange {
  from: string;
  to: string;
}

export interface DailyTripPoint {
  date: string;
  label: string;
  trips: number;
  scheduled: number;
  completed: number;
  isToday: boolean;
}

export interface LiveCommuteSegment {
  key: 'awaiting_pickup' | 'on_the_way' | 'reached_destination' | 'no_show' | 'cancelled';
  label: string;
  count: number;
  pct: number;
  color: string;
}

export interface LiveCommuteSummary {
  totalScheduled: number;
  updatedAtIso: string;
  segments: LiveCommuteSegment[];
}

export interface TripStatusSegment {
  key: 'completed' | 'active' | 'cancelled' | 'scheduled';
  label: string;
  count: number;
  pct: number;
  color: string;
}

export interface TripStatusBreakdown {
  total: number;
  segments: TripStatusSegment[];
}

export interface ShiftDistributionItem {
  id: string;
  name: string;
  timeRange: string;
  count: number;
  pct: number;
}

export interface ShiftDistributionSummary {
  totalAssigned: number;
  items: ShiftDistributionItem[];
}

export interface VehicleDistributionItem {
  key: string;
  label: string;
  count: number;
  pct: number;
}

export interface VehicleDistributionSummary {
  totalBookings: number;
  items: VehicleDistributionItem[];
}

export interface DirectionBreakdownSegment {
  label: string;
  count: number;
  pct: number;
  color: string;
}

export interface DirectionBreakdownSummary {
  total: number;
  segments: DirectionBreakdownSegment[];
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getTodayInIndia(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export function createInitialRange(now: Date = new Date()): DateRange {
  const today = getTodayInIndia(now);
  const end = new Date(`${today}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() - 6);
  return { from: end.toISOString().slice(0, 10), to: today };
}

export function shiftDateIso(dayIso: string, deltaDays: number): string {
  const d = new Date(`${dayIso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function getDateRangeLength({ from, to }: DateRange): number | null {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (
    !from ||
    !to ||
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start.toISOString().slice(0, 10) !== from ||
    end.toISOString().slice(0, 10) !== to
  ) {
    return null;
  }
  return Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
}

function parseYmd(dateStr: string): { year: number; monthIdx: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  return { year, monthIdx, day };
}

/** e.g. "8 Dec – 14 Dec 2026" or "14 Dec 2026" */
export function formatRangeDisplay({ from, to }: DateRange): string {
  const f = parseYmd(from);
  const t = parseYmd(to);
  if (!f || !t) return `${from} – ${to}`;
  const fromMonth = MONTHS_SHORT[f.monthIdx];
  const toMonth = MONTHS_SHORT[t.monthIdx];
  if (from === to) {
    return `${f.day} ${fromMonth} ${f.year}`;
  }
  if (f.year === t.year) {
    return `${f.day} ${fromMonth} – ${t.day} ${toMonth} ${t.year}`;
  }
  return `${f.day} ${fromMonth} ${f.year} – ${t.day} ${toMonth} ${t.year}`;
}

/** e.g. "8–14 Dec 2026", "28 Nov–4 Dec 2026", or "14 Dec 2026" */
export function formatRangeCompact({ from, to }: DateRange): string {
  const f = parseYmd(from);
  const t = parseYmd(to);
  if (!f || !t) return `${from} – ${to}`;
  const fromMonth = MONTHS_SHORT[f.monthIdx];
  const toMonth = MONTHS_SHORT[t.monthIdx];
  if (from === to) {
    return `${f.day} ${fromMonth} ${f.year}`;
  }
  if (f.year === t.year && f.monthIdx === t.monthIdx) {
    return `${f.day}–${t.day} ${toMonth} ${t.year}`;
  }
  if (f.year === t.year) {
    return `${f.day} ${fromMonth}–${t.day} ${toMonth} ${t.year}`;
  }
  return `${f.day} ${fromMonth} ${f.year}–${t.day} ${toMonth} ${t.year}`;
}

/** e.g. "Tue, 8 Dec" */
export function formatDayAxisLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(d);
  const parsed = parseYmd(dateStr);
  if (!parsed) return dateStr;
  return `${weekday}, ${parsed.day} ${MONTHS_SHORT[parsed.monthIdx]}`;
}

/** "06:00" -> "6:00 AM", "14:00" -> "2:00 PM" */
export function formatShiftTime12h(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm ?? '').trim());
  if (!match) return hhmm || '—';
  const hour24 = Number(match[1]);
  const minute = match[2];
  if (hour24 < 0 || hour24 > 23) return hhmm;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute} ${period}`;
}

/** Format an ISO timestamp as IST 12-hour time e.g. "10:42 AM" */
export function formatIstTime12h(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/** Relative time string e.g. "10 min ago", "2 hr ago" */
export function formatRelativeAge(iso?: string | null, nowMs: number = Date.now()): string {
  if (!iso) return 'just now';
  const createdMs = new Date(iso).getTime();
  if (!Number.isFinite(createdMs)) return 'just now';
  const diffMinutes = Math.max(0, Math.floor((nowMs - createdMs) / 60_000));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export function formatPctOneDecimal(count: number, total: number): string {
  if (total <= 0 || !Number.isFinite(count)) return '0.0%';
  return `${((count / total) * 100).toFixed(1)}%`;
}

export function computePctValue(count: number, total: number): number {
  if (total <= 0 || !Number.isFinite(count)) return 0;
  return (count / total) * 100;
}

/**
 * Employee journeys today (not vehicle trips), reconciled across today's route stops
 * and today's transport requests.
 */
export function computeLiveCommuteStatus(
  todayRoutes: RouteListItem[],
  todayDashboard: Dashboard | null,
): LiveCommuteSummary {
  let awaitingPickupStops = 0;
  let onTheWay = 0;
  let reachedDestination = 0;
  let noShow = 0;
  let cancelledStops = 0;

  for (const route of todayRoutes) {
    const employeeStops = (route.stops ?? []).filter(
      (stop) => Boolean(stop.employee) || Boolean(stop.employeeName),
    );
    for (const stop of employeeStops) {
      if (route.status === 'CANCELLED' || stop.status === 'CANCELLED') {
        cancelledStops += 1;
      } else if (stop.status === 'NO_SHOW') {
        noShow += 1;
      } else if (stop.status === 'BOARDED' && route.status === 'COMPLETED') {
        reachedDestination += 1;
      } else if (stop.status === 'BOARDED') {
        onTheWay += 1;
      } else if (route.status === 'COMPLETED') {
        reachedDestination += 1;
      } else {
        awaitingPickupStops += 1;
      }
    }
  }

  const unroutedApproved = todayDashboard?.requests?.byStatus?.APPROVED ?? 0;
  const requestCancelled = todayDashboard?.requests?.cancelled ?? 0;

  const awaitingPickup = awaitingPickupStops + unroutedApproved;
  const cancelled = Math.max(cancelledStops, requestCancelled);
  const totalScheduled = awaitingPickup + onTheWay + reachedDestination + noShow + cancelled;

  return {
    totalScheduled,
    updatedAtIso: todayDashboard?.asOf ?? new Date().toISOString(),
    segments: [
      {
        key: 'awaiting_pickup',
        label: 'Awaiting pickup',
        count: awaitingPickup,
        pct: computePctValue(awaitingPickup, totalScheduled),
        color: '#94A3B8',
      },
      {
        key: 'on_the_way',
        label: 'On the way',
        count: onTheWay,
        pct: computePctValue(onTheWay, totalScheduled),
        color: '#5728B2',
      },
      {
        key: 'reached_destination',
        label: 'Reached destination',
        count: reachedDestination,
        pct: computePctValue(reachedDestination, totalScheduled),
        color: '#16A34A',
      },
      {
        key: 'no_show',
        label: 'No-show',
        count: noShow,
        pct: computePctValue(noShow, totalScheduled),
        color: '#D97706',
      },
      {
        key: 'cancelled',
        label: 'Cancelled',
        count: cancelled,
        pct: computePctValue(cancelled, totalScheduled),
        color: '#DC2626',
      },
    ],
  };
}

export function computeDailyTripActivity(
  rows: TripsAnalyticsReport['rows'],
  range: DateRange,
  today: string,
): DailyTripPoint[] {
  const countsByDate = new Map<string, { trips: number; scheduled: number; completed: number }>();
  for (const row of rows) {
    const key = String(row.shiftDate).slice(0, 10);
    const current = countsByDate.get(key) ?? { trips: 0, scheduled: 0, completed: 0 };
    current.trips += 1;
    if (row.status !== 'CANCELLED') {
      current.scheduled += 1;
    }
    if (row.status === 'COMPLETED') {
      current.completed += 1;
    }
    countsByDate.set(key, current);
  }

  const start = new Date(`${range.from}T00:00:00.000Z`);
  const end = new Date(`${range.to}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return [];
  }

  const points: DailyTripPoint[] = [];
  for (const day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    const entry = countsByDate.get(date);
    const trips = entry?.trips ?? 0;
    const scheduled = entry?.scheduled ?? 0;
    const completed = entry?.completed ?? 0;
    points.push({
      date,
      label: formatDayAxisLabel(date),
      trips,
      scheduled,
      completed,
      isToday: date === today,
    });
  }
  return points;
}

export function computeTripStatusBreakdown(dashboard: Dashboard | null): TripStatusBreakdown {
  const byStatus = dashboard?.trips?.byStatus ?? {};
  const total = dashboard?.trips?.total ?? 0;

  const completed = byStatus.COMPLETED ?? 0;
  const active = byStatus.IN_TRANSIT ?? 0;
  const cancelled = byStatus.CANCELLED ?? 0;
  const scheduled =
    (byStatus.PLANNED ?? 0) + (byStatus.DISPATCHING ?? 0) + (byStatus.ASSIGNED ?? 0);

  return {
    total,
    segments: [
      {
        key: 'completed',
        label: 'Completed',
        count: completed,
        pct: computePctValue(completed, total),
        color: '#16A34A',
      },
      {
        key: 'active',
        label: 'Active',
        count: active,
        pct: computePctValue(active, total),
        color: '#5728B2',
      },
      {
        key: 'cancelled',
        label: 'Cancelled',
        count: cancelled,
        pct: computePctValue(cancelled, total),
        color: '#DC2626',
      },
      {
        key: 'scheduled',
        label: 'Scheduled',
        count: scheduled,
        pct: computePctValue(scheduled, total),
        color: '#D97706',
      },
    ],
  };
}

export function computeShiftDistribution(shiftTemplates: ShiftTemplate[]): ShiftDistributionSummary {
  const activeShifts = [...shiftTemplates]
    .filter((shift) => shift.isActive !== false)
    .sort((a, b) => (a.loginTime || '').localeCompare(b.loginTime || '') || a.name.localeCompare(b.name));

  const totalAssigned = activeShifts.reduce(
    (sum, shift) => sum + (shift.employeeIds?.length ?? 0),
    0,
  );

  const items: ShiftDistributionItem[] = activeShifts.map((shift) => {
    const count = shift.employeeIds?.length ?? 0;
    return {
      id: shift.id,
      name: shift.name,
      timeRange: `${formatShiftTime12h(shift.loginTime)} – ${formatShiftTime12h(shift.logoutTime)}`,
      count,
      pct: computePctValue(count, totalAssigned),
    };
  });

  return { totalAssigned, items };
}

function normalizeVehicleCategory(raw?: string | null): { key: string; label: string } {
  const cleaned = String(raw ?? 'SEDAN')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (cleaned === 'SUV' || cleaned === 'MUV' || cleaned === 'SUV_MUV') {
    return { key: 'SUV', label: 'SUV' };
  }
  if (cleaned === 'SEDAN' || cleaned === 'PRIME_SEDAN') {
    return { key: 'SEDAN', label: 'Sedan' };
  }
  if (cleaned === 'HATCHBACK' || cleaned === 'MINI') {
    return { key: 'HATCHBACK', label: 'Hatchback' };
  }
  if (cleaned.includes('TEMPO') || cleaned.includes('TRAVELLER')) {
    return { key: 'TEMPO_TRAVELLER', label: 'Tempo Traveller' };
  }
  if (cleaned.includes('BUS') || cleaned.includes('SHUTTLE')) {
    return { key: 'SHUTTLE_BUS', label: 'Shuttle Bus' };
  }

  const label = cleaned
    .split('_')
    .filter(Boolean)
    .map((part) => part[0] + part.slice(1).toLowerCase())
    .join(' ');
  return { key: cleaned || 'OTHER', label: label || 'Other' };
}

function toIstDateString(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return getTodayInIndia(d);
}

export function computeVehicleBookingDistribution(
  reportRows: TripsAnalyticsReport['rows'],
  customBookings: CustomBookingListItem[],
  range: DateRange,
): VehicleDistributionSummary {
  const counts = new Map<string, { label: string; count: number }>();

  for (const row of reportRows) {
    const norm = normalizeVehicleCategory(row.vehicleCategory);
    const existing = counts.get(norm.key) ?? { label: norm.label, count: 0 };
    existing.count += 1;
    counts.set(norm.key, existing);
  }

  for (const booking of customBookings) {
    if (String(booking.status).toUpperCase() === 'CANCELLED') continue;
    const istDate = toIstDateString(booking.reportingTime || booking.createdAt);
    if (!istDate || istDate < range.from || istDate > range.to) continue;
    const norm = normalizeVehicleCategory(booking.vehicleType);
    const qty = Number.isFinite(booking.quantity) && booking.quantity > 0 ? booking.quantity : 1;
    const existing = counts.get(norm.key) ?? { label: norm.label, count: 0 };
    existing.count += qty;
    counts.set(norm.key, existing);
  }

  const totalBookings = Array.from(counts.values()).reduce((sum, entry) => sum + entry.count, 0);
  const items: VehicleDistributionItem[] = Array.from(counts.entries())
    .map(([key, entry]) => ({
      key,
      label: entry.label,
      count: entry.count,
      pct: computePctValue(entry.count, totalBookings),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return { totalBookings, items };
}

const DIRECTION_DISPLAY: Record<string, { label: string; color: string; order: number }> = {
  LOGIN: { label: 'Login', color: '#5728B2', order: 0 },
  LOGOUT: { label: 'Logout', color: '#8B5CF6', order: 1 },
};

/**
 * Computes Login vs Logout trip direction breakdown for the DonutChart.
 */
export function computeTripsByDirection(
  rows: TripsAnalyticsReport['rows'],
): DirectionBreakdownSummary {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = String(row.direction || 'OTHER').toUpperCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const total = rows.length;
  const segments: DirectionBreakdownSegment[] = Array.from(counts.entries())
    .sort(([a], [b]) => {
      const orderA = DIRECTION_DISPLAY[a]?.order ?? 99;
      const orderB = DIRECTION_DISPLAY[b]?.order ?? 99;
      return orderA - orderB || a.localeCompare(b);
    })
    .map(([direction, count], index) => {
      const meta = DIRECTION_DISPLAY[direction];
      return {
        label:
          meta?.label ??
          direction
            .toLowerCase()
            .split('_')
            .filter(Boolean)
            .map((part) => part[0].toUpperCase() + part.slice(1))
            .join(' '),
        count,
        pct: total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0,
        color: meta?.color ?? ['#5728B2', '#8B5CF6', '#38BDF8'][index % 3],
      };
    });

  return { total, segments };
}

export function formatShortEmployeeName(fullName?: string | null): string {
  const trimmed = (fullName ?? '').trim();
  if (!trimmed) return 'Employee';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}
