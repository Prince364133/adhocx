'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ContentLoadingSkeleton, LazyMount } from '@adhocx/ui/page-loading';
import { Car, MapPin, Radio, Search, User } from 'lucide-react';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { LazyScrollSentinel } from '../../../components/common/Loading/LazyScrollSentinel';
import { LazyGoogleRouteMap } from '../../../components/maps/LazyGoogleRouteMap';
import { employeeApi, routesApi } from '../../../lib/api/corporate';
import type { CorporateEmployee, CorporateRoute, RouteTracking } from '../../../lib/api/types';
import { useSession } from '../../../lib/auth/SessionContext';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';

export default function EmployeeLiveTrackingPage() {
  const { tenantId } = useSession();
  const [employees, setEmployees] = useState<CorporateEmployee[]>([]);
  const [routes, setRoutes] = useState<CorporateRoute[]>([]);
  const [tracking, setTracking] = useState<RouteTracking | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) {
      setEmployees([]);
      setRoutes([]);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      employeeApi.list(tenantId, { limit: 100 }),
      routesApi.list(tenantId, { status: 'IN_TRANSIT' }),
    ])
      .then(([employeeResult, routeResult]) => {
        if (!active) return;
        const employeeItems = employeeResult.items;
        setEmployees(employeeItems);
        setRoutes(routeResult);
        setSelectedId((current) => employeeItems.some((employee) => employee.id === current)
          ? current
          : employeeItems[0]?.id ?? null);
      })
      .catch((err) => {
        console.error('Failed to load employee tracking data:', err);
        if (active) setError('Unable to load employee and route records. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tenantId]);

  const selectedEmployee = employees.find((employee) => employee.id === selectedId) ?? null;
  const selectedRoute = useMemo(
    () => selectedEmployee
      ? routes.find((route) => route.stops?.some((stop) => stop.employee?.id === selectedEmployee.id)) ?? null
      : null,
    [routes, selectedEmployee],
  );

  useEffect(() => {
    if (!selectedRoute) {
      setTracking(null);
      return;
    }

    let active = true;
    const loadTracking = () => {
      routesApi.tracking(selectedRoute.id)
        .then((data) => {
          if (active) setTracking(data);
        })
        .catch((err) => {
          console.error('Failed to load employee route GPS data:', err);
          if (active) setTracking(null);
        });
    };
    loadTracking();
    const timer = setInterval(loadTracking, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedRoute?.id]);

  const searchResults = employees.filter((employee) => {
    const query = search.trim().toLowerCase();
    return !query || [
      employee.fullName,
      employee.employeeCode,
      employee.department,
    ].some((value) => value?.toLowerCase().includes(query));
  });
  const { visibleItems: visibleEmployees, hasMore, sentinelRef } = useLazySlice(
    searchResults,
    search,
    30,
  );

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
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title">Employee Tracking</h1>
          <p className="cu-page-subtitle">Employee, route, and GPS details from this company&apos;s active transport records</p>
        </div>
      </div>

      <div className="cu-card cu-card--flat" style={{ padding: 16 }}>
        <div style={{ position: 'relative', maxWidth: 480 }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
          <input
            type="search"
            className="field-input"
            style={{ paddingLeft: 38, height: 40 }}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search employee name, ID, or department..."
            aria-label="Search employees"
          />
        </div>
        {loading ? (
          <div style={{ marginTop: 14 }}>
            <ContentLoadingSkeleton kind="list" count={4} label="Loading tenant employees and active routes…" />
          </div>
        ) : error ? (
          <InlineAlert tone="danger">{error}</InlineAlert>
        ) : searchResults.length === 0 ? (
          <div className="cu-empty" style={{ border: 'none', background: 'transparent' }}>
            <div className="cu-empty-text" style={{ maxWidth: 'none' }}>No tenant employees match this search.</div>
          </div>
        ) : (
          <>
            <div className="cu-chip-row" style={{ marginTop: 14 }}>
              {visibleEmployees.map((employee) => (
                <button
                  type="button"
                  key={employee.id}
                  onClick={() => setSelectedId(employee.id)}
                  aria-pressed={selectedId === employee.id}
                  className={`cu-chip${selectedId === employee.id ? ' cu-chip--active' : ''}`}
                >
                  {employee.fullName} · {employee.employeeCode}
                </button>
              ))}
            </div>
            <LazyScrollSentinel
              sentinelRef={sentinelRef}
              hasMore={hasMore}
              label="Loading more employees…"
            />
          </>
        )}
      </div>

      {selectedEmployee && (
        <div className="cu-grid-2col">
          <section className="cu-card">
            <h2 className="cu-card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <User size={17} /> {selectedEmployee.fullName}
            </h2>
            <dl className="cu-kv-grid">
              <div className="cu-kv"><dt>Employee ID</dt><dd>{selectedEmployee.employeeCode}</dd></div>
              <div className="cu-kv"><dt>Status</dt><dd>{selectedEmployee.isActive ? 'Active' : 'Inactive'}</dd></div>
              <div className="cu-kv"><dt>Department</dt><dd>{selectedEmployee.department ?? '—'}</dd></div>
              <div className="cu-kv"><dt>Office</dt><dd>{selectedEmployee.office?.name ?? '—'}</dd></div>
              <div className="cu-kv" style={{ gridColumn: '1 / -1' }}>
                <dt><MapPin size={13} style={{ verticalAlign: 'middle' }} /> Saved pickup address</dt>
                <dd>{selectedEmployee.locations?.find((location) => location.isDefault)?.addressText ?? selectedEmployee.locations?.[0]?.addressText ?? '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="cu-card">
            <h2 className="cu-card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Car size={17} /> Active route
            </h2>
            {selectedRoute ? (
              <>
                <p>Route: {selectedRoute.routeNumber ?? selectedRoute.routeCode ?? selectedRoute.id}</p>
                <p>Driver: {selectedRoute.driver?.fullName ?? selectedRoute.driverName ?? '—'}</p>
                <p>Vehicle: {selectedRoute.vehicle?.registrationNumber ?? selectedRoute.vehiclePlate ?? '—'}</p>
                <p style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Radio size={14} /> GPS: {tracking?.gpsState ?? 'Unavailable'}
                  {tracking?.position && ` · recorded ${new Date(tracking.position.recordedAt).toLocaleString()}`}
                </p>
                <LazyMount
                  minHeight={340}
                  fallback={<ContentLoadingSkeleton kind="map" height={340} label="Preparing live map…" />}
                >
                  <LazyGoogleRouteMap
                    height={340}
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
              </>
            ) : (
              <p style={{ color: 'var(--text-secondary)' }}>No active route is linked to this employee.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
