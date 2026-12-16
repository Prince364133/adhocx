'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  FleetDashboardResponseDto,
  FleetDriverSummaryDto,
  FleetLiveOpsResponseDto,
  FleetTripListItemDto,
} from '@adhocx/contracts';
import {
  Activity,
  BarChart3,
  Car,
  Check,
  Clock,
  Copy,
  Filter,
  LifeBuoy,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { getStoredFleetUser } from '../../lib/auth/session';
import { DashboardSkeleton } from '../../components/common/Skeletons';
import { FleetFilterBar } from '../../components/common/FleetFilterBar';
import { EmptyState, ErrorState, SideDrawer, StatusBadge } from '../../components/common/StatePrimitives';

type TimePeriodPreset = 'DEFAULT' | 'TODAY' | 'YESTERDAY' | 'THIS_WEEK' | 'THIS_MONTH' | 'CUSTOM';

interface DashboardFilterState {
  status: string;
  driverStatus: string;
  period: TimePeriodPreset;
  fromDate: string;
  toDate: string;
  search: string;
}

const INITIAL_FILTERS: DashboardFilterState = {
  status: 'ALL',
  driverStatus: 'ALL',
  period: 'DEFAULT',
  fromDate: '',
  toDate: '',
  search: '',
};

const DRIVER_STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Driver Statuses' },
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'BUSY', label: 'On Trip (Busy)' },
  { value: 'OFFLINE', label: 'Offline' },
];

const TRIP_STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Trips / Rides' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'ARRIVED', label: 'Arrived' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'NO_SHOW', label: 'No Show' },
];

const PERIOD_LABELS: Record<TimePeriodPreset, string> = {
  DEFAULT: 'Last 30 Days',
  TODAY: 'Today',
  YESTERDAY: 'Yesterday',
  THIS_WEEK: 'This Week',
  THIS_MONTH: 'This Month',
  CUSTOM: 'Custom Range',
};

function computePeriodDates(period: TimePeriodPreset, customFrom: string, customTo: string): { from?: string; to?: string } {
  const now = new Date();
  const isoDay = (d: Date) => d.toISOString().slice(0, 10);

  if (period === 'TODAY') {
    const day = isoDay(now);
    return { from: day, to: day };
  }
  if (period === 'YESTERDAY') {
    const y = new Date(now);
    y.setUTCDate(y.getUTCDate() - 1);
    const day = isoDay(y);
    return { from: day, to: day };
  }
  if (period === 'THIS_WEEK') {
    const start = new Date(now);
    const diff = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - diff);
    return { from: isoDay(start), to: isoDay(now) };
  }
  if (period === 'THIS_MONTH') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return { from: isoDay(start), to: isoDay(now) };
  }
  if (period === 'CUSTOM') {
    return { from: customFrom || undefined, to: customTo || undefined };
  }
  return {};
}

