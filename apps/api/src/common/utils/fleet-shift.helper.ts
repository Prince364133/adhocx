import { DriverAvailability } from '@adhocx/contracts';

export type FleetOnlineBlockReason =
  | 'FLEET_SUSPENDED'
  | 'NO_SHIFT_ASSIGNED'
  | 'OUTSIDE_SHIFT_WINDOW'
  | 'SHIFT_VEHICLE_UNVERIFIED';

export interface ShiftWindowVehicleSummary {
  id: string;
  registrationNumber: string;
  vehicleType: string;
  make?: string;
  model: string;
  color?: string;
  verificationStatus: string;
  seatCapacity?: number | null;
  insuranceExpiry?: Date | null;
}

export interface ResolvedFleetShiftSummary {
  id: string;
  title: string;
  shiftStart: Date;
  shiftEnd: Date;
  effectiveGoOnlineAt: Date;
  earlyCheckInMinutes: number;
  status: string;
  vehicleId?: string | null;
  vehicle: ShiftWindowVehicleSummary | null;
}

export interface FleetDriverShiftState {
  isFleetDriver: boolean;
  fleetId?: string;
  fleetName?: string;
  fleetCode?: string;
  fleetStatus?: string;
  serverNow: Date;
  canGoOnlineNow: boolean;
  onlineBlockReason?: FleetOnlineBlockReason;
  activeShift: ResolvedFleetShiftSummary | null;
  upcomingShifts: ResolvedFleetShiftSummary[];
}

function mapShiftRow(row: any): ResolvedFleetShiftSummary {
  const earlyMin = Number(row.earlyCheckInMinutes ?? 0);
  const start = row.shiftStart instanceof Date ? row.shiftStart : new Date(row.shiftStart);
  const end = row.shiftEnd instanceof Date ? row.shiftEnd : new Date(row.shiftEnd);
  return {
    id: row.id,
    title: row.title,
    shiftStart: start,
    shiftEnd: end,
    effectiveGoOnlineAt: new Date(start.getTime() - earlyMin * 60_000),
    earlyCheckInMinutes: earlyMin,
    status: String(row.status),
    vehicleId: row.vehicleId ?? null,
    vehicle: row.vehicle
      ? {
          id: row.vehicle.id,
          registrationNumber: row.vehicle.registrationNumber,
          vehicleType: row.vehicle.vehicleType,
          make: row.vehicle.make || undefined,
          model: row.vehicle.model,
          color: row.vehicle.color || undefined,
          verificationStatus: String(row.vehicle.verificationStatus),
          seatCapacity: row.vehicle.seatCapacity ?? null,
          insuranceExpiry: row.vehicle.insuranceExpiry ?? null,
        }
      : null,
  };
}

/**
 * Authoritative server-side evaluation of a fleet driver's current shift window
 * and operating vehicle. Independent drivers (fleetId == null) are unconstrained.
 */
export async function resolveFleetDriverShiftState(
  db: any,
  driver: {
    id: string;
    fleetId?: string | null;
    fleet?: { id: string; name?: string | null; code?: string | null; status?: string | null } | null;
  },
  now = new Date(),
): Promise<FleetDriverShiftState> {
  if (!driver?.fleetId) {
    return {
      isFleetDriver: false,
      serverNow: now,
      canGoOnlineNow: true,
      activeShift: null,
      upcomingShifts: [],
    };
  }

  let fleet = driver.fleet ?? null;
  if (!fleet && db.fleet?.findUnique) {
    try {
      fleet = await db.fleet.findUnique({
        where: { id: driver.fleetId },
        select: { id: true, name: true, code: true, status: true },
      });
    } catch {
      fleet = null;
    }
  }

  const fleetStatus = String(fleet?.status || 'ACTIVE');
  let rawShifts: any[] = [];
  if (db.fleetShift?.findMany) {
    try {
      rawShifts =
        (await db.fleetShift.findMany({
          where: {
            driverId: driver.id,
            fleetId: driver.fleetId,
            status: { in: ['SCHEDULED', 'ACTIVE'] },
            shiftEnd: { gt: now },
          },
          include: {
            vehicle: {
              select: {
                id: true,
                registrationNumber: true,
                vehicleType: true,
                make: true,
                model: true,
                color: true,
                verificationStatus: true,
                seatCapacity: true,
                insuranceExpiry: true,
              },
            },
          },
          orderBy: { shiftStart: 'asc' },
          take: 10,
        })) ?? [];
    } catch {
      rawShifts = [];
    }
  }

  const mapped = rawShifts.map(mapShiftRow);
  const nowMs = now.getTime();
  const activeShift =
    mapped.find(
      (s) => s.effectiveGoOnlineAt.getTime() <= nowMs && nowMs < s.shiftEnd.getTime(),
    ) || null;
  const upcomingShifts = mapped
    .filter((s) => s.id !== activeShift?.id && s.shiftEnd.getTime() > nowMs)
    .slice(0, 5);

  let canGoOnlineNow = false;
  let onlineBlockReason: FleetOnlineBlockReason | undefined;

  if (fleetStatus !== 'ACTIVE') {
    onlineBlockReason = 'FLEET_SUSPENDED';
  } else if (!activeShift) {
    onlineBlockReason = mapped.length > 0 ? 'OUTSIDE_SHIFT_WINDOW' : 'NO_SHIFT_ASSIGNED';
  } else if (!activeShift.vehicle || activeShift.vehicle.verificationStatus !== 'VERIFIED') {
    onlineBlockReason = 'SHIFT_VEHICLE_UNVERIFIED';
  } else {
    canGoOnlineNow = true;
  }

  return {
    isFleetDriver: true,
    fleetId: driver.fleetId,
    fleetName: fleet?.name || undefined,
    fleetCode: fleet?.code || undefined,
    fleetStatus,
    serverNow: now,
    canGoOnlineNow,
    onlineBlockReason,
    activeShift,
    upcomingShifts,
  };
}

/**
 * Determines whether a driver finishing/cancelling a trip should transition to
 * AVAILABLE or be automatically moved OFFLINE because their fleet shift ended mid-trip.
 */
export async function resolvePostTripAvailability(
  db: any,
  driver: { id: string; fleetId?: string | null },
  now = new Date(),
): Promise<DriverAvailability> {
  if (!driver?.fleetId) {
    return DriverAvailability.AVAILABLE;
  }
  const state = await resolveFleetDriverShiftState(db, driver, now);
  return state.canGoOnlineNow ? DriverAvailability.AVAILABLE : DriverAvailability.OFFLINE;
}
