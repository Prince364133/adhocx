"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Calendar, IndianRupee, Plus } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { AdminFleetShortfallItem } from "../../lib/api/types";
import { Button, ConfirmDialog, StatusBadge } from "../common";

interface Props {
  fleetId: string;
  onNotify: (type: "success" | "error", message: string) => void;
}

export const FleetShortfallsTab: React.FC<Props> = ({ fleetId, onNotify }) => {
  const [records, setRecords] = useState<AdminFleetShortfallItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [minimumTripsRequired, setMinimumTripsRequired] = useState("100");
  const [actualTripsOffered, setActualTripsOffered] = useState("80");
  const [compensationAmount, setCompensationAmount] = useState("");
  const [status, setStatus] = useState<"RECORDED" | "APPROVED" | "SETTLED" | "WAIVED">("RECORDED");
  const [notes, setNotes] = useState("");
  const [autoFilling, setAutoFilling] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    shortfallId: string;
    nextStatus: "APPROVED" | "SETTLED" | "WAIVED";
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadShortfalls = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminApi.listFleetShortfalls(fleetId);
      setRecords(Array.isArray(list) ? list : []);
    } catch (err: unknown) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to load shortfall records.",
      );
    } finally {
      setLoading(false);
    }
  }, [fleetId, onNotify]);

  useEffect(() => {
    void loadShortfalls();
  }, [loadShortfalls]);

  const previewShortfall = Math.max(
    0,
    (Number(minimumTripsRequired) || 0) - (Number(actualTripsOffered) || 0),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!periodStart || !periodEnd) {
      onNotify("error", "Period start and end dates are required.");
      return;
    }
    if (new Date(periodStart) > new Date(periodEnd)) {
      onNotify("error", "Period start date must be on or before end date.");
      return;
    }

    setSubmitting(true);
    try {
      await adminApi.createFleetShortfall(fleetId, {
        periodStart,
        periodEnd,
        minimumTripsRequired: Math.max(0, Number(minimumTripsRequired) || 0),
        actualTripsOffered: Math.max(0, Number(actualTripsOffered) || 0),
        compensationAmount:
          compensationAmount.trim() !== "" ? Number(compensationAmount) : undefined,
        status,
        notes: notes.trim() || undefined,
      });
      setShowForm(false);
      setNotes("");
      setCompensationAmount("");
      onNotify("success", "Shortfall compensation record logged.");
      await loadShortfalls();
    } catch (err: unknown) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to record shortfall claim.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-static-022625b12b">
      <div className="admin-static-99ebfe3d87">
        <div className="admin-static-57a1f478d3">
          <IndianRupee size={14} /> Minimum Guarantee & Shortfall Records ({records.length})
        </div>
        <Button variant="primary" size="sm" onClick={() => setShowForm((p) => !p)}>
          <Plus size={13} className="admin-static-1ac2df864b" />
          {showForm ? "Cancel" : "Log Shortfall"}
        </Button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="admin-static-def9a617d4"
        >
          <div className="admin-static-7165868144">
            <label className="admin-static-958a77dd89">
              Period Start *
              <input
                type="date"
                required
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className={"admin-static-492929b329 form-input"}

              />
            </label>
            <label className="admin-static-958a77dd89">
              Period End *
              <input
                type="date"
                required
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className={"admin-static-492929b329 form-input"}

              />
            </label>
          </div>
          <div className="admin-static-f657a3a4cf">
            <label className="admin-static-958a77dd89">
              Minimum Trips *
              <input
                type="number"
                min={0}
                required
                value={minimumTripsRequired}
                onChange={(e) => setMinimumTripsRequired(e.target.value)}
                className={"admin-static-492929b329 form-input"}

              />
            </label>
            <label className="admin-static-958a77dd89">
              Actual Trips *
              <div className="admin-static-a5d3b87d12">
                <input
                  type="number"
                  min={0}
                  required
                  value={actualTripsOffered}
                  onChange={(e) => setActualTripsOffered(e.target.value)}
                  className={"admin-static-b7aa1ec004 form-input"}

                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={autoFilling}
                  onClick={async () => {
                    if (!periodStart || !periodEnd) {
                      onNotify("error", "Select Period Start and Period End first.");
                      return;
                    }
                    setAutoFilling(true);
                    try {
                      const res = await adminApi.getFleetShortfallOfferedCount(fleetId, periodStart, periodEnd);
                      setActualTripsOffered(String(res.actualTripsOffered));
                      onNotify(
                        "success",
                        `Auto-filled ${res.actualTripsOffered} offered (${res.onDemandOffered} on-demand, ${res.corporateEtsOffered} corporate).`,
                      );
                    } catch (err: unknown) {
                      onNotify("error", err instanceof Error ? err.message : "Failed to compute offered trips.");
                    } finally {
                      setAutoFilling(false);
                    }
                  }}
                >
                  Auto-fill
                </Button>
              </div>
            </label>
            <label className="admin-static-958a77dd89">
              Shortfall (Auto)
              <input
                type="text"
                readOnly
                value={`${previewShortfall} trips`}
                className={"admin-static-f1b3f83b4c form-input"}

              />
            </label>
          </div>
          <div className="admin-static-7165868144">
            <label className="admin-static-958a77dd89">
              Compensation (₹)
              <input
                type="number"
                min={0}
                step="0.01"
                placeholder="e.g. 5000"
                value={compensationAmount}
                onChange={(e) => setCompensationAmount(e.target.value)}
                className={"admin-static-492929b329 form-input"}

              />
            </label>
            <label className="admin-static-958a77dd89">
              Status
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "RECORDED" | "APPROVED" | "SETTLED" | "WAIVED")
                }
                className={"admin-static-492929b329 form-input"}

              >
                <option value="RECORDED">RECORDED</option>
                <option value="APPROVED">APPROVED</option>
                <option value="SETTLED">SETTLED</option>
                <option value="WAIVED">WAIVED</option>
              </select>
            </label>
          </div>
          <textarea
            rows={2}
            placeholder="Audit / calculation notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="form-input"
          />
          <div className="admin-static-406e13d184">
            <Button type="submit" variant="primary" size="sm" isLoading={submitting}>
              Save Shortfall Record
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="admin-static-3dcdcc7210">
          Loading shortfall claims...
        </div>
      ) : records.length === 0 ? (
        <div
          className="admin-static-b080903c23"
        >
          No shortfall compensation claims have been recorded for this fleet.
        </div>
      ) : (
        <div className="admin-static-0fbf9e859f">
          {records.map((r) => (
            <div
              key={r.id}
              className="admin-static-b7e2dda1fe"
            >
              <div>
                <div className="admin-static-6b94a38a7e">
                  <Calendar size={12} />
                  {new Date(r.periodStart).toLocaleDateString("en-IN")} –{" "}
                  {new Date(r.periodEnd).toLocaleDateString("en-IN")}
                </div>
                <div className="admin-static-a791d4ade2">
                  Min Required: {r.minimumTripsRequired} · Offered: {r.actualTripsOffered} ·{" "}
                  <strong>Shortfall: {r.shortfallTrips} trips</strong>
                </div>
                {r.notes && (
                  <div className="admin-static-8784b741a2">
                    {r.notes}
                  </div>
                )}
              </div>
              <div className="admin-static-5f326564a5">
                <StatusBadge status={r.status} size="sm" />
                {r.compensationAmount != null && (
                  <div className="admin-static-34d6b6ad14">
                    ₹{Number(r.compensationAmount).toLocaleString("en-IN")}
                  </div>
                )}
                {(r.status === "RECORDED" || r.status === "APPROVED") && (
                  <div className="admin-static-18a1609389">
                    {r.status === "RECORDED" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPendingAction({ shortfallId: r.id, nextStatus: "APPROVED" })}
                      >
                        Approve
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => setPendingAction({ shortfallId: r.id, nextStatus: "SETTLED" })}
                    >
                      Mark Settled
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setPendingAction({ shortfallId: r.id, nextStatus: "WAIVED" })}
                    >
                      Waive
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        title={`Confirm Shortfall ${pendingAction?.nextStatus ?? ""}`}
        description={`Are you sure you want to mark this shortfall claim as ${pendingAction?.nextStatus ?? ""}?`}
        confirmLabel={pendingAction?.nextStatus === "WAIVED" ? "Waive Claim" : "Confirm"}
        variant={pendingAction?.nextStatus === "WAIVED" ? "danger" : "info"}
        isLoading={actionLoading}
        onConfirm={async () => {
          if (!pendingAction) return;
          setActionLoading(true);
          try {
            await adminApi.updateFleetShortfall(pendingAction.shortfallId, {
              status: pendingAction.nextStatus,
            });
            onNotify("success", `Shortfall claim marked ${pendingAction.nextStatus}.`);
            setPendingAction(null);
            await loadShortfalls();
          } catch (err: unknown) {
            onNotify("error", err instanceof Error ? err.message : "Failed to update shortfall.");
          } finally {
            setActionLoading(false);
          }
        }}
      />
    </div>
  );
};
