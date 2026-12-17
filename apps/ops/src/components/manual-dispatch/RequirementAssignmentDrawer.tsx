'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CarFront,
  ChevronDown,
  ChevronRight,
  Clock,
  IndianRupee,
  MapPin,
  Navigation,
  Phone,
  Play,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  CreateOpsManualOfferDto,
  OpsDispatchConfigDto,
  OpsManualRequirementDetailDto,
  OpsOnlineDriverDto,
} from '@adhocx/contracts';
import { OfferSource, OfferStatus } from '@adhocx/contracts';
import { opsApi } from '../../lib/api/opsClient';
import { Button } from '../common/Button';
import { StatusBadge } from '../common/StatusBadge';
import { useToast } from '../common/ToastProvider';
import {
  driverEligibilitySummary,
  driverFreshnessColor,
  formatDistanceKm,
  formatEtaSeconds,
  formatIstDateTime,
  haversineKm,
} from '../../lib/manualDispatch';

const RADIUS_KM = 5;
type DriverRadiusMode = 'WITHIN_5KM' | 'ALL';

const AVAILABILITY_RANK: Record<string, number> = {
  AVAILABLE: 0,
  BUSY: 1,
  OFFLINE: 2,
  UNAVAILABLE: 3,
};

function availabilityTag(status?: string): { label: string; color: string; bg: string } | null {
  if (status === 'BUSY') {
    return { label: 'Busy', color: 'var(--color-warning-text-deep, #92400E)', bg: 'var(--color-warning-bg, #FFFBEB)' };
  }
  if (status === 'OFFLINE' || status === 'UNAVAILABLE') {
    return { label: 'Offline', color: 'var(--text-muted)', bg: 'var(--bg-surface-muted)' };
  }
  return null;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  requirement: OpsManualRequirementDetailDto | null;
  loading: boolean;
  preselectedDriver: OpsOnlineDriverDto | null;
  nearbyDrivers: OpsOnlineDriverDto[];
  config: OpsDispatchConfigDto | null;
  onChanged: () => void;
}

interface DriverDispatchRow {
  driverId: string;
  driverName: string;
  driverPhone?: string;
  vehicleInfo: string;
  status: string;
  sourceLabel: string;
  updatedAt: string;
  pendingOfferId?: string;
  expiresAt?: string;
}

