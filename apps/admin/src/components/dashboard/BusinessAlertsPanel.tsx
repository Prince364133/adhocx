"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2 } from "lucide-react";
import { SegmentedTabs } from "../common";
import type { BusinessDashboardAlertItem } from "../../lib/api/types";

interface BusinessAlertsPanelProps {
  alerts: BusinessDashboardAlertItem[];
}

export const BusinessAlertsPanel: React.FC<BusinessAlertsPanelProps> = ({
  alerts,
}) => {
  const [severityFilter, setSeverityFilter] = useState<
    "ALL" | "CRITICAL" | "WARNING" | "INFO"
  >("ALL");

  const filteredAlerts = useMemo(() => {
    if (severityFilter === "ALL") return alerts;
    return alerts.filter((a) => a.severity === severityFilter);
  }, [alerts, severityFilter]);

  return (
    <section
      className="dash-card"
      aria-label="Business Alerts and Operational Exceptions"
    >
      <div className="dash-card-header">
        <h2 className="dash-card-title">
          <AlertTriangle size={16} color="var(--brand-secondary)" />
          <span>Business Alerts &amp; Operational Exceptions</span>
        </h2>

        <SegmentedTabs
          tabs={[
            { id: "ALL", label: "All", count: alerts.length },
            {
              id: "CRITICAL",
              label: "Critical",
              count: alerts.filter((a) => a.severity === "CRITICAL").length,
            },
            {
              id: "WARNING",
              label: "Warning",
              count: alerts.filter((a) => a.severity === "WARNING").length,
            },
            {
              id: "INFO",
              label: "Info",
              count: alerts.filter((a) => a.severity === "INFO").length,
            },
          ]}
          activeTab={severityFilter}
          onChange={(t) =>
            setSeverityFilter(t as "ALL" | "CRITICAL" | "WARNING" | "INFO")
          }
        />
      </div>

      {filteredAlerts.length === 0 ? (
        <div className="dash-req-cleared-banner">
          <span className="inline-flex items-center gap-2 font-semibold">
            <CheckCircle2 size={16} />
            All operational thresholds are healthy for this filter.
          </span>
        </div>
      ) : (
        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>
                <th>Severity</th>
                <th>Alert Details</th>
                <th className="is-right">Impacted</th>
                <th>Condition / SLA</th>
                <th className="is-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredAlerts.map((alert) => {
                const pillClass =
                  alert.severity === "CRITICAL"
                    ? "is-critical"
                    : alert.severity === "WARNING"
                      ? "is-warning"
                      : "is-info";
                const label =
                  alert.severity === "CRITICAL"
                    ? "Critical"
                    : alert.severity === "WARNING"
                      ? "Warning"
                      : "Info";
                return (
                  <tr key={alert.code}>
                    <td>
                      <span className={`dash-severity-pill ${pillClass}`}>
                        {label}
                      </span>
                    </td>
                    <td>
                      <div className="font-semibold text-primary">
                        {alert.title}
                      </div>
                      <div className="dash-kpi-sub">{alert.description}</div>
                    </td>
                    <td className="is-right font-bold tabular-nums">
                      {alert.count.toLocaleString("en-IN")}
                    </td>
                    <td className="text-secondary">{alert.thresholdLabel}</td>
                    <td className="is-right">
                      <Link href={alert.href} className="dash-investigate-link">
                        <span>Investigate</span>
                        <ArrowRight size={13} />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
