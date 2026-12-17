import type {
  OpsManualRequirementDetailDto,
  OpsManualRequirementListItemDto,
  OpsOnlineDriverDto,
  OpsRoutePointDto,
} from '@adhocx/contracts';

export type RequirementQueue = 'NEEDS_MANUAL' | 'ALL_ACTIVE' | 'OFFERS_PENDING' | 'IN_PROGRESS' | 'COMPLETED';

export const REQUIREMENT_QUEUES: Array<{ id: RequirementQueue; label: string }> = [
  { id: 'NEEDS_MANUAL', label: 'Needs Manual' },
  { id: 'ALL_ACTIVE', label: 'All Active' },
  { id: 'OFFERS_PENDING', label: 'Offers Pending' },
  { id: 'IN_PROGRESS', label: 'In Progress' },
  { id: 'COMPLETED', label: 'Completed' },
];

export function requirementGroupKey(item: OpsManualRequirementListItemDto): string {
  return item.batchId || item.groupKey || item.id;
}

export function requirementGroupLabel(item: OpsManualRequirementListItemDto): string {
  if (item.batchId) return item.batchId;
  const vendor = item.vendorName || item.vendorOrganizationName;
  if (vendor) return `${vendor} · ${item.vehicleType}`;
  return 'Single requirement';
}

export function formatIstDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatIstTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatDistanceKm(km?: number | null): string {
  if (typeof km !== 'number' || !Number.isFinite(km)) return '—';
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

export function formatEtaSeconds(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function routePointKindLabel(kind: OpsRoutePointDto['kind']): string {
  switch (kind) {
    case 'PICKUP':
      return 'Pickup';
    case 'DROPOFF':
      return 'Drop';
    case 'MEDIATOR':
      return 'Mediator';
    default:
      return kind;
  }
}

export function pickupPoint(req?: OpsManualRequirementDetailDto | OpsManualRequirementListItemDto | null): OpsRoutePointDto | null {
  if (!req) return null;
  const geo = req.pickupLocation;
  if (!geo || typeof geo.latitude !== 'number' || typeof geo.longitude !== 'number') return null;
  return {
    sequence: 0,
    kind: 'PICKUP',
    address: geo.address,
    latitude: geo.latitude,
    longitude: geo.longitude,
  };
}

export function dropPoint(req?: OpsManualRequirementDetailDto | OpsManualRequirementListItemDto | null): OpsRoutePointDto | null {
  if (!req) return null;
  const geo = req.dropLocation;
  if (!geo || typeof geo.latitude !== 'number' || typeof geo.longitude !== 'number') return null;
  return {
    sequence: 999,
    kind: 'DROPOFF',
    address: geo.address,
    latitude: geo.latitude,
    longitude: geo.longitude,
  };
}

export function normalizedRoutePoints(req: OpsManualRequirementDetailDto): OpsRoutePointDto[] {
  const points = [...(req.routePoints ?? [])]
    .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
    .sort((a, b) => a.sequence - b.sequence)
    .map((p, i) => ({ ...p, sequence: i + 1 }));
  if (points.length > 0) return points;
  const pickup = pickupPoint(req);
  const drop = dropPoint(req);
  return [pickup, drop].filter((p): p is OpsRoutePointDto => Boolean(p));
}

export function driverFreshnessColor(freshness?: string | null): string {
  switch (freshness) {
    case 'LIVE':
      return '#16A34A';
    case 'STALE':
      return '#F59E0B';
    default:
      return '#94A3B8';
  }
}

export function driverEligibilitySummary(driver: OpsOnlineDriverDto): { ok: boolean; text: string } {
  const eligibility = driver.eligibility;
  if (!eligibility) return { ok: true, text: 'Not evaluated' };
  if (eligibility.eligible) {
    return {
      ok: true,
      text: eligibility.warnings?.length ? `Eligible · ${eligibility.warnings.join(', ')}` : 'Eligible',
    };
  }
  return { ok: false, text: eligibility.reasons?.join(', ') || 'Ineligible' };
}
