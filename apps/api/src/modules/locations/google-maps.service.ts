import { setBounded } from '../../common/utils/bounded-map';
import { Injectable, Logger } from '@nestjs/common';
import * as https from 'https';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface VerifiedRouteSelection {
  distanceMeters?: number;
  summary?: string;
}

interface VerifiedRouteCandidate {
  distanceMeters: number;
  durationSeconds: number;
  routeDescription?: string;
}

export interface VerifiedRoadDistance {
  distanceMeters: number;
  durationSeconds: number;
  routeDescription?: string;
  /** Recorded on quotes for audit (PRD 6): traffic-unaware default, or traffic-aware when matching a traffic-aware alternative. */
  routingPreference: 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE';
  source: 'GOOGLE_ROUTES' | 'GOOGLE_ROUTES_FALLBACK';
}

/** Thrown when a trustworthy road distance cannot be obtained; never price on a guess. */
export class RouteUnavailableError extends Error {
  constructor(
    public readonly reason: 'NO_API_KEY' | 'MAPS_ERROR' | 'NO_ROUTE' | 'INVALID_COORDINATES',
    message: string,
  ) {
    super(message);
    this.name = 'RouteUnavailableError';
  }
}

export interface RoadRouteResult {
  distanceKm: number;
  distanceMeters: number;
  durationMinutes: number;
  durationSeconds: number;
  routeDescription?: string;
  encodedPolyline?: string;
  isRealRoad: boolean;
}

export interface DriverEtaResult {
  etaMinutes: number;
  /** Unrounded duration (s) when Google returned one; ranking uses it (etaMinutes is for display). */
  durationSeconds?: number;
  distanceKm: number;
  isRealRoad: boolean;
}

/** Upper bound per in-process Maps cache (entries); oldest are evicted first. */
const MAPS_CACHE_MAX = 5000;

@Injectable()
export class GoogleMapsService {
  private readonly logger = new Logger(GoogleMapsService.name);
  private readonly apiKey: string;
  private readonly routeCache = new Map<string, { result: RoadRouteResult; expiresAt: number }>();
  private readonly verifiedRouteCache = new Map<
    string,
    { routes: VerifiedRouteCandidate[]; expiresAt: number }
  >();
  private readonly CACHE_TTL_MS = 60 * 60 * 1000; // 1 Hour in-memory cache

  // Driver->pickup ETA matrix: short cache (traffic changes) + circuit breaker for quota/outages
  private readonly etaCache = new Map<string, { result: DriverEtaResult; expiresAt: number }>();
  private readonly ETA_CACHE_TTL_MS = 2 * 60 * 1000;
  private readonly MATRIX_TIMEOUT_MS = 1500;
  private matrixFailures: number[] = [];
  private circuitOpenUntil = 0;

  private static warnedNoKey = false;
  private static shared: GoogleMapsService | null = null;

  /**
   * Process-wide instance for code paths without DI. Never construct one per request: each instance
   * has its own (empty) caches, so per-request instances repeat paid Routes API calls.
   */
  static sharedInstance(): GoogleMapsService {
    if (!GoogleMapsService.shared) GoogleMapsService.shared = new GoogleMapsService();
    return GoogleMapsService.shared;
  }

  constructor() {
    // Key comes only from the environment; without it every Maps call falls back to estimates.
    this.apiKey = process.env.GOOGLE_MAPS_API_KEY ?? '';
    if (!this.apiKey && process.env.NODE_ENV !== 'test' && !GoogleMapsService.warnedNoKey) {
      GoogleMapsService.warnedNoKey = true;
       
      console.warn('[GoogleMapsService] GOOGLE_MAPS_API_KEY is not set; using offline distance/traffic estimates');
    }
  }