function formatINR(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function formatHour12(hour: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${period}`;
}

function formatHourRange12(hour: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${period} – ${h12}:59 ${period}`;
}

function buildSmoothLinePath(pts: Array<{ x: number; y: number }>, minY: number, maxY: number): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x},${pts[0].y}`;
  let d = `M ${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.min(maxY, Math.max(minY, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.min(maxY, Math.max(minY, p2.y - (p3.y - p1.y) / 6));
    d += ` C ${cp1x},${cp1y} ${cp2x},${cp2y} ${p2.x},${p2.y}`;
  }
  return d;
}

export default function FleetDashboardPage() {
  const storedUser = getStoredFleetUser();

  const [appliedFilters, setAppliedFilters] = useState<DashboardFilterState>(INITIAL_FILTERS);
  const [draftFilters, setDraftFilters] = useState<DashboardFilterState>(INITIAL_FILTERS);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  const [data, setData] = useState<FleetDashboardResponseDto | null>(null);
  const [liveOps, setLiveOps] = useState<FleetLiveOpsResponseDto | null>(null);
  const [filteredDrivers, setFilteredDrivers] = useState<FleetDriverSummaryDto[] | null>(null);
  const [hourlyTrips, setHourlyTrips] = useState<FleetTripListItemDto[]>([]);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const [pinnedHour, setPinnedHour] = useState<number | null>(null);
  const [lastHour, setLastHour] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadDashboard = useCallback(async (filters: DashboardFilterState, silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const { from, to } = computePeriodDates(filters.period, filters.fromDate, filters.toDate);
      const isLiveStatus = ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'].includes(filters.status);
      const hasDriverFilter = filters.driverStatus !== 'ALL' || Boolean(filters.search.trim());
      const [dashRes, liveRes, driversRes, tripsRes] = await Promise.all([
        fleetApi.getDashboard({ from, to }),
        isLiveStatus || filters.search.trim()
          ? fleetApi.getLiveOperations({ status: isLiveStatus ? filters.status : 'ALL' }).catch(() => null)
          : Promise.resolve(null),
        hasDriverFilter
          ? fleetApi
              .listDrivers({
                status: filters.driverStatus !== 'ALL' ? filters.driverStatus : undefined,
                search: filters.search.trim() || undefined,
                limit: 20,
              })
              .catch(() => null)
          : Promise.resolve(null),
        fleetApi
          .listTrips({
            from,
            to,
            status: filters.status !== 'ALL' ? filters.status : undefined,
            search: filters.search.trim() || undefined,
            limit: 100,
          })
          .catch(() => null),
      ]);
      setData(dashRes);
      setLiveOps(liveRes);
      setFilteredDrivers(driversRes ? driversRes.items || [] : null);
      setHourlyTrips(tripsRes?.items || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(appliedFilters);
  }, [appliedFilters, loadDashboard]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHeaderRefresh = () => {
      void loadDashboard(appliedFilters, true);
    };
    window.addEventListener('fleet:dashboard-refresh', onHeaderRefresh);
    return () => window.removeEventListener('fleet:dashboard-refresh', onHeaderRefresh);
  }, [appliedFilters, loadDashboard]);

  const handleCopyCode = async () => {
    const code = data?.fleetCode || storedUser?.fleetCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Clipboard API fallback ignored in restricted environments
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const openFilterDrawer = () => {
    setDraftFilters(appliedFilters);
    setFilterDrawerOpen(true);
  };

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedFilters(draftFilters);
    setFilterDrawerOpen(false);
  };

  const handleResetFilters = () => {
    setDraftFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
    setFilterDrawerOpen(false);
  };

  const activeFilterCount =
    (appliedFilters.status !== 'ALL' ? 1 : 0) +
    (appliedFilters.driverStatus !== 'ALL' ? 1 : 0) +
    (appliedFilters.period !== 'DEFAULT' ? 1 : 0) +
    (appliedFilters.search.trim() ? 1 : 0);

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => void loadDashboard(appliedFilters)} />;
  }

  const rawSeries = data?.activitySeries || [];
  const series = rawSeries.map((pt) => {
    if (appliedFilters.status === 'COMPLETED') return { ...pt, displayCount: pt.completed };
    if (appliedFilters.status === 'CANCELLED') return { ...pt, displayCount: pt.cancelled };
    if (appliedFilters.status !== 'ALL') {
      return {
        ...pt,
        displayCount: Math.max(0, pt.trips - pt.completed - pt.cancelled),
      };
    }
    return { ...pt, displayCount: pt.trips };
  });
  const maxTrips = Math.max(1, ...series.map((s) => s.displayCount));

  const totalBreakdown = Math.max(
    1,
    (data?.statusBreakdown || []).reduce((sum, item) => sum + item.count, 0),
  );
  const activeFleetCode = data?.fleetCode || storedUser?.fleetCode || '—';

  const searchLower = appliedFilters.search.trim().toLowerCase();
  const filteredActivity = (data?.recentActivity || []).filter((ev) => {
    if (searchLower) {
      const hay = `${ev.message} ${ev.type} ${ev.entityId || ''}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    if (appliedFilters.status !== 'ALL') {
      const statusToken = appliedFilters.status.toLowerCase();
      if (
        !ev.type.toLowerCase().includes(statusToken) &&
        !ev.message.toLowerCase().includes(statusToken.replace('_', ' '))
      ) {
        return false;
      }
    }
    return true;
  });

  const matchingLiveRides = (liveOps?.rides || []).filter((r) => {
    if (!searchLower) return true;
    return (
      r.driverName.toLowerCase().includes(searchLower) ||
      r.driverId.toLowerCase().includes(searchLower) ||
      (r.vehiclePlate || '').toLowerCase().includes(searchLower) ||
      r.tripId.toLowerCase().includes(searchLower)
    );
  });

  // Build 24-hour Fleet Trip Activity buckets in 12-hour AM/PM format
  const hourlyBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: formatHour12(hour),
    rangeLabel: formatHourRange12(hour),
    tripCount: 0,
    earnings: 0,
    drivers: new Map<string, { driverName: string; trips: number; earnings: number }>(),
  }));

  for (const trip of hourlyTrips) {
    if (searchLower) {
      const hay = `${trip.driverName} ${trip.driverId} ${trip.vehiclePlate || ''} ${trip.id}`.toLowerCase();
      if (!hay.includes(searchLower)) continue;
    }
    const ts = new Date(trip.startedAt || trip.createdAt);
    if (Number.isNaN(ts.getTime())) continue;
    const h = ts.getHours();
    const bucket = hourlyBuckets[h];
    if (!bucket) continue;
    bucket.tripCount += 1;
    bucket.earnings += Number(trip.earnings || 0);
    const existingDrv = bucket.drivers.get(trip.driverId) || {
      driverName: trip.driverName || 'Fleet Driver',
      trips: 0,
      earnings: 0,
    };
    existingDrv.trips += 1;
    existingDrv.earnings += Number(trip.earnings || 0);
    bucket.drivers.set(trip.driverId, existingDrv);
  }

  const maxHourlyTrips = Math.max(1, ...hourlyBuckets.map((b) => b.tripCount));
  const peakHour = hourlyBuckets.reduce<number | null>(
    (best, b) =>
      b.tripCount > 0 && (best === null || b.tripCount > hourlyBuckets[best].tripCount)
        ? b.hour
        : best,
    null,
  );
  const selectedHour = hoveredHour ?? pinnedHour ?? lastHour ?? peakHour;
  const activeHoverBucket = selectedHour !== null ? hourlyBuckets[selectedHour] : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Active Filter Chips */}
      {activeFilterCount > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
          <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Active filters:</span>
          {appliedFilters.status !== 'ALL' && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.18rem 0.55rem',
                borderRadius: '9999px',
                background: 'var(--brand-primary-subtle)',
                color: 'var(--brand-primary)',
                fontWeight: 600,
              }}
            >
              <span>Trip: {appliedFilters.status.replace(/_/g, ' ')}</span>
              <button
                type="button"
                aria-label="Clear trip status filter"
                onClick={() => setAppliedFilters((f) => ({ ...f, status: 'ALL' }))}
                style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
              >
                <X size={12} />
              </button>
            </span>
          )}
          {appliedFilters.driverStatus !== 'ALL' && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.18rem 0.55rem',
                borderRadius: '9999px',
                background: 'var(--brand-primary-subtle)',
                color: 'var(--brand-primary)',
                fontWeight: 600,
              }}
            >
              <span>Driver: {appliedFilters.driverStatus.replace(/_/g, ' ')}</span>
              <button
                type="button"
                aria-label="Clear driver status filter"
                onClick={() => setAppliedFilters((f) => ({ ...f, driverStatus: 'ALL' }))}
                style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
              >
                <X size={12} />
              </button>
            </span>
          )}
          {appliedFilters.period !== 'DEFAULT' && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.18rem 0.55rem',
                borderRadius: '9999px',
                background: 'var(--brand-primary-subtle)',
                color: 'var(--brand-primary)',
                fontWeight: 600,
              }}
            >
              <span>
                Period: {PERIOD_LABELS[appliedFilters.period]}
                {appliedFilters.period === 'CUSTOM' && appliedFilters.fromDate
                  ? ` (${appliedFilters.fromDate} → ${appliedFilters.toDate || '...'})`
                  : ''}
              </span>
              <button
                type="button"
                aria-label="Clear period filter"
                onClick={() => setAppliedFilters((f) => ({ ...f, period: 'DEFAULT', fromDate: '', toDate: '' }))}
                style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
              >
                <X size={12} />
              </button>
            </span>
          )}
          {appliedFilters.search.trim() && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.18rem 0.55rem',
                borderRadius: '9999px',
                background: 'var(--brand-primary-subtle)',
                color: 'var(--brand-primary)',
                fontWeight: 600,
              }}
            >
              <span>Search: &ldquo;{appliedFilters.search.trim()}&rdquo;</span>
              <button
                type="button"
                aria-label="Clear search filter"
                onClick={() => setAppliedFilters((f) => ({ ...f, search: '' }))}
                style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
              >
                <X size={12} />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={handleResetFilters}
            className="fleet-btn fleet-btn-sm fleet-btn-ghost"
            style={{ height: '24px', fontSize: '0.73rem' }}
          >
            Clear all
          </button>
        </div>
      )}

      {copied && (
        <div role="status" aria-live="polite" className="fleet-toast">
          <Check size={14} color="var(--color-success)" />
          <span>Fleet Code copied</span>
        </div>
      )}

      {/* Reusable Fleet Filter Bar */}
      <FleetFilterBar
        search={appliedFilters.search}
        onSearchChange={(val) => setAppliedFilters((f) => ({ ...f, search: val }))}
        searchPlaceholder="Search driver, plate, or trip..."
        selects={[
          {
            id: 'dash-period',
            ariaLabel: 'Filter by period',
            value: appliedFilters.period,
            onChange: (val) =>
              setAppliedFilters((f) => ({
                ...f,
                period: val as TimePeriodPreset,
              })),
            options: [
              { value: 'DEFAULT', label: 'Last 30 Days' },
              { value: 'TODAY', label: 'Today' },
              { value: 'YESTERDAY', label: 'Yesterday' },
              { value: 'THIS_WEEK', label: 'This Week' },
              { value: 'THIS_MONTH', label: 'This Month' },
              { value: 'CUSTOM', label: 'Custom Range' },
            ],
          },
        ]}
        fromDate={appliedFilters.period === 'CUSTOM' ? appliedFilters.fromDate : undefined}
        toDate={appliedFilters.period === 'CUSTOM' ? appliedFilters.toDate : undefined}
        onFromDateChange={
          appliedFilters.period === 'CUSTOM'
            ? (val) => setAppliedFilters((f) => ({ ...f, fromDate: val }))
            : undefined
        }
        onToDateChange={
          appliedFilters.period === 'CUSTOM'
            ? (val) => setAppliedFilters((f) => ({ ...f, toDate: val }))
            : undefined
        }
        hasActiveFilters={activeFilterCount > 0}
        onReset={handleResetFilters}
      />

      {/* Compact KPI Strip */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '0.75rem' }}>
        {[
          {
            label: 'Total / Active Drivers',
            value: `${data?.kpis.totalDrivers ?? 0} / ${data?.kpis.activeDrivers ?? 0}`,
            icon: Users,
          },
          {
            label: 'Busy vs Free Drivers',
            value: `${data?.kpis.driversOnTrip ?? 0} / ${data?.kpis.activeDrivers ?? 0}`,
            icon: Car,
          },
          { label: 'Trips Today', value: data?.kpis.tripsToday ?? 0, icon: Activity },
          {
            label: 'Completed / Cancelled',
            value: `${data?.kpis.completedTrips ?? 0} / ${data?.kpis.cancelledTrips ?? 0}`,
            icon: TrendingUp,
          },
          { label: 'Period Earnings', value: formatINR(data?.kpis.periodEarnings ?? 0), icon: Wallet },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>{kpi.label}</span>
                <Icon size={14} color="var(--brand-primary)" />
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                {kpi.value}
              </div>
            </div>
          );
        })}
      </section>

      {/* Filtered Fleet Drivers Summary (shown when Driver Status or Search is applied) */}
      {filteredDrivers !== null && (
        <section className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <strong style={{ fontSize: '0.84rem' }}>
              Matching Fleet Drivers ({filteredDrivers.length})
            </strong>
            <Link href="/drivers" style={{ fontSize: '0.75rem', color: 'var(--brand-primary)', fontWeight: 600 }}>
              Open Driver Management →
            </Link>
          </div>
          {filteredDrivers.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              No fleet drivers match the selected driver status or search query.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.5rem' }}>
              {filteredDrivers.slice(0, 4).map((d) => (
                <div
                  key={d.id}
                  style={{
                    padding: '0.5rem 0.65rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-hover)',
                    fontSize: '0.78rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                    <strong>{d.fullName}</strong>
                    <StatusBadge status={d.availabilityStatus || 'OFFLINE'} />
                  </div>
                  <div style={{ color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    {d.vehiclePlate || 'Unassigned'} · {d.id}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Filtered Live Rides Summary (shown when active ride status or search is applied) */}
      {(liveOps !== null) && (
        <section className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <strong style={{ fontSize: '0.84rem' }}>
              Matching Active Rides ({matchingLiveRides.length})
            </strong>
            <Link href="/live-operations" style={{ fontSize: '0.75rem', color: 'var(--brand-primary)', fontWeight: 600 }}>
              Open Live Operations →
            </Link>
          </div>
          {matchingLiveRides.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              No active rides match the selected status or search query.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.5rem' }}>
              {matchingLiveRides.slice(0, 4).map((r) => (
                <div
                  key={r.tripId}
                  style={{
                    padding: '0.5rem 0.65rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-hover)',
                    fontSize: '0.78rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{r.driverName}</strong>
                    <StatusBadge status={r.status} />
                  </div>
                  <div style={{ color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    {r.vehiclePlate || 'No plate'} · {r.tripId}
                  </div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    {r.pickupAddress} → {r.dropAddress}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Fleet Trip Activity Full-Width Dual-Line Frequency Graph (12-Hour AM/PM) */}
      <section className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Clock size={16} color="var(--brand-primary)" />
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>
              Fleet Trip Activity (12-Hour)
            </h3>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.85rem', marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 600 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)' }}>
                <span style={{ width: '12px', height: '3px', borderRadius: '2px', background: '#2563eb', display: 'inline-block' }} />
                Trips (Count)
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)' }}>
                <span style={{ width: '12px', height: '3px', borderRadius: '2px', background: '#059669', display: 'inline-block' }} />
                Earnings (₹)
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            {(pinnedHour !== null || lastHour !== null) && (
              <button
                type="button"
                onClick={() => {
                  setPinnedHour(null);
                  setLastHour(null);
                }}
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                style={{ fontSize: '0.72rem', padding: '0.18rem 0.55rem' }}
              >
                Clear Hour ({formatHour12((pinnedHour ?? lastHour)!)})
              </button>
            )}
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Hover or click any hour to inspect driver names, trip counts &amp; earnings
            </span>
          </div>
        </div>

        {/* Full-Width 12-Hour AM/PM Dual-Line Frequency Graph */}
        {(() => {
          const svgW = 1200;
          const svgH = 225;
          const padL = 36;
          const padR = 54;
          const padT = 26;
          const padB = 30;
          const plotW = svgW - padL - padR;
          const plotH = svgH - padT - padB;
          const slotW = plotW / 24;
          const maxHourlyEarnings = Math.max(100, ...hourlyBuckets.map((b) => b.earnings));
          const baseLineY = padT + plotH;

          const points = hourlyBuckets.map((b, idx) => {
            const cx = padL + slotW * idx + slotW / 2;
            const tripY = baseLineY - (b.tripCount / maxHourlyTrips) * plotH;
            const earnY = baseLineY - (b.earnings / maxHourlyEarnings) * plotH;
            return { ...b, cx, tripY, earnY };
          });

          const tripLinePath = buildSmoothLinePath(
            points.map((p) => ({ x: p.cx, y: p.tripY })),
            padT,
            baseLineY,
          );
          const earnLinePath = buildSmoothLinePath(
            points.map((p) => ({ x: p.cx, y: p.earnY })),
            padT,
            baseLineY,
          );
          const tripAreaPath =
            points.length > 0
              ? `${tripLinePath} L ${points[points.length - 1].cx},${baseLineY} L ${points[0].cx},${baseLineY} Z`
              : '';

          return (
            <div style={{ width: '100%' }}>
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
                role="img"
                aria-label="12-hour AM/PM fleet trip and earnings frequency graph"
              >
                <defs>
                  <linearGradient id="fleetFreqAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563eb" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Horizontal gridlines + Left (Trips) & Right (Earnings) Y-axis labels */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padT + plotH * (1 - t);
                  const tripVal = Math.round(maxHourlyTrips * t);
                  const earnVal = Math.round(maxHourlyEarnings * t);
                  const earnLabel = earnVal >= 1000 ? `₹${(earnVal / 1000).toFixed(1)}k` : `₹${earnVal}`;
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={y}
                        y2={y}
                        stroke="var(--border-subtle)"
                        strokeDasharray={t === 0 ? undefined : '3 3'}
                        strokeWidth="1"
                      />
                      <text
                        x={padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fill="#2563eb"
                        fontWeight="600"
                      >
                        {tripVal}
                      </text>
                      <text
                        x={svgW - padR + 8}
                        y={y + 3}
                        textAnchor="start"
                        fontSize="10"
                        fill="#059669"
                        fontWeight="600"
                      >
                        {earnLabel}
                      </text>
                    </g>
                  );
                })}

                {/* Soft area fill under Trips curve */}
                {tripAreaPath && <path d={tripAreaPath} fill="url(#fleetFreqAreaGrad)" />}

                {/* Earnings smooth line (emerald) */}
                {earnLinePath && (
                  <path
                    d={earnLinePath}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Trips smooth line (blue) */}
                {tripLinePath && (
                  <path
                    d={tripLinePath}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Interactive hour columns, crosshair & dual data nodes */}
                {points.map((p) => {
                  const isSelected = selectedHour === p.hour;
                  const isPinned = pinnedHour === p.hour;
                  return (
                    <g
                      key={p.hour}
                      onMouseEnter={() => {
                        setHoveredHour(p.hour);
                        setLastHour(p.hour);
                      }}
                      onMouseLeave={() => setHoveredHour(null)}
                      onClick={() => {
                        setPinnedHour((prev) => (prev === p.hour ? null : p.hour));
                        setLastHour(p.hour);
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      <title>{`${p.rangeLabel} | ${p.tripCount} trips | ${formatINR(p.earnings)}`}</title>
                      <rect
                        x={p.cx - slotW / 2}
                        y={padT - 8}
                        width={slotW}
                        height={plotH + 34}
                        fill="transparent"
                      />
                      {isSelected && (
                        <line
                          x1={p.cx}
                          x2={p.cx}
                          y1={padT}
                          y2={baseLineY}
                          stroke="#2563eb"
                          strokeOpacity="0.35"
                          strokeDasharray="3 3"
                          strokeWidth="1.5"
                        />
                      )}
                      {(p.earnings > 0 || isSelected) && (
                        <circle
                          cx={p.cx}
                          cy={p.earnY}
                          r={isSelected ? 5 : 3.2}
                          fill={isSelected ? '#059669' : '#ffffff'}
                          stroke="#059669"
                          strokeWidth={isSelected || isPinned ? 2.5 : 2}
                        />
                      )}
                      {(p.tripCount > 0 || isSelected) && (
                        <circle
                          cx={p.cx}
                          cy={p.tripY}
                          r={isSelected ? 5.5 : 3.5}
                          fill={isSelected ? '#2563eb' : '#ffffff'}
                          stroke="#2563eb"
                          strokeWidth={isSelected || isPinned ? 2.5 : 2}
                        />
                      )}
                      {p.tripCount > 0 && (
                        <text
                          x={p.cx}
                          y={Math.max(13, p.tripY - 9)}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill={isSelected ? '#2563eb' : 'var(--text-secondary)'}
                        >
                          {p.tripCount}
                        </text>
                      )}
                      <text
                        x={p.cx}
                        y={svgH - 7}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight={isSelected ? '700' : '500'}
                        fill={isSelected ? '#2563eb' : 'var(--text-muted)'}
                      >
                        {p.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          );
        })()}

        {/* Interactive Hourly Hover / Click Driver Cards (Sticky while scrolling) */}
        <div
          style={{
            position: 'sticky',
            bottom: '0.75rem',
            zIndex: 20,
            padding: '0.8rem 0.95rem',
            borderRadius: '10px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface, #ffffff)',
            boxShadow: activeHoverBucket ? '0 6px 20px rgba(15, 23, 42, 0.08)' : 'none',
            maxHeight: '220px',
            overflowY: 'auto',
            fontSize: '0.8rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
          }}
        >
          {activeHoverBucket ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ color: 'var(--text-primary)', fontSize: '0.86rem' }}>
                    {activeHoverBucket.rangeLabel}
                  </strong>
                  {pinnedHour === activeHoverBucket.hour && (
                    <span
                      style={{
                        padding: '0.12rem 0.5rem',
                        borderRadius: '9999px',
                        background: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        color: '#1d4ed8',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                      }}
                    >
                      Pinned
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', fontWeight: 700 }}>
                  <span style={{ color: '#2563eb' }}>
                    {activeHoverBucket.tripCount} {activeHoverBucket.tripCount === 1 ? 'Trip' : 'Trips'}
                  </span>
                  <span style={{ color: '#059669' }}>
                    {formatINR(activeHoverBucket.earnings)}
                  </span>
                </div>
              </div>
              {activeHoverBucket.drivers.size === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
                  No drivers active in this hour.
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '0.55rem',
                  }}
                >
                  {Array.from(activeHoverBucket.drivers.values()).map((d) => (
                    <div
                      key={d.driverName}
                      style={{
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.8rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {d.driverName}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                          {d.trips} {d.trips === 1 ? 'trip' : 'trips'}
                        </div>
                      </div>
                      <span style={{ fontWeight: 800, color: 'var(--color-success)', fontSize: '0.82rem', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        {formatINR(d.earnings)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
              Hover or click any hour bar above to view the driver cards, trip count, and earnings for that hour.
            </span>
          )}
        </div>
      </section>

      {/* Quick Actions + Recent Activity */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '0.85rem' }}>
        <div className="fleet-card">
          <h3 style={{ margin: '0 0 0.65rem', fontSize: '0.9rem', fontWeight: 700 }}>Quick Actions</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.55rem' }}>
            {[
              { href: '/drivers', label: 'Driver Management', Icon: Users },
              { href: '/live-operations', label: 'Live Operations', Icon: Activity },
              { href: '/earnings', label: 'Earnings & Payouts', Icon: Wallet },
              { href: '/support', label: 'Support Center', Icon: LifeBuoy },
            ].map(({ href, label, Icon }) => (
              <Link
                key={href}
                href={href}
                className="fleet-nav-link"
                style={{ border: '1px solid var(--border-subtle)', background: 'var(--bg-surface-hover)' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                  <Icon size={15} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>

        <div className="fleet-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700 }}>Recent Activity</h3>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Latest fleet events</span>
          </div>
          {filteredActivity.length === 0 ? (
            <EmptyState
              icon={<Activity size={18} />}
              title="No Matching Activity"
              description={
                activeFilterCount > 0
                  ? 'No recent fleet activity events match your active filters.'
                  : 'Driver joins, active trips, and payout updates will appear here.'
              }
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {filteredActivity.slice(0, 5).map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    fontSize: '0.8rem',
                    borderBottom: '1px solid var(--border-subtle)',
                    paddingBottom: '0.45rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                  }}
                >
                  <span style={{ color: 'var(--text-primary)' }}>{ev.message}</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {new Date(ev.occurredAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Right-Side Fleet Activity Filter Drawer */}
      <SideDrawer
        isOpen={filterDrawerOpen}
        title="Fleet Activity Filter"
        subtitle="Filter fleet operations by date range or search"
        width="430px"
        onClose={() => setFilterDrawerOpen(false)}
      >
        <form onSubmit={handleApplyFilters} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div>
            <label className="fleet-label" htmlFor="dash-filter-period">Date Range</label>
            <select
              id="dash-filter-period"
              value={draftFilters.period}
              onChange={(e) =>
                setDraftFilters((f) => ({
                  ...f,
                  period: e.target.value as TimePeriodPreset,
                }))
              }
              className="fleet-select"
            >
              <option value="DEFAULT">Last 30 Days (Default)</option>
              <option value="TODAY">Today</option>
              <option value="YESTERDAY">Yesterday</option>
              <option value="THIS_WEEK">This Week</option>
              <option value="THIS_MONTH">This Month</option>
              <option value="CUSTOM">Custom Date Range</option>
            </select>
          </div>

          {draftFilters.period === 'CUSTOM' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
              <div>
                <label className="fleet-label" htmlFor="dash-filter-from">From Date</label>
                <input
                  id="dash-filter-from"
                  type="date"
                  value={draftFilters.fromDate}
                  onChange={(e) => setDraftFilters((f) => ({ ...f, fromDate: e.target.value }))}
                  className="fleet-input"
                />
              </div>
              <div>
                <label className="fleet-label" htmlFor="dash-filter-to">To Date</label>
                <input
                  id="dash-filter-to"
                  type="date"
                  value={draftFilters.toDate}
                  onChange={(e) => setDraftFilters((f) => ({ ...f, toDate: e.target.value }))}
                  className="fleet-input"
                />
              </div>
            </div>
          )}

          <div>
            <label className="fleet-label" htmlFor="dash-filter-search">Search</label>
            <input
              id="dash-filter-search"
              type="text"
              value={draftFilters.search}
              onChange={(e) => setDraftFilters((f) => ({ ...f, search: e.target.value }))}
              placeholder="Driver Name, Driver ID, Vehicle Number, or Trip ID..."
              className="fleet-input"
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: '0.85rem',
              marginTop: '0.25rem',
            }}
          >
            <button type="button" onClick={handleResetFilters} className="fleet-btn fleet-btn-secondary">
              Reset
            </button>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" onClick={() => setFilterDrawerOpen(false)} className="fleet-btn fleet-btn-ghost">
                Close
              </button>
              <button type="submit" className="fleet-btn fleet-btn-primary">
                Apply Filters
              </button>
            </div>
          </div>
        </form>
      </SideDrawer>
    </div>
  );
}
