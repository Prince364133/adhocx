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

export const ADMIN_KYC_DOCUMENT_SLOTS = [
  { value: "PROFILE_PHOTO", label: "Profile Photo / Selfie" },
  { value: "DRIVING_LICENSE_FRONT", label: "Driving License (Front)" },
  { value: "DRIVING_LICENSE_BACK", label: "Driving License (Back)" },
  { value: "RC_BOOK", label: "Vehicle RC Book (Front)" },
  { value: "RC_BACK", label: "Commercial Permit / RC (Back)" },
  { value: "INSURANCE", label: "Vehicle Insurance" },
  { value: "VEHICLE_PHOTO", label: "Vehicle Photo" },
  { value: "AADHAR_FRONT", label: "Aadhaar Card (Front)" },
  { value: "AADHAR_BACK", label: "Aadhaar Card (Back)" },
  { value: "PAN_CARD", label: "PAN Card" },
];

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

interface AdminDriverDocumentUploaderProps {
  driverId: string;
  driverName?: string;
  existingDocTypes?: string[];
  preferredType?: string | null;
  onUploaded: () => Promise<void> | void;
}

export const AdminDriverDocumentUploader: React.FC<
  AdminDriverDocumentUploaderProps
> = ({ driverId, driverName, existingDocTypes = [], preferredType, onUploaded }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedType, setSelectedType] = useState(
    preferredType || "DRIVING_LICENSE_FRONT",
  );

  React.useEffect(() => {
    if (
      preferredType &&
      ADMIN_KYC_DOCUMENT_SLOTS.some((s) => s.value === preferredType)
    ) {
      setSelectedType(preferredType);
      setFeedback(null);
    }
  }, [preferredType]);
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

  const hasExistingForSlot = existingDocTypes.some(
    (t) =>
      t.toUpperCase() === selectedType ||
      (selectedType === "DRIVING_LICENSE_FRONT" &&
        (t.toUpperCase() === "DRIVING_LICENSE" || t.toUpperCase() === "DL_FRONT")) ||
      (selectedType === "RC_BOOK" && t.toUpperCase() === "RC_FRONT") ||
      (selectedType === "AADHAR_FRONT" &&
        (t.toUpperCase() === "AADHAAR" || t.toUpperCase() === "AADHAAR_FRONT")),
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

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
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
    setLocalPreviewUrl(
      file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    );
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
      const res = await adminApi.uploadDriverDocument(
        driverId,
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
        message: `${selectedType.replace(/_/g, " ")} (${res.fileName}) uploaded for ${driverName || "driver"}.`,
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
            : "Failed to upload KYC document to secure storage.",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveExisting = async () => {
    setRemoving(true);
    setFeedback(null);
    try {
      const res = await adminApi.removeDriverDocument(driverId, selectedType);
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
      className="bg-surface border rounded-xl p-4 flex flex-col gap-3"
      style={{ borderColor: "var(--border)" }}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h4 className="m-0 text-sm font-bold text-primary flex items-center gap-1.5">
            <Upload size={14} className="text-brand" />
            Manual Admin KYC Document Upload
          </h4>
          <p className="m-0 text-xs text-muted mt-0.5">
            Upload or replace KYC assets directly (JPG, PNG, WEBP, or PDF, max 10 MB)
          </p>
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
        className="grid gap-3"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}
      >
        <div>
          <label className="form-label" htmlFor="admin-kyc-doc-type">
            Document Type
          </label>
          <select
            id="admin-kyc-doc-type"
            className="form-select"
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            disabled={uploading}
          >
            {ADMIN_KYC_DOCUMENT_SLOTS.map((slot) => (
              <option key={slot.value} value={slot.value}>
                {slot.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="form-label" htmlFor="admin-kyc-doc-file">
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
            className="rounded-md border p-3 cursor-pointer text-xs text-secondary flex items-center justify-between gap-2"
            style={{
              borderStyle: "dashed",
              borderColor: dragging ? "var(--text-brand)" : "var(--border)",
              background: dragging ? "var(--brand-primary-subtle)" : "var(--bg-surface-elevated)",
            }}
          >
            <span>
              {selectedFile
                ? selectedFile.name
                : dragging
                  ? "Release file to attach..."
                  : "Drag & drop JPG/PNG/WEBP/PDF here or click to browse"}
            </span>
            <input
              ref={fileInputRef}
              id="admin-kyc-doc-file"
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
              onChange={handleFileChange}
              disabled={uploading}
              style={{ display: "none" }}
            />
          </div>
        </div>
      </div>

      {selectedFile && (
        <div className="bg-surface-elevated border rounded-lg p-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            {localPreviewUrl ? (
              <img
                src={localPreviewUrl}
                alt={selectedFile.name}
                style={{
                  width: "48px",
                  height: "48px",
                  objectFit: "cover",
                  borderRadius: "6px",
                  border: "1px solid var(--border)",
                }}
              />
            ) : (
              <div
                className="bg-surface border rounded-md flex items-center justify-center flex-shrink-0"
                style={{ width: "48px", height: "48px" }}
              >
                <FileText size={20} className="text-brand" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold text-primary truncate">
                {selectedFile.name}
              </div>
              <div className="text-xs text-muted">
                {(selectedFile.size / 1024).toFixed(1)} KB · {selectedFile.type}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {localPreviewUrl && (
              <a
                href={localPreviewUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-brand inline-flex items-center gap-1"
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
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-xs text-secondary font-medium">
            <span>Uploading to Cloudflare R2...</span>
            <span className="tabular-nums">{progress}%</span>
          </div>
          <div
            className="w-full rounded-full overflow-hidden"
            style={{ height: "6px", background: "var(--bg-surface-elevated)" }}
          >
            <div
              style={{
                width: `${progress}%`,
                height: "100%",
                background: "var(--brand-primary)",
                transition: "width 0.15s ease",
              }}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={uploading}
          placeholder="Optional audit note (e.g. Received via WhatsApp / physical inspection)"
          className="form-input text-xs"
          style={{ flex: "1 1 240px" }}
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
