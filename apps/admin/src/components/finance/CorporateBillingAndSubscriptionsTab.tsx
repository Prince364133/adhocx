"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  RefreshCw,
  Scale,
  Users,
} from "lucide-react";
import { adminApi, getStoredAdminToken } from "../../lib/api/client";
import type {
  CorporateCreditNote,
  CorporateInvoiceDispute,
  CorporateInvoiceListItem,
  FinanceEnterpriseSummary,
} from "../../lib/api/types";
import {
  Button,
  Card,
  ErrorState,
  FeedbackBanner,
  KpiStrip,
  StatusBadge,
} from "../common";

const formatPaise = (paise?: string | number | null) => {
  const num = Number(paise || 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
};

export const CorporateBillingAndSubscriptionsTab: React.FC = () => {
  const [invoices, setInvoices] = useState<CorporateInvoiceListItem[]>([]);
  const [disputes, setDisputes] = useState<CorporateInvoiceDispute[]>([]);
  const [creditNotes, setCreditNotes] = useState<CorporateCreditNote[]>([]);
  const [subs, setSubs] = useState<FinanceEnterpriseSummary["subscriptions"] | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [disputeBusyId, setDisputeBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [invRes, dispRes, cnRes, entRes] = await Promise.all([
        adminApi.listCorporateInvoices({ limit: 40 }),
        adminApi.listCorporateInvoiceDisputes({}),
        adminApi.listCorporateCreditNotes({}),
        adminApi.getFinanceEnterpriseSummary(),
      ]);
      const invList = Array.isArray(invRes) ? invRes : invRes?.items || [];
      setInvoices(invList);
      setDisputes(Array.isArray(dispRes) ? dispRes : []);
      setCreditNotes(Array.isArray(cnRes) ? cnRes : []);
      if (entRes) setSubs(entRes.subscriptions);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load corporate billing & subscriptions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleDownloadPdf = async (invoice: CorporateInvoiceListItem) => {
    try {
      const token = getStoredAdminToken();
      const res = await fetch(adminApi.getCorporateInvoicePdfUrl(invoice.id), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${invoice.invoiceNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || `Failed to download ${invoice.invoiceNumber}.pdf`,
      });
    }
  };

  const handleDisputeDecision = async (
    id: string,
    decision: "ACCEPT" | "REJECT",
  ) => {
    setDisputeBusyId(id);
    try {
      if (decision === "ACCEPT") {
        await adminApi.acceptCorporateInvoiceDispute(id, {
          note: "Approved via AdhocX Admin Finance",
        });
      } else {
        await adminApi.rejectCorporateInvoiceDispute(
          id,
          "Rejected after invoice audit review",
        );
      }
      setAlert({
        type: "success",
        message: `Dispute ${decision === "ACCEPT" ? "accepted & credit note issued" : "rejected"}.`,
      });
      await loadAll();
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to process invoice dispute.",
      });
    } finally {
      setDisputeBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {loadError && (
        <ErrorState message={loadError} onRetry={() => void loadAll()} />
      )}
      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="text-title-md font-semibold text-primary m-0">
            Corporate B2B Invoicing, Disputes &amp; Driver Subscriptions
          </h3>
          <p className="text-xs text-secondary m-0">
            Track GST invoices, resolve invoice disputes via additive credit notes, and inspect driver subscription revenue.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadAll()}
          leftIcon={<RefreshCw size={13} />}
        >
          Refresh Billing
        </Button>
      </div>

      <KpiStrip
        columns={4}
        items={[
          {
            id: "inv",
            label: "Corporate Invoices",
            value: invoices.length,
            subtext: `${invoices.filter((i) => i.status === "PAID").length} paid · ${invoices.filter((i) => i.status === "DISPUTED").length} disputed`,
            icon: <FileText size={16} color="var(--text-brand)" />,
            tone: "primary",
          },
          {
            id: "disputes",
            label: "Open Invoice Disputes",
            value: disputes.filter((d) => d.status === "OPEN").length,
            subtext: `${creditNotes.length} credit notes issued`,
            icon: <Scale size={16} color="var(--color-warning)" />,
            tone: "warning",
          },
          {
            id: "subRev",
            label: "Driver Subscription Revenue",
            value: `₹${(subs?.totalRevenueInr ?? 0).toLocaleString("en-IN")}`,
            subtext: `${subs?.paymentCount ?? 0} payments · ₹${(subs?.totalDiscountInr ?? 0).toLocaleString("en-IN")} discounts`,
            icon: <CreditCard size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "subUsers",
            label: "Active Paid Subscribers",
            value: subs?.activeSubscribers ?? 0,
            subtext: "Current active driver subscription periods",
            icon: <Users size={16} color="var(--color-info)" />,
            tone: "info",
          },
        ]}
      />

      <div
        className="grid gap-4"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))" }}
      >
        {/* Corporate Invoices */}
        <Card className="p-4 flex flex-col gap-3 text-xs">
          <div className="font-bold uppercase text-muted border-b border-subtle pb-2">
            Corporate GST Invoices ({invoices.length})
          </div>
          {loading && invoices.length === 0 ? (
            <div className="text-muted py-2">Loading invoices...</div>
          ) : invoices.length === 0 ? (
            <div className="text-muted py-2">No corporate invoices generated yet.</div>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
              {invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono font-bold text-primary">
                      {inv.invoiceNumber}{" "}
                      {inv.tenant?.name ? `· ${inv.tenant.name}` : ""}
                    </div>
                    <div className="text-muted">
                      {new Date(inv.billingPeriodStart).toLocaleDateString("en-IN")} –{" "}
                      {new Date(inv.billingPeriodEnd).toLocaleDateString("en-IN")} · GST:{" "}
                      {formatPaise(inv.gstPaise)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <div className="font-bold text-primary">
                        {formatPaise(inv.totalAmountPaise)}
                      </div>
                      <StatusBadge status={inv.status} size="sm" />
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDownloadPdf(inv)}
                      title="Download GST PDF"
                    >
                      <Download size={12} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Disputes & Credit Notes */}
        <Card className="p-4 flex flex-col gap-3 text-xs">
          <div className="font-bold uppercase text-muted border-b border-subtle pb-2">
            Invoice Disputes &amp; Credit Notes ({disputes.length})
          </div>
          {disputes.length === 0 ? (
            <div className="text-success flex items-center gap-1.5 py-2">
              <CheckCircle2 size={14} /> Zero open corporate invoice disputes.
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
              {disputes.map((d) => (
                <div
                  key={d.id}
                  className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-primary">
                      Claim: {formatPaise(d.claimedAmountPaise)}
                    </span>
                    <StatusBadge status={d.status} size="sm" />
                  </div>
                  <div className="text-secondary">{d.reason}</div>
                  {d.status === "OPEN" && (
                    <div className="flex gap-2 justify-end pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={disputeBusyId === d.id}
                        onClick={() => void handleDisputeDecision(d.id, "REJECT")}
                      >
                        Reject
                      </Button>
                      <Button
                        variant="success"
                        size="sm"
                        isLoading={disputeBusyId === d.id}
                        onClick={() => void handleDisputeDecision(d.id, "ACCEPT")}
                      >
                        Accept &amp; Issue Credit Note
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {creditNotes.length > 0 && (
            <div className="pt-2 border-t border-subtle flex flex-col gap-1.5">
              <div className="font-bold uppercase text-muted">
                Issued Credit Notes ({creditNotes.length})
              </div>
              {creditNotes.slice(0, 6).map((cn) => (
                <div
                  key={cn.id}
                  className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
                >
                  <div>
                    <span className="text-mono font-bold text-brand">
                      {cn.creditNoteNumber}
                    </span>
                    <div className="text-muted">{cn.reason || "Billing adjustment"}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-success tabular-nums">
                      {formatPaise(cn.totalPaise)}
                    </div>
                    <div className="text-2xs text-muted tabular-nums">
                      {new Date(cn.issuedAt).toLocaleDateString("en-IN")}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Driver Subscription Payments */}
      <Card className="p-4 flex flex-col gap-3 text-xs">
        <div className="font-bold uppercase text-muted border-b border-subtle pb-2">
          Recent Driver Subscription Payments ({subs?.recentPayments?.length || 0})
        </div>
        {!subs || subs.recentPayments.length === 0 ? (
          <div className="text-muted py-2">No driver subscription payments recorded.</div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto">
            {subs.recentPayments.map((sp) => (
              <div
                key={sp.id}
                className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
              >
                <div>
                  <div className="font-semibold text-primary">
                    {sp.driverName}{" "}
                    {sp.couponCode ? (
                      <span className="text-brand">· Coupon {sp.couponCode}</span>
                    ) : null}
                  </div>
                  <div className="text-muted">
                    {sp.paymentMethod} · Valid{" "}
                    {new Date(sp.periodStart).toLocaleDateString("en-IN")} –{" "}
                    {new Date(sp.periodEnd).toLocaleDateString("en-IN")}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-success">
                    ₹{sp.finalAmountInr.toLocaleString("en-IN")}
                  </div>
                  {sp.discountInr > 0 && (
                    <div className="text-muted">
                      Discount ₹{sp.discountInr.toLocaleString("en-IN")}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
