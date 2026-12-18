import { TripStatus, UserRole } from '@adhocx/contracts';
import { haversineKm } from '../dispatch/pickup-radius';

const envNum = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const TripGeofenceConfig = {
  /** Strict geofence radius (metres) around pickup/drop for proximity alerts, Arrival, Complete, and Vendor post-OTP Cancel. */
  get radiusMeters(): number {
    return Math.max(10, envNum(process.env.TRIP_GEOFENCE_RADIUS_M, 100));
  },
  /** Max age (seconds) for cached GPS fixes used for server-side geofence checks. */
  get maxLocationAgeSec(): number {
    return Math.max(15, envNum(process.env.TRIP_GEOFENCE_MAX_AGE_SEC, 90));
  },
  /** Maximum accepted horizontal accuracy for explicit or cached enforcement fixes (metres). */
  get maxLocationAccuracyM(): number {
    return Math.max(1, envNum(process.env.TRIP_GEOFENCE_MAX_ACCURACY_M, 100));
  },
  /** Poll interval (ms) for background TripGeofenceMonitorService job. */
  get pollIntervalMs(): number {
    return Math.max(1000, envNum(process.env.TRIP_GEOFENCE_POLL_MS, 10_000));
  },
  /** Fine deducted from vendor prepaid hold on post-OTP cancellation within 100m of pickup (INR). */
  get postOtpVendorCancelFineInr(): number {
    return Math.max(0, envNum(process.env.POST_OTP_VENDOR_CANCEL_FINE_INR, 100));
  },
  /** Portion of the post-OTP cancellation fine credited to the driver/fleet (INR). */
  get postOtpDriverCompensationInr(): number {
    return Math.max(0, envNum(process.env.POST_OTP_DRIVER_COMPENSATION_INR, 100));
  },
  /** Percentage of the cancellation fine shared with the driver/fleet; the remainder is platform profit. */
  cancellationDriverSharePercent: 50,
};

/**
 * Splits a cancellation fine between the driver/fleet and the platform.
 * `driverShareInr + platformShareInr === fineInr` (platform keeps the rounding remainder).
 */
export function computeCancellationChargeSplit(
  fineInr: number,
  driverSharePercent: number,
): { driverShareInr: number; platformShareInr: number } {
  const fine = Math.max(0, Number(fineInr.toFixed(2)));
  if (fine <= 0) return { driverShareInr: 0, platformShareInr: 0 };
  const pct = Math.min(100, Math.max(0, driverSharePercent));
  const driverShareInr = Math.min(fine, Math.round(fine * (pct / 100) * 100) / 100);
  return {
    driverShareInr,
    platformShareInr: Number((fine - driverShareInr).toFixed(2)),
  };
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return haversineKm(lat1, lng1, lat2, lng2) * 1000;
}

/** WGS-84 coordinate sanity check. Out-of-range values would produce NaN distances. */
export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export interface EffectiveTripCoordinates {
  pickupLat: number | null;
  pickupLng: number | null;
  dropLat: number | null;
  dropLng: number | null;
}

export function resolveEffectiveTripCoordinates(trip: any): EffectiveTripCoordinates {
  const toCoord = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    // Reject non-finite, zero, and out-of-range coordinates so corrupt data
    // can never yield a NaN distance that silently bypasses geofence checks.
    if (!Number.isFinite(n) || n === 0) return null;
    return n;
  };

  let pickupLat = toCoord(trip?.pickupLat) ?? toCoord(trip?.requirement?.pickupLat);
  let pickupLng = toCoord(trip?.pickupLng) ?? toCoord(trip?.requirement?.pickupLng);
  let dropLat = toCoord(trip?.dropLat) ?? toCoord(trip?.requirement?.dropLat);
  let dropLng = toCoord(trip?.dropLng) ?? toCoord(trip?.requirement?.dropLng);

  // Pair-level range validation: a coordinate pair outside WGS-84 bounds is
  // corrupt and must be treated as missing rather than producing NaN math.
  if (pickupLat === null || pickupLng === null || !isValidLatLng(pickupLat, pickupLng)) {
    pickupLat = null;
    pickupLng = null;
  }
  if (dropLat === null || dropLng === null || !isValidLatLng(dropLat, dropLng)) {
    dropLat = null;
    dropLng = null;
  }

  return { pickupLat, pickupLng, dropLat, dropLng };
}

export function resolvePerTripVendorChargeInr(trip: any): number {
  const tripSnapshot = trip?.pricingSnapshot;
  if (tripSnapshot?.vendorPricePaise && Number(tripSnapshot.vendorPricePaise) > 0) {
    return Number((Number(tripSnapshot.vendorPricePaise) / 100).toFixed(2));
  }
  const reqSnapshot = trip?.requirement?.pricingSnapshot;
  if (reqSnapshot?.vendorPricePaise && Number(reqSnapshot.vendorPricePaise) > 0) {
    return Number((Number(reqSnapshot.vendorPricePaise) / 100).toFixed(2));
  }
  const rate = Number(trip?.requirement?.ratePerVehicle ?? 0);
  if (Number.isFinite(rate) && rate > 0) {
    return Number(rate.toFixed(2));
  }
  const fallback = Number(trip?.driverRate ?? 0);
  return Number.isFinite(fallback) && fallback > 0 ? Number(fallback.toFixed(2)) : 0;
}

