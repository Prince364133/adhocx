"use client";

import React from "react";
import {
  Activity,
  Building2,
  Car,
  CheckCircle2,
  ClipboardList,
  Layers,
  Percent,
  Store,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { MetricCard } from "../common";
import type { BusinessDashboardData } from "../../lib/api/types";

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
  isLoading: boolean;
}

export const BusinessOverviewSection: React.FC<BusinessOverviewSectionProps> = ({
  data,
  isLoading,
}) => {
  const o = data?.overview;
  const val = (n?: number | null) =>
    isLoading && !o ? "…" : n == null ? "—" : n.toLocaleString("en-IN");
  const pct = (n?: number | null) =>
    isLoading && !o ? "…" : n == null ? "—" : `${n}%`;

  return (
    <section
      className="dashboard-entity-section"
      aria-label="Section 1: Business Overview 14 KPIs"
    >
      <div className="dashboard-section-heading">
        <div>
          <h2 className="dashboard-section-title">1. Business Overview</h2>
          <p className="dashboard-section-subtitle">
            Reconciled platform scale, active marketplace participation, booking performance, payout obligations, and net margin.
          </p>
        </div>
      </div>

      {/* Group A: Operational Performance, Obligations & Margin (7 KPIs) */}
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}
      >
        <MetricCard
          label="Pending Payout Obligations"
          value={isLoading && !o ? "…" : o ? formatINR(o.pendingDriverFleetPayoutsInr) : "—"}
          subtext="Driver + Fleet + Corporate payouts queued"
          icon={<Wallet size={15} />}
          accentColor="var(--brand-secondary)"
        />
        <MetricCard
          label="Completed-Trip Margin"
          value={isLoading && !o ? "…" : o ? formatINR(o.completedTripMarginInr) : "—"}
          subtext="Reconciled fare spread less driver earnings"
          icon={<TrendingUp size={15} />}
          accentColor="var(--color-info)"
        />
        <MetricCard
          label="Daily Cab Bookings"
          value={val(o?.dailyCabBookings)}
          subtext="Created today · Asia/Kolkata (IST)"
          icon={<Car size={15} />}
          accentColor="var(--text-brand)"
        />
        <MetricCard
          label="Completed Bookings"
          value={val(o?.completedBookings)}
          subtext="Completed trips & corporate routes in period"
          icon={<CheckCircle2 size={15} />}
          accentColor="var(--color-success)"
        />
        <MetricCard
          label="Active Requirements"
          value={val(o?.activeRequirements)}
          subtext="Open, dispatching & in-flight demand"
          icon={<ClipboardList size={15} />}
          accentColor="var(--color-warning)"
        />
        <MetricCard
          label="Requirement Fulfilment Rate"
          value={pct(o?.requirementFulfilmentRatePct)}
          subtext="Non-draft requirements assigned or completed"
          icon={<Percent size={15} />}
          accentColor="var(--color-success)"
        />
        <MetricCard
          label="Booking Completion Rate"
          value={pct(o?.bookingCompletionRatePct)}
          subtext="Completed vs total period bookings"
          icon={<Activity size={15} />}
          accentColor="var(--brand-violet-text)"
        />
      </div>

      {/* Group B: Registered Totals vs Active Marketplace Participants (7 KPIs) */}
      <div
        className="grid gap-3"
        style={{
          marginTop: "0.75rem",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
        }}
      >
        <MetricCard
          label="Total Drivers"
          value={val(o?.totalDrivers)}
          subtext="All onboarded driver profiles"
          icon={<Car size={15} />}
          accentColor="var(--color-info)"
        />
        <MetricCard
          label="Active Drivers (14d)"
          value={val(o?.activeDrivers)}
          subtext="Verified with recent trip or online heartbeat"
          icon={<UserCheck size={15} />}
          accentColor="var(--color-success)"
        />
        <MetricCard
          label="Total Active Fleets"
          value={val(o?.activeFleets)}
          subtext={o ? `${o.totalFleets.toLocaleString("en-IN")} total registered fleets` : "Verified active fleet partners"}
          icon={<Layers size={15} />}
          accentColor="var(--text-brand)"
        />
        <MetricCard
          label="Total Active Vendors"
          value={val(o?.activeVendors)}
          subtext={o ? `${o.totalVendors.toLocaleString("en-IN")} total standalone vendors` : "Verified vendors with period demand"}
          icon={<Store size={15} />}
          accentColor="var(--brand-secondary)"
        />
        <MetricCard
          label="Total Corporate Clients"
          value={val(o?.totalCorporateClients)}
          subtext="Enrolled enterprise ETS tenants"
          icon={<Building2 size={15} />}
          accentColor="var(--color-warning)"
        />
        <MetricCard
          label="Active Corporate Clients"
          value={val(o?.activeCorporateClients)}
          subtext="Tenants with period routes or bookings"
          icon={<Building2 size={15} />}
          accentColor="var(--color-success)"
        />
        <MetricCard
          label="Total Corporate Employees"
          value={val(o?.totalEmployees)}
          subtext="Registered corporate commuters"
          icon={<Users size={15} />}
          accentColor="var(--color-info)"
        />
      </div>
    </section>
  );
};
