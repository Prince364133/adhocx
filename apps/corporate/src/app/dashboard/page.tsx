'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  GitBranch,
  Info,
  Send,
  Users,
  XCircle,
} from 'lucide-react';
import { ContentLoadingSkeleton, LazyMount, SkeletonBone } from '@adhocx/ui/page-loading';
import {
  analyticsApi,
  customBookingsApi,
  employeeApi,
  routesApi,
  safetyApi,
  schedulingApi,
  supportApi,
  tenantApi,
} from '../../lib/api/corporate';
import {
  OPEN_SOS_STATUSES,
  type CustomBookingListItem,
  type Dashboard,
  type RouteDetail,
  type RouteListItem,
  type ShiftTemplate,
  type SosAlert,
} from '../../lib/api/types';
import type { TripsAnalyticsReport } from '../../lib/api/corporate';
import { useSession } from '../../lib/auth/SessionContext';
import { useCorporateRealtime } from '../../lib/realtime/CorporateRealtimeContext';
import { ActionCard } from '../../components/common/Cards/ActionCard';
import { InlineAlert } from '../../components/common/Status/StateViews';
import { DateRangePicker } from './components/DateRangePicker';
import { LiveCommuteStatusCard } from './components/LiveCommuteStatusCard';
import { SafetyAlertsCard, type ActiveSosPreview } from './components/SafetyAlertsCard';
import { ShiftDistributionCard } from './components/ShiftDistributionCard';
import {
  TransportAnalyticsKpis,
  TripsByDirectionCard,
} from './components/TransportAnalyticsSection';
import { TripActivityChart } from './components/TripActivityChart';
import { TripStatusDonut } from './components/TripStatusDonut';
import { VehicleDistributionCard } from './components/VehicleDistributionCard';
import {
  computeDailyTripActivity,
  computeLiveCommuteStatus,
  computeShiftDistribution,
  computeTripStatusBreakdown,
  computeVehicleBookingDistribution,
  createInitialRange,
  formatRangeCompact,
  formatShortEmployeeName,
  getTodayInIndia,
  type DateRange,
} from './dashboardMetrics';
import styles from './CorporateOverview.module.css';

interface OverviewPayload {
  dashboard: Dashboard;
  todayDashboard: Dashboard;
  reportRows: TripsAnalyticsReport['rows'];
  totalEmployees: number;
  liveActiveTrips: number;
  todayRoutes: RouteListItem[];
  alerts: SosAlert[];
  latestSosRouteDetail: RouteDetail | null;
  shiftTemplates: ShiftTemplate[];
  customBookings: CustomBookingListItem[];
  supportSummary: {
    total: number;
    open: number;
    inProgress: number;
    resolved: number;
  } | null;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The dashboard data could not be loaded.';
}

async function fetchCustomBookingsForRange(canReadBookings: boolean): Promise<CustomBookingListItem[]> {
  if (!canReadBookings) return [];
  try {
    const firstPage = await customBookingsApi.list({ page: 1, limit: 100 });
    const items = [...(firstPage.items ?? [])];
    const maxPages = Math.min(firstPage.totalPages ?? 1, 5);
    if (maxPages > 1) {
      const rest = await Promise.all(
        Array.from({ length: maxPages - 1 }, (_, i) =>
          customBookingsApi.list({ page: i + 2, limit: 100 }).catch(() => null),
        ),
      );
      for (const page of rest) {
        if (page?.items) items.push(...page.items);
      }
    }
    return items;
  } catch {
    return [];
  }
}

function resolveActiveSosPreview(
  alerts: SosAlert[],
  todayRoutes: RouteListItem[],
  routeDetail: RouteDetail | null,
): ActiveSosPreview | null {
  const activeAlerts = alerts
    .filter((alert) => (OPEN_SOS_STATUSES as readonly string[]).includes(alert.status))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const latest = activeAlerts[0];
  if (!latest) return null;

  const matchingRoute =
    routeDetail && routeDetail.id === latest.routeId
      ? routeDetail
      : todayRoutes.find((route) => route.id === latest.routeId) ?? null;

  const matchingStop =
    matchingRoute?.stops?.find((stop) => latest.stopId && stop.id === latest.stopId) ??
    matchingRoute?.stops?.find((stop) => Boolean(stop.employee?.fullName || stop.employeeName));

  const rawName =
    matchingStop?.employee?.fullName ??
    matchingStop?.employeeName ??
    (latest.triggeredByRole === 'DRIVER'
      ? latest.route?.driver?.fullName ?? matchingRoute?.driver?.fullName
      : null) ??
    latest.route?.driver?.fullName ??
    'Commuter SOS';

  const tripCode =
    matchingRoute?.routeNumber ??
    matchingRoute?.routeCode ??
    `TRP-${latest.routeId.slice(0, 6).toUpperCase()}`;

  return {
    alert: latest,
    personName: formatShortEmployeeName(rawName),
    tripCode,
  };
}

