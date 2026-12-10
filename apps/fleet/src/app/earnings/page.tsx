'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  FleetBankAccountDto,
  FleetEarningsResponseDto,
  FleetPayoutRecordDto,
  FleetShortfallRecordDto,
} from '@adhocx/contracts';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Landmark,
  Wallet,
  XCircle,
} from 'lucide-react';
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

function formatINRPrecise(value: number): string {
  return `₹${(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function FleetEarningsPage() {
  const user = getStoredFleetUser();
  const isOwner = user?.role === 'FLEET_OWNER';
  const canViewEarnings = isOwner || Boolean(user?.permissions?.includes('VIEW_EARNINGS'));

  const [periodMode, setPeriodMode] = useState<'THIS_MONTH' | 'PREV_MONTH' | 'CUSTOM'>('THIS_MONTH');
  const [from, setFrom] = useState(() => getMonthRange(0).from);
  const [to, setTo] = useState(() => getMonthRange(0).to);
  const [activeTab, setActiveTab] = useState<
    'payouts' | 'drivers' | 'trips' | 'cancellations' | 'shortfall'
  >(
    isOwner ? 'payouts' : 'drivers',
  );

  const [earnings, setEarnings] = useState<FleetEarningsResponseDto | null>(null);
  const [payouts, setPayouts] = useState<FleetPayoutRecordDto[]>([]);
  const [payoutStatusFilter, setPayoutStatusFilter] = useState<string>('ALL');
  const [payoutPage, setPayoutPage] = useState(1);
  const [payoutTotal, setPayoutTotal] = useState(0);
  const [shortfalls, setShortfalls] = useState<FleetShortfallRecordDto[]>([]);
  const [bankAccount, setBankAccount] = useState<FleetBankAccountDto>({ status: 'NOT_SUBMITTED' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [payoutDrawerOpen, setPayoutDrawerOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [confirmPayout, setConfirmPayout] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [selectedPayout, setSelectedPayout] = useState<FleetPayoutRecordDto | null>(null);

  // Bank Account Submission SideDrawer
  const [bankDrawerOpen, setBankDrawerOpen] = useState(false);
  const [bankForm, setBankForm] = useState({
    accountHolderName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    bankName: '',
    branchName: '',
    upiId: '',
  });
  const [bankSubmitting, setBankSubmitting] = useState(false);
  const [bankError, setBankError] = useState<string | null>(null);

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
      const [earnRes, payoutRes, shortfallRes, bankRes] = await Promise.all([
        fleetApi.getEarnings({ from: from || undefined, to: to || undefined }),
        isOwner
          ? fleetApi.listPayouts({
              status: payoutStatusFilter !== 'ALL' ? payoutStatusFilter : undefined,
              page: payoutPage,
              limit: 15,
            })
          : Promise.resolve({ items: [], total: 0, page: 1, limit: 15 }),
        isOwner ? fleetApi.getShortfallClaims() : Promise.resolve([]),
        fleetApi.getBankAccount().catch(() => ({ status: 'NOT_SUBMITTED' as const })),
      ]);
      setEarnings(earnRes);
      setPayouts(payoutRes.items || []);
      setPayoutTotal(payoutRes.total || 0);
      setShortfalls(shortfallRes || []);
      setBankAccount(earnRes.bankAccount || bankRes);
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

  const openBankDrawer = () => {
    setBankForm({
      accountHolderName: bankAccount.accountHolderName || user?.fullName || '',
      accountNumber: bankAccount.accountNumber || '',
      confirmAccountNumber: bankAccount.accountNumber || '',
      ifsc: bankAccount.ifsc || '',
      bankName: bankAccount.bankName || '',
      branchName: bankAccount.branchName || '',
      upiId: bankAccount.upiId || '',
    });
    setBankError(null);
    setBankDrawerOpen(true);
  };

  const handleSubmitBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankError(null);

    const acc = bankForm.accountNumber.trim().replace(/\s+/g, '');
    const conf = bankForm.confirmAccountNumber.trim().replace(/\s+/g, '');
    const ifsc = bankForm.ifsc.trim().toUpperCase();
    const holder = bankForm.accountHolderName.trim();

    if (holder.length < 2) {
      setBankError('Account holder name is required.');
      return;
    }
    if (!/^\d{9,18}$/.test(acc)) {
      setBankError('Account number must be 9 to 18 digits.');
      return;
    }
    if (acc !== conf) {
      setBankError('Account number and confirmation do not match.');
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      setBankError('Invalid IFSC format (e.g. HDFC0001234).');
      return;
    }

    setBankSubmitting(true);
    try {
      const saved = await fleetApi.submitBankAccount({
        accountNumber: acc,
        ifsc,
        accountHolderName: holder,
        bankName: bankForm.bankName.trim() || undefined,
        branchName: bankForm.branchName.trim() || undefined,
        upiId: bankForm.upiId.trim() || undefined,
      });
      setBankAccount(saved);
      setBankDrawerOpen(false);
      setBanner('Bank account submitted for verification.');
      await loadFinance();
    } catch (err: unknown) {
      setBankError(err instanceof Error ? err.message : 'Unable to submit bank account.');
    } finally {
      setBankSubmitting(false);
    }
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
      setBanner(`Payout request of ${formatINR(num)} submitted.`);
      await loadFinance();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Payout request failed.');
      setConfirmPayout(false);
    } finally {
      setRequestingPayout(false);
    }
  };

  const renderBankStatusChip = () => {
    if (bankAccount.status === 'VERIFIED') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            padding: '0.2rem 0.6rem',
            borderRadius: '9999px',
            fontSize: '0.74rem',
            fontWeight: 700,
            background: 'var(--color-success-bg)',
            color: 'var(--color-success)',
          }}
        >
          <CheckCircle2 size={13} /> Verified for Payouts
        </span>
      );
    }
    if (bankAccount.status === 'PENDING') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            padding: '0.2rem 0.6rem',
            borderRadius: '9999px',
            fontSize: '0.74rem',
            fontWeight: 700,
            background: 'var(--color-warning-bg)',
            color: 'var(--color-warning)',
          }}
        >
          <Clock size={13} /> Pending Admin Verification
        </span>
      );
    }
    if (bankAccount.status === 'REJECTED') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            padding: '0.2rem 0.6rem',
            borderRadius: '9999px',
            fontSize: '0.74rem',
            fontWeight: 700,
            background: 'var(--color-danger-bg)',
            color: 'var(--color-danger)',
          }}
        >
          <XCircle size={13} /> Verification Rejected
        </span>
      );
    }
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.3rem',
          padding: '0.2rem 0.6rem',
          borderRadius: '9999px',
          fontSize: '0.74rem',
          fontWeight: 700,
          background: 'var(--bg-surface-muted)',
          color: 'var(--text-muted)',
        }}
      >
        <AlertTriangle size={13} /> Not Submitted
      </span>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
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
              onClick={openBankDrawer}
              className="fleet-btn fleet-btn-sm fleet-btn-secondary"
            >
              <Landmark size={13} />
              <span>{bankAccount.status === 'NOT_SUBMITTED' ? 'Add Bank Account' : 'Bank Account'}</span>
            </button>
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

      {banner && (
        <div
          className="fleet-card-tight"
          style={{
            background: 'var(--color-success-bg)',
            color: 'var(--color-success)',
            fontWeight: 600,
            fontSize: '0.82rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', fontWeight: 700 }}
          >
            ✕
          </button>
        </div>
      )}

      {error && <ErrorState message={error} onRetry={loadFinance} />}

      {/* Enterprise Financial Summary KPIs */}
      {loading ? (
        <CardsGridSkeleton />
      ) : (
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem' }}>
          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Period Earnings</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem' }}>
              {formatINR(earnings?.totalEarnings ?? 0)}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              {earnings?.completedTrips ?? 0} trips · {earnings?.activeDrivers ?? 0} active drivers
            </div>
          </div>

          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Available for Payout</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--brand-primary)' }}>
              {formatINR(earnings?.availableBalance ?? earnings?.netAmount ?? 0)}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              Eligible withdrawable balance
            </div>
          </div>

          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Pending Payouts</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--color-warning)' }}>
              {formatINR(earnings?.pendingAmount ?? 0)}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              Requested / under review
            </div>
          </div>

          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Settled Payouts</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--color-success)' }}>
              {formatINR(earnings?.settledAmount ?? 0)}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              Avg/trip: {formatINR(earnings?.averageEarningPerTrip ?? 0)}
            </div>
          </div>

          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Shortfall Compensation</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem' }}>
              {formatINR(earnings?.shortfallCompensationTotal ?? 0)}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              {shortfalls.length} recorded claim(s)
            </div>
          </div>

          <div className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Cancellation Earnings</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--color-success)' }}>
              {formatINR(earnings?.totalCancellationEarnings ?? 0)}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              Driver share of vendor cancellation charges
            </div>
          </div>
        </section>
      )}

      {/* Bank Account Settlement Destination Card */}
      <section
        className="fleet-card-tight"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.85rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              background: 'var(--brand-primary-subtle)',
              color: 'var(--brand-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Building2 size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>Payout Bank Account</span>
              {renderBankStatusChip()}
            </div>
            {bankAccount.status === 'NOT_SUBMITTED' ? (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                Submit your fleet bank account details (Account No. & IFSC) for Admin verification and direct bank payouts.
              </div>
            ) : (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                <strong>{bankAccount.bankName || 'Bank'}</strong> · {bankAccount.maskedAccountNumber} · IFSC:{' '}
                <strong>{bankAccount.ifsc}</strong> · Holder: {bankAccount.accountHolderName}
                {bankAccount.status === 'REJECTED' && bankAccount.rejectionReason
                  ? ` · Reason: ${bankAccount.rejectionReason}`
                  : ''}
              </div>
            )}
          </div>
        </div>

        {isOwner && (
          <button
            type="button"
            onClick={openBankDrawer}
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
          >
            <Landmark size={13} />
            <span>{bankAccount.status === 'NOT_SUBMITTED' ? 'Submit Bank Account' : 'Update Bank Details'}</span>
          </button>
        )}
      </section>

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
                Payout History ({payouts.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('drivers')}
              className={`fleet-tab ${activeTab === 'drivers' ? 'is-active' : ''}`}
            >
              Driver-Wise Earnings ({earnings?.driverBreakdown?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('trips')}
              className={`fleet-tab ${activeTab === 'trips' ? 'is-active' : ''}`}
            >
              Trip Ledger ({earnings?.recentTrips?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cancellations')}
              className={`fleet-tab ${activeTab === 'cancellations' ? 'is-active' : ''}`}
            >
              Cancellation Compensation ({earnings?.cancellationCompensations?.length || 0})
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => setActiveTab('shortfall')}
                className={`fleet-tab ${activeTab === 'shortfall' ? 'is-active' : ''}`}
              >
                Shortfall Compensation ({shortfalls.length})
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
                        <th>Requested</th>
                        <th style={{ textAlign: 'right' }}>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payouts.map((p) => (
                        <tr key={p.id} onClick={() => setSelectedPayout(p)} style={{ cursor: 'pointer' }}>
                          <td style={{ fontWeight: 600 }}>{p.referenceCode}</td>
                          <td style={{ color: 'var(--text-secondary)' }}>
                            {p.periodStart && p.periodEnd
                              ? `${new Date(p.periodStart).toLocaleDateString()} → ${new Date(p.periodEnd).toLocaleDateString()}`
                              : 'Cumulative'}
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
                      <th>Vehicle</th>
                      <th>Completed</th>
                      <th>Cancelled</th>
                      <th>Cancel. Charges</th>
                      <th>Gross Fare</th>
                      <th>Avg / Trip</th>
                      <th style={{ textAlign: 'right' }}>Net Earnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earnings?.driverBreakdown.map((d) => (
                      <tr key={d.driverId}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{d.driverName}</div>
                          {d.phone && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{d.phone}</div>
                          )}
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>
                          {d.vehiclePlate || '—'}
                          {d.vehicleType ? ` · ${d.vehicleType}` : ''}
                        </td>
                        <td>{d.trips}</td>
                        <td style={{ color: 'var(--text-muted)' }}>{d.cancelledTrips ?? 0}</td>
                        <td style={{ color: 'var(--color-success)', fontWeight: 600 }}>
                          {formatINR(d.cancellationEarnings ?? 0)}
                        </td>
                        <td>{formatINR(d.grossFare ?? d.earnings)}</td>
                        <td style={{ color: 'var(--text-secondary)' }}>{formatINR(d.avgPerTrip ?? 0)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatINR(d.earnings)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {activeTab === 'trips' && (
            (earnings?.recentTrips || []).length === 0 ? (
              <div style={{ padding: '0.75rem' }}>
                <EmptyState title="No Completed Trips" description="Completed trips for your fleet drivers in this period will appear here." />
              </div>
            ) : (
              <div className="fleet-table-wrap">
                <table className="fleet-table">
                  <thead>
                    <tr>
                      <th>Driver</th>
                      <th>Route</th>
                      <th>Distance</th>
                      <th>Gross Fare</th>
                      <th>Completed</th>
                      <th style={{ textAlign: 'right' }}>Fleet Earning</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earnings?.recentTrips?.map((t) => (
                      <tr key={t.tripId}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{t.driverName}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{t.vehiclePlate || '—'}</div>
                        </td>
                        <td style={{ maxWidth: '300px' }}>
                          <div style={{ fontSize: '0.78rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {t.pickupAddress} → {t.dropAddress}
                          </div>
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>
                          {t.distanceKm != null ? `${t.distanceKm.toFixed(1)} km` : '—'}
                        </td>
                        <td>{formatINR(t.fare)}</td>
                        <td style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {new Date(t.completedAt).toLocaleString()}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--color-success)' }}>
                          {formatINR(t.driverEarnings)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {activeTab === 'cancellations' && (
            (earnings?.cancellationCompensations || []).length === 0 ? (
              <div style={{ padding: '0.75rem' }}>
                <EmptyState
                  title="No Cancellation Compensation"
                  description="The fleet's 50% share of eligible vendor cancellation fees will be listed here by trip."
                />
              </div>
            ) : (
              <div className="fleet-table-wrap">
                <table className="fleet-table">
                  <thead>
                    <tr>
                      <th>Driver</th>
                      <th>Trip</th>
                      <th>Credited to Fleet</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earnings?.cancellationCompensations?.map((entry) => (
                      <tr key={`${entry.tripId}:${entry.driverId}`}>
                        <td>{entry.driverName}</td>
                        <td className="text-mono">{entry.tripId}</td>
                        <td style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {new Date(entry.receivedAt).toLocaleString('en-IN')}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--color-success)' }}>
                          {formatINRPrecise(entry.amount)}
                        </td>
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
                    ? `${new Date(selectedPayout.periodStart).toLocaleDateString()} → ${new Date(selectedPayout.periodEnd).toLocaleDateString()}`
                    : 'Cumulative'}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Requested On</div>
                <div style={{ marginTop: '0.15rem' }}>{new Date(selectedPayout.createdAt).toLocaleString()}</div>
              </div>
              {selectedPayout.settledAt && (
                <div style={{ gridColumn: 'span 2' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Settled On</div>
                  <div style={{ marginTop: '0.15rem', color: 'var(--color-success)', fontWeight: 600 }}>
                    {new Date(selectedPayout.settledAt).toLocaleString()}
                  </div>
                </div>
              )}
            </div>

            {selectedPayout.notes && (
              <div className="fleet-card-tight" style={{ whiteSpace: 'pre-wrap', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.2rem' }}>Remittance & Bank Notes</div>
                {selectedPayout.notes}
              </div>
            )}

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

      {/* Bank Account Submission / Update Side Drawer */}
      <SideDrawer
        isOpen={bankDrawerOpen && isOwner}
        title="Fleet Payout Bank Account"
        subtitle="Submit your bank account for Admin verification and NEFT/IMPS settlements"
        width="450px"
        onClose={() => !bankSubmitting && setBankDrawerOpen(false)}
      >
        <form onSubmit={handleSubmitBankAccount} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {bankError && (
            <div
              className="fleet-card-tight"
              style={{
                background: 'var(--color-danger-bg)',
                color: 'var(--color-danger)',
                fontSize: '0.8rem',
                fontWeight: 600,
              }}
            >
              {bankError}
            </div>
          )}

          <div>
            <label className="fleet-label" htmlFor="bank-holder">Account Holder / Business Name *</label>
            <input
              id="bank-holder"
              type="text"
              required
              value={bankForm.accountHolderName}
              onChange={(e) => setBankForm({ ...bankForm, accountHolderName: e.target.value })}
              placeholder="Legal account holder name"
              className="fleet-input"
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="bank-acc">Bank Account Number *</label>
            <input
              id="bank-acc"
              type="text"
              inputMode="numeric"
              required
              value={bankForm.accountNumber}
              onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value.replace(/\D/g, '') })}
              placeholder="9 to 18 digit account number"
              className="fleet-input"
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="bank-acc-confirm">Confirm Account Number *</label>
            <input
              id="bank-acc-confirm"
              type="text"
              inputMode="numeric"
              required
              value={bankForm.confirmAccountNumber}
              onChange={(e) => setBankForm({ ...bankForm, confirmAccountNumber: e.target.value.replace(/\D/g, '') })}
              placeholder="Re-enter account number"
              className="fleet-input"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
            <div>
              <label className="fleet-label" htmlFor="bank-ifsc">IFSC Code *</label>
              <input
                id="bank-ifsc"
                type="text"
                required
                maxLength={11}
                value={bankForm.ifsc}
                onChange={(e) => setBankForm({ ...bankForm, ifsc: e.target.value.toUpperCase().trim() })}
                placeholder="e.g. HDFC0001234"
                className="fleet-input"
              />
            </div>
            <div>
              <label className="fleet-label" htmlFor="bank-name">Bank Name (Optional)</label>
              <input
                id="bank-name"
                type="text"
                value={bankForm.bankName}
                onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                placeholder="Auto-detected from IFSC"
                className="fleet-input"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
            <div>
              <label className="fleet-label" htmlFor="bank-branch">Branch (Optional)</label>
              <input
                id="bank-branch"
                type="text"
                value={bankForm.branchName}
                onChange={(e) => setBankForm({ ...bankForm, branchName: e.target.value })}
                placeholder="Branch city/name"
                className="fleet-input"
              />
            </div>
            <div>
              <label className="fleet-label" htmlFor="bank-upi">UPI ID (Optional)</label>
              <input
                id="bank-upi"
                type="text"
                value={bankForm.upiId}
                onChange={(e) => setBankForm({ ...bankForm, upiId: e.target.value })}
                placeholder="fleet@upi"
                className="fleet-input"
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.8rem' }}>
            <button
              type="button"
              onClick={() => setBankDrawerOpen(false)}
              disabled={bankSubmitting}
              className="fleet-btn fleet-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={bankSubmitting}
              className="fleet-btn fleet-btn-primary"
            >
              <Landmark size={14} />
              <span>{bankSubmitting ? 'Submitting...' : 'Submit for Verification'}</span>
            </button>
          </div>
        </form>
      </SideDrawer>

      {/* Request Fleet Payout Side Drawer */}
      <SideDrawer
        isOpen={payoutDrawerOpen && isOwner}
        title="Request Fleet Payout"
        subtitle={`Available balance: ${formatINR(earnings?.availableBalance ?? earnings?.netAmount ?? 0)}`}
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
          <div className="fleet-card-tight" style={{ fontSize: '0.78rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
              <span style={{ fontWeight: 700 }}>Destination Bank Account</span>
              {renderBankStatusChip()}
            </div>
            {bankAccount.status === 'NOT_SUBMITTED' ? (
              <div style={{ color: 'var(--text-secondary)' }}>
                No bank account submitted yet.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setPayoutDrawerOpen(false);
                    openBankDrawer();
                  }}
                  style={{ background: 'transparent', border: 'none', color: 'var(--brand-primary)', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                >
                  Add bank account
                </button>
              </div>
            ) : (
              <div style={{ color: 'var(--text-secondary)' }}>
                {bankAccount.bankName} · {bankAccount.maskedAccountNumber} · {bankAccount.ifsc}
              </div>
            )}
          </div>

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
