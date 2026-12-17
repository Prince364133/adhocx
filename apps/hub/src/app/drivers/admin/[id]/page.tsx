'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Car,
  Clock,
  Edit3,
  FileText,
  Mail,
  Phone,
  ShieldCheck,
  Star,
  Trash2,
  User,
  UserCheck,
} from 'lucide-react';
import {
  adminApi,
  complianceBlockersFromError,
  OVERRIDE_REASON_MIN_LENGTH,
  resolveDocumentUrl,
} from '../../../../portals/admin/lib/api/client';
import type { DriverDetail, VehicleCategory } from '../../../../portals/admin/lib/api/types';
import {
  Button,
  ConfirmDialog,
  Drawer,
  FeedbackBanner,
  StatusBadge,
} from '../../../../portals/admin/components/common';
import {
  DriverKpiSection,
  type TimeframePreset,
} from '../../../../portals/admin/components/drivers/DriverKpiSection';
import { DriverRouteTracking } from '../../../../portals/admin/components/drivers/DriverRouteTracking';
import {
  DriverTrustFeedbackDrawer,
  DriverVehicleDrawer,
} from '../../../../portals/admin/components/drivers/DriverProfileDrawers';
import { DriverComplianceDocumentsDrawer } from '../../../../portals/admin/components/drivers/DriverComplianceDocumentsDrawer';

const isCoolingDown = (drv: { cooldownUntil?: string | null }) =>
  !!drv.cooldownUntil && new Date(drv.cooldownUntil).getTime() > Date.now();

const formatTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

