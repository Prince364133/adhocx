'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type {
  FleetDriverSummaryDto,
  FleetShiftDto,
  FleetShiftStatus,
  FleetVehicleDto,
} from '@adhocx/contracts';
import {
  AlertCircle,
  CalendarClock,
  Car,
  Clock,
  Layers,
  Plus,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { getStoredFleetUser } from '../../lib/auth/session';
import { TablePageSkeleton } from '../../components/common/Skeletons';
import { EmptyState, ErrorState, StatusBadge } from '../../components/common/StatePrimitives';

interface BatchSlotDraft {
  id: string;
  title: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  driverId: string;
  overnight?: boolean;
}

const DEFAULT_MULTI_PRESETS: BatchSlotDraft[] = [
  { id: 'slot_1', title: 'Morning Shift', startTime: '06:00', endTime: '14:00', driverId: '' },
  { id: 'slot_2', title: 'Afternoon Shift', startTime: '14:00', endTime: '22:00', driverId: '' },
  { id: 'slot_3', title: 'Night Shift', startTime: '22:00', endTime: '06:00', driverId: '', overnight: true },
];

function combineLocalDateAndTime(dateStr: string, timeStr: string, addDayOffset = 0): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + addDayOffset, hh || 0, mm || 0, 0, 0);
  return dt.toISOString();
}

