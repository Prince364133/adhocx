"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, CreditCard, Landmark, Route, XCircle } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type {
  AdminFleetPayoutItem,
  AdminFleetPayoutMetrics,
  FleetPayoutStatusType,
  PayoutTripBreakdownItem,
} from "../../lib/api/types";
import {
  Button,
  ConfirmDialog,
  DataTable,
  Drawer,
  FeedbackBanner,
  FilterBar,
  KpiStrip,
  StatusBadge,
  Textarea,
} from "../common";

const PAYOUT_STATUS_TABS = [
  { id: "ALL", label: "All Requests" },
  { id: "REQUESTED", label: "Requested" },
  { id: "UNDER_REVIEW", label: "Under Review" },
  { id: "APPROVED", label: "Approved" },
  { id: "PROCESSING", label: "Processing" },
  { id: "SETTLED", label: "Settled" },
  { id: "FAILED", label: "Failed" },
  { id: "REJECTED", label: "Rejected" },
];

export const FleetPayoutsDesk: React.FC = () => {
  const [activeTab, setActiveTab] = useState("ALL");
  const [fleetIdFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [payouts, setPayouts] = useState<AdminFleetPayoutItem[]>([]);
  const [metrics, setMetrics] = useState<AdminFleetPayoutMetrics>({
    pendingCount: 0,
    pendingAmount: 0,
    settledCount: 0,
    settledAmount: 0,
    rejectedCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminFleetPayoutItem | null>(null);
  const [fleetTrips, setFleetTrips] = useState<PayoutTripBreakdownItem[]>([]);
  const [tripsLoading, setTripsLoading] = useState(false);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [targetStatus, setTargetStatus] = useState<FleetPayoutStatusType | null>(null);
  const [notes, setNotes] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [bankProcessing, setBankProcessing] = useState(false);
  const [bankRejectReason, setBankRejectReason] = useState("");

  const loadPayouts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.listFleetPayouts({
        status: activeTab !== "ALL" ? activeTab : undefined,
        fleetId: fleetIdFilter.trim() || undefined,
        page,
        limit: 20,
      });
      setPayouts(res.items || []);
      setTotalPages(Math.max(1, res.totalPages || 1));
      if (res.metrics) setMetrics(res.metrics);
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to load Fleet payout requests.",
      });
    } finally {
      setLoading(false);
    }
  }, [activeTab, fleetIdFilter, page]);

  useEffect(() => {
    void loadPayouts();
  }, [loadPayouts]);

  useEffect(() => {
    if (!selected) {
      setFleetTrips([]);
      setTripsError(null);
      return;
    }
    let active = true;
    setTripsLoading(true);
    setTripsError(null);
    adminApi
      .getFleetPayoutTrips(selected.id)
      .then((res) => {
        if (!active) return;
        setFleetTrips(res.trips || []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setTripsError(
          err instanceof Error
            ? err.message
            : "Failed to load fleet trip breakdown",
        );
        setFleetTrips([]);
      })
      .finally(() => {
        if (active) setTripsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected]);

  const filteredPayouts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const fromTs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const toTs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;

    return payouts.filter((p) => {
      const createdTs = new Date(p.createdAt).getTime();
      if (fromTs !== null && !Number.isNaN(createdTs) && createdTs < fromTs) {
        return false;
      }
      if (toTs !== null && !Number.isNaN(createdTs) && createdTs > toTs) {
        return false;
      }
      if (!q) return true;
      return (
        p.referenceCode.toLowerCase().includes(q) ||
        p.fleet?.name?.toLowerCase().includes(q) ||
        p.fleet?.code?.toLowerCase().includes(q) ||
        p.fleet?.ownerName?.toLowerCase().includes(q)
      );
    });
  }, [payouts, searchQuery, fromDate, toDate]);

  const openInspection = (item: AdminFleetPayoutItem) => {
    setSelected(item);
    setTargetStatus(null);
    setNotes("");
    setRejectionReason("");
    setBankRejectReason("");
    setDrawerError(null);
  };

  const handleVerifyFleetBank = async (action: "APPROVE" | "REJECT") => {
    if (!selected?.fleetId) return;
    if (action === "REJECT" && !bankRejectReason.trim()) {
      setAlert({
        type: "error",
        message: "Please enter a rejection reason before rejecting the fleet bank account.",
      });
      return;
    }
    setBankProcessing(true);
    try {
      const updatedBank = await adminApi.verifyFleetBankAccount(selected.fleetId, {
        action,
        ...(action === "REJECT" ? { rejectionReason: bankRejectReason.trim() } : {}),
      });
      setSelected({ ...selected, bankAccount: updatedBank });
      setAlert({
        type: "success",
        message:
          action === "APPROVE"
            ? `Bank account for ${selected.fleet?.name || "Fleet"} verified.`
            : `Bank account for ${selected.fleet?.name || "Fleet"} rejected.`,
      });
      await loadPayouts();
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to update bank verification.",
      });
    } finally {
      setBankProcessing(false);
    }
  };

  const requestStatusAction = (nextStatus: FleetPayoutStatusType) => {
    if (!selected) return;
    setDrawerError(null);
    if (nextStatus === "REJECTED" && !rejectionReason.trim()) {
      setTargetStatus("REJECTED");
      setDrawerError("Please enter a rejection reason before confirming rejection.");
      return;
    }
    setTargetStatus(nextStatus);
    setConfirmOpen(true);
  };

  const handleConfirmProcess = async () => {
    if (!selected || !targetStatus) return;
    setProcessing(true);
    try {
      await adminApi.processFleetPayout(selected.id, {
        status: targetStatus,
        ...(targetStatus === "REJECTED" ? { rejectionReason: rejectionReason.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setConfirmOpen(false);
      setSelected(null);
      setTargetStatus(null);
      setAlert({
        type: "success",
        message: `Fleet payout ${selected.referenceCode} updated to ${targetStatus}.`,
      });
      await loadPayouts();
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to process fleet payout.",
      });
    } finally {
      setProcessing(false);
    }
  };

  const isTerminal = selected?.status === "SETTLED" || selected?.status === "REJECTED";

  return (
    <div>
      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      <KpiStrip
        columns={3}
        items={[
          {
            id: "pending",
            label: "Active Fleet Payouts",
            value: metrics.pendingCount,
            subtext: `₹ ${metrics.pendingAmount.toLocaleString("en-IN")} awaiting settlement`,
            icon: <Clock size={16} color="var(--color-warning)" />,
            tone: "warning",
          },
          {
            id: "settled",
            label: "Settled Fleet Payouts",
            value: metrics.settledCount,
            subtext: `₹ ${metrics.settledAmount.toLocaleString("en-IN")} disbursed`,
            icon: <CreditCard size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "rejected",
            label: "Rejected Claims",
            value: metrics.rejectedCount,
            subtext: "Returned with reason",
            icon: <XCircle size={16} color="var(--color-danger)" />,
            tone: "danger",
          },
        ]}
      />

      <FilterBar
        extraFilters={
          <label className="text-xs text-muted flex items-center gap-1.5">
            <span>Status</span>
            <select
              className="form-select"
              style={{ width: "auto", padding: "0.35rem 0.5rem" }}
              value={activeTab}
              onChange={(e) => {
                setActiveTab(e.target.value);
                setPage(1);
              }}
              aria-label="Filter fleet payouts by status"
            >
              {PAYOUT_STATUS_TABS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                  {t.id === "ALL"
                    ? ` (${payouts.length})`
                    : ` (${payouts.filter((p) => p.status === t.id).length})`}
                </option>
              ))}
            </select>
          </label>
        }
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search reference code, fleet name, or fleet code..."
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
                aria-label="Filter fleet payouts from date"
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
                aria-label="Filter fleet payouts to date"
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
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>
        }
      />

      <DataTable
        columns={[
          {
            header: "REFERENCE CODE",
            accessor: (p) => (
              <div>
                <div className="text-mono font-bold text-brand text-base">{p.referenceCode}</div>
                <div className="text-sm text-muted mt-compact">
                  {new Date(p.createdAt).toLocaleDateString("en-IN")}
                </div>
              </div>
            ),
          },
          {
            header: "FLEET PARTNER",
            accessor: (p) => (
              <div>
                <div className="font-semibold text-primary text-body-sm">
                  {p.fleet?.name || "Fleet"} ({p.fleet?.code || "—"})
                </div>
                <div className="text-sm text-muted mt-micro">
                  {p.fleet?.ownerName} · {p.fleet?.phone}
                </div>
              </div>
            ),
          },
          {
            header: "AMOUNT",
            accessor: (p) => (
              <div className="font-bold text-success">
                ₹ {Number(p.amount).toLocaleString("en-IN")}
              </div>
            ),
          },
          {
            header: "PERIOD",
            accessor: (p) => (
              <span className="text-sm text-secondary">
                {p.periodStart
                  ? `${new Date(p.periodStart).toLocaleDateString("en-IN")} – ${p.periodEnd ? new Date(p.periodEnd).toLocaleDateString("en-IN") : "Current"}`
                  : "Cumulative Balance"}
              </span>
            ),
          },
          {
            header: "BANK ACCOUNT",
            accessor: (p) => {
              const b = p.bankAccount;
              if (!b || b.status === "NOT_SUBMITTED") {
                return <span className="text-xs text-muted">Not Submitted</span>;
              }
              return (
                <div>
                  <StatusBadge status={b.status} />
                  {b.maskedAccountNumber && (
                    <div className="text-xs text-muted mt-micro">
                      {b.maskedAccountNumber} · {b.ifsc}
                    </div>
                  )}
                </div>
              );
            },
          },
          {
            header: "STATUS",
            accessor: (p) => <StatusBadge status={p.status} />,
          },
          {
            header: "ACTIONS",
            align: "right",
            accessor: (p) => (
              <Button
                variant={p.status === "SETTLED" || p.status === "REJECTED" ? "ghost" : "primary"}
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  openInspection(p);
                }}
              >
                {p.status === "SETTLED" || p.status === "REJECTED"
                  ? "Inspect"
                  : "Review & Process →"}
              </Button>
            ),
          },
        ]}
        data={filteredPayouts}
        keyExtractor={(p) => p.id}
        loading={loading}
        onRowClick={openInspection}
        emptyTitle="No fleet payout requests"
        emptySubtitle={`No fleet payouts matching "${activeTab}".`}
      />

      <Drawer
        isOpen={!!selected}
        onClose={() => {
          setSelected(null);
          setTargetStatus(null);
        }}
        title={
          selected
            ? `Fleet Payout: ₹${Number(selected.amount).toLocaleString("en-IN")}`
            : "Fleet Payout"
        }
        subtitle={selected ? `${selected.referenceCode} · ${selected.fleet?.name || "Fleet"}` : ""}
        footer={
          selected && !isTerminal ? (
            <div className="flex gap-2 flex-wrap justify-end w-full">
              {selected.status === "REQUESTED" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => requestStatusAction("UNDER_REVIEW")}
                >
                  Mark Under Review
                </Button>
              )}
              {(selected.status === "REQUESTED" || selected.status === "UNDER_REVIEW") && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => requestStatusAction("APPROVED")}
                >
                  Approve
                </Button>
              )}
              <Button
                variant="danger"
                size="sm"
                onClick={() => requestStatusAction("REJECTED")}
              >
                Reject Payout
              </Button>
              <Button
                variant="success"
                size="sm"
                leftIcon={<CheckCircle2 size={14} />}
                onClick={() => requestStatusAction("SETTLED")}
              >
                Mark Settled
              </Button>
            </div>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setSelected(null)}>
              Close
            </Button>
          )
        }
      >
        {selected && (
          <div className="flex flex-col gap-4">
            <div className="p-4 rounded-md bg-card-elevated border border-subtle flex justify-between items-center">
              <div>
                <div className="text-sm text-muted">Status</div>
                <div className="mt-1">
                  <StatusBadge status={selected.status} />
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm text-muted">Requested Payout</div>
                <div className="font-bold text-success" style={{ fontSize: "1.3rem" }}>
                  ₹ {Number(selected.amount).toLocaleString("en-IN")}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2 text-base">
              <div className="flex justify-between">
                <span className="text-muted">Fleet Name & Code:</span>
                <span className="font-semibold text-primary">
                  {selected.fleet?.name} ({selected.fleet?.code})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Requested By:</span>
                <span className="text-primary">
                  {selected.requestedBy?.fullName || "Owner"} ({selected.requestedBy?.phone || selected.fleet?.phone})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Submitted At:</span>
                <span className="text-secondary">{new Date(selected.createdAt).toLocaleString("en-IN")}</span>
              </div>
              {selected.settledAt && (
                <div className="flex justify-between">
                  <span className="text-muted">Settled At:</span>
                  <span className="text-success font-semibold">
                    {new Date(selected.settledAt).toLocaleString("en-IN")}
                  </span>
                </div>
              )}
              {selected.notes && (
                <div className="pt-2 border-t border-subtle text-sm text-secondary whitespace-pre-wrap">
                  <strong>Notes:</strong> {selected.notes}
                </div>
              )}
              {selected.rejectionReason && (
                <div className="pt-2 border-t border-subtle text-sm text-danger">
                  <strong>Rejection Reason:</strong> {selected.rejectionReason}
                </div>
              )}
            </div>

            {selected.fleetFinancials && (
              <div className="p-4 rounded-md bg-card border border-subtle">
                <div className="text-xs font-bold uppercase text-muted mb-2">
                  Enterprise Fleet Financial Snapshot
                </div>
                <div
                  className="grid gap-3 text-sm"
                  style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}
                >
                  <div>
                    <div className="text-xs text-muted">Lifetime Earned</div>
                    <div className="font-bold text-primary">
                      ₹ {selected.fleetFinancials.lifetimeEarnings.toLocaleString("en-IN")}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Available Balance</div>
                    <div className="font-bold text-brand">
                      ₹ {selected.fleetFinancials.availableBalance.toLocaleString("en-IN")}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Total Settled</div>
                    <div className="font-bold text-success">
                      ₹ {selected.fleetFinancials.settledTotal.toLocaleString("en-IN")}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Pending Requests</div>
                    <div className="font-semibold text-warning">
                      ₹ {selected.fleetFinancials.pendingTotal.toLocaleString("en-IN")}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Completed Trips</div>
                    <div className="font-semibold text-primary">
                      {selected.fleetFinancials.completedTrips}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Active Drivers</div>
                    <div className="font-semibold text-primary">
                      {selected.fleetFinancials.activeDrivers}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-primary">
                  <Landmark size={15} /> Destination Bank Account
                </div>
                <StatusBadge status={selected.bankAccount?.status || "NOT_SUBMITTED"} />
              </div>
              {selected.bankAccount && selected.bankAccount.status !== "NOT_SUBMITTED" ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted">Account Holder:</span>
                    <span className="font-semibold text-primary">
                      {selected.bankAccount.accountHolderName || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Account Number:</span>
                    <span className="text-mono font-bold text-primary">
                      {selected.bankAccount.accountNumber || selected.bankAccount.maskedAccountNumber || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">IFSC & Bank:</span>
                    <span className="text-primary">
                      {selected.bankAccount.ifsc} · {selected.bankAccount.bankName || "Bank"}
                    </span>
                  </div>
                  {selected.bankAccount.upiId && (
                    <div className="flex justify-between">
                      <span className="text-muted">UPI ID:</span>
                      <span className="text-primary">{selected.bankAccount.upiId}</span>
                    </div>
                  )}
                  {selected.bankAccount.status !== "VERIFIED" && (
                    <div className="pt-2 border-t border-subtle flex flex-col gap-2">
                      <Textarea
                        label="Bank Rejection Reason (required only to reject)"
                        rows={2}
                        value={bankRejectReason}
                        onChange={(e) => setBankRejectReason(e.target.value)}
                        placeholder="e.g. Account holder name mismatch or invalid IFSC"
                      />
                      <div className="flex gap-2 justify-end">
                        <Button
                          variant="danger"
                          size="sm"
                          isLoading={bankProcessing}
                          onClick={() => void handleVerifyFleetBank("REJECT")}
                        >
                          Reject Bank
                        </Button>
                        <Button
                          variant="success"
                          size="sm"
                          isLoading={bankProcessing}
                          onClick={() => void handleVerifyFleetBank("APPROVE")}
                        >
                          Verify Bank Account
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-muted text-xs">
                  This fleet has not submitted a payout bank account yet.
                </div>
              )}
            </div>

            {/* Itemized Trip-Wise Earnings Breakdown (Doc 2 §4) */}
            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-subtle pb-2">
                <div className="flex items-center gap-2 font-bold text-primary text-sm">
                  <Route size={15} className="text-brand" />
                  <span>Itemized Trip-Wise Earnings</span>
                </div>
                <span className="text-xs text-muted">
                  {tripsLoading
                    ? "Loading..."
                    : `${fleetTrips.length} trip${fleetTrips.length === 1 ? "" : "s"}`}
                </span>
              </div>
              {tripsLoading ? (
                <div className="text-xs text-muted py-2">
                  Loading trip-wise fleet earnings...
                </div>
              ) : tripsError ? (
                <div className="text-xs text-danger py-2">{tripsError}</div>
              ) : fleetTrips.length === 0 ? (
                <div className="text-xs text-muted py-2">
                  No itemized fleet trips found for this payout period.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {fleetTrips.map((trip) => (
                    <div
                      key={trip.id}
                      className="p-3 rounded-sm bg-card-elevated border border-subtle flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-brand">
                            {trip.tripLabel}
                          </span>
                          <span className="text-xs text-mono text-muted">
                            #{trip.orderId.slice(0, 8)}
                          </span>
                          {trip.driverName && (
                            <span className="text-xs text-secondary">
                              · {trip.driverName}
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

            {!isTerminal && (
              <div className="flex flex-col gap-3">
                <Textarea
                  label="Admin UTR / Remittance Notes (Optional)"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Enter NEFT/IMPS UTR reference or audit memo..."
                />
                <Textarea
                  label="Rejection Reason (Required only if rejecting)"
                  rows={2}
                  value={rejectionReason}
                  onChange={(e) => {
                    setRejectionReason(e.target.value);
                    if (drawerError) setDrawerError(null);
                  }}
                  placeholder="Explain why this payout request cannot be processed..."
                />
                {drawerError && (
                  <div className="text-xs font-medium text-danger" role="alert">
                    {drawerError}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 mt-4">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Previous
          </Button>
          <span className="text-xs text-muted">
            Page {page} of {totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOpen && !!selected && !!targetStatus}
        onClose={() => !processing && setConfirmOpen(false)}
        onConfirm={handleConfirmProcess}
        variant={targetStatus === "REJECTED" ? "danger" : "success"}
        isLoading={processing}
        title={`Update Payout to ${targetStatus?.replace(/_/g, " ")}?`}
        subtitle={selected?.referenceCode}
        description={
          <span>
            Confirm updating <strong>{selected?.fleet?.name}</strong> payout of{" "}
            <strong>₹{Number(selected?.amount || 0).toLocaleString("en-IN")}</strong> to{" "}
            <strong>{targetStatus}</strong>.
          </span>
        }
        confirmLabel={`Confirm ${targetStatus || ""}`}
      />
    </div>
  );
};
