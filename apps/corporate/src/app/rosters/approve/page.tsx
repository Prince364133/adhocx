'use client';

import React, { useCallback, useState, useEffect } from 'react';
import {
  Send,
} from 'lucide-react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { rosterApi } from '../../../lib/api/corporate';
import type { Roster } from '../../../lib/api/types';
import LazyScrollSentinel from '../../../components/common/Loading/LazyScrollSentinel';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';
import { useSession } from '../../../lib/auth/SessionContext';

export default function RosterApprovalPublishingPage() {
  const { tenantId } = useSession();
  const activeTenantId = tenantId;

  const [rosters, setRosters] = useState<Roster[]>([]);
  const [activeTab, setActiveTab] = useState<'pending' | 'published' | 'history'>('pending');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPublishing, setIsPublishing] = useState(false);
  const [reviewedRoster, setReviewedRoster] = useState<Awaited<ReturnType<typeof rosterApi.get>> | null>(null);
  const [reviewingRosterId, setReviewingRosterId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [publishFeedback, setPublishFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadRosters = useCallback(() => {
    if (!activeTenantId) {
      setRosters([]);
      setLoadError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    rosterApi
      .list(activeTenantId, {})
      .then((data) => {
        setRosters(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        console.warn('Failed to fetch rosters:', err);
        setRosters([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load rosters.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [activeTenantId]);

  useEffect(() => {
    loadRosters();
  }, [loadRosters]);

  const toggleSelect = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleReview = async (rosterId: string) => {
    setReviewingRosterId(rosterId);
    setReviewError(null);
    setReviewedRoster(null);
    try {
      setReviewedRoster(await rosterApi.get(rosterId));
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to load roster details.');
    } finally {
      setReviewingRosterId(null);
    }
  };

  const handlePublish = async () => {
    const selectedRosters = rosters.filter((roster) => selectedIds.includes(roster.id) && roster.status !== 'PUBLISHED');
    if (selectedRosters.length === 0 || isPublishing) return;

    setIsPublishing(true);
    setPublishFeedback(null);
    try {
      const results = await Promise.all(selectedRosters.map(async (roster) => {
        try {
          if (roster.status === 'DRAFT') {
            await rosterApi.approve(roster.id);
          }
          await rosterApi.publish(roster.id);
          return { rosterId: roster.id, error: null };
        } catch (error) {
          return {
            rosterId: roster.id,
            error: error instanceof Error ? error.message : 'Unknown publish error',
          };
        }
      }));
      const publishedCount = results.filter((result) => result.error === null).length;
      const failures = results.filter((result) => result.error !== null);
      if (failures.length > 0) {
        const firstFailure = failures[0];
        setPublishFeedback({
          type: 'error',
          message: `${publishedCount} roster(s) published; ${failures.length} failed. Roster ${firstFailure.rosterId.slice(0, 8)}: ${firstFailure.error}`,
        });
      } else {
        setPublishFeedback({
          type: 'success',
          message: `Published ${publishedCount} roster(s). The background planner will create routes in each shift's planning window; eligible drivers will receive offers to accept.`,
        });
      }
      setSelectedIds([]);
      loadRosters();
    } finally {
      setIsPublishing(false);
    }
  };

  const pendingRosters = rosters.filter((r) => r.status !== 'PUBLISHED');
  const publishedRosters = rosters.filter((r) => r.status === 'PUBLISHED');
  const displayRosters = activeTab === 'published' ? publishedRosters : pendingRosters;
  const selectableRosters = displayRosters.filter((roster) => roster.status !== 'PUBLISHED');
  const selectedCount = selectableRosters.filter((roster) => selectedIds.includes(roster.id)).length;
  const { visibleItems: visibleRosters, hasMore, sentinelRef } = useLazySlice(displayRosters, activeTab, 20);

  return (
    <div className="cu-page">
      {loadError && <InlineAlert tone="danger">{loadError}</InlineAlert>}
      {publishFeedback && (
        <InlineAlert tone={publishFeedback.type === 'error' ? 'danger' : 'success'}>
          {publishFeedback.message}
        </InlineAlert>
      )}
      {/* Title & Publish Action Header */}
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title" style={{ fontSize: 24 }}>
            Roster Approval & Publishing
          </h1>
          <p className="cu-page-subtitle">
            Review roster changes, approve and publish to make them live for transport operations
          </p>
        </div>

        <div className="cu-header-controls">
          <Button
            leftIcon={<Send size={15} />}
            onClick={() => void handlePublish()}
            disabled={selectedCount === 0 || isPublishing}
          >
            {isPublishing ? 'Publishing…' : `Approve & Publish Selected (${selectedCount})`}
          </Button>
        </div>
      </div>

      {/* Tabs Header */}
      <div className="cu-card cu-card--flat">
        <div className="cu-chip-row" style={{ marginBottom: 18, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 12 }}>
          <button
            onClick={() => {
              setActiveTab('pending');
              setSelectedIds([]);
            }}
            className={`cu-chip${activeTab === 'pending' ? ' cu-chip--active' : ''}`}
          >
            Pending Approval ({pendingRosters.length})
          </button>
          <button
            onClick={() => {
              setActiveTab('published');
              setSelectedIds([]);
            }}
            className={`cu-chip${activeTab === 'published' ? ' cu-chip--active' : ''}`}
          >
            Published Rosters ({publishedRosters.length})
          </button>
        </div>

        {/* Approval Table */}
        {loading ? (
          <ContentLoadingSkeleton kind="table" count={5} label="Loading roster batches…" />
        ) : displayRosters.length === 0 ? (
          <div className="cu-empty" style={{ border: 'none', background: 'transparent' }}>
            <div className="cu-empty-text" style={{ maxWidth: 'none' }}>
              No {activeTab === 'published' ? 'published' : 'pending'} rosters found. Upload a roster spreadsheet to create a new batch.
            </div>
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        checked={selectableRosters.length > 0 && selectableRosters.every((roster) => selectedIds.includes(roster.id))}
                        disabled={selectableRosters.length === 0 || isPublishing}
                        onChange={(e) => setSelectedIds(e.target.checked ? selectableRosters.map((roster) => roster.id) : [])}
                      />
                    </th>
                    <th>Roster Identifier</th>
                    <th>Period</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRosters.map((v) => {
                    const isSelected = selectedIds.includes(v.id);
                    const isPublished = v.status === 'PUBLISHED';
                    return (
                      <tr key={v.id} style={{ backgroundColor: isSelected ? '#F8FAFC' : 'transparent' }}>
                        <td>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={isPublished || isPublishing}
                            onChange={() => toggleSelect(v.id)}
                          />
                        </td>
                        <td style={{ fontWeight: 800 }}>
                          {v.id.slice(0, 8)} · {v.office?.name ?? '—'}
                        </td>
                        <td className="small-text" style={{ color: 'var(--text-secondary)' }}>
                          {new Date(v.rosterDate).toLocaleDateString()}
                        </td>
                        <td>
                          <span className={`cu-pill ${isPublished ? 'cu-pill--success' : 'cu-pill--warning'}`}>
                            {v.status}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleReview(v.id)}
                            disabled={reviewingRosterId === v.id}
                          >
                            {reviewingRosterId === v.id ? 'Opening…' : 'Review'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <LazyScrollSentinel sentinelRef={sentinelRef} hasMore={hasMore} label="Loading more rosters…" />
          </>
        )}
      </div>
      {reviewError && <InlineAlert tone="danger">{reviewError}</InlineAlert>}
      {reviewingRosterId && !reviewedRoster && (
        <section className="cu-card cu-card--flat">
          <ContentLoadingSkeleton kind="table" count={4} label="Loading roster details…" />
        </section>
      )}
      {reviewedRoster && (
        <section className="cu-card cu-card--flat">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <h2 className="cu-card-title" style={{ margin: 0 }}>
              Roster {reviewedRoster.id.slice(0, 8)} · {reviewedRoster.office?.name ?? '—'}
            </h2>
            <Button variant="outline" size="sm" onClick={() => setReviewedRoster(null)}>Close</Button>
          </div>
          <p className="small-text" style={{ color: 'var(--text-secondary)' }}>
            {new Date(reviewedRoster.rosterDate).toLocaleDateString()} · {reviewedRoster.shiftTime} · {reviewedRoster.direction} · {reviewedRoster.status}
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr><th>Employee</th><th>Direction</th><th>Shift</th><th>Status</th></tr>
              </thead>
              <tbody>
                {reviewedRoster.requests.map((request) => (
                  <tr key={request.id}>
                    <td>{request.employee?.fullName ?? request.employeeId}</td>
                    <td>{request.direction}</td>
                    <td>{request.shiftTime}</td>
                    <td>{request.status}</td>
                  </tr>
                ))}
                {reviewedRoster.requests.length === 0 && (
                  <tr><td colSpan={4}>No saved requests in this roster.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
