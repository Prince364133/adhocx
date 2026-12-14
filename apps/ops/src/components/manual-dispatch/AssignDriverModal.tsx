'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Search, Send, UserCheck } from 'lucide-react';
import type { CreateOpsManualOfferDto, OpsDispatchConfigDto, OpsManualRequirementDetailDto, OpsOnlineDriverDto } from '@adhocx/contracts';
import { opsApi } from '../../lib/api/opsClient';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useToast } from '../common/ToastProvider';
import {
  driverEligibilitySummary,
  driverFreshnessColor,
  formatDistanceKm,
  formatEtaSeconds,
} from '../../lib/manualDispatch';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  requirement: OpsManualRequirementDetailDto | null;
  driver: OpsOnlineDriverDto | null;
  nearbyDrivers?: OpsOnlineDriverDto[];
  config: OpsDispatchConfigDto | null;
  onCreated: () => void;
}

export const AssignDriverModal: React.FC<Props> = ({
  isOpen,
  onClose,
  requirement,
  driver,
  nearbyDrivers = [],
  config,
  onCreated,
}) => {
  const toast = useToast();
  const [selectedDriver, setSelectedDriver] = useState<OpsOnlineDriverDto | null>(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<OpsOnlineDriverDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [reason, setReason] = useState('');
  const [overrideMismatch, setOverrideMismatch] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Stable per submit attempt while open; reset on modal open / creation so reassigning the same driver creates a fresh offer.
  const idemRef = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    idemRef.current = null;
    setReason('');
    setOverrideMismatch(false);
    setSearch('');
    setResults([]);
    setSelectedDriver(driver ?? null);
    if (driver && requirement && !driver.eligibility) {
      void opsApi
        .getManualDispatchDriverBrief(driver.driverId, requirement.id)
        .then(setSelectedDriver)
        .catch(() => undefined);
    }
  }, [isOpen, driver, requirement]);

  useEffect(() => {
    if (!isOpen || !requirement) return;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const term = search.trim();
    if (term.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    searchTimer.current = setTimeout(() => {
      void opsApi
        .searchManualDispatchDrivers({
          search: term,
          nearRequirementId: requirement.id,
          includeOffline: 'true',
          limit: 50,
        })
        .then((res) => setResults(res.items ?? []))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 350);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [isOpen, requirement, search]);

  const eligibility = useMemo(
    () => (selectedDriver ? driverEligibilitySummary(selectedDriver) : null),
    [selectedDriver],
  );
  const mismatchWarning =
    selectedDriver?.eligibility?.warnings?.some((w) => w.includes('VEHICLE_TYPE_MISMATCH')) ?? false;
  const blockReasons = selectedDriver?.eligibility?.reasons ?? [];
  const canSubmit = Boolean(
    requirement &&
      selectedDriver &&
      eligibility?.ok &&
      config?.manualAssignmentEnabled &&
      (!mismatchWarning || overrideMismatch),
  );

  const activeNearbyList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...nearbyDrivers].sort(
      (a, b) => (a.distanceToPickupKm ?? Infinity) - (b.distanceToPickupKm ?? Infinity),
    );
    if (!q) return sorted;
    return sorted.filter(
      (d) =>
        d.name?.toLowerCase().includes(q) ||
        d.phone?.toLowerCase().includes(q) ||
        d.vehiclePlate?.toLowerCase().includes(q) ||
        d.vehicleType?.toLowerCase().includes(q),
    );
  }, [nearbyDrivers, search]);

  if (!requirement) return null;

  const submit = async () => {
    if (!selectedDriver) return;
    setSubmitting(true);
    try {
      const sig = `${requirement.id}|${selectedDriver.driverId}|${reason.trim()}|${overrideMismatch}|${config?.manualOfferTtlSeconds ?? ''}`;
      if (idemRef.current?.sig !== sig) {
        idemRef.current = { sig, key: `ops-manual-${requirement.id}-${selectedDriver.driverId}-${crypto.randomUUID()}` };
      }
      const payload: CreateOpsManualOfferDto = {
        driverId: selectedDriver.driverId,
        reason: reason.trim() || undefined,
        overrideVehicleMismatch: mismatchWarning ? overrideMismatch : undefined,
        offerTtlSeconds: config?.manualOfferTtlSeconds,
        idempotencyKey: idemRef.current.key,
      };
      const offer = await opsApi.createManualDispatchOffer(requirement.id, payload);
      idemRef.current = null;
      toast.success('Manual offer sent', `${selectedDriver.name} · expires in ${offer.expiresInSeconds}s`);
      onCreated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create manual offer', 'Offer failed');
    } finally {
      setSubmitting(false);
    }
  };

  const driverRow = (d: OpsOnlineDriverDto, compact = false) => {
    const el = driverEligibilitySummary(d);
    const active = selectedDriver?.driverId === d.driverId;
    return (
      <button
        key={d.driverId}
        type="button"
        onClick={() => setSelectedDriver(d)}
        style={{
          width: '100%',
          textAlign: 'left',
          padding: compact ? '8px 10px' : '12px',
          borderRadius: '10px',
          border: `1px solid ${active ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
          backgroundColor: active ? 'var(--brand-primary-subtle, rgba(87,40,178,0.10))' : 'var(--bg-surface)',
          cursor: 'pointer',
          color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: driverFreshnessColor(d.locationFreshness), flexShrink: 0 }} />
          <span style={{ fontSize: '13px', fontWeight: 700 }}>{d.name}</span>
          <span style={{ marginLeft: 'auto', fontSize: '10px', color: 'var(--text-muted)' }}>
            {formatDistanceKm(d.distanceToPickupKm)}
          </span>
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '3px' }}>
          {d.vehicleType || 'Vehicle'} {d.vehicleModel || ''} · {d.vehiclePlate || d.registrationNumber || '—'} · ETA {formatEtaSeconds(d.etaSeconds)}
          {d.phone ? ` · ${d.phone}` : ''}
        </div>
        <div style={{ fontSize: '10px', fontWeight: 700, marginTop: '4px', color: el.ok ? 'var(--color-success, #15803D)' : 'var(--color-danger, #B91C1C)' }}>
          {el.text}
        </div>
      </button>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Assign driver manually"
      subtitle={`${requirement.vendorName || 'Vendor'} · ${requirement.vehicleType} · ${requirement.remainingQuantity} remaining`}
      width="620px"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-muted)' }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search driver by name, phone, vehicle or plate…"
            style={{
              width: '100%',
              padding: '9px 10px 9px 30px',
              borderRadius: '10px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface-muted)',
              color: 'var(--text-primary)',
              fontSize: '12px',
              boxSizing: 'border-box',
            }}
          />
          {searching && (
            <RefreshCw size={13} style={{ position: 'absolute', right: '10px', top: '11px', color: 'var(--text-muted)', animation: 'spin 1s linear infinite' }} />
          )}
        </div>

        {search.trim().length >= 2 ? (
          <div style={{ maxHeight: '190px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {results.length === 0 && !searching ? (
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '8px' }}>No drivers match this search.</div>
            ) : (
              results.map((d) => driverRow(d, true))
            )}
          </div>
        ) : (
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              Active drivers near pickup ({activeNearbyList.length})
            </div>
            <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {activeNearbyList.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '8px' }}>
                  No active drivers currently online near this pickup. Search above to check all drivers.
                </div>
              ) : (
                activeNearbyList.map((d) => driverRow(d, true))
              )}
            </div>
          </div>
        )}

        {selectedDriver ? (
          <div
            style={{
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              padding: '12px',
              backgroundColor: 'var(--bg-surface-muted)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--brand-primary-subtle, rgba(87,40,178,0.12))',
                  color: 'var(--brand-blue-500, #5728B2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <UserCheck size={18} />
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>{selectedDriver.name}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                  {selectedDriver.vehicleType || 'Vehicle'} {selectedDriver.vehicleModel || ''} · {selectedDriver.vehiclePlate || selectedDriver.registrationNumber || '—'}
                </div>
                {selectedDriver.phone && (
                  <div style={{ fontSize: '11px', marginTop: '2px' }}>
                    <a href={`tel:${selectedDriver.phone}`} style={{ color: 'var(--brand-blue-500, #5728B2)', fontWeight: 600, textDecoration: 'none' }}>
                      {selectedDriver.phone}
                    </a>
                  </div>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px', marginTop: '10px', fontSize: '11px', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
              <span>{formatDistanceKm(selectedDriver.distanceToPickupKm)} to pickup</span>
              <span>ETA {formatEtaSeconds(selectedDriver.etaSeconds)}</span>
              <span>Rating {selectedDriver.rating ?? '—'}</span>
              <span>Trust {selectedDriver.trustScore ?? '—'}</span>
            </div>
            <div
              style={{
                marginTop: '10px',
                fontSize: '11px',
                fontWeight: 700,
                color: eligibility?.ok ? 'var(--color-success, #15803D)' : 'var(--color-danger, #B91C1C)',
              }}
            >
              {eligibility?.text}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '8px 2px' }}>
            Select a driver from the map, driver list, or search above.
          </div>
        )}

        {blockReasons.length > 0 && (
          <div
            style={{
              border: '1px solid var(--color-danger-border, #FCA5A5)',
              backgroundColor: 'var(--color-danger-bg, #FEE2E2)',
              color: 'var(--color-danger, #B91C1C)',
              borderRadius: '10px',
              padding: '10px 12px',
              fontSize: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
              <AlertTriangle size={14} /> Driver cannot receive this offer
            </div>
            <div style={{ marginTop: '4px' }}>{blockReasons.join(' · ')}</div>
          </div>
        )}

        {mismatchWarning && (
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              fontSize: '12px',
              color: 'var(--color-warning, #B45309)',
              border: '1px solid var(--color-warning-border, #FCD34D)',
              backgroundColor: 'var(--color-warning-bg, #FFFBEB)',
              borderRadius: '10px',
              padding: '10px 12px',
              cursor: 'pointer',
            }}
          >
            <input type="checkbox" checked={overrideMismatch} onChange={(e) => setOverrideMismatch(e.target.checked)} style={{ marginTop: '2px' }} />
            <span>
              Vehicle type does not match the requirement. Override is audited and the driver app will still validate the offer.
            </span>
          </label>
        )}

        {!config?.manualAssignmentEnabled && (
          <div style={{ fontSize: '12px', color: 'var(--color-danger, #B91C1C)' }}>
            Manual assignment is disabled in dispatch config.
          </div>
        )}

        <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
          Reason for manual offer
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="e.g. Auto dispatch exhausted, nearest verified driver"
            style={{
              padding: '10px',
              borderRadius: '10px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '12px',
              resize: 'vertical',
            }}
          />
        </label>

        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
          Offer TTL: {config?.manualOfferTtlSeconds ?? 120}s · One active manual offer per requirement.
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={submitting} disabled={!canSubmit} leftIcon={<Send size={14} />}>
            Send offer
          </Button>
        </div>
      </div>
    </Modal>
  );
};
