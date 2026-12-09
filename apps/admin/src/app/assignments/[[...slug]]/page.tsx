"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Car, CheckCircle2, Clock, RefreshCw, XCircle } from "lucide-react";
import {
  Button,
  DataTable,
  Drawer,
  FeedbackBanner,
  FilterBar,
  KpiStrip,
  PageHeader,
  StatusBadge,
  type Column,
} from "../../../components/common";
import { adminApi } from "../../../lib/api/client";
import type { AssignmentItem } from "../../../lib/api/types";

function formatINR(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

const ASSIGNMENT_TABS = [
  { id: "ALL", label: "All Assignments" },
  { id: "PENDING", label: "Pending" },
  { id: "CONFIRMED", label: "Confirmed" },
  { id: "COMPLETED", label: "Completed" },
  { id: "CANCELLED", label: "Cancelled" },
];

export default function AssignmentsPage() {
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AssignmentItem | null>(null);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAssignments({
        status: statusFilter !== "ALL" ? statusFilter : undefined,
        search: search.trim() || undefined,
        limit: 100,
      });
      setAssignments(res || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load driver assignments.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const kpis = useMemo(() => {
    return {
      total: assignments.length,
      confirmed: assignments.filter((a) =>
        ["CONFIRMED", "ACCEPTED", "ACTIVE"].includes(a.status),
      ).length,
      completed: assignments.filter((a) => a.status === "COMPLETED").length,
      cancelled: assignments.filter((a) =>
        ["CANCELLED", "REJECTED", "EXPIRED"].includes(a.status),
      ).length,
    };
  }, [assignments]);

  const columns: Column<AssignmentItem>[] = [
    {
      key: "id",
      header: "ASSIGNMENT / TRIP",
      sortable: true,
      sortValue: (a) => a.assignedAt || a.offeredAt || a.id,
      render: (a) => (
        <div>
          <div className="text-mono font-bold text-brand text-xs">
            #{a.id.slice(0, 8).toUpperCase()}
          </div>
          <div className="text-xs text-muted">
            Req #{a.requirementId.slice(0, 8)}
          </div>
        </div>
      ),
    },
    {
      key: "driverName",
      header: "DRIVER & VEHICLE",
      sortable: true,
      sortValue: (a) => a.driverName || "",
      render: (a) => (
        <div>
          <div className="font-semibold text-primary text-xs">
            {a.driverName || "Driver"}
          </div>
          <div className="text-xs text-muted">
            {a.vehiclePlate || "—"} {a.vehicleType ? `· ${a.vehicleType}` : ""}
          </div>
        </div>
      ),
    },
    {
      key: "pickupAddress",
      header: "ROUTE",
      render: (a) => (
        <div className="text-xs text-secondary" style={{ maxWidth: "240px" }}>
          <div className="truncate">
            {(a.pickupAddress || "Pickup").split(",")[0]} →{" "}
            {(a.dropAddress || "Drop").split(",")[0]}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "STATUS",
      sortable: true,
      sortValue: (a) => a.status,
      render: (a) => <StatusBadge status={a.status} size="sm" />,
    },
    {
      key: "assignedRate",
      header: "ASSIGNED RATE",
      align: "right",
      sortable: true,
      sortValue: (a) => a.assignedRate ?? 0,
      render: (a) => (
        <span className="font-semibold text-primary text-xs">
          {formatINR(a.assignedRate)}
        </span>
      ),
    },
  ];

  return (
    <main className="admin-page">
      <PageHeader
        title="Assignment Operations"
        subtitle="Audit confirmed cab allocations, driver acceptances, vehicle pairings, and reassignments."
        liveStatus="Dispatch Allocation Ledger"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadAssignments()}
            leftIcon={<RefreshCw size={14} />}
          >
            Refresh
          </Button>
        }
      />

      {error && (
        <FeedbackBanner
          type="error"
          message={error}
          onDismiss={() => setError(null)}
          action={
            <Button variant="outline" size="sm" onClick={() => void loadAssignments()}>
              Retry
            </Button>
          }
        />
      )}

      <KpiStrip
        columns={4}
        items={[
          {
            id: "total",
            label: "Total Assignments",
            value: kpis.total.toLocaleString("en-IN"),
            subtext: "Matching current filter",
            icon: <Car size={16} color="var(--text-brand)" />,
            tone: "primary",
          },
          {
            id: "confirmed",
            label: "Confirmed / Active",
            value: kpis.confirmed.toLocaleString("en-IN"),
            subtext: "Locked for active or upcoming trip",
            icon: <Clock size={16} color="var(--color-info)" />,
            tone: "info",
          },
          {
            id: "completed",
            label: "Completed",
            value: kpis.completed.toLocaleString("en-IN"),
            subtext: "Finished & released driver",
            icon: <CheckCircle2 size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "cancelled",
            label: "Cancelled / Expired",
            value: kpis.cancelled.toLocaleString("en-IN"),
            subtext: "Returned or reassigned slots",
            icon: <XCircle size={16} color="var(--color-danger)" />,
            tone: "danger",
          },
        ]}
      />

      <FilterBar
        tabs={ASSIGNMENT_TABS}
        activeTab={statusFilter}
        onTabChange={setStatusFilter}
        searchQuery={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search driver name, phone, plate, or requirement ID..."
        rightSlot={
          statusFilter !== "ALL" || search ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStatusFilter("ALL");
                setSearch("");
              }}
            >
              Reset
            </Button>
          ) : undefined
        }
      />

      <DataTable
        columns={columns}
        data={assignments}
        keyExtractor={(a) => a.id}
        loading={loading}
        onRowClick={(a) => setSelected(a)}
        emptyTitle="No matching assignments"
        emptySubtitle="Adjust filters or search terms to view dispatch allocations."
      />

      <Drawer
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title={
          selected ? `Assignment #${selected.id.slice(0, 8).toUpperCase()}` : "Assignment"
        }
        subtitle={selected ? `${selected.driverName || "Driver"} · ${selected.vehiclePlate || ""}` : ""}
      >
        {selected && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="p-4 rounded-md bg-card-elevated border border-subtle flex justify-between items-center">
              <StatusBadge status={selected.status} />
              <div className="text-right">
                <div className="text-muted">Assigned Driver Rate</div>
                <div className="text-base font-bold text-primary">
                  {formatINR(selected.assignedRate)}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
              <div className="flex justify-between">
                <span className="text-muted">Driver:</span>
                <strong className="text-primary">
                  {selected.driverName || "—"} ({selected.driverPhone || "No phone"})
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Vehicle:</span>
                <span className="text-primary">
                  {selected.vehicleType || "—"} {selected.vehicleModel || ""} ·{" "}
                  {selected.vehiclePlate || "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Assigned Timestamp:</span>
                <span className="text-secondary">
                  {selected.assignedAt
                    ? new Date(selected.assignedAt).toLocaleString("en-IN")
                    : "—"}
                </span>
              </div>
              <div className="pt-2 border-t border-subtle flex justify-between items-center">
                <span className="text-muted">Requirement ID:</span>
                <Link href="/requirements" className="text-brand font-semibold">
                  Inspect Requirements →
                </Link>
              </div>
              {selected.tripId && (
                <div className="flex justify-between items-center">
                  <span className="text-muted">Trip ID:</span>
                  <Link href="/trips" className="text-brand font-semibold">
                    Inspect Trip Lifecycle →
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </main>
  );
}
