'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  FleetSupportAttachmentLinkDto,
  FleetSupportTicketDetailDto,
  FleetSupportTicketDto,
} from '@adhocx/contracts';
import { LifeBuoy, Paperclip, Plus, Search, Send, X } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { DrawerSkeleton, TablePageSkeleton } from '../../components/common/Skeletons';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  SideDrawer,
  StatusBadge,
} from '../../components/common/StatePrimitives';

const STATUS_TABS = ['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
const TICKET_CATEGORIES = [
  'DRIVER_ISSUE',
  'FLEET_CODE',
  'EARNINGS_PAYOUT',
  'INCENTIVE',
  'GENERAL',
];

export default function FleetSupportPage() {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [tickets, setTickets] = useState<FleetSupportTicketDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create ticket drawer state
  const [showCreateDrawer, setShowCreateDrawer] = useState(false);
  const [category, setCategory] = useState('DRIVER_ISSUE');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [createAttachments, setCreateAttachments] = useState<FleetSupportAttachmentLinkDto[]>([]);
  const [uploadingCreateFile, setUploadingCreateFile] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Detail drawer state
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FleetSupportTicketDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<FleetSupportAttachmentLinkDto[]>([]);
  const [uploadingReplyFile, setUploadingReplyFile] = useState(false);
  const [replying, setReplying] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [showReopenConfirm, setShowReopenConfirm] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.listSupportTickets({
        status: statusFilter,
        category: categoryFilter,
        page,
        limit: 15,
      });
      setTickets(res.items || []);
      setTotal(res.total || 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch support tickets.');
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, page, statusFilter]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const openTicketDrawer = useCallback(async (ticketId: string) => {
    setSelectedTicketId(ticketId);
    setDetailLoading(true);
    setDetailError(null);
    setReplyBody('');
    setReplyAttachments([]);
    setReplyError(null);
    try {
      const d = await fleetApi.getSupportTicketDetail(ticketId);
      setDetail(d);
    } catch (err: unknown) {
      setDetailError(err instanceof Error ? err.message : 'Unable to load ticket thread.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const tid = new URLSearchParams(window.location.search).get('ticketId');
    if (tid) {
      void openTicketDrawer(tid);
    }
  }, [openTicketDrawer]);

  const handleUploadFiles = async (
    files: FileList | null,
    target: 'CREATE' | 'REPLY',
  ) => {
    if (!files || files.length === 0) return;
    const current = target === 'CREATE' ? createAttachments : replyAttachments;
    if (current.length + files.length > 5) {
      const msg = 'Maximum 5 attachments are allowed per message.';
      if (target === 'CREATE') setCreateError(msg);
      else setReplyError(msg);
      return;
    }

    if (target === 'CREATE') {
      setUploadingCreateFile(true);
      setCreateError(null);
    } else {
      setUploadingReplyFile(true);
      setReplyError(null);
    }

    try {
      const uploaded: FleetSupportAttachmentLinkDto[] = [];
      for (const file of Array.from(files)) {
        const res = await fleetApi.uploadSupportAttachment(file);
        uploaded.push(res);
      }
      if (target === 'CREATE') {
        setCreateAttachments((prev) => [...prev, ...uploaded]);
      } else {
        setReplyAttachments((prev) => [...prev, ...uploaded]);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Attachment upload failed.';
      if (target === 'CREATE') setCreateError(msg);
      else setReplyError(msg);
    } finally {
      setUploadingCreateFile(false);
      setUploadingReplyFile(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!subject.trim() || !description.trim()) {
      setCreateError('Subject and description are required.');
      return;
    }
    setCreating(true);
    try {
      await fleetApi.createSupportTicket({
        category,
        subject: subject.trim(),
        description: description.trim(),
        attachments: createAttachments.map((a) => ({
          key: a.key,
          fileName: a.fileName,
          mimeType: a.mimeType,
        })),
      });
      setShowCreateDrawer(false);
      setSubject('');
      setDescription('');
      setCreateAttachments([]);
      await loadTickets();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create support ticket.');
    } finally {
      setCreating(false);
    }
  };

  const submitReply = async (reopen: boolean) => {
    if (!detail) return;
    setReplyError(null);
    if (!replyBody.trim()) {
      setReplyError('Please enter a message before sending.');
      return;
    }
    setReplying(true);
    try {
      await fleetApi.replySupportTicket(detail.id, {
        body: replyBody.trim(),
        reopen,
        attachments: replyAttachments.map((a) => ({
          key: a.key,
          fileName: a.fileName,
          mimeType: a.mimeType,
        })),
      });
      setReplyBody('');
      setReplyAttachments([]);
      setShowReopenConfirm(false);
      await openTicketDrawer(detail.id);
      await loadTickets();
    } catch (err: unknown) {
      setReplyError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setReplying(false);
    }
  };

  const visibleTickets = tickets.filter((t) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      t.ticketNumber.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {/* Filter & Action Toolbar */}
      <div className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', flex: '1 1 320px' }}>
            <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: '300px' }}>
              <Search
                size={14}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ticket # or subject..."
                className="fleet-input"
                style={{ paddingLeft: '2rem' }}
              />
            </div>

            <select
              aria-label="Filter by ticket category"
              value={categoryFilter}
              onChange={(e) => {
                setPage(1);
                setCategoryFilter(e.target.value);
              }}
              className="fleet-select"
              style={{ width: '185px' }}
            >
              <option value="ALL">All Categories</option>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreateDrawer(true);
            }}
            className="fleet-btn fleet-btn-sm fleet-btn-primary"
          >
            <Plus size={14} />
            <span>New Support Ticket</span>
          </button>
        </div>

        <div className="fleet-tabs" style={{ borderBottom: 'none', paddingBottom: 0 }}>
          {STATUS_TABS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setPage(1);
                setStatusFilter(s);
              }}
              className={`fleet-tab ${statusFilter === s ? 'is-active' : ''}`}
            >
              {s.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={loadTickets} />}

      {loading ? (
        <TablePageSkeleton />
      ) : visibleTickets.length === 0 ? (
        <EmptyState
          icon={<LifeBuoy size={18} />}
          title="No Support Tickets Found"
          description="Need help with drivers, Fleet Code, payouts, or incentives? Raise a ticket for AdhocX Support."
          action={
            <button
              type="button"
              onClick={() => setShowCreateDrawer(true)}
              className="fleet-btn fleet-btn-sm fleet-btn-primary"
            >
              Create Support Ticket
            </button>
          }
        />
      ) : (
        <div className="fleet-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="fleet-table-wrap">
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Ticket & Subject</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleTickets.map((t) => {
                  const priority = (t as FleetSupportTicketDto & { priority?: string }).priority;
                  return (
                    <tr key={t.id} onClick={() => void openTicketDrawer(t.id)} style={{ cursor: 'pointer' }}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, color: 'var(--brand-primary)', fontSize: '0.78rem' }}>
                            {t.ticketNumber}
                          </span>
                          {priority && <StatusBadge status={priority} />}
                        </div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginTop: '0.15rem' }}>
                          {t.subject}
                        </div>
                      </td>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '0.16rem 0.5rem',
                            borderRadius: '6px',
                            background: 'var(--bg-surface-muted)',
                            fontSize: '0.73rem',
                            fontWeight: 600,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {t.category.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td>
                        <StatusBadge status={t.status} />
                      </td>
                      <td style={{ fontSize: '0.76rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {new Date(t.updatedAt).toLocaleString()}
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => void openTicketDrawer(t.id)}
                          className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div
            style={{
              padding: '0.6rem 0.9rem',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
            }}
          >
            <span>
              Page {page} of {totalPages} ({total} total)
            </span>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Support Ticket Side Drawer */}
      <SideDrawer
        isOpen={showCreateDrawer}
        title="Create Support Ticket"
        subtitle="Submit an operational or billing request to AdhocX Support"
        width="460px"
        onClose={() => setShowCreateDrawer(false)}
      >
        <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {createError && <ErrorState message={createError} />}

          <div>
            <label className="fleet-label" htmlFor="sup-category">Category *</label>
            <select
              id="sup-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="fleet-select"
            >
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="fleet-label" htmlFor="sup-subject">Subject *</label>
            <input
              id="sup-subject"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of the issue..."
              className="fleet-input"
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="sup-desc">Description *</label>
            <textarea
              id="sup-desc"
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide driver IDs, payout references, or relevant context..."
              className="fleet-textarea"
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="sup-files">Attachments (max 5)</label>
            <input
              id="sup-files"
              type="file"
              multiple
              disabled={uploadingCreateFile}
              onChange={(e) => void handleUploadFiles(e.target.files, 'CREATE')}
              style={{ fontSize: '0.78rem' }}
            />
            {createAttachments.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.45rem' }}>
                {createAttachments.map((a) => (
                  <span
                    key={a.key}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      padding: '0.2rem 0.5rem',
                      borderRadius: '6px',
                      background: 'var(--bg-surface-muted)',
                      fontSize: '0.74rem',
                    }}
                  >
                    <Paperclip size={11} />
                    <span>{a.fileName}</span>
                    <button
                      type="button"
                      onClick={() => setCreateAttachments((prev) => prev.filter((x) => x.key !== a.key))}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.35rem' }}>
            <button type="button" onClick={() => setShowCreateDrawer(false)} className="fleet-btn fleet-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={creating || uploadingCreateFile} className="fleet-btn fleet-btn-primary">
              {creating ? 'Submitting...' : 'Submit Ticket'}
            </button>
          </div>
        </form>
      </SideDrawer>

      {/* Ticket Detail & Conversation Side Drawer */}
      <SideDrawer
        isOpen={Boolean(selectedTicketId)}
        title={detail ? `${detail.ticketNumber} · ${detail.subject}` : 'Ticket Details'}
        subtitle={detail ? `${detail.category.replace(/_/g, ' ')} · Created ${new Date(detail.createdAt).toLocaleString()}` : undefined}
        width="540px"
        onClose={() => {
          setSelectedTicketId(null);
          setDetail(null);
        }}
      >
        {detailLoading ? (
          <DrawerSkeleton />
        ) : detailError ? (
          <ErrorState message={detailError} onRetry={() => selectedTicketId && void openTicketDrawer(selectedTicketId)} />
        ) : detail ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <StatusBadge status={detail.status} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {(detail.messages || []).map((msg) => {
                const isFleet = msg.senderRole === 'FLEET_OWNER' || msg.senderRole === 'FLEET_MANAGER';
                return (
                  <div
                    key={msg.id}
                    style={{
                      padding: '0.65rem 0.8rem',
                      borderRadius: '9px',
                      background: isFleet ? 'var(--brand-primary-subtle)' : 'var(--bg-surface-muted)',
                      border: `1px solid ${isFleet ? 'rgba(87, 40, 178, 0.2)' : 'var(--border-subtle)'}`,
                      alignSelf: isFleet ? 'flex-end' : 'flex-start',
                      width: '92%',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                      <strong style={{ color: 'var(--text-primary)' }}>{msg.senderName || msg.senderRole}</strong>
                      <span>{new Date(msg.createdAt).toLocaleString()}</span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                      {msg.body}
                    </div>
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.4rem' }}>
                        {msg.attachments.map((att) => (
                          <a
                            key={att.key}
                            href={att.downloadUrl || '#'}
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: '0.73rem', color: 'var(--brand-primary)', fontWeight: 600 }}
                          >
                            {att.fileName}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {replyError && <ErrorState message={replyError} />}
              <label className="fleet-label" htmlFor="sup-reply">Reply</label>
              <textarea
                id="sup-reply"
                rows={3}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a reply to AdhocX Support..."
                className="fleet-textarea"
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <input
                  type="file"
                  multiple
                  disabled={uploadingReplyFile}
                  onChange={(e) => void handleUploadFiles(e.target.files, 'REPLY')}
                  style={{ fontSize: '0.74rem' }}
                />
                <div style={{ display: 'flex', gap: '0.45rem' }}>
                  {(detail.status === 'RESOLVED' || detail.status === 'CLOSED') && (
                    <button
                      type="button"
                      disabled={replying || !replyBody.trim()}
                      onClick={() => setShowReopenConfirm(true)}
                      className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    >
                      Reply & Reopen
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={replying || uploadingReplyFile || !replyBody.trim()}
                    onClick={() => void submitReply(false)}
                    className="fleet-btn fleet-btn-sm fleet-btn-primary"
                  >
                    <Send size={13} />
                    <span>{replying ? 'Sending...' : 'Send Reply'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </SideDrawer>

      <ConfirmDialog
        isOpen={showReopenConfirm}
        title="Reopen Support Ticket?"
        description="Sending this reply will reopen the ticket for AdhocX Support review."
        confirmLabel="Reply & Reopen"
        isLoading={replying}
        onConfirm={() => void submitReply(true)}
        onClose={() => setShowReopenConfirm(false)}
      />
    </div>
  );
}
