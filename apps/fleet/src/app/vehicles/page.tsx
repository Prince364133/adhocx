'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { FleetVehicleDto } from '@adhocx/contracts';
import {
  AlertTriangle,
  CalendarClock,
  Car,
  CheckCircle2,
  ExternalLink,
  FileText,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { getStoredFleetUser } from '../../lib/auth/session';
import { FleetFilterBar } from '../../components/common/FleetFilterBar';
import { TablePageSkeleton } from '../../components/common/Skeletons';
import {
  ActionMenu,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  SideDrawer,
  StatusBadge,
} from '../../components/common/StatePrimitives';

interface VehicleDocSlot {
  field:
    | 'rcFrontUrl'
    | 'rcBackUrl'
    | 'insuranceUrl'
    | 'commercialPermitUrl'
    | 'fitnessCertUrl'
    | 'pucUrl'
    | 'vehiclePhotoUrl';
  documentType: string;
  label: string;
  required?: boolean;
}

const DOC_SLOTS: VehicleDocSlot[] = [
  { field: 'rcFrontUrl', documentType: 'RC_FRONT', label: 'RC Book (Front)', required: true },
  { field: 'rcBackUrl', documentType: 'RC_BACK', label: 'RC Book (Back)', required: true },
  { field: 'insuranceUrl', documentType: 'INSURANCE', label: 'Commercial Insurance', required: true },
  { field: 'commercialPermitUrl', documentType: 'COMMERCIAL_PERMIT', label: 'Commercial / State Permit' },
  { field: 'fitnessCertUrl', documentType: 'FITNESS_CERTIFICATE', label: 'Fitness Certificate (FC)' },
  { field: 'pucUrl', documentType: 'PUC', label: 'Pollution Under Control (PUC)' },
  { field: 'vehiclePhotoUrl', documentType: 'VEHICLE_PHOTO', label: 'Vehicle Exterior Photo' },
];

type FormState = {
  vehicleType: string;
  make: string;
  model: string;
  registrationNumber: string;
  color: string;
  modelYear: string;
  fuelType: string;
  seatCapacity: string;
  insuranceExpiry: string;
  permitExpiry: string;
  fitnessExpiry: string;
  pucExpiry: string;
  rcFrontUrl: string;
  rcBackUrl: string;
  insuranceUrl: string;
  commercialPermitUrl: string;
  fitnessCertUrl: string;
  pucUrl: string;
  vehiclePhotoUrl: string;
};

const EMPTY_FORM: FormState = {
  vehicleType: 'SEDAN',
  make: '',
  model: '',
  registrationNumber: '',
  color: '',
  modelYear: String(new Date().getFullYear()),
  fuelType: 'PETROL',
  seatCapacity: '4',
  insuranceExpiry: '',
  permitExpiry: '',
  fitnessExpiry: '',
  pucExpiry: '',
  rcFrontUrl: '',
  rcBackUrl: '',
  insuranceUrl: '',
  commercialPermitUrl: '',
  fitnessCertUrl: '',
  pucUrl: '',
  vehiclePhotoUrl: '',
};

type VehicleRow = FleetVehicleDto & { rawDocumentKeys?: Record<string, string>; documents?: any[] };

export default function FleetVehiclesPage() {
  const router = useRouter();
  const storedUser = getStoredFleetUser();
  const canEdit = storedUser?.role === 'FLEET_OWNER' || storedUser?.role === 'FLEET_MANAGER';

  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [categories, setCategories] = useState<Array<{ vehicleType: string; displayName: string; seatingCapacity: string }>>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerMode, setDrawerMode] = useState<'none' | 'create' | 'edit' | 'view'>('none');
  const [selectedVehicle, setSelectedVehicle] = useState<
    (VehicleRow & { upcomingShifts?: any[] }) | null
  >(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VehicleRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadVehicles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, catRes] = await Promise.all([
        fleetApi.listVehicles({
          status,
          search: search.trim() || undefined,
          limit: 100,
        }),
        fleetApi.listVehicleCategories().catch(() => ({ categories: [] })),
      ]);
      setVehicles(res.items || []);
      setCounts(res.counts || {});
      if (Array.isArray(catRes.categories) && catRes.categories.length > 0) {
        setCategories(catRes.categories);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load fleet vehicles.');
    } finally {
      setLoading(false);
    }
  }, [search, status]);

  useEffect(() => {
    void loadVehicles();
  }, [loadVehicles]);

  const openCreateDrawer = () => {
    setSelectedVehicle(null);
    setForm({
      ...EMPTY_FORM,
      vehicleType: categories[0]?.vehicleType || 'SEDAN',
    });
    setFormError(null);
    setDrawerMode('create');
  };

  const openDetailDrawer = async (vehicleId: string, mode: 'view' | 'edit') => {
    setFormError(null);
    setDrawerMode(mode);
    try {
      const detail = await fleetApi.getVehicleDetail(vehicleId);
      setSelectedVehicle(detail);
      if (mode === 'edit') {
        const raw = detail.rawDocumentKeys || {};
        setForm({
          vehicleType: detail.vehicleType || 'SEDAN',
          make: detail.make || '',
          model: detail.model || '',
          registrationNumber: detail.registrationNumber || '',
          color: detail.color || '',
          modelYear: detail.modelYear ? String(detail.modelYear) : '',
          fuelType: detail.fuelType || 'PETROL',
          seatCapacity: detail.seatCapacity ? String(detail.seatCapacity) : '4',
          insuranceExpiry: detail.insuranceExpiry ? detail.insuranceExpiry.slice(0, 10) : '',
          permitExpiry: detail.permitExpiry ? detail.permitExpiry.slice(0, 10) : '',
          fitnessExpiry: detail.fitnessExpiry ? detail.fitnessExpiry.slice(0, 10) : '',
          pucExpiry: detail.pucExpiry ? detail.pucExpiry.slice(0, 10) : '',
          rcFrontUrl: raw.rcFrontUrl || '',
          rcBackUrl: raw.rcBackUrl || '',
          insuranceUrl: raw.insuranceUrl || '',
          commercialPermitUrl: raw.commercialPermitUrl || '',
          fitnessCertUrl: raw.fitnessCertUrl || '',
          pucUrl: raw.pucUrl || '',
          vehiclePhotoUrl: raw.vehiclePhotoUrl || '',
        });
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to fetch vehicle details.');
    }
  };

  const handleFileUpload = async (slot: VehicleDocSlot, file?: File | null) => {
    if (!file) return;
    setUploadingSlot(slot.field);
    setFormError(null);
    try {
      const uploaded = await fleetApi.uploadVehicleDocument(slot.documentType, file);
      setForm((prev) => ({ ...prev, [slot.field]: uploaded.key }));
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : `Failed uploading ${slot.label}`);
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleSaveVehicle = async (e: React.FormEvent, submitForVerification = true) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const basePayload = {
        vehicleType: form.vehicleType.trim().toUpperCase(),
        make: form.make.trim() || undefined,
        model: form.model.trim(),
        registrationNumber: form.registrationNumber.trim().toUpperCase(),
        color: form.color.trim() || undefined,
        modelYear: form.modelYear ? Number(form.modelYear) : undefined,
        fuelType: form.fuelType.trim() || undefined,
        seatCapacity: form.seatCapacity ? Number(form.seatCapacity) : undefined,
        insuranceExpiry: form.insuranceExpiry || undefined,
        permitExpiry: form.permitExpiry || undefined,
        fitnessExpiry: form.fitnessExpiry || undefined,
        pucExpiry: form.pucExpiry || undefined,
        rcFrontUrl: form.rcFrontUrl || undefined,
        rcBackUrl: form.rcBackUrl || undefined,
        insuranceUrl: form.insuranceUrl || undefined,
        commercialPermitUrl: form.commercialPermitUrl || undefined,
        fitnessCertUrl: form.fitnessCertUrl || undefined,
        pucUrl: form.pucUrl || undefined,
        vehiclePhotoUrl: form.vehiclePhotoUrl || undefined,
      };

      if (drawerMode === 'create') {
        await fleetApi.createVehicle({
          ...basePayload,
          submitForVerification,
        });
      } else if (drawerMode === 'edit' && selectedVehicle) {
        await fleetApi.updateVehicle(selectedVehicle.id, {
          ...basePayload,
          resubmitForVerification: submitForVerification,
        });
      }
      setDrawerMode('none');
      await loadVehicles();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to save vehicle.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteVehicle = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await fleetApi.deleteVehicle(deleteTarget.id);
      setDeleteTarget(null);
      if (selectedVehicle?.id === deleteTarget.id) {
        setDrawerMode('none');
        setSelectedVehicle(null);
      }
      await loadVehicles();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to remove vehicle.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const flaggedKeys = new Set(
    (selectedVehicle?.rejectedItems || []).map((it) => it.key.toUpperCase()),
  );

  const soonThresholdMs = Date.now() + 30 * 86400_000;
  const isDocExpiringSoon = (veh: VehicleRow) =>
    [veh.insuranceExpiry, veh.permitExpiry, veh.fitnessExpiry, veh.pucExpiry].some(
      (raw) => raw && new Date(raw).getTime() <= soonThresholdMs,
    );
  const expiringSoonCount = vehicles.filter(isDocExpiringSoon).length;

  const hasFilters = Boolean(search.trim() || status !== 'ALL');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Top Action Header */}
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
          <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>Fleet Vehicle Management</h2>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Add your commercial cabs, upload RC & compliance documents, and track Admin verification before assigning shifts.
          </p>
        </div>
        {canEdit && (
          <button type="button" onClick={openCreateDrawer} className="fleet-btn fleet-btn-primary">
            <Plus size={15} />
            Add Vehicle
          </button>
        )}
      </div>

      {/* KPI Summary Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: '0.75rem',
        }}
      >
        {[
          { label: 'Total Vehicles', value: counts.TOTAL ?? vehicles.length, color: 'var(--text-primary)' },
          { label: 'Verified (Shift Ready)', value: counts.VERIFIED ?? 0, color: 'var(--color-success)' },
          { label: 'Under Admin Review', value: counts.UNDER_REVIEW ?? 0, color: 'var(--color-warning)' },
          { label: 'Action Needed / Rejected', value: counts.REJECTED ?? 0, color: 'var(--color-danger)' },
          { label: 'Expiring Docs (≤30d)', value: expiringSoonCount, color: expiringSoonCount > 0 ? 'var(--color-warning)' : 'var(--text-muted)' },
        ].map((card) => (
          <div key={card.label} className="fleet-card-tight">
            <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-muted)' }}>{card.label}</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: card.color, marginTop: '0.2rem' }}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      <FleetFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search plate, make, or model..."
        selects={[
          {
            id: 'fleet-vehicle-status',
            ariaLabel: 'Filter vehicles by verification status',
            value: status,
            onChange: setStatus,
            options: [
              { value: 'ALL', label: 'All Verification Statuses' },
              { value: 'VERIFIED', label: 'Verified' },
              { value: 'UNDER_REVIEW', label: 'Under Admin Review' },
              { value: 'PENDING', label: 'Draft / Pending' },
              { value: 'REJECTED', label: 'Declined / Action Needed' },
            ],
          },
        ]}
        hasActiveFilters={hasFilters}
        onReset={() => {
          setSearch('');
          setStatus('ALL');
        }}
        rightSlot={
          <button
            type="button"
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
            onClick={() => void loadVehicles()}
          >
            <RefreshCw size={13} />
            Refresh
          </button>
        }
      />

      {error && <ErrorState message={error} onRetry={loadVehicles} />}

      {loading ? (
        <TablePageSkeleton />
      ) : vehicles.length === 0 ? (
        <EmptyState
          icon={<Car size={18} />}
          title="No Fleet Vehicles Added"
          description={
            hasFilters
              ? 'No vehicles match your selected filters.'
              : 'Add your fleet vehicles and upload their RC, Insurance & Commercial Permit documents to submit for Admin verification.'
          }
          action={
            canEdit && !hasFilters ? (
              <button type="button" className="fleet-btn fleet-btn-primary" onClick={openCreateDrawer}>
                <Plus size={15} />
                Add First Vehicle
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
                  <th>Vehicle & Plate</th>
                  <th>Category & Specs</th>
                  <th>Admin Verification</th>
                  <th>Compliance Docs</th>
                  <th>Shifts Scheduled</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.map((veh) => {
                  const docsCount = (veh.documents || []).length;
                  const insuranceExpired =
                    veh.insuranceExpiry && new Date(veh.insuranceExpiry).getTime() <= Date.now();
                  return (
                    <tr
                      key={veh.id}
                      onClick={() => void openDetailDrawer(veh.id, 'view')}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        <div style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: '0.88rem' }}>
                          {veh.registrationNumber}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {[veh.make, veh.model, veh.modelYear].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{veh.vehicleType}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {[veh.color, veh.fuelType, veh.seatCapacity ? `${veh.seatCapacity} Seats` : null]
                            .filter(Boolean)
                            .join(' · ') || 'Standard'}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.25rem' }}>
                          <StatusBadge status={veh.verificationStatus} />
                          {veh.verificationStatus === 'REJECTED' && veh.rejectionReason && (
                            <span style={{ fontSize: '0.72rem', color: 'var(--color-danger)', maxWidth: '220px' }}>
                              {veh.rejectionReason}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{docsCount} docs uploaded</div>
                        {veh.insuranceExpiry && (
                          <div
                            style={{
                              fontSize: '0.72rem',
                              color: insuranceExpired ? 'var(--color-danger)' : 'var(--text-muted)',
                            }}
                          >
                            Ins exp: {new Date(veh.insuranceExpiry).toLocaleDateString('en-IN')}
                          </div>
                        )}
                        {isDocExpiringSoon(veh) && (
                          <span
                            style={{
                              display: 'inline-block',
                              marginTop: '0.2rem',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              color: 'var(--color-warning)',
                            }}
                          >
                            Doc Expiring ≤30d
                          </span>
                        )}
                      </td>
                      <td>
                        <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                          {veh.activeShiftCount || 0} active · {veh.upcomingShiftCount || 0} upcoming
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          {veh.verificationStatus === 'VERIFIED' && (
                            <button
                              type="button"
                              className="fleet-btn fleet-btn-sm fleet-btn-primary"
                              onClick={() => router.push(`/shifts?vehicleId=${veh.id}`)}
                            >
                              <CalendarClock size={13} />
                              Shifts
                            </button>
                          )}
                          <ActionMenu
                            label={`Actions for ${veh.registrationNumber}`}
                            items={[
                              {
                                label: 'View Documents',
                                icon: <FileText size={13} />,
                                onClick: () => void openDetailDrawer(veh.id, 'view'),
                              },
                              ...(canEdit
                                ? [
                                    {
                                      label:
                                        veh.verificationStatus === 'REJECTED'
                                          ? 'Fix & Resubmit'
                                          : 'Edit Vehicle',
                                      icon: <UploadCloud size={13} />,
                                      onClick: () => void openDetailDrawer(veh.id, 'edit'),
                                    },
                                    {
                                      label: 'Remove Vehicle',
                                      icon: <Trash2 size={13} />,
                                      danger: true,
                                      onClick: () => setDeleteTarget(veh),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View Vehicle Details & Docs Drawer */}
      <SideDrawer
        isOpen={drawerMode === 'view'}
        title={selectedVehicle?.registrationNumber || 'Vehicle Details'}
        subtitle={
          selectedVehicle
            ? [selectedVehicle.make, selectedVehicle.model, selectedVehicle.vehicleType]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        width="540px"
        onClose={() => setDrawerMode('none')}
      >
        {selectedVehicle && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <StatusBadge status={selectedVehicle.verificationStatus} />
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                {canEdit && (
                  <button
                    type="button"
                    className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    onClick={() => void openDetailDrawer(selectedVehicle.id, 'edit')}
                  >
                    {selectedVehicle.verificationStatus === 'REJECTED' ? 'Fix & Resubmit' : 'Edit & Docs'}
                  </button>
                )}
                {selectedVehicle.verificationStatus === 'VERIFIED' && (
                  <button
                    type="button"
                    className="fleet-btn fleet-btn-sm fleet-btn-primary"
                    onClick={() => router.push(`/shifts?vehicleId=${selectedVehicle.id}`)}
                  >
                    Manage Shifts
                  </button>
                )}
              </div>
            </div>

            {selectedVehicle.verificationStatus === 'REJECTED' && selectedVehicle.rejectionReason && (
              <div
                style={{
                  padding: '0.75rem',
                  borderRadius: '8px',
                  background: 'var(--color-danger-bg)',
                  border: '1px solid rgba(220,38,38,0.28)',
                  color: 'var(--color-danger)',
                  fontSize: '0.82rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700 }}>
                  <AlertTriangle size={15} />
                  Declined by Admin Verification Team
                </div>
                <p style={{ margin: '0.35rem 0 0' }}>{selectedVehicle.rejectionReason}</p>
              </div>
            )}

            <div className="fleet-card-tight" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem', fontSize: '0.82rem' }}>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Registration Plate</div>
                <div style={{ fontWeight: 700, fontFamily: 'monospace' }}>{selectedVehicle.registrationNumber}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Category</div>
                <div style={{ fontWeight: 600 }}>{selectedVehicle.vehicleType}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Make & Model</div>
                <div style={{ fontWeight: 600 }}>{[selectedVehicle.make, selectedVehicle.model].filter(Boolean).join(' ')}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Year / Color / Fuel</div>
                <div style={{ fontWeight: 600 }}>
                  {[selectedVehicle.modelYear, selectedVehicle.color, selectedVehicle.fuelType].filter(Boolean).join(' · ') || '—'}
                </div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Insurance Expiry</div>
                <div style={{ fontWeight: 600 }}>
                  {selectedVehicle.insuranceExpiry ? new Date(selectedVehicle.insuranceExpiry).toLocaleDateString('en-IN') : 'Not specified'}
                </div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Commercial Permit Expiry</div>
                <div style={{ fontWeight: 600 }}>
                  {selectedVehicle.permitExpiry ? new Date(selectedVehicle.permitExpiry).toLocaleDateString('en-IN') : 'Not specified'}
                </div>
              </div>
            </div>

            <div>
              <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.86rem', fontWeight: 700 }}>Compliance Documents</h4>
              {(selectedVehicle.documents || []).length === 0 ? (
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>No compliance documents uploaded yet.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  {(selectedVehicle.documents || []).map((doc: any) => (
                    <a
                      key={doc.id}
                      href={doc.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        textDecoration: 'none',
                        color: 'var(--text-primary)',
                        fontSize: '0.82rem',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}>
                        <FileText size={14} color="var(--brand-primary)" />
                        {doc.title || doc.documentType}
                      </span>
                      <ExternalLink size={13} color="var(--text-muted)" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.86rem', fontWeight: 700 }}>Scheduled & Active Shifts</h4>
              {(selectedVehicle.upcomingShifts || []).length === 0 ? (
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  No upcoming shifts scheduled on this vehicle yet.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  {(selectedVehicle.upcomingShifts || []).map((s: any) => (
                    <div
                      key={s.id}
                      className="fleet-card-tight"
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{s.title} · {s.driverName || 'Driver'}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                          {new Date(s.shiftStart).toLocaleString('en-IN')} – {new Date(s.shiftEnd).toLocaleString('en-IN')}
                        </div>
                      </div>
                      <StatusBadge status={s.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </SideDrawer>

      {/* Add / Edit Vehicle Drawer */}
      <SideDrawer
        isOpen={drawerMode === 'create' || drawerMode === 'edit'}
        title={drawerMode === 'create' ? 'Add Fleet Vehicle' : `Update ${selectedVehicle?.registrationNumber || 'Vehicle'}`}
        subtitle="Upload RC, Insurance & Permit docs to send this vehicle to Admin Verification Center."
        width="560px"
        onClose={() => setDrawerMode('none')}
      >
        <form onSubmit={(e) => void handleSaveVehicle(e, true)} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {formError && <ErrorState message={formError} />}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Vehicle Category *
              <select
                value={form.vehicleType}
                onChange={(e) => setForm((p) => ({ ...p, vehicleType: e.target.value }))}
                className="fleet-input"
                required
              >
                {(categories.length > 0
                  ? categories
                  : [
                      { vehicleType: 'HATCHBACK', displayName: 'Hatchback', seatingCapacity: '4' },
                      { vehicleType: 'SEDAN', displayName: 'Sedan', seatingCapacity: '4' },
                      { vehicleType: 'SUV', displayName: 'SUV / MUV', seatingCapacity: '6' },
                      { vehicleType: 'TEMPO_TRAVELLER', displayName: 'Tempo Traveller', seatingCapacity: '12' },
                    ]
                ).map((c) => (
                  <option key={c.vehicleType} value={c.vehicleType}>
                    {c.displayName} ({c.seatingCapacity})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Registration Plate *
              <input
                type="text"
                value={form.registrationNumber}
                onChange={(e) => setForm((p) => ({ ...p, registrationNumber: e.target.value.toUpperCase() }))}
                placeholder="e.g. KA01AB1234"
                className="fleet-input"
                required
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Make (Brand)
              <input
                type="text"
                value={form.make}
                onChange={(e) => setForm((p) => ({ ...p, make: e.target.value }))}
                placeholder="e.g. Maruti Suzuki / Toyota"
                className="fleet-input"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Model *
              <input
                type="text"
                value={form.model}
                onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
                placeholder="e.g. Dzire / Innova Crysta"
                className="fleet-input"
                required
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Model Year
              <input
                type="number"
                min={2000}
                max={2030}
                value={form.modelYear}
                onChange={(e) => setForm((p) => ({ ...p, modelYear: e.target.value }))}
                className="fleet-input"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Color
              <input
                type="text"
                value={form.color}
                onChange={(e) => setForm((p) => ({ ...p, color: e.target.value }))}
                placeholder="White / Silver"
                className="fleet-input"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Fuel Type
              <select
                value={form.fuelType}
                onChange={(e) => setForm((p) => ({ ...p, fuelType: e.target.value }))}
                className="fleet-input"
              >
                <option value="PETROL">Petrol</option>
                <option value="DIESEL">Diesel</option>
                <option value="CNG">CNG</option>
                <option value="ELECTRIC">Electric (EV)</option>
                <option value="HYBRID">Hybrid</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Seat Capacity
              <input
                type="number"
                min={1}
                max={60}
                value={form.seatCapacity}
                onChange={(e) => setForm((p) => ({ ...p, seatCapacity: e.target.value }))}
                className="fleet-input"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Insurance Expiry
              <input
                type="date"
                value={form.insuranceExpiry}
                onChange={(e) => setForm((p) => ({ ...p, insuranceExpiry: e.target.value }))}
                className="fleet-input"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontWeight: 600 }}>
              Permit Expiry
              <input
                type="date"
                value={form.permitExpiry}
                onChange={(e) => setForm((p) => ({ ...p, permitExpiry: e.target.value }))}
                className="fleet-input"
              />
            </label>
          </div>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem' }}>
            <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.86rem', fontWeight: 700 }}>
              Compliance Documents (* Required for Admin Verification)
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {DOC_SLOTS.map((slot) => {
                const value = form[slot.field];
                const isFlagged = flaggedKeys.has(slot.documentType);
                const isBusy = uploadingSlot === slot.field;
                return (
                  <div
                    key={slot.field}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      padding: '0.55rem 0.7rem',
                      borderRadius: '8px',
                      border: isFlagged
                        ? '1px solid var(--color-danger)'
                        : '1px solid var(--border-subtle)',
                      background: isFlagged ? 'var(--color-danger-bg)' : 'var(--bg-surface-hover)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                        {slot.label} {slot.required ? '*' : ''}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: value ? 'var(--color-success)' : 'var(--text-muted)' }}>
                        {isBusy
                          ? 'Uploading...'
                          : value
                            ? 'Uploaded & ready'
                            : isFlagged
                              ? 'Flagged by Admin — re-upload required'
                              : 'Not uploaded'}
                      </div>
                    </div>
                    <label className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ cursor: 'pointer' }}>
                      {value ? <CheckCircle2 size={13} color="var(--color-success)" /> : <UploadCloud size={13} />}
                      {value ? 'Replace' : 'Upload'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        style={{ display: 'none' }}
                        disabled={isBusy}
                        onChange={(ev) => {
                          const file = ev.target.files?.[0];
                          void handleFileUpload(slot, file);
                          ev.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.5rem' }}>
            <button type="button" className="fleet-btn fleet-btn-secondary" onClick={() => setDrawerMode('none')}>
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || Boolean(uploadingSlot)}
              className="fleet-btn fleet-btn-secondary"
              onClick={(e) => void handleSaveVehicle(e as any, false)}
            >
              Save Draft
            </button>
            <button
              type="submit"
              disabled={submitting || Boolean(uploadingSlot)}
              className="fleet-btn fleet-btn-primary"
            >
              <ShieldCheck size={14} />
              {submitting ? 'Submitting...' : 'Submit for Verification'}
            </button>
          </div>
        </form>
      </SideDrawer>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={`Remove ${deleteTarget?.registrationNumber || 'Vehicle'}?`}
        description="This permanently removes the vehicle from your fleet. Active or upcoming shifts on this vehicle must be cancelled first."
        confirmLabel="Remove Vehicle"
        danger
        isLoading={deleting}
        onConfirm={() => void handleDeleteVehicle()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
