"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Route,
  Clock,
  IndianRupee,
  CheckCircle2,
  Navigation,
  Calendar,
  Building2,
  Users,
  Wallet,
} from "lucide-react";
import { KpiStrip, KpiStripItem, Drawer, Button, StatusBadge } from "../common";
import { adminApi } from "../../lib/api/client";
import {
  DriverAvailabilityLogItem,
  DriverDetail,
  DriverUnifiedTripItem,
} from "../../lib/api/types";

export type TimeframePreset = "LIFETIME" | "7D" | "30D" | "CUSTOM";
export type ActiveKpiModal =
  | "TRIPS"
  | "DISTANCE"
  | "ACTIVE_HOURS"
  | "EARNINGS"
  | "COMPLETED_TRIPS"
  | null;

interface DriverKpiSectionProps {
  driver: DriverDetail;
  dateRange: { startDate?: string; endDate?: string };
  preset: TimeframePreset;
  loading?: boolean;
  onTimeframeChange: (
    preset: TimeframePreset,
    range: { startDate?: string; endDate?: string },
  ) => void;
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatCurrency(amt: number): string {
  return "₹" + Math.round(amt).toLocaleString("en-IN");
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDurationSec(sec: number): string {
  if (!sec || sec <= 0) return "0m";
  const hrs = Math.floor(sec / 3600);
  const mins = Math.round((sec % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export const DriverKpiSection: React.FC<DriverKpiSectionProps> = ({
  driver,
  dateRange,
  preset,
  loading = false,
  onTimeframeChange,
}) => {
  const [customStart, setCustomStart] = useState(dateRange.startDate || "");
  const [customEnd, setCustomEnd] = useState(dateRange.endDate || "");
  const [activeKpi, setActiveKpi] = useState<ActiveKpiModal>(null);

  const [drawerLoading, setDrawerLoading] = useState(false);
  const [unifiedTrips, setUnifiedTrips] = useState<DriverUnifiedTripItem[]>([]);
  const [availabilityLogs, setAvailabilityLogs] = useState<{
    totalActiveHours: number;
    dailyAvgActiveHours: number;
    activeDaysCount: number;
    logs: DriverAvailabilityLogItem[];
  } | null>(null);
  const [financeHistory, setFinanceHistory] = useState<any>(null);

  useEffect(() => {
    setCustomStart(dateRange.startDate || "");
    setCustomEnd(dateRange.endDate || "");
  }, [dateRange.startDate, dateRange.endDate]);

  const kpi = driver.kpiSummary;
  const totalTrips = kpi?.totalTrips ?? driver.totalTrips ?? 0;
  const completedTrips = kpi?.completedTrips ?? 0;
  const totalDistanceKm = kpi?.totalDistanceKm ?? 0;
  const totalActiveHours = kpi?.totalActiveHours ?? 0;
  const totalEarnings = kpi?.totalEarnings ?? 0;

  const dailyAvgTrips = kpi?.dailyAvgTrips ?? 0;
  const dailyAvgDistanceKm = kpi?.dailyAvgDistanceKm ?? 0;
  const dailyAvgActiveHours = kpi?.dailyAvgActiveHours ?? 0;
  const dailyAvgEarnings = kpi?.dailyAvgEarnings ?? 0;

  const completionPct =
    totalTrips > 0 ? Math.round((completedTrips / totalTrips) * 100) : 0;

  const handlePresetClick = (nextPreset: TimeframePreset) => {
    if (nextPreset === "LIFETIME") {
      onTimeframeChange("LIFETIME", {});
      return;
    }
    if (nextPreset === "7D") {
      const end = new Date();
      const start = new Date();
      start.setDate(end.getDate() - 6);
      onTimeframeChange("7D", { startDate: toYmd(start), endDate: toYmd(end) });
      return;
    }
    if (nextPreset === "30D") {
      const end = new Date();
      const start = new Date();
      start.setDate(end.getDate() - 29);
      onTimeframeChange("30D", { startDate: toYmd(start), endDate: toYmd(end) });
      return;
    }
    onTimeframeChange("CUSTOM", {
      startDate: customStart || undefined,
      endDate: customEnd || undefined,
    });
  };

  const openKpiDrawer = useCallback(
    async (kind: ActiveKpiModal) => {
      setActiveKpi(kind);
      if (!kind) return;
      setDrawerLoading(true);
      try {
        if (
          kind === "TRIPS" ||
          kind === "DISTANCE" ||
          kind === "COMPLETED_TRIPS"
        ) {
          const res = await adminApi.getDriverUnifiedTrips(driver.id, {
            ...dateRange,
            status: kind === "COMPLETED_TRIPS" ? "COMPLETED" : undefined,
            limit: 50,
          });
          setUnifiedTrips(res.items || []);
        } else if (kind === "ACTIVE_HOURS") {
          const res = await adminApi.getDriverAvailabilityLogs(
            driver.id,
            dateRange,
          );
          setAvailabilityLogs(res);
        } else if (kind === "EARNINGS") {
          const res = await adminApi.getDriverFinancialHistory(driver.id);
          setFinanceHistory(res);
        }
      } catch {
        // Keep drawer open with fallback state
      } finally {
        setDrawerLoading(false);
      }
    },
    [driver.id, dateRange],
  );

  const kpiItems: KpiStripItem[] = [
    {
      id: "total-trips",
      label: "Total Trips",
      value: totalTrips.toLocaleString("en-IN"),
      subtext: `Avg ${dailyAvgTrips}/day • ${kpi?.onDemandTrips ?? 0} OD / ${kpi?.corporateRoutes ?? 0} Corp`,
      icon: <Navigation size={15} color="var(--text-brand)" />,
      tone: "primary",
      active: activeKpi === "TRIPS",
      onClick: () => openKpiDrawer("TRIPS"),
    },
    {
      id: "distance",
      label: "Distance",
      value: `${totalDistanceKm.toLocaleString("en-IN")} km`,
      subtext: `Avg ${dailyAvgDistanceKm} km/day`,
      icon: <Route size={15} color="var(--brand-violet-text)" />,
      tone: "violet",
      active: activeKpi === "DISTANCE",
      onClick: () => openKpiDrawer("DISTANCE"),
    },
    {
      id: "active-hours",
      label: "Active Hours",
      value: `${totalActiveHours.toFixed(1)} hrs`,
      subtext: `Avg ${dailyAvgActiveHours.toFixed(1)} hrs/day`,
      icon: <Clock size={15} color="var(--color-info)" />,
      tone: "info",
      active: activeKpi === "ACTIVE_HOURS",
      onClick: () => openKpiDrawer("ACTIVE_HOURS"),
    },
    {
      id: "earnings",
      label: "Earnings",
      value: formatCurrency(totalEarnings),
      subtext: `Avg ${formatCurrency(dailyAvgEarnings)}/day`,
      icon: <IndianRupee size={15} color="var(--color-warning)" />,
      tone: "warning",
      active: activeKpi === "EARNINGS",
      onClick: () => openKpiDrawer("EARNINGS"),
    },
    {
      id: "completed-trips",
      label: "Completed Trips",
      value: completedTrips.toLocaleString("en-IN"),
      subtext: `${completionPct}% completion rate`,
      icon: <CheckCircle2 size={15} color="var(--color-success)" />,
      tone: "success",
      active: activeKpi === "COMPLETED_TRIPS",
      onClick: () => openKpiDrawer("COMPLETED_TRIPS"),
    },
  ];

  const drawerTitles: Record<Exclude<ActiveKpiModal, null>, string> = {
    TRIPS: "Total Trips & Clients Served",
    DISTANCE: "Distance & Route Mileage Log",
    ACTIVE_HOURS: "Active Hours & Availability Timeline",
    EARNINGS: "Driver Earnings, Wallet & Payouts",
    COMPLETED_TRIPS: "Completed Trips Breakdown",
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Compact Timeframe Selector */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.75rem",
          background: "var(--bg-surface, #ffffff)",
          border: "1px solid var(--border, #e2e8f0)",
          borderRadius: "10px",
          padding: "0.65rem 1rem",
          boxShadow: "var(--shadow-xs)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            fontSize: "0.8125rem",
            fontWeight: 600,
            color: "var(--text-muted, #64748b)",
          }}
        >
          <Calendar size={15} color="#2563eb" />
          <span>Performance Period:</span>
          <span className="text-primary font-bold">
            {preset === "LIFETIME"
              ? "Lifetime"
              : dateRange.startDate || dateRange.endDate
                ? `${dateRange.startDate || "..."} to ${dateRange.endDate || "..."}`
                : "Custom"}
          </span>
          {loading && (
            <span
              style={{
                color: "#2563eb",
                marginLeft: "0.25rem",
                fontWeight: 500,
                fontSize: "0.75rem",
              }}
            >
              Updating...
            </span>
          )}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.45rem",
            flexWrap: "wrap",
          }}
        >
          {(
            [
              { id: "LIFETIME", label: "Lifetime" },
              { id: "7D", label: "Last 7 Days" },
              { id: "30D", label: "Last 30 Days" },
              { id: "CUSTOM", label: "Custom Range" },
            ] as const
          ).map((tab) => {
            const isActive = preset === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handlePresetClick(tab.id)}
                style={{
                  padding: "0.35rem 0.85rem",
                  borderRadius: "8px",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  lineHeight: 1.3,
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                  background: isActive ? "#eff6ff" : "var(--bg-surface, #ffffff)",
                  color: isActive ? "#1d4ed8" : "var(--text-secondary, #475569)",
                  border: isActive
                    ? "1px solid #93c5fd"
                    : "1px solid var(--border, #e2e8f0)",
                  boxShadow: isActive
                    ? "0 1px 2px rgba(37, 99, 235, 0.08)"
                    : "none",
                }}
              >
                {tab.label}
              </button>
            );
          })}

