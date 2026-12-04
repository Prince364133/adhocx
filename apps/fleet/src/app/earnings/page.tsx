'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  FleetEarningsResponseDto,
  FleetPayoutRecordDto,
  FleetShortfallRecordDto,
} from '@adhocx/contracts';
import { Download, Wallet } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { getFleetToken, getStoredFleetUser } from '../../lib/auth/session';
import { CardsGridSkeleton } from '../../components/common/Skeletons';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  SideDrawer,
  StatusBadge,
} from '../../components/common/StatePrimitives';

function getMonthRange(offsetMonths: number) {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths + 1, 0));
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  };
}

function formatINR(value: number): string {
  return `₹${Math.round(value || 0).toLocaleString('en-IN')}`;
}

export default function FleetEarningsPage() {
  const user = getStoredFleetUser();
  const isOwner = user?.role === 'FLEET_OWNER';
  const canViewEarnings = isOwner || Boolean(user?.permissions?.includes('VIEW_EARNINGS'));

  const [periodMode, setPeriodMode] = useState<'THIS_MONTH' | 'PREV_MONTH' | 'CUSTOM'>('THIS_MONTH');
  const [from, setFrom] = useState(() => getMonthRange(0).from);
  const [to, setTo] = useState(() => getMonthRange(0).to);
  const [activeTab, setActiveTab] = useState<'payouts' | 'drivers' | 'shortfall'>(
    isOwner ? 'payouts' : 'drivers',
  );

  const [earnings, setEarnings] = useState<FleetEarningsResponseDto | null>(null);
  const [payouts, setPayouts] = useState<FleetPayoutRecordDto[]>([]);
  const [payoutStatusFilter, setPayoutStatusFilter] = useState<string>('ALL');
  const [payoutPage, setPayoutPage] = useState(1);
  const [payoutTotal, setPayoutTotal] = useState(0);
  const [shortfalls, setShortfalls] = useState<FleetShortfallRecordDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [payoutDrawerOpen, setPayoutDrawerOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [confirmPayout, setConfirmPayout] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [selectedPayout, setSelectedPayout] = useState<FleetPayoutRecordDto | null>(null);

  const selectPeriod = (mode: 'THIS_MONTH' | 'PREV_MONTH' | 'CUSTOM') => {
    setPeriodMode(mode);
    if (mode === 'THIS_MONTH') {
      const r = getMonthRange(0);
      setFrom(r.from);
      setTo(r.to);
    } else if (mode === 'PREV_MONTH') {
      const r = getMonthRange(-1);
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const loadFinance = useCallback(async () => {
    if (!canViewEarnings) {
      setLoading(false);
      setError('You do not have VIEW_EARNINGS permission. Ask your Fleet Owner to enable it in Admin.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [earnRes, payoutRes, shortfallRes] = await Promise.all([
        fleetApi.getEarnings({ from: from || undefined, to: to || undefined }),
        isOwner
          ? fleetApi.listPayouts({
              status: payoutStatusFilter !== 'ALL' ? payoutStatusFilter : undefined,
              page: payoutPage,
              limit: 15,
            })
          : Promise.resolve({ items: [], total: 0, page: 1, limit: 15 }),
        isOwner ? fleetApi.getShortfallClaims() : Promise.resolve([]),
      ]);
      setEarnings(earnRes);
      setPayouts(payoutRes.items || []);
      setPayoutTotal(payoutRes.total || 0);
      setShortfalls(shortfallRes || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load fleet earnings and payouts.');
    } finally {
      setLoading(false);
    }
  }, [from, to, isOwner, canViewEarnings, payoutStatusFilter, payoutPage]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  const handleDownloadCsv = async () => {
    const url = fleetApi.getEarningsExportUrl({ from: from || undefined, to: to || undefined });
    const token = getFleetToken();
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!res.ok) {
      setError('Failed to export earnings statement. Please try again.');
      return;
    }
    const csv = await res.text();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `fleet-earnings-${from}-to-${to}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleRequestPayout = async () => {
    const num = Number(payoutAmount);
    if (!Number.isFinite(num) || num <= 0) return;
    setRequestingPayout(true);
    setError(null);
    try {
      await fleetApi.requestPayout({
        amount: num,
        periodStart: from || undefined,
        periodEnd: to || undefined,
        notes: payoutNotes.trim() || undefined,
      });
      setConfirmPayout(false);
      setPayoutDrawerOpen(false);
      setPayoutAmount('');
      setPayoutNotes('');
      await loadFinance();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Payout request failed.');
      setConfirmPayout(false);
    } finally {
      setRequestingPayout(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {/* Period Controls & Export */}
      <div
        className="fleet-card-tight"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.6rem',
        }}
      >
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {(['THIS_MONTH', 'PREV_MONTH', 'CUSTOM'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => selectPeriod(m)}
              className={`fleet-btn fleet-btn-sm ${periodMode === m ? 'fleet-btn-primary' : 'fleet-btn-secondary'}`}
            >
              {m === 'THIS_MONTH' ? 'This Month' : m === 'PREV_MONTH' ? 'Previous Month' : 'Custom Range'}
            </button>
          ))}
          {periodMode === 'CUSTOM' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
              <input
                type="date"
                aria-label="Period start date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="fleet-input"
                style={{ width: '138px', height: '29px' }}
              />
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>to</span>
              <input
                type="date"
                aria-label="Period end date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="fleet-input"
                style={{ width: '138px', height: '29px' }}
              />
            </div>
          )}
        </div>

        {isOwner && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void handleDownloadCsv()}
              className="fleet-btn fleet-btn-sm fleet-btn-secondary"
            >
              <Download size={13} />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setPayoutDrawerOpen(true)}
              className="fleet-btn fleet-btn-sm fleet-btn-primary"
            >
              <Wallet size={13} />
              <span>Request Payout</span>
            </button>
          </div>
        )}
      </div>

      {error && <ErrorState message={error} onRetry={loadFinance} />}

      {/* Compact Financial Summary Cards */}
      {loading ? (
        <CardsGridSkeleton />
      ) : (
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem' }}>
          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Total Earnings</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem' }}>
              {formatINR(earnings?.totalEarnings ?? 0)}
            </div>
          </div>
          {earnings?.deductions !== undefined && (
            <div className="fleet-card-tight">
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Deductions</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem' }}>
                {formatINR(earnings.deductions)}
              </div>
            </div>
          )}
          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Net Amount</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--brand-primary)' }}>
              {formatINR(earnings?.netAmount ?? 0)}
            </div>
          </div>
          {earnings?.pendingAmount !== undefined && (
            <div className="fleet-card-tight">
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Pending Payouts</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem' }}>
                {formatINR(earnings.pendingAmount)}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tabs & Tables */}
      <div className="fleet-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '0.65rem 0.9rem 0' }}>
          <div className="fleet-tabs">
            {isOwner && (
              <button
                type="button"
                onClick={() => setActiveTab('payouts')}
                className={`fleet-tab ${activeTab === 'payouts' ? 'is-active' : ''}`}
              >
                Payout History
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('drivers')}
              className={`fleet-tab ${activeTab === 'drivers' ? 'is-active' : ''}`}
            >
              Driver-Wise Earnings
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => setActiveTab('shortfall')}
                className={`fleet-tab ${activeTab === 'shortfall' ? 'is-active' : ''}`}
              >
                Shortfall Compensation
              </button>
            )}
          </div>
        </div>

        <div style={{ padding: '0.65rem 0 0' }}>
          {activeTab === 'payouts' && isOwner && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0 0.75rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <label htmlFor="payout-status-filter" style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    Status:
                  </label>
                  <select
                    id="payout-status-filter"
                    value={payoutStatusFilter}
                    onChange={(e) => {
                      setPayoutStatusFilter(e.target.value);
                      setPayoutPage(1);
                    }}
                    className="fleet-select"
                    style={{ maxWidth: '170px', padding: '0.3rem 0.5rem', fontSize: '0.78rem' }}
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="REQUESTED">Requested</option>
                    <option value="UNDER_REVIEW">Under Review</option>
                    <option value="APPROVED">Approved</option>
                    <option value="SETTLED">Settled</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>
                {payoutTotal > 15 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.76rem' }}>
                    <button
                      type="button"
                      disabled={payoutPage <= 1}
                      onClick={() => setPayoutPage((p) => Math.max(1, p - 1))}
                      className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    >
                      Prev
                    </button>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Page {payoutPage} of {Math.max(1, Math.ceil(payoutTotal / 15))}
                    </span>
                    <button
                      type="button"
                      disabled={payoutPage >= Math.ceil(payoutTotal / 15)}
                      onClick={() => setPayoutPage((p) => p + 1)}
                      className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
              {payouts.length === 0 ? (
                <div style={{ padding: '0.75rem' }}>
                  <EmptyState title="No Payout Requests" description="Your submitted fleet payout requests will appear here." />
                </div>
              ) : (
                <div className="fleet-table-wrap">
                  <table className="fleet-table">
                    <thead>
                      <tr>
                        <th>Reference</th>
                        <th>Period</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Created</th>
                        <th style={{ textAlign: 'right' }}>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payouts.map((p) => (
                        <tr key={p.id} onClick={() => setSelectedPayout(p)} style={{ cursor: 'pointer' }}>
                          <td style={{ fontWeight: 600 }}>{p.referenceCode}</td>
                          <td style={{ color: 'var(--text-secondary)' }}>
                            {p.periodStart && p.periodEnd ? `${p.periodStart} → ${p.periodEnd}` : '—'}
                          </td>
                          <td style={{ fontWeight: 700 }}>{formatINR(p.amount)}</td>
                          <td>
                            <StatusBadge status={p.status} />
                          </td>
                          <td style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                            {new Date(p.createdAt).toLocaleDateString()}
                          </td>
                          <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setSelectedPayout(p)}
                              className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'drivers' && (
            (earnings?.driverBreakdown || []).length === 0 ? (
              <div style={{ padding: '0.75rem' }}>
                <EmptyState title="No Driver Earnings" description="Driver-wise breakdown will appear once rides are completed in this period." />
              </div>
            ) : (
              <div className="fleet-table-wrap">
                <table className="fleet-table">
                  <thead>
                    <tr>
                      <th>Driver</th>
                      <th>Completed Trips</th>
                      <th style={{ textAlign: 'right' }}>Earnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earnings?.driverBreakdown.map((d) => (
                      <tr key={d.driverId}>
                        <td style={{ fontWeight: 600 }}>{d.driverName}</td>
                        <td>{d.trips}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatINR(d.earnings)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {activeTab === 'shortfall' && isOwner && (
            shortfalls.length === 0 ? (
              <div style={{ padding: '0.75rem' }}>
                <EmptyState title="No Shortfall Claims" description="Minimum-trip guarantee shortfall adjustments will appear here." />
              </div>
            ) : (
              <div className="fleet-table-wrap">
                <table className="fleet-table">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Required / Offered</th>
                      <th>Shortfall</th>
                      <th>Compensation</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shortfalls.map((sf) => (
                      <tr key={sf.id}>
                        <td style={{ fontWeight: 600 }}>
                          {new Date(sf.periodStart).toLocaleDateString('en-IN')} →{' '}
                          {new Date(sf.periodEnd).toLocaleDateString('en-IN')}
                        </td>
                        <td>{sf.minimumTripsRequired} / {sf.actualTripsOffered}</td>
                        <td>{sf.shortfallTrips} trips</td>
                        <td style={{ fontWeight: 700 }}>{formatINR(sf.compensationAmount ?? 0)}</td>
                        <td>
                          <StatusBadge status={sf.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      </div>

      {/* Payout Detail Side Drawer */}
      <SideDrawer
        isOpen={Boolean(selectedPayout)}
        title="Payout Details"
        subtitle={selectedPayout?.referenceCode}
        width="430px"
        onClose={() => setSelectedPayout(null)}
      >
        {selectedPayout && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', fontSize: '0.84rem' }}>
            <div className="fleet-card-tight" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Amount</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 800, marginTop: '0.15rem' }}>
                  {formatINR(selectedPayout.amount)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Status</div>
                <div style={{ marginTop: '0.15rem' }}>
                  <StatusBadge status={selectedPayout.status} />
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Period</div>
                <div style={{ marginTop: '0.15rem' }}>
                  {selectedPayout.periodStart && selectedPayout.periodEnd
                    ? `${selectedPayout.periodStart} → ${selectedPayout.periodEnd}`
                    : '—'}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Requested On</div>
                <div style={{ marginTop: '0.15rem' }}>{new Date(selectedPayout.createdAt).toLocaleString()}</div>
              </div>
              {selectedPayout.settledAt && (
                <div style={{ gridColumn: 'span 2' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Settled On</div>
                  <div style={{ marginTop: '0.15rem' }}>{new Date(selectedPayout.settledAt).toLocaleString()}</div>
                </div>
              )}
            </div>

            {selectedPayout.rejectionReason && (
              <div
                className="fleet-card-tight"
                style={{
                  background: 'var(--color-danger-bg)',
                  borderColor: 'rgba(185, 28, 28, 0.25)',
                  color: 'var(--color-danger)',
                }}
              >
                <div style={{ fontSize: '0.74rem', fontWeight: 700 }}>Rejection Reason</div>
                <div style={{ marginTop: '0.2rem' }}>{selectedPayout.rejectionReason}</div>
              </div>
            )}
          </div>
        )}
      </SideDrawer>

      {/* Request Fleet Payout Side Drawer */}
      <SideDrawer
        isOpen={payoutDrawerOpen && isOwner}
        title="Request Fleet Payout"
        subtitle={`Submit a payout request for ${from} to ${to}`}
        width="440px"
        onClose={() => setPayoutDrawerOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (payoutAmount && Number(payoutAmount) > 0) {
              setConfirmPayout(true);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
        >
          <div>
            <label className="fleet-label" htmlFor="payout-amount">Request Payout Amount (INR) *</label>
            <input
              id="payout-amount"
              type="number"
              min="1"
              required
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(e.target.value)}
              placeholder="e.g. 15000"
              className="fleet-input"
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="payout-period-display">Settlement Period</label>
            <input
              id="payout-period-display"
              type="text"
              readOnly
              value={`${from} → ${to}`}
              className="fleet-input"
              style={{ background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' }}
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="payout-notes">Optional Notes</label>
            <textarea
              id="payout-notes"
              rows={3}
              value={payoutNotes}
              onChange={(e) => setPayoutNotes(e.target.value)}
              placeholder="Settlement cycle notes or bank reference remarks..."
              className="fleet-textarea"
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.8rem' }}>
            <button
              type="button"
              onClick={() => setPayoutDrawerOpen(false)}
              className="fleet-btn fleet-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!payoutAmount || Number(payoutAmount) <= 0}
              className="fleet-btn fleet-btn-primary"
            >
              <Wallet size={14} />
              <span>Request Payout</span>
            </button>
          </div>
        </form>
      </SideDrawer>

      <ConfirmDialog
        isOpen={confirmPayout}
        title="Confirm Fleet Payout Request?"
        description={`Submit a payout request for ${formatINR(Number(payoutAmount || 0))} for the selected period?`}
        confirmLabel="Submit Request"
        isLoading={requestingPayout}
        onConfirm={handleRequestPayout}
        onClose={() => setConfirmPayout(false)}
      />
    </div>
  );
}
