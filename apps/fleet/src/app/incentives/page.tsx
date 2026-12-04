'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  FleetDriverSummaryDto,
  FleetIncentiveDto,
  FleetIncentiveEligibility,
  FleetIncentiveProgressDto,
  FleetIncentiveStatus,
  FleetIncentiveType,
} from '@adhocx/contracts';
import { PauseCircle, Pencil, PlayCircle, Plus, StopCircle, Target } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { getStoredFleetUser } from '../../lib/auth/session';
import { DrawerSkeleton, TablePageSkeleton } from '../../components/common/Skeletons';
import {
  ActionMenu,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  SideDrawer,
  StatusBadge,
} from '../../components/common/StatePrimitives';

export default function FleetIncentivesPage() {
  const user = getStoredFleetUser();
  const isOwner = user?.role === 'FLEET_OWNER';

  const [incentives, setIncentives] = useState<FleetIncentiveDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<FleetIncentiveType>('TARGET_BASED' as FleetIncentiveType);
  const [eligibilityScope, setEligibilityScope] = useState<FleetIncentiveEligibility>(
    'ALL' as FleetIncentiveEligibility,
  );
  const [selectedDriverIds, setSelectedDriverIds] = useState<string[]>([]);
  const [fleetDrivers, setFleetDrivers] = useState<FleetDriverSummaryDto[]>([]);
  const [targetTrips, setTargetTrips] = useState('20');
  const [durationMins, setDurationMins] = useState('480');
  const [timeWindowStart, setTimeWindowStart] = useState('08:00');
  const [timeWindowEnd, setTimeWindowEnd] = useState('11:00');
  const [rewardAmount, setRewardAmount] = useState('1500');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  const [editingItem, setEditingItem] = useState<FleetIncentiveDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editRewardAmount, setEditRewardAmount] = useState('');
  const [editStartsAt, setEditStartsAt] = useState('');
  const [editEndsAt, setEditEndsAt] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [statusTarget, setStatusTarget] = useState<{ item: FleetIncentiveDto; next: FleetIncentiveStatus } | null>(null);
  const [progressItem, setProgressItem] = useState<FleetIncentiveDto | null>(null);
  const [progressRows, setProgressRows] = useState<FleetIncentiveProgressDto[]>([]);
  const [progressLoading, setProgressLoading] = useState(false);

  const loadIncentives = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fleetApi.listIncentives();
      setIncentives(list || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load incentives.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIncentives();
  }, [loadIncentives]);

  useEffect(() => {
    if (!isOwner) return;
    fleetApi
      .listDrivers({ limit: 100 })
      .then((res) => setFleetDrivers(res.items || []))
      .catch(() => setFleetDrivers([]));
  }, [isOwner]);

  const toggleDriverSelection = (driverId: string) => {
    setSelectedDriverIds((prev) =>
      prev.includes(driverId) ? prev.filter((id) => id !== driverId) : [...prev, driverId],
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError('Incentive name is required.');
      return;
    }
    if (!startsAt || !endsAt) {
      setFormError('Start Date and End Date are required.');
      return;
    }
    if (new Date(endsAt) <= new Date(startsAt)) {
      setFormError('End Date must be after Start Date.');
      return;
    }
    if (
      eligibilityScope === ('SELECTED' as FleetIncentiveEligibility) &&
      selectedDriverIds.length === 0
    ) {
      setFormError('Select at least one fleet driver for Selected Drivers eligibility.');
      return;
    }
    setSubmitting(true);
    try {
      await fleetApi.createIncentive({
        name: name.trim(),
        type,
        eligibilityScope,
        eligibleDriverIds:
          eligibilityScope === ('SELECTED' as FleetIncentiveEligibility)
            ? selectedDriverIds
            : undefined,
        targetTrips: type === ('TARGET_BASED' as FleetIncentiveType) ? Number(targetTrips) : undefined,
        requiredDurationMinutes: type === ('TIME_BASED' as FleetIncentiveType) ? Number(durationMins) : undefined,
        timeWindowStart: type === ('TIME_BASED' as FleetIncentiveType) ? timeWindowStart || undefined : undefined,
        timeWindowEnd: type === ('TIME_BASED' as FleetIncentiveType) ? timeWindowEnd || undefined : undefined,
        rewardAmount: Number(rewardAmount),
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
      });
      setShowCreate(false);
      setName('');
      setEligibilityScope('ALL' as FleetIncentiveEligibility);
      setSelectedDriverIds([]);
      await loadIncentives();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create incentive.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (inc: FleetIncentiveDto) => {
    setEditingItem(inc);
    setEditName(inc.name);
    setEditRewardAmount(String(inc.rewardAmount ?? 0));
    setEditStartsAt(new Date(inc.startsAt).toISOString().slice(0, 16));
    setEditEndsAt(new Date(inc.endsAt).toISOString().slice(0, 16));
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setEditError(null);
    if (!editStartsAt || !editEndsAt || new Date(editEndsAt) <= new Date(editStartsAt)) {
      setEditError('End date/time must be strictly after Start date/time.');
      return;
    }
    setSubmitting(true);
    try {
      await fleetApi.updateIncentive(editingItem.id, {
        name: editName.trim(),
        rewardAmount: Number(editRewardAmount),
        startsAt: new Date(editStartsAt).toISOString(),
        endsAt: new Date(editEndsAt).toISOString(),
      });
      setEditingItem(null);
      await loadIncentives();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Failed to update incentive.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusConfirm = async () => {
    if (!statusTarget) return;
    setSubmitting(true);
    try {
      await fleetApi.updateIncentive(statusTarget.item.id, { status: statusTarget.next });
      setStatusTarget(null);
      await loadIncentives();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update incentive status.');
    } finally {
      setSubmitting(false);
    }
  };

  const openProgress = async (item: FleetIncentiveDto) => {
    setProgressItem(item);
    setProgressLoading(true);
    try {
      const rows = await fleetApi.getIncentiveProgress(item.id);
      setProgressRows(rows || []);
    } catch {
      setProgressRows([]);
    } finally {
      setProgressLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {/* Header Toolbar */}
      <div
        className="fleet-card-tight"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}
      >
        <div>
          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Driver Incentives
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            Configure trip-based or time-based bonuses and monitor driver qualification progress.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="fleet-select"
            style={{ maxWidth: '140px', padding: '0.3rem 0.5rem', fontSize: '0.78rem' }}
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="PAUSED">Paused</option>
            <option value="EXPIRED">Expired</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="fleet-select"
            style={{ maxWidth: '150px', padding: '0.3rem 0.5rem', fontSize: '0.78rem' }}
          >
            <option value="ALL">All Types</option>
            <option value="TARGET_BASED">Target-Based</option>
            <option value="TIME_BASED">Time-Based</option>
          </select>
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setShowCreate(true);
              }}
              className="fleet-btn fleet-btn-sm fleet-btn-primary"
            >
              <Plus size={14} />
              <span>Create Incentive</span>
            </button>
          )}
        </div>
      </div>

      {/* Structured Create Incentive Side Drawer */}
      <SideDrawer
        isOpen={showCreate && isOwner}
        title="Create Driver Incentive"
        subtitle="Configure trip-based or time-based bonus targets for your fleet drivers"
        width="480px"
        onClose={() => setShowCreate(false)}
      >
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {formError && <ErrorState message={formError} />}

          {/* Section 1: Program Details */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Program Details
            </div>
            <div>
              <label className="fleet-label" htmlFor="inc-name">Incentive Name *</label>
              <input
                id="inc-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Weekend 25-Trip Bonus"
                className="fleet-input"
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label className="fleet-label" htmlFor="inc-type">Incentive Type *</label>
                <select
                  id="inc-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as FleetIncentiveType)}
                  className="fleet-select"
                >
                  <option value="TARGET_BASED">Trip-Based</option>
                  <option value="TIME_BASED">Time-Based</option>
                </select>
              </div>
              <div>
                <label className="fleet-label" htmlFor="inc-eligibility">Audience *</label>
                <select
                  id="inc-eligibility"
                  value={eligibilityScope}
                  onChange={(e) => setEligibilityScope(e.target.value as FleetIncentiveEligibility)}
                  className="fleet-select"
                >
                  <option value="ALL">All Fleet Drivers</option>
                  <option value="SELECTED">Selected Drivers</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: Target & Reward */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.85rem' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Target & Reward
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label className="fleet-label" htmlFor="inc-target">
                  {type === ('TARGET_BASED' as FleetIncentiveType) ? 'Target Trips *' : 'Target Active Minutes *'}
                </label>
                {type === ('TARGET_BASED' as FleetIncentiveType) ? (
                  <input
                    id="inc-target"
                    type="number"
                    min="1"
                    required
                    value={targetTrips}
                    onChange={(e) => setTargetTrips(e.target.value)}
                    className="fleet-input"
                  />
                ) : (
                  <input
                    id="inc-target"
                    type="number"
                    min="1"
                    required
                    value={durationMins}
                    onChange={(e) => setDurationMins(e.target.value)}
                    className="fleet-input"
                  />
                )}
              </div>
              <div>
                <label className="fleet-label" htmlFor="inc-reward">Reward Amount (INR) *</label>
                <input
                  id="inc-reward"
                  type="number"
                  min="1"
                  required
                  value={rewardAmount}
                  onChange={(e) => setRewardAmount(e.target.value)}
                  className="fleet-input"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Schedule */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.85rem' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Schedule Window
            </div>
            {type === ('TIME_BASED' as FleetIncentiveType) && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                <div>
                  <label className="fleet-label" htmlFor="inc-win-start">Daily Window Start</label>
                  <input
                    id="inc-win-start"
                    type="time"
                    value={timeWindowStart}
                    onChange={(e) => setTimeWindowStart(e.target.value)}
                    className="fleet-input"
                  />
                </div>
                <div>
                  <label className="fleet-label" htmlFor="inc-win-end">Daily Window End</label>
                  <input
                    id="inc-win-end"
                    type="time"
                    value={timeWindowEnd}
                    onChange={(e) => setTimeWindowEnd(e.target.value)}
                    className="fleet-input"
                  />
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label className="fleet-label" htmlFor="inc-start">Start Date *</label>
                <input
                  id="inc-start"
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="fleet-input"
                />
              </div>
              <div>
                <label className="fleet-label" htmlFor="inc-end">End Date *</label>
                <input
                  id="inc-end"
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="fleet-input"
                />
              </div>
            </div>
          </div>

          {eligibilityScope === ('SELECTED' as FleetIncentiveEligibility) && (
            <div className="fleet-card-tight" style={{ background: 'var(--bg-surface-hover)' }}>
              <div className="fleet-label" style={{ marginBottom: '0.45rem' }}>
                Select Eligible Drivers ({selectedDriverIds.length} selected)
              </div>
              {fleetDrivers.length === 0 ? (
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>No fleet drivers available to select.</div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {fleetDrivers.map((d) => {
                    const checked = selectedDriverIds.includes(d.id);
                    return (
                      <label
                        key={d.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.28rem 0.55rem',
                          borderRadius: '7px',
                          border: `1px solid ${checked ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                          background: checked ? 'var(--brand-primary-subtle)' : 'var(--bg-surface)',
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDriverSelection(d.id)}
                        />
                        <span>{d.fullName}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.85rem' }}>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="fleet-btn fleet-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="fleet-btn fleet-btn-primary">
              {submitting ? 'Saving...' : 'Save Incentive'}
            </button>
          </div>
        </form>
      </SideDrawer>

      {error && <ErrorState message={error} onRetry={loadIncentives} />}

      {/* Incentives List */}
      {loading ? (
        <TablePageSkeleton />
      ) : incentives.filter((inc) => (statusFilter === 'ALL' || inc.status === statusFilter) && (typeFilter === 'ALL' || inc.type === typeFilter)).length === 0 ? (
        <EmptyState
          icon={<Target size={18} />}
          title="No Incentives Configured"
          description="Create a trip-based or time-based incentive to motivate your fleet drivers."
          action={
            isOwner && !showCreate ? (
              <button type="button" onClick={() => setShowCreate(true)} className="fleet-btn fleet-btn-sm fleet-btn-primary">
                Create Incentive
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
                  <th>Incentive</th>
                  <th>Type & Target</th>
                  <th>Reward</th>
                  <th>Window</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {incentives
                  .filter(
                    (inc) =>
                      (statusFilter === 'ALL' || inc.status === statusFilter) &&
                      (typeFilter === 'ALL' || inc.type === typeFilter),
                  )
                  .map((inc) => (
                  <tr key={inc.id}>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{inc.name}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {inc.eligibilityScope === ('ALL' as FleetIncentiveEligibility)
                          ? 'All Fleet Drivers'
                          : `${inc.eligibleDriverIds?.length ?? 0} Selected Driver(s)`}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {inc.type === ('TARGET_BASED' as FleetIncentiveType) ? 'Trip-Based' : 'Time-Based'}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {inc.type === ('TARGET_BASED' as FleetIncentiveType)
                          ? `${inc.targetTrips ?? 0} trips`
                          : `${inc.requiredDurationMinutes ?? 0} active mins`}
                      </div>
                    </td>
                    <td style={{ fontWeight: 700 }}>₹{Math.round(inc.rewardAmount ?? 0).toLocaleString('en-IN')}</td>
                    <td style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                      {new Date(inc.startsAt).toLocaleDateString()} → {new Date(inc.endsAt).toLocaleDateString()}
                    </td>
                    <td>
                      <StatusBadge status={inc.status} />
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                          type="button"
                          onClick={() => void openProgress(inc)}
                          className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                        >
                          Progress
                        </button>
                        {isOwner && inc.status !== ('ENDED' as FleetIncentiveStatus) && (
                          <ActionMenu
                            label={`Actions for ${inc.name}`}
                            items={[
                              {
                                label: 'Edit Incentive',
                                icon: <Pencil size={13} />,
                                onClick: () => openEditModal(inc),
                              },
                              ...(inc.status === ('ACTIVE' as FleetIncentiveStatus)
                                ? [
                                    {
                                      label: 'Pause Incentive',
                                      icon: <PauseCircle size={13} />,
                                      onClick: () => setStatusTarget({ item: inc, next: 'PAUSED' as FleetIncentiveStatus }),
                                    },
                                  ]
                                : []),
                              ...(inc.status === ('PAUSED' as FleetIncentiveStatus)
                                ? [
                                    {
                                      label: 'Activate Incentive',
                                      icon: <PlayCircle size={13} />,
                                      onClick: () => setStatusTarget({ item: inc, next: 'ACTIVE' as FleetIncentiveStatus }),
                                    },
                                  ]
                                : []),
                              {
                                label: 'End Incentive',
                                icon: <StopCircle size={13} />,
                                danger: true,
                                onClick: () => setStatusTarget({ item: inc, next: 'ENDED' as FleetIncentiveStatus }),
                              },
                            ]}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Progress Side Drawer */}
      <SideDrawer
        isOpen={Boolean(progressItem)}
        title={`Qualification Progress`}
        subtitle={progressItem?.name}
        width="480px"
        onClose={() => setProgressItem(null)}
      >
        {progressLoading ? (
          <DrawerSkeleton />
        ) : progressRows.length === 0 ? (
          <EmptyState title="No Progress Recorded" description="Driver progress rows will appear once drivers start qualifying." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            {progressRows.map((row) => (
              <div
                key={row.driverId}
                className="fleet-card-tight"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{row.driverName}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {row.completedCount} trips · {row.activeMinutes} active mins
                  </div>
                </div>
                <StatusBadge status={row.qualified ? 'QUALIFIED' : 'IN_PROGRESS'} />
              </div>
            ))}
          </div>
        )}
      </SideDrawer>

      {/* Edit Side Drawer */}
      <SideDrawer
        isOpen={Boolean(editingItem)}
        title="Edit Incentive"
        subtitle={editingItem?.name}
        width="440px"
        onClose={() => setEditingItem(null)}
      >
        {editingItem && (
          <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div>
              <label className="fleet-label" htmlFor="edit-inc-name">Incentive Name *</label>
              <input
                id="edit-inc-name"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="fleet-input"
              />
            </div>
            <div>
              <label className="fleet-label" htmlFor="edit-inc-reward">Reward Amount (INR) *</label>
              <input
                id="edit-inc-reward"
                type="number"
                min="1"
                required
                value={editRewardAmount}
                onChange={(e) => setEditRewardAmount(e.target.value)}
                className="fleet-input"
              />
            </div>
            <div>
              <label className="fleet-label" htmlFor="edit-inc-start">Start Date *</label>
              <input
                id="edit-inc-start"
                type="datetime-local"
                required
                value={editStartsAt}
                onChange={(e) => setEditStartsAt(e.target.value)}
                className="fleet-input"
              />
            </div>
            <div>
              <label className="fleet-label" htmlFor="edit-inc-end">End Date *</label>
              <input
                id="edit-inc-end"
                type="datetime-local"
                required
                value={editEndsAt}
                onChange={(e) => setEditEndsAt(e.target.value)}
                className="fleet-input"
              />
            </div>
            {editError && (
              <div
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: '6px',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  background: 'rgba(239, 68, 68, 0.08)',
                  color: '#f87171',
                  fontSize: '0.78rem',
                }}
              >
                {editError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.35rem' }}>
              <button type="button" onClick={() => setEditingItem(null)} className="fleet-btn fleet-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="fleet-btn fleet-btn-primary">
                {submitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </SideDrawer>

      <ConfirmDialog
        isOpen={Boolean(statusTarget)}
        title={`${statusTarget?.next === 'ENDED' ? 'End' : statusTarget?.next === 'PAUSED' ? 'Pause' : 'Activate'} Incentive?`}
        description={`Change "${statusTarget?.item.name}" status to ${statusTarget?.next}?`}
        confirmLabel="Confirm"
        danger={statusTarget?.next === 'ENDED'}
        isLoading={submitting}
        onConfirm={handleStatusConfirm}
        onClose={() => setStatusTarget(null)}
      />
    </div>
  );
}
