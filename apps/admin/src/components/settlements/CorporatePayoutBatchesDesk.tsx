"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  FileCheck2,
  RefreshCw,
  Send,
  ShieldAlert,
} from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type {
  CorporatePayoutBatch,
  CorporatePayoutBatchListItem,
  CorporatePayoutReconciliation,
} from "../../lib/api/types";
import {
  Button,
  DataTable,
  Drawer,
  FeedbackBanner,
  FilterBar,
  KpiStrip,
  StatusBadge,
  type Column,
} from "../common";

const formatPaise = (paise?: string | number | null) => {
  const num = Number(paise || 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
};

const BATCH_TABS = [
  { id: "ALL", label: "All Batches" },
  { id: "DRAFT", label: "Draft / Awaiting Checker" },
  { id: "APPROVED", label: "Approved" },
  { id: "PROCESSING", label: "Processing" },
  { id: "PAID", label: "Paid" },
  { id: "FAILED", label: "Failed" },
];

export const CorporatePayoutBatchesDesk: React.FC = () => {
  const defaultTo = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const defaultFrom = useMemo(
    () => new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
    [],
  );
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
  const [batches, setBatches] = useState<CorporatePayoutBatchListItem[]>([]);
  const [reconciliation, setReconciliation] =
    useState<CorporatePayoutReconciliation | null>(null);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [selectedBatch, setSelectedBatch] = useState<CorporatePayoutBatch | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const loadBatches = useCallback(async () => {
    setLoading(true);
    try {
      const from = fromDate || defaultFrom;
      const to = toDate || defaultTo;
      const [batchRes, reconRes] = await Promise.all([
        adminApi.listCorporatePayoutBatches({
          status: statusFilter !== "ALL" ? statusFilter : undefined,
          limit: 50,
        }),
        adminApi.getCorporatePayoutReconciliation(from, to).catch(() => null),
      ]);
      setBatches(batchRes.items || []);
      setReconciliation(reconRes);
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to load Corporate Payout Batches.",
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, fromDate, toDate, defaultFrom, defaultTo]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const openBatch = async (id: string) => {
    setDetailLoading(true);
    try {
      const detail = await adminApi.getCorporatePayoutBatch(id);
      setSelectedBatch(detail);
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Unable to load batch payout lines.",
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleApproveBatch = async (id: string) => {
    setActionLoading(true);
    try {
      const updated = await adminApi.approveCorporatePayoutBatch(id);
      setSelectedBatch(updated);
      setAlert({
        type: "success",
        message: `Batch ${updated.batchNumber} approved by checker.`,
      });
      await loadBatches();
    } catch (err: any) {
      setAlert({
        type: "error",
        message:
          err?.message ||
          "Checker approval failed (maker cannot self-approve a batch).",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleSubmitBatch = async (id: string) => {
    setActionLoading(true);
    try {
      const res = await adminApi.submitCorporatePayoutBatch(id);
      setSelectedBatch(res);
      setAlert({
        type: "success",
        message: `Submitted ${res.submitted?.length ?? 0} driver payout instruction(s) to provider.`,
      });
      await loadBatches();
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Provider batch submission failed.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const toTs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
    return batches.filter((b) => {
      const createdTs = new Date(b.createdAt).getTime();
      if (fromTs !== null && !Number.isNaN(createdTs) && createdTs < fromTs) {
        return false;
      }
      if (toTs !== null && !Number.isNaN(createdTs) && createdTs > toTs) {
        return false;
      }
      if (!q) return true;
      return (
        b.batchNumber.toLowerCase().includes(q) ||
        (b.provider || "").toLowerCase().includes(q)
      );
    });
  }, [batches, search, fromDate, toDate]);

  const metrics = useMemo(() => {
    const totalNet = batches.reduce(
      (s, b) => s + Number(b.netPayoutPaise || 0) / 100,
      0,
    );
    const readySubmit = batches.filter((b) => b.status === "APPROVED").length;
    const mismatchCount = reconciliation
      ? reconciliation.mismatches.length + reconciliation.unmatchedConfirmations.length
      : 0;
    return {
      count: batches.length,
      totalNet,
      readySubmit,
      mismatchCount,
    };
  }, [batches, reconciliation]);

  const columns: Column<CorporatePayoutBatchListItem>[] = [
    {
      key: "batchNumber",
      header: "BATCH NUMBER",
      sortable: true,
      sortValue: (b) => b.createdAt,
      render: (b) => (
        <div>
          <div className="text-mono font-bold text-brand text-xs">
            {b.batchNumber}
          </div>
          <div className="text-xs text-muted">
            {new Date(b.createdAt).toLocaleDateString("en-IN")}
          </div>
        </div>
      ),
    },
    {
      key: "totalDrivers",
      header: "DRIVERS / ROUTES",
      render: (b) => (
        <span className="text-xs text-primary">
          <strong>{b.totalDrivers}</strong> drivers · {b.totalRoutes} routes
        </span>
      ),
    },
    {
      key: "grossPaise",
      header: "GROSS / TDS",
      align: "right",
      render: (b) => (
        <div className="text-xs">
          <div className="text-primary">{formatPaise(b.grossPaise)}</div>
          <div className="text-muted">TDS: {formatPaise(b.tdsPaise)}</div>
        </div>
      ),
    },
    {
      key: "netPayoutPaise",
      header: "NET PAYOUT",
      align: "right",
      sortable: true,
      sortValue: (b) => Number(b.netPayoutPaise || 0),
      render: (b) => (
        <span className="font-bold text-success text-xs">
          {formatPaise(b.netPayoutPaise)}
        </span>
      ),
    },
    {
      key: "status",
      header: "STATUS",
      sortable: true,
      sortValue: (b) => b.status,
      render: (b) => <StatusBadge status={b.status} size="sm" />,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      <KpiStrip
        columns={4}
        items={[
          {
            id: "batches",
            label: "Corporate Payout Batches",
            value: metrics.count,
            subtext: "TDS-deducted ETS driver batches",
            icon: <FileCheck2 size={16} color="var(--text-brand)" />,
            tone: "primary",
          },
          {
            id: "net",
            label: "Total Net Batch Volume",
            value: `₹${Math.round(metrics.totalNet).toLocaleString("en-IN")}`,
            subtext: "Payable after TDS",
            icon: <CreditCard size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "approved",
            label: "Ready for Provider",
            value: metrics.readySubmit,
            subtext: "Approved batches awaiting submission",
            icon: <CheckCircle2 size={16} color="var(--color-info)" />,
            tone: "info",
          },
          {
            id: "recon",
            label: "30d Recon Mismatches",
            value: metrics.mismatchCount,
            subtext: reconciliation?.clean
              ? "Clean provider reconciliation"
              : "Check unmatched webhook callbacks",
            icon: <ShieldAlert size={16} color="var(--color-warning)" />,
            tone: metrics.mismatchCount > 0 ? "danger" : "warning",
          },
        ]}
      />

      <FilterBar
        tabs={BATCH_TABS}
        activeTab={statusFilter}
        onTabChange={setStatusFilter}
        searchQuery={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search batch number or payout provider..."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted flex items-center gap-1.5">
              <span>From</span>
              <input
                type="date"
                className="form-input"
                style={{ width: "auto", padding: "0.35rem 0.5rem" }}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="Filter corporate payout batches from date"
              />
            </label>
            <label className="text-xs text-muted flex items-center gap-1.5">
              <span>To</span>
              <input
                type="date"
                className="form-input"
                style={{ width: "auto", padding: "0.35rem 0.5rem" }}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="Filter corporate payout batches to date"
              />
            </label>
            {(statusFilter !== "ALL" || search || fromDate !== defaultFrom || toDate !== defaultTo) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatusFilter("ALL");
                  setSearch("");
                  setFromDate(defaultFrom);
                  setToDate(defaultTo);
                }}
              >
                Reset
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadBatches()}
              leftIcon={<RefreshCw size={13} />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      <DataTable
        columns={columns}
        data={filteredBatches}
        keyExtractor={(b) => b.id}
        loading={loading}
        onRowClick={(b) => void openBatch(b.id)}
        emptyTitle="No corporate payout batches"
        emptySubtitle="ETS driver payout batches generated from corporate billing appear here."
      />

      <Drawer
        isOpen={!!selectedBatch || detailLoading}
        onClose={() => setSelectedBatch(null)}
        title={
          selectedBatch
            ? `Corporate Batch ${selectedBatch.batchNumber}`
            : "Loading Batch..."
        }
        subtitle={
          selectedBatch
            ? `${selectedBatch.totalDrivers} drivers · Net ${formatPaise(selectedBatch.netPayoutPaise)}`
            : ""
        }
        width="640px"
        footer={
          selectedBatch && (
            <div className="flex gap-2 justify-end w-full">
              {selectedBatch.status === "DRAFT" && (
                <Button
                  variant="secondary"
                  size="sm"
                  isLoading={actionLoading}
                  onClick={() => void handleApproveBatch(selectedBatch.id)}
                  leftIcon={<CheckCircle2 size={14} />}
                >
                  Approve Batch (Checker)
                </Button>
              )}
              {selectedBatch.status === "APPROVED" && (
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={actionLoading}
                  onClick={() => void handleSubmitBatch(selectedBatch.id)}
                  leftIcon={<Send size={14} />}
                >
                  Submit to Payout Provider
                </Button>
              )}
            </div>
          )
        }
      >
        {detailLoading ? (
          <div className="p-4 text-sm text-muted">Loading driver payout instructions...</div>
        ) : (
          selectedBatch && (
            <div className="flex flex-col gap-3 text-xs">
              <div className="p-3.5 rounded-md bg-card-elevated border border-subtle flex justify-between items-center">
                <StatusBadge status={selectedBatch.status} />
                <div className="text-right">
                  <div className="text-muted">Gross / TDS / Net</div>
                  <div className="font-bold text-primary">
                    {formatPaise(selectedBatch.grossPaise)} −{" "}
                    {formatPaise(selectedBatch.tdsPaise)} ={" "}
                    <span className="text-success">
                      {formatPaise(selectedBatch.netPayoutPaise)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
                {(selectedBatch.payouts || []).map((row) => (
                  <div
                    key={row.id}
                    className="p-3 rounded-sm bg-card border border-subtle flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-primary">
                        {row.driver?.fullName || row.driverId.slice(0, 8)} ·{" "}
                        <span className="text-muted">{row.kind}</span>
                      </div>
                      <div className="text-muted">
                        Attempts: {row.attemptCount}
                        {row.providerReference ? ` · Ref: ${row.providerReference}` : ""}
                        {row.failureReason ? ` · Err: ${row.failureReason}` : ""}
                      </div>
                    </div>
                    <div className="text-right flex flex-col items-end gap-1">
                      <span className="font-bold text-primary">
                        {formatPaise(row.netPaise)}
                      </span>
                      <StatusBadge status={row.status} size="sm" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        )}
      </Drawer>
    </div>
  );
};
