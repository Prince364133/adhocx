'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { MetricCard } from '../../components/common/Cards/MetricCard';
import {
  Activity,
  AlertCircle,
  CarFront,
  CheckCircle2,
  Clock,
  Eye,
  Flag,
  LifeBuoy,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Ticket,
  Timer,
  UserCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { LazyScrollSentinel } from '../../components/common/Loading/LazyScrollSentinel';
import { employeeApi, safetyApi, supportApi } from '../../lib/api/corporate';
import type { CorporateTicketMessage, Employee, SosAlert, SupportTicket } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import { useInfiniteScroll } from '../../lib/hooks/useInfiniteScroll';
import styles from './SupportPage.module.css';

const BATCH_SIZE = 20;

const CATEGORIES = [
  ['TECHNICAL_ISSUE', 'Technical Issue'],
  ['EMPLOYEE_MANAGEMENT', 'Employee Management'],
  ['ROUTE_MANAGEMENT', 'Route Management'],
  ['TRANSPORT_OPERATIONS', 'Transport Operations'],
  ['BILLING_PAYMENTS', 'Billing & Payments'],
  ['ACCOUNT_ACCESS', 'Account & Access'],
  ['GENERAL_SUPPORT', 'General Support'],
  ['CAB_DELAY', 'Cab Delay'],
  ['DRIVER_BEHAVIOR', 'Driver Behavior'],
  ['ROUTE_ISSUE', 'Route Issue'],
  ['BILLING', 'Billing'],
  ['LOST_ITEM', 'Lost Item'],
  ['VEHICLE_CONDITION', 'Vehicle Condition'],
  ['SAFETY_CONCERN', 'Safety Concern'],
  ['OTHER', 'Other'],
] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'] as const;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const controlStyle: React.CSSProperties = {
  width: '100%',
  minHeight: 40,
  padding: '9px 11px',
  borderRadius: 8,
  border: '1px solid var(--border-color)',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  fontSize: 13,
  outlineColor: 'var(--support-accent-variant-1)',
  boxSizing: 'border-box',
};
const labelStyle: React.CSSProperties = {
  display: 'block',
  color: 'var(--text-primary)',
  fontSize: 12,
  fontWeight: 600,
  marginBottom: 6,
};

function statusColor(status: string) {
  if (status === 'RESOLVED' || status === 'CLOSED') return { bg: '#edf8f1', color: '#237548' };
  if (status === 'IN_PROGRESS' || status === 'ASSIGNED') return { bg: '#f1efff', color: 'var(--support-accent-variant-2)' };
  if (status === 'WAITING_FOR_CORPORATE') return { bg: '#fff7e9', color: '#9b6500' };
  return { bg: '#eef2f7', color: '#4d5b70' };
}

function pretty(value: string) {
  return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function userLabel(user?: { fullName?: string | null; email?: string | null; role?: string } | null) {
  if (!user) return '—';
  return [user.fullName, user.email, user.role ? pretty(user.role) : null].filter(Boolean).join(' · ') || '—';
}

function routeLabel(ticket: SupportTicket) {
  if (!ticket.routeId) return '—';
  const route = ticket.route;
  const vehicle = route?.vehicle?.registrationNumber
    ? [
        route.vehicle.registrationNumber,
        [route.vehicle.make, route.vehicle.model].filter(Boolean).join(' '),
      ].filter(Boolean).join(' · ')
    : null;
  const driver = ticket.driver?.name || route?.driver?.name || route?.driver?.fullName || null;
  const schedule = route
    ? [
        route.shiftDate ? route.shiftDate.slice(0, 10) : null,
        route.shiftTime,
        route.direction ? pretty(route.direction) : null,
        route.status ? pretty(route.status) : null,
        route.office?.name,
      ].filter(Boolean).join(' · ')
    : null;
  return [schedule, vehicle, driver].filter(Boolean).join(' — ') || ticket.routeId;
}

function stopLabel(ticket: SupportTicket) {
  if (!ticket.stopId && !ticket.stop) return '—';
  const stop = ticket.stop;
  return [
    stop ? `Stop ${stop.stopSequence}` : null,
    stop?.stopType ? pretty(stop.stopType) : null,
    stop?.addressText || stop?.employeeName || stop?.employee?.fullName,
    stop?.status ? pretty(stop.status) : null,
  ].filter(Boolean).join(' · ') || ticket.stopId || '—';
}

function driverLabel(ticket: SupportTicket) {
  return ticket.driver?.name || '—';
}

function driverContact(ticket: SupportTicket) {
  const driver = ticket.driver;
  if (!driver) return '—';
  return [driver.phone, driver.email].filter(Boolean).join(' · ') || '—';
}

function stopTiming(ticket: SupportTicket) {
  const stop = ticket.stop;
  if (!stop) return '—';
  return [
    stop.plannedEta ? `ETA ${formatDate(stop.plannedEta)}` : null,
    stop.actualArrivalTime ? `Arrived ${formatDate(stop.actualArrivalTime)}` : null,
    stop.actualDepartureTime ? `Departed ${formatDate(stop.actualDepartureTime)}` : null,
  ].filter(Boolean).join(' · ') || '—';
}

type TicketTimelineEntry = {
  id: string;
  kind: 'reply' | 'activity';
  action?: string;
  sender: string;
  message: string;
  detail?: string;
  createdAt: string;
};

function buildTicketTimeline(ticket: SupportTicket, messages: CorporateTicketMessage[]): TicketTimelineEntry[] {
  const replyEntries: TicketTimelineEntry[] = messages.length
    ? messages.map((message) => ({
        id: `message-${message.id}`,
        kind: 'reply',
        sender: message.senderName || (message.senderRole ? pretty(message.senderRole) : 'Support'),
        message: message.message,
        detail: message.isInternal ? 'Internal note' : undefined,
        createdAt: message.createdAt,
      }))
    : (ticket.comments ?? []).map((comment) => ({
        id: `comment-${comment.id}`,
        kind: 'reply',
        sender: 'Support update',
        message: comment.message,
        detail: comment.visibility === 'INTERNAL' ? 'Internal note' : undefined,
        createdAt: comment.createdAt,
      }));

  const activityEntries: TicketTimelineEntry[] = (ticket.activities ?? [])
    .filter((activity) => activity.action !== 'REPLY' && activity.action !== 'INTERNAL_NOTE')
    .map((activity) => ({
      id: `activity-${activity.id}`,
      kind: 'activity' as const,
      action: activity.action,
      sender: activity.action ? pretty(activity.action) : 'Activity',
      message: activity.description,
      detail: [activity.previousValue, activity.newValue].filter(Boolean).join(' → ') || undefined,
      createdAt: activity.createdAt,
    }));

  return [...replyEntries, ...activityEntries].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

function timelineEntryMeta(entry: TicketTimelineEntry): { icon: LucideIcon; fg: string; bg: string } {
  if (entry.kind === 'reply') {
    return { icon: MessageSquare, fg: 'var(--support-accent-variant-3)', bg: '#f1efff' };
  }
  switch (entry.action) {
    case 'CREATED':
      return { icon: Ticket, fg: '#7c5cd6', bg: '#f1efff' };
    case 'STATUS_CHANGED':
    case 'REOPENED':
      return { icon: RefreshCw, fg: '#4f46e5', bg: '#eef0ff' };
    case 'ASSIGNED':
      return { icon: UserCheck, fg: '#0e7490', bg: '#e8f6fb' };
    case 'PRIORITY_CHANGED':
      return { icon: Flag, fg: '#b45309', bg: '#fff4e0' };
    default:
      return { icon: Activity, fg: '#6b7280', bg: '#eef0f4' };
  }
}

function StatusBadge({ status }: { status: string }) {
  const colors = statusColor(status);
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
      background: colors.bg, color: colors.color, borderRadius: 5, padding: '4px 8px',
      fontSize: 11, fontWeight: 700,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: 99, background: 'currentColor' }} />
      {pretty(status)}
    </span>
  );
}

