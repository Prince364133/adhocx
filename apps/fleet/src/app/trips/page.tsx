'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { FleetTripListItemDto } from '@adhocx/contracts';
import { Download, Route, Upload } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { FleetFilterBar } from '../../components/common/FleetFilterBar';
import { DateRangePickerPopover, formatShortCalendarDate } from '../../components/common/DateRangeFilterCard';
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
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<Awaited<ReturnType<typeof fleetApi.importTripsExcel>> | null>(null);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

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
  const dateRangeLabel = from && to
    ? `${formatShortCalendarDate(from)} – ${formatShortCalendarDate(to)}`
    : from
      ? `From ${formatShortCalendarDate(from)}`
      : to
        ? `To ${formatShortCalendarDate(to)}`
        : 'Select date range';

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
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={async () => {
              setImportError(null);
              try {
                await fleetApi.downloadTripImportTemplate();
              } catch (err: unknown) {
                setImportError(err instanceof Error ? err.message : 'Unable to download the import template.');
              }
            }}
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
          >
            <Download size={14} />
            <span>Download Template</span>
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => importInputRef.current?.click()}
            className="fleet-btn fleet-btn-sm fleet-btn-primary"
          >
            <Upload size={14} />
            <span>{importing ? 'Importing...' : 'Import Excel (.xlsx)'}</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            aria-label="Select trip import workbook"
            style={{ display: 'none' }}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              setImporting(true);
              setImportError(null);
              setImportResult(null);
              try {
                const result = await fleetApi.importTripsExcel(file);
                setImportResult(result);
                if (result.importedCount > 0) await loadTrips();
              } catch (err: unknown) {
                setImportError(err instanceof Error ? err.message : 'Unable to import trips from this workbook.');
              } finally {
                setImporting(false);
              }
            }}
          />
        </div>
      </div>

      {importError && <ErrorState message={importError} />}
      {importResult && (
        <div role="status" aria-live="polite" className="fleet-card-tight">
          <strong>{importResult.message}</strong>
          <div style={{ marginTop: '0.25rem', color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
            Imported {importResult.importedCount}; skipped {importResult.skippedCount}.
          </div>
          {importResult.errors.length > 0 && (
            <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.2rem', fontSize: '0.78rem' }}>
              {importResult.errors.map((item, index) => (
                <li key={`${item.row}-${index}`}>Row {item.row}: {item.reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}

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
        dateRangePicker={
          <DateRangePickerPopover
            label={dateRangeLabel}
            startDate={from || undefined}
            endDate={to || undefined}
            isOpen={datePickerOpen}
            onOpenChange={setDatePickerOpen}
            onApply={(start, end) => {
              setFrom(start);
              setTo(end);
              setPage(1);
            }}
          />
        }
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