  /**
   * Batched traffic-aware driver->pickup ETA for many drivers in ONE Routes API call.
   * Never throws: every origin without a valid route gets the road-factor estimate.
   * Result array is index-aligned with `origins`.
   */
  async computeDriverEtaMatrix(origins: LatLng[], destination: LatLng): Promise<DriverEtaResult[]> {
    const results: (DriverEtaResult | null)[] = origins.map(() => null);
    const keyOf = (o: LatLng) =>
      `${Number(o.latitude).toFixed(3)},${Number(o.longitude).toFixed(3)}->${Number(destination.latitude).toFixed(3)},${Number(destination.longitude).toFixed(3)}`;

    const now = Date.now();
    const pending: number[] = [];
    origins.forEach((o, i) => {
      const cached = this.etaCache.get(keyOf(o));
      if (cached && cached.expiresAt > now) results[i] = cached.result;
      else pending.push(i);
    });

    if (pending.length > 0 && this.apiKey && now >= this.circuitOpenUntil) {
      try {
        const payload = JSON.stringify({
          origins: pending.map((i) => ({
            waypoint: { location: { latLng: { latitude: Number(origins[i].latitude), longitude: Number(origins[i].longitude) } } },
          })),
          destinations: [
            { waypoint: { location: { latLng: { latitude: Number(destination.latitude), longitude: Number(destination.longitude) } } } },
          ],
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
        });
        const elements = await this.postJson(
          'routes.googleapis.com',
          '/distanceMatrix/v2:computeRouteMatrix',
          payload,
          {
            'X-Goog-Api-Key': this.apiKey,
            'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,condition',
          },
          this.MATRIX_TIMEOUT_MS,
        );
        for (const el of Array.isArray(elements) ? elements : []) {
          if (el?.condition && el.condition !== 'ROUTE_EXISTS') continue;
          const idx = pending[Number(el?.originIndex ?? -1)];
          if (idx === undefined) continue;
          const seconds = el.duration ? parseFloat(String(el.duration).replace('s', '')) : NaN;
          const meters = Number(el.distanceMeters);
          if (!Number.isFinite(seconds) || !Number.isFinite(meters)) continue;
          const result: DriverEtaResult = {
            etaMinutes: Math.max(1, Math.round(seconds / 60)),
            durationSeconds: seconds,
            distanceKm: Number((meters / 1000).toFixed(2)),
            isRealRoad: true,
          };
          results[idx] = result;
          setBounded(this.etaCache, keyOf(origins[idx]), { result, expiresAt: now + this.ETA_CACHE_TTL_MS }, MAPS_CACHE_MAX);
        }
        this.matrixFailures = [];
      } catch (err: any) {
        this.recordMatrixFailure(err);
      }
    }

    return results.map((r, i) => {
      if (r) return r;
      const fb = this.calculateFallbackRoadRoute(
        Number(origins[i].latitude),
        Number(origins[i].longitude),
        Number(destination.latitude),
        Number(destination.longitude),
      );
      return { etaMinutes: fb.durationMinutes, distanceKm: fb.distanceKm, isRealRoad: false };
    });
  }

  /** True when a Google Maps API key is configured (traffic-aware calls are possible). */
  hasApiKey(): boolean {
    return !!this.apiKey;
  }

