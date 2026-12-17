"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  RotateCw,
  XCircle,
  ZoomIn,
  ZoomOut,
  Edit3,
  Upload,
} from "lucide-react";
import { DriverDetail, DriverKycDocument } from "../../lib/api/types";
import { resolveDocumentUrl } from "../../lib/api/client";
import { Button, Drawer, StatusBadge } from "../common";
import { AdminDriverDocumentUploader } from "../verifications/AdminDriverDocumentUploader";

interface DocumentSlotDefinition {
  key: string;
  documentType: string;
  title: string;
  aliases: string[];
}

const SUPPORTED_DOCUMENT_SLOTS: DocumentSlotDefinition[] = [
  {
    key: "PROFILE_PHOTO",
    documentType: "PROFILE_PHOTO",
    title: "Profile Photo / Selfie",
    aliases: ["PROFILE_PHOTO", "SELFIE", "AVATAR"],
  },
  {
    key: "DRIVING_LICENSE_FRONT",
    documentType: "DRIVING_LICENSE_FRONT",
    title: "Driving License (Front)",
    aliases: ["DRIVING_LICENSE_FRONT", "DRIVING_LICENSE", "DL_FRONT"],
  },
  {
    key: "DRIVING_LICENSE_BACK",
    documentType: "DRIVING_LICENSE_BACK",
    title: "Driving License (Back)",
    aliases: ["DRIVING_LICENSE_BACK", "DL_BACK"],
  },
  {
    key: "RC_BOOK",
    documentType: "RC_BOOK",
    title: "Vehicle RC Book",
    aliases: ["RC_BOOK", "RC_FRONT", "VEHICLE_RC"],
  },
  {
    key: "RC_BACK",
    documentType: "RC_BACK",
    title: "Commercial Permit / RC (Back)",
    aliases: ["RC_BACK"],
  },
  {
    key: "COMMERCIAL_PERMIT",
    documentType: "COMMERCIAL_PERMIT",
    title: "Commercial / State Permit",
    aliases: ["COMMERCIAL_PERMIT", "PERMIT"],
  },
  {
    key: "INSURANCE",
    documentType: "INSURANCE",
    title: "Vehicle Insurance",
    aliases: ["INSURANCE", "VEHICLE_INSURANCE"],
  },
  {
    key: "FITNESS_CERTIFICATE",
    documentType: "FITNESS_CERTIFICATE",
    title: "Fitness Certificate (FC)",
    aliases: ["FITNESS_CERTIFICATE", "FITNESS_CERT", "FC"],
  },
  {
    key: "PUC",
    documentType: "PUC",
    title: "Pollution Under Control (PUC)",
    aliases: ["PUC"],
  },
  {
    key: "VEHICLE_PHOTO",
    documentType: "VEHICLE_PHOTO",
    title: "Vehicle Photo",
    aliases: ["VEHICLE_PHOTO"],
  },
  {
    key: "AADHAR_FRONT",
    documentType: "AADHAR_FRONT",
    title: "Aadhar Card (Front)",
    aliases: ["AADHAR_FRONT", "AADHAAR_FRONT", "AADHAAR"],
  },
  {
    key: "AADHAR_BACK",
    documentType: "AADHAR_BACK",
    title: "Aadhar Card (Back)",
    aliases: ["AADHAR_BACK", "AADHAAR_BACK"],
  },
  {
    key: "PAN_CARD",
    documentType: "PAN_CARD",
    title: "PAN Card",
    aliases: ["PAN_CARD", "PAN"],
  },
  {
    key: "CANCELLED_CHEQUE",
    documentType: "CANCELLED_CHEQUE",
    title: "Cancelled Cheque / Bank Passbook",
    aliases: ["CANCELLED_CHEQUE", "BANK_PASSBOOK", "BANK_PROOF"],
  },
  {
    key: "POLICE_VERIFICATION",
    documentType: "POLICE_VERIFICATION",
    title: "Police Verification Certificate",
    aliases: ["POLICE_VERIFICATION"],
  },
];

type DocVerificationState = "Verified" | "Rejected" | "Pending";

function getDocumentVerificationState(
  doc: DriverKycDocument & { status?: string },
  driverStatus: DriverDetail["verificationStatus"],
): DocVerificationState {
  const rawStatus = (doc.status || "").toUpperCase();
  if (rawStatus === "REJECTED" || driverStatus === "REJECTED") {
    return "Rejected";
  }
  if (
    doc.verified === true ||
    rawStatus === "APPROVED" ||
    rawStatus === "VERIFIED" ||
    driverStatus === "VERIFIED"
  ) {
    return "Verified";
  }
  return "Pending";
}