export interface TripStopGeofenceStatus {
  index: number;
  address: string;
  latitude: number;
  longitude: number;
  distanceMeters?: number;
  withinRadius: boolean;
  reachedAt?: string;
  isFinalDrop?: boolean;
}

export interface TripGeofenceComputation {
  pickupDistanceMeters?: number;
  dropDistanceMeters?: number;
  geofenceRadiusMeters: number;
  canMarkArrived: boolean;
  canCompleteTrip: boolean;
  canCancelPreOtp: boolean;
  canVendorCancelPostOtp: boolean;
  postOtpCancellationFineInr?: number;
  estimatedRefundInr?: number;
  stopStatuses?: TripStopGeofenceStatus[];
}

export function computeTripStopStatuses(
  trip: any,
  driverPos: { latitude: number; longitude: number } | null,
): TripStopGeofenceStatus[] {
  const radiusM = TripGeofenceConfig.radiusMeters;
  const rawStops = Array.isArray(trip?.customRouteStops) ? trip.customRouteStops : [];
  if (rawStops.length === 0) return [];

  const result: TripStopGeofenceStatus[] = [];
  for (let i = 0; i < rawStops.length; i++) {
    const s = rawStops[i];
    if (!s || typeof s !== 'object') continue;
    const lat = Number(s.latitude);
    const lng = Number(s.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isValidLatLng(lat, lng) || (lat === 0 && lng === 0)) {
      continue;
    }
    const distanceMeters = driverPos
      ? haversineMeters(driverPos.latitude, driverPos.longitude, lat, lng)
      : undefined;
    const reachedAt = typeof s.reachedAt === 'string' && s.reachedAt.trim().length > 0
      ? s.reachedAt.trim()
      : undefined;
    result.push({
      index: i,
      address: String(s.address || (i === rawStops.length - 1 ? trip?.dropAddress || 'Final Drop' : `Stop ${i + 1}`)),
      latitude: lat,
      longitude: lng,
      ...(distanceMeters !== undefined ? { distanceMeters } : {}),
      withinRadius: reachedAt !== undefined || (distanceMeters !== undefined && distanceMeters <= radiusM),
      ...(reachedAt ? { reachedAt } : {}),
      isFinalDrop: i === rawStops.length - 1,
    });
  }
  return result;
}

export function computeTripGeofenceStatus(
  trip: any,
  driverPos: { latitude: number; longitude: number } | null,
  role?: UserRole,
): TripGeofenceComputation {
  const radiusM = TripGeofenceConfig.radiusMeters;
  const coords = resolveEffectiveTripCoordinates(trip);
  const status = String(trip?.status ?? '').toUpperCase() as TripStatus;

  const pickupDistanceMeters =
    driverPos && coords.pickupLat !== null && coords.pickupLng !== null
      ? haversineMeters(driverPos.latitude, driverPos.longitude, coords.pickupLat, coords.pickupLng)
      : undefined;

  const dropDistanceMeters =
    driverPos && coords.dropLat !== null && coords.dropLng !== null
      ? haversineMeters(driverPos.latitude, driverPos.longitude, coords.dropLat, coords.dropLng)
      : undefined;

  const canMarkArrived =
    status === TripStatus.ASSIGNED &&
    pickupDistanceMeters !== undefined &&
    pickupDistanceMeters <= radiusM;

  const canCompleteTrip =
    status === TripStatus.IN_PROGRESS &&
    dropDistanceMeters !== undefined &&
    dropDistanceMeters <= radiusM;

  const canCancelPreOtp =
    (status === TripStatus.ASSIGNED || status === TripStatus.ARRIVED) &&
    (role === undefined || role === UserRole.DRIVER || role === UserRole.VENDOR || role === UserRole.ADMIN);

  const isVendorOrAdmin = role === UserRole.VENDOR || role === UserRole.ADMIN;
  const fineInr = TripGeofenceConfig.postOtpVendorCancelFineInr;
  const canVendorCancelPostOtp =
    isVendorOrAdmin &&
    status === TripStatus.IN_PROGRESS &&
    !trip?.postOtpLeftPickupRadiusAt &&
    pickupDistanceMeters !== undefined &&
    pickupDistanceMeters <= radiusM;

  let estimatedRefundInr: number | undefined;
  const isCorporatePostpaid = Boolean(trip?.requirement?.corporateTenantId);
  if (isVendorOrAdmin && !isCorporatePostpaid) {
    const vendorCharge = resolvePerTripVendorChargeInr(trip);
    if (status === TripStatus.ASSIGNED || status === TripStatus.ARRIVED) {
      estimatedRefundInr = vendorCharge > 0 ? vendorCharge : undefined;
    } else if (status === TripStatus.IN_PROGRESS && canVendorCancelPostOtp) {
      const clampedFine = Math.min(fineInr, vendorCharge);
      estimatedRefundInr = Math.max(0, Number((vendorCharge - clampedFine).toFixed(2)));
    }
  }

  const stopStatuses = computeTripStopStatuses(trip, driverPos);

  return {
    pickupDistanceMeters,
    dropDistanceMeters,
    geofenceRadiusMeters: radiusM,
    canMarkArrived,
    canCompleteTrip,
    canCancelPreOtp,
    canVendorCancelPostOtp,
    postOtpCancellationFineInr: isVendorOrAdmin ? fineInr : undefined,
    estimatedRefundInr,
    ...(stopStatuses.length > 0 ? { stopStatuses } : {}),
  };
}
