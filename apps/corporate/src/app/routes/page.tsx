'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ContentLoadingSkeleton, PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import { MetricCard } from '../../components/common/Cards/MetricCard';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  Car,
  Clock,
  MapPin,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  Route as RouteIcon,
  Search,
  Users,
} from 'lucide-react';
import { LazyScrollSentinel } from '../../components/common/Loading/LazyScrollSentinel';
import { routesApi } from '../../lib/api/corporate';
import type { RouteListItem } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import { useCorporateRealtime } from '../../lib/realtime/CorporateRealtimeContext';
import { useLazySlice } from '../../lib/hooks/useInfiniteScroll';
import { Button } from '../../components/common/Buttons/Button';
import { StatusBadge } from '../../components/common/Badge/StatusBadge';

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

function getEffectiveDispatchStatus(route: RouteListItem): string {
  if (route.dispatchStatus) return route.dispatchStatus;
  if (route.driverId || route.status === 'ASSIGNED' || route.status === 'IN_TRANSIT' || route.status === 'COMPLETED') {
    return 'DRIVER_ASSIGNED';
  }
  return route.status === 'DISPATCHING' ? 'OFFERED' : 'PENDING';
}

export default function CorporateRoutesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const detailQuery = pathname?.startsWith('/manager') ? '?from=manager' : '';
  const session = useSession();

  const [routes, setRoutes] = useState<RouteListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [shiftDate, setShiftDate] = useState('');
  const [direction, setDirection] = useState<'' | 'LOGIN' | 'LOGOUT'>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [dispatchFilter, setDispatchFilter] = useState<string>('ALL');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toggleNotice, setToggleNotice] = useState<{ kind: 'success' | 'warning'; message: string } | null>(null);

  const loadRoutes = useCallback(async () => {
    if (session.status !== 'ready' || !session.tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await routesApi.list(session.tenantId, {
        shiftDate: shiftDate || undefined,
        direction: direction || undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        dispatchStatus: dispatchFilter !== 'ALL' ? dispatchFilter : undefined,
        search: searchQuery.trim() || undefined,
        includeStops: true,
        limit: 200,
      });
      setRoutes(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not fetch routes for your company.');
    } finally {
      setLoading(false);
    }
  }, [session.status, session.tenantId, shiftDate, direction, statusFilter, dispatchFilter, searchQuery]);

  useEffect(() => {
    if (session.status !== 'ready') return;
    const timer = setTimeout(() => {
      void loadRoutes();
    }, 180);
    return () => clearTimeout(timer);
  }, [session.status, loadRoutes]);

  useCorporateRealtime(
    [
      'OFFICE_ARRIVED_100M',
      'EMPLOYEE_NO_SHOW',
      'ROUTE_STOP_NO_SHOW',
      'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
      'ROUTE_TOGGLED',
      'ROUTE_CANCELLED',
      'ROUTES_RECREATED',
      'CORPORATE_ROUTE_ASSIGNED',
      'CORPORATE_DISPATCH_DRIVERS_NOT_FOUND',
      'ROUTE_COMPLETED',
    ],
    () => {
      void loadRoutes();
    },
  );

  const handleToggleRoute = useCallback(
    async (e: React.MouseEvent, route: RouteListItem) => {
      e.stopPropagation();
      if (togglingId) return;
      const nextEnabled = route.isEnabled === false;
      setTogglingId(route.id);
      setToggleNotice(null);
      try {
        const res = await routesApi.toggle(route.id, {
          enabled: nextEnabled,
          reason: nextEnabled ? 'Enabled via Corporate Portal' : 'Disabled via Corporate Portal',
        });
        setRoutes((prev) =>
          prev.map((item) =>
            item.id === route.id
              ? {
                  ...item,
                  isEnabled: res.isEnabled,
                  status: res.status,
                  disabledAt: res.disabledAt ?? null,
                  disabledReason: res.disabledReason ?? null,
                }
              : item,
          ),
        );
        setToggleNotice({
          kind: 'success',
          message: res.isEnabled
            ? `Route #${route.id.slice(0, 8)} turned ON and scheduled for automated dispatch.`
            : `Route #${route.id.slice(0, 8)} turned OFF. Rides within 6 hours remain unaffected.`,
        });
      } catch (err: any) {
        setToggleNotice({
          kind: 'warning',
          message:
            err?.message ||
            'Standard 6-hour cutoff rule: Changes within 6 hours keep the current ride running as scheduled.',
        });
      } finally {
        setTogglingId(null);
      }
    },
    [togglingId],
  );

  const metrics = useMemo(() => {
    const total = routes.length;
    const assigned = routes.filter((r) => Boolean(r.driverId || r.status === 'ASSIGNED' || r.status === 'IN_TRANSIT' || r.status === 'COMPLETED')).length;
    const noDrivers = routes.filter((r) => getEffectiveDispatchStatus(r) === 'NO_DRIVERS_FOUND').length;
    const searching = Math.max(0, total - assigned - noDrivers);
    const totalPassengers = routes.reduce((acc, r) => acc + (r.assignedPassengerCount || 0), 0);
    return { total, assigned, noDrivers, searching, totalPassengers };
  }, [routes]);

  const { visibleItems: visibleRoutes, hasMore, sentinelRef } = useLazySlice(
    routes,
    `${searchQuery}|${shiftDate}|${direction}|${statusFilter}|${dispatchFilter}`,
    20,
  );

  if (session.status === 'loading') {
    return <PageLoadingSkeleton variant="table" />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1400, margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 16,
          padding: '20px 24px',
          borderRadius: 12,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              backgroundColor: 'var(--brand-primary-subtle, rgba(var(--brand-primary-rgb), 0.12))',
              color: 'var(--brand-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <RouteIcon size={20} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>
              {session.tenant?.name ? `${session.tenant.name} — Routes & Dispatch` : 'Routes & Dispatch'}
            </h1>
            <p style={{ margin: '2px 0 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
              View employee pickup routes, Google Maps directions, live traffic ETAs, and autonomous dispatch updates.
            </p>
          </div>
        </div>

        <Button
          variant="secondary"
          leftIcon={<RefreshCw size={15} />}
          onClick={() => void loadRoutes()}
          disabled={loading}
        >
          Refresh Routes
        </Button>
      </div>

      {/* Platform 6-Hour Cutoff Rule Banner */}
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
          <strong>Standard 6-Hour Platform Rule:</strong> All routes are <strong>ON</strong> by default. Turning a route OFF or modifying rosters/shifts requires <strong>at least 6 hours notice</strong> before pickup — updates inside 6 hours (for example, toggling at 1:00 PM for a 6:00 PM ride) leave that ride running and apply only to trips 6+ hours ahead.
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
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span>{toggleNotice.message}</span>
          <button
            type="button"
            onClick={() => setToggleNotice(null)}
            style={{ background: 'none', border: 'none', color: 'inherit', fontWeight: 700, cursor: 'pointer' }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Cards — clickable filters */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <MetricCard
          label="Company Routes"
          value={metrics.total}
          loading={loading}
          subtext={`${metrics.totalPassengers} employees commuting`}
          icon={<RouteIcon size={18} />}
          highlightColor="var(--brand-primary)"
          active={statusFilter === 'ALL' && dispatchFilter === 'ALL'}
          onClick={() => {
            setStatusFilter('ALL');
            setDispatchFilter('ALL');
          }}
        />
        <MetricCard
          label="Drivers Confirmed"
          value={metrics.assigned}
          loading={loading}
          subtext="Cab & chauffeur allocated"
          icon={<Car size={18} />}
          highlightColor="var(--color-success)"
          active={dispatchFilter === 'DRIVER_ASSIGNED' && statusFilter === 'ALL'}
          onClick={() => {
            if (dispatchFilter === 'DRIVER_ASSIGNED' && statusFilter === 'ALL') {
              setDispatchFilter('ALL');
            } else {
              setStatusFilter('ALL');
              setDispatchFilter('DRIVER_ASSIGNED');
            }
          }}
        />
        <MetricCard
          label="Automated Search"
          value={metrics.searching}
          loading={loading}
          subtext="10km radius dispatch cron"
          icon={<Radio size={18} />}
          highlightColor="#D97706"
          active={dispatchFilter === 'SEARCHING' && statusFilter === 'ALL'}
          onClick={() => {
            if (dispatchFilter === 'SEARCHING' && statusFilter === 'ALL') {
              setDispatchFilter('ALL');
            } else {
              setStatusFilter('ALL');
              setDispatchFilter('SEARCHING');
            }
          }}
        />
        <MetricCard
          label="Drivers Not Found"
          value={metrics.noDrivers}
          loading={loading}
          subtext="Escalated to Operations team"
          icon={<AlertTriangle size={18} />}
          highlightColor="#DC2626"
          active={dispatchFilter === 'NO_DRIVERS_FOUND' && statusFilter === 'ALL'}
          onClick={() => {
            if (dispatchFilter === 'NO_DRIVERS_FOUND' && statusFilter === 'ALL') {
              setDispatchFilter('ALL');
            } else {
              setStatusFilter('ALL');
              setDispatchFilter('NO_DRIVERS_FOUND');
            }
          }}
        />
      </div>

      {/* Drivers Not Found Alert Banner */}
      {metrics.noDrivers > 0 && dispatchFilter !== 'NO_DRIVERS_FOUND' && (
        <div
          style={{
            padding: '14px 18px',
            borderRadius: 10,
            backgroundColor: 'rgba(220, 38, 38, 0.1)',
            border: '1px solid rgba(220, 38, 38, 0.35)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#DC2626' }}>
            <AlertTriangle size={18} />
            <div>
              <strong style={{ fontSize: 13 }}>
                Drivers not found for {metrics.noDrivers} route{metrics.noDrivers === 1 ? '' : 's'}
              </strong>
                      <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                No nearby driver accepted during the 10-minute / 10km dispatch search window. Operations dispatchers have been alerted.
              </div>
            </div>
          </div>
          <Button variant="danger" size="sm" onClick={() => setDispatchFilter('NO_DRIVERS_FOUND')}>
            Filter Unfulfilled Routes
          </Button>
        </div>
      )}

      {/* Filters */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: 12,
          padding: '16px 18px',
          borderRadius: 10,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5 }}>
            Search Route / Employee / Driver
          </label>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Employee name, phone, cab..."
              style={{
                width: '100%',
                height: 36,
                padding: '0 10px 0 32px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-surface-muted)',
                color: 'var(--text-primary)',
                fontSize: 12,
              }}
            />
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5 }}>
            Shift Date
          </label>
          <div style={{ display: 'flex', gap: 6 }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Calendar
                size={14}
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }}
              />
              <input
                type="date"
                value={shiftDate}
                onChange={(e) => setShiftDate(e.target.value)}
                style={{
                  width: '100%',
                  height: 36,
                  padding: '0 8px 0 30px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface-muted)',
                  color: 'var(--text-primary)',
                  fontSize: 12,
                }}
              />
            </div>
            {shiftDate && (
              <button
                type="button"
                onClick={() => setShiftDate('')}
                style={{
                  padding: '0 10px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface-muted)',
                  color: 'var(--text-secondary)',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5 }}>
            Direction
          </label>
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as '' | 'LOGIN' | 'LOGOUT')}
            style={{
              width: '100%',
              height: 36,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface-muted)',
              color: 'var(--text-primary)',
              fontSize: 12,
            }}
          >
            <option value="">All Directions</option>
            <option value="LOGIN">LOGIN (Home -&gt; Office)</option>
            <option value="LOGOUT">LOGOUT (Office -&gt; Home)</option>
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5 }}>
            Dispatch State
          </label>
          <select
            value={dispatchFilter}
            onChange={(e) => setDispatchFilter(e.target.value)}
            style={{
              width: '100%',
              height: 36,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface-muted)',
              color: 'var(--text-primary)',
              fontSize: 12,
            }}
          >
            <option value="ALL">All Dispatch States</option>
            <option value="PENDING">PENDING</option>
            <option value="SEARCHING">SEARCHING (run in progress)</option>
            <option value="OFFERED">OFFERED (awaiting driver)</option>
            <option value="RETRY_SCHEDULED">RETRY_SCHEDULED (next run in 2 min)</option>
            <option value="DRIVER_ASSIGNED">DRIVER_ASSIGNED</option>
            <option value="NO_DRIVERS_FOUND">NO_DRIVERS_FOUND</option>
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5 }}>
            Trip Status
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{
              width: '100%',
              height: 36,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface-muted)',
              color: 'var(--text-primary)',
              fontSize: 12,
            }}
          >
            <option value="ALL">All Trip Statuses</option>
            <option value="PLANNED">PLANNED</option>
            <option value="DISPATCHING">DISPATCHING</option>
            <option value="ASSIGNED">ASSIGNED</option>
            <option value="IN_TRANSIT">IN_TRANSIT</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="CANCELLED">CANCELLED / OFF</option>
          </select>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            backgroundColor: 'rgba(220, 38, 38, 0.1)',
            border: '1px solid rgba(220, 38, 38, 0.35)',
            color: '#DC2626',
            fontSize: 13,
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div
          style={{
            padding: 20,
            backgroundColor: 'var(--bg-surface)',
            borderRadius: 12,
            border: '1px solid var(--border-subtle)',
          }}
        >
          <ContentLoadingSkeleton kind="list" count={5} label="Loading company routes…" />
        </div>
      ) : routes.length === 0 ? (
        <div
          style={{
            padding: 48,
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: 12,
            border: '1px dashed var(--border-strong)',
          }}
        >
          <Navigation size={34} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
            No routes found for this filter
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '6px 0 0' }}>
            Once Operations creates cab routes for your employee roster, every shift route and live map appears here automatically.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {visibleRoutes.map((route) => {
            const effDispatch = getEffectiveDispatchStatus(route);
            const isExhausted = effDispatch === 'NO_DRIVERS_FOUND';
            const stopCount = route.stops?.length ?? route._count?.stops ?? 0;
            const firstStop = route.stops?.[0];
            const distKm = route.estDistanceMeters ? (route.estDistanceMeters / 1000).toFixed(1) : '—';
            const durMin = route.estDurationSeconds ? Math.round(route.estDurationSeconds / 60) : null;

            return (
              <div
                key={route.id}
                onClick={() => router.push(`/routes/${route.id}${detailQuery}`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    router.push(`/routes/${route.id}${detailQuery}`);
                  }
                }}
                style={{
                  padding: '16px 20px',
                  borderRadius: 12,
                  backgroundColor: 'var(--bg-surface)',
                  border: isExhausted
                    ? '1px solid rgba(220, 38, 38, 0.45)'
                    : '1px solid var(--border-subtle)',
                  cursor: 'pointer',
                  display: 'grid',
                  gridTemplateColumns: 'minmax(220px, 1.3fr) minmax(180px, 1.1fr) minmax(190px, 1.1fr) minmax(200px, 1.1fr) auto',
                  gap: 16,
                  alignItems: 'center',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                      Route #{route.id.slice(0, 8)}
                    </span>
                    <StatusBadge status={route.status} size="sm" />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                    <Building2 size={13} />
                    <span>{route.office?.name || '—'}</span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                    {route.direction} • {formatShiftDate(route.shiftDate)} ({route.shiftTime} IST)
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    <Clock size={14} />
                    <span>{formatIstTime(route.targetPickup1Time)}</span>
                    <ArrowRight size={13} />
                    <span>{formatIstTime(route.targetOfficeArrivalTime)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {durMin !== null ? `${durMin} min est.` : 'Traffic ETA'} • {distKm} km • {route.vehicleCategory}
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    <Users size={14} />
                    <span>
                      {route.assignedPassengerCount}/{route.maxCapacity} pax • {stopCount} stops
                    </span>
                  </div>
                  {firstStop ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                      <MapPin size={12} />
                      <span>1st: {firstStop.employeeName || firstStop.employee?.fullName || '—'}</span>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                      Open for stop manifest
                    </div>
                  )}
                </div>

                <div>
                  {route.driver ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--color-success-text)' }}>
                        <Car size={14} />
                        <span>{route.driver.fullName || route.driver.name}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                        {route.vehicle ? `${route.vehicle.registrationNumber} (${route.vehicle.model || ''})` : 'Vehicle allocated'}
                      </div>
                      {route.driver.phone && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          <Phone size={11} />
                          <span>{route.driver.phone}</span>
                        </div>
                      )}
                    </>
                  ) : isExhausted ? (
                    <div>
                      <StatusBadge status="NO_DRIVERS_FOUND" label="Drivers Not Found" size="sm" />
                      <div style={{ fontSize: 11, color: '#DC2626', marginTop: 4 }}>
                        {route.dispatchFailureReason || 'No driver failure detail recorded.'}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <StatusBadge status={effDispatch} size="sm" />
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                        Attempts: {route.dispatchAttempts ?? 0}/5
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
                  {(() => {
                    const isOn = route.isEnabled !== false && route.status !== 'CANCELLED';
                    const withinSixHours = route.targetPickup1Time
                      ? Date.now() >= new Date(route.targetPickup1Time).getTime() - 6 * 3600_000
                      : false;
                    const nonToggleable =
                      withinSixHours ||
                      route.status === 'DISPATCHING' ||
                      route.status === 'ASSIGNED' ||
                      route.status === 'IN_TRANSIT' ||
                      route.status === 'COMPLETED' ||
                      (route.status === 'CANCELLED' && route.isEnabled !== false);
                    return (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isOn}
                        aria-label={`Toggle route ${route.id.slice(0, 8)} ${isOn ? 'off' : 'on'}`}
                        title={
                          withinSixHours
                            ? 'Within 6-hour cutoff window — ride continues as scheduled'
                            : isOn
                              ? 'Turn route OFF'
                              : 'Turn route ON'
                        }
                        disabled={togglingId === route.id || nonToggleable}
                        onClick={(e) => {
                          if (nonToggleable) return;
                          void handleToggleRoute(e, route);
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '4px 10px',
                          borderRadius: 999,
                          border: `1px solid ${
                            nonToggleable
                              ? 'var(--border-subtle)'
                              : isOn
                                ? 'rgba(22, 163, 74, 0.45)'
                                : 'rgba(217, 119, 6, 0.45)'
                          }`,
                          backgroundColor: nonToggleable
                            ? 'var(--bg-surface-muted)'
                            : isOn
                              ? 'rgba(22, 163, 74, 0.12)'
                              : 'rgba(217, 119, 6, 0.12)',
                          color: nonToggleable
                            ? 'var(--text-muted)'
                            : isOn
                              ? '#15803D'
                              : '#B45309',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: togglingId === route.id ? 'wait' : 'pointer',
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            backgroundColor: isOn ? '#16A34A' : '#D97706',
                          }}
                        />
                        {togglingId === route.id ? 'Saving…' : isOn ? 'ON' : 'OFF'}
                      </button>
                    );
                  })()}
                  <Link
                    href={`/routes/${route.id}${detailQuery}`}
                    onClick={(e) => e.stopPropagation()}
                    style={{ textDecoration: 'none' }}
                  >
                    <Button variant="primary" size="sm">
                      View Map &amp; Directions
                    </Button>
                  </Link>
                </div>
              </div>
            );
          })}
          <LazyScrollSentinel
            sentinelRef={sentinelRef}
            hasMore={hasMore}
            label="Loading more routes…"
          />
        </div>
      )}
    </div>
  );
}
