"use client";

import React from "react";
import { Calendar, TrendingUp, Wallet, CreditCard } from "lucide-react";
import type {
  AnalyticsTrendsData,
  BusinessDashboardData,
} from "../../lib/api/types";
import { Card } from "../common/Card";

function formatINR(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

interface BusinessOverviewSectionProps {
  data: BusinessDashboardData | null;
  analytics: AnalyticsTrendsData | null;
  isLoading: boolean;
  toolbarSlot?: React.ReactNode;
}

export const BusinessOverviewSection: React.FC<BusinessOverviewSectionProps> = ({
  data,
  analytics,
  isLoading,
  toolbarSlot,
}) => {
  const o = data?.overview;
  const totals = analytics?.totals;
  const perf = data?.bookingPerformance;

  const totalBookings = totals?.totalBookings ?? perf?.totalBookings;
  const completedPct =
    totals && totals.totalBookings > 0
      ? Math.round((totals.completedBookings / totals.totalBookings) * 100)
      : perf?.completionRatePct;

  const val = (n?: number | null) =>
    isLoading && !o ? "…" : n == null ? "—" : n.toLocaleString("en-IN");

  return (
    <section className="dash-section" aria-label="Business Dashboard">
      <div className="dash-section-header">
        <h1 className="dash-section-heading">Business Dashboard</h1>
        {toolbarSlot}
      </div>

      {/* Row 1: 4 Standalone KPI Cards */}
      <div className="dash-kpi-4col">
        <Card className="dash-kpi-card" padding="lg">
          <div className="dash-kpi-label">
            <Calendar size={14} />
            <span>Total Bookings</span>
          </div>
          <div className="dash-kpi-value">{val(totalBookings)}</div>
          <div className="dash-kpi-sub">
            {completedPct != null ? `${completedPct}% completed` : "Selected period"}
          </div>
        </Card>

        <Card className="dash-kpi-card" padding="lg">
          <div className="dash-kpi-label">
            <CreditCard size={14} />
            <span>Gross Revenue</span>
          </div>
          <div className="dash-kpi-value">
            {isLoading && !totals ? "…" : formatINR(totals?.totalRevenue)}
          </div>
          <div className="dash-kpi-sub">Captured from customer orders.</div>
        </Card>

        <Card className="dash-kpi-card" padding="lg">
          <div className="dash-kpi-label">
            <Wallet size={14} />
            <span>Driver Payouts</span>
          </div>
          <div className="dash-kpi-value">
            {isLoading && !totals ? "…" : formatINR(totals?.totalDriverPayouts)}
          </div>
          <div className="dash-kpi-sub">Driver earnings in selected period.</div>
        </Card>

        <Card className="dash-kpi-card" padding="lg">
          <div className="dash-kpi-label">
            <TrendingUp size={14} />
            <span>Net Platform Margin</span>
          </div>
          <div className="dash-kpi-value">
            {isLoading && !totals ? "…" : formatINR(totals?.totalPlatformMargin)}
          </div>
          <div className="dash-kpi-sub is-positive">
            {totals?.marginPercentage != null
              ? `${totals.marginPercentage}% margin`
              : "Reconciled spread"}
          </div>
        </Card>
      </div>

      {/* Row 2: 4-Cell Joined Strip */}
      <div className="dash-joined-strip cols-4">
        <div className="dash-joined-cell">
          <span className="dash-kpi-label">Today&apos;s Cab Bookings</span>
          <div className="dash-joined-val">{val(o?.dailyCabBookings)}</div>
          <span className="dash-kpi-sub">Today in IST.</span>
        </div>

        <div className="dash-joined-cell">
          <span className="dash-kpi-label">Pending Payout Obligations</span>
          <div className="dash-joined-val">
            {isLoading && !o ? "…" : formatINR(o?.pendingDriverFleetPayoutsInr)}
          </div>
          <span className="dash-kpi-sub">
            Driver, fleet and corporate payouts queued.
          </span>
        </div>

        <div className="dash-joined-cell">
          <span className="dash-kpi-label">Completed-Trip Margin</span>
          <div className="dash-joined-val">
            {isLoading && !o ? "…" : formatINR(o?.completedTripMarginInr)}
          </div>
          <span className="dash-kpi-sub">
            Reconciled fare spread less driver earnings.
          </span>
        </div>

        <div className="dash-joined-cell">
          <span className="dash-kpi-label">Active Requirements</span>
          <div className="dash-joined-val">{val(o?.activeRequirements)}</div>
          <span className="dash-kpi-sub">
            Open, dispatching and in-flight demand.
          </span>
        </div>
      </div>
    </section>
  );
};