function formatInr(amount?: number | null): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return '—';
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(amount)}`;
}

function driverDistanceKm(
  driver: OpsOnlineDriverDto,
  requirement: OpsManualRequirementDetailDto | null,
): number | undefined {
  if (typeof driver.distanceToPickupKm === 'number' && Number.isFinite(driver.distanceToPickupKm)) {
    return driver.distanceToPickupKm;
  }
  const pLat = requirement?.pickupLocation?.latitude;
  const pLng = requirement?.pickupLocation?.longitude;
  if (
    typeof pLat === 'number' &&
    typeof pLng === 'number' &&
    typeof driver.currentLat === 'number' &&
    typeof driver.currentLng === 'number' &&
    Number.isFinite(driver.currentLat) &&
    Number.isFinite(driver.currentLng)
  ) {
    return haversineKm(pLat, pLng, driver.currentLat, driver.currentLng);
  }
  return undefined;
}

function computeDistanceAndDrop(requirement: OpsManualRequirementDetailDto): {
  distanceLabel: string;
  estDropLabel: string;
} {
  let km = requirement.routeDistanceKm;
  let isApprox = false;
  if (
    (typeof km !== 'number' || !Number.isFinite(km) || km <= 0) &&
    typeof requirement.pickupLocation?.latitude === 'number' &&
    typeof requirement.pickupLocation?.longitude === 'number' &&
    typeof requirement.dropLocation?.latitude === 'number' &&
    typeof requirement.dropLocation?.longitude === 'number'
  ) {
    km = haversineKm(
      requirement.pickupLocation.latitude,
      requirement.pickupLocation.longitude,
      requirement.dropLocation.latitude,
      requirement.dropLocation.longitude,
    );
    isApprox = true;
  }

  const distanceLabel =
    typeof km === 'number' && Number.isFinite(km) && km > 0
      ? `${isApprox ? '~' : ''}${km.toFixed(1)} km`
      : '—';

  const startMs = new Date(requirement.reportingTime).getTime();
  let durationMin = requirement.routeDurationMinutes;
  let durApprox = false;
  if ((typeof durationMin !== 'number' || durationMin <= 0) && typeof km === 'number' && km > 0) {
    durationMin = Math.max(5, Math.round((km / 25) * 60));
    durApprox = true;
  }

  const estDropLabel =
    Number.isFinite(startMs) && typeof durationMin === 'number' && durationMin > 0
      ? `${formatIstDateTime(new Date(startMs + durationMin * 60_000).toISOString())} (${durApprox ? '~' : ''}${durationMin} min)`
      : '—';

  return { distanceLabel, estDropLabel };
}

function extractPassengersSummary(itinerary?: Record<string, unknown>): {
  count: number;
  names: string[];
} {
  if (!itinerary || typeof itinerary !== 'object') return { count: 0, names: [] };
  const pax = Array.isArray((itinerary as any).passengers) ? (itinerary as any).passengers : [];
  const names = pax
    .map((p: any) => p?.fullName || p?.name || p?.employeeName || p?.phone)
    .filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0);

  const guestGroups = Array.isArray((itinerary as any).guestGroups)
    ? (itinerary as any).guestGroups.reduce((s: number, g: unknown) => s + (Number(g) || 0), 0)
    : 0;
  const stopGuests = Array.isArray((itinerary as any).dropoffLocations)
    ? (itinerary as any).dropoffLocations.reduce((s: number, d: any) => s + (Number(d?.guestCount) || 0), 0)
    : 0;

  return {
    count: pax.length + Math.max(guestGroups, stopGuests),
    names,
  };
}

function sortDriverEntries(
  list: OpsOnlineDriverDto[],
  requirement: OpsManualRequirementDetailDto | null,
): Array<{ driver: OpsOnlineDriverDto; distKm: number | undefined }> {
  return list
    .map((d) => ({
      driver: d,
      distKm: driverDistanceKm(d, requirement),
    }))
    .sort((a, b) => {
      const availDiff =
        (AVAILABILITY_RANK[a.driver.availabilityStatus] ?? 9) -
        (AVAILABILITY_RANK[b.driver.availabilityStatus] ?? 9);
      if (availDiff !== 0) return availDiff;
      const aIn5 = a.distKm !== undefined && a.distKm <= RADIUS_KM ? 0 : 1;
      const bIn5 = b.distKm !== undefined && b.distKm <= RADIUS_KM ? 0 : 1;
      if (aIn5 !== bIn5) return aIn5 - bIn5;
      return (a.distKm ?? Infinity) - (b.distKm ?? Infinity);
    });
}

export const RequirementAssignmentDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  requirement,
  loading,
  preselectedDriver,
  nearbyDrivers,
  config,
  onChanged,
}) => {
  const toast = useToast();
  const [panelView, setPanelView] = useState<'DETAILS' | 'ASSIGN'>('DETAILS');
  const [selectedDriver, setSelectedDriver] = useState<OpsOnlineDriverDto | null>(null);
  const [radiusMode, setRadiusMode] = useState<DriverRadiusMode>('WITHIN_5KM');
  const [allCatalogDrivers, setAllCatalogDrivers] = useState<OpsOnlineDriverDto[]>([]);
  const [loadingAllDrivers, setLoadingAllDrivers] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<OpsOnlineDriverDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [reason, setReason] = useState('');
  const [overrideMismatch, setOverrideMismatch] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingOfferId, setCancellingOfferId] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idemRef = useRef<{ sig: string; key: string } | null>(null);

  const requirementId = requirement?.id ?? null;

  useEffect(() => {
    if (!isOpen) return;
    idemRef.current = null;
    setReason('');
    setOverrideMismatch(false);
    setSearch('');
    setResults([]);
    setShowHistory(false);
    setRadiusMode('WITHIN_5KM');
    setPanelView(preselectedDriver ? 'ASSIGN' : 'DETAILS');
    setSelectedDriver(preselectedDriver ?? null);
    if (preselectedDriver && requirementId && !preselectedDriver.eligibility) {
      void opsApi
        .getManualDispatchDriverBrief(preselectedDriver.driverId, requirementId)
        .then(setSelectedDriver)
        .catch(() => undefined);
    }
  }, [isOpen, preselectedDriver, requirementId]);

  // Load all drivers (online without GPS, busy, offline, unavailable) for the "All Drivers" tab.
  useEffect(() => {
    if (!isOpen || panelView !== 'ASSIGN' || !requirementId) return;
    let cancelled = false;
    setLoadingAllDrivers(true);
    const base = {
      nearRequirementId: requirementId,
      includeOffline: 'true' as const,
      limit: 500,
    };
    void Promise.all([
      opsApi.searchManualDispatchDrivers({ ...base, availabilityStatus: 'AVAILABLE' }).catch(() => ({ items: [] })),
      opsApi.searchManualDispatchDrivers({ ...base, availabilityStatus: 'BUSY' }).catch(() => ({ items: [] })),
      opsApi.searchManualDispatchDrivers({ ...base, availabilityStatus: 'OFFLINE' }).catch(() => ({ items: [] })),
      opsApi.searchManualDispatchDrivers({ ...base, availabilityStatus: 'UNAVAILABLE' }).catch(() => ({ items: [] })),
    ])
      .then(([availRes, busyRes, offlineRes, unavailRes]) => {
        if (cancelled) return;
        setAllCatalogDrivers([
          ...(availRes.items ?? []),
          ...(busyRes.items ?? []),
          ...(offlineRes.items ?? []),
          ...(unavailRes.items ?? []),
        ]);
      })
      .finally(() => {
        if (!cancelled) setLoadingAllDrivers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, panelView, requirementId]);

  useEffect(() => {
    if (!isOpen || !requirement) return;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const term = search.trim();
    if (term.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    searchTimer.current = setTimeout(() => {
      void opsApi
        .searchManualDispatchDrivers({
          search: term,
          nearRequirementId: requirement.id,
          ...(radiusMode === 'ALL'
            ? { includeOffline: 'true' as const }
            : { availabilityStatus: 'AVAILABLE', verificationStatus: 'VERIFIED' }),
          limit: 100,
        })
        .then((res) => setResults(res.items ?? []))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 350);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [isOpen, requirement, search, radiusMode]);

  const driverRows = useMemo<DriverDispatchRow[]>(() => {
    if (!requirement) return [];
    const byDriver = new Map<string, DriverDispatchRow & { rank: number; ts: number }>();

    const priorityOf = (status: string): number => {
      switch (status) {
        case 'IN_PROGRESS':
        case 'ARRIVED':
        case 'ASSIGNED':
          return 5;
        case 'COMPLETED':
          return 4;
        case 'SENT':
          return 3;
        case 'CANCELLED':
        case 'NO_SHOW':
          return 2;
        default:
          return 1;
      }
    };

    for (const a of requirement.assignments ?? []) {
      const effectiveStatus = a.tripStatus || a.status;
      const ts = new Date(a.createdAt).getTime() || 0;
      const rank = priorityOf(effectiveStatus);
      const prev = byDriver.get(a.driverId);
      if (!prev || ts > prev.ts || (ts === prev.ts && rank > prev.rank)) {
        byDriver.set(a.driverId, {
          driverId: a.driverId,
          driverName: a.driverName || 'Driver',
          driverPhone: a.driverPhone,
          vehicleInfo: a.vehiclePlate || 'Assigned vehicle',
          status: effectiveStatus,
          sourceLabel: 'Trip',
          updatedAt: a.createdAt,
          rank,
          ts,
        });
      }
    }

    for (const o of requirement.offers ?? []) {
      const ts = new Date(o.respondedAt || o.createdAt).getTime() || 0;
      const rank = priorityOf(o.status);
      const prev = byDriver.get(o.driverId);
      const shouldReplace =
        !prev ||
        (prev.sourceLabel !== 'Trip' && (ts > prev.ts || (ts === prev.ts && rank >= prev.rank))) ||
        (prev.sourceLabel === 'Trip' && o.status === OfferStatus.SENT && new Date(o.createdAt).getTime() > prev.ts);
      if (shouldReplace) {
        byDriver.set(o.driverId, {
          driverId: o.driverId,
          driverName: o.driverName || 'Driver',
          driverPhone: o.driverPhone,
          vehicleInfo: [o.vehicleType, o.vehiclePlate].filter(Boolean).join(' · ') || 'Vehicle',
          status: o.status,
          sourceLabel: o.source === OfferSource.OPS_MANUAL ? 'Manual offer' : 'Auto offer',
          updatedAt: o.respondedAt || o.createdAt,
          pendingOfferId: o.status === OfferStatus.SENT && o.source === OfferSource.OPS_MANUAL ? o.id : undefined,
          expiresAt: o.expiresAt,
          rank,
          ts,
        });
      }
    }

    return Array.from(byDriver.values()).sort((a, b) => b.rank - a.rank || b.ts - a.ts);
  }, [requirement]);

  // Active & Available drivers only (for Within 5 km filter)
  const availableDrivers = useMemo(
    () => sortDriverEntries(nearbyDrivers.filter((d) => d.availabilityStatus === 'AVAILABLE'), requirement),
    [nearbyDrivers, requirement],
  );

  // Merged catalog of ALL drivers (online + busy + offline + unavailable), deduplicated, with online <= 5 km at top.
  const allDriversSorted = useMemo(() => {
    const map = new Map<string, OpsOnlineDriverDto>();
    for (const d of nearbyDrivers) map.set(d.driverId, d);
    for (const d of allCatalogDrivers) {
      if (!map.has(d.driverId)) map.set(d.driverId, d);
    }
    return sortDriverEntries(Array.from(map.values()), requirement);
  }, [nearbyDrivers, allCatalogDrivers, requirement]);

  const within5KmCount = useMemo(
    () => availableDrivers.filter((entry) => entry.distKm !== undefined && entry.distKm <= RADIUS_KM).length,
    [availableDrivers],
  );

  const displayedDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      radiusMode === 'WITHIN_5KM'
        ? availableDrivers.filter((entry) => entry.distKm !== undefined && entry.distKm <= RADIUS_KM)
        : allDriversSorted;
    if (!q) return base;
    return base.filter(({ driver: d }) =>
      [d.name, d.phone, d.vehiclePlate, d.registrationNumber, d.vehicleType]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [availableDrivers, allDriversSorted, radiusMode, search]);

  const searchedDrivers = useMemo(() => {
    const filtered =
      radiusMode === 'WITHIN_5KM'
        ? results.filter((d) => d.availabilityStatus === 'AVAILABLE')
        : results;
    return sortDriverEntries(filtered, requirement).filter((entry) =>
      radiusMode === 'WITHIN_5KM'
        ? entry.distKm !== undefined && entry.distKm <= RADIUS_KM
        : true,
    );
  }, [results, requirement, radiusMode]);

  const eligibility = useMemo(
    () => (selectedDriver ? driverEligibilitySummary(selectedDriver) : null),
    [selectedDriver],
  );

  const manualEnabled = Boolean(config?.manualAssignmentEnabled);
  const pendingOffer = requirement?.offers?.find(
    (o) => o.status === OfferStatus.SENT && o.source === OfferSource.OPS_MANUAL,
  );
  const canAssign = Boolean(
    requirement &&
      requirement.remainingQuantity > 0 &&
      !['COMPLETED', 'CANCELLED', 'FULFILLED'].includes(requirement.status),
  );
  const mismatchWarning =
    selectedDriver?.eligibility?.warnings?.some((w) => w.includes('VEHICLE_TYPE_MISMATCH')) ?? false;
  const blockReasons = selectedDriver?.eligibility?.reasons ?? [];
  const canSubmit = Boolean(
    requirement &&
      canAssign &&
      !pendingOffer &&
      selectedDriver &&
      eligibility?.ok &&
      manualEnabled &&
      (!mismatchWarning || overrideMismatch),
  );

  const handleSelectDriver = (driver: OpsOnlineDriverDto) => {
    setSelectedDriver(driver);
    if (requirement && !driver.eligibility) {
      void opsApi
        .getManualDispatchDriverBrief(driver.driverId, requirement.id)
        .then(setSelectedDriver)
        .catch(() => undefined);
    }
  };

  const submitOffer = async () => {
    if (!requirement || !selectedDriver) return;
    setSubmitting(true);
    try {
      const sig = `${requirement.id}|${selectedDriver.driverId}|${reason.trim()}|${overrideMismatch}|${config?.manualOfferTtlSeconds ?? ''}`;
      if (idemRef.current?.sig !== sig) {
        idemRef.current = {
          sig,
          key: `ops-manual-${requirement.id}-${selectedDriver.driverId}-${crypto.randomUUID()}`,
        };
      }
      const payload: CreateOpsManualOfferDto = {
        driverId: selectedDriver.driverId,
        reason: reason.trim() || undefined,
        overrideVehicleMismatch: mismatchWarning ? overrideMismatch : undefined,
        offerTtlSeconds: config?.manualOfferTtlSeconds,
        idempotencyKey: idemRef.current.key,
      };
      const offer = await opsApi.createManualDispatchOffer(requirement.id, payload);
      idemRef.current = null;
      toast.success('Manual offer sent', `${selectedDriver.name} · expires in ${offer.expiresInSeconds}s`);
      setPanelView('DETAILS');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create manual offer', 'Offer failed');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelOffer = async (offerId: string) => {
    setCancellingOfferId(offerId);
    try {
      await opsApi.cancelManualDispatchOffer(offerId, { reason: 'Cancelled from ops manual dispatch side menu' });
      toast.success('Manual offer cancelled', 'Driver will no longer see the pending offer');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to cancel offer', 'Cancel failed');
    } finally {
      setCancellingOfferId(null);
    }
  };

  const resumeAutomation = async () => {
    if (!requirement) return;
    setResuming(true);
    try {
      await opsApi.resumeManualDispatchAutomation(requirement.id);
      toast.success('Automatic dispatch resumed', 'Requirement returned to the auto-dispatch queue');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to resume automatic dispatch', 'Resume failed');
    } finally {
      setResuming(false);
    }
  };

  if (!isOpen) return null;

  const requestorName = requirement
    ? requirement.vendorName || requirement.vendorOrganizationName || 'Vendor Requirement'
    : 'Assignment Details';
  const orgName =
    requirement?.vendorOrganizationName && requirement.vendorOrganizationName !== requestorName
      ? requirement.vendorOrganizationName
      : null;
  const tripCost = requirement
    ? formatInr(
        requirement.totalAmount > 0
          ? requirement.totalAmount
          : (requirement.ratePerVehicle ?? requirement.suggestedBudget),
      )
    : '—';
  const { distanceLabel, estDropLabel } = requirement
    ? computeDistanceAndDrop(requirement)
    : { distanceLabel: '—', estDropLabel: '—' };
  const passengers = extractPassengersSummary(requirement?.customBookingItinerary);
  const offers = requirement?.offers ?? [];
  const mediatorStops = (requirement?.routePoints ?? []).filter((p) => p.kind === 'MEDIATOR');
  const driverListToShow = search.trim().length >= 2 ? searchedDrivers : displayedDrivers;

  const driverOptionRow = (d: OpsOnlineDriverDto, distKm?: number) => {
    const active = selectedDriver?.driverId === d.driverId;
    const etaSec =
      typeof d.etaSeconds === 'number' && Number.isFinite(d.etaSeconds)
        ? d.etaSeconds
        : distKm !== undefined
          ? Math.round((distKm / 25) * 3600)
          : undefined;
    const vehicleName = [d.vehicleType, d.vehicleModel].filter(Boolean).join(' ') || 'Vehicle';
    const vehicleNumber = d.vehiclePlate || d.registrationNumber || '—';
    const statusTag = radiusMode === 'ALL' ? availabilityTag(d.availabilityStatus) : null;

    return (
      <button
        key={d.driverId}
        type="button"
        onClick={() => handleSelectDriver(d)}
        style={{
          width: '100%',
          textAlign: 'left',
          padding: '9px 11px',
          borderRadius: '10px',
          border: `1px solid ${active ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
          backgroundColor: active ? 'var(--brand-primary-subtle, rgba(87,40,178,0.10))' : 'var(--bg-surface)',
          cursor: 'pointer',
          color: 'var(--text-primary)',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: driverFreshnessColor(d.locationFreshness),
                flexShrink: 0,
              }}
            />
            <span style={{ fontSize: '12.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {d.name}
            </span>
            {statusTag && (
              <span
                style={{
                  fontSize: '9.5px',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '999px',
                  backgroundColor: statusTag.bg,
                  color: statusTag.color,
                  border: '1px solid var(--border-subtle)',
                  flexShrink: 0,
                }}
              >
                {statusTag.label}
              </span>
            )}
          </div>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 600,
              fontFamily: 'ui-monospace, monospace',
              color: d.phone ? 'var(--text-primary)' : 'var(--text-muted)',
              flexShrink: 0,
            }}
          >
            {d.phone || '—'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '11px', color: 'var(--text-secondary)' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {vehicleName} · <strong style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{vehicleNumber}</strong>
          </span>
          <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--text-muted)', flexShrink: 0 }}>
            {formatDistanceKm(distKm)} · ETA {formatEtaSeconds(etaSec)}
          </span>
        </div>
      </button>
    );
  };

  return (
    <aside
      aria-label="Trip Assignment Side Panel"
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-surface)',
        borderLeft: '1px solid var(--border-subtle)',
        minWidth: 0,
        overflow: 'hidden',
        animation: 'slideInRight 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '11px 14px',
          borderBottom: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-surface-muted)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          {panelView === 'ASSIGN' ? (
            <button
              type="button"
              onClick={() => setPanelView('DETAILS')}
              aria-label="Back to trip details"
              title="Back to trip details"
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={15} />
            </button>
          ) : (
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                backgroundColor: 'var(--brand-primary-subtle, rgba(87, 40, 178, 0.12))',
                color: 'var(--brand-blue-500, #5728B2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Navigation size={15} />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <h2
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  margin: 0,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {panelView === 'ASSIGN' ? 'Select & Assign Driver' : requestorName}
              </h2>
              {requirement && panelView === 'DETAILS' && <StatusBadge status={requirement.status} size="sm" />}
            </div>
            {panelView === 'ASSIGN' && requirement && (
              <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {requestorName} · {requirement.vehicleType} · {requirement.remainingQuantity} remaining
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close assignment panel"
          style={{
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-muted)',
            width: '28px',
            height: '28px',
            borderRadius: '7px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <X size={15} />
        </button>
      </div>

      {/* Scrollable Body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12px' }}>
        {loading && !requirement ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '12.5px', padding: '16px 0' }}>
            Loading assignment details…
          </div>
        ) : !requirement ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '12.5px', padding: '16px 0' }}>
            Select a trip from the queue or map to inspect and assign a driver.
          </div>
        ) : panelView === 'DETAILS' ? (
          <>
            {/* Requestor, Trip Cost, Locations, Timings & Total KM */}
            <div
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: '11px',
                padding: '11px 12px',
                backgroundColor: 'var(--bg-surface-muted)',
                display: 'flex',
                flexDirection: 'column',
                gap: '9px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
                    Assigned For / Requestor
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                    {requestorName}
                    {orgName && (
                      <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)', marginLeft: '5px' }}>
                        ({orgName})
                      </span>
                    )}
                  </div>
                  {requirement.vendorPhone && (
                    <a
                      href={`tel:${requirement.vendorPhone}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        marginTop: '2px',
                        fontSize: '11px',
                        fontWeight: 600,
                        color: 'var(--brand-blue-500, #5728B2)',
                        textDecoration: 'none',
                        fontFamily: 'ui-monospace, monospace',
                      }}
                    >
                      <Phone size={11} /> {requirement.vendorPhone}
                    </a>
                  )}
                </div>

                <div
                  style={{
                    textAlign: 'right',
                    padding: '5px 9px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    flexShrink: 0,
                  }}
                >
                  <div style={{ fontSize: '9.5px', fontWeight: 600, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '2px' }}>
                    <IndianRupee size={9.5} /> Trip Cost
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--brand-blue-500, #5728B2)' }}>
                    {tripCost}
                  </div>
                </div>
              </div>

              {/* Single Pickup -> Stops -> Drop (no duplicate list) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '7px', borderTop: '1px solid var(--border-subtle)' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#16A34A', marginTop: '4px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Pickup Location
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', lineHeight: 1.3 }}>
                      {requirement.pickupLocation?.address || 'Pickup unavailable'}
                    </div>
                  </div>
                </div>

                {mediatorStops.map((stop, idx) => (
                  <div key={`${stop.sequence}-${idx}`} style={{ display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#D97706', marginTop: '4px', flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                        Stop #{idx + 1}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                        {stop.address || '—'}
                      </div>
                    </div>
                  </div>
                ))}

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#DC2626', marginTop: '4px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Drop Location
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', lineHeight: 1.3 }}>
                      {requirement.dropLocation?.address || 'Drop unavailable'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Timings, Distance, Vehicle */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: '6px',
                  paddingTop: '7px',
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ backgroundColor: 'var(--bg-surface)', padding: '6px 8px', borderRadius: '7px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '3px' }}>
                    <Clock size={10} /> Initiation Time
                  </div>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                    {formatIstDateTime(requirement.reportingTime)}
                  </div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-surface)', padding: '6px 8px', borderRadius: '7px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '3px' }}>
                    <Clock size={10} /> Est. Drop Time
                  </div>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                    {estDropLabel}
                  </div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-surface)', padding: '6px 8px', borderRadius: '7px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '3px' }}>
                    <MapPin size={10} /> Total Kilometres
                  </div>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                    {distanceLabel}
                  </div>
                </div>
                <div style={{ backgroundColor: 'var(--bg-surface)', padding: '6px 8px', borderRadius: '7px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '3px' }}>
                    <CarFront size={10} /> Vehicle &amp; Slots
                  </div>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                    {requirement.vehicleType} · {requirement.assignedQuantity}/{requirement.quantity} assigned
                  </div>
                </div>
              </div>

              {passengers.count > 0 && (
                <div
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    padding: '7px 9px',
                    borderRadius: '7px',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '6px',
                  }}
                >
                  <Users size={12} style={{ color: 'var(--brand-blue-500, #5728B2)', marginTop: '2px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Passengers / Riders ({passengers.count})
                    </div>
                    {passengers.names.length > 0 && (
                      <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', marginTop: '1px' }}>
                        {passengers.names.join(', ')}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {requirement.manualQueueReason && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--color-warning, #B45309)', fontWeight: 600, fontSize: '10.5px' }}>
                    Manual queue: {requirement.manualQueueReason.replace(/_/g, ' ')}
                  </span>
                  {!pendingOffer && (
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={resuming}
                      leftIcon={<Play size={11} />}
                      onClick={resumeAutomation}
                    >
                      Resume automation
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* Primary Assign Driver Button (switches side menu to driver selection view) */}
            {canAssign && (
              <Button
                onClick={() => setPanelView('ASSIGN')}
                disabled={!manualEnabled || Boolean(pendingOffer)}
                leftIcon={<UserCheck size={14} />}
                style={{ width: '100%' }}
              >
                {pendingOffer
                  ? 'Offer pending'
                  : !manualEnabled
                    ? 'Manual assignment disabled'
                    : 'Assign Driver'}
              </Button>
            )}

            {/* Assigned / Driver Dispatch Status */}
            <div
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: '11px',
                padding: '11px 12px',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '7px' }}>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '12px' }}>Driver Dispatch Status</div>
                {offers.length > driverRows.length && (
                  <button
                    type="button"
                    onClick={() => setShowHistory((v) => !v)}
                    style={{
                      border: 0,
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '10.5px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                  >
                    {showHistory ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    History ({offers.length})
                  </button>
                )}
              </div>
              {driverRows.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>No drivers contacted yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  {driverRows.map((row) => (
                    <div
                      key={row.driverId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '7px 9px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-surface-muted)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '11.5px' }}>
                          {row.driverName}
                          {row.driverPhone && (
                            <a
                              href={`tel:${row.driverPhone}`}
                              style={{ marginLeft: '7px', fontSize: '10.5px', fontWeight: 600, color: 'var(--brand-blue-500, #5728B2)', textDecoration: 'none' }}
                            >
                              {row.driverPhone}
                            </a>
                          )}
                        </div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '10.5px' }}>
                          {row.sourceLabel} · {row.vehicleInfo} · {formatIstDateTime(row.updatedAt)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        <StatusBadge status={row.status} size="sm" />
                        {row.pendingOfferId && (
                          <Button
                            size="sm"
                            variant="outline"
                            isLoading={cancellingOfferId === row.pendingOfferId}
                            leftIcon={<Ban size={11} />}
                            onClick={() => cancelOffer(row.pendingOfferId!)}
                          >
                            Cancel
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {showHistory && offers.length > 0 && (
                <div style={{ marginTop: '8px', paddingTop: '7px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {offers.map((o) => (
                    <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: 'var(--text-muted)' }}>
                      <span>{o.driverName || 'Driver'} · {o.source === OfferSource.OPS_MANUAL ? 'Manual' : 'Auto'}</span>
                      <span>{o.status} · {formatIstDateTime(o.respondedAt || o.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          /* Step 2: Select & Assign Active Available Driver (shown only when Assign Driver is clicked) */
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              animation: 'slideInRight 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            {/* 5 km vs All Available Toggle */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '4px',
                padding: '3px',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-surface-muted)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setRadiusMode('WITHIN_5KM')}
                style={{
                  padding: '5px 8px',
                  borderRadius: '6px',
                  border: radiusMode === 'WITHIN_5KM' ? '1px solid var(--border-subtle)' : '1px solid transparent',
                  backgroundColor: radiusMode === 'WITHIN_5KM' ? 'var(--bg-surface)' : 'transparent',
                  color: radiusMode === 'WITHIN_5KM' ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-secondary)',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Within 5 km ({within5KmCount})
              </button>
              <button
                type="button"
                onClick={() => setRadiusMode('ALL')}
                style={{
                  padding: '5px 8px',
                  borderRadius: '6px',
                  border: radiusMode === 'ALL' ? '1px solid var(--border-subtle)' : '1px solid transparent',
                  backgroundColor: radiusMode === 'ALL' ? 'var(--bg-surface)' : 'transparent',
                  color: radiusMode === 'ALL' ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-secondary)',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                All Drivers ({allDriversSorted.length})
              </button>
            </div>

            {pendingOffer && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-warning-border, #FCD34D)',
                  backgroundColor: 'var(--color-warning-bg, #FFFBEB)',
                  color: 'var(--color-warning-text-deep, #92400E)',
                  fontSize: '11px',
                }}
              >
                Manual offer pending to <strong>{pendingOffer.driverName || 'driver'}</strong> until{' '}
                {formatIstDateTime(pendingOffer.expiresAt)}. Go back and cancel it before reassigning.
              </div>
            )}

            <div style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: '9px', top: '9px', color: 'var(--text-muted)' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  radiusMode === 'ALL'
                    ? 'Search all drivers by name, phone, plate…'
                    : 'Search active drivers by name, phone, plate…'
                }
                style={{
                  width: '100%',
                  padding: '7px 28px 7px 28px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface-muted)',
                  color: 'var(--text-primary)',
                  fontSize: '11.5px',
                  boxSizing: 'border-box',
                }}
              />
              {searching && (
                <RefreshCw size={12} className="ops-spin" style={{ position: 'absolute', right: '9px', top: '9px', color: 'var(--text-muted)' }} />
              )}
            </div>

            <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {driverListToShow.length === 0 && !searching && !(radiusMode === 'ALL' && loadingAllDrivers) ? (
                <div
                  style={{
                    fontSize: '11.5px',
                    color: 'var(--text-muted)',
                    padding: '10px',
                    border: '1px dashed var(--border-subtle)',
                    borderRadius: '9px',
                    textAlign: 'center',
                  }}
                >
                  {radiusMode === 'WITHIN_5KM' && allDriversSorted.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                      <span>No active available drivers within 5 km of pickup.</span>
                      <button
                        type="button"
                        onClick={() => setRadiusMode('ALL')}
                        style={{
                          border: '1px solid var(--border-subtle)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--brand-blue-500, #5728B2)',
                          borderRadius: '7px',
                          padding: '4px 10px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Show all drivers ({allDriversSorted.length})
                      </button>
                    </div>
                  ) : (
                    'No drivers found.'
                  )}
                </div>
              ) : radiusMode === 'ALL' && loadingAllDrivers && driverListToShow.length === 0 ? (
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', padding: '12px', textAlign: 'center' }}>
                  Loading all drivers…
                </div>
              ) : (
                driverListToShow.map(({ driver, distKm }) => driverOptionRow(driver, distKm))
              )}
            </div>

            {selectedDriver && (
              <div
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: '9px',
                  padding: '9px 11px',
                  backgroundColor: 'var(--bg-surface-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Selected Driver: {selectedDriver.name}
                    </div>
                    <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
                      {selectedDriver.vehicleType || 'Vehicle'} {selectedDriver.vehicleModel || ''} ·{' '}
                      {selectedDriver.vehiclePlate || selectedDriver.registrationNumber || '—'}
                    </div>
                  </div>
                  {selectedDriver.phone && (
                    <a
                      href={`tel:${selectedDriver.phone}`}
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: 'var(--brand-blue-500, #5728B2)',
                        textDecoration: 'none',
                        fontFamily: 'ui-monospace, monospace',
                      }}
                    >
                      {selectedDriver.phone}
                    </a>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '10px', fontSize: '10.5px', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
                  <span>{formatDistanceKm(driverDistanceKm(selectedDriver, requirement))} to pickup</span>
                  <span>ETA {formatEtaSeconds(selectedDriver.etaSeconds)}</span>
                  <span>Rating {selectedDriver.rating ?? '—'}</span>
                  <span>Trust {selectedDriver.trustScore ?? '—'}</span>
                </div>
                <div
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 700,
                    color: eligibility?.ok ? 'var(--color-success-text, #15803D)' : 'var(--color-danger-text, #B91C1C)',
                  }}
                >
                  {eligibility?.text}
                </div>
              </div>
            )}

            {blockReasons.length > 0 && (
              <div
                style={{
                  border: '1px solid var(--color-danger-border, #FCA5A5)',
                  backgroundColor: 'var(--color-danger-bg, #FEE2E2)',
                  color: 'var(--color-danger, #B91C1C)',
                  borderRadius: '8px',
                  padding: '8px 10px',
                  fontSize: '11px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 700 }}>
                  <AlertTriangle size={13} /> Driver cannot receive this offer
                </div>
                <div style={{ marginTop: '2px' }}>{blockReasons.join(' · ')}</div>
              </div>
            )}

            {mismatchWarning && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '7px',
                  fontSize: '11px',
                  color: 'var(--color-warning, #B45309)',
                  border: '1px solid var(--color-warning-border, #FCD34D)',
                  backgroundColor: 'var(--color-warning-bg, #FFFBEB)',
                  borderRadius: '8px',
                  padding: '8px 10px',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={overrideMismatch}
                  onChange={(e) => setOverrideMismatch(e.target.checked)}
                  style={{ marginTop: '2px' }}
                />
                <span>
                  Vehicle type does not match the requirement. Override is audited.
                </span>
              </label>
            )}

            {!manualEnabled && (
              <div style={{ fontSize: '11px', color: 'var(--color-danger, #B91C1C)', fontWeight: 600 }}>
                Manual assignment is disabled in dispatch mode. Switch mode to Manual Only or Auto + Manual.
              </div>
            )}

            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for manual assignment (optional)…"
              style={{
                width: '100%',
                padding: '7px 9px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '11.5px',
                boxSizing: 'border-box',
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                Offer TTL: {config?.manualOfferTtlSeconds ?? 120}s
              </span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <Button size="sm" variant="outline" onClick={() => setPanelView('DETAILS')} disabled={submitting}>
                  Back
                </Button>
                <Button size="sm" onClick={submitOffer} isLoading={submitting} disabled={!canSubmit} leftIcon={<Send size={13} />}>
                  Assign &amp; Send Offer
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
