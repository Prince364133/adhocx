"use client";

import React from "react";
import {
  Car,
  ShieldCheck,
  Star,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { Drawer, StatusBadge } from "../common";
import { DriverDetail } from "../../lib/api/types";
import { EntityDocumentsSection } from "../verifications/EntityDocumentsSection";

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getExpiryStatus(iso?: string | null): {
  label: string;
  color: string;
  bg: string;
} {
  if (!iso) {
    return {
      label: "Not Recorded",
      color: "var(--text-muted)",
      bg: "var(--bg-surface-elevated)",
    };
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return {
      label: "Invalid",
      color: "var(--text-muted)",
      bg: "var(--bg-surface-elevated)",
    };
  }
  const daysLeft = Math.ceil((d.getTime() - Date.now()) / (24 * 3600 * 1000));
  if (daysLeft < 0) {
    return {
      label: `Expired (${Math.abs(daysLeft)}d ago)`,
      color: "var(--color-danger)",
      bg: "var(--color-danger-bg)",
    };
  }
  if (daysLeft <= 30) {
    return {
      label: `Expiring in ${daysLeft}d`,
      color: "var(--color-warning)",
      bg: "var(--color-warning-bg)",
    };
  }
  return {
    label: "Valid",
    color: "var(--color-success)",
    bg: "var(--color-success-bg)",
  };
}

export const DriverVehicleDrawer: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  driver: DriverDetail;
}> = ({ isOpen, onClose, driver }) => {
  const vehicles = Array.isArray(driver.vehicles) ? driver.vehicles : [];

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Vehicle & Compliance Details"
      subtitle={`${driver.fullName} • ${driver.vehiclePlate || "No Plate"}`}
      width="500px"
    >
      <div className="flex flex-col gap-4">
        {vehicles.length === 0 ? (
          <div className="p-4 rounded-lg border bg-surface-elevated">
            <div className="flex items-center gap-2 font-semibold text-primary mb-2">
              <Car size={16} />
              <span>Primary Profile Vehicle</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-muted text-xs">Registration Plate</div>
                <div className="font-semibold text-primary">
                  {driver.vehiclePlate || "Not Assigned"}
                </div>
              </div>
              <div>
                <div className="text-muted text-xs">Model</div>
                <div className="font-semibold text-primary">
                  {driver.vehicleModel || "—"}
                </div>
              </div>
              <div>
                <div className="text-muted text-xs">Vehicle Category</div>
                <div className="font-semibold text-primary">
                  {driver.vehicleType || "Standard"}
                </div>
              </div>
            </div>
            <p className="text-xs text-muted mt-3 mb-0">
              No detailed vehicle compliance record is linked in the vehicles table yet.
            </p>
          </div>
        ) : (
          vehicles.map((v: any, idx: number) => {
            const complianceDates = [
              { label: "Insurance Expiry", value: v.insuranceExpiry },
              { label: "Fitness Expiry", value: v.fitnessExpiry },
              { label: "Permit Expiry", value: v.permitExpiry },
              { label: "PUC Expiry", value: v.pucExpiry },
            ];
            return (
              <div
                key={v.id || idx}
                className="p-4 rounded-lg border bg-surface flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Car size={16} color="var(--brand-orange)" />
                    <span className="font-bold text-primary">
                      {v.registrationNumber || driver.vehiclePlate || "Vehicle"}
                    </span>
                  </div>
                  {v.verificationStatus && (
                    <StatusBadge status={v.verificationStatus} size="sm" />
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <div className="text-muted text-xs">Make & Model</div>
                    <div className="font-semibold text-primary">
                      {[v.make, v.model].filter(Boolean).join(" ") ||
                        driver.vehicleModel ||
                        "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted text-xs">Category</div>
                    <div className="font-semibold text-primary">
                      {v.vehicleType || driver.vehicleType || "Standard"}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted text-xs">RC Number</div>
                    <div className="font-semibold text-primary">
                      {v.rcNumber || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted text-xs">
                      Fuel / Seats / Year
                    </div>
                    <div className="font-semibold text-primary">
                      {[
                        v.fuelType,
                        v.seatCapacity ? `${v.seatCapacity} seats` : null,
                        v.modelYear,
                      ]
                        .filter(Boolean)
                        .join(" • ") || "—"}
                    </div>
                  </div>
                </div>

                <div className="border-t pt-3 mt-1">
                  <div className="text-xs font-bold uppercase text-muted mb-2">
                    Compliance Validity
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {complianceDates.map((item) => {
                      const st = getExpiryStatus(item.value);
                      return (
                        <div
                          key={item.label}
                          className="p-2 rounded border text-xs flex flex-col gap-1"
                        >
                          <span className="text-muted">{item.label}</span>
                          <span className="font-semibold text-primary">
                            {formatDate(item.value)}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold w-fit"
                            style={{ color: st.color, background: st.bg }}
                          >
                            {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {v.id && (
                  <div className="border-t pt-3 mt-1">
                    <EntityDocumentsSection
                      entityType="VEHICLE"
                      entityId={v.id}
                      entityName={v.registrationNumber || driver.vehiclePlate || "Vehicle"}
                      initialDocs={Array.isArray(v.documents) ? v.documents : []}
                      title="Per-Vehicle Compliance Documents"
                    />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </Drawer>
  );
};

export const DriverTrustFeedbackDrawer: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  driver: DriverDetail;
}> = ({ isOpen, onClose, driver }) => {
  const trustScore = driver.trustScore ?? 100;
  const acceptanceRate = driver.acceptanceRate ?? 100;
  const reviews = driver.reviews || [];
  const safety = driver.safetySummary;

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Trust Score, Reliability & Reviews"
      subtitle={`${driver.fullName} • ${driver.ratingCount ?? 0} total ratings`}
      width="520px"
    >
      <div className="flex flex-col gap-5">
        {/* Trust & Offer Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-lg border bg-surface">
            <div className="text-xs text-muted">Trust Score</div>
            <div className="text-lg font-extrabold text-primary flex items-center gap-1 mt-1">
              <ShieldCheck size={16} color="var(--color-success)" />
              {trustScore.toFixed(1)}%
            </div>
          </div>
          <div className="p-3 rounded-lg border bg-surface">
            <div className="text-xs text-muted">Acceptance Rate</div>
            <div className="text-lg font-extrabold text-primary mt-1">
              {acceptanceRate.toFixed(0)}%
            </div>
          </div>
          <div className="p-3 rounded-lg border bg-surface">
            <div className="text-xs text-muted">Driver Rating</div>
            <div className="text-lg font-extrabold text-primary flex items-center gap-1 mt-1">
              <Star size={16} fill="#F59E0B" color="#F59E0B" />
              {(driver.averageRating ?? 5.0).toFixed(1)}
            </div>
          </div>
          <div className="p-3 rounded-lg border bg-surface">
            <div className="text-xs text-muted">Accepted Offers</div>
            <div className="text-base font-bold text-primary mt-1">
              {(driver as any).acceptedOffers ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg border bg-surface">
            <div className="text-xs text-muted">Declined Offers</div>
            <div className="text-base font-bold text-primary mt-1">
              {(driver as any).declinedOffers ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg border bg-surface">
            <div className="text-xs text-muted">Cooldown Level</div>
            <div className="text-base font-bold text-primary mt-1 flex items-center gap-1">
              {(driver as any).cooldownLevel ? (
                <>
                  <AlertTriangle size={14} color="var(--color-warning)" />
                  Level {(driver as any).cooldownLevel}
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} color="var(--color-success)" />
                  None
                </>
              )}
            </div>
          </div>
        </div>

        {safety && safety.totalFeedbacks > 0 && (
          <div className="p-3 rounded-lg border bg-surface-elevated flex items-center justify-between text-sm">
            <span className="font-semibold text-primary">
              Corporate Passenger Safety Score
            </span>
            <span className="font-bold text-success">
              {safety.feltSafeCount} / {safety.totalFeedbacks} felt safe (
              {Math.round((safety.feltSafeCount / safety.totalFeedbacks) * 100)}%)
            </span>
          </div>
        )}

        {/* Written Reviews */}
        <div>
          <h4 className="text-sm font-bold text-primary mb-2">
            Passenger & Employee Feedback ({reviews.length})
          </h4>
          {reviews.length === 0 ? (
            <div className="p-6 text-center rounded-lg border text-sm text-muted">
              No passenger or corporate reviews recorded for this driver yet.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {reviews.map((rev) => (
                <div key={rev.id} className="p-3 rounded-lg border bg-surface">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-primary">
                        {rev.reviewerName || "Passenger"}
                      </span>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-surface-elevated border text-muted">
                        {rev.source === "CORPORATE" ? "Corporate" : "On-Demand"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-xs font-bold text-primary">
                      <Star size={12} fill="#F59E0B" color="#F59E0B" />
                      {rev.rating.toFixed(1)}
                    </div>
                  </div>
                  {rev.comment && (
                    <p className="text-sm text-secondary mt-1.5 mb-0">
                      {rev.comment}
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-2 text-xs text-muted">
                    <Calendar size={11} />
                    <span>{formatDate(rev.createdAt)}</span>
                    {rev.feltSafe !== undefined && rev.feltSafe !== null && (
                      <span className="ml-2 flex items-center gap-1">
                        <Clock size={11} />
                        {rev.feltSafe ? "Felt Safe" : "Safety Flag"}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
};
