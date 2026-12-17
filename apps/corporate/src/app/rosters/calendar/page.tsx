'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Search } from 'lucide-react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { rosterApi } from '../../../lib/api/corporate';
import type { Roster } from '../../../lib/api/types';
import LazyScrollSentinel from '../../../components/common/Loading/LazyScrollSentinel';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';
import { useSession } from '../../../lib/auth/SessionContext';

export default function RosterCalendarPage() {
  const { tenantId } = useSession();
  const [rosters, setRosters] = useState<Roster[]>([]);
  const [selectedOffice, setSelectedOffice] = useState('All Offices');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRosters = useCallback(async () => {
    if (!tenantId) {
      setRosters([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await rosterApi.list(tenantId, {});
      setRosters(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load roster calendar:', err);
      setError('Unable to load roster records. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadRosters();
  }, [loadRosters]);

  const offices = useMemo(
    () => Array.from(new Map(rosters.flatMap((roster) => roster.office ? [[roster.office.id, roster.office.name] as const] : []).map(([id, name]) => [id, name])).entries()),
    [rosters],
  );

  const filteredRosters = rosters.filter((roster) => {
    const matchesOffice = selectedOffice === 'All Offices' || roster.officeId === selectedOffice;
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || [
      roster.office?.name,
      roster.office?.code,
      roster.direction,
      roster.shiftTime,
      roster.status,
    ].some((value) => value?.toLowerCase().includes(query));
    return matchesOffice && matchesSearch;
  });
  const { visibleItems: visibleRosters, hasMore, sentinelRef } = useLazySlice(
    filteredRosters,
    `${selectedOffice}|${searchQuery}`,
    20,
  );

  return (
    <div className="cu-page">
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title">Roster Calendar</h1>
          <p className="cu-page-subtitle">Persisted roster schedules for this company</p>
        </div>
      </div>

      <div className="cu-card cu-card--flat" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <select
          className="cu-select"
          value={selectedOffice}
          onChange={(event) => setSelectedOffice(event.target.value)}
          aria-label="Filter by office"
        >
          <option value="All Offices">All Offices</option>
          {offices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>

        <div style={{ position: 'relative', width: 280, maxWidth: '100%' }}>
          <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
          <input
            type="search"
            className="field-input"
            style={{ width: '100%', paddingLeft: 32 }}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search roster, office, or shift..."
          />
        </div>
      </div>

      <div className="cu-card cu-card--flat">
        {loading ? (
          <ContentLoadingSkeleton kind="table" count={6} label="Loading roster records…" />
        ) : error ? (
          <InlineAlert tone="danger">{error}</InlineAlert>
        ) : filteredRosters.length === 0 ? (
          <div className="cu-empty" style={{ border: 'none', background: 'transparent' }}>
            <Calendar size={24} className="cu-empty-icon" />
            <div className="cu-empty-text" style={{ maxWidth: 'none' }}>No saved rosters match these filters.</div>
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Roster date</th>
                    <th>Office</th>
                    <th>Shift</th>
                    <th>Direction</th>
                    <th>Requests</th>
                    <th>Passengers</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRosters.map((roster) => (
                    <tr key={roster.id}>
                      <td>{roster.rosterDate.slice(0, 10)}</td>
                      <td>{roster.office?.name ?? '—'}</td>
                      <td>{roster.shiftTime}</td>
                      <td>{roster.direction}</td>
                      <td>{roster._count?.requests ?? '—'}</td>
                      <td>{roster.passengerCount}</td>
                      <td>{roster.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <LazyScrollSentinel sentinelRef={sentinelRef} hasMore={hasMore} label="Loading more rosters…" />
          </>
        )}
      </div>
    </div>
  );
}
