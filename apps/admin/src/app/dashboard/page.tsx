"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { Button, FeedbackBanner } from "../../components/common";
import { BusinessOverviewSection } from "../../components/dashboard/BusinessOverviewSection";
import { DateRangePickerPopover } from "../../components/dashboard/DateRangePickerPopover";
import { MarketplaceHealthAndSupplySection } from "../../components/dashboard/MarketplaceHealthAndSupplySection";
import { BookingPerformanceAndGrowthSection } from "../../components/dashboard/BookingPerformanceAndGrowthSection";
import { BusinessAlertsPanel } from "../../components/dashboard/BusinessAlertsPanel";
import { adminApi } from "../../lib/api/client";
import type {
  AnalyticsTrendsData,
  BusinessDashboardData,
} from "../../lib/api/types";

type DashboardRange = "7D" | "30D" | "THIS_MONTH" | "CUSTOM";

function formatShortDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export default function DashboardPage() {
  const [range, setRange] = useState<DashboardRange>("30D");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isRangeMenuOpen, setIsRangeMenuOpen] = useState(false);
  const [data, setData] = useState<BusinessDashboardData | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsTrendsData | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const mountedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const rangeMenuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!isRangeMenuOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (
        rangeMenuRef.current &&
        !rangeMenuRef.current.contains(ev.target as Node)
      ) {
        setIsRangeMenuOpen(false);
      }
    };
    const handleEscape = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setIsRangeMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isRangeMenuOpen]);

  const rangeOptions: { value: DashboardRange; label: string }[] = [
    { value: "7D", label: "Last 7 Days" },
    { value: "30D", label: "Last 30 Days" },
    { value: "THIS_MONTH", label: "This Month (MTD)" },
    { value: "CUSTOM", label: "Custom Range" },
  ];

  const activeRangeLabel =
    range === "CUSTOM" && customStart && customEnd
      ? `${formatShortDate(customStart)} – ${formatShortDate(customEnd)}`
      : rangeOptions.find((o) => o.value === range)?.label || "Last 30 Days";

  const handleRangeSelectChange = (nextRange: DashboardRange) => {
    setIsRangeMenuOpen(false);
    if (nextRange === "CUSTOM") {
      setIsDatePickerOpen(true);
    } else {
      setRange(nextRange);
      setIsDatePickerOpen(false);
    }
  };

  const handleApplyCustomRange = (startIso: string, endIso: string) => {
    setCustomStart(startIso);
    setCustomEnd(endIso);
    setRange("CUSTOM");
  };

  const overviewToolbar = (
    <div className="dash-toolbar">
      <div ref={rangeMenuRef} className="dash-period-menu-wrap">
        <button
          type="button"
          className="dash-range-select"
          onClick={() => setIsRangeMenuOpen((o) => !o)}
          aria-expanded={isRangeMenuOpen}
          aria-haspopup="listbox"
          aria-label="Select dashboard reporting period"
        >
          <span>{activeRangeLabel}</span>
          <ChevronDown size={14} />
        </button>

        {isRangeMenuOpen && (
          <div className="dash-period-menu" role="listbox">
            {rangeOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={range === opt.value}
                className={`dash-period-option${
                  range === opt.value ? " is-active" : ""
                }`}
                onClick={() => handleRangeSelectChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <DateRangePickerPopover
          hideTrigger
          startDate={
            range === "CUSTOM" && customStart ? customStart : data?.startDate
          }
          endDate={range === "CUSTOM" && customEnd ? customEnd : data?.endDate}
          isOpen={isDatePickerOpen}
          onOpenChange={setIsDatePickerOpen}
          onApply={handleApplyCustomRange}
        />
      </div>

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
