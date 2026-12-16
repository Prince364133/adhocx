/**
 * Tenant-configured cutoff for Corporate ETS rescheduling and route-toggle requests.
 * Employee cancellations apply a separate 12-hour minimum.
 *
 * All shift wall-clock times (`HH:mm`) are interpreted in Asia/Kolkata (IST, UTC+05:30, no DST),
 * independent of the server's TZ. `scheduledDate` / `shiftDate` columns are Postgres `DATE`s that
 * Prisma materialises as UTC-midnight `Date`s, so the calendar day is read from the UTC ISO string.
 *
 * Example: 18:00 IST ride on 2026-11-03 -> cutoff 12:00 IST on 2026-11-03 (06:30Z).
 * Updates at 13:00 IST are inside the 6-hour window, so the 18:00 IST ride continues running.
 */

export const CORPORATE_TIMEZONE = 'Asia/Kolkata';
export const IST_OFFSET_MINUTES = 330;
/** Platform default; a tenant may override it in its CorporateTenantPolicy (cancelCutoffHours). */
export const RESCHEDULE_CUTOFF_HOURS = 6;
/** Employee cancellations require at least this much notice; stricter tenant policies still apply. */
export const EMPLOYEE_CANCEL_MINIMUM_CUTOFF_HOURS = 12;

/** Minimal read surface for the tenant policy (Prisma client or a transaction client). */
export interface TenantCutoffPolicyReader {
  corporateTenantPolicy?: {
    findFirst(args: any): Promise<{ cancelCutoffHours: number } | null>;
  };
}

/**
 * Tenant-configured modification cutoff (hours before pickup): the cancelCutoffHours of the
 * latest CorporateTenantPolicy version with effectiveFrom <= at, else RESCHEDULE_CUTOFF_HOURS (6).
 * Employee cancellations should use resolveEmployeeCancelCutoffHours for the 12-hour minimum.
 */
export async function resolveCancelCutoffHours(
  db: TenantCutoffPolicyReader | null | undefined,
  tenantId: string | null | undefined,
  at: Date = new Date(),
): Promise<number> {
  const delegate = db?.corporateTenantPolicy;
  if (!tenantId || typeof delegate?.findFirst !== 'function') return RESCHEDULE_CUTOFF_HOURS;
  try {
    const policy = await delegate.findFirst({
      where: { tenantId, effectiveFrom: { lte: at } },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
      select: { cancelCutoffHours: true },
    });
    const hours = Number(policy?.cancelCutoffHours);
    return Number.isFinite(hours) && hours >= 0 ? hours : RESCHEDULE_CUTOFF_HOURS;
  } catch (_) {
    return RESCHEDULE_CUTOFF_HOURS;
  }
}

export async function resolveEmployeeCancelCutoffHours(
  db: TenantCutoffPolicyReader | null | undefined,
  tenantId: string | null | undefined,
  at: Date = new Date(),
): Promise<number> {
  return Math.max(
    EMPLOYEE_CANCEL_MINIMUM_CUTOFF_HOURS,
    await resolveCancelCutoffHours(db, tenantId, at),
  );
}

export type PickupTimeSource = 'STOP_PLANNED_ETA' | 'ROUTE_DEPARTURE' | 'SHIFT_TIME';

export interface CutoffOverride {
  /** Corporate / platform admin who authorised the late modification. */
  actorUserId: string;
  reason: string;
}

export interface CutoffEvaluation {
  allowed: boolean;
  overridden: boolean;
  pickupAt: Date;
  cutoffAt: Date;
  pickupSource: PickupTimeSource;
  minutesUntilCutoff: number;
  hoursUntilPickup: number;
  /** Cutoff that was applied (tenant policy or the 6 h default). */
  cutoffHours: number;
}

/** Calendar day (YYYY-MM-DD) of a Postgres DATE column value or a YYYY-MM-DD string. */
export function toDateOnly(date: Date | string): string {
  if (typeof date === 'string') return date.slice(0, 10);
  return date.toISOString().slice(0, 10);
}