export default function CompanyOverviewPage() {
  const { tenantId, status, claims, can } = useSession();
  const isManager = claims?.role?.toUpperCase() === 'CORPORATE_MANAGER';
  const canReadBookings = can('bookings:read');

  const [appliedRange, setAppliedRange] = useState<DateRange>(createInitialRange);
  const [payload, setPayload] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showTripsInfo, setShowTripsInfo] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const hasLoadedOnceRef = useRef(false);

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
      setRefreshKey((key) => key + 1);
    },
  );

  const loadDashboard = useCallback(
    async (background = false) => {
      if (status === 'loading') return;
      if (!tenantId) {
        setLoading(false);
        setError(
          'A corporate tenant could not be identified. Sign in with your corporate account and try again.',
        );
        return;
      }

      if (!background) {
        setLoading(true);
        setError(null);
      }

      const today = getTodayInIndia();

      try {
        const [
          dashboard,
          report,
          tenant,
          managerEmployees,
          todayDashboard,
          todayRoutes,
          liveInTransitRoutes,
          alerts,
          shiftTemplates,
          customBookings,
          supportSummary,
        ] = await Promise.all([
          analyticsApi.dashboard({ tenantId, ...appliedRange }),
          analyticsApi.tripsReport({ tenantId, ...appliedRange }),
          tenantApi.get(tenantId),
          isManager ? employeeApi.list(tenantId, { page: 1, limit: 1 }) : Promise.resolve(null),
          analyticsApi.dashboard({ tenantId, from: today, to: today }),
          routesApi
            .list(tenantId, { shiftDate: today, includeStops: true, limit: 1000 })
            .catch(() => [] as RouteListItem[]),
          routesApi
            .list(tenantId, { status: 'IN_TRANSIT', includeStops: false, limit: 1000 })
            .catch(() => null),
          safetyApi.alerts(tenantId).catch(() => [] as SosAlert[]),
          schedulingApi.shiftTemplates(tenantId).catch(() => [] as ShiftTemplate[]),
          fetchCustomBookingsForRange(canReadBookings),
          supportApi.summary().catch(() => null),
        ]);

        if (report.truncated) {
          throw new Error(
            'The trips report exceeded its 50,000-row limit, so daily trip frequency cannot be shown accurately for this date range.',
          );
        }
        if (report.rows.length !== dashboard.trips.total) {
          throw new Error(
            'The trips report did not match the dashboard total. Refresh the dashboard before relying on this chart.',
          );
        }

        const totalEmployees = isManager
          ? managerEmployees?.pagination.total
          : tenant._count?.employees;
        if (typeof totalEmployees !== 'number') {
          throw new Error('The employee count was unavailable for this account.');
        }

        const activeAlerts = alerts
          .filter((alert) => (OPEN_SOS_STATUSES as readonly string[]).includes(alert.status))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        let latestSosRouteDetail: RouteDetail | null = null;
        if (activeAlerts[0] && !todayRoutes.some((r) => r.id === activeAlerts[0].routeId)) {
          latestSosRouteDetail = await routesApi.get(activeAlerts[0].routeId).catch(() => null);
        }

        const liveActiveTrips = Array.isArray(liveInTransitRoutes)
          ? liveInTransitRoutes.length
          : todayDashboard.trips.byStatus.IN_TRANSIT ?? 0;

        setPayload({
          dashboard,
          todayDashboard,
          reportRows: report.rows,
          totalEmployees,
          liveActiveTrips,
          todayRoutes,
          alerts,
          latestSosRouteDetail,
          shiftTemplates,
          customBookings,
          supportSummary,
        });
        hasLoadedOnceRef.current = true;
        setError(null);
      } catch (requestError: unknown) {
        if (!background || !hasLoadedOnceRef.current) {
          setError(getErrorMessage(requestError));
        }
      } finally {
        if (!background) {
          setLoading(false);
        }
      }
    },
    [appliedRange, canReadBookings, isManager, status, tenantId],
  );

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard, refreshKey]);

  // Keep Live sections fresh without disrupting the user
  useEffect(() => {
    if (status !== 'ready' || !tenantId) return;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadDashboard(true);
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [loadDashboard, status, tenantId]);

  const today = getTodayInIndia();

  const liveCommute = useMemo(
    () =>
      computeLiveCommuteStatus(
        payload?.todayRoutes ?? [],
        payload?.todayDashboard ?? null,
      ),
    [payload?.todayDashboard, payload?.todayRoutes],
  );

  const dailyTrips = useMemo(
    () =>
      computeDailyTripActivity(
        payload?.reportRows ?? [],
        appliedRange,
        today,
      ),
    [appliedRange, payload?.reportRows, today],
  );

  const tripBreakdown = useMemo(
    () => computeTripStatusBreakdown(payload?.dashboard ?? null),
    [payload?.dashboard],
  );

  const shiftDistribution = useMemo(
    () => computeShiftDistribution(payload?.shiftTemplates ?? []),
    [payload?.shiftTemplates],
  );

  const vehicleDistribution = useMemo(
    () =>
      computeVehicleBookingDistribution(
        payload?.reportRows ?? [],
        payload?.customBookings ?? [],
        appliedRange,
      ),
    [appliedRange, payload?.customBookings, payload?.reportRows],
  );

  const activeSosCount = useMemo(
    () =>
      (payload?.alerts ?? []).filter((alert) =>
        (OPEN_SOS_STATUSES as readonly string[]).includes(alert.status),
      ).length,
    [payload?.alerts],
  );

  const latestActiveSos = useMemo(
    () =>
      resolveActiveSosPreview(
        payload?.alerts ?? [],
        payload?.todayRoutes ?? [],
        payload?.latestSosRouteDetail ?? null,
      ),
    [payload?.alerts, payload?.latestSosRouteDetail, payload?.todayRoutes],
  );

  const safetyByStatus = payload?.dashboard.safety.byStatus ?? {};
  const totalSafetyInRange = payload?.dashboard.safety.sosAlerts ?? 0;
  const resolvedSafetyInRange =
    (safetyByStatus.RESOLVED ?? 0) + (safetyByStatus.FALSE_ALARM ?? 0);

  const byStatus = payload?.dashboard.trips.byStatus;
  const compactRangeLabel = formatRangeCompact(appliedRange);

  const kpiCards = [
    {
      key: 'employees',
      title: 'Total employees',
      value: (payload?.totalEmployees ?? 0).toLocaleString(),
      href: '/employees',
      icon: <Users size={16} />,
      tag: 'current' as const,
    },
    {
      key: 'total_trips',
      title: 'Total trips',
      value: (payload?.dashboard.trips.total ?? 0).toLocaleString(),
      href: '/routes',
      icon: <GitBranch size={16} />,
      description: 'Scheduled for selected range',
    },
    {
      key: 'active_trips',
      title: 'Active trips',
      value: (payload?.liveActiveTrips ?? 0).toLocaleString(),
      href: '/live',
      icon: <Send size={16} />,
      tag: 'live' as const,
    },
    {
      key: 'completed_trips',
      title: 'Completed trips',
      value: (byStatus?.COMPLETED ?? 0).toLocaleString(),
      href: '/routes',
      icon: <CheckCircle2 size={16} />,
    },
    {
      key: 'cancelled_trips',
      title: 'Cancelled trips',
      value: (byStatus?.CANCELLED ?? 0).toLocaleString(),
      href: '/routes',
      icon: <XCircle size={16} />,
    },
  ];

  return (
    <div className={styles.page}>
      {/* Page Header */}
      <header className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Corporate overview</h1>
          <p className={styles.subtitle}>
            Monitor employee transportation, trip activity and commute safety in one place.
          </p>
        </div>

        <DateRangePicker
          appliedRange={appliedRange}
          loading={loading}
          onApply={(nextRange) => setAppliedRange(nextRange)}
        />
      </header>

      <InlineAlert tone="info">
        <Clock size={15} style={{ color: 'var(--brand-primary)', flexShrink: 0, verticalAlign: 'middle', marginRight: 8 }} />
        <strong>Standard 6-Hour Cutoff Rule:</strong> Route cancellations and employee/shift updates apply only to rides 6+ hours away. Rides inside the 6-hour window continue running automatically.
      </InlineAlert>

      {/* Error Banner */}
      {error && (
        <InlineAlert tone="danger">
          <AlertCircle size={18} style={{ marginRight: 8 }} />
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setRefreshKey((key) => key + 1)}
            style={{ marginLeft: 'auto', border: '1px solid var(--color-danger-border)', borderRadius: '6px', padding: '6px 12px', background: 'var(--bg-surface)', color: 'var(--color-danger-text)', fontWeight: 600, cursor: 'pointer' }}
          >
            Retry
          </button>
        </InlineAlert>
      )}

      {/* Row 1: Unified KPI Cards */}
      <div className={styles.kpiCluster}>
        <div className="cu-summary-grid">
          {kpiCards.map((card) => (
            <ActionCard
              key={card.key}
              title={card.title}
              value={card.value}
              href={card.href}
              icon={card.icon}
              tag={card.tag}
              description={card.description}
              loading={loading}
            />
          ))}
        </div>

        <TransportAnalyticsKpis
          dashboard={payload?.dashboard ?? null}
          loading={loading}
        />
      </div>

      {/* Row 2: Live Commute Status + Safety & SOS Alerts */}
      <div className={styles.twoColGrid}>
        <LiveCommuteStatusCard summary={liveCommute} loading={loading} />
        <SafetyAlertsCard
          activeCount={activeSosCount}
          totalInRange={totalSafetyInRange}
          resolvedInRange={resolvedSafetyInRange}
          latestActive={latestActiveSos}
          loading={loading}
        />
      </div>

      {/* Row 2b: Support snapshot */}
      <section className={styles.card} aria-label="Support summary">
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>Support</h2>
            <p className={styles.cardSubtitle}>
              Employee tickets, SOS alerts and emergency requests in one place.
            </p>
          </div>
          <Link
            href="/support"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 13,
              fontWeight: 700,
              color: 'var(--brand-primary)',
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            View All <ChevronRight size={15} />
          </Link>
        </div>

        {loading ? (
          <div style={{ marginTop: 14 }}>
            <ContentLoadingSkeleton kind="chart" height={72} label="Loading support summary…" />
          </div>
        ) : (
          <div className={styles.safetyStatsGrid} style={{ marginTop: 14 }}>
            <div className={styles.safetyStatBox}>
              <span className={styles.safetyStatLabel}>Open tickets</span>
              <span className={styles.safetyStatValue}>
                {(payload?.supportSummary?.open ?? 0).toLocaleString()}
              </span>
            </div>
            <div className={styles.safetyStatBox}>
              <span className={styles.safetyStatLabel}>In progress</span>
              <span className={styles.safetyStatValue}>
                {(payload?.supportSummary?.inProgress ?? 0).toLocaleString()}
              </span>
            </div>
            <div className={styles.safetyStatBox}>
              <span className={styles.safetyStatLabel}>Active SOS alerts</span>
              <span
                className={`${styles.safetyStatValue} ${
                  activeSosCount > 0 ? styles.safetyStatValueDanger : ''
                }`}
              >
                {activeSosCount.toLocaleString()}
              </span>
            </div>
            <div className={styles.safetyStatBox}>
              <span className={styles.safetyStatLabel}>Resolved</span>
              <span className={styles.safetyStatValue}>
                {(payload?.supportSummary?.resolved ?? 0).toLocaleString()}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Row 3: Trip Activity + Trip Status Breakdown */}
      <div className={styles.twoColGrid}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>Trip activity</h2>
              <p className={styles.cardSubtitle}>Trips per day · {compactRangeLabel}</p>
            </div>
          </div>

          <div style={{ marginTop: 14, flex: 1 }}>
            {loading ? (
              <ContentLoadingSkeleton kind="chart" height={220} label="Loading daily trip counts…" />
            ) : dailyTrips.some((day) => day.trips > 0 || day.scheduled > 0 || day.completed > 0) ? (
              <LazyMount fallback={<ContentLoadingSkeleton kind="chart" height={220} />} minHeight={220}>
                <TripActivityChart data={dailyTrips} />
              </LazyMount>
            ) : !error ? (
              <p className={styles.emptyNote}>
                No trips were recorded for the selected date range.
              </p>
            ) : null}
          </div>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>Trip status breakdown</h2>
              <p className={styles.cardSubtitle}>Share of trips · {compactRangeLabel}</p>
            </div>
          </div>

          {loading ? (
            <div style={{ marginTop: 18 }}>
              <ContentLoadingSkeleton kind="chart" height={240} label="Loading trip status…" />
            </div>
          ) : (
            <TripStatusDonut breakdown={tripBreakdown} />
          )}
        </section>
      </div>

      {/* Row 4: Employee Shift Distribution + Vehicle Booking Distribution */}
      <div className={styles.twoColGrid}>
        <ShiftDistributionCard summary={shiftDistribution} loading={loading} />
        <VehicleDistributionCard
          summary={vehicleDistribution}
          appliedRange={appliedRange}
          loading={loading}
        />
      </div>

      {/* Row 5: Trips by Direction (Login vs Logout) */}
      <TripsByDirectionCard
        reportRows={payload?.reportRows ?? []}
        appliedRange={appliedRange}
        loading={loading}
        error={error}
      />
    </div>
  );
}
