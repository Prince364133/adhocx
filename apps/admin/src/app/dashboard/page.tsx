"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  Button,
  DateRangeFilterCard,
  FeedbackBanner,
} from "../../components/common";
import { BusinessOverviewSection } from "../../components/dashboard/BusinessOverviewSection";
import { MarketplaceHealthAndSupplySection } from "../../components/dashboard/MarketplaceHealthAndSupplySection";
import { BookingPerformanceAndGrowthSection } from "../../components/dashboard/BookingPerformanceAndGrowthSection";
import { BusinessAlertsPanel } from "../../components/dashboard/BusinessAlertsPanel";
import { adminApi } from "../../lib/api/client";
import type {
  AnalyticsTrendsData,
  BusinessDashboardData,
} from "../../lib/api/types";

type DashboardRange = "7D" | "30D" | "THIS_MONTH" | "CUSTOM";

const DASHBOARD_RANGE_OPTIONS: { value: DashboardRange; label: string }[] = [
  { value: "7D", label: "Last 7 Days" },
  { value: "30D", label: "Last 30 Days" },
  { value: "THIS_MONTH", label: "This Month (MTD)" },
  { value: "CUSTOM", label: "Custom Range" },
];

export default function DashboardPage() {
  const [range, setRange] = useState<DashboardRange>("30D");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [data, setData] = useState<BusinessDashboardData | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsTrendsData | null>(null);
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
        const rangeParams = {
          range: selectedRange,
          startDate: selectedRange === "CUSTOM" ? start : undefined,
          endDate: selectedRange === "CUSTOM" ? end : undefined,
        };
        const [dashRes, trendsRes] = await Promise.all([
          adminApi.getBusinessDashboard(rangeParams),
          adminApi.getAnalyticsTrends(rangeParams).catch(() => null),
        ]);
        if (!mountedRef.current || reqSeq !== requestSeqRef.current) return;
        setData(dashRes);
        if (trendsRes) setAnalytics(trendsRes);
        setLastUpdated(new Date(dashRes.generatedAt || Date.now()));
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

  const overviewToolbar = (
    <div className="dash-toolbar">
      <DateRangeFilterCard
        options={DASHBOARD_RANGE_OPTIONS}
        value={range}
        customValue="CUSTOM"
        startDate={
          range === "CUSTOM" && customStart ? customStart : data?.startDate
        }
        endDate={range === "CUSTOM" && customEnd ? customEnd : data?.endDate}
        onSelectPreset={(nextRange) => setRange(nextRange)}
        onApplyCustomRange={(startIso, endIso) => {
          setCustomStart(startIso);
          setCustomEnd(endIso);
          setRange("CUSTOM");
        }}
        ariaLabel="Select dashboard reporting period"
      />

      {lastUpdated && (
        <span className="dash-updated-text">
          Updated{" "}
          {new Intl.DateTimeFormat("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(lastUpdated)}
        </span>
      )}

      <Button
        variant="primary"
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
  );

  return (
    <main className="admin-page dashboard-page">

      {errorMessage && (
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
      )}

      {/* 1. Business Overview */}
      <BusinessOverviewSection
        data={data}
        analytics={analytics}
        isLoading={isLoading}
        toolbarSlot={overviewToolbar}
      />

      {/* 2. Marketplace Health + 3. Business Alerts + 4. Demand & Supply */}
      <MarketplaceHealthAndSupplySection
        data={data}
        alertsSlot={
          data ? <BusinessAlertsPanel alerts={data.businessAlerts} /> : null
        }
      />

      {/* 5-8. Booking Performance, Financial Performance, Requirement Management & Business Growth */}
      <BookingPerformanceAndGrowthSection data={data} analytics={analytics} />

      {/* Footer */}
      <footer className="dash-footer">
        <div>
          Pending Payout Obligations aggregate driver, fleet, and corporate payouts.
          <br />
          Margin reconciles completed-trip fare spread less driver earnings.
        </div>
        <div>
          {lastUpdated
            ? `Last refreshed: ${new Intl.DateTimeFormat("en-IN", {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(lastUpdated)} IST`
            : "Data refreshes automatically every minute."}
        </div>
      </footer>
    </main>
  );
}
