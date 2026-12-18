"use client";

import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { adminApi } from "../../lib/api/client";
import { Button, FeedbackBanner } from "../common";

export type AdminDocumentEntityType =
  | "DRIVER"
  | "VENDOR"
  | "FLEET"
  | "CORPORATE"
  | "VEHICLE";

export interface AdminDocSlotOption {
  value: string;
  label: string;
  aliases?: string[];
}

export const ADMIN_KYC_DOCUMENT_SLOTS: AdminDocSlotOption[] = [
  { value: "PROFILE_PHOTO", label: "Profile Photo / Selfie", aliases: ["SELFIE"] },
  { value: "DRIVING_LICENSE_FRONT", label: "Driving License (Front)", aliases: ["DRIVING_LICENSE", "DL_FRONT"] },
  { value: "DRIVING_LICENSE_BACK", label: "Driving License (Back)", aliases: ["DL_BACK"] },
  { value: "RC_BOOK", label: "Vehicle RC Book (Front)", aliases: ["RC_FRONT", "RC"] },
  { value: "RC_BACK", label: "Commercial Permit / RC (Back)" },
  { value: "COMMERCIAL_PERMIT", label: "Commercial / State Permit", aliases: ["PERMIT"] },
  { value: "INSURANCE", label: "Vehicle Insurance" },
  { value: "FITNESS_CERTIFICATE", label: "Fitness Certificate (FC)", aliases: ["FITNESS_CERT", "FC"] },
  { value: "PUC", label: "Pollution Under Control (PUC)" },
  { value: "VEHICLE_PHOTO", label: "Vehicle Photo" },
  { value: "AADHAR_FRONT", label: "Aadhaar Card (Front)", aliases: ["AADHAAR", "AADHAAR_FRONT"] },
  { value: "AADHAR_BACK", label: "Aadhaar Card (Back)", aliases: ["AADHAAR_BACK"] },
  { value: "PAN_CARD", label: "PAN Card", aliases: ["PAN"] },
  { value: "CANCELLED_CHEQUE", label: "Cancelled Cheque / Bank Passbook", aliases: ["BANK_PASSBOOK", "BANK_PROOF"] },
  { value: "POLICE_VERIFICATION", label: "Police Verification Certificate" },
  { value: "OTHER", label: "Other KYC Document", aliases: ["DOCUMENT"] },
];

export const ADMIN_VENDOR_DOCUMENT_SLOTS: AdminDocSlotOption[] = [
  { value: "COMPANY_LOGO", label: "Company Logo", aliases: ["LOGO"] },
  { value: "GST_CERTIFICATE", label: "GST Certificate", aliases: ["GST"] },
  { value: "PAN_CARD", label: "Company PAN Card", aliases: ["PAN"] },
  { value: "COMPANY_REGISTRATION", label: "Incorporation / Registration Certificate", aliases: ["INCORPORATION_CERTIFICATE", "CIN"] },
  { value: "TRADE_LICENSE", label: "Trade / Business License", aliases: ["BUSINESS_LICENSE"] },
  { value: "OWNER_ID_FRONT", label: "Authorized Signatory ID (Front)", aliases: ["ID_PROOF"] },
  { value: "OWNER_ID_BACK", label: "Authorized Signatory ID (Back)" },
  { value: "ADDRESS_PROOF", label: "Business Address Proof" },
  { value: "OTHER", label: "Other Business Document", aliases: ["DOCUMENT"] },
];

export const ADMIN_FLEET_DOCUMENT_SLOTS: AdminDocSlotOption[] = [
  { value: "FLEET_LOGO", label: "Fleet Logo / Branding", aliases: ["LOGO"] },
  { value: "GST_CERTIFICATE", label: "Fleet GST Certificate", aliases: ["GST"] },
  { value: "PAN_CARD", label: "Fleet / Owner PAN Card", aliases: ["PAN"] },
  { value: "OWNER_ID_FRONT", label: "Fleet Owner ID Proof (Front)", aliases: ["ID_PROOF"] },
  { value: "OWNER_ID_BACK", label: "Fleet Owner ID Proof (Back)" },
  { value: "FLEET_AGREEMENT", label: "Signed Fleet Partner Agreement", aliases: ["AGREEMENT", "MSA"] },
  { value: "TRADE_LICENSE", label: "Transport / Trade License", aliases: ["BUSINESS_LICENSE"] },
  { value: "CANCELLED_CHEQUE", label: "Cancelled Cheque / Bank Proof", aliases: ["BANK_PASSBOOK", "BANK_PROOF"] },
  { value: "OTHER", label: "Other Fleet Document", aliases: ["DOCUMENT"] },
];