  /**
   * Traffic-aware multi-stop route duration for a future departure (Routes API computeRoutes).
   * `waypoints` = [origin, ...intermediates, destination] (min 2, max 27).
   * Returns both the traffic-predicted duration and the traffic-free static duration so callers
   * can derive the congestion delay. THROWS on missing key, HTTP error, timeout or empty route;
   * callers own the fallback policy.
   */
  async computeTrafficAwareRoute(
    waypoints: LatLng[],
    departureTime: Date | undefined,
    timeoutMs: number = 3000,
  ): Promise<{ durationSeconds: number; staticDurationSeconds: number; distanceMeters: number }> {
    if (!this.apiKey) throw new Error('GOOGLE_MAPS_API_KEY not configured');
    if (waypoints.length < 2) throw new Error('At least 2 waypoints are required');
    if (waypoints.length > 27) throw new Error('Routes API supports at most 25 intermediates');

    const toWaypoint = (p: LatLng) => ({
      location: { latLng: { latitude: Number(p.latitude), longitude: Number(p.longitude) } },
    });

    const body: Record<string, unknown> = {
      origin: toWaypoint(waypoints[0]),
      destination: toWaypoint(waypoints[waypoints.length - 1]),
      intermediates: waypoints.slice(1, -1).map(toWaypoint),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
      trafficModel: 'BEST_GUESS',
    };
    // Routes API rejects past departure times; omitting it means "depart now".
    if (departureTime && departureTime.getTime() > Date.now() + 60_000) {
      body.departureTime = departureTime.toISOString();
    }

    const response = await this.postJson(
      'routes.googleapis.com',
      '/directions/v2:computeRoutes',
      JSON.stringify(body),
      {
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters',
      },
      timeoutMs,
    );

    const route = response?.routes?.[0];
    const parseSec = (v: unknown) => (v ? parseFloat(String(v).replace('s', '')) : NaN);
    const durationSeconds = parseSec(route?.duration);
    const staticDurationSeconds = parseSec(route?.staticDuration);
    const distanceMeters = Number(route?.distanceMeters);
    if (!Number.isFinite(durationSeconds) || !Number.isFinite(distanceMeters)) {
      throw new Error('Routes API returned no usable route');
    }
    return {
      durationSeconds: Math.round(durationSeconds),
      staticDurationSeconds: Math.round(
        Number.isFinite(staticDurationSeconds) ? staticDurationSeconds : durationSeconds,
      ),
      distanceMeters,
    };
  }

  /** True when a Google key is configured and the matrix circuit breaker is closed. */
  isRouteMatrixAvailable(): boolean {
    return !!this.apiKey && !this.isCircuitOpen();
  }

  /**
   * Raw Routes API computeRouteMatrix call (one request, caller handles chunking to
   * Google's element limits). Returns the response elements as-is. Throws on HTTP or
   * network failure and feeds the shared circuit breaker. `departureTime` must be in the
   * future for TRAFFIC_AWARE routing; pass undefined to use "now".
   */
  async computeRouteMatrixElements(
    origins: LatLng[],
    destinations: LatLng[],
    departureTime?: Date,
    options: {
      routingPreference?: 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE' | 'TRAFFIC_AWARE_OPTIMAL';
      avoidTolls?: boolean;
      avoidHighways?: boolean;
    } = {},
    timeoutMs = 10_000,
  ): Promise<
    { originIndex?: number; destinationIndex?: number; duration?: string; distanceMeters?: number; condition?: string }[]
  > {
    if (!this.apiKey) throw new Error('GOOGLE_MAPS_API_KEY not configured');
    if (this.isCircuitOpen()) throw new Error('Route matrix circuit breaker is open');
    const wp = (p: LatLng) => ({
      waypoint: { location: { latLng: { latitude: Number(p.latitude), longitude: Number(p.longitude) } } },
    });
    const payload = JSON.stringify({
      origins: origins.map(wp),
      destinations: destinations.map(wp),
      travelMode: 'DRIVE',
      routingPreference: options.routingPreference ?? 'TRAFFIC_AWARE',
      routeModifiers: {
        avoidTolls: options.avoidTolls ?? false,
        avoidHighways: options.avoidHighways ?? false,
      },
      ...(departureTime ? { departureTime: departureTime.toISOString() } : {}),
    });
    try {
      const elements = await this.postJson(
        'routes.googleapis.com',
        '/distanceMatrix/v2:computeRouteMatrix',
        payload,
        {
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,condition',
        },
        timeoutMs,
      );
      this.matrixFailures = [];
      return Array.isArray(elements) ? elements : [];
    } catch (err: any) {
      this.recordMatrixFailure(err);
      throw err;
    }
  }

  isCircuitOpen(): boolean {
    return Date.now() < this.circuitOpenUntil;
  }

