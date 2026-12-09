"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Building2, Calendar, RefreshCw } from "lucide-react";
import {
  Button,
  FeedbackBanner,
  PageHeader,
} from "../../components/common";
import { BusinessOverviewSection } from "../../components/dashboard/BusinessOverviewSection";
import { MarketplaceHealthAndSupplySection } from "../../components/dashboard/MarketplaceHealthAndSupplySection";
import { BookingPerformanceAndGrowthSection } from "../../components/dashboard/BookingPerformanceAndGrowthSection";
import { BusinessAlertsPanel } from "../../components/dashboard/BusinessAlertsPanel";
import { AnalyticsTrendsSection } from "../../components/dashboard/AnalyticsTrendsSection";
import { adminApi } from "../../lib/api/client";
import type { BusinessDashboardData } from "../../lib/api/types";

type DashboardRange = "7D" | "30D" | "THIS_MONTH" | "CUSTOM";

export default function DashboardPage() {
  const [range, setRange] = useState<DashboardRange>("30D");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [data, setData] = useState<BusinessDashboardData | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const mountedRef = useRef(false);
  const requestSeqRef = useRef(0);

  const loadBusinessDashboard = useCallback(
    async (selectedRange: DashboardRange, start?: string, end?: string) => {
      if (selectedRange === "CUSTOM" && (!start || !end)) {
        return;
      }
      const reqSeq = ++requestSeqRef.current;
      if (mountedRef.current) setIsRefreshing(true);
      setErrorMessage(null);

      try {
        const res = await adminApi.getBusinessDashboard({
          range: selectedRange,
          startDate: selectedRange === "CUSTOM" ? start : undefined,
          endDate: selectedRange === "CUSTOM" ? end : undefined,
        });
        if (!mountedRef.current || reqSeq !== requestSeqRef.current) return;
        setData(res);
        setLastUpdated(new Date(res.generatedAt || Date.now()));
      } catch (err: any) {
        if (!mountedRef.current || reqSeq !== requestSeqRef.current) return;
        setErrorMessage(
          err?.message ||
            "Unable to load live Business Dashboard telemetry. Please retry.",
        );
      } finally {
        if (mountedRef.current && reqSeq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    mountedRef.current = true;
    let intervalId: number | null = null;

    const triggerLoad = () => {
      void loadBusinessDashboard(range, customStart, customEnd);
    };

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      if (!mountedRef.current || document.hidden) return;
      intervalId = window.setInterval(() => {
        if (!document.hidden) triggerLoad();
      }, 60_000);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) stopPolling();
      else {
        triggerLoad();
        startPolling();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (!document.hidden) {
      triggerLoad();
      startPolling();
    }

    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [range, customStart, customEnd, loadBusinessDashboard]);

  return (
    <main className="admin-page dashboard-page">
      <PageHeader
        title="Business Dashboard"
        subtitle="Real-time marketplace health, demand & supply coverage, booking performance, contributor growth, and operational alerts."
        liveStatus={
          data
            ? `IST (${data.startDate} to ${data.endDate})`
            : "Asia/Kolkata Telemetry"
        }
        actions={
          <div className="dashboard-header-actions flex-wrap">
            <select
              value={range}
              onChange={(e) => setRange(e.target.value as DashboardRange)}
              aria-label="Select dashboard reporting period"
              className="form-select text-xs"
              style={{ width: "auto", minWidth: "150px", height: "32px" }}
            >
              <option value="7D">Last 7 Days</option>
              <option value="30D">Last 30 Days</option>
              <option value="THIS_MONTH">This Month (MTD)</option>
              <option value="CUSTOM">Custom Range</option>
            </select>

            {range === "CUSTOM" && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <Calendar size={14} className="text-muted" />
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="form-input text-xs"
                  style={{ width: "auto", padding: "0.25rem 0.45rem" }}
                  aria-label="Dashboard custom start date"
                />
                <span className="text-xs text-muted">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="form-input text-xs"
                  style={{ width: "auto", padding: "0.25rem 0.45rem" }}
                  aria-label="Dashboard custom end date"
                />
              </div>
            )}

            {lastUpdated && (
              <span className="dashboard-updated-label">
                Updated{" "}
                {new Intl.DateTimeFormat("en-IN", {
                  hour: "2-digit",
                  minute: "2-digit",
                }).format(lastUpdated)}
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void loadBusinessDashboard(range, customStart, customEnd)
              }
              disabled={isRefreshing}
              leftIcon={
                <RefreshCw
                  size={14}
                  className={isRefreshing ? "animate-spin" : ""}
                />
              }
            >
              {isRefreshing ? "Refreshing" : "Refresh"}
            </Button>
          </div>
        }
      />

      {errorMessage && (
        <div className="mb-3">
          <FeedbackBanner
            type="error"
            message={`${errorMessage} (No metrics are zero-substituted on failure.)`}
            onDismiss={() => setErrorMessage(null)}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void loadBusinessDashboard(range, customStart, customEnd)
                }
              >
                Retry
              </Button>
            }
          />
        </div>
      )}

      {/* Section 1: Business Overview (All 14 Approved KPIs) */}
      <BusinessOverviewSection data={data} isLoading={isLoading} />

      {/* Sections 2 & 3: Marketplace Health & Demand vs Supply */}
      <MarketplaceHealthAndSupplySection data={data} />

      {/* Sections 4 & 5: Booking Performance & Growth / Contributors */}
      <BookingPerformanceAndGrowthSection data={data} />

      {/* Section 6: Actionable Business Alerts */}
      {data && <BusinessAlertsPanel alerts={data.businessAlerts} />}

      {/* Deep Financial, Margin & Cohort Time-Series Charts */}
      <AnalyticsTrendsSection />

      {/* Module Shortcuts */}
      <section
        className="card flex items-center justify-between flex-wrap gap-3"
        style={{ padding: "1rem 1.25rem", marginTop: "0.5rem" }}
        aria-label="Finance & Business Insights shortcuts"
      >
        <div>
          <h3 className="m-0 text-title-sm font-semibold text-primary">
            Explore Detailed Ledgers &amp; Operational Records
          </h3>
          <p className="m-0 text-body-sm text-secondary" style={{ marginTop: "0.2rem" }}>
            Inspect reconciled ledgers in Finance, itemized driver/fleet payouts in Settlements, or sortable partner metrics in Business Insights.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link href="/settlements" className="btn btn-outline btn-sm">
            Payroll &amp; Settlements
          </Link>
          <Link href="/finance" className="btn btn-secondary btn-sm">
            Finance Ledgers
          </Link>
          <Link href="/business-insights" className="btn btn-primary btn-sm">
            Business Insights
          </Link>
        </div>
      </section>

      <footer className="dashboard-footer-note">
        <Building2 size={14} />
        Pending Payout Obligations aggregate Driver, Fleet, and Corporate payouts; margin reconciles completed trip spread less driver earnings.
        {lastUpdated
          ? ` Last refreshed ${new Intl.DateTimeFormat("en-IN", {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(lastUpdated)}.`
          : " Data refreshes automatically every minute."}
      </footer>
    </main>
  );
}
