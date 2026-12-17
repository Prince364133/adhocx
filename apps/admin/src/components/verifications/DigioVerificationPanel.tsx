"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  ShieldCheck,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Car,
  CreditCard,
  ShieldAlert,
  DownloadCloud,
  Landmark,
  Info,
  FileCheck2,
  ExternalLink,
} from "lucide-react";
import {
  DigioComplianceAlert,
  DigioEntityVerificationsResponse,
  DigioVerificationItem,
  VerificationItem,
} from "../../lib/api/types";
import { adminApi, resolveDocumentUrl } from "../../lib/api/client";
import { Button, Drawer } from "../common";

interface DigioVerificationPanelProps {
  item: VerificationItem;
  /** Called whenever the driver's compliance alerts are (re)loaded. */
  onAlertsChange?: (alerts: DigioComplianceAlert[]) => void;
  /** Called after bank verification succeeds so parent can refresh driver & queue state. */
  onBankUpdated?: () => Promise<void> | void;
  /** External counter to re-fetch Digio verifications without remounting the panel. */
  refreshTrigger?: number;
}

const DRIVER_CHECK_LABELS: Array<{ key: string; label: string }> = [
  { key: "DIGILOCKER", label: "DigiLocker" },
  { key: "PAN", label: "PAN Card" },
  { key: "DRIVING_LICENSE", label: "Driving License" },
  { key: "VEHICLE_RC", label: "Vehicle RC (Vahan)" },
  { key: "BANK_ACCOUNT", label: "Bank Account" },
];