  private recordMatrixFailure(err: Error): void {
    const now = Date.now();
    this.matrixFailures = this.matrixFailures.filter((t) => now - t < 60_000);
    this.matrixFailures.push(now);
    if (this.matrixFailures.length >= 5) {
      this.circuitOpenUntil = now + 120_000;
      this.matrixFailures = [];
      this.logger.warn(`[GoogleMapsService] Route matrix circuit OPEN for 120s after repeated failures (${err.message})`);
    } else {
      this.logger.warn(`[GoogleMapsService] Route matrix failed (${err.message}); using road-factor estimate`);
    }
  }

  /**
   * Picks the shortest valid route (lowest positive distanceMeters) from Google Routes API results.
   */
  private pickShortestRoute(routes: any[] | undefined): any | null {
    if (!Array.isArray(routes) || routes.length === 0) return null;
    let shortest: any = null;
    let shortestMeters = Number.POSITIVE_INFINITY;
    for (const r of routes) {
      const m = Number(r?.distanceMeters ?? 0);
      if (Number.isFinite(m) && m > 0 && m < shortestMeters) {
        shortestMeters = m;
        shortest = r;
      }
    }
    return shortest ?? routes[0];
  }

  /**
   * Road distance for PRICING. Unlike computeRoadRoute this never estimates: it throws
   * RouteUnavailableError when there is no API key, Google errors or times out, or no drivable
   * route exists, so callers can refuse to price instead of inventing a distance.
   * Uses TRAFFIC_UNAWARE + avoidTolls: true + computeAlternativeRoutes: true and always selects
   * the SHORTEST toll-free driving route to the destination (falling back to standard routes only
   * if no toll-free path exists).
   */
  private normalizeRouteSummary(summary?: string): string {
    return (summary ?? '')
      .trim()
      .toLowerCase()
      .replace(/^via\s+/i, '')
      .replace(/\s+/g, ' ');
  }

  private hasSelectionHint(selection?: VerifiedRouteSelection): boolean {
    if (!selection) return false;
    const dist = Number(selection.distanceMeters ?? 0);
    const hasDist = Number.isFinite(dist) && dist > 0;
    const hasSummary = this.normalizeRouteSummary(selection.summary).length > 0;
    return hasDist || hasSummary;
  }

