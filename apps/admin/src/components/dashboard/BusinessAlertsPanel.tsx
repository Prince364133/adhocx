"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, BellRing, CheckCircle2 } from "lucide-react";
import { SegmentedTabs, StatusBadge } from "../common";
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
      className="card flex flex-col gap-3.5"
      style={{ padding: "1.1rem 1.25rem" }}
      aria-label="Section 6: Actionable Business Alerts"
    >
      <div className="flex items-start justify-between flex-wrap gap-2">
        <div>
          <h2 className="dashboard-section-title flex items-center gap-2">
            <BellRing size={17} color="var(--color-warning)" />
            <span>6. Business Alerts &amp; Operational Exceptions</span>
          </h2>
          <p className="dashboard-section-subtitle">
            Threshold-triggered marketplace risks requiring operational review or immediate dispatch intervention.
          </p>
        </div>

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
        <div className="p-4 rounded-md bg-card-elevated border border-subtle flex items-center gap-2.5 text-sm text-success">
          <CheckCircle2 size={16} />
          <span>All operational thresholds are healthy for this filter.</span>
        </div>
      ) : (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))" }}
        >
          {filteredAlerts.map((alert) => (
            <div
              key={alert.code}
              className="p-3.5 rounded-md bg-card-elevated border border-subtle flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    size={15}
                    color={
                      alert.severity === "CRITICAL"
                        ? "var(--color-danger)"
                        : alert.severity === "WARNING"
                          ? "var(--color-warning)"
                          : "var(--color-info)"
                    }
                  />
                  <StatusBadge status={alert.severity} size="sm" />
                </div>
                <span className="text-xs text-mono text-muted">
                  {alert.thresholdLabel}
                </span>
              </div>

              <div>
                <div className="text-sm font-semibold text-primary">
                  {alert.title}
                </div>
                <p className="text-xs text-secondary mt-1 mb-0" style={{ lineHeight: 1.45 }}>
                  {alert.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-subtle">
                <span className="text-xs text-muted">
                  Impacted: <strong className="text-primary">{alert.count}</strong>
                </span>
                <Link
                  href={alert.href}
                  className="text-xs font-semibold text-brand inline-flex items-center gap-1"
                >
                  <span>Investigate</span>
                  <ArrowRight size={12} />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
