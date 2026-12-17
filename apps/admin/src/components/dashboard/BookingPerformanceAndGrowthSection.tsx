"use client";

import React, { useState } from "react";
import { Calendar, CheckCircle2 } from "lucide-react";
import {
  BookingStatusDonutChart,
  BookingTrendsChart,
  PlatformMarginTrendChart,
  RevenueVsPayoutsChart,
  UserGrowthTrendsChart,
} from "./AnalyticsTrendsSection";
import type {
  AnalyticsTrendsData,
  BusinessDashboardData,
} from "../../lib/api/types";

function formatINR(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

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

interface BookingPerformanceAndGrowthSectionProps {
  data: BusinessDashboardData | null;
  analytics: AnalyticsTrendsData | null;
}

export const BookingPerformanceAndGrowthSection: React.FC<
  BookingPerformanceAndGrowthSectionProps
> = ({ data, analytics }) => {
  const [bookingGranularity, setBookingGranularity] = useState<
    "daily" | "weekly" | "monthly"
  >("daily");
  const [financialGranularity, setFinancialGranularity] = useState<
    "daily" | "weekly" | "monthly"
  >("daily");
  const [contributorTab, setContributorTab] = useState<
    "CORPORATE" | "FLEET" | "VENDOR" | "DRIVER"
  >("CORPORATE");
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  if (!data) return null;

  const perf = data.bookingPerformance;
  const growth = data.growthContribution;
  const funnel = growth.registrationToActivationFunnel;

  const currentBookingData = analytics
    ? bookingGranularity === "daily"
      ? analytics.bookingTrends.daily
      : bookingGranularity === "weekly"
        ? analytics.bookingTrends.weekly
        : analytics.bookingTrends.monthly
    : [];

  const currentFinancialData = analytics
    ? financialGranularity === "daily"
      ? analytics.financialTrends.daily
      : financialGranularity === "weekly"
        ? analytics.financialTrends.weekly
        : analytics.financialTrends.monthly
    : [];

  // Last 14 days dual-line series (Bookings vs Requirements Raised)
  const trendSlice = perf.trend.slice(-14);
  const maxTrendVal = Math.max(
    1,
    ...trendSlice.map((p) => Math.max(p.bookings, p.requirementsRaised)),
  );
  const svgW = 1040;
  const svgH = 195;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const stepX =
    trendSlice.length > 1 ? plotW / (trendSlice.length - 1) : plotW / 2;

  const bookingLinePoints = trendSlice
    .map((p, idx) => {
      const x =
        trendSlice.length > 1 ? padL + idx * stepX : padL + plotW / 2;
      const y = padT + plotH - (p.bookings / maxTrendVal) * plotH;
      return `${x},${y}`;
    })
    .join(" ");

  const reqLinePoints = trendSlice
    .map((p, idx) => {
      const x =
        trendSlice.length > 1 ? padL + idx * stepX : padL + plotW / 2;
      const y = padT + plotH - (p.requirementsRaised / maxTrendVal) * plotH;
      return `${x},${y}`;
    })
    .join(" ");

  const activePoint =
    hoveredTrendIdx !== null && trendSlice[hoveredTrendIdx]
      ? trendSlice[hoveredTrendIdx]
      : null;
  const activePointX =
    hoveredTrendIdx !== null && trendSlice.length > 0
      ? trendSlice.length > 1
        ? padL + hoveredTrendIdx * stepX
        : padL + plotW / 2
      : 0;
  const activeBookingY = activePoint
    ? padT + plotH - (activePoint.bookings / maxTrendVal) * plotH
    : 0;
  const activeReqY = activePoint
    ? padT + plotH - (activePoint.requirementsRaised / maxTrendVal) * plotH
    : 0;
  const activeLeftPct = (activePointX / svgW) * 100;
  const formatTrendDate = (iso?: string, fallback?: string) => {
    if (!iso) return fallback || "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return fallback || iso;
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  };

  // Requirement Management breakdown
  const activeReqs = analytics?.activeRequirementsByStatus || [];
  const allReqs = analytics?.allRequirementsByStatus || [];
  const totalAllReqs = Math.max(
    1,
    analytics?.totals.totalRequirements ??
      allReqs.reduce((s, r) => s + r.count, 0),
  );
  const countReqStatus = (statuses: string[]) =>
    activeReqs
      .filter((r) => statuses.includes(r.status.toUpperCase()))
      .reduce((s, r) => s + r.count, 0);

  const openReqs = countReqStatus(["OPEN", "PENDING"]);
  const dispatchingReqs = countReqStatus(["DISPATCHING"]);
  const inflightReqs = countReqStatus(["ASSIGNED", "IN_PROGRESS", "ARRIVED"]);

  const funnelSteps = [
    {
      label: "Registered Drivers",
      count: funnel.registeredDrivers,
      pct: 100,
    },
    {
      label: "KYC Submitted",
      count: funnel.kycSubmitted,
      pct:
        funnel.registeredDrivers > 0
          ? Math.round((funnel.kycSubmitted / funnel.registeredDrivers) * 100)
          : 0,
    },
    {
      label: "KYC Verified",
      count: funnel.kycVerified,
      pct: funnel.verifiedPct,
    },
    {
      label: "Completed at Least 1 Trip",
      count: funnel.firstTripCompleted,
      pct: funnel.activationPct,
    },
  ];

  return (
    <>
      {/* 5. Booking Performance & Fulfilment */}
      <section className="dash-section" aria-label="Booking Performance and Fulfilment">
        <div className="dash-section-header">
          <h2 className="dash-section-heading">
            Booking Performance &amp; Fulfilment
          </h2>
          <span className="dash-section-meta">
            Selected period · {formatShortDate(data.startDate)} –{" "}
            {formatShortDate(data.endDate)}
          </span>
        </div>

        <div className="dash-split-panel is-equal">
          <div className="dash-split-left">
            <div className="dash-split-eyebrow">BOOKING VOLUME</div>
            <div className="dash-mini-metrics-4">
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Total Bookings</span>
                <span className="dash-mini-metric-val">
                  {perf.totalBookings.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Completed</span>
                <span className="dash-mini-metric-val is-success">
                  {perf.completedBookings.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Ongoing</span>
                <span className="dash-mini-metric-val is-brand">
                  {perf.ongoingBookings.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Cancelled</span>
                <span className="dash-mini-metric-val is-danger">
                  {perf.cancelledBookings.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </div>

          <div className="dash-split-right">
            <div className="dash-split-eyebrow">PERFORMANCE</div>
            <div className="dash-mini-metrics-4">
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Completion Rate</span>
                <span className="dash-mini-metric-val">
                  {perf.completionRatePct}%
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">
                  Req Fulfilment Rate
                </span>
                <span className="dash-mini-metric-val">
                  {perf.requirementFulfilmentRatePct}%
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">
                  Avg Daily Bookings
                </span>
                <span className="dash-mini-metric-val">
                  {perf.avgDailyBookings}
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">
                  Cancellation Rate
                </span>
                <span className="dash-mini-metric-val">
                  {perf.cancellationRatePct}%
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Cab Booking Trends + Booking Status Distribution */}
        <div className="dash-2col-grid">
          <div className="dash-card">
            <div className="dash-card-header">
              <div>
                <h3 className="dash-card-title">Cab Booking Trends</h3>
                <p className="dash-card-subtitle">
                  {analytics
                    ? `${analytics.totals.totalBookings} period bookings (${
                        analytics.totals.totalBookings > 0
                          ? Math.round(
                              (analytics.totals.completedBookings /
                                analytics.totals.totalBookings) *
                                100,
                            )
                          : 0
                      }% completed)`
                    : `${perf.totalBookings} period bookings`}
                </p>
              </div>
            </div>
            {analytics ? (
              <BookingTrendsChart
                data={currentBookingData}
                granularity={bookingGranularity}
                onGranularityChange={setBookingGranularity}
              />
            ) : (
              <div className="dashboard-chart-empty">
                Loading booking trends…
              </div>
            )}
          </div>

          <div className="dash-card">
            <div className="dash-card-header">
              <div>
                <h3 className="dash-card-title">Booking Status Distribution</h3>
                <p className="dash-card-subtitle">
                  {analytics
                    ? `${analytics.totals.totalBookings} tracked period bookings`
                    : `${perf.totalBookings} tracked period bookings`}
                </p>
              </div>
            </div>
            {analytics ? (
              <BookingStatusDonutChart
                data={analytics.bookingStatusDistribution}
                total={analytics.totals.totalBookings}
              />
            ) : (
              <div className="dashboard-chart-empty">
                Loading status distribution…
              </div>
            )}
          </div>
        </div>

        {/* Last 14 Days — Booking vs. Requirement Volume */}
        <div className="dash-card">
          <div className="dash-card-header">
            <div>
              <h3 className="dash-card-title">
                Last {trendSlice.length} Days — Booking vs. Requirement Volume
              </h3>
              <p className="dash-card-subtitle">
                Fixed {trendSlice.length}-day operational comparison
              </p>
            </div>
            <div className="dashboard-chart-legend">
              <span className="dashboard-chart-legend-item">
                <span
                  className="dashboard-chart-legend-dot"
                  style={{ background: "var(--brand-primary)" }}
                />
                Bookings ({perf.totalBookings})
              </span>
              <span className="dashboard-chart-legend-item">
                <span
                  className="dashboard-chart-legend-dot"
                  style={{ background: "var(--brand-secondary)" }}
                />
                Requirements Raised
              </span>
            </div>
          </div>

          <div className="dashboard-chart-scroll">
            <div className="dash-chart-interactive-wrap">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="dashboard-chart-svg"
                role="img"
                aria-label="Booking vs Requirement Volume Trend"
                onMouseLeave={() => setHoveredTrendIdx(null)}
              >
                {[0, 0.5, 1].map((t) => {
                  const y = padT + plotH * (1 - t);
                  const val = Math.round(maxTrendVal * t);
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={y}
                        y2={y}
                        stroke="var(--border)"
                        strokeWidth="1"
                      />
                      <text
                        x={padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fill="var(--text-muted)"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {activePoint && (
                  <line
                    x1={activePointX}
                    x2={activePointX}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="var(--text-muted)"
                    strokeWidth="1.25"
                    strokeDasharray="4 4"
                    opacity="0.7"
                  />
                )}

                {bookingLinePoints && (
                  <polyline
                    fill="none"
                    stroke="var(--brand-primary)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={bookingLinePoints}
                  />
                )}

                {reqLinePoints && (
                  <polyline
                    fill="none"
                    stroke="var(--brand-secondary)"
                    strokeWidth="2.2"
                    strokeDasharray="6 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={reqLinePoints}
                  />
                )}

                {activePoint && (
                  <g>
                    <circle
                      cx={activePointX}
                      cy={activeBookingY}
                      r="8"
                      fill="var(--brand-primary)"
                      opacity="0.16"
                    />
                    <circle
                      cx={activePointX}
                      cy={activeBookingY}
                      r="4.5"
                      fill="var(--brand-primary)"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    <circle
                      cx={activePointX}
                      cy={activeReqY}
                      r="8"
                      fill="var(--brand-secondary)"
                      opacity="0.16"
                    />
                    <circle
                      cx={activePointX}
                      cy={activeReqY}
                      r="4.5"
                      fill="var(--brand-secondary)"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                  </g>
                )}

                {trendSlice.map((p, idx) => {
                  const showLabel =
                    idx === 0 ||
                    idx === trendSlice.length - 1 ||
                    idx === Math.floor(trendSlice.length / 2);
                  if (!showLabel) return null;
                  const x =
                    trendSlice.length > 1
                      ? padL + idx * stepX
                      : padL + plotW / 2;
                  return (
                    <text
                      key={p.date}
                      x={x}
                      y={svgH - 6}
                      textAnchor="middle"
                      fontSize="10"
                      fill="var(--text-muted)"
                    >
                      {p.label}
                    </text>
                  );
                })}

                {trendSlice.map((p, idx) => {
                  const x =
                    trendSlice.length > 1
                      ? padL + idx * stepX
                      : padL + plotW / 2;
                  const hitWidth = Math.max(24, stepX);
                  return (
                    <rect
                      key={`hit-${p.date}`}
                      x={x - hitWidth / 2}
                      y={padT}
                      width={hitWidth}
                      height={plotH}
                      fill="transparent"
                      style={{ cursor: "pointer" }}
                      onMouseEnter={() => setHoveredTrendIdx(idx)}
                      onClick={() => setHoveredTrendIdx(idx)}
                    />
                  );
                })}
              </svg>

              {activePoint && (
                <div
                  className={`dash-chart-tooltip${
                    activeLeftPct > 65 ? " is-left" : ""
                  }`}
                  style={{ left: `${activeLeftPct}%` }}
                  role="status"
                >
                  <div className="dash-chart-tooltip-date">
                    <Calendar size={13} />
                    <span>{formatTrendDate(activePoint.date, activePoint.label)}</span>
                  </div>
                  <div className="dash-chart-tooltip-row">
                    <span className="dash-chart-tooltip-label">
                      <span className="dash-chart-tooltip-dot is-bookings" />
                      Bookings
                    </span>
                    <strong className="dash-chart-tooltip-val is-bookings">
                      {activePoint.bookings.toLocaleString("en-IN")}
                    </strong>
                  </div>
                  <div className="dash-chart-tooltip-row">
                    <span className="dash-chart-tooltip-label">
                      <span className="dash-chart-tooltip-dot is-requirements" />
                      Requirements Raised
                    </span>
                    <strong className="dash-chart-tooltip-val is-requirements">
                      {activePoint.requirementsRaised.toLocaleString("en-IN")}
                    </strong>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 6. Financial Performance */}
      <section className="dash-section" aria-label="Financial Performance">
        <div className="dash-section-header">
          <h2 className="dash-section-heading">Financial Performance</h2>
          <span className="dash-section-meta">Selected period · INR (₹)</span>
        </div>

        <div className="dash-2col-grid">
          <div className="dash-card">
            <div className="dash-card-header">
              <div>
                <h3 className="dash-card-title">Revenue vs. Driver Payouts</h3>
                <p className="dash-card-subtitle">
                  Gross customer revenue compared to driver earnings
                </p>
              </div>
            </div>
            {analytics ? (
              <RevenueVsPayoutsChart
                data={currentFinancialData}
                granularity={financialGranularity}
                onGranularityChange={setFinancialGranularity}
              />
            ) : (
              <div className="dashboard-chart-empty">
                Loading revenue breakdown…
              </div>
            )}
          </div>

          <div className="dash-card">
            <div className="dash-card-header">
              <div>
                <h3 className="dash-card-title">
                  Platform Profit &amp; Margin Trends
                </h3>
                <p className="dash-card-subtitle">
                  {analytics
                    ? `Total Profit: ${formatINR(analytics.totals.totalPlatformMargin)} · Platform Margin: ${analytics.totals.marginPercentage}%`
                    : "Net margin trajectory"}
                </p>
              </div>
            </div>
            {analytics ? (
              <PlatformMarginTrendChart
                data={currentFinancialData}
                totalMargin={analytics.totals.totalPlatformMargin}
                marginPercent={analytics.totals.marginPercentage}
                granularity={financialGranularity}
                onGranularityChange={setFinancialGranularity}
              />
            ) : (
              <div className="dashboard-chart-empty">
                Loading margin analytics…
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 7. Requirement Management */}
      <section className="dash-section" aria-label="Requirement Management">
        <div className="dash-section-header">
          <h2 className="dash-section-heading">Requirement Management</h2>
        </div>

        <div className="dash-2col-grid">
          <div className="dash-card">
            <div className="dash-card-header">
              <h3 className="dash-card-title">Active Requirements by Status</h3>
              <span className="dash-section-meta">
                {analytics?.totals.totalActiveRequirements ??
                  data.overview.activeRequirements}{" "}
                Active Total
              </span>
            </div>

            <div className="dash-mini-metrics-4">
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Open</span>
                <span className="dash-mini-metric-val">{openReqs}</span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Dispatching</span>
                <span className="dash-mini-metric-val">{dispatchingReqs}</span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">In-flight</span>
                <span className="dash-mini-metric-val is-brand">
                  {inflightReqs}
                </span>
              </div>
            </div>

            {openReqs === 0 && dispatchingReqs === 0 && (
              <div className="dash-req-cleared-banner">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 size={18} />
                  <div>
                    <div className="font-bold">All Requirements Fulfilled</div>
                    <div className="text-xs">
                      Zero open backlog awaiting dispatch.
                    </div>
                  </div>
                </div>
                <span className="dash-live-pill">100% Cleared</span>
              </div>
            )}
          </div>

          <div className="dash-card">
            <div className="dash-card-header">
              <h3 className="dash-card-title">
                Requirement Lifecycle Breakdown
              </h3>
              <span className="dash-section-meta">
                Total Requirements:{" "}
                {analytics?.totals.totalRequirements ?? totalAllReqs}
              </span>
            </div>

            <div className="dash-progress-list">
              {allReqs.length === 0 ? (
                <div className="dash-kpi-sub">
                  No requirement lifecycle records in selected period.
                </div>
              ) : (
                allReqs.map((item) => {
                  const pct = ((item.count / totalAllReqs) * 100).toFixed(1);
                  const upper = item.status.toUpperCase();
                  const color =
                    upper === "COMPLETED"
                      ? "var(--color-success)"
                      : upper === "CANCELLED"
                        ? "var(--color-danger)"
                        : upper.includes("NO_DRIVER")
                          ? "var(--brand-secondary)"
                          : "var(--brand-primary)";
                  return (
                    <div key={item.status} className="dash-progress-row">
                      <div className="dash-progress-head">
                        <span className="font-medium text-primary">
                          {item.status.replace(/_/g, " ")}
                        </span>
                        <span className="font-bold tabular-nums">
                          {item.count} ({pct}%)
                        </span>
                      </div>
                      <div className="dash-progress-track">
                        <div
                          className="dash-progress-fill"
                          style={{ width: `${pct}%`, background: color }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 8. Business Growth & Contributor Cohorts */}
      <section
        className="dash-section"
        aria-label="Business Growth and Contributor Cohorts"
      >
        <div className="dash-section-header">
          <h2 className="dash-section-heading">
            Business Growth &amp; Contributor Cohorts
          </h2>
          <div className="dash-growth-pill">
            <span>
              Booking Growth:{" "}
              <strong
                className={
                  growth.momBookingGrowthPct >= 0
                    ? "text-success"
                    : "text-danger"
                }
              >
                {growth.momBookingGrowthPct >= 0 ? "+" : ""}
                {growth.momBookingGrowthPct}%
              </strong>
            </span>
            <span>|</span>
            <span>
              Active Participant Growth:{" "}
              <strong
                className={
                  growth.activeParticipantGrowthPct >= 0
                    ? "text-success"
                    : "text-danger"
                }
              >
                {growth.activeParticipantGrowthPct >= 0 ? "+" : ""}
                {growth.activeParticipantGrowthPct}%
              </strong>
            </span>
          </div>
        </div>

        {/* User Growth Rate */}
        <div className="dash-card">
          <div className="dash-card-header">
            <h3 className="dash-card-title">User Growth Rate</h3>
          </div>
          {analytics ? (
            <UserGrowthTrendsChart
              months={analytics.userGrowth.months}
              series={analytics.userGrowth.series}
            />
          ) : (
            <div className="dashboard-chart-empty">
              Loading user growth trends…
            </div>
          )}
        </div>

        {/* Top Contributors + Driver Onboarding Funnel */}
        <div className="dash-2col-grid">
          <div className="dash-card">
            <div className="dash-card-header">
              <h3 className="dash-card-title">Top Contributors</h3>
            </div>

            <div className="dash-underline-tabs" role="tablist">
              {(
                [
                  { id: "CORPORATE", label: "Corporates" },
                  { id: "FLEET", label: "Fleets" },
                  { id: "VENDOR", label: "Vendors" },
                  { id: "DRIVER", label: "Drivers" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={contributorTab === t.id}
                  onClick={() => setContributorTab(t.id)}
                  className={`dash-underline-tab ${
                    contributorTab === t.id ? "is-active" : ""
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div>
              {contributorTab === "CORPORATE" &&
                (growth.corporateWiseBookings.length === 0 ? (
                  <div className="dash-kpi-sub">
                    No corporate booking activity in period.
                  </div>
                ) : (
                  growth.corporateWiseBookings.map((c) => (
                    <div key={c.id} className="dash-contrib-row">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="dash-contrib-avatar">
                          {c.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="font-semibold text-primary truncate">
                          {c.name}
                        </span>
                      </div>
                      <span className="text-secondary tabular-nums flex-shrink-0">
                        {c.completedBookings} / {c.totalBookings} trips ·{" "}
                        <strong className="text-primary">
                          {formatINR(c.totalValueInr)}
                        </strong>
                      </span>
                    </div>
                  ))
                ))}

              {contributorTab === "FLEET" &&
                (growth.topFleets.length === 0 ? (
                  <div className="dash-kpi-sub">
                    No fleet trip data in period.
                  </div>
                ) : (
                  growth.topFleets.map((f) => (
                    <div key={f.id} className="dash-contrib-row">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="dash-contrib-avatar">
                          {f.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="font-semibold text-primary truncate">
                          {f.name}
                        </span>
                      </div>
                      <span className="text-secondary tabular-nums flex-shrink-0">
                        <strong className="text-primary">
                          {f.completedTrips}
                        </strong>{" "}
                        trips · {f.activeDrivers} verified drivers
                      </span>
                    </div>
                  ))
                ))}

              {contributorTab === "VENDOR" &&
                (growth.topVendors.length === 0 ? (
                  <div className="dash-kpi-sub">
                    No vendor activity in period.
                  </div>
                ) : (
                  growth.topVendors.map((v) => (
                    <div key={v.id} className="dash-contrib-row">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="dash-contrib-avatar">
                          {v.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="font-semibold text-primary truncate">
                          {v.name}
                        </span>
                      </div>
                      <span className="text-secondary tabular-nums flex-shrink-0">
                        <strong className="text-primary">
                          {v.fulfilledRequirements}
                        </strong>{" "}
                        / {v.totalRequirements} reqs fulfilled
                      </span>
                    </div>
                  ))
                ))}

              {contributorTab === "DRIVER" &&
                (growth.topDrivers.length === 0 ? (
                  <div className="dash-kpi-sub">
                    No completed driver trips in period.
                  </div>
                ) : (
                  growth.topDrivers.map((d) => (
                    <div key={d.id} className="dash-contrib-row">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="dash-contrib-avatar">
                          {d.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="font-semibold text-primary truncate">
                          {d.name}
                        </span>
                      </div>
                      <span className="text-secondary tabular-nums flex-shrink-0">
                        {d.completedTrips} trips ·{" "}
                        <strong className="text-primary">
                          {formatINR(d.earningsInr)}
                        </strong>
                      </span>
                    </div>
                  ))
                ))}
            </div>
          </div>

          <div className="dash-card">
            <div>
              <h3 className="dash-card-title">Driver Onboarding Funnel</h3>
              <p className="dash-card-subtitle">
                Sequential verification and activation progression
              </p>
            </div>

            <div className="dash-progress-list">
              {funnelSteps.map((step, idx) => (
                <div key={step.label} className="dash-progress-row">
                  <div className="dash-progress-head">
                    <span className="font-medium text-primary">
                      {step.label}
                    </span>
                    <span className="font-bold tabular-nums">
                      {step.count.toLocaleString("en-IN")} — {step.pct}%
                    </span>
                  </div>
                  <div className="dash-progress-track">
                    <div
                      className="dash-progress-fill"
                      style={{
                        width: `${Math.min(100, Math.max(0, step.pct))}%`,
                        opacity: Math.max(0.28, 1 - idx * 0.22),
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
