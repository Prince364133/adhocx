"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  Mail,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import {
  Button,
  ConfirmDialog,
  DataTable,
  Drawer,
  FeedbackBanner,
  FilterBar,
  KpiStrip,
  PageHeader,
  StatusBadge,
  Textarea,
  type Column,
} from "../../components/common";
import { adminApi } from "../../lib/api/client";
import type { LeadCaptureItem } from "../../lib/api/types";

const LEAD_STAGES = [
  { id: "ENQUIRY", label: "Company Enquiry" },
  { id: "CAPTURED", label: "Lead Captured" },
  { id: "FOLLOW_UP", label: "Follow-up" },
  { id: "DEMO", label: "Demo" },
  { id: "CONVERTED", label: "Conversion" },
] as const;

const LEAD_STATUS_TABS = [
  { id: "ALL", label: "All Leads" },
  ...LEAD_STAGES.map((s) => ({ id: s.id, label: s.label })),
];

/** Non-business lead types that must never appear in the CRM pipeline. */
const NON_BUSINESS_LEAD_TYPES = new Set(["NEWSLETTER", "SUPPORT_TICKET"]);

/** Map legacy statuses onto the canonical pipeline stages. */
function canonicalLeadStage(status?: string): string {
  switch ((status || "").toUpperCase()) {
    case "NEW":
      return "ENQUIRY";
    case "CONTACTED":
      return "FOLLOW_UP";
    case "RESOLVED":
      return "CONVERTED";
    default:
      return (status || "ENQUIRY").toUpperCase();
  }
}

function leadStageLabel(status?: string): string {
  const stage = canonicalLeadStage(status);
  return LEAD_STAGES.find((s) => s.id === stage)?.label || stage;
}

