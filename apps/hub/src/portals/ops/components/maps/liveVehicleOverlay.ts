import { resolveVehicleModelKey, VehicleModelKey } from './vehicleModels';

export interface VehicleMapFix {
  latitude: number;
  longitude: number;
  heading?: number;
  lastSeenAt: string | null;
}

export interface RoadPoint {
  lat: number;
  lng: number;
}

export interface LiveVehicleOverlayUpdate {
  fix: VehicleMapFix | null;
  fixKey: string | null;
  source: 'GPS' | 'PICKUP' | null;
  fallbackHeading?: number | null;
  roadPath?: RoadPoint[] | null;
  category?: string | null;
  model?: string | null;
}

export interface LiveVehicleOverlay {
  update(value: LiveVehicleOverlayUpdate): void;
  destroy(): void;
}

const ICON_VIEW_SIZE = 144;
const ICON_DISPLAY_SIZE = 50;
const EARTH_RADIUS_METERS = 6_371_000;
const MIN_MOVEMENT_FOR_BEARING_METERS = 5;
const MAX_ROAD_SNAP_METERS = 60;
const MAX_ANIMATION_JUMP_METERS = 2_000;
const ANIMATION_DURATION_MS = 900;
const ICON_ROTATION_STEP_DEG = 2;

interface VehicleSilhouetteSpec {
  body: string;
  shadow: string;
  frontGlass: string;
  rearGlass: string;
  greenhouse: string;
  roof: string;
  sunroof: string;
  grille: string;
  hoodCreases: string;
  trunkLine: string;
  mirrors: string;
  tires: Array<{ x: number; y: number; w: number; h: number }>;
  headlights: string[];
  taillights: string[];
  /** Left-to-right metallic body shading stops for realistic 3D curvature. */
  bodyStops: [string, string, string, string, string];
  bodyEdge: string;
  roofStops: [string, string, string];
  hasRoofRails: boolean;
}

