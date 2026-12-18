'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Clock, Copy, Search, Send, X } from 'lucide-react';
import type { OpsOnlineDriverDto } from '@adhocx/contracts';
import { opsApi } from '../../lib/api/opsClient';
import type {
  CorporateRouteItem,
  EligibleDriverItem,
  EligibleDriversResponse,
} from '../../lib/api/opsTypes';
import { isOfficeHubStop } from '../../lib/opsHelpers';
import { useToast } from '../common/ToastProvider';
import styles from './CorporateRouteAssignmentDrawer.module.css';

type RadiusFilter = '5KM' | '10KM' | 'ALL';

const ASSIGN_REASONS = [
  'No driver accepted auto-dispatch — manual ops assignment',
  'Nearest available driver matched on live dispatch map',
  'Client priority shift allocation',
  'Route driver replacement / backup dispatch',
];

const STATUS_META: Record<
  CorporateRouteItem['status'],
  { label: string; dotColor: string }
> = {
  PLANNED: { label: 'Planned', dotColor: '#9ca3af' },
  DISPATCHING: { label: 'Dispatching', dotColor: '#f59e0b' },
  ASSIGNED: { label: 'Assigned', dotColor: '#3b82f6' },
  IN_TRANSIT: { label: 'In transit', dotColor: '#4f46e5' },
  COMPLETED: { label: 'Completed', dotColor: '#22c55e' },
  CANCELLED: { label: 'Cancelled', dotColor: '#9ca3af' },
};

interface Props {
  isOpen: boolean;
  onClose: () => void;
  route: CorporateRouteItem | null;
  loading: boolean;
  driversLoading: boolean;
  preselectedDriver: OpsOnlineDriverDto | null;
  drivers: OpsOnlineDriverDto[];
  eligibleDriversData: EligibleDriversResponse | null;
  onSelectDriver: (driver: OpsOnlineDriverDto | null) => void;
  onHoverDriver: (driverId: string | null) => void;
  onRefreshEligible: () => void;
  onAssigned: () => void;
  onBackToRoutes: () => void;
}

interface DriverEntry {
  driver: OpsOnlineDriverDto;
  eligibility?: EligibleDriverItem;
  isEligible: boolean;
  etaMinutes: number | undefined;
  plate: string;
  vehicleCategory: string;
}

