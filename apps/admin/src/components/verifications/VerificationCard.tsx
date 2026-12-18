"use client";

import React from "react";
import {
  BadgeCheck,
  Building2,
  Car,
  Phone,
  MapPin,
  FileText,
  Mail,
  Landmark,
} from "lucide-react";
import { VerificationItem } from "../../lib/api/types";

interface CardProps {
  item: VerificationItem;
  onSelect: (item: VerificationItem) => void;
  onApproveQuick: (item: VerificationItem) => void;
  onDeclineQuick: (item: VerificationItem) => void;
  isProcessing?: boolean;
}

export const VerificationCard: React.FC<CardProps> = ({
  item,
  onSelect,
  onApproveQuick,
  onDeclineQuick,
  isProcessing: _isProcessing = false,
}) => {
  const isDriver = item.entityType === "DRIVER";
  const isVehicle = item.entityType === "VEHICLE";
  const isBank = item.entityType === "BANK";
  const isUnderReview = item.verificationStatus === "UNDER_REVIEW";
  const isPending = item.verificationStatus === "PENDING";
  const isVerified = item.verificationStatus === "VERIFIED";
  const isRejected = item.verificationStatus === "REJECTED";
  const isDocUpdate = item.verificationType === "DOCUMENT_UPDATE_VERIFICATION";
  const updatedDocTypes = Array.isArray(item.pendingDocumentChanges?.updatedDocTypes)
    ? item.pendingDocumentChanges!.updatedDocTypes!
    : [];

  const statusColor = isVerified
    ? "var(--color-success)"
    : isRejected
      ? "var(--color-danger)"
      : isPending
        ? "var(--text-muted)"
        : "var(--color-warning)";

  const statusBg = isVerified
    ? "var(--color-success-bg)"
    : isRejected
      ? "var(--color-danger-bg)"
      : isPending
        ? "rgba(100, 116, 139, 0.12)"
        : "var(--color-warning-bg)";

  const statusLabel = isVerified
    ? "Approved"
    : isRejected
      ? "Declined"
      : isPending
        ? "Incomplete Draft"
        : "Under Review";

  return (
    <div
      onClick={() => onSelect(item)}
      className="card interactive-card flex flex-col justify-between relative overflow-hidden"
      style={{ padding: "0.85rem 0.98rem" }}
    >
      <div>
        {/* Card Header: Entity Type Tag & Status */}
        <div
          className="flex justify-between items-center"
          style={{ marginBottom: "0.68rem" }}
        >
          <span
            className="font-bold uppercase rounded-xs flex items-center"
            style={{
              fontSize: "0.65rem",
              letterSpacing: "0.06em",
              color: isDriver
                ? "var(--text-brand)"
                : isVehicle
                  ? "#0f766e"
                  : isBank
                    ? "#b45309"
                    : "var(--color-info)",
              background: isDriver
                ? "var(--brand-primary-subtle)"
                : isVehicle
                  ? "rgba(20, 184, 166, 0.14)"
                  : isBank
                    ? "rgba(245, 158, 11, 0.14)"
                    : "rgba(14, 165, 233, 0.12)",
              padding: "0.18rem 0.44rem",
              gap: "0.32rem",
            }}
          >
            {isDriver ? (
              <BadgeCheck size={12} />
            ) : isVehicle ? (
              <Car size={12} />
            ) : isBank ? (
              <Landmark size={12} />
            ) : (
              <Building2 size={12} />
            )}
            <span>
              {item.entityType === "DRIVER"
                ? "DRIVER KYC"
                : item.entityType === "VEHICLE"
                  ? "VEHICLE VERIFICATION"
                  : item.entityType === "BANK"
                    ? item.bankOwnerType === "FLEET"
                      ? "FLEET BANK ACCOUNT"
                      : "DRIVER BANK ACCOUNT"
                    : item.entityType === "FLEET"
                      ? "FLEET KYC"
                      : item.entityType === "CORPORATE"
                        ? "CORPORATE KYC"
                        : "VENDOR KYC"}
            </span>
          </span>

          <span
            className="font-bold rounded-xs"
            style={{
              fontSize: "0.65rem",
              letterSpacing: "0.04em",
              color: statusColor,
              background: statusBg,
              padding: "0.18rem 0.44rem",
            }}
          >
            {statusLabel}
          </span>
        </div>

        {/* Verification Type Badge (Drivers & Vendors only) */}
        {(item.entityType === "DRIVER" || item.entityType === "VENDOR") && (
          <div className="flex flex-wrap items-center gap-1.5" style={{ marginBottom: "0.55rem" }}>
            <span
              className="inline-flex items-center rounded-xs font-bold uppercase"
              style={{
                fontSize: "0.62rem",
                letterSpacing: "0.05em",
                padding: "0.15rem 0.44rem",
                background: isDocUpdate
                  ? "rgba(245, 158, 11, 0.16)"
                  : "rgba(100, 116, 139, 0.12)",
                color: isDocUpdate ? "#d97706" : "var(--text-secondary)",
                border: isDocUpdate
                  ? "1px solid rgba(245, 158, 11, 0.35)"
                  : "1px solid var(--border-subtle)",
              }}
            >
              {isDocUpdate
                ? `Document Update Verification${updatedDocTypes.length > 0 ? ` (${updatedDocTypes.length})` : ""}`
                : "Onboarding Verification"}
            </span>
            {isDriver && item.bankVerificationStatus === "PENDING" && (
              <span
                className="inline-flex items-center gap-1 rounded-xs font-bold uppercase"
                style={{
                  fontSize: "0.62rem",
                  letterSpacing: "0.04em",
                  padding: "0.15rem 0.44rem",
                  background: "rgba(245, 158, 11, 0.16)",
                  color: "#d97706",
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                }}
              >
                <Landmark size={10} /> Bank Review Pending
              </span>
            )}
          </div>
        )}

        <div
          className="flex items-center"
          style={{ gap: "0.62rem", marginBottom: "0.68rem" }}
        >
          <div
            className="rounded-full flex items-center justify-center font-bold flex-shrink-0"
            style={{
              width: "36px",
              height: "36px",
              background: isDriver
                ? "var(--brand-violet-gradient)"
                : isBank
                  ? "linear-gradient(135deg, #f59e0b, #d97706)"
                  : "linear-gradient(135deg, #0ea5e9, #0284c7)",
              fontSize: "0.88rem",
              color: "#ffffff",
            }}
          >
            {item.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="overflow-hidden">
            <div className="text-body-xl font-bold text-primary whitespace-nowrap overflow-hidden text-ellipsis">
              {item.name}
            </div>
            {item.organizationName && (
              <div
                className="text-sm font-medium whitespace-nowrap overflow-hidden text-ellipsis"
                style={{ color: "var(--brand-secondary)" }}
              >
                {item.organizationName}
              </div>
            )}
            <div
              className="text-sm text-muted flex items-center mt-snug"
              style={{ gap: "0.3rem" }}
            >
              <Phone size={12} />
              <span>{item.phone || "Email contact only"}</span>
            </div>
            {item.email && (
              <div
                className="text-label text-muted flex items-center"
                style={{ gap: "0.3rem", marginTop: "0.1rem" }}
              >
                <Mail size={12} style={{ flexShrink: 0 }} />
                <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                  {item.email}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Vehicle or Organization Specs */}
        <div
          className="bg-card-elevated rounded-sm mb-3 flex flex-col text-sm"
          style={{ padding: "0.625rem 0.75rem", gap: "0.375rem" }}
        >
          {isBank ? (
            <>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Beneficiary:</span>
                <span className="font-bold text-primary text-right">
                  {item.bankOwnerType === "FLEET"
                    ? `${item.fleetName || "Fleet"}${item.fleetCode ? ` (${item.fleetCode})` : ""}`
                    : item.organizationName?.replace(/^Driver ·\s*/, "") || item.name}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Account No:</span>
                <span className="text-mono font-bold text-primary">
                  {item.bankAccountNumber
                    ? `••••${item.bankAccountNumber.slice(-4)}`
                    : "Not Provided"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">IFSC &amp; Bank:</span>
                <span className="text-mono font-semibold text-brand text-right">
                  {item.bankIfsc || "—"}
                  {item.bankName ? ` · ${item.bankName}` : ""}
                </span>
              </div>
              {item.upiId && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted">UPI ID:</span>
                  <span className="text-mono text-secondary text-right">{item.upiId}</span>
                </div>
              )}
            </>
          ) : isVehicle ? (
            <>
              <div className="flex justify-between">
                <span className="text-muted">Owning Fleet:</span>
                <span className="font-bold text-primary">
                  {item.fleetName ? `${item.fleetName} (${item.fleetCode || ""})` : "Independent / Unknown"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Submitted By:</span>
                <span className="text-secondary font-semibold">
                  {item.submittedByName || item.fleetName || "Fleet Owner"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Category & Model:</span>
                <span className="text-secondary">
                  {item.vehicleType
                    ? `${item.vehicleType}${item.vehicleModel ? ` · ${item.vehicleModel}` : ""}`
                    : item.vehicleModel || "Unspecified"}
                </span>
              </div>
            </>
          ) : isDriver ? (
            <>
              {item.isFleetDriver && (
                <div className="flex justify-between">
                  <span className="text-muted">Fleet Link:</span>
                  <span className="font-bold" style={{ color: "var(--text-brand)" }}>
                    {item.fleetName || "Fleet Driver"} (Identity KYC Only)
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted">Vehicle Plate:</span>
                <span className="font-bold text-primary">
                  {item.isFleetDriver ? "Provided by Fleet" : item.vehiclePlate || "Not Registered"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Class & Model:</span>
                <span className="text-secondary">
                  {item.vehicleType
                    ? `${item.vehicleType}${item.vehicleModel ? ` · ${item.vehicleModel}` : ""}`
                    : item.vehicleModel || "Unspecified"}
                </span>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-muted">Bank Details:</span>
                <span className="font-semibold text-right">
                  {item.bankAccountNumber && item.bankIfsc ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-mono text-primary">
                        ••••{item.bankAccountNumber.slice(-4)} · {item.bankIfsc}
                      </span>
                      <span
                        className="rounded-xs font-bold uppercase"
                        style={{
                          fontSize: "0.58rem",
                          padding: "0.1rem 0.35rem",
                          background:
                            item.bankVerificationStatus === "VERIFIED"
                              ? "var(--color-success-bg)"
                              : item.bankVerificationStatus === "REJECTED"
                                ? "var(--color-danger-bg)"
                                : "var(--color-warning-bg)",
                          color:
                            item.bankVerificationStatus === "VERIFIED"
                              ? "var(--color-success)"
                              : item.bankVerificationStatus === "REJECTED"
                                ? "var(--color-danger)"
                                : "var(--color-warning)",
                        }}
                      >
                        {item.bankVerificationStatus || "PENDING"}
                      </span>
                    </span>
                  ) : (
                    <span className="text-muted">Not Submitted</span>
                  )}
                </span>
              </div>
              {item.submittedAt && (
                <div className="flex justify-between">
                  <span className="text-muted">Joined:</span>
                  <span className="text-secondary">
                    {new Date(item.submittedAt).toLocaleString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              )}
              {item.latestApproval && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted">Reviewed By:</span>
                  <span className="text-primary font-semibold text-right">
                    {item.latestApproval.reviewedByName} ·{" "}
                    {new Date(item.latestApproval.reviewedAt).toLocaleString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex justify-between">
                <span className="text-muted">GST Number:</span>
                <span className="font-bold text-primary">
                  {item.gstNumber || "Not Provided"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">HQ City:</span>
                <span className="text-secondary">
                  {item.address || item.location?.address || "Unspecified"}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Live Location Tag */}
        {item.location && (
          <div
            className="flex items-center text-xs text-muted mb-3 whitespace-nowrap overflow-hidden text-ellipsis"
            style={{ gap: "0.375rem" }}
          >
            <MapPin size={12} />
            <span className="overflow-hidden text-ellipsis">
              {item.location.address}
            </span>
          </div>
        )}

        {/* Rejection notice if present */}
        {isRejected && item.rejectionReason && (
          <div
            className="bg-danger-subtle rounded-xs p-2 text-xs text-danger mb-3"
            style={{ border: "1px solid var(--color-danger-border)" }}
          >
            <strong>Decline Reason:</strong> {item.rejectionReason}
          </div>
        )}
      </div>

      {/* Card Footer: Document count & Action buttons */}
      <div>
        <div className="flex justify-between items-center border-t border-subtle pt-3 mb-3 text-sm">
          <span className="text-muted flex items-center gap-tight">
            {isBank && item.bankOwnerType === "FLEET" ? (
              <>
                <Landmark size={13} />
                <span>Submitted via Fleet Portal</span>
              </>
            ) : (
              <>
                <FileText size={13} />
                <span>{item.documents?.length ?? 0} Docs Uploaded</span>
              </>
            )}
          </span>
          <span className="text-muted text-xs">
            {new Date(item.submittedAt).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            })}
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSelect(item);
            }}
            className="flex-1 p-2 bg-surface-elevated text-primary text-sm font-semibold cursor-pointer"
            style={{
              borderRadius: "6px",
              border: "1px solid var(--border-light)",
              transition: "background 0.15s ease",
            }}
          >
            Inspect Details →
          </button>

          {isUnderReview && (
            <>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onApproveQuick(item);
                }}
                title="Quick Approve"
                className="py-2 px-3 text-sm font-bold cursor-pointer"
                style={{
                  borderRadius: "6px",
                  background: "rgba(16, 185, 129, 0.15)",
                  border: "1px solid rgba(16, 185, 129, 0.3)",
                  color: "#10b981",
                }}
              >
                Approve
              </button>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDeclineQuick(item);
                }}
                title="Decline with Reason"
                className="py-2 px-3 text-sm font-bold cursor-pointer"
                style={{
                  borderRadius: "6px",
                  background: "rgba(244, 63, 94, 0.15)",
                  border: "1px solid rgba(244, 63, 94, 0.3)",
                  color: "#f43f5e",
                }}
              >
                Decline
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
