'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CarFront, Clock, MapPin, Phone, Search, Star, UserCheck, X } from 'lucide-react';
import type { OpsOnlineDriverDto } from '@adhocx/contracts';
import { opsApi } from '../../lib/api/opsClient';
import { Drawer } from '../common/Drawer';
import {
  driverEligibilitySummary,
  driverFreshnessColor,
  formatDistanceKm,
  formatEtaSeconds,
} from '../../lib/manualDispatch';

type DriverAvailabilityFilter = 'ONLINE' | 'BUSY' | 'OFFLINE' | 'ALL';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  drivers: OpsOnlineDriverDto[];
  loading: boolean;
  selectedDriverId: string | null;
  nearRequirementId?: string | null;
  onSelectDriver?: (driver: OpsOnlineDriverDto) => void;
}

const AVAILABILITY_RANK: Record<string, number> = {
  AVAILABLE: 0,
  BUSY: 1,
  OFFLINE: 2,
  UNAVAILABLE: 3,
};

const FRESHNESS_RANK: Record<string, number> = {
  LIVE: 0,
  STALE: 1,
  OFFLINE: 2,
};

function sortDriversOnlineFirst(list: OpsOnlineDriverDto[]): OpsOnlineDriverDto[] {
  return [...list].sort((a, b) => {
    const availDiff =
      (AVAILABILITY_RANK[a.availabilityStatus] ?? 9) -
      (AVAILABILITY_RANK[b.availabilityStatus] ?? 9);
    if (availDiff !== 0) return availDiff;

    const freshDiff =
      (FRESHNESS_RANK[a.locationFreshness] ?? 9) -
      (FRESHNESS_RANK[b.locationFreshness] ?? 9);
    if (freshDiff !== 0) return freshDiff;

    const aDist = a.distanceToPickupKm ?? Infinity;
    const bDist = b.distanceToPickupKm ?? Infinity;
    if (aDist !== bDist) return aDist - bDist;

    const aTime = a.locationUpdatedAt ? new Date(a.locationUpdatedAt).getTime() : 0;
    const bTime = b.locationUpdatedAt ? new Date(b.locationUpdatedAt).getTime() : 0;
    return bTime - aTime;
  });
}

function getAvailabilityBadge(status?: string): { label: string; color: string; bg: string; border: string } {
  switch (status) {
    case 'AVAILABLE':
      return {
        label: 'Online',
        color: 'var(--color-success-text, #15803D)',
        bg: 'var(--color-success-bg, #DCFCE7)',
        border: 'var(--color-success-border, #86EFAC)',
      };
    case 'BUSY':
      return {
        label: 'Busy',
        color: 'var(--color-warning-text-deep, #92400E)',
        bg: 'var(--color-warning-bg, #FFFBF7)',
        border: 'var(--color-warning-border, #FEC98E)',
      };
    default:
      return {
        label: 'Offline',
        color: 'var(--text-muted)',
        bg: 'var(--bg-surface-muted)',
        border: 'var(--border-subtle)',
      };
  }
}

function getDriverInitials(name?: string): string {
  const parts = String(name || 'D')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'D';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function buildWhatsAppUrl(phone?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  const normalized =
    digits.length === 10
      ? `91${digits}`
      : digits.length === 11 && digits.startsWith('0')
        ? `91${digits.slice(1)}`
        : digits;
  return `https://wa.me/${normalized}`;
}

const WhatsAppIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.47 0 .11 5.36.11 11.95c0 2.11.55 4.16 1.6 5.97L0 24l6.25-1.64a11.92 11.92 0 0 0 5.81 1.49h.01c6.59 0 11.95-5.36 11.95-11.95 0-3.19-1.24-6.19-3.5-8.42ZM12.07 21.84h-.01a9.89 9.89 0 0 1-5.04-1.38l-.36-.21-3.71.97.99-3.61-.24-.37a9.9 9.9 0 0 1-1.52-5.29c0-5.47 4.45-9.92 9.93-9.92 2.65 0 5.14 1.03 7.01 2.91a9.85 9.85 0 0 1 2.9 7.01c0 5.47-4.45 9.92-9.95 9.89Zm5.44-7.43c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.21 5.08 4.5.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z"
      fill="currentColor"
    />
  </svg>
);