function formatIstTime(iso?: string | null): string {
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

function formatShiftDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

function formatVehicleCategory(cat?: string | null): string {
  if (!cat) return 'Cab';
  const trimmed = cat.trim();
  if (trimmed.length <= 3) return trimmed.toUpperCase();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

function isDriverUnavailableError(err: unknown): boolean {
  const msg = String((err as any)?.message || '');
  return /409|no longer available|ineligible|overlap|conflict|unavailable|already assigned/i.test(
    msg,
  );
}

export const CorporateRouteAssignmentDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  route,
  loading,
  driversLoading,
  preselectedDriver,
  drivers,
  eligibleDriversData,
  onSelectDriver,
  onHoverDriver,
  onRefreshEligible,
  onAssigned,
  onBackToRoutes,
}) => {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [radiusFilter, setRadiusFilter] = useState<RadiusFilter>('ALL');
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [ineligibleOpen, setIneligibleOpen] = useState(false);
  const [reasonChoice, setReasonChoice] = useState(ASSIGN_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [assignedSuccess, setAssignedSuccess] = useState<{
    driverName: string;
    plate: string;
    etaText: string;
  } | null>(null);
  const [pendingOffer, setPendingOffer] = useState<{
    driverId: string;
    driverName: string;
    plate: string;
    etaText: string;
    expiresAt: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const dismissedOfferKeyRef = useRef<string | null>(null);

  const routeId = route?.id ?? null;

  const broadcastRoutesRefresh = (targetRouteId: string) => {
    try {
      const channel = new BroadcastChannel('adhocx-ops');
      channel.postMessage({ type: 'routes-refresh', routeId: targetRouteId });
      channel.close();
    } catch {
      // ignore if BroadcastChannel unavailable
    }
  };

  // Reset state whenever the route changes
  useEffect(() => {
    setSearch('');
    setRadiusFilter('ALL');
    setSelectedDriverId(null);
    setIneligibleOpen(false);
    setReasonChoice(ASSIGN_REASONS[0]);
    setCustomReason('');
    setErrorMsg(null);
    setAssignedSuccess(null);
    setPendingOffer(null);
    dismissedOfferKeyRef.current = null;
  }, [routeId]);

  // Apply preselected driver from map popup click
  useEffect(() => {
    if (preselectedDriver) {
      setSelectedDriverId(preselectedDriver.driverId);
    }
  }, [preselectedDriver]);

  const eligibilityByDriverId = useMemo(() => {
    const map = new Map<string, EligibleDriverItem>();
    for (const item of eligibleDriversData?.drivers ?? []) {
      map.set(item.driverId, item);
    }
    return map;
  }, [eligibleDriversData]);

  const allEntries = useMemo<DriverEntry[]>(() => {
    const seen = new Set<string>();
    const entries: DriverEntry[] = [];

    const toEtaMin = (d: OpsOnlineDriverDto): number | undefined => {
      if (typeof d.etaSeconds === 'number' && Number.isFinite(d.etaSeconds)) {
        return Math.max(1, Math.round(d.etaSeconds / 60));
      }
      if (typeof d.distanceToPickupKm === 'number' && Number.isFinite(d.distanceToPickupKm)) {
        return Math.max(1, Math.round((d.distanceToPickupKm / 25) * 60));
      }
      return undefined;
    };

    for (const d of drivers) {
      seen.add(d.driverId);
      const elig = eligibilityByDriverId.get(d.driverId);
      const staleOffline =
        d.availabilityStatus === 'AVAILABLE' &&
        elig?.rejectionReason === 'DRIVER_NOT_AVAILABLE';
      const isEligible = staleOffline
        ? true
        : elig
        ? elig.isEligible
        : d.eligibility?.eligible !== false;
      entries.push({
        driver: d,
        eligibility: staleOffline ? undefined : elig,
        isEligible,
        etaMinutes: toEtaMin(d),
        plate:
          elig?.matchedVehicle?.registrationNumber ||
          d.vehiclePlate ||
          d.registrationNumber ||
          'No plate',
        vehicleCategory: formatVehicleCategory(
          elig?.matchedVehicle?.vehicleType || d.vehicleType,
        ),
      });
    }

    for (const ed of eligibleDriversData?.drivers ?? []) {
      if (seen.has(ed.driverId)) continue;
      seen.add(ed.driverId);
      const syntheticDriver: OpsOnlineDriverDto = {
        driverId: ed.driverId,
        userId: ed.driverId,
        name: ed.fullName,
        phone: ed.phone,
        vehicleType: ed.matchedVehicle?.vehicleType || 'Cab',
        vehicleModel: ed.matchedVehicle?.model,
        vehiclePlate: ed.matchedVehicle?.registrationNumber,
        registrationNumber: ed.matchedVehicle?.registrationNumber,
        availabilityStatus: (ed.availabilityStatus ||
          'OFFLINE') as OpsOnlineDriverDto['availabilityStatus'],
        verificationStatus: (ed.verificationStatus ||
          'VERIFIED') as OpsOnlineDriverDto['verificationStatus'],
        locationFreshness: 'OFFLINE',
        rating: ed.averageRating ?? undefined,
        eligibility: {
          eligible: ed.isEligible,
          reasons: ed.rejectionReasonLabel ? [ed.rejectionReasonLabel] : [],
          warnings: [],
        },
      };
      entries.push({
        driver: syntheticDriver,
        eligibility: ed,
        isEligible: ed.isEligible,
        etaMinutes: undefined,
        plate: ed.matchedVehicle?.registrationNumber || 'No plate',
        vehicleCategory: formatVehicleCategory(ed.matchedVehicle?.vehicleType),
      });
    }

    return entries;
  }, [drivers, eligibleDriversData, eligibilityByDriverId]);

  const { eligibleEntries, ineligibleEntries } = useMemo(() => {
    const q = search.trim().toLowerCase();

    const matchesSearch = (e: DriverEntry) => {
      if (!q) return true;
      const hay = [
        e.driver.name,
        e.driver.phone,
        e.plate,
        e.vehicleCategory,
        e.driver.vehicleModel,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    };

    const eligible: DriverEntry[] = [];
    const ineligible: DriverEntry[] = [];

    for (const entry of allEntries) {
      if (!entry.isEligible) {
        if (matchesSearch(entry)) ineligible.push(entry);
        continue;
      }

      if (radiusFilter === '5KM') {
        if (
          entry.driver.distanceToPickupKm === undefined ||
          entry.driver.distanceToPickupKm > 5
        ) {
          continue;
        }
      } else if (radiusFilter === '10KM') {
        if (
          entry.driver.distanceToPickupKm === undefined ||
          entry.driver.distanceToPickupKm > 10
        ) {
          continue;
        }
      }

      if (matchesSearch(entry)) {
        eligible.push(entry);
      }
    }

    // Sort eligible drivers by ETA ascending, then distance
    eligible.sort((a, b) => {
      const aEta = a.etaMinutes ?? Infinity;
      const bEta = b.etaMinutes ?? Infinity;
      if (aEta !== bEta) return aEta - bEta;
      const aDist = a.driver.distanceToPickupKm ?? Infinity;
      const bDist = b.driver.distanceToPickupKm ?? Infinity;
      if (aDist !== bDist) return aDist - bDist;
      return a.driver.name.localeCompare(b.driver.name);
    });

    // Sort ineligible drivers: online (AVAILABLE) first, then BUSY, then OFFLINE, then ETA/name
    const availRank = (status?: string) =>
      status === 'AVAILABLE' ? 0 : status === 'BUSY' ? 1 : 2;
    ineligible.sort((a, b) => {
      const rDiff =
        availRank(a.driver.availabilityStatus) -
        availRank(b.driver.availabilityStatus);
      if (rDiff !== 0) return rDiff;
      const aEta = a.etaMinutes ?? Infinity;
      const bEta = b.etaMinutes ?? Infinity;
      if (aEta !== bEta) return aEta - bEta;
      return a.driver.name.localeCompare(b.driver.name);
    });

    return { eligibleEntries: eligible, ineligibleEntries: ineligible };
  }, [allEntries, radiusFilter, search]);

  const onlineIneligibleCount = useMemo(
    () =>
      ineligibleEntries.filter((e) => e.driver.availabilityStatus === 'AVAILABLE')
        .length,
    [ineligibleEntries],
  );

  const totalCandidatesCount = useMemo(
    () => allEntries.length,
    [allEntries],
  );
  const totalEligibleCount = useMemo(
    () => allEntries.filter((e) => e.isEligible).length,
    [allEntries],
  );

  const selectedEntry = useMemo(
    () => eligibleEntries.find((e) => e.driver.driverId === selectedDriverId) ??
      allEntries.find((e) => e.isEligible && e.driver.driverId === selectedDriverId) ??
      null,
    [eligibleEntries, allEntries, selectedDriverId],
  );

  const stops = route?.stops ?? [];
  const passengerStops = stops.filter((s) => !isOfficeHubStop(s));
  const pickup1Address =
    passengerStops[0]?.addressText ||
    passengerStops[0]?.employeeName ||
    route?.office?.addressText ||
    '—';
  const distKm = route?.estDistanceMeters
    ? `${Number((route.estDistanceMeters / 1000).toFixed(1))} km`
    : '— km';
  const id8 = route ? route.id.slice(0, 8) : '--------';
  const statusMeta = route
    ? STATUS_META[route.status] ?? { label: route.status, dotColor: '#9ca3af' }
    : { label: 'Loading', dotColor: '#9ca3af' };

  const handleCopy = async (e: React.MouseEvent, key: string, text: string) => {
    e.stopPropagation();
    if (!text || text === '—') return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSelectRow = (entry: DriverEntry) => {
    if (!entry.isEligible) return;
    setErrorMsg(null);
    setSelectedDriverId(entry.driver.driverId);
    onSelectDriver(entry.driver);
  };

  // Restore an active pending offer when opening/reloading a DISPATCHING route
  useEffect(() => {
    if (!isOpen || !routeId || route?.status !== 'DISPATCHING' || assignedSuccess || pendingOffer) {
      return;
    }
    let cancelled = false;
    void opsApi
      .getCorporateRouteDispatchStatus(routeId)
      .then((status) => {
        if (cancelled || !status.hasActiveOffer || !status.activeOffer?.driverId) return;
        const expiresAt =
          status.activeOffer.offerExpiresAt ||
          new Date(Date.now() + Math.max(1, status.remainingTtlSeconds) * 1000).toISOString();
        const key = `${status.activeOffer.driverId}:${expiresAt}`;
        if (dismissedOfferKeyRef.current === key) return;
        const matched = allEntries.find((e) => e.driver.driverId === status.activeOffer!.driverId);
        setPendingOffer({
          driverId: status.activeOffer.driverId,
          driverName: matched?.driver.name || 'Selected driver',
          plate: matched?.plate || 'Assigned vehicle',
          etaText:
            matched?.etaMinutes !== undefined ? `${matched.etaMinutes} min` : 'ETA pending',
          expiresAt,
        });
        setNowMs(Date.now());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isOpen, routeId, route?.status, assignedSuccess, pendingOffer, allEntries]);

  // Countdown tick + polling while waiting for driver acceptance in the driver app
  useEffect(() => {
    if (!isOpen || !routeId || !pendingOffer || assignedSuccess) return;
    let cancelled = false;

    const tickId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    const pollOfferState = async () => {
      try {
        const [latestRoute, dispatchStatus] = await Promise.all([
          opsApi.getRouteById(routeId, true),
          opsApi.getCorporateRouteDispatchStatus(routeId),
        ]);
        if (cancelled) return;

        if (latestRoute.status === 'ASSIGNED' && latestRoute.driverId) {
          const acceptedDriverName =
            latestRoute.driver?.fullName || pendingOffer.driverName;
          const acceptedPlate =
            latestRoute.vehicle?.registrationNumber || pendingOffer.plate;
          setPendingOffer(null);
          setAssignedSuccess({
            driverName: acceptedDriverName,
            plate: acceptedPlate,
            etaText: pendingOffer.etaText,
          });
          broadcastRoutesRefresh(routeId);
          toast.success(
            `${acceptedDriverName} accepted and is now assigned to #${routeId.slice(0, 8)}.`,
            'Driver assigned',
          );
          onAssigned();
          return;
        }

        if (
          dispatchStatus.hasActiveOffer &&
          dispatchStatus.activeOffer?.driverId &&
          dispatchStatus.activeOffer.driverId !== pendingOffer.driverId
        ) {
          const matched = allEntries.find(
            (e) => e.driver.driverId === dispatchStatus.activeOffer!.driverId,
          );
          setPendingOffer({
            driverId: dispatchStatus.activeOffer.driverId,
            driverName: matched?.driver.name || 'Next eligible driver',
            plate: matched?.plate || 'Vehicle',
            etaText:
              matched?.etaMinutes !== undefined ? `${matched.etaMinutes} min` : 'ETA pending',
            expiresAt:
              dispatchStatus.activeOffer.offerExpiresAt ||
              new Date(
                Date.now() + Math.max(1, dispatchStatus.remainingTtlSeconds) * 1000,
              ).toISOString(),
          });
          return;
        }

        if (!dispatchStatus.hasActiveOffer) {
          const declinedName = pendingOffer.driverName;
          setPendingOffer(null);
          setErrorMsg(
            `${declinedName} declined or did not accept the request in time. Pick another driver.`,
          );
          broadcastRoutesRefresh(routeId);
          onRefreshEligible();
          onAssigned();
        }
      } catch {
        // transient network error: keep polling until offer expires or succeeds
      }
    };

    const pollId = window.setInterval(() => {
      void pollOfferState();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(tickId);
      window.clearInterval(pollId);
    };
  }, [
    isOpen,
    routeId,
    pendingOffer,
    assignedSuccess,
    allEntries,
    toast,
    onAssigned,
    onRefreshEligible,
  ]);

  if (!isOpen) return null;

  const handleAssign = async () => {
    if (!route || !selectedEntry) return;
    const finalReason = reasonChoice === 'OTHER' ? customReason.trim() : reasonChoice;
    if (!finalReason || finalReason.length < 3) {
      setErrorMsg('Please enter an assignment reason.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    dismissedOfferKeyRef.current = null;
    try {
      const offerRes = await opsApi.offerDriverToRoute(route.id, {
        driverId: selectedEntry.driver.driverId,
        reason: finalReason,
      });

      const etaText =
        selectedEntry.etaMinutes !== undefined
          ? `${selectedEntry.etaMinutes} min`
          : 'ETA pending';
      const expiresAt =
        offerRes.offerExpiresAt || new Date(Date.now() + 60_000).toISOString();

      setPendingOffer({
        driverId: offerRes.offeredToDriverId || selectedEntry.driver.driverId,
        driverName: offerRes.offeredDriverName || selectedEntry.driver.name,
        plate: selectedEntry.plate,
        etaText,
        expiresAt,
      });
      setNowMs(Date.now());

      broadcastRoutesRefresh(route.id);

      toast.info(
        `Request sent to ${selectedEntry.driver.name}. Route will assign once the driver accepts.`,
        'Offer sent',
      );
      onAssigned();
    } catch (err: any) {
      if (isDriverUnavailableError(err)) {
        setErrorMsg('This driver is no longer available. Pick another.');
        setSelectedDriverId(null);
        onSelectDriver(null);
        onRefreshEligible();
      } else {
        setErrorMsg(err?.message || 'Could not send route request to driver.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showSkeleton = (loading && !route) || (driversLoading && allEntries.length === 0);

  return (
    <aside className={styles.drawer} aria-label="Assign driver to route">
      {/* Fixed Header */}
      <header className={styles.header}>
        <div style={{ minWidth: 0 }}>
          <div className={styles.headerTitleRow}>
            <span className={styles.routeId}>#{id8}</span>
            <span className={styles.statusInline}>
              <span
                className={styles.statusDot}
                style={{ backgroundColor: statusMeta.dotColor }}
                aria-hidden="true"
              />
              <span>{statusMeta.label}</span>
            </span>
          </div>
          <div className={styles.headerSub}>
            {route
              ? `${route.direction === 'LOGOUT' ? 'Logout' : 'Login'} · ${formatShiftDateShort(route.shiftDate)}, ${route.shiftTime} IST${route.office?.name ? ` · ${route.office.name}` : ''}`
              : 'Loading route schedule...'}
          </div>
        </div>

        <button
          type="button"
          className={styles.iconBtn}
          aria-label="Close assignment panel"
          onClick={onClose}
        >
          <X size={16} strokeWidth={1.6} />
        </button>
      </header>

      {/* Single Scrollable Body */}
      <div className={styles.body}>
        {assignedSuccess ? (
          <div className={styles.successState}>
            <div className={styles.successBadge}>
              <Check size={16} strokeWidth={1.6} />
            </div>
            <h2 className={styles.successTitle}>
              {assignedSuccess.driverName} assigned to #{id8}
            </h2>
            <div className={styles.successMeta}>
              <div>
                Vehicle: <strong>{assignedSuccess.plate}</strong>
              </div>
              <div>
                Pickup ETA: <strong>{assignedSuccess.etaText}</strong>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={onBackToRoutes}
              >
                Back to routes
              </button>
            </div>
          </div>
        ) : pendingOffer ? (
          <div className={styles.pendingState}>
            <div className={styles.pendingHeaderRow}>
              <div className={styles.pendingBadge}>
                <Send size={16} strokeWidth={1.6} />
              </div>
              <div className={styles.pendingTimer}>
                <Clock size={14} strokeWidth={1.6} />
                <span>
                  {Math.max(
                    0,
                    Math.ceil((new Date(pendingOffer.expiresAt).getTime() - nowMs) / 1000),
                  )}
                  s left
                </span>
              </div>
            </div>
            <h2 className={styles.successTitle}>
              Request sent to {pendingOffer.driverName}
            </h2>
            <div className={styles.successMeta}>
              <div>
                Vehicle: <strong>{pendingOffer.plate}</strong>
              </div>
              <div>
                Pickup ETA: <strong>{pendingOffer.etaText}</strong>
              </div>
            </div>
            <p className={styles.pendingHint}>
              The trip request card is now live on the driver app. Route #{id8} will move to{' '}
              <strong>Assigned</strong> only after the driver taps Accept.
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => {
                  dismissedOfferKeyRef.current = `${pendingOffer.driverId}:${pendingOffer.expiresAt}`;
                  setPendingOffer(null);
                }}
              >
                Pick another driver
              </button>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={onBackToRoutes}
              >
                Back to routes
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Route Summary (compact hairline key-value list) */}
            <section className={styles.summarySection} aria-label="Route summary">
              <div className={styles.kvRow}>
                <span className={styles.kvLabel}>Pickup 1</span>
                <div className={styles.kvValue}>
                  <span className={styles.pickupClamp} title={pickup1Address}>
                    {route ? pickup1Address : 'Loading pickup address...'}
                  </span>
                  {route && pickup1Address !== '—' && (
                    <button
                      type="button"
                      className={styles.copyBtn}
                      aria-label="Copy Pickup 1 address"
                      onClick={(e) => void handleCopy(e, 'pickup1', pickup1Address)}
                    >
                      {copiedKey === 'pickup1' ? (
                        <Check size={16} strokeWidth={1.6} />
                      ) : (
                        <Copy size={16} strokeWidth={1.6} />
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className={styles.kvRow}>
                <span className={styles.kvLabel}>Time window</span>
                <span className={`${styles.kvValue} ${styles.tabular}`}>
                  {route
                    ? `${formatIstTime(route.targetPickup1Time)} – ${formatIstTime(route.targetOfficeArrivalTime)}`
                    : '—'}
                </span>
              </div>

              <div className={styles.kvRow}>
                <span className={styles.kvLabel}>Passengers</span>
                <span className={`${styles.kvValue} ${styles.tabular}`}>
                  {route
                    ? `${route.assignedPassengerCount} / ${route.maxCapacity} · ${stops.length} ${stops.length === 1 ? 'stop' : 'stops'}`
                    : '—'}
                </span>
              </div>

              <div className={styles.kvRow}>
                <span className={styles.kvLabel}>Vehicle</span>
                <span className={`${styles.kvValue} ${styles.tabular}`}>
                  {route
                    ? `${formatVehicleCategory(route.vehicleCategory)} · ${distKm}`
                    : '—'}
                </span>
              </div>
            </section>

            {/* Drivers Section */}
            <section className={styles.driversSection} aria-label="Drivers near pickup">
              <div className={styles.driversHeader}>
                <span className={styles.sectionTitle}>Drivers near pickup</span>
                <span className={styles.sectionCount}>
                  {totalEligibleCount} eligible of {totalCandidatesCount}
                </span>
              </div>

              {/* Segmented Radius Control */}
              <div className={styles.segmented} role="tablist" aria-label="Search radius">
                {(
                  [
                    { id: '5KM', label: '5 km' },
                    { id: '10KM', label: '10 km' },
                    { id: 'ALL', label: 'All online' },
                  ] as Array<{ id: RadiusFilter; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={radiusFilter === opt.id}
                    className={`${styles.segBtn} ${radiusFilter === opt.id ? styles.segBtnActive : ''}`}
                    onClick={() => setRadiusFilter(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Search Input */}
              <div className={styles.searchWrap}>
                <span className={styles.searchIcon} aria-hidden="true">
                  <Search size={16} strokeWidth={1.6} />
                </span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, phone, plate"
                  aria-label="Search drivers"
                  className={styles.searchInput}
                />
              </div>

              {/* Skeletons / Eligible List / Empty State */}
              {showSkeleton ? (
                <div className={styles.driversList} aria-label="Loading drivers">
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                </div>
              ) : eligibleEntries.length === 0 ? (
                <div className={styles.emptyBox}>
                  {radiusFilter === 'ALL' ? (
                    <span>
                      {onlineIneligibleCount > 0
                        ? `0 eligible drivers match route rules — ${onlineIneligibleCount} online ${onlineIneligibleCount === 1 ? 'driver is' : 'drivers are'} listed below with reasons.`
                        : 'No eligible drivers online right now. Retry the dispatch search later.'}
                    </span>
                  ) : (
                    <>
                      <span>
                        No eligible drivers within {radiusFilter === '5KM' ? '5 km' : '10 km'}
                      </span>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        onClick={() => setRadiusFilter('ALL')}
                      >
                        Search all online
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className={styles.driversList} role="radiogroup" aria-label="Eligible drivers">
                  {eligibleEntries.map((entry) => {
                    const { driver } = entry;
                    const isSelected = selectedDriverId === driver.driverId;
                    const isOnline = driver.availabilityStatus === 'AVAILABLE';
                    const phone = driver.phone || '';
                    const etaLabel =
                      entry.etaMinutes !== undefined ? `${entry.etaMinutes} min` : '—';
                    const distLabel =
                      driver.distanceToPickupKm !== undefined
                        ? `${driver.distanceToPickupKm.toFixed(1)} km`
                        : '—';

                    return (
                      <div
                        key={driver.driverId}
                        role="radio"
                        aria-checked={isSelected}
                        tabIndex={0}
                        className={`${styles.driverRow} ${isSelected ? styles.driverRowSelected : ''}`}
                        onClick={() => handleSelectRow(entry)}
                        onMouseEnter={() => onHoverDriver(driver.driverId)}
                        onMouseLeave={() => onHoverDriver(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectRow(entry);
                          }
                        }}
                      >
                        <div className={styles.driverLeft}>
                          <span
                            className={`${styles.radioCircle} ${isSelected ? styles.radioCircleSelected : ''}`}
                            aria-hidden="true"
                          >
                            {isSelected && <span className={styles.radioDot} />}
                          </span>

                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className={styles.driverNameRow}>
                              <span className={styles.driverName}>{driver.name}</span>
                              {isOnline && (
                                <span
                                  className={styles.onlineDot}
                                  title="Online"
                                  aria-label="Online"
                                />
                              )}
                            </div>

                            <div className={styles.driverMeta}>
                              {entry.plate} · {entry.vehicleCategory}
                            </div>

                            {phone && (
                              <div className={styles.phoneRow}>
                                <span>{phone}</span>
                                <button
                                  type="button"
                                  className={styles.copyBtn}
                                  aria-label={`Copy phone number for ${driver.name}`}
                                  onClick={(e) =>
                                    void handleCopy(e, `phone:${driver.driverId}`, phone)
                                  }
                                >
                                  {copiedKey === `phone:${driver.driverId}` ? (
                                    <Check size={16} strokeWidth={1.6} />
                                  ) : (
                                    <Copy size={16} strokeWidth={1.6} />
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className={styles.driverRight}>
                          <div className={styles.etaValue}>{etaLabel}</div>
                          <div className={styles.distValue}>{distLabel}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Collapsed Ineligible Group (auto-shown when 0 eligible but online drivers are present) */}
              {ineligibleEntries.length > 0 && (
                <div className={styles.ineligibleBox}>
                  <button
                    type="button"
                    aria-expanded={ineligibleOpen || (eligibleEntries.length === 0 && onlineIneligibleCount > 0)}
                    className={styles.ineligibleToggle}
                    onClick={() => setIneligibleOpen((prev) => !prev)}
                  >
                    <span>
                      Ineligible ({ineligibleEntries.length}
                      {onlineIneligibleCount > 0 ? ` · ${onlineIneligibleCount} online` : ''})
                    </span>
                    {ineligibleOpen || (eligibleEntries.length === 0 && onlineIneligibleCount > 0) ? (
                      <ChevronDown size={16} strokeWidth={1.6} />
                    ) : (
                      <ChevronRight size={16} strokeWidth={1.6} />
                    )}
                  </button>

                  {(ineligibleOpen || (eligibleEntries.length === 0 && onlineIneligibleCount > 0)) && (
                    <div className={styles.ineligibleList}>
                      {ineligibleEntries.map((entry) => {
                        const isOnline = entry.driver.availabilityStatus === 'AVAILABLE';
                        return (
                          <div key={entry.driver.driverId} className={styles.ineligibleRow}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className={styles.driverNameRow}>
                                <span className={styles.driverName}>{entry.driver.name}</span>
                                {isOnline && (
                                  <span
                                    className={styles.onlineDot}
                                    title="Online"
                                    aria-label="Online"
                                  />
                                )}
                              </div>
                              <div className={styles.ineligibleReason}>
                                {entry.eligibility?.rejectionReasonLabel ||
                                  entry.driver.eligibility?.reasons?.[0] ||
                                  'Not eligible for this route'}
                              </div>
                            </div>
                            <div className={styles.driverRight}>
                              <span className={styles.distValue}>{entry.plate}</span>
                              {entry.driver.distanceToPickupKm !== undefined && (
                                <div className={styles.distValue}>
                                  {entry.driver.distanceToPickupKm.toFixed(1)} km
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Sticky Footer (always visible unless waiting for driver acceptance or assigned) */}
      {!assignedSuccess && !pendingOffer && (
        <div className={styles.footerWrap}>
          {errorMsg && (
            <div className={styles.errorBanner} role="alert">
              {errorMsg}
            </div>
          )}

          <div className={styles.footer}>
            <div>
              <label htmlFor="corp-assign-reason" className={styles.reasonLabel}>
                Assignment reason
              </label>
              <select
                id="corp-assign-reason"
                value={reasonChoice}
                onChange={(e) => setReasonChoice(e.target.value)}
                className={styles.selectInput}
              >
                {ASSIGN_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
                <option value="OTHER">Other custom reason...</option>
              </select>

              {reasonChoice === 'OTHER' && (
                <input
                  type="text"
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder="Enter custom assignment reason..."
                  className={styles.textInput}
                  style={{ marginTop: 6 }}
                />
              )}
            </div>

            <div className={styles.footerActions}>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={submitting}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={submitting || !route || !selectedEntry}
                onClick={() => void handleAssign()}
              >
                {submitting && <span className={styles.spinner} aria-hidden="true" />}
                <span>
                  {selectedEntry
                    ? `Send request to ${selectedEntry.driver.name}`
                    : 'Send request'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
