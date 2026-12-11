"use client";

import React, { Suspense, useEffect, useState, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Clock, CreditCard, RotateCcw, ShieldCheck, Route } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import {
  SettlementListItem,
  PayoutTripBreakdownItem,
} from "../../lib/api/types";
import {
  PageHeader,
  KpiStrip,
  SegmentedTabs,
  FilterBar,
  DataTable,
  StatusBadge,
  Button,
  Drawer,
  ErrorState,
  FeedbackBanner,
  ConfirmDialog,
  Input,
  Textarea,
} from "../../components/common";
import { FleetPayoutsDesk } from "../../components/fleet/FleetPayoutsDesk";
import { CorporatePayoutBatchesDesk } from "../../components/settlements/CorporatePayoutBatchesDesk";
import { BankVerificationLedgerTab } from "../../components/settlements/BankVerificationLedgerTab";
import { SyncHealthRecoveryStrip } from "../../components/finance/SyncHealthRecoveryStrip";

const STATUS_TABS = [
  { id: "ALL", label: "All Payroll" },
  { id: "PENDING", label: "Pending" },
  { id: "PROCESSING", label: "Processing" },
  { id: "SETTLED", label: "Settled" },
  { id: "FAILED", label: "Failed / Refunded" },
  { id: "CANCELLED", label: "Cancelled" },
];

const SETTLEMENT_DESK_TABS = [
  { id: "DRIVER", label: "Driver Withdrawals" },
  { id: "FLEET", label: "Fleet Owner Payouts" },
  { id: "CORPORATE_BATCHES", label: "Corporate Payout Batches" },
  { id: "BANK_LEDGER", label: "Bank Verification Ledger" },
];

const SETTLEMENT_CONTEXT_TITLES: Record<string, string> = {
  driver: "Drivers · Settlements & Payouts",
  fleet: "Fleet · Settlements & Payouts",
};

