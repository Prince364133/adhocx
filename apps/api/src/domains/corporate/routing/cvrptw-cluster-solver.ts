import { RouteCoord, haversineKm, GoogleRoutesV2Adapter, RouteRequestOptions } from './google-routes-v2.adapter';
import {
  PricingConfig,
  CabTypeConfig,
  calculateDistanceCharge,
  selectCheapestCab,
  optimizeGroups,
  optimizeClusterSequence,
  findParetoAlternativeSequence,
  calculatePassengerDetours,
  isSequenceSafetyCompliant,
  DEFAULT_PRICING_CONFIG,
} from './cost-optimizer';

export interface EmployeeRecord {
  employeeName: string;
  pickupAddress: string;
  phoneNumber?: string;
  gender?: string;
  employeeId?: string;
  employeeCode?: string;
  email?: string;
  department?: string;
  coord: RouteCoord;
  matchedAddress: string;
  officeDistanceKm: number;
  outOfRadius: boolean;
  bearingToOffice?: number;
}

export interface SolverConfig {
  loginTime: Date;
  logoutTime?: Date;
  direction?: 'LOGIN' | 'LOGOUT';
  isNightShift?: boolean;
  hasEscort?: boolean;
  bufferMinutes: number; // default 15
  pickupWaitMinutes: number; // standard/max 10
  cabCapacity: number; // maximum passengers per cab, default 6
  officeRadiusKm: number; // default 50
  maxTripKm?: number; // default 50
  maxDetourRatio?: number;
  maxRideMinutes?: number;
  routingPreference?: RouteRequestOptions['routingPreference'];
  avoidTolls?: boolean;
  avoidHighways?: boolean;
  pricingConfig?: PricingConfig;
}

export interface SolverPlannedStop {
  sequence: number;
  name: string;
  address: string;
  matchedAddress: string;
  employeeId?: string;
  employeeCode?: string;
  phoneNumber?: string;
  gender?: string;
  email?: string;
  department?: string;
  lat: number;
  lng: number;
  eta: string;
  etaIso?: string;
  dwellUntil: string;
  dwellUntilIso?: string;
  dwellSeconds?: number;
  nextStop: string;
  travelToNextMinutes: number;
  distanceToNextKm: number;
  arrivalAtNext: string;
  officeDistanceKm: number;
  outOfRadius: boolean;
  boardingOtp?: string;
}

export interface SolverPlannedSegment {
  from: string;
  to: string;
  depart: string;
  arrive: string;
  minutes: number;
  distanceKm: number;
}

export interface SolverRouteOption {
  index: number;
  candidateType: 'BEST_ROUTE' | 'ALTERNATIVE_ROUTE';
  title: string;
  tag: string;
  description: string;
  distanceKm: number;
  driveMinutes: number;
  departure: string;
  arrival: string;
  departureDateTime: string;
  driverStart: string;
  sequence: string;
  stops: SolverPlannedStop[];
  segments: SolverPlannedSegment[];
  path: [number, number][];
  status: 'Meets deadline' | 'Misses deadline';
  exceedsMaxRide?: boolean;
  bufferStatus: 'Meets buffer' | 'Misses buffer';
  timeSource: string;
  driverPayout: number;
  corporateRevenue: number;
  projectedMargin: number;
  averageIdf: number;
  maxIdf: number;
  safetyCompliant: boolean;
  score: number;
  isRecommended: boolean;
  isEquivalent?: boolean;
  recommendationReason: string;
  googleMapsUrl: string;
  deltaVsBest: {
    kmDelta: number;
    minDelta: number;
    pctDelta: number;
  };
}

export interface SolverCalculatedRoute {
  cab: number;
  /** LOGIN: homes -> office (stops are pickups). LOGOUT: office -> homes (stops are drops). */
  direction?: 'LOGIN' | 'LOGOUT';
  office: { name: string; lat: number; lng: number };
  requiredArrival: string;
  requiredArrivalDateTime: string;
  departureDateTime: string;
  dwellSeconds?: number;
  cabType?: string;
  driverPayout?: number;
  corporateRevenue?: number;
  projectedMargin?: number;
  driverStart: string;
  sequence: string;
  stops: SolverPlannedStop[];
  segments: SolverPlannedSegment[];
  departure: string;
  arrival: string;
  distanceKm: number;
  driveMinutes: number;
  status: 'Meets deadline' | 'Misses deadline';
  exceedsMaxRide?: boolean;
  bufferStatus: 'Meets buffer' | 'Misses buffer';
  timeSource: string;
  path: [number, number][]; // [lat, lng] array
  averageIdf?: number;
  maxIdf?: number;
  safetyCompliant?: boolean;
  escortRequired?: boolean;
  googleMapsUrl?: string;
  selectedRouteIndex?: number;
  routeOptions?: SolverRouteOption[];
  _departureSort?: Date;
}