type SupportRecordType = 'SOS_ALERT' | 'TICKET';
type SupportStatusGroup = (typeof STATUSES)[number];

interface UnifiedSupportRecord {
  key: string;
  type: SupportRecordType;
  reference: string;
  title: string;
  detail: string;
  contextLabel: string;
  raisedAt: string;
  statusGroup: SupportStatusGroup;
  sortAt: number;
  ticket?: SupportTicket;
  alert?: SosAlert;
}

const RECORD_TYPE_META: Record<SupportRecordType, { label: string; bg: string; color: string }> = {
  SOS_ALERT: { label: 'SOS Alert', bg: '#fef2f2', color: '#DC2626' },
  TICKET: { label: 'Support Ticket', bg: '#f1efff', color: 'var(--support-accent-variant-3)' },
};

function RecordTypeBadge({ type }: { type: SupportRecordType }) {
  const meta = RECORD_TYPE_META[type];
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap',
      background: meta.bg, color: meta.color, borderRadius: 5, padding: '4px 8px',
      fontSize: 10, fontWeight: 700, letterSpacing: '.02em',
    }}>
      {meta.label}
    </span>
  );
}

function UnifiedStatusBadge({ status }: { status: SupportStatusGroup }) {
  const colors = status === 'Resolved'
    ? { bg: '#edf8f1', color: '#237548' }
    : status === 'In Progress'
      ? { bg: '#f1efff', color: 'var(--support-accent-variant-2)' }
      : status === 'Closed'
        ? { bg: '#eef2f7', color: '#4d5b70' }
        : { bg: '#fff7e9', color: '#9b6500' };
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
      background: colors.bg, color: colors.color, borderRadius: 5, padding: '4px 8px',
      fontSize: 11, fontWeight: 700,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: 99, background: 'currentColor' }} />
      {status}
    </span>
  );
}

function ticketStatusGroup(status?: string | null): SupportStatusGroup {
  const normalized = (status || '').toUpperCase();
  if (normalized === 'RESOLVED') return 'Resolved';
  if (normalized === 'CLOSED') return 'Closed';
  if (['ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_CORPORATE', 'REOPENED'].includes(normalized)) return 'In Progress';
  return 'Open';
}

function sosStatusGroup(status?: string | null): SupportStatusGroup {
  const normalized = (status || '').toUpperCase();
  if (normalized === 'RESOLVED') return 'Resolved';
  if (normalized === 'FALSE_ALARM') return 'Closed';
  if (['ACKNOWLEDGED', 'INVESTIGATING', 'ESCALATED', 'RESPONDED'].includes(normalized)) return 'In Progress';
  return 'Open';
}

function sosRouteLabel(alert: SosAlert): string {
  const route = alert.route;
  if (!route) return '—';
  return [
    route.direction ? pretty(route.direction) : null,
    route.shiftDate ? route.shiftDate.slice(0, 10) : null,
    route.shiftTime,
    route.office?.name,
    route.driver?.fullName ? `Driver: ${route.driver.fullName}` : null,
  ].filter(Boolean).join(' · ') || '—';
}