function SettlementsPageContent() {
  const searchParams = useSearchParams();
  const contextParam = searchParams.get("context");
  const [deskScope, setDeskScope] = useState<
    "DRIVER" | "FLEET" | "CORPORATE_BATCHES" | "BANK_LEDGER"
  >(
    contextParam === "fleet" ? "FLEET" : "DRIVER",
  );

  useEffect(() => {
    if (contextParam === "fleet") {
      setDeskScope("FLEET");
    } else if (contextParam === "driver") {
      setDeskScope("DRIVER");
    }
  }, [contextParam]);

  const [activeTab, setActiveTab] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [settlements, setSettlements] = useState<SettlementListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedSettlement, setSelectedSettlement] =
    useState<SettlementListItem | null>(null);
  const [settlementTrips, setSettlementTrips] = useState<
    PayoutTripBreakdownItem[]
  >([]);
  const [tripsLoading, setTripsLoading] = useState(false);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [actionType, setActionType] = useState<"SETTLED" | "FAILED" | null>(
    null,
  );
  const [transactionRef, setTransactionRef] = useState("");
  const [failureReason, setFailureReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [bankReviewLoading, setBankReviewLoading] = useState(false);
  const [bankReviewReason, setBankReviewReason] = useState("");
  const [confirmActionOpen, setConfirmActionOpen] = useState(false);
  const [alert, setAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (deskScope === "DRIVER") {
      loadSettlements("ALL");
    }
  }, [deskScope]);

  useEffect(() => {
    if (!selectedSettlement) {
      setSettlementTrips([]);
      setTripsError(null);
      return;
    }
    let active = true;
    setTripsLoading(true);
    setTripsError(null);
    adminApi
      .getSettlementTrips(selectedSettlement.id)
      .then((res) => {
        if (!active) return;
        setSettlementTrips(res.trips || []);
      })
      .catch((err: any) => {
        if (!active) return;
        setTripsError(err?.message || "Failed to load trip-wise earnings");
        setSettlementTrips([]);
      })
      .finally(() => {
        if (active) setTripsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSettlement]);

  async function loadSettlements(status: string) {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await adminApi.getSettlements(status);
      setSettlements(data);
    } catch (err: any) {
      const msg = err?.message || "Failed to load payroll settlements";
      setLoadError(msg);
      setAlert({
        type: "error",
        message: msg,
      });
      setSettlements([]);
    } finally {
      setLoading(false);
    }
  }

  const contextScopedSettlements = useMemo(() => {
    if (contextParam !== "driver" && contextParam !== "fleet") {
      return settlements;
    }
    const target = contextParam.toUpperCase();
    const hasEntityMeta = settlements.some(
      (s: any) => s.entityType || s.settlementType || s.fleetId,
    );
    if (!hasEntityMeta) return settlements;
    return settlements.filter((s: any) => {
      const et = String(s.entityType || s.settlementType || "").toUpperCase();
      if (target === "FLEET") return et === "FLEET" || Boolean(s.fleetId);
      return et === "DRIVER" || (!s.fleetId && et !== "FLEET");
    });
  }, [settlements, contextParam]);

  // Filter settlements by status, date range, and search query
  const filteredSettlements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const fromTs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const toTs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;

    return contextScopedSettlements.filter((s) => {
      if (activeTab !== "ALL" && s.status !== activeTab) return false;
      const createdTs = new Date(s.createdAt).getTime();
      if (fromTs !== null && !Number.isNaN(createdTs) && createdTs < fromTs) {
        return false;
      }
      if (toTs !== null && !Number.isNaN(createdTs) && createdTs > toTs) {
        return false;
      }
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.driverName?.toLowerCase().includes(q) ||
        s.bankAccountName?.toLowerCase().includes(q) ||
        s.bankIfsc?.toLowerCase().includes(q) ||
        s.transactionRef?.toLowerCase().includes(q)
      );
    });
  }, [contextScopedSettlements, activeTab, fromDate, toDate, searchQuery]);

  // Settlement KPI calculations
  const metrics = useMemo(() => {
    const pending = contextScopedSettlements.filter((s) => s.status === "PENDING");
    const settled = contextScopedSettlements.filter((s) => s.status === "SETTLED");
    const failed = contextScopedSettlements.filter((s) => s.status === "FAILED");

    const pendingTotal = pending.reduce(
      (sum, s) => sum + (Number(s.amount) || 0),
      0,
    );
    const settledTotal = settled.reduce(
      (sum, s) => sum + (Number(s.amount) || 0),
      0,
    );

    return {
      pendingCount: pending.length,
      pendingTotal,
      settledCount: settled.length,
      settledTotal,
      failedCount: failed.length,
    };
  }, [contextScopedSettlements]);

  function requestActionConfirm() {
    if (!selectedSettlement || !actionType) return;
    if (
      actionType === "SETTLED" &&
      selectedSettlement.bankVerificationStatus !== "VERIFIED"
    ) {
      setAlert({
        type: "error",
        message:
          "Manually verify the driver bank details before marking this payout as paid.",
      });
      return;
    }
    if (actionType === "SETTLED" && !transactionRef.trim()) {
      setAlert({
        type: "error",
        message: "Bank UTR / Transaction Reference is required to settle.",
      });
      return;
    }
    if (actionType === "FAILED" && !failureReason.trim()) {
      setAlert({ type: "error", message: "Failure reason is required." });
      return;
    }
    setConfirmActionOpen(true);
  }

  async function handleBankReview(status: "VERIFIED" | "REJECTED") {
    if (!selectedSettlement) return;
    if (status === "REJECTED" && !bankReviewReason.trim()) {
      setAlert({
        type: "error",
        message: "A reason is required when rejecting bank details.",
      });
      return;
    }

    setBankReviewLoading(true);
    try {
      const result = await adminApi.reviewSettlementBank(
        selectedSettlement.id,
        {
          status,
          ...(status === "REJECTED" ? { reason: bankReviewReason.trim() } : {}),
        },
      );
      setSelectedSettlement({
        ...selectedSettlement,
        bankVerificationStatus: result.bankVerificationStatus,
      });
      setBankReviewReason("");
      setAlert({
        type: "success",
        message:
          status === "VERIFIED"
            ? "Bank details verified. This payout can now be marked as paid after transfer."
            : "Bank details rejected. The driver has been notified.",
      });
      await loadSettlements("ALL");
    } catch (err: any) {
      setAlert({ type: "error", message: err.message || "Bank review failed" });
    } finally {
      setBankReviewLoading(false);
    }
  }

  async function handleExecuteAction() {
    if (!selectedSettlement || !actionType) return;
    setActionLoading(true);

    try {
      if (actionType === "SETTLED") {
        if (!transactionRef.trim()) {
          setAlert({
            type: "error",
            message: "Bank UTR / Transaction Reference is required to settle.",
          });
          setActionLoading(false);
          return;
        }
        await adminApi.processSettlement(selectedSettlement.id, {
          status: "SETTLED",
          transactionRef,
        });
        setAlert({
          type: "success",
          message: `Payout of ₹${selectedSettlement.amount.toLocaleString("en-IN")} successfully marked SETTLED with UTR: ${transactionRef}`,
        });
      } else if (actionType === "FAILED") {
        if (!failureReason.trim()) {
          setAlert({ type: "error", message: "Failure reason is required." });
          setActionLoading(false);
          return;
        }
        await adminApi.processSettlement(selectedSettlement.id, {
          status: "FAILED",
          failureReason,
        });
        setAlert({
          type: "success",
          message: `Settlement marked FAILED. Funds of ₹${selectedSettlement.amount.toLocaleString("en-IN")} have been automatically refunded back to driver's wallet.`,
        });
      }

      setConfirmActionOpen(false);
      setSelectedSettlement(null);
      setActionType(null);
      loadSettlements("ALL");
    } catch (err: any) {
      setAlert({ type: "error", message: err.message || "Operation failed" });
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <main className="admin-page">
      {/* Alert Banner */}
      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      {/* Page Header */}
      <PageHeader
        title={(contextParam && SETTLEMENT_CONTEXT_TITLES[contextParam]) || "On-Demand Withdrawals & Payouts"}
        subtitle={
          deskScope === "FLEET"
            ? "Review Fleet Owner payout requests, verify cumulative trip settlements, approve, settle with remittance notes, or reject with reason"
            : "Review withdrawal requests, verify beneficiary banking details, authorize disbursals with UTR reference, and audit automated refund rollbacks"
        }
        liveStatus="Bank Gateway Synchronized"
      />

      <SyncHealthRecoveryStrip
        onFeedback={setAlert}
        onRetried={() =>
          deskScope === "DRIVER"
            ? loadSettlements("ALL")
            : Promise.resolve()
        }
      />

      {!contextParam && (
        <div style={{ marginBottom: "1rem" }}>
          <SegmentedTabs
            tabs={SETTLEMENT_DESK_TABS}
            activeTab={deskScope}
            onChange={(tab) =>
              setDeskScope(
                tab as "DRIVER" | "FLEET" | "CORPORATE_BATCHES" | "BANK_LEDGER",
              )
            }
          />
        </div>
      )}

      {deskScope === "FLEET" ? (
        <FleetPayoutsDesk />
      ) : deskScope === "CORPORATE_BATCHES" ? (
        <CorporatePayoutBatchesDesk />
      ) : deskScope === "BANK_LEDGER" ? (
        <BankVerificationLedgerTab />
      ) : (
        <>
          {/* Settlement Metrics KPI Grid */}
      <KpiStrip
        columns={3}
        items={[
          {
            id: "pending",
            label: "Pending Payouts",
            value: metrics.pendingCount,
            subtext: `₹ ${metrics.pendingTotal.toLocaleString("en-IN")} awaiting authorization`,
            icon: <Clock size={16} color="var(--color-warning)" />,
            tone: "warning",
          },
          {
            id: "settled",
            label: "Settled Disbursals",
            value: metrics.settledCount,
            subtext: `₹ ${metrics.settledTotal.toLocaleString("en-IN")} successfully wired`,
            icon: <CreditCard size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "failed",
            label: "Failed / Rollbacks",
            value: metrics.failedCount,
            subtext: "Refunded to driver wallets",
            icon: <RotateCcw size={16} color="var(--color-danger)" />,
            tone: "danger",
          },
        ]}
      />

      {/* Filter Bar */}
      <FilterBar
        extraFilters={
          <label className="text-xs text-muted flex items-center gap-1.5">
            <span>Status</span>
            <select
              className="form-select"
              style={{ width: "auto", padding: "0.35rem 0.5rem" }}
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value)}
              aria-label="Filter settlements by status"
            >
              {STATUS_TABS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                  {t.id === "ALL"
                    ? ` (${contextScopedSettlements.length})`
                    : ` (${
                        contextScopedSettlements.filter(
                          (s) => s.status === t.id,
                        ).length
                      })`}
                </option>
              ))}
            </select>
          </label>
        }
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search by ID, driver name, IFSC, or UTR..."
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
                aria-label="Filter settlements from date"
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
                aria-label="Filter settlements to date"
              />
            </label>
            {(activeTab !== "ALL" ||
              searchQuery.trim() !== "" ||
              fromDate !== "" ||
              toDate !== "") && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setActiveTab("ALL");
                  setSearchQuery("");
                  setFromDate("");
                  setToDate("");
                }}
              >
                Reset
              </Button>
            )}
          </div>
        }
      />

      {/* Settlements DataTable */}
      {loadError ? (
        <ErrorState
          message={loadError}
          onRetry={() => void loadSettlements("ALL")}
        />
      ) : (
      <DataTable
        columns={[
          {
            header: "SETTLEMENT ID",
            accessor: (s) => (
              <div>
                <div className="text-mono font-bold text-brand text-base">
                  #{s.id.slice(0, 10)}
                </div>
                <div className="text-sm text-muted mt-compact">
                  Requested {new Date(s.createdAt).toLocaleDateString()}
                </div>
              </div>
            ),
          },
          {
            header: "DRIVER INFO",
            accessor: (s) => (
              <div>
                <div className="font-semibold text-primary text-body-sm">
                  {s.driverName || "Driver"}
                </div>
                <div className="text-sm text-muted text-mono mt-micro">
                  ID: {s.driverId?.slice(0, 12)}
                </div>
              </div>
            ),
          },
          {
            header: "PAYOUT AMOUNT",
            accessor: (s) => (
              <div
                className="font-bold text-success"
                style={{ fontSize: "0.88rem" }}
              >
                ₹ {Number(s.amount).toLocaleString("en-IN")}
              </div>
            ),
          },
          {
            header: "BANK ACCOUNT & IFSC",
            accessor: (s) => (
              <div>
                <div className="font-medium text-primary text-base">
                  {s.bankAccountName || "Account Holder"}
                </div>
                <div className="text-sm text-muted text-mono mt-micro">
                  {s.bankAccountNumber} •{" "}
                  <span className="text-secondary">{s.bankIfsc}</span>
                </div>
              </div>
            ),
          },
          {
            header: "STATUS",
            accessor: (s) => <StatusBadge status={s.status} />,
          },
          {
            header: "PAYMENT PROOF (UTR)",
            accessor: (s) => (
              <span
                className="text-mono text-base"
                style={{
                  color: s.transactionRef
                    ? "var(--text-primary)"
                    : "var(--text-muted)",
                }}
              >
                {s.transactionRef || "—"}
              </span>
            ),
          },
          {
            header: "ACTIONS",
            align: "right",
            accessor: (s) => (
              <div className="flex justify-end gap-2">
                {s.status === "PENDING" ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSettlement(s);
                      setActionType(null);
                      setTransactionRef("");
                      setFailureReason("");
                    }}
                  >
                    Process Payout →
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSettlement(s);
                      setActionType(null);
                    }}
                  >
                    Inspect Dossier
                  </Button>
                )}
              </div>
            ),
          },
        ]}
        data={filteredSettlements}
        keyExtractor={(s) => s.id}
        loading={loading}
        onRowClick={(s) => {
          setSelectedSettlement(s);
          setActionType(null);
          setTransactionRef("");
          setFailureReason("");
        }}
        emptyTitle="No settlements found"
        emptySubtitle={`No withdrawal settlements matching filter "${activeTab}".`}
      />
      )}

      {/* Slide-out Settlement Drawer */}
      <Drawer
        isOpen={!!selectedSettlement}
        onClose={() => {
          setSelectedSettlement(null);
          setActionType(null);
        }}
        title={
          selectedSettlement
            ? `Payout Dossier: ₹${Number(selectedSettlement.amount).toLocaleString("en-IN")}`
            : "Payout Dossier"
        }
        subtitle={
          selectedSettlement ? `Settlement ID #${selectedSettlement.id}` : ""
        }
        footer={
          selectedSettlement && selectedSettlement.status === "PENDING" ? (
            actionType ? (
              <div className="flex gap-3 w-full justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setActionType(null)}
                  disabled={actionLoading}
                >
                  Back
                </Button>
                <Button
                  variant={actionType === "SETTLED" ? "success" : "danger"}
                  size="sm"
                  onClick={requestActionConfirm}
                  loading={actionLoading}
                >
                  Confirm {actionType === "SETTLED" ? "Settlement" : "Rollback"}
                </Button>
              </div>
            ) : (
              <div className="flex gap-3 w-full justify-end">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setActionType("FAILED")}
                >
                  Mark as Failed (Refund)
                </Button>
                <Button
                  variant="success"
                  size="sm"
                  onClick={() => setActionType("SETTLED")}
                >
                  Mark as Settled
                </Button>
              </div>
            )
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedSettlement(null)}
            >
              Close Dossier
            </Button>
          )
        }
      >
        {selectedSettlement && (
          <div className="flex flex-col gap-5">
            {/* Status Summary Banner */}
            <div className="p-4 rounded-md bg-card-elevated border border-subtle flex justify-between items-center">
              <div>
                <div className="text-sm text-muted">Status</div>
                <div className="mt-1">
                  <StatusBadge status={selectedSettlement.status} />
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm text-muted">Amount Payable</div>
                <div
                  className="font-bold text-success mt-micro"
                  style={{ fontSize: "1.375rem" }}
                >
                  ₹{" "}
                  {Number(selectedSettlement.amount).toLocaleString("en-IN")}
                </div>
              </div>
            </div>

            {/* Bank Details Card */}
            <div
              className="p-5 rounded-md bg-card border border-subtle flex flex-col"
              style={{ gap: "0.875rem" }}
            >
              <div className="text-base font-semibold text-primary border-b border-subtle pb-2">
                Beneficiary Banking Profile
              </div>
              <div className="flex justify-between text-base">
                <span className="text-muted">Account Holder:</span>
                <span className="font-semibold text-primary">
                  {selectedSettlement.bankAccountName}
                </span>
              </div>
              <div className="flex justify-between text-base">
                <span className="text-muted">Account Number:</span>
                <span className="text-mono font-semibold text-primary">
                  {selectedSettlement.bankAccountNumber}
                </span>
              </div>
              <div className="flex justify-between text-base">
                <span className="text-muted">Bank IFSC Code:</span>
                <span className="text-mono font-semibold text-brand">
                  {selectedSettlement.bankIfsc}
                </span>
              </div>
              <div className="flex justify-between text-base">
                <span className="text-muted">Bank Name:</span>
                <span className="text-primary">
                  {selectedSettlement.bankName || "—"}
                </span>
              </div>
              <div className="flex justify-between text-base">
                <span className="text-muted">Bank Verification:</span>
                <span className="text-primary font-medium">
                  {selectedSettlement.bankVerificationStatus || "NOT_SUBMITTED"}
                </span>
              </div>
              {selectedSettlement.bankVerificationStatus !== "VERIFIED" && (
                <div className="flex flex-col gap-2 pt-2 border-t border-subtle">
                  <Input
                    size="sm"
                    value={bankReviewReason}
                    onChange={(event) =>
                      setBankReviewReason(event.target.value)
                    }
                    placeholder="Reason if rejecting bank details (required for rejection)"
                    aria-label="Bank review rejection reason"
                  />
                  <div className="flex gap-2 justify-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={bankReviewLoading}
                      onClick={() => handleBankReview("REJECTED")}
                    >
                      Reject Bank Details
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={bankReviewLoading}
                      onClick={() => handleBankReview("VERIFIED")}
                    >
                      Verify Bank Details
                    </Button>
                  </div>
                </div>
              )}
              <div className="flex justify-between text-base">
                <span className="text-muted">Driver ID:</span>
                <span className="text-mono text-secondary">
                  {selectedSettlement.driverId}
                </span>
              </div>
              <div className="flex justify-between text-base">
                <span className="text-muted">Requested On:</span>
                <span className="text-primary">
                  {new Date(selectedSettlement.createdAt).toLocaleString()}
                </span>
              </div>
              {selectedSettlement.transactionRef && (
                <div className="flex justify-between text-base">
                  <span className="text-muted">Bank UTR / Ref:</span>
                  <span className="text-mono font-bold text-success">
                    {selectedSettlement.transactionRef}
                  </span>
                </div>
              )}
            </div>

            {/* Itemized Trip-wise Earnings Breakdown (Doc 2 §4) */}
            <div
              className="p-5 rounded-md bg-card border border-subtle flex flex-col"
              style={{ gap: "0.75rem" }}
            >
              <div className="flex items-center justify-between border-b border-subtle pb-2">
                <div className="text-base font-semibold text-primary flex items-center gap-2">
                  <Route size={16} className="text-brand" />
                  <span>Trip-Wise Earnings Breakdown</span>
                </div>
                <span className="text-xs text-muted">
                  {tripsLoading
                    ? "Loading..."
                    : `${settlementTrips.length} completed trip${settlementTrips.length === 1 ? "" : "s"}`}
                </span>
              </div>

              {tripsLoading ? (
                <div className="text-sm text-muted py-3">
                  Loading itemized trip breakdown...
                </div>
              ) : tripsError ? (
                <div className="text-sm text-danger py-2">{tripsError}</div>
              ) : settlementTrips.length === 0 ? (
                <div className="text-sm text-muted py-2">
                  No completed trip ledger items recorded before this payout request.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {settlementTrips.map((trip) => (
                    <div
                      key={trip.id}
                      className="p-3 rounded-sm bg-card-elevated border border-subtle flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-brand">
                            {trip.tripLabel}
                          </span>
                          <span className="text-xs text-mono text-muted">
                            #{trip.orderId.slice(0, 8)}
                          </span>
                          {trip.source && (
                            <span className="text-xs text-muted">
                              · {trip.source === "CORPORATE_ETS" ? "ETS" : "On-Demand"}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={trip.paymentStatus} />
                          <span className="text-sm font-bold text-success">
                            ₹{Number(trip.totalEarning).toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                      <div className="text-xs text-secondary">
                        {trip.pickupAddress} → {trip.dropAddress}
                      </div>
                      <div className="flex flex-wrap items-center justify-between text-xs text-muted">
                        <span>
                          Base: ₹{Number(trip.baseFare).toLocaleString("en-IN")} · Toll: ₹{Number(trip.toll).toLocaleString("en-IN")} · Parking: ₹{Number(trip.parking).toLocaleString("en-IN")}
                        </span>
                        <span>
                          {new Date(trip.completedAt).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Action forms for PENDING settlements */}
            {selectedSettlement.status === "PENDING" &&
              actionType === "SETTLED" && (
                <div
                  className="p-5 rounded-md flex flex-col gap-3"
                  style={{
                    backgroundColor: "rgba(16, 185, 129, 0.06)",
                    border: "1px solid rgba(16, 185, 129, 0.3)",
                  }}
                >
                  <div className="text-md font-semibold text-success">
                    Authorize Bank Disbursal
                  </div>
                  <div>
                    <Input
                      label="Bank UTR / Transaction Reference"
                      required
                      placeholder="e.g. UTR1234567890 or NEFT-REF-889"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      hint="Enter the bank UTR as payment proof after the transfer. This marks the payout complete and notifies the driver in the app."
                    />
                  </div>
                </div>
              )}

            {selectedSettlement.status === "PENDING" &&
              actionType === "FAILED" && (
                <div
                  className="p-5 rounded-md flex flex-col gap-3"
                  style={{
                    backgroundColor: "rgba(239, 68, 68, 0.06)",
                    border: "1px solid rgba(239, 68, 68, 0.3)",
                  }}
                >
                  <div className="text-md font-semibold text-danger">
                    Fail & Rollback Settlement
                  </div>
                  <div>
                    <Textarea
                      label="Rejection / Failure Reason"
                      required
                      rows={3}
                      placeholder="e.g. Beneficiary account closed or invalid IFSC code"
                      value={failureReason}
                      onChange={(e) => setFailureReason(e.target.value)}
                    />
                    <div
                      className="mt-3 p-3 rounded-sm text-sm text-warning flex items-start gap-2"
                      style={{
                        background: "rgba(245, 158, 11, 0.1)",
                        border: "1px solid rgba(245, 158, 11, 0.3)",
                        lineHeight: 1.4,
                      }}
                    >
                      <ShieldCheck
                        size={16}
                        style={{ flexShrink: 0, marginTop: "2px" }}
                      />
                      <div>
                        <strong>Automated Ledger Safeguard:</strong> Marking this
                        payout as FAILED will automatically credit ₹
                        {selectedSettlement.amount.toLocaleString("en-IN")}{" "}
                        back into the driver's wallet with an audited{" "}
                        <code>WITHDRAWAL_REFUND</code> ledger transaction.
                      </div>
                    </div>
                  </div>
                </div>
              )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        isOpen={confirmActionOpen && !!selectedSettlement && !!actionType}
        onClose={() => !actionLoading && setConfirmActionOpen(false)}
        onConfirm={handleExecuteAction}
        variant={actionType === "FAILED" ? "danger" : "success"}
        isLoading={actionLoading}
        title={
          actionType === "FAILED"
            ? "Fail Payout & Refund Wallet?"
            : "Authorize & Settle Driver Payout?"
        }
        subtitle={
          selectedSettlement
            ? `Settlement #${selectedSettlement.id}`
            : undefined
        }
        description={
          actionType === "FAILED" ? (
            <span>
              Marking this payout as <strong>FAILED</strong> will immediately
              refund{" "}
              <strong>
                ₹
                {Number(selectedSettlement?.amount || 0).toLocaleString(
                  "en-IN",
                )}
              </strong>{" "}
              back to{" "}
              <strong>{selectedSettlement?.driverName || "driver"}</strong>
              &apos;s wallet ledger.
            </span>
          ) : (
            <span>
              Confirm wiring{" "}
              <strong>
                ₹
                {Number(selectedSettlement?.amount || 0).toLocaleString(
                  "en-IN",
                )}
              </strong>{" "}
              to{" "}
              <strong>
                {selectedSettlement?.bankAccountName ||
                  selectedSettlement?.driverName ||
                  "beneficiary"}
              </strong>
              .
            </span>
          )
        }
        details={
          <div className="text-base text-secondary">
            {actionType === "SETTLED" ? (
              <>
                <strong>Bank UTR Ref:</strong>{" "}
                <span className="text-mono">{transactionRef}</span>
              </>
            ) : (
              <>
                <strong>Rejection Reason:</strong> {failureReason}
              </>
            )}
          </div>
        }
        confirmLabel={
          actionType === "FAILED"
            ? "Confirm Fail & Refund"
            : "Confirm Settlement"
        }
      />
        </>
      )}
    </main>
  );
}

export default function SettlementsPage() {
  return (
    <Suspense
      fallback={
        <main className="admin-page">
          <div className="text-muted text-body-lg p-6">Loading Settlements...</div>
        </main>
      }
    >
      <SettlementsPageContent />
    </Suspense>
  );
}
