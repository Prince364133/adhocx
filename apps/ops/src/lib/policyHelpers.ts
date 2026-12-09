import type { CorporateTenantOption } from './api/opsTypes';

export type RoutingPreference = 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE' | 'TRAFFIC_AWARE_OPTIMAL';

export interface PlannerPolicyDefaults {
  vehicleCategory: string;
  cabCapacity: number | null;
  officeRadiusKm: number;
  maxTripKm: number;
  maxDetourRatio: number;
  maxRideMinutes: number;
  stopDwellMinutes: number;
  bufferMinutes: number;
  routingPreference: RoutingPreference;
  avoidTolls: boolean;
  avoidHighways: boolean;
  nightShiftStart: string;
  nightShiftEnd: string;
  policyVersion: number | null;
}

type TenantPolicyItem = NonNullable<CorporateTenantOption['policies']>[number];

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Number(num.toFixed(2))));
}

/**
 * Maps a tenant's active CorporateTenantPolicy into Ops Planner defaults.
 * Ensures all 13 Corporate Settings fields populate Ops without hardcoded overrides.
 */
export function resolvePlannerDefaultsFromPolicy(policy?: TenantPolicyItem | null): PlannerPolicyDefaults {
  const rawCategory = typeof policy?.defaultVehicleCategory === 'string'
    ? policy.defaultVehicleCategory.trim().toUpperCase()
    : '';
  const routingPref = policy?.routingPreference;
  const validRoutingPref: RoutingPreference =
    routingPref === 'TRAFFIC_UNAWARE' ||
    routingPref === 'TRAFFIC_AWARE' ||
    routingPref === 'TRAFFIC_AWARE_OPTIMAL'
      ? routingPref
      : 'TRAFFIC_UNAWARE';

  return {
    vehicleCategory: rawCategory || 'ALL',
    cabCapacity:
      typeof policy?.defaultCapacity === 'number' && Number.isFinite(policy.defaultCapacity) && policy.defaultCapacity >= 1
        ? clampInt(policy.defaultCapacity, 1, 50, 6)
        : null,
    officeRadiusKm: clampInt(policy?.officeRadiusKm, 1, 50, 50),
    maxTripKm: clampInt(policy?.maxRouteDistanceKm, 1, 50, 50),
    maxDetourRatio: clampFloat(policy?.maxDetourRatio, 1, 2.5, 1.45),
    maxRideMinutes: clampInt(policy?.maxRideMinutes, 15, 240, 120),
    stopDwellMinutes: clampInt(policy?.stopDwellMinutes, 1, 10, 10),
    // Roster planner safety buffer is capped at 30 min server-side.
    bufferMinutes: clampInt(policy?.officeArrivalBufferMinutes, 0, 30, 10),
    routingPreference: policy ? validRoutingPref : 'TRAFFIC_AWARE',
    avoidTolls: typeof policy?.avoidTolls === 'boolean' ? policy.avoidTolls : true,
    avoidHighways: typeof policy?.avoidHighways === 'boolean' ? policy.avoidHighways : false,
    nightShiftStart: typeof policy?.nightShiftStart === 'string' && policy.nightShiftStart ? policy.nightShiftStart : '20:00',
    nightShiftEnd: typeof policy?.nightShiftEnd === 'string' && policy.nightShiftEnd ? policy.nightShiftEnd : '06:00',
    policyVersion: typeof policy?.version === 'number' ? policy.version : null,
  };
}
