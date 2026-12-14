'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ContentLoadingSkeleton, LazyMount, PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import { useSession } from '../../lib/auth/SessionContext';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Car,
  Clock,
  MapPin,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  Users,
} from 'lucide-react';
import { routesApi } from '../../lib/api/corporate';
import { useCorporateRealtime } from '../../lib/realtime/CorporateRealtimeContext';
import type { RouteDetail, RouteDirectionsResult, RouteStop } from '../../lib/api/types';
import { Button } from '../common/Buttons/Button';
import { StatusBadge } from '../common/Badge/StatusBadge';
import { LazyGoogleRouteMap, GoogleRouteMapStop } from '../maps/LazyGoogleRouteMap';

function formatShiftDate(value?: string | null): string {
  if (!value) return '—';
  const isoDay = value.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    const parsed = new Date(`${isoDay}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(parsed);
    }
    return isoDay;
  }
  return value;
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

function formatIstDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

function shiftMinutesIso(iso: string | undefined | null, deltaMinutes: number): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return formatIstTime(new Date(d.getTime() + deltaMinutes * 60_000).toISOString());
}

export function CorporateRouteDetailView({ routeId }: { routeId: string }) {
  const pathname = usePathname();
  const { user } = useSession();
  const backHref = useMemo(() => {
    const fromManagerQuery =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('from') === 'manager';
    return fromManagerQuery || pathname?.startsWith('/manager') ? '/manager/routes' : '/routes';
  }, [pathname]);
  const [route, setRoute] = useState<RouteDetail | null>(null);
  const [directions, setDirections] = useState<RouteDirectionsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingTraffic, setRefreshingTraffic] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [toggleNotice, setToggleNotice] = useState<{ kind: 'success' | 'warning'; message: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [highlightedStop, setHighlightedStop] = useState<number | null>(null);

  const loadRoute = useCallback(async () => {
    if (!routeId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await routesApi.get(routeId);
      setRoute(data);
      if (data.directions) {
        setDirections(data.directions);
      } else {
        const dir = await routesApi.directions(routeId, false);
        setDirections(dir);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load route details.');
    } finally {
      setLoading(false);
    }
  }, [routeId]);

  useEffect(() => {
    void loadRoute();
  }, [loadRoute]);

  useCorporateRealtime(
    [
      'OFFICE_ARRIVED_100M',
      'EMPLOYEE_NO_SHOW',
      'ROUTE_STOP_NO_SHOW',
      'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
      'ROUTE_TOGGLED',
      'ROUTE_CANCELLED',
      'CORPORATE_ROUTE_ASSIGNED',
      'CORPORATE_DISPATCH_DRIVERS_NOT_FOUND',
      'ROUTE_COMPLETED',
    ],
    (evt) => {
      const evtRouteId = evt.payload?.routeId ?? evt.payload?.logoutRouteId;
      if (!evtRouteId || evtRouteId === routeId) {
        void loadRoute();
      }
    },
  );

  async function handleRefreshTraffic() {
    if (!routeId) return;
    setRefreshingTraffic(true);
    try {
      const fresh = await routesApi.directions(routeId, true);
      setDirections(fresh);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not refresh Google Maps traffic.');
    } finally {
      setRefreshingTraffic(false);
    }
  }

  const orderedStops: RouteStop[] = useMemo(() => {
    if (!route?.stops) return [];
    return [...route.stops].sort((a, b) => a.stopSequence - b.stopSequence);
  }, [route?.stops]);

  const mapStops: GoogleRouteMapStop[] = useMemo(
    () =>
      orderedStops.map((s) => ({
        id: s.id,
        stopSequence: s.stopSequence,
        stopType: s.stopType,
        employeeName: s.employeeName || s.employee?.fullName || null,
        employeePhone: s.employeePhone || s.employee?.phoneNumber || null,
        addressText: s.addressText || s.address || s.locationName || null,
        lat: Number(s.latitude),
        lng: Number(s.longitude),
        plannedEta: s.plannedEta,
        dwellBufferSeconds: s.dwellBufferSeconds ?? null,
        status: s.status,
      })),
    [orderedStops],
  );

  const legByFromStopId = useMemo(() => {
    const map = new Map<string, RouteDirectionsResult['legs'][number]>();
    if (directions?.legs) {
      for (const leg of directions.legs) {
        map.set(leg.fromStopId, leg);
      }
    }
    return map;
  }, [directions?.legs]);

  if (loading) {
    return <PageLoadingSkeleton variant="map" />;
  }

  if (errorMsg || !route) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Link href={backHref} style={{ textDecoration: 'none' }}>
          <Button variant="secondary" leftIcon={<ArrowLeft size={15} />}>
            Back to Routes
          </Button>
        </Link>
        <div
          style={{
            padding: 24,
            borderRadius: 12,
            backgroundColor: 'rgba(220, 38, 38, 0.1)',
            border: '1px solid rgba(220, 38, 38, 0.35)',
            color: '#DC2626',
            fontSize: 14,
          }}
        >
          {errorMsg || 'Route not found or unavailable for your company account.'}
        </div>
      </div>
    );
  }

  const dispatchStatus =
    route.dispatchStatus ||
    (route.driverId || route.status === 'ASSIGNED' || route.status === 'IN_TRANSIT' || route.status === 'COMPLETED'
      ? 'DRIVER_ASSIGNED'
      : 'PENDING');
  const driversNotFound = dispatchStatus === 'NO_DRIVERS_FOUND';

  const totalDriveMin =
    directions?.totalDurationMinutes ??
    (route.estDurationSeconds ? Math.round(route.estDurationSeconds / 60) : 0);
  const totalDistanceKm =
    directions?.totalDistanceKm ??
    (route.estDistanceMeters ? Number((route.estDistanceMeters / 1000).toFixed(2)) : 0);
  const totalDwellMin = directions ? Math.round(directions.totalDwellSeconds / 60) : orderedStops.length * 5;

  const withinSixHours = route.targetPickup1Time
    ? Date.now() >= new Date(route.targetPickup1Time).getTime() - 6 * 3600_000
    : false;
  const isManagerRole = user?.role === 'CORPORATE_MANAGER';
  const managerOwnsRouteStop =
    !isManagerRole ||
    orderedStops.some((stop) => stop.employee?.managerUserId && stop.employee.managerUserId === user?.id);
  const nonToggleable =
    withinSixHours ||
    !managerOwnsRouteStop ||
    route.status === 'DISPATCHING' ||
    route.status === 'ASSIGNED' ||
    route.status === 'IN_TRANSIT' ||
    route.status === 'COMPLETED' ||
    (route.status === 'CANCELLED' && route.isEnabled !== false);

  const handleToggleRoute = async () => {
    if (!route || toggling || nonToggleable) return;
    const nextEnabled = route.isEnabled === false;
    setToggling(true);
    setToggleNotice(null);
    try {
      const res = await routesApi.toggle(route.id, { enabled: nextEnabled });
      setRoute((prev) =>
        prev
          ? {
              ...prev,
              isEnabled: res.isEnabled,
              status: res.status,
              disabledAt: res.disabledAt ?? null,
              disabledReason: res.disabledReason ?? null,
            }
          : prev,
      );
      setToggleNotice({
        kind: 'success',
        message: res.isEnabled
          ? 'Route turned ON and queued for automated dispatch.'
          : 'Route turned OFF. Rides within 6 hours are unaffected.',
      });
    } catch (err: any) {
      setToggleNotice({
        kind: 'warning',
        message:
          err?.message ||
          'Standard 6-hour cutoff rule: Changes within 6 hours keep the current ride running as scheduled.',
      });
    } finally {
      setToggling(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1440, margin: '0 auto' }}>
      {/* Top Action Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link href={backHref} style={{ textDecoration: 'none' }}>
            <Button variant="secondary" size="sm" leftIcon={<ArrowLeft size={14} />}>
              All Routes & Dispatch
            </Button>
          </Link>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>
                {route.tenant?.name || 'Corporate Route'} — #{route.id.slice(0, 8)}
              </h1>
              <StatusBadge status={route.status} />
              <StatusBadge
                status={dispatchStatus}
                label={driversNotFound ? 'Drivers Not Found' : dispatchStatus}
              />
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
              {formatShiftDate(route.shiftDate)} • {route.shiftTime} IST • {route.direction} • {route.vehicleCategory} (
              {route.assignedPassengerCount}/{route.maxCapacity} seats)
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            role="switch"
            aria-checked={route.isEnabled !== false && route.status !== 'CANCELLED'}
            disabled={toggling || nonToggleable}
            title={
              withinSixHours
                ? 'Within 6-hour cutoff window — ride continues as scheduled'
                : !managerOwnsRouteStop
                  ? 'Only routes containing your direct reportees can be toggled'
                  : route.isEnabled !== false && route.status !== 'CANCELLED'
                    ? 'Turn route OFF'
                    : 'Turn route ON'
            }
            onClick={() => void handleToggleRoute()}
            style={{
              padding: '7px 14px',
              borderRadius: 999,
              border: '1px solid var(--border-subtle)',
              backgroundColor: nonToggleable
                ? 'var(--bg-surface-muted)'
                : route.isEnabled !== false && route.status !== 'CANCELLED'
                  ? 'rgba(22, 163, 74, 0.12)'
                  : 'rgba(217, 119, 6, 0.12)',
              color: nonToggleable
                ? 'var(--text-muted)'
                : route.isEnabled !== false && route.status !== 'CANCELLED'
                  ? '#15803D'
                  : '#B45309',
              fontSize: 12,
              fontWeight: 700,
              cursor: toggling ? 'wait' : nonToggleable ? 'not-allowed' : 'pointer',
              opacity: nonToggleable ? 0.72 : 1,
            }}
          >
            {toggling
              ? 'Updating…'
              : route.isEnabled !== false && route.status !== 'CANCELLED'
                ? 'Route ON (Click to Turn OFF)'
                : 'Route OFF (Click to Turn ON)'}
          </button>
          <Button
            variant="secondary"
            leftIcon={<RefreshCw size={14} />}
            onClick={() => void handleRefreshTraffic()}
            disabled={refreshingTraffic}
          >
            {refreshingTraffic ? 'Refreshing Traffic...' : 'Refresh Live Traffic'}
          </Button>
        </div>
      </div>

      <div
        style={{
          padding: '10px 14px',
          borderRadius: 10,
          backgroundColor: 'rgba(87, 40, 178, 0.08)',
          border: '1px solid rgba(87, 40, 178, 0.22)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 12.5,
          color: 'var(--text-primary)',
        }}
      >
        <Clock size={15} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
        <div>
          <strong>Standard 6-Hour Cutoff Rule:</strong>{' '}
          {withinSixHours
            ? 'This route is within 6 hours of pickup, so toggling/cancellation is locked and the scheduled ride continues.'
            : 'Routes default to ON. Turning OFF or modifying stops applies only for rides 6+ hours ahead.'}
        </div>
      </div>

      {toggleNotice && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            backgroundColor: toggleNotice.kind === 'warning' ? 'rgba(217, 119, 6, 0.12)' : 'rgba(22, 163, 74, 0.1)',
            border: `1px solid ${toggleNotice.kind === 'warning' ? 'rgba(217, 119, 6, 0.4)' : 'rgba(22, 163, 74, 0.35)'}`,
            color: toggleNotice.kind === 'warning' ? '#B45309' : '#15803D',
            fontSize: 13,
          }}
        >
          {toggleNotice.message}
        </div>
      )}

      {/* SECTION 1 (Top Summary): Company, Route Timings, Autonomous Dispatch Status & Driver Info */}
      <div
        style={{
          padding: 20,
          borderRadius: 12,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {driversNotFound && (
          <div
            style={{
              padding: '12px 16px',
              borderRadius: 10,
              backgroundColor: 'rgba(220, 38, 38, 0.1)',
              border: '1px solid rgba(220, 38, 38, 0.35)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              color: '#DC2626',
            }}
          >
            <AlertTriangle size={18} />
            <div>
              <strong style={{ fontSize: 13 }}>Drivers not found for this route</strong>
              <div style={{ fontSize: 12, color: 'var(--text-primary)', marginTop: 2 }}>
                {route.dispatchFailureReason ||
                  `AdhocX Ops dispatched across ${route.dispatchAttempts ?? 5} runs within 10km during the 10-minute search window (T-30m to T-20m) with no driver acceptance. Operations team has been notified for manual allocation.`}
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          {/* Company & Office */}
          <div
            style={{
              padding: 14,
              borderRadius: 10,
              backgroundColor: 'var(--bg-surface-muted)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              <Building2 size={14} /> Company &amp; Campus
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginTop: 6 }}>
              {route.tenant?.name || 'Corporate Account'}{' '}
              {route.tenant?.code ? `(${route.tenant.code})` : ''}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              {route.office?.name || 'Corporate Campus'}
            </div>
            {route.office?.addressText && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                {route.office.addressText}
              </div>
            )}
          </div>

          {/* Timings & Live Traffic ETA */}
          <div
            style={{
              padding: 14,
              borderRadius: 10,
              backgroundColor: 'var(--bg-surface-muted)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              <Clock size={14} /> Schedule &amp; Live Traffic ETA
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginTop: 6 }}>
              {formatIstTime(route.targetPickup1Time)} → {formatIstTime(route.targetOfficeArrivalTime)} IST
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              Drive {totalDriveMin} min • Wait {totalDwellMin} min • {totalDistanceKm} km
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
              Source:{' '}
              {directions?.trafficSource === 'GOOGLE_MAPS_LIVE_TRAFFIC'
                ? 'Google Maps Live Traffic'
                : 'Road Traffic Estimate'}
            </div>
          </div>

          {/* Cron Dispatch Windows */}
          <div
            style={{
              padding: 14,
              borderRadius: 10,
              backgroundColor: 'var(--bg-surface-muted)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              <Radio size={14} /> Automated Dispatch Window
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginTop: 6 }}>
              Search (10m @ 10km): {shiftMinutesIso(route.targetPickup1Time, -30)} →{' '}
              {shiftMinutesIso(route.targetPickup1Time, -20)}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              Driver arrival window (20m): {shiftMinutesIso(route.targetPickup1Time, -20)} →{' '}
              {formatIstTime(route.targetPickup1Time)}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
              Retry cadence: Every 2 min (max 5 runs) • Attempts: {route.dispatchAttempts ?? 0}
              {route.lastDispatchAttemptAt ? ` • Last: ${formatIstDateTime(route.lastDispatchAttemptAt)}` : ''}
            </div>
          </div>

          {/* Assigned Cab & Driver */}
          <div
            style={{
              padding: 14,
              borderRadius: 10,
              backgroundColor: 'var(--bg-surface-muted)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              <Car size={14} /> Assigned Cab &amp; Driver
            </div>
            {route.driver ? (
              <>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-success-text)', marginTop: 6 }}>
                  {route.driver.fullName || route.driver.name || 'Assigned Driver'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-primary)', marginTop: 4 }}>
                  {route.vehicle
                    ? `${route.vehicle.registrationNumber} • ${route.vehicle.model || route.vehicleCategory}`
                    : `${route.vehicleCategory} assigned`}
                </div>
                {route.driver.phone && (
                  <a
                    href={`tel:${route.driver.phone}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 12,
                      color: 'var(--brand-primary)',
                      marginTop: 4,
                      textDecoration: 'none',
                      fontWeight: 600,
                    }}
                  >
                    <Phone size={12} /> {route.driver.phone}
                  </a>
                )}
              </>
            ) : (
              <>
                <div style={{ fontSize: 14, fontWeight: 700, color: driversNotFound ? '#DC2626' : 'var(--color-warning-text)', marginTop: 6 }}>
                  {driversNotFound
                    ? 'Drivers Not Found'
                    : dispatchStatus === 'SEARCHING'
                      ? 'Searching Drivers Nearby'
                      : dispatchStatus === 'RETRY_SCHEDULED'
                        ? 'Retry Scheduled (Every 2m)'
                        : 'Pending Driver Acceptance'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                  {driversNotFound
                    ? 'Ops escalation raised automatically.'
                    : dispatchStatus === 'RETRY_SCHEDULED'
                      ? 'Waiting 2 min before next 10km search run (max 5 runs).'
                      : 'Cron scans within 10km starting T-30m (leaving 20m arrival).'}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 2 (Split Section): Left = Google Map, Right = Ordered Pickup Directions & Employees */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))',
          gap: 18,
          alignItems: 'start',
        }}
      >
        {/* LEFT PANE: Google Maps Actual Route & Pickup Pins */}
        <div
          style={{
            padding: 16,
            borderRadius: 12,
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                Route Map
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Numbered employee pickup stops, road path, and office campus destination
              </div>
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 999,
                backgroundColor: directions?.isRealRoad ? 'rgba(22, 163, 74, 0.14)' : 'rgba(217, 119, 6, 0.14)',
                color: directions?.isRealRoad ? 'var(--color-success-text)' : 'var(--color-warning-text)',
              }}
            >
              {directions?.isRealRoad ? 'Road Directions' : 'Planned Route'}
            </span>
          </div>

          <LazyMount
            minHeight={520}
            fallback={<ContentLoadingSkeleton kind="map" height={520} label="Preparing route map…" />}
          >
            <LazyGoogleRouteMap
              office={
                route.office && route.office.latitude != null && route.office.longitude != null
                  ? {
                      name: route.office.name,
                      addressText: route.office.addressText,
                      lat: Number(route.office.latitude),
                      lng: Number(route.office.longitude),
                    }
                  : null
              }
              stops={mapStops}
              decodedPath={directions?.decodedPath}
              highlightedStopSequence={highlightedStop}
              onSelectStop={(seq) => setHighlightedStop(seq)}
              height={520}
            />
          </LazyMount>
        </div>

        {/* RIGHT PANE: Ordered Pickup Directions & Passenger Contacts */}
        <div
          style={{
            padding: 16,
            borderRadius: 12,
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                Pickup Directions &amp; Employee Manifest
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Real-time leg travel durations and up to 10-minute wait buffer per stop
              </div>
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
              <Users size={14} /> {orderedStops.length} Stops
            </span>
          </div>

          {orderedStops.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
              No stops attached to this route yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {orderedStops.map((stop, idx) => {
                const leg = legByFromStopId.get(stop.id) || directions?.legs?.[idx];
                const isHighlighted = highlightedStop === stop.stopSequence;
                const dwellMin = Math.round((stop.dwellBufferSeconds ?? leg?.dwellBufferSeconds ?? 300) / 60);
                const empName = stop.employeeName || stop.employee?.fullName || `Stop #${stop.stopSequence}`;
                const empPhone = stop.employeePhone || stop.employee?.phoneNumber;
                const empCode = stop.employee?.employeeCode;
                const address = stop.addressText || stop.address || stop.locationName || 'Pickup Coordinates';

                return (
                  <div
                    key={stop.id}
                    onClick={() => setHighlightedStop(stop.stopSequence)}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: isHighlighted
                        ? '1px solid var(--brand-primary)'
                        : '1px solid var(--border-subtle)',
                      backgroundColor: isHighlighted
                        ? 'var(--brand-primary-subtle, rgba(var(--brand-primary-rgb), 0.08))'
                        : 'var(--bg-surface-muted)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: '50%',
                            backgroundColor: 'var(--brand-action)',
                            color: '#FFFFFF',
                            fontSize: 12,
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {stop.stopSequence}
                        </span>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                            {empName}{' '}
                            {empCode && (
                              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                                ({empCode})
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {stop.stopType} • ETA {formatIstTime(stop.plannedEta)} • Wait {dwellMin}m (max 10m)
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={stop.status} size="sm" />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                      <MapPin size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                      <span>{address}</span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      {empPhone ? (
                        <a
                          href={`tel:${empPhone}`}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 12,
                            fontWeight: 600,
                            color: 'var(--brand-primary)',
                            textDecoration: 'none',
                          }}
                        >
                          <Phone size={12} /> {empPhone}
                        </a>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Phone not listed</span>
                      )}
                      {stop.employee?.department && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          Dept: {stop.employee.department}
                        </span>
                      )}
                    </div>

                    {leg && (
                      <div
                        style={{
                          marginTop: 2,
                          padding: '8px 10px',
                          borderRadius: 8,
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px dashed var(--border-subtle)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', fontWeight: 600 }}>
                          <Navigation size={13} color="var(--brand-primary)" />
                          Next → {leg.toLabel}
                        </span>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                          {leg.trafficDurationMinutes} min • {leg.distanceKm} km
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}

              {route.direction === 'LOGIN' && route.office && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    backgroundColor: 'rgba(21, 128, 61, 0.08)',
                    border: '1px solid rgba(21, 128, 61, 0.25)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Building2 size={16} color="var(--color-success-text)" />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-success-text)' }}>
                        Destination: {route.office.name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {route.office.addressText || 'Office Campus Dropoff'}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-success-text)' }}>
                    {formatIstTime(route.targetOfficeArrivalTime)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

