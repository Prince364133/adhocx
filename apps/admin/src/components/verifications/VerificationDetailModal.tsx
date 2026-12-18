"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  User,
  Car,
  Building2,
  MapPin,
  Compass,
  FileText,
  CheckCircle2,
  XCircle,
  Edit3,
  Check,
  Loader2,
} from "lucide-react";
import {
  VerificationItem,
  DriverKycDocument,
  DriverReviewHistoryItem,
  DigioComplianceAlert,
} from "../../lib/api/types";
import { adminApi, resolveDocumentUrl, handleDocumentImageError } from "../../lib/api/client";
import { DocumentPreviewModal } from "./DocumentPreviewModal";
import { DigioVerificationPanel } from "./DigioVerificationPanel";
import { AdminEntityDocumentUploader } from "./AdminDriverDocumentUploader";
import { Drawer, Button } from "../common";

interface DetailModalProps {
  item: VerificationItem | null;
  onClose: () => void;
  /** `overrideReason` is set when the driver has compliance blockers and the admin justified approving anyway. */
  onApprove: (item: VerificationItem, overrideReason?: string) => void;
  onDecline: (item: VerificationItem) => void;
  isProcessing: boolean;
  /** Blocking issues the API returned (400 COMPLIANCE_BLOCKERS) on the last approval attempt for this item. */
  approvalBlockers?: DigioComplianceAlert[];
  onRefreshQueue?: () => Promise<void> | void;
}

