"use client";

import React, { useEffect, useState } from "react";
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
  X,
  FileText,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { DriverKycDocument } from "../../lib/api/types";
import {
  resolveDocumentUrl,
  handleDocumentImageError,
} from "../../lib/api/client";
import { acquireScrollLock } from "../common/scrollLock";

interface DriverPreviewContext {
  name: string;
  phone?: string;
  verificationStatus?: string;
  vehiclePlate?: string;
}

interface PreviewModalProps {
  isOpen: boolean;
  document: DriverKycDocument | null;
  documents?: DriverKycDocument[];
  currentIndex?: number;
  onNavigate?: (index: number) => void;
  driverInfo?: DriverPreviewContext;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<PreviewModalProps> = ({
  isOpen,
  document,
  documents,
  currentIndex,
  onNavigate,
  driverInfo,
  onClose,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);

  const docList = Array.isArray(documents) && documents.length > 0
    ? documents
    : document
      ? [document]
      : [];

  const resolvedIndex =
    typeof currentIndex === "number" && currentIndex >= 0 && currentIndex < docList.length
      ? currentIndex
      : document
        ? Math.max(
            0,
            docList.findIndex((d) => d.id === document.id),
          )
        : 0;

  const activeDoc = docList[resolvedIndex] || document;
  const totalDocs = docList.length;
  const hasPrev = totalDocs > 1 && resolvedIndex > 0 && Boolean(onNavigate);
  const hasNext = totalDocs > 1 && resolvedIndex < totalDocs - 1 && Boolean(onNavigate);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
  }, [activeDoc?.id, resolvedIndex]);

  useEffect(() => {
    if (!isOpen || !activeDoc) return;

    const releaseLock = acquireScrollLock();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && hasPrev && onNavigate) {
        e.preventDefault();
        onNavigate(resolvedIndex - 1);
      } else if (e.key === "ArrowRight" && hasNext && onNavigate) {
        e.preventDefault();
        onNavigate(resolvedIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      releaseLock();
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, activeDoc, hasPrev, hasNext, resolvedIndex, onNavigate, onClose]);

  if (!isOpen || !activeDoc) return null;

  const toolbarBtnStyle: React.CSSProperties = {
    padding: "0.4rem 0.65rem",
    borderRadius: "8px",
    background: "rgba(15, 23, 42, 0.86)",
    border: "1px solid rgba(255, 255, 255, 0.16)",
    color: "#ffffff",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: "0.3rem",
    fontSize: "0.78rem",
    fontWeight: 600,
    transition: "all 0.15s ease",
  };

  return (
    <div
      className="animate-modal-backdrop fixed flex flex-col items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Document preview: ${activeDoc.title || activeDoc.documentType}`}
      style={{
        inset: 0,
        backgroundColor: "rgba(12, 12, 16, 0.9)",
        backdropFilter: "blur(8px)",
        zIndex: 120,
      }}
      onClick={onClose}
    >
      {/* Header bar with persistent Driver Info + Navigation Counter + Controls */}
      <div
        className="animate-modal-pop w-full flex justify-between items-center gap-4 flex-wrap"
        style={{ maxWidth: "960px", marginBottom: "0.85rem", color: "#ffffff" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3
              className="text-title-sm font-bold m-0"
              style={{ color: "#ffffff" }}
            >
              {activeDoc.title || activeDoc.documentType}
            </h3>
            {totalDocs > 1 && (
              <span
                className="text-xs font-bold tabular-nums"
                style={{
                  padding: "0.15rem 0.55rem",
                  borderRadius: "999px",
                  background: "rgba(255, 255, 255, 0.14)",
                  color: "#f5f5f5",
                  border: "1px solid rgba(255, 255, 255, 0.2)",
                }}
              >
                {resolvedIndex + 1} of {totalDocs}
              </span>
            )}
          </div>
          {driverInfo ? (
            <p
              className="text-sm m-0"
              style={{ color: "#d4d4d8", marginTop: "0.2rem" }}
            >
              <strong>{driverInfo.name}</strong>
              {driverInfo.phone ? ` · ${driverInfo.phone}` : ""}
              {driverInfo.vehiclePlate ? ` · ${driverInfo.vehiclePlate}` : ""}
              {driverInfo.verificationStatus
                ? ` · Status: ${driverInfo.verificationStatus}`
                : ""}
            </p>
          ) : (
            <p
              className="text-sm"
              style={{ color: "#cbd5e1", margin: "0.15rem 0 0" }}
            >
              Cloudflare R2 Encrypted Document Storage
            </p>
          )}
        </div>

        {/* Navigation, Zoom and Rotate controls */}
        <div className="flex gap-snug items-center flex-wrap">
          {totalDocs > 1 && onNavigate && (
            <>
              <button
                type="button"
                onClick={() => hasPrev && onNavigate(resolvedIndex - 1)}
                disabled={!hasPrev}
                style={{
                  ...toolbarBtnStyle,
                  opacity: hasPrev ? 1 : 0.4,
                  cursor: hasPrev ? "pointer" : "not-allowed",
                }}
                title="Previous Document (Left Arrow)"
                aria-label="Previous document"
              >
                <ChevronLeft size={15} /> Prev
              </button>
              <button
                type="button"
                onClick={() => hasNext && onNavigate(resolvedIndex + 1)}
                disabled={!hasNext}
                style={{
                  ...toolbarBtnStyle,
                  opacity: hasNext ? 1 : 0.4,
                  cursor: hasNext ? "pointer" : "not-allowed",
                }}
                title="Next Document (Right Arrow)"
                aria-label="Next document"
              >
                Next <ChevronRight size={15} />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
            style={toolbarBtnStyle}
            title="Zoom Out"
          >
            <ZoomOut size={15} />
          </button>
          <span
            className="text-sm text-center font-semibold tabular-nums"
            style={{ minWidth: "42px", color: "#e2e8f0" }}
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
            style={toolbarBtnStyle}
            title="Zoom In"
          >
            <ZoomIn size={15} />
          </button>

          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            style={toolbarBtnStyle}
            title="Rotate 90°"
          >
            <RotateCw size={14} /> Rotate
          </button>

          <button
            type="button"
            onClick={onClose}
            style={{
              ...toolbarBtnStyle,
              background: "rgba(220, 38, 38, 0.22)",
              border: "1px solid rgba(248, 113, 113, 0.45)",
              color: "#fecaca",
            }}
          >
            <X size={14} /> Close
          </button>
        </div>
      </div>

      {/* Document Viewport */}
      <div
        className="w-full bg-base border flex items-center justify-center overflow-auto p-6 relative"
        style={{ maxWidth: "960px", maxHeight: "75vh", borderRadius: "12px" }}
        onClick={(e) => e.stopPropagation()}
      >
        {totalDocs > 1 && onNavigate && (
          <button
            type="button"
            onClick={() => hasPrev && onNavigate(resolvedIndex - 1)}
            disabled={!hasPrev}
            aria-label="Previous document"
            title="Previous Document (Left Arrow)"
            style={{
              position: "absolute",
              left: "14px",
              top: "50%",
              transform: "translateY(-50%)",
              zIndex: 10,
              width: "44px",
              height: "44px",
              borderRadius: "9999px",
              background: "rgba(15, 23, 42, 0.85)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: hasPrev ? "pointer" : "not-allowed",
              opacity: hasPrev ? 1 : 0.3,
              boxShadow: "0 4px 16px rgba(0, 0, 0, 0.45)",
            }}
          >
            <ChevronLeft size={24} />
          </button>
        )}
        {totalDocs > 1 && onNavigate && (
          <button
            type="button"
            onClick={() => hasNext && onNavigate(resolvedIndex + 1)}
            disabled={!hasNext}
            aria-label="Next document"
            title="Next Document (Right Arrow)"
            style={{
              position: "absolute",
              right: "14px",
              top: "50%",
              transform: "translateY(-50%)",
              zIndex: 10,
              width: "44px",
              height: "44px",
              borderRadius: "9999px",
              background: "rgba(15, 23, 42, 0.85)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: hasNext ? "pointer" : "not-allowed",
              opacity: hasNext ? 1 : 0.3,
              boxShadow: "0 4px 16px rgba(0, 0, 0, 0.45)",
            }}
          >
            <ChevronRight size={24} />
          </button>
        )}
        <div
          className="flex flex-col items-center"
          style={{
            transform: `scale(${zoom}) rotate(${rotation}deg)`,
            transition: "transform 0.2s ease",
          }}
        >
          {(() => {
            const resolvedUrl = resolveDocumentUrl(activeDoc.fileUrl);
            const isPdf = (resolvedUrl || "")
              .toLowerCase()
              .split("?")[0]
              .endsWith(".pdf");

            if (isPdf) {
              return (
                <div
                  className="bg-surface-elevated flex flex-col items-center justify-center gap-3 overflow-hidden"
                  style={{
                    width: "680px",
                    height: "520px",
                    maxWidth: "90vw",
                    maxHeight: "75vh",
                    borderRadius: "8px",
                  }}
                >
                  <iframe
                    src={resolvedUrl}
                    title={activeDoc.title || activeDoc.documentType}
                    className="w-full flex-1 border-0 bg-white"
                  />
                  <div className="flex items-center justify-between w-full px-4 py-2 border-t">
                    <span className="text-primary font-semibold text-sm flex items-center gap-2">
                      <FileText size={16} color="var(--text-brand)" />
                      {activeDoc.title || activeDoc.documentType}
                    </span>
                    <a
                      href={resolvedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="py-1.5 px-3 bg-brand font-semibold text-xs flex items-center gap-tight"
                      style={{ borderRadius: "6px", color: "#fff" }}
                    >
                      <ExternalLink size={13} /> Open in New Tab
                    </a>
                  </div>
                </div>
              );
            }

            return (
              <div className="flex flex-col items-center gap-3">
                <img
                  src={resolvedUrl}
                  alt={activeDoc.title || activeDoc.documentType}
                  style={{
                    maxWidth: "100%",
                    maxHeight: "65vh",
                    objectFit: "contain",
                    borderRadius: "8px",
                    boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
                  }}
                  onError={(e) => {
                    handleDocumentImageError(
                      e,
                      activeDoc.title || activeDoc.documentType,
                    );
                  }}
                />
                {resolvedUrl && (
                  <a
                    href={resolvedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm inline-flex items-center gap-1"
                    style={{ color: "#94a3b8", textDecoration: "underline" }}
                  >
                    <ExternalLink size={12} /> Open original asset in new window
                  </a>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
