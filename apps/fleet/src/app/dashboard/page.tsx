'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  FleetDashboardResponseDto,
  FleetDriverSummaryDto,
  FleetLiveOpsResponseDto,
} from '@adhocx/contracts';
import {
  Activity,
  BarChart3,
  Car,
  Check,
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

export default function FleetDashboardPage() {
  const storedUser = getStoredFleetUser();

  const [appliedFilters, setAppliedFilters] = useState<DashboardFilterState>(INITIAL_FILTERS);
  const [draftFilters, setDraftFilters] = useState<DashboardFilterState>(INITIAL_FILTERS);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  const [data, setData] = useState<FleetDashboardResponseDto | null>(null);
  const [liveOps, setLiveOps] = useState<FleetLiveOpsResponseDto | null>(null);
  const [filteredDrivers, setFilteredDrivers] = useState<FleetDriverSummaryDto[] | null>(null);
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
      const [dashRes, liveRes, driversRes] = await Promise.all([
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
      ]);
      setData(dashRes);
      setLiveOps(liveRes);
      setFilteredDrivers(driversRes ? driversRes.items || [] : null);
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Compact Fleet Account Header + Trips & Rides Filter + Map View */}
      <section
        className="fleet-card-tight"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Fleet Account
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', marginTop: '0.1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {data?.fleetName || storedUser?.fleetName || 'Fleet Account'}
              </h2>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.16rem 0.5rem',
                  borderRadius: '7px',
                  background: 'var(--brand-primary-subtle)',
                  border: '1px solid rgba(87, 40, 178, 0.22)',
                }}
              >
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)', letterSpacing: '0.03em' }}>
                  {activeFleetCode}
                </span>
                <StatusBadge status={data?.codeStatus || 'ACTIVE'} />
                <button
                  type="button"
                  onClick={handleCopyCode}
                  aria-label="Copy Fleet Code"
                  title="Copy Fleet Code"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.2rem',
                    border: 'none',
                    background: 'transparent',
                    color: copied ? 'var(--color-success)' : 'var(--brand-primary)',
                    cursor: 'pointer',
                    padding: '0.1rem 0.2rem',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                  }}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={openFilterDrawer}
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
          >
            <Filter size={13} />
            <span>Fleet Activity Filter</span>
            {activeFilterCount > 0 && (
              <span
                style={{
                  padding: '0.02rem 0.36rem',
                  borderRadius: '9999px',
                  background: 'var(--brand-primary)',
                  color: '#ffffff',
                  fontSize: '0.68rem',
                  fontWeight: 700,
                }}
              >
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </section>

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

      {/* Compact KPI Strip */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '0.75rem' }}>
        {[
          { label: 'Total Drivers', value: data?.kpis.totalDrivers ?? 0, icon: Users },
          { label: 'Active Drivers', value: data?.kpis.activeDrivers ?? 0, icon: Check },
          { label: 'Drivers on Trip', value: data?.kpis.driversOnTrip ?? 0, icon: Car },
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

      {/* Activity Chart & Driver Status Breakdown */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '0.85rem' }}>
        <div className="fleet-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.65rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700 }}>
              Trip Activity ({PERIOD_LABELS[appliedFilters.period]})
            </h3>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              {appliedFilters.status === 'COMPLETED'
                ? 'Completed trips'
                : appliedFilters.status === 'CANCELLED'
                  ? 'Cancelled trips'
                  : appliedFilters.status !== 'ALL'
                    ? `${appliedFilters.status.replace(/_/g, ' ')} / active trips`
                    : 'Total daily trips'}
            </span>
          </div>
          {series.length === 0 ? (
            <EmptyState
              icon={<BarChart3 size={18} />}
              title="No Trip Volume Recorded"
              description="Trip activity bars will appear once fleet drivers complete rides in this period."
            />
          ) : (
            <svg viewBox="0 0 600 175" style={{ width: '100%', height: '175px', display: 'block' }} role="img" aria-label="Trip volume chart">
              {[0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 148 - Math.round(ratio * 124);
                return (
                  <line
                    key={ratio}
                    x1="20"
                    x2="585"
                    y1={y}
                    y2={y}
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                );
              })}
              {series.map((pt, idx) => {
                const slot = 550 / Math.max(1, series.length);
                const barWidth = Math.min(42, Math.max(14, Math.floor(slot) - 10));
                const x = 30 + idx * slot + (slot - barWidth) / 2;
                const barH = Math.max(4, Math.round((pt.displayCount / maxTrips) * 124));
                const y = 148 - barH;
                return (
                  <g key={pt.date}>
                    <title>{`${pt.date}: ${pt.trips} total (${pt.completed} completed, ${pt.cancelled} cancelled)`}</title>
                    <rect x={x} y={y} width={barWidth} height={barH} rx="5" fill="var(--brand-primary)" />
                    <text x={x + barWidth / 2} y={Math.max(12, y - 5)} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--text-secondary)">
                      {pt.displayCount}
                    </text>
                    <text x={x + barWidth / 2} y={165} textAnchor="middle" fontSize="9.5" fill="var(--text-muted)">
                      {pt.date.slice(5)}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        <div className="fleet-card">
          <h3 style={{ margin: '0 0 0.7rem', fontSize: '0.9rem', fontWeight: 700 }}>Driver Status Breakdown</h3>
          {(data?.statusBreakdown || []).length === 0 ? (
            <EmptyState
              icon={<Users size={18} />}
              title="No Drivers Associated Yet"
              description="Share your Fleet Code from the header so drivers can link to your fleet."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {data?.statusBreakdown.map((item) => {
                const pct = Math.round((item.count / totalBreakdown) * 100);
                return (
                  <div key={item.status} style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <StatusBadge status={item.status} />
                      <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {item.count} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({pct}%)</span>
                      </span>
                    </div>
                    <div style={{ height: '6px', borderRadius: '9999px', background: 'var(--bg-surface-muted)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          background: 'var(--brand-primary)',
                          borderRadius: '9999px',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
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
        subtitle="Filter fleet operations by trip status, driver status, date range, or search"
        width="430px"
        onClose={() => setFilterDrawerOpen(false)}
      >
        <form onSubmit={handleApplyFilters} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div>
            <label className="fleet-label" htmlFor="dash-filter-status">Trip Status</label>
            <select
              id="dash-filter-status"
              value={draftFilters.status}
              onChange={(e) => setDraftFilters((f) => ({ ...f, status: e.target.value }))}
              className="fleet-select"
            >
              {TRIP_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="fleet-label" htmlFor="dash-filter-driver-status">Driver Status</label>
            <select
              id="dash-filter-driver-status"
              value={draftFilters.driverStatus}
              onChange={(e) => setDraftFilters((f) => ({ ...f, driverStatus: e.target.value }))}
              className="fleet-select"
            >
              {DRIVER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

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
