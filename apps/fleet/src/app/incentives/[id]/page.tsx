'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type {
  FleetIncentiveDto,
  FleetIncentiveEligibility,
  FleetIncentiveType,
} from '@adhocx/contracts';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Target,
  Users,
} from 'lucide-react';
import { fleetApi } from '../../../lib/api/client';
import { TablePageSkeleton } from '../../../components/common/Skeletons';
import { EmptyState, ErrorState, StatusBadge } from '../../../components/common/StatePrimitives';

type IncentiveDetailData = Awaited<ReturnType<typeof fleetApi.getIncentiveDetail>>;

function formatINR(val: number): string {
  return `₹${Math.round(val || 0).toLocaleString('en-IN')}`;
}

export default function FleetIncentiveDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const incentiveId = params?.id || '';

  const [detail, setDetail] = useState<IncentiveDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'QUALIFIED' | 'IN_PROGRESS' | 'NOT_STARTED'>('ALL');
  const [search, setSearch] = useState('');

  const loadDetail = useCallback(
    async (manual = false) => {
      if (!incentiveId) return;
      if (manual) setRefreshing(true);
      else if (!detail) setLoading(true);
      setError(null);
      try {
        const res = await fleetApi.getIncentiveDetail(incentiveId);
        setDetail(res);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to load incentive details.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [incentiveId, detail],
  );

  useEffect(() => {
    void loadDetail(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incentiveId]);

  // Real-time polling every 10 seconds while page is open and auto-refresh is enabled
  useEffect(() => {
    if (!autoRefresh || !incentiveId) return;
    const timer = setInterval(() => {
      void loadDetail(true);
    }, 10000);
    return () => clearInterval(timer);
  }, [autoRefresh, incentiveId, loadDetail]);

  const filteredDrivers = useMemo(() => {
    const list = detail?.drivers || [];
    return list.filter((d) => {
      if (filterStatus === 'QUALIFIED' && !d.qualified) return false;
      if (filterStatus === 'IN_PROGRESS' && (d.qualified || (d.completedCount === 0 && d.activeMinutes === 0))) {
        return false;
      }
      if (filterStatus === 'NOT_STARTED' && (d.qualified || d.completedCount > 0 || d.activeMinutes > 0)) {
        return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          d.driverName.toLowerCase().includes(q) ||
          d.phone.toLowerCase().includes(q) ||
          (d.vehiclePlate || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [detail?.drivers, filterStatus, search]);

  if (loading) {
    return <TablePageSkeleton />;
  }

  if (error && !detail) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <button
          type="button"
          onClick={() => router.push('/incentives')}
          className="fleet-btn fleet-btn-sm fleet-btn-secondary"
          style={{ alignSelf: 'flex-start' }}
        >
          <ArrowLeft size={14} />
          <span>Back to Driver Incentives</span>
        </button>
        <ErrorState message={error} onRetry={() => void loadDetail(true)} />
      </div>
    );
  }

  if (!detail) return null;

  const inc: FleetIncentiveDto = detail.incentive;
  const isTimeBased = inc.type === ('TIME_BASED' as FleetIncentiveType);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Top Bar */}
      <div
        className="fleet-card-tight"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.6rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => router.push('/incentives')}
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
          >
            <ArrowLeft size={14} />
            <span>Back to Incentives</span>
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>{inc.name}</h2>
              <StatusBadge status={inc.status} />
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              {isTimeBased
                ? `Time-Based · ${inc.requiredDurationMinutes ?? 0} active mins`
                : `Trip-Based · ${inc.targetTrips ?? 0} trips`}{' '}
              · Reward: {formatINR(inc.rewardAmount ?? 0)} ·{' '}
              {inc.eligibilityScope === ('ALL' as FleetIncentiveEligibility)
                ? 'All Fleet Drivers'
                : `${detail.summary.totalAssignedDrivers} Assigned Driver(s)`}{' '}
              · Window: {new Date(inc.startsAt).toLocaleDateString()} → {new Date(inc.endsAt).toLocaleDateString()}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            Synced {new Date(detail.lastSyncedAt).toLocaleTimeString()}
          </span>
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`fleet-btn fleet-btn-sm ${autoRefresh ? 'fleet-btn-secondary' : 'fleet-btn-ghost'}`}
          >
            <Clock size={13} />
            <span>{autoRefresh ? 'Live (10s): ON' : 'Live: OFF'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadDetail(true)}
            disabled={refreshing}
            className="fleet-btn fleet-btn-sm fleet-btn-primary"
          >
            <RefreshCw size={13} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadDetail(true)} />}

      {/* Real-Time KPI Summary */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem' }}>
        <div className="fleet-card-tight">
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Assigned Drivers</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Users size={16} color="var(--brand-primary)" />
            <span>{detail.summary.totalAssignedDrivers}</span>
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            Eligible for this incentive
          </div>
        </div>

        <div className="fleet-card-tight">
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Qualified Drivers</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--color-success)' }}>
            {detail.summary.qualifiedDrivers} / {detail.summary.totalAssignedDrivers}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            {detail.summary.completionRatePercent}% completion rate
          </div>
        </div>

        <div className="fleet-card-tight">
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>In Progress</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--color-warning)' }}>
            {detail.summary.inProgressDrivers}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            {detail.summary.notStartedDrivers} not started yet
          </div>
        </div>

        <div className="fleet-card-tight">
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Reward Payouts Earned</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--brand-primary)' }}>
            {formatINR(detail.summary.earnedRewardLiability)}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            Max potential: {formatINR(detail.summary.maxRewardLiability)}
          </div>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <div
        className="fleet-card-tight"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.6rem',
        }}
      >
        <div className="fleet-tabs" style={{ borderBottom: 'none', paddingBottom: 0 }}>
          {(
            [
              { id: 'ALL', label: `All (${detail.drivers.length})` },
              { id: 'QUALIFIED', label: `Qualified (${detail.summary.qualifiedDrivers})` },
              { id: 'IN_PROGRESS', label: `In Progress (${detail.summary.inProgressDrivers})` },
              { id: 'NOT_STARTED', label: `Not Started (${detail.summary.notStartedDrivers})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterStatus(tab.id)}
              className={`fleet-tab ${filterStatus === tab.id ? 'is-active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div style={{ position: 'relative', minWidth: '220px' }}>
          <Search
            size={14}
            style={{ position: 'absolute', left: '0.6rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search driver, phone, plate..."
            className="fleet-input"
            style={{ paddingLeft: '1.9rem', height: '30px' }}
          />
        </div>
      </div>

      {/* Assigned Drivers Real-Time Tracking Table */}
      <div className="fleet-card" style={{ padding: 0, overflow: 'hidden' }}>
        {filteredDrivers.length === 0 ? (
          <div style={{ padding: '1rem' }}>
            <EmptyState
              icon={<Target size={18} />}
              title="No Matching Drivers"
              description="No assigned drivers match your current filter or search."
            />
          </div>
        ) : (
          <div className="fleet-table-wrap">
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Driver</th>
                  <th>Vehicle & Live Status</th>
                  <th>Target Progress</th>
                  <th>Remaining</th>
                  <th>Window Earnings</th>
                  <th>Incentive Status</th>
                  <th>Last Trip</th>
                </tr>
              </thead>
              <tbody>
                {filteredDrivers.map((d) => {
                  const completed = isTimeBased ? d.activeMinutes : d.completedCount;
                  const unit = isTimeBased ? 'mins' : 'trips';
                  return (
                    <tr key={d.driverId}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{d.driverName}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{d.phone}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{d.vehiclePlate || 'No Plate'}</div>
                        <div style={{ marginTop: '0.15rem' }}>
                          <StatusBadge status={d.availabilityStatus} />
                        </div>
                      </td>
                      <td style={{ minWidth: '185px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontWeight: 700, marginBottom: '0.25rem' }}>
                          <span>
                            {completed} / {d.targetCount} {unit}
                          </span>
                          <span style={{ color: d.qualified ? 'var(--color-success)' : 'var(--brand-primary)' }}>
                            {d.progressPercent}%
                          </span>
                        </div>
                        <div
                          style={{
                            width: '100%',
                            height: '7px',
                            borderRadius: '9999px',
                            background: 'var(--bg-surface-muted)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${d.progressPercent}%`,
                              height: '100%',
                              borderRadius: '9999px',
                              background: d.qualified ? 'var(--color-success)' : 'var(--brand-primary)',
                              transition: 'width 0.25s ease',
                            }}
                          />
                        </div>
                      </td>
                      <td style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {d.remainingCount === 0 ? 'Target Met' : `${d.remainingCount} ${unit}`}
                      </td>
                      <td style={{ fontWeight: 700 }}>{formatINR(d.earningsInWindow)}</td>
                      <td>
                        {d.qualified ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.18rem 0.55rem',
                              borderRadius: '9999px',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              background: 'var(--color-success-bg)',
                              color: 'var(--color-success)',
                            }}
                          >
                            <CheckCircle2 size={12} /> Qualified
                          </span>
                        ) : completed > 0 ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.18rem 0.55rem',
                              borderRadius: '9999px',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              background: 'var(--color-warning-bg)',
                              color: 'var(--color-warning)',
                            }}
                          >
                            <Clock size={12} /> In Progress
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            Not Started
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {d.lastTripAt ? new Date(d.lastTripAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