function isPdfUrl(url: string): boolean {
  return url.toLowerCase().split("?")[0].endsWith(".pdf");
}

function formatDocumentTypeLabel(docType: string): string {
  return docType.replace(/_/g, " ");
}

interface ResolvedSlot {
  key: string;
  documentType: string;
  title: string;
  uploadedDoc: (DriverKycDocument & { status?: string }) | null;
  resolvedUrl: string;
  uploadedIndex: number | null;
}

export interface DriverComplianceDocumentsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  driver: DriverDetail;
  onDocumentUpdated?: () => Promise<void> | void;
}

export const DriverComplianceDocumentsDrawer: React.FC<
  DriverComplianceDocumentsDrawerProps
> = ({ isOpen, onClose, driver, onDocumentUpdated }) => {
  const [selectedSlotKey, setSelectedSlotKey] = useState<string>("");
  const [slotFilter, setSlotFilter] = useState<"ALL" | "UPLOADED" | "MISSING">(
    "ALL",
  );
  const [uploaderPreferredType, setUploaderPreferredType] = useState<
    string | null
  >(null);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [viewerImageError, setViewerImageError] = useState(false);

  const carouselRef = useRef<HTMLDivElement>(null);
  const uploaderRef = useRef<HTMLDivElement>(null);

  const handleJumpToUploader = (docType: string) => {
    setUploaderPreferredType(docType);
    setTimeout(() => {
      uploaderRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }, 50);
  };

  // Build ordered slots + list of actually uploaded documents for the selected driver
  const { slots, uploadedDocs } = useMemo(() => {
    const rawDocs = Array.isArray(driver.documents) ? driver.documents : [];
    const validDocs = rawDocs.filter((doc) => {
      const resolved = resolveDocumentUrl(doc.fileUrl);
      return Boolean(resolved);
    }) as Array<DriverKycDocument & { status?: string }>;

    const matchedDocIds = new Set<string>();
    const uploadedList: Array<{
      slotKey: string;
      doc: DriverKycDocument & { status?: string };
      resolvedUrl: string;
      displayTitle: string;
      displayType: string;
    }> = [];

    const orderedSlots: ResolvedSlot[] = SUPPORTED_DOCUMENT_SLOTS.map(
      (slot) => {
        const match = validDocs.find((d) => {
          if (matchedDocIds.has(d.id)) return false;
          const normalized = (d.documentType || "").toUpperCase().trim();
          return slot.aliases.includes(normalized);
        });

        if (!match) {
          return {
            key: slot.key,
            documentType: slot.documentType,
            title: slot.title,
            uploadedDoc: null,
            resolvedUrl: "",
            uploadedIndex: null,
          };
        }

        matchedDocIds.add(match.id);
        const resolvedUrl = resolveDocumentUrl(match.fileUrl);
        const displayTitle = match.title || slot.title;
        const displayType = match.documentType || slot.documentType;
        const uploadedIndex = uploadedList.length;

        uploadedList.push({
          slotKey: slot.key,
          doc: match,
          resolvedUrl,
          displayTitle,
          displayType,
        });

        return {
          key: slot.key,
          documentType: displayType,
          title: displayTitle,
          uploadedDoc: match,
          resolvedUrl,
          uploadedIndex,
        };
      },
    );

    // Append any additional uploaded compliance documents not in the canonical slots
    for (const extra of validDocs) {
      if (matchedDocIds.has(extra.id)) continue;
      const resolvedUrl = resolveDocumentUrl(extra.fileUrl);
      const displayType = extra.documentType || "DOCUMENT";
      const displayTitle =
        extra.title || formatDocumentTypeLabel(displayType);
      const uploadedIndex = uploadedList.length;

      uploadedList.push({
        slotKey: extra.id,
        doc: extra,
        resolvedUrl,
        displayTitle,
        displayType,
      });

      orderedSlots.push({
        key: extra.id,
        documentType: displayType,
        title: displayTitle,
        uploadedDoc: extra,
        resolvedUrl,
        uploadedIndex,
      });
    }

    return { slots: orderedSlots, uploadedDocs: uploadedList };
  }, [driver.documents]);

  // Select the first uploaded document (or first slot if none uploaded) when opening or switching driver
  useEffect(() => {
    if (!isOpen) return;
    if (uploadedDocs.length > 0) {
      setSelectedSlotKey(uploadedDocs[0].slotKey);
    } else if (slots.length > 0) {
      setSelectedSlotKey(slots[0].key);
    } else {
      setSelectedSlotKey("");
    }
    setZoom(1);
    setRotation(0);
    setViewerImageError(false);
  }, [driver.id, isOpen, uploadedDocs, slots]);

  // Reset zoom/rotation/error when switching documents
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setViewerImageError(false);
  }, [selectedSlotKey]);

  const activeSlot = useMemo(
    () => slots.find((s) => s.key === selectedSlotKey) || slots[0] || null,
    [slots, selectedSlotKey],
  );

  const activeUploadedIndex = activeSlot?.uploadedIndex ?? null;
  const activeUploaded =
    activeUploadedIndex !== null ? uploadedDocs[activeUploadedIndex] : null;

  const hasPrevUploaded =
    activeUploadedIndex !== null && activeUploadedIndex > 0;
  const hasNextUploaded =
    activeUploadedIndex !== null &&
    activeUploadedIndex < uploadedDocs.length - 1;

  const handlePrevUploaded = () => {
    if (hasPrevUploaded && activeUploadedIndex !== null) {
      setSelectedSlotKey(uploadedDocs[activeUploadedIndex - 1].slotKey);
    }
  };

  const handleNextUploaded = () => {
    if (hasNextUploaded && activeUploadedIndex !== null) {
      setSelectedSlotKey(uploadedDocs[activeUploadedIndex + 1].slotKey);
    }
  };

  const scrollCarousel = (direction: "left" | "right") => {
    if (!carouselRef.current) return;
    const offset = direction === "left" ? -260 : 260;
    carouselRef.current.scrollBy({ left: offset, behavior: "smooth" });
  };

  // Keyboard arrow navigation between uploaded documents
  useEffect(() => {
    if (!isOpen || activeUploadedIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && activeUploadedIndex > 0) {
        e.preventDefault();
        setSelectedSlotKey(uploadedDocs[activeUploadedIndex - 1].slotKey);
      } else if (
        e.key === "ArrowRight" &&
        activeUploadedIndex < uploadedDocs.length - 1
      ) {
        e.preventDefault();
        setSelectedSlotKey(uploadedDocs[activeUploadedIndex + 1].slotKey);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, activeUploadedIndex, uploadedDocs]);

  const renderStatusPill = (state: DocVerificationState) => {
    if (state === "Verified") {
      return (
        <span
          className="inline-flex items-center font-bold text-caption rounded-full"
          style={{
            gap: "0.2rem",
            padding: "0.15rem 0.5rem",
            background: "var(--color-success-bg, #ecfdf5)",
            color: "var(--color-success, #059669)",
            border: "1px solid var(--color-success-border, #a7f3d0)",
          }}
        >
          <Check size={11} /> Verified
        </span>
      );
    }
    if (state === "Rejected") {
      return (
        <span
          className="inline-flex items-center font-bold text-caption rounded-full"
          style={{
            gap: "0.2rem",
            padding: "0.15rem 0.5rem",
            background: "var(--color-danger-bg, #fef2f2)",
            color: "var(--color-danger, #dc2626)",
            border: "1px solid var(--color-danger-border, #fecaca)",
          }}
        >
          <XCircle size={11} /> Rejected
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center font-bold text-caption rounded-full"
        style={{
          gap: "0.2rem",
          padding: "0.15rem 0.5rem",
          background: "var(--color-warning-bg, #fffbeb)",
          color: "var(--color-warning, #d97706)",
          border: "1px solid var(--color-warning-border, #fde68a)",
        }}
      >
        <Clock size={11} /> Pending
      </span>
    );
  };

  const arrowBtnStyle = (enabled: boolean): React.CSSProperties => ({
    width: "36px",
    height: "36px",
    background: enabled ? "var(--bg-surface)" : "var(--bg-surface-elevated)",
    borderColor: enabled ? "var(--brand-primary, #2563eb)" : "var(--border)",
    color: enabled ? "var(--text-brand, #2563eb)" : "var(--text-muted)",
    cursor: enabled ? "pointer" : "not-allowed",
    opacity: enabled ? 1 : 0.4,
    boxShadow: enabled ? "0 2px 6px rgba(37, 99, 235, 0.12)" : "none",
    transition: "all 0.15s ease",
  });

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      width="min(96vw, 880px)"
      title="Submitted Compliance Documents"
      subtitle={`${driver.fullName} · ${uploadedDocs.length} of ${slots.length} documents uploaded`}
      icon={<FileText size={17} />}
      badge={<StatusBadge status={driver.verificationStatus} size="sm" />}
      footer={
        <div className="flex items-center justify-between w-full gap-2 flex-wrap">
          <span className="text-xs text-muted">
            {activeUploaded
              ? `Viewing ${activeUploadedIndex! + 1} of ${uploadedDocs.length} uploaded documents`
              : `${uploadedDocs.length} uploaded · ${slots.length - uploadedDocs.length} not uploaded`}
          </span>
          <Button variant="primary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* 0. UPLOADED VS NOT UPLOADED FILTER TABS */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "ALL", label: `All (${slots.length})` },
                { id: "UPLOADED", label: `Uploaded (${uploadedDocs.length})` },
                {
                  id: "MISSING",
                  label: `Not Uploaded (${slots.length - uploadedDocs.length})`,
                },
              ] as const
            ).map((tab) => {
              const isActive = slotFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSlotFilter(tab.id)}
                  style={{
                    padding: "0.32rem 0.75rem",
                    borderRadius: "8px",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                    background: isActive ? "#eff6ff" : "var(--bg-surface, #ffffff)",
                    color: isActive ? "#1d4ed8" : "var(--text-secondary, #475569)",
                    border: isActive
                      ? "1px solid #93c5fd"
                      : "1px solid var(--border, #e2e8f0)",
                    boxShadow: isActive
                      ? "0 1px 2px rgba(37, 99, 235, 0.08)"
                      : "none",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <span className="text-muted" style={{ fontSize: "0.75rem" }}>
            Use Left/Right arrows to navigate uploaded documents
          </span>
        </div>

        {/* 1. HORIZONTAL DOCUMENT CAROUSEL WITH LEFT / RIGHT ARROWS */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <button
            type="button"
            onClick={() => scrollCarousel("left")}
            aria-label="Scroll documents left"
            className="flex items-center justify-center rounded-full border flex-shrink-0"
            style={arrowBtnStyle(true)}
          >
            <ChevronLeft size={18} />
          </button>

          <div
            ref={carouselRef}
            style={{
              display: "flex",
              alignItems: "stretch",
              gap: "0.75rem",
              overflowX: "auto",
              flex: 1,
              padding: "0.25rem 0.15rem 0.4rem",
              scrollSnapType: "x proximity",
            }}
          >
            {slots
              .filter((s) => {
                if (slotFilter === "UPLOADED") return Boolean(s.uploadedDoc);
                if (slotFilter === "MISSING") return !s.uploadedDoc;
                return true;
              })
              .map((slot) => {
              const isSelected = activeSlot?.key === slot.key;
              const doc = slot.uploadedDoc;

              if (!doc) {
                return (
                  <div
                    key={slot.key}
                    onClick={() => setSelectedSlotKey(slot.key)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedSlotKey(slot.key);
                      }
                    }}
                    style={{
                      width: "240px",
                      minHeight: "102px",
                      padding: "0.85rem 0.95rem",
                      borderRadius: "12px",
                      textAlign: "left",
                      flexShrink: 0,
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      background: isSelected ? "#f8fafc" : "#f8fafc",
                      border: isSelected
                        ? "1.5px solid #2563eb"
                        : "1.5px dashed #cbd5e1",
                      boxShadow: isSelected
                        ? "0 0 0 2px rgba(37, 99, 235, 0.12)"
                        : "none",
                      cursor: "pointer",
                      scrollSnapAlign: "start",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        width: "100%",
                      }}
                    >
                      <span
                        className="text-muted"
                        style={{
                          fontSize: "0.6875rem",
                          fontWeight: 700,
                          textTransform: "uppercase",
                          letterSpacing: "0.04em",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {formatDocumentTypeLabel(slot.documentType)}
                      </span>
                      <span
                        style={{
                          padding: "0.18rem 0.5rem",
                          borderRadius: "9999px",
                          fontSize: "0.68rem",
                          fontWeight: 600,
                          lineHeight: 1.2,
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                          background: "#f1f5f9",
                          border: "1px solid #cbd5e1",
                          color: "#475569",
                        }}
                      >
                        Not Uploaded
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        marginTop: "0.5rem",
                      }}
                    >
                      <div
                        className="text-secondary font-semibold"
                        style={{
                          fontSize: "0.8125rem",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                        title={slot.title}
                      >
                        {slot.title}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSlotKey(slot.key);
                          handleJumpToUploader(slot.documentType);
                        }}
                        className="hover:underline bg-transparent border-0 p-0 cursor-pointer flex-shrink-0"
                        style={{
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          color: "#2563eb",
                        }}
                      >
                        Upload
                      </button>
                    </div>
                  </div>
                );
              }

              const verificationState = getDocumentVerificationState(
                doc,
                driver.verificationStatus,
              );
              const uploadDate = doc.uploadedAt || doc.createdAt;

              return (
                <div
                  key={slot.key}
                  onClick={() => setSelectedSlotKey(slot.key)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedSlotKey(slot.key);
                    }
                  }}
                  style={{
                    width: "240px",
                    minHeight: "102px",
                    padding: "0.85rem 0.95rem",
                    borderRadius: "12px",
                    textAlign: "left",
                    flexShrink: 0,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    background: isSelected ? "#eff6ff" : "var(--bg-surface, #ffffff)",
                    border: isSelected
                      ? "1.5px solid #2563eb"
                      : "1px solid var(--border, #e2e8f0)",
                    boxShadow: isSelected
                      ? "0 0 0 2px rgba(37, 99, 235, 0.12)"
                      : "var(--shadow-xs)",
                    cursor: "pointer",
                    scrollSnapAlign: "start",
                    transition: "all 0.15s ease",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      width: "100%",
                    }}
                  >
                    <span
                      className="text-muted"
                      style={{
                        fontSize: "0.6875rem",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {formatDocumentTypeLabel(slot.documentType)}
                    </span>
                    {renderStatusPill(verificationState)}
                  </div>
                  <div style={{ marginTop: "0.4rem" }}>
                    <div
                      className="font-bold text-primary"
                      style={{
                        fontSize: "0.84rem",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={slot.title}
                    >
                      {slot.title}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        marginTop: "0.35rem",
                      }}
                    >
                      <span
                        className="text-muted tabular-nums"
                        style={{
                          fontSize: "0.72rem",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {uploadDate
                          ? new Date(uploadDate).toLocaleDateString("en-IN")
                          : "On File"}
                      </span>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.6rem",
                          flexShrink: 0,
                        }}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSlotKey(slot.key);
                          }}
                          className="hover:underline bg-transparent border-0 p-0 cursor-pointer"
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            color: "#2563eb",
                          }}
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSlotKey(slot.key);
                            handleJumpToUploader(slot.documentType);
                          }}
                          className="text-secondary hover:text-primary hover:underline bg-transparent border-0 p-0 cursor-pointer"
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: 600,
                          }}
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => scrollCarousel("right")}
            aria-label="Scroll documents right"
            className="flex items-center justify-center rounded-full border flex-shrink-0"
            style={arrowBtnStyle(true)}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {/* 2. DOCUMENT PREVIEW AREA WITH PREVIOUS / NEXT ARROWS */}
        <div className="bg-surface border rounded-xl p-4 flex flex-col gap-3">
          {/* Selected Document Header (only shown for uploaded documents) */}
          {activeUploaded && (
            <div className="flex items-center justify-between gap-3 flex-wrap border-b pb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {activeSlot && (
                    <span
                      className="text-xs font-bold uppercase text-brand bg-brand-subtle rounded-full"
                      style={{
                        padding: "0.15rem 0.55rem",
                        letterSpacing: "0.04em",
                      }}
                    >
                      {formatDocumentTypeLabel(activeSlot.documentType)}
                    </span>
                  )}
                  {renderStatusPill(
                    getDocumentVerificationState(
                      activeUploaded.doc,
                      driver.verificationStatus,
                    ),
                  )}
                </div>
                <h3 className="m-0 mt-1 font-bold text-primary text-title-sm truncate">
                  {activeSlot?.title || "Compliance Document"}
                </h3>
                <div className="text-xs text-muted mt-0.5">
                  Uploaded:{" "}
                  {activeUploaded.doc.uploadedAt || activeUploaded.doc.createdAt
                    ? new Date(
                        (activeUploaded.doc.uploadedAt ||
                          activeUploaded.doc.createdAt)!,
                      ).toLocaleDateString("en-IN")
                    : "On File"}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {!isPdfUrl(activeUploaded.resolvedUrl) && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                      title="Zoom Out"
                      aria-label="Zoom out"
                    >
                      <ZoomOut size={14} />
                    </Button>
                    <span
                      className="text-xs font-semibold text-secondary text-center"
                      style={{ minWidth: "40px" }}
                    >
                      {Math.round(zoom * 100)}%
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                      title="Zoom In"
                      aria-label="Zoom in"
                    >
                      <ZoomIn size={14} />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      title="Rotate 90°"
                      aria-label="Rotate document"
                    >
                      <RotateCw size={14} />
                    </Button>
                  </>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    handleJumpToUploader(
                      activeSlot?.documentType || activeUploaded.doc.documentType,
                    )
                  }
                  leftIcon={<Edit3 size={13} />}
                >
                  Edit / Replace
                </Button>
                <a
                  href={activeUploaded.resolvedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="no-underline"
                >
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<ExternalLink size={13} />}
                  >
                    Open
                  </Button>
                </a>
              </div>
            </div>
          )}

          {/* Preview Viewport with Previous / Next Arrows */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handlePrevUploaded}
              disabled={!hasPrevUploaded}
              aria-label="Previous uploaded document"
              title={
                hasPrevUploaded
                  ? "Previous uploaded document"
                  : "First uploaded document"
              }
              className="flex items-center justify-center rounded-full border flex-shrink-0"
              style={arrowBtnStyle(hasPrevUploaded)}
            >
              <ChevronLeft size={20} />
            </button>

            <div
              className="flex-1 bg-surface-elevated border rounded-lg flex items-center justify-center overflow-auto"
              style={{
                minHeight: "360px",
                maxHeight: "56vh",
                padding: "1rem",
              }}
            >
              {!activeUploaded ? (
                <div className="flex flex-col items-center justify-center text-center gap-3 p-6">
                  <FileText size={32} className="text-muted" />
                  <div>
                    <div className="font-bold text-primary text-sm">
                      {activeSlot?.title || "Document"} Not Uploaded
                    </div>
                    <div className="text-xs text-muted mt-1">
                      This document has not been uploaded by the driver or an admin yet.
                    </div>
                  </div>
                  {activeSlot && (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Upload size={13} />}
                      onClick={() => handleJumpToUploader(activeSlot.documentType)}
                    >
                      Upload {activeSlot.title}
                    </Button>
                  )}
                </div>
              ) : isPdfUrl(activeUploaded.resolvedUrl) ? (
                <div className="w-full flex flex-col items-center gap-3">
                  <iframe
                    src={activeUploaded.resolvedUrl}
                    title={activeUploaded.displayTitle}
                    className="w-full border rounded-lg bg-surface"
                    style={{ height: "48vh", minHeight: "320px" }}
                  />
                  <a
                    href={activeUploaded.resolvedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-brand inline-flex items-center gap-1"
                  >
                    <ExternalLink size={12} /> Open PDF in new tab
                  </a>
                </div>
              ) : viewerImageError ? (
                <div className="flex flex-col items-center justify-center gap-2 text-center p-6">
                  <FileText size={32} className="text-muted" />
                  <p className="m-0 text-sm font-semibold text-primary">
                    Unable to render image preview
                  </p>
                  <a
                    href={activeUploaded.resolvedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-brand inline-flex items-center gap-1"
                  >
                    <ExternalLink size={12} /> Open original file
                  </a>
                </div>
              ) : (
                <div
                  className="flex items-center justify-center"
                  style={{
                    transform: `scale(${zoom}) rotate(${rotation}deg)`,
                    transition: "transform 0.2s ease",
                  }}
                >
                  <img
                    src={activeUploaded.resolvedUrl}
                    alt={activeUploaded.displayTitle}
                    onError={() => setViewerImageError(true)}
                    style={{
                      maxWidth: "100%",
                      maxHeight: "50vh",
                      objectFit: "contain",
                      borderRadius: "8px",
                    }}
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleNextUploaded}
              disabled={!hasNextUploaded}
              aria-label="Next uploaded document"
              title={
                hasNextUploaded
                  ? "Next uploaded document"
                  : "Last uploaded document"
              }
              className="flex items-center justify-center rounded-full border flex-shrink-0"
              style={arrowBtnStyle(hasNextUploaded)}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        {/* 3. ADMIN MANUAL KYC UPLOAD */}
        <div ref={uploaderRef}>
          <AdminDriverDocumentUploader
            driverId={driver.id}
            driverName={driver.fullName}
            existingDocTypes={(driver.documents || []).map((d) => d.documentType)}
            preferredType={uploaderPreferredType}
            onUploaded={async () => {
              if (onDocumentUpdated) {
                await onDocumentUpdated();
              }
            }}
          />
        </div>
      </div>
    </Drawer>
  );
};
