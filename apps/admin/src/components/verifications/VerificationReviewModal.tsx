"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  RotateCw,
  ShieldCheck,
  XCircle,
  ZoomIn,
  ZoomOut,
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
import { Drawer } from "../common/Drawer";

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
    | "BANK_DETAILS"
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
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewRotation, setPreviewRotation] = useState(0);
  const [failedThumbKeys, setFailedThumbKeys] = useState<Record<string, boolean>>({});

  const targetId = target?.id;
  const targetEntityId = target?.entityId;
  const targetEntityType = target?.entityType;
  const targetBankOwnerType = target?.bankOwnerType;

  useEffect(() => {
    setPreviewZoom(1);
    setPreviewRotation(0);
  }, [previewIdx]);

  useEffect(() => {
    if (!isOpen || !targetId) return;
    setOverallNotes("");
    setItemNotes({});
    setOverrideReason(initialOverrideReason);
    setPreviewIdx(null);
    setFailedThumbKeys({});

    if (targetEntityType === "BANK") {
      if (targetBankOwnerType === "DRIVER" && targetEntityId) {
        setLoadingDetail(true);
        adminApi
          .getDriverDetails(targetEntityId)
          .then((detail) => setDriverDetail(detail))
          .catch(() => setDriverDetail(null))
          .finally(() => setLoadingDetail(false));
      } else {
        setDriverDetail(null);
        setLoadingDetail(false);
      }
      return;
    }

    if (targetEntityType === "DRIVER") {
      setLoadingDetail(true);
      adminApi
        .getDriverDetails(targetId)
        .then((detail) => setDriverDetail(detail))
        .catch(() => setDriverDetail(null))
        .finally(() => setLoadingDetail(false));
    } else if (targetEntityType === "VEHICLE") {
      setLoadingDetail(true);
      adminApi
        .getVehicleDetails(targetId)
        .then((detail) => setDriverDetail(detail))
        .catch(() => setDriverDetail(null))
        .finally(() => setLoadingDetail(false));
    } else {
      setDriverDetail(null);
      setLoadingDetail(false);
    }
  }, [
    isOpen,
    targetId,
    targetEntityId,
    targetEntityType,
    targetBankOwnerType,
    initialOverrideReason,
  ]);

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
      const bankAccountName =
        driverDetail?.bankAccountName || kyc.bankAccountName || target.bankAccountName;
      const bankAccountNumber =
        driverDetail?.bankAccountNumber || kyc.bankAccountNumber || target.bankAccountNumber;
      const bankIfsc = driverDetail?.bankIfsc || kyc.bankIfsc || target.bankIfsc;
      const bankName = driverDetail?.bankName || kyc.bankName || target.bankName;
      const upiId = driverDetail?.upiId || kyc.upiId || target.upiId;
      const bankVerificationStatus =
        driverDetail?.bankVerificationStatus ||
        kyc.bankVerificationStatus ||
        target.bankVerificationStatus;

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
      if (bankAccountNumber || bankIfsc || bankAccountName || upiId) {
        const bankSummary = [
          bankAccountName ? `Holder: ${bankAccountName}` : null,
          bankName || null,
          bankAccountNumber ? `A/C: ${bankAccountNumber}` : null,
          bankIfsc ? `IFSC: ${bankIfsc}` : null,
          upiId ? `UPI: ${upiId}` : null,
          bankVerificationStatus ? `Status: ${bankVerificationStatus}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        entries.push({
          key: "BANK_DETAILS",
          label: "Bank & Payout Details",
          category: "BANK_DETAILS",
          kind: "FIELD",
          value: bankSummary,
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
    } else if (target.entityType === "VEHICLE") {
      entries.push({
        key: "REGISTRATION_NUMBER",
        label: "Registration Number",
        category: "VEHICLE_DETAIL",
        kind: "FIELD",
        value: target.vehiclePlate || target.name || "Not provided",
      });
      if (target.fleetName) {
        entries.push({
          key: "FLEET_NAME",
          label: "Submitting Fleet",
          category: "VEHICLE_DETAIL",
          kind: "FIELD",
          value: `${target.fleetName}${target.fleetCode ? ` (${target.fleetCode})` : ""}${target.submittedByName ? ` · By ${target.submittedByName}` : ""}`,
        });
      }
      entries.push({
        key: "VEHICLE_CATEGORY",
        label: "Category & Model",
        category: "VEHICLE_DETAIL",
        kind: "FIELD",
        value: [target.vehicleType, target.vehicleModel, target.modelYear ? `Year ${target.modelYear}` : null]
          .filter(Boolean)
          .join(" · ") || "Unspecified",
      });
      effectiveDocs.forEach((doc, idx) => {
        entries.push({
          key: doc.documentType || `VEHICLE_DOC_${idx}`,
          label: doc.title || doc.documentType || `Document ${idx + 1}`,
          category: "VEHICLE_DOC",
          kind: "DOCUMENT",
          document: doc,
          docIndex: idx,
        });
      });
    } else if (target.entityType === "BANK") {
      entries.push({
        key: "BENEFICIARY",
        label: "Beneficiary",
        category: "BANK_DETAILS",
        kind: "FIELD",
        value: target.organizationName || target.name || "Not provided",
      });
      entries.push({
        key: "ACCOUNT_HOLDER_NAME",
        label: "Account Holder Name",
        category: "BANK_DETAILS",
        kind: "FIELD",
        value: target.bankAccountName || target.name || "Not provided",
      });
      entries.push({
        key: "BANK_ACCOUNT_NUMBER",
        label: "Account Number",
        category: "BANK_DETAILS",
        kind: "FIELD",
        value: target.bankAccountNumber || "Not provided",
      });
      entries.push({
        key: "IFSC_CODE",
        label: "IFSC Code",
        category: "BANK_DETAILS",
        kind: "FIELD",
        value: target.bankIfsc || "Not provided",
      });
      if (target.bankName) {
        entries.push({
          key: "BANK_NAME",
          label: "Bank Name",
          category: "BANK_DETAILS",
          kind: "FIELD",
          value: target.branchName
            ? `${target.bankName} · ${target.branchName}`
            : target.bankName,
        });
      }
      if (target.upiId) {
        entries.push({
          key: "UPI_ID",
          label: "UPI ID",
          category: "BANK_DETAILS",
          kind: "FIELD",
          value: target.upiId,
        });
      }
      effectiveDocs.forEach((doc, idx) => {
        entries.push({
          key: doc.documentType || `BANK_DOC_${idx}`,
          label: doc.title || doc.documentType || `Bank Proof ${idx + 1}`,
          category: "BANK_DETAILS",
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

            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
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
          <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
            {/* Top summary & mode bar */}
            <div
              style={{
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: "12px",
                padding: "0.9rem 1.15rem",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.85rem",
                flexWrap: "wrap",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                  <strong className="text-primary" style={{ fontSize: "1rem" }}>
                    {target.name}
                  </strong>
                  {target.organizationName ? (
                    <span className="text-secondary" style={{ fontSize: "0.85rem" }}>
                      · {target.organizationName}
                    </span>
                  ) : null}
                  {(target.entityType === "DRIVER" || target.entityType === "VENDOR") && (
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        padding: "0.2rem 0.65rem",
                        borderRadius: "9999px",
                        background:
                          target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                            ? "rgba(245, 158, 11, 0.14)"
                            : "#eff6ff",
                        color:
                          target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                            ? "#b45309"
                            : "#1d4ed8",
                        border:
                          target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                            ? "1px solid rgba(245, 158, 11, 0.35)"
                            : "1px solid #dbeafe",
                      }}
                    >
                      {target.verificationType === "DOCUMENT_UPDATE_VERIFICATION"
                        ? "Document Update Verification"
                        : "Onboarding Verification"}
                    </span>
                  )}
                </div>
                <div className="text-muted" style={{ fontSize: "0.78rem", marginTop: "0.25rem" }}>
                  {target.entityType} · {target.phone || "No phone"}
                  {target.email ? ` · ${target.email}` : ""}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <span
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    padding: "0.25rem 0.7rem",
                    borderRadius: "9999px",
                    background:
                      mode === "APPROVE"
                        ? allChecked
                          ? "var(--color-success-bg)"
                          : "var(--color-warning-bg)"
                        : selectedRejectEntries.length > 0
                          ? "var(--color-danger-bg)"
                          : "#ffffff",
                    color:
                      mode === "APPROVE"
                        ? allChecked
                          ? "var(--color-success)"
                          : "var(--color-warning)"
                        : selectedRejectEntries.length > 0
                          ? "var(--color-danger)"
                          : "var(--text-muted)",
                    border: "1px solid #e2e8f0",
                    whiteSpace: "nowrap",
                  }}
                >
                  {mode === "APPROVE"
                    ? `${checkedCount} / ${totalCount} Checked`
                    : `${selectedRejectEntries.length} Item${selectedRejectEntries.length === 1 ? "" : "s"} Flagged`}
                </span>
                <button
                  type="button"
                  onClick={allChecked ? clearAll : selectAll}
                  className="bg-transparent border-0 cursor-pointer hover:underline"
                  style={{
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    color: "#2563eb",
                    padding: 0,
                    whiteSpace: "nowrap",
                  }}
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
                  <div
                    className="text-muted uppercase font-bold"
                    style={{
                      fontSize: "0.72rem",
                      letterSpacing: "0.06em",
                      marginBottom: "0.6rem",
                    }}
                  >
                    {mode === "APPROVE"
                      ? "1. Incoming Applicant Details (Checked by Default)"
                      : "1. Select Any Incorrect Applicant Details"}
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                      gap: "0.65rem",
                    }}
                  >
                    {fieldEntries.map((entry) => {
                      const isChecked = checkedKeys.has(entry.key);
                      const isDanger = mode === "REJECT" && isChecked;
                      return (
                        <div
                          key={entry.key}
                          style={{
                            borderRadius: "10px",
                            padding: "0.7rem 0.9rem",
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.5rem",
                            border: isDanger
                              ? "1px solid var(--color-danger)"
                              : isChecked && mode === "APPROVE"
                                ? "1px solid #bfdbfe"
                                : "1px solid #e2e8f0",
                            background: isDanger
                              ? "var(--color-danger-bg)"
                              : isChecked && mode === "APPROVE"
                                ? "#f8fafc"
                                : "#ffffff",
                            transition: "all 0.15s ease",
                          }}
                        >
                          <label
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              gap: "0.65rem",
                              cursor: "pointer",
                              userSelect: "none",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleKey(entry.key)}
                              style={{
                                marginTop: "0.2rem",
                                width: "15px",
                                height: "15px",
                                accentColor: "#2563eb",
                                cursor: "pointer",
                                flexShrink: 0,
                              }}
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div
                                className="text-muted font-semibold"
                                style={{ fontSize: "0.72rem", lineHeight: 1.3 }}
                              >
                                {entry.label}
                              </div>
                              <div
                                className="text-primary font-semibold"
                                style={{
                                  fontSize: "0.84rem",
                                  lineHeight: 1.35,
                                  marginTop: "0.15rem",
                                  wordBreak: "break-word",
                                }}
                              >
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
                              className="bg-surface border rounded text-xs text-primary w-full"
                              style={{ padding: "0.4rem 0.65rem", borderRadius: "6px" }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Uploaded Documents */}
                <div>
                  <div
                    className="text-muted uppercase font-bold"
                    style={{
                      fontSize: "0.72rem",
                      letterSpacing: "0.06em",
                      marginBottom: "0.6rem",
                    }}
                  >
                    {mode === "APPROVE"
                      ? `2. Uploaded Documents (${docEntries.length})`
                      : `2. Select Defective Documents to Re-Upload (${docEntries.length})`}
                  </div>
                  {docEntries.length === 0 ? (
                    <div
                      className="text-muted text-center"
                      style={{
                        border: "1px dashed #cbd5e1",
                        borderRadius: "10px",
                        padding: "1.25rem",
                        fontSize: "0.85rem",
                      }}
                    >
                      No uploaded documents found on this application.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                      {docEntries.map((entry) => {
                        const isChecked = checkedKeys.has(entry.key);
                        const isDanger = mode === "REJECT" && isChecked;
                        const doc = entry.document!;
                        const resolvedThumbUrl = resolveDocumentUrl(doc.fileUrl);
                        const isPdf = resolvedThumbUrl.toLowerCase().split("?")[0].endsWith(".pdf");
                        const thumbFailed = Boolean(failedThumbKeys[entry.key]) || !resolvedThumbUrl;
                        return (
                          <div
                            key={entry.key}
                            style={{
                              borderRadius: "10px",
                              padding: "0.65rem 0.9rem",
                              display: "flex",
                              flexDirection: "column",
                              gap: "0.55rem",
                              border: isDanger
                                ? "1px solid var(--color-danger)"
                                : isChecked && mode === "APPROVE"
                                  ? "1px solid #bfdbfe"
                                  : "1px solid #e2e8f0",
                              background: isDanger
                                ? "var(--color-danger-bg)"
                                : "#ffffff",
                              transition: "all 0.15s ease",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "0.75rem",
                              }}
                            >
                              <label
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "0.75rem",
                                  cursor: "pointer",
                                  flex: 1,
                                  minWidth: 0,
                                  userSelect: "none",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleKey(entry.key)}
                                  style={{
                                    width: "15px",
                                    height: "15px",
                                    accentColor: "#2563eb",
                                    cursor: "pointer",
                                    flexShrink: 0,
                                  }}
                                />
                                <div
                                  style={{
                                    position: "relative",
                                    width: "48px",
                                    height: "48px",
                                    borderRadius: "8px",
                                    overflow: "hidden",
                                    background: "#f8fafc",
                                    border: "1px solid #e2e8f0",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    flexShrink: 0,
                                  }}
                                >
                                  {!isPdf && !thumbFailed ? (
                                    <img
                                      src={resolvedThumbUrl}
                                      alt={entry.label}
                                      style={{
                                        width: "100%",
                                        height: "100%",
                                        objectFit: "cover",
                                        display: "block",
                                      }}
                                      onError={(e) => {
                                        handleDocumentImageError(e, entry.label);
                                        setFailedThumbKeys((prev) => ({
                                          ...prev,
                                          [entry.key]: true,
                                        }));
                                      }}
                                    />
                                  ) : (
                                    <FileText size={18} color="#64748b" />
                                  )}
                                </div>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div
                                    className="font-semibold text-primary"
                                    style={{
                                      fontSize: "0.85rem",
                                      lineHeight: 1.3,
                                      whiteSpace: "nowrap",
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                    }}
                                  >
                                    {entry.label}
                                  </div>
                                  <div
                                    className="text-muted"
                                    style={{
                                      fontSize: "0.73rem",
                                      marginTop: "0.15rem",
                                      whiteSpace: "nowrap",
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                    }}
                                  >
                                    {doc.documentType}
                                    {entry.value ? ` · ${entry.value}` : ""}
                                  </div>
                                </div>
                              </label>

                              <button
                                type="button"
                                onClick={() => setPreviewIdx(entry.docIndex ?? 0)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "0.35rem",
                                  padding: "0.38rem 0.75rem",
                                  borderRadius: "8px",
                                  background: "#eff6ff",
                                  border: "1px solid #dbeafe",
                                  color: "#1d4ed8",
                                  fontSize: "0.75rem",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  flexShrink: 0,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <Eye size={13} /> Inspect
                              </button>
                            </div>

                            {isDanger && (
                              <div
                                style={{
                                  paddingLeft: "1.75rem",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: "0.45rem",
                                }}
                              >
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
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
                                      className="text-secondary cursor-pointer"
                                      style={{
                                        fontSize: "0.72rem",
                                        padding: "0.2rem 0.55rem",
                                        borderRadius: "6px",
                                        border: "1px solid #cbd5e1",
                                        background: "#ffffff",
                                      }}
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
                                  className="bg-surface border text-xs text-primary w-full"
                                  style={{ padding: "0.45rem 0.65rem", borderRadius: "6px" }}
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
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                    {needsOverride && (
                      <div
                        style={{
                          borderRadius: "10px",
                          padding: "0.8rem 0.95rem",
                          fontSize: "0.84rem",
                          background: "rgba(244, 63, 94, 0.06)",
                          border: "1px solid rgba(244, 63, 94, 0.3)",
                        }}
                      >
                        <div
                          className="font-bold text-danger"
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.4rem",
                            marginBottom: "0.4rem",
                            fontSize: "0.8rem",
                          }}
                        >
                          <AlertTriangle size={14} /> Compliance Override Justification
                        </div>
                        <textarea
                          rows={2}
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="Reason for overriding compliance blocker (min 10 chars recommended)"
                          className="form-textarea w-full"
                          style={{ padding: "0.55rem 0.75rem", borderRadius: "8px" }}
                        />
                      </div>
                    )}
                    <div className="form-group mb-0">
                      <label
                        className="form-label"
                        style={{ fontSize: "0.78rem", fontWeight: 600, marginBottom: "0.35rem", display: "block" }}
                      >
                        Approval Notes (Optional)
                      </label>
                      <textarea
                        rows={2}
                        className="form-textarea"
                        style={{ padding: "0.6rem 0.8rem", borderRadius: "8px" }}
                        placeholder="Optional verification note recorded in audit history..."
                        value={overallNotes}
                        onChange={(e) => setOverallNotes(e.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="form-group mb-0">
                    <label
                      className="form-label"
                      style={{ fontSize: "0.78rem", fontWeight: 600, marginBottom: "0.35rem", display: "block" }}
                    >
                      Overall Rejection Description Shown to Applicant{" "}
                      <span className="text-danger">*</span>
                    </label>
                    <textarea
                      rows={3}
                      className="form-textarea"
                      style={{ padding: "0.6rem 0.8rem", borderRadius: "8px" }}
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

      {/* Right-Side Document Preview Drawer */}
      <Drawer
        isOpen={previewIdx !== null && activePreviewDoc !== null}
        onClose={() => setPreviewIdx(null)}
        title={
          activePreviewDoc
            ? activePreviewDoc.title ||
              activePreviewDoc.documentType.replace(/_/g, " ")
            : "Document Preview"
        }
        subtitle={
          target
            ? `${target.name}${target.phone ? ` · ${target.phone}` : ""} · Document ${(previewIdx ?? 0) + 1} of ${effectiveDocs.length}`
            : undefined
        }
        width="min(94vw, 620px)"
        footer={
          activePreviewDoc && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                width: "100%",
              }}
            >
              <Button
                variant="outline"
                size="sm"
                disabled={!previewIdx || previewIdx <= 0}
                onClick={() =>
                  setPreviewIdx((idx) => (idx !== null && idx > 0 ? idx - 1 : idx))
                }
                leftIcon={<ChevronLeft size={14} />}
              >
                Previous
              </Button>
              <span className="text-xs text-muted font-semibold tabular-nums">
                {(previewIdx ?? 0) + 1} / {effectiveDocs.length}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={
                  previewIdx === null || previewIdx >= effectiveDocs.length - 1
                }
                onClick={() =>
                  setPreviewIdx((idx) =>
                    idx !== null && idx < effectiveDocs.length - 1
                      ? idx + 1
                      : idx,
                  )
                }
                rightIcon={<ChevronRight size={14} />}
              >
                Next
              </Button>
            </div>
          )
        }
      >
        {activePreviewDoc && (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", height: "100%" }}>
            {/* Toolbar: Zoom & Rotate & Open Original */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "0.5rem",
                padding: "0.55rem 0.75rem",
                borderRadius: "10px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <button
                  type="button"
                  onClick={() => setPreviewZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.25rem",
                    padding: "0.3rem 0.6rem",
                    borderRadius: "6px",
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <ZoomOut size={13} />
                </button>
                <span
                  className="tabular-nums font-semibold text-primary"
                  style={{ fontSize: "0.75rem", minWidth: "44px", textAlign: "center" }}
                >
                  {Math.round(previewZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.25rem",
                    padding: "0.3rem 0.6rem",
                    borderRadius: "6px",
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <ZoomIn size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRotation((r) => (r + 90) % 360)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    padding: "0.3rem 0.65rem",
                    borderRadius: "6px",
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <RotateCw size={13} /> Rotate
                </button>
              </div>

              {resolveDocumentUrl(activePreviewDoc.fileUrl) && (
                <a
                  href={resolveDocumentUrl(activePreviewDoc.fileUrl)}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    padding: "0.3rem 0.65rem",
                    borderRadius: "6px",
                    background: "#eff6ff",
                    border: "1px solid #dbeafe",
                    color: "#1d4ed8",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  <ExternalLink size={13} /> Open Original
                </a>
              )}
            </div>

            {/* Preview Canvas */}
            <div
              style={{
                flex: 1,
                minHeight: "380px",
                borderRadius: "10px",
                border: "1px solid #e2e8f0",
                background: "#f1f5f9",
                overflow: "auto",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "1rem",
              }}
            >
              {(() => {
                const docUrl = resolveDocumentUrl(activePreviewDoc.fileUrl);
                if (!docUrl) {
                  return (
                    <div className="text-muted text-sm">
                      Document URL is unavailable.
                    </div>
                  );
                }
                if (docUrl.toLowerCase().split("?")[0].endsWith(".pdf")) {
                  return (
                    <iframe
                      src={docUrl}
                      title={activePreviewDoc.title || "PDF Preview"}
                      style={{
                        width: "100%",
                        height: "460px",
                        border: "none",
                        borderRadius: "8px",
                        background: "#ffffff",
                      }}
                    />
                  );
                }
                return (
                  <img
                    src={docUrl}
                    alt={activePreviewDoc.title || activePreviewDoc.documentType}
                    onError={(e) =>
                      handleDocumentImageError(
                        e,
                        activePreviewDoc.title || activePreviewDoc.documentType,
                      )
                    }
                    style={{
                      maxWidth: "100%",
                      maxHeight: "520px",
                      objectFit: "contain",
                      borderRadius: "8px",
                      transform: `scale(${previewZoom}) rotate(${previewRotation}deg)`,
                      transformOrigin: "center center",
                      transition: "transform 0.15s ease",
                    }}
                  />
                );
              })()}
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
};
