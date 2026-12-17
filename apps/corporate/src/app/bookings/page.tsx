'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import {
  Search,
  ArrowRight,
} from 'lucide-react';
import { LazyScrollSentinel } from '../../components/common/Loading/LazyScrollSentinel';
import { Button } from '../../components/common/Buttons/Button';
import { StatusBadge } from '../../components/common/Badge/StatusBadge';
import { InlineAlert } from '../../components/common/Status/StateViews';
import { tripsApi, tenantApi } from '../../lib/api/corporate';
import type { BookingRequestItem, Office } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import { useLazySlice } from '../../lib/hooks/useInfiniteScroll';

export default function BookingsOverviewPage() {
  const { tenantId: activeTenantId } = useSession();

  const [queue, setQueue] = useState<BookingRequestItem[]>([]);
  const [offices, setOffices] = useState<Office[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'login' | 'logout'>('all');
  const [selectedStatus, setSelectedStatus] = useState('All Status');
  const [selectedOffice, setSelectedOffice] = useState('All Offices');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadRequests = () => {
    if (!activeTenantId) {
      setQueue([]);
      setOffices([]);
      setLoadError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    Promise.all([
      tripsApi.requests({ tenantId: activeTenantId, search: searchQuery || undefined }),
      tenantApi.offices(activeTenantId),
    ])
      .then(([res, offList]) => {
        setQueue(res?.items || []);
        setOffices(offList);
      })
      .catch((err) => {
        console.warn('Failed to load booking queue:', err);
        setQueue([]);
        setOffices([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load booking data.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadRequests();
  }, [activeTenantId, searchQuery]);

  const filteredQueue = queue.filter((item) => {
    if (activeTab === 'login' && item.direction !== 'LOGIN') return false;
    if (activeTab === 'logout' && item.direction !== 'LOGOUT') return false;
    if (selectedStatus !== 'All Status' && item.status !== selectedStatus) return false;
    const officeName = item.roster?.office?.name;
    if (selectedOffice !== 'All Offices' && officeName !== selectedOffice) return false;
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const empName = item.employee?.fullName || '';
    const empCode = item.employee?.employeeCode || '';
    return item.id.toLowerCase().includes(q) || empName.toLowerCase().includes(q) || empCode.toLowerCase().includes(q);
  });
  const { visibleItems: visibleQueue, hasMore, sentinelRef } = useLazySlice(
    filteredQueue,
    `${activeTab}|${selectedStatus}|${selectedOffice}|${searchQuery}`,
    20,
  );

  return (
    <div className="cu-page">
      {loadError && <InlineAlert tone="danger">{loadError}</InlineAlert>}
      {/* Title & Action Header */}
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title" style={{ fontSize: 24 }}>
            Bookings Queue & Ad-hoc Requests
          </h1>
          <p className="cu-page-subtitle">
            Live status of daily commute requests, routing queue and ad-hoc booking allocations
          </p>
        </div>

        <div className="cu-header-controls">
          <Link href="/bookings/approvals" style={{ textDecoration: 'none' }}>
            <Button variant="primary" size="sm" rightIcon={<ArrowRight size={14} />}>
              Review Approvals
            </Button>
          </Link>
        </div>
      </div>

      {/* Tabs and Filters Bar */}
      <div className="cu-card cu-card--flat">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          {/* Tabs */}
          <div className="cu-chip-row">
            <button
              onClick={() => setActiveTab('all')}
              className={`cu-chip${activeTab === 'all' ? ' cu-chip--active' : ''}`}
            >
              All Requests ({queue.length})
            </button>
            <button
              onClick={() => setActiveTab('login')}
              className={`cu-chip${activeTab === 'login' ? ' cu-chip--active' : ''}`}
            >
              Login Commutes ({queue.filter((q) => q.direction === 'LOGIN').length})
            </button>
            <button
              onClick={() => setActiveTab('logout')}
              className={`cu-chip${activeTab === 'logout' ? ' cu-chip--active' : ''}`}
            >
              Logout Commutes ({queue.filter((q) => q.direction === 'LOGOUT').length})
            </button>
          </div>

          {/* Search and Filters */}
          <div className="cu-header-controls">
            <div style={{ position: 'relative', width: 220 }}>
              <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                className="field-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search requests..."
                style={{ paddingLeft: 30 }}
              />
            </div>

            <select
              className="cu-select"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="All Status">All Status</option>
              <option value="UNSERVED">Unserved</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>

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
      </div>

      {/* Requests Table */}
      <div className="cu-card cu-card--flat">
        {loading ? (
          <ContentLoadingSkeleton kind="table" count={6} label="Loading booking queue…" />
        ) : filteredQueue.length === 0 ? (
          <div className="cu-empty" style={{ border: 'none', background: 'transparent' }}>
            <div className="cu-empty-text" style={{ maxWidth: 'none' }}>
              No booking requests found. Employee commute bookings will appear here in real-time.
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
                  <th>Shift / Time</th>
                  <th>Office Campus</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleQueue.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 700 }}>
                      {item.id.slice(0, 8)}
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>
                        {item.employee?.fullName || '—'}
                      </div>
                      <div className="cu-kpi-sub">
                        {item.employee?.employeeCode || '—'}
                      </div>
                    </td>
                    <td>
                      <span className={`cu-pill ${item.direction === 'LOGIN' ? 'cu-pill--info' : 'cu-pill--warning'}`}>
                        {item.direction === 'LOGIN' ? 'Login Pickup' : 'Logout Drop'}
                      </span>
                    </td>
                    <td style={{ fontSize: '12px', fontWeight: 600 }}>
                      {item.scheduledDate} {item.shiftTime}
                    </td>
                    <td className="small-text" style={{ color: 'var(--text-secondary)' }}>
                      {item.roster?.office?.name || '—'}
                    </td>
                    <td>
                      <StatusBadge status={item.status} size="sm" />
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Link
                        href={`/bookings/details?id=${item.id}`}
                        style={{ textDecoration: 'none' }}
                      >
                        <Button variant="outline" size="sm">
                          Details
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <LazyScrollSentinel
              sentinelRef={sentinelRef}
              hasMore={hasMore}
              label="Loading more bookings…"
            />
          </div>
        )}
      </div>
    </div>
  );
}
