'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock3,
  FileText,
  MapPin,
  Search,
  ShieldAlert,
  UserRound,
  X,
  XCircle,
} from 'lucide-react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { MetricCard } from '../../../components/common/Cards/MetricCard';
import { managerRequestsApi, noShowReactivationApi } from '../../../lib/api/corporate';
import type { CorporateManagerRequest, NoShowReactivationRequest } from '../../../lib/api/types';
import { useSession } from '../../../lib/auth/SessionContext';

type RequestCategory = 'ALL' | 'ADDRESS_CHANGE' | 'NO_SHOW_REACTIVATION';
type RequestStatus = 'ALL' | CorporateManagerRequest['status'] | NoShowReactivationRequest['status'];
type Decision = 'APPROVE' | 'REJECT';

const CATEGORIES: Array<{ id: RequestCategory; label: string }> = [
  { id: 'ALL', label: 'All Requests' },
  { id: 'ADDRESS_CHANGE', label: 'Address Change' },
  { id: 'NO_SHOW_REACTIVATION', label: 'No-Show Reactivation' },
];

const CONTROL_STYLE: React.CSSProperties = {
  width: '100%',
  minWidth: 0,
  padding: '9px 11px',
  border: '1px solid var(--border-subtle)',
  borderRadius: 8,
  background: '#FFFFFF',
  color: 'var(--text-primary)',
  fontSize: 13,
};

const LABEL_STYLE: React.CSSProperties = {
  display: 'grid',
  gap: 6,
  color: 'var(--text-secondary)',
  fontSize: 11,
  fontWeight: 700,
};

function requestTypeLabel(type: string) {
  if (type === 'ADDRESS_CHANGE') return 'Address Change';
  if (type === 'MANUAL_TRIP') return 'Manual Trip';
  if (type === 'NO_SHOW_REACTIVATION') return 'No-Show Reactivation';
  return type;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

function StatusBadge({ status }: { status: string }) {
  const styleByStatus: Record<string, React.CSSProperties> = {
    PENDING: { color: '#A16207', background: '#FEF3C7' },
    PROCESSING: { color: '#6D28D9', background: '#F3E8FF' },
    APPROVED: { color: '#15803D', background: '#DCFCE7' },
    REJECTED: { color: '#B91C1C', background: '#FEE2E2' },
  };
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        borderRadius: 999,
        padding: '4px 9px',
        fontSize: 11,
        fontWeight: 700,
        whiteSpace: 'nowrap',
        ...(styleByStatus[status] || styleByStatus.PENDING),
      }}
    >
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

