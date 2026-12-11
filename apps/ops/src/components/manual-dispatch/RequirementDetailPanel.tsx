'use client';

import React, { useState } from 'react';
import { Ban, Play, Route as RouteIcon } from 'lucide-react';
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
  onChanged: () => void;
}

export const RequirementDetailPanel: React.FC<Props> = ({ requirement, loading, onChanged }) => {
  const toast = useToast();
  const [cancellingOfferId, setCancellingOfferId] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);

  if (loading && !requirement) {
    return <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '12px' }}>Loading requirement…</div>;
  }
  if (!requirement) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '12px' }}>
        Select a requirement to inspect route, offers and assignments.
      </div>
    );
  }

  const pendingOffer = requirement.offers?.find((o) => o.status === OfferStatus.SENT && o.source === OfferSource.OPS_MANUAL);
  const offers = requirement.offers ?? [];
  const assignments = requirement.assignments ?? [];
  const routePoints = requirement.routePoints ?? [];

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
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', marginBottom: '8px' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
            {requirement.vendorName || requirement.vendorOrganizationName || 'Vendor requirement'}
          </div>
          <StatusBadge status={requirement.status} size="sm" />
        </div>
        <div style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          <div>{requirement.pickupLocation?.address || 'Pickup unavailable'}</div>
          <div style={{ color: 'var(--text-muted)' }}>→ {requirement.dropLocation?.address || 'Drop unavailable'}</div>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '8px', color: 'var(--text-muted)' }}>
          <span>{requirement.vehicleType}</span>
          <span>{requirement.assignedQuantity}/{requirement.quantity} assigned</span>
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
                    backgroundColor: point.kind === 'PICKUP' ? '#5728B2' : point.kind === 'DROPOFF' ? '#DC2626' : '#D97706',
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

      <div
        style={{
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '12px',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>Offers</div>
        {offers.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>No offers yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {offers.slice(0, 8).map((offer) => (
              <div
                key={offer.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '8px',
                  borderRadius: '9px',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{offer.driverName || 'Driver'}</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                    {offer.source === OfferSource.OPS_MANUAL ? 'Manual' : 'Auto'} · {offer.vehiclePlate || offer.vehicleType || ''} · {formatIstDateTime(offer.createdAt)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <StatusBadge status={offer.status} size="sm" />
                  {offer.status === OfferStatus.SENT && offer.source === OfferSource.OPS_MANUAL && (
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={cancellingOfferId === offer.id}
                      leftIcon={<Ban size={12} />}
                      onClick={() => cancelOffer(offer.id)}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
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
        <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>Assignments</div>
        {assignments.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>No assignments yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {assignments.slice(0, 8).map((assignment) => (
              <div key={assignment.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{assignment.driverName || 'Driver'}</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{assignment.vehiclePlate || ''}</div>
                </div>
                <StatusBadge status={assignment.status} size="sm" />
              </div>
            ))}
          </div>
        )}
        {pendingOffer && (
          <div style={{ marginTop: '10px', fontSize: '11px', color: 'var(--color-warning, #B45309)' }}>
            Pending manual offer to {pendingOffer.driverName || 'driver'} until {formatIstDateTime(pendingOffer.expiresAt)}.
          </div>
        )}
      </div>
    </div>
  );
};