const VEHICLE_SILHOUETTES: Record<VehicleModelKey, VehicleSilhouetteSpec> = {
  suv: {
    shadow:
      'M72 11 C88 11 98 16 102 26 L104 45 Q105 53 105 68 L105 106 Q105 123 100 129 Q94 134 72 134 Q50 134 44 129 Q39 123 39 106 L39 68 Q39 53 40 45 L42 26 C46 16 56 11 72 11 Z',
    body: 'M72 13 C86 13 95 17 98 26 L100 44 Q101 52 101 66 L101 104 Q101 120 97 126 Q92 130 72 130 Q52 130 47 126 Q43 120 43 104 L43 66 Q43 52 44 44 L46 26 C49 17 58 13 72 13 Z',
    greenhouse:
      'M49 43 Q72 37 95 43 L96 64 L96 105 L93 118 Q72 122 51 118 L48 105 L48 64 Z',
    frontGlass: 'M49 43 Q72 37 95 43 L91 59 Q72 55 53 59 Z',
    roof: 'M53 59 Q72 56 91 59 L91 105 Q72 107 53 105 Z',
    sunroof: 'M57 64 Q72 62 87 64 L87 96 Q72 98 57 96 Z',
    rearGlass: 'M53 105 Q72 107 91 105 L93 118 Q72 121 51 118 Z',
    grille: 'M60 15 Q72 14 84 15 L82 18.5 Q72 19 62 18.5 Z',
    hoodCreases: 'M55 21 Q53 31 52 40 M89 21 Q91 31 92 40 M72 19 V36',
    trunkLine: 'M50 121 Q72 123 94 121',
    mirrors:
      'M44 45 L38 47 Q37 49 38.5 51.5 L44 50.5 Z M100 45 L106 47 Q107 49 105.5 51.5 L100 50.5 Z',
    tires: [
      { x: 41.8, y: 27, w: 2.5, h: 16 },
      { x: 99.7, y: 27, w: 2.5, h: 16 },
      { x: 41.8, y: 97, w: 2.5, h: 16 },
      { x: 99.7, y: 97, w: 2.5, h: 16 },
    ],
    headlights: [
      'M47 23 Q50 16.5 58 15.5 L57 19.5 Q51 20.5 48 25 Z',
      'M97 23 Q94 16.5 86 15.5 L87 19.5 Q93 20.5 96 25 Z',
    ],
    taillights: [
      'M46 122 Q51 126.5 59 127.5 L58 124.5 Q51 123.5 47 120 Z',
      'M98 122 Q93 126.5 85 127.5 L86 124.5 Q93 123.5 97 120 Z',
    ],
    bodyStops: ['#1b314b', '#335982', '#5b86b5', '#2c4f75', '#15273d'],
    bodyEdge: '#0f172a',
    roofStops: ['#264566', '#4a739e', '#233f5e'],
    hasRoofRails: true,
  },
  sedan: {
    shadow:
      'M72 11 C86 11 96 16 100 27 L102 45 Q103 53 103 68 L103 100 Q103 118 99 127 Q93 134 72 134 Q51 134 45 127 Q41 118 41 100 L41 68 Q41 53 42 45 L44 27 C48 16 58 11 72 11 Z',
    body: 'M72 13 C84 13 93 17 96 27 L98 44 Q99 52 99 66 L99 98 Q99 115 95 124 Q91 129 72 130 Q53 129 49 124 Q45 115 45 98 L45 66 Q45 52 46 44 L48 27 C51 17 60 13 72 13 Z',
    greenhouse:
      'M51 43 Q72 37 93 43 L94 64 L94 94 L91 112 Q72 117 53 112 L50 94 L50 64 Z',
    frontGlass: 'M51 43 Q72 37 93 43 L89 60 Q72 56 55 60 Z',
    roof: 'M55 60 Q72 57 89 60 L89 95 Q72 97 55 95 Z',
    sunroof: 'M59 64 Q72 62 85 64 L85 81 Q72 83 59 81 Z',
    rearGlass: 'M55 95 Q72 98 89 95 L91 111 Q72 116 53 111 Z',
    grille: 'M61 15 Q72 14 83 15 L81 18 Q72 18.5 63 18 Z',
    hoodCreases: 'M57 22 Q55 31 54 40 M87 22 Q89 31 90 40',
    trunkLine: 'M52 116 Q72 119 92 116',
    mirrors:
      'M46 46 L40.5 48 Q39.5 50 41 52 L46 51 Z M98 46 L103.5 48 Q104.5 50 103 52 L98 51 Z',
    tires: [
      { x: 43.8, y: 28, w: 2.4, h: 15 },
      { x: 97.8, y: 28, w: 2.4, h: 15 },
      { x: 43.8, y: 97, w: 2.4, h: 15 },
      { x: 97.8, y: 97, w: 2.4, h: 15 },
    ],
    headlights: [
      'M49 23 Q52 17 59 16 L58 20 Q53 21 50 25 Z',
      'M95 23 Q92 17 85 16 L86 20 Q91 21 94 25 Z',
    ],
    taillights: [
      'M48 122 Q53 126 60 127 L59 124 Q53 123 49 120 Z',
      'M96 122 Q91 126 84 127 L85 124 Q91 123 95 120 Z',
    ],
    bodyStops: ['#9aa6b5', '#dce3ec', '#ffffff', '#cfd8e3', '#8b97a7'],
    bodyEdge: '#1e293b',
    roofStops: ['#cbd5e1', '#f8fafc', '#cbd5e1'],
    hasRoofRails: false,
  },
  generic: {
    shadow:
      'M72 11 C86 11 96 16 100 26 L102 45 Q103 53 103 68 L103 102 Q103 119 98 128 Q93 134 72 134 Q51 134 46 128 Q41 119 41 102 L41 68 Q41 53 42 45 L44 26 C48 16 58 11 72 11 Z',
    body: 'M72 13 C84 13 93 17 96 26 L98 44 Q99 52 99 66 L99 101 Q99 117 95 125 Q91 130 72 130 Q53 130 49 125 Q45 117 45 101 L45 66 Q45 52 46 44 L48 26 C51 17 60 13 72 13 Z',
    greenhouse:
      'M50 43 Q72 37 94 43 L95 64 L95 97 L92 114 Q72 119 52 114 L49 97 L49 64 Z',
    frontGlass: 'M50 43 Q72 37 94 43 L90 60 Q72 56 54 60 Z',
    roof: 'M54 60 Q72 57 90 60 L90 98 Q72 100 54 98 Z',
    sunroof: 'M58 64 Q72 62 86 64 L86 85 Q72 87 58 85 Z',
    rearGlass: 'M54 98 Q72 100 90 98 L92 113 Q72 118 52 113 Z',
    grille: 'M61 15 Q72 14 83 15 L81 18 Q72 18.5 63 18 Z',
    hoodCreases: 'M56 22 Q54 31 53 40 M88 22 Q90 31 91 40',
    trunkLine: 'M51 118 Q72 120 93 118',
    mirrors:
      'M46 46 L40 48 Q39 50 40.5 52 L46 51 Z M98 46 L104 48 Q105 50 103.5 52 L98 51 Z',
    tires: [
      { x: 43.8, y: 28, w: 2.4, h: 15 },
      { x: 97.8, y: 28, w: 2.4, h: 15 },
      { x: 43.8, y: 97, w: 2.4, h: 15 },
      { x: 97.8, y: 97, w: 2.4, h: 15 },
    ],
    headlights: [
      'M48 23 Q51 17 59 16 L58 20 Q52 21 49 25 Z',
      'M96 23 Q93 17 85 16 L86 20 Q92 21 95 25 Z',
    ],
    taillights: [
      'M47 122 Q52 126 60 127 L59 124 Q52 123 48 120 Z',
      'M97 122 Q92 126 84 127 L85 124 Q92 123 96 120 Z',
    ],
    bodyStops: ['#5c6675', '#9aa4b2', '#e2e8f0', '#919ba9', '#525c6b'],
    bodyEdge: '#0f172a',
    roofStops: ['#8a95a5', '#cbd5e1', '#7d8898'],
    hasRoofRails: false,
  },
};

