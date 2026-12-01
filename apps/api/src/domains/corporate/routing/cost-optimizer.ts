/**
 * AdhocX Corporate Minimum-Cost Cab Grouping and Tiered Slab Pricing Engine.
 *
 * Implements:
 * 1. Marginal multi-slab distance costing (e.g. 0-10km @ ₹14, 10-25km @ ₹12, >25km @ ₹10).
 * 2. Great-circle forward bearing and angular corridor distance calculation.
 * 3. Multi-partition fleet clustering (small-cab Clarke-Wright, corridor large-cab packing, hybrid savings).
 * 4. Multi-pass global fleet local search (2-small->1-large merge, corridor split/rebalance, 1-relocate, 1-swap, 2-opt*).
 * 5. Exact TSP permutation sequencing (N <= 7) and greedy NN + 2-opt (N > 7) for both LOGIN and LOGOUT.
 * 6. Individual Detour Factor (IDF) fairness and female night-shift edge safety constraints.
 */

import { haversineKm } from './google-routes-v2.adapter';

export interface DistanceSlab {
  upToKm: number;
  ratePerKm: number;
}

export interface CabTypeConfig {
  name: string;
  capacity: number;
  fleetCount: number;
  fixedCharge: number;
  perKmCharge: number;
  distanceSlabs: DistanceSlab[];
}

export interface PricingConfig {
  employeeRevenue: number;
  revenuePerKm: number;
  cabTypes: CabTypeConfig[];
}

// File planning has no live fleet inventory; enforce quotas only when explicitly configured.
const DEFAULT_PLANNING_FLEET_COUNT = Number.MAX_SAFE_INTEGER;
const MAX_PICKUP_DETOUR_KM = 6; // About 15 minutes at the fallback's 25 km/h.
const ROAD_CIRCUITY_FACTOR = 1.35;

export interface OptimizedRouteCost {
  cabType: string;
  distanceKm: number;
  driverPayout: number;
  revenue: number;
  margin: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface CorridorableEmployee {
  employeeName: string;
  coord: GeoPoint;
  officeDistanceKm: number;
  gender?: string;
  employeeId?: string;
  employeeCode?: string;
  [key: string]: any;
}

export interface SequencingSafetyOptions {
  isNightShift?: boolean;
  isLogout?: boolean;
  hasEscort?: boolean;
}

export interface OptimizeGroupsOptions {
  direction?: 'LOGIN' | 'LOGOUT';
  isNightShift?: boolean;
  hasEscort?: boolean;
  maxDetourRatio?: number;
}

export interface PassengerDetourDetail {
  index: number;
  employeeName: string;
  directDistanceKm: number;
  inCabDistanceKm: number;
  idf: number;
  excessDistanceKm: number;
}

/**
 * Standard AdhocX ETS Tiered Pricing Schedule.
 * Matches production JSON configuration.
 */
export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  employeeRevenue: 1800.0,
  revenuePerKm: 0.0,
  cabTypes: [{
    name: 'vehicle',
    capacity: 4,
    fleetCount: DEFAULT_PLANNING_FLEET_COUNT,
    fixedCharge: 350.0,
    perKmCharge: 14.0,
    distanceSlabs: [
      { upToKm: 10, ratePerKm: 14.0 },
      { upToKm: 25, ratePerKm: 12.0 },
      { upToKm: 1000, ratePerKm: 10.0 },
    ],
  }],
};

export function estimateRoadDistanceKm(first: GeoPoint, second: GeoPoint): number {
  return Number((haversineKm(first, second) * ROAD_CIRCUITY_FACTOR).toFixed(2));
}

/**
 * Calculates driver payout using tiered marginal distance slabs and fixed base fee.
 */
export function calculateDistanceCharge(distanceKm: number, cab: CabTypeConfig): number {
  if (!cab.distanceSlabs || cab.distanceSlabs.length === 0) {
    return Number((cab.fixedCharge + distanceKm * cab.perKmCharge).toFixed(2));
  }

  let remaining = Math.max(0, distanceKm);
  let previousLimit = 0;
  let variable = 0;

  for (const slab of cab.distanceSlabs) {
    const slabDistance = Math.min(remaining, Math.max(0, slab.upToKm - previousLimit));
    variable += slabDistance * slab.ratePerKm;
    remaining -= slabDistance;
    if (remaining <= 0.000001) {
      break;
    }
    previousLimit = slab.upToKm;
  }

  if (remaining > 0.000001) {
    variable += remaining * cab.perKmCharge;
  }

  return Number((cab.fixedCharge + variable).toFixed(2));
}

/**
 * Calculates the forward initial bearing in degrees [0, 360) from first point to second point.
 */
