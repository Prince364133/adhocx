'use client';

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ContentLoadingSkeleton, LazyMount, PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import { Clock, Navigation } from 'lucide-react';
import { LazyGoogleRouteMap } from '../../../portals/corporate/components/maps/LazyGoogleRouteMap';
import { routesApi } from '../../../portals/corporate/lib/api/corporate';
import { useSession } from '../../../portals/corporate/lib/auth/SessionContext';
import { useCorporateRealtime } from '../../../portals/corporate/lib/realtime/CorporateRealtimeContext';
import type { CorporateRoute, RouteTracking } from '../../../portals/corporate/lib/api/types';
import { CorporateHubProvider } from '../../../portals/corporate/CorporateHubProvider';

function LiveTripDetailsContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const session = useSession();
  const routeIdParam = (Array.isArray(params?.id) ? params.id[0] : params?.id) || searchParams.get('id');

  const [routes, setRoutes] = useState<CorporateRoute[]>([]);
  const [scheduledRoutes, setScheduledRoutes] = useState<CorporateRoute[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<CorporateRoute | null>(null);
  const [tracking, setTracking] = useState<RouteTracking | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'info' | 'employees' | 'timeline'>('info');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toggleNotice, setToggleNotice] = useState<{ kind: 'success' | 'warning'; message: string } | null>(null);

  const loadTrips = useCallback(() => {
    const tenantId = session.tenantId;
    Promise.all([
      routesApi.list(tenantId || undefined, { status: 'IN_TRANSIT' }),
      routesApi.list(tenantId || undefined, { limit: 50 }),
    ])
      .then(([activeData, allData]) => {
        const activeList = Array.isArray(activeData) ? activeData : [];
        const allList = Array.isArray(allData) ? allData : [];
        setRoutes(activeList);
        setScheduledRoutes(allList);
        if (activeList.length > 0) {
          const match = routeIdParam ? activeList.find((r) => r.id === routeIdParam) : null;
          setSelectedRoute(match || activeList[0]);
        } else {
          setSelectedRoute(null);
        }
      })
      .catch((err) => {
        console.warn('Failed to fetch routes:', err);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [routeIdParam, session.tenantId]);

  useEffect(() => {
    setLoading(true);
    loadTrips();
  }, [loadTrips]);

  useCorporateRealtime(
    [
      'OFFICE_ARRIVED_100M',
      'ROUTE_STOP_NO_SHOW',
      'EMPLOYEE_NO_SHOW',
      'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
      'ROUTE_TOGGLED',
      'ROUTE_CANCELLED',
      'ROUTES_RECREATED',
      'CORPORATE_ROUTE_ASSIGNED',
      'ROUTE_COMPLETED',
    ],
    () => {
      loadTrips();
    },
  );

  const handleToggleScheduledRoute = async (route: CorporateRoute) => {
    if (togglingId) return;
    const nextEnabled = route.isEnabled === false;
    setTogglingId(route.id);
    setToggleNotice(null);
    try {
      const res = await routesApi.toggle(route.id, { enabled: nextEnabled });
      setScheduledRoutes((prev) =>
        prev.map((item) =>
          item.id === route.id
            ? { ...item, isEnabled: res.isEnabled, status: res.status, disabledAt: res.disabledAt ?? null }
            : item,
        ),
      );
      setToggleNotice({
        kind: 'success',
        message: res.isEnabled
          ? `Route #${route.id.slice(0, 8)} enabled for automated dispatch.`
          : `Route #${route.id.slice(0, 8)} turned OFF. Rides within 6 hours remain active.`,
      });
    } catch (err: any) {
      setToggleNotice({
        kind: 'warning',
        message: err?.message || 'Standard 6-hour cutoff rule: Rides within 6 hours continue running as scheduled.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const selectedRouteId = selectedRoute?.id;
  useEffect(() => {
    if (!selectedRouteId) {
      setTracking(null);
      return;
    }

    let active = true;
    const loadTracking = () => {
      routesApi.tracking(selectedRouteId)
        .then((data) => {
          if (active) setTracking(data);
        })
        .catch((err) => {
          console.error('Failed to load trip GPS data:', err);
          if (active) setTracking(null);
        });
    };
    loadTracking();
    const timer = setInterval(loadTracking, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedRouteId]);

  if (loading) {
    return <PageLoadingSkeleton variant="map" />;
  }

  if (!selectedRoute) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            backgroundColor: 'rgba(87, 40, 178, 0.08)',
            border: '1px solid rgba(87, 40, 178, 0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 12.5,
            color: 'var(--text-primary)',
          }}
        >
          <Clock size={16} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
          <div>
            <strong>Standard 6-Hour Cutoff Rule:</strong> Scheduled routes default to <strong>ON</strong>. Any toggle OFF or roster update takes effect only for rides 6+ hours ahead (e.g., toggling OFF at 1:00 PM lets a 6:00 PM ride still run).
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
        <div className="surface-card" style={{ padding: '24px', color: 'var(--text-secondary)' }}>
          <div style={{ textAlign: 'center', marginBottom: scheduledRoutes.length > 0 ? 20 : 0 }}>
            No in-transit trips right now. Live telemetry appears once a route starts.
          </div>
          {scheduledRoutes.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                Scheduled Routes ({scheduledRoutes.length})
              </div>
              {scheduledRoutes.slice(0, 15).map((r) => {
                const isOn = r.isEnabled !== false && r.status !== 'CANCELLED';
                return (
                  <div
                    key={r.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-surface-muted)',
                      gap: 12,
                    }}
                  >
                    <div>
                      <Link href={`/trips/corporate-route/${r.id}`} style={{ fontWeight: 700, color: 'var(--text-primary)', textDecoration: 'none' }}>
                        Route #{r.id.slice(0, 8)} • {r.direction} • {r.shiftTime} IST
                      </Link>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        Status: {r.status} • {r.assignedPassengerCount}/{r.maxCapacity} pax
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isOn}
                      disabled={togglingId === r.id}
                      onClick={() => void handleToggleScheduledRoute(r)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: 999,
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: isOn ? 'rgba(22, 163, 74, 0.12)' : 'rgba(217, 119, 6, 0.12)',
                        color: isOn ? '#15803D' : '#B45309',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: togglingId === r.id ? 'wait' : 'pointer',
                      }}
                    >
                      {togglingId === r.id ? 'Saving…' : isOn ? 'ON' : 'OFF'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  const cabNumber = selectedRoute.vehicle?.licensePlate || selectedRoute.vehicle?.registrationNumber || selectedRoute.routeCode || '—';
  const driverName = selectedRoute.driver?.fullName || selectedRoute.driver?.name || '—';
  const vehicleModel = selectedRoute.vehicle?.model || '—';
  const seatsOccupied = selectedRoute.assignedPassengerCount;
  const totalSeats = selectedRoute.vehicle?.capacity || selectedRoute.maxCapacity;
  const distanceKm = selectedRoute.totalDistanceMeters
    ? (selectedRoute.totalDistanceMeters / 1000).toFixed(1)
    : selectedRoute.estDistanceMeters
    ? (selectedRoute.estDistanceMeters / 1000).toFixed(1)
    : '—';
  const stops = selectedRoute.stops || [];
  const mapStops = stops.map((stop) => ({
    id: stop.id,
    stopSequence: stop.stopSequence,
    stopType: stop.stopType,
    employeeName: stop.employee?.fullName ?? null,
    employeePhone: stop.employee?.phoneNumber ?? null,
    addressText: stop.addressText ?? stop.address ?? null,
    lat: Number(stop.latitude),
    lng: Number(stop.longitude),
    plannedEta: stop.plannedEta,
    dwellBufferSeconds: stop.dwellBufferSeconds,
    status: stop.status,
  }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div
        style={{
          padding: '12px 16px',
          borderRadius: 10,
          backgroundColor: 'rgba(87, 40, 178, 0.08)',
          border: '1px solid rgba(87, 40, 178, 0.25)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 12.5,
          color: 'var(--text-primary)',
        }}
      >
        <Clock size={16} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
        <div>
          <strong>Standard 6-Hour Cutoff Rule:</strong> Scheduled routes default to <strong>ON</strong>. Any toggle OFF or roster update takes effect only for rides 6+ hours ahead (e.g., toggling OFF at 1:00 PM lets a 6:00 PM ride still run).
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

      {/* Title & Action Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
              Trip Details — {cabNumber}
            </h1>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: 'var(--radius-pill)',
                backgroundColor: selectedRoute.status === 'IN_TRANSIT' ? '#DCFCE7' : '#F1F5F9',
                color: selectedRoute.status === 'IN_TRANSIT' ? '#16A34A' : '#64748B',
                border: `1px solid ${selectedRoute.status === 'IN_TRANSIT' ? '#86EFAC' : '#CBD5E1'}`,
              }}
            >
              {selectedRoute.status}
            </span>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Route {selectedRoute.routeCode} · Real-time status, waypoints, and passenger manifests
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {(() => {
            const isOn = selectedRoute.isEnabled !== false && selectedRoute.status !== 'CANCELLED';
            const withinSixHours = selectedRoute.targetPickup1Time
              ? Date.now() >= new Date(selectedRoute.targetPickup1Time).getTime() - 6 * 3600_000
              : false;
            const locked =
              withinSixHours ||
              selectedRoute.status === 'IN_TRANSIT' ||
              selectedRoute.status === 'ASSIGNED' ||
              selectedRoute.status === 'COMPLETED';
            return (
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                disabled={togglingId === selectedRoute.id || locked}
                title={
                  withinSixHours || locked
                    ? 'Within 6-hour cutoff or already active — ride continues as scheduled'
                    : isOn
                      ? 'Turn route OFF'
                      : 'Turn route ON'
                }
                onClick={() => void handleToggleScheduledRoute(selectedRoute)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 999,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: locked
                    ? 'var(--bg-surface-muted)'
                    : isOn
                      ? 'rgba(22, 163, 74, 0.12)'
                      : 'rgba(217, 119, 6, 0.12)',
                  color: locked ? 'var(--text-muted)' : isOn ? '#15803D' : '#B45309',
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: locked ? 'not-allowed' : 'pointer',
                  opacity: locked ? 0.72 : 1,
                }}
              >
                {togglingId === selectedRoute.id ? 'Saving…' : isOn ? 'Route ON' : 'Route OFF'}
              </button>
            );
          })()}
          {routes.length > 1 && (
            <>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>Select Trip:</span>
              <select
                value={selectedRoute.id}
                onChange={(e) => {
                  const target = routes.find((r) => r.id === e.target.value);
                  if (target) setSelectedRoute(target);
                }}
                style={{
                  height: 36,
                  padding: '0 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                }}
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.routeCode ?? r.id} - {r.vehicle?.licensePlate || r.vehicle?.registrationNumber || '—'} ({r.status})
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      {/* Main 2-Column Split */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '20px' }}>
        {/* Left Side: Route Map + Fleet Stats Strip */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', flex: '1 1 55%' }}>
          <div className="surface-card" style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Navigation size={15} color="#5728B2" />
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Sequential Waypoint Route
                </span>
              </div>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {stops.length} Stops Configured
              </span>
            </div>

            <LazyMount
              minHeight={360}
              fallback={<ContentLoadingSkeleton kind="map" height={360} label="Preparing route map…" />}
            >
              <LazyGoogleRouteMap
                height={360}
                office={selectedRoute.office?.latitude !== undefined && selectedRoute.office.longitude !== undefined
                  ? {
                      name: selectedRoute.office.name,
                      addressText: selectedRoute.office.addressText,
                      lat: Number(selectedRoute.office.latitude),
                      lng: Number(selectedRoute.office.longitude),
                    }
                  : null}
                stops={mapStops}
                livePosition={tracking?.position ? {
                  lat: tracking.position.lat,
                  lng: tracking.position.lng,
                  recordedAt: tracking.position.recordedAt,
                  gpsState: tracking.gpsState,
                } : null}
              />
            </LazyMount>
          </div>

          {/* Bottom Driver & Vehicle Summary Card */}
          <div
            className="surface-card"
            style={{
              padding: '16px 20px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
              gap: '14px',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Driver</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span>{driverName}</span>
                {selectedRoute.driver?.rating != null && (
                  <span style={{ fontSize: '11px', color: '#D97706', display: 'flex', alignItems: 'center' }}>
                    ★ {selectedRoute.driver.rating.toFixed(1)}
                  </span>
                )}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Vehicle</div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {vehicleModel}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Capacity</div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#5728B2' }}>
                {totalSeats ? `${seatsOccupied} / ${totalSeats} Seats` : '—'}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Total Stops</div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {stops.length} Stops
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Distance</div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {distanceKm} km
              </div>
            </div>
          </div>
        </div>

        {/* Right Side: Tabbed Details (Trip Info / Employees / Timeline) */}
        <div className="surface-card" style={{ padding: '20px', flex: '1 1 45%' }}>
          {/* Tabs */}
          <div style={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)', marginBottom: '18px' }}>
            <button
              onClick={() => setActiveTab('info')}
              style={{
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: 700,
                border: 'none',
                backgroundColor: 'transparent',
                color: activeTab === 'info' ? '#5728B2' : '#64748B',
                borderBottom: `2px solid ${activeTab === 'info' ? '#5728B2' : 'transparent'}`,
                cursor: 'pointer',
              }}
            >
              Trip Info
            </button>
            <button
              onClick={() => setActiveTab('employees')}
              style={{
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: 700,
                border: 'none',
                backgroundColor: 'transparent',
                color: activeTab === 'employees' ? '#5728B2' : '#64748B',
                borderBottom: `2px solid ${activeTab === 'employees' ? '#5728B2' : 'transparent'}`,
                cursor: 'pointer',
              }}
            >
              Waypoints & Passengers ({stops.length})
            </button>
            <button
              onClick={() => setActiveTab('timeline')}
              style={{
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: 700,
                border: 'none',
                backgroundColor: 'transparent',
                color: activeTab === 'timeline' ? '#5728B2' : '#64748B',
                borderBottom: `2px solid ${activeTab === 'timeline' ? '#5728B2' : 'transparent'}`,
                cursor: 'pointer',
              }}
            >
              Timeline
            </button>
          </div>

          {/* Tab 1: Trip Info */}
          {activeTab === 'info' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Route Identifier</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{selectedRoute.routeCode}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Planned Start</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {selectedRoute.plannedStartTime ? new Date(selectedRoute.plannedStartTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Actual / Dispatched Start</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#D97706' }}>
                  {selectedRoute.actualStartTime ? new Date(selectedRoute.actualStartTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Planned End</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#16A34A' }}>
                  {selectedRoute.plannedEndTime ? new Date(selectedRoute.plannedEndTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Trip Distance</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{distanceKm} km</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Status</span>
                <span style={{ fontSize: '12px', fontWeight: 800, color: '#16A34A', backgroundColor: '#DCFCE7', padding: '2px 8px', borderRadius: '4px' }}>
                  {selectedRoute.status}
                </span>
              </div>
            </div>
          )}

          {/* Tab 2: Employees / Stops */}
          {activeTab === 'employees' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {stops.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
                  No stops configured for this route yet.
                </div>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Stop #</th>
                        <th>Location</th>
                        <th>Scheduled</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stops.map((stop, idx) => (
                        <tr key={stop.id || idx}>
                          <td style={{ fontWeight: 700 }}>Stop {stop.sequence || idx + 1}</td>
                          <td>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                              {stop.locationName || `Waypoint ${stop.sequence || idx + 1}`}
                            </div>
                            {stop.address && (
                              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                {stop.address}
                              </div>
                            )}
                          </td>
                          <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                            {stop.plannedTime ? new Date(stop.plannedTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                          </td>
                          <td>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                color: stop.status === 'COMPLETED' ? '#16A34A' : '#D97706',
                                backgroundColor: stop.status === 'COMPLETED' ? '#DCFCE7' : '#FEF3C7',
                                padding: '2px 6px',
                                borderRadius: '4px',
                              }}
                            >
                              {stop.status || '—'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Timeline */}
          {activeTab === 'timeline' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {stops.map((stop, idx) => {
                const isCompleted = stop.status === 'COMPLETED';
                return (
                  <div key={stop.id || idx} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                    <div
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: '50%',
                        backgroundColor: isCompleted ? '#DCFCE7' : '#EFF6FF',
                        color: isCompleted ? '#16A34A' : '#5728B2',
                        border: `2px solid ${isCompleted ? '#16A34A' : '#5728B2'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '11px',
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {stop.sequence || idx + 1}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {stop.locationName || `Stop ${stop.sequence || idx + 1}`}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {stop.plannedTime ? new Date(stop.plannedTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {stop.address || '—'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function LiveTripDetailsPage() {
  return (
    <CorporateHubProvider>
      <Suspense fallback={<PageLoadingSkeleton variant="map" />}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
              Migrated View: Corporate Portal — Live Trips Tracker (/live/trips)
            </span>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Source: apps/corporate/src/app/live/trips/page.tsx
            </span>
          </div>
          <LiveTripDetailsContent />
        </div>
      </Suspense>
    </CorporateHubProvider>
  );
}
