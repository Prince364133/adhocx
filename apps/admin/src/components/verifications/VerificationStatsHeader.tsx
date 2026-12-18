"use client";

import React from "react";
import { Clock, BadgeCheck, Building2, CheckCircle2, Car, Landmark, XCircle } from "lucide-react";
import { KpiStrip } from "../common/KpiStrip";

interface StatsProps {
  scopedContext?: string | null;
  stats: {
    underReview: number;
    incompleteDrafts?: number;
    driversPending: number;
    bankPending?: number;
    driverBankTotal?: number;
    fleetBankTotal?: number;
    driverBankPending?: number;
    fleetBankPending?: number;
    vehiclesPending?: number;
    vendorsPending: number;
    verifiedTotal: number;
    rejectedTotal: number;
    totalQueue: number;
  };
}

export const VerificationStatsHeader: React.FC<StatsProps> = ({
  stats,
  scopedContext = "driver",
}) => {
  const ctx = (scopedContext || "driver").toLowerCase();

  if (ctx === "vehicle") {
    return (
      <KpiStrip
        columns={4}
        style={{ marginBottom: "1rem" }}
        items={[
          {
            id: "vehicles-under-review",
            label: "Vehicles Under Review",
            value: stats.underReview,
            subtext: "Submitted via Fleet Panel",
            tone: "warning",
            icon: <Clock size={14} />,
          },
          {
            id: "vehicles-drafts",
            label: "Incomplete Drafts",
            value: stats.incompleteDrafts ?? 0,
            subtext: "Awaiting RC or insurance upload",
            tone: "primary",
            icon: <Car size={14} />,
          },
          {
            id: "vehicles-verified",
            label: "Approved Vehicles",
            value: stats.verifiedTotal,
            subtext: "Cleared for fleet shifts",
            tone: "success",
            icon: <CheckCircle2 size={14} />,
          },
          {
            id: "vehicles-rejected",
            label: "Declined Vehicles",
            value: stats.rejectedTotal,
            subtext: `${stats.totalQueue} total fleet vehicles`,
            tone: "danger",
            icon: <XCircle size={14} />,
          },
        ]}
      />
    );
  }

  if (ctx === "bank") {
    return (
      <KpiStrip
        columns={4}
        style={{ marginBottom: "1rem" }}
        items={[
          {
            id: "bank-pending",
            label: "Pending Bank Reviews",
            value: stats.underReview,
            subtext: `${stats.driverBankPending ?? 0} driver · ${stats.fleetBankPending ?? 0} fleet awaiting review`,
            tone: "warning",
            icon: <Clock size={14} />,
          },
          {
            id: "driver-banks",
            label: "Driver Bank Accounts",
            value: stats.driverBankTotal ?? 0,
            subtext: `${stats.driverBankPending ?? 0} pending verification`,
            tone: "primary",
            icon: <BadgeCheck size={14} />,
          },
          {
            id: "fleet-banks",
            label: "Fleet Bank Accounts",
            value: stats.fleetBankTotal ?? 0,
            subtext: `${stats.fleetBankPending ?? 0} pending verification`,
            tone: "info",
            icon: <Landmark size={14} />,
          },
          {
            id: "bank-verified",
            label: "Verified Bank Accounts",
            value: stats.verifiedTotal,
            subtext: `${stats.rejectedTotal} rejected in cycle`,
            tone: "success",
            icon: <CheckCircle2 size={14} />,
          },
        ]}
      />
    );
  }

  return (
    <KpiStrip
      columns={4}
      className="admin-static-992b7d83bd"
      items={[
        {
          id: "under-review",
          label: "Under Review Queue",
          value: stats.underReview,
          subtext:
            stats.incompleteDrafts !== undefined
              ? `${stats.incompleteDrafts} unsubmitted draft${stats.incompleteDrafts === 1 ? "" : "s"}`
              : `${stats.totalQueue} total queue records`,
          tone: "warning",
          icon: <Clock size={14} />,
        },
        {
          id: "drivers-pending",
          label: ctx === "driver" ? "Driver Bank Pending" : "Drivers Pending KYC",
          value: ctx === "driver" ? (stats.bankPending ?? 0) : stats.driversPending,
          subtext:
            ctx === "driver"
              ? "Driver payout details awaiting check"
              : stats.bankPending && stats.bankPending > 0
                ? `${stats.bankPending} bank account${stats.bankPending === 1 ? "" : "s"} pending review`
                : "Driver license, RC & KYC checks",
          tone: "primary",
          icon: ctx === "driver" ? <Landmark size={14} /> : <BadgeCheck size={14} />,
        },
        {
          id: "approved-verified",
          label: "Approved & Verified",
          value: stats.verifiedTotal,
          subtext: `${stats.totalQueue} total ${ctx === "driver" ? "driver" : "queue"} records`,
          tone: "success",
          icon: <CheckCircle2 size={14} />,
        },
        {
          id: "declined-or-vendors",
          label: ctx === "driver" ? "Declined Applications" : "Vendors Pending",
          value: ctx === "driver" ? stats.rejectedTotal : stats.vendorsPending,
          subtext:
            ctx === "driver"
              ? "Returned with document feedback"
              : `${stats.rejectedTotal} declined in cycle`,
          tone: ctx === "driver" ? "danger" : "info",
          icon: ctx === "driver" ? <XCircle size={14} /> : <Building2 size={14} />,
        },
      ]}
    />
  );
};
