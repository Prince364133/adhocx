'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { FleetTripListItemDto } from '@adhocx/contracts';
import { Download, Route, Search } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { FleetFilterBar } from '../../components/common/FleetFilterBar';
import { TablePageSkeleton } from '../../components/common/Skeletons';
import { EmptyState, ErrorState, StatusBadge } from '../../components/common/StatePrimitives';

function formatINR(value: number): string {
  return `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function FleetTripsPage() {
  const router = useRouter();
  const [items, setItems] = useState<FleetTripListItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [source, setSource] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');

  const loadTrips = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.listTrips({
        source,
        status,
        from: from || undefined,
        to: to || undefined,
        search: search.trim() || undefined,
        page,
        limit: 20,
      });
      setItems(res.items || []);
      setTotal(res.total || 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load fleet trips.');
    } finally {
      setLoading(false);
    }
  }, [source, status, from, to, search, page]);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  const totalPages = Math.max(1, Math.ceil(total / 20));
  const totalRevenue = items.reduce((s, t) => s + (t.earnings || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <Route size={18} color="var(--brand-primary)" />
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>Fleet Trips & Route Ledger</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {total} trips · Page revenue: <strong>{formatINR(totalRevenue)}</strong>
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              await fleetApi.downloadTripsExcel({
                source,
                status,
                from: from || undefined,
                to: to || undefined,
                search: search.trim() || undefined,
              });
            } finally {
              setExporting(false);
            }
          }}
          className="fleet-btn fleet-btn-sm fleet-btn-primary"
        >
          <Download size={14} />
          <span>{exporting ? 'Exporting...' : 'Export Excel (.xlsx)'}</span>
        </button>
      </div>

      <FleetFilterBar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Search driver, plate, pickup, drop, client..."
        selects={[
          {
            id: 'trips-source-filter',
            ariaLabel: 'Filter by trip source',
            value: source,
            onChange: (val) => {
              setSource(val);
              setPage(1);
            },
            options: [
              { value: 'ALL', label: 'All Sources' },
              { value: 'ON_DEMAND', label: 'On-Demand' },
              { value: 'CORPORATE_ETS', label: 'Corporate ETS' },
            ],
          },
          {
            id: 'trips-status-filter',
            ariaLabel: 'Filter by trip status',
            value: status,
            onChange: (val) => {
              setStatus(val);
              setPage(1);
            },
            options: [
              { value: 'ALL', label: 'All Statuses' },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'IN_PROGRESS', label: 'In Progress' },
              { value: 'CANCELLED', label: 'Cancelled' },
            ],
          },
        ]}
        fromDate={from}
        toDate={to}
        onFromDateChange={(val) => {
          setFrom(val);
          setPage(1);
        }}
        onToDateChange={(val) => {
          setTo(val);
          setPage(1);
        }}
        hasActiveFilters={Boolean(search.trim() || source !== 'ALL' || status !== 'ALL' || from || to)}
        onReset={() => {
          setSearch('');
          setSource('ALL');
          setStatus('ALL');
          setFrom('');
          setTo('');
          setPage(1);
        }}
      />

      {error && <ErrorState message={error} onRetry={loadTrips} />}
      {loading ? (
        <TablePageSkeleton />
      ) : items.length === 0 ? (
        <EmptyState title="No Trips Found" description="No fleet trips match your active filter criteria." />
      ) : (
        <div className="fleet-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="fleet-table-wrap">
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Trip</th>
                  <th>Source</th>
                  <th>Driver & Vehicle</th>
                  <th>Client</th>
                  <th>Route</th>
                  <th>Distance</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Money Earned</th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => (
                  <tr
                    key={`${t.source}-${t.id}`}
                    onClick={() => router.push(`/trips/${t.id}?source=${t.source}`)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>{t.id.slice(0, 8)}...</td>
                    <td>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.45rem', borderRadius: '4px', background: t.source === 'CORPORATE_ETS' ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)', color: t.source === 'CORPORATE_ETS' ? '#3b82f6' : '#10b981' }}>
                        {t.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{t.driverName}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{t.vehiclePlate || '—'}</div>
                    </td>
                    <td style={{ fontSize: '0.78rem' }}>{t.customerLabel || '—'}</td>
                    <td style={{ fontSize: '0.78rem', maxWidth: '280px' }}>{t.pickupAddress} → {t.dropAddress}</td>
                    <td>{t.distanceKm != null ? `${t.distanceKm} km` : '—'}</td>
                    <td><StatusBadge status={t.status} /></td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatINR(t.earnings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 1rem', borderTop: '1px solid var(--border-subtle)', fontSize: '0.78rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Page {page} of {totalPages}</span>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="fleet-btn fleet-btn-sm fleet-btn-secondary">Prev</button>
                <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">Next</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
