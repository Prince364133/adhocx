import type { TripsAnalyticsReport } from '../../lib/api/corporate';
import type { AttendanceRow, Employee, ShiftTemplate } from '../../lib/api/types';
import { addDays, todayIst } from '../../lib/format';

export type RideHealthStatus = 'Good' | 'Fair' | 'Watch';
export type RideHealthTone = 'success' | 'warning' | 'danger';

export interface EmployeeDirectoryRecord {
  id: string;
  employeeId: string;
  fullName: string;
  email: string;
  phone: string;
  gender: Employee['gender'];
  costCenter: string;
  officeId: string;
  office: string;
  managerUserId: string | null;
  portalRole: string | null;
  corporateRole: string | null;
  corporateOfficeIds: string[];
  homeAddress: string;
  houseFlatNumber: string;
  buildingAndStreet: string;
  areaOrLocality: string;
  area: string;
  city: string;
  state: string;
  pinCode: string;
  status: 'Active' | 'Inactive';
}

export interface RideHealthResult {
  status: RideHealthStatus;
  tone: RideHealthTone;
  noShows: number;
}

export interface AreaGroupItem {
  area: string;
  count: number;
  pct: number;
}

export interface DailyTripVolumePoint {
  date: string;
  day: string;
  count: number;
  isPeak: boolean;
  isToday: boolean;
}

export interface ShiftCoverageSegment {
  id: string;
  name: string;
  count: number;
  pct: number;
  color: string;
}

export interface WorkforceSummary {
  total: number;
  active: number;
  inactive: number;
  male: number;
  female: number;
  other: number;
  withoutManager: number;
  repeatNoShows: number;
}

const SHIFT_COLORS = ['#5728B2', '#7C3AED', '#94A3B8', '#A78BFA', '#64748B', '#CBD5E1'];

/**
 * Shared ride-health rule:
 * 3 or more no-shows = Watch, 1 or 2 = Fair, 0 = Good.
 */
export function computeRideHealth(noShows: number): RideHealthResult {
  const safeNoShows = Number.isFinite(noShows) && noShows > 0 ? Math.trunc(noShows) : 0;
  if (safeNoShows >= 3) {
    return { status: 'Watch', tone: 'danger', noShows: safeNoShows };
  }
  if (safeNoShows >= 1) {
    return { status: 'Fair', tone: 'warning', noShows: safeNoShows };
  }
  return { status: 'Good', tone: 'success', noShows: 0 };
}

/**
 * Extracts a clean display area/locality from structured employee fields first,
 * falling back to parsing comma-separated address segments.
 */
export function extractEmployeeArea(input: {
  areaOrLocality?: string | null;
  homeAddress?: string | null;
  office?: string | null;
}): string {
  const explicit = (input.areaOrLocality ?? '').trim();
  if (explicit) return explicit;

  const rawAddress = (input.homeAddress ?? '').trim();
  if (rawAddress) {
    const parts = rawAddress
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);

    if (parts.length > 0) {
      const last = parts[parts.length - 1];
      const hasPin = /^\d{6}$/.test(last);
      const bodyParts = hasPin ? parts.slice(0, -1) : parts;

      if (bodyParts.length >= 5) {
        // house, street, area, city, state -> area
        return bodyParts[2];
      }
      if (bodyParts.length === 4) {
        // street, area, city, state OR house, street, area, city
        return bodyParts[1];
      }
      if (bodyParts.length === 3) {
        // area, city, state
        return bodyParts[0];
      }
      if (bodyParts.length === 2) {
        return bodyParts[0];
      }
      if (bodyParts.length === 1) {
        return bodyParts[0];
      }
    }
  }

  const officeName = (input.office ?? '').trim();
  if (officeName) return officeName;
  return 'Unspecified';
}

export function groupEmployeesByArea<
  T extends { areaOrLocality?: string | null; homeAddress?: string | null; office?: string | null },
>(employees: T[]): AreaGroupItem[] {
  const counts = new Map<string, { display: string; count: number }>();

  for (const emp of employees) {
    const area = extractEmployeeArea(emp);
    const key = area.toLowerCase();
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { display: area, count: 1 });
    }
  }

  const total = employees.length;
  return Array.from(counts.values())
    .map(({ display, count }) => ({
      area: display,
      count,
      pct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.area.localeCompare(b.area));
}

export function computeWorkforceSummary(
  employees: Array<{
    id: string;
    status: 'Active' | 'Inactive';
    gender: Employee['gender'];
    managerUserId: string | null;
  }>,
  attendanceByEmployeeId: Map<string, AttendanceRow>,
): WorkforceSummary {
  let active = 0;
  let inactive = 0;
  let male = 0;
  let female = 0;
  let other = 0;
  let withoutManager = 0;
  let repeatNoShows = 0;

  for (const emp of employees) {
    if (emp.status === 'Active') active += 1;
    else inactive += 1;

    const genderUpper = String(emp.gender ?? '').toUpperCase();
    if (genderUpper === 'MALE') male += 1;
    else if (genderUpper === 'FEMALE') female += 1;
    else other += 1;

    if (!emp.managerUserId) withoutManager += 1;

    const att = attendanceByEmployeeId.get(emp.id);
    if (att && att.noShows >= 3) repeatNoShows += 1;
  }

  return {
    total: employees.length,
    active,
    inactive,
    male,
    female,
    other,
    withoutManager,
    repeatNoShows,
  };
}

export function computeShiftCoverage(
  shiftTemplates: ShiftTemplate[],
  totalEmployees: number,
): { totalAssigned: number; segments: ShiftCoverageSegment[] } {
  const activeShifts = [...shiftTemplates]
    .filter((shift) => shift.isActive !== false)
    .sort((a, b) => (a.loginTime || '').localeCompare(b.loginTime || '') || a.name.localeCompare(b.name));

  const totalAssigned = activeShifts.reduce(
    (sum, shift) => sum + (shift.employeeIds?.length ?? 0),
    0,
  );
  const denominator = totalAssigned > 0 ? totalAssigned : totalEmployees;

  const segments: ShiftCoverageSegment[] = activeShifts.map((shift, idx) => {
    const count = shift.employeeIds?.length ?? 0;
    return {
      id: shift.id,
      name: shift.name,
      count,
      pct: denominator > 0 ? Math.round((count / denominator) * 1000) / 10 : 0,
      color: SHIFT_COLORS[idx % SHIFT_COLORS.length],
    };
  });

  return { totalAssigned, segments };
}

export function computeLast7DaysTrips(
  rows: TripsAnalyticsReport['rows'],
  today: string = todayIst(),
): { points: DailyTripVolumePoint[]; total: number; maxCount: number } {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = String(row.shiftDate).slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const rawPoints = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, -(6 - index));
    const d = new Date(`${date}T12:00:00.000Z`);
    return {
      date,
      day: new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(d),
      count: counts.get(date) ?? 0,
      isToday: date === today,
    };
  });

  const maxCount = Math.max(0, ...rawPoints.map((p) => p.count));
  const total = rawPoints.reduce((sum, p) => sum + p.count, 0);

  return {
    points: rawPoints.map((p) => ({
      ...p,
      isPeak: maxCount > 0 && p.count === maxCount,
    })),
    total,
    maxCount,
  };
}
