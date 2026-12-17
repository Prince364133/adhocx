"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ExternalLink, FileText, RefreshCw } from "lucide-react";
import { adminApi, handleDocumentImageError, resolveDocumentUrl } from "../../lib/api/client";
import { Button } from "../common";
import {
  AdminDocumentEntityType,
  AdminEntityDocumentUploader,
} from "./AdminDriverDocumentUploader";

interface SignedDocItem {
  id: string;
  documentType: string;
  title: string;
  fileUrl: string;
  verified?: boolean;
  uploadedAt?: string;
  notes?: string;
}

interface EntityDocumentsSectionProps {
  entityType: Exclude<AdminDocumentEntityType, "DRIVER">;
  entityId: string;
  entityName?: string;
  initialDocs?: SignedDocItem[];
  onUpdated?: () => Promise<void> | void;
  title?: string;
}

export const EntityDocumentsSection: React.FC<EntityDocumentsSectionProps> = ({
  entityType,
  entityId,
  entityName,
  initialDocs,
  onUpdated,
  title = "Compliance & KYC Documents",
}) => {
  const [docs, setDocs] = useState<SignedDocItem[]>(initialDocs || []);
  const [loading, setLoading] = useState(false);

  const loadDocs = useCallback(async () => {
    if (!entityId) return;
    setLoading(true);
    try {
      const res = await adminApi.getEntityDocuments(entityType, entityId);
      setDocs(Array.isArray(res?.documents) ? res.documents : []);
    } catch {
      if (initialDocs) setDocs(initialDocs);
    } finally {
      setLoading(false);
    }
  }, [entityId, entityType, initialDocs]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="m-0 text-xs font-bold uppercase tracking-wider text-muted">
          {title} ({docs.length})
        </h4>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void loadDocs()}
          isLoading={loading}
          leftIcon={<RefreshCw size={12} />}
        >
          Refresh
        </Button>
      </div>

      {docs.length === 0 ? (
        <div className="p-4 rounded-lg border border-dashed text-center text-xs text-muted bg-surface-elevated">
          No documents uploaded yet. Upload documents received via WhatsApp or email below.
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))",
            gap: "0.75rem",
          }}
        >
          {docs.map((doc) => {
            const url = resolveDocumentUrl(doc.fileUrl);
            const isPdf = url.toLowerCase().split("?")[0].endsWith(".pdf");
            return (
              <a
                key={doc.id}
                href={url}
                target="_blank"
                rel="noreferrer"
                className="p-2.5 rounded-lg border bg-surface flex flex-col gap-2 no-underline hover:shadow-sm transition-shadow"
              >
                <div
                  className="bg-surface-elevated rounded flex items-center justify-center overflow-hidden relative border"
                  style={{ height: "90px" }}
                >
                  {isPdf ? (
                    <div className="flex flex-col items-center gap-1 text-center px-2">
                      <FileText size={24} color="var(--text-brand)" />
                      <span className="text-[10px] font-semibold text-primary">
                        PDF Document
                      </span>
                    </div>
                  ) : (
                    <>
                      <img
                        src={url}
                        alt={doc.title}
                        className="w-full h-full object-cover"
                        onError={handleDocumentImageError}
                      />
                      <FileText
                        size={22}
                        color="var(--text-muted)"
                        style={{ position: "absolute", zIndex: 0 }}
                      />
                    </>
                  )}
                </div>
                <div className="flex items-start justify-between gap-1">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-primary truncate">
                      {doc.title}
                    </div>
                    <div className="text-[10px] text-muted truncate">
                      {doc.documentType}
                    </div>
                  </div>
                  <ExternalLink size={12} className="text-muted flex-shrink-0 mt-0.5" />
                </div>
              </a>
            );
          })}
        </div>
      )}

      <AdminEntityDocumentUploader
        entityType={entityType}
        entityId={entityId}
        entityName={entityName}
        existingDocTypes={docs.map((d) => d.documentType)}
        onUploaded={async () => {
          await loadDocs();
          if (onUpdated) await onUpdated();
        }}
      />
    </div>
  );
};
