'use client';

import React, { useMemo, useState } from 'react';
import { Ban, ChevronDown, ChevronRight, Play, Route as RouteIcon, UserCheck } from 'lucide-react';
import type { OpsManualRequirementDetailDto } from '@adhocx/contracts';
import { OfferSource, OfferStatus } from '@adhocx/contracts';
import { opsApi } from '../../lib/api/opsClient';
import { StatusBadge } from '../common/StatusBadge';
import { Button } from '../common/Button';
import { useToast } from '../common/ToastProvider';
import { formatIstDateTime, formatIstTime, routePointKindLabel } from '../../lib/manualDispatch';

interface Props {
  requirement: OpsManualRequirementDetailDto | null;
  loading: boolean;
  manualEnabled?: boolean;
  onAssign?: () => void;
  onChanged: () => void;
}

interface DriverDispatchRow {
  driverId: string;
  driverName: string;
  driverPhone?: string;
  vehicleInfo: string;
  status: string;
  sourceLabel: string;
  updatedAt: string;
  pendingOfferId?: string;
  expiresAt?: string;
}

export const RequirementDetailPanel: React.FC<Props> = ({
  requirement,
  loading,
  manualEnabled = true,
  onAssign,
  onChanged,
}) => {
  const toast = useToast();
  const [cancellingOfferId, setCancellingOfferId] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const driverRows = useMemo<DriverDispatchRow[]>(() => {
    if (!requirement) return [];
    const byDriver = new Map<string, DriverDispatchRow & { rank: number; ts: number }>();

    const priorityOf = (status: string): number => {
      switch (status) {
        case 'IN_PROGRESS':
        case 'ARRIVED':
        case 'ASSIGNED':
          return 5;
        case 'COMPLETED':
          return 4;
        case 'SENT':
          return 3;
        case 'CANCELLED':
        case 'NO_SHOW':
          return 2;
        default:
          return 1;
      }
    };

    for (const a of requirement.assignments ?? []) {
      const effectiveStatus = a.tripStatus || a.status;
      const ts = new Date(a.createdAt).getTime() || 0;
      const rank = priorityOf(effectiveStatus);
      const prev = byDriver.get(a.driverId);
      if (!prev || ts > prev.ts || (ts === prev.ts && rank > prev.rank)) {
        byDriver.set(a.driverId, {
          driverId: a.driverId,
          driverName: a.driverName || 'Driver',
          driverPhone: a.driverPhone,
          vehicleInfo: a.vehiclePlate || 'Assigned vehicle',
          status: effectiveStatus,
          sourceLabel: 'Trip',
          updatedAt: a.createdAt,
          rank,
          ts,
        });
      }
    }

    for (const o of requirement.offers ?? []) {
      const ts = new Date(o.respondedAt || o.createdAt).getTime() || 0;
      const rank = priorityOf(o.status);
      const prev = byDriver.get(o.driverId);
      // An active/completed/cancelled trip row overrides its originating ACCEPTED offer;
      // a newer SENT offer for the same driver (after a previous cancel/reject) updates in place.
      const shouldReplace =
        !prev ||
        (prev.sourceLabel !== 'Trip' && (ts > prev.ts || (ts === prev.ts && rank >= prev.rank))) ||
        (prev.sourceLabel === 'Trip' && o.status === OfferStatus.SENT && new Date(o.createdAt).getTime() > prev.ts);
      if (shouldReplace) {
        byDriver.set(o.driverId, {
          driverId: o.driverId,
          driverName: o.driverName || 'Driver',
          driverPhone: o.driverPhone,
          vehicleInfo: [o.vehicleType, o.vehiclePlate].filter(Boolean).join(' · ') || 'Vehicle',
          status: o.status,
          sourceLabel: o.source === OfferSource.OPS_MANUAL ? 'Manual offer' : 'Auto offer',
          updatedAt: o.respondedAt || o.createdAt,
          pendingOfferId: o.status === OfferStatus.SENT && o.source === OfferSource.OPS_MANUAL ? o.id : undefined,
          expiresAt: o.expiresAt,
          rank,
          ts,
        });
      }
    }

    return Array.from(byDriver.values()).sort((a, b) => b.rank - a.rank || b.ts - a.ts);
  }, [requirement]);

  if (loading && !requirement) {
    return <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '12px' }}>Loading requirement…</div>;
  }
  if (!requirement) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '12px' }}>
        Select a requirement to inspect route and live dispatch status.
      </div>
    );
  }

  const pendingOffer = requirement.offers?.find((o) => o.status === OfferStatus.SENT && o.source === OfferSource.OPS_MANUAL);
  const offers = requirement.offers ?? [];
  const routePoints = requirement.routePoints ?? [];
  const canAssign =
    Boolean(onAssign) &&
    requirement.remainingQuantity > 0 &&
    !['COMPLETED', 'CANCELLED', 'FULFILLED'].includes(requirement.status);

  const cancelOffer = async (offerId: string) => {
    setCancellingOfferId(offerId);
    try {
      await opsApi.cancelManualDispatchOffer(offerId, { reason: 'Cancelled from ops manual dispatch UI' });
      toast.success('Manual offer cancelled', 'Driver will no longer see the pending offer');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to cancel offer', 'Cancel failed');
    } finally {
      setCancellingOfferId(null);
    }
  };

  const resumeAutomation = async () => {
    setResuming(true);
    try {
      await opsApi.resumeManualDispatchAutomation(requirement.id);
      toast.success('Automatic dispatch resumed', 'Requirement returned to the auto-dispatch queue');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to resume automatic dispatch', 'Resume failed');
    } finally {
      setResuming(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12px' }}>
      <div
        style={{
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '12px',
          backgroundColor: 'var(--bg-surface-muted)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
            {requirement.vendorName || requirement.vendorOrganizationName || 'Vendor requirement'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <StatusBadge status={requirement.status} size="sm" />
            {canAssign && (
              <Button
                size="sm"
                disabled={!manualEnabled || Boolean(pendingOffer)}
                leftIcon={<UserCheck size={13} />}
                onClick={onAssign}
              >
                {pendingOffer ? 'Offer pending' : 'Assign driver manually'}
              </Button>
            )}
          </div>
        </div>
        <div style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          <div>{requirement.pickupLocation?.address || 'Pickup unavailable'}</div>
          <div style={{ color: 'var(--text-muted)' }}>→ {requirement.dropLocation?.address || 'Drop unavailable'}</div>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '8px', color: 'var(--text-muted)' }}>
          <span>{requirement.vehicleType}</span>
          <span>{requirement.assignedQuantity}/{requirement.quantity} assigned</span>
          {requirement.routeDistanceKm != null && (
            <span>{requirement.routeDistanceKm} km{requirement.routeDurationMinutes ? ` (~${requirement.routeDurationMinutes}m)` : ''}</span>
          )}
          <span>{requirement.dispatchPolicy?.replace(/_/g, ' ')}</span>
          <span>Report {formatIstTime(requirement.reportingTime)}</span>
        </div>
        {requirement.manualQueueReason && (
          <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ color: 'var(--color-warning, #B45309)', fontWeight: 600 }}>
              Manual queue: {requirement.manualQueueReason.replace(/_/g, ' ')} · {formatIstDateTime(requirement.manualQueueAt)}
            </div>
            {!pendingOffer && (
              <Button
                size="sm"
                variant="outline"
                isLoading={resuming}
                leftIcon={<Play size={12} />}
                onClick={resumeAutomation}
              >
                Resume automation
              </Button>
            )}
          </div>
        )}
      </div>

      <div
        style={{
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '12px',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Driver Dispatch Status</div>
          {offers.length > driverRows.length && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              style={{
                border: 0,
                background: 'transparent',
                color: 'var(--text-muted)',
                fontSize: '11px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              {showHistory ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              History ({offers.length})
            </button>
          )}
        </div>
        {driverRows.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>No drivers contacted yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {driverRows.map((row) => (
              <div
                key={row.driverId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '8px 10px',
                  borderRadius: '9px',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                    {row.driverName}
                    {row.driverPhone ? (
                      <a
                        href={`tel:${row.driverPhone}`}
                        style={{ marginLeft: '8px', fontSize: '11px', fontWeight: 600, color: 'var(--brand-blue-500, #5728B2)', textDecoration: 'none' }}
                      >
                        {row.driverPhone}
                      </a>
                    ) : null}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                    {row.sourceLabel} · {row.vehicleInfo} · {formatIstDateTime(row.updatedAt)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  <StatusBadge status={row.status} size="sm" />
                  {row.pendingOfferId && (
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={cancellingOfferId === row.pendingOfferId}
                      leftIcon={<Ban size={12} />}
                      onClick={() => cancelOffer(row.pendingOfferId!)}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {pendingOffer && (
          <div style={{ marginTop: '8px', fontSize: '11px', color: 'var(--color-warning, #B45309)' }}>
            Pending manual offer to {pendingOffer.driverName || 'driver'} until {formatIstDateTime(pendingOffer.expiresAt)}.
          </div>
        )}
        {showHistory && offers.length > 0 && (
          <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {offers.map((o) => (
              <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)' }}>
                <span>{o.driverName || 'Driver'} · {o.source === OfferSource.OPS_MANUAL ? 'Manual' : 'Auto'}</span>
                <span>{o.status} · {formatIstDateTime(o.respondedAt || o.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div
        style={{
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '12px',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
          <RouteIcon size={14} /> Route points
        </div>
        {routePoints.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>No route points available.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {routePoints.map((point) => (
              <div key={`${point.sequence}-${point.kind}`} style={{ display: 'flex', gap: '8px' }}>
                <span
                  style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '50%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '10px',
                    fontWeight: 700,
                    color: '#fff',
                    backgroundColor: point.kind === 'PICKUP' ? '#16A34A' : point.kind === 'DROPOFF' ? '#1E293B' : '#D97706',
                    flexShrink: 0,
                  }}
                >
                  {point.sequence}
                </span>
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{routePointKindLabel(point.kind)}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>{point.address || '—'}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
