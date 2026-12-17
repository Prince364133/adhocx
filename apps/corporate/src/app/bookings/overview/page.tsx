'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ContentLoadingSkeleton, LazyMount } from '@adhocx/ui/page-loading';
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, Ticket, XCircle } from 'lucide-react';
import { MetricCard } from '../../../components/common/Cards/MetricCard';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { LazyDonutChart } from '../../../components/charts/LazyCharts';
import { analyticsApi } from '../../../lib/api/corporate';
import type { Dashboard } from '../../../lib/api/types';
import { useSession } from '../../../lib/auth/SessionContext';

const STATUS_COLORS: Record<string, string> = {
  APPROVED: '#16A34A',
  CONFIRMED: '#16A34A',
  PENDING: '#F59E0B',
  UNSERVED: '#F59E0B',
  CANCELLED: '#DC2626',
  COMPLETED: '#059669',
};

export default function BookingOverviewPage() {
  const { tenantId, status } = useSession();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadData = useCallback(async () => {
    if (status === 'loading') return;
    if (!tenantId) {
      setLoading(false);
      setError('Sign in with a corporate account to view booking data.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setDashboard(await analyticsApi.dashboard({ tenantId }));
    } catch (requestError) {
      setDashboard(null);
      setError(requestError instanceof Error ? requestError.message : 'Unable to load booking data.');
    } finally {
      setLoading(false);
    }
  }, [status, tenantId]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const requests = dashboard?.requests;
  const segments = useMemo(() => {
    if (!requests) return [];
    return Object.entries(requests.byStatus)
      .filter(([, count]) => count > 0)
      .map(([label, count]) => ({
        label,
        count,
        pct: requests.total ? (count / requests.total) * 100 : 0,
        color: STATUS_COLORS[label] ?? '#64748B',
      }));
  }, [requests]);
  const metrics = [
    { label: 'Total requests', value: (requests?.total ?? 0).toLocaleString(), icon: <Ticket size={18} />, color: '#5728B2' },
    { label: 'Unserved', value: (requests?.unserved ?? 0).toLocaleString(), icon: <Clock size={18} />, color: '#F59E0B' },
    { label: 'Cancelled', value: (requests?.cancelled ?? 0).toLocaleString(), icon: <XCircle size={18} />, color: '#DC2626' },
    { label: 'No-shows', value: (requests?.noShows ?? 0).toLocaleString(), icon: <AlertTriangle size={18} />, color: '#7C3AED' },
  ];

  return (
    <div className="cu-page">
      <header className="cu-page-header">
        <div>
          <h1 className="cu-page-title">Booking Overview</h1>
          <p className="cu-page-subtitle">Request status counts from the tenant analytics API.</p>
        </div>
        <div className="cu-header-controls">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw size={14} />}
            onClick={() => setRefreshKey((key) => key + 1)}
            disabled={loading}
          >
            Refresh
          </Button>
        </div>
      </header>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      <div className="metric-grid">
        {metrics.map((metric) => (
          <MetricCard
            key={metric.label}
            label={metric.label}
            value={metric.value}
            icon={metric.icon}
            highlightColor={metric.color}
            loading={loading}
          />
        ))}
      </div>
      {loading ? (
        <section className="cu-card cu-card--flat">
          <ContentLoadingSkeleton kind="chart" height={220} label="Loading request breakdown…" />
        </section>
      ) : !error ? (
        <section className="cu-card cu-card--flat" style={{ maxWidth: 620 }}>
          <h2 className="cu-card-title" style={{ marginTop: 0 }}>Requests by status</h2>
          {segments.length ? (
            <LazyMount
              minHeight={220}
              fallback={<ContentLoadingSkeleton kind="chart" height={220} label="Preparing request breakdown…" />}
            >
              <LazyDonutChart totalLabel="Requests" totalValue={String(requests?.total ?? 0)} segments={segments} size={180} thickness={22} />
            </LazyMount>
          ) : <p>No request records are available for this tenant.</p>}
        </section>
      ) : null}
    </div>
  );
}