export function calculateBearing(first: GeoPoint, second: GeoPoint): number {
  const lat1 = (first.lat * Math.PI) / 180;
  const lat2 = (second.lat * Math.PI) / 180;
  const deltaLng = ((second.lng - first.lng) * Math.PI) / 180;

  const y = Math.sin(deltaLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng);

  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

/**
 * Calculates minimal angular distance between two bearings in degrees [0, 180].
 */
export function angularDistance(first: number, second: number): number {
  const diff = Math.abs(first - second) % 360;
  return Math.min(diff, 360 - diff);
}

/**
 * Evaluates angular spread penalty between a candidate passenger and current cab members relative to the office hub.
 */
export function corridorPenalty(
  employeeCoord: GeoPoint,
  officeCoord: GeoPoint,
  groupCoords: GeoPoint[],
): number {
  const employeeBearing = calculateBearing(officeCoord, employeeCoord);
  if (groupCoords.length === 0) {
    return 0;
  }
  const officeBearings = groupCoords.map((c) => calculateBearing(officeCoord, c));
  return Math.max(...officeBearings.map((b) => angularDistance(employeeBearing, b)));
}

/**
 * Checks night-shift female edge safety:
 * When a male is in the cab between 20:00 and 06:00, a female passenger must not be
 * the first pickup (LOGIN) or last drop (LOGOUT), unless a security escort is assigned.
 */
export function isSequenceSafetyCompliant<T extends { gender?: string }>(
  sequence: T[],
  options?: SequencingSafetyOptions,
): boolean {
  if (!options?.isNightShift || options?.hasEscort || sequence.length < 2) {
    return true;
  }

  const normalize = (p: T) => (p.gender || '').trim().toUpperCase();
  const hasMale = sequence.some((p) => normalize(p) === 'MALE' || normalize(p) === 'M');
  const hasFemale = sequence.some((p) => normalize(p) === 'FEMALE' || normalize(p) === 'F');

  if (!hasMale || !hasFemale) {
    return true;
  }

  const edgePassenger = options.isLogout ? sequence[sequence.length - 1] : sequence[0];
  const edgeGender = normalize(edgePassenger);
  return edgeGender !== 'FEMALE' && edgeGender !== 'F';
}

/**
 * Evaluates total road distance (km) for a sequence of stops in LOGIN (stops -> office)
 * or LOGOUT (office -> stops) direction.
 */
export function calculateSequenceDistance<T extends { coord: GeoPoint }>(
  sequence: T[],
  office: GeoPoint,
  direction: 'LOGIN' | 'LOGOUT' = 'LOGIN',
): number {
  if (sequence.length === 0) return 0;
  let totalKm = 0;

  if (direction === 'LOGOUT') {
    totalKm += estimateRoadDistanceKm(office, sequence[0].coord);
    for (let i = 0; i < sequence.length - 1; i++) {
      totalKm += estimateRoadDistanceKm(sequence[i].coord, sequence[i + 1].coord);
    }
    return Number(totalKm.toFixed(2));
  }

  for (let i = 0; i < sequence.length - 1; i++) {
    totalKm += estimateRoadDistanceKm(sequence[i].coord, sequence[i + 1].coord);
  }
  const last = sequence[sequence.length - 1];
  totalKm += estimateRoadDistanceKm(last.coord, office);
  return Number(totalKm.toFixed(2));
}

/**
 * Raw Haversine sequence distance (used for checking maxTripKm radius bounds).
 */
function calculateHaversineSequenceKm<T extends { coord: GeoPoint }>(
  sequence: T[],
  office: GeoPoint,
  direction: 'LOGIN' | 'LOGOUT' = 'LOGIN',
): number {
  if (sequence.length === 0) return 0;
  let totalKm = 0;
  if (direction === 'LOGOUT') {
    totalKm += haversineKm(office, sequence[0].coord);
    for (let i = 0; i < sequence.length - 1; i++) {
      totalKm += haversineKm(sequence[i].coord, sequence[i + 1].coord);
    }
    return totalKm;
  }
  for (let i = 0; i < sequence.length - 1; i++) {
    totalKm += haversineKm(sequence[i].coord, sequence[i + 1].coord);
  }
  return totalKm + haversineKm(sequence[sequence.length - 1].coord, office);
}

/**
 * Calculates individual in-cab journey distance and Individual Detour Factor (IDF)
 * for every passenger in either LOGIN (pickup -> office) or LOGOUT (office -> drop) order.
 */
export function calculatePassengerDetours<T extends CorridorableEmployee>(
  sequence: T[],
  office: GeoPoint,
  direction: 'LOGIN' | 'LOGOUT' = 'LOGIN',
): {
  details: PassengerDetourDetail[];
  averageIdf: number;
  maxIdf: number;
  worstPassengerName: string;
} {
  if (sequence.length === 0) {
    return { details: [], averageIdf: 1.0, maxIdf: 1.0, worstPassengerName: '' };
  }

  const legDistances: number[] = [];
  if (direction === 'LOGOUT') {
    legDistances.push(estimateRoadDistanceKm(office, sequence[0].coord));
    for (let i = 0; i < sequence.length - 1; i++) {
      legDistances.push(estimateRoadDistanceKm(sequence[i].coord, sequence[i + 1].coord));
    }
  } else {
    for (let i = 0; i < sequence.length - 1; i++) {
      legDistances.push(estimateRoadDistanceKm(sequence[i].coord, sequence[i + 1].coord));
    }
    const last = sequence[sequence.length - 1];
    legDistances.push(estimateRoadDistanceKm(last.coord, office));
  }

  const details: PassengerDetourDetail[] = sequence.map((p, i) => {
    let inCabKm = 0;
    if (direction === 'LOGOUT') {
      for (let k = 0; k <= i; k++) {
        inCabKm += legDistances[k];
      }
    } else {
      for (let k = i; k < legDistances.length; k++) {
        inCabKm += legDistances[k];
      }
    }
    inCabKm = Number(inCabKm.toFixed(2));
    const directKm = Math.max(0.5, estimateRoadDistanceKm(p.coord, office));
    const idf = Number((inCabKm / directKm).toFixed(2));
    const excessDistanceKm = Number(Math.max(0, inCabKm - directKm).toFixed(2));

    return {
      index: i,
      employeeName: p.employeeName,
      directDistanceKm: directKm,
      inCabDistanceKm: inCabKm,
      idf,
      excessDistanceKm,
    };
  });

  const sumIdf = details.reduce((sum, d) => sum + d.idf, 0);
  const averageIdf = Number((sumIdf / details.length).toFixed(2));
  let maxIdf = 1.0;
  let worstPassengerName = '';
  for (const d of details) {
    if (d.idf > maxIdf) {
      maxIdf = d.idf;
      worstPassengerName = d.employeeName;
    }
  }

  return {
    details,
    averageIdf,
    maxIdf,
    worstPassengerName,
  };
}

function permute<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr];
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const current = arr[i];
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    for (const p of permute(rest)) {
      result.push([current, ...p]);
    }
  }
  return result;
}

function computeSequenceMetrics<T extends CorridorableEmployee>(
  seq: T[],
  office: GeoPoint,
  direction: 'LOGIN' | 'LOGOUT',
): { routeKm: number; backtrackPenalty: number; cumulativeRideKm: number } {
  const routeKm = calculateSequenceDistance(seq, office, direction);
  let backtrackPenalty = 0;
  let cumulativeRideKm = 0;
  let legSum = direction === 'LOGOUT' && seq.length > 0 ? estimateRoadDistanceKm(office, seq[0].coord) : 0;

  if (direction === 'LOGOUT' && seq.length > 0) {
    cumulativeRideKm += legSum;
  }

  for (let i = 0; i < seq.length - 1; i++) {
    const d1 = haversineKm(seq[i].coord, office);
    const d2 = haversineKm(seq[i + 1].coord, office);
    if (direction === 'LOGOUT') {
      // LOGOUT moves outward from office: moving back closer to office is backtracking
      if (d2 < d1 - 0.8) {
        backtrackPenalty += (d1 - d2) * 2.5;
      }
      legSum += estimateRoadDistanceKm(seq[i].coord, seq[i + 1].coord);
      cumulativeRideKm += legSum;
    } else {
      // LOGIN moves inward toward office: moving farther away from office is backtracking
      if (d2 > d1 + 0.8) {
        backtrackPenalty += (d2 - d1) * 2.5;
      }
      legSum += estimateRoadDistanceKm(seq[i].coord, seq[i + 1].coord);
      cumulativeRideKm += legSum;
    }
  }

  return { routeKm, backtrackPenalty, cumulativeRideKm };
}