  private summaryMatchTier(candidateDesc: string | undefined, targetNormSummary: string): number {
    if (!targetNormSummary) return 0;
    const candNorm = this.normalizeRouteSummary(candidateDesc);
    if (!candNorm) return 0;
    if (candNorm === targetNormSummary) return 2;
    if (candNorm.includes(targetNormSummary) || targetNormSummary.includes(candNorm)) return 1;

    // Handle mixed/localized road connectors (e.g. "Inner Ring Rd और ..." vs "Inner Ring Rd and ...")
    const tokenize = (s: string) =>
      s
        .split(/[^a-z0-9]+/i)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && t !== 'via' && t !== 'and');
    const candTokens = new Set(tokenize(candNorm));
    const targetTokens = tokenize(targetNormSummary);
    if (candTokens.size === 0 || targetTokens.length === 0) return 0;
    const hits = targetTokens.filter((t) => candTokens.has(t)).length;
    const ratio = hits / Math.max(candTokens.size, targetTokens.length);
    return ratio >= 0.5 ? 1 : 0;
  }

  private matchSelectedRoute(
    candidates: VerifiedRouteCandidate[],
    selection: VerifiedRouteSelection,
    options: { allowDistanceOnlyWhenSummaryDiffers?: boolean } = {},
  ): VerifiedRouteCandidate | null {
    if (candidates.length === 0 || !this.hasSelectionHint(selection)) return null;

    const rawMeters = Number(selection.distanceMeters ?? 0);
    const targetMeters = Number.isFinite(rawMeters) && rawMeters > 0 ? Math.round(rawMeters) : null;
    const normSummary = this.normalizeRouteSummary(selection.summary);
    const toleranceMeters = targetMeters !== null ? Math.max(500, Math.round(targetMeters * 0.05)) : 0;

    const ranked: Array<{ candidate: VerifiedRouteCandidate; tier: number; diff: number }> = [];
    for (const candidate of candidates) {
      const diff = targetMeters !== null ? Math.abs(candidate.distanceMeters - targetMeters) : 0;
      const tier = this.summaryMatchTier(candidate.routeDescription, normSummary);

      if (targetMeters !== null && normSummary) {
        const withinTol = diff <= toleranceMeters;
        if (!withinTol) continue;
        const candHasSummary = this.normalizeRouteSummary(candidate.routeDescription).length > 0;
        const tightDistTol = Math.max(250, Math.round(targetMeters * 0.015));
        const strongMatch = tier >= 1 || !candHasSummary || (options.allowDistanceOnlyWhenSummaryDiffers && diff <= toleranceMeters);
        const nearExactFallback = options.allowDistanceOnlyWhenSummaryDiffers && diff <= tightDistTol;
        if (!strongMatch && !nearExactFallback) continue;
        ranked.push({ candidate, tier, diff });
      } else if (targetMeters !== null) {
        if (diff <= toleranceMeters) {
          ranked.push({ candidate, tier: 0, diff });
        }
      } else if (normSummary) {
        if (tier >= 1) {
          ranked.push({ candidate, tier, diff: 0 });
        }
      }
    }

    if (ranked.length === 0) return null;
    ranked.sort((a, b) => {
      if (b.tier !== a.tier) return b.tier - a.tier;
      if (a.diff !== b.diff) return a.diff - b.diff;
      return a.candidate.distanceMeters - b.candidate.distanceMeters;
    });
    return ranked[0].candidate;
  }

  private async fetchVerifiedRouteCandidates(
    oLat: number,
    oLng: number,
    dLat: number,
    dLng: number,
    routingPreference: 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE',
  ): Promise<VerifiedRouteCandidate[]> {
    // ~1 m precision: two quotes only share cached routes when they are the same points.
    const cacheKey = `verified:notoll:${routingPreference}:${oLat.toFixed(5)},${oLng.toFixed(5)}->${dLat.toFixed(5)},${dLng.toFixed(5)}`;
    const cached = this.verifiedRouteCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.routes;

    const queryRoutes = async (avoidTolls: boolean) =>
      this.postJson(
        'routes.googleapis.com',
        '/directions/v2:computeRoutes',
        JSON.stringify({
          origin: { location: { latLng: { latitude: oLat, longitude: oLng } } },
          destination: { location: { latLng: { latitude: dLat, longitude: dLng } } },
          travelMode: 'DRIVE',
          routingPreference,
          computeAlternativeRoutes: true,
          routeModifiers: {
            avoidTolls,
          },
        }),
        {
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.description',
        },
      );

    let responseData: any;
    try {
      responseData = await queryRoutes(true);
      if (!Array.isArray(responseData?.routes) || responseData.routes.length === 0) {
        responseData = await queryRoutes(false);
      }
    } catch (err: any) {
      this.logger.warn(`[GoogleMapsService] Verified route lookup (${routingPreference}) failed: ${err?.message ?? err}`);
      throw new RouteUnavailableError('MAPS_ERROR', 'Route distance service is temporarily unavailable.');
    }

    const candidates: VerifiedRouteCandidate[] = (Array.isArray(responseData?.routes) ? responseData.routes : [])
      .map((r: any) => ({
        distanceMeters: Math.round(Number(r?.distanceMeters ?? 0)),
        durationSeconds: r?.duration ? Math.round(parseFloat(String(r.duration).replace('s', ''))) : 0,
        routeDescription:
          typeof r?.description === 'string' && r.description.trim().length > 0 ? r.description.trim() : undefined,
      }))
      .filter((c: VerifiedRouteCandidate) => Number.isFinite(c.distanceMeters) && c.distanceMeters > 0);

    if (candidates.length > 0) {
      setBounded(
        this.verifiedRouteCache,
        cacheKey,
        { routes: candidates, expiresAt: Date.now() + this.CACHE_TTL_MS },
        MAPS_CACHE_MAX,
      );
    }
    return candidates;
  }

  async computeVerifiedRoadDistance(
    origin: LatLng,
    destination: LatLng,
    selection?: VerifiedRouteSelection,
  ): Promise<VerifiedRoadDistance> {
    const oLat = Number(origin.latitude);
    const oLng = Number(origin.longitude);
    const dLat = Number(destination.latitude);
    const dLng = Number(destination.longitude);
    if (![oLat, oLng, dLat, dLng].every(Number.isFinite)) {
      throw new RouteUnavailableError('INVALID_COORDINATES', 'Pickup and drop coordinates are invalid.');
    }
    if (!this.apiKey) {
      throw new RouteUnavailableError('NO_API_KEY', 'Route distance service is not configured.');
    }

    const unawareCandidates = await this.fetchVerifiedRouteCandidates(oLat, oLng, dLat, dLng, 'TRAFFIC_UNAWARE');
    if (unawareCandidates.length === 0) {
      throw new RouteUnavailableError('NO_ROUTE', 'No drivable route was found between pickup and drop.');
    }

    let pickedCandidate: VerifiedRouteCandidate | null = null;
    let pickedPreference: 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE' = 'TRAFFIC_UNAWARE';

    if (selection && this.hasSelectionHint(selection)) {
      // 1. Try matching against primary TRAFFIC_UNAWARE Google alternatives first (zero extra API calls).
      pickedCandidate = this.matchSelectedRoute(unawareCandidates, selection);

      // 2. Mobile alternative picker queries TRAFFIC_AWARE; check TRAFFIC_AWARE if the chosen alternative wasn't in TRAFFIC_UNAWARE.
      if (!pickedCandidate) {
        try {
          const awareCandidates = await this.fetchVerifiedRouteCandidates(oLat, oLng, dLat, dLng, 'TRAFFIC_AWARE');
          const awareMatch = this.matchSelectedRoute(awareCandidates, selection);
          if (awareMatch) {
            pickedCandidate = awareMatch;
            pickedPreference = 'TRAFFIC_AWARE';
          } else {
            pickedCandidate =
              this.matchSelectedRoute(unawareCandidates, selection, { allowDistanceOnlyWhenSummaryDiffers: true }) ??
              this.matchSelectedRoute(awareCandidates, selection, { allowDistanceOnlyWhenSummaryDiffers: true });
            if (pickedCandidate && awareCandidates.includes(pickedCandidate)) {
              pickedPreference = 'TRAFFIC_AWARE';
            }
          }
        } catch {
          // If TRAFFIC_AWARE lookup fails temporarily, allow bounded distance match on TRAFFIC_UNAWARE before shortest fallback.
          pickedCandidate = this.matchSelectedRoute(unawareCandidates, selection, {
            allowDistanceOnlyWhenSummaryDiffers: true,
          });
        }
      }
    }

    if (!pickedCandidate) {
      pickedCandidate = this.pickShortestRoute(unawareCandidates);
      pickedPreference = 'TRAFFIC_UNAWARE';
    }

    if (!pickedCandidate || !Number.isFinite(pickedCandidate.distanceMeters) || pickedCandidate.distanceMeters <= 0) {
      throw new RouteUnavailableError('NO_ROUTE', 'No drivable route was found between pickup and drop.');
    }

    return {
      distanceMeters: pickedCandidate.distanceMeters,
      durationSeconds: pickedCandidate.durationSeconds,
      routeDescription: pickedCandidate.routeDescription,
      routingPreference: pickedPreference,
      source: 'GOOGLE_ROUTES',
    };
  }

  /**
   * Computes the shortest toll-free road driving distance and traffic-aware ETA between two coordinates
   * using Google Routes API (New) with alternative routes enabled.
   *
   * Automatically falls back to high-fidelity road-factor calculation if API network call fails.
   */
  async computeRoadRoute(origin: LatLng, destination: LatLng): Promise<RoadRouteResult> {
    const originLat = Number(origin.latitude);
    const originLng = Number(origin.longitude);
    const destLat = Number(destination.latitude);
    const destLng = Number(destination.longitude);

    // Cache key rounded to ~100m (3 decimal places) for lightning-fast repeated queries
    const cacheKey = `notoll:${originLat.toFixed(3)},${originLng.toFixed(3)}->${destLat.toFixed(3)},${destLng.toFixed(3)}`;
    const cached = this.routeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    if (!this.apiKey) {
      return this.calculateFallbackRoadRoute(originLat, originLng, destLat, destLng);
    }

    try {
      const fetchRoutes = async (avoidTolls: boolean) =>
        this.postJson(
          'routes.googleapis.com',
          '/directions/v2:computeRoutes',
          JSON.stringify({
            origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
            destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
            computeAlternativeRoutes: true,
            routeModifiers: {
              avoidTolls,
            },
          }),
          {
            'X-Goog-Api-Key': this.apiKey,
            'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.description,routes.polyline.encodedPolyline',
          },
        );

      let responseData = await fetchRoutes(true);
      if (!Array.isArray(responseData?.routes) || responseData.routes.length === 0) {
        responseData = await fetchRoutes(false);
      }

      const topRoute = this.pickShortestRoute(responseData?.routes);
      if (topRoute) {
        const distanceMeters = Number(topRoute.distanceMeters || 0);
        const distanceKm = Number((distanceMeters / 1000).toFixed(2));
        const rawDurationSec = topRoute.duration ? parseFloat(topRoute.duration.replace('s', '')) : 0;
        const durationSeconds = Math.round(rawDurationSec);
        const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));

        const result: RoadRouteResult = {
          distanceKm,
          distanceMeters,
          durationMinutes,
          durationSeconds,
          routeDescription: topRoute.description,
          encodedPolyline: topRoute.polyline?.encodedPolyline,
          isRealRoad: true,
        };

        setBounded(this.routeCache, cacheKey, { result, expiresAt: Date.now() + this.CACHE_TTL_MS }, MAPS_CACHE_MAX);
        this.logger.debug(
          `[GoogleMapsService] Shortest toll-free route computed: ${distanceKm} km, ${durationMinutes} mins (via ${topRoute.description || 'Road'})`,
        );
        return result;
      }
    } catch (err: any) {
      this.logger.warn(`[GoogleMapsService] Google Routes API call failed (${err.message}). Using road-factor fallback.`);
    }

    // High-fidelity fallback: Haversine * 1.25 urban winding factor with ~30 km/h city speed
    return this.calculateFallbackRoadRoute(originLat, originLng, destLat, destLng);
  }

  /**
   * Computes the shortest driving route across 2+ ordered or waypoint-optimized coordinates
   * using Google Routes API v2 (`encodedPolyline` + distance + duration).
   */
  async computeOptimizedMultiStopRoute(points: LatLng[]): Promise<RoadRouteResult | null> {
    if (!Array.isArray(points) || points.length < 2) return null;
    if (points.length === 2) {
      return this.computeRoadRoute(points[0], points[1]);
    }
    const origin = points[0];
    const destination = points[points.length - 1];
    const intermediates = points.slice(1, -1);
    const cacheKey = `multi:${points.map((p) => `${Number(p.latitude).toFixed(3)},${Number(p.longitude).toFixed(3)}`).join('>')}`;
    const cached = this.routeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
    if (!this.apiKey) {
      return this.calculateFallbackRoadRoute(
        Number(origin.latitude),
        Number(origin.longitude),
        Number(destination.latitude),
        Number(destination.longitude),
      );
    }
    try {
      const responseData = await this.postJson(
        'routes.googleapis.com',
        '/directions/v2:computeRoutes',
        JSON.stringify({
          origin: { location: { latLng: { latitude: Number(origin.latitude), longitude: Number(origin.longitude) } } },
          destination: { location: { latLng: { latitude: Number(destination.latitude), longitude: Number(destination.longitude) } } },
          intermediates: intermediates.map((p) => ({
            location: { latLng: { latitude: Number(p.latitude), longitude: Number(p.longitude) } },
          })),
          optimizeWaypointOrder: intermediates.length > 1,
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
          computeAlternativeRoutes: false,
        }),
        {
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.description,routes.polyline.encodedPolyline',
        },
      );
      const topRoute = this.pickShortestRoute(responseData?.routes);
      if (topRoute) {
        const distanceMeters = Number(topRoute.distanceMeters || 0);
        const distanceKm = Number((distanceMeters / 1000).toFixed(2));
        const rawDurationSec = topRoute.duration ? parseFloat(topRoute.duration.replace('s', '')) : 0;
        const durationSeconds = Math.round(rawDurationSec);
        const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));
        const result: RoadRouteResult = {
          distanceKm,
          distanceMeters,
          durationMinutes,
          durationSeconds,
          routeDescription: topRoute.description,
          encodedPolyline: topRoute.polyline?.encodedPolyline,
          isRealRoad: true,
        };
        setBounded(this.routeCache, cacheKey, { result, expiresAt: Date.now() + this.CACHE_TTL_MS }, MAPS_CACHE_MAX);
        return result;
      }
    } catch (err: any) {
      this.logger.warn(`[GoogleMapsService] Multi-stop route failed (${err.message}).`);
    }
    return this.calculateFallbackRoadRoute(
      Number(origin.latitude),
      Number(origin.longitude),
      Number(destination.latitude),
      Number(destination.longitude),
    );
  }

  /**
   * Computes driver ETA and road distance to pickup location.
   */
  async computeDriverEta(driverLoc: LatLng, pickupLoc: LatLng): Promise<DriverEtaResult> {
    const route = await this.computeRoadRoute(driverLoc, pickupLoc);
    return {
      etaMinutes: route.durationMinutes,
      distanceKm: route.distanceKm,
      isRealRoad: route.isRealRoad,
    };
  }

  /**
   * High-accuracy fallback when offline or API limit reached.
   * Incorporates urban road winding factor (1.25x) and average traffic speed.
   */
  calculateFallbackRoadRoute(lat1: number, lon1: number, lat2: number, lon2: number): RoadRouteResult {
    const R = 6371; // Earth radius in km
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const straightDist = R * c;

    // Apply 1.25x road tortuosity factor to approximate actual road network
    const roadKm = Math.max(1, Number((straightDist * 1.25).toFixed(2)));
    const distanceMeters = Math.round(roadKm * 1000);

    // Assume average city traffic speed of ~25 km/h
    const durationMinutes = Math.max(2, Math.round((roadKm / 25) * 60));
    const durationSeconds = durationMinutes * 60;

    return {
      distanceKm: roadKm,
      distanceMeters,
      durationMinutes,
      durationSeconds,
      routeDescription: 'Estimated via Road Factor',
      isRealRoad: false,
    };
  }

  private postJson(
    hostname: string,
    path: string,
    payload: string,
    headers: Record<string, string>,
    totalTimeoutMs: number = 5000,
  ): Promise<any> {
    return new Promise((resolve, reject) => {
      // Hard wall-clock deadline (socket `timeout` alone only covers idle time)
      const deadline = setTimeout(() => {
        req.destroy(new Error(`Request exceeded ${totalTimeoutMs}ms`));
      }, totalTimeoutMs);
      deadline.unref();
      const done = <T>(fn: (v: T) => void) => (v: T) => {
        clearTimeout(deadline);
        fn(v);
      };
      resolve = done(resolve);
      reject = done(reject);

      const req = https.request(
        {
          hostname,
          path,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            ...headers,
          },
          timeout: 5000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
                resolve(JSON.parse(data));
              } else {
                reject(new Error(`HTTP ${res.statusCode}: ${data}`));
              }
            } catch (e) {
              reject(e);
            }
          });
        },
      );

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timed out'));
      });

      req.on('error', reject);
      req.write(payload);
      req.end();
    });
  }
}