          {preset === "CUSTOM" && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.45rem",
                marginLeft: "0.25rem",
                flexWrap: "wrap",
              }}
            >
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="form-input text-xs"
                style={{ padding: "0.3rem 0.55rem", borderRadius: "8px" }}
                aria-label="Start date"
              />
              <span className="text-xs text-muted">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="form-input text-xs"
                style={{ padding: "0.3rem 0.55rem", borderRadius: "8px" }}
                aria-label="End date"
              />
              <Button
                size="sm"
                variant="primary"
                disabled={!customStart && !customEnd}
                onClick={() =>
                  onTimeframeChange("CUSTOM", {
                    startDate: customStart || undefined,
                    endDate: customEnd || undefined,
                  })
                }
              >
                Apply
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Compact Clickable 5-Card KPI Strip */}
      <KpiStrip items={kpiItems} columns={5} />

      {/* Contextual KPI Detail Drawer */}
      <Drawer
        isOpen={Boolean(activeKpi)}
        onClose={() => setActiveKpi(null)}
        title={activeKpi ? drawerTitles[activeKpi] : ""}
        subtitle={`${driver.fullName} • Click any metric card to inspect details`}
        width="560px"
      >
        {drawerLoading ? (
          <div className="p-8 text-center text-sm text-muted">
            Loading detailed records...
          </div>
        ) : activeKpi === "TRIPS" || activeKpi === "COMPLETED_TRIPS" ? (
          <div className="flex flex-col gap-5">
            {/* Clients & Customers Served */}
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-primary mb-2">
                <Building2 size={15} color="var(--text-brand)" />
                <span>
                  Customers & Clients Served (
                  {driver.clientsSummary?.length ?? 0})
                </span>
              </div>
              {!driver.clientsSummary?.length ? (
                <div className="p-4 rounded-lg border text-xs text-muted">
                  No corporate or vendor clients recorded in this period.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {driver.clientsSummary.map((c) => (
                    <div
                      key={c.clientKey}
                      className="p-3 rounded-lg border bg-surface flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-primary truncate">
                          {c.name}
                        </span>
                        <span className="text-xs px-1.5 py-0.5 rounded bg-surface-elevated border text-muted">
                          {c.type}
                        </span>
                      </div>
                      <div className="text-xs text-secondary flex items-center justify-between">
                        <span>
                          {c.tripsCount} trips ({c.completedCount} completed)
                        </span>
                        <span className="font-bold text-primary">
                          {formatCurrency(c.totalEarnings)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Unified Trips with Customer & Passenger Details */}
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-primary mb-2">
                <Users size={15} color="var(--text-brand)" />
                <span>Trip & Passenger History ({unifiedTrips.length})</span>
              </div>
              {unifiedTrips.length === 0 ? (
                <div className="p-6 text-center rounded-lg border text-sm text-muted">
                  No trips recorded for this period.
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {unifiedTrips.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-lg border bg-surface flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-brand">
                            {t.tripCode}
                          </span>
                          <span className="text-xs text-muted">
                            {t.sourceType === "CORPORATE"
                              ? "Corporate"
                              : "On-Demand"}
                          </span>
                        </div>
                        <StatusBadge status={t.status} size="sm" />
                      </div>
                      <div className="text-xs font-semibold text-primary">
                        Client: {t.customer.name}
                        {t.customer.officeName
                          ? ` • ${t.customer.officeName}`
                          : ""}
                      </div>
                      <div className="text-xs text-secondary">
                        {t.pickupAddress} → {t.dropAddress}
                      </div>
                      {t.customer.passengers.length > 0 && (
                        <div className="text-xs text-muted">
                          Passengers:{" "}
                          {t.customer.passengers
                            .map((p) =>
                              p.phone ? `${p.name} (${p.phone})` : p.name,
                            )
                            .join(", ")}
                        </div>
                      )}
                      <div className="flex items-center justify-between text-xs text-muted border-t pt-1.5 mt-0.5">
                        <span>{formatDateTime(t.tripDate)}</span>
                        <span className="font-semibold text-primary">
                          {t.distanceKm} km • {t.durationMinutes} min •{" "}
                          {formatCurrency(t.earnings)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : activeKpi === "DISTANCE" ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Total Distance</div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {totalDistanceKm.toLocaleString("en-IN")} km
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Daily Avg Distance</div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {dailyAvgDistanceKm} km / day
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {unifiedTrips.map((t) => (
                <div
                  key={t.id}
                  className="p-3 rounded-lg border bg-surface flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-primary truncate">
                      {t.tripCode} • {t.customer.name}
                    </div>
                    <div className="text-muted truncate">
                      {t.pickupAddress} → {t.dropAddress}
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-primary">
                      {t.distanceKm} km
                    </div>
                    <div className="text-muted">{t.durationMinutes} min</div>
                  </div>
                </div>
              ))}
              {unifiedTrips.length === 0 && (
                <div className="p-6 text-center rounded-lg border text-sm text-muted">
                  No distance records available.
                </div>
              )}
            </div>
          </div>
        ) : activeKpi === "ACTIVE_HOURS" ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Total Active</div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {(availabilityLogs?.totalActiveHours ?? totalActiveHours).toFixed(1)}{" "}
                  hrs
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Daily Avg</div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {(
                    availabilityLogs?.dailyAvgActiveHours ?? dailyAvgActiveHours
                  ).toFixed(1)}{" "}
                  hrs
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Active Days</div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {availabilityLogs?.activeDaysCount ?? kpi?.activeDaysCount ?? 0}
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {(availabilityLogs?.logs || []).map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-lg border bg-surface flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-primary">
                      {log.previousStatus || "—"} → {log.newStatus}
                    </div>
                    <div className="text-muted mt-0.5">
                      {formatDateTime(log.startedAt)}
                      {log.endedAt ? ` — ${formatDateTime(log.endedAt)}` : " (Active)"}
                    </div>
                  </div>
                  <div className="font-bold text-primary">
                    {formatDurationSec(log.durationSec)}
                  </div>
                </div>
              ))}
              {(!availabilityLogs?.logs || availabilityLogs.logs.length === 0) && (
                <div className="p-6 text-center rounded-lg border text-sm text-muted">
                  No availability transition logs recorded in this period.
                </div>
              )}
            </div>
          </div>
        ) : activeKpi === "EARNINGS" ? (() => {
          const settledFromSettlements = (financeHistory?.settlements || [])
            .filter((s: any) => s.status === "SETTLED")
            .reduce((sum: number, s: any) => sum + Number(s.amount || 0), 0);
          const pendingFromSettlements = (financeHistory?.settlements || [])
            .filter((s: any) => s.status === "PENDING" || s.status === "PROCESSING")
            .reduce((sum: number, s: any) => sum + Number(s.amount || 0), 0);
          const paidFromCorpPayouts = (financeHistory?.corporatePayouts || [])
            .filter((p: any) => p.status === "PAID")
            .reduce((sum: number, p: any) => sum + Number(p.netAmount || p.grossAmount || 0), 0);
          const pendingFromCorpEarnings = (financeHistory?.corporateEarnings || [])
            .filter((e: any) => !e.voidedAt && e.payoutStatus !== "PAID")
            .reduce((sum: number, e: any) => sum + Number(e.totalEarned || 0), 0);
          const totalPaid = settledFromSettlements + paidFromCorpPayouts;
          const totalPending = pendingFromSettlements + pendingFromCorpEarnings;

          return (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Total Earnings</div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {formatCurrency(totalEarnings)}
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Daily Avg</div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {formatCurrency(dailyAvgEarnings)}
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted flex items-center gap-1">
                  <Wallet size={12} /> Wallet Balance
                </div>
                <div className="text-lg font-extrabold text-primary mt-1">
                  {formatCurrency(
                    financeHistory?.driver?.walletBalance ??
                      driver.walletBalance ??
                      0,
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg border bg-success-subtle">
                <div className="text-xs text-muted">Paid / Settled</div>
                <div className="text-base font-extrabold text-success mt-1">
                  {formatCurrency(totalPaid)}
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface-elevated">
                <div className="text-xs text-muted">Pending Payout</div>
                <div className="text-base font-extrabold text-warning mt-1">
                  {formatCurrency(totalPending)}
                </div>
              </div>
            </div>

            {(financeHistory?.corporatePayouts?.length > 0 ||
              financeHistory?.settlements?.length > 0) && (
              <div>
                <h4 className="text-xs font-bold uppercase text-muted mb-2">
                  Payouts & Settlements
                </h4>
                <div className="flex flex-col gap-2">
                  {(financeHistory.corporatePayouts || []).slice(0, 10).map((p: any) => (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-lg border bg-surface flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-primary">
                          Corporate Payout ({p.kind})
                        </div>
                        <div className="text-muted">
                          {formatDateTime(p.paidAt || p.createdAt)} • {p.status}
                        </div>
                      </div>
                      <div className="font-bold text-primary">
                        {formatCurrency(p.netAmount)}
                      </div>
                    </div>
                  ))}
                  {(financeHistory.settlements || []).slice(0, 10).map((s: any) => (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-lg border bg-surface flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-primary">
                          Settlement {s.transactionRef !== "—" ? `(${s.transactionRef})` : ""}
                        </div>
                        <div className="text-muted">
                          {formatDateTime(s.processedAt || s.requestedAt)} • {s.status}
                        </div>
                      </div>
                      <div className="font-bold text-primary">
                        {formatCurrency(s.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {financeHistory?.corporateEarnings?.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase text-muted mb-2">
                  Corporate Route Earnings (
                  {financeHistory.corporateEarnings.length})
                </h4>
                <div className="flex flex-col gap-2">
                  {financeHistory.corporateEarnings.slice(0, 15).map((e: any) => (
                    <div
                      key={e.id}
                      className="p-2.5 rounded-lg border bg-surface flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-primary">
                          {e.tenantName}
                        </div>
                        <div className="text-muted">
                          {formatDateTime(e.shiftDate || e.createdAt)} •{" "}
                          {e.payoutStatus}
                        </div>
                      </div>
                      <div className="font-bold text-primary">
                        {formatCurrency(e.totalEarned)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {financeHistory?.trips?.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase text-muted mb-2">
                  On-Demand Trip Earnings ({financeHistory.trips.length})
                </h4>
                <div className="flex flex-col gap-2">
                  {financeHistory.trips.slice(0, 15).map((t: any) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-lg border bg-surface flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-bold text-primary">
                          {t.orderId}
                        </div>
                        <div className="text-muted truncate">
                          {t.pickupAddress} → {t.dropAddress}
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <div className="font-bold text-primary">
                          {formatCurrency(t.totalEarnings)}
                        </div>
                        <div className="text-muted">{t.paymentStatus}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!financeHistory?.trips?.length &&
              !financeHistory?.corporateEarnings?.length && (
                <div className="p-6 text-center rounded-lg border text-sm text-muted">
                  No completed trip or corporate earnings recorded yet.
                </div>
              )}
          </div>
          );
        })() : null}
      </Drawer>
    </div>
  );
};