/**
 * Optimizes stop sequence for a single cab cluster.
 * - N <= 7: Exact TSP permutation minimizing distance, backtracking, and cumulative ride,
 *   while enforcing female night-shift edge safety.
 * - N > 7: Greedy Nearest-Neighbor + 2-Opt local search preserving safety.
 */
export function optimizeClusterSequence<T extends CorridorableEmployee>(
  passengers: T[],
  office: GeoPoint,
  options: {
    direction?: 'LOGIN' | 'LOGOUT';
    objective?: 'MIN_DISTANCE' | 'MIN_TIME' | 'BALANCED';
    isNightShift?: boolean;
    hasEscort?: boolean;
  } = {},
): {
  orderedPassengers: T[];
  totalDistanceKm: number;
  sequencingMethod: 'EXACT_PERMUTATION' | 'GREEDY_2OPT';
  totalEvaluatedSequences: number;
  safetyCompliant: boolean;
  escortRequired: boolean;
} {
  const direction = options.direction || 'LOGIN';
  const objective = options.objective || 'MIN_DISTANCE';
  const safetyOptions: SequencingSafetyOptions = {
    isNightShift: options.isNightShift,
    isLogout: direction === 'LOGOUT',
    hasEscort: options.hasEscort,
  };

  if (passengers.length <= 1) {
    const isSafe = isSequenceSafetyCompliant(passengers, safetyOptions);
    return {
      orderedPassengers: [...passengers],
      totalDistanceKm:
        passengers.length === 1 ? calculateSequenceDistance(passengers, office, direction) : 0,
      sequencingMethod: 'EXACT_PERMUTATION',
      totalEvaluatedSequences: 1,
      safetyCompliant: isSafe,
      escortRequired: !isSafe,
    };
  }

  if (passengers.length <= 7) {
    const allPermutations = permute(passengers);
    let bestSequence = allPermutations[0];
    let bestScore = Infinity;
    let foundSafeSequence = false;

    for (const seq of allPermutations) {
      const isSafe = isSequenceSafetyCompliant(seq, safetyOptions);
      if (safetyOptions.isNightShift && !safetyOptions.hasEscort && !isSafe) {
        continue;
      }

      foundSafeSequence = true;
      const { routeKm, backtrackPenalty, cumulativeRideKm } = computeSequenceMetrics(seq, office, direction);
      const avgRide = cumulativeRideKm / Math.max(1, seq.length);

      let score: number;
      if (objective === 'MIN_DISTANCE') {
        score = routeKm + backtrackPenalty * 0.15;
      } else if (objective === 'MIN_TIME') {
        score = routeKm * 0.45 + avgRide * 0.45 + backtrackPenalty * 1.5;
      } else {
        score = routeKm * 0.60 + avgRide * 0.25 + backtrackPenalty * 1.0;
      }

      if (score < bestScore) {
        bestScore = score;
        bestSequence = seq;
      }
    }

    let escortRequired = false;
    if (!foundSafeSequence) {
      escortRequired = true;
      for (const seq of allPermutations) {
        const routeKm = calculateSequenceDistance(seq, office, direction);
        if (routeKm < bestScore) {
          bestScore = routeKm;
          bestSequence = seq;
        }
      }
    }

    return {
      orderedPassengers: bestSequence,
      totalDistanceKm: calculateSequenceDistance(bestSequence, office, direction),
      sequencingMethod: 'EXACT_PERMUTATION',
      totalEvaluatedSequences: allPermutations.length,
      safetyCompliant: !escortRequired,
      escortRequired,
    };
  }

  // Greedy Nearest-Neighbor + 2-Opt for N > 7
  let evaluatedCount = 0;
  const isNight = Boolean(safetyOptions.isNightShift);
  const isLogout = direction === 'LOGOUT';
  const hasEscort = Boolean(safetyOptions.hasEscort);

  const unvisited = [...passengers].sort((a, b) => {
    const dA = haversineKm(a.coord, office);
    const dB = haversineKm(b.coord, office);
    return isLogout ? dA - dB : dB - dA;
  });

  const isMale = (p: T) => {
    const g = (p.gender || '').trim().toUpperCase();
    return g === 'MALE' || g === 'M';
  };
  const hasMale = unvisited.some(isMale);
  const hasFemale = unvisited.some((p) => {
    const g = (p.gender || '').trim().toUpperCase();
    return g === 'FEMALE' || g === 'F';
  });

  // For night-shift LOGOUT with mixed genders, reserve one male (furthest) as last drop
  let reservedLastMale: T | null = null;
  if (isNight && !hasEscort && isLogout && hasMale && hasFemale) {
    const maleIndices = unvisited
      .map((p, idx) => (isMale(p) ? idx : -1))
      .filter((idx) => idx >= 0);
    if (maleIndices.length > 0) {
      const lastMaleIdx = maleIndices[maleIndices.length - 1];
      reservedLastMale = unvisited.splice(lastMaleIdx, 1)[0];
    }
  }

  let firstRiderIdx = 0;
  if (isNight && !hasEscort && !isLogout && hasMale && hasFemale) {
    const idx = unvisited.findIndex(isMale);
    if (idx !== -1) firstRiderIdx = idx;
  }

  const currentRoute: T[] = [unvisited.splice(firstRiderIdx, 1)[0]];
  while (unvisited.length > 0) {
    const last = currentRoute[currentRoute.length - 1];
    let nearestIdx = 0;
    let minD = Infinity;
    for (let i = 0; i < unvisited.length; i++) {
      evaluatedCount++;
      const d = haversineKm(last.coord, unvisited[i].coord);
      if (d < minD) {
        minD = d;
        nearestIdx = i;
      }
    }
    currentRoute.push(unvisited.splice(nearestIdx, 1)[0]);
  }
  if (reservedLastMale) {
    currentRoute.push(reservedLastMale);
  }

  let improved = true;
  let iterations = 0;
  while (improved && iterations < 50) {
    improved = false;
    iterations++;
    for (let i = 0; i < currentRoute.length - 1; i++) {
      for (let k = i + 1; k < currentRoute.length; k++) {
        evaluatedCount++;
        const newRoute = [
          ...currentRoute.slice(0, i),
          ...currentRoute.slice(i, k + 1).reverse(),
          ...currentRoute.slice(k + 1),
        ];
        if (!isSequenceSafetyCompliant(newRoute, safetyOptions)) {
          continue;
        }
        const oldDist = calculateSequenceDistance(currentRoute, office, direction);
        const newDist = calculateSequenceDistance(newRoute, office, direction);
        if (newDist < oldDist - 0.005) {
          currentRoute.splice(0, currentRoute.length, ...newRoute);
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
  }

  const safe = isSequenceSafetyCompliant(currentRoute, safetyOptions);
  return {
    orderedPassengers: currentRoute,
    totalDistanceKm: calculateSequenceDistance(currentRoute, office, direction),
    sequencingMethod: 'GREEDY_2OPT',
    totalEvaluatedSequences: evaluatedCount,
    safetyCompliant: safe,
    escortRequired: !safe,
  };
}

/**
 * Discovers a distinct Pareto-optimal alternative stop sequence within a 28% distance cap
 * and low outward backtracking, preserving night-shift safety and direction.
 */
export function findParetoAlternativeSequence<T extends CorridorableEmployee>(
  passengers: T[],
  office: GeoPoint,
  excludeSequences: T[][] = [],
  options: {
    direction?: 'LOGIN' | 'LOGOUT';
    isNightShift?: boolean;
    hasEscort?: boolean;
  } = {},
): { orderedPassengers: T[]; totalDistanceKm: number } | null {
  if (passengers.length <= 2) return null;
  const direction = options.direction || 'LOGIN';
  const safetyOptions: SequencingSafetyOptions = {
    isNightShift: options.isNightShift,
    isLogout: direction === 'LOGOUT',
    hasEscort: options.hasEscort,
  };

  const getKey = (seq: T[]) =>
    seq.map((p) => p.employeeId || p.employeeCode || p.employeeName).join('|');
  const excludedKeys = new Set(excludeSequences.map(getKey));

  if (passengers.length <= 7) {
    const allPermutations = permute(passengers);
    const shortestDist = Math.min(
      ...allPermutations.map((p) => calculateSequenceDistance(p, office, direction)),
    );
    const candidateList: Array<{ seq: T[]; dist: number; score: number }> = [];

    for (const seq of allPermutations) {
      if (excludedKeys.has(getKey(seq))) continue;
      if (!isSequenceSafetyCompliant(seq, safetyOptions)) continue;

      const { routeKm: dist, backtrackPenalty, cumulativeRideKm } = computeSequenceMetrics(
        seq,
        office,
        direction,
      );
      if (dist > shortestDist * 1.28) continue;
      if (backtrackPenalty > 3.5) continue;

      const score = dist * 0.65 + (cumulativeRideKm / seq.length) * 0.25 + backtrackPenalty * 1.0;
      candidateList.push({ seq, dist, score });
    }

    if (candidateList.length === 0) return null;
    candidateList.sort((a, b) => a.score - b.score);
    return {
      orderedPassengers: candidateList[0].seq,
      totalDistanceKm: candidateList[0].dist,
    };
  }

  const alt = [
    passengers[0],
    ...passengers.slice(1, passengers.length - 1).reverse(),
    passengers[passengers.length - 1],
  ];
  if (!isSequenceSafetyCompliant(alt, safetyOptions) || excludedKeys.has(getKey(alt))) {
    return null;
  }
  return {
    orderedPassengers: alt,
    totalDistanceKm: calculateSequenceDistance(alt, office, direction),
  };
}

export function orderPickupsByShortestPath<T extends CorridorableEmployee>(
  group: T[],
  office: GeoPoint,
): T[] {
  return optimizeClusterSequence(group, office, {
    direction: 'LOGIN',
    objective: 'MIN_DISTANCE',
  }).orderedPassengers;
}

function hasAcceptablePickupDetours<T extends CorridorableEmployee>(
  group: T[],
  office: GeoPoint,
  direction: 'LOGIN' | 'LOGOUT' = 'LOGIN',
  maxDetourRatio = 1.45,
): boolean {
  if (group.length <= 1) return true;
  const detours = calculatePassengerDetours(group, office, direction);
  const moderateDetourLimit = Math.min(1.85, maxDetourRatio);
  const longDetourLimit = Math.min(1.35, maxDetourRatio);
  return !detours.details.some(
    (d) =>
      (d.directDistanceKm >= 3.0 && d.idf > moderateDetourLimit && d.excessDistanceKm > 4.0) ||
      (d.excessDistanceKm > MAX_PICKUP_DETOUR_KM && d.idf > longDetourLimit),
  );
}

/**
 * Selects the cheapest configured vehicle category that satisfies capacity and fleet inventory.
 */
export function selectCheapestCab(
  distanceKm: number,
  employeesCount: number,
  pricing: PricingConfig = DEFAULT_PRICING_CONFIG,
  fleetUsed: Record<string, number> = {},
): CabTypeConfig | null {
  const choices = pricing.cabTypes.filter(
    (cab) =>
      cab.capacity >= employeesCount &&
      (fleetUsed[cab.name] || 0) < cab.fleetCount,
  );

  if (choices.length === 0) {
    return null;
  }

  return choices.reduce((cheapest, current) => {
    const cheapestCost = calculateDistanceCharge(distanceKm, cheapest);
    const currentCost = calculateDistanceCharge(distanceKm, current);
    return currentCost < cheapestCost ? current : cheapest;
  });
}

interface EnrichedEmployee<T extends CorridorableEmployee> {
  raw: T;
  id: string;
  bearingDeg: number;
  distanceToOffice: number;
}

interface CabGroupEval<T extends CorridorableEmployee> {
  isFeasible: boolean;
  ordered: EnrichedEmployee<T>[];
  distanceKm: number;
  driverPayout: number;
  averageIdf: number;
  maxIdf: number;
  excessDetourScore: number;
  groupScore: number;
}

interface FleetCandidateEval<T extends CorridorableEmployee> {
  clusters: EnrichedEmployee<T>[][];
  globalScore: number;
  isFeasible: boolean;
}

/**
 * Multi-partition + 5-pass local search cab grouping optimizer.
 * Evaluates small-cab Clarke-Wright savings, corridor large-cab packing, and hybrid savings,
 * then refines with 2-small->1-large merges, corridor rebalancing, 1-relocate, 1-swap, and 2-opt*.
 */
export function optimizeGroups<T extends CorridorableEmployee>(
  employees: T[],
  office: GeoPoint,
  pricing: PricingConfig = DEFAULT_PRICING_CONFIG,
  maxCapacity = 4,
  maxTripKm = 50,
  options: OptimizeGroupsOptions = {},
): T[][] {
  if (!employees || employees.length === 0) return [];

  const direction: 'LOGIN' | 'LOGOUT' = options.direction || 'LOGIN';
  const isNightShift = Boolean(options.isNightShift);
  const hasEscort = Boolean(options.hasEscort);

  const availableCaps = Array.from(
    new Set(
      pricing.cabTypes
        .map((c) => Math.min(c.capacity, maxCapacity))
        .filter((c) => c >= 1),
    ),
  ).sort((a, b) => a - b);

  const smallCap = availableCaps[0] ?? Math.max(1, maxCapacity);
  const largeCap = availableCaps[availableCaps.length - 1] ?? smallCap;
  const effectiveLimit = Math.min(maxCapacity, largeCap);

  const enriched: EnrichedEmployee<T>[] = employees.map((emp, idx) => ({
    raw: emp,
    id: `${idx}:${emp.employeeId || emp.employeeCode || emp.employeeName}`,
    bearingDeg: calculateBearing(office, emp.coord),
    distanceToOffice: emp.officeDistanceKm || haversineKm(office, emp.coord),
  }));

  const evalCache = new Map<string, CabGroupEval<T>>();

  const evaluateGroup = (group: EnrichedEmployee<T>[]): CabGroupEval<T> => {
    if (group.length === 0) {
      return {
        isFeasible: true,
        ordered: [],
        distanceKm: 0,
        driverPayout: 0,
        averageIdf: 1.0,
        maxIdf: 1.0,
        excessDetourScore: 0,
        groupScore: 0,
      };
    }

    const cacheKey = group
      .map((g) => g.id)
      .sort()
      .join(',');
    const hit = evalCache.get(cacheKey);
    if (hit) return hit;

    const fail = (ordered: EnrichedEmployee<T>[], distanceKm = 9999): CabGroupEval<T> => {
      const res: CabGroupEval<T> = {
        isFeasible: false,
        ordered,
        distanceKm,
        driverPayout: 9999,
        averageIdf: 9.9,
        maxIdf: 9.9,
        excessDetourScore: 9999,
        groupScore: 100000,
      };
      evalCache.set(cacheKey, res);
      return res;
    };

    if (group.length > effectiveLimit) {
      return fail(group);
    }

    const byId = new Map(group.map((e) => [e.raw, e]));
    const seqRes = optimizeClusterSequence(
      group.map((e) => e.raw),
      office,
      { direction, objective: 'MIN_DISTANCE', isNightShift, hasEscort },
    );
    const ordered = seqRes.orderedPassengers.map((raw) => byId.get(raw)!).filter(Boolean);
    const distanceKm = seqRes.totalDistanceKm;

    if (isNightShift && !hasEscort && !seqRes.safetyCompliant) {
      return fail(ordered, distanceKm);
    }

    const haversineSeqKm = calculateHaversineSequenceKm(
      ordered.map((e) => e.raw),
      office,
      direction,
    );
    if (group.length > 1 && haversineSeqKm > maxTripKm) {
      return fail(ordered, distanceKm);
    }

    const orderedRaws = ordered.map((e) => e.raw);
    const detours = calculatePassengerDetours(orderedRaws, office, direction);
    if (!hasAcceptablePickupDetours(orderedRaws, office, direction, options.maxDetourRatio)) {
      return fail(ordered, distanceKm);
    }

    const chosenCab = selectCheapestCab(distanceKm, group.length, pricing);
    if (!chosenCab) {
      return fail(ordered, distanceKm);
    }

    const driverPayout = calculateDistanceCharge(distanceKm, chosenCab);
    let excessDetourScore = 0;
    for (const d of detours.details) {
      if (d.idf > 1.25) {
        excessDetourScore += (d.idf - 1.25) * 120;
      }
    }

    const groupScore = Number((driverPayout + distanceKm * 1.2 + excessDetourScore).toFixed(2));
    const res: CabGroupEval<T> = {
      isFeasible: true,
      ordered,
      distanceKm,
      driverPayout,
      averageIdf: detours.averageIdf,
      maxIdf: detours.maxIdf,
      excessDetourScore,
      groupScore,
    };
    evalCache.set(cacheKey, res);
    return res;
  };

  const evaluateFleet = (groups: EnrichedEmployee<T>[][]): FleetCandidateEval<T> => {
    const active = groups.filter((g) => g.length > 0);
    let totalPayout = 0;
    let totalDistanceKm = 0;
    let totalDetourPenalty = 0;
    let isFeasible = true;
    const orderedGroups: EnrichedEmployee<T>[][] = [];

    for (const g of active) {
      const ev = evaluateGroup(g);
      if (!ev.isFeasible) isFeasible = false;
      orderedGroups.push(ev.ordered);
      totalPayout += ev.driverPayout;
      totalDistanceKm += ev.distanceKm;
      totalDetourPenalty += ev.excessDetourScore;
    }

    const cabCount = orderedGroups.length;
    const globalScore = Number(
      (
        totalPayout +
        cabCount * 200 +
        totalDistanceKm * 1.2 +
        totalDetourPenalty +
        (isFeasible ? 0 : 100000)
      ).toFixed(2),
    );

    return {
      clusters: orderedGroups,
      globalScore,
      isFeasible,
    };
  };

  // Generate Candidate Partitions
  const candidatePartitions: EnrichedEmployee<T>[][][] = [];

  // Partition 1: Small-Cab-First Clarke-Wright Savings
  {
    const targetCap = Math.min(smallCap, effectiveLimit);
    const sorted = [...enriched].sort((a, b) => a.bearingDeg - b.bearingDeg);
    const n = sorted.length;
    const cwPairs: Array<{ i: number; j: number; score: number }> = [];
    const maxNeighbors = n > 80 ? 30 : n;

    for (let i = 0; i < n; i++) {
      const a = sorted[i];
      const limit = Math.min(n, i + maxNeighbors);
      for (let j = i + 1; j < limit; j++) {
        const b = sorted[j];
        const angDiff = angularDistance(a.bearingDeg, b.bearingDeg);
        if (angDiff > 85) continue;

        const rawSavings =
          a.distanceToOffice + b.distanceToOffice - haversineKm(a.raw.coord, b.raw.coord);
        if (rawSavings >= -0.001) {
          const corridorAlignment = Math.max(0.05, Math.cos((angDiff * Math.PI) / 180));
          cwPairs.push({ i, j, score: rawSavings * corridorAlignment });
        }
      }
    }
    cwPairs.sort((x, y) => y.score - x.score);

    const groups: EnrichedEmployee<T>[][] = sorted.map((e) => [e]);
    const groupOf = sorted.map((_, idx) => idx);
    const idToSortedIdx = new Map(sorted.map((e, idx) => [e.id, idx]));

    for (const pair of cwPairs) {
      const g1Idx = groupOf[pair.i];
      const g2Idx = groupOf[pair.j];
      if (g1Idx === g2Idx) continue;

      const g1 = groups[g1Idx];
      const g2 = groups[g2Idx];
      const merged = [...g1, ...g2];
      if (merged.length > targetCap) continue;

      let maxAng = 0;
      for (const m1 of g1) {
        for (const m2 of g2) {
          maxAng = Math.max(maxAng, angularDistance(m1.bearingDeg, m2.bearingDeg));
        }
      }
      if (maxAng > 85) continue;

      const ev = evaluateGroup(merged);
      if (!ev.isFeasible) continue;

      groups[g1Idx] = merged;
      groups[g2Idx] = [];
      for (const m of merged) {
        groupOf[idToSortedIdx.get(m.id)!] = g1Idx;
      }
    }

    candidatePartitions.push(groups.filter((g) => g.length > 0));
  }

  // Partition 2: Corridor Large-Cab-First Packing (when larger capacity cabs exist)
  if (largeCap > smallCap && enriched.length > smallCap) {
    const sortedByBearing = [...enriched].sort((a, b) => a.bearingDeg - b.bearingDeg);
    const packedGroups: EnrichedEmployee<T>[][] = [];
    const used = new Set<string>();

    for (const seed of sortedByBearing) {
      if (used.has(seed.id)) continue;

      const corridorCandidates = sortedByBearing.filter(
        (e) => !used.has(e.id) && angularDistance(seed.bearingDeg, e.bearingDeg) <= 45,
      );
      corridorCandidates.sort((a, b) => {
        const dDiff = b.distanceToOffice - a.distanceToOffice;
        if (Math.abs(dDiff) > 0.5) return dDiff;
        return a.bearingDeg - b.bearingDeg;
      });

      if (corridorCandidates.length > smallCap) {
        const largeRiders = corridorCandidates.slice(0, Math.min(largeCap, corridorCandidates.length));
        if (evaluateGroup(largeRiders).isFeasible) {
          largeRiders.forEach((r) => used.add(r.id));
          packedGroups.push(largeRiders);
          continue;
        }
      }

      const smallRiders = corridorCandidates.slice(0, Math.min(smallCap, corridorCandidates.length));
      if (evaluateGroup(smallRiders).isFeasible) {
        smallRiders.forEach((r) => used.add(r.id));
        packedGroups.push(smallRiders);
      } else {
        used.add(seed.id);
        packedGroups.push([seed]);
      }
    }

    for (const emp of enriched) {
      if (!used.has(emp.id)) {
        packedGroups.push([emp]);
      }
    }
    candidatePartitions.push(packedGroups);
  }

  // Partition 3: Dynamic Hybrid Savings (moderate rosters up to 40)
  if (largeCap > smallCap && enriched.length > smallCap && enriched.length <= 40) {
    const n = enriched.length;
    const cwPairs: Array<{ i: number; j: number; score: number }> = [];

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = enriched[i];
        const b = enriched[j];
        const angDiff = angularDistance(a.bearingDeg, b.bearingDeg);
        if (angDiff > 60) continue;

        const rawSavings =
          a.distanceToOffice + b.distanceToOffice - haversineKm(a.raw.coord, b.raw.coord);
        if (rawSavings > 0.001) {
          const corridorAlignment = Math.max(0.1, Math.cos((angDiff * Math.PI) / 180));
          cwPairs.push({ i, j, score: rawSavings * corridorAlignment });
        }
      }
    }
    cwPairs.sort((x, y) => y.score - x.score);

    const groups: EnrichedEmployee<T>[][] = enriched.map((e) => [e]);
    const groupOf = enriched.map((_, idx) => idx);
    const idToIdx = new Map(enriched.map((e, idx) => [e.id, idx]));

    for (const pair of cwPairs) {
      const g1Idx = groupOf[pair.i];
      const g2Idx = groupOf[pair.j];
      if (g1Idx === g2Idx) continue;

      const g1 = groups[g1Idx];
      const g2 = groups[g2Idx];
      const merged = [...g1, ...g2];
      if (merged.length > effectiveLimit) continue;

      let maxAng = 0;
      for (const m1 of g1) {
        for (const m2 of g2) {
          maxAng = Math.max(maxAng, angularDistance(m1.bearingDeg, m2.bearingDeg));
        }
      }
      if (merged.length > smallCap && maxAng > 50) continue;
      if (maxAng > 65) continue;

      if (!evaluateGroup(merged).isFeasible) continue;

      groups[g1Idx] = merged;
      groups[g2Idx] = [];
      for (const m of merged) {
        groupOf[idToIdx.get(m.id)!] = g1Idx;
      }
    }

    candidatePartitions.push(groups.filter((g) => g.length > 0));
  }

  // Local Search Improvement Loop on top partitions
  const runLocalSearch = (initialGroups: EnrichedEmployee<T>[][]): FleetCandidateEval<T> => {
    const currentGroups = initialGroups.filter((g) => g.length > 0).map((g) => [...g]);
    if (currentGroups.length === 0) return evaluateFleet([]);

    const currentEvals = currentGroups.map((g) => evaluateGroup(g));
    let improved = true;
    let iterations = 0;
    const isLargeFleet = currentGroups.length > 12;
    const maxIterations = isLargeFleet ? 1 : 2;

    while (improved && iterations < maxIterations) {
      improved = false;
      iterations++;

      // Pass 1: 2 small cabs -> 1 large cab collinear merge
      if (largeCap > smallCap && currentGroups.length >= 2) {
        for (let i = 0; i < currentGroups.length; i++) {
          const maxJ = isLargeFleet ? Math.min(i + 5, currentGroups.length) : currentGroups.length;
          for (let j = i + 1; j < maxJ; j++) {
            const g1 = currentGroups[i];
            const g2 = currentGroups[j];
            const combinedCount = g1.length + g2.length;
            if (combinedCount <= smallCap || combinedCount > effectiveLimit) continue;
            if (angularDistance(g1[0].bearingDeg, g2[0].bearingDeg) > 50) continue;

            let maxAng = 0;
            for (const m1 of g1) {
              for (const m2 of g2) {
                maxAng = Math.max(maxAng, angularDistance(m1.bearingDeg, m2.bearingDeg));
              }
            }
            if (maxAng > 55) continue;

            const merged = [...g1, ...g2];
            const evalMerged = evaluateGroup(merged);
            if (!evalMerged.isFeasible) continue;

            const oldCost = currentEvals[i].groupScore + currentEvals[j].groupScore + 400;
            const newCost = evalMerged.groupScore + 200;
            if (newCost < oldCost - 2.0) {
              currentGroups[i] = evalMerged.ordered;
              currentEvals[i] = evalMerged;
              currentGroups.splice(j, 1);
              currentEvals.splice(j, 1);
              improved = true;
              break;
            }
          }
          if (improved) break;
        }
        if (improved) continue;
      }

      // Pass 2: Corridor Split & Rebalance (e.g. 4+4 -> 6+2)
      if (largeCap > smallCap && currentGroups.length >= 2) {
        for (let i = 0; i < currentGroups.length; i++) {
          const maxJ = isLargeFleet ? Math.min(i + 4, currentGroups.length) : currentGroups.length;
          for (let j = i + 1; j < maxJ; j++) {
            const g1 = currentGroups[i];
            const g2 = currentGroups[j];
            const combined = [...g1, ...g2];
            if (combined.length <= effectiveLimit || combined.length > smallCap + effectiveLimit) continue;
            if (angularDistance(g1[0].bearingDeg, g2[0].bearingDeg) > 45) continue;

            let maxAng = 0;
            for (const m1 of g1) {
              for (const m2 of g2) {
                maxAng = Math.max(maxAng, angularDistance(m1.bearingDeg, m2.bearingDeg));
              }
            }
            if (maxAng > 50) continue;

            combined.sort((a, b) => b.distanceToOffice - a.distanceToOffice);
            const trialLarge = combined.slice(0, effectiveLimit);
            const trialSmall = combined.slice(effectiveLimit);

            const evalLarge = evaluateGroup(trialLarge);
            const evalSmall = evaluateGroup(trialSmall);
            if (!evalLarge.isFeasible || !evalSmall.isFeasible) continue;

            const oldCost = currentEvals[i].groupScore + currentEvals[j].groupScore;
            const newCost = evalLarge.groupScore + evalSmall.groupScore;
            if (newCost < oldCost - 5.0) {
              currentGroups[i] = evalLarge.ordered;
              currentEvals[i] = evalLarge;
              currentGroups[j] = evalSmall.ordered;
              currentEvals[j] = evalSmall;
              improved = true;
              break;
            }
          }
          if (improved) break;
        }
        if (improved) continue;
      }

      // Pass 3: 1-Relocate (transfer commuter from splinter or high-detour group)
      for (let i = 0; i < currentGroups.length; i++) {
        if (currentGroups[i].length >= smallCap && currentEvals[i].averageIdf <= 1.25) continue;

        for (let pIdx = 0; pIdx < currentGroups[i].length; pIdx++) {
          const emp = currentGroups[i][pIdx];
          const startJ = isLargeFleet ? Math.max(0, i - 4) : 0;
          const endJ = isLargeFleet ? Math.min(currentGroups.length, i + 5) : currentGroups.length;

          for (let j = startJ; j < endJ; j++) {
            if (i === j || currentGroups[j].length >= effectiveLimit) continue;
            if (angularDistance(emp.bearingDeg, currentGroups[j][0].bearingDeg) > 40) continue;

            let maxAng = 0;
            for (const m of currentGroups[j]) {
              maxAng = Math.max(maxAng, angularDistance(emp.bearingDeg, m.bearingDeg));
            }
            if (maxAng > 45) continue;

            const newG1 = currentGroups[i].filter((_, idx) => idx !== pIdx);
            const newG2 = [...currentGroups[j], emp];
            const newEval1 = newG1.length > 0 ? evaluateGroup(newG1) : null;
            const newEval2 = evaluateGroup(newG2);
            if (!newEval2.isFeasible || (newEval1 && !newEval1.isFeasible)) continue;

            const oldCost = currentEvals[i].groupScore + currentEvals[j].groupScore + 400;
            const newCost = (newEval1 ? newEval1.groupScore + 200 : 0) + newEval2.groupScore + 200;
            if (newCost < oldCost - 3.0) {
              currentGroups[j] = newEval2.ordered;
              currentEvals[j] = newEval2;
              if (newG1.length === 0) {
                currentGroups.splice(i, 1);
                currentEvals.splice(i, 1);
              } else {
                currentGroups[i] = newEval1!.ordered;
                currentEvals[i] = newEval1!;
              }
              improved = true;
              break;
            }
          }
          if (improved) break;
        }
        if (improved) break;
      }
      if (improved) continue;

      // Pass 4: Cross-Cab 1,1 Swap between adjacent corridors
      if (!isLargeFleet && currentGroups.length >= 2) {
        for (let i = 0; i < currentGroups.length; i++) {
          const maxJ = Math.min(i + 2, currentGroups.length - 1);
          for (let j = i + 1; j <= maxJ; j++) {
            if (angularDistance(currentGroups[i][0].bearingDeg, currentGroups[j][0].bearingDeg) > 35) continue;

            for (let aIdx = 0; aIdx < currentGroups[i].length; aIdx++) {
              const empA = currentGroups[i][aIdx];
              for (let bIdx = 0; bIdx < currentGroups[j].length; bIdx++) {
                const empB = currentGroups[j][bIdx];
                if (angularDistance(empA.bearingDeg, currentGroups[j][0].bearingDeg) > 40) continue;
                if (angularDistance(empB.bearingDeg, currentGroups[i][0].bearingDeg) > 40) continue;

                const swappedG1 = currentGroups[i].map((e, idx) => (idx === aIdx ? empB : e));
                const swappedG2 = currentGroups[j].map((e, idx) => (idx === bIdx ? empA : e));
                const eval1 = evaluateGroup(swappedG1);
                const eval2 = evaluateGroup(swappedG2);
                if (!eval1.isFeasible || !eval2.isFeasible) continue;

                const oldCost = currentEvals[i].groupScore + currentEvals[j].groupScore;
                const newCost = eval1.groupScore + eval2.groupScore;
                if (newCost < oldCost - 2.5) {
                  currentGroups[i] = eval1.ordered;
                  currentEvals[i] = eval1;
                  currentGroups[j] = eval2.ordered;
                  currentEvals[j] = eval2;
                  improved = true;
                  break;
                }
              }
              if (improved) break;
            }
            if (improved) break;
          }
          if (improved) break;
        }
        if (improved) continue;
      }

      // Pass 5: Inter-Route 2-opt* (tail exchange)
      if (!isLargeFleet && currentGroups.length >= 2) {
        for (let i = 0; i < currentGroups.length; i++) {
          const maxJ = Math.min(i + 2, currentGroups.length - 1);
          for (let j = i + 1; j <= maxJ; j++) {
            const g1 = currentGroups[i];
            const g2 = currentGroups[j];
            if (g1.length < 2 || g2.length < 2) continue;
            if (angularDistance(g1[0].bearingDeg, g2[0].bearingDeg) > 35) continue;

            for (let split1 = 1; split1 < g1.length; split1++) {
              for (let split2 = 1; split2 < g2.length; split2++) {
                const head1 = g1.slice(0, split1);
                const tail1 = g1.slice(split1);
                const head2 = g2.slice(0, split2);
                const tail2 = g2.slice(split2);
                if (head1.length + tail2.length > effectiveLimit || head2.length + tail1.length > effectiveLimit) {
                  continue;
                }
                const eval1 = evaluateGroup([...head1, ...tail2]);
                const eval2 = evaluateGroup([...head2, ...tail1]);
                if (!eval1.isFeasible || !eval2.isFeasible) continue;

                const oldCost = currentEvals[i].groupScore + currentEvals[j].groupScore;
                const newCost = eval1.groupScore + eval2.groupScore;
                if (newCost < oldCost - 3.0) {
                  currentGroups[i] = eval1.ordered;
                  currentEvals[i] = eval1;
                  currentGroups[j] = eval2.ordered;
                  currentEvals[j] = eval2;
                  improved = true;
                  break;
                }
              }
              if (improved) break;
            }
            if (improved) break;
          }
          if (improved) break;
        }
      }
    }

    return evaluateFleet(currentGroups);
  };

  const partitionsToOptimize =
    enriched.length > 50
      ? [candidatePartitions[0]]
      : candidatePartitions.length <= 2
      ? candidatePartitions
      : candidatePartitions
          .map((p) => ({ p, quickScore: evaluateFleet(p).globalScore }))
          .sort((a, b) => a.quickScore - b.quickScore)
          .slice(0, 2)
          .map((item) => item.p);

  let bestSolution: FleetCandidateEval<T> | null = null;
  for (const partition of partitionsToOptimize) {
    const optimized = runLocalSearch(partition);
    if (!bestSolution) {
      bestSolution = optimized;
    } else if (optimized.isFeasible && !bestSolution.isFeasible) {
      bestSolution = optimized;
    } else if (optimized.isFeasible === bestSolution.isFeasible && optimized.globalScore < bestSolution.globalScore) {
      bestSolution = optimized;
    }
  }

  if (!bestSolution || bestSolution.clusters.length === 0) {
    bestSolution = evaluateFleet(enriched.map((e) => [e]));
  }

  // Enforce Single-Assignment Invariant
  const assignedIds = new Set<string>();
  const verifiedClusters: EnrichedEmployee<T>[][] = [];
  for (const cluster of bestSolution.clusters) {
    const filtered: EnrichedEmployee<T>[] = [];
    for (const item of cluster) {
      if (!assignedIds.has(item.id)) {
        assignedIds.add(item.id);
        filtered.push(item);
      }
    }
    if (filtered.length > 0) {
      verifiedClusters.push(filtered);
    }
  }
  for (const emp of enriched) {
    if (!assignedIds.has(emp.id)) {
      assignedIds.add(emp.id);
      verifiedClusters.push([emp]);
    }
  }

  return verifiedClusters
    .sort(
      (a, b) =>
        Math.max(...b.map((e) => e.distanceToOffice)) -
        Math.max(...a.map((e) => e.distanceToOffice)),
    )
    .map((cluster) => cluster.map((e) => e.raw));
}

/**
 * Merges small compatible groups if combined capacity <= limit,
 * mutual corridor angle <= 55 degrees, and office span <= maxTripKm.
 */
export function mergeCompatibleGroups<T extends CorridorableEmployee>(
  groups: T[][],
  office: GeoPoint,
  capacity: number,
  maxTripKm: number,
): T[][] {
  const result: T[][] = groups.map((g) => [...g]);
  let changed = true;

  while (changed) {
    changed = false;
    for (let firstIndex = 0; firstIndex < result.length; firstIndex++) {
      for (let secondIndex = firstIndex + 1; secondIndex < result.length; secondIndex++) {
        const merged = [...result[firstIndex], ...result[secondIndex]];
        if (merged.length > capacity) {
          continue;
        }

        let maxCorridor = 0;
        for (const left of result[firstIndex]) {
          const leftBearing = calculateBearing(office, left.coord);
          for (const right of result[secondIndex]) {
            const rightBearing = calculateBearing(office, right.coord);
            const ang = angularDistance(leftBearing, rightBearing);
            if (ang > maxCorridor) {
              maxCorridor = ang;
            }
          }
        }

        if (maxCorridor > 55) {
          continue;
        }

        const officeSpan = Math.max(...merged.map((p) => p.officeDistanceKm));
        if (officeSpan <= maxTripKm) {
          result[firstIndex] = merged;
          result.splice(secondIndex, 1);
          changed = true;
          break;
        }
      }
      if (changed) {
        break;
      }
    }
  }

  return result;
}