export default function ManagerUpdatesApprovalsPage() {
  const { tenantId, status: sessionStatus, can, isCorporateManager } = useSession();
  const [requests, setRequests] = useState<CorporateManagerRequest[]>([]);
  const [noShowRequests, setNoShowRequests] = useState<NoShowReactivationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [category, setCategory] = useState<RequestCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<RequestStatus>('ALL');
  const [search, setSearch] = useState('');
  const [submittedFrom, setSubmittedFrom] = useState('');
  const [submittedTo, setSubmittedTo] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [selectedNoShowRequestId, setSelectedNoShowRequestId] = useState<string | null>(null);
  const [managerRemarks, setManagerRemarks] = useState('');
  const [confirmDecision, setConfirmDecision] = useState<Decision | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    if (sessionStatus === 'loading') return;
    if (!tenantId) {
      setRequests([]);
      setNoShowRequests([]);
      setError('Sign in with a corporate account to review employee requests.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [managerRequests, pendingNoShows, approvedNoShows, rejectedNoShows] = await Promise.all([
        managerRequestsApi.list(tenantId),
        noShowReactivationApi.list('PENDING'),
        noShowReactivationApi.list('APPROVED'),
        noShowReactivationApi.list('REJECTED'),
      ]);
      setRequests(managerRequests);
      setNoShowRequests([...pendingNoShows, ...approvedNoShows, ...rejectedNoShows]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to load employee requests.');
    } finally {
      setLoading(false);
    }
  }, [sessionStatus, tenantId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const supportedRequests = useMemo(() => requests, [requests]);

  // Convert no-show requests to a unified format
  const unifiedNoShowRequests = useMemo(() => {
    return noShowRequests.map((req) => ({
      id: req.id,
      type: 'NO_SHOW_REACTIVATION' as const,
      status: req.status,
      employee: {
        fullName: req.employee.fullName,
        employeeCode: req.employee.employeeCode,
        email: req.employee.email,
        phoneNumber: req.employee.phoneNumber,
      },
      createdAt: req.submittedAt,
      explanation: req.explanation,
      noShowHistory: req.employee.routeStops,
    }));
  }, [noShowRequests]);

  const allRequests = useMemo(() => {
    return [...supportedRequests, ...unifiedNoShowRequests];
  }, [supportedRequests, unifiedNoShowRequests]);

  const summary = useMemo(
    () => ({
      pending: allRequests.filter((request) => request.status === 'PENDING' || request.status === 'PROCESSING').length,
      approved: allRequests.filter((request) => request.status === 'APPROVED').length,
      rejected: allRequests.filter((request) => request.status === 'REJECTED').length,
      noShowReactivations: unifiedNoShowRequests.filter((request) => request.status === 'PENDING').length,
    }),
    [allRequests, unifiedNoShowRequests],
  );

  const visibleRequests = useMemo(() => {
    const query = search.trim().toLowerCase();
    const statusRank = (status: string) =>
      status === 'PENDING' || status === 'PROCESSING' ? 0 : status === 'APPROVED' ? 1 : status === 'REJECTED' ? 2 : 3;
    return allRequests
      .filter((request) => {
        if (category !== 'ALL' && request.type !== category) return false;
        if (statusFilter !== 'ALL' && request.status !== statusFilter) return false;
        const submittedDate = request.createdAt.slice(0, 10);
        if (submittedFrom && submittedDate < submittedFrom) return false;
        if (submittedTo && submittedDate > submittedTo) return false;
        if (
          query &&
          ![
            request.id,
            request.employee.fullName,
            request.employee.employeeCode,
          ].some((value) => value.toLowerCase().includes(query))
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rankDiff = statusRank(a.status) - statusRank(b.status);
        if (rankDiff !== 0) return rankDiff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [category, search, statusFilter, submittedFrom, submittedTo, allRequests]);

  const selectedRequest = requests.find((request) => request.id === selectedRequestId) ?? null;
  const selectedNoShowRequest = unifiedNoShowRequests.find((request) => request.id === selectedNoShowRequestId) ?? null;
  const canReview = can('employees:write');
  const canReviewNoShow = canReview && !isCorporateManager;

  const openRequest = (request: any) => {
    if (request.type === 'NO_SHOW_REACTIVATION') {
      setSelectedNoShowRequestId(request.id);
      setSelectedRequestId(null);
    } else {
      setSelectedRequestId(request.id);
      setSelectedNoShowRequestId(null);
    }
    setManagerRemarks('');
    setConfirmDecision(null);
    setActionError(null);
  };

  const review = async (decision: Decision) => {
    if (!canReview || (selectedNoShowRequest && !canReviewNoShow)) return;
    setActionError(null);
    setSuccessMessage(null);

    // Handle No-Show Reactivation requests
    if (selectedNoShowRequest) {
      if (selectedNoShowRequest.status !== 'PENDING') return;
      setActiveRequestId(selectedNoShowRequest.id);
      try {
        const updated = await noShowReactivationApi.review(selectedNoShowRequest.id, {
          decision: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          managerNotes: managerRemarks.trim() || undefined,
        });
        setNoShowRequests((current) =>
          current.map((req) => (req.id === updated.id ? updated : req)),
        );
        setSuccessMessage(`No-show reactivation request ${decision === 'APPROVE' ? 'approved' : 'rejected'} successfully.`);
        setConfirmDecision(null);
        setSelectedNoShowRequestId(null);
      } catch (requestError) {
        setActionError(requestError instanceof Error ? requestError.message : 'Unable to review this request.');
        setConfirmDecision(null);
      } finally {
        setActiveRequestId(null);
      }
      return;
    }

    // Handle Manager Requests (Address Change, ID Unblock)
    if (!tenantId || !selectedRequest || selectedRequest.status !== 'PENDING') return;

    setActiveRequestId(selectedRequest.id);
    try {
      const updatedRequest = await managerRequestsApi.review(tenantId, selectedRequest.id, {
        decision,
        notes: managerRemarks.trim() || undefined,
      });
      setRequests((current) =>
        current.map((request) =>
          request.id === updatedRequest.id
            ? { ...request, ...updatedRequest, employee: request.employee }
            : request,
        ),
      );
      setSuccessMessage(`Request ${decision === 'APPROVE' ? 'approved' : 'rejected'} successfully.`);
      setConfirmDecision(null);
      setSelectedRequestId(null);
      try {
        setRequests(await managerRequestsApi.list(tenantId));
      } catch (refreshError) {
        setActionError(
          `The decision was recorded, but the request list could not be refreshed: ${
            refreshError instanceof Error ? refreshError.message : 'Unknown error.'
          }`,
        );
      }
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Unable to review this request.');
      setConfirmDecision(null);
    } finally {
      setActiveRequestId(null);
    }
  };

  const summaryCards: Array<{
    key: 'pending' | 'approved' | 'rejected' | 'noShow';
    label: string;
    value: number;
    icon: React.ReactNode;
    color: string;
    background: string;
    category: RequestCategory;
    status: RequestStatus;
  }> = [
    { key: 'pending', label: 'Pending Requests', value: summary.pending, icon: <Clock3 size={19} />, color: '#B7791F', background: '#FFF7E6', category: 'ALL', status: 'PENDING' },
    { key: 'approved', label: 'Approved Requests', value: summary.approved, icon: <CheckCircle2 size={19} />, color: '#15803D', background: '#ECFDF3', category: 'ALL', status: 'APPROVED' },
    { key: 'rejected', label: 'Rejected Requests', value: summary.rejected, icon: <XCircle size={19} />, color: '#B91C1C', background: '#FEF2F2', category: 'ALL', status: 'REJECTED' },
    { key: 'noShow', label: 'No-Show Reactivations', value: summary.noShowReactivations, icon: <ShieldAlert size={19} />, color: '#6D28D9', background: '#F3E8FF', category: 'NO_SHOW_REACTIVATION', status: 'PENDING' },
  ];

  const isCardActive = (card: (typeof summaryCards)[number]) =>
    category === card.category && statusFilter === card.status;

  const selectCard = (card: (typeof summaryCards)[number]) => {
    if (isCardActive(card)) {
      setCategory('ALL');
      setStatusFilter('ALL');
    } else {
      setCategory(card.category);
      setStatusFilter(card.status);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22, minWidth: 0 }}>
      <header>
        <h1 style={{ margin: 0, color: 'var(--text-primary)', fontSize: 25, fontWeight: 800, letterSpacing: '-0.025em' }}>
          Updates &amp; Approvals
        </h1>
        <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)', fontSize: 13 }}>
          Review employee requests and manage pending approvals.
        </p>
      </header>

      <section aria-label="Request summary" className="metric-grid">
        {summaryCards.map((card) => (
          <MetricCard
            key={card.key}
            label={card.label}
            value={card.value}
            icon={card.icon}
            highlightColor={card.color}
            onClick={() => selectCard(card)}
            active={isCardActive(card)}
          />
        ))}
      </section>

      {successMessage && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '11px 14px', color: '#166534', background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 9, fontSize: 13 }}>
          <CheckCircle2 size={17} /> {successMessage}
          <button type="button" aria-label="Dismiss success message" onClick={() => setSuccessMessage(null)} style={{ marginLeft: 'auto', border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
            <X size={15} />
          </button>
        </div>
      )}
      {actionError && <div role="alert" style={{ padding: '11px 14px', color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 9, fontSize: 13 }}>{actionError}</div>}

      <section className="surface-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 17 }}>
        <div role="tablist" aria-label="Request category" style={{ display: 'flex', gap: 6, borderBottom: '1px solid var(--border-subtle)', overflowX: 'auto' }}>
          {CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={category === item.id}
              onClick={() => setCategory(item.id)}
              style={{
                border: 0,
                borderBottom: `2px solid ${category === item.id ? '#6D28D9' : 'transparent'}`,
                padding: '10px 12px',
                background: 'transparent',
                color: category === item.id ? '#6D28D9' : 'var(--text-secondary)',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 12, alignItems: 'end' }}>
          <label style={LABEL_STYLE}>
            Search requests
            <span style={{ position: 'relative', display: 'block' }}>
              <Search size={16} style={{ position: 'absolute', top: 11, left: 11, color: 'var(--text-muted)' }} />
              <input
                type="search"
                placeholder="Employee, ID or request ID"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                style={{ ...CONTROL_STYLE, paddingLeft: 35 }}
              />
            </span>
          </label>
          <label style={LABEL_STYLE}>
            Status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as RequestStatus)} style={CONTROL_STYLE}>
              <option value="ALL">All statuses</option>
              <option value="PENDING">Pending</option>
              <option value="PROCESSING">Processing</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </label>
          <label style={LABEL_STYLE}>
            Submitted from
            <input type="date" value={submittedFrom} onChange={(event) => setSubmittedFrom(event.target.value)} style={CONTROL_STYLE} />
          </label>
          <label style={LABEL_STYLE}>
            Submitted to
            <input type="date" value={submittedTo} onChange={(event) => setSubmittedTo(event.target.value)} style={CONTROL_STYLE} />
          </label>
        </div>

        {loading ? (
          <ContentLoadingSkeleton kind="table" count={5} label="Loading employee requests…" />
        ) : error ? (
          <div role="alert" style={{ display: 'grid', justifyItems: 'center', gap: 10, padding: 32, color: '#B91C1C', textAlign: 'center' }}>
            <AlertCircle size={23} />
            <div>{error}</div>
            <button type="button" onClick={() => void loadRequests()} style={{ padding: '8px 13px', border: '1px solid var(--border-subtle)', borderRadius: 7, background: '#FFFFFF', color: 'var(--text-primary)', fontWeight: 700, cursor: 'pointer' }}>
              Try again
            </button>
          </div>
        ) : visibleRequests.length === 0 ? (
          <div style={{ display: 'grid', justifyItems: 'center', gap: 8, padding: '38px 16px', color: 'var(--text-secondary)', textAlign: 'center' }}>
            <FileText size={28} color="#7C3AED" />
            <strong style={{ color: 'var(--text-primary)', fontSize: 14 }}>
              {allRequests.length === 0 ? 'No employee requests yet' : 'No requests match these filters'}
            </strong>
            <span style={{ fontSize: 12 }}>
              {allRequests.length === 0
                ? 'New address change, ID unblock, and no-show reactivation requests will appear here.'
                : 'Try adjusting the category, status, date range, or search terms.'}
            </span>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 850, borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ color: 'var(--text-secondary)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.045em' }}>
                  {['Request ID', 'Employee Name', 'Employee ID', 'Request Type', 'Submitted Date', 'Status', 'Action'].map((heading) => (
                    <th key={heading} scope="col" style={{ padding: '11px 10px', borderBottom: '1px solid var(--border-subtle)', fontWeight: 700 }}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRequests.map((request: any) => (
                  <tr key={request.id} style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-primary)', fontSize: 13 }}>
                    <td style={{ padding: '14px 10px', fontFamily: 'monospace', fontSize: 11 }}>{request.id}</td>
                    <td style={{ padding: '14px 10px', fontWeight: 700 }}>{request.employee.fullName}</td>
                    <td style={{ padding: '14px 10px', color: 'var(--text-secondary)' }}>{request.employee.employeeCode}</td>
                    <td style={{ padding: '14px 10px' }}>{requestTypeLabel(request.type)}</td>
                    <td style={{ padding: '14px 10px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{formatDate(request.createdAt)}</td>
                    <td style={{ padding: '14px 10px' }}><StatusBadge status={request.status} /></td>
                    <td style={{ padding: '14px 10px' }}>
                      <button
                        type="button"
                        onClick={() => openRequest(request)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 10px', border: '1px solid #DDD6FE', borderRadius: 7, background: '#F5F3FF', color: '#6D28D9', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        {request.status === 'PENDING' &&
                        canReview &&
                        (request.type !== 'NO_SHOW_REACTIVATION' || canReviewNoShow)
                          ? 'Review'
                          : 'View'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ padding: '12px 10px 0', color: 'var(--text-muted)', fontSize: 11 }}>
              Showing {visibleRequests.length} of {allRequests.length} requests
            </div>
          </div>
        )}
      </section>

      {selectedNoShowRequest && (
        <div
          role="presentation"
          onClick={() => activeRequestId !== selectedNoShowRequest.id && setSelectedNoShowRequestId(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', justifyContent: 'flex-end', background: 'rgba(15, 23, 42, .42)' }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="no-show-request-title"
            onClick={(event) => event.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', width: 'min(560px, 100vw)', height: '100%', background: '#FFFFFF', boxShadow: '-12px 0 35px rgba(15, 23, 42, .16)' }}
          >
            <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '22px 24px', borderBottom: '1px solid var(--border-subtle)' }}>
              <div>
                <div style={{ color: '#7C3AED', fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em' }}>No-Show Reactivation</div>
                <h2 id="no-show-request-title" style={{ margin: '6px 0 8px', color: 'var(--text-primary)', fontSize: 19, fontWeight: 800 }}>Request details</h2>
                <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace', fontSize: 11 }}>{selectedNoShowRequest.id}</span>
              </div>
              <button type="button" aria-label="Close request details" onClick={() => setSelectedNoShowRequestId(null)} disabled={activeRequestId === selectedNoShowRequest.id} style={{ display: 'grid', placeItems: 'center', width: 34, height: 34, border: '1px solid var(--border-subtle)', borderRadius: 8, background: '#FFFFFF', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <X size={17} />
              </button>
            </header>

            <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <section style={{ padding: 15, borderRadius: 10, background: '#F8FAFC' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, color: 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>
                  <UserRound size={16} color="#7C3AED" /> Employee information
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 16px', fontSize: 12 }}>
                  <div><div style={{ color: 'var(--text-muted)' }}>Name</div><strong>{selectedNoShowRequest.employee.fullName}</strong></div>
                  <div><div style={{ color: 'var(--text-muted)' }}>Employee ID</div><strong>{selectedNoShowRequest.employee.employeeCode}</strong></div>
                  <div><div style={{ color: 'var(--text-muted)' }}>Email</div><strong>{selectedNoShowRequest.employee.email || '—'}</strong></div>
                  <div><div style={{ color: 'var(--text-muted)' }}>Phone</div><strong>{selectedNoShowRequest.employee.phoneNumber || '—'}</strong></div>
                </div>
              </section>

              <section style={{ display: 'grid', gap: 12 }}>
                <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>Employee explanation</h3>
                <div style={{ padding: 13, borderRadius: 9, background: '#F8FAFC', color: 'var(--text-secondary)', fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                  {selectedNoShowRequest.explanation}
                </div>
              </section>

              <section style={{ display: 'grid', gap: 12 }}>
                <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>No-Show history</h3>
                {selectedNoShowRequest.noShowHistory && selectedNoShowRequest.noShowHistory.length > 0 ? (
                  <div style={{ display: 'grid', gap: 7 }}>
                    {selectedNoShowRequest.noShowHistory.map((stop: any) => (
                      <div
                        key={stop.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap',
                          padding: '9px 11px',
                          borderRadius: 6,
                          background: 'var(--bg-surface-muted)',
                          color: 'var(--text-secondary)',
                          fontSize: 12,
                        }}
                      >
                        <span>
                          {stop.route.direction === 'LOGIN' ? 'Morning Pickup' : 'Evening Logout'} · {formatDate(stop.plannedEta)}
                        </span>
                        <span>{stop.noShowReason || 'Reason not recorded'}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No recorded No-Show stops.</div>
                )}
              </section>

              <section style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
                <StatusBadge status={selectedNoShowRequest.status} />
                {isCorporateManager && (
                  <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Read-only</span>
                )}
                {selectedNoShowRequest.status === 'PENDING' && canReviewNoShow && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => setConfirmDecision('REJECT')}
                      disabled={activeRequestId === selectedNoShowRequest.id}
                      style={{ padding: '8px 14px', border: '1px solid #DC2626', borderRadius: 7, background: 'transparent', color: '#B91C1C', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDecision('APPROVE')}
                      disabled={activeRequestId === selectedNoShowRequest.id}
                      style={{ padding: '8px 14px', border: 'none', borderRadius: 7, background: 'var(--color-success)', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Approve
                    </button>
                  </div>
                )}
              </section>

              <label style={{ display: 'grid', gap: 6, color: 'var(--text-secondary)', fontSize: 11, fontWeight: 700 }}>
                Manager notes
                <textarea
                  value={managerRemarks}
                  onChange={(event) => setManagerRemarks(event.target.value)}
                  disabled={isCorporateManager}
                  rows={3}
                  placeholder="Add optional notes for the employee..."
                  style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', padding: 10, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)', font: 'inherit', fontSize: 12 }}
                />
              </label>
            </div>

            {selectedNoShowRequest.status === 'PENDING' && canReviewNoShow && (
              <footer style={{ display: 'flex', justifyContent: 'flex-end', gap: 9, padding: '15px 24px', borderTop: '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  disabled={activeRequestId === selectedNoShowRequest.id}
                  onClick={() => setConfirmDecision('REJECT')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', border: '1px solid #FECACA', borderRadius: 8, color: '#B91C1C', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  <X size={15} /> Reject
                </button>
                <button
                  type="button"
                  disabled={activeRequestId === selectedNoShowRequest.id}
                  onClick={() => setConfirmDecision('APPROVE')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', border: 0, borderRadius: 8, color: '#FFFFFF', background: '#6D28D9', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  <Check size={15} /> Approve
                </button>
              </footer>
            )}

            {confirmDecision && (
              <div role="presentation" onClick={(event) => event.stopPropagation()} style={{ position: 'fixed', inset: 0, zIndex: 1001, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(15, 23, 42, .45)' }}>
                <section role="alertdialog" aria-modal="true" aria-labelledby="no-show-confirm-title" style={{ width: 'min(400px, 100%)', padding: 22, borderRadius: 12, background: '#FFFFFF', boxShadow: '0 20px 50px rgba(15, 23, 42, .2)' }}>
                  <h3 id="no-show-confirm-title" style={{ margin: 0, color: 'var(--text-primary)', fontSize: 16, fontWeight: 800 }}>
                    Confirm {confirmDecision === 'APPROVE' ? 'approval' : 'rejection'}
                  </h3>
                  <p style={{ margin: '9px 0 19px', color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.5 }}>
                    {confirmDecision === 'APPROVE'
                      ? `Approve ${selectedNoShowRequest.employee.fullName}'s no-show reactivation request? This will reactivate their employee ID.`
                      : `Reject ${selectedNoShowRequest.employee.fullName}'s no-show reactivation request?`}
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" disabled={activeRequestId === selectedNoShowRequest.id} onClick={() => setConfirmDecision(null)} style={{ padding: '8px 12px', border: '1px solid var(--border-subtle)', borderRadius: 7, color: 'var(--text-secondary)', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                    <button type="button" disabled={activeRequestId === selectedNoShowRequest.id} onClick={() => void review(confirmDecision)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', border: 0, borderRadius: 7, color: '#FFFFFF', background: confirmDecision === 'APPROVE' ? '#6D28D9' : '#B91C1C', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                      {activeRequestId === selectedNoShowRequest.id ? 'Saving…' : `Confirm ${confirmDecision === 'APPROVE' ? 'approval' : 'rejection'}`}
                    </button>
                  </div>
                </section>
              </div>
            )}
          </aside>
        </div>
      )}

      {selectedRequest && (
        <div
          role="presentation"
          onClick={() => activeRequestId !== selectedRequest.id && setSelectedRequestId(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', justifyContent: 'flex-end', background: 'rgba(15, 23, 42, .42)' }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="request-drawer-title"
            onClick={(event) => event.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', width: 'min(560px, 100vw)', height: '100%', background: '#FFFFFF', boxShadow: '-12px 0 35px rgba(15, 23, 42, .16)' }}
          >
            <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '22px 24px', borderBottom: '1px solid var(--border-subtle)' }}>
              <div>
                <div style={{ color: '#7C3AED', fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em' }}>{requestTypeLabel(selectedRequest.type)}</div>
                <h2 id="request-drawer-title" style={{ margin: '6px 0 8px', color: 'var(--text-primary)', fontSize: 19, fontWeight: 800 }}>Request details</h2>
                <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace', fontSize: 11 }}>{selectedRequest.id}</span>
              </div>
              <button type="button" aria-label="Close request details" onClick={() => setSelectedRequestId(null)} disabled={activeRequestId === selectedRequest.id} style={{ display: 'grid', placeItems: 'center', width: 34, height: 34, border: '1px solid var(--border-subtle)', borderRadius: 8, background: '#FFFFFF', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <X size={17} />
              </button>
            </header>

            <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <section style={{ padding: 15, borderRadius: 10, background: '#F8FAFC' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, color: 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>
                  <UserRound size={16} color="#7C3AED" /> Employee information
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 16px', fontSize: 12 }}>
                  <div><div style={{ color: 'var(--text-muted)' }}>Name</div><strong>{selectedRequest.employee.fullName}</strong></div>
                  <div><div style={{ color: 'var(--text-muted)' }}>Employee ID</div><strong>{selectedRequest.employee.employeeCode}</strong></div>
                  <div><div style={{ color: 'var(--text-muted)' }}>Email</div><strong>{selectedRequest.employee.email || '—'}</strong></div>
                  <div><div style={{ color: 'var(--text-muted)' }}>Phone</div><strong>{selectedRequest.employee.phoneNumber || '—'}</strong></div>
                </div>
              </section>

              {selectedRequest.type === 'ADDRESS_CHANGE' ? (
                <>
                  <section style={{ display: 'grid', gap: 12 }}>
                    <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>Address details</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div style={{ padding: 13, border: '1px solid var(--border-subtle)', borderRadius: 9 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 7, color: 'var(--text-muted)', fontSize: 11, fontWeight: 700 }}><MapPin size={14} /> Current address</div>
                        <div style={{ color: 'var(--text-primary)', fontSize: 12, lineHeight: 1.5 }}>{selectedRequest.employee.locations?.[0]?.addressText || 'Not on file'}</div>
                      </div>
                      <div style={{ padding: 13, border: '1px solid #DDD6FE', borderRadius: 9, background: '#FAF8FF' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 7, color: '#6D28D9', fontSize: 11, fontWeight: 700 }}><MapPin size={14} /> Requested new address</div>
                        <div style={{ color: 'var(--text-primary)', fontSize: 12, lineHeight: 1.5 }}>{selectedRequest.requestedAddress || 'Not provided'}</div>
                      </div>
                    </div>
                    <div style={{ padding: 13, borderRadius: 9, background: '#F8FAFC' }}>
                      <div style={{ marginBottom: 5, color: 'var(--text-muted)', fontSize: 11, fontWeight: 700 }}>Employee&apos;s reason</div>
                      <div style={{ color: 'var(--text-primary)', fontSize: 12, lineHeight: 1.5 }}>{selectedRequest.reason || 'No reason provided.'}</div>
                    </div>
                  </section>
                </>
              ) : (
                <section style={{ display: 'grid', gap: 12 }}>
                  <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>ID unblock details</h3>
                  <div style={{ padding: 14, borderRadius: 9, background: selectedRequest.employee.accessBlockedByNoShows ? '#FFF7ED' : '#F8FAFC' }}>
                    <div style={{ color: 'var(--text-muted)', fontSize: 11, fontWeight: 700 }}>Current employee ID status</div>
                    <div style={{ marginTop: 5, color: selectedRequest.employee.accessBlockedByNoShows ? '#C2410C' : 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>
                      {selectedRequest.employee.accessBlockedByNoShows ? 'Blocked after consecutive no-shows' : selectedRequest.employee.isActive ? 'Active' : 'Inactive'}
                    </div>
                  </div>
                  <div>
                    <div style={{ marginBottom: 9, color: 'var(--text-secondary)', fontSize: 11, fontWeight: 800 }}>Recent no-show history</div>
                    {(selectedRequest.employee.routeStops ?? []).filter((stop) => stop.status === 'NO_SHOW').length > 0 ? (
                      <div style={{ display: 'grid', gap: 7 }}>
                        {(selectedRequest.employee.routeStops ?? []).filter((stop) => stop.status === 'NO_SHOW').map((stop) => (
                          <div key={stop.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '9px 11px', border: '1px solid var(--border-subtle)', borderRadius: 8, fontSize: 12 }}>
                            <span>{stop.stopType.replace(/_/g, ' ')} stop</span>
                            <strong>{formatDate(stop.plannedEta)}</strong>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No recent no-show records were returned.</div>
                    )}
                  </div>
                  <div style={{ padding: 13, borderRadius: 9, background: '#F8FAFC', color: 'var(--text-secondary)', fontSize: 12, lineHeight: 1.5 }}>
                    This request can be approved only while the employee still meets the existing no-show unblock eligibility rule.
                  </div>
                </section>
              )}

              <section style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Submitted date</div>
                  <strong style={{ color: 'var(--text-primary)', fontSize: 12 }}>{formatDate(selectedRequest.createdAt)}</strong>
                </div>
                <StatusBadge status={selectedRequest.status} />
              </section>

              {selectedRequest.reviewNotes && selectedRequest.status !== 'PENDING' && (
                <section style={{ padding: 13, borderRadius: 9, background: '#F8FAFC' }}>
                  <div style={{ marginBottom: 5, color: 'var(--text-muted)', fontSize: 11, fontWeight: 700 }}>Manager remarks</div>
                  <div style={{ color: 'var(--text-primary)', fontSize: 12, lineHeight: 1.5 }}>{selectedRequest.reviewNotes}</div>
                </section>
              )}

              {selectedRequest.status === 'PENDING' && canReview && (
                <label style={LABEL_STYLE}>
                  Manager remarks
                  <textarea
                    value={managerRemarks}
                    onChange={(event) => setManagerRemarks(event.target.value)}
                    rows={4}
                    maxLength={2000}
                    placeholder="Add context for this decision (optional)"
                    style={{ ...CONTROL_STYLE, resize: 'vertical', lineHeight: 1.5 }}
                  />
                </label>
              )}
              {selectedRequest.status === 'PENDING' && !canReview && (
                <div style={{ padding: 12, borderRadius: 8, color: 'var(--text-secondary)', background: '#F8FAFC', fontSize: 12 }}>
                  You have view-only access to this request.
                </div>
              )}
            </div>

            {selectedRequest.status === 'PENDING' && canReview && (
              <footer style={{ display: 'flex', justifyContent: 'flex-end', gap: 9, padding: '15px 24px', borderTop: '1px solid var(--border-subtle)' }}>
                <button type="button" disabled={activeRequestId === selectedRequest.id} onClick={() => setConfirmDecision('REJECT')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', border: '1px solid #FECACA', borderRadius: 8, color: '#B91C1C', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <X size={15} /> Reject
                </button>
                <button type="button" disabled={activeRequestId === selectedRequest.id} onClick={() => setConfirmDecision('APPROVE')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', border: 0, borderRadius: 8, color: '#FFFFFF', background: '#6D28D9', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <Check size={15} /> Approve
                </button>
              </footer>
            )}
          </aside>

          {confirmDecision && (
            <div role="presentation" onClick={(event) => event.stopPropagation()} style={{ position: 'fixed', inset: 0, zIndex: 1001, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(15, 23, 42, .45)' }}>
              <section role="alertdialog" aria-modal="true" aria-labelledby="decision-confirm-title" style={{ width: 'min(400px, 100%)', padding: 22, borderRadius: 12, background: '#FFFFFF', boxShadow: '0 20px 50px rgba(15, 23, 42, .2)' }}>
                <h3 id="decision-confirm-title" style={{ margin: 0, color: 'var(--text-primary)', fontSize: 16, fontWeight: 800 }}>
                  Confirm {confirmDecision === 'APPROVE' ? 'approval' : 'rejection'}
                </h3>
                <p style={{ margin: '9px 0 19px', color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.5 }}>
                  {confirmDecision === 'APPROVE'
                    ? selectedNoShowRequest
                      ? `Approve ${selectedNoShowRequest.employee.fullName}'s no-show reactivation request? This will reactivate their employee ID.`
                      : 'Approve this request? This will record your decision and apply the existing request workflow.'
                    : selectedNoShowRequest
                      ? `Reject ${selectedNoShowRequest.employee.fullName}'s no-show reactivation request?`
                      : 'Reject this request? This decision will be recorded and shown in the request history.'}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" disabled={activeRequestId === (selectedRequest?.id || selectedNoShowRequest?.id)} onClick={() => setConfirmDecision(null)} style={{ padding: '8px 12px', border: '1px solid var(--border-subtle)', borderRadius: 7, color: 'var(--text-secondary)', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                  <button type="button" disabled={activeRequestId === (selectedRequest?.id || selectedNoShowRequest?.id)} onClick={() => void review(confirmDecision)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', border: 0, borderRadius: 7, color: '#FFFFFF', background: confirmDecision === 'APPROVE' ? '#6D28D9' : '#B91C1C', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                    {activeRequestId === (selectedRequest?.id || selectedNoShowRequest?.id) ? 'Saving…' : `Confirm ${confirmDecision === 'APPROVE' ? 'approval' : 'rejection'}`}
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
