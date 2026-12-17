'use client';

import React, { useCallback, useState, useEffect } from 'react';
import Link from 'next/link';
import { ContentLoadingSkeleton, LazyMount } from '@adhocx/ui/page-loading';
import {
  Car,
  Clock,
  ArrowRight,
  CheckCircle2,
  Navigation,
  Users,
} from 'lucide-react';
import { MetricCard } from '../../components/common/Cards/MetricCard';
import { FilterBar } from '../../components/common/Filters/FilterBar';
import { InlineAlert } from '../../components/common/Status/StateViews';
import { LazyScrollSentinel } from '../../components/common/Loading/LazyScrollSentinel';
import { LazyGoogleRouteMap } from '../../components/maps/LazyGoogleRouteMap';
import { routesApi, analyticsApi } from '../../lib/api/corporate';
import type { RouteListItem, Dashboard, RouteTracking } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import { useCorporateRealtime } from '../../lib/realtime/CorporateRealtimeContext';
import { todayIst } from '../../lib/format';
import { useLazySlice } from '../../lib/hooks/useInfiniteScroll';

export default function LiveOperationsMapPage() {
  const { tenantId } = useSession();
  const activeTenantId = tenantId;

  const [routes, setRoutes] = useState<RouteListItem[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<RouteListItem | null>(null);
  const [tracking, setTracking] = useState<RouteTracking | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [filterType, setFilterType] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(() => {
    if (!activeTenantId) {
      setRoutes([]);
      setDashboard(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const today = todayIst();

    Promise.all([
      routesApi.list(activeTenantId, { status: 'IN_TRANSIT' }),
      analyticsApi.dashboard({ tenantId: activeTenantId, from: today, to: today }),
    ])
      .then(([rts, dash]) => {
        setRoutes(rts);
        setDashboard(dash);
        setSelectedRoute((current) => rts.find((route) => route.id === current?.id) || rts[0] || null);
      })
      .catch((err) => {
        console.error('Failed to load live operations data:', err);
        setLoadError('Unable to load live operations data. Please try again.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [activeTenantId]);

  useEffect(() => {
    loadData();
    if (!activeTenantId) return;
    const timer = setInterval(loadData, 15000);
    return () => clearInterval(timer);
  }, [activeTenantId, loadData]);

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
      loadData();
    },
  );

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
          console.error('Failed to load route GPS data:', err);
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

  const filteredRoutes = routes.filter((rt) => {
    if (filterType === 'LOGIN') return rt.direction === 'LOGIN';
    if (filterType === 'LOGOUT') return rt.direction === 'LOGOUT';
    return true;
  });
  const { visibleItems: visibleRoutes, hasMore, sentinelRef } = useLazySlice(
    filteredRoutes,
    filterType,
    20,
  );
  const showInitialSkeleton = loading && routes.length === 0 && !dashboard;

  const activeTripsCount = routes.length;
  const employeesServed = dashboard?.employeesServed ?? 0;
  const vehiclesCount = new Set(routes.map((route) => route.vehicleId).filter(Boolean)).size;
  const completedToday = dashboard?.trips?.byStatus?.['COMPLETED'] ?? 0;
  const delayedCount = dashboard?.punctuality?.latePickups ?? 0;

  const currentPlate = selectedRoute?.vehicle?.registrationNumber || selectedRoute?.vehiclePlate || '—';
  const mapStops = selectedRoute?.stops?.map((stop) => ({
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
  })) ?? [];

  return (
    <div className="cu-page">
      {/* Title & Controls */}
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title">
            Live Operations — Map View
          </h1>
          <p className="cu-page-subtitle">
            Track all active trips, vehicles and employee pickups in real time
          </p>
        </div>

        <FilterBar
          showOffices={true}
          showTripTypes={true}
          showDateRange={false}
          liveStatusText="Live Telemetry"
          onRefresh={loadData}
        />
      </div>

      <InlineAlert tone="info">
        <Clock size={15} style={{ color: 'var(--brand-primary)', flexShrink: 0, verticalAlign: 'middle', marginRight: 8 }} />
        <strong>Standard 6-Hour Cutoff Rule:</strong> Route toggles, cancellations, and employee roster changes apply only to shifts 6+ hours away. Active and near-term rides continue as scheduled.
      </InlineAlert>

      <section className="cu-summary-grid" aria-label="Live fleet summary">
        <MetricCard label="Active Trips" value={activeTripsCount} loading={showInitialSkeleton} icon={<Car size={16} />} category="success" />
        <MetricCard label="Employees" value={employeesServed} loading={showInitialSkeleton} icon={<Users size={16} />} category="primary" />
        <MetricCard label="Vehicles on active trips" value={vehiclesCount} loading={showInitialSkeleton} icon={<Car size={16} />} category="info" />
        <MetricCard label="Routes" value={routes.length} loading={showInitialSkeleton} icon={<Navigation size={16} />} category="warning" />
        <MetricCard label="Delayed" value={delayedCount} loading={showInitialSkeleton} icon={<Clock size={16} />} category="danger" />
        <MetricCard label="Completed Today" value={completedToday} loading={showInitialSkeleton} icon={<CheckCircle2 size={16} />} category="success" />
      </section>

      {/* Main Map + Trips Feed Split */}
      {loadError && (
        <InlineAlert tone="danger">{loadError}</InlineAlert>
      )}
      <div className="cu-grid-2col" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))' }}>
        {/* Left: Large Interactive Map Canvas */}
        <div className="cu-card">
          <div className="cu-card-header">
            <div>
              <h2 className="cu-card-title">
                Corridor: {selectedRoute?.routeNumber ?? '—'}
              </h2>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Driver: <strong>{selectedRoute?.driver?.fullName ?? selectedRoute?.driverName ?? '—'}</strong> ({selectedRoute?.driver?.phone ?? selectedRoute?.driverPhone ?? '—'}) · Vehicle: <strong>{currentPlate}</strong>
              </p>
            </div>

            {selectedRoute && (
              <Link
                href={`/live/trips?id=${selectedRoute.id}`}
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--brand-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span>Inspect Trip Details</span>
                <ArrowRight size={13} />
              </Link>
            )}
          </div>

          {showInitialSkeleton ? (
            <ContentLoadingSkeleton kind="map" height={440} label="Loading live corridor map…" />
          ) : selectedRoute ? (
            <LazyMount
              minHeight={440}
              fallback={<ContentLoadingSkeleton kind="map" height={440} label="Preparing live corridor map…" />}
            >
              <LazyGoogleRouteMap
                height={440}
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
          ) : (
            <div style={{ height: 440, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)' }}>
              No active routes are available for this tenant.
            </div>
          )}
        </div>

        {/* Right: Active Trips Feed */}
        <div className="cu-card">
          <div className="cu-card-header">
            <h2 className="cu-card-title">
              Active Trips ({filteredRoutes.length})
            </h2>
            <div className="cu-chip-row">
              <button
                onClick={() => setFilterType('ALL')}
                className={`cu-chip${filterType === 'ALL' ? ' cu-chip--active' : ''}`}
              >
                All
              </button>
              <button
                onClick={() => setFilterType('LOGIN')}
                className={`cu-chip${filterType === 'LOGIN' ? ' cu-chip--active' : ''}`}
              >
                Login
              </button>
              <button
                onClick={() => setFilterType('LOGOUT')}
                className={`cu-chip${filterType === 'LOGOUT' ? ' cu-chip--active' : ''}`}
              >
                Logout
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '420px', overflowY: 'auto' }}>
            {showInitialSkeleton ? (
              <ContentLoadingSkeleton kind="list" count={5} label="Loading active trips…" />
            ) : filteredRoutes.length === 0 ? (
              <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                <Car size={32} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
                <div style={{ fontSize: '14px', fontWeight: 600 }}>No Active Trips in Corridor</div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Vehicles will appear here as live GPS signals arrive.
                </div>
              </div>
            ) : (
              <>
                {visibleRoutes.map((rt) => {
                  const isSelected = selectedRoute?.id === rt.id;
                  return (
                    <div
                      key={rt.id}
                      onClick={() => setSelectedRoute(rt)}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: `1px solid ${isSelected ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                        backgroundColor: isSelected ? 'var(--brand-primary-subtle)' : 'var(--bg-surface)',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {rt.vehicle?.registrationNumber ?? rt.vehiclePlate ?? '—'}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-success)', backgroundColor: 'var(--color-success-bg)', padding: '2px 6px', borderRadius: '4px' }}>
                          {rt.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {rt.direction} · {rt.driver?.fullName ?? rt.driverName ?? '—'} · {rt._count?.stops ?? rt.stopsCount ?? 0} stops
                      </div>
                    </div>
                  );
                })}
                <LazyScrollSentinel
                  sentinelRef={sentinelRef}
                  hasMore={hasMore}
                  label="Loading more active trips…"
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