export default function LeadsCrmPage() {
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [leads, setLeads] = useState<LeadCaptureItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{ type: "success" | "error"; message: string } | null>(
    null,
  );

  const [selected, setSelected] = useState<LeadCaptureItem | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState("ENQUIRY");
  const [saving, setSaving] = useState(false);
  const [confirmConvert, setConfirmConvert] = useState(false);
  const [converting, setConverting] = useState(false);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.listLeads({
        type: typeFilter !== "ALL" ? typeFilter : undefined,
        status: statusFilter !== "ALL" ? statusFilter : undefined,
        limit: 100,
      });
      setLeads(res.items || []);
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to load CRM leads.",
      });
    } finally {
      setLoading(false);
    }
  }, [typeFilter, statusFilter]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  const filteredLeads = useMemo(() => {
    const businessLeads = leads.filter(
      (l) => !NON_BUSINESS_LEAD_TYPES.has((l.type || "").toUpperCase()),
    );
    const q = search.trim().toLowerCase();
    const scoped = q
      ? businessLeads.filter(
          (l) =>
            l.companyName?.toLowerCase().includes(q) ||
            l.contactName?.toLowerCase().includes(q) ||
            l.email.toLowerCase().includes(q) ||
            l.phone?.toLowerCase().includes(q) ||
            l.city?.toLowerCase().includes(q),
        )
      : businessLeads;
    // Status filter already applied server-side via canonical stage aliases;
    // additionally guard against legacy statuses on the client.
    if (statusFilter === "ALL") return scoped;
    return scoped.filter(
      (l) => canonicalLeadStage(l.status) === statusFilter,
    );
  }, [leads, search, statusFilter]);

  const metrics = useMemo(() => {
    const stageCount = (stage: string) =>
      leads.filter(
        (l) =>
          !NON_BUSINESS_LEAD_TYPES.has((l.type || "").toUpperCase()) &&
          canonicalLeadStage(l.status) === stage,
      ).length;
    return {
      total: filteredLeads.length,
      enquiryCount: stageCount("ENQUIRY"),
      followUpCount: stageCount("FOLLOW_UP") + stageCount("DEMO"),
      convertedCount: stageCount("CONVERTED"),
      enterpriseCount: leads.filter((l) => l.type === "ENTERPRISE_DEMO").length,
    };
  }, [leads, filteredLeads.length]);

  const openLead = (lead: LeadCaptureItem) => {
    setSelected(lead);
    setNotesDraft(lead.notes || "");
    setStatusDraft(canonicalLeadStage(lead.status));
  };

  const handleSaveLead = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await adminApi.updateLead(selected.id, {
        status: statusDraft,
        notes: notesDraft,
      });
      setSelected(updated);
      setAlert({
        type: "success",
        message: `Lead ${updated.companyName || updated.email} moved to ${leadStageLabel(updated.status)}.`,
      });
      await loadLeads();
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to update lead.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConvertToCorporate = async () => {
    if (!selected) return;
    setConverting(true);
    try {
      const res = await adminApi.convertLeadToCorporate(selected.id);
      setConfirmConvert(false);
      setSelected(res.lead);
      setStatusDraft(res.lead.status);
      setNotesDraft(res.lead.notes || "");
      setAlert({
        type: "success",
        message: `Created Corporate Tenant ${res.corporateTenant?.name} (${res.corporateTenant?.code}).`,
      });
      await loadLeads();
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to convert lead to corporate tenant.",
      });
    } finally {
      setConverting(false);
    }
  };

  const columns: Column<LeadCaptureItem>[] = [
    {
      key: "companyName",
      header: "ORGANIZATION / CONTACT",
      sortable: true,
      sortValue: (l) => l.companyName || l.email,
      render: (l) => (
        <div>
          <div className="font-semibold text-primary text-xs">
            {l.companyName || l.contactName || l.email}
          </div>
          <div className="text-xs text-muted">
            {l.contactName ? `${l.contactName} · ` : ""}
            {l.email}
          </div>
        </div>
      ),
    },
    {
      key: "type",
      header: "CHANNEL",
      sortable: true,
      sortValue: (l) => l.type,
      render: (l) => (
        <StatusBadge
          status={l.type === "ENTERPRISE_DEMO" ? "POSTED" : "INFO"}
          label={l.type === "ENTERPRISE_DEMO" ? "Enterprise Demo" : "Newsletter"}
          size="sm"
        />
      ),
    },
    {
      key: "city",
      header: "CITY / VOLUME ESTIMATE",
      render: (l) => (
        <div className="text-xs text-secondary">
          <div>{l.city || "—"}</div>
          <div className="text-muted">
            {l.monthlyTripsEstimate ? `${l.monthlyTripsEstimate} trips/mo` : "—"}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "PIPELINE STATUS",
      sortable: true,
      sortValue: (l) => l.status,
      render: (l) => (
        <StatusBadge
          status={
            canonicalLeadStage(l.status) === "CONVERTED"
              ? "RESOLVED"
              : canonicalLeadStage(l.status) === "FOLLOW_UP" ||
                  canonicalLeadStage(l.status) === "DEMO"
                ? "UNDER_REVIEW"
                : "OPEN"
          }
          label={leadStageLabel(l.status)}
          size="sm"
        />
      ),
    },
    {
      key: "createdAt",
      header: "CAPTURED",
      align: "right",
      sortable: true,
      sortValue: (l) => l.createdAt,
      render: (l) => (
        <span className="text-xs text-muted">
          {new Date(l.createdAt).toLocaleDateString("en-IN")}
        </span>
      ),
    },
  ];

  return (
    <main className="admin-page">
      <PageHeader
        title="CRM Leads & Enterprise Pipeline"
        subtitle="Manage enterprise mobility inquiries, follow-up notes, and direct conversion into active corporate tenants."
        liveStatus="Inbound Lead Queue"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadLeads()}
            leftIcon={<RefreshCw size={14} />}
          >
            Refresh
          </Button>
        }
      />

      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      <KpiStrip
        columns={4}
        items={[
          {
            id: "enquiry",
            label: "Company Enquiries",
            value: metrics.enquiryCount.toLocaleString("en-IN"),
            subtext: "New inbound business enquiries",
            icon: <UserPlus size={16} color="var(--text-brand)" />,
            tone: "primary",
          },
          {
            id: "followup",
            label: "In Follow-Up / Demo",
            value: metrics.followUpCount.toLocaleString("en-IN"),
            subtext: "Active pipeline conversations",
            icon: <MessageSquare size={16} color="var(--color-info)" />,
            tone: "info",
          },
          {
            id: "converted",
            label: "Converted",
            value: metrics.convertedCount.toLocaleString("en-IN"),
            subtext: "Closed into corporate tenants",
            icon: <CheckCircle2 size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "enterprise",
            label: "Enterprise Demos",
            value: metrics.enterpriseCount.toLocaleString("en-IN"),
            subtext: "High-value B2B corporate leads",
            icon: <Building2 size={16} color="var(--color-warning)" />,
            tone: "warning",
          },
        ]}
      />

      <FilterBar
        tabs={LEAD_STATUS_TABS}
        activeTab={statusFilter}
        onTabChange={setStatusFilter}
        searchQuery={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search company, contact name, email, phone, or city..."
        rightSlot={
          <div className="flex items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="form-select text-xs"
              style={{ width: "auto", minWidth: "155px" }}
              aria-label="Filter leads by channel"
            >
              <option value="ALL">All Business Leads</option>
              <option value="ENTERPRISE_DEMO">Enterprise Demo</option>
            </select>
            {(statusFilter !== "ALL" || typeFilter !== "ALL" || search) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatusFilter("ALL");
                  setTypeFilter("ALL");
                  setSearch("");
                }}
              >
                Reset
              </Button>
            )}
          </div>
        }
      />

      <DataTable
        columns={columns}
        data={filteredLeads}
        keyExtractor={(l) => l.id}
        loading={loading}
        onRowClick={openLead}
        emptyTitle="No leads found"
        emptySubtitle="Inbound enterprise demo requests and newsletter signups appear here."
      />

      <Drawer
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.companyName || selected?.email || "Lead Details"}
        subtitle={
          selected
            ? `${selected.type} · Captured ${new Date(selected.createdAt).toLocaleString("en-IN")}`
            : ""
        }
        footer={
          selected && (
            <div className="flex justify-between gap-2 w-full flex-wrap">
              {selected.type === "ENTERPRISE_DEMO" && canonicalLeadStage(selected.status) !== "CONVERTED" ? (
                <Button
                  variant="success"
                  size="sm"
                  onClick={() => setConfirmConvert(true)}
                  leftIcon={<Building2 size={14} />}
                >
                  Convert to Corporate Tenant
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelected(null)}
                >
                  Close
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={saving}
                  onClick={() => void handleSaveLead()}
                  leftIcon={<CheckCircle2 size={14} />}
                >
                  Save Lead Update
                </Button>
              </div>
            </div>
          )
        }
      >
        {selected && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="p-4 rounded-md bg-card-elevated border border-subtle flex flex-col gap-2">
              <div className="flex justify-between">
                <span className="text-muted">Contact Name:</span>
                <strong className="text-primary">{selected.contactName || "—"}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted flex items-center gap-1">
                  <Mail size={12} /> Email:
                </span>
                <span className="text-primary">{selected.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted flex items-center gap-1">
                  <PhoneCall size={12} /> Phone:
                </span>
                <span className="text-primary">{selected.phone || "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">City:</span>
                <span className="text-primary">{selected.city || "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Est. Monthly Trips:</span>
                <span className="text-brand font-semibold">
                  {selected.monthlyTripsEstimate || "—"}
                </span>
              </div>
              {selected.fleetRequirements && (
                <div className="pt-2 border-t border-subtle text-secondary">
                  <strong>Fleet Requirements:</strong> {selected.fleetRequirements}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3">
              <div>
                <span className="font-semibold text-primary">Pipeline Stage</span>
                <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                  {LEAD_STAGES.map((s, idx) => {
                    const currentIdx = LEAD_STAGES.findIndex(
                      (x) => x.id === canonicalLeadStage(selected.status),
                    );
                    const isCurrent = s.id === canonicalLeadStage(selected.status);
                    const isPast = idx < currentIdx;
                    return (
                      <React.Fragment key={s.id}>
                        {idx > 0 && (
                          <span
                            className="text-muted"
                            style={{ fontSize: "0.65rem" }}
                          >
                            →
                          </span>
                        )}
                        <span
                          className="text-micro font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            background: isCurrent
                              ? "var(--brand-primary)"
                              : isPast
                                ? "var(--brand-primary-subtle)"
                                : "var(--bg-card)",
                            color: isCurrent
                              ? "#ffffff"
                              : isPast
                                ? "var(--text-brand)"
                                : "var(--text-muted)",
                            border: "1px solid var(--border-subtle)",
                          }}
                        >
                          {s.label}
                        </span>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-primary">Move to Stage</span>
                <select
                  value={statusDraft}
                  onChange={(e) => setStatusDraft(e.target.value)}
                  className="form-select"
                >
                  {LEAD_STAGES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>

              <Textarea
                label="Sales Follow-Up Notes"
                rows={4}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Log call outcome, pilot route details, or pricing discussion..."
              />
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        isOpen={confirmConvert && !!selected}
        onClose={() => !converting && setConfirmConvert(false)}
        onConfirm={() => void handleConvertToCorporate()}
        variant="success"
        isLoading={converting}
        title="Convert Lead into Corporate Tenant?"
        subtitle={selected?.companyName || selected?.email}
        description={
          <span>
            This creates a new active <strong>CorporateTenant</strong> using{" "}
            <strong>{selected?.companyName || selected?.email}</strong> and marks this lead
            as <strong>RESOLVED</strong>.
          </span>
        }
        confirmLabel="Create Corporate Tenant"
      />
    </main>
  );
}
