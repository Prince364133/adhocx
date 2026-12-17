'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, Download, Route, Users } from 'lucide-react';
import { ContentLoadingSkeleton, LazyMount, SkeletonBone } from '@adhocx/ui/page-loading';
import { analyticsApi } from '../../lib/api/corporate';
import type { Dashboard } from '../../lib/api/types';
import type { TripsAnalyticsReport } from '../../lib/api/corporate';
import MetricCard from '../../components/common/Cards/MetricCard';
import { Button } from '../../components/common/Buttons/Button';
import { InlineAlert } from '../../components/common/Status/StateViews';
import { LazyBarComparisonChart } from '../../components/charts/LazyCharts';
import { useSession } from '../../lib/auth/SessionContext';
import { addDays, todayIst } from '../../lib/format';

export default function TransportPerformanceReportPage() {
  const { tenantId } = useSession();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [report, setReport] = useState<TripsAnalyticsReport | null>(null);

  useEffect(() => {
    if (!tenantId) {
      setDashboard(null);
      setReport(null);
      setLoading(false);
      return;
    }

    let active = true;
    const to = todayIst();
    const from = addDays(to, -6);
    setLoading(true);
    setError(null);
    Promise.all([
      analyticsApi.dashboard({ tenantId, from, to }),
      analyticsApi.tripsReport({ tenantId, from, to }),
    ])
      .then(([dashboardData, tripReport]) => {
        if (!active) return;
        setDashboard(dashboardData);
        setReport(tripReport);
      })
      .catch((err) => {
        console.error('Failed to load performance report:', err);
        if (active) setError('Unable to load tenant performance data. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tenantId]);

  const completedTrips = dashboard?.trips.byStatus.COMPLETED ?? 0;
  const totalTrips = dashboard?.trips.total ?? 0;
  const onTimeRate = dashboard?.punctuality.onTimePct;
  const avgDelayMinutes = dashboard?.punctuality.avgDelayMinutes;
  const chartData = useMemo(() => {
    const daily = new Map<string, { scheduled: number; completed: number }>();
    for (const row of report?.rows ?? []) {
      const current = daily.get(row.shiftDate) ?? { scheduled: 0, completed: 0 };
      current.scheduled += 1;
      if (row.status === 'COMPLETED') current.completed += 1;
      daily.set(row.shiftDate, current);
    }
    return Array.from(daily.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, counts]) => ({ day: date, ...counts }));
  }, [report]);

  return (
    <div className="cu-page">
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title" style={{ fontSize: 20 }}>Transport Performance</h1>
          <p className="cu-page-subtitle">Actual tenant analytics for the last seven days</p>
        </div>
        <div className="cu-header-controls">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Download size={14} />}
            disabled={!tenantId}
            onClick={() => tenantId && analyticsApi.downloadReport({ tenantId, type: 'trips', format: 'csv' })}
          >
            Export trips CSV
          </Button>
        </div>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className="metric-grid">
        <MetricCard label="Trips" value={dashboard ? totalTrips.toLocaleString() : '—'} loading={loading} icon={<Route size={20} />} category="primary" />
        <MetricCard label="Completed trips" value={dashboard ? completedTrips.toLocaleString() : '—'} loading={loading} icon={<CheckCircle2 size={20} />} category="success" />
        <MetricCard label="On-time pickups" value={onTimeRate == null ? '—' : `${onTimeRate}%`} loading={loading} icon={<Clock size={20} />} category="info" />
        <MetricCard label="Employees served" value={dashboard ? dashboard.employeesServed.toLocaleString() : '—'} loading={loading} icon={<Users size={20} />} category="warning" />
      </div>

      <section className="cu-card cu-card--flat">
        <h2 className="cu-card-title">Scheduled vs completed routes</h2>
        {loading ? (
          <ContentLoadingSkeleton kind="chart" height={220} label="Loading trip report…" />
        ) : chartData.length === 0 ? (
          <p className="small-text" style={{ color: 'var(--text-secondary)' }}>No trip records are available for this period.</p>
        ) : (
          <LazyMount
            minHeight={220}
            fallback={<ContentLoadingSkeleton kind="chart" height={220} label="Preparing trip report…" />}
          >
            <LazyBarComparisonChart data={chartData} height={220} />
          </LazyMount>
        )}
        {report?.truncated && (
          <p className="small-text" style={{ color: 'var(--text-secondary)' }}>
            The API limited this report to {report.rowCount} rows.
          </p>
        )}
      </section>

      <section className="cu-card cu-card--flat">
        <h2 className="cu-card-title">Punctuality summary</h2>
        {loading ? (
          <SkeletonBone style={{ width: 280, height: 14, borderRadius: 6 }} />
        ) : (
          <p className="small-text" style={{ marginBottom: 0, color: 'var(--text-secondary)' }}>
            {avgDelayMinutes == null
              ? 'Average delay is not available for this period.'
              : `Average delay: ${avgDelayMinutes} minutes. Late pickups: ${dashboard?.punctuality.latePickups ?? 0}.`}
          </p>
        )}
      </section>
    </div>
  );
}