export const ADMIN_CORPORATE_DOCUMENT_SLOTS: AdminDocSlotOption[] = [
  { value: "GST_CERTIFICATE", label: "Corporate GST Certificate", aliases: ["GST"] },
  { value: "INCORPORATION_CERTIFICATE", label: "CIN / Incorporation Certificate", aliases: ["COMPANY_REGISTRATION", "CIN"] },
  { value: "PAN_CARD", label: "Corporate PAN Card", aliases: ["PAN"] },
  { value: "SIGNED_MSA", label: "Signed Master Service Agreement (MSA)", aliases: ["AGREEMENT", "NDA", "CONTRACT"] },
  { value: "OWNER_ID_FRONT", label: "Authorized Signatory ID Proof", aliases: ["ID_PROOF"] },
  { value: "ADDRESS_PROOF", label: "Registered Office Address Proof" },
  { value: "OTHER", label: "Other Corporate Document", aliases: ["DOCUMENT"] },
];

export const ADMIN_VEHICLE_DOCUMENT_SLOTS: AdminDocSlotOption[] = [
  { value: "RC_FRONT", label: "Vehicle RC Book (Front)", aliases: ["RC_BOOK", "RC"] },
  { value: "RC_BACK", label: "Vehicle RC Book (Back)" },
  { value: "COMMERCIAL_PERMIT", label: "Commercial / State Permit", aliases: ["PERMIT"] },
  { value: "INSURANCE", label: "Commercial Vehicle Insurance" },
  { value: "FITNESS_CERTIFICATE", label: "Fitness Certificate (FC)", aliases: ["FITNESS_CERT", "FC"] },
  { value: "PUC", label: "Pollution Under Control (PUC)" },
  { value: "VEHICLE_PHOTO", label: "Vehicle Exterior Photo" },
  { value: "OTHER", label: "Other Vehicle Document", aliases: ["DOCUMENT"] },
];

const SLOTS_BY_ENTITY: Record<AdminDocumentEntityType, AdminDocSlotOption[]> = {
  DRIVER: ADMIN_KYC_DOCUMENT_SLOTS,
  VENDOR: ADMIN_VENDOR_DOCUMENT_SLOTS,
  FLEET: ADMIN_FLEET_DOCUMENT_SLOTS,
  CORPORATE: ADMIN_CORPORATE_DOCUMENT_SLOTS,
  VEHICLE: ADMIN_VEHICLE_DOCUMENT_SLOTS,
};

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp|pdf)$/i;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

function isAllowedUploadFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase().trim();
  if (ALLOWED_MIME_TYPES.has(mime)) return true;
  if ((!mime || mime === "application/octet-stream") && ALLOWED_EXTENSIONS.test(file.name)) {
    return true;
  }
  return ALLOWED_EXTENSIONS.test(file.name) && mime.startsWith("image/");
}

function resolveCanonicalSlot(
  slots: AdminDocSlotOption[],
  rawType?: string | null,
): string | null {
  const norm = (rawType || "").toUpperCase().trim();
  if (!norm) return null;
  const hit = slots.find(
    (s) => s.value === norm || (Array.isArray(s.aliases) && s.aliases.includes(norm)),
  );
  return hit ? hit.value : null;
}

interface AdminDocumentUploaderProps {
  entityType?: AdminDocumentEntityType;
  entityId?: string;
  entityName?: string;
  driverId?: string;
  driverName?: string;
  existingDocTypes?: string[];
  preferredType?: string | null;
  onUploaded: () => Promise<void> | void;
}