const iconUrlCache = new Map<string, string>();

export function normalizedHeading(heading?: number | null): number {
  if (typeof heading !== 'number' || !Number.isFinite(heading)) return 0;
  return ((Math.round(heading) % 360) + 360) % 360;
}

export function shortestTurnDeg(from: number, to: number): number {
  const diff = (((to - from) % 360) + 360) % 360;
  return diff > 180 ? diff - 360 : diff;
}

export function distanceBetweenPointsMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(aLat * rad) * Math.cos(bLat * rad) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingBetweenPoints(fromLat: number, fromLng: number, toLat: number, toLng: number): number | null {
  const radians = Math.PI / 180;
  const fromLatitude = fromLat * radians;
  const toLatitude = toLat * radians;
  const longitudeDelta = (toLng - fromLng) * radians;
  const y = Math.sin(longitudeDelta) * Math.cos(toLatitude);
  const x =
    Math.cos(fromLatitude) * Math.sin(toLatitude) -
    Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(longitudeDelta);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return null;
  return ((Math.atan2(y, x) / radians) % 360 + 360) % 360;
}

export function bearingBetweenFixes(from: VehicleMapFix, to: VehicleMapFix): number | null {
  return bearingBetweenPoints(from.latitude, from.longitude, to.latitude, to.longitude);
}

