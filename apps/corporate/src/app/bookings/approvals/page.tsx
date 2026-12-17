'use client';

import React, { useState, useEffect } from 'react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import {
  Check,
  X,
} from 'lucide-react';
import { LazyScrollSentinel } from '../../../components/common/Loading/LazyScrollSentinel';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { tripsApi, tenantApi } from '../../../lib/api/corporate';
import { BookingRequestItem, Office } from '../../../lib/api/types';
import { useSession } from '../../../lib/auth/SessionContext';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';

export default function ApprovalsPage() {
  const { tenantId: activeTenantId } = useSession();

  const [items, setItems] = useState<BookingRequestItem[]>([]);
  const [offices, setOffices] = useState<Office[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'login' | 'logout'>('all');
  const [selectedOffice, setSelectedOffice] = useState('All Offices');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadPending = () => {
    if (!activeTenantId) {
      setItems([]);
      setOffices([]);
      setLoadError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    Promise.all([
      tripsApi.requests({ tenantId: activeTenantId, status: 'UNSERVED' }),
      tenantApi.offices(activeTenantId),
    ])
      .then(([res, offList]) => {
        setItems(res?.items || []);
        setOffices(offList);
      })
      .catch((err) => {
        console.warn('Failed to load pending approvals:', err);
        setItems([]);
        setOffices([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load approval data.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadPending();
  }, [activeTenantId]);

  const handleApprove = async (id: string, reqId: string) => {
    setActionError(null);
    try {
      await tripsApi.reviewRequest(id, { decision: 'APPROVE' });
      setItems((prev) => prev.filter((item) => item.id !== id));
      alert(`Approved request ${reqId}`);
    } catch (err) {
      console.warn('Approve error:', err);
      setActionError(err instanceof Error ? err.message : 'Failed to approve booking request.');
    }
  };

  const handleReject = async (id: string, reqId: string) => {
    setActionError(null);
    try {
      await tripsApi.reviewRequest(id, { decision: 'REJECT' });
      setItems((prev) => prev.filter((item) => item.id !== id));
      alert(`Rejected request ${reqId}`);
    } catch (err) {
      console.warn('Reject error:', err);
      setActionError(err instanceof Error ? err.message : 'Failed to reject booking request.');
    }
  };

  const filteredItems = items.filter((item) => {
    if (activeTab === 'login' && item.direction !== 'LOGIN') return false;
    if (activeTab === 'logout' && item.direction !== 'LOGOUT') return false;
    const officeName = item.roster?.office?.name;
    if (selectedOffice !== 'All Offices' && officeName !== selectedOffice) return false;
    return true;
  });
  const { visibleItems, hasMore, sentinelRef } = useLazySlice(
    filteredItems,
    `${activeTab}|${selectedOffice}`,
    20,
  );

  return (
    <div className="cu-page">
      {loadError && <InlineAlert tone="danger">{loadError}</InlineAlert>}
      {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}
      {/* Title & Filter Header */}
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title" style={{ fontSize: 24 }}>
            Approval Inbox
          </h1>
          <p className="cu-page-subtitle">
            Review and approve pending employee commute requests and ad-hoc allocations
          </p>
        </div>

        <div className="cu-header-controls">
          <select
            className="cu-select"
            value={selectedOffice}
            onChange={(e) => setSelectedOffice(e.target.value)}
          >
            <option value="All Offices">All Offices</option>
            {offices.map((o) => (
              <option key={o.id} value={o.name}>{o.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Inbox Card */}
      <div className="cu-card cu-card--flat">
        {/* Tabs */}
        <div className="cu-chip-row" style={{ marginBottom: 16, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 12 }}>
          <button
            onClick={() => setActiveTab('all')}
            className={`cu-chip${activeTab === 'all' ? ' cu-chip--active' : ''}`}
          >
            All Pending ({items.length})
          </button>
          <button
            onClick={() => setActiveTab('login')}
            className={`cu-chip${activeTab === 'login' ? ' cu-chip--active' : ''}`}
          >
            Login Commutes ({items.filter((i) => i.direction === 'LOGIN').length})
          </button>
          <button
            onClick={() => setActiveTab('logout')}
            className={`cu-chip${activeTab === 'logout' ? ' cu-chip--active' : ''}`}
          >
            Logout Commutes ({items.filter((i) => i.direction === 'LOGOUT').length})
          </button>
        </div>

        {/* Requests Table */}
        {loading ? (
          <ContentLoadingSkeleton kind="table" count={6} label="Loading pending approvals…" />
        ) : filteredItems.length === 0 ? (
          <div className="cu-empty" style={{ border: 'none', background: 'transparent' }}>
            <div className="cu-empty-text" style={{ maxWidth: 'none' }}>
              Inbox clean! No pending requests awaiting review or approval.
            </div>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Request ID</th>
                  <th>Employee</th>
                  <th>Direction</th>
                  <th>Office Campus</th>
                  <th>Shift / Date</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((req) => (
                  <tr key={req.id}>
                    <td style={{ fontWeight: 700 }}>
                      {req.id.slice(0, 8)}
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>
                        {req.employee?.fullName || '—'}
                      </div>
                      <div className="cu-kpi-sub">
                        {req.employee?.employeeCode || '—'}
                      </div>
                    </td>
                    <td>
                      <span className={`cu-pill ${req.direction === 'LOGIN' ? 'cu-pill--info' : 'cu-pill--warning'}`}>
                        {req.direction === 'LOGIN' ? 'Login Pickup' : 'Logout Drop'}
                      </span>
                    </td>
                    <td className="small-text" style={{ color: 'var(--text-secondary)' }}>
                      {req.roster?.office?.name || '—'}
                    </td>
                    <td className="small-text" style={{ color: 'var(--text-secondary)' }}>
                      {req.scheduledDate} {req.shiftTime}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                        <Button
                          variant="success"
                          size="sm"
                          leftIcon={<Check size={12} />}
                          onClick={() => handleApprove(req.id, req.id.slice(0, 8))}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<X size={12} />}
                          onClick={() => handleReject(req.id, req.id.slice(0, 8))}
                          style={{ color: 'var(--color-danger-text)', borderColor: 'var(--color-danger-border)' }}
                        >
                          Reject
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <LazyScrollSentinel
              sentinelRef={sentinelRef}
              hasMore={hasMore}
              label="Loading more pending approvals…"
            />
          </div>
        )}
      </div>
    </div>
  );
}