export default function SupportOverviewPage() {
  const { tenantId, user, status: sessionStatus } = useSession();
  const isEmployee = String(user?.role ?? '').toUpperCase() === 'EMPLOYEE';
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [sosLoading, setSosLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loadMoreError, setLoadMoreError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const requestSequence = useRef(0);
  const loadedCountRef = useRef(0);
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [selectedAlert, setSelectedAlert] = useState<SosAlert | null>(null);
  const [selectedMessages, setSelectedMessages] = useState<CorporateTicketMessage[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [createClosing, setCreateClosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeLoadError, setEmployeeLoadError] = useState('');
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [employeeLoadAttempt, setEmployeeLoadAttempt] = useState(0);
  const [employeeLookupRequested, setEmployeeLookupRequested] = useState(false);
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [previews, setPreviews] = useState<string[]>([]);
  const [reply, setReply] = useState('');
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [replyError, setReplyError] = useState('');
  const [replying, setReplying] = useState(false);

  useEffect(() => {
    const openTicketFromHelp = () => {
      setCreateClosing(false);
      setShowCreate(true);
    };
    const params = new URLSearchParams(window.location.search);
    if (params.get('openTicket') === '1') {
      openTicketFromHelp();
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }

    window.addEventListener('adhocx:open-support-ticket', openTicketFromHelp);
    return () => window.removeEventListener('adhocx:open-support-ticket', openTicketFromHelp);
  }, []);

  const buildListFilters = useCallback(() => ({
    priority: priorityFilter || undefined,
    category: categoryFilter || undefined,
    search: search.trim() || undefined,
    from: dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : undefined,
    to: dateTo ? new Date(`${dateTo}T23:59:59`).toISOString() : undefined,
  }), [categoryFilter, dateFrom, dateTo, priorityFilter, search]);

  const loadTickets = useCallback(async (preserveLoaded = false) => {
    const requestId = ++requestSequence.current;
    if (sessionStatus === 'loading') return;
    if (sessionStatus !== 'ready' || !tenantId) {
      setTickets([]);
      loadedCountRef.current = 0;
      setHasMore(false);
      setLoadError('Sign in with a corporate account to view your support tickets.');
      setLoading(false);
      return;
    }

    const limit = preserveLoaded ? Math.max(BATCH_SIZE, loadedCountRef.current) : BATCH_SIZE;
    if (!preserveLoaded) setLoading(true);
    setLoadError('');
    setLoadMoreError('');
    try {
      const data = await supportApi.list(tenantId, {
        ...buildListFilters(),
        limit,
        offset: 0,
      });
      if (requestId !== requestSequence.current) return;
      const items = Array.isArray(data) ? data : [];
      setTickets(items);
      loadedCountRef.current = items.length;
      setHasMore(items.length >= limit);
    } catch (error) {
      if (requestId === requestSequence.current && !preserveLoaded) {
        setHasMore(false);
        setLoadError(error instanceof Error ? error.message : 'Unable to load your support tickets.');
      }
    } finally {
      if (requestId === requestSequence.current && !preserveLoaded) setLoading(false);
    }
  }, [buildListFilters, sessionStatus, tenantId]);

  const loadMoreTickets = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    const requestId = requestSequence.current;
    const offset = loadedCountRef.current;
    setLoadingMore(true);
    setLoadMoreError('');
    try {
      const data = await supportApi.list(undefined, {
        ...buildListFilters(),
        limit: BATCH_SIZE,
        offset,
      });
      if (requestId !== requestSequence.current) return;
      const items = Array.isArray(data) ? data : [];
      setTickets((current) => {
        const seen = new Set(current.map((ticket) => ticket.id));
        const next = [...current, ...items.filter((ticket) => !seen.has(ticket.id))];
        loadedCountRef.current = next.length;
        return next;
      });
      setHasMore(items.length >= BATCH_SIZE);
    } catch (error) {
      if (requestId === requestSequence.current) {
        setLoadMoreError(error instanceof Error ? error.message : 'Unable to load more support tickets.');
      }
    } finally {
      if (requestId === requestSequence.current) setLoadingMore(false);
    }
  }, [buildListFilters, hasMore, loading, loadingMore]);

  const sentinelRef = useInfiniteScroll({
    enabled: !loading && !loadingMore && hasMore && !loadError && !loadMoreError,
    onLoadMore: () => {
      void loadMoreTickets();
    },
  });

  const loadSafetyAlerts = useCallback(async (preserveLoaded = false) => {
    if (isEmployee || sessionStatus !== 'ready' || !tenantId) {
      setSosAlerts([]);
      setSosLoading(false);
      return;
    }
    if (!preserveLoaded) setSosLoading(true);
    try {
      const alerts = await safetyApi.alerts(tenantId);
      setSosAlerts(
        (Array.isArray(alerts) ? alerts : []).slice().sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
      );
    } catch {
      setSosAlerts([]);
    } finally {
      if (!preserveLoaded) setSosLoading(false);
    }
  }, [isEmployee, sessionStatus, tenantId]);

  useEffect(() => {
    void loadTickets();
    void loadSafetyAlerts();
    const timer = window.setInterval(() => {
      void loadTickets(true);
      void loadSafetyAlerts(true);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [loadTickets, loadSafetyAlerts]);

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  useEffect(() => {
    if (!showCreate) return;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) setCreateClosing(true);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showCreate, saving]);

  useEffect(() => {
    if (!showCreate || !employeeLookupRequested || !tenantId || isEmployee) return;
    let active = true;
    setEmployeeLoadError('');
    setEmployeesLoading(true);
    void employeeApi
      .list(tenantId, { isActive: 'true', limit: 100 })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : res?.items ?? [];
        setEmployees(list);
      })
      .catch((error) => {
        if (!active) return;
        setEmployees([]);
        setEmployeeLoadError(error instanceof Error ? error.message : 'Unable to load employees.');
      })
      .finally(() => {
        if (active) setEmployeesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showCreate, tenantId, isEmployee, employeeLoadAttempt, employeeLookupRequested]);

  useEffect(() => {
    if (!showCreate) {
      setEmployeeId('');
      setTitle('');
      setDescription('');
      setFiles([]);
      setFileError('');
      setSubmitError('');
      setEmployees([]);
      setEmployeeLoadError('');
      setEmployeesLoading(false);
      setEmployeeLookupRequested(false);
    }
  }, [showCreate]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tickets.filter((ticket) => {
      const matchesSearch = !query || ticket.ticketNumber.toLowerCase().includes(query) || ticket.subject.toLowerCase().includes(query);
      const created = new Date(ticket.createdAt).getTime();
      const matchesFrom = !dateFrom || created >= new Date(`${dateFrom}T00:00:00`).getTime();
      const matchesTo = !dateTo || created <= new Date(`${dateTo}T23:59:59`).getTime();
      return matchesSearch
        && (!statusFilter || ticketStatusGroup(ticket.status) === statusFilter)
        && (!priorityFilter || ticket.priority === priorityFilter)
        && (!categoryFilter || ticket.category === categoryFilter)
        && matchesFrom
        && matchesTo;
    });
  }, [tickets, search, statusFilter, priorityFilter, categoryFilter, dateFrom, dateTo]);

  const filteredAlerts = useMemo(() => {
    if (typeFilter === 'TICKET') return [];
    const query = search.trim().toLowerCase();
    const hasTicketOnlyFilters = Boolean(priorityFilter || categoryFilter);
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;
    const createdTime = (alert: SosAlert) => new Date(alert.createdAt).getTime();

    return sosAlerts.filter((alert) => {
      if (hasTicketOnlyFilters) return false;
      if (statusFilter && sosStatusGroup(alert.status) !== statusFilter) return false;
      const created = createdTime(alert);
      if (fromTime !== null && created < fromTime) return false;
      if (toTime !== null && created > toTime) return false;
      if (!query) return true;
      const route = alert.route;
      const haystack = [
        alert.id,
        `sos-${alert.id.slice(0, 8)}`,
        alert.triggeredByRole,
        sosStatusGroup(alert.status),
        'sos alert',
        route?.driver?.fullName,
        route?.driver?.phone,
        route?.office?.name,
        route?.direction,
        route?.shiftDate,
        route?.shiftTime,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }, [sosAlerts, typeFilter, statusFilter, search, priorityFilter, categoryFilter, dateFrom, dateTo]);

  const mergedRecords = useMemo<UnifiedSupportRecord[]>(() => {
    const ticketRecords: UnifiedSupportRecord[] = (!typeFilter || typeFilter === 'TICKET')
      ? filtered.map((ticket) => ({
          key: `ticket-${ticket.id}`,
          type: 'TICKET' as const,
          reference: ticket.ticketNumber,
          title: ticket.subject,
          detail: ticket.description,
          contextLabel: [pretty(ticket.category), pretty(ticket.priority)].filter(Boolean).join(' · '),
          raisedAt: ticket.createdAt,
          statusGroup: ticketStatusGroup(ticket.status),
          sortAt: new Date(ticket.updatedAt || ticket.createdAt).getTime() || 0,
          ticket,
        }))
      : [];
    const alertRecords: UnifiedSupportRecord[] = filteredAlerts.map((alert) => ({
        key: `alert-${alert.id}`,
        type: 'SOS_ALERT',
        reference: `SOS-${alert.id.slice(0, 8).toUpperCase()}`,
        title: 'SOS alert',
        detail: sosRouteLabel(alert),
        contextLabel: [
          alert.triggeredByRole ? pretty(alert.triggeredByRole) : null,
          alert.autoEscalated ? 'Auto-escalated' : null,
        ].filter(Boolean).join(' · ') || 'Safety alert',
        raisedAt: alert.createdAt,
        statusGroup: sosStatusGroup(alert.status),
        sortAt: (new Date(alert.resolvedAt || alert.createdAt).getTime() || 0),
        alert,
      }));
    return [...ticketRecords, ...alertRecords].sort((a, b) => b.sortAt - a.sortAt);
  }, [filtered, filteredAlerts, typeFilter]);

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('');
    setStatusFilter('');
    setPriorityFilter('');
    setCategoryFilter('');
    setDateFrom('');
    setDateTo('');
  };

  const validateFiles = (selectedFiles: File[], existing: File[] = []) => {
    const combined = [...existing, ...selectedFiles];
    if (combined.length > 5) return 'Attach no more than 5 images.';
    if (combined.some((file) => !ALLOWED_IMAGE_TYPES.includes(file.type))) return 'Only JPG, JPEG, PNG and WEBP images are allowed.';
    if (combined.some((file) => file.size > MAX_FILE_BYTES)) return 'Each image must be 5 MB or smaller.';
    return '';
  };

  const acceptFiles = (incoming: FileList | null, target: 'create' | 'reply') => {
    const selectedFiles = Array.from(incoming ?? []);
    const existing = target === 'create' ? files : replyFiles;
    const error = validateFiles(selectedFiles, existing);
    if (target === 'create') {
      setFileError(error);
      if (!error) setFiles([...existing, ...selectedFiles]);
    } else {
      setReplyError(error);
      if (!error) setReplyFiles([...existing, ...selectedFiles]);
    }
  };

  const removeCreateFile = (index: number) => {
    const next = files.filter((_, itemIndex) => itemIndex !== index);
    setFiles(next);
    setFileError(validateFiles([], next));
  };

  const closeCreateTicket = () => {
    if (!saving) setCreateClosing(true);
  };

  const submitTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitError('');
    if (title.trim().length === 0 || description.trim().length === 0) {
      setSubmitError('Title and description are required.');
      return;
    }
    if (!tenantId) {
      setSubmitError('Your company account is not available. Please sign in again.');
      return;
    }
    setSaving(true);
    try {
      await supportApi.create(tenantId, {
        employeeId: isEmployee ? undefined : employeeId || undefined,
        subject: title.trim(),
        category: 'GENERAL_SUPPORT',
        priority: 'MEDIUM',
        description: description.trim(),
      }, files);
      setNotice({ kind: 'success', message: 'Your support ticket was created.' });
      setCreateClosing(true);
      setEmployeeId('');
      setTitle('');
      setDescription('');
      setFiles([]);
      setFileError('');
      setSubmitError('');
      await loadTickets();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not create ticket. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const openTicket = async (ticket: SupportTicket) => {
    setSelected(ticket);
    setSelectedMessages([]);
    try {
      const [detail, messages] = await Promise.all([
        supportApi.get(ticket.id),
        supportApi.listMessages(ticket.id).catch(() => [] as CorporateTicketMessage[]),
      ]);
      setSelected(detail);
      setSelectedMessages(messages);
      void supportApi.markMessagesRead(detail.id)
        .then(() => setTickets((current) => current.map((item) => item.id === detail.id ? { ...item, unreadForCorporate: false } : item)))
        .catch(() => {});
    } catch (error) {
      setNotice({ kind: 'error', message: error instanceof Error ? error.message : 'Unable to load ticket details.' });
    }
  };

  const submitReply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || !reply.trim()) return;
    setReplying(true);
    try {
      const updated = await supportApi.reply(selected.id, reply.trim(), replyFiles);
      setSelected(updated);
      setReply('');
      setReplyFiles([]);
      setReplyError('');
      const refreshedMessages = await supportApi.listMessages(updated.id).catch(() => selectedMessages);
      setSelectedMessages(refreshedMessages);
      await loadTickets();
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : 'Unable to send reply.');
    } finally {
      setReplying(false);
    }
  };

  const reopenTicket = async () => {
    if (!selected) return;
    try {
      setSelected(await supportApi.reopen(selected.id));
      setNotice({ kind: 'success', message: 'Ticket reopened.' });
      await loadTickets();
    } catch (error) {
      setNotice({ kind: 'error', message: error instanceof Error ? error.message : 'Unable to reopen ticket.' });
    }
  };

  const closeSelected = () => {
    setSelected(null);
    setSelectedMessages([]);
  };

  // Notification deep link: ?ticket=<id> opens the ticket drawer, fetching the
  // ticket directly when it is not in the currently loaded page of results.
  const deepLinkHandledRef = useRef(false);
  useEffect(() => {
    if (deepLinkHandledRef.current || loading) return;
    const ticketParam = new URLSearchParams(window.location.search).get('ticket');
    if (!ticketParam) {
      deepLinkHandledRef.current = true;
      return;
    }
    deepLinkHandledRef.current = true;
    const fromList = tickets.find((ticket) => ticket.id === ticketParam);
    if (fromList) {
      void openTicket(fromList);
      return;
    }
    void supportApi
      .get(ticketParam)
      .then((detail) => openTicket(detail))
      .catch(() =>
        setNotice({ kind: 'error', message: 'The linked support ticket could not be opened.' }),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, tickets]);

  const activeFilters = [typeFilter, statusFilter, priorityFilter, categoryFilter, dateFrom, dateTo, search.trim()].filter(Boolean).length;
  const selectedTimeline = selected ? buildTicketTimeline(selected, selectedMessages) : [];
  const recordSummary = useMemo(() => {
    const summary = { total: mergedRecords.length, open: 0, inProgress: 0, resolved: 0 };
    mergedRecords.forEach((record) => {
      if (record.statusGroup === 'Open') summary.open += 1;
      else if (record.statusGroup === 'In Progress') summary.inProgress += 1;
      else summary.resolved += 1;
    });
    return summary;
  }, [mergedRecords]);

  return (
    <main className={styles.page}>
      <header className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <div className={styles.pageEyebrow}>TRANSPORTATION <span>/</span> SUPPORT</div>
          <div className={styles.pageTitleRow}>
            <span className={styles.pageIcon}><LifeBuoy size={20} /></span>
            <h1>Support</h1>
          </div>
          <p>Raise a request and track updates from your support team.</p>
        </div>
        <button type="button" onClick={() => { setCreateClosing(false); setShowCreate(true); }} className={styles.raiseButton}>
          <Plus size={16} /> Raise a Ticket
        </button>
      </header>

      <section className="cu-summary-grid" aria-label="Support request summary">
        <MetricCard label="Total Requests" value={recordSummary.total} loading={loading || sosLoading} icon={<Ticket size={18} />} highlightColor="var(--brand-primary)" />
        <MetricCard label="Open" value={recordSummary.open} loading={loading || sosLoading} icon={<AlertCircle size={18} />} highlightColor="var(--color-warning)" />
        <MetricCard label="In Progress" value={recordSummary.inProgress} loading={loading || sosLoading} icon={<Clock size={18} />} highlightColor="var(--color-info)" />
        <MetricCard label="Resolved / Closed" value={recordSummary.resolved} loading={loading || sosLoading} icon={<CheckCircle2 size={18} />} highlightColor="var(--color-success)" />
      </section>

      {notice && (
        <div role="status" style={{
          padding: '11px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          borderRadius: 8, background: notice.kind === 'success' ? '#edf8f1' : '#fff1f0',
          color: notice.kind === 'success' ? '#237548' : '#a0342b', fontSize: 13,
        }}>
          <span>{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notification" style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer' }}><X size={15} /></button>
        </div>
      )}

      <section className={styles.ticketPanel} aria-labelledby="support-requests-heading">
        <div className={styles.ticketPanelHeader}>
          <div className={styles.panelTitle}>
            <div className={styles.panelTitleIcon}><LifeBuoy size={17} /></div>
            <div>
              <h2 id="support-requests-heading">Support requests</h2>
              <p>Support tickets and SOS alerts in one place.</p>
            </div>
          </div>
          <div className={styles.panelCount}>{loading || sosLoading ? 'Loading…' : `${mergedRecords.length} ${mergedRecords.length === 1 ? 'record' : 'records'}`}</div>
        </div>
        <div className={styles.filters}>
          <div className={styles.searchBox}><Search size={15} aria-hidden="true" /><input aria-label="Search requests" placeholder="Search tickets, alerts, routes or people" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <select aria-label="Filter by request type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} style={controlStyle}><option value="">All types</option><option value="SOS_ALERT">SOS Alert</option><option value="TICKET">Support Ticket</option></select>
          <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} style={controlStyle}><option value="">All statuses</option>{STATUSES.map((status) => <option key={status} value={status}>{pretty(status)}</option>)}</select>
          <select aria-label="Filter by priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)} style={controlStyle}><option value="">All priorities</option>{PRIORITIES.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select>
          <select aria-label="Filter by category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} style={controlStyle}><option value="">All categories</option>{CATEGORIES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>
          <label className={styles.dateFilter}>
              <span>From</span>
              <input
                aria-label="Created from"
                type="date"
                value={dateFrom}
                onChange={(event) => setDateFrom(event.target.value)}
                style={{ border: 0, background: 'transparent', color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', minWidth: 0 }}
              />
          </label>
          <label className={styles.dateFilter}>
              <span>To</span>
              <input
                aria-label="Created to"
                type="date"
                value={dateTo}
                onChange={(event) => setDateTo(event.target.value)}
                style={{ border: 0, background: 'transparent', color: 'var(--text-primary)', fontSize: 13, outline: 'none', width: '100%', minWidth: 0 }}
              />
          </label>
          {activeFilters > 0 && <button type="button" onClick={clearFilters} className={styles.clearFilters}>Clear filters ({activeFilters})</button>}
        </div>

        {loadError ? (
          <div role="alert" style={{ textAlign: 'center', padding: 44, color: 'var(--text-secondary)' }}>
            <AlertCircle size={22} style={{ color: '#b5473c' }} /><p>{loadError}</p><button type="button" onClick={() => void loadTickets()} style={{ border: 0, background: 'none', color: 'var(--support-accent-variant-3)', fontWeight: 650, cursor: 'pointer' }}>Retry</button>
          </div>
        ) : loading || sosLoading ? (
          <div style={{ padding: 20 }}>
            <ContentLoadingSkeleton kind="table" count={6} label="Loading support requests…" />
          </div>
        ) : mergedRecords.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyStateIcon}><LifeBuoy size={22} /></span>
            <h3>{activeFilters > 0 ? 'No requests match your filters' : 'No requests yet'}</h3>
            <p>{activeFilters > 0
              ? 'Try adjusting your search or filters to find a request.'
              : 'Create a support request and your team will follow up here.'}</p>
            {activeFilters > 0 ? (
              <button type="button" onClick={clearFilters} className={styles.emptyStateButton}>Clear filters</button>
            ) : (
              <button type="button" onClick={() => { setCreateClosing(false); setShowCreate(true); }} className={styles.emptyStateButton}>
                <Plus size={15} /> Raise your first ticket
              </button>
            )}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.ticketTable}>
              <colgroup>
                <col style={{ width: 130 }} />
                <col />
                <col style={{ width: 170 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 60 }} />
              </colgroup>
              <thead><tr style={{ background: 'var(--bg-surface-muted)', color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em' }}>
                {['Type', 'Request', 'Context', 'Status', 'Reported', ''].map((head) => <th key={head} style={{ padding: '11px 12px', fontWeight: 650, whiteSpace: 'nowrap', textAlign: 'center' }}>{head}</th>)}
              </tr></thead>
              <tbody>{mergedRecords.map((record) => {
                const ticket = record.ticket;
                const alert = record.alert;
                const unread = ticket?.unreadForCorporate === true;
                const openRecord = () => {
                  if (ticket) void openTicket(ticket);
                  else if (alert) setSelectedAlert(alert);
                };
                return (
                  <tr key={record.key} onClick={openRecord} style={{ borderTop: '1px solid var(--border-color)', cursor: 'pointer' }}>
                    <td style={{ padding: '12px', textAlign: 'center' }}><RecordTypeBadge type={record.type} /></td>
                    <td style={{ padding: '12px', minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ color: 'var(--support-accent-variant-3)', fontWeight: 700, fontSize: 12, whiteSpace: 'nowrap' }}>{record.reference}</span>
                        {unread && <span role="status" aria-label="Unread ticket updates" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--color-danger, #dc2626)', flexShrink: 0 }} />}
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{record.title}</div>
                      <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{record.detail}</div>
                    </td>
                    <td style={{ padding: '12px', color: 'var(--text-secondary)', fontSize: 12, textAlign: 'center' }}>{record.contextLabel || '—'}</td>
                    <td style={{ padding: '12px', textAlign: 'center' }}><UnifiedStatusBadge status={record.statusGroup} /></td>
                    <td style={{ padding: '12px', color: 'var(--text-secondary)', fontSize: 12, whiteSpace: 'nowrap', textAlign: 'center' }}>{formatDate(record.raisedAt)}</td>
                    <td style={{ padding: '12px', textAlign: 'center' }}>
                      <button
                        type="button"
                        title={ticket ? 'View ticket' : 'View alert'}
                        aria-label={`View ${record.reference}${unread ? ' with unread updates' : ''}`}
                        onClick={(event) => { event.stopPropagation(); openRecord(); }}
                        style={{ position: 'relative', display: 'inline-flex', border: '1px solid var(--border-color)', borderRadius: 6, padding: 6, background: 'var(--bg-surface)', color: 'var(--text-secondary)', cursor: 'pointer' }}
                      >
                        <Eye size={15} />
                        {unread && <span role="status" aria-label="Unread ticket updates" style={{ position: 'absolute', top: 3, right: 3, width: 8, height: 8, border: '2px solid var(--bg-surface)', borderRadius: '50%', background: 'var(--color-danger, #dc2626)' }} />}
                      </button>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
        {!loading && !sosLoading && !loadError && (!typeFilter || typeFilter === 'TICKET') && (
          <LazyScrollSentinel
            sentinelRef={sentinelRef}
            hasMore={hasMore}
            loadingMore={loadingMore}
            error={loadMoreError}
            onRetry={() => void loadMoreTickets()}
            label="Loading more tickets…"
          />
        )}
      </section>

      {showCreate && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCreateTicket(); }} className={`${styles.overlay} ${createClosing ? styles.overlayClosing : ''}`}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-ticket-title"
            className={`${styles.drawer} ${createClosing ? styles.drawerClosing : ''}`}
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget && createClosing) {
                setShowCreate(false);
                setCreateClosing(false);
              }
            }}
          >
            <header className={styles.header}>
              <div>
                <div className={styles.eyebrow}>SUPPORT REQUEST</div>
                <h2 id="create-ticket-title" className={styles.title}>Raise a Ticket</h2>
                <p className={styles.subtitle}>Tell us what you need help with.</p>
              </div>
              <button type="button" aria-label="Close" disabled={saving} onClick={closeCreateTicket} className={styles.closeButton}><X size={20} /></button>
            </header>
            <form onSubmit={submitTicket} className={styles.form}>
              <div className={styles.formBody}>
                {!isEmployee && (
                  <div className={styles.field}>
                    <label htmlFor="affected-employee" style={labelStyle}>
                      Affected employee <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional for company-wide issues)</span>
                    </label>
                    <select
                      id="affected-employee"
                      value={employeeId}
                      onFocus={() => setEmployeeLookupRequested(true)}
                      onChange={(event) => setEmployeeId(event.target.value)}
                      className={styles.control}
                    >
                      <option value="">Company-wide ticket (not tied to an employee)</option>
                      {employeesLoading && <option value="" disabled>Loading employees…</option>}
                      {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.employeeCode}</option>)}
                    </select>
                    {employeeLoadError ? (
                      <div role="alert" className={styles.employeeLookupNotice}>
                        <span>Employee options could not be loaded. Retry, or leave this blank for a company-wide ticket.</span>
                        <div className={styles.employeeLookupActions}>
                          <button
                            type="button"
                            disabled={employeesLoading}
                            onClick={() => setEmployeeLoadAttempt((attempt) => attempt + 1)}
                          >
                            {employeesLoading ? 'Retrying…' : 'Retry'}
                          </button>
                          <details>
                            <summary>Error details</summary>
                            <p>{employeeLoadError}</p>
                          </details>
                        </div>
                      </div>
                    ) : employeeLookupRequested && !employeesLoading && employees.length === 0 ? (
                      <p className={styles.employeeEmptyHint}>No active employees found. Leave blank for a company-wide ticket.</p>
                    ) : null}
                  </div>
                )}
                <label className={styles.field}><span style={labelStyle}>Ticket title <b className={styles.required}>*</b></span><input required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Briefly describe the issue" className={styles.control} /><span className={styles.counter}>{title.length}/200</span></label>
                <label className={styles.field}><span style={labelStyle}>Description <b className={styles.required}>*</b></span><textarea required maxLength={10000} rows={6} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Add relevant details so our team can help you faster." className={`${styles.control} ${styles.description}`} /><span className={styles.counter}>{description.length}/10,000</span></label>
                <div className={styles.attachments}>
                  <span style={labelStyle}>Images or screenshots <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(up to 5, 5 MB each)</span></span>
                  <input id="create-ticket-images" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple className={styles.fileInput} onChange={(event) => { acceptFiles(event.target.files, 'create'); event.target.value = ''; }} />
                  <label htmlFor="create-ticket-images" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); acceptFiles(event.dataTransfer.files, 'create'); }} className={styles.dropzone}>
                    <Paperclip size={16} /> Choose or drop images
                  </label>
                  {fileError && <p role="alert" className={styles.validation}>{fileError}</p>}
                  <div className={styles.previewRow}>
                    {files.map((file, index) => <div key={`${file.name}-${index}`} className={styles.previewItem}>
                      <div className={styles.previewImageWrap}><img src={previews[index]} alt={file.name} className={styles.previewImage} /><button type="button" aria-label={`Remove ${file.name}`} onClick={() => removeCreateFile(index)} className={styles.removeFile}><X size={12} /></button></div>
                      <span className={styles.fileName} title={file.name}>{file.name}</span>
                    </div>)}
                    {files.length < 5 && <label htmlFor="create-ticket-images" className={styles.addImage} aria-label="Add another image"><Plus size={18} /></label>}
                  </div>
                </div>
                {submitError && <p role="alert" className={styles.validation}>{submitError}</p>}
              </div>
              <footer className={styles.footer}><button type="button" disabled={saving} onClick={closeCreateTicket} className={styles.cancelButton}>Cancel</button><button type="submit" disabled={saving || !!fileError} className={styles.submitButton}>{saving ? 'Submitting…' : 'Submit Ticket'}</button></footer>
            </form>
          </section>
        </div>
      )}

      {selected && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeSelected(); }} style={overlayStyle}>
          <section role="dialog" aria-modal="true" aria-labelledby="ticket-detail-title" style={drawerStyle}>
            <div style={drawerHeaderStyle}><div><div style={eyebrowStyle}>{selected.ticketNumber}</div><h2 id="ticket-detail-title" style={drawerTitleStyle}>{selected.subject}</h2><div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}><StatusBadge status={selected.status} /><span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 5, background: '#f1efff', color: selected.priority === 'CRITICAL' || selected.priority === 'HIGH' ? '#a13f38' : 'var(--support-accent-variant-3)', fontSize: 11, fontWeight: 700 }}><Flag size={11} /> {pretty(selected.priority)} priority</span></div></div><button type="button" aria-label="Close" onClick={closeSelected} style={iconButton}><X size={18} /></button></div>
            <div style={{ padding: 20, overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 11, color: 'var(--text-muted)' }}>
                <span>Category: <strong style={{ color: 'var(--text-secondary)', fontWeight: 650 }}>{pretty(selected.category)}</strong></span>
                <span>Created: <strong style={{ color: 'var(--text-secondary)', fontWeight: 650 }}>{formatDate(selected.createdAt)}</strong></span>
                <span>Assigned team: <strong style={{ color: 'var(--text-secondary)', fontWeight: 650 }}>{selected.assignedTeam || '—'}</strong></span>
                <span>Employee: <strong style={{ color: 'var(--text-secondary)', fontWeight: 650 }}>{selected.employee?.fullName || 'Company-wide'}</strong></span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                <DrawerInfoCard icon={UserRound} label="Raised by" value={userLabel(selected.raisedByUser)} />
                <DrawerInfoCard icon={Clock} label="Last updated" value={formatDate(selected.updatedAt)} />
                <DrawerInfoCard icon={Timer} label="Target SLA" value={selected.slaMinutes ? `${selected.slaMinutes} minutes` : '—'} />
                <DrawerInfoCard icon={CheckCircle2} label="Resolved by" value={userLabel(selected.resolvedByUser)} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                {selected.employee && (
                  <section style={infoCardStyle}>
                    <h3 style={infoCardTitleStyle}><Users size={13} /> Employee</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 12px' }}>
                      <DetailField label="Name" value={selected.employee.fullName} />
                      <DetailField label="Employee ID" value={selected.employee.employeeCode || '—'} />
                      <DetailField label="Phone" value={selected.employee.phoneNumber || selected.employee.phone || '—'} />
                      <DetailField label="Email" value={selected.employee.email || '—'} />
                    </div>
                  </section>
                )}
                {(selected.routeId || selected.stopId || selected.driver) && (
                  <section style={infoCardStyle}>
                    <h3 style={infoCardTitleStyle}><CarFront size={13} /> Linked trip</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <DetailField label="Route" value={routeLabel(selected)} />
                      <DetailField label="Stop" value={stopLabel(selected)} />
                      <DetailField label="Driver" value={driverLabel(selected)} />
                      <DetailField label="Driver contact" value={driverContact(selected)} />
                      <DetailField label="Stop timing" value={stopTiming(selected)} />
                    </div>
                  </section>
                )}
              </div>

              <section style={whiteCardStyle}>
                <h3 style={sectionTitleStyle}>Description</h3>
                <p style={{ whiteSpace: 'pre-wrap', color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.6, margin: 0 }}>{selected.description}</p>
              </section>
              {selected.resolutionNotes && (
                <section style={whiteCardStyle}>
                  <h3 style={sectionTitleStyle}>Resolution</h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: 0, whiteSpace: 'pre-wrap' }}>{selected.resolutionNotes}</p>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>
                    {selected.resolvedAt && <span>Resolved at: {formatDate(selected.resolvedAt)}</span>}
                    {selected.resolvedByUser && <span>Resolved by: {userLabel(selected.resolvedByUser)}</span>}
                  </div>
                </section>
              )}
              {!!selected.attachments?.length && (
                <section style={whiteCardStyle}>
                  <h3 style={sectionTitleStyle}>Attachments</h3>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>{selected.attachments.map((attachment) => <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer" style={{ color: 'var(--support-accent-variant-3)' }}><img src={attachment.url} alt={attachment.fileName} style={{ width: 100, height: 80, objectFit: 'cover', border: '1px solid var(--border-color)', borderRadius: 7 }} /></a>)}</div>
                </section>
              )}
              <section style={whiteCardStyle}>
                <h3 style={sectionTitleStyle}>Activity &amp; replies</h3>
                {selectedTimeline.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)', fontSize: 12, margin: 0 }}>No updates yet.</p>
                ) : (
                  <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {selectedTimeline.map((entry, index) => {
                      const meta = timelineEntryMeta(entry);
                      const TimelineIcon = meta.icon;
                      const isLast = index === selectedTimeline.length - 1;
                      return (
                        <li key={`${entry.kind}-${entry.id}`} style={{ display: 'flex', gap: 10 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 26, flexShrink: 0 }}>
                            <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: meta.bg, color: meta.fg, flexShrink: 0 }}>
                              <TimelineIcon size={13} />
                            </span>
                            {!isLast && <span style={{ width: 2, flex: 1, minHeight: 14, background: '#ece7fb', margin: '3px 0' }} />}
                          </div>
                          <div style={{ flex: 1, minWidth: 0, paddingBottom: isLast ? 0 : 14 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                              <span style={{ fontSize: 12, fontWeight: 700, color: entry.kind === 'reply' ? 'var(--support-accent-variant-3)' : 'var(--text-primary)' }}>{entry.sender}</span>
                              <span style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatDate(entry.createdAt)}</span>
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-wrap', marginTop: 2 }}>{entry.message}</div>
                            {entry.detail && <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>{entry.detail}</div>}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
              {selected.status === 'RESOLVED' && <button type="button" onClick={() => void reopenTicket()} style={{ ...secondaryButton, display: 'inline-flex', alignItems: 'center', gap: 7, alignSelf: 'flex-start' }}><RotateCcw size={14} /> Reopen ticket</button>}
              {!['CLOSED'].includes(selected.status) && <form onSubmit={submitReply} style={whiteCardStyle}>
                <label><span style={labelStyle}>Reply to support <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({reply.length}/1,000)</span></span><textarea maxLength={1000} rows={3} value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Write a reply…" style={{ ...controlStyle, resize: 'vertical' }} /></label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 9 }}>
                  <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--support-accent-variant-3)', fontSize: 12, cursor: 'pointer' }}><Paperclip size={14} /> Attach images<input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple hidden onChange={(event) => { acceptFiles(event.target.files, 'reply'); event.target.value = ''; }} /></label>
                  {replyFiles.map((file, index) => <span key={`${file.name}-${index}`} style={{ fontSize: 11, color: 'var(--text-muted)' }}>{file.name}<button type="button" onClick={() => setReplyFiles((items) => items.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${file.name}`} style={{ border: 0, background: 'none', cursor: 'pointer' }}><X size={11} /></button></span>)}
                  <button type="submit" disabled={replying || !reply.trim() || !!replyError} style={{ ...primaryButton, marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7 }}><Send size={14} />{replying ? 'Sending…' : 'Send reply'}</button>
                </div>
                {replyError && <p role="alert" style={validationStyle}>{replyError}</p>}
              </form>}
            </div>
          </section>
        </div>
      )}

      {selectedAlert && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedAlert(null); }} style={overlayStyle}>
          <section role="dialog" aria-modal="true" aria-labelledby="alert-detail-title" style={drawerStyle}>
            <div style={drawerHeaderStyle}>
              <div>
                <div style={eyebrowStyle}>{`SOS-${selectedAlert.id.slice(0, 8).toUpperCase()}`}</div>
                <h2 id="alert-detail-title" style={drawerTitleStyle}>
                  SOS alert
                </h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <RecordTypeBadge type="SOS_ALERT" />
                  <UnifiedStatusBadge status={sosStatusGroup(selectedAlert.status)} />
                  {selectedAlert.autoEscalated && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 5, background: '#fef2f2', color: '#a13f38', fontSize: 11, fontWeight: 700 }}>
                      Auto-escalated · Level {selectedAlert.escalationLevel ?? 0}
                    </span>
                  )}
                </div>
              </div>
              <button type="button" aria-label="Close" onClick={() => setSelectedAlert(null)} style={iconButton}><X size={18} /></button>
            </div>
            <div style={{ padding: 20, overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                <DrawerInfoCard icon={UserRound} label="Triggered by" value={selectedAlert.triggeredByRole ? pretty(selectedAlert.triggeredByRole) : '—'} />
                <DrawerInfoCard icon={Clock} label="Reported" value={formatDate(selectedAlert.createdAt)} />
                <DrawerInfoCard icon={CheckCircle2} label="Acknowledged" value={formatDate(selectedAlert.acknowledgedAt)} />
                <DrawerInfoCard icon={Timer} label="Escalated" value={formatDate(selectedAlert.escalatedAt)} />
                <DrawerInfoCard icon={CheckCircle2} label="Resolved" value={formatDate(selectedAlert.resolvedAt)} />
                <DrawerInfoCard icon={CarFront} label="Route / Trip" value={sosRouteLabel(selectedAlert)} />
              </div>

              <section style={whiteCardStyle}>
                <h3 style={sectionTitleStyle}>Location</h3>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 12, color: 'var(--text-secondary)' }}>
                  <span>Coordinates: <strong style={{ color: 'var(--text-primary)', fontWeight: 650 }}>{selectedAlert.latitude}, {selectedAlert.longitude}</strong></span>
                  {selectedAlert.stopId && <span>Stop: <strong style={{ color: 'var(--text-primary)', fontWeight: 650 }}>{selectedAlert.stopId}</strong></span>}
                </div>
              </section>

              {selectedAlert.resolutionNotes && (
                <section style={whiteCardStyle}>
                  <h3 style={sectionTitleStyle}>Resolution</h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: 0, whiteSpace: 'pre-wrap' }}>{selectedAlert.resolutionNotes}</p>
                </section>
              )}

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Link
                  href={`/safety/${selectedAlert.id}?id=${selectedAlert.id}`}
                  style={{ ...primaryButton, display: 'inline-flex', alignItems: 'center', gap: 7, textDecoration: 'none' }}
                >
                  <Eye size={14} /> Open Safety Dossier
                </Link>
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return <div><div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 650 }}>{label}</div><div style={{ marginTop: 4, color: 'var(--text-primary)', fontSize: 12, overflowWrap: 'anywhere' }}>{value}</div></div>;
}

function DrawerInfoCard({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div style={infoMiniCardStyle}>
      <span style={infoMiniIconWrapStyle}><Icon size={14} /></span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 650 }}>{label}</div>
        <div style={{ marginTop: 3, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{value}</div>
      </div>
    </div>
  );
}

const overlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, zIndex: 100, display: 'flex', justifyContent: 'flex-end', background: 'rgba(15, 23, 42, .38)' };
const drawerStyle: React.CSSProperties = { width: 'min(560px, 100vw)', height: '100%', background: 'var(--bg-surface)', boxShadow: '-12px 0 32px rgba(20, 24, 40, .12)', display: 'flex', flexDirection: 'column' };
const drawerHeaderStyle: React.CSSProperties = { padding: '22px 22px 18px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', gap: 16, flexShrink: 0 };
const drawerTitleStyle: React.CSSProperties = { margin: '4px 0 0', color: 'var(--text-primary)', fontSize: 20, fontWeight: 700 };
const eyebrowStyle: React.CSSProperties = { color: 'var(--support-accent-variant-4)', fontWeight: 700, fontSize: 10, letterSpacing: '.08em' };
const iconButton: React.CSSProperties = { display: 'inline-flex', justifyContent: 'center', alignItems: 'center', width: 32, height: 32, padding: 0, border: '1px solid var(--border-color)', borderRadius: 7, background: 'var(--bg-surface)', color: 'var(--text-secondary)', cursor: 'pointer' };
const secondaryButton: React.CSSProperties = { minHeight: 36, padding: '0 12px', border: '1px solid var(--border-color)', borderRadius: 7, background: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' };
const primaryButton: React.CSSProperties = { minHeight: 36, padding: '0 13px', border: 0, borderRadius: 7, background: 'var(--support-accent-variant-3)', color: '#fff', fontSize: 12, fontWeight: 650, cursor: 'pointer' };
const validationStyle: React.CSSProperties = { color: '#a0342b', fontSize: 11, margin: '6px 0 0' };
const sectionTitleStyle: React.CSSProperties = { margin: '0 0 10px', color: 'var(--text-primary)', fontSize: 13, fontWeight: 700 };
const infoCardStyle: React.CSSProperties = { background: '#f7f5ff', border: '1px solid #ece7fb', borderRadius: 10, padding: '12px 14px' };
const infoCardTitleStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, margin: '0 0 8px', color: 'var(--support-accent-variant-3)', fontSize: 11, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase' };
const whiteCardStyle: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '14px 16px' };
const infoMiniCardStyle: React.CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 10, background: '#f7f5ff', border: '1px solid #ece7fb', borderRadius: 10, padding: '10px 12px' };
const infoMiniIconWrapStyle: React.CSSProperties = { width: 28, height: 28, borderRadius: 8, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#ece7fb', color: 'var(--support-accent-variant-3)', flexShrink: 0 };
