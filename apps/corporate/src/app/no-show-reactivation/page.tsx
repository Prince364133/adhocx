'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Clock, RefreshCw, X } from 'lucide-react';
import { noShowReactivationApi } from '../../lib/api/corporate';
import type { NoShowReactivationRequest } from '../../lib/api/types';

type RequestStatus = NoShowReactivationRequest['status'];

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
}

export default function NoShowReactivationPage() {
  const [items, setItems] = useState<NoShowReactivationRequest[]>([]);
  const [status, setStatus] = useState<RequestStatus>('PENDING');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await noShowReactivationApi.list(status));
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Unable to load reactivation requests.',
      );
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const review = async (
    request: NoShowReactivationRequest,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
    setBusyId(request.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await noShowReactivationApi.review(request.id, {
        decision,
        managerNotes: notes[request.id]?.trim() || undefined,
      });
      setItems((current) =>
        status === 'PENDING'
          ? current.filter((item) => item.id !== request.id)
          : current.map((item) => (item.id === request.id ? updated : item)),
      );
      setNotice(
        `${request.employee.fullName}'s request was ${decision.toLowerCase()}.`,
      );
    } catch (reviewError) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : 'Unable to review this request.',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h1
            style={{
              margin: 0,
              fontSize: 24,
              fontWeight: 800,
              color: 'var(--text-primary)',
            }}
          >
            No-Show Reactivation Requests
          </h1>
          <p
            style={{
              margin: '6px 0 0',
              color: 'var(--text-secondary)',
              fontSize: 13,
            }}
          >
            Review employee explanations and No-Show history for your company.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select
            aria-label="Request status"
            value={status}
            onChange={(event) => setStatus(event.target.value as RequestStatus)}
            style={{
              minHeight: 38,
              padding: '0 10px',
              borderRadius: 6,
              border: '1px solid var(--border-color)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          >
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <button
            type="button"
            onClick={() => void loadRequests()}
            disabled={loading}
            aria-label="Refresh requests"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '0 12px',
              minHeight: 38,
              borderRadius: 6,
              border: '1px solid var(--border-color)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              cursor: loading ? 'wait' : 'pointer',
            }}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="surface-card" style={{ padding: 14, color: '#B91C1C' }}>
          <AlertCircle size={16} style={{ verticalAlign: 'text-bottom', marginRight: 7 }} />
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="surface-card" style={{ padding: 14, color: '#15803D' }}>
          {notice}
        </div>
      )}

      {loading ? (
        <div className="surface-card" style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading requests...
        </div>
      ) : items.length === 0 ? (
        <div className="surface-card" style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
          No {status.toLowerCase()} reactivation requests.
        </div>
      ) : (
        items.map((request) => (
          <article
            key={request.id}
            className="surface-card"
            style={{
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              background: 'var(--bg-surface)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: 17, color: 'var(--text-primary)' }}>
                  {request.employee.fullName}
                </h2>
                <div style={{ marginTop: 5, fontSize: 12, color: 'var(--text-secondary)' }}>
                  {request.employee.employeeCode} · {request.employee.department || 'Department not set'} · {request.employee.office.name}
                </div>
                <div style={{ marginTop: 3, fontSize: 12, color: 'var(--text-muted)' }}>
                  {request.employee.email} · {request.employee.phoneNumber}
                </div>
              </div>
              <span
                style={{
                  alignSelf: 'flex-start',
                  padding: '5px 9px',
                  borderRadius: 999,
                  background: request.status === 'PENDING' ? '#FEF3C7' : '#E2E8F0',
                  color: request.status === 'PENDING' ? '#92400E' : '#334155',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                {request.status.replace('_', ' ')}
              </span>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              <Clock size={14} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
              Submitted {formatDate(request.submittedAt)}
            </div>

            <section>
              <h3 style={{ margin: '0 0 6px', fontSize: 13, color: 'var(--text-primary)' }}>
                Employee explanation
              </h3>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.5 }}>
                {request.explanation}
              </p>
            </section>

            <section>
              <h3 style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-primary)' }}>
                No-Show history
              </h3>
              {request.employee.routeStops.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>
                  No recorded No-Show stops.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 7 }}>
                  {request.employee.routeStops.map((stop) => (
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
              )}
            </section>

            {request.managerNotes && (
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 12 }}>
                Manager notes: {request.managerNotes}
              </p>
            )}

            {request.status === 'PENDING' && (
              <>
                <textarea
                  aria-label={`Manager notes for ${request.employee.fullName}`}
                  value={notes[request.id] ?? ''}
                  onChange={(event) =>
                    setNotes((current) => ({
                      ...current,
                      [request.id]: event.target.value,
                    }))
                  }
                  maxLength={1000}
                  rows={2}
                  placeholder="Optional notes for the employee"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    resize: 'vertical',
                    padding: 10,
                    borderRadius: 6,
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    font: 'inherit',
                    fontSize: 12,
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9 }}>
                  <button
                    type="button"
                    onClick={() => void review(request, 'REJECTED')}
                    disabled={busyId === request.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid #DC2626',
                      color: '#B91C1C',
                      background: 'transparent',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={15} />
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => void review(request, 'APPROVED')}
                    disabled={busyId === request.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: 'none',
                      color: '#FFFFFF',
                      background: 'var(--color-success)',
                      cursor: 'pointer',
                    }}
                  >
                    <Check size={15} />
                    Approve
                  </button>
                </div>
              </>
            )}
          </article>
        ))
      )}
    </div>
  );
}
