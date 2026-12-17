'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Activity,
  CalendarDays,
  CarFront,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock3,
  Eye,
  FileImage,
  Flag,
  Headphones,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Ticket,
  UserCheck,
  UserRound,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ContentLoadingSkeleton, LazyMount, PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import type { DonutSegment } from '../../components/charts/DonutChart';
import { LazyDonutChart } from '../../components/charts/LazyCharts';
import LazyScrollSentinel from '../../components/common/LazyScrollSentinel';
import { MetricCard } from '../../components/common/MetricCard';
import TableSkeletonRows from '../../components/common/TableSkeletonRows';
import { opsApi } from '../../lib/api/opsClient';
import type {
  CorporateTenantOption,
  EmployeeSupportTicket,
  EmployeeTicketActivity,
  EmployeeTicketMessage,
} from '../../lib/api/opsTypes';
import { decodeToken, getStoredOpsToken, getStoredOpsUser } from '../../lib/auth/session';
import { useInfiniteScroll } from '../../lib/hooks/useInfiniteScroll';
import styles from './EmployeeSupport.module.css';

type ComplaintStatusGroup = 'Open' | 'In Progress' | 'Resolved';
type DatePreset = '7' | '30' | '3m' | 'all' | 'custom';

interface NormalizedComplaint {
  id: string;
  ticketNumber: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  employeeName: string;
  employeeCode: string;
  employeePhone: string;
  employeeEmail: string;
  categoryRaw: string;
  categoryLabel: string;
  subject: string;
  description: string;
  priority: string;
  routeId: string | null;
  raisedAt: Date;
  statusRaw: string;
  statusGroup: ComplaintStatusGroup;
  resolutionNotes: string | null;
  resolvedAt: Date | null;
  attachments: NonNullable<EmployeeSupportTicket['attachments']>;
  unreadForAdmin?: boolean;
  raw: EmployeeSupportTicket;
}

const STATUSES: ComplaintStatusGroup[] = ['Open', 'In Progress', 'Resolved'];
const LAZY_BATCH_SIZE = 20;
const SERVER_BATCH_SIZE = 200;
const DONUT_COLORS = ['#5728B2', '#8B5CF6', '#0EA5E9', '#F59E0B', '#16A34A', '#EC4899', '#64748B'];

