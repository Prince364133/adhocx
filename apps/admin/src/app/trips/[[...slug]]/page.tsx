"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  IndianRupee,
  MapPin,
  RefreshCw,
} from "lucide-react";
import {
  Button,
  DataTable,
  FeedbackBanner,
  FilterBar,
  KpiStrip,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
  type Column,
} from "../../../components/common";
import { TripLifecycleDrawer } from "../../../components/trips/TripLifecycleDrawer";
import { adminApi } from "../../../lib/api/client";
import type {
  AdminTripLifecycleDetail,
  AdminTripLifecycleItem,
  CorridorAnalytics,
  FrequencyCohortAccount,
  FrequencyCohortReport,
  TripFrequencyReport,
} from "../../../lib/api/types";

function formatINR(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

const STATUS_TABS = [
  { id: "ALL", label: "All Trips" },
  { id: "IN_PROGRESS", label: "In Progress" },
  { id: "ARRIVED", label: "Arrived" },
  { id: "ASSIGNED", label: "Assigned" },
  { id: "COMPLETED", label: "Completed" },
  { id: "CANCELLED", label: "Cancelled" },
  { id: "NO_SHOW", label: "No-Show" },
];

export default function TripsLifecyclePage() {
  const [viewMode, setViewMode] = useState<"EXPLORER" | "FREQUENCY">("EXPLORER");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [trips, setTrips] = useState<AdminTripLifecycleItem[]>([]);
  const [totalTrips, setTotalTrips] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Lifecycle drawer state
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminTripLifecycleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Frequency & Corridor Intelligence
  const [cohortReport, setCohortReport] = useState<FrequencyCohortReport | null>(null);
  const [corridors, setCorridors] = useState<CorridorAnalytics[]>([]);
  const [monthlyReport, setMonthlyReport] = useState<TripFrequencyReport | null>(null);
  const [weeklyReport, setWeeklyReport] = useState<{ totalTrips: number; dailyTrips: Array<{ date: string; count: number }> } | null>(null);
  const [cadenceFilter, setCadenceFilter] = useState("ALL");
  const [freqLoading, setFreqLoading] = useState(false);
  const [freqError, setFreqError] = useState<string | null>(null);

  const loadTrips = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getTripsLifecycle({
        status: statusFilter !== "ALL" ? statusFilter : undefined,
        search: search.trim() || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        limit: 100,
      });
      setTrips(res.items || []);
      setTotalTrips(res.total || 0);
    } catch (err: any) {
      setError(err?.message || "Failed to load platform trip lifecycle telemetry.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, fromDate, toDate]);

  const loadFrequencyData = useCallback(async () => {
    setFreqLoading(true);
    setFreqError(null);
    try {
      const now = new Date();
      const [cohorts, corr, monthly, weekly] = await Promise.all([
        adminApi.getFrequencyCohorts(),
        adminApi.getCorridorAnalytics(),
        adminApi.getTripFrequencyReport(now.getFullYear(), now.getMonth() + 1),
        adminApi.getWeeklyTripFrequencyReport(now.toISOString().slice(0, 10)).catch(() => null),
      ]);
      setCohortReport(cohorts);
      setCorridors(corr || []);
      setMonthlyReport(monthly);
      setWeeklyReport(weekly);
    } catch (err: any) {
      setFreqError(
        err?.message || "Failed to load booking frequency cohorts & corridor metrics.",
      );
    } finally {
      setFreqLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  useEffect(() => {
    if (viewMode === "FREQUENCY" && !cohortReport && !freqLoading) {
      void loadFrequencyData();
    }
  }, [viewMode, cohortReport, freqLoading, loadFrequencyData]);

  const openTripDetail = (tripId: string) => {
    setSelectedTripId(tripId);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    adminApi
      .getTripLifecycleDetail(tripId)
      .then((res) => setDetail(res))
      .catch((err: any) =>
        setDetailError(err?.message || "Failed to load trip lifecycle details."),
      )
      .finally(() => setDetailLoading(false));
  };

  const kpis = useMemo(() => {
    const completed = trips.filter((t) => t.status === "COMPLETED");
    const active = trips.filter((t) =>
      ["ASSIGNED", "ARRIVED", "IN_PROGRESS"].includes(t.status),
    );
    const cycleValues = completed
      .map((t) => t.totalLifecycleMinutes)
      .filter((v): v is number => typeof v === "number" && v >= 0);
    const avgCycle =
      cycleValues.length > 0
        ? Math.round(
            (cycleValues.reduce((a, b) => a + b, 0) / cycleValues.length) * 10,
          ) / 10
        : 0;
    const totalSpread = completed.reduce(
      (sum, t) => sum + Number(t.netPlatformSpreadInr || 0),
      0,
    );
    return {
      total: totalTrips,
      completed: completed.length,
      active: active.length,
      avgCycle,
      totalSpread,
    };
  }, [trips, totalTrips]);

  const filteredCohorts = useMemo(() => {
    const rows = cohortReport?.accounts || [];
    if (cadenceFilter === "ALL") return rows;
    return rows.filter((r) => r.cadence === cadenceFilter);
  }, [cohortReport, cadenceFilter]);

  const tripColumns: Column<AdminTripLifecycleItem>[] = [
    {
      key: "id",
      header: "TRIP / REPORTING",
      sortable: true,
      sortValue: (r) => r.createdAt,
      render: (r) => (
        <div>
          <div className="text-mono font-bold text-brand text-xs">
            #{r.id.slice(0, 8).toUpperCase()}
          </div>
          <div className="text-xs text-muted">
            {new Date(r.reportingTime).toLocaleString("en-IN", {
              dateStyle: "short",
              timeStyle: "short",
            })}
          </div>
        </div>
      ),
    },
    {
      key: "bookedBy",
      header: "CUSTOMER / VENDOR",
      sortable: true,
      sortValue: (r) => r.bookedBy.name,
      render: (r) => (
        <div>
          <div className="font-semibold text-primary text-xs">{r.bookedBy.name}</div>
          <div className="text-xs text-muted">
            {r.bookedBy.kind} · {r.vehicleType}
          </div>
        </div>
      ),
    },
    {
      key: "driver",
      header: "DRIVER & FLEET",
      sortable: true,
      sortValue: (r) => r.driver.fullName,
      render: (r) => (
        <div>
          <div className="font-medium text-primary text-xs">{r.driver.fullName}</div>
          <div className="text-xs text-muted">
            {r.driver.vehiclePlate || "—"}
            {r.driver.fleetName ? ` · ${r.driver.fleetName}` : ""}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "STATUS",
      sortable: true,
      sortValue: (r) => r.status,
      render: (r) => <StatusBadge status={r.status} size="sm" />,
    },
    {
      key: "totalLifecycleMinutes",
      header: "CYCLE TIME",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalLifecycleMinutes ?? -1,
      render: (r) => (
        <span className="text-xs text-secondary font-medium">
          {r.totalLifecycleMinutes != null ? `${r.totalLifecycleMinutes} min` : "In flight"}
        </span>
      ),
    },
    {
      key: "customerExpenseInr",
      header: "CLIENT EXPENSE",
      align: "right",
      sortable: true,
      sortValue: (r) => r.customerExpenseInr,
      render: (r) => (
        <span className="font-semibold text-primary text-xs">
          {formatINR(r.customerExpenseInr)}
        </span>
      ),
    },
    {
      key: "driverTotalEarningInr",
      header: "DRIVER EARNING",
      align: "right",
      sortable: true,
      sortValue: (r) => r.driverTotalEarningInr,
      render: (r) => (
        <span className="font-semibold text-success text-xs">
          {formatINR(r.driverTotalEarningInr)}
        </span>
      ),
    },
    {
      key: "netPlatformSpreadInr",
      header: "PLATFORM SPREAD",
      align: "right",
      sortable: true,
      sortValue: (r) => r.netPlatformSpreadInr,
      render: (r) => (
        <div className="text-right">
          <div
            className={`font-bold text-xs ${
              r.netPlatformSpreadInr >= 0 ? "text-brand" : "text-danger"
            }`}
          >
            {formatINR(r.netPlatformSpreadInr)}
          </div>
          <div className="text-xs text-muted">{r.marginPct}%</div>
        </div>
      ),
    },
  ];

  const cohortColumns: Column<FrequencyCohortAccount>[] = [
    {
      key: "name",
      header: "ACCOUNT NAME",
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <div>
          <div className="font-semibold text-primary text-xs">{r.name}</div>
          <div className="text-xs text-muted">{r.entityType}</div>
        </div>
      ),
    },
    {
      key: "cadence",
      header: "FREQUENCY COHORT",
      sortable: true,
      sortValue: (r) => r.cadence,
      render: (r) => (
        <StatusBadge
          status={
            r.cadence === "DAILY" || r.cadence === "WEEKLY"
              ? "ACTIVE"
              : r.cadence === "DORMANT"
                ? "CRITICAL"
                : "INFO"
          }
          label={r.cadence}
          size="sm"
        />
      ),
    },
    {
      key: "activeDays30d",
      header: "ACTIVE DAYS (30D)",
      align: "right",
      sortable: true,
      sortValue: (r) => r.activeDays30d,
    },
    {
      key: "avgWeeklyBookings",
      header: "AVG / WEEK",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgWeeklyBookings,
    },
    {
      key: "bookings90d",
      header: "90D BOOKINGS",
      align: "right",
      sortable: true,
      sortValue: (r) => r.bookings90d,
    },
    {
      key: "totalValueInr90d",
      header: "90D SPEND",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalValueInr90d,
      render: (r) => (
        <span className="font-semibold text-primary">{formatINR(r.totalValueInr90d)}</span>
      ),
    },
  ];

  return (
    <main className="admin-page">
      <PageHeader
        title="Trips, Lifecycle & Frequency Intelligence"
        subtitle="Inspect end-to-end trip timelines, customer expense vs. driver earnings, dispatch offer waves, and customer booking cadence."
        liveStatus="Asia/Kolkata Telemetry"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <SegmentedTabs
              tabs={[
                { id: "EXPLORER", label: "Trip Lifecycle Explorer" },
                { id: "FREQUENCY", label: "Frequency & Corridors" },
              ]}
              activeTab={viewMode}
              onChange={(t) => setViewMode(t as "EXPLORER" | "FREQUENCY")}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void (viewMode === "EXPLORER" ? loadTrips() : loadFrequencyData())
              }
              leftIcon={<RefreshCw size={14} />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {viewMode === "EXPLORER" ? (
        <>
          {error && (
            <FeedbackBanner
              type="error"
              message={error}
              onDismiss={() => setError(null)}
              action={
                <Button variant="outline" size="sm" onClick={() => void loadTrips()}>
                  Retry
                </Button>
              }
            />
          )}

          <KpiStrip
            columns={4}
            items={[
              {
                id: "total",
                label: "Matching Trips",
                value: kpis.total.toLocaleString("en-IN"),
                subtext: `${kpis.active} currently in flight`,
                icon: <Car size={16} color="var(--text-brand)" />,
                tone: "primary",
              },
              {
                id: "completed",
                label: "Completed (Loaded Page)",
                value: kpis.completed.toLocaleString("en-IN"),
                subtext: "Verified arrivals & ledger payouts",
                icon: <CheckCircle2 size={16} color="var(--color-success)" />,
                tone: "success",
              },
              {
                id: "cycle",
                label: "Avg Lifecycle Time",
                value: kpis.avgCycle > 0 ? `${kpis.avgCycle} min` : "—",
                subtext: "Booking request to trip drop",
                icon: <Clock size={16} color="var(--color-info)" />,
                tone: "info",
              },
              {
                id: "spread",
                label: "Completed Net Spread",
                value: formatINR(kpis.totalSpread),
                subtext: "Client fare less driver total earning",
                icon: <IndianRupee size={16} color="var(--brand-secondary)" />,
                tone: "warning",
              },
            ]}
          />

          <FilterBar
            tabs={STATUS_TABS}
            activeTab={statusFilter}
            onTabChange={setStatusFilter}
            searchQuery={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search trip ID, driver, phone, vendor, or pickup/drop..."
            rightSlot={
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-muted flex items-center gap-1">
                  <Calendar size={13} />
                  <span>From</span>
                  <input
                    type="date"
                    className="form-input"
                    style={{ width: "auto", padding: "0.3rem 0.45rem" }}
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                </label>
                <label className="text-xs text-muted flex items-center gap-1">
                  <span>To</span>
                  <input
                    type="date"
                    className="form-input"
                    style={{ width: "auto", padding: "0.3rem 0.45rem" }}
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </label>
                {(statusFilter !== "ALL" || search || fromDate || toDate) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setStatusFilter("ALL");
                      setSearch("");
                      setFromDate("");
                      setToDate("");
                    }}
                  >
                    Reset
                  </Button>
                )}
              </div>
            }
          />

          <DataTable
            columns={tripColumns}
            data={trips}
            keyExtractor={(r) => r.id}
            loading={loading}
            onRowClick={(r) => openTripDetail(r.id)}
            emptyTitle="No matching trips"
            emptySubtitle="Adjust status, search, or date filters to inspect trip lifecycles."
          />

          <TripLifecycleDrawer
            isOpen={!!selectedTripId}
            loading={detailLoading}
            error={detailError}
            detail={detail}
            onClose={() => setSelectedTripId(null)}
          />
        </>
      ) : (
        <div className="flex flex-col gap-4">
          {freqError && (
            <FeedbackBanner
              type="error"
              message={freqError}
              onDismiss={() => setFreqError(null)}
              action={
                <Button variant="outline" size="sm" onClick={() => void loadFrequencyData()}>
                  Retry
                </Button>
              }
            />
          )}

          {cohortReport && (
            <KpiStrip
              columns={4}
              items={[
                {
                  id: "daily",
                  label: "Daily Accounts",
                  value: cohortReport.summary.DAILY,
                  subtext: "Booked >= 18 active days in 30d",
                  icon: <Activity size={16} color="var(--color-success)" />,
                  tone: "success",
                },
                {
                  id: "weekly",
                  label: "Weekly Accounts",
                  value: cohortReport.summary.WEEKLY + cohortReport.summary.BIWEEKLY,
                  subtext: "Consistent weekly / biweekly cadence",
                  icon: <BarChart3 size={16} color="var(--text-brand)" />,
                  tone: "primary",
                },
                {
                  id: "monthly",
                  label: "Monthly / Occasional",
                  value: cohortReport.summary.MONTHLY + cohortReport.summary.OCCASIONAL,
                  subtext: "Ad-hoc or monthly repeat clients",
                  icon: <Clock size={16} color="var(--color-info)" />,
                  tone: "info",
                },
                {
                  id: "dormant",
                  label: "Dormant (90d Idle)",
                  value: cohortReport.summary.DORMANT,
                  subtext: "Zero bookings recorded in 90 days",
                  icon: <Car size={16} color="var(--color-danger)" />,
                  tone: "danger",
                },
              ]}
            />
          )}

          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))" }}
          >
            {/* Corridor Analytics */}
            <div className="card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-title-sm font-semibold text-primary flex items-center gap-1.5 m-0">
                  <MapPin size={15} className="text-brand" />
                  <span>Top Booking Corridors ({corridors.length})</span>
                </h2>
                <span className="text-xs text-muted">
                  {monthlyReport
                    ? `${monthlyReport.totalTrips} trips this month`
                    : ""}
                </span>
              </div>
              {corridors.length === 0 ? (
                <div className="text-xs text-muted py-3">
                  No corridor data recorded yet.
                </div>
              ) : (
                <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
                  {corridors.slice(0, 10).map((c) => (
                    <div
                      key={c.corridor}
                      className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-primary truncate">
                          {c.corridor}
                        </div>
                        <div className="text-muted">
                          {c.totalTrips} trips · Avg Driver {formatINR(c.avgDriverRate)} ·{" "}
                          {c.topVehicleType}
                        </div>
                      </div>
                      <StatusBadge
                        status="ACTIVE"
                        label={formatINR(c.totalRevenue)}
                        size="sm"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Monthly Day Histogram Summary */}
            <div className="card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-title-sm font-semibold text-primary m-0">
                  Daily Booking Cadence (Current Month)
                </h2>
                <span className="text-xs text-muted">
                  <strong className="text-brand">
                    {weeklyReport ? weeklyReport.totalTrips : "—"}
                  </strong>{" "}
                  7d bookings · Avg{" "}
                  {monthlyReport
                    ? (
                        monthlyReport.totalTrips /
                        Math.max(1, monthlyReport.dailyTrips.length)
                      ).toFixed(1)
                    : 0}{" "}
                  / day
                </span>
              </div>
              {!monthlyReport ? (
                <div className="text-xs text-muted py-3">Loading monthly cadence...</div>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                  {monthlyReport.dailyTrips
                    .filter((d) => d.count > 0)
                    .slice(-14)
                    .reverse()
                    .map((day) => (
                      <div
                        key={day.date}
                        className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between text-xs"
                      >
                        <span className="text-mono text-primary font-medium">
                          {day.date}
                        </span>
                        <span className="text-secondary">
                          <strong className="text-brand">{day.count}</strong> booking
                          {day.count === 1 ? "" : "s"}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          <FilterBar
            tabs={[
              { id: "ALL", label: "All Cohorts" },
              { id: "DAILY", label: "Daily" },
              { id: "WEEKLY", label: "Weekly" },
              { id: "MONTHLY", label: "Monthly" },
              { id: "DORMANT", label: "Dormant" },
            ]}
            activeTab={cadenceFilter}
            onTabChange={setCadenceFilter}
          />

          <DataTable
            columns={cohortColumns}
            data={filteredCohorts}
            keyExtractor={(r) => `${r.entityType}-${r.id}`}
            loading={freqLoading}
            emptyTitle="No cohort records"
            emptySubtitle="No vendor or corporate accounts match this cadence filter."
          />
        </div>
      )}
    </main>
  );
}
