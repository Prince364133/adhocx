"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Headphones,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Upload,
  UserCheck,
} from "lucide-react";
import { adminApi, resolveDocumentUrl } from "../../lib/api/client";
import type {
  AdminFleetSupportMetrics,
  AdminFleetSupportStatusType,
  AdminFleetSupportTicket,
} from "../../lib/api/types";
import {
  Button,
  DataTable,
  Drawer,
  FeedbackBanner,
  KpiStrip,
  StatusBadge,
  Textarea,
} from "../common";

const FLEET_SUPPORT_TABS = [
  { id: "ALL", label: "All Tickets" },
  { id: "OPEN", label: "Open" },
  { id: "IN_PROGRESS", label: "In Progress" },
  { id: "RESOLVED", label: "Resolved" },
  { id: "CLOSED", label: "Closed" },
];

export const FleetSupportDesk: React.FC = () => {
  const [activeTab, setActiveTab] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [fleetIdFilter, setFleetIdFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [tickets, setTickets] = useState<AdminFleetSupportTicket[]>([]);
  const [metrics, setMetrics] = useState<AdminFleetSupportMetrics>({
    total: 0,
    open: 0,
    inProgress: 0,
    resolved: 0,
  });
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [selected, setSelected] = useState<AdminFleetSupportTicket | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const attachmentFileRef = useRef<HTMLInputElement | null>(null);

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAttachmentUploading(true);
    setAlert(null);
    try {
      const res = await adminApi.uploadAdminMedia(file, "fleet_support_attachment");
      setAttachmentUrl(resolveDocumentUrl(res.signedUrl || res.url));
      setAlert({
        type: "success",
        message: `Uploaded attachment "${res.fileName}".`,
      });
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to upload attachment.",
      });
    } finally {
      setAttachmentUploading(false);
    }
  };

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.listFleetSupportTickets({
        status: activeTab !== "ALL" ? activeTab : undefined,
        category: categoryFilter !== "ALL" ? categoryFilter : undefined,
        fleetId: fleetIdFilter.trim() || undefined,
        page,
        limit: 20,
      });
      setTickets(res.items || []);
      setTotalPages(Math.max(1, res.totalPages || 1));
      if (res.metrics) setMetrics(res.metrics);
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to load Fleet support tickets.",
      });
    } finally {
      setLoading(false);
    }
  }, [activeTab, categoryFilter, fleetIdFilter, page]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const filtered = useMemo(() => {
    if (!searchQuery.trim()) return tickets;
    const q = searchQuery.toLowerCase().trim();
    return tickets.filter(
      (t) =>
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.fleet?.name?.toLowerCase().includes(q) ||
        t.fleet?.code?.toLowerCase().includes(q),
    );
  }, [tickets, searchQuery]);

  const handleAssignTicket = async (ticketId: string) => {
    try {
      const res = await adminApi.assignSupportTicket(ticketId, { desk: "fleet" });
      setAlert({
        type: "success",
        message: `Fleet ticket assigned to ${res.assignedToName}.`,
      });
      await loadTickets();
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to assign Fleet support ticket.",
      });
    }
  };

  const openTicket = async (t: AdminFleetSupportTicket) => {
    setSelected(t);
    setReplyText("");
    setAttachmentUrl("");
    setDetailLoading(true);
    try {
      const detail = await adminApi.getFleetSupportTicketDetail(t.id);
      setSelected(detail);
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to load ticket conversation.",
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    setActionLoading(true);
    try {
      const attachments = attachmentUrl.trim() ? [attachmentUrl.trim()] : undefined;
      const updated = await adminApi.replyFleetSupportTicket(
        selected.id,
        replyText.trim(),
        attachments,
      );
      setSelected(updated);
      setReplyText("");
      setAttachmentUrl("");
      setAlert({
        type: "success",
        message: `Reply sent to ${selected.fleet?.name || "Fleet"} and notification emitted.`,
      });
      await loadTickets();
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to send support reply.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleStatusChange = async (nextStatus: AdminFleetSupportStatusType) => {
    if (!selected) return;
    setActionLoading(true);
    try {
      const updated = await adminApi.updateFleetSupportTicketStatus(
        selected.id,
        nextStatus,
        replyText.trim() || undefined,
      );
      setSelected(updated);
      setReplyText("");
      setAlert({
        type: "success",
        message: `Ticket ${updated.ticketNumber} updated to ${nextStatus}.`,
      });
      await loadTickets();
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to update ticket status.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <>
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
            label: "Total Fleet Tickets",
            value: metrics.total,
            subtext: "Submitted by Fleet Portal",
            icon: <Headphones size={16} color="var(--text-brand)" />,
            tone: "indigo",
          },
          {
            id: "open",
            label: "Open",
            value: metrics.open,
            subtext: "Awaiting support response",
            icon: <Clock size={16} color="var(--color-danger)" />,
            tone: "danger",
          },
          {
            id: "in_progress",
            label: "In Progress",
            value: metrics.inProgress,
            subtext: "Active conversations",
            icon: <Search size={16} color="var(--color-warning)" />,
            tone: "warning",
          },
          {
            id: "resolved",
            label: "Resolved / Closed",
            value: metrics.resolved,
            subtext: "Completed Fleet cases",
            icon: <CheckCircle2 size={16} color="var(--color-success)" />,
            tone: "success",
          },
        ]}
      />

      {/* Aligned Single-Row Filter Bar (Doc 2 §3: Search Ticket | All Categories | Filter by Status) */}
      <div className="bg-card border rounded-xl p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative" style={{ flex: "1 1 220px", minWidth: "200px" }}>
          <Search
            size={14}
            style={{
              position: "absolute",
              left: "0.7rem",
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
              pointerEvents: "none",
            }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ticket #, fleet name, code, subject..."
            aria-label="Search Fleet Support Tickets"
            className="form-input text-xs"
            style={{ paddingLeft: "2rem", height: "34px" }}
          />
        </div>

        <select
          value={categoryFilter}
          aria-label="Filter Fleet Tickets by Category"
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="form-select text-xs"
          style={{ width: "auto", minWidth: "165px", height: "34px" }}
        >
          <option value="ALL">All Categories</option>
          <option value="PAYOUT">Payout</option>
          <option value="SHORTFALL">Shortfall</option>
          <option value="DRIVER_ISSUE">Driver Issue</option>
          <option value="PORTAL_ACCESS">Portal Access</option>
          <option value="INCENTIVE">Incentive</option>
          <option value="GENERAL">General</option>
        </select>

        <select
          value={activeTab}
          aria-label="Filter Fleet Tickets by Status"
          onChange={(e) => {
            setActiveTab(e.target.value);
            setPage(1);
          }}
          className="form-select text-xs"
          style={{ width: "auto", minWidth: "155px", height: "34px" }}
        >
          {FLEET_SUPPORT_TABS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={fleetIdFilter}
          onChange={(e) => {
            setFleetIdFilter(e.target.value);
            setPage(1);
          }}
          placeholder="Fleet UUID (optional)..."
          aria-label="Filter by Fleet ID"
          className="form-input text-xs"
          style={{ width: "175px", height: "34px" }}
        />

        {(searchQuery || categoryFilter !== "ALL" || activeTab !== "ALL" || fleetIdFilter) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchQuery("");
              setCategoryFilter("ALL");
              setActiveTab("ALL");
              setFleetIdFilter("");
              setPage(1);
            }}
            leftIcon={<RotateCcw size={13} />}
          >
            Reset
          </Button>
        )}
      </div>

      <DataTable
        columns={[
          {
            key: "ticketNumber",
            label: "TICKET #",
            render: (t: AdminFleetSupportTicket) => (
              <div>
                <div className="text-mono font-bold text-brand text-base">
                  {t.ticketNumber}
                </div>
                <div className="text-sm text-muted mt-compact">
                  {new Date(t.updatedAt).toLocaleDateString("en-IN")}
                </div>
              </div>
            ),
          },
          {
            key: "fleet",
            label: "FLEET PARTNER",
            render: (t: AdminFleetSupportTicket) => (
              <div>
                <div className="font-semibold text-primary text-body-sm">
                  {t.fleet?.name || "Fleet"} ({t.fleet?.code || "—"})
                </div>
                <div className="text-sm text-muted mt-micro">
                  {t.createdBy?.fullName || t.fleet?.ownerName} ·{" "}
                  {t.createdBy?.phone || t.fleet?.phone}
                </div>
              </div>
            ),
          },
          {
            key: "category",
            label: "CATEGORY",
            render: (t: AdminFleetSupportTicket) => (
              <span className="rounded-sm bg-card-elevated border border-subtle text-sm font-semibold text-secondary" style={{ padding: "0.2rem 0.5rem" }}>
                {t.category}
              </span>
            ),
          },
          {
            key: "subject",
            label: "SUBJECT",
            render: (t: AdminFleetSupportTicket) => (
              <div style={{ maxWidth: "320px" }}>
                <div className="font-medium text-primary text-base whitespace-nowrap overflow-hidden text-ellipsis">
                  {t.subject}
                </div>
                <div className="text-sm text-muted whitespace-nowrap overflow-hidden text-ellipsis">
                  {t.description}
                </div>
              </div>
            ),
          },
          {
            key: "assignedToName",
            label: "ASSIGNED HANDLER",
            render: (t: AdminFleetSupportTicket) => (
              <div className="text-xs">
                <div className="font-semibold text-primary">
                  {t.assignedToName || "Unassigned"}
                </div>
                {t.lastUpdatedByName && (
                  <div className="text-muted mt-0.5">
                    By {t.lastUpdatedByName}
                  </div>
                )}
              </div>
            ),
          },
          {
            key: "status",
            label: "STATUS",
            render: (t: AdminFleetSupportTicket) => <StatusBadge status={t.status} />,
          },
          {
            key: "actions",
            label: "ACTION",
            align: "right",
            render: (t: AdminFleetSupportTicket) => (
              <div className="flex items-center justify-end gap-2">
                {!t.assignedToName && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleAssignTicket(t.id);
                    }}
                    title="Claim and assign Fleet ticket to you"
                    leftIcon={<UserCheck size={13} />}
                  >
                    Claim
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    void openTicket(t);
                  }}
                >
                  Open Thread
                </Button>
              </div>
            ),
          },
        ]}
        data={filtered}
        keyExtractor={(t) => t.id}
        loading={loading}
        onRowClick={(t) => void openTicket(t)}
        emptyTitle="No Fleet Portal tickets"
        emptySubtitle={`No fleet support tickets matching "${activeTab}".`}
      />

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 mt-4">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Previous
          </Button>
          <span className="text-xs text-muted">
            Page {page} of {totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}

      <Drawer
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.ticketNumber}: ${selected.subject}` : "Fleet Ticket"}
        subtitle={
          selected
            ? `${selected.fleet?.name || "Fleet"} (${selected.fleet?.code || "—"}) · ${selected.category}`
            : ""
        }
        width="640px"
        footer={
          selected && (
            <div className="flex gap-2 flex-wrap justify-end w-full">
              {selected.status !== "IN_PROGRESS" && selected.status !== "CLOSED" && (
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={actionLoading}
                  onClick={() => handleStatusChange("IN_PROGRESS")}
                >
                  Mark In Progress
                </Button>
              )}
              {selected.status !== "RESOLVED" && selected.status !== "CLOSED" && (
                <Button
                  variant="success"
                  size="sm"
                  isLoading={actionLoading}
                  onClick={() => handleStatusChange("RESOLVED")}
                >
                  Mark Resolved
                </Button>
              )}
              {selected.status !== "CLOSED" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  isLoading={actionLoading}
                  onClick={() => handleStatusChange("CLOSED")}
                >
                  Close Ticket
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={actionLoading}
                  onClick={() => handleStatusChange("OPEN")}
                >
                  Reopen Ticket
                </Button>
              )}
            </div>
          )
        }
      >
        {selected && (
          <div className="flex flex-col gap-4">
            <div className="p-4 rounded-md bg-card-elevated border border-subtle flex justify-between items-center">
              <div>
                <div className="text-sm text-muted">Status</div>
                <div className="mt-1">
                  <StatusBadge status={selected.status} />
                </div>
              </div>
              <div className="text-right text-sm text-secondary">
                <div>{selected.createdBy?.fullName || selected.fleet?.ownerName}</div>
                <div className="text-mono text-muted">
                  {selected.createdBy?.phone || selected.fleet?.phone}
                </div>
              </div>
            </div>

            {detailLoading ? (
              <div className="text-muted text-base p-4">Loading conversation thread...</div>
            ) : (
              <div className="flex flex-col gap-3">
                {(selected.messages || []).map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-md border border-subtle"
                    style={{
                      backgroundColor:
                        m.senderRole === "ADMIN" || m.senderRole === "OPS"
                          ? "rgba(99, 102, 241, 0.08)"
                          : "var(--bg-surface)",
                    }}
                  >
                    <div className="flex justify-between text-xs text-muted mb-1">
                      <span className="font-semibold text-primary">
                        {m.senderName || m.senderRole} ({m.senderRole})
                      </span>
                      <span>{new Date(m.createdAt).toLocaleString("en-IN")}</span>
                    </div>
                    <div className="text-base text-primary whitespace-pre-wrap">{m.body}</div>
                    {m.attachments && m.attachments.length > 0 && (
                      <div className="flex gap-2 flex-wrap mt-2">
                        {m.attachments.map((att) => (
                          <a
                            key={att.key}
                            href={att.downloadUrl || "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-brand underline"
                          >
                            <Paperclip size={11} /> {att.fileName}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {selected.status !== "CLOSED" ? (
              <form onSubmit={handleSendReply} className="flex flex-col gap-2 pt-2 border-t border-subtle">
                <Textarea
                  label="Reply to Fleet Owner"
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write your support response (automatically notifies Fleet Portal)..."
                />
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="url"
                    value={attachmentUrl}
                    onChange={(e) => setAttachmentUrl(e.target.value)}
                    placeholder="Optional attachment URL (https://...) or upload a file"
                    className="form-input flex-1"
                  />
                  <input
                    ref={attachmentFileRef}
                    type="file"
                    accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                    className="hidden"
                    onChange={handleUploadAttachment}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={attachmentUploading}
                    disabled={attachmentUploading || actionLoading}
                    leftIcon={<Upload size={13} />}
                    onClick={() => attachmentFileRef.current?.click()}
                  >
                    Upload File
                  </Button>
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={actionLoading}
                    disabled={!replyText.trim()}
                    leftIcon={<Send size={13} />}
                  >
                    Send Reply
                  </Button>
                </div>
              </form>
            ) : (
              <div className="p-3 rounded-md bg-surface border border-subtle text-sm text-muted">
                This ticket is closed. Click &quot;Reopen Ticket&quot; below to post additional replies.
              </div>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
};
