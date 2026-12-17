'use client';

import React, { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  FleetDriverDetailDto,
  FleetDriverDocumentDto,
  FleetDriverRejectionSeriesPointDto,
} from '@adhocx/contracts';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Building2,
  Calendar,
  CalendarDays,
  Car,
  CarFront,
  CheckCircle2,
  Clock,
  Clock3,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  ListChecks,
  Mail,
  MapPin,
  Phone,
  Route,
  Shield,
  ShieldCheck,
  Star,
  Trash2,
  User,
  UserCheck,
  UserRound,
  XCircle,
} from 'lucide-react';
import { PortalSectionGate } from './PortalSectionGate';
import {
  adminApi,
  complianceBlockersFromError,
  OVERRIDE_REASON_MIN_LENGTH,
  resolveDocumentUrl,
} from '../../portals/admin/lib/api/client';
import type { DriverDetail, VehicleCategory } from '../../portals/admin/lib/api/types';
import {
  Button,
  ConfirmDialog,
  Drawer,
  FeedbackBanner,
  StatusBadge as AdminStatusBadge,
} from '../../portals/admin/components/common';
import {
  DriverKpiSection,
  type TimeframePreset,
} from '../../portals/admin/components/drivers/DriverKpiSection';
import { DriverRouteTracking } from '../../portals/admin/components/drivers/DriverRouteTracking';
import {
  DriverTrustFeedbackDrawer,
  DriverVehicleDrawer,
} from '../../portals/admin/components/drivers/DriverProfileDrawers';
import { DriverComplianceDocumentsDrawer } from '../../portals/admin/components/drivers/DriverComplianceDocumentsDrawer';
import { fleetApi } from '../../portals/fleet/lib/api/client';
import { getStoredFleetUser } from '../../portals/fleet/lib/auth/session';
import { TablePageSkeleton } from '../../portals/fleet/components/common/Skeletons';
import {
  ConfirmDialog as FleetConfirmDialog,
  EmptyState as FleetEmptyState,
  ErrorState as FleetErrorState,
  StatusBadge as FleetStatusBadge,
} from '../../portals/fleet/components/common/StatePrimitives';
import { opsApi } from '../../portals/ops/lib/api/opsClient';
import type {
  OpsDriverCorporateRouteHistory,
  OpsDriverDetail,
  OpsDriverTripHistory,
} from '../../portals/ops/lib/api/opsTypes';

export const DEFAULT_SHOWCASE_DRIVER_ID = '11111111-1111-4111-8111-111111110101';

// ─────────────────────────────────────────────────────────────────────────────
// Section 1: Admin Driver 360 (complete view)
// ─────────────────────────────────────────────────────────────────────────────
const isCoolingDown = (drv: { cooldownUntil?: string | null }) =>
  !!drv.cooldownUntil && new Date(drv.cooldownUntil).getTime() > Date.now();

const formatTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';

const DriverAvatar: React.FC<{
  photoUrl?: string | null;
  name?: string | null;
  phone?: string | null;
  size?: number;
}> = ({ photoUrl, name, phone, size = 36 }) => {
  const [imgError, setImgError] = useState(false);
  const rawName = (name || '').trim();
  const isPhoneAsName =
    !rawName || rawName === (phone || '').trim() || /^\+?\d[\d\s-]{6,}$/.test(rawName);
  const words = rawName.split(/\s+/).filter(Boolean);
  const initials = isPhoneAsName
    ? null
    : words.length >= 2
      ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
      : rawName.slice(0, 2).toUpperCase();
  const resolved = photoUrl ? resolveDocumentUrl(photoUrl) : '';

  if (resolved && !imgError) {
    return (
      <img
        src={resolved}
        alt={rawName || 'Driver'}
        onError={() => setImgError(true)}
        className="rounded-full object-cover flex-shrink-0 border"
        style={{ width: `${size}px`, height: `${size}px`, borderColor: 'rgba(var(--brand-primary-rgb), 0.25)' }}
      />
    );
  }
  return (
    <div
      className="rounded-full bg-brand-subtle flex items-center justify-center font-bold text-brand flex-shrink-0 text-xs"
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      {initials || <User size={Math.round(size * 0.48)} />}
    </div>
  );
};

function normalizeDriverDocuments(detail: any): DriverDetail {
  let docs: any[] = [];
  const profilePhoto = detail.profilePhotoUrl || detail.kycDocuments?.profilePhotoUrl;
  const kycDocsArray = Array.isArray(detail.kycDocuments?.documents)
    ? detail.kycDocuments.documents
    : Array.isArray(detail.kycDocuments)
      ? detail.kycDocuments
      : [];

  if (kycDocsArray.length > 0) {
    docs = kycDocsArray.map((doc: any, idx: number) => ({
      id: doc.id || `${detail.id}_doc_${idx}`,
      documentType: doc.type || doc.documentType || 'DOCUMENT',
      title: doc.title || (doc.type || doc.documentType)?.replace(/_/g, ' ') || `Document ${idx + 1}`,
      fileUrl: resolveDocumentUrl(doc.url || doc.fileUrl),
      verified: detail.verificationStatus === 'VERIFIED',
      createdAt: doc.uploadedAt || detail.updatedAt || detail.createdAt,
    }));
  } else if (Array.isArray(detail.documents) && detail.documents.length > 0) {
    docs = detail.documents.map((doc: any) => ({ ...doc, fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url) }));
  } else {
    const fieldMap: Array<[string, string, string]> = [
      ['dlFrontUrl', 'DRIVING_LICENSE_FRONT', 'Driving License (Front)'],
      ['dlBackUrl', 'DRIVING_LICENSE_BACK', 'Driving License (Back)'],
      ['rcFrontUrl', 'RC_FRONT', 'Vehicle RC (Front)'],
      ['rcDocUrl', 'RC_BOOK', 'Vehicle RC Book'],
      ['rcBackUrl', 'RC_BACK', 'Commercial Vehicle Permit'],
      ['insuranceDocUrl', 'INSURANCE', 'Vehicle Insurance'],
      ['vehiclePhotoUrl', 'VEHICLE_PHOTO', 'Vehicle Photo'],
      ['aadharFrontUrl', 'AADHAR_FRONT', 'Aadhar Card (Front)'],
      ['aadharBackUrl', 'AADHAR_BACK', 'Aadhar Card (Back)'],
      ['panDocUrl', 'PAN_CARD', 'PAN Card'],
    ];
    for (const [field, documentType, title] of fieldMap) {
      if (detail[field]) {
        docs.push({
          id: `${detail.id}_${field}`,
          documentType,
          title,
          fileUrl: resolveDocumentUrl(detail[field]),
          verified: detail.verificationStatus === 'VERIFIED',
          createdAt: detail.createdAt,
        });
      }
    }
  }
  if (profilePhoto && !docs.some((d: any) => d.documentType === 'PROFILE_PHOTO')) {
    docs.unshift({
      id: `${detail.id}_profile_photo`,
      documentType: 'PROFILE_PHOTO',
      title: 'Profile Photo / Selfie',
      fileUrl: resolveDocumentUrl(profilePhoto),
      verified: detail.verificationStatus === 'VERIFIED',
      createdAt: detail.createdAt,
    });
  }
  return { ...detail, documents: docs };
}