function formatCategoryLabel(raw?: string | null): string {
  if (!raw) return 'General';
  return raw
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function mapStatusGroup(status?: string | null): ComplaintStatusGroup {
  const normalized = (status || '').toUpperCase();
  if (normalized === 'RESOLVED' || normalized === 'CLOSED') return 'Resolved';
  if (
    normalized === 'IN_PROGRESS' ||
    normalized === 'ASSIGNED' ||
    normalized === 'WAITING_FOR_CORPORATE'
  ) {
    return 'In Progress';
  }
  return 'Open';
}

function normalizeTicket(ticket: EmployeeSupportTicket): NormalizedComplaint {
  const raisedAt = new Date(ticket.createdAt);
  const resolvedAt = ticket.resolvedAt ? new Date(ticket.resolvedAt) : null;
  return {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber || ticket.id.slice(0, 8).toUpperCase(),
    tenantId: ticket.tenantId,
    tenantName: ticket.tenant?.name || 'Corporate Client',
    tenantCode: ticket.tenant?.code || '',
    employeeName: ticket.employee?.fullName || 'Employee',
    employeeCode: ticket.employee?.employeeCode || ticket.employeeId?.slice(0, 8) || '—',
    employeePhone: ticket.employee?.phoneNumber ?? ticket.employee?.phone ?? '',
    employeeEmail: ticket.employee?.email || '',
    categoryRaw: ticket.category || 'OTHER',
    categoryLabel: formatCategoryLabel(ticket.category),
    subject: ticket.subject || 'Untitled complaint',
    description: ticket.description || '',
    priority: ticket.priority || 'MEDIUM',
    routeId: ticket.routeId || null,
    raisedAt: Number.isNaN(raisedAt.getTime()) ? new Date() : raisedAt,
    statusRaw: (ticket.status || 'OPEN').toUpperCase(),
    statusGroup: mapStatusGroup(ticket.status),
    resolutionNotes: ticket.resolutionNotes || null,
    resolvedAt: resolvedAt && !Number.isNaN(resolvedAt.getTime()) ? resolvedAt : null,
    attachments: ticket.attachments || [],
    unreadForAdmin: ticket.unreadForAdmin === true,
    raw: ticket,
  };
}

function formatDate(value: Date, options?: Intl.DateTimeFormatOptions): string {
  if (Number.isNaN(value.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', options ?? {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(value);
}

function getMonthStart(monthOffset: number): Date {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth() - monthOffset, 1);
}

function monthLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(date);
}

function buildTrend(complaints: NormalizedComplaint[], months: number) {
  return Array.from({ length: months }, (_, index) => {
    const offset = months - index - 1;
    const start = getMonthStart(offset);
    const end = getMonthStart(offset - 1);
    return {
      label: monthLabel(start),
      value: complaints.filter((complaint) => complaint.raisedAt >= start && complaint.raisedAt < end).length,
    };
  });
}

function ComplaintTrendChart({ data }: { data: Array<{ label: string; value: number }> }) {
  const width = 720;
  const height = 260;
  const left = 44;
  const right = 18;
  const top = 18;
  const bottom = 34;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const maxValue = Math.max(1, ...data.map((point) => point.value));
  const yMax = Math.max(2, Math.ceil(maxValue / 2) * 2);
  const points = data.map((point, index) => ({
    ...point,
    x: left + (data.length <= 1 ? chartWidth / 2 : (index / (data.length - 1)) * chartWidth),
    y: top + chartHeight - (point.value / yMax) * chartHeight,
  }));
  const line = points.map((point) => `${point.x},${point.y}`).join(' ');

  return (
    <div className={styles.chartScroll}>
      <svg
        className={styles.trendSvg}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Employee complaints by month: ${data.map((point) => `${point.label} ${point.value}`).join(', ')}`}
      >
        {[0, 1, 2].map((tick) => {
          const value = Math.round((yMax * tick) / 2);
          const y = top + chartHeight - (value / yMax) * chartHeight;
          return (
            <g key={tick}>
              <line x1={left} y1={y} x2={width - right} y2={y} className={styles.gridLine} />
              <text x={left - 10} y={y + 4} textAnchor="end" className={styles.axisLabel}>{value}</text>
            </g>
          );
        })}
        <polyline points={line} className={styles.trendLine} />
        {points.map((point, index) => (
          <g key={`${point.label}-${index}`}>
            <circle cx={point.x} cy={point.y} r="4.5" className={styles.trendPoint}>
              <title>{`${point.label}: ${point.value} complaints`}</title>
            </circle>
            <text x={point.x} y={height - 10} textAnchor="middle" className={styles.axisLabel}>{point.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function getRangeStart(preset: DatePreset, customFrom: string): Date | null {
  if (preset === 'all') return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (preset === 'custom') return customFrom ? new Date(`${customFrom}T00:00:00`) : null;
  if (preset === '7') today.setDate(today.getDate() - 6);
  if (preset === '30') today.setDate(today.getDate() - 29);
  if (preset === '3m') today.setMonth(today.getMonth() - 3);
  return today;
}

function StatusBadge({ status }: { status: ComplaintStatusGroup }) {
  const className = status === 'Resolved'
    ? styles.statusResolved
    : status === 'In Progress'
      ? styles.statusProgress
      : styles.statusOpen;
  return <span className={`${styles.statusBadge} ${className}`}>{status}</span>;
}

function ticketStatusColor(status: string) {
  if (status === 'RESOLVED' || status === 'CLOSED') return { bg: 'var(--color-success-bg)', color: 'var(--color-success-text)' };
  if (status === 'IN_PROGRESS' || status === 'ASSIGNED' || status === 'REOPENED') return { bg: 'var(--brand-primary-subtle)', color: 'var(--brand-primary)' };
  if (status === 'WAITING_FOR_CORPORATE') return { bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text-deep)' };
  return { bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' };
}

function labelize(value: string) {
  return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function timelineEntryMeta(entry: { kind: 'message' | 'activity'; action?: string }): { icon: LucideIcon; fg: string; bg: string } {
  if (entry.kind === 'message') {
    return { icon: MessageCircle, fg: 'var(--brand-primary)', bg: 'var(--brand-primary-subtle)' };
  }
  switch (entry.action) {
    case 'CREATED':
    case 'CORPORATE_SUPPORT_TICKET_CREATED':
      return { icon: Ticket, fg: '#7c5cd6', bg: 'var(--brand-primary-subtle)' };
    case 'STATUS_CHANGED':
    case 'REOPENED':
    case 'CORPORATE_SUPPORT_TICKET_STATUS_CHANGED':
    case 'CORPORATE_SUPPORT_TICKET_REOPENED':
      return { icon: RefreshCw, fg: '#4f46e5', bg: 'var(--color-blue-bg)' };
    case 'ASSIGNED':
    case 'CORPORATE_SUPPORT_TICKET_ASSIGNED':
      return { icon: UserCheck, fg: '#0e7490', bg: 'var(--color-blue-bg)' };
    case 'PRIORITY_CHANGED':
    case 'CORPORATE_SUPPORT_TICKET_PRIORITY_CHANGED':
      return { icon: Flag, fg: '#b45309', bg: 'var(--color-warning-bg)' };
    case 'REPLY':
    case 'INTERNAL_NOTE':
    case 'CORPORATE_SUPPORT_TICKET_MESSAGE_ADDED':
      return { icon: MessageCircle, fg: 'var(--brand-primary)', bg: 'var(--brand-primary-subtle)' };
    default:
      return { icon: Activity, fg: 'var(--text-muted)', bg: 'var(--bg-surface-muted)' };
  }
}

function employeeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function EmployeeSupportPageContent() {
  const searchParams = useSearchParams();
  const deepLinkTicketId = searchParams.get('ticket');
  const deepLinkMessageId = searchParams.get('message');
  const deepLinkActivityId = searchParams.get('activity');
  const urlTenantId = searchParams.get('tenantId')?.trim() || '';

  const [tenants, setTenants] = useState<CorporateTenantOption[]>([]);
  const [tenantFilter, setTenantFilter] = useState(urlTenantId);
  const [complaints, setComplaints] = useState<NormalizedComplaint[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [datePreset, setDatePreset] = useState<DatePreset>('30');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [visibleCount, setVisibleCount] = useState(LAZY_BATCH_SIZE);
  const [hasMoreServer, setHasMoreServer] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [trendPeriod, setTrendPeriod] = useState(6);

  const [selectedComplaint, setSelectedComplaint] = useState<NormalizedComplaint | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [messages, setMessages] = useState<EmployeeTicketMessage[]>([]);
  const [activities, setActivities] = useState<EmployeeTicketActivity[]>([]);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<File[]>([]);
  const [replyIsInternal, setReplyIsInternal] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [updatingAssignment, setUpdatingAssignment] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);
  const [drawerFeedback, setDrawerFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [highlightedEntryKey, setHighlightedEntryKey] = useState<string | null>(null);
  const deepLinkHandledRef = useRef<string | null>(null);

  const opsClaims = useMemo(() => decodeToken(getStoredOpsToken()), []);
  const opsUser = useMemo(() => getStoredOpsUser(), []);
  const currentUserId = opsClaims?.id || opsUser?.id || '';
  const canSelfAssign = ['ADMIN', 'OPS'].includes((opsClaims?.role || opsUser?.role || '').toUpperCase());

  useEffect(() => {
    let active = true;
    void opsApi
      .getTenants({ limit: 100, minimal: true })
      .then((res) => {
        if (!active) return;
        setTenants(Array.isArray(res?.items) ? res.items : []);
      })
      .catch(() => {
        if (active) setTenants([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadComplaints = useCallback(async () => {
    setLoadError(null);
    try {
      const ticketsRes = await opsApi.listEmployeeSupportTickets({
        tenantId: tenantFilter || undefined,
        employeeTickets: 'only',
        limit: SERVER_BATCH_SIZE,
        offset: 0,
      });
      const rawList = Array.isArray(ticketsRes) ? ticketsRes : [];
      const normalized = rawList.map(normalizeTicket);
      setComplaints(normalized);
      setHasMoreServer(rawList.length >= SERVER_BATCH_SIZE);
      setSelectedComplaint((current) => {
        if (!current) return null;
        return normalized.find((item) => item.id === current.id) ?? current;
      });
    } catch (error) {
      setComplaints([]);
      setHasMoreServer(false);
      setLoadError(error instanceof Error ? error.message : 'Unable to load employee complaints.');
    }
  }, [tenantFilter]);

  const loadMoreServerComplaints = useCallback(async (retry = false) => {
    if (loadingMore || (!hasMoreServer && !retry) || complaints === null) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const ticketsRes = await opsApi.listEmployeeSupportTickets({
        tenantId: tenantFilter || undefined,
        employeeTickets: 'only',
        limit: SERVER_BATCH_SIZE,
        offset: complaints.length,
      });
      const rawList = Array.isArray(ticketsRes) ? ticketsRes : [];
      const normalized = rawList.map(normalizeTicket);
      setComplaints((current) => {
        if (!current) return normalized;
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...normalized.filter((item) => !seen.has(item.id))];
      });
      setHasMoreServer(rawList.length >= SERVER_BATCH_SIZE);
    } catch (error) {
      setHasMoreServer(false);
      setLoadMoreError(error instanceof Error ? error.message : 'Unable to load additional tickets.');
    } finally {
      setLoadingMore(false);
    }
  }, [complaints, hasMoreServer, loadingMore, tenantFilter]);

  const refreshActivity = async (ticketId: string) => {
    try {
      setActivities(await opsApi.getEmployeeSupportTicketActivity(ticketId));
      setActivityError(null);
    } catch (error) {
      setActivityError(error instanceof Error ? error.message : 'Unable to refresh ticket activity.');
    }
  };

  useEffect(() => {
    void loadComplaints();
  }, [loadComplaints]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadComplaints();
    }, 30000);
    return () => window.clearInterval(interval);
  }, [loadComplaints]);

  const openComplaintDrawer = useCallback(async (complaint: NormalizedComplaint) => {
    setSelectedComplaint(complaint);
    setDrawerFeedback(null);
    setReplyText('');
    setReplyAttachments([]);
    setReplyIsInternal(false);
    setReopenReason('');
    setMessages([]);
    setActivities([]);
    setActivityError(null);
    setDrawerLoading(true);
    const [detailResult, messagesResult, activityResult] = await Promise.allSettled([
      opsApi.getEmployeeSupportTicket(complaint.id),
      opsApi.listEmployeeSupportMessages(complaint.id),
      opsApi.getEmployeeSupportTicketActivity(complaint.id),
    ]);

    const errors: string[] = [];
    if (detailResult.status === 'fulfilled') {
      const fresh = normalizeTicket(detailResult.value);
      setSelectedComplaint(fresh);
      setComplaints((current) =>
        current ? current.map((item) => (item.id === fresh.id ? fresh : item)) : current,
      );
    } else {
      errors.push(detailResult.reason instanceof Error ? detailResult.reason.message : 'Ticket details could not be loaded.');
    }
    if (messagesResult.status === 'fulfilled') {
      setMessages(Array.isArray(messagesResult.value) ? messagesResult.value : []);
      void opsApi.markEmployeeSupportMessagesRead(complaint.id)
        .then(() => setComplaints((current) => current?.map((item) => item.id === complaint.id ? { ...item, unreadForAdmin: false } : item) ?? null))
        .catch(() => {});
    } else {
      errors.push(messagesResult.reason instanceof Error ? messagesResult.reason.message : 'Conversation could not be loaded.');
    }
    if (activityResult.status === 'fulfilled') {
      setActivities(Array.isArray(activityResult.value) ? activityResult.value : []);
    } else {
      const message = activityResult.reason instanceof Error ? activityResult.reason.message : 'Activity history could not be loaded.';
      setActivityError(message);
      errors.push(message);
    }
    if (errors.length) {
      setDrawerFeedback({ kind: 'error', message: errors.join(' ') });
    }
    setDrawerLoading(false);
  }, []);

  useEffect(() => {
    if (!selectedComplaint) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedComplaint(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selectedComplaint]);

  useEffect(() => {
    if (!deepLinkTicketId) return;
    const handleKey = `${deepLinkTicketId}:${deepLinkMessageId ?? ''}:${deepLinkActivityId ?? ''}`;
    if (deepLinkHandledRef.current === handleKey) return;
    if (selectedComplaint?.id === deepLinkTicketId) {
      deepLinkHandledRef.current = handleKey;
      return;
    }
    if (complaints === null) return;
    deepLinkHandledRef.current = handleKey;

    const found = complaints.find((item) => item.id === deepLinkTicketId);
    if (found) {
      void openComplaintDrawer(found);
      return;
    }
    void (async () => {
      try {
        const ticket = await opsApi.getEmployeeSupportTicket(deepLinkTicketId);
        void openComplaintDrawer(normalizeTicket(ticket));
      } catch {
        setLoadError(`Linked ticket ${deepLinkTicketId} could not be loaded.`);
      }
    })();
  }, [
    deepLinkTicketId,
    deepLinkMessageId,
    deepLinkActivityId,
    complaints,
    selectedComplaint?.id,
    openComplaintDrawer,
  ]);

  const deepLinkEntryKey = deepLinkMessageId
    ? `msg-${deepLinkMessageId}`
    : deepLinkActivityId
      ? `act-${deepLinkActivityId}`
      : null;

  useEffect(() => {
    if (!deepLinkEntryKey || !selectedComplaint || drawerLoading) return;
    setHighlightedEntryKey(deepLinkEntryKey);
    const node = document.querySelector(`[data-timeline-key="${deepLinkEntryKey}"]`);
    node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [deepLinkEntryKey, selectedComplaint, drawerLoading, messages, activities]);

  const handleSendReply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedComplaint || !replyText.trim()) return;

    setSendingReply(true);
    setDrawerFeedback(null);
    try {
      if (replyIsInternal) {
        const sent = await opsApi.sendEmployeeSupportMessage(selectedComplaint.id, {
          message: replyText.trim(),
          isInternal: true,
        });
        setMessages((prev) => [...prev, sent]);
      } else if (replyAttachments.length) {
        const updatedTicket = await opsApi.replyEmployeeSupportTicket(selectedComplaint.id, replyText.trim(), replyAttachments);
        const fresh = normalizeTicket(updatedTicket);
        setSelectedComplaint(fresh);
        setComplaints((prev) =>
          prev ? prev.map((item) => (item.id === fresh.id ? fresh : item)) : prev,
        );
        setReplyText('');
        setReplyAttachments([]);
        try {
          const refreshedMessages = await opsApi.listEmployeeSupportMessages(selectedComplaint.id);
          setMessages(refreshedMessages);
        } catch (error) {
          setDrawerFeedback({
            kind: 'error',
            message: `Reply was sent, but the conversation could not refresh: ${error instanceof Error ? error.message : 'Unknown error.'}`,
          });
          return;
        }
      } else {
        const sent = await opsApi.sendEmployeeSupportMessage(selectedComplaint.id, { message: replyText.trim() });
        setMessages((prev) => [...prev, sent]);
      }
      setReplyText('');
      setReplyAttachments([]);
      setDrawerFeedback({ kind: 'success', message: 'Reply posted to ticket conversation.' });
      void refreshActivity(selectedComplaint.id);
    } catch (error) {
      setDrawerFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Unable to send reply.',
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleReopen = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedComplaint || !reopenReason.trim()) return;

    setReopening(true);
    setDrawerFeedback(null);
    try {
      const updatedTicket = await opsApi.reopenEmployeeSupportTicket(selectedComplaint.id, { reason: reopenReason.trim() });
      const fresh = normalizeTicket({ ...selectedComplaint.raw, ...updatedTicket });
      setSelectedComplaint(fresh);
      setComplaints((prev) =>
        prev ? prev.map((item) => (item.id === fresh.id ? fresh : item)) : prev,
      );
      setReopenReason('');
      setDrawerFeedback({ kind: 'success', message: 'Ticket reopened and moved to In Progress.' });
      void refreshActivity(selectedComplaint.id);
      void loadComplaints();
    } catch (error) {
      setDrawerFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Unable to reopen ticket.',
      });
    } finally {
      setReopening(false);
    }
  };

  const handleAssignToMe = async () => {
    if (!selectedComplaint || !currentUserId) return;
    setUpdatingAssignment(true);
    setDrawerFeedback(null);
    try {
      const assignedToUserId = selectedComplaint.raw.assignedToUserId === currentUserId ? null : currentUserId;
      const updatedTicket = await opsApi.assignEmployeeSupportTicket(selectedComplaint.id, { assignedToUserId });
      const fresh = normalizeTicket({ ...selectedComplaint.raw, ...updatedTicket });
      setSelectedComplaint(fresh);
      setComplaints((prev) =>
        prev ? prev.map((item) => (item.id === fresh.id ? fresh : item)) : prev,
      );
      setDrawerFeedback({
        kind: 'success',
        message: assignedToUserId ? 'Ticket assigned to you.' : 'Ticket unassigned from you.',
      });
      void refreshActivity(selectedComplaint.id);
    } catch (error) {
      setDrawerFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Unable to update ticket assignment.',
      });
    } finally {
      setUpdatingAssignment(false);
    }
  };

  const handleUpdateStatus = async (nextStatus: 'IN_PROGRESS' | 'RESOLVED') => {
    if (!selectedComplaint) return;

    setUpdatingStatus(true);
    setDrawerFeedback(null);
    try {
      const currentRawStatus = selectedComplaint.statusRaw;
      const needsInProgressStep =
        nextStatus === 'RESOLVED' &&
        (currentRawStatus === 'OPEN' || currentRawStatus === 'ASSIGNED' || currentRawStatus === 'REOPENED');

      if (needsInProgressStep) {
        await opsApi.updateEmployeeSupportTicketStatus(selectedComplaint.id, 'IN_PROGRESS');
      }

      const updatedTicket = await opsApi.updateEmployeeSupportTicketStatus(
        selectedComplaint.id,
        nextStatus,
        nextStatus === 'RESOLVED' ? 'Marked as resolved by Operations Support.' : undefined,
      );
      const normalized = normalizeTicket(updatedTicket);
      setSelectedComplaint(normalized);
      setComplaints((prev) =>
        prev ? prev.map((item) => (item.id === normalized.id ? normalized : item)) : prev,
      );
      setDrawerFeedback({
        kind: 'success',
        message: `Complaint marked as ${nextStatus === 'RESOLVED' ? 'Resolved' : 'In Progress'}.`,
      });
      void refreshActivity(selectedComplaint.id);
      void loadComplaints();
    } catch (error) {
      setDrawerFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Unable to update complaint status.',
      });
    } finally {
      setUpdatingStatus(false);
    }
  };

  const allComplaints = useMemo(
    () =>
      (complaints ?? []).filter(
        (complaint) => !complaint.raw.raisedByUser || complaint.raw.raisedByUser.role?.toUpperCase() === 'EMPLOYEE',
      ),
    [complaints],
  );

  const rangeError = datePreset === 'custom' && customFrom && customTo && customFrom > customTo
    ? 'The start date must be on or before the end date.'
    : '';

  const dateFilteredComplaints = useMemo(() => {
    const start = getRangeStart(datePreset, customFrom);
    const end = datePreset === 'custom' && customTo ? new Date(`${customTo}T23:59:59.999`) : null;
    return allComplaints.filter((complaint) => {
      if (datePreset === 'custom' && (!start || !end || rangeError)) return false;
      if (start && complaint.raisedAt < start) return false;
      if (end && complaint.raisedAt > end) return false;
      return true;
    });
  }, [allComplaints, datePreset, customFrom, customTo, rangeError]);

  const availableCategories = useMemo(() => {
    const labels = new Set<string>();
    allComplaints.forEach((complaint) => labels.add(complaint.categoryLabel));
    return Array.from(labels).sort((a, b) => a.localeCompare(b));
  }, [allComplaints]);

  const filteredComplaints = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return dateFilteredComplaints
      .filter((complaint) => {
        const matchesSearch = !query || [
          complaint.employeeName,
          complaint.employeeCode,
          complaint.tenantName,
          complaint.tenantCode,
          complaint.ticketNumber,
          complaint.subject,
          complaint.description,
          complaint.routeId || '',
        ].some((value) => value.toLocaleLowerCase().includes(query));
        return matchesSearch
          && (!tenantFilter || complaint.tenantId === tenantFilter)
          && (!categoryFilter || complaint.categoryLabel === categoryFilter)
          && (!statusFilter || complaint.statusGroup === statusFilter);
      })
      .sort((a, b) => b.raisedAt.getTime() - a.raisedAt.getTime());
  }, [dateFilteredComplaints, search, tenantFilter, categoryFilter, statusFilter]);

  useEffect(() => setVisibleCount(LAZY_BATCH_SIZE), [datePreset, customFrom, customTo, search, tenantFilter, categoryFilter, statusFilter]);

  const counts = useMemo(
    () => ({
      total: dateFilteredComplaints.length,
      open: dateFilteredComplaints.filter((complaint) => complaint.statusGroup === 'Open').length,
      inProgress: dateFilteredComplaints.filter((complaint) => complaint.statusGroup === 'In Progress').length,
      resolved: dateFilteredComplaints.filter((complaint) => complaint.statusGroup === 'Resolved').length,
    }),
    [dateFilteredComplaints],
  );

  const categorySegments: DonutSegment[] = useMemo(() => {
    const map = new Map<string, number>();
    dateFilteredComplaints.forEach((complaint) => {
      map.set(complaint.categoryLabel, (map.get(complaint.categoryLabel) ?? 0) + 1);
    });
    const total = dateFilteredComplaints.length;
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, count], index) => ({
        label,
        count,
        pct: total ? Math.round((count / total) * 100) : 0,
        color: DONUT_COLORS[index % DONUT_COLORS.length],
      }));
  }, [dateFilteredComplaints]);

  const trendData = useMemo(
    () => buildTrend(allComplaints, trendPeriod),
    [allComplaints, trendPeriod],
  );
  const visibleComplaints = filteredComplaints.slice(0, visibleCount);
  const hasMoreVisible = visibleCount < filteredComplaints.length;
  const hasMore = hasMoreVisible || hasMoreServer;
  const sentinelRef = useInfiniteScroll({
    enabled: complaints !== null && !loadError && !loadingMore && hasMore,
    onLoadMore: () => {
      if (hasMoreVisible) {
        setVisibleCount((current) => current + LAZY_BATCH_SIZE);
      } else if (hasMoreServer) {
        void loadMoreServerComplaints();
      }
    },
  });
  const dateRangeLabel = datePreset === '7'
    ? 'Last 7 Days'
    : datePreset === '30'
      ? 'Last 30 Days'
      : datePreset === '3m'
        ? 'Last 3 Months'
        : datePreset === 'all'
          ? 'All Time'
          : 'Custom Range';

  function setCardStatus(status: ComplaintStatusGroup | '') {
    setStatusFilter((current) => (current === status ? '' : status));
  }

  const conversationTimeline = [
    ...messages.map((msg) => ({
      key: `msg-${msg.id}`,
      kind: 'message' as const,
      at: msg.createdAt,
      title: msg.senderName || msg.senderRole || 'Support',
      body: msg.message,
      sub: msg.isInternal ? 'Internal note' : msg.senderRole,
    })),
    ...activities
      .filter((activity) => activity.action !== 'CORPORATE_SUPPORT_TICKET_MESSAGE_ADDED')
      .map((activity) => ({
        key: `act-${activity.id}`,
        kind: 'activity' as const,
        action: activity.action,
        at: activity.timestamp,
        title: activity.actorName || activity.actorRole || 'System',
        body: activity.action.replace('CORPORATE_SUPPORT_TICKET_', '').replace(/_/g, ' ').toLowerCase(),
        sub: activity.actorRole,
      })),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.eyebrow}>OPERATIONS <span>/</span> EMPLOYEE SUPPORT</div>
          <h1>Employee Support</h1>
          <p>Monitor, respond to, and resolve live employee transportation support tickets across client companies.</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <label className={styles.dateControl}>
            <span><CalendarDays size={15} /> Reporting period</span>
            <span className={styles.selectWrap}>
              <select
                aria-label="Complaint reporting period"
                value={datePreset}
                onChange={(event) => setDatePreset(event.target.value as DatePreset)}
              >
                <option value="7">Last 7 Days</option>
                <option value="30">Last 30 Days</option>
                <option value="3m">Last 3 Months</option>
                <option value="all">All Time</option>
                <option value="custom">Custom Range</option>
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </span>
          </label>
        </div>
      </header>

      {datePreset === 'custom' && (
        <div className={styles.customRange} aria-label="Custom complaint date range">
          <label>
            From
            <input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} />
          </label>
          {rangeError && <p className={styles.rangeError} role="alert">{rangeError}</p>}
        </div>
      )}

      <section className={styles.summaryGrid} aria-label="Complaint summary">
        <MetricCard label="Total Tickets" value={counts.total} loading={complaints === null} icon={<MessageCircle size={18} />} highlightColor="var(--brand-primary)" onClick={() => setCardStatus('')} active={!statusFilter} />
        <MetricCard label="Open" value={counts.open} loading={complaints === null} icon={<CircleAlert size={18} />} highlightColor="var(--color-warning)" onClick={() => setCardStatus('Open')} active={statusFilter === 'Open'} />
        <MetricCard label="In Progress" value={counts.inProgress} loading={complaints === null} icon={<Clock3 size={18} />} highlightColor="var(--color-blue-text, #0284C7)" onClick={() => setCardStatus('In Progress')} active={statusFilter === 'In Progress'} />
        <MetricCard label="Resolved" value={counts.resolved} loading={complaints === null} icon={<CheckCircle2 size={18} />} highlightColor="var(--color-success)" onClick={() => setCardStatus('Resolved')} active={statusFilter === 'Resolved'} />
      </section>

      <section className={styles.panel} aria-labelledby="recent-complaints-heading">
        <div className={styles.panelHeading}>
          <div>
            <h2 id="recent-complaints-heading">Employee Support Tickets</h2>
            <p>{dateRangeLabel} · {filteredComplaints.length} {filteredComplaints.length === 1 ? 'ticket' : 'tickets'}</p>
          </div>
        </div>

        <div className={styles.filters}>
          <label className={styles.searchBox}>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search employee complaints"
              placeholder="Search employee, company, ticket #, subject, or route..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className={styles.selectWrap}>
            <span className={styles.srOnly}>Filter by company</span>
            <select aria-label="Filter by company" value={tenantFilter} onChange={(event) => setTenantFilter(event.target.value)}>
              <option value="">All companies</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
          <label className={styles.selectWrap}>
            <span className={styles.srOnly}>Filter by category</span>
            <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
              <option value="">All categories</option>
              {availableCategories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
          <label className={styles.selectWrap}>
            <span className={styles.srOnly}>Filter by status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Ticket #</th>
                <th>Employee</th>
                <th>Category</th>
                <th>Priority</th>
                <th>Subject &amp; Route</th>
                <th>Raised On</th>
                <th>Status</th>
                <th><span className={styles.srOnly}>Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {complaints === null ? (
                <TableSkeletonRows columns={8} rows={6} />
              ) : loadError ? (
                <tr>
                  <td className={styles.stateCell} colSpan={8}>
                    <div className={styles.errorState} role="alert">
                      <strong>Could not load employee tickets</strong>
                      <span>{loadError}</span>
                      <button type="button" onClick={() => void loadComplaints()}>Try again</button>
                    </div>
                  </td>
                </tr>
              ) : allComplaints.length === 0 ? (
                <tr>
                  <td className={styles.stateCell} colSpan={8}>
                    <div className={styles.emptyState}>
                      <Headphones size={22} />
                      <strong>No employee complaints yet</strong>
                      <span>When employees submit transport issues or complaints, they will appear here in real time.</span>
                    </div>
                  </td>
                </tr>
              ) : visibleComplaints.length === 0 ? (
                <tr>
                  <td className={styles.stateCell} colSpan={8}>
                    <div className={styles.emptyState}>
                      <Search size={22} />
                      <strong>No tickets match these filters</strong>
                      <span>Change the date range or clear your search and filters.</span>
                      <button type="button" onClick={() => {
                        setSearch('');
                        setTenantFilter('');
                        setCategoryFilter('');
                        setStatusFilter('');
                        setDatePreset('all');
                        setCustomFrom('');
                        setCustomTo('');
                      }}>Clear filters</button>
                    </div>
                  </td>
                </tr>
              ) : visibleComplaints.map((complaint) => (
                <tr key={complaint.id}>
                  <td className={styles.complaintId}>#{complaint.ticketNumber}</td>
                  <td>
                    <div className={styles.employeeCell}>
                      <span className={styles.avatar} aria-hidden="true">{employeeInitials(complaint.employeeName)}</span>
                      <span>
                        <strong>{complaint.employeeName}</strong>
                        <small>{complaint.employeeCode} · {complaint.tenantName}</small>
                      </span>
                    </div>
                  </td>
                  <td><span className={styles.categoryPill}>{complaint.categoryLabel}</span></td>
                  <td><span className={styles.priorityPill}>{complaint.priority}</span></td>
                  <td>
                    <span className={styles.tripCell}>
                      <strong>{complaint.subject}</strong>
                      <small>{complaint.routeId ? `Route ${complaint.routeId.slice(0, 8)}` : 'General commute ticket'}</small>
                    </span>
                  </td>
                  <td className={styles.dateCell}>
                    {formatDate(complaint.raisedAt, { day: '2-digit', month: 'short', year: 'numeric' })}
                    <small>{formatDate(complaint.raisedAt, { hour: '2-digit', minute: '2-digit' })}</small>
                  </td>
                  <td><StatusBadge status={complaint.statusGroup} /></td>
                  <td>
                    <button
                      type="button"
                      className={styles.viewButton}
                      onClick={() => void openComplaintDrawer(complaint)}
                      aria-label={`View details for ticket ${complaint.ticketNumber}`}
                    >
                      <Eye size={15} /> View Details
                      {complaint.unreadForAdmin && <span role="status" aria-label="Unread ticket updates" style={{ position: 'absolute', top: -3, right: -3, width: 8, height: 8, border: '2px solid var(--bg-surface)', borderRadius: '50%', background: 'var(--color-danger, #dc2626)' }} />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <LazyScrollSentinel
          sentinelRef={sentinelRef}
          hasMore={complaints !== null && !loadError && hasMore}
          loadingMore={loadingMore}
          label="Loading more tickets…"
        />
        {loadMoreError && (
          <div className={styles.loadMoreError} role="alert">
            <span>Could not load additional tickets: {loadMoreError}</span>
            <button type="button" onClick={() => void loadMoreServerComplaints(true)}>Try again</button>
          </div>
        )}
      </section>

      <section className={styles.analyticsGrid} aria-label="Complaint analytics">
        <div className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <h2>Complaint Trends</h2>
              <p>Monthly employee support volume over the selected window</p>
            </div>
            <label className={styles.selectWrap}>
              <span className={styles.srOnly}>Complaint trend period</span>
              <select value={trendPeriod} onChange={(event) => setTrendPeriod(Number(event.target.value))}>
                <option value={3}>Last 3 Months</option>
                <option value={6}>Last 6 Months</option>
                <option value={12}>Last 12 Months</option>
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </label>
          </div>
          {complaints === null ? (
            <ContentLoadingSkeleton kind="chart" height={200} label="Loading trend data…" />
          ) : loadError ? (
            <div className={styles.chartState} role="alert">{loadError}</div>
          ) : (
            <LazyMount
              minHeight={200}
              fallback={<ContentLoadingSkeleton kind="chart" height={200} label="Preparing trend chart…" />}
            >
              <ComplaintTrendChart data={trendData} />
            </LazyMount>
          )}
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <h2>Common Complaint Categories</h2>
              <p>Distribution for {dateRangeLabel.toLocaleLowerCase()}</p>
            </div>
          </div>
          {complaints === null ? (
            <ContentLoadingSkeleton kind="chart" height={200} label="Loading category data…" />
          ) : loadError ? (
            <div className={styles.chartState} role="alert">{loadError}</div>
          ) : categorySegments.length === 0 ? (
            <div className={styles.chartState}>No tickets recorded in this date range.</div>
          ) : (
            <LazyMount
              minHeight={200}
              fallback={<ContentLoadingSkeleton kind="chart" height={200} label="Preparing category breakdown…" />}
            >
              <LazyDonutChart
                totalLabel="Tickets"
                totalValue={dateFilteredComplaints.length}
                segments={categorySegments}
                size={174}
                thickness={22}
              />
            </LazyMount>
          )}
        </div>
      </section>

      {selectedComplaint && (
        <div className={styles.drawerOverlay}>
          <button type="button" className={styles.backdrop} aria-label="Close ticket details" onClick={() => setSelectedComplaint(null)} />
          <aside className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="complaint-detail-title">
            <header className={styles.drawerHeader}>
              <div>
                <span className={styles.drawerEyebrow}>#{selectedComplaint.ticketNumber} · {selectedComplaint.tenantName}</span>
                <h2 id="complaint-detail-title">{selectedComplaint.subject}</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  {(() => {
                    const colors = ticketStatusColor(selectedComplaint.statusRaw);
                    return (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', background: colors.bg, color: colors.color, borderRadius: 5, padding: '4px 8px', fontSize: 11, fontWeight: 700 }}>
                        <span style={{ width: 6, height: 6, borderRadius: 99, background: 'currentColor' }} />
                        {labelize(selectedComplaint.statusRaw)}
                      </span>
                    );
                  })()}
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 5, background: 'var(--brand-primary-subtle)', color: selectedComplaint.priority === 'CRITICAL' || selectedComplaint.priority === 'HIGH' ? 'var(--color-danger-text)' : 'var(--brand-primary)', fontSize: 11, fontWeight: 700 }}>
                    <Flag size={11} /> {labelize(selectedComplaint.priority)} priority
                  </span>
                </div>
              </div>
              <button type="button" className={styles.closeButton} aria-label="Close details" onClick={() => setSelectedComplaint(null)}><X size={19} /></button>
            </header>
            <div className={styles.drawerBody}>
              {drawerFeedback && (
                <div
                  role={drawerFeedback.kind === 'error' ? 'alert' : 'status'}
                  className={`${styles.feedbackBanner} ${drawerFeedback.kind === 'error' ? styles.feedbackError : styles.feedbackSuccess}`}
                >
                  <span>{drawerFeedback.message}</span>
                  <button type="button" onClick={() => setDrawerFeedback(null)} aria-label="Dismiss message">×</button>
                </div>
              )}

              <section className={styles.detailSection}>
                <h3>Ticket details</h3>
                <div className={styles.infoCardGrid}>
                  <div className={styles.infoCard}>
                    <h4 className={styles.infoCardTitle}><UserRound size={13} /> Employee</h4>
                    <div className={styles.detailField}><span>Employee</span><strong>{selectedComplaint.employeeName}</strong></div>
                    <div className={styles.detailField}><span>Employee ID</span><strong>{selectedComplaint.employeeCode}</strong></div>
                    {selectedComplaint.employeePhone && (
                      <div className={styles.detailField}><span>Phone</span><strong>{selectedComplaint.employeePhone}</strong></div>
                    )}
                  </div>
                  <div className={styles.infoCard}>
                    <h4 className={styles.infoCardTitle}><Ticket size={13} /> Ticket</h4>
                    <div className={styles.detailField}><span>Company</span><strong>{selectedComplaint.tenantName}</strong></div>
                    <div className={styles.detailField}><span>Category</span><strong>{selectedComplaint.categoryLabel}</strong></div>
                    <div className={styles.detailField}><span>Raised on</span><strong>{formatDate(selectedComplaint.raisedAt, { dateStyle: 'medium', timeStyle: 'short' })}</strong></div>
                    {selectedComplaint.raw.slaMinutes > 0 && (
                      <div className={styles.detailField}><span>Response SLA</span><strong>{selectedComplaint.raw.slaMinutes} minutes</strong></div>
                    )}
                  </div>
                </div>
                <div className={styles.detailField} style={{ marginBottom: 10 }}>
                  <span>Description</span>
                  <strong style={{ whiteSpace: 'pre-wrap', fontWeight: 600 }}>{selectedComplaint.description || 'No description provided.'}</strong>
                </div>

                {selectedComplaint.statusRaw !== 'CLOSED' && (
                  <div className={styles.statusActions}>
                    {['OPEN', 'ASSIGNED', 'REOPENED', 'WAITING_FOR_CORPORATE'].includes(selectedComplaint.statusRaw) && (
                      <button
                        type="button"
                        className={styles.statusActionBtn}
                        disabled={updatingStatus}
                        onClick={() => void handleUpdateStatus('IN_PROGRESS')}
                      >
                        <Clock3 size={14} /> {updatingStatus ? 'Updating…' : 'Mark In Progress'}
                      </button>
                    )}
                    {selectedComplaint.statusRaw !== 'RESOLVED' && (
                      <button
                        type="button"
                        className={`${styles.statusActionBtn} ${styles.statusActionResolve}`}
                        disabled={updatingStatus}
                        onClick={() => void handleUpdateStatus('RESOLVED')}
                      >
                        <CheckCircle2 size={14} /> {updatingStatus ? 'Updating…' : 'Mark Resolved'}
                      </button>
                    )}
                    {canSelfAssign && currentUserId && (
                      <button
                        type="button"
                        className={styles.statusActionBtn}
                        disabled={updatingAssignment}
                        onClick={() => void handleAssignToMe()}
                      >
                        <UserCheck size={14} />
                        {updatingAssignment
                          ? 'Updating…'
                          : selectedComplaint.raw.assignedToUserId === currentUserId
                            ? 'Unassign from me'
                            : 'Assign to me'}
                      </button>
                    )}
                  </div>
                )}
              </section>

              {['RESOLVED', 'CLOSED'].includes(selectedComplaint.statusRaw) && (
                <section className={styles.detailSection}>
                  <h3>Reopen ticket</h3>
                  <p className={styles.noAttachments}>Reopening moves this ticket back to In Progress. Provide a reason for the audit history.</p>
                  <form className={styles.replyForm} onSubmit={handleReopen}>
                    <textarea
                      aria-label="Reason for reopening ticket"
                      placeholder="Why does this ticket need to be reopened?"
                      value={reopenReason}
                      onChange={(event) => setReopenReason(event.target.value)}
                      maxLength={1000}
                      disabled={reopening}
                    />
                    <div className={styles.replyFormFooter}>
                      <button
                        type="submit"
                        className={styles.primaryActionBtn}
                        disabled={reopening || !reopenReason.trim()}
                      >
                        <Activity size={14} /> {reopening ? 'Reopening…' : 'Reopen Ticket'}
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {selectedComplaint.routeId && (
                <section className={styles.detailSection}>
                  <h3>Associated route</h3>
                  <div className={styles.tripDetail}>
                    <span className={styles.tripIcon}><CarFront size={17} /></span>
                    <span>
                      <strong>Route {selectedComplaint.routeId}</strong>
                      <small>
                        {[
                          selectedComplaint.raw.driver?.name,
                          selectedComplaint.raw.driver?.vehiclePlate,
                          selectedComplaint.raw.route?.vehicle?.registrationNumber,
                        ].filter(Boolean).join(' · ') || 'Linked to this employee support ticket'}
                      </small>
                    </span>
                  </div>
                </section>
              )}

              {selectedComplaint.resolutionNotes && (
                <section className={styles.detailSection}>
                  <h3>Resolution notes</h3>
                  <div className={styles.detailField}>
                    <p>{selectedComplaint.resolutionNotes}</p>
                    {selectedComplaint.resolvedAt && (
                      <span>Resolved on {formatDate(selectedComplaint.resolvedAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    )}
                  </div>
                </section>
              )}

              <section className={styles.detailSection}>
                <h3>Ticket activity and conversations</h3>
                {activityError && <p className={styles.inlineError} role="alert">{activityError}</p>}
                {drawerLoading ? (
                  <ContentLoadingSkeleton kind="list" count={3} label="Loading conversation history…" />
                ) : conversationTimeline.length === 0 ? (
                  <p className={styles.noAttachments}>No replies yet. Send a message below to update this ticket.</p>
                ) : (
                  <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {conversationTimeline.map((entry, index) => {
                      const meta = timelineEntryMeta(entry);
                      const TimelineIcon = meta.icon;
                      const isLast = index === conversationTimeline.length - 1;
                      const isHighlighted = highlightedEntryKey === entry.key;
                      return (
                        <li
                          key={entry.key}
                          data-timeline-key={entry.key}
                          style={{
                            display: 'flex',
                            gap: 10,
                            borderRadius: 8,
                            padding: isHighlighted ? '6px 8px' : 0,
                            margin: isHighlighted ? '-6px -8px' : 0,
                            background: isHighlighted ? 'var(--color-warning-bg)' : 'transparent',
                            boxShadow: isHighlighted ? '0 0 0 2px var(--color-warning-border)' : 'none',
                            transition: 'background 0.3s ease, box-shadow 0.3s ease',
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 26, flexShrink: 0 }}>
                            <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: meta.bg, color: meta.fg, flexShrink: 0 }}>
                              <TimelineIcon size={13} />
                            </span>
                            {!isLast && <span style={{ width: 2, flex: 1, minHeight: 14, background: 'var(--border-subtle)', margin: '3px 0' }} />}
                          </div>
                          <div style={{ flex: 1, minWidth: 0, paddingBottom: isLast ? 0 : 14 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                              <strong style={{ fontSize: 12, fontWeight: 700, color: entry.kind === 'message' ? 'var(--brand-primary)' : 'var(--text-primary)' }}>{entry.title}</strong>
                              <time style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatDate(new Date(entry.at), { dateStyle: 'medium', timeStyle: 'short' })}</time>
                            </div>
                            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-wrap', margin: '2px 0 0' }}>{entry.body}</p>
                            {entry.sub && <small style={{ fontSize: 10, color: 'var(--text-muted)' }}>{entry.sub}</small>}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}

                <form className={styles.replyForm} onSubmit={handleSendReply}>
                  {canSelfAssign && (
                    <label className={styles.internalNoteToggle}>
                      <input
                        type="checkbox"
                        checked={replyIsInternal}
                        onChange={(event) => {
                          setReplyIsInternal(event.target.checked);
                          if (event.target.checked) setReplyAttachments([]);
                        }}
                        disabled={sendingReply}
                      />
                      Add an internal note (visible to platform support only)
                    </label>
                  )}
                  <textarea
                    aria-label="Reply to ticket"
                    placeholder={replyIsInternal ? 'Write an internal note...' : 'Write a reply or operational update...'}
                    value={replyText}
                    onChange={(event) => setReplyText(event.target.value)}
                    disabled={sendingReply}
                  />
                  {!replyIsInternal && (
                    <div className={styles.attachmentPicker}>
                      <label>
                        <Paperclip size={14} /> Add images
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          multiple
                          disabled={sendingReply}
                          onChange={(event) => {
                            const files = Array.from(event.target.files || []);
                            event.target.value = '';
                            const invalid = files.find((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024);
                            if (files.length > 5 || invalid) {
                              setDrawerFeedback({
                                kind: 'error',
                                message: files.length > 5
                                  ? 'You can attach up to 5 images.'
                                  : 'Attachments must be JPG, PNG, or WEBP images no larger than 5 MB each.',
                              });
                              return;
                            }
                            setDrawerFeedback(null);
                            setReplyAttachments(files);
                          }}
                        />
                      </label>
                      {replyAttachments.length > 0 && (
                        <span>{replyAttachments.map((file) => file.name).join(', ')}</span>
                      )}
                    </div>
                  )}
                  <div className={styles.replyFormFooter}>
                    <button
                      type="submit"
                      className={styles.primaryActionBtn}
                      disabled={sendingReply || !replyText.trim()}
                    >
                      <Send size={14} /> {sendingReply ? 'Sending…' : 'Send Reply'}
                    </button>
                  </div>
                </form>
              </section>

              <section className={styles.detailSection}>
                <h3>Attachments</h3>
                {selectedComplaint.attachments.length ? (
                  <ul className={styles.attachmentList}>
                    {selectedComplaint.attachments.map((file) => (
                      <li key={file.id}>
                        <FileImage size={16} />
                        {file.url ? (
                          <a href={file.url} target="_blank" rel="noreferrer">{file.fileName}</a>
                        ) : (
                          <span>{file.fileName}</span>
                        )}
                        <small>{file.fileSize ? `${Math.max(1, Math.round(file.fileSize / 1024))} KB` : file.fileType}</small>
                      </li>
                    ))}
                  </ul>
                ) : <p className={styles.noAttachments}>No attachments provided.</p>}
              </section>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}

export default function EmployeeSupportPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton variant="detail" />}>
      <EmployeeSupportPageContent />
    </Suspense>
  );
}