/** Converts an IST wall-clock (date + HH:mm) into an absolute UTC instant. */
export function istWallClockToUtc(date: Date | string, hhmm: string): Date {
  const [y, m, d] = toDateOnly(date).split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  if ([y, m, d, hh, mm].some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid IST wall-clock: ${String(date)} ${hhmm}`);
  }
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - IST_OFFSET_MINUTES * 60_000);
}

/** Formats an instant as an IST wall-clock string (for user-facing messages). */
export function formatIst(instant: Date): string {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MINUTES * 60_000);
  return `${shifted.toISOString().slice(0, 16).replace('T', ' ')} IST`;
}

/** Strict YYYY-MM-DD that is a real calendar day. */
export function isValidShiftDate(day: unknown): day is string {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

export function isValidShiftTime(hhmm: unknown): hhmm is string {
  return typeof hhmm === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm);
}

function parseHhmmMinutes(hhmm: string): number | null {
  if (!isValidShiftTime(hhmm)) return null;
  const [hh, mm] = hhmm.split(':').map(Number);
  return hh * 60 + mm;
}

/**
 * Checks whether an IST wall-clock `shiftTime` (`HH:mm`) falls inside a tenant's
 * night-shift window (`nightShiftStart` .. `nightShiftEnd`). Supports overnight windows
 * like `20:00` -> `06:00` as well as same-day windows like `01:00` -> `05:00`.
 */
export function isWithinNightShiftWindow(
  shiftTime: string,
  nightShiftStart = '20:00',
  nightShiftEnd = '06:00',
): boolean {
  const t = parseHhmmMinutes(shiftTime);
  if (t === null) return false;
  const start = parseHhmmMinutes(nightShiftStart) ?? 20 * 60;
  const end = parseHhmmMinutes(nightShiftEnd) ?? 6 * 60;
  if (start === end) return false;
  return start > end ? t >= start || t < end : t >= start && t < end;
}

/**
 * Loads the latest effective CorporateTenantPolicy row for `tenantId` at `at` (or null).
 * Shared across routing, execution, replanning, and safety so policy lookup logic is never duplicated.
 */
export async function resolveTenantRoutingPolicyRow(
  db: any,
  tenantId: string | null | undefined,
  at: Date = new Date(),
): Promise<Record<string, any> | null> {
  const delegate = db?.corporateTenantPolicy;
  if (!tenantId || typeof delegate?.findFirst !== 'function') return null;
  try {
    return (
      (await delegate.findFirst({
        where: { tenantId, effectiveFrom: { lte: at } },
        orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
      })) ?? null
    );
  } catch {
    return null;
  }
}

/**
 * The cutoff is anchored on the employee's actual pickup:
 *  - LOGIN with a live planned stop  -> that stop's planned ETA (home pickup time)
 *  - LOGOUT with a live planned stop -> the route's office departure time
 *  - not yet routed                  -> the shift wall-clock time in IST
 */
export function resolvePickupTime(request: {
  scheduledDate: Date | string;
  shiftTime: string;
  direction?: string | null;
  routeStop?: {
    status?: string | null;
    plannedEta?: Date | string | null;
    route?: { status?: string | null; targetPickup1Time?: Date | string | null } | null;
  } | null;
}): { pickupAt: Date; source: PickupTimeSource } {
  const stop = request.routeStop;
  const liveStop = stop && stop.status !== 'CANCELLED' && stop.route?.status !== 'CANCELLED';
  if (liveStop) {
    if (request.direction === 'LOGOUT' && stop.route?.targetPickup1Time) {
      return { pickupAt: new Date(stop.route.targetPickup1Time), source: 'ROUTE_DEPARTURE' };
    }
    if (request.direction !== 'LOGOUT' && stop.plannedEta) {
      return { pickupAt: new Date(stop.plannedEta), source: 'STOP_PLANNED_ETA' };
    }
  }
  return { pickupAt: istWallClockToUtc(request.scheduledDate, request.shiftTime), source: 'SHIFT_TIME' };
}

/** Allowed iff now <= pickupAt - cutoffHours (inclusive, default 6 h), or an explicit admin override is supplied. */
export function evaluateCutoff(
  pickupAt: Date,
  pickupSource: PickupTimeSource,
  now: Date,
  override?: CutoffOverride | null,
  cutoffHours: number = RESCHEDULE_CUTOFF_HOURS,
): CutoffEvaluation {
  const cutoffAt = new Date(pickupAt.getTime() - cutoffHours * 3600_000);
  const withinWindow = now.getTime() <= cutoffAt.getTime();
  const overridden = !withinWindow && !!override;
  return {
    allowed: withinWindow || overridden,
    overridden,
    pickupAt,
    cutoffAt,
    pickupSource,
    minutesUntilCutoff: Math.floor((cutoffAt.getTime() - now.getTime()) / 60_000),
    hoursUntilPickup: (pickupAt.getTime() - now.getTime()) / 3600_000,
    cutoffHours,
  };
}