function AdminDriverSection({ driverId }: { driverId: string }) {
  const router = useRouter();
  const [selectedDriver, setSelectedDriver] = useState<DriverDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [actionType, setActionType] = useState<'VERIFY' | 'REJECT' | 'SUSPEND' | 'REACTIVATE' | null>(null);
  const [alert, setAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDocsDrawerOpen, setIsDocsDrawerOpen] = useState(false);
  const [isVehicleDrawerOpen, setIsVehicleDrawerOpen] = useState(false);
  const [isTrustDrawerOpen, setIsTrustDrawerOpen] = useState(false);
  const [timeframePreset, setTimeframePreset] = useState<TimeframePreset>('LIFETIME');
  const [dateRange, setDateRange] = useState<{ startDate?: string; endDate?: string }>({});
  const [kpiLoading, setKpiLoading] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [vehicleCategories, setVehicleCategories] = useState<VehicleCategory[]>([]);
  const [vehicleCategoriesLoading, setVehicleCategoriesLoading] = useState(true);
  const [fleetsList, setFleetsList] = useState<Array<{ id: string; name: string; code: string; status: string }>>([]);
  const [selectedFleetToAssign, setSelectedFleetToAssign] = useState('');
  const [fleetAssigning, setFleetAssigning] = useState(false);
  const [showFleetAssignConfirm, setShowFleetAssignConfirm] = useState(false);
  const [editFormData, setEditFormData] = useState({
    fullName: '',
    phone: '',
    vehiclePlate: '',
    vehicleModel: '',
    vehicleType: '',
  });

  const loadDriverDetail = useCallback(
    async (rangeOverride?: { startDate?: string; endDate?: string }) => {
      if (!driverId) return;
      const activeRange = rangeOverride !== undefined ? rangeOverride : dateRange;
      try {
        const detail = await adminApi.getDriverDetails(driverId, activeRange);
        setSelectedDriver(normalizeDriverDocuments(detail));
        setAlert(null);
      } catch (err: any) {
        setAlert({ type: 'error', message: err?.message || 'Failed to load Admin driver details.' });
      } finally {
        setLoading(false);
      }
    },
    [driverId, dateRange],
  );

  useEffect(() => {
    setLoading(true);
    void loadDriverDetail();
  }, [loadDriverDetail]);

  useEffect(() => {
    adminApi.listFleets({ limit: 100 }).then((res) => setFleetsList(res.items || [])).catch(() => null);
    adminApi
      .getPricingTiers()
      .then((tiers: any[]) => {
        const list = Array.isArray(tiers)
          ? tiers.map((t) => ({
              vehicleType: t.vehicleType,
              categoryLabel: t.categoryLabel || t.vehicleType,
              seatingCapacity: String(t.seatingCapacity ?? '4'),
              isActive: t.isActive !== false,
            }))
          : [];
        setVehicleCategories(list.filter((c: any) => c.isActive));
      })
      .catch(() => null)
      .finally(() => setVehicleCategoriesLoading(false));
  }, []);

  function handleTriggerEditFromDetails() {
    if (!selectedDriver) return;
    setEditFormData({
      fullName: selectedDriver.fullName || '',
      phone: selectedDriver.phone || '',
      vehiclePlate: selectedDriver.vehiclePlate || '',
      vehicleModel: selectedDriver.vehicleModel || '',
      vehicleType: vehicleCategories.some((c) => c.vehicleType === selectedDriver.vehicleType)
        ? selectedDriver.vehicleType || ''
        : '',
    });
    setIsEditModalOpen(true);
  }

  async function handleSaveEditDriver() {
    if (!selectedDriver) return;
    if (!vehicleCategories.some((c) => c.vehicleType === editFormData.vehicleType)) {
      setAlert({ type: 'error', message: 'Select an active vehicle category from Pricing before saving.' });
      return;
    }
    setActionLoading(true);
    try {
      await adminApi.updateDriver(selectedDriver.id, editFormData);
      setIsEditModalOpen(false);
      setAlert({ type: 'success', message: `Driver ${editFormData.fullName} updated successfully.` });
      await loadDriverDetail();
    } catch (err: unknown) {
      setAlert({ type: 'error', message: err instanceof Error ? err.message : 'Failed to update driver details.' });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleExecuteAction() {
    if (!selectedDriver || !actionType) return;
    if ((actionType === 'REJECT' || actionType === 'SUSPEND') && !reason.trim()) {
      setAlert({ type: 'error', message: `Please provide a reason for ${actionType.toLowerCase()}.` });
      return;
    }
    setActionLoading(true);
    try {
      if (actionType === 'VERIFY') {
        const trimmed = reason.trim();
        await adminApi.verifyDriver(selectedDriver.id, trimmed || undefined, trimmed || 'Approved by admin override');
      } else if (actionType === 'REJECT') {
        await adminApi.rejectDriver(selectedDriver.id, reason);
      } else if (actionType === 'SUSPEND') {
        await adminApi.suspendDriver(selectedDriver.id, reason);
      } else if (actionType === 'REACTIVATE') {
        await adminApi.reactivateDriver(selectedDriver.id);
      }
      setAlert({ type: 'success', message: `Driver ${selectedDriver.fullName} status updated to ${actionType}.` });
      setActionType(null);
      setReason('');
      await loadDriverDetail();
    } catch (err: unknown) {
      const blockers = complianceBlockersFromError(err);
      setAlert({
        type: 'error',
        message: blockers
          ? `Cannot approve: ${blockers.map((b) => `${b.code.replace(/_/g, ' ')}${b.message ? ` (${b.message})` : ''}`).join('; ')}. Enter >= ${OVERRIDE_REASON_MIN_LENGTH} chars override reason.`
          : err instanceof Error
            ? err.message
            : 'Action execution failed.',
      });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleExecuteDelete() {
    if (!selectedDriver) return;
    setDeleteLoading(true);
    try {
      await adminApi.deleteDriver(selectedDriver.id);
      router.push('/');
    } catch (err: unknown) {
      setAlert({ type: 'error', message: err instanceof Error ? err.message : 'Failed to delete driver.' });
      setDeleteLoading(false);
    }
  }

  async function handleClearCooldown() {
    if (!selectedDriver) return;
    setActionLoading(true);
    try {
      await adminApi.clearDriverCooldown(selectedDriver.id);
      setAlert({ type: 'success', message: `Cooldown lifted for ${selectedDriver.fullName}.` });
      await loadDriverDetail();
    } catch (err: unknown) {
      setAlert({ type: 'error', message: err instanceof Error ? err.message : 'Failed to clear cooldown.' });
    } finally {
      setActionLoading(false);
    }
  }

  if (loading) return <div className="card p-6 text-sm text-muted">Loading Admin Driver 360 dossier...</div>;
  if (!selectedDriver) {
    return (
      <div>
        {alert && <FeedbackBanner type={alert.type} message={alert.message} onDismiss={() => setAlert(null)} />}
        <div className="card p-6 text-sm text-muted">Driver not found in Admin API.</div>
      </div>
    );
  }

  const ratingVal = selectedDriver.averageRating ?? 5.0;
  const trustScoreVal = selectedDriver.trustScore ?? 100.0;
  const isOnline = selectedDriver.availabilityStatus === 'ONLINE' || selectedDriver.availabilityStatus === 'AVAILABLE';

  return (
    <div className="admin-page" style={{ padding: 0 }}>
      <div className="module-bar mb-0 justify-between" style={{ padding: '0.68rem 1rem' }}>
        <div className="flex items-center text-base text-muted gap-compact">
          <span>Admin 360</span>
          <span>/</span>
          <span className="font-bold text-primary">{selectedDriver.fullName}</span>
          {(selectedDriver as any).fleet && (
            <span className="ml-2 px-2 py-0.5 rounded bg-card-elevated border border-subtle text-xs font-semibold text-brand">
              Fleet: {(selectedDriver as any).fleet.name} ({(selectedDriver as any).fleet.code})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => setIsDocsDrawerOpen(true)} leftIcon={<FileText size={14} />}>
            View Documents (Drawer)
          </Button>
          <Button variant="outline" size="sm" onClick={() => setIsVehicleDrawerOpen(true)} leftIcon={<Car size={14} />}>
            Vehicle Drawer
          </Button>
          <Button variant="outline" size="sm" onClick={() => setIsTrustDrawerOpen(true)} leftIcon={<Star size={14} />}>
            Trust &amp; Reviews Drawer
          </Button>
          <Button variant="outline" size="sm" onClick={handleTriggerEditFromDetails} leftIcon={<Edit3 size={14} />}>
            Edit Profile
          </Button>

          {(selectedDriver as any).fleetId ? (
            <Button
              variant="outline"
              size="sm"
              isLoading={fleetAssigning}
              onClick={async () => {
                setFleetAssigning(true);
                try {
                  await adminApi.removeDriverFromFleet(selectedDriver.id, 'Removed from fleet by Admin in Hub');
                  setAlert({ type: 'success', message: 'Driver removed from fleet.' });
                  await loadDriverDetail();
                } catch (err: any) {
                  setAlert({ type: 'error', message: err?.message || 'Failed to remove driver from fleet.' });
                } finally {
                  setFleetAssigning(false);
                }
              }}
            >
              Remove from Fleet
            </Button>
          ) : (
            <div className="flex items-center gap-1.5">
              <select
                value={selectedFleetToAssign}
                onChange={(e) => setSelectedFleetToAssign(e.target.value)}
                className="form-input text-xs"
                style={{ maxWidth: '170px' }}
              >
                <option value="">Assign to Fleet...</option>
                {fleetsList.filter((f) => f.status === 'ACTIVE').map((f) => (
                  <option key={f.id} value={f.id}>{f.name} ({f.code})</option>
                ))}
              </select>
              <Button variant="outline" size="sm" disabled={!selectedFleetToAssign || fleetAssigning} onClick={() => setShowFleetAssignConfirm(true)}>
                Convert to Fleet
              </Button>
            </div>
          )}

          {selectedDriver.verificationStatus === 'UNDER_REVIEW' && (
            <>
              <Button variant="danger" size="sm" onClick={() => setActionType('REJECT')}>Reject KYC</Button>
              <Button variant="success" size="sm" onClick={() => setActionType('VERIFY')}>Approve KYC</Button>
            </>
          )}
          {selectedDriver.verificationStatus === 'VERIFIED' && (
            <Button variant="danger" size="sm" onClick={() => setActionType('SUSPEND')}>Suspend Driver</Button>
          )}
          {selectedDriver.verificationStatus === 'SUSPENDED' && (
            <>
              <Button variant="success" size="sm" onClick={() => setActionType('REACTIVATE')}>Reactivate Driver</Button>
              <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)} leftIcon={<Trash2 size={14} />}>Delete Permanently</Button>
            </>
          )}
          {isCoolingDown(selectedDriver) && (
            <Button variant="outline" size="sm" onClick={handleClearCooldown} isLoading={actionLoading}>
              Clear Cooldown ({formatTime(selectedDriver.cooldownUntil)})
            </Button>
          )}
        </div>
      </div>

      {alert && !actionType && (
        <FeedbackBanner type={alert.type} message={alert.message} onDismiss={() => setAlert(null)} />
      )}

      <div className="driver-profile-header mt-3">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem', flex: '1 1 480px', minWidth: 0 }}>
          <DriverAvatar photoUrl={(selectedDriver as any).profilePhotoUrl} name={selectedDriver.fullName} phone={selectedDriver.phone} size={56} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h1 className="font-bold text-primary m-0" style={{ fontSize: '1.25rem', lineHeight: 1.25 }}>{selectedDriver.fullName}</h1>
              <AdminStatusBadge status={selectedDriver.verificationStatus} size="sm" />
              <span
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.375rem', padding: '0.18rem 0.6rem', borderRadius: '9999px',
                  fontSize: '0.75rem', fontWeight: 700,
                  background: isOnline ? 'var(--color-success-bg)' : 'var(--bg-surface-elevated)',
                  border: `1px solid ${isOnline ? 'var(--color-success-border)' : 'var(--border)'}`,
                  color: isOnline ? 'var(--color-success)' : 'var(--text-muted)',
                }}
              >
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </span>
              <span
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.18rem 0.6rem', borderRadius: '9999px',
                  fontSize: '0.75rem', fontWeight: 600, background: 'var(--support-blue-soft, #eff6ff)',
                  border: '1px solid var(--support-accent-border, #dbeafe)', color: '#1d4ed8',
                }}
              >
                {(selectedDriver as any).fleet ? (
                  <><Building2 size={12} /><span>Fleet: {(selectedDriver as any).fleet.name} ({(selectedDriver as any).fleet.code})</span></>
                ) : (
                  <><User size={12} /><span>Independent</span></>
                )}
              </span>
            </div>

            <div className="text-secondary" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: '1.25rem', rowGap: '0.375rem', marginTop: '0.6rem', fontSize: '0.8125rem' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}><Phone size={13} color="#2563eb" /><span className="tabular-nums font-medium">{selectedDriver.phone || 'No phone recorded'}</span></div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}><Mail size={13} color="#2563eb" /><span>{selectedDriver.email || 'No email registered'}</span></div>
              <button type="button" onClick={() => setIsVehicleDrawerOpen(true)} className="hover:underline text-left bg-transparent border-0 p-0 cursor-pointer" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem' }}>
                <Car size={13} color="#2563eb" />
                <span className="font-semibold text-primary">
                  {selectedDriver.vehiclePlate || 'No Plate'}{' '}
                  <span className="text-muted font-normal">({selectedDriver.vehicleModel ? `${selectedDriver.vehicleModel} • ` : ''}{selectedDriver.vehicleType || 'Standard'})</span>
                </span>
              </button>
            </div>

            <div className="text-muted" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: '1.25rem', rowGap: '0.375rem', marginTop: '0.7rem', paddingTop: '0.65rem', borderTop: '1px solid var(--border)', fontSize: '0.75rem' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <Calendar size={12} color="#2563eb" />
                <span>Joined Date: <strong className="text-secondary">{selectedDriver.joinedAt || selectedDriver.createdAt ? new Date(selectedDriver.joinedAt || selectedDriver.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</strong></span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <UserCheck size={12} color="var(--color-success)" />
                <span>Approved By: <strong className="text-secondary">{selectedDriver.latestApproval?.reviewedByName || '—'}</strong></span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <Clock size={12} color="#2563eb" />
                <span>Approved Date: <strong className="text-secondary">{selectedDriver.latestApproval?.reviewedAt ? new Date(selectedDriver.latestApproval.reviewedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}</strong></span>
              </div>
            </div>
          </div>
        </div>

        <div className="driver-profile-metrics">
          <button type="button" onClick={() => setIsTrustDrawerOpen(true)} className="text-left bg-transparent border-0 rounded-lg hover:bg-surface-elevated cursor-pointer transition-colors" style={{ padding: '0.35rem 0.5rem' }}>
            <div className="text-muted uppercase font-bold" style={{ fontSize: '0.6875rem', letterSpacing: '0.06em' }}>Trust Score</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', marginTop: '0.25rem', fontSize: '1.25rem', fontWeight: 800, color: trustScoreVal >= 90 ? 'var(--color-success)' : trustScoreVal >= 75 ? 'var(--color-warning)' : 'var(--color-danger)' }}>
              <ShieldCheck size={18} />
              <span className="tabular-nums">{trustScoreVal.toFixed(1)}%</span>
            </div>
            <div className="text-muted" style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>{(selectedDriver.acceptanceRate ?? 100).toFixed(0)}% acceptance</div>
          </button>

          <button type="button" onClick={() => setIsTrustDrawerOpen(true)} className="text-left bg-transparent border-0 rounded-lg hover:bg-surface-elevated cursor-pointer transition-colors" style={{ padding: '0.35rem 0.5rem' }}>
            <div className="text-muted uppercase font-bold" style={{ fontSize: '0.6875rem', letterSpacing: '0.06em' }}>Driver Rating</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', marginTop: '0.25rem' }}>
              {[1, 2, 3, 4, 5].map((starIdx) => (
                <Star key={starIdx} size={15} fill={starIdx <= Math.round(ratingVal) ? '#F59E0B' : 'transparent'} color={starIdx <= Math.round(ratingVal) ? '#F59E0B' : 'var(--border-light)'} />
              ))}
              <span className="font-extrabold text-primary tabular-nums" style={{ fontSize: '1.125rem', marginLeft: '0.35rem' }}>{ratingVal.toFixed(1)}</span>
            </div>
            <div className="text-muted" style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>{selectedDriver.ratingCount ?? 0} passenger reviews</div>
          </button>
        </div>
      </div>

      <div className="mt-4 mb-4">
        <DriverKpiSection
          driver={selectedDriver}
          preset={timeframePreset}
          dateRange={dateRange}
          loading={kpiLoading}
          onTimeframeChange={async (nextPreset, nextRange) => {
            setTimeframePreset(nextPreset);
            setDateRange(nextRange);
            setKpiLoading(true);
            await loadDriverDetail(nextRange);
            setKpiLoading(false);
          }}
        />
      </div>

      <DriverRouteTracking driver={selectedDriver} dateRange={dateRange} />

      <DriverVehicleDrawer isOpen={isVehicleDrawerOpen} onClose={() => setIsVehicleDrawerOpen(false)} driver={selectedDriver} />
      <DriverTrustFeedbackDrawer isOpen={isTrustDrawerOpen} onClose={() => setIsTrustDrawerOpen(false)} driver={selectedDriver} />
      <DriverComplianceDocumentsDrawer isOpen={isDocsDrawerOpen} onClose={() => setIsDocsDrawerOpen(false)} driver={selectedDriver} onDocumentUpdated={() => loadDriverDetail()} />

      <ConfirmDialog
        isOpen={Boolean(actionType)}
        onClose={() => { if (!actionLoading) { setActionType(null); setReason(''); } }}
        onConfirm={() => handleExecuteAction()}
        variant={actionType === 'VERIFY' || actionType === 'REACTIVATE' ? 'confirm' : 'danger'}
        title={actionType === 'VERIFY' ? 'Approve Driver KYC' : actionType === 'REJECT' ? 'Reject Driver KYC' : actionType === 'SUSPEND' ? 'Suspend Driver Account' : 'Reactivate Driver Account'}
        subtitle={`${selectedDriver.fullName}${selectedDriver.vehiclePlate ? ` · ${selectedDriver.vehiclePlate}` : ''}`}
        description="Confirm driver status transition."
        requireReason={actionType === 'REJECT' || actionType === 'SUSPEND'}
        reasonValue={reason}
        onReasonChange={setReason}
        confirmLabel={actionType ? `Execute ${actionType}` : 'Confirm'}
        isLoading={actionLoading}
      />
      <ConfirmDialog isOpen={deleteOpen} onClose={() => !deleteLoading && setDeleteOpen(false)} onConfirm={handleExecuteDelete} variant="danger" title="Permanently Delete Driver?" subtitle="Irreversible database removal" description={`Delete ${selectedDriver.fullName}?`} confirmLabel="Permanently Delete" isLoading={deleteLoading} />
      <ConfirmDialog
        isOpen={showFleetAssignConfirm}
        onClose={() => !fleetAssigning && setShowFleetAssignConfirm(false)}
        title="Convert Driver to Fleet Role?"
        description="Assigning this driver to a Fleet routes future trip payouts to the Fleet Owner."
        confirmLabel="Assign to Fleet"
        variant="warning"
        isLoading={fleetAssigning}
        onConfirm={async () => {
          if (!selectedFleetToAssign) return;
          setFleetAssigning(true);
          try {
            await adminApi.assignDriverToFleet(selectedDriver.id, selectedFleetToAssign, 'Converted via Hub');
            setShowFleetAssignConfirm(false);
            setSelectedFleetToAssign('');
            setAlert({ type: 'success', message: 'Driver converted to Fleet Driver.' });
            await loadDriverDetail();
          } catch (err: any) {
            setAlert({ type: 'error', message: err?.message || 'Failed to assign driver to fleet.' });
          } finally {
            setFleetAssigning(false);
          }
        }}
      />
      <Drawer
        isOpen={isEditModalOpen}
        onClose={() => { if (!actionLoading) setIsEditModalOpen(false); }}
        width="min(92vw, 480px)"
        title="Edit Driver Profile"
        subtitle={`Update administrative details for ${selectedDriver.fullName}`}
        icon={<Edit3 size={17} />}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setIsEditModalOpen(false)} disabled={actionLoading}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={handleSaveEditDriver} isLoading={actionLoading}>Save Changes</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div><label className="form-label">Full Legal Name</label><input type="text" className="form-input" value={editFormData.fullName} onChange={(e) => setEditFormData({ ...editFormData, fullName: e.target.value })} /></div>
          <div><label className="form-label">Phone Number</label><input type="text" className="form-input" value={editFormData.phone} onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })} /></div>
          <div className="grid gap-3" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div><label className="form-label">Vehicle Plate</label><input type="text" className="form-input uppercase" value={editFormData.vehiclePlate} onChange={(e) => setEditFormData({ ...editFormData, vehiclePlate: e.target.value })} /></div>
            <div><label className="form-label">Vehicle Model</label><input type="text" className="form-input" value={editFormData.vehicleModel} onChange={(e) => setEditFormData({ ...editFormData, vehicleModel: e.target.value })} /></div>
          </div>
          <div>
            <label className="form-label">Vehicle Category</label>
            <select className="form-select" value={editFormData.vehicleType} disabled={vehicleCategoriesLoading || vehicleCategories.length === 0} onChange={(e) => setEditFormData({ ...editFormData, vehicleType: e.target.value })}>
              <option value="">Select an active category</option>
              {vehicleCategories.map((c) => <option key={c.vehicleType} value={c.vehicleType}>{c.categoryLabel}</option>)}
            </select>
          </div>
        </div>
      </Drawer>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section 2: Fleet Driver Detail (ALL 5 Sections Expanded Simultaneously)
