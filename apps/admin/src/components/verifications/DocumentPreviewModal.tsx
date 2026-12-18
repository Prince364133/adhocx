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
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowLeft" && hasPrev && onNavigate) {
        e.preventDefault();
        onNavigate(resolvedIndex - 1);
      } else if (e.key === "ArrowRight" && hasNext && onNavigate) {
        e.preventDefault();
        onNavigate(resolvedIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      releaseLock();
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [isOpen, activeDoc, hasPrev, hasNext, resolvedIndex, onNavigate, onClose]);

  if (!isOpen || !activeDoc) return null;

  return (
    <div
      className={"admin-static-17090a35a5 animate-modal-backdrop fixed flex flex-col items-center justify-center p-6"}
      role="dialog"
      aria-modal="true"
      aria-label={`Document preview: ${activeDoc.title || activeDoc.documentType}`}

      onClick={onClose}
    >
      {/* Header bar with persistent Driver Info + Navigation Counter + Controls */}
      <div
        className={"admin-static-4c524591a1 animate-modal-pop w-full flex justify-between items-center gap-4 flex-wrap"}

        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3
              className={"admin-static-80638bb8a4 text-title-sm font-bold m-0"}

            >
              {activeDoc.title || activeDoc.documentType}
            </h3>
            {totalDocs > 1 && (
              <span
                className={"admin-static-09bccc0f4b text-xs font-bold tabular-nums"}

              >
                {resolvedIndex + 1} of {totalDocs}
              </span>
            )}
          </div>
          {driverInfo ? (
            <p
              className={"admin-static-9fe53b8e8d text-sm m-0"}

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
              className={"admin-static-4fa4dbdf07 text-sm"}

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
                className="document-preview-toolbar-button"
                title="Previous Document (Left Arrow)"
                aria-label="Previous document"
              >
                <ChevronLeft size={15} /> Prev
              </button>
              <button
                type="button"
                onClick={() => hasNext && onNavigate(resolvedIndex + 1)}
                disabled={!hasNext}
                className="document-preview-toolbar-button"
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
            className="document-preview-toolbar-button"
            title="Zoom Out"
          >
            <ZoomOut size={15} />
          </button>
          <span
            className={"admin-static-ef1bfda1fb text-sm text-center font-semibold tabular-nums"}

          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
            className="document-preview-toolbar-button"
            title="Zoom In"
          >
            <ZoomIn size={15} />
          </button>

          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="document-preview-toolbar-button"
            title="Rotate 90°"
          >
            <RotateCw size={14} /> Rotate
          </button>

          <button
            type="button"
            onClick={onClose}
            className="document-preview-toolbar-button is-danger"
          >
            <X size={14} /> Close
          </button>
        </div>
      </div>

      {/* Document Viewport */}
      <div
        className={"admin-static-a082e330a3 w-full bg-base border flex items-center justify-center overflow-auto p-6 relative"}

        onClick={(e) => e.stopPropagation()}
      >
        {totalDocs > 1 && onNavigate && (
          <button
            type="button"
            onClick={() => hasPrev && onNavigate(resolvedIndex - 1)}
            disabled={!hasPrev}
            aria-label="Previous document"
            title="Previous Document (Left Arrow)"
            className="admin-static-f05c0755d6" style={{cursor: hasPrev ? "pointer" : "not-allowed", opacity: hasPrev ? 1 : 0.3}}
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
            className="admin-static-b29d4e4a9b" style={{cursor: hasNext ? "pointer" : "not-allowed", opacity: hasNext ? 1 : 0.3}}
          >
            <ChevronRight size={24} />
          </button>
        )}
        <div
          className={"admin-static-bf0d26e7e0 flex flex-col items-center"}
          style={{transform: `scale(${zoom}) rotate(${rotation}deg)`}}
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
                  className={"admin-static-bbb3c261d0 bg-surface-elevated flex flex-col items-center justify-center gap-3 overflow-hidden"}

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
                      className={"admin-static-ee2e673a3b py-1.5 px-3 bg-brand font-semibold text-xs flex items-center gap-tight"}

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
                  className="admin-static-8f08f609fc"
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
                    className={"admin-static-4aef1af007 text-sm inline-flex items-center gap-1"}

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