function addDaysToIsoDate(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + offset);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function FleetShiftsContent() {
  const searchParams = useSearchParams();
  const initialVehicleId = searchParams.get('vehicleId') || '';
  const initialDriverId = searchParams.get('driverId') || '';

  const user = getStoredFleetUser();
  const canEdit = user?.role === 'FLEET_OWNER' || user?.role === 'FLEET_MANAGER';

  const [vehicles, setVehicles] = useState<FleetVehicleDto[]>([]);
  const [drivers, setDrivers] = useState<FleetDriverSummaryDto[]>([]);
  const [shifts, setShifts] = useState<FleetShiftDto[]>([]);

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(initialVehicleId);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [builderMode, setBuilderMode] = useState<'none' | 'single' | 'multi'>('none');
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [singleDriverId, setSingleDriverId] = useState(initialDriverId);
  const [singleTitle, setSingleTitle] = useState('Day Shift');
  const [singleStart, setSingleStart] = useState('08:00');
  const [singleEnd, setSingleEnd] = useState('18:00');
  const [singleOvernight, setSingleOvernight] = useState(false);
  const [earlyBufferMin, setEarlyBufferMin] = useState(0);
  const [repeatDays, setRepeatDays] = useState(1);
  const [batchSlots, setBatchSlots] = useState<BatchSlotDraft[]>(DEFAULT_MULTI_PRESETS);

  const [conflictWarning, setConflictWarning] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const verifiedVehicles = useMemo(
    () => vehicles.filter((v) => v.verificationStatus === 'VERIFIED'),
    [vehicles],
  );
  const unverifiedVehicleCount = vehicles.length - verifiedVehicles.length;

  const verifiedDrivers = useMemo(
    () => drivers.filter((d) => (d as any).verificationStatus === 'VERIFIED'),
    [drivers],
  );
  const pendingDriversCount = drivers.length - verifiedDrivers.length;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [vehRes, drvRes, shiftRes] = await Promise.all([
        fleetApi.listVehicles({ limit: 100 }),
        fleetApi.listDrivers({ limit: 100 }),
        fleetApi.listShifts(statusFilter !== 'ALL' ? { status: statusFilter } : undefined),
      ]);
      const loadedVehicles = vehRes.items || [];
      setVehicles(loadedVehicles);
      setDrivers(drvRes.items || []);
      setShifts(shiftRes || []);

      if (!selectedVehicleId) {
        const firstVerified = loadedVehicles.find((v) => v.verificationStatus === 'VERIFIED');
        if (firstVerified) setSelectedVehicleId(firstVerified.id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load vehicle shifts.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selectedVehicleId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeVehicle = useMemo(
    () => verifiedVehicles.find((v) => v.id === selectedVehicleId) || verifiedVehicles[0] || null,
    [verifiedVehicles, selectedVehicleId],
  );

  const displayedShifts = useMemo(() => {
    if (!activeVehicle) return shifts;
    return shifts.filter((s) => s.vehicleId === activeVehicle.id || !s.vehicleId);
  }, [shifts, activeVehicle]);

  const handleSingleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVehicle) return;
    setConflictWarning(null);
    setSubmitting(true);
    try {
      if (repeatDays > 1) {
        const payloadShifts = Array.from({ length: repeatDays }, (_, idx) => {
          const day = addDaysToIsoDate(scheduleDate, idx);
          const endOffset = singleOvernight || singleEnd <= singleStart ? 1 : 0;
          return {
            driverId: singleDriverId,
            title: singleTitle.trim() || 'Shift',
            shiftStart: combineLocalDateAndTime(day, singleStart, 0),
            shiftEnd: combineLocalDateAndTime(day, singleEnd, endOffset),
          };
        });
        await fleetApi.createBulkShifts({
          vehicleId: activeVehicle.id,
          earlyCheckInMinutes: earlyBufferMin,
          shifts: payloadShifts,
        });
      } else {
        const endOffset = singleOvernight || singleEnd <= singleStart ? 1 : 0;
        await fleetApi.createShift({
          vehicleId: activeVehicle.id,
          driverId: singleDriverId,
          title: singleTitle.trim() || 'Shift',
          shiftStart: combineLocalDateAndTime(scheduleDate, singleStart, 0),
          shiftEnd: combineLocalDateAndTime(scheduleDate, singleEnd, endOffset),
          earlyCheckInMinutes: earlyBufferMin,
        });
      }
      setBuilderMode('none');
      await loadData();
    } catch (err: unknown) {
      setConflictWarning(err instanceof Error ? err.message : 'Unable to schedule shift.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMultiCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVehicle) return;
    setConflictWarning(null);

    const activeSlots = batchSlots.filter((s) => s.driverId);
    if (activeSlots.length === 0) {
      setConflictWarning('Assign at least one verified driver to a shift slot.');
      return;
    }

    setSubmitting(true);
    try {
      const payloadShifts: Array<{
        driverId: string;
        title: string;
        shiftStart: string;
        shiftEnd: string;
      }> = [];

      for (let d = 0; d < repeatDays; d++) {
        const day = addDaysToIsoDate(scheduleDate, d);
        for (const slot of activeSlots) {
          const endOffset = slot.overnight || slot.endTime <= slot.startTime ? 1 : 0;
          payloadShifts.push({
            driverId: slot.driverId,
            title: slot.title.trim() || 'Shift',
            shiftStart: combineLocalDateAndTime(day, slot.startTime, 0),
            shiftEnd: combineLocalDateAndTime(day, slot.endTime, endOffset),
          });
        }
      }

      await fleetApi.createBulkShifts({
        vehicleId: activeVehicle.id,
        earlyCheckInMinutes: earlyBufferMin,
        shifts: payloadShifts,
      });
      setBuilderMode('none');
      await loadData();
    } catch (err: unknown) {
      setConflictWarning(err instanceof Error ? err.message : 'Unable to schedule shifts.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async (shiftId: string, status: FleetShiftStatus) => {
    try {
      await fleetApi.updateShift(shiftId, { status });
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update shift status.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>Vehicle & Shift Management</h2>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Select a verified vehicle, create multiple non-overlapping shifts per day, and assign verified drivers. Drivers can only go online during their assigned shift window.
          </p>
        </div>

        {canEdit && activeVehicle && verifiedDrivers.length > 0 && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="fleet-btn fleet-btn-secondary"
              onClick={() => {
                setConflictWarning(null);
                setBuilderMode((prev) => (prev === 'single' ? 'none' : 'single'));
              }}
            >
              <Plus size={14} />
              Single Shift
            </button>
            <button
              type="button"
              className="fleet-btn fleet-btn-primary"
              onClick={() => {
                setConflictWarning(null);
                setBuilderMode((prev) => (prev === 'multi' ? 'none' : 'multi'));
              }}
            >
              <Layers size={14} />
              Multi-Shift Builder
            </button>
          </div>
        )}
      </div>

      {/* Warning Banners for Unverified Assets */}
      {!loading && (unverifiedVehicleCount > 0 || pendingDriversCount > 0) && (
        <div
          className="fleet-card-tight"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.6rem',
            background: 'var(--color-warning-bg)',
            borderColor: 'rgba(217, 119, 6, 0.35)',
            fontSize: '0.8rem',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--color-warning)', fontWeight: 600 }}>
            <ShieldAlert size={15} />
            {unverifiedVehicleCount > 0 && `${unverifiedVehicleCount} vehicle(s) waiting Admin verification`}
            {unverifiedVehicleCount > 0 && pendingDriversCount > 0 ? ' · ' : ''}
            {pendingDriversCount > 0 && `${pendingDriversCount} fleet driver(s) pending Admin KYC verification`}
            {' — only verified vehicles & verified drivers can be scheduled.'}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            {unverifiedVehicleCount > 0 && (
              <Link href="/vehicles" className="fleet-btn fleet-btn-sm fleet-btn-secondary">
                View Vehicles
              </Link>
            )}
            {pendingDriversCount > 0 && (
              <Link href="/drivers" className="fleet-btn fleet-btn-sm fleet-btn-secondary">
                View Drivers
              </Link>
            )}
          </div>
        </div>
      )}

      {error && <ErrorState message={error} onRetry={loadData} />}

      {loading ? (
        <TablePageSkeleton />
      ) : verifiedVehicles.length === 0 ? (
        <EmptyState
          icon={<Car size={18} />}
          title="No Verified Vehicles Ready for Shifts"
          description="Add a commercial vehicle in Vehicle Management and wait for Admin verification before creating driver shifts."
          action={
            <Link href="/vehicles" className="fleet-btn fleet-btn-primary">
              Go to Vehicle Management
            </Link>
          }
        />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(240px, 290px) 1fr',
            gap: '1rem',
            alignItems: 'start',
          }}
        >
          {/* Left Panel: Verified Fleet Vehicles */}
          <div className="fleet-card" style={{ padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', padding: '0.15rem 0.25rem' }}>
              VERIFIED FLEET VEHICLES ({verifiedVehicles.length})
            </div>
            {verifiedVehicles.map((v) => {
              const isSelected = activeVehicle?.id === v.id;
              const vehicleShiftCount = shifts.filter(
                (s) => s.vehicleId === v.id && (s.status === 'SCHEDULED' || s.status === 'ACTIVE'),
              ).length;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVehicleId(v.id)}
                  style={{
                    textAlign: 'left',
                    padding: '0.6rem 0.7rem',
                    borderRadius: '8px',
                    border: isSelected ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                    background: isSelected ? 'var(--brand-primary-subtle)' : 'var(--bg-surface)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.15rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                      {v.registrationNumber}
                    </span>
                    <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--brand-primary)' }}>
                      {vehicleShiftCount} active/upcoming
                    </span>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {v.vehicleType} · {[v.make, v.model].filter(Boolean).join(' ')}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Workspace: Selected Vehicle Shifts & Multi-Shift Builders */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {activeVehicle && (
              <div
                className="fleet-card-tight"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.6rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <Car size={18} color="var(--brand-primary)" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                      {activeVehicle.registrationNumber} · {[activeVehicle.make, activeVehicle.model].filter(Boolean).join(' ')}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Category: {activeVehicle.vehicleType} · Verified & Dispatch Eligible
                    </div>
                  </div>
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="fleet-input"
                  style={{ width: 'auto', minWidth: '150px' }}
                >
                  <option value="ALL">All Shifts</option>
                  <option value="SCHEDULED">Scheduled</option>
                  <option value="ACTIVE">Active Now</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
            )}

            {/* Single Shift Form */}
            {builderMode === 'single' && activeVehicle && (
              <form onSubmit={(e) => void handleSingleCreate(e)} className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.92rem' }}>Schedule Shift on {activeVehicle.registrationNumber}</strong>
                  <button type="button" className="fleet-btn fleet-btn-sm fleet-btn-secondary" onClick={() => setBuilderMode('none')}>
                    Close
                  </button>
                </div>

                {conflictWarning && (
                  <div style={{ padding: '0.6rem', borderRadius: '6px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.82rem', fontWeight: 600 }}>
                    {conflictWarning}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.65rem' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Verified Driver *
                    <select className="fleet-input" value={singleDriverId} onChange={(e) => setSingleDriverId(e.target.value)} required>
                      <option value="">Select verified driver...</option>
                      {verifiedDrivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName} ({d.phone})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Shift Label *
                    <input
                      type="text"
                      className="fleet-input"
                      value={singleTitle}
                      onChange={(e) => setSingleTitle(e.target.value)}
                      placeholder="e.g. Morning 8a-6p"
                      required
                    />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Start Date *
                    <input type="date" className="fleet-input" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} required />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Start Time *
                    <input type="time" className="fleet-input" value={singleStart} onChange={(e) => setSingleStart(e.target.value)} required />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    End Time *
                    <input type="time" className="fleet-input" value={singleEnd} onChange={(e) => setSingleEnd(e.target.value)} required />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Repeat For (Days)
                    <select className="fleet-input" value={repeatDays} onChange={(e) => setRepeatDays(Number(e.target.value))}>
                      <option value={1}>Today / 1 Day Only</option>
                      <option value={3}>3 Days</option>
                      <option value={7}>7 Days (Full Week)</option>
                      <option value={14}>14 Days</option>
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Early Check-In Buffer
                    <select className="fleet-input" value={earlyBufferMin} onChange={(e) => setEarlyBufferMin(Number(e.target.value))}>
                      <option value={0}>Strict (0 min — exact start)</option>
                      <option value={5}>5 min early</option>
                      <option value={10}>10 min early</option>
                      <option value={15}>15 min early</option>
                    </select>
                  </label>
                </div>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem' }}>
                  <input type="checkbox" checked={singleOvernight} onChange={(e) => setSingleOvernight(e.target.checked)} />
                  Overnight shift (end time is on the next calendar day)
                </label>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                  <button type="submit" disabled={submitting} className="fleet-btn fleet-btn-primary">
                    {submitting ? 'Scheduling...' : 'Confirm Shift'}
                  </button>
                </div>
              </form>
            )}

            {/* Multi-Shift Day / Batch Builder */}
            {builderMode === 'multi' && activeVehicle && (
              <form onSubmit={(e) => void handleMultiCreate(e)} className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <strong style={{ fontSize: '0.92rem' }}>Multi-Shift Builder — {activeVehicle.registrationNumber}</strong>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Assign 2–4 sequential shifts on this vehicle to different verified drivers in one click. Leave driver empty to skip a slot.
                    </div>
                  </div>
                  <button type="button" className="fleet-btn fleet-btn-sm fleet-btn-secondary" onClick={() => setBuilderMode('none')}>
                    Close
                  </button>
                </div>

                {conflictWarning && (
                  <div style={{ padding: '0.6rem', borderRadius: '6px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.82rem', fontWeight: 600 }}>
                    {conflictWarning}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Start Date
                    <input type="date" className="fleet-input" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} required />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Apply Across
                    <select className="fleet-input" value={repeatDays} onChange={(e) => setRepeatDays(Number(e.target.value))}>
                      <option value={1}>Selected Date Only</option>
                      <option value={5}>Next 5 Days</option>
                      <option value={7}>Next 7 Days (Full Week)</option>
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Early Check-In
                    <select className="fleet-input" value={earlyBufferMin} onChange={(e) => setEarlyBufferMin(Number(e.target.value))}>
                      <option value={0}>Exact Start Time (0m)</option>
                      <option value={10}>10 min before shift</option>
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {batchSlots.map((slot, idx) => (
                    <div
                      key={slot.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1.2fr 0.7fr 0.7fr 1.4fr auto',
                        gap: '0.5rem',
                        alignItems: 'center',
                        padding: '0.55rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface-hover)',
                      }}
                    >
                      <input
                        type="text"
                        className="fleet-input"
                        value={slot.title}
                        onChange={(e) =>
                          setBatchSlots((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)),
                          )
                        }
                        placeholder="Shift Name"
                      />
                      <input
                        type="time"
                        className="fleet-input"
                        value={slot.startTime}
                        onChange={(e) =>
                          setBatchSlots((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, startTime: e.target.value } : s)),
                          )
                        }
                      />
                      <input
                        type="time"
                        className="fleet-input"
                        value={slot.endTime}
                        onChange={(e) =>
                          setBatchSlots((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, endTime: e.target.value } : s)),
                          )
                        }
                      />
                      <select
                        className="fleet-input"
                        value={slot.driverId}
                        onChange={(e) =>
                          setBatchSlots((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, driverId: e.target.value } : s)),
                          )
                        }
                      >
                        <option value="">-- Skip / Unassigned --</option>
                        {verifiedDrivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.fullName} ({d.phone})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                        onClick={() => setBatchSlots((prev) => prev.filter((_, i) => i !== idx))}
                        disabled={batchSlots.length <= 1}
                        aria-label="Remove slot"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    onClick={() =>
                      setBatchSlots((prev) => [
                        ...prev,
                        {
                          id: `slot_${Date.now()}`,
                          title: `Shift ${prev.length + 1}`,
                          startTime: '08:00',
                          endTime: '16:00',
                          driverId: '',
                        },
                      ])
                    }
                  >
                    <Plus size={13} />
                    Add Shift Slot
                  </button>
                  <button type="submit" disabled={submitting} className="fleet-btn fleet-btn-primary">
                    {submitting ? 'Creating Shifts...' : 'Create Vehicle Shifts'}
                  </button>
                </div>
              </form>
            )}

            {/* Shift Table */}
            {verifiedDrivers.length === 0 && (
              <div
                className="fleet-card-tight"
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', color: 'var(--color-warning)' }}
              >
                <AlertCircle size={15} />
                No Admin-verified drivers in your fleet yet. Once a driver registers with your Fleet Code and passes Admin Identity Verification, you can assign them to shifts here.
              </div>
            )}

            {displayedShifts.length === 0 ? (
              <EmptyState
                icon={<CalendarClock size={18} />}
                title="No Shifts Scheduled for This Vehicle"
                description="Use Single Shift or Multi-Shift Builder above to assign verified fleet drivers to time windows on this vehicle."
              />
            ) : (
              <div className="fleet-card" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="fleet-table-wrap">
                  <table className="fleet-table">
                    <thead>
                      <tr>
                        <th>Shift Title</th>
                        <th>Vehicle</th>
                        <th>Assigned Driver</th>
                        <th>Time Window</th>
                        <th>Status</th>
                        {canEdit && <th style={{ textAlign: 'right' }}>Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {displayedShifts.map((s) => (
                        <tr key={s.id}>
                          <td style={{ fontWeight: 600 }}>{s.title}</td>
                          <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                            {s.vehiclePlate || activeVehicle?.registrationNumber || '—'}
                          </td>
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}>
                              <Users size={13} color="var(--brand-primary)" />
                              {s.driverName || s.driverId}
                            </div>
                          </td>
                          <td style={{ fontSize: '0.8rem' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                              <Clock size={13} color="var(--text-muted)" />
                              {new Date(s.shiftStart).toLocaleString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              →{' '}
                              {new Date(s.shiftEnd).toLocaleString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>
                          <td>
                            <StatusBadge status={s.status} />
                          </td>
                          {canEdit && (
                            <td style={{ textAlign: 'right' }}>
                              {(s.status === 'SCHEDULED' || s.status === 'ACTIVE') && (
                                <button
                                  type="button"
                                  className="fleet-btn fleet-btn-sm fleet-btn-danger"
                                  onClick={() => void handleStatusUpdate(s.id, 'CANCELLED' as FleetShiftStatus)}
                                >
                                  Cancel Shift
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function FleetShiftsPage() {
  return (
    <React.Suspense fallback={<TablePageSkeleton />}>
      <FleetShiftsContent />
    </React.Suspense>
  );
}