export const DigioVerificationPanel: React.FC<DigioVerificationPanelProps> = ({
  item,
  onAlertsChange,
  onBankUpdated,
  refreshTrigger = 0,
}) => {
  const [data, setData] = useState<DigioEntityVerificationsResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Separate side drawer for verifying unverified documents (Bank, DL, RC, PAN)
  type ManualDocType = "DRIVING_LICENSE" | "VEHICLE_RC" | "PAN" | "BANK_ACCOUNT";
  const [isManualDrawerOpen, setIsManualDrawerOpen] = useState(false);
  const [selectedManualDocType, setSelectedManualDocType] =
    useState<ManualDocType>("DRIVING_LICENSE");
  const [panInput, setPanInput] = useState("");
  const [dlInput, setDlInput] = useState("");
  const [dobInput, setDobInput] = useState("");
  const [rcInput, setRcInput] = useState(item.vehiclePlate || "");
  const [bankAccountInput, setBankAccountInput] = useState(item.bankAccountNumber || "");
  const [bankIfscInput, setBankIfscInput] = useState(item.bankIfsc || "");
  const [bankHolderInput, setBankHolderInput] = useState(
    item.bankAccountName || item.name || "",
  );

  const isDriver = item.entityType === "DRIVER";

  const loadVerifications = useCallback(async () => {
    if (!isDriver) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await adminApi.getDriverDigioVerifications(item.id);
      setData(res);
    } catch (err: any) {
      setErrorMsg(
        err?.message || "Unable to load Digio verification telemetry",
      );
    } finally {
      setLoading(false);
    }
  }, [item.id, isDriver]);

  useEffect(() => {
    setRcInput(item.vehiclePlate || "");
    setBankAccountInput(item.bankAccountNumber || "");
    setBankIfscInput(item.bankIfsc || "");
    setBankHolderInput(item.bankAccountName || item.name || "");
    loadVerifications();
  }, [
    loadVerifications,
    item.vehiclePlate,
    item.bankAccountNumber,
    item.bankIfsc,
    item.bankAccountName,
    item.name,
    refreshTrigger,
  ]);

  useEffect(() => {
    if (data) {
      if (item.verificationStatus === "PENDING") {
        onAlertsChange?.([]);
      } else {
        onAlertsChange?.(data.complianceAlerts || []);
      }
    }
  }, [data, onAlertsChange, item.verificationStatus]);

  if (!isDriver) {
    return null;
  }

  const handleRunDriverSuite = async () => {
    setRunning(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await adminApi.runDriverDigioSuite(item.id, {
        includeFuzzyMatch: true,
        ...(panInput.trim()
          ? { panOverride: panInput.trim().toUpperCase() }
          : {}),
        ...(dlInput.trim() ? { dlOverride: dlInput.trim().toUpperCase() } : {}),
        ...(dobInput.trim() ? { dobOverride: dobInput.trim() } : {}),
        ...(rcInput.trim() ? { rcOverride: rcInput.trim().toUpperCase() } : {}),
      });
      const errCount = Object.keys(res.errors || {}).length;
      setStatusBanner(
        `Executed ${res.executedChecks.length} check(s)${
          errCount
            ? ` (${errCount} skipped/error: ${Object.entries(res.errors)
                .map(([k, v]) => `${k}: ${v}`)
                .join("; ")})`
            : " cleanly"
        }`,
      );
      await loadVerifications();
    } catch (err: any) {
      setErrorMsg(err?.message || "Automated suite execution failed");
    } finally {
      setRunning(false);
    }
  };

  const runSingleAction = async (label: string, action: () => Promise<any>) => {
    setRunning(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await action();
      setStatusBanner(
        `${label}: ${res?.complianceNotes || res?.status || "Completed"}`,
      );
      await loadVerifications();
      await onBankUpdated?.();
    } catch (err: any) {
      setErrorMsg(`${label} failed: ${err?.message || "Unknown error"}`);
    } finally {
      setRunning(false);
    }
  };

  const renderBadge = (rec?: DigioVerificationItem) => {
    if (!rec) {
      return (
        <span className="text-caption text-muted font-semibold">
          Not Checked
        </span>
      );
    }
    if (rec.verified && rec.complianceOk !== false) {
      return (
        <span
          className="inline-flex items-center gap-1 text-caption font-bold"
          style={{ color: "#10b981" }}
        >
          <CheckCircle2 size={12} /> Verified
          {rec.matchScore !== null && rec.matchScore !== undefined
            ? ` (${rec.matchScore}%)`
            : ""}
        </span>
      );
    }
    if (rec.verified && rec.complianceOk === false) {
      return (
        <span
          className="inline-flex items-center gap-1 text-caption font-bold"
          style={{ color: "#f59e0b" }}
        >
          <AlertTriangle size={12} /> Warning
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 text-caption font-bold"
        style={{ color: "#f43f5e" }}
      >
        <XCircle size={12} /> Failed
      </span>
    );
  };

  const latest = data?.latestByType || {};
  const alerts: DigioComplianceAlert[] = data?.complianceAlerts || [];
  const aadharFrontDoc = item.documents?.find((d) => {
    const dt = String(d.documentType || "").toUpperCase();
    return dt === "AADHAR_FRONT" || dt === "AADHAAR_FRONT" || dt === "AADHAAR";
  });
  const panDoc = item.documents?.find((d) => {
    const dt = String(d.documentType || "").toUpperCase();
    return dt === "PAN_CARD" || dt === "PAN";
  });
  const digilockerRec = latest["DIGILOCKER"];
  const digilockerReqId = digilockerRec?.digioRequestId;
  const digilockerSummary = (digilockerRec?.summary || {}) as Record<string, any>;
  const digilockerVerifiedDocs = (digilockerSummary?.verifiedDocs || {}) as Record<
    string,
    boolean
  >;
  const digilockerAadhaar = (digilockerSummary?.aadhaarData || null) as {
    name?: string | null;
    maskedNumber?: string | null;
    dob?: string | null;
    gender?: string | null;
    address?: string | null;
  } | null;
  const digilockerPan = (digilockerSummary?.panData || null) as {
    panNumber?: string | null;
    name?: string | null;
    dob?: string | null;
  } | null;
  const rcRec = latest["VEHICLE_RC"];
  const dlRec = latest["DRIVING_LICENSE"];

  return (
    <div
      className="mt-5"
      style={{
        padding: "1.1rem",
        borderRadius: "12px",
        background: "rgba(var(--brand-primary-rgb), 0.04)",
        border: "1px solid rgba(var(--brand-primary-rgb), 0.22)",
      }}
    >
      <div
        className="flex justify-between items-center gap-3 flex-wrap"
        style={{ paddingTop: "0.15rem", marginBottom: "0.9rem" }}
      >
        <div className="flex items-center" style={{ gap: "0.625rem" }}>
          <ShieldCheck size={18} style={{ color: "var(--text-brand)" }} />
          <div>
            <h3
              className="m-0 font-bold text-primary"
              style={{ fontSize: "1.06rem" }}
            >
              Digio Driver Identity, DL & Vehicle RC Engine
            </h3>
            <p className="m-0 text-sm text-muted">
              Parivahan RC, Commercial DL, PAN, Aadhaar Masking, Liveness, Face
              Match & Payout checks
            </p>
          </div>
        </div>

        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={loadVerifications}
            disabled={loading || running}
            className="bg-surface border text-secondary text-sm font-semibold cursor-pointer flex items-center gap-tight"
            style={{
              padding: "0.45rem 0.75rem",
              borderRadius: "8px",
              transition: "all 0.15s ease",
            }}
          >
            <RefreshCw size={13} /> Refresh
          </button>

          <button
            type="button"
            onClick={handleRunDriverSuite}
            disabled={running || item.verificationStatus === "PENDING"}
            title={
              item.verificationStatus === "PENDING"
                ? "Applicant has not submitted documents yet"
                : undefined
            }
            className="bg-brand border-0 text-sm font-semibold flex items-center gap-compact shadow-sm"
            style={{
              padding: "0.45rem 0.9rem",
              borderRadius: "8px",
              color: "#ffffff",
              cursor: running
                ? "wait"
                : item.verificationStatus === "PENDING"
                  ? "not-allowed"
                  : "pointer",
              opacity: item.verificationStatus === "PENDING" ? 0.6 : 1,
              transition: "all 0.15s ease",
            }}
          >
            {running ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Play size={13} />
            )}
            Run Full Digio Suite
          </button>
        </div>
      </div>

      {item.verificationStatus === "PENDING" && (
        <div
          className="text-sm font-medium flex items-center gap-2"
          style={{
            padding: "0.55rem 0.85rem",
            borderRadius: "8px",
            background: "rgba(100, 116, 139, 0.1)",
            border: "1px solid rgba(100, 116, 139, 0.25)",
            color: "var(--text-secondary)",
            marginBottom: "0.85rem",
          }}
        >
          <Info size={15} className="flex-shrink-0" />
          <span>Automated Digio suite will activate once the applicant completes onboarding and submits their documents.</span>
        </div>
      )}

      {/* Compliance Blockers & Warnings */}
      {item.verificationStatus !== "PENDING" && alerts.length > 0 && (
        <div
          className="flex flex-col gap-compact"
          style={{ marginBottom: "0.85rem" }}
        >
          {alerts.map((al, i) => {
            const isBlocker = al.severity === "BLOCKER";
            return (
              <div
                key={`${al.code}-${i}`}
                className="text-sm font-semibold flex items-center gap-snug"
                style={{
                  padding: "0.55rem 0.85rem",
                  borderRadius: "8px",
                  background: isBlocker
                    ? "rgba(244, 63, 94, 0.12)"
                    : "rgba(245, 158, 11, 0.12)",
                  border: `1px solid ${isBlocker ? "rgba(244, 63, 94, 0.35)" : "rgba(245, 158, 11, 0.35)"}`,
                  color: isBlocker ? "#f43f5e" : "#d97706",
                }}
              >
                <ShieldAlert size={14} />
                <span>
                  <strong>[{al.severity}]</strong> {al.message}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {statusBanner && (
        <div
          className="animate-banner mb-3 bg-success-subtle text-success text-compact font-semibold"
          style={{
            padding: "0.6rem 0.85rem",
            borderRadius: "8px",
            border: "1px solid var(--color-success-border)",
          }}
        >
          {statusBanner}
        </div>
      )}

      {errorMsg && (
        <div
          className="animate-banner mb-3 bg-danger-subtle text-danger text-compact font-semibold"
          style={{
            padding: "0.6rem 0.85rem",
            borderRadius: "8px",
            border: "1px solid var(--color-danger-border)",
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Status Matrix */}
      {loading ? (
        <div className="p-4 text-body-sm text-muted">
          Loading Digio verification records...
        </div>
      ) : (
        <div
          className="grid mb-4"
          style={{
            gridTemplateColumns: "repeat(auto-fill, minmax(195px, 1fr))",
            gap: "0.65rem",
          }}
        >
          {DRIVER_CHECK_LABELS.filter((def) => {
            const rec = latest[def.key];
            const verifiedViaDigilocker =
              Boolean(digilockerRec?.verified) &&
              ((def.key === "PAN" && digilockerVerifiedDocs.pan) ||
                (def.key === "DRIVING_LICENSE" && digilockerVerifiedDocs.dl) ||
                (def.key === "VEHICLE_RC" && digilockerVerifiedDocs.rc));
            const hasSubmittedBank =
              def.key === "BANK_ACCOUNT" &&
              Boolean(item.bankAccountNumber && item.bankIfsc);
            return Boolean(rec) || verifiedViaDigilocker || hasSubmittedBank;
          }).map((def) => {
            const rec = latest[def.key];
            const verifiedViaDigilocker =
              Boolean(digilockerRec?.verified) &&
              ((def.key === "PAN" && digilockerVerifiedDocs.pan) ||
                (def.key === "DRIVING_LICENSE" && digilockerVerifiedDocs.dl) ||
                (def.key === "VEHICLE_RC" && digilockerVerifiedDocs.rc));
            const isSubmittedBankUnchecked =
              def.key === "BANK_ACCOUNT" &&
              !rec &&
              Boolean(item.bankAccountNumber && item.bankIfsc);
            return (
              <div
                key={def.key}
                className="bg-surface border"
                style={{ padding: "0.7rem 0.85rem", borderRadius: "8px" }}
              >
                <div className="flex justify-between items-center gap-2">
                  <span className="text-sm font-bold text-primary">
                    {def.label}
                  </span>
                  {rec ? (
                    renderBadge(rec)
                  ) : verifiedViaDigilocker ? (
                    <span
                      className="inline-flex items-center gap-1 text-caption font-bold"
                      style={{ color: "#10b981" }}
                    >
                      <CheckCircle2 size={12} /> Verified by DigiLocker
                    </span>
                  ) : isSubmittedBankUnchecked ? (
                    <span
                      className="inline-flex items-center gap-1 text-caption font-bold"
                      style={{
                        color:
                          item.bankVerificationStatus === "VERIFIED"
                            ? "#10b981"
                            : item.bankVerificationStatus === "REJECTED"
                              ? "#f43f5e"
                              : "#f59e0b",
                      }}
                    >
                      {item.bankVerificationStatus === "VERIFIED"
                        ? "Verified Manually"
                        : item.bankVerificationStatus === "REJECTED"
                          ? "Rejected"
                          : "Submitted · Pending"}
                    </span>
                  ) : (
                    renderBadge(undefined)
                  )}
                </div>
                {(rec?.identifier || isSubmittedBankUnchecked) && (
                  <div className="text-caption text-muted mt-1">
                    {rec?.identifier ||
                      `••••${String(item.bankAccountNumber).slice(-4)}@${item.bankIfsc}`}
                  </div>
                )}
                {(rec?.verifiedName || (isSubmittedBankUnchecked && item.bankAccountName)) && (
                  <div className="text-caption text-secondary mt-snug font-semibold">
                    {rec?.verifiedName || item.bankAccountName}
                  </div>
                )}
                {rec?.complianceNotes && (
                  <div className="text-micro text-muted mt-compact">
                    {rec.complianceNotes}
                  </div>
                )}
                {isSubmittedBankUnchecked && item.bankName && (
                  <div className="text-micro text-muted mt-compact">
                    {item.bankName}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pulled DigiLocker Data (User, Aadhaar & PAN) */}
      {digilockerRec?.verified && (
        <div
          className="bg-surface border rounded-lg mb-4"
          style={{ padding: "0.85rem 1rem" }}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={15} style={{ color: "#10b981" }} />
              <span className="font-bold text-primary text-sm">
                Verified by DigiLocker — Pulled Identity Data
              </span>
            </div>
            {digilockerReqId && (
              <button
                type="button"
                disabled={running}
                onClick={() =>
                  runSingleAction("Sync DigiLocker Media", async () => {
                    await adminApi.syncDigilockerStatusDigio(digilockerReqId);
                    return adminApi.syncDigilockerMediaDigio(digilockerReqId);
                  })
                }
                className="border bg-surface-elevated text-primary text-caption font-semibold cursor-pointer inline-flex items-center gap-1"
                style={{ padding: "0.3rem 0.6rem", borderRadius: "6px" }}
              >
                <DownloadCloud size={12} /> Pull Aadhaar & PAN Media
              </button>
            )}
          </div>

          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
              fontSize: "0.75rem",
            }}
          >
            {/* Aadhaar Data (strictly Aadhaar fields only) */}
            <div
              className="bg-surface-elevated border rounded-md"
              style={{ padding: "0.65rem 0.8rem" }}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-primary">Aadhaar Card</span>
                {digilockerVerifiedDocs.aadhaar || digilockerAadhaar || digilockerSummary?.maskedAadhaar ? (
                  <span className="text-caption font-bold" style={{ color: "#10b981" }}>
                    Verified by DigiLocker
                  </span>
                ) : (
                  <span className="text-caption text-muted">Not Shared</span>
                )}
              </div>
              <div className="text-secondary">
                Name: {digilockerAadhaar?.name || digilockerRec.verifiedName || "—"}
              </div>
              <div className="text-secondary">
                Aadhaar No.: {digilockerAadhaar?.maskedNumber || digilockerSummary?.maskedAadhaar || "—"}
              </div>
              {(digilockerAadhaar?.dob || digilockerAadhaar?.gender) && (
                <div className="text-secondary">
                  DOB: {digilockerAadhaar?.dob || "—"} · Gender: {digilockerAadhaar?.gender || "—"}
                </div>
              )}
              {digilockerAadhaar?.address && (
                <div className="text-muted mt-1" style={{ lineHeight: 1.35 }}>
                  Address: {digilockerAadhaar.address}
                </div>
              )}
              {aadharFrontDoc?.fileUrl && (
                <a
                  href={resolveDocumentUrl(aadharFrontDoc.fileUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-brand font-semibold mt-2 no-underline"
                >
                  <ExternalLink size={12} /> View Pulled Aadhaar File
                </a>
              )}
            </div>

            {/* PAN Data (strictly PAN fields only) */}
            <div
              className="bg-surface-elevated border rounded-md"
              style={{ padding: "0.65rem 0.8rem" }}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-primary">PAN Card</span>
                {digilockerVerifiedDocs.pan || digilockerPan || digilockerSummary?.extractedPan || latest["PAN"]?.verified ? (
                  <span className="text-caption font-bold" style={{ color: "#10b981" }}>
                    {digilockerVerifiedDocs.pan ? "Verified by DigiLocker" : "Verified"}
                  </span>
                ) : (
                  <span className="text-caption text-muted">Not Shared</span>
                )}
              </div>
              <div className="text-secondary">
                Holder: {digilockerPan?.name || latest["PAN"]?.verifiedName || "—"}
              </div>
              <div className="text-secondary">
                PAN No.: {digilockerPan?.panNumber || digilockerSummary?.extractedPan || latest["PAN"]?.identifier || "—"}
              </div>
              {digilockerPan?.dob && (
                <div className="text-secondary">DOB: {digilockerPan.dob}</div>
              )}
              {panDoc?.fileUrl && (
                <a
                  href={resolveDocumentUrl(panDoc.fileUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-brand font-semibold mt-2 no-underline"
                >
                  <ExternalLink size={12} /> View Pulled PAN File
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Verified Vahan RC / Commercial DL Compliance Breakdown */}
      {(rcRec?.summary || dlRec?.summary) && (
        <div
          className="grid gap-3 mb-4"
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          {rcRec?.summary && (
            <div
              className="bg-surface border text-secondary"
              style={{
                padding: "0.75rem 0.9rem",
                borderRadius: "8px",
                fontSize: "0.73rem",
              }}
            >
              <div className="font-bold text-primary mb-tight">
                Vahan RC Breakdown ({rcRec.summary.rcNumber || rcRec.identifier}
                )
              </div>
              <div>
                Model: {rcRec.summary.makerModel || "—"} (
                {rcRec.summary.fuelType || "—"})
              </div>
              <div>
                Status: {rcRec.summary.rcStatus || "—"} • Blacklist:{" "}
                {rcRec.summary.blacklistStatus || "NONE"}
              </div>
              <div>
                Fitness Upto: {rcRec.summary.fitUpto || "—"} • PUCC Upto:{" "}
                {rcRec.summary.puccUpto || "—"}
              </div>
              <div>
                Insurance: {rcRec.summary.insuranceCompany || "—"} (Till{" "}
                {rcRec.summary.insuranceUpto || "—"})
              </div>
              <div>
                Permit: {rcRec.summary.permitType || "—"} (Till{" "}
                {rcRec.summary.nationalPermitUpto ||
                  rcRec.summary.permitValidUpto ||
                  "—"}
                )
              </div>
              <div>Challans Recorded: {rcRec.summary.challanCount ?? 0}</div>
            </div>
          )}

          {dlRec?.summary && (
            <div
              className="bg-surface border text-secondary"
              style={{
                padding: "0.75rem 0.9rem",
                borderRadius: "8px",
                fontSize: "0.73rem",
              }}
            >
              <div className="font-bold text-primary mb-tight">
                Driving License Details (
                {dlRec.summary.dlNumber || dlRec.identifier})
              </div>
              <div>
                Holder: {dlRec.summary.holderName || dlRec.verifiedName || "—"}
              </div>
              <div>
                Status: {dlRec.summary.status || "—"} • Issue Date:{" "}
                {dlRec.summary.issueDate || "—"}
              </div>
              <div>
                Non-Transport Valid To:{" "}
                {dlRec.summary.nonTransportValidTo || "—"}
              </div>
              <div>
                Transport (Commercial) Valid To:{" "}
                {dlRec.summary.transportValidTo || "—"}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Separate Side Menu Trigger for Unverified Docs */}
      <div className="flex gap-2 flex-wrap pt-3 border-t">
        <button
          type="button"
          onClick={() => setIsManualDrawerOpen(true)}
          className="bg-brand border-0 text-label font-semibold cursor-pointer flex items-center gap-1"
          style={{
            padding: "0.45rem 0.85rem",
            borderRadius: "6px",
            color: "#ffffff",
          }}
        >
          <FileCheck2 size={13} /> Verify Other Documents (DL / RC / Bank / PAN)
        </button>
      </div>

      {/* SEPARATE SIDE DRAWER FOR UNVERIFIED / MANUAL DOCUMENT VERIFICATION */}
      <Drawer
        isOpen={isManualDrawerOpen}
        onClose={() => {
          if (!running) setIsManualDrawerOpen(false);
        }}
        width="min(92vw, 480px)"
        title="Verify Unverified Documents"
        subtitle={`Select a document type for ${item.name} and enter details to verify`}
        icon={<FileCheck2 size={17} />}
        footer={
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsManualDrawerOpen(false)}
            disabled={running}
          >
            Close
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          {/* Document Type Selector */}
          <div>
            <label className="form-label">Select Document Type</label>
            <select
              className="form-select"
              value={selectedManualDocType}
              onChange={(e) =>
                setSelectedManualDocType(e.target.value as ManualDocType)
              }
              disabled={running}
            >
              <option value="DRIVING_LICENSE">Driving License (DL)</option>
              <option value="VEHICLE_RC">Vehicle RC (Vahan)</option>
              <option value="PAN">PAN Card</option>
              <option value="BANK_ACCOUNT">Bank Account</option>
            </select>
          </div>

          {selectedManualDocType === "DRIVING_LICENSE" && (
            <div className="flex flex-col gap-3">
              <div>
                <label className="form-label">Driving License Number</label>
                <input
                  type="text"
                  className="form-input uppercase"
                  placeholder="e.g. TS0920180012345"
                  value={dlInput}
                  onChange={(e) => setDlInput(e.target.value.toUpperCase())}
                />
              </div>
              <div>
                <label className="form-label">Date of Birth (DD/MM/YYYY)</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="DD/MM/YYYY"
                  value={dobInput}
                  onChange={(e) => setDobInput(e.target.value)}
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                isLoading={running}
                disabled={
                  running ||
                  dlInput.trim().length < 6 ||
                  dobInput.trim().length < 8
                }
                onClick={async () => {
                  await runSingleAction("DL Check", () =>
                    adminApi.verifyDlDigio({
                      dlNumber: dlInput.trim(),
                      dob: dobInput.trim(),
                      name: item.name,
                      targetDriverId: item.id,
                    }),
                  );
                }}
              >
                Verify Driving License
              </Button>
            </div>
          )}

          {selectedManualDocType === "VEHICLE_RC" && (
            <div className="flex flex-col gap-3">
              <div>
                <label className="form-label">
                  Vehicle Registration / Plate Number
                </label>
                <input
                  type="text"
                  className="form-input uppercase"
                  placeholder="e.g. TS08UM0722"
                  value={rcInput}
                  onChange={(e) => setRcInput(e.target.value.toUpperCase())}
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                isLoading={running}
                disabled={running || rcInput.trim().length < 6}
                leftIcon={<Car size={14} />}
                onClick={async () => {
                  await runSingleAction("Vehicle RC Check", () =>
                    adminApi.verifyRcDigio({
                      registrationNumber: rcInput.trim(),
                      targetDriverId: item.id,
                    }),
                  );
                }}
              >
                Verify Vehicle RC
              </Button>
            </div>
          )}

          {selectedManualDocType === "PAN" && (
            <div className="flex flex-col gap-3">
              <div>
                <label className="form-label">PAN Number</label>
                <input
                  type="text"
                  className="form-input uppercase"
                  placeholder="ABCDE1234F"
                  value={panInput}
                  onChange={(e) => setPanInput(e.target.value.toUpperCase())}
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                isLoading={running}
                disabled={running || panInput.trim().length !== 10}
                leftIcon={<CreditCard size={14} />}
                onClick={async () => {
                  await runSingleAction("PAN Check", () =>
                    adminApi.verifyPanDigio({
                      panNumber: panInput.trim(),
                      name: item.name,
                      targetDriverId: item.id,
                    }),
                  );
                }}
              >
                Verify PAN Card
              </Button>
            </div>
          )}

          {selectedManualDocType === "BANK_ACCOUNT" && (
            <div className="flex flex-col gap-3">
              <div>
                <label className="form-label">Bank Account Number</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Enter bank account number"
                  value={bankAccountInput}
                  onChange={(e) => setBankAccountInput(e.target.value.trim())}
                />
              </div>
              <div>
                <label className="form-label">IFSC Code</label>
                <input
                  type="text"
                  className="form-input uppercase"
                  placeholder="e.g. HDFC0001234"
                  value={bankIfscInput}
                  onChange={(e) =>
                    setBankIfscInput(e.target.value.toUpperCase().trim())
                  }
                />
              </div>
              <div>
                <label className="form-label">Account Holder Name</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Account holder name"
                  value={bankHolderInput}
                  onChange={(e) => setBankHolderInput(e.target.value)}
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                isLoading={running}
                disabled={
                  running ||
                  bankAccountInput.trim().length < 6 ||
                  bankIfscInput.trim().length < 8
                }
                leftIcon={<Landmark size={14} />}
                onClick={async () => {
                  await runSingleAction("Bank Account Check", () =>
                    adminApi.verifyBankDriverDigio({
                      accountNumber: bankAccountInput.trim(),
                      ifsc: bankIfscInput.trim(),
                      accountHolderName: bankHolderInput.trim() || undefined,
                      saveToDriverProfile: true,
                      targetDriverId: item.id,
                    }),
                  );
                }}
              >
                Verify Bank Account
              </Button>
            </div>
          )}

          {statusBanner && (
            <div
              className="bg-success-subtle text-success text-compact font-semibold rounded-md"
              style={{
                padding: "0.6rem 0.85rem",
                border: "1px solid var(--color-success-border)",
              }}
            >
              {statusBanner}
            </div>
          )}

          {errorMsg && (
            <div
              className="bg-danger-subtle text-danger text-compact font-semibold rounded-md"
              style={{
                padding: "0.6rem 0.85rem",
                border: "1px solid var(--color-danger-border)",
              }}
            >
              {errorMsg}
            </div>
          )}
        </div>
      </Drawer>
    </div>
  );
};
