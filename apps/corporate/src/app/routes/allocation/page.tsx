'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { Car, RefreshCw, Route, Search, UserCheck } from 'lucide-react';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { LazyScrollSentinel } from '../../../components/common/Loading/LazyScrollSentinel';
import { routesApi } from '../../../lib/api/corporate';
import type { CorporateRoute } from '../../../lib/api/types';
import MetricCard from '../../../components/common/Cards/MetricCard';
import { useSession } from '../../../lib/auth/SessionContext';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';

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

export default function FleetDriverAllocationPage() {
  const { tenantId } = useSession();
  const [routes, setRoutes] = useState<CorporateRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [vehicleOnly, setVehicleOnly] = useState(false);
  const [driverOnly, setDriverOnly] = useState(false);

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setRoutes([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      setRoutes(await routesApi.list(tenantId, { limit: 100 }));
    } catch (err) {
      console.error('Failed to load fleet allocation:', err);
      setError('Unable to load tenant route assignments. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const vehicleCount = new Set(routes.map((route) => route.vehicleId).filter(Boolean)).size;
  const driverAssignedCount = routes.filter((route) => Boolean(route.driverId)).length;
  const inProgressCount = routes.filter((route) => route.status === 'IN_TRANSIT').length;
  const filteredRoutes = useMemo(() => routes.filter((route) => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || [
      route.vehicle?.registrationNumber,
      route.vehicle?.model,
      route.driver?.fullName,
      route.driverName,
      route.routeCode,
      route.routeNumber,
    ].some((value) => value?.toLowerCase().includes(query));
    const matchesStatus = statusFilter === 'All' || route.status === statusFilter;
    const matchesVehicle = !vehicleOnly || Boolean(route.vehicleId);
    const matchesDriver = !driverOnly || Boolean(route.driverId);
    return matchesSearch && matchesStatus && matchesVehicle && matchesDriver;
  }), [routes, search, statusFilter, vehicleOnly, driverOnly]);
  const { visibleItems: visibleRoutes, hasMore, sentinelRef } = useLazySlice(
    filteredRoutes,
    `${search}|${statusFilter}|${vehicleOnly}|${driverOnly}`,
    20,
  );

  const summaryCards = [
    {
      key: 'all',
      label: 'Routes loaded',
      value: routes.length,
      icon: <Route size={20} />,
      category: 'primary' as const,
      active: statusFilter === 'All' && !vehicleOnly && !driverOnly,
      onClick: () => { setStatusFilter('All'); setVehicleOnly(false); setDriverOnly(false); },
    },
    {
      key: 'vehicle',
      label: 'Vehicles assigned to routes',
      value: vehicleCount,
      icon: <Car size={20} />,
      category: 'info' as const,
      active: vehicleOnly,
      onClick: () => setVehicleOnly((current) => !current),
    },
    {
      key: 'driver',
      label: 'Routes with driver assigned',
      value: driverAssignedCount,
      icon: <UserCheck size={20} />,
      category: 'success' as const,
      active: driverOnly,
      onClick: () => setDriverOnly((current) => !current),
    },
    {
      key: 'inProgress',
      label: 'Routes in progress',
      value: inProgressCount,
      icon: <Route size={20} />,
      category: 'warning' as const,
      active: statusFilter === 'IN_TRANSIT',
      onClick: () => setStatusFilter((current) => (current === 'IN_TRANSIT' ? 'All' : 'IN_TRANSIT')),
    },
  ];

  return (
    <div className="cu-page">
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title" style={{ fontSize: 20 }}>Fleet & Driver Allocation</h1>
          <p className="cu-page-subtitle">Vehicle and driver assignments from tenant route records</p>
        </div>
        <div className="cu-header-controls">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw size={14} className={loading ? 'spin' : ''} />}
            onClick={() => void loadData()}
            disabled={loading}
          >
            Refresh
          </Button>
        </div>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className="metric-grid">
        {summaryCards.map((card) => (
          <MetricCard
            key={card.key}
            label={card.label}
            value={card.value.toLocaleString()}
            loading={loading}
            icon={card.icon}
            category={card.category}
            onClick={card.onClick}
            active={card.active}
          />
        ))}
      </div>

      <div className="cu-card cu-card--flat" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)', pointerEvents: 'none' }} />
          <input
            type="search"
            className="field-input"
            style={{ paddingLeft: 32 }}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search vehicle, driver, or route..."
            aria-label="Search route assignments"
          />
        </div>
        <select className="cu-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by route status">
          <option value="All">All statuses</option>
          {Array.from(new Set(routes.map((route) => route.status))).map((status) => <option key={status} value={status}>{status}</option>)}
        </select>
      </div>

      <section className="cu-card cu-card--flat">
        {loading ? (
          <ContentLoadingSkeleton kind="table" count={6} label="Loading route assignments…" />
        ) : filteredRoutes.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)' }}>No route assignments match these filters.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr><th>Route</th><th>Vehicle</th><th>Model</th><th>Driver</th><th>Passengers / capacity</th><th>Date / shift</th><th>Status</th></tr>
              </thead>
              <tbody>
                {visibleRoutes.map((route) => (
                  <tr key={route.id}>
                    <td>{route.routeNumber ?? route.routeCode ?? route.id}</td>
                    <td>{route.vehicle?.registrationNumber ?? route.vehiclePlate ?? '—'}</td>
                    <td>{route.vehicle?.model ?? '—'}</td>
                    <td>{route.driver?.fullName ?? route.driverName ?? '—'}</td>
                    <td>{route.assignedPassengerCount} / {route.vehicle?.capacity ?? route.maxCapacity}</td>
                    <td>{formatShiftDate(route.shiftDate)} · {route.shiftTime}</td>
                    <td>{route.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <LazyScrollSentinel
              sentinelRef={sentinelRef}
              hasMore={hasMore}
              label="Loading more route assignments…"
            />
          </div>
        )}
        <p style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
          The route API does not include unassigned standby vehicles, compliance documents, driver ratings, or fuel telemetry.
        </p>
      </section>
    </div>
  );
}
