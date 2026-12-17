'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { FleetDriverDetailDto, FleetDriverSummaryDto } from '@adhocx/contracts';
import { CalendarClock, Car, ShieldCheck, UserMinus, Users } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { getStoredFleetUser } from '../../lib/auth/session';
import { FleetFilterBar } from '../../components/common/FleetFilterBar';
import { DrawerSkeleton, TablePageSkeleton } from '../../components/common/Skeletons';
import {
  ActionMenu,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  SideDrawer,
  StatusBadge,
} from '../../components/common/StatePrimitives';

function formatINR(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export default function FleetDriversPage() {
  const router = useRouter();
  const storedUser = getStoredFleetUser();
  const isOwner = storedUser?.role === 'FLEET_OWNER';

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [verificationStatus, setVerificationStatus] = useState('ALL');
  const [page, setPage] = useState(1);

  const [drivers, setDrivers] = useState<FleetDriverSummaryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FleetDriverDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'profile' | 'trips' | 'earnings' | 'payouts'>('profile');
  const [periodFilter, setPeriodFilter] = useState<'ALL' | 'TODAY' | 'WEEK' | 'MONTH'>('ALL');

  const [showReassign, setShowReassign] = useState(false);
  const [plateInput, setPlateInput] = useState('');
  const [vehicleTypeInput, setVehicleTypeInput] = useState('');
  const [vehicleModelInput, setVehicleModelInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const loadDrivers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.listDrivers({
        search: search.trim() || undefined,
        status,
        verificationStatus,
        page,
        limit: 20,
      });
      setDrivers(res.items || []);
      setTotal(res.total || 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load fleet drivers.');
    } finally {
      setLoading(false);
    }
  }, [search, status, verificationStatus, page]);

  useEffect(() => {
    void loadDrivers();
  }, [loadDrivers]);

  const openDriverDrawer = async (driverId: string, openReassignForm = false) => {
    setSelectedDriverId(driverId);
    setDetailTab('profile');
    setShowReassign(openReassignForm);
    setActionError(null);
    setDetailLoading(true);
    try {
      const res = await fleetApi.getDriverDetail(driverId);
      setDetail(res);
      setPlateInput(res.vehiclePlate || '');
      setVehicleTypeInput(res.vehicleType || '');
      setVehicleModelInput(res.vehicleModel || '');
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to load driver profile.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleReassignVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDriverId || !plateInput.trim()) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await fleetApi.reassignVehicle(selectedDriverId, {
        vehiclePlate: plateInput.trim(),
        vehicleType: vehicleTypeInput.trim() || undefined,
        vehicleModel: vehicleModelInput.trim() || undefined,
      });
      setShowReassign(false);
      await openDriverDrawer(selectedDriverId);
      await loadDrivers();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to update vehicle assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveDriver = async () => {
    if (!selectedDriverId) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await fleetApi.removeDriver(selectedDriverId);
      setConfirmRemove(false);
      setSelectedDriverId(null);
      setDetail(null);
      await loadDrivers();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove driver.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasFilters = Boolean(search.trim() || status !== 'ALL' || verificationStatus !== 'ALL');
  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Compact Search & Filter Bar */}
      <FleetFilterBar
        search={search}
        onSearchChange={(val) => {
          setPage(1);
          setSearch(val);
        }}
        searchPlaceholder="Search driver name, ID, or phone..."
        selects={[
          {
            id: 'driver-verification-filter',
            ariaLabel: 'Filter by Admin verification status',
            value: verificationStatus,
            onChange: (val) => {
              setPage(1);
              setVerificationStatus(val);
            },
            options: [
              { value: 'ALL', label: 'All Verification States' },
              { value: 'VERIFIED', label: 'Verified (Shift Eligible)' },
              { value: 'UNDER_REVIEW', label: 'Verification Pending' },
              { value: 'PENDING', label: 'Onboarding Incomplete' },
              { value: 'REJECTED', label: 'Declined KYC' },
            ],
          },
          {
            id: 'driver-status-filter',
            ariaLabel: 'Filter by duty status',
            value: status,
            onChange: (val) => {
              setPage(1);
              setStatus(val);
            },
            options: [
              { value: 'ALL', label: 'All Duty Statuses' },
              { value: 'AVAILABLE', label: 'Available' },
              { value: 'BUSY', label: 'On Trip' },
              { value: 'OFFLINE', label: 'Offline' },
            ],
          },
        ]}
        hasActiveFilters={hasFilters}
        onReset={() => {
          setPage(1);
          setSearch('');
          setStatus('ALL');
          setVerificationStatus('ALL');
        }}
        rightSlot={
          <span
            style={{
              padding: '0.28rem 0.65rem',
              borderRadius: '9999px',
              background: 'var(--brand-primary-subtle)',
              color: 'var(--brand-primary)',
              fontSize: '0.74rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            {total} {total === 1 ? 'Driver' : 'Drivers'}
          </span>
        }
      />

      {error && <ErrorState message={error} onRetry={loadDrivers} />}

      {loading ? (
        <TablePageSkeleton />
      ) : drivers.length === 0 ? (
        <EmptyState
          icon={<Users size={18} />}
          title="No Fleet Drivers Found"
          description={
            hasFilters
              ? 'No drivers match your current search or status filters. Try clearing filters.'
              : 'Share your Fleet Code from the header so drivers can join your fleet during onboarding.'
          }
          action={
            hasFilters ? (
              <button
                type="button"
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                onClick={() => {
                  setSearch('');
                  setStatus('ALL');
                }}
              >
                Clear Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="fleet-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="fleet-table-wrap">
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Driver</th>
                  <th>Admin Verification</th>
                  <th>Duty Status</th>
                  <th>Active / Assigned Vehicle</th>
                  <th>Trips</th>
                  <th>Period Earnings</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {drivers.map((drv) => {
                  const initials = (drv.fullName || 'D')
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('');
                  return (
                  <tr
                    key={drv.id}
                    onClick={() => router.push(`/drivers/${drv.id}`)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <span
                          style={{
                            width: '34px',
                            height: '34px',
                            borderRadius: '9999px',
                            background: 'var(--brand-primary-subtle)',
                            border: '1px solid rgba(87, 40, 178, 0.2)',
                            color: 'var(--brand-primary)',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {initials || 'D'}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{drv.fullName}</div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {drv.phone}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.2rem' }}>
                        <StatusBadge status={drv.verificationStatus || 'PENDING'} />
                        {drv.verificationStatus !== 'VERIFIED' && (
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            {drv.verificationStatus === 'REJECTED'
                              ? 'KYC declined — ask driver to resubmit'
                              : 'Verification pending — shift locked'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={drv.availabilityStatus || 'OFFLINE'} />
                    </td>
                    <td>
                      {drv.vehiclePlate ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <span
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '7px',
                              background: 'var(--bg-surface-muted)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Car size={13} color="var(--brand-primary)" />
                          </span>
                          <div>
                            <div style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: '0.8rem' }}>{drv.vehiclePlate}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                              {[drv.vehicleType, drv.vehicleModel].filter(Boolean).join(' · ') || 'Commercial'}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>Unassigned</span>
                      )}
                    </td>
                    <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{drv.tripsInPeriod ?? 0}</td>
                    <td style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{formatINR(drv.earningsInPeriod ?? 0)}</td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                          type="button"
                          onClick={() => router.push(`/drivers/${drv.id}`)}
                          className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                        >
                          View
                        </button>
                        {isOwner && (
                          <ActionMenu
                            label={`Actions for ${drv.fullName}`}
                            items={[
                              ...(drv.verificationStatus === 'VERIFIED'
                                ? [
                                    {
                                      label: 'Assign / View Shifts',
                                      icon: <CalendarClock size={13} />,
                                      onClick: () => router.push(`/shifts?driverId=${drv.id}`),
                                    },
                                  ]
                                : []),
                              {
                                label: 'Reassign Vehicle',
                                icon: <Car size={13} />,
                                onClick: () => void openDriverDrawer(drv.id, true),
                              },
                              {
                                label: 'Remove from Fleet',
                                icon: <UserMinus size={13} />,
                                danger: true,
                                onClick: () => {
                                  setSelectedDriverId(drv.id);
                                  setConfirmRemove(true);
                                },
                              },
                            ]}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div
            style={{
              padding: '0.6rem 0.9rem',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
            }}
          >
            <span>
              Showing {drivers.length} of {total} driver{total === 1 ? '' : 's'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
              >
                Prev
              </button>
              <span>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Driver Profile Side Drawer */}
      <SideDrawer
        isOpen={Boolean(selectedDriverId)}
        title={detail?.fullName || 'Driver Profile'}
        subtitle={detail ? `${detail.phone} · ${detail.id}` : undefined}
        width="520px"
        onClose={() => {
          setSelectedDriverId(null);
          setShowReassign(false);
        }}
      >
        {detailLoading ? (
          <DrawerSkeleton />
        ) : detail ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {actionError && <ErrorState message={actionError} />}

            <div className="fleet-tabs">
              {(['profile', 'trips', 'earnings', 'payouts'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDetailTab(tab)}
                  className={`fleet-tab ${detailTab === tab ? 'is-active' : ''}`}
                  style={{ textTransform: 'capitalize' }}
                >
                  {tab}
                </button>
              ))}
            </div>

            {detailTab === 'profile' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div
                  className="fleet-card-tight"
                  style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.65rem', fontSize: '0.8rem' }}
                >
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Availability</div>
                    <div style={{ marginTop: '0.15rem' }}>
                      <StatusBadge status={detail.availabilityStatus || 'OFFLINE'} />
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Verification</div>
                    <div style={{ marginTop: '0.15rem' }}>
                      <StatusBadge status={detail.verificationStatus || 'VERIFIED'} />
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Assigned Vehicle</div>
                    <div style={{ fontWeight: 600, marginTop: '0.15rem' }}>{detail.vehiclePlate || 'Unassigned'}</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Model / Type</div>
                    <div style={{ fontWeight: 600, marginTop: '0.15rem' }}>
                      {[detail.vehicleType, detail.vehicleModel].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </div>
                </div>

                {isOwner && (
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setShowReassign((v) => !v)}
                      className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    >
                      {showReassign ? 'Cancel Reassign' : 'Reassign Vehicle'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(true)}
                      className="fleet-btn fleet-btn-sm fleet-btn-danger"
                    >
                      Remove from Fleet
                    </button>
                  </div>
                )}

                {showReassign && isOwner && (
                  <form
                    onSubmit={handleReassignVehicle}
                    className="fleet-card-tight"
                    style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', background: 'var(--bg-surface-hover)' }}
                  >
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Update 1:1 Vehicle Assignment</div>
                    <div>
                      <label className="fleet-label" htmlFor="reassign-plate">Vehicle Plate *</label>
                      <input
                        id="reassign-plate"
                        required
                        value={plateInput}
                        onChange={(e) => setPlateInput(e.target.value)}
                        placeholder="e.g. KA01MX4401"
                        className="fleet-input"
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem' }}>
                      <div>
                        <label className="fleet-label" htmlFor="reassign-type">Vehicle Type</label>
                        <input
                          id="reassign-type"
                          value={vehicleTypeInput}
                          onChange={(e) => setVehicleTypeInput(e.target.value)}
                          placeholder="e.g. SEDAN"
                          className="fleet-input"
                        />
                      </div>
                      <div>
                        <label className="fleet-label" htmlFor="reassign-model">Model</label>
                        <input
                          id="reassign-model"
                          value={vehicleModelInput}
                          onChange={(e) => setVehicleModelInput(e.target.value)}
                          placeholder="e.g. Maruti Dzire"
                          className="fleet-input"
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button type="submit" disabled={submitting} className="fleet-btn fleet-btn-sm fleet-btn-primary">
                        {submitting ? 'Saving...' : 'Save Vehicle Assignment'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {detailTab === 'trips' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <select
                    value={periodFilter}
                    onChange={(e) => setPeriodFilter(e.target.value as 'ALL' | 'TODAY' | 'WEEK' | 'MONTH')}
                    className="fleet-select"
                    style={{ maxWidth: '160px', fontSize: '0.76rem', padding: '0.25rem 0.45rem' }}
                  >
                    <option value="ALL">All Periods</option>
                    <option value="TODAY">Today</option>
                    <option value="WEEK">Last 7 Days</option>
                    <option value="MONTH">This Month</option>
                  </select>
                </div>
                {(detail.trips || []).filter((trp) => {
                  if (periodFilter === 'ALL') return true;
                  const dt = new Date(trp.completedAt || trp.startedAt || '');
                  if (Number.isNaN(dt.getTime())) return false;
                  const now = new Date();
                  if (periodFilter === 'TODAY') return dt.toDateString() === now.toDateString();
                  if (periodFilter === 'WEEK') return now.getTime() - dt.getTime() <= 7 * 86400_000;
                  return dt.getMonth() === now.getMonth() && dt.getFullYear() === now.getFullYear();
                }).length === 0 ? (
                  <EmptyState title="No Trips Yet" description="Recent trips completed by this driver will appear here." />
                ) : (
                  detail.trips
                    .filter((trp) => {
                      if (periodFilter === 'ALL') return true;
                      const dt = new Date(trp.completedAt || trp.startedAt || '');
                      if (Number.isNaN(dt.getTime())) return false;
                      const now = new Date();
                      if (periodFilter === 'TODAY') return dt.toDateString() === now.toDateString();
                      if (periodFilter === 'WEEK') return now.getTime() - dt.getTime() <= 7 * 86400_000;
                      return dt.getMonth() === now.getMonth() && dt.getFullYear() === now.getFullYear();
                    })
                    .map((trp) => (
                      <div key={trp.id} className="fleet-card-tight" style={{ fontSize: '0.8rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <strong>{trp.id}</strong>
                            <span
                              style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '0.1rem 0.4rem',
                                borderRadius: '4px',
                                background: trp.source === 'CORPORATE_ETS' ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)',
                                color: trp.source === 'CORPORATE_ETS' ? '#3b82f6' : '#10b981',
                              }}
                            >
                              {trp.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}
                            </span>
                          </div>
                          <StatusBadge status={trp.status} />
                        </div>
                        <div style={{ color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                          {trp.pickupAddress} → {trp.dropAddress}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.3rem', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          <span>{(trp.completedAt || trp.startedAt) ? new Date(trp.completedAt || trp.startedAt || '').toLocaleString() : '—'}</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{formatINR(trp.earnings ?? 0)}</strong>
                        </div>
                      </div>
                    ))
                )}
              </div>
            )}

            {detailTab === 'payouts' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {(!detail.payouts || detail.payouts.length === 0) ? (
                  <EmptyState title="No Payout Records" description="Fleet payout allocations for this driver will appear here." />
                ) : (
                  detail.payouts.map((p) => (
                    <div key={p.id} className="fleet-card-tight" style={{ fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>{(p as { referenceCode?: string }).referenceCode || `Payout #${p.id.slice(0, 8)}`}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {new Date(p.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700 }}>{formatINR(p.amount)}</div>
                        <StatusBadge status={p.status} />
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'earnings' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>Monthly Activity</div>
                {(detail.monthlyActivity || []).length === 0 ? (
                  <EmptyState title="No Monthly Earnings" description="Driver monthly earnings summary will appear here." />
                ) : (
                  detail.monthlyActivity.map((m) => (
                    <div
                      key={m.month}
                      className="fleet-card-tight"
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}
                    >
                      <span>
                        <strong>{m.month}</strong> · {m.trips} trips
                      </span>
                      <strong>{formatINR(m.earnings ?? 0)}</strong>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        ) : (
          <EmptyState title="Driver Unavailable" description="Could not load details for this driver." />
        )}
      </SideDrawer>

      <ConfirmDialog
        isOpen={confirmRemove}
        title="Remove Driver from Fleet?"
        description="This driver will be unlinked from your fleet immediately. Historical trip and settlement records remain preserved."
        confirmLabel="Remove Driver"
        danger
        isLoading={submitting}
        onConfirm={handleRemoveDriver}
        onClose={() => setConfirmRemove(false)}
      />
    </div>
  );
}
