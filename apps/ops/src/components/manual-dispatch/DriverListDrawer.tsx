'use client';

import React from 'react';
import { Phone, UserCheck } from 'lucide-react';
import type { OpsOnlineDriverDto } from '@adhocx/contracts';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { driverEligibilitySummary, driverFreshnessColor, formatDistanceKm, formatEtaSeconds } from '../../lib/manualDispatch';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  drivers: OpsOnlineDriverDto[];
  loading: boolean;
  selectedDriverId: string | null;
  onSelectDriver: (driver: OpsOnlineDriverDto) => void;
  onAssignDriver: (driver: OpsOnlineDriverDto) => void;
  manualEnabled: boolean;
}

export const DriverListDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  drivers,
  loading,
  selectedDriverId,
  onSelectDriver,
  onAssignDriver,
  manualEnabled,
}) => {
  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Online drivers"
      subtitle={`${drivers.length} drivers near selected requirement`}
      width="440px"
      icon={<UserCheck size={18} />}
    >
      {loading ? (
        <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>Loading drivers…</div>
      ) : drivers.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>No online drivers found.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {drivers.map((driver) => {
            const eligibility = driverEligibilitySummary(driver);
            const selected = selectedDriverId === driver.driverId;
            return (
              <div
                key={driver.driverId}
                onClick={() => onSelectDriver(driver)}
                style={{
                  border: `1px solid ${selected ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
                  borderRadius: '12px',
                  padding: '12px',
                  backgroundColor: selected ? 'var(--brand-primary-subtle, rgba(87,40,178,0.10))' : 'var(--bg-surface)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          width: '9px',
                          height: '9px',
                          borderRadius: '50%',
                          backgroundColor: driverFreshnessColor(driver.locationFreshness),
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{driver.name}</span>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                      {driver.vehicleType || 'Vehicle'} {driver.vehicleModel || ''} · {driver.vehiclePlate || driver.registrationNumber || '—'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                      {formatDistanceKm(driver.distanceToPickupKm)} · ETA {formatEtaSeconds(driver.etaSeconds)} · Rating {driver.rating ?? '—'}
                    </div>
                    <div
                      style={{
                        marginTop: '6px',
                        fontSize: '10px',
                        fontWeight: 700,
                        color: eligibility.ok ? 'var(--color-success, #15803D)' : 'var(--color-danger, #B91C1C)',
                      }}
                    >
                      {eligibility.text}
                    </div>
                  </div>
                  {driver.phone && (
                    <a
                      href={`tel:${driver.phone}`}
                      onClick={(e) => e.stopPropagation()}
                      style={{ color: 'var(--text-muted)', display: 'inline-flex', padding: '4px' }}
                      aria-label="Call driver"
                    >
                      <Phone size={15} />
                    </a>
                  )}
                </div>
                <div style={{ marginTop: '10px', display: 'flex', gap: '8px' }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectDriver(driver);
                    }}
                  >
                    View
                  </Button>
                  <Button
                    size="sm"
                    disabled={!manualEnabled || !eligibility.ok}
                    leftIcon={<UserCheck size={13} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAssignDriver(driver);
                    }}
                  >
                    Assign
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Drawer>
  );
};
