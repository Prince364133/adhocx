"use client";

import React, { useState } from "react";
import {
  Award,
  BarChart3,
  TrendingDown,
  TrendingUp,
  UserX,
} from "lucide-react";
import { SegmentedTabs, StatusBadge } from "../common";
import type { BusinessDashboardData } from "../../lib/api/types";

function formatINR(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

interface BookingPerformanceAndGrowthSectionProps {
  data: BusinessDashboardData | null;
}

export const BookingPerformanceAndGrowthSection: React.FC<
  BookingPerformanceAndGrowthSectionProps
> = ({ data }) => {
  const [contributorTab, setContributorTab] = useState<
    "CORPORATE" | "FLEET" | "VENDOR" | "DRIVER"
  >("CORPORATE");

  if (!data) return null;

  const perf = data.bookingPerformance;
  const growth = data.growthContribution;
  const funnel = growth.registrationToActivationFunnel;
  const trendSlice = perf.trend.slice(-14);
  const maxTrendVal = Math.max(
    1,
    ...trendSlice.map((p) => Math.max(p.bookings, p.requirementsRaised)),
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Section 4: Booking Performance */}
      <section
        className="card flex flex-col gap-4"
        style={{ padding: "1.1rem 1.25rem" }}
        aria-label="Section 4: Booking Performance and Requirement Growth"
      >
        <div className="flex items-start justify-between flex-wrap gap-2">
          <div>
            <h2 className="dashboard-section-title flex items-center gap-2">
              <BarChart3 size={17} color="var(--text-brand)" />
              <span>4. Booking Performance &amp; Fulfilment Trends</span>
            </h2>
            <p className="dashboard-section-subtitle">
              Booking outcomes, cancellation ratios, average daily throughput, and Requirements vs. Completed Bookings trend.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="badge badge-info">
              Avg {perf.avgDailyBookings} bookings/day
            </span>
            <span
              className={`badge ${
                perf.cancellationRatePct > data.thresholds.cancellationAlertPct
                  ? "badge-danger"
                  : "badge-success"
              }`}
            >
              {perf.cancellationRatePct}% Cancelled
            </span>
          </div>
        </div>

        {/* 7 Performance Strip Counters */}
        <div
          className="grid gap-2.5"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))" }}
        >
          {[
            { label: "Total Bookings", value: perf.totalBookings, cls: "text-primary" },
            { label: "Completed", value: perf.completedBookings, cls: "text-success" },
            { label: "Ongoing", value: perf.ongoingBookings, cls: "text-brand" },
            { label: "Cancelled", value: perf.cancelledBookings, cls: "text-danger" },
            { label: "No-Show", value: perf.noShowBookings, cls: "text-warning" },
            { label: "Completion Rate", value: `${perf.completionRatePct}%`, cls: "text-success" },
            { label: "Req Fulfilment", value: `${perf.requirementFulfilmentRatePct}%`, cls: "text-info" },
          ].map((m) => (
            <div
              key={m.label}
              className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex flex-col gap-0.5"
            >
              <span className="text-xs text-muted">{m.label}</span>
              <strong className={`text-base font-bold ${m.cls}`}>
                {typeof m.value === "number" ? m.value.toLocaleString("en-IN") : m.value}
              </strong>
            </div>
          ))}
        </div>

        {/* Dual Series Compact Bar Comparison: Bookings vs Requirements Raised */}
        <div>
          <div className="flex items-center justify-between text-xs text-muted mb-2">
            <span>Last {trendSlice.length} Days — Booking vs. Requirement Volume</span>
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span
                  style={{
                    width: "10px",
                    height: "10px",
                    borderRadius: "2px",
                    background: "var(--text-brand)",
                    display: "inline-block",
                  }}
                />
                Bookings ({perf.totalBookings})
              </span>
              <span className="flex items-center gap-1">
                <span
                  style={{
                    width: "10px",
                    height: "10px",
                    borderRadius: "2px",
                    background: "var(--brand-secondary)",
                    display: "inline-block",
                  }}
                />
                Requirements Raised
              </span>
            </div>
          </div>

          <div
            className="grid items-end gap-1.5 bg-card-elevated border border-subtle rounded-md p-3"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, trendSlice.length)}, minmax(0, 1fr))`,
              minHeight: "120px",
            }}
          >
            {trendSlice.map((pt) => {
              const bookingPct = Math.round((pt.bookings / maxTrendVal) * 100);
              const reqPct = Math.round((pt.requirementsRaised / maxTrendVal) * 100);
              return (
                <div
                  key={pt.date}
                  className="flex flex-col items-center gap-1"
                  title={`${pt.label}: ${pt.bookings} bookings (${pt.completed} completed, ${pt.cancelled} cancelled) · ${pt.requirementsRaised} reqs raised`}
                >
                  <div
                    className="flex items-end justify-center gap-0.5 w-full"
                    style={{ height: "76px" }}
                  >
                    <div
                      style={{
                        width: "42%",
                        height: `${Math.max(pt.bookings > 0 ? 10 : 3, bookingPct)}%`,
                        background: "var(--text-brand)",
                        borderRadius: "3px 3px 0 0",
                      }}
                    />
                    <div
                      style={{
                        width: "42%",
                        height: `${Math.max(pt.requirementsRaised > 0 ? 10 : 3, reqPct)}%`,
                        background: "var(--brand-secondary)",
                        borderRadius: "3px 3px 0 0",
                        opacity: 0.85,
                      }}
                    />
                  </div>
                  <span
                    className="text-muted text-center truncate w-full"
                    style={{ fontSize: "0.64rem" }}
                  >
                    {pt.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Business Growth & Contribution */}
      <section
        className="card flex flex-col gap-4"
        style={{ padding: "1.1rem 1.25rem" }}
        aria-label="Section 5: Business Growth and Contribution"
      >
        <div className="flex items-start justify-between flex-wrap gap-2">
          <div>
            <h2 className="dashboard-section-title flex items-center gap-2">
              <Award size={17} color="var(--text-brand)" />
              <span>5. Business Growth &amp; Contributor Cohorts</span>
            </h2>
            <p className="dashboard-section-subtitle">
              Period-over-period growth velocity, driver onboarding funnel, top revenue/trip contributors &amp; declining cohorts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`badge ${
                growth.momBookingGrowthPct >= 0 ? "badge-success" : "badge-danger"
              } flex items-center gap-1`}
            >
              {growth.momBookingGrowthPct >= 0 ? (
                <TrendingUp size={12} />
              ) : (
                <TrendingDown size={12} />
              )}
              Booking Growth: {growth.momBookingGrowthPct >= 0 ? "+" : ""}
              {growth.momBookingGrowthPct}%
            </span>
            <span
              className={`badge ${
                growth.activeParticipantGrowthPct >= 0 ? "badge-info" : "badge-warning"
              }`}
            >
              Active Participants: {growth.activeParticipantGrowthPct >= 0 ? "+" : ""}
              {growth.activeParticipantGrowthPct}%
            </span>
          </div>
        </div>

        {/* Driver Registration-to-Activation Funnel */}
        <div
          className="grid gap-2.5"
          style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
        >
          {[
            { label: "Registered Drivers", count: funnel.registeredDrivers, pct: "100%" },
            { label: "KYC Submitted", count: funnel.kycSubmitted, pct: funnel.registeredDrivers > 0 ? `${Math.round((funnel.kycSubmitted / funnel.registeredDrivers) * 100)}%` : "0%" },
            { label: "KYC Verified", count: funnel.kycVerified, pct: `${funnel.verifiedPct}%` },
            { label: "Completed >=1 Trip", count: funnel.firstTripCompleted, pct: `${funnel.activationPct}%` },
          ].map((step) => (
            <div
              key={step.label}
              className="p-3 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs text-muted">{step.label}</div>
                <div className="text-base font-bold text-primary">
                  {step.count.toLocaleString("en-IN")}
                </div>
              </div>
              <span className="text-xs font-bold text-brand">{step.pct}</span>
            </div>
          ))}
        </div>

        {/* Leaderboards + Watchlist Grid */}
        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))" }}
        >
          {/* Left: Top Contributors Tabs */}
          <div className="p-3.5 rounded-md bg-card-elevated border border-subtle flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-bold uppercase text-muted">
                Top Contributors
              </span>
              <SegmentedTabs
                tabs={[
                  { id: "CORPORATE", label: "Corporates" },
                  { id: "FLEET", label: "Fleets" },
                  { id: "VENDOR", label: "Vendors" },
                  { id: "DRIVER", label: "Drivers" },
                ]}
                activeTab={contributorTab}
                onChange={(t) =>
                  setContributorTab(t as "CORPORATE" | "FLEET" | "VENDOR" | "DRIVER")
                }
              />
            </div>

            <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
              {contributorTab === "CORPORATE" &&
                (growth.corporateWiseBookings.length === 0 ? (
                  <div className="text-xs text-muted py-2">
                    No corporate booking activity in period.
                  </div>
                ) : (
                  growth.corporateWiseBookings.map((c) => (
                    <div
                      key={c.id}
                      className="p-2 rounded-sm bg-card border border-subtle flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-primary truncate">{c.name}</span>
                      <span className="text-secondary flex-shrink-0">
                        {c.completedBookings}/{c.totalBookings} trips ·{" "}
                        <strong className="text-brand">{formatINR(c.totalValueInr)}</strong>
                      </span>
                    </div>
                  ))
                ))}

              {contributorTab === "FLEET" &&
                (growth.topFleets.length === 0 ? (
                  <div className="text-xs text-muted py-2">No fleet trip data in period.</div>
                ) : (
                  growth.topFleets.map((f) => (
                    <div
                      key={f.id}
                      className="p-2 rounded-sm bg-card border border-subtle flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-primary truncate">{f.name}</span>
                      <span className="text-secondary flex-shrink-0">
                        <strong className="text-brand">{f.completedTrips}</strong> trips ·{" "}
                        {f.activeDrivers} verified drivers
                      </span>
                    </div>
                  ))
                ))}

              {contributorTab === "VENDOR" &&
                (growth.topVendors.length === 0 ? (
                  <div className="text-xs text-muted py-2">No vendor activity in period.</div>
                ) : (
                  growth.topVendors.map((v) => (
                    <div
                      key={v.id}
                      className="p-2 rounded-sm bg-card border border-subtle flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-primary truncate">{v.name}</span>
                      <span className="text-secondary flex-shrink-0">
                        <strong className="text-success">{v.fulfilledRequirements}</strong> /{" "}
                        {v.totalRequirements} reqs fulfilled
                      </span>
                    </div>
                  ))
                ))}

              {contributorTab === "DRIVER" &&
                (growth.topDrivers.length === 0 ? (
                  <div className="text-xs text-muted py-2">No completed driver trips in period.</div>
                ) : (
                  growth.topDrivers.map((d) => (
                    <div
                      key={d.id}
                      className="p-2 rounded-sm bg-card border border-subtle flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-primary truncate">{d.name}</span>
                      <span className="text-secondary flex-shrink-0">
                        {d.completedTrips} trips ·{" "}
                        <strong className="text-success">{formatINR(d.earningsInr)}</strong>
                      </span>
                    </div>
                  ))
                ))}
            </div>
          </div>

          {/* Right: Declining & Zero-Recent-Activity Watchlist */}
          <div className="p-3.5 rounded-md bg-card-elevated border border-subtle flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-muted flex items-center gap-1.5">
                <UserX size={13} /> Declining &amp; Idle Accounts
              </span>
              <span className="text-xs text-muted">
                {growth.decliningParticipants.length} declining ·{" "}
                {growth.noRecentActivityParticipants.length} idle
              </span>
            </div>

            <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
              {growth.decliningParticipants.map((p) => (
                <div
                  key={`${p.entityType}:${p.id}`}
                  className="p-2 rounded-sm bg-card border border-subtle flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-primary truncate">{p.name}</div>
                    <div className="text-muted">
                      {p.entityType} · {p.previousCount} → {p.currentCount} requests
                    </div>
                  </div>
                  <StatusBadge status="FAILED" label={`-${p.dropPct}%`} size="sm" />
                </div>
              ))}

              {growth.noRecentActivityParticipants.slice(0, 8).map((idle) => (
                <div
                  key={`${idle.entityType}:${idle.id}`}
                  className="p-2 rounded-sm bg-card border border-subtle flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-primary truncate">{idle.name}</div>
                    <div className="text-muted truncate">{idle.detail}</div>
                  </div>
                  <StatusBadge status="WARNING" label={idle.entityType} size="sm" />
                </div>
              ))}

              {growth.decliningParticipants.length === 0 &&
                growth.noRecentActivityParticipants.length === 0 && (
                  <div className="text-xs text-muted py-2">
                    No accounts exhibiting steep activity drops or prolonged inactivity.
                  </div>
                )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