// ─────────────────────────────────────────────────────────────────────────────
function formatINR(value?: number): string {
  return `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function FleetDriverAllSections({ driverId }: { driverId: string }) {
  const router = useRouter();
  const user = getStoredFleetUser();
  const isOwner = user?.role === 'FLEET_OWNER';

  const [granularity, setGranularity] = useState<'DAILY' | 'MONTHLY'>('DAILY');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [source, setSource] = useState<'ALL' | 'ON_DEMAND' | 'CORPORATE_ETS'>('ALL');
  const [status, setStatus] = useState('ALL');
  const [detail, setDetail] = useState<FleetDriverDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<FleetDriverDocumentDto | null>(null);
  const [showReassign, setShowReassign] = useState(false);
  const [plateInput, setPlateInput] = useState('');
  const [vehicleTypeInput, setVehicleTypeInput] = useState('');
  const [vehicleModelInput, setVehicleModelInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!driverId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.getDriverDetail(driverId, {
        from: from || undefined,
        to: to || undefined,
        granularity,
        source,
        status,
      });
      setDetail(res);
      setPlateInput(res.vehiclePlate || '');
      setVehicleTypeInput(res.vehicleType || '');
      setVehicleModelInput(res.vehicleModel || '');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load Fleet driver details.');
    } finally {
      setLoading(false);
    }
  }, [driverId, from, to, granularity, source, status]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const applyPreset = (days: number | 'MONTH' | 'ALL') => {
    const now = new Date();
    if (days === 'ALL') { setFrom(''); setTo(''); return; }
    if (days === 'MONTH') {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      setFrom(start.toISOString().slice(0, 10));
      setTo(now.toISOString().slice(0, 10));
      return;
    }
    const start = new Date(now.getTime() - days * 86400_000);
    setFrom(start.toISOString().slice(0, 10));
    setTo(now.toISOString().slice(0, 10));
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await fleetApi.downloadDriverExcel(driverId, { from: from || undefined, to: to || undefined, source, status });
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to export Excel.');
    } finally {
      setExporting(false);
    }
  };

  const handleReassignVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await fleetApi.reassignVehicle(detail.id, {
        vehiclePlate: plateInput.trim().toUpperCase(),
        vehicleType: vehicleTypeInput.trim() || undefined,
        vehicleModel: vehicleModelInput.trim() || undefined,
      });
      setShowReassign(false);
      await loadDetail();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to reassign vehicle.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveDriver = async () => {
    if (!detail) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await fleetApi.removeDriver(detail.id, 'Removed from Fleet Portal Driver Detail');
      router.push('/');
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove driver.');
      setConfirmRemove(false);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !detail) return <TablePageSkeleton />;
  if (error && !detail) return <FleetErrorState message={error} onRetry={loadDetail} />;
  if (!detail) return <FleetEmptyState title="Driver Not Found" description="This driver does not belong to your fleet." />;

  const series: FleetDriverRejectionSeriesPointDto[] =
    granularity === 'DAILY' ? detail.dailyRejectionSeries || [] : detail.monthlyRejectionSeries || [];
  const maxSeriesOffered = Math.max(1, ...series.map((s) => s.offered));
  const offerStats = detail.offerStats || {
    totalOffered: 0, accepted: 0, rejected: 0, expired: 0, pending: 0, rejectionRatePct: 0, acceptanceRatePct: 0,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Fleet Header */}
      <div className="fleet-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.85rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>{detail.fullName}</h1>
            <FleetStatusBadge status={detail.availabilityStatus || 'OFFLINE'} />
            <FleetStatusBadge status={detail.verificationStatus || 'VERIFIED'} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.9rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            <span>{detail.phone || 'No phone'}</span>
            {detail.email && <span>{detail.email}</span>}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <Star size={13} color="#eab308" fill="#eab308" />
              <strong>{(detail.averageRating ?? 5).toFixed(1)}</strong> ({detail.ratingCount ?? 0} reviews)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <ShieldCheck size={13} color="#10b981" />
              Trust: <strong>{(detail.trustScore ?? 100).toFixed(1)}%</strong>
            </span>
            {detail.fleetAssignedAt && <span>Joined Fleet: {new Date(detail.fleetAssignedAt).toLocaleDateString('en-IN')}</span>}
          </div>
        </div>
        <button type="button" onClick={() => void handleExportExcel()} disabled={exporting} className="fleet-btn fleet-btn-primary">
          <Download size={15} />
          <span>{exporting ? 'Exporting .xlsx...' : 'Export Excel (.xlsx)'}</span>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="fleet-card-tight" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.65rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
          <button type="button" onClick={() => applyPreset(0)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">Today</button>
          <button type="button" onClick={() => applyPreset(7)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">Last 7D</button>
          <button type="button" onClick={() => applyPreset('MONTH')} className="fleet-btn fleet-btn-sm fleet-btn-secondary">This Month</button>
          <button type="button" onClick={() => applyPreset('ALL')} className="fleet-btn fleet-btn-sm fleet-btn-secondary">All Time</button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="fleet-input" style={{ width: 'auto', fontSize: '0.78rem' }} />
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>to</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="fleet-input" style={{ width: 'auto', fontSize: '0.78rem' }} />
          <select value={source} onChange={(e) => setSource(e.target.value as 'ALL' | 'ON_DEMAND' | 'CORPORATE_ETS')} className="fleet-select" style={{ width: 'auto', fontSize: '0.78rem' }}>
            <option value="ALL">All Sources</option>
            <option value="ON_DEMAND">On-Demand</option>
            <option value="CORPORATE_ETS">Corporate ETS</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="fleet-select" style={{ width: 'auto', fontSize: '0.78rem' }}>
            <option value="ALL">All Trip Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="IN_PROGRESS">In Progress</option>
          </select>
        </div>
      </div>

      {actionError && <FleetErrorState message={actionError} />}

      {/* Sub-section 2A: Overview & Rejection Rate */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.7rem' }}>
        <div className="fleet-card-tight"><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Offers Received</div><div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem' }}>{offerStats.totalOffered}</div></div>
        <div className="fleet-card-tight"><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Accepted</div><div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#10b981' }}>{offerStats.accepted}</div></div>
        <div className="fleet-card-tight"><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Rejected</div><div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#ef4444' }}>{offerStats.rejected}</div></div>
        <div className="fleet-card-tight"><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Rejection Rate</div><div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#ef4444' }}>{offerStats.rejectionRatePct.toFixed(1)}%</div></div>
        <div className="fleet-card-tight"><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Acceptance Rate</div><div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#3b82f6' }}>{offerStats.acceptanceRatePct.toFixed(1)}%</div></div>
        <div className="fleet-card-tight"><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Earnings in Period</div><div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: 'var(--brand-primary)' }}>{formatINR(detail.earningsInPeriod)}</div></div>
      </div>

      <div className="fleet-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <BarChart3 size={15} />
              <span>{granularity === 'DAILY' ? 'Daily' : 'Monthly'} Rejection Rate &amp; Offer Breakdown</span>
            </h3>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Blue: Offers Received · Red: Rejected</div>
          </div>
          <div style={{ display: 'flex', gap: '0.35rem' }}>
            <button type="button" onClick={() => setGranularity('DAILY')} className={`fleet-btn fleet-btn-sm ${granularity === 'DAILY' ? 'fleet-btn-primary' : 'fleet-btn-secondary'}`}>Per Day</button>
            <button type="button" onClick={() => setGranularity('MONTHLY')} className={`fleet-btn fleet-btn-sm ${granularity === 'MONTHLY' ? 'fleet-btn-primary' : 'fleet-btn-secondary'}`}>Monthly</button>
          </div>
        </div>

        {series.length === 0 ? (
          <FleetEmptyState title="No Offer Activity" description="No offers were sent to this driver in the selected filter range." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <svg viewBox="0 0 640 190" style={{ width: '100%', height: '190px', display: 'block' }} role="img" aria-label="Rejection rate chart">
              {series.slice(-14).map((pt, idx, arr) => {
                const slotW = 600 / Math.max(1, arr.length);
                const x = 20 + idx * slotW + slotW * 0.15;
                const barW = Math.max(10, slotW * 0.32);
                const offH = Math.round((pt.offered / maxSeriesOffered) * 120);
                const rejH = Math.round((pt.rejected / maxSeriesOffered) * 120);
                return (
                  <g key={pt.periodKey}>
                    <rect x={x} y={145 - offH} width={barW} height={offH} rx={3} fill="#3b82f6" opacity={0.8} />
                    <rect x={x + barW + 2} y={145 - rejH} width={barW} height={rejH} rx={3} fill="#ef4444" opacity={0.9} />
                    <text x={x + barW} y={139 - Math.max(offH, rejH)} textAnchor="middle" fontSize="9" fill="#ef4444" fontWeight="700">{pt.rejectionRatePct}%</text>
                    <text x={x + barW} y={166} textAnchor="middle" fontSize="9" fill="currentColor" opacity={0.65}>{pt.label}</text>
                  </g>
                );
              })}
            </svg>
            <div className="fleet-table-wrap">
              <table className="fleet-table">
                <thead><tr><th>{granularity === 'DAILY' ? 'Date' : 'Month'}</th><th>Offered</th><th>Accepted</th><th>Rejected</th><th>Expired</th><th>Rejection %</th><th>Acceptance %</th><th style={{ textAlign: 'right' }}>Earnings</th></tr></thead>
                <tbody>
                  {series.slice().reverse().map((pt) => (
                    <tr key={pt.periodKey}>
                      <td style={{ fontWeight: 600 }}>{pt.periodKey}</td>
                      <td>{pt.offered}</td>
                      <td style={{ color: '#10b981', fontWeight: 600 }}>{pt.accepted}</td>
                      <td style={{ color: '#ef4444', fontWeight: 600 }}>{pt.rejected}</td>
                      <td>{pt.expired}</td>
                      <td style={{ color: '#ef4444', fontWeight: 700 }}>{pt.rejectionRatePct.toFixed(1)}%</td>
                      <td style={{ color: '#3b82f6', fontWeight: 600 }}>{pt.acceptanceRatePct.toFixed(1)}%</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatINR(pt.earnings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Sub-section 2B: Trips & Earnings */}
      <div className="fleet-card">
        <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Route size={15} />
          <span>Trips &amp; Money Earned ({detail.trips?.length ?? 0})</span>
        </h3>
        {(detail.trips || []).length === 0 ? (
          <FleetEmptyState title="No Trips Found" description="No trips match the selected filters." />
        ) : (
          <div className="fleet-table-wrap">
            <table className="fleet-table">
              <thead><tr><th>Trip</th><th>Source</th><th>Route</th><th>Distance</th><th>Status</th><th style={{ textAlign: 'right' }}>Money Earned</th></tr></thead>
              <tbody>
                {detail.trips.map((trp) => (
                  <tr key={trp.id} onClick={() => router.push(`/trips/fleet/${trp.id}?source=${trp.source || 'ON_DEMAND'}`)} style={{ cursor: 'pointer' }}>
                    <td style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>{trp.id.slice(0, 8)}...</td>
                    <td><span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.45rem', borderRadius: '4px', background: trp.source === 'CORPORATE_ETS' ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)', color: trp.source === 'CORPORATE_ETS' ? '#3b82f6' : '#10b981' }}>{trp.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}</span></td>
                    <td>
                      <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>{trp.pickupAddress} → {trp.dropAddress}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{trp.completedAt ? new Date(trp.completedAt).toLocaleString('en-IN') : trp.startedAt ? new Date(trp.startedAt).toLocaleString('en-IN') : '—'}</div>
                    </td>
                    <td>{trp.distanceKm != null ? `${trp.distanceKm} km` : '—'}</td>
                    <td><FleetStatusBadge status={trp.status} /></td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{trp.earnings != null ? formatINR(trp.earnings) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sub-section 2C: Offer Accept / Reject Log */}
      <div className="fleet-card">
        <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <ListChecks size={15} />
          <span>Offer Accept / Reject Log ({detail.offers?.length ?? 0})</span>
        </h3>
        {(detail.offers || []).length === 0 ? (
          <FleetEmptyState title="No Offer History" description="No dispatch offers recorded for this driver in this period." />
        ) : (
          <div className="fleet-table-wrap">
            <table className="fleet-table">
              <thead><tr><th>Sent At</th><th>Source</th><th>Route</th><th>Outcome</th><th>Reason</th><th>Trip</th></tr></thead>
              <tbody>
                {(detail.offers || []).map((o) => (
                  <tr key={o.id}>
                    <td style={{ fontSize: '0.76rem' }}>{new Date(o.createdAt).toLocaleString('en-IN')}</td>
                    <td>{o.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}</td>
                    <td style={{ fontSize: '0.78rem' }}>{o.pickupAddress || '—'} → {o.dropAddress || '—'}</td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.74rem', fontWeight: 700, color: o.status === 'ACCEPTED' ? '#10b981' : (o.status === 'DECLINED' || o.status === 'REJECTED') ? '#ef4444' : '#f59e0b' }}>
                        {o.status === 'ACCEPTED' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {o.status}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{o.reason || '—'}</td>
                    <td>{o.tripId ? <Link href={`/trips/fleet/${o.tripId}?source=${o.source}`} style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--brand-primary)' }}>View Trip</Link> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sub-section 2D: Vehicle & Assignment */}
      <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Car size={15} />
          <span>Vehicle &amp; Fleet Assignment</span>
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', fontSize: '0.83rem' }}>
          <div><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Registration Plate</div><div style={{ fontWeight: 700 }}>{detail.vehicleDetails?.registrationNumber || detail.vehiclePlate || 'Unassigned'}</div></div>
          <div><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Vehicle Type</div><div style={{ fontWeight: 600 }}>{detail.vehicleDetails?.vehicleType || detail.vehicleType || '—'}</div></div>
          <div><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Make / Model</div><div style={{ fontWeight: 600 }}>{[detail.vehicleDetails?.make, detail.vehicleDetails?.model || detail.vehicleModel].filter(Boolean).join(' ') || '—'}</div></div>
          <div><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>RC Number</div><div style={{ fontWeight: 600 }}>{detail.vehicleDetails?.rcNumber || '—'}</div></div>
          <div><div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Insurance Expiry</div><div style={{ fontWeight: 600 }}>{detail.vehicleDetails?.insuranceExpiry ? new Date(detail.vehicleDetails.insuranceExpiry).toLocaleDateString('en-IN') : '—'}</div></div>
        </div>
        {isOwner && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
            <button type="button" onClick={() => setShowReassign((v) => !v)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">{showReassign ? 'Cancel Reassign' : 'Reassign Vehicle'}</button>
            <button type="button" onClick={() => setConfirmRemove(true)} className="fleet-btn fleet-btn-sm fleet-btn-danger">Remove Driver from Fleet</button>
          </div>
        )}
        {showReassign && isOwner && (
          <form onSubmit={handleReassignVehicle} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.65rem' }}>
            <input required value={plateInput} onChange={(e) => setPlateInput(e.target.value)} placeholder="Plate *" className="fleet-input" />
            <input value={vehicleTypeInput} onChange={(e) => setVehicleTypeInput(e.target.value)} placeholder="Type (e.g. SEDAN)" className="fleet-input" />
            <input value={vehicleModelInput} onChange={(e) => setVehicleModelInput(e.target.value)} placeholder="Model (e.g. Dzire)" className="fleet-input" />
            <button type="submit" disabled={submitting} className="fleet-btn fleet-btn-sm fleet-btn-primary">{submitting ? 'Saving...' : 'Save Vehicle'}</button>
          </form>
        )}
      </div>

      {/* Sub-section 2E: Uploaded Documents */}
      <div className="fleet-card">
        <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <FileText size={15} />
          <span>Uploaded KYC &amp; Vehicle Documents ({detail.documents?.length ?? 0})</span>
        </h3>
        {(detail.documents || []).length === 0 ? (
          <FleetEmptyState title="No Documents Uploaded" description="This driver has not uploaded any KYC or vehicle documents yet." />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.75rem' }}>
            {(detail.documents || []).map((doc) => (
              <div key={doc.key} className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.1rem 0.4rem', borderRadius: '4px', background: 'var(--brand-primary-subtle)', color: 'var(--brand-primary)' }}>{doc.category}</span>
                  <FleetStatusBadge status={doc.verified ? 'VERIFIED' : 'PENDING'} />
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{doc.label}</div>
                <div style={{ display: 'flex', gap: '0.45rem', marginTop: 'auto' }}>
                  <button type="button" onClick={() => setPreviewDoc(doc)} className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ flex: 1 }}>Preview</button>
                  <a href={doc.url} target="_blank" rel="noopener noreferrer" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}><ExternalLink size={13} /></a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {previewDoc && (
        <div onClick={() => setPreviewDoc(null)} style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(15, 23, 42, 0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div onClick={(e) => e.stopPropagation()} className="fleet-card" style={{ maxWidth: '720px', width: '100%', maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 700 }}>{previewDoc.label}</div>
              <button type="button" onClick={() => setPreviewDoc(null)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">Close</button>
            </div>
            <div style={{ flex: 1, overflow: 'auto', textAlign: 'center', background: 'var(--bg-surface)', borderRadius: '8px', padding: '0.5rem' }}>
              {previewDoc.url.toLowerCase().includes('.pdf') ? (
                <iframe src={previewDoc.url} title={previewDoc.label} style={{ width: '100%', height: '65vh', border: 'none' }} />
              ) : (
                <img src={previewDoc.url} alt={previewDoc.label} style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: '6px' }} />
              )}
            </div>
          </div>
        </div>
      )}

      <FleetConfirmDialog
        isOpen={confirmRemove}
        title="Remove Driver from Fleet?"
        description={`Removing ${detail.fullName} detaches their vehicle (${detail.vehiclePlate || 'unassigned'}).`}
        confirmLabel="Remove Driver"
        danger
        isLoading={submitting}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => void handleRemoveDriver()}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section 3: Ops Driver Detail
// ─────────────────────────────────────────────────────────────────────────────
type OpsDriverAction = 'suspend' | 'reactivate' | 'deactivate' | 'activate';
const opsCardStyle: React.CSSProperties = { padding: 16, border: '1px solid var(--driver-border)', borderRadius: 10, background: 'var(--bg-surface)' };

function formatOpsDate(value?: string | null) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function readable(value?: string | null) {
  return value ? value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (l) => l.toUpperCase()) : 'Not available';
}

function OpsStatusPill({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  const tone =
    normalized === 'VERIFIED' || normalized === 'AVAILABLE' || normalized === 'ACTIVE' || normalized === 'COMPLETED'
      ? 'var(--driver-green)'
      : normalized === 'SUSPENDED' || normalized === 'DEACTIVATED' || normalized === 'REJECTED' || normalized === 'CANCELLED'
        ? 'var(--driver-red)'
        : 'var(--driver-amber)';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', padding: '3px 8px', border: `1px solid color-mix(in srgb, ${tone} 28%, transparent)`, borderRadius: 999, background: `color-mix(in srgb, ${tone} 10%, var(--bg-surface))`, color: tone, fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap' }}>
      {readable(status)}
    </span>
  );
}

function OpsMetric({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: React.ReactNode }) {
  return (
    <article style={{ minWidth: 0, padding: 12, border: '1px solid var(--driver-border)', borderRadius: 9, background: 'var(--bg-surface)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, color: 'var(--driver-faint)', fontSize: 11 }}>
        <span>{label}</span>
        <span style={{ display: 'inline-flex', color: 'var(--driver-accent)' }}>{icon}</span>
      </div>
      <div style={{ marginTop: 8, color: 'var(--driver-text)', fontSize: 21, fontWeight: 600, lineHeight: 1.15 }}>{value}</div>
      <div style={{ marginTop: 5, color: 'var(--driver-faint)', fontSize: 10 }}>{detail}</div>
    </article>
  );
}

function opsActionBtnStyle(tone: 'primary' | 'secondary' | 'danger'): React.CSSProperties {
  const colors = {
    primary: { background: 'var(--brand-blue-500)', color: '#fff', border: 'var(--brand-blue-500)' },
    secondary: { background: 'var(--bg-surface)', color: 'var(--driver-subtle)', border: 'var(--driver-border)' },
    danger: { background: 'var(--color-danger)', color: '#fff', border: 'var(--color-danger)' },
  }[tone];
  return { minHeight: 34, padding: '0 11px', border: `1px solid ${colors.border}`, borderRadius: 7, background: colors.background, color: colors.color, font: 'inherit', fontSize: 11, fontWeight: 600, cursor: 'pointer' };
}

function OpsDriverSection({ driverId }: { driverId: string }) {
  const [driver, setDriver] = useState<OpsDriverDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [action, setAction] = useState<OpsDriverAction | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadDriver = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setDriver(await opsApi.getDriver(driverId));
    } catch (error) {
      setDriver(null);
      setLoadError(error instanceof Error ? error.message : 'Unable to load Ops driver.');
    } finally {
      setLoading(false);
    }
  }, [driverId]);

  useEffect(() => {
    void loadDriver();
  }, [loadDriver]);

  const metrics = useMemo(() => {
    if (!driver) return null;
    const corporateRoutes = driver.history.corporateRoutes;
    const trips = driver.history.trips;
    return {
      routeCount: corporateRoutes.length,
      completedRoutes: corporateRoutes.filter((r) => r.status === 'COMPLETED').length,
      activeRoutes: corporateRoutes.filter((r) => ['ASSIGNED', 'DISPATCHING', 'IN_TRANSIT'].includes(r.status)).length,
      tripCount: trips.length,
      completedTrips: trips.filter((t) => t.status === 'COMPLETED').length,
      cancelledTrips: trips.filter((t) => t.status === 'CANCELLED').length,
    };
  }, [driver]);

  async function submitAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!driver || !action || submitting) return;
    const needsReason = action === 'suspend' || action === 'deactivate';
    const value = reason.trim();
    if (needsReason && value.length < 5) { setActionError('Please enter a reason of at least 5 characters.'); return; }
    setSubmitting(true);
    setActionError('');
    try {
      if (action === 'suspend') await opsApi.suspendDriver(driver.driverId, value);
      if (action === 'reactivate') await opsApi.reactivateDriver(driver.driverId, value);
      if (action === 'deactivate') await opsApi.deactivateDriverAccount(driver.driverId, value);
      if (action === 'activate') await opsApi.activateDriverAccount(driver.driverId, value);
      setAction(null);
      setActionNotice(`Driver action "${action}" completed.`);
      await loadDriver();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Driver action failed.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="driverDashboard" style={{ padding: 24, color: 'var(--driver-faint)' }}>Loading Ops driver profile…</div>;
  if (!driver) {
    return (
      <div className="driverDashboard">
        <div role="alert" style={{ ...opsCardStyle, color: 'var(--color-danger)', borderColor: 'var(--color-danger-border)' }}>
          {loadError || 'Driver not found.'}
        </div>
      </div>
    );
  }

  const { profile, trustScore, verificationDocuments, history } = driver;
  const offerCount = trustScore.acceptedOffers + trustScore.declinedOffers;
  const acceptanceRate = offerCount > 0 ? trustScore.acceptanceRate : null;

  return (
    <div className="driverDashboard">
      <section className="driverCard" style={{ padding: 18, marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, minWidth: 0 }}>
            <div aria-hidden="true" style={{ width: 48, height: 48, display: 'grid', placeItems: 'center', flexShrink: 0, borderRadius: 12, background: 'color-mix(in srgb, var(--driver-accent) 10%, var(--bg-surface))', color: 'var(--driver-accent)' }}>
              <UserRound size={23} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1 style={{ margin: 0, color: 'var(--driver-text)', fontSize: 20, fontWeight: 600 }}>{profile.fullName || 'Unnamed driver'}</h1>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 14px', marginTop: 7, color: 'var(--driver-subtle)', fontSize: 11 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Phone size={12} />{profile.phone || 'Phone unavailable'}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Mail size={12} />{profile.email || 'Email unavailable'}</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginTop: 10 }}>
                <OpsStatusPill status={profile.verificationStatus} />
                <OpsStatusPill status={profile.availabilityStatus} />
                <OpsStatusPill status={profile.userStatus || 'UNKNOWN'} />
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
            {profile.verificationStatus === 'VERIFIED' && <button type="button" onClick={() => { setReason(''); setAction('suspend'); }} style={opsActionBtnStyle('danger')}>Suspend</button>}
            {profile.verificationStatus === 'SUSPENDED' && <button type="button" onClick={() => { setReason(''); setAction('reactivate'); }} style={opsActionBtnStyle('primary')}>Unsuspend</button>}
            {profile.userStatus === 'DEACTIVATED' ? (
              <button type="button" onClick={() => { setReason(''); setAction('activate'); }} style={opsActionBtnStyle('secondary')}>Reactivate account</button>
            ) : profile.userStatus === 'ACTIVE' ? (
              <button type="button" onClick={() => { setReason(''); setAction('deactivate'); }} style={opsActionBtnStyle('secondary')}>Deactivate account</button>
            ) : null}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--driver-border)' }}>
          <div><div style={{ fontSize: 10, color: 'var(--driver-faint)' }}>Vehicle</div><div style={{ fontSize: 11, color: 'var(--driver-subtle)', marginTop: 3 }}>{[profile.vehicleModel, profile.vehicleType].filter(Boolean).join(' · ') || 'Not provided'}</div></div>
          <div><div style={{ fontSize: 10, color: 'var(--driver-faint)' }}>Registration</div><div style={{ fontSize: 11, color: 'var(--driver-subtle)', marginTop: 3 }}>{profile.vehiclePlate || 'Not provided'}</div></div>
          <div><div style={{ fontSize: 10, color: 'var(--driver-faint)' }}>Joined</div><div style={{ fontSize: 11, color: 'var(--driver-subtle)', marginTop: 3 }}>{formatOpsDate(profile.createdAt)}</div></div>
          <div><div style={{ fontSize: 10, color: 'var(--driver-faint)' }}>Profile updated</div><div style={{ fontSize: 11, color: 'var(--driver-subtle)', marginTop: 3 }}>{formatOpsDate(profile.updatedAt)}</div></div>
        </div>
      </section>

      {(actionNotice || actionError) && (
        <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 8, background: actionError ? 'var(--color-danger-bg)' : 'var(--color-success-bg)', color: actionError ? 'var(--color-danger)' : 'var(--color-success)' }}>
          {actionError || actionNotice}
        </div>
      )}

      <div className="driverSplit">
        <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
          <section className="driverCard" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Corporate route history</h2>
              <span style={{ color: 'var(--driver-faint)', fontSize: 11 }}>{history.corporateRoutes.length} records</span>
            </div>
            {history.corporateRoutes.length ? history.corporateRoutes.map((route: OpsDriverCorporateRouteHistory) => (
              <Link key={route.id} href={`/trips/ops-route/${encodeURIComponent(route.id)}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, .7fr) minmax(0, 1fr) auto', alignItems: 'center', gap: 12, padding: '11px 0', borderTop: '1px solid var(--driver-border)', color: 'inherit', textDecoration: 'none' }}>
                <span style={{ color: 'var(--driver-accent)', fontWeight: 600, fontSize: 12 }}>{route.id.slice(0, 12).toUpperCase()}</span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 }}>{route.tenant?.name || 'Corporate route'} · {route.office?.name || 'Office unavailable'}</span>
                  <span style={{ display: 'block', marginTop: 3, color: 'var(--driver-faint)', fontSize: 10 }}>{formatOpsDate(route.shiftDate)} · {route.shiftTime || 'Shift time'} · {readable(route.direction)}</span>
                </span>
                <OpsStatusPill status={route.status} />
              </Link>
            )) : <div style={{ padding: 16, textAlign: 'center', color: 'var(--driver-faint)' }}>No corporate routes recorded.</div>}
          </section>

          <section className="driverCard" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Trip history</h2>
              <span style={{ color: 'var(--driver-faint)', fontSize: 11 }}>{history.trips.length} records</span>
            </div>
            {history.trips.length ? history.trips.map((trip: OpsDriverTripHistory) => (
              <div key={trip.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(100px, .65fr) minmax(0, 1fr) auto', alignItems: 'center', gap: 12, padding: '11px 0', borderTop: '1px solid var(--driver-border)' }}>
                <span style={{ color: 'var(--driver-subtle)', fontSize: 11, fontWeight: 600 }}>{trip.id.slice(0, 12).toUpperCase()}</span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11 }}>{trip.pickupAddress || 'Pickup'} → {trip.dropAddress || 'Drop'}</span>
                  <span style={{ display: 'block', marginTop: 3, color: 'var(--driver-faint)', fontSize: 10 }}>{formatOpsDate(trip.completedAt || trip.startedAt || trip.reportingTime || trip.createdAt)}</span>
                </span>
                <OpsStatusPill status={trip.status} />
              </div>
            )) : <div style={{ padding: 16, textAlign: 'center', color: 'var(--driver-faint)' }}>No trips recorded.</div>}
          </section>
        </div>

        <aside style={{ display: 'grid', gap: 14, minWidth: 0 }}>
          <section className="driverCard" style={{ padding: 16 }}>
            <h2 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600 }}>Driver metrics</h2>
            <div className="driverMetricGrid">
              <OpsMetric label="Trust score" value={trustScore.score === null ? '—' : `${Math.round(trustScore.score)}`} detail="Platform driver score" icon={<Shield size={14} />} />
              <OpsMetric label="Average rating" value={trustScore.ratingCount && trustScore.averageRating !== null ? trustScore.averageRating.toFixed(1) : '—'} detail={`${trustScore.ratingCount} ratings`} icon={<Star size={14} />} />
              <OpsMetric label="Recent routes" value={String(metrics?.routeCount ?? 0)} detail={`${metrics?.completedRoutes ?? 0} completed · ${metrics?.activeRoutes ?? 0} active`} icon={<MapPin size={14} />} />
              <OpsMetric label="Recent trip records" value={String(metrics?.tripCount ?? 0)} detail={`${metrics?.completedTrips ?? 0} completed · ${metrics?.cancelledTrips ?? 0} cancelled`} icon={<CarFront size={14} />} />
            </div>
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--driver-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, color: 'var(--driver-subtle)', fontSize: 11 }}>
                <span>Offer acceptance</span>
                <strong>{offerCount === 0 ? 'No offer data' : acceptanceRate === null ? 'Unavailable' : `${acceptanceRate.toFixed(1)}%`}</strong>
              </div>
              {acceptanceRate !== null && (
                <div style={{ height: 6, overflow: 'hidden', borderRadius: 999, background: 'var(--driver-muted)' }}>
                  <div style={{ width: `${Math.max(0, Math.min(100, acceptanceRate))}%`, height: '100%', borderRadius: 999, background: 'var(--driver-accent)' }} />
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, color: 'var(--driver-faint)', fontSize: 10 }}>
                <span>{trustScore.acceptedOffers} accepted</span>
                <span>{trustScore.declinedOffers} declined</span>
              </div>
            </div>
          </section>

          <section className="driverCard" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Verification checklist</h2>
              <span style={{ color: 'var(--driver-faint)', fontSize: 11 }}>{verificationDocuments.length} records</span>
            </div>
            <div className="driverDocumentGrid">
              {verificationDocuments.map((doc) => (
                <div key={doc.type} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '9px 10px', border: '1px solid var(--driver-border)', borderRadius: 8 }}>
                  <span style={{ minWidth: 0, color: 'var(--driver-subtle)', fontSize: 10 }}>
                    {readable(doc.type)}
                    <span style={{ display: 'block', marginTop: 3, color: 'var(--driver-faint)' }}>{doc.uploaded ? 'Uploaded' : 'Not uploaded'}</span>
                  </span>
                  {doc.status === 'VERIFIED' ? <CheckCircle2 size={15} color="var(--driver-green)" /> : <OpsStatusPill status={doc.status} />}
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {action && (
        <div onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) setAction(null); }} style={{ position: 'fixed', inset: 0, zIndex: 1100, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(15, 23, 42, .48)' }}>
          <form onSubmit={submitAction} style={{ width: 'min(100%, 440px)', padding: 20, border: '1px solid var(--driver-border)', borderRadius: 12, background: 'var(--bg-surface)' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 17 }}>Confirm {action}</h2>
            <textarea required={action === 'suspend' || action === 'deactivate'} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="Reason / note..." style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid var(--driver-border)' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" onClick={() => setAction(null)} style={opsActionBtnStyle('secondary')}>Cancel</button>
              <button type="submit" disabled={submitting} style={opsActionBtnStyle(action === 'suspend' || action === 'deactivate' ? 'danger' : 'primary')}>{submitting ? 'Saving...' : 'Confirm'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Unified All-In-One Driver Page Component
// ─────────────────────────────────────────────────────────────────────────────
export function MergedDriverView({ initialDriverId }: { initialDriverId?: string }) {
  const router = useRouter();
  const activeDriverId = initialDriverId || DEFAULT_SHOWCASE_DRIVER_ID;
  const [inputId, setInputId] = useState(activeDriverId);

  useEffect(() => {
    setInputId(activeDriverId);
  }, [activeDriverId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div
        className="fleet-card"
        style={{
          position: 'sticky',
          top: '54px',
          zIndex: 45,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.65rem',
          borderColor: 'var(--brand-primary)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--brand-primary)', textDecoration: 'none' }}>
              <ArrowLeft size={14} />
              Hub
            </Link>
            <h1 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              All-In-One Driver Detail (All 3 Portals Stacked — Nothing Removed)
            </h1>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (inputId.trim()) router.push(`/drivers/${encodeURIComponent(inputId.trim())}`);
            }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}
          >
            <input
              type="text"
              value={inputId}
              onChange={(e) => setInputId(e.target.value)}
              placeholder="Driver UUID..."
              className="fleet-input"
              style={{ width: '280px', height: '30px', fontSize: '0.76rem' }}
            />
            <button type="submit" className="fleet-btn fleet-btn-sm fleet-btn-primary">
              <span>Load Driver</span>
              <ArrowRight size={12} />
            </button>
          </form>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>Jump to:</span>
          <a href="#driver-admin" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>1. Admin Driver 360</a>
          <a href="#driver-fleet" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>2. Fleet Driver (All 5 Tabs Expanded)</a>
          <a href="#driver-ops" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>3. Ops Driver Detail</a>
        </div>
      </div>

      <PortalSectionGate
        id="driver-admin"
        index={1}
        portal="admin"
        title="Admin Driver 360 (Header, KPIs, Unified Trips & Map, Performance Charts, Drawers)"
        source="apps/admin/src/app/drivers/page.tsx + components/drivers/*"
      >
        <AdminDriverSection driverId={activeDriverId} />
      </PortalSectionGate>

      <PortalSectionGate
        id="driver-fleet"
        index={2}
        portal="fleet"
        title="Fleet Driver Detail — All 5 Sections Expanded (Rejection Rate Chart, Trips & Earnings, Offer Log, Vehicle, Documents)"
        source="apps/fleet/src/app/drivers/[driverId]/page.tsx"
      >
        <FleetDriverAllSections driverId={activeDriverId} />
      </PortalSectionGate>

      <PortalSectionGate
        id="driver-ops"
        index={3}
        portal="ops"
        title="Ops Driver Detail (Profile, Route History, Trip History, Trust/Acceptance Metrics, Checklist)"
        source="apps/ops/src/app/drivers/[id]/page.tsx"
      >
        <OpsDriverSection driverId={activeDriverId} />
      </PortalSectionGate>
    </div>
  );
}