export const AdminEntityDocumentUploader: React.FC<AdminDocumentUploaderProps> = ({
  entityType = "DRIVER",
  entityId,
  entityName,
  driverId,
  driverName,
  existingDocTypes = [],
  preferredType,
  onUploaded,
}) => {
  const targetId = entityId || driverId || "";
  const targetName = entityName || driverName || entityType.toLowerCase();
  const slots = SLOTS_BY_ENTITY[entityType] || ADMIN_KYC_DOCUMENT_SLOTS;
  const defaultSlot = slots[0]?.value || "OTHER";
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedType, setSelectedType] = useState(
    resolveCanonicalSlot(slots, preferredType) ||
      (entityType === "DRIVER" ? "DRIVING_LICENSE_FRONT" : defaultSlot),
  );

  React.useEffect(() => {
    const resolved = resolveCanonicalSlot(slots, preferredType);
    if (resolved) {
      setSelectedType(resolved);
      setFeedback(null);
    } else if (!slots.some((s) => s.value === selectedType)) {
      setSelectedType(entityType === "DRIVER" ? "DRIVING_LICENSE_FRONT" : defaultSlot);
    }
  }, [entityType, preferredType, slots, defaultSlot, selectedType]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const activeSlotObj = slots.find((s) => s.value === selectedType);
  const matchSet = new Set([
    selectedType,
    ...(activeSlotObj?.aliases || []),
  ]);
  const hasExistingForSlot = existingDocTypes.some((t) =>
    matchSet.has((t || "").toUpperCase().trim()),
  );

  const clearSelectedFile = () => {
    if (localPreviewUrl) {
      URL.revokeObjectURL(localPreviewUrl);
    }
    setSelectedFile(null);
    setLocalPreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const processSelectedFile = (file?: File | null) => {
    setFeedback(null);
    if (!file) return;

    if (!isAllowedUploadFile(file)) {
      setFeedback({
        type: "error",
        message: "Unsupported file format. Upload JPG, PNG, WEBP, or PDF files only.",
      });
      clearSelectedFile();
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setFeedback({
        type: "error",
        message: `File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 10 MB limit.`,
      });
      clearSelectedFile();
      return;
    }

    if (localPreviewUrl) {
      URL.revokeObjectURL(localPreviewUrl);
    }
    setSelectedFile(file);
    const isImg =
      file.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name);
    setLocalPreviewUrl(isImg ? URL.createObjectURL(file) : null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    processSelectedFile(e.target.files?.[0]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (uploading) return;
    processSelectedFile(e.dataTransfer.files?.[0]);
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      setFeedback({ type: "error", message: "Select a document file to upload first." });
      return;
    }
    setUploading(true);
    setProgress(25);
    setFeedback(null);

    const timer = window.setInterval(() => {
      setProgress((prev) => (prev < 85 ? prev + 15 : prev));
    }, 180);

    try {
      const res = await adminApi.uploadEntityDocument(
        entityType,
        targetId,
        selectedType,
        selectedFile,
        notes,
      );
      window.clearInterval(timer);
      setProgress(100);
      clearSelectedFile();
      setNotes("");
      setFeedback({
        type: "success",
        message: `${selectedType.replace(/_/g, " ")} (${res.fileName}) uploaded for ${targetName}.`,
      });
      await onUploaded();
    } catch (err: unknown) {
      window.clearInterval(timer);
      setProgress(0);
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to upload document to secure storage.",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveExisting = async () => {
    setRemoving(true);
    setFeedback(null);
    try {
      const res = await adminApi.removeEntityDocument(entityType, targetId, selectedType);
      setFeedback({
        type: "success",
        message: res.message || "Document removed cleanly.",
      });
      await onUploaded();
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to remove KYC document slot.",
      });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div
      className="admin-static-af0a5f26b1"
    >
      <div
        className="admin-static-6a70f6cc94"
      >
        <div className="admin-static-1868a269f6">
          <span
            className="admin-static-f54f3630a4"
          >
            <Upload size={15} />
          </span>
          <div>
            <h4
              className={"admin-static-20aff71f26 m-0 font-bold text-primary"}

            >
              Manual Admin {entityType === "VEHICLE" ? "Vehicle" : entityType === "CORPORATE" ? "Corporate" : entityType === "FLEET" ? "Fleet" : entityType === "VENDOR" ? "Vendor" : "KYC"} Document Upload
            </h4>
            <p
              className={"admin-static-0e8a14f62a m-0 text-muted"}

            >
              Upload or replace documents received via WhatsApp / Email (JPG, PNG, WEBP, or PDF, max 10 MB)
            </p>
          </div>
        </div>
        {hasExistingForSlot && (
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={handleRemoveExisting}
            disabled={uploading || removing}
            isLoading={removing}
            leftIcon={<Trash2 size={13} />}
            title="Remove current document in this slot"
          >
            Remove Existing
          </Button>
        )}
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <div
        className="admin-static-bc0c02af95"
      >
        <div>
          <label
            className={"admin-static-0ce35debdc form-label"}
            htmlFor="admin-kyc-doc-type"

          >
            Document Type
          </label>
          <select
            id="admin-kyc-doc-type"
            className={"admin-static-d57b97f2b2 form-select"}

            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            disabled={uploading}
          >
            {slots.map((slot) => (
              <option key={slot.value} value={slot.value}>
                {slot.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            className={"admin-static-0ce35debdc form-label"}
            htmlFor="admin-kyc-doc-file"

          >
            Drop Document or Browse (Max 10 MB)
          </label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => !uploading && fileInputRef.current?.click()}
            className="admin-static-cfd95de2aa" style={{border: dragging ? "1.5px dashed #2563eb" : "1.5px dashed #cbd5e1", background: dragging ? "#eff6ff" : "#f8fafc", color: dragging ? "#1d4ed8" : "var(--text-secondary, #475569)", cursor: uploading ? "not-allowed" : "pointer"}}
          >
            <span
              className="admin-static-eb7edfae5c" style={{fontWeight: selectedFile ? 600 : 400}}
            >
              {selectedFile
                ? selectedFile.name
                : dragging
                  ? "Release file to attach..."
                  : "Drag & drop JPG/PNG/WEBP/PDF here or click to browse"}
            </span>
            <Upload size={14} color="#2563eb" className="admin-static-867764b6d2" />
            <input
              ref={fileInputRef}
              id="admin-kyc-doc-file"
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
              onChange={handleFileChange}
              disabled={uploading}
              className="admin-static-6aa34d7432"
            />
          </div>
        </div>
      </div>

      {selectedFile && (
        <div
          className="admin-static-703e9103e4"
        >
          <div className="admin-static-070296a5df">
            {localPreviewUrl ? (
              <img
                src={localPreviewUrl}
                alt={selectedFile.name}
                className="admin-static-2678b53953"
              />
            ) : (
              <div
                className={"admin-static-6c6799667a bg-surface border rounded-md flex items-center justify-center flex-shrink-0"}

              >
                <FileText size={18} color="#2563eb" />
              </div>
            )}
            <div className="admin-static-0c04f05384">
              <div className="text-sm font-semibold text-primary truncate">
                {selectedFile.name}
              </div>
              <div className="text-xs text-muted">
                {(selectedFile.size / 1024).toFixed(1)} KB · {selectedFile.type}
              </div>
            </div>
          </div>

          <div className="admin-static-62d18a3e1f">
            {localPreviewUrl && (
              <a
                href={localPreviewUrl}
                target="_blank"
                rel="noreferrer"
                className={"admin-static-819ce74a06 text-xs font-semibold inline-flex items-center gap-1"}

              >
                <ExternalLink size={12} /> Preview
              </a>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearSelectedFile}
              disabled={uploading}
              leftIcon={<X size={13} />}
            >
              Remove
            </Button>
          </div>
        </div>
      )}

      {uploading && (
        <div className="admin-static-b4b68c8cd3">
          <div
            className="admin-static-3fc0985980"
          >
            <span>Uploading document securely...</span>
            <span className="tabular-nums">{progress}%</span>
          </div>
          <div
            className="admin-static-08081dbf49"
          >
            <div
              className="admin-static-073117c0e1" style={{width: `${progress}%`}}
            />
          </div>
        </div>
      )}

      <div
        className="admin-static-578a468d24"
      >
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={uploading}
          placeholder="Optional audit note (e.g. Received via WhatsApp / physical inspection)"
          className={"admin-static-189c8006cf form-input text-xs"}

        />
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={handleUpload}
          disabled={!selectedFile || uploading}
          isLoading={uploading}
          leftIcon={<CheckCircle2 size={14} />}
        >
          {hasExistingForSlot ? "Replace Document" : "Upload Document"}
        </Button>
      </div>
    </div>
  );
};

export const AdminDriverDocumentUploader = AdminEntityDocumentUploader;
