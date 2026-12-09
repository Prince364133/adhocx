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

const LEAD_STATUS_TABS = [
  { id: "ALL", label: "All Leads" },
  { id: "NEW", label: "New" },
  { id: "CONTACTED", label: "Contacted" },
  { id: "RESOLVED", label: "Converted / Resolved" },
];

export default function LeadsCrmPage() {
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [leads, setLeads] = useState<LeadCaptureItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{ type: "success" | "error"; message: string } | null>(
    null,
  );

  const [selected, setSelected] = useState<LeadCaptureItem | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState("NEW");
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
      setTotal(res.total || 0);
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
    const q = search.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (l) =>
        l.companyName?.toLowerCase().includes(q) ||
        l.contactName?.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.phone?.toLowerCase().includes(q) ||
        l.city?.toLowerCase().includes(q),
    );
  }, [leads, search]);

  const metrics = useMemo(() => {
    return {
      total,
      newCount: leads.filter((l) => l.status === "NEW").length,
      contactedCount: leads.filter((l) => l.status === "CONTACTED").length,
      enterpriseCount: leads.filter((l) => l.type === "ENTERPRISE_DEMO").length,
    };
  }, [leads, total]);

  const openLead = (lead: LeadCaptureItem) => {
    setSelected(lead);
    setNotesDraft(lead.notes || "");
    setStatusDraft(lead.status || "NEW");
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
        message: `Lead ${updated.companyName || updated.email} updated to ${updated.status}.`,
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
            l.status === "RESOLVED"
              ? "RESOLVED"
              : l.status === "CONTACTED"
                ? "UNDER_REVIEW"
                : "OPEN"
          }
          label={l.status}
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
            id: "total",
            label: "Captured Leads",
            value: metrics.total.toLocaleString("en-IN"),
            subtext: "Total inbound pipeline",
            icon: <UserPlus size={16} color="var(--text-brand)" />,
            tone: "primary",
          },
          {
            id: "new",
            label: "Uncontacted (New)",
            value: metrics.newCount.toLocaleString("en-IN"),
            subtext: "Awaiting outbound sales touch",
            icon: <PhoneCall size={16} color="var(--color-warning)" />,
            tone: "warning",
          },
          {
            id: "contacted",
            label: "In Follow-Up",
            value: metrics.contactedCount.toLocaleString("en-IN"),
            subtext: "Contacted / demo scheduled",
            icon: <MessageSquare size={16} color="var(--color-info)" />,
            tone: "info",
          },
          {
            id: "enterprise",
            label: "Enterprise Demos",
            value: metrics.enterpriseCount.toLocaleString("en-IN"),
            subtext: "High-value B2B corporate leads",
            icon: <Building2 size={16} color="var(--color-success)" />,
            tone: "success",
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
              <option value="ALL">All Lead Types</option>
              <option value="ENTERPRISE_DEMO">Enterprise Demo</option>
              <option value="NEWSLETTER">Newsletter</option>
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
              {selected.type === "ENTERPRISE_DEMO" && selected.status !== "RESOLVED" ? (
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
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-primary">Pipeline Status</span>
                <select
                  value={statusDraft}
                  onChange={(e) => setStatusDraft(e.target.value)}
                  className="form-select"
                >
                  <option value="NEW">NEW</option>
                  <option value="CONTACTED">CONTACTED</option>
                  <option value="RESOLVED">RESOLVED</option>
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