const DriverAvatar: React.FC<{
  photoUrl?: string | null;
  name?: string | null;
  phone?: string | null;
  size?: number;
}> = ({ photoUrl, name, phone, size = 36 }) => {
  const [imgError, setImgError] = useState(false);
  const rawName = (name || '').trim();
  const isPhoneAsName =
    !rawName ||
    rawName === (phone || '').trim() ||
    /^\+?\d[\d\s-]{6,}$/.test(rawName);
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
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderColor: 'rgba(var(--brand-primary-rgb), 0.25)',
        }}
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
  const profilePhoto =
    detail.profilePhotoUrl || detail.kycDocuments?.profilePhotoUrl;
  const kycDocsArray = Array.isArray(detail.kycDocuments?.documents)
    ? detail.kycDocuments.documents
    : Array.isArray(detail.kycDocuments)
      ? detail.kycDocuments
      : [];

  if (kycDocsArray.length > 0) {
    docs = kycDocsArray.map((doc: any, idx: number) => ({
      id: doc.id || `${detail.id}_doc_${idx}`,
      documentType: doc.type || doc.documentType || 'DOCUMENT',
      title:
        doc.title ||
        (doc.type || doc.documentType)?.replace(/_/g, ' ') ||
        `Document ${idx + 1}`,
      fileUrl: resolveDocumentUrl(doc.url || doc.fileUrl),
      verified: detail.verificationStatus === 'VERIFIED',
      createdAt: doc.uploadedAt || detail.updatedAt || detail.createdAt,
    }));
  } else if (Array.isArray(detail.documents) && detail.documents.length > 0) {
    docs = detail.documents.map((doc: any) => ({
      ...doc,
      fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url),
    }));
  } else {
    docs = [
      ...(profilePhoto
        ? [
            {
              id: `${detail.id}_profile_photo`,
              documentType: 'PROFILE_PHOTO',
              title: 'Profile Photo / Selfie',
              fileUrl: resolveDocumentUrl(profilePhoto),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.dlFrontUrl
        ? [
            {
              id: `${detail.id}_dl_front`,
              documentType: 'DRIVING_LICENSE_FRONT',
              title: 'Driving License (Front)',
              fileUrl: resolveDocumentUrl(detail.dlFrontUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.dlBackUrl
        ? [
            {
              id: `${detail.id}_dl_back`,
              documentType: 'DRIVING_LICENSE_BACK',
              title: 'Driving License (Back)',
              fileUrl: resolveDocumentUrl(detail.dlBackUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.rcFrontUrl
        ? [
            {
              id: `${detail.id}_rc_front`,
              documentType: 'RC_FRONT',
              title: 'Vehicle RC (Front)',
              fileUrl: resolveDocumentUrl(detail.rcFrontUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : detail.rcDocUrl
          ? [
              {
                id: `${detail.id}_rc`,
                documentType: 'RC_BOOK',
                title: 'Vehicle RC Book',
                fileUrl: resolveDocumentUrl(detail.rcDocUrl),
                verified: detail.verificationStatus === 'VERIFIED',
                createdAt: detail.createdAt,
              },
            ]
          : []),
      ...(detail.rcBackUrl
        ? [
            {
              id: `${detail.id}_rc_back`,
              documentType: 'RC_BACK',
              title: 'Commercial Vehicle Permit',
              fileUrl: resolveDocumentUrl(detail.rcBackUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.insuranceDocUrl
        ? [
            {
              id: `${detail.id}_ins`,
              documentType: 'INSURANCE',
              title: 'Vehicle Insurance',
              fileUrl: resolveDocumentUrl(detail.insuranceDocUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.vehiclePhotoUrl
        ? [
            {
              id: `${detail.id}_veh`,
              documentType: 'VEHICLE_PHOTO',
              title: 'Vehicle Photo',
              fileUrl: resolveDocumentUrl(detail.vehiclePhotoUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.aadharFrontUrl
        ? [
            {
              id: `${detail.id}_aadhar_front`,
              documentType: 'AADHAR_FRONT',
              title: 'Aadhar Card (Front)',
              fileUrl: resolveDocumentUrl(detail.aadharFrontUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.aadharBackUrl
        ? [
            {
              id: `${detail.id}_aadhar_back`,
              documentType: 'AADHAR_BACK',
              title: 'Aadhar Card (Back)',
              fileUrl: resolveDocumentUrl(detail.aadharBackUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
      ...(detail.panDocUrl
        ? [
            {
              id: `${detail.id}_pan`,
              documentType: 'PAN_CARD',
              title: 'PAN Card',
              fileUrl: resolveDocumentUrl(detail.panDocUrl),
              verified: detail.verificationStatus === 'VERIFIED',
              createdAt: detail.createdAt,
            },
          ]
        : []),
    ];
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

  return {
    ...detail,
    documents: docs,
  };
}

export default function HubAdminDriverDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const driverId = typeof params?.id === 'string' ? params.id : '';

  const [selectedDriver, setSelectedDriver] = useState<DriverDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [actionType, setActionType] = useState<
    'VERIFY' | 'REJECT' | 'SUSPEND' | 'REACTIVATE' | null
  >(null);
  const [alert, setAlert] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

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
      } catch (err: any) {
        setAlert({
          type: 'error',
          message: err?.message || 'Failed to load detailed driver information.',
        });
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
    adminApi
      .listFleets({ limit: 100 })
      .then((res) => setFleetsList(res.items || []))
      .catch(() => null);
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
      setAlert({
        type: 'error',
        message: 'Select an active vehicle category from Pricing before saving.',
      });
      return;
    }
    setActionLoading(true);
    try {
      await adminApi.updateDriver(selectedDriver.id, {
        fullName: editFormData.fullName,
        phone: editFormData.phone,
        vehiclePlate: editFormData.vehiclePlate,
        vehicleModel: editFormData.vehicleModel,
        vehicleType: editFormData.vehicleType,
      });
      setIsEditModalOpen(false);
      setAlert({
        type: 'success',
        message: `Driver ${editFormData.fullName} updated successfully.`,
      });
      await loadDriverDetail();
    } catch (err: unknown) {
      setAlert({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update driver details.',
      });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleExecuteAction() {
    if (!selectedDriver || !actionType) return;
    if ((actionType === 'REJECT' || actionType === 'SUSPEND') && !reason.trim()) {
      setAlert({
        type: 'error',
        message: `Please provide a reason for ${actionType.toLowerCase()}.`,
      });
      return;
    }
    setActionLoading(true);
    try {
      if (actionType === 'VERIFY') {
        const trimmed = reason.trim();
        await adminApi.verifyDriver(
          selectedDriver.id,
          trimmed || undefined,
          trimmed || 'Approved by admin override',
        );
      } else if (actionType === 'REJECT') {
        await adminApi.rejectDriver(selectedDriver.id, reason);
      } else if (actionType === 'SUSPEND') {
        await adminApi.suspendDriver(selectedDriver.id, reason);
      } else if (actionType === 'REACTIVATE') {
        await adminApi.reactivateDriver(selectedDriver.id);
      }
      setAlert({
        type: 'success',
        message: `Driver ${selectedDriver.fullName} status updated to ${actionType}.`,
      });
      setActionType(null);
      setReason('');
      await loadDriverDetail();
    } catch (err: unknown) {
      const blockers = complianceBlockersFromError(err);
      setAlert({
        type: 'error',
        message: blockers
          ? `Cannot approve: ${blockers.map((b) => `${b.code.replace(/_/g, ' ')}${b.message ? ` (${b.message})` : ''}`).join('; ')}. ` +
            `Enter an override reason of at least ${OVERRIDE_REASON_MIN_LENGTH} characters to approve anyway.`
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
      setAlert({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete driver from database.',
      });
      setDeleteLoading(false);
    }
  }

  async function handleClearCooldown() {
    if (!selectedDriver) return;
    setActionLoading(true);
    try {
      await adminApi.clearDriverCooldown(selectedDriver.id);
      setAlert({
        type: 'success',
        message: `Cooldown lifted for ${selectedDriver.fullName}. Offers resumed.`,
      });
      await loadDriverDetail();
    } catch (err: unknown) {
      setAlert({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to clear cooldown.',
      });
    } finally {
      setActionLoading(false);
    }
  }

  const banner = (
    <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
        Migrated View: Admin Portal — Driver 360 Detail (extracted from /drivers)
      </span>
      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
        Source: apps/admin/src/app/drivers/page.tsx + components/drivers/*
      </span>
    </div>
  );

  if (loading) {
    return (
      <div>
        {banner}
        <div className="card p-6 text-sm text-muted">Loading Admin driver dossier...</div>
      </div>
    );
  }

  if (!selectedDriver) {
    return (
      <div>
        {banner}
        {alert && <FeedbackBanner type={alert.type} message={alert.message} onDismiss={() => setAlert(null)} />}
        <div className="card p-6 text-sm text-muted">
          Driver not found.{' '}
          <Link href="/" style={{ color: 'var(--brand-primary)', fontWeight: 600 }}>
            Back to Hub Launcher
          </Link>
        </div>
      </div>
    );
  }

  const ratingVal = selectedDriver.averageRating ?? 5.0;
  const trustScoreVal = selectedDriver.trustScore ?? 100.0;
  const isOnline =
    selectedDriver.availabilityStatus === 'ONLINE' ||
    selectedDriver.availabilityStatus === 'AVAILABLE';

  return (
    <div className="admin-page">
      {banner}

      <div className="module-bar mb-0 justify-between mt-snug" style={{ padding: '0.68rem 1rem' }}>
        <div className="flex items-center gap-3 flex-wrap">
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.82rem',
              fontWeight: 600,
              color: 'var(--brand-primary)',
              textDecoration: 'none',
            }}
          >
            <ArrowLeft size={15} />
            Back to Hub Launcher
          </Link>
          <div className="flex items-center text-base text-muted gap-compact">
            <span>Drivers</span>
            <span>/</span>
            <span className="font-bold text-primary">{selectedDriver.fullName}</span>
            {(selectedDriver as any).fleet && (
              <span className="ml-2 px-2 py-0.5 rounded bg-card-elevated border border-subtle text-xs font-semibold text-brand">
                Fleet: {(selectedDriver as any).fleet.name} ({(selectedDriver as any).fleet.code})
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => setIsDocsDrawerOpen(true)} leftIcon={<FileText size={14} />}>
            View Documents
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
                  setAlert({ type: 'success', message: 'Driver removed from fleet and converted to Independent.' });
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
                {fleetsList
                  .filter((f) => f.status === 'ACTIVE')
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.code})
                    </option>
                  ))}
              </select>
              <Button
                variant="outline"
                size="sm"
                disabled={!selectedFleetToAssign || fleetAssigning}
                onClick={() => setShowFleetAssignConfirm(true)}
              >
                Convert to Fleet
              </Button>
            </div>
          )}

          {selectedDriver.verificationStatus === 'UNDER_REVIEW' && (
            <>
              <Button variant="danger" size="sm" onClick={() => setActionType('REJECT')}>
                Reject KYC
              </Button>
              <Button variant="success" size="sm" onClick={() => setActionType('VERIFY')}>
                Approve KYC
              </Button>
            </>
          )}
          {selectedDriver.verificationStatus === 'VERIFIED' && (
            <Button variant="danger" size="sm" onClick={() => setActionType('SUSPEND')}>
              Suspend Driver
            </Button>
          )}
          {selectedDriver.verificationStatus === 'SUSPENDED' && (
            <>
              <Button variant="success" size="sm" onClick={() => setActionType('REACTIVATE')}>
                Reactivate Driver
              </Button>
              <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)} leftIcon={<Trash2 size={14} />}>
                Delete Permanently
              </Button>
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

      <div className="driver-profile-header">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem', flex: '1 1 480px', minWidth: 0 }}>
          <DriverAvatar
            photoUrl={(selectedDriver as any).profilePhotoUrl}
            name={selectedDriver.fullName}
            phone={selectedDriver.phone}
            size={56}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h1 className="font-bold text-primary m-0" style={{ fontSize: '1.25rem', lineHeight: 1.25 }}>
                {selectedDriver.fullName}
              </h1>
              <StatusBadge status={selectedDriver.verificationStatus} size="sm" />
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  padding: '0.18rem 0.6rem',
                  borderRadius: '9999px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  background: isOnline ? 'var(--color-success-bg)' : 'var(--bg-surface-elevated)',
                  border: `1px solid ${isOnline ? 'var(--color-success-border)' : 'var(--border)'}`,
                  color: isOnline ? 'var(--color-success)' : 'var(--text-muted)',
                }}
              >
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.18rem 0.6rem',
                  borderRadius: '9999px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  background: 'var(--support-blue-soft, #eff6ff)',
                  border: '1px solid var(--support-accent-border, #dbeafe)',
                  color: '#1d4ed8',
                }}
              >
                {(selectedDriver as any).fleet ? (
                  <>
                    <Building2 size={12} />
                    <span>
                      Fleet: {(selectedDriver as any).fleet.name} ({(selectedDriver as any).fleet.code})
                    </span>
                  </>
                ) : (
                  <>
                    <User size={12} />
                    <span>Independent</span>
                  </>
                )}
              </span>
            </div>

            <div
              className="text-secondary"
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                columnGap: '1.25rem',
                rowGap: '0.375rem',
                marginTop: '0.6rem',
                fontSize: '0.8125rem',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <Phone size={13} color="#2563eb" />
                <span className="tabular-nums font-medium">{selectedDriver.phone || 'No phone recorded'}</span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <Mail size={13} color="#2563eb" />
                <span>{selectedDriver.email || 'No email registered'}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsVehicleDrawerOpen(true)}
                className="hover:underline text-left bg-transparent border-0 p-0 cursor-pointer"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem' }}
              >
                <Car size={13} color="#2563eb" />
                <span className="font-semibold text-primary">
                  {selectedDriver.vehiclePlate || 'No Plate'}{' '}
                  <span className="text-muted font-normal">
                    ({selectedDriver.vehicleModel ? `${selectedDriver.vehicleModel} • ` : ''}
                    {selectedDriver.vehicleType || 'Standard'})
                  </span>
                </span>
              </button>
            </div>

            <div
              className="text-muted"
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                columnGap: '1.25rem',
                rowGap: '0.375rem',
                marginTop: '0.7rem',
                paddingTop: '0.65rem',
                borderTop: '1px solid var(--border)',
                fontSize: '0.75rem',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <Calendar size={12} color="#2563eb" />
                <span>
                  Joined Date:{' '}
                  <strong className="text-secondary">
                    {selectedDriver.joinedAt || selectedDriver.createdAt
                      ? new Date(selectedDriver.joinedAt || selectedDriver.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '—'}
                  </strong>
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <UserCheck size={12} color="var(--color-success)" />
                <span>
                  Approved By:{' '}
                  <strong className="text-secondary">{selectedDriver.latestApproval?.reviewedByName || '—'}</strong>
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                <Clock size={12} color="#2563eb" />
                <span>
                  Approved Date:{' '}
                  <strong className="text-secondary">
                    {selectedDriver.latestApproval?.reviewedAt
                      ? new Date(selectedDriver.latestApproval.reviewedAt).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—'}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="driver-profile-metrics">
          <button
            type="button"
            onClick={() => setIsTrustDrawerOpen(true)}
            className="text-left bg-transparent border-0 rounded-lg hover:bg-surface-elevated cursor-pointer transition-colors"
            style={{ padding: '0.35rem 0.5rem' }}
          >
            <div className="text-muted uppercase font-bold" style={{ fontSize: '0.6875rem', letterSpacing: '0.06em' }}>
              Trust Score
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
                marginTop: '0.25rem',
                fontSize: '1.25rem',
                fontWeight: 800,
                color: trustScoreVal >= 90 ? 'var(--color-success)' : trustScoreVal >= 75 ? 'var(--color-warning)' : 'var(--color-danger)',
              }}
            >
              <ShieldCheck size={18} />
              <span className="tabular-nums">{trustScoreVal.toFixed(1)}%</span>
            </div>
            <div className="text-muted" style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>
              {(selectedDriver.acceptanceRate ?? 100).toFixed(0)}% acceptance
            </div>
          </button>

          <button
            type="button"
            onClick={() => setIsTrustDrawerOpen(true)}
            className="text-left bg-transparent border-0 rounded-lg hover:bg-surface-elevated cursor-pointer transition-colors"
            style={{ padding: '0.35rem 0.5rem' }}
          >
            <div className="text-muted uppercase font-bold" style={{ fontSize: '0.6875rem', letterSpacing: '0.06em' }}>
              Driver Rating
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', marginTop: '0.25rem' }}>
              {[1, 2, 3, 4, 5].map((starIdx) => (
                <Star
                  key={starIdx}
                  size={15}
                  fill={starIdx <= Math.round(ratingVal) ? '#F59E0B' : 'transparent'}
                  color={starIdx <= Math.round(ratingVal) ? '#F59E0B' : 'var(--border-light)'}
                />
              ))}
              <span className="font-extrabold text-primary tabular-nums" style={{ fontSize: '1.125rem', marginLeft: '0.35rem' }}>
                {ratingVal.toFixed(1)}
              </span>
            </div>
            <div className="text-muted" style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>
              {selectedDriver.ratingCount ?? 0} passenger reviews
            </div>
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
      <DriverComplianceDocumentsDrawer
        isOpen={isDocsDrawerOpen}
        onClose={() => setIsDocsDrawerOpen(false)}
        driver={selectedDriver}
        onDocumentUpdated={() => loadDriverDetail()}
      />

      <ConfirmDialog
        isOpen={Boolean(actionType)}
        onClose={() => {
          if (!actionLoading) {
            setActionType(null);
            setReason('');
          }
        }}
        onConfirm={() => handleExecuteAction()}
        variant={actionType === 'VERIFY' || actionType === 'REACTIVATE' ? 'confirm' : 'danger'}
        title={
          actionType === 'VERIFY'
            ? 'Approve Driver KYC'
            : actionType === 'REJECT'
              ? 'Reject Driver KYC'
              : actionType === 'SUSPEND'
                ? 'Suspend Driver Account'
                : 'Reactivate Driver Account'
        }
        subtitle={`${selectedDriver.fullName}${selectedDriver.vehiclePlate ? ` · ${selectedDriver.vehiclePlate}` : ''}`}
        description={
          actionType === 'REJECT'
            ? 'Declining KYC will block this driver from accepting dispatches.'
            : actionType === 'SUSPEND'
              ? 'Suspending this driver immediately halts active dispatches.'
              : actionType === 'VERIFY'
                ? 'Mark this driver KYC package as verified.'
                : 'Restore this suspended driver account back to verified active status.'
        }
        requireReason={actionType === 'REJECT' || actionType === 'SUSPEND'}
        reasonValue={reason}
        onReasonChange={setReason}
        confirmLabel={actionType ? `Execute ${actionType}` : 'Confirm'}
        isLoading={actionLoading}
      />

      <ConfirmDialog
        isOpen={deleteOpen}
        onClose={() => !deleteLoading && setDeleteOpen(false)}
        onConfirm={handleExecuteDelete}
        variant="danger"
        title="Permanently Delete Driver?"
        subtitle="Irreversible database removal"
        description={`Are you sure you want to permanently delete ${selectedDriver.fullName}?`}
        confirmLabel="Permanently Delete"
        isLoading={deleteLoading}
      />

      <ConfirmDialog
        isOpen={showFleetAssignConfirm}
        onClose={() => !fleetAssigning && setShowFleetAssignConfirm(false)}
        title="Convert Driver to Fleet Role?"
        description="Assigning this driver to a Fleet routes all future trip payouts to the Fleet Owner."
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
        onClose={() => {
          if (!actionLoading) setIsEditModalOpen(false);
        }}
        width="min(92vw, 480px)"
        title="Edit Driver Profile"
        subtitle={`Update administrative details for ${selectedDriver.fullName}`}
        icon={<Edit3 size={17} />}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setIsEditModalOpen(false)} disabled={actionLoading}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveEditDriver} isLoading={actionLoading}>
              Save Changes
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <label className="form-label">Full Legal Name</label>
            <input
              type="text"
              className="form-input"
              value={editFormData.fullName}
              onChange={(e) => setEditFormData({ ...editFormData, fullName: e.target.value })}
            />
          </div>
          <div>
            <label className="form-label">Phone Number (Mobile)</label>
            <input
              type="text"
              className="form-input"
              value={editFormData.phone}
              onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
            />
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div>
              <label className="form-label">Vehicle Plate Number</label>
              <input
                type="text"
                className="form-input uppercase"
                value={editFormData.vehiclePlate}
                onChange={(e) => setEditFormData({ ...editFormData, vehiclePlate: e.target.value })}
              />
            </div>
            <div>
              <label className="form-label">Vehicle Model</label>
              <input
                type="text"
                className="form-input"
                value={editFormData.vehicleModel}
                onChange={(e) => setEditFormData({ ...editFormData, vehicleModel: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="form-label">Vehicle Category / Type</label>
            <select
              className="form-select"
              value={editFormData.vehicleType}
              disabled={vehicleCategoriesLoading || vehicleCategories.length === 0}
              onChange={(e) => setEditFormData({ ...editFormData, vehicleType: e.target.value })}
            >
              <option value="">Select an active category</option>
              {vehicleCategories.map((category) => (
                <option key={category.vehicleType} value={category.vehicleType}>
                  {category.categoryLabel}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
