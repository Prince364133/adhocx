"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Radio,
  RefreshCw,
} from "lucide-react";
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
import type { AdminRequirementOverviewItem } from "../../../lib/api/types";

function formatINR(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

const REQ_STATUS_TABS = [
  { id: "ALL", label: "All Requirements" },
  { id: "POSTED", label: "Posted" },
  { id: "DISPATCHING", label: "Dispatching" },
  { id: "PARTIALLY_FULFILLED", label: "Partial" },
  { id: "FULFILLED", label: "Fulfilled" },
  { id: "IN_PROGRESS", label: "In Progress" },
  { id: "COMPLETED", label: "Completed" },
  { id: "NO_DRIVER_AVAILABLE", label: "No Supply" },
  { id: "CANCELLED", label: "Cancelled" },
];

export default function RequirementsPage() {
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<AdminRequirementOverviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminRequirementOverviewItem | null>(null);

  const loadRequirements = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getRequirementsOverview({
        status: statusFilter !== "ALL" ? statusFilter : undefined,
        search: search.trim() || undefined,
        limit: 100,
      });
      setItems(res.items || []);
      setTotal(res.total || 0);
    } catch (err: any) {
      setError(err?.message || "Failed to load booking requirements.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void loadRequirements();
  }, [loadRequirements]);

  const metrics = useMemo(() => {
    const fulfilled = items.filter((r) =>
      ["FULFILLED", "IN_PROGRESS", "COMPLETED"].includes(r.status),
    ).length;
    const noSupply = items.filter((r) => r.status === "NO_DRIVER_AVAILABLE").length;
    const totalWaves = items.reduce((s, r) => s + (r.dispatchWaves || 0), 0);
    return {
      total,
      fulfilled,
      noSupply,
      avgWaves: items.length > 0 ? (totalWaves / items.length).toFixed(1) : "0",
    };
  }, [items, total]);

  const columns: Column<AdminRequirementOverviewItem>[] = [
    {
      key: "id",
      header: "REQUIREMENT / REPORTING",
      sortable: true,
      sortValue: (r) => r.createdAt,
      render: (r) => (
        <div>
          <div className="text-mono font-bold text-brand text-xs">
            #{r.id.slice(0, 8).toUpperCase()}
          </div>
          <div className="text-xs text-muted">
            {new Date(r.reportingTime).toLocaleString("en-IN", {
              dateStyle: "short",
              timeStyle: "short",
            })}
          </div>
        </div>
      ),
    },
    {
      key: "clientName",
      header: "CLIENT / SOURCE",
      sortable: true,
      sortValue: (r) => r.clientName,
      render: (r) => (
        <div>
          <div className="font-semibold text-primary text-xs">{r.clientName}</div>
          <div className="text-xs text-muted">
            {r.clientKind} · {r.vehicleType}
          </div>
        </div>
      ),
    },
    {
      key: "pickupAddress",
      header: "CORRIDOR",
      render: (r) => (
        <div className="text-xs text-secondary" style={{ maxWidth: "240px" }}>
          <div className="truncate text-primary font-medium">
            {r.pickupAddress.split(",")[0]} → {r.dropAddress.split(",")[0]}
          </div>
          <div className="text-muted">
            Waves: {r.dispatchWaves} · Offers: {r.offerSummary.accepted} acc /{" "}
            {r.offerSummary.declined} dec
          </div>
        </div>
      ),
    },
    {
      key: "quantity",
      header: "FILL",
      align: "center",
      sortable: true,
      sortValue: (r) => r.assignedQuantity,
      render: (r) => (
        <span className="text-xs font-bold text-primary">
          {r.assignedQuantity} / {r.quantity}
        </span>
      ),
    },
    {
      key: "status",
      header: "STATUS",
      sortable: true,
      sortValue: (r) => r.status,
      render: (r) => <StatusBadge status={r.status} size="sm" />,
    },
    {
      key: "totalAmount",
      header: "VALUE",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalAmount,
      render: (r) => (
        <span className="font-semibold text-primary text-xs">
          {formatINR(r.totalAmount)}
        </span>
      ),
    },
  ];

  return (
    <main className="admin-page">
      <PageHeader
        title="Requirements & Sourcing"
        subtitle="Track vendor and corporate cab demands, dispatch wave escalation, offer acceptance funnels, and supply shortages."
        liveStatus="Dispatch Sourcing Live"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadRequirements()}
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
            <Button variant="outline" size="sm" onClick={() => void loadRequirements()}>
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
            label: "Total Requirements",
            value: metrics.total.toLocaleString("en-IN"),
            subtext: "Matching active filter",
            icon: <ClipboardList size={16} color="var(--text-brand)" />,
            tone: "primary",
          },
          {
            id: "fulfilled",
            label: "Fulfilled / Active",
            value: metrics.fulfilled.toLocaleString("en-IN"),
            subtext: "Cabs assigned & confirmed",
            icon: <CheckCircle2 size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "nosupply",
            label: "No Driver Available",
            value: metrics.noSupply.toLocaleString("en-IN"),
            subtext: "Supply-exhausted demand alerts",
            icon: <AlertTriangle size={16} color="var(--color-danger)" />,
            tone: "danger",
          },
          {
            id: "waves",
            label: "Avg Dispatch Waves",
            value: metrics.avgWaves,
            subtext: "Waves per sourcing requirement",
            icon: <Radio size={16} color="var(--color-info)" />,
            tone: "info",
          },
        ]}
      />

      <FilterBar
        tabs={REQ_STATUS_TABS}
        activeTab={statusFilter}
        onTabChange={setStatusFilter}
        searchQuery={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search ID, client, pickup, or drop..."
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
        data={items}
        keyExtractor={(r) => r.id}
        loading={loading}
        onRowClick={(r) => setSelected(r)}
        emptyTitle="No matching requirements"
        emptySubtitle="Adjust requirement status or search terms to inspect demand."
      />

      <Drawer
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title={
          selected
            ? `Requirement #${selected.id.slice(0, 8).toUpperCase()}`
            : "Requirement Details"
        }
        subtitle={
          selected
            ? `${selected.clientName} (${selected.clientKind}) · ${selected.vehicleType}`
            : ""
        }
      >
        {selected && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="p-4 rounded-md bg-card-elevated border border-subtle flex items-center justify-between">
              <StatusBadge status={selected.status} />
              <div className="text-right">
                <div className="text-muted">Estimated Client Amount</div>
                <div className="text-base font-bold text-primary">
                  {formatINR(selected.totalAmount)}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
              <div className="font-bold uppercase text-muted flex items-center gap-1.5">
                <Building2 size={13} className="text-brand" />
                <span>Route &amp; Fulfillment Summary</span>
              </div>
              <div className="text-secondary">
                <strong className="text-primary">Pickup:</strong> {selected.pickupAddress}
              </div>
              <div className="text-secondary">
                <strong className="text-primary">Drop:</strong> {selected.dropAddress}
              </div>
              <div className="flex justify-between pt-2 border-t border-subtle">
                <span className="text-muted">Assigned Cabs:</span>
                <strong className="text-primary">
                  {selected.assignedQuantity} / {selected.quantity}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Dispatch Waves Triggered:</span>
                <strong className="text-brand">{selected.dispatchWaves}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Offers Funnel:</span>
                <span className="text-secondary">
                  {selected.offerSummary.accepted} Accepted · {selected.offerSummary.declined} Declined ·{" "}
                  {selected.offerSummary.expired} Expired · {selected.offerSummary.sent} Pending
                </span>
              </div>
            </div>

            {selected.dispatchWavesList && selected.dispatchWavesList.length > 0 && (
              <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
                <div className="font-bold uppercase text-muted border-b border-subtle pb-2">
                  Dispatch Wave Breakdown ({selected.dispatchWavesList.length})
                </div>
                {selected.dispatchWavesList.map((w) => (
                  <div
                    key={w.id}
                    className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
                  >
                    <div>
                      <strong className="text-primary">Wave #{w.waveNumber}</strong>
                      <span className="text-muted ml-2 tabular-nums">
                        {w.radiusKm != null ? `${w.radiusKm} km · ` : ""}
                        {w.candidatesFound} candidates · {w.offersSent} offers
                      </span>
                    </div>
                    <StatusBadge status={w.outcome || "COMPLETED"} size="sm" />
                  </div>
                ))}
              </div>
            )}

            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
              <div className="font-bold uppercase text-muted border-b border-subtle pb-2">
                Linked Trips ({selected.trips.length})
              </div>
              {selected.trips.length === 0 ? (
                <div className="text-muted">No trips created from this requirement yet.</div>
              ) : (
                selected.trips.map((t) => (
                  <div
                    key={t.id}
                    className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-mono font-bold text-brand">
                        #{t.id.slice(0, 8).toUpperCase()}
                      </div>
                      <div className="text-muted">
                        {t.driverName || "Driver"} · {t.vehiclePlate || "No plate"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={t.status} size="sm" />
                      <Link href="/trips" className="text-brand font-semibold">
                        View →
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Drawer>
    </main>
  );
}
