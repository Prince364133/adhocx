'use client';

import React from 'react';
import { Phone, UserCheck } from 'lucide-react';
import type { OpsOnlineDriverDto } from '@adhocx/contracts';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { driverEligibilitySummary, driverFreshnessColor, formatDistanceKm, formatEtaSeconds, formatIstDateTime } from '../../lib/manualDispatch';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  driver: OpsOnlineDriverDto | null;
  loading: boolean;
  manualEnabled: boolean;
  onAssign: (driver: OpsOnlineDriverDto) => void;
}

function Row({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '12px' }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ color: 'var(--text-primary)', fontWeight: 600, textAlign: 'right' }}>{value ?? '—'}</span>
    </div>
  );
}

export const DriverDetailDrawer: React.FC<Props> = ({ isOpen, onClose, driver, loading, manualEnabled, onAssign }) => {
  if (!driver) return null;
  const eligibility = driverEligibilitySummary(driver);
  const warnings = driver.eligibility?.warnings ?? [];
  const reasons = driver.eligibility?.reasons ?? [];

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={driver.name}
      subtitle={`${driver.vehicleType || 'Vehicle'} ${driver.vehicleModel || ''} · ${driver.vehiclePlate || driver.registrationNumber || 'No plate'}`}
      width="420px"
      icon={<UserCheck size={18} />}
      badge={
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '11px',
            fontWeight: 700,
            color: 'var(--text-secondary)',
          }}
        >
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: driverFreshnessColor(driver.locationFreshness) }} />
          {driver.locationFreshness}
        </span>
      }
      footer={
        <div style={{ display: 'flex', gap: '10px', width: '100%' }}>
          {driver.phone && (
            <a href={`tel:${driver.phone}`} style={{ textDecoration: 'none' }}>
              <Button variant="outline" leftIcon={<Phone size={14} />} style={{ flex: 1 }}>
                Call
              </Button>
            </a>
          )}
          <Button
            style={{ flex: 1 }}
            disabled={!manualEnabled || !eligibility.ok}
            onClick={() => onAssign(driver)}
          >
            Assign driver
          </Button>
        </div>
      }
    >
      {loading ? (
        <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>Loading driver brief…</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              borderRadius: '12px',
              border: `1px solid ${eligibility.ok ? 'var(--color-success-border, #86EFAC)' : 'var(--color-danger-border, #FCA5A5)'}`,
              backgroundColor: eligibility.ok ? 'var(--color-success-bg, #DCFCE7)' : 'var(--color-danger-bg, #FEE2E2)',
              padding: '10px 12px',
              fontSize: '12px',
              color: eligibility.ok ? 'var(--color-success, #15803D)' : 'var(--color-danger, #B91C1C)',
              fontWeight: 600,
            }}
          >
            {eligibility.text}
          </div>

          {warnings.length > 0 && (
            <div style={{ fontSize: '12px', color: 'var(--color-warning, #B45309)' }}>
              {warnings.map((w) => (
                <div key={w}>· {w.replace(/_/g, ' ')}</div>
              ))}
            </div>
          )}
          {reasons.length > 0 && (
            <div style={{ fontSize: '12px', color: 'var(--color-danger, #B91C1C)' }}>
              {reasons.map((r) => (
                <div key={r}>· {r.replace(/_/g, ' ')}</div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <Row label="Phone" value={driver.phone ? <a href={`tel:${driver.phone}`} style={{ color: 'var(--brand-blue-500, #5728B2)', textDecoration: 'none' }}>{driver.phone}</a> : '—'} />
            <Row label="Distance to pickup" value={formatDistanceKm(driver.distanceToPickupKm)} />
            <Row label="ETA" value={formatEtaSeconds(driver.etaSeconds)} />
            <Row label="Availability" value={driver.availabilityStatus?.replace(/_/g, ' ')} />
            <Row label="Verification" value={driver.verificationStatus?.replace(/_/g, ' ')} />
            <Row label="Rating" value={driver.rating ?? '—'} />
            <Row label="Trust score" value={driver.trustScore ?? '—'} />
            <Row label="Acceptance" value={driver.acceptanceRate != null ? `${driver.acceptanceRate}%` : '—'} />
            <Row label="Total trips" value={driver.totalTrips ?? '—'} />
            <Row label="Seat capacity" value={driver.seatCapacity ?? '—'} />
            <Row label="Location updated" value={formatIstDateTime(driver.locationUpdatedAt)} />
            <Row label="Active trip" value={driver.activeTripId ? 'Yes' : 'No'} />
            <Row label="Cooldown until" value={formatIstDateTime(driver.cooldownUntil)} />
          </div>
        </div>
      )}
    </Drawer>
  );
};