function pointAtDistanceAlongPath(path: RoadPoint[], targetMeters: number): RoadPoint | null {
  if (path.length === 0) return null;
  if (targetMeters <= 0 || path.length === 1) return path[0];
  let traversed = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const segLen = distanceBetweenPointsMeters(a.lat, a.lng, b.lat, b.lng);
    if (segLen < 1e-3) continue;
    if (traversed + segLen >= targetMeters) {
      const ratio = (targetMeters - traversed) / segLen;
      return {
        lat: a.lat + (b.lat - a.lat) * ratio,
        lng: a.lng + (b.lng - a.lng) * ratio,
      };
    }
    traversed += segLen;
  }
  return path[path.length - 1];
}

/**
 * Computes the forward road direction at the start of a road polyline, skipping
 * tiny (<6 m) curb-snap stubs so a parked/waiting vehicle faces straight down the road.
 */
export function roadHeadingAtStart(roadPath?: RoadPoint[] | null, lookaheadMeters = 25): number | null {
  if (!roadPath || roadPath.length < 2) return null;
  let totalLen = 0;
  let firstMeaningfulStart: RoadPoint = roadPath[0];
  let startOffset = 0;

  for (let i = 0; i < roadPath.length - 1; i++) {
    const segLen = distanceBetweenPointsMeters(
      roadPath[i].lat,
      roadPath[i].lng,
      roadPath[i + 1].lat,
      roadPath[i + 1].lng,
    );
    totalLen += segLen;
    if (startOffset === 0 && totalLen >= 6 && i > 0) {
      firstMeaningfulStart = roadPath[i];
      startOffset = totalLen - segLen;
      break;
    }
  }

  let cumulative = 0;
  for (let i = 0; i < roadPath.length - 1; i++) {
    cumulative += distanceBetweenPointsMeters(
      roadPath[i].lat,
      roadPath[i].lng,
      roadPath[i + 1].lat,
      roadPath[i + 1].lng,
    );
  }
  if (cumulative < 1) return null;

  const firstSegLen = distanceBetweenPointsMeters(
    roadPath[0].lat,
    roadPath[0].lng,
    roadPath[1].lat,
    roadPath[1].lng,
  );
  const origin = firstSegLen < 6 && cumulative > 12 ? firstMeaningfulStart : roadPath[0];
  const originOffset = origin === roadPath[0] ? 0 : startOffset;
  const ahead = pointAtDistanceAlongPath(roadPath, Math.min(cumulative, originOffset + lookaheadMeters));
  if (!ahead) return null;

  return bearingBetweenPoints(origin.lat, origin.lng, ahead.lat, ahead.lng);
}

/**
 * Projects a GPS coordinate onto the nearest segment of the Google Maps road polyline
 * and returns the forward road tangent heading if within `maxDistanceMeters`.
 */
export function roadHeadingNearPoint(
  point: RoadPoint,
  roadPath?: RoadPoint[] | null,
  maxDistanceMeters = MAX_ROAD_SNAP_METERS,
): { heading: number; distanceMeters: number } | null {
  if (!roadPath || roadPath.length < 2) return null;

  const refLatRad = (point.lat * Math.PI) / 180;
  const mPerDegLat = 111_320;
  const mPerDegLng = Math.max(1, 111_320 * Math.cos(refLatRad));

  let bestDistSq = Infinity;
  let bestSegIndex = -1;
  let bestProj: RoadPoint | null = null;

  for (let i = 0; i < roadPath.length - 1; i++) {
    const a = roadPath[i];
    const b = roadPath[i + 1];
    const ax = (a.lng - point.lng) * mPerDegLng;
    const ay = (a.lat - point.lat) * mPerDegLat;
    const bx = (b.lng - point.lng) * mPerDegLng;
    const by = (b.lat - point.lat) * mPerDegLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0;
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    const distSq = cx * cx + cy * cy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestSegIndex = i;
      bestProj = {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
      };
    }
  }

  const distanceMeters = Math.sqrt(bestDistSq);
  if (bestSegIndex < 0 || !bestProj || distanceMeters > maxDistanceMeters) return null;

  const remainingFromProj = pointAtDistanceAlongPath(
    [bestProj, ...roadPath.slice(bestSegIndex + 1)],
    20,
  );
  if (remainingFromProj) {
    const forwardDist = distanceBetweenPointsMeters(
      bestProj.lat,
      bestProj.lng,
      remainingFromProj.lat,
      remainingFromProj.lng,
    );
    if (forwardDist >= 2) {
      const heading = bearingBetweenPoints(
        bestProj.lat,
        bestProj.lng,
        remainingFromProj.lat,
        remainingFromProj.lng,
      );
      if (heading !== null) return { heading, distanceMeters };
    }
  }

  // Fallback at the very end of the polyline: use the incoming final segment bearing.
  for (let i = bestSegIndex; i >= 0; i--) {
    const heading = bearingBetweenPoints(
      roadPath[i].lat,
      roadPath[i].lng,
      roadPath[i + 1].lat,
      roadPath[i + 1].lng,
    );
    if (heading !== null) return { heading, distanceMeters };
  }
  return null;
}