export const VerificationDetailModal: React.FC<DetailModalProps> = ({
  item: selectedItem,
  onClose,
  onApprove,
  onDecline,
  isProcessing,
  approvalBlockers,
  onRefreshQueue,
}) => {
  // Keep last selected item while closing so Drawer slide-out animation never flashes empty.
  const [cachedItem, setCachedItem] = useState<VerificationItem | null>(
    selectedItem,
  );
  useEffect(() => {
    if (selectedItem) {
      setCachedItem(selectedItem);
    }
  }, [selectedItem]);
  const item = selectedItem ?? cachedItem;

  const [panelAlerts, setPanelAlerts] = useState<DigioComplianceAlert[]>([]);
  const [overrideReason, setOverrideReason] = useState("");
  const itemId = selectedItem?.id;
  useEffect(() => {
    setPanelAlerts([]);
    setOverrideReason("");
    setIsEditingContact(false);
    setContactError(null);
    setEditName(selectedItem?.name || "");
    setEditPhone(selectedItem?.phone || "");
  }, [itemId, selectedItem?.name, selectedItem?.phone]);
  const handleAlertsChange = useCallback(
    (alerts: DigioComplianceAlert[]) => setPanelAlerts(alerts),
    [],
  );

  // Blockers known from the Digio panel plus any the API reported on a refused approval.
  const blockers = useMemo(() => {
    const byCode = new Map<string, DigioComplianceAlert>();
    [...panelAlerts, ...(approvalBlockers || [])]
      .filter((a) => a.severity === "BLOCKER")
      .forEach((a) => byCode.set(a.code, a));
    return [...byCode.values()];
  }, [panelAlerts, approvalBlockers]);
  const isPendingItem = item?.verificationStatus === "PENDING";
  const needsOverride =
    item?.entityType === "DRIVER" && (blockers.length > 0 || isPendingItem);
  const approveDisabled = isProcessing;

  const [activePreviewIndex, setActivePreviewIndex] = useState<number | null>(
    null,
  );
  const [driverReviewHistory, setDriverReviewHistory] = useState<
    DriverReviewHistoryItem[]
  >([]);
  const [driverLatestApproval, setDriverLatestApproval] =
    useState<DriverReviewHistoryItem | null>(null);
  const [driverRejectionReason, setDriverRejectionReason] = useState<
    string | undefined
  >(undefined);
  const [driverDocsOverride, setDriverDocsOverride] = useState<
    DriverKycDocument[] | null
  >(null);
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [editName, setEditName] = useState(selectedItem?.name || "");
  const [editPhone, setEditPhone] = useState(selectedItem?.phone || "");
  const [isSavingContact, setIsSavingContact] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const loadEntityApprovalAndDocs = useCallback(
    async (entityType: string, entityId: string) => {
      try {
        if (entityType === "DRIVER") {
          const detail: any = await adminApi.getDriverDetails(entityId);
          setDriverReviewHistory(
            Array.isArray(detail.reviewHistory) ? detail.reviewHistory : [],
          );
          setDriverLatestApproval(detail.latestApproval || null);
          setDriverRejectionReason(detail.rejectionReason || undefined);
          if (Array.isArray(detail.documents)) {
            setDriverDocsOverride(detail.documents);
          }
        } else if (
          entityType === "VENDOR" ||
          entityType === "FLEET" ||
          entityType === "CORPORATE"
        ) {
          const docsRes = await adminApi.getEntityDocuments(entityType, entityId);
          if (Array.isArray(docsRes?.documents)) {
            setDriverDocsOverride(docsRes.documents);
          }
        }
      } catch {
        // keep queue item data
      }
    },
    [],
  );

  useEffect(() => {
    setActivePreviewIndex(null);
    setDriverReviewHistory([]);
    setDriverLatestApproval(null);
    setDriverRejectionReason(undefined);
    setDriverDocsOverride(null);
    if (selectedItem?.id && selectedItem?.entityType) {
      void loadEntityApprovalAndDocs(selectedItem.entityType, selectedItem.id);
    }
  }, [selectedItem?.id, selectedItem?.entityType, loadEntityApprovalAndDocs]);

  if (!item) return null;

  const effectiveDocs = driverDocsOverride ?? item.documents ?? [];
  const activePreviewDoc =
    activePreviewIndex !== null ? effectiveDocs[activePreviewIndex] || null : null;

  const handleSaveContact = async () => {
    setIsSavingContact(true);
    setContactError(null);
    try {
      if (item.entityType === "DRIVER") {
        await adminApi.updateDriver(item.id, {
          fullName: editName.trim(),
          phone: editPhone.trim(),
        });
      } else if (item.entityType === "FLEET") {
        await adminApi.updateFleet(item.id, {
          ownerName: editName.trim(),
          phone: editPhone.trim(),
        });
      } else if (item.entityType === "CORPORATE") {
        await adminApi.updateCorporateTenant(item.id, {
          primaryContactName: editName.trim(),
          primaryContactPhone: editPhone.trim(),
        });
      } else {
        await adminApi.updateVendor(item.id, {
          fullName: editName.trim(),
          phone: editPhone.trim(),
        });
      }
      item.name = editName.trim();
      item.phone = editPhone.trim();
      setIsEditingContact(false);
      await onRefreshQueue?.();
    } catch (e: any) {
      setContactError(e.message || "Failed to update contact info");
    } finally {
      setIsSavingContact(false);
    }
  };

  const isDriver = item.entityType === "DRIVER";
  const isVerified = item.verificationStatus === "VERIFIED";
  const isRejected = item.verificationStatus === "REJECTED";
  const isPending = item.verificationStatus === "PENDING";
  const _isUnderReview = item.verificationStatus === "UNDER_REVIEW";
  const supportsDocWorkflow =
    item.entityType === "DRIVER" || item.entityType === "VENDOR";
  const isDocumentUpdate =
    supportsDocWorkflow &&
    item.verificationType === "DOCUMENT_UPDATE_VERIFICATION";
  const updatedDocTypes = Array.isArray(item.pendingDocumentChanges?.updatedDocTypes)
    ? item.pendingDocumentChanges!.updatedDocTypes!
    : [];

  const statusBg = isVerified
    ? "rgba(16, 185, 129, 0.15)"
    : isRejected
      ? "rgba(244, 63, 94, 0.15)"
      : isPending
        ? "rgba(100, 116, 139, 0.15)"
        : "rgba(245, 158, 11, 0.15)";

  const statusColor = isVerified
    ? "#10b981"
    : isRejected
      ? "#f43f5e"
      : isPending
        ? "#64748b"
        : "#f59e0b";
  const statusLabel = isVerified
    ? "VERIFIED"
    : isRejected
      ? "REJECTED"
      : isPending
        ? "ONBOARDING INCOMPLETE (DRAFT)"
        : "UNDER REVIEW";

  const drawerFooter = (
    <div className="flex justify-between items-center w-full gap-3 flex-wrap">
      <Button variant="outline" size="sm" onClick={onClose}>
        Close
      </Button>

      {!isVerified ? (
        <div className={"admin-static-860c669137 flex flex-wrap"} >
          <Button
            variant="danger"
            size="sm"
            onClick={() => onDecline(item)}
            disabled={isProcessing}
            leftIcon={<XCircle size={15} />}
          >
            Decline Application...
          </Button>

          <Button
            variant="success"
            size="sm"
            onClick={() =>
              onApprove(
                item,
                needsOverride
                  ? overrideReason.trim() || "Approved by admin override"
                  : undefined,
              )
            }
            disabled={approveDisabled}
            isLoading={isProcessing}
            leftIcon={<CheckCircle2 size={15} />}
          >
            {isProcessing
              ? "Activating..."
              : needsOverride
                ? "Approve with Override"
                : "Approve & Activate"}
          </Button>
        </div>
      ) : (
        <span
          className={"admin-static-fc760226a7 text-xs font-bold px-3 py-1 rounded-full"}

        >
          Verified Account
        </span>
      )}
    </div>
  );

  return (
    <>
      <Drawer
        isOpen={Boolean(selectedItem)}
        onClose={onClose}
        width="min(94vw, 760px)"
        title={`${item.name}${item.organizationName ? ` · ${item.organizationName}` : ""}`}
        subtitle={`${item.entityType} APPLICATION${supportsDocWorkflow ? ` · ${isDocumentUpdate ? "DOCUMENT UPDATE VERIFICATION" : "ONBOARDING VERIFICATION"}` : ""}`}
        badge={
          <div className="flex items-center gap-2 flex-wrap">
            {supportsDocWorkflow && (
              <span
                className={"admin-static-63dc698aa5 text-caption font-bold whitespace-nowrap"}
                style={{color: isDocumentUpdate ? "#d97706" : "var(--text-secondary)", background: isDocumentUpdate
                    ? "rgba(245, 158, 11, 0.15)"
                    : "rgba(100, 116, 139, 0.12)"}}
              >
                {isDocumentUpdate
                  ? "Document Update Verification"
                  : "Onboarding Verification"}
              </span>
            )}
            <span
              className={"admin-static-63dc698aa5 text-caption font-bold whitespace-nowrap"}
              style={{color: statusColor, background: statusBg}}
            >
              {statusLabel}
            </span>
          </div>
        }
        footer={drawerFooter}
      >
        <div className={"admin-static-1b599bb3b7 flex flex-col"} >
          {isDocumentUpdate && (
            <div
              className={"admin-static-08546c70b7 py-3 px-4 flex flex-col gap-1.5 text-sm font-medium"}

            >
              <div className="font-bold flex items-center gap-2">
                <FileText size={16} />
                Document Update Verification Request
              </div>
              <div>
                Previously verified partner re-uploaded documents and awaits your approval to regain full account access.
              </div>
              {updatedDocTypes.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {updatedDocTypes.map((dt) => (
                    <span
                      key={dt}
                      className={"admin-static-c79737bf26 text-xs font-bold px-2 py-0.5 rounded"}

                    >
                      {dt.replace(/_/g, " ")}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* Incomplete draft notice if still pending submission */}
          {isPending && (
            <div
              className={"admin-static-bccbc983f2 py-3 px-4 flex items-center gap-3 text-sm font-medium"}

            >
              <AlertTriangle size={18} className="flex-shrink-0" />
              <div>
                <strong>Onboarding Incomplete (Draft Registration):</strong> This applicant verified their mobile number but has not uploaded required KYC documents or submitted their registration for review.
              </div>
            </div>
          )}

          {/* Rejection banner if rejected */}
          {isRejected && item.rejectionReason && (
            <div
              className={"admin-static-78cc0d1427 py-4 px-5"}

            >
              <div
                className={"admin-static-c25ef4e2f1 font-bold text-md mb-1 flex items-center gap-2"}

              >
                <AlertTriangle size={16} /> Application Was Declined
              </div>
              <div className="text-secondary text-base">
                <strong>Reason Sent to Applicant:</strong>{" "}
                {item.rejectionReason}
              </div>
              {Array.isArray(item.rejectedItems) && item.rejectedItems.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {item.rejectedItems.map((ri) => (
                    <span
                      key={ri.key}
                      className={"admin-static-a300e51f6f text-xs font-semibold px-2 py-0.5 rounded"}

                    >
                      {ri.label}
                      {ri.note ? `: ${ri.note}` : ""}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Grid for Personal Info & Vehicle/Fleet Details */}
          <div
            className={"admin-static-b9764dee7e grid gap-6"}

          >
            {/* Applicant Profile Card */}
            <div
              className={"admin-static-a28c64423e bg-base border p-5"}

            >
              <div
                className={"admin-static-8f82dbb618 flex justify-between items-center mb-4"}

              >
                <h3
                  className={"admin-static-9f76b4b1c6 font-bold uppercase text-muted flex items-center gap-2 m-0"}

                >
                  <User size={15} color="var(--text-brand)" /> Profile
                  Information
                </h3>
                {!isEditingContact ? (
                  <button
                    onClick={() => {
                      setEditName(item.name);
                      setEditPhone(item.phone);
                      setIsEditingContact(true);
                    }}
                    className={"admin-static-14f63ee23a bg-transparent text-brand text-sm font-semibold cursor-pointer flex items-center gap-1"}

                  >
                    <Edit3 size={12} /> Edit
                  </button>
                ) : (
                  <div className={"admin-static-0116488321 flex"} >
                    <button
                      onClick={handleSaveContact}
                      disabled={isSavingContact}
                      className={"admin-static-ce4b7d5aaf bg-brand border-0 text-sm font-semibold cursor-pointer flex items-center gap-1"}

                    >
                      {isSavingContact ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Check size={12} />
                      )}{" "}
                      Save
                    </button>
                    <button
                      onClick={() => setIsEditingContact(false)}
                      disabled={isSavingContact}
                      className={"admin-static-14f63ee23a bg-transparent text-muted text-sm cursor-pointer"}

                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {contactError && (
                <div className={"admin-static-c25ef4e2f1 text-sm mb-2"} >
                  {contactError}
                </div>
              )}

              <div className="flex flex-col gap-3 text-base">
                <div className="flex justify-between items-center">
                  <span className="text-muted">Full Name:</span>
                  {isEditingContact ? (
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className={"admin-static-0327c0ff43 bg-surface border text-primary py-1 px-2 text-base"}

                    />
                  ) : (
                    <span className="font-semibold text-primary">
                      {item.name}
                    </span>
                  )}
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted">Mobile Number:</span>
                  {isEditingContact ? (
                    <input
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className={"admin-static-0327c0ff43 bg-surface border text-primary py-1 px-2 text-base"}

                    />
                  ) : (
                    <span className="font-semibold text-primary">
                      {item.phone}
                    </span>
                  )}
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted">Email Address:</span>
                  <span
                    className="font-semibold text-base"
                    style={{
                      color: item.email
                        ? "var(--text-primary)"
                        : "var(--text-muted)",
                    }}
                  >
                    {item.email || "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Entity Role:</span>
                  <span
                    className={"admin-static-e4321edb23 font-semibold"}

                  >
                    {item.entityType}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Submitted At:</span>
                  <span className="text-secondary">
                    {new Date(item.submittedAt).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {/* Vehicle / Enterprise Card */}
            <div
              className={"admin-static-a28c64423e bg-base border p-5"}

            >
              <h3
                className={"admin-static-c9d00dde28 font-bold uppercase text-muted mb-4 flex items-center gap-2"}

              >
                {isDriver ? (
                  <Car size={15} color="var(--text-brand)" />
                ) : (
                  <Building2 size={15} color="var(--color-info)" />
                )}{" "}
                {isDriver ? "Vehicle Specifications" : "Business Details"}
              </h3>

              <div className="flex flex-col gap-3 text-base">
                {isDriver ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted">Registration Plate:</span>
                      <span
                        className={"admin-static-e4321edb23 font-bold"}

                      >
                        {item.vehiclePlate || "Not Registered"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Vehicle Tier:</span>
                      <span className="font-semibold text-primary">
                        {item.vehicleType || "Unspecified"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Car Model:</span>
                      <span className="text-secondary">
                        {item.vehicleModel || "Unspecified"}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted">Organization:</span>
                      <span
                        className={"admin-static-986eda60a6 font-bold"}

                      >
                        {item.organizationName || "Not Provided"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">GST Number:</span>
                      <span className="font-semibold text-primary">
                        {item.gstNumber || "Not Provided"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Address:</span>
                      <span className="text-secondary">
                        {item.address ||
                          item.location?.address ||
                          "Not Provided"}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Live Registered GPS Telemetry Card */}
          {item.location && (
            <div
              className={"admin-static-a28c64423e bg-base border p-5"}

            >
              <div
                className={"admin-static-8f82dbb618 flex justify-between items-center mb-4"}

              >
                <h3
                  className={"admin-static-9f76b4b1c6 font-bold uppercase text-muted flex items-center gap-2"}

                >
                  <MapPin size={15} color="var(--color-success)" /> Registered
                  Location & Telemetry
                </h3>
                <span
                  className={"admin-static-0c876993ac text-xs font-semibold text-success"}

                >
                  GPS Active (Zone A)
                </span>
              </div>

              <div className="flex gap-6 items-center flex-wrap">
                <div
                  className={"admin-static-2fc4db36cb bg-surface-elevated border flex flex-col items-center justify-center gap-1 text-brand"}

                >
                  <Compass size={24} color="var(--text-brand)" />
                  <span className="text-xs font-semibold">Map Radar</span>
                </div>

                <div
                  className={"admin-static-0116488321 flex flex-col text-base"}

                >
                  <div>
                    <span className="text-muted">Registered Location: </span>
                    <strong className="text-primary">
                      {item.location.address}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted">Coordinates: </span>
                    <span
                      className={"admin-static-986eda60a6 text-mono"}

                    >
                      {item.location.latitude.toFixed(4)}° N,{" "}
                      {item.location.longitude.toFixed(4)}° E
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Document Verification Gallery */}
          <div>
            <div
              className={"admin-static-8f82dbb618 flex justify-between items-center mb-4"}

            >
              <h3
                className={"admin-static-9f76b4b1c6 font-bold uppercase text-muted flex items-center gap-2"}

              >
                <FileText size={15} color="var(--text-brand)" /> KYC &
                Compliance Documents ({effectiveDocs.length})
              </h3>
              <span className="text-sm text-muted">
                Click document card to inspect, zoom & navigate
              </span>
            </div>

            {effectiveDocs.length === 0 ? (
              <div
                className={"admin-static-a0d396c0bd p-8 text-center bg-base text-muted text-base"}

              >
                No documents have been uploaded for this applicant yet.
              </div>
            ) : (
              <div
                className={"admin-static-d01271723e grid gap-4"}

              >
                {effectiveDocs.map((doc, idx) => (
                  <div
                    key={doc.id}
                    onClick={() => setActivePreviewIndex(idx)}
                    className={"admin-static-dec24f8851 bg-base border p-4 flex flex-col gap-3 cursor-pointer"}

                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor =
                        "var(--accent-primary)";
                      e.currentTarget.style.transform = "translateY(-2px)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = "var(--border)";
                      e.currentTarget.style.transform = "translateY(0)";
                    }}
                  >
                    <div
                      className={"admin-static-97bb422360 bg-surface-elevated flex items-center justify-center overflow-hidden relative border"}

                    >
                      {resolveDocumentUrl(doc.fileUrl)
                        .toLowerCase()
                        .split("?")[0]
                        .endsWith(".pdf") ? (
                        <div className="flex flex-col items-center justify-center gap-1 text-center px-2">
                          <FileText size={28} color="var(--text-brand)" />
                          <span className="text-[11px] font-semibold text-primary">
                            PDF Document
                          </span>
                        </div>
                      ) : (
                        <>
                          <img
                            src={resolveDocumentUrl(doc.fileUrl)}
                            alt={doc.title}
                            className="w-full h-full object-cover"
                            onError={handleDocumentImageError}
                          />
                          <FileText
                            size={28}
                            color="var(--text-muted)"
                            className="admin-static-ff79164971"
                          />
                        </>
                      )}
                    </div>

                    <div>
                      <div className="text-base font-semibold text-primary">
                        {doc.title}
                      </div>
                      <div className="text-xs text-muted mt-micro">
                        Secured Document Storage
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Manual Document Upload for Drivers, Vendors, Fleets & Corporates */}
            {(item.entityType === "DRIVER" ||
              item.entityType === "VENDOR" ||
              item.entityType === "FLEET" ||
              item.entityType === "CORPORATE") && (
              <div className="flex flex-col gap-4 mt-4">
                <AdminEntityDocumentUploader
                  entityType={item.entityType}
                  entityId={item.id}
                  entityName={item.organizationName || item.name}
                  existingDocTypes={effectiveDocs.map((d) => d.documentType)}
                  onUploaded={async () => {
                    await loadEntityApprovalAndDocs(item.entityType, item.id);
                    if (onRefreshQueue) await onRefreshQueue();
                  }}
                />

                {item.entityType === "DRIVER" && (
                <>
                {/* Approval Information & Review History (Doc 2 §2) */}
                <div
                  className={"admin-static-42a72117ca bg-surface border rounded-xl p-4 flex flex-col gap-3"}

                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="m-0 text-sm font-bold text-primary">
                      Approval Information &amp; Review History
                    </h4>
                    <span className="text-xs font-semibold text-muted">
                      Status: {item.verificationStatus}
                    </span>
                  </div>

                  {driverLatestApproval ? (
                    <div className="bg-surface-elevated border rounded-lg p-3 text-xs flex flex-col gap-1">
                      <div>
                        <span className="text-muted">Last Reviewed By: </span>
                        <strong className="text-primary">
                          {driverLatestApproval.reviewedByName}
                        </strong>{" "}
                        <span className="text-muted">
                          ({driverLatestApproval.reviewedByRole}) on{" "}
                          {new Date(driverLatestApproval.reviewedAt).toLocaleString("en-IN")}
                        </span>
                      </div>
                      {(driverRejectionReason || driverLatestApproval.reason) && (
                        <div className="text-danger font-medium">
                          Rejection / Action Reason:{" "}
                          {driverRejectionReason || driverLatestApproval.reason}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-muted">
                      No approval or rejection decision recorded yet.
                      {driverRejectionReason ? ` Rejection reason: ${driverRejectionReason}` : ""}
                    </div>
                  )}

                  {driverReviewHistory.length > 0 && (
                    <div className={"admin-static-d6ba4bc41a flex flex-col gap-2"} >
                      {driverReviewHistory.map((h) => (
                        <div
                          key={h.id}
                          className="border rounded-lg px-3 py-2 text-xs flex items-center justify-between gap-3 flex-wrap"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-primary">
                              {h.action.replace(/^ADMIN_|^OPS_/g, "").replace(/_/g, " ")}
                            </span>
                            {h.nextStatus && (
                              <span className="text-muted"> → {h.nextStatus}</span>
                            )}
                            {h.documentType && (
                              <span className="text-brand font-medium"> ({h.documentType})</span>
                            )}
                            {h.reason && (
                              <div className="text-secondary mt-0.5">Reason: {h.reason}</div>
                            )}
                            {h.notes && (
                              <div className="text-muted mt-0.5">Note: {h.notes}</div>
                            )}
                          </div>
                          <div className="text-right text-muted flex-shrink-0">
                            <div className="font-medium text-secondary">{h.reviewedByName}</div>
                            <div>{new Date(h.reviewedAt).toLocaleString("en-IN")}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <DigioVerificationPanel
                  item={item}
                  onAlertsChange={handleAlertsChange}
                />
                </>
                )}
              </div>
            )}
          </div>

          {/* Compliance blockers: approving requires a recorded justification */}
          {needsOverride && (
            <div
              role="alert"
              className={"admin-static-310357c4a9 py-4 px-5"}

            >
              <div
                className={"admin-static-c25ef4e2f1 flex items-center gap-2 font-bold text-md"}

              >
                <AlertTriangle size={16} />{" "}
                {blockers.length > 0
                  ? `${blockers.length} compliance issue${blockers.length === 1 ? "" : "s"} detected`
                  : "Onboarding Incomplete (Draft Registration)"}{" "}
                (approving requires administrative override)
              </div>
              {blockers.length > 0 && (
                <ul
                  className={"admin-static-1dac370ff8 mt-2 mx-0 mb-3 pl-5 text-primary text-base"}

                >
                  {blockers.map((b) => (
                    <li key={b.code}>
                      <strong>{b.code.replace(/_/g, " ")}</strong>
                      {b.message ? ` — ${b.message}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              {blockers.length === 0 && isPendingItem && (
                <p className="mt-2 mx-0 mb-3 text-secondary text-base">
                  This applicant has not completed document submission. If approving manually without applicant documents, a recorded justification note is required.
                </p>
              )}
              <label
                htmlFor="override-reason"
                className={"admin-static-f1565d87fd block text-base font-semibold text-secondary"}

              >
                Optional override note (recorded in the audit log)
              </label>
              <textarea
                id="override-reason"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                rows={2}
                placeholder="Optional note (leave blank to approve immediately with default override audit entry)"
                className={"admin-static-f390bcb2e8 w-full box-border py-2 px-3 bg-surface text-primary text-base"}

              />
            </div>
          )}
        </div>
      </Drawer>

      {/* Document Zoom & Next/Prev Navigation Lightbox Modal */}
      <DocumentPreviewModal
        isOpen={activePreviewIndex !== null && activePreviewDoc !== null}
        document={activePreviewDoc}
        documents={effectiveDocs}
        currentIndex={activePreviewIndex ?? 0}
        onNavigate={(nextIdx) => setActivePreviewIndex(nextIdx)}
        driverInfo={{
          name: item.name,
          phone: item.phone,
          verificationStatus: item.verificationStatus,
          vehiclePlate: item.vehiclePlate,
        }}
        onClose={() => setActivePreviewIndex(null)}
      />
    </>
  );
};
