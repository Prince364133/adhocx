"use client";

import { CarFront, UserRound, UserX } from "lucide-react";
import { MetricCard } from "../../../components/common/Cards/MetricCard";

export type CancellationMetric = "cancellations" | "noShow" | "employees";

interface CancellationSummaryCardsProps {
  counts: Record<CancellationMetric, number | null>;
  activeMetric: CancellationMetric;
  loading: boolean;
  onSelect: (metric: CancellationMetric) => void;
}

const metrics = [
  {
    key: "cancellations",
    label: "Cancellation Trips",
    icon: <CarFront size={17} />,
    color: "var(--brand-primary)",
  },
  {
    key: "noShow",
    label: "No Show",
    icon: <UserX size={17} />,
    color: "var(--color-warning)",
  },
  {
    key: "employees",
    label: "Affected Employees",
    icon: <UserRound size={17} />,
    color: "var(--color-success)",
  },
] as const;

export function CancellationSummaryCards({
  counts,
  activeMetric,
  loading,
  onSelect,
}: CancellationSummaryCardsProps) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
        gap: 14,
      }}
    >
      {metrics.map((metric) => {
        const active = activeMetric === metric.key;

        return (
          <MetricCard
            key={metric.key}
            label={metric.label}
            value={counts[metric.key] ?? "—"}
            loading={loading}
            icon={metric.icon}
            highlightColor={metric.color}
            onClick={() => onSelect(metric.key)}
            active={active}
          />
        );
      })}
    </div>
  );
}