export interface HeadingResolutionInput {
  fix: VehicleMapFix;
  source: 'GPS' | 'PICKUP';
  prevGpsFix: VehicleMapFix | null;
  lastResolvedHeading: number | null;
  fallbackHeading?: number | null;
  roadPath?: RoadPoint[] | null;
}

/**
 * Resolves a realistic, road-aligned compass heading (0..360 deg clockwise from North).
 * Handles pre-trip pickup orientation, backend missing-heading `0` placeholders,
 * stationary GPS jitter suppression, and Google Maps road-tangent alignment.
 */
export function resolveVehicleHeading({
  fix,
  source,
  prevGpsFix,
  lastResolvedHeading,
  fallbackHeading,
  roadPath,
}: HeadingResolutionInput): number {
  if (source === 'PICKUP') {
    const startRoadHeading = roadHeadingAtStart(roadPath);
    return normalizedHeading(fix.heading ?? startRoadHeading ?? fallbackHeading ?? 0);
  }

  const roadMatch = roadHeadingNearPoint(
    { lat: fix.latitude, lng: fix.longitude },
    roadPath,
    MAX_ROAD_SNAP_METERS,
  );

  const movedMeters = prevGpsFix
    ? distanceBetweenPointsMeters(prevGpsFix.latitude, prevGpsFix.longitude, fix.latitude, fix.longitude)
    : 0;
  const moveBearing =
    prevGpsFix && movedMeters >= MIN_MOVEMENT_FOR_BEARING_METERS
      ? bearingBetweenFixes(prevGpsFix, fix)
      : null;

  const rawHeading =
    typeof fix.heading === 'number' && Number.isFinite(fix.heading) && fix.heading >= 0
      ? ((fix.heading % 360) + 360) % 360
      : null;

  // Many GPS telemetry writers emit `heading: 0` when sensor bearing is unavailable.
  // Preserve `0` only if movement or road direction actually points North.
  let validGpsHeading = rawHeading;
  if (rawHeading === 0) {
    if (moveBearing !== null && Math.abs(shortestTurnDeg(0, moveBearing)) > 20) {
      validGpsHeading = null;
    } else if (moveBearing === null && roadMatch !== null && Math.abs(shortestTurnDeg(0, roadMatch.heading)) > 20) {
      validGpsHeading = null;
    }
  }

  if (moveBearing !== null) {
    if (roadMatch !== null && Math.abs(shortestTurnDeg(moveBearing, roadMatch.heading)) <= 55) {
      return normalizedHeading(roadMatch.heading);
    }
    return normalizedHeading(moveBearing);
  }

  if (validGpsHeading !== null) {
    if (
      roadMatch !== null &&
      roadMatch.distanceMeters <= 40 &&
      Math.abs(shortestTurnDeg(validGpsHeading, roadMatch.heading)) <= 35
    ) {
      return normalizedHeading(roadMatch.heading);
    }
    return normalizedHeading(validGpsHeading);
  }

  if (lastResolvedHeading !== null) {
    return normalizedHeading(lastResolvedHeading);
  }

  if (roadMatch !== null) {
    return normalizedHeading(roadMatch.heading);
  }

  return normalizedHeading(fallbackHeading ?? 0);
}