export function formatClock(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function generate4DigitOtp(): string {
  return Math.floor(1000 + Math.random() * 9000).toString();
}

export function buildGoogleMapsDirectionUrl(
  origin: RouteCoord,
  destination: RouteCoord,
  intermediates: RouteCoord[] = [],
  avoidTolls = false,
): string {
  const originStr = encodeURIComponent(`${origin.lat},${origin.lng}`);
  const destStr = encodeURIComponent(`${destination.lat},${destination.lng}`);
  let url = `https://www.google.com/maps/dir/?api=1&origin=${originStr}&destination=${destStr}&travelmode=driving`;
  if (intermediates.length > 0) {
    url += `&waypoints=${encodeURIComponent(intermediates.map((p) => `${p.lat},${p.lng}`).join('|'))}`;
  }
  if (avoidTolls) {
    url += `&dir_flg=t`;
  }
  return url;
}

/**
 * Clusters employees into cabs using multi-partition savings, corridor packing, local search,
 * and pairwise proximity fallback when office coordinates are absent.
 */
export function clusterEmployees(
  employees: EmployeeRecord[],
  capacity: number,
  officeCoord?: RouteCoord,
  pricingConfig?: PricingConfig,
  maxTripKm?: number,
  options?: { direction?: 'LOGIN' | 'LOGOUT'; isNightShift?: boolean; hasEscort?: boolean; maxDetourRatio?: number },
): EmployeeRecord[][] {
  if (officeCoord) {
    return optimizeGroups(
      employees,
      officeCoord,
      pricingConfig || DEFAULT_PRICING_CONFIG,
      capacity,
      maxTripKm || 50,
      options,
    );
  }

  let remaining = [...employees];
  const groups: EmployeeRecord[][] = [];

  while (remaining.length > capacity) {
    let bestGroup: EmployeeRecord[] | null = null;
    let bestScore: number | null = null;

    for (const seed of remaining) {
      const others = remaining.filter((e) => e !== seed);
      others.sort((a, b) => haversineKm(seed.coord, a.coord) - haversineKm(seed.coord, b.coord));
      const nearest = others.slice(0, Math.max(capacity * 2, capacity - 1));
      const candidate = [seed, ...nearest.slice(0, capacity - 1)];

      let pairwiseKm = 0;
      for (let i = 0; i < candidate.length; i++) {
        for (let j = i + 1; j < candidate.length; j++) {
          pairwiseKm += haversineKm(candidate[i].coord, candidate[j].coord);
        }
      }

      const officeDists = candidate.map((p) => p.officeDistanceKm);
      const radialSpreadKm = Math.max(...officeDists) - Math.min(...officeDists);
      const score = pairwiseKm + 0.35 * radialSpreadKm;

      if (bestScore === null || score < bestScore) {
        bestGroup = candidate;
        bestScore = score;
      }
    }

    if (bestGroup) {
      groups.push(bestGroup);
      const chosen = new Set(bestGroup);
      remaining = remaining.filter((e) => !chosen.has(e));
    } else {
      break;
    }
  }

  if (remaining.length > 0) {
    groups.push(remaining);
  }

  return groups;
}

/**
 * Multi-objective candidate scoring (adapted from BALANCED enterprise profile):
 * 30% distance + 30% time + 15% IDF detour fairness + 15% utilization + 10% tiered cost.
 */
function scoreSolverCandidates(
  candidates: SolverRouteOption[],
  cabCapacity: number,
  passengerCount: number,
): SolverRouteOption[] {
  if (candidates.length === 0) return [];

  const minDistanceKm = Math.min(...candidates.map((c) => Math.max(0.1, c.distanceKm)));
  const minDurationMin = Math.min(...candidates.map((c) => Math.max(1, c.driveMinutes)));
  const minCost = Math.min(...candidates.map((c) => Math.max(1, c.driverPayout)));
  const utilizationScore = Math.round(
    Math.min(1.0, passengerCount / Math.max(1, cabCapacity)) * 100,
  );

  const scored = candidates.map((cand) => {
    const distScore = Math.min(100, Math.round((minDistanceKm / Math.max(0.1, cand.distanceKm)) * 100));
    const timeScore = Math.min(100, Math.round((minDurationMin / Math.max(1, cand.driveMinutes)) * 100));
    const avgIdf = Math.max(1.0, cand.averageIdf || 1.15);
    const maxIdf = Math.max(1.0, cand.maxIdf || 1.25);
    let detourScore = Math.max(0, Math.min(100, Math.round(100 - (avgIdf - 1.0) * 150)));
    if (maxIdf > 1.4) {
      detourScore = Math.max(0, detourScore - Math.round((maxIdf - 1.4) * 50));
    }
    const costScore = Math.min(100, Math.round((minCost / Math.max(1, cand.driverPayout)) * 100));

    let score = Number(
      (
        distScore * 0.30 +
        timeScore * 0.30 +
        detourScore * 0.15 +
        utilizationScore * 0.15 +
        costScore * 0.10
      ).toFixed(1),
    );
    if (!cand.safetyCompliant) {
      score = Math.max(0, Number((score - 50).toFixed(1)));
    }
    return { cand, score };
  });

  let bestIdx = 0;
  for (let i = 1; i < scored.length; i++) {
    if (scored[i].score > scored[bestIdx].score) {
      bestIdx = i;
    }
  }
  const best = scored[bestIdx].cand;

  return scored.map(({ cand, score }, idx) => {
    const isRecommended = idx === bestIdx;
    const kmDelta = Number((cand.distanceKm - best.distanceKm).toFixed(1));
    const minDelta = Math.round(cand.driveMinutes - best.driveMinutes);
    const pctDelta =
      best.distanceKm > 0
        ? Math.round(((cand.distanceKm - best.distanceKm) / best.distanceKm) * 100)
        : 0;

    let recommendationReason: string;
    if (isRecommended) {
      recommendationReason = `Recommended (Score ${score}): Optimal balance of ${cand.distanceKm} km distance, ${cand.driveMinutes} min ETA, and ${cand.averageIdf}x avg detour.`;
    } else if (cand.isEquivalent) {
      recommendationReason = `Matches recommended corridor (${cand.distanceKm} km, ${cand.driveMinutes} min).`;
    } else if (kmDelta > 0 && minDelta < 0) {
      recommendationReason = `Trades +${kmDelta} km (+${pctDelta}%) distance to save ${Math.abs(minDelta)} mins travel time.`;
    } else {
      recommendationReason = `Alternative sequence (+${Math.max(0, kmDelta)} km, +${Math.max(0, minDelta)} mins vs recommended).`;
    }

    return {
      ...cand,
      index: idx,
      score,
      isRecommended,
      recommendationReason,
      deltaVsBest: { kmDelta, minDelta, pctDelta },
    };
  });
}

function resolveCabPricing(
  distanceKm: number,
  passengerCount: number,
  effectivePricing: PricingConfig,
  fleetUsed: Record<string, number>,
): { cabType: CabTypeConfig; driverPayout: number; corporateRevenue: number; projectedMargin: number } {
  const cabType = selectCheapestCab(distanceKm, passengerCount, effectivePricing, fleetUsed);
  if (!cabType) {
    throw new Error(`No compatible available vehicle for a route with ${passengerCount} passengers`);
  }
  const driverPayout = calculateDistanceCharge(distanceKm, cabType);
  const corporateRevenue = Number(
    (
      (effectivePricing.employeeRevenue || 0) * passengerCount +
      (effectivePricing.revenuePerKm || 0) * distanceKm
    ).toFixed(2),
  );
  const projectedMargin = Number((corporateRevenue - driverPayout).toFixed(2));
  return { cabType, driverPayout, corporateRevenue, projectedMargin };
}

/**
 * Solves traffic-aware LOGIN route (Homes -> Office) for a single cab group,
 * evaluating exact TSP sequence + Pareto alternative corridor with multi-objective scoring.
 */
export async function solveCabRoute(
  cabNumber: number,
  group: EmployeeRecord[],
  officeName: string,
  officeCoord: RouteCoord,
  config: SolverConfig,
  routesAdapter: GoogleRoutesV2Adapter,
  pricingConfig: PricingConfig = DEFAULT_PRICING_CONFIG,
  fleetUsed: Record<string, number> = {},
): Promise<SolverCalculatedRoute> {
  const targetArrival = new Date(config.loginTime.getTime() - config.bufferMinutes * 60_000);
  const earliestDeparture = new Date(config.loginTime.getTime() - 12 * 3600_000);
  const initialDeparture = new Date(Math.max(targetArrival.getTime() - 2 * 3600_000, earliestDeparture.getTime()));
  const pickupWaitMinutes = Math.min(Math.max(Number(config.pickupWaitMinutes) || 10, 1), 10);
  const stopDwellSeconds = Math.round(pickupWaitMinutes * 60);
  const dwellSeconds = group.length * stopDwellSeconds;

  const options: RouteRequestOptions = {
    routingPreference: config.routingPreference || 'TRAFFIC_UNAWARE',
    avoidTolls: config.avoidTolls,
    avoidHighways: config.avoidHighways,
  };
  const effectivePricing = config.pricingConfig || pricingConfig || DEFAULT_PRICING_CONFIG;

  const primarySeqResult = optimizeClusterSequence(group, officeCoord, {
    direction: 'LOGIN',
    objective: 'MIN_DISTANCE',
    isNightShift: config.isNightShift,
    hasEscort: config.hasEscort,
  });
  const primaryOrder = primarySeqResult.orderedPassengers;
  const paretoAlt = findParetoAlternativeSequence(group, officeCoord, [primaryOrder], {
    direction: 'LOGIN',
    isNightShift: config.isNightShift,
    hasEscort: config.hasEscort,
  });

  const buildLoginCandidate = async (
    orderedInput: EmployeeRecord[],
    index: number,
    candidateType: 'BEST_ROUTE' | 'ALTERNATIVE_ROUTE',
    title: string,
    tag: string,
    description: string,
  ): Promise<{ option: SolverRouteOption; departureDate: Date; cabTypeName: string }> => {
    const firstStop = orderedInput[0];
    const pending = orderedInput.slice(1);

    let route = await routesAdapter.computeRoute(
      firstStop.coord,
      pending.map((p) => p.coord),
      officeCoord,
      initialDeparture,
      options,
    );

    let departure = new Date(
      Math.max(targetArrival.getTime() - (route.durationSeconds + dwellSeconds) * 1000, earliestDeparture.getTime()),
    );

    if (
      options.routingPreference !== 'TRAFFIC_UNAWARE' &&
      Math.abs(departure.getTime() - initialDeparture.getTime()) > 60_000
    ) {
      route = await routesAdapter.computeRoute(
        firstStop.coord,
        pending.map((p) => p.coord),
        officeCoord,
        departure,
        options,
      );
      const refined = new Date(
        Math.max(targetArrival.getTime() - (route.durationSeconds + dwellSeconds) * 1000, earliestDeparture.getTime()),
      );

      if (Math.abs(refined.getTime() - departure.getTime()) > 60_000) {
        departure = refined;
        route = await routesAdapter.computeRoute(
          firstStop.coord,
          pending.map((p) => p.coord),
          officeCoord,
          departure,
          options,
        );
      }
    }

    const driveSeconds = route.durationSeconds;
    const arrival = new Date(departure.getTime() + (driveSeconds + dwellSeconds) * 1000);
    const ordering = route.optimizedIntermediateWaypointIndex;
    const orderedPending: EmployeeRecord[] =
      ordering && ordering.length === pending.length ? ordering.map((idx) => pending[idx]) : pending;

    const people = [firstStop, ...orderedPending];
    const legs = Array.isArray(route.legs) ? route.legs : [];
    const legSeconds = legs.map((l: any) => Number(l.durationSeconds) || 0);
    if (legSeconds.length > 0) {
      const sumLegs = legSeconds.reduce((a, b) => a + b, 0);
      legSeconds[legSeconds.length - 1] += Math.max(0, driveSeconds - sumLegs);
    }

    let currentTime = new Date(departure.getTime());
    const stops: SolverPlannedStop[] = [];
    const segments: SolverPlannedSegment[] = [];

    for (let idx = 0; idx < people.length; idx++) {
      const person = people[idx];
      const dwellUntil = new Date(currentTime.getTime() + pickupWaitMinutes * 60_000);
      const nextName = idx + 1 < people.length ? people[idx + 1].employeeName : officeName;
      const legSec = legSeconds[idx] ?? Math.round(route.durationSeconds / people.length);
      const legDistanceMeters = legs[idx]?.distanceMeters ?? Math.round(route.distanceMeters / people.length);
      const legArrival = new Date(dwellUntil.getTime() + legSec * 1000);

      stops.push({
        sequence: idx + 1,
        name: person.employeeName,
        address: person.pickupAddress,
        matchedAddress: person.matchedAddress,
        employeeId: person.employeeId,
        employeeCode: person.employeeCode,
        phoneNumber: person.phoneNumber,
        gender: person.gender,
        email: person.email,
        department: person.department,
        lat: person.coord.lat,
        lng: person.coord.lng,
        eta: formatClock(currentTime),
        etaIso: currentTime.toISOString(),
        dwellUntil: formatClock(dwellUntil),
        dwellUntilIso: dwellUntil.toISOString(),
        dwellSeconds: stopDwellSeconds,
        nextStop: nextName,
        travelToNextMinutes: Number((legSec / 60).toFixed(1)),
        distanceToNextKm: Number((legDistanceMeters / 1000).toFixed(2)),
        arrivalAtNext: formatClock(legArrival),
        officeDistanceKm: person.officeDistanceKm,
        outOfRadius: person.outOfRadius,
        boardingOtp: generate4DigitOtp(),
      });

      segments.push({
        from: person.employeeName,
        to: nextName,
        depart: formatClock(dwellUntil),
        arrive: formatClock(legArrival),
        minutes: Number((legSec / 60).toFixed(1)),
        distanceKm: Number((legDistanceMeters / 1000).toFixed(2)),
      });

      currentTime = legArrival;
    }

    const meetsDeadline = arrival.getTime() <= config.loginTime.getTime();
    const meetsBuffer = arrival.getTime() <= targetArrival.getTime();
    const maxRideMin = Number(config.maxRideMinutes);
    const totalRideMinutes = (arrival.getTime() - departure.getTime()) / 60_000;
    const exceedsMaxRide = Number.isFinite(maxRideMin) && maxRideMin > 0 && totalRideMinutes > maxRideMin;
    const detours = calculatePassengerDetours(people, officeCoord, 'LOGIN');
    const safetyCompliant = isSequenceSafetyCompliant(people, {
      isNightShift: config.isNightShift,
      isLogout: false,
      hasEscort: config.hasEscort,
    });
    const { cabType, driverPayout, corporateRevenue, projectedMargin } = resolveCabPricing(
      route.distanceKm,
      group.length,
      effectivePricing,
      fleetUsed,
    );

    return {
      departureDate: departure,
      cabTypeName: cabType.name,
      option: {
        index,
        candidateType,
        title,
        tag,
        description,
        distanceKm: route.distanceKm,
        driveMinutes: Number((driveSeconds / 60).toFixed(1)),
        departure: formatClock(departure),
        arrival: formatClock(arrival),
        departureDateTime: departure.toISOString(),
        driverStart: `${firstStop.employeeName} - ${firstStop.pickupAddress}`,
        sequence: [...people.map((p) => p.employeeName), officeName].join(' -> '),
        stops,
        segments,
        path: route.decodedPath,
        status: meetsDeadline ? 'Meets deadline' : 'Misses deadline',
        exceedsMaxRide,
        bufferStatus: meetsBuffer ? 'Meets buffer' : 'Misses buffer',
        timeSource: route.isRealRoad ? 'Google Routes traffic aware' : 'High-fidelity road factor fallback',
        driverPayout,
        corporateRevenue,
        projectedMargin,
        averageIdf: detours.averageIdf,
        maxIdf: detours.maxIdf,
        safetyCompliant,
        score: 0,
        isRecommended: index === 0,
        recommendationReason: '',
        googleMapsUrl: buildGoogleMapsDirectionUrl(
          firstStop.coord,
          officeCoord,
          people.slice(1).map((p) => p.coord),
          Boolean(config.avoidTolls),
        ),
        deltaVsBest: { kmDelta: 0, minDelta: 0, pctDelta: 0 },
      },
    };
  };

  const candidateTasks = [
    buildLoginCandidate(
      primaryOrder,
      0,
      'BEST_ROUTE',
      'Primary Dispatch Route',
      'Optimal Sequence',
      'Exact TSP pickup sequence minimizing vehicle distance, backtracking, and traffic-aware ETA.',
    ),
  ];

  if (paretoAlt) {
    candidateTasks.push(
      buildLoginCandidate(
        paretoAlt.orderedPassengers,
        1,
        'ALTERNATIVE_ROUTE',
        'Alternative Route',
        'Alternate Sequence',
        'Pareto alternative pickup sequence balancing passenger ride time and road corridor.',
      ),
    );
  }

  const built = await Promise.all(candidateTasks);
  if (built.length > 1) {
    const a = built[0].option;
    const b = built[1].option;
    const sameOrder = a.sequence === b.sequence;
    if (
      sameOrder &&
      Math.abs(a.distanceKm - b.distanceKm) <= 0.2 &&
      Math.abs(a.driveMinutes - b.driveMinutes) <= 2
    ) {
      b.isEquivalent = true;
      b.tag = 'Matches Primary Path';
    }
  }

  const maxCap = Math.max(
    config.cabCapacity || 4,
    ...effectivePricing.cabTypes.map((c) => c.capacity),
  );
  const scoredOptions = scoreSolverCandidates(
    built.map((b) => b.option),
    maxCap,
    group.length,
  );
  const selectedRouteIndex = Math.max(
    0,
    scoredOptions.findIndex((o) => o.isRecommended),
  );
  const best = scoredOptions[selectedRouteIndex] || scoredOptions[0];
  const bestBuilt = built[selectedRouteIndex] || built[0];

  fleetUsed[bestBuilt.cabTypeName] = (fleetUsed[bestBuilt.cabTypeName] || 0) + 1;

  return {
    cab: cabNumber,
    direction: 'LOGIN',
    office: { name: officeName, lat: officeCoord.lat, lng: officeCoord.lng },
    requiredArrival: formatClock(config.loginTime),
    requiredArrivalDateTime: config.loginTime.toISOString(),
    departureDateTime: best.departureDateTime,
    dwellSeconds: stopDwellSeconds,
    cabType: bestBuilt.cabTypeName || 'vehicle',
    driverPayout: best.driverPayout,
    corporateRevenue: best.corporateRevenue,
    projectedMargin: best.projectedMargin,
    driverStart: best.driverStart,
    sequence: best.sequence,
    stops: best.stops,
    segments: best.segments,
    departure: best.departure,
    arrival: best.arrival,
    distanceKm: best.distanceKm,
    driveMinutes: best.driveMinutes,
    status: best.status,
    bufferStatus: best.bufferStatus,
    timeSource: best.timeSource,
    path: best.path,
    averageIdf: best.averageIdf,
    maxIdf: best.maxIdf,
    safetyCompliant: best.safetyCompliant,
    escortRequired: !best.safetyCompliant,
    googleMapsUrl: best.googleMapsUrl,
    selectedRouteIndex,
    routeOptions: scoredOptions,
    _departureSort: bestBuilt.departureDate,
  };
}

/**
 * LOGOUT itinerary for one cab: departs the office at the shift logout time (`config.loginTime`
 * carries the logout anchor) and drops employees outward (nearest-first to farthest home),
 * optimizing sequence with exact TSP / 2-Opt, Pareto alternative evaluation, and night-shift safety.
 */
export async function solveLogoutCabRoute(
  cabNumber: number,
  group: EmployeeRecord[],
  officeName: string,
  officeCoord: RouteCoord,
  config: SolverConfig,
  routesAdapter: GoogleRoutesV2Adapter,
  pricingConfig: PricingConfig = DEFAULT_PRICING_CONFIG,
  fleetUsed: Record<string, number> = {},
): Promise<SolverCalculatedRoute> {
  const pickupWaitMinutes = Math.min(Math.max(Number(config.pickupWaitMinutes) || 5, 1), 10);
  const dropDwellSeconds = Math.round(pickupWaitMinutes * 60);
  const departure = new Date(config.loginTime.getTime());
  const options: RouteRequestOptions = {
    routingPreference: config.routingPreference || 'TRAFFIC_UNAWARE',
    avoidTolls: config.avoidTolls,
    avoidHighways: config.avoidHighways,
  };
  const effectivePricing = config.pricingConfig || pricingConfig || DEFAULT_PRICING_CONFIG;

  const primarySeqResult = optimizeClusterSequence(group, officeCoord, {
    direction: 'LOGOUT',
    objective: 'MIN_DISTANCE',
    isNightShift: config.isNightShift,
    hasEscort: config.hasEscort,
  });
  const primaryOrder = primarySeqResult.orderedPassengers;
  const paretoAlt = findParetoAlternativeSequence(group, officeCoord, [primaryOrder], {
    direction: 'LOGOUT',
    isNightShift: config.isNightShift,
    hasEscort: config.hasEscort,
  });

  const buildLogoutCandidate = async (
    people: EmployeeRecord[],
    index: number,
    candidateType: 'BEST_ROUTE' | 'ALTERNATIVE_ROUTE',
    title: string,
    tag: string,
    description: string,
  ): Promise<{ option: SolverRouteOption; cabTypeName: string }> => {
    const last = people[people.length - 1];
    const route = await routesAdapter.computeRoute(
      officeCoord,
      people.slice(0, -1).map((p) => p.coord),
      last.coord,
      departure,
      options,
    );

    const legs = Array.isArray(route.legs) ? route.legs : [];
    const legSeconds = people.map(
      (_, i) => Number(legs[i]?.durationSeconds) || Math.round(route.durationSeconds / people.length),
    );
    const sumLegs = legSeconds.reduce((a, b) => a + b, 0);
    if (legSeconds.length > 0) legSeconds[legSeconds.length - 1] += Math.max(0, route.durationSeconds - sumLegs);

    const stops: SolverPlannedStop[] = [];
    const segments: SolverPlannedSegment[] = [];
    let clock = new Date(departure.getTime());
    let fromName = officeName;

    for (let idx = 0; idx < people.length; idx++) {
      const person = people[idx];
      const legSec = legSeconds[idx];
      const legDistanceMeters = legs[idx]?.distanceMeters ?? Math.round(route.distanceMeters / people.length);
      const arrive = new Date(clock.getTime() + legSec * 1000);
      const handOverUntil = new Date(arrive.getTime() + dropDwellSeconds * 1000);
      const next = people[idx + 1];

      segments.push({
        from: fromName,
        to: person.employeeName,
        depart: formatClock(clock),
        arrive: formatClock(arrive),
        minutes: Number((legSec / 60).toFixed(1)),
        distanceKm: Number((legDistanceMeters / 1000).toFixed(2)),
      });

      stops.push({
        sequence: idx + 1,
        name: person.employeeName,
        address: person.pickupAddress,
        matchedAddress: person.matchedAddress,
        employeeId: person.employeeId,
        employeeCode: person.employeeCode,
        phoneNumber: person.phoneNumber,
        gender: person.gender,
        email: person.email,
        department: person.department,
        lat: person.coord.lat,
        lng: person.coord.lng,
        eta: formatClock(arrive),
        etaIso: arrive.toISOString(),
        dwellUntil: formatClock(handOverUntil),
        dwellUntilIso: handOverUntil.toISOString(),
        dwellSeconds: dropDwellSeconds,
        nextStop: next ? next.employeeName : 'End of route',
        travelToNextMinutes: next ? Number(((legSeconds[idx + 1] ?? 0) / 60).toFixed(1)) : 0,
        distanceToNextKm: next ? Number((((legs[idx + 1]?.distanceMeters ?? 0) as number) / 1000).toFixed(2)) : 0,
        arrivalAtNext: next
          ? formatClock(new Date(handOverUntil.getTime() + (legSeconds[idx + 1] ?? 0) * 1000))
          : '',
        officeDistanceKm: person.officeDistanceKm,
        outOfRadius: person.outOfRadius,
      });

      clock = handOverUntil;
      fromName = person.employeeName;
    }

    const arrival = clock;
    const maxRideMin = Number(config.maxRideMinutes);
    const totalRideMinutes = (arrival.getTime() - departure.getTime()) / 60_000;
    const exceedsMaxRide = Number.isFinite(maxRideMin) && maxRideMin > 0 && totalRideMinutes > maxRideMin;
    const detours = calculatePassengerDetours(people, officeCoord, 'LOGOUT');
    const safetyCompliant = isSequenceSafetyCompliant(people, {
      isNightShift: config.isNightShift,
      isLogout: true,
      hasEscort: config.hasEscort,
    });
    const { cabType, driverPayout, corporateRevenue, projectedMargin } = resolveCabPricing(
      route.distanceKm,
      group.length,
      effectivePricing,
      fleetUsed,
    );

    return {
      cabTypeName: cabType.name,
      option: {
        index,
        candidateType,
        title,
        tag,
        description,
        distanceKm: route.distanceKm,
        driveMinutes: Number((route.durationSeconds / 60).toFixed(1)),
        departure: formatClock(departure),
        arrival: formatClock(arrival),
        departureDateTime: departure.toISOString(),
        driverStart: `${officeName} (office departure)`,
        sequence: [officeName, ...people.map((p) => p.employeeName)].join(' -> '),
        stops,
        segments,
        path: route.decodedPath,
        status: 'Meets deadline',
        exceedsMaxRide,
        bufferStatus: 'Meets buffer',
        timeSource: route.isRealRoad ? 'Google Routes traffic aware' : 'High-fidelity road factor fallback',
        driverPayout,
        corporateRevenue,
        projectedMargin,
        averageIdf: detours.averageIdf,
        maxIdf: detours.maxIdf,
        safetyCompliant,
        score: 0,
        isRecommended: index === 0,
        recommendationReason: '',
        googleMapsUrl: buildGoogleMapsDirectionUrl(
          officeCoord,
          last.coord,
          people.slice(0, -1).map((p) => p.coord),
          Boolean(config.avoidTolls),
        ),
        deltaVsBest: { kmDelta: 0, minDelta: 0, pctDelta: 0 },
      },
    };
  };

  const candidateTasks = [
    buildLogoutCandidate(
      primaryOrder,
      0,
      'BEST_ROUTE',
      'Primary Dispatch Route',
      'Optimal Office-Outward Sequence',
      'Departs office hub and drops commuters outward minimizing distance and detour.',
    ),
  ];

  if (paretoAlt) {
    candidateTasks.push(
      buildLogoutCandidate(
        paretoAlt.orderedPassengers,
        1,
        'ALTERNATIVE_ROUTE',
        'Alternative Route',
        'Alternate Drop Sequence',
        'Pareto alternative office-to-home dropoff sequence balancing commuter ride times.',
      ),
    );
  }

  const built = await Promise.all(candidateTasks);
  if (built.length > 1) {
    const a = built[0].option;
    const b = built[1].option;
    if (
      a.sequence === b.sequence &&
      Math.abs(a.distanceKm - b.distanceKm) <= 0.2 &&
      Math.abs(a.driveMinutes - b.driveMinutes) <= 2
    ) {
      b.isEquivalent = true;
      b.tag = 'Matches Primary Path';
    }
  }

  const maxCap = Math.max(
    config.cabCapacity || 4,
    ...effectivePricing.cabTypes.map((c) => c.capacity),
  );
  const scoredOptions = scoreSolverCandidates(
    built.map((b) => b.option),
    maxCap,
    group.length,
  );
  const selectedRouteIndex = Math.max(
    0,
    scoredOptions.findIndex((o) => o.isRecommended),
  );
  const best = scoredOptions[selectedRouteIndex] || scoredOptions[0];
  const bestBuilt = built[selectedRouteIndex] || built[0];

  fleetUsed[bestBuilt.cabTypeName] = (fleetUsed[bestBuilt.cabTypeName] || 0) + 1;

  return {
    cab: cabNumber,
    direction: 'LOGOUT',
    office: { name: officeName, lat: officeCoord.lat, lng: officeCoord.lng },
    requiredArrival: formatClock(departure),
    requiredArrivalDateTime: departure.toISOString(),
    departureDateTime: departure.toISOString(),
    dwellSeconds: dropDwellSeconds,
    cabType: bestBuilt.cabTypeName || 'vehicle',
    driverPayout: best.driverPayout,
    corporateRevenue: best.corporateRevenue,
    projectedMargin: best.projectedMargin,
    driverStart: best.driverStart,
    sequence: best.sequence,
    stops: best.stops,
    segments: best.segments,
    departure: best.departure,
    arrival: best.arrival,
    distanceKm: best.distanceKm,
    driveMinutes: best.driveMinutes,
    status: best.status,
    bufferStatus: best.bufferStatus,
    timeSource: best.timeSource,
    path: best.path,
    averageIdf: best.averageIdf,
    maxIdf: best.maxIdf,
    safetyCompliant: best.safetyCompliant,
    escortRequired: !best.safetyCompliant,
    googleMapsUrl: best.googleMapsUrl,
    selectedRouteIndex,
    routeOptions: scoredOptions,
    _departureSort: departure,
  };
}