export const DriverListDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  drivers,
  loading,
  selectedDriverId,
  nearRequirementId,
  onSelectDriver,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<DriverAvailabilityFilter>('ONLINE');
  const [extraDrivers, setExtraDrivers] = useState<OpsOnlineDriverDto[]>([]);
  const [loadingExtra, setLoadingExtra] = useState(false);

  // Reset to Online drivers by default each time the drawer opens, and load Busy/Offline drivers in background
  // so Busy / Offline / All filters work seamlessly while Online drivers stay guaranteed at the top.
  useEffect(() => {
    if (!isOpen) return;
    setFilter('ONLINE');
    let cancelled = false;
    setLoadingExtra(true);
    const baseQuery = {
      nearRequirementId: nearRequirementId ?? undefined,
      verificationStatus: 'VERIFIED',
      includeOffline: 'true' as const,
      limit: 500,
    };
    void Promise.all([
      opsApi.searchManualDispatchDrivers({ ...baseQuery, availabilityStatus: 'BUSY' }).catch(() => ({ items: [] })),
      opsApi.searchManualDispatchDrivers({ ...baseQuery, availabilityStatus: 'OFFLINE' }).catch(() => ({ items: [] })),
      opsApi.searchManualDispatchDrivers({ ...baseQuery, availabilityStatus: 'UNAVAILABLE' }).catch(() => ({ items: [] })),
    ])
      .then(([busyRes, offlineRes, unavailRes]) => {
        if (cancelled) return;
        setExtraDrivers([
          ...(busyRes.items ?? []),
          ...(offlineRes.items ?? []),
          ...(unavailRes.items ?? []),
        ]);
      })
      .finally(() => {
        if (!cancelled) setLoadingExtra(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, nearRequirementId]);

  const allDrivers = useMemo(() => {
    const map = new Map<string, OpsOnlineDriverDto>();
    for (const d of drivers) map.set(d.driverId, d);
    for (const d of extraDrivers) {
      if (!map.has(d.driverId)) map.set(d.driverId, d);
    }
    return sortDriversOnlineFirst(Array.from(map.values()));
  }, [drivers, extraDrivers]);

  const counts = useMemo(() => {
    let online = 0;
    let busy = 0;
    let offline = 0;
    for (const d of allDrivers) {
      if (d.availabilityStatus === 'AVAILABLE') online += 1;
      else if (d.availabilityStatus === 'BUSY') busy += 1;
      else offline += 1;
    }
    return {
      ONLINE: online,
      BUSY: busy,
      OFFLINE: offline,
      ALL: allDrivers.length,
    };
  }, [allDrivers]);

  const filteredDrivers = useMemo(() => {
    const statusFiltered = allDrivers.filter((d) => {
      if (filter === 'ONLINE') return d.availabilityStatus === 'AVAILABLE';
      if (filter === 'BUSY') return d.availabilityStatus === 'BUSY';
      if (filter === 'OFFLINE') return d.availabilityStatus === 'OFFLINE' || d.availabilityStatus === 'UNAVAILABLE';
      return true;
    });
    const q = search.trim().toLowerCase();
    if (!q) return statusFiltered;
    return statusFiltered.filter((d) => {
      const hay = [
        d.name,
        d.phone,
        d.vehicleType,
        d.vehicleModel,
        d.vehiclePlate,
        d.registrationNumber,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allDrivers, filter, search]);

  const filterTabs: Array<{ id: DriverAvailabilityFilter; label: string; count: number }> = [
    { id: 'ONLINE', label: 'Online', count: counts.ONLINE },
    { id: 'BUSY', label: 'Busy', count: counts.BUSY },
    { id: 'OFFLINE', label: 'Offline', count: counts.OFFLINE },
    { id: 'ALL', label: 'All', count: counts.ALL },
  ];

  const isBusyLoading = loading || (filter !== 'ONLINE' && loadingExtra && extraDrivers.length === 0);

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Drivers"
      subtitle={`${filteredDrivers.length} shown · ${counts.ONLINE} online`}
      width="460px"
      icon={<UserCheck size={18} />}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Search Filter */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: '11px',
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, phone, or plate…"
            aria-label="Search drivers"
            style={{
              width: '100%',
              padding: '8px 32px 8px 32px',
              borderRadius: '9px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input, var(--bg-surface))',
              color: 'var(--text-primary)',
              fontSize: '12.5px',
              outline: 'none',
            }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear driver search"
              style={{
                position: 'absolute',
                right: '8px',
                border: 0,
                background: 'transparent',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                display: 'inline-flex',
                padding: '3px',
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Availability Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter drivers by status"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: '6px',
            padding: '4px',
            borderRadius: '10px',
            backgroundColor: 'var(--bg-surface-muted)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '6px 8px',
                  borderRadius: '7px',
                  border: active ? '1px solid var(--border-subtle)' : '1px solid transparent',
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-secondary)',
                  boxShadow: active ? 'var(--shadow-sm)' : 'none',
                  fontSize: '12px',
                  fontWeight: active ? 700 : 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <span>{tab.label}</span>
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 700,
                    padding: '1px 5px',
                    borderRadius: '999px',
                    backgroundColor: active
                      ? 'var(--brand-primary-subtle, rgba(87, 40, 178, 0.12))'
                      : 'var(--bg-surface)',
                    color: active ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-muted)',
                  }}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {isBusyLoading ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '16px 0', textAlign: 'center' }}>
            Loading drivers…
          </div>
        ) : filteredDrivers.length === 0 ? (
          <div
            style={{
              color: 'var(--text-muted)',
              fontSize: '13px',
              padding: '28px 16px',
              textAlign: 'center',
              border: '1px dashed var(--border-subtle)',
              borderRadius: '12px',
            }}
          >
            {search.trim()
              ? 'No drivers match your search.'
              : `No ${filter === 'ALL' ? '' : filter.toLowerCase() + ' '}drivers found.`}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredDrivers.map((driver) => {
              const eligibility = driverEligibilitySummary(driver);
              const selected = selectedDriverId === driver.driverId;
              const freshnessColor = driverFreshnessColor(driver.locationFreshness);
              const availabilityBadge = getAvailabilityBadge(driver.availabilityStatus);
              const waUrl = buildWhatsAppUrl(driver.phone);
              const plate = driver.vehiclePlate || driver.registrationNumber || 'No plate';
              const vehicleDesc = [driver.vehicleType, driver.vehicleModel].filter(Boolean).join(' · ') || 'Vehicle';

              return (
                <div
                  key={driver.driverId}
                  onClick={() => onSelectDriver?.(driver)}
                  style={{
                    border: `1px solid ${selected ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
                    borderRadius: '12px',
                    padding: '13px 14px',
                    backgroundColor: selected
                      ? 'var(--brand-primary-subtle, rgba(87, 40, 178, 0.08))'
                      : 'var(--bg-surface)',
                    boxShadow: 'var(--shadow-sm)',
                    cursor: onSelectDriver ? 'pointer' : 'default',
                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0, flex: 1 }}>
                      {/* Avatar + Freshness Ring */}
                      <div style={{ position: 'relative', flexShrink: 0 }}>
                        <div
                          style={{
                            width: '38px',
                            height: '38px',
                            borderRadius: '10px',
                            background: 'linear-gradient(135deg, rgba(87, 40, 178, 0.14) 0%, rgba(115, 61, 217, 0.08) 100%)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--brand-blue-500, #5728B2)',
                            fontSize: '12.5px',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {getDriverInitials(driver.name)}
                        </div>
                        <span
                          title={`GPS: ${driver.locationFreshness}`}
                          style={{
                            position: 'absolute',
                            right: '-2px',
                            bottom: '-2px',
                            width: '10px',
                            height: '10px',
                            borderRadius: '50%',
                            backgroundColor: freshnessColor,
                            border: '2px solid var(--bg-surface)',
                          }}
                        />
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 700,
                              color: 'var(--text-primary)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {driver.name}
                          </span>
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: '999px',
                              backgroundColor: availabilityBadge.bg,
                              color: availabilityBadge.color,
                              border: `1px solid ${availabilityBadge.border}`,
                            }}
                          >
                            {availabilityBadge.label}
                          </span>
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: '999px',
                              backgroundColor: 'var(--bg-surface-muted)',
                              color: freshnessColor,
                              border: '1px solid var(--border-subtle)',
                              letterSpacing: '0.03em',
                            }}
                          >
                            {driver.locationFreshness}
                          </span>
                        </div>

                        {/* Phone Number */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            marginTop: '3px',
                            fontSize: '12px',
                            fontWeight: 600,
                            color: driver.phone ? 'var(--text-primary)' : 'var(--text-muted)',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                          }}
                        >
                          <Phone size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                          <span>{driver.phone || 'Phone unavailable'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Phone & WhatsApp Action Buttons */}
                    {driver.phone && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        <a
                          href={`tel:${driver.phone}`}
                          onClick={(e) => e.stopPropagation()}
                          title={`Call ${driver.phone}`}
                          aria-label={`Call ${driver.name}`}
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-subtle)',
                            backgroundColor: 'var(--bg-surface-muted)',
                            color: 'var(--brand-blue-500, #5728B2)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textDecoration: 'none',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <Phone size={14} />
                        </a>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title={`Chat with ${driver.name} on WhatsApp`}
                            aria-label={`WhatsApp chat with ${driver.name}`}
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '8px',
                              border: '1px solid rgba(22, 163, 74, 0.28)',
                              backgroundColor: 'rgba(37, 211, 102, 0.12)',
                              color: '#16A34A',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              textDecoration: 'none',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <WhatsAppIcon size={15} />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Vehicle & Plate */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      marginTop: '10px',
                      paddingTop: '9px',
                      borderTop: '1px solid var(--border-subtle)',
                      fontSize: '11.5px',
                      color: 'var(--text-secondary)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                      <CarFront size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{vehicleDesc}</span>
                    </span>
                    <span className="code-tag" style={{ fontSize: '11px', padding: '1px 6px' }}>
                      {plate}
                    </span>
                  </div>

                  {/* Telemetry & Eligibility Strip */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      marginTop: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        fontSize: '11px',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <MapPin size={11} /> {formatDistanceKm(driver.distanceToPickupKm)}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <Clock size={11} /> {formatEtaSeconds(driver.etaSeconds)}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <Star size={11} style={{ color: '#F59E0B' }} /> {driver.rating ?? '—'}
                      </span>
                    </div>

                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '999px',
                        backgroundColor: eligibility.ok
                          ? 'var(--color-success-bg, #DCFCE7)'
                          : 'var(--color-danger-bg, #FEE2E2)',
                        color: eligibility.ok
                          ? 'var(--color-success-text, #15803D)'
                          : 'var(--color-danger-text, #B91C1C)',
                        border: `1px solid ${
                          eligibility.ok
                            ? 'var(--color-success-border, #86EFAC)'
                            : 'var(--color-danger-border, #FCA5A5)'
                        }`,
                      }}
                    >
                      {eligibility.text}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Drawer>
  );
};