export function createVehicleSvg(profile: VehicleModelKey, heading: number): string {
  const s = VEHICLE_SILHOUETTES[profile];
  const [b0, b1, b2, b3, b4] = s.bodyStops;
  const [r0, r1, r2] = s.roofStops;
  const roofRails = s.hasRoofRails
    ? '<path d="M51.5 60 L51.5 106 M92.5 60 L92.5 106" fill="none" stroke="#e2e8f0" stroke-width="2" stroke-linecap="round"/><path d="M52.3 60.5 L52.3 105.5 M91.7 60.5 L91.7 105.5" fill="none" stroke="#475569" stroke-width="0.7" stroke-linecap="round"/>'
    : '';
  const tires = s.tires
    .map(
      (t) =>
        `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" rx="1.2" fill="#0f172a"/>`,
    )
    .join('');
  const headlights = s.headlights
    .map(
      (d) =>
        `<path d="${d}" fill="url(#headlight)" stroke="#fef9c3" stroke-opacity=".65" stroke-width=".5"/>`,
    )
    .join('');
  const taillights = s.taillights
    .map(
      (d) =>
        `<path d="${d}" fill="url(#taillight)" stroke="#7f1d1d" stroke-width=".55"/>`,
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_VIEW_SIZE}" height="${ICON_VIEW_SIZE}" viewBox="0 0 144 144">
    <defs>
      <linearGradient id="body" x1="0" x2="1" y1="0.15" y2="0.85">
        <stop offset="0" stop-color="${b0}"/>
        <stop offset=".22" stop-color="${b1}"/>
        <stop offset=".5" stop-color="${b2}"/>
        <stop offset=".78" stop-color="${b3}"/>
        <stop offset="1" stop-color="${b4}"/>
      </linearGradient>
      <linearGradient id="roof" x1="0" x2="1" y1="0" y2="0.2">
        <stop offset="0" stop-color="${r0}"/>
        <stop offset=".5" stop-color="${r1}"/>
        <stop offset="1" stop-color="${r2}"/>
      </linearGradient>
      <linearGradient id="glass" x1="0.1" x2="0.9" y1="0" y2="1">
        <stop offset="0" stop-color="#334155"/>
        <stop offset=".35" stop-color="#111827"/>
        <stop offset=".85" stop-color="#090d16"/>
        <stop offset="1" stop-color="#1e293b"/>
      </linearGradient>
      <linearGradient id="sheen" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#ffffff" stop-opacity=".28"/>
        <stop offset=".45" stop-color="#ffffff" stop-opacity=".06"/>
        <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="headlight" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#ffffff"/>
        <stop offset="1" stop-color="#fde68a"/>
      </linearGradient>
      <linearGradient id="taillight" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#f87171"/>
        <stop offset=".45" stop-color="#dc2626"/>
        <stop offset="1" stop-color="#991b1b"/>
      </linearGradient>
    </defs>
    <g transform="rotate(${heading} 72 72)">
      <ellipse cx="72" cy="74" rx="33" ry="63" fill="#020617" fill-opacity=".16"/>
      <path d="${s.shadow}" fill="#020617" fill-opacity=".28"/>
      ${tires}
      <path d="${s.mirrors}" fill="url(#body)" stroke="${s.bodyEdge}" stroke-width="1" stroke-linejoin="round"/>
      <path d="${s.body}" fill="url(#body)" stroke="${s.bodyEdge}" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="${s.hoodCreases}" fill="none" stroke="#ffffff" stroke-opacity=".35" stroke-width=".9" stroke-linecap="round"/>
      <path d="${s.trunkLine}" fill="none" stroke="${s.bodyEdge}" stroke-opacity=".32" stroke-width=".8" stroke-linecap="round"/>
      <path d="M46 58 Q49 62 49 92 M98 58 Q95 62 95 92" fill="none" stroke="${s.bodyEdge}" stroke-opacity=".22" stroke-width=".7"/>
      <path d="${s.greenhouse}" fill="#0b1120"/>
      <path d="${s.frontGlass}" fill="url(#glass)" stroke="#475569" stroke-opacity=".55" stroke-width=".7"/>
      <path d="${s.frontGlass}" fill="url(#sheen)"/>
      <path d="${s.rearGlass}" fill="url(#glass)" stroke="#475569" stroke-opacity=".55" stroke-width=".7"/>
      <path d="${s.rearGlass}" fill="url(#sheen)"/>
      <path d="${s.roof}" fill="url(#roof)" stroke="${s.bodyEdge}" stroke-opacity=".35" stroke-width=".8"/>
      <path d="${s.sunroof}" fill="url(#glass)" stroke="#334155" stroke-opacity=".5" stroke-width=".6"/>
      <path d="${s.sunroof}" fill="url(#sheen)"/>
      ${roofRails}
      <path d="${s.grille}" fill="#0f172a" stroke="#64748b" stroke-width=".6"/>
      ${headlights}
      ${taillights}
      <path d="M64 103.5 H80" fill="none" stroke="#ef4444" stroke-opacity=".75" stroke-width="1.2" stroke-linecap="round"/>
    </g>
  </svg>`;
}

function getVehicleIconUrl(profile: VehicleModelKey, heading: number): string {
  const key = `${profile}|${heading}`;
  const cached = iconUrlCache.get(key);
  if (cached) return cached;
  const url = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(createVehicleSvg(profile, heading))}`;
  if (iconUrlCache.size >= 720) {
    const oldest = iconUrlCache.keys().next().value;
    if (oldest !== undefined) iconUrlCache.delete(oldest);
  }
  iconUrlCache.set(key, url);
  return url;
}

