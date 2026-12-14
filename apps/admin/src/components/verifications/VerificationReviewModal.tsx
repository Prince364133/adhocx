"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  DigioComplianceAlert,
  DriverKycDocument,
  VerificationItem,
  VerificationRejectionItem,
} from "../../lib/api/types";
import {
  adminApi,
  handleDocumentImageError,
  resolveDocumentUrl,
} from "../../lib/api/client";
import { Modal } from "../Modal";
import { Button } from "../common/Button";
import { DocumentPreviewModal } from "./DocumentPreviewModal";

export type ReviewModalMode = "APPROVE" | "REJECT";

export interface ReviewChecklistEntry {
  key: string;
  label: string;
  category:
    | "BASIC_DETAILS"
    | "IDENTITY_DOC"
    | "FACE_VERIFICATION"
    | "VEHICLE_DETAIL"
    | "VEHICLE_DOC"
    | "VENDOR_DETAILS"
    | "VENDOR_DOC";
  kind: "FIELD" | "DOCUMENT";
  value?: string;
  document?: DriverKycDocument;
  docIndex?: number;
}

interface VerificationReviewModalProps {
  isOpen: boolean;
  mode: ReviewModalMode;
  target: VerificationItem | null;
  isProcessing: boolean;
  approvalBlockers?: DigioComplianceAlert[];
  initialOverrideReason?: string;
  onModeChange: (mode: ReviewModalMode) => void;
  onConfirmApprove: (params: {
    item: VerificationItem;
    notes: string;
    overrideReason?: string;
    verifiedChecklist: string[];
  }) => Promise<boolean> | void;
  onConfirmReject: (params: {
    item: VerificationItem;
    reason: string;
    rejectedItems: VerificationRejectionItem[];
  }) => Promise<boolean> | void;
  onClose: () => void;
}

const REJECT_PRESETS = [
  "Blurry or unreadable image",
  "Document expired or invalid",
  "Details mismatch with applicant profile",
  "Incomplete or cropped document",
  "Wrong document uploaded",
];

function canonicalDocKey(rawType?: string): {
  key: string;
  category: ReviewChecklistEntry["category"];
} {
  const upper = (rawType || "").trim().toUpperCase();
  if (upper === "PROFILE_PHOTO" || upper === "SELFIE" || upper.includes("PROFILE")) {
    return { key: "PROFILE_PHOTO", category: "FACE_VERIFICATION" };
  }
  if (upper === "DRIVING_LICENSE" || upper === "DL_FRONT" || upper === "DRIVING_LICENSE_FRONT" || upper.includes("DL")) {
    return { key: "DRIVING_LICENSE", category: "IDENTITY_DOC" };
  }
  if (upper === "AADHAR_FRONT" || upper === "AADHAAR_FRONT" || upper === "AADHAAR" || upper === "AADHAR") {
    return { key: "AADHAR_FRONT", category: "IDENTITY_DOC" };
  }
  if (upper === "AADHAR_BACK" || upper === "AADHAAR_BACK") {
    return { key: "AADHAR_BACK", category: "IDENTITY_DOC" };
  }
  if (upper === "PAN_CARD" || upper === "PAN" || upper.includes("PAN")) {
    return { key: "PAN_CARD", category: "IDENTITY_DOC" };
  }
  if (upper === "RC_BACK" || upper.includes("PERMIT")) {
    return { key: "RC_BACK", category: "VEHICLE_DOC" };
  }
  if (upper === "RC_FRONT" || upper === "RC_BOOK" || upper.includes("RC")) {
    return { key: "RC_FRONT", category: "VEHICLE_DOC" };
  }
  if (upper === "INSURANCE" || upper.includes("INSUR")) {
    return { key: "INSURANCE", category: "VEHICLE_DOC" };
  }
  if (upper === "VEHICLE_PHOTO" || upper.includes("VEHICLE")) {
    return { key: "VEHICLE_PHOTO", category: "VEHICLE_DOC" };
  }
  return {
    key: upper || "DOCUMENT",
    category: "IDENTITY_DOC",
  };
}