function createMarkerIcon(google: any, category?: string | null, model?: string | null, heading?: number) {
  const profile = resolveVehicleModelKey(category, model);
  const url = getVehicleIconUrl(profile, normalizedHeading(heading));
  return {
    url,
    size: new google.maps.Size(ICON_VIEW_SIZE, ICON_VIEW_SIZE),
    scaledSize: new google.maps.Size(ICON_DISPLAY_SIZE, ICON_DISPLAY_SIZE),
    anchor: new google.maps.Point(ICON_DISPLAY_SIZE / 2, ICON_DISPLAY_SIZE / 2),
  };
}

export function createLiveVehicleOverlay(google: any, map: any): LiveVehicleOverlay {
  const marker = new google.maps.Marker({
    map,
    title: 'Route vehicle',
    clickable: false,
    draggable: false,
    visible: false,
    zIndex: 300,
  });

  let currentFixKey: string | null = null;
  let currentIconKey = '';
  let lastGpsFix: VehicleMapFix | null = null;
  let prevGpsFix: VehicleMapFix | null = null;
  let lastGpsFixKey: string | null = null;
  let lastResolvedHeading: number | null = null;

  let renderedPos: { lat: number; lng: number } | null = null;
  let renderedHeading: number | null = null;
  let animFrameId: number | null = null;

  function cancelAnimation() {
    if (animFrameId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(animFrameId);
    }
    animFrameId = null;
  }

  function applyMarkerState(
    lat: number,
    lng: number,
    heading: number,
    category?: string | null,
    model?: string | null,
  ) {
    const roundedHeading = normalizedHeading(heading);
    const profile = resolveVehicleModelKey(category, model);
    const iconKey = `${profile}|${roundedHeading}`;
    if (iconKey !== currentIconKey) {
      marker.setIcon(createMarkerIcon(google, category, model, roundedHeading));
      currentIconKey = iconKey;
    }
    if (!renderedPos || renderedPos.lat !== lat || renderedPos.lng !== lng) {
      marker.setPosition({ lat, lng });
      renderedPos = { lat, lng };
    }
    renderedHeading = heading;
  }

  return {
    update(value) {
      if (!value.fix || !value.source) {
        cancelAnimation();
        marker.setVisible(false);
        currentFixKey = null;
        lastGpsFix = null;
        prevGpsFix = null;
        lastGpsFixKey = null;
        lastResolvedHeading = null;
        renderedPos = null;
        renderedHeading = null;
        return;
      }

      const fix = value.fix;
      if (value.source === 'PICKUP') {
        lastGpsFix = null;
        prevGpsFix = null;
        lastGpsFixKey = null;
        lastResolvedHeading = null;
      } else if (value.fixKey !== lastGpsFixKey) {
        if (
          lastGpsFix &&
          (lastGpsFix.latitude !== fix.latitude || lastGpsFix.longitude !== fix.longitude)
        ) {
          prevGpsFix = lastGpsFix;
        }
        lastGpsFix = fix;
        lastGpsFixKey = value.fixKey;
      }

      const targetHeading = resolveVehicleHeading({
        fix,
        source: value.source,
        prevGpsFix,
        lastResolvedHeading,
        fallbackHeading: value.fallbackHeading,
        roadPath: value.roadPath,
      });

      if (value.source === 'GPS') {
        lastResolvedHeading = targetHeading;
      }

      const shouldAnimate =
        value.source === 'GPS' &&
        renderedPos !== null &&
        renderedHeading !== null &&
        value.fixKey !== currentFixKey &&
        typeof window !== 'undefined' &&
        typeof window.requestAnimationFrame === 'function' &&
        distanceBetweenPointsMeters(renderedPos.lat, renderedPos.lng, fix.latitude, fix.longitude) <=
          MAX_ANIMATION_JUMP_METERS &&
        (distanceBetweenPointsMeters(renderedPos.lat, renderedPos.lng, fix.latitude, fix.longitude) >= 0.5 ||
          Math.abs(shortestTurnDeg(renderedHeading, targetHeading)) >= ICON_ROTATION_STEP_DEG);

      currentFixKey = value.fixKey;
      marker.setVisible(true);

      if (!shouldAnimate) {
        cancelAnimation();
        applyMarkerState(fix.latitude, fix.longitude, targetHeading, value.category, value.model);
        return;
      }

      cancelAnimation();
      const startLat = renderedPos!.lat;
      const startLng = renderedPos!.lng;
      const startHeading = renderedHeading!;
      const turnDelta = shortestTurnDeg(startHeading, targetHeading);
      const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

      const step = (now: number) => {
        const elapsed = Math.max(0, now - startTime);
        const linear = Math.min(1, elapsed / ANIMATION_DURATION_MS);
        const eased = 1 - Math.pow(1 - linear, 3);
        const nextLat = startLat + (fix.latitude - startLat) * eased;
        const nextLng = startLng + (fix.longitude - startLng) * eased;
        const nextHeading = ((startHeading + turnDelta * eased) % 360 + 360) % 360;

        if (linear >= 1) {
          animFrameId = null;
          applyMarkerState(fix.latitude, fix.longitude, targetHeading, value.category, value.model);
          return;
        }

        const headingNeedsUpdate =
          renderedHeading === null ||
          Math.abs(shortestTurnDeg(renderedHeading, nextHeading)) >= ICON_ROTATION_STEP_DEG;
        const headingToDraw = headingNeedsUpdate ? nextHeading : renderedHeading!;
        applyMarkerState(nextLat, nextLng, headingToDraw, value.category, value.model);
        animFrameId = window.requestAnimationFrame(step);
      };

      animFrameId = window.requestAnimationFrame(step);
    },
    destroy() {
      cancelAnimation();
      marker.setMap(null);
    },
  };
}