export const VerificationReviewModal: React.FC<VerificationReviewModalProps> = ({
  isOpen,
  mode,
  target,
  isProcessing,
  approvalBlockers,
  initialOverrideReason = "",
  onModeChange,
  onConfirmApprove,
  onConfirmReject,
  onClose,
}) => {
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [driverDetail, setDriverDetail] = useState<any | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [overallNotes, setOverallNotes] = useState("");
  const [overrideReason, setOverrideReason] = useState(initialOverrideReason);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);

  const targetId = target?.id;
  const targetEntityType = target?.entityType;

  useEffect(() => {
    if (!isOpen || !targetId) return;
    setOverallNotes("");
    setItemNotes({});
    setOverrideReason(initialOverrideReason);
    setPreviewIdx(null);

    if (targetEntityType === "DRIVER") {
      setLoadingDetail(true);
      adminApi
        .getDriverDetails(targetId)
        .then((detail) => setDriverDetail(detail))
        .catch(() => setDriverDetail(null))
        .finally(() => setLoadingDetail(false));
    } else {
      setDriverDetail(null);
      setLoadingDetail(false);
    }
  }, [isOpen, targetId, targetEntityType, initialOverrideReason]);

  const effectiveDocs = useMemo<DriverKycDocument[]>(() => {
    if (!target) return [];
    const detailDocs = Array.isArray(driverDetail?.documents)
      ? driverDetail.documents
      : [];
    const baseDocs = detailDocs.length > 0 ? detailDocs : target.documents || [];
    const seen = new Set<string>();
    const out: DriverKycDocument[] = [];
    for (const d of baseDocs) {
      if (!d?.fileUrl) continue;
      const { key } = canonicalDocKey(d.documentType);
      const dedupeKey =
        target.entityType === "DRIVER" ? key : `${d.documentType}:${d.id}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        ...d,
        fileUrl: resolveDocumentUrl(d.fileUrl),
      });
    }
    return out;
  }, [target, driverDetail]);

  const checklist = useMemo<ReviewChecklistEntry[]>(() => {
    if (!target) return [];
    const entries: ReviewChecklistEntry[] = [];

    if (target.entityType === "DRIVER") {
      const kyc =
        driverDetail?.kycDocuments && typeof driverDetail.kycDocuments === "object"
          ? driverDetail.kycDocuments
          : {};
      const fullName = driverDetail?.fullName || target.name;
      const phone = driverDetail?.phone || target.phone;
      const email = driverDetail?.email || target.email;
      const dob = driverDetail?.dateOfBirth || kyc.dateOfBirth || target.dateOfBirth;
      const gender = driverDetail?.gender || kyc.gender || target.gender;
      const address =
        driverDetail?.address || kyc.address || target.address || target.location?.address;
      const emergencyName =
        driverDetail?.emergencyContactName ||
        kyc.emergencyContactName ||
        target.emergencyContactName;
      const emergencyPhone =
        driverDetail?.emergencyContactPhone ||
        kyc.emergencyContactPhone ||
        target.emergencyContactPhone;

      const vPlate =
        driverDetail?.vehiclePlate || kyc.rcNumber || target.vehiclePlate;
      const vType = driverDetail?.vehicleType || target.vehicleType;
      const vModel = driverDetail?.vehicleModel || target.vehicleModel;
      const vYear = driverDetail?.modelYear || kyc.modelYear || target.modelYear;
      const vColor =
        driverDetail?.vehicleColor || kyc.vehicleColor || target.vehicleColor;
      const dlNumber = driverDetail?.dlNumber || kyc.dlNumber || target.dlNumber;
      const panNumber = driverDetail?.panNumber || kyc.panNumber || target.panNumber;

      entries.push({
        key: "FULL_NAME",
        label: "Full Legal Name",
        category: "BASIC_DETAILS",
        kind: "FIELD",
        value: fullName || "Not provided",
      });
      entries.push({
        key: "PHONE",
        label: "Mobile Number",
        category: "BASIC_DETAILS",
        kind: "FIELD",
        value: phone || "Not provided",
      });
      if (email) {
        entries.push({
          key: "EMAIL",
          label: "Email Address",
          category: "BASIC_DETAILS",
          kind: "FIELD",
          value: email,
        });
      }
      if (dob) {
        entries.push({
          key: "DATE_OF_BIRTH",
          label: "Date of Birth",
          category: "BASIC_DETAILS",
          kind: "FIELD",
          value: String(dob),
        });
      }
      if (gender) {
        entries.push({
          key: "GENDER",
          label: "Gender",
          category: "BASIC_DETAILS",
          kind: "FIELD",
          value: String(gender),
        });
      }
      if (address) {
        entries.push({
          key: "ADDRESS",
          label: "Residential Address",
          category: "BASIC_DETAILS",
          kind: "FIELD",
          value: String(address),
        });
      }
      if (emergencyName || emergencyPhone) {
        entries.push({
          key: "EMERGENCY_CONTACT",
          label: "Emergency Contact",
          category: "BASIC_DETAILS",
          kind: "FIELD",
          value: [emergencyName, emergencyPhone].filter(Boolean).join(" · "),
        });
      }

      const vehicleSummary = [
        vType,
        vPlate,
        vModel,
        vYear ? `Year ${vYear}` : null,
        vColor,
      ]
        .filter(Boolean)
        .join(" · ");
      if (vehicleSummary) {
        entries.push({
          key: "VEHICLE_DETAILS",
          label: "Vehicle Details",
          category: "VEHICLE_DETAIL",
          kind: "FIELD",
          value: vehicleSummary,
        });
      }
      if (dlNumber) {
        entries.push({
          key: "DRIVING_LICENSE",
          label: "Driving License Number",
          category: "IDENTITY_DOC",
          kind: "FIELD",
          value: String(dlNumber),
        });
      }
      if (panNumber) {
        entries.push({
          key: "PAN_CARD",
          label: "PAN Number",
          category: "IDENTITY_DOC",
          kind: "FIELD",
          value: String(panNumber),
        });
      }

      effectiveDocs.forEach((doc, idx) => {
        const { key, category } = canonicalDocKey(doc.documentType);
        // Merge document onto existing field entry if same key (e.g., DRIVING_LICENSE / PAN_CARD),
        // or append as a document entry so every doc has its own previewable row.
        const existingIdx = entries.findIndex(
          (e) => e.key === key && e.kind === "FIELD",
        );
        if (existingIdx !== -1 && (key === "DRIVING_LICENSE" || key === "PAN_CARD")) {
          entries[existingIdx] = {
            ...entries[existingIdx],
            label: doc.title || entries[existingIdx].label,
            kind: "DOCUMENT",
            document: doc,
            docIndex: idx,
          };
          return;
        }
        entries.push({
          key,
          label: doc.title || doc.documentType,
          category,
          kind: "DOCUMENT",
          document: doc,
          docIndex: idx,
        });
      });
    } else {
      entries.push({
        key: "CONTACT_NAME",
        label: target.entityType === "FLEET" ? "Fleet Owner Name" : "Contact Name",
        category: "VENDOR_DETAILS",
        kind: "FIELD",
        value: target.name || "Not provided",
      });
      if (target.organizationName) {
        entries.push({
          key: "ORGANIZATION_NAME",
          label: "Organization Name",
          category: "VENDOR_DETAILS",
          kind: "FIELD",
          value: target.organizationName,
        });
      }
      entries.push({
        key: "PHONE",
        label: "Mobile Number",
        category: "VENDOR_DETAILS",
        kind: "FIELD",
        value: target.phone || "Not provided",
      });
      if (target.email) {
        entries.push({
          key: "EMAIL",
          label: "Email Address",
          category: "VENDOR_DETAILS",
          kind: "FIELD",
          value: target.email,
        });
      }
      if (target.gstNumber) {
        entries.push({
          key: "GST_NUMBER",
          label: "GST Number",
          category: "VENDOR_DETAILS",
          kind: "FIELD",
          value: target.gstNumber,
        });
      }
      if (target.address || target.location?.address) {
        entries.push({
          key: "ADDRESS",
          label: "Address",
          category: "VENDOR_DETAILS",
          kind: "FIELD",
          value: target.address || target.location?.address || "",
        });
      }
      effectiveDocs.forEach((doc, idx) => {
        entries.push({
          key: doc.documentType || `VENDOR_DOC_${idx}`,
          label: doc.title || doc.documentType || `Document ${idx + 1}`,
          category: "VENDOR_DOC",
          kind: "DOCUMENT",
          document: doc,
          docIndex: idx,
        });
      });
    }

    return entries;
  }, [target, driverDetail, effectiveDocs]);

  // Reset default selection whenever modal opens, mode switches, or target/checklist changes.
  useEffect(() => {
    if (!isOpen || !target) return;
    if (mode === "APPROVE") {
      setCheckedKeys(new Set(checklist.map((c) => c.key)));
    } else {
      setCheckedKeys((prev) => {
        // If switching directly from APPROVE with unchecked items, keep those flagged
        return prev.size > 0 && prev.size < checklist.length ? prev : new Set();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, target?.id, mode, checklist.length]);

  const toggleKey = (key: string) => {
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAll = () => setCheckedKeys(new Set(checklist.map((c) => c.key)));
  const clearAll = () => setCheckedKeys(new Set());

  const totalCount = checklist.length;
  const checkedCount = checklist.filter((c) => checkedKeys.has(c.key)).length;
  const allChecked = totalCount > 0 && checkedCount === totalCount;
  const uncheckedEntries = checklist.filter((c) => !checkedKeys.has(c.key));
  const selectedRejectEntries = checklist.filter((c) => checkedKeys.has(c.key));

  const needsOverride =
    target?.entityType === "DRIVER" &&
    ((approvalBlockers && approvalBlockers.length > 0) ||
      target?.verificationStatus === "PENDING");

  const handleSwitchToRejectWithUnchecked = () => {
    const flagged = new Set(uncheckedEntries.map((e) => e.key));
    setCheckedKeys(flagged);
    onModeChange("REJECT");
  };

  const buildRejectionSummary = (): string => {
    const baseNote = overallNotes.trim();
    if (selectedRejectEntries.length === 0) return baseNote;
    const itemLines = selectedRejectEntries.map((entry) => {
      const note = (itemNotes[entry.key] || "").trim();
      return note ? `${entry.label}: ${note}` : entry.label;
    });
    if (baseNote) {
      return `${baseNote} (${itemLines.join("; ")})`;
    }
    return `Please update: ${itemLines.join("; ")}`;
  };

  const canApprove = allChecked && !isProcessing && !loadingDetail;
  const canReject =
    !isProcessing &&
    !loadingDetail &&
    selectedRejectEntries.length > 0 &&
    (overallNotes.trim().length > 0 ||
      selectedRejectEntries.some((e) => (itemNotes[e.key] || "").trim().length > 0));

  const handleApproveSubmit = () => {
    if (!target || !canApprove) return;
    void onConfirmApprove({
      item: target,
      notes: overallNotes.trim() || "All documents and details verified by Admin",
      overrideReason: needsOverride
        ? overrideReason.trim() || "Approved by admin override"
        : undefined,
      verifiedChecklist: checklist.map((c) => c.key),
    });
  };

  const handleRejectSubmit = () => {
    if (!target || !canReject) return;
    const rejectedItems: VerificationRejectionItem[] = selectedRejectEntries.map(
      (entry) => ({
        key: entry.key,
        label: entry.label,
        category: entry.category,
        ...(itemNotes[entry.key]?.trim()
          ? { note: itemNotes[entry.key].trim() }
          : overallNotes.trim()
            ? { note: overallNotes.trim() }
            : {}),
      }),
    );
    void onConfirmReject({
      item: target,
      reason: buildRejectionSummary(),
      rejectedItems,
    });
  };

  const fieldEntries = checklist.filter((c) => c.kind === "FIELD");
  const docEntries = checklist.filter((c) => c.kind === "DOCUMENT");
  const activePreviewDoc =
    previewIdx !== null ? effectiveDocs[previewIdx] || null : null;

  return (
    <>
      <Modal
        isOpen={isOpen && Boolean(target)}
        onClose={() => {
          if (!isProcessing) onClose();
        }}
        title={
          mode === "APPROVE"
            ? "Review & Approve Application"
            : "Select Issues & Reject Application"
        }
        subtitle={
          target
            ? mode === "APPROVE"
              ? `Verify all incoming details and documents for ${target.name} before approving`
              : `Select only the documents or fields that need to be re-uploaded/fixed by ${target.name}`
            : undefined
        }
        variant={mode === "APPROVE" ? "success" : "danger"}
        size="xl"
        closeOnBackdrop={!isProcessing}
        icon={
          mode === "APPROVE" ? (
            <ShieldCheck size={18} color="var(--color-success)" />
          ) : (
            <AlertTriangle size={18} color="var(--color-danger)" />
          )
        }
        footer={
          <div className="flex justify-between items-center w-full gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              {mode === "APPROVE" ? (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={isProcessing}
                  onClick={() => {
                    if (uncheckedEntries.length > 0) {
                      handleSwitchToRejectWithUnchecked();
                    } else {
                      setCheckedKeys(new Set());
                      onModeChange("REJECT");
                    }
                  }}
                >
                  Switch to Reject
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isProcessing}
                  onClick={() => {
                    setCheckedKeys(new Set(checklist.map((c) => c.key)));
                    onModeChange("APPROVE");
                  }}
                >
                  Switch to Approve
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                onClick={onClose}
                disabled={isProcessing}
              >
                Cancel
              </Button>
              {mode === "APPROVE" ? (
                <Button
                  variant="success"
                  size="md"
                  loading={isProcessing}
                  disabled={!canApprove}
                  onClick={handleApproveSubmit}
                  leftIcon={<CheckCircle2 size={15} />}
                >
                  {isProcessing ? "Approving..." : "Accept & Approve"}
                </Button>
              ) : (
                <Button
                  variant="danger"
                  size="md"
                  loading={isProcessing}
                  disabled={!canReject}
                  onClick={handleRejectSubmit}
                  leftIcon={<XCircle size={15} />}
                >
                  {isProcessing ? "Rejecting..." : "Confirm Reject"}
                </Button>
              )}
            </div>
          </div>
        }
      >
        {target && (
          <div className="flex flex-col gap-4">
            {/* Top summary & mode bar */}
            <div className="bg-card-elevated rounded-md border px-4 py-3 flex justify-between items-center gap-3 flex-wrap">
              <div className="text-base">
                <div className="flex items-center gap-2 flex-wrap">
                  <strong className="text-primary">{target.name}</strong>
                  {target.organizationName ? (
                    <span className="text-secondary"> · {target.organizationName}</span>
                  ) : null}
                  {(target.entityType === "DRIVER" || target.entityType === "VENDOR") && (
                    <span
                      className="text-xs font-bold px-2 py-0.5 rounded-full"
                      style={{
                        background:
                          target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                            ? "rgba(245, 158, 11, 0.16)"
                            : "rgba(100, 116, 139, 0.12)",
                        color:
                          target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                            ? "#d97706"
                            : "var(--text-secondary)",
                        border:
                          target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                            ? "1px solid rgba(245, 158, 11, 0.35)"
                            : "1px solid var(--border-subtle)",
                      }}
                    >
                      {target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                        ? "Document Update Verification"
                        : "Onboarding Verification"}
                    </span>
                  )}
                </div>
                <div className="text-xs text-muted mt-0.5">
                  {target.entityType} · {target.phone || "No phone"}
                  {target.email ? ` · ${target.email}` : ""}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className="text-xs font-bold px-2.5 py-1 rounded-full"
                  style={{
                    background:
                      mode === "APPROVE"
                        ? allChecked
                          ? "var(--color-success-bg)"
                          : "var(--color-warning-bg)"
                        : selectedRejectEntries.length > 0
                          ? "var(--color-danger-bg)"
                          : "var(--bg-surface)",
                    color:
                      mode === "APPROVE"
                        ? allChecked
                          ? "var(--color-success)"
                          : "var(--color-warning)"
                        : selectedRejectEntries.length > 0
                          ? "var(--color-danger)"
                          : "var(--text-muted)",
                    border: "1px solid var(--border)",
                  }}
                >
                  {mode === "APPROVE"
                    ? `${checkedCount} / ${totalCount} Checked`
                    : `${selectedRejectEntries.length} Item${selectedRejectEntries.length === 1 ? "" : "s"} Flagged`}
                </span>
                <button
                  type="button"
                  onClick={allChecked ? clearAll : selectAll}
                  className="text-xs font-semibold text-brand bg-transparent border-0 cursor-pointer underline"
                >
                  {allChecked ? "Uncheck All" : "Check All"}
                </button>
              </div>
            </div>

            {target.verificationType === "DOCUMENT_UPDATE_VERIFICATION" && (
              <div
                className="rounded-md px-3.5 py-2.5 text-sm flex flex-col gap-1.5"
                style={{
                  background: "rgba(245, 158, 11, 0.1)",
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                  color: "#b45309",
                }}
              >
                <div className="font-bold text-xs uppercase">
                  Document Update Verification — Modified Documents
                </div>
                {Array.isArray(target.pendingDocumentChanges?.updatedDocTypes) &&
                target.pendingDocumentChanges!.updatedDocTypes!.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {target.pendingDocumentChanges!.updatedDocTypes!.map((dt) => (
                      <span
                        key={dt}
                        className="text-xs font-bold px-2 py-0.5 rounded"
                        style={{
                          background: "rgba(245, 158, 11, 0.22)",
                          border: "1px solid rgba(245, 158, 11, 0.45)",
                        }}
                      >
                        {dt.replace(/_/g, " ")}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs">
                    Review the updated document submission before restoring partner access.
                  </div>
                )}
              </div>
            )}

            {mode === "APPROVE" && !allChecked && (
              <div
                className="rounded-md px-3.5 py-2.5 text-sm flex items-center justify-between gap-3 flex-wrap"
                style={{
                  background: "var(--color-warning-bg)",
                  border: "1px solid var(--color-warning)",
                  color: "var(--color-warning)",
                }}
              >
                <span>
                  All applicant data &amp; uploaded documents must be checked before accepting.
                </span>
                <button
                  type="button"
                  onClick={handleSwitchToRejectWithUnchecked}
                  className="text-xs font-bold underline bg-transparent border-0 cursor-pointer"
                  style={{ color: "var(--color-danger)" }}
                >
                  Reject &amp; flag unchecked ({uncheckedEntries.length}) →
                </button>
              </div>
            )}

            {loadingDetail ? (
              <div className="py-8 flex items-center justify-center gap-2 text-muted">
                <Loader2 size={18} className="animate-spin" />
                <span>Loading complete applicant profile &amp; documents...</span>
              </div>
            ) : (
              <>
                {/* Incoming Personal / Vehicle / Business Data */}
                <div>
                  <div className="text-xs font-bold uppercase text-muted mb-2 tracking-wider">
                    {mode === "APPROVE"
                      ? "1. Incoming Applicant Details (Checked by Default)"
                      : "1. Select Any Incorrect Applicant Details"}
                  </div>
                  <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
                    {fieldEntries.map((entry) => {
                      const isChecked = checkedKeys.has(entry.key);
                      const isDanger = mode === "REJECT" && isChecked;
                      return (
                        <div
                          key={entry.key}
                          className="border rounded-md p-2.5 flex flex-col gap-2"
                          style={{
                            borderColor: isDanger
                              ? "var(--color-danger)"
                              : isChecked && mode === "APPROVE"
                                ? "rgba(16, 185, 129, 0.4)"
                                : "var(--border)",
                            background: isDanger
                              ? "var(--color-danger-bg)"
                              : "var(--bg-surface-elevated)",
                          }}
                        >
                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleKey(entry.key)}
                              className="mt-1 cursor-pointer"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs text-muted font-semibold">
                                {entry.label}
                              </div>
                              <div className="text-sm text-primary font-semibold break-words">
                                {entry.value}
                              </div>
                            </div>
                          </label>
                          {isDanger && (
                            <input
                              type="text"
                              value={itemNotes[entry.key] || ""}
                              onChange={(e) =>
                                setItemNotes((prev) => ({
                                  ...prev,
                                  [entry.key]: e.target.value,
                                }))
                              }
                              placeholder={`Describe issue with ${entry.label}...`}
                              className="bg-surface border rounded px-2.5 py-1.5 text-xs text-primary w-full"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Uploaded Documents */}
                <div>
                  <div className="text-xs font-bold uppercase text-muted mb-2 tracking-wider">
                    {mode === "APPROVE"
                      ? `2. Uploaded Documents (${docEntries.length})`
                      : `2. Select Defective Documents to Re-Upload (${docEntries.length})`}
                  </div>
                  {docEntries.length === 0 ? (
                    <div className="border border-dashed rounded-md p-4 text-center text-sm text-muted">
                      No uploaded documents found on this application.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {docEntries.map((entry) => {
                        const isChecked = checkedKeys.has(entry.key);
                        const isDanger = mode === "REJECT" && isChecked;
                        const doc = entry.document!;
                        return (
                          <div
                            key={entry.key}
                            className="border rounded-md p-2.5 flex flex-col gap-2"
                            style={{
                              borderColor: isDanger
                                ? "var(--color-danger)"
                                : isChecked && mode === "APPROVE"
                                  ? "rgba(16, 185, 129, 0.4)"
                                  : "var(--border)",
                              background: isDanger
                                ? "var(--color-danger-bg)"
                                : "var(--bg-surface-elevated)",
                            }}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-0 select-none">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleKey(entry.key)}
                                  className="cursor-pointer"
                                />
                                <div
                                  className="bg-surface border rounded overflow-hidden flex items-center justify-center flex-shrink-0"
                                  style={{ width: "44px", height: "44px" }}
                                >
                                  <img
                                    src={doc.fileUrl}
                                    alt={entry.label}
                                    className="w-full h-full object-cover"
                                    onError={handleDocumentImageError}
                                  />
                                  <FileText
                                    size={16}
                                    color="var(--text-muted)"
                                    style={{ position: "absolute", pointerEvents: "none" }}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-primary truncate">
                                    {entry.label}
                                  </div>
                                  <div className="text-xs text-muted">
                                    {doc.documentType}
                                    {entry.value ? ` · ${entry.value}` : ""}
                                  </div>
                                </div>
                              </label>

                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewIdx(entry.docIndex ?? 0)
                                }
                                className="bg-surface border rounded px-2.5 py-1.5 text-xs font-semibold text-brand flex items-center gap-1 cursor-pointer flex-shrink-0"
                              >
                                <Eye size={13} /> Inspect
                              </button>
                            </div>

                            {isDanger && (
                              <div className="pl-7 flex flex-col gap-1.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {REJECT_PRESETS.map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() =>
                                        setItemNotes((prev) => ({
                                          ...prev,
                                          [entry.key]: preset,
                                        }))
                                      }
                                      className="text-xs px-2 py-0.5 rounded border bg-surface text-secondary cursor-pointer"
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                                <input
                                  type="text"
                                  value={itemNotes[entry.key] || ""}
                                  onChange={(e) =>
                                    setItemNotes((prev) => ({
                                      ...prev,
                                      [entry.key]: e.target.value,
                                    }))
                                  }
                                  placeholder={`Exact feedback for ${entry.label} (shown to applicant)...`}
                                  className="bg-surface border rounded px-2.5 py-1.5 text-xs text-primary w-full"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Notes / Override / Overall Rejection Description */}
                {mode === "APPROVE" ? (
                  <div className="flex flex-col gap-2">
                    {needsOverride && (
                      <div
                        className="rounded-md p-3 text-sm"
                        style={{
                          background: "rgba(244, 63, 94, 0.08)",
                          border: "1px solid rgba(244, 63, 94, 0.35)",
                        }}
                      >
                        <div className="font-bold text-danger mb-1 flex items-center gap-1.5">
                          <AlertTriangle size={14} /> Compliance Override Justification
                        </div>
                        <textarea
                          rows={2}
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="Reason for overriding compliance blocker (min 10 chars recommended)"
                          className="form-textarea w-full"
                        />
                      </div>
                    )}
                    <div className="form-group mb-0">
                      <label className="form-label">
                        Approval Notes (Optional)
                      </label>
                      <textarea
                        rows={2}
                        className="form-textarea"
                        placeholder="Optional verification note recorded in audit history..."
                        value={overallNotes}
                        onChange={(e) => setOverallNotes(e.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="form-group mb-0">
                    <label className="form-label">
                      Overall Rejection Description Shown to Applicant{" "}
                      <span className="text-danger">*</span>
                    </label>
                    <textarea
                      rows={3}
                      className="form-textarea"
                      placeholder="Explain clearly what needs to be re-uploaded or corrected (e.g., Aadhaar Front photo is blurry and PAN details are cropped)..."
                      value={overallNotes}
                      onChange={(e) => setOverallNotes(e.target.value)}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Modal>

      <DocumentPreviewModal
        isOpen={previewIdx !== null && activePreviewDoc !== null}
        document={activePreviewDoc}
        documents={effectiveDocs}
        currentIndex={previewIdx ?? 0}
        onNavigate={(nextIdx) => setPreviewIdx(nextIdx)}
        driverInfo={{
          name: target?.name || "",
          phone: target?.phone,
          verificationStatus: target?.verificationStatus,
          vehiclePlate: target?.vehiclePlate,
        }}
        onClose={() => setPreviewIdx(null)}
      />
    </>
  );
};
