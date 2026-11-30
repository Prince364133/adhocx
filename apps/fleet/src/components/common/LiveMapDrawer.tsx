'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { FleetLiveOpsResponseDto, FleetLiveOpsRideDto } from '@adhocx/contracts';
import { MapPin, RefreshCw } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { EmptyState, ErrorState, SideDrawer, StatusBadge } from './StatePrimitives';

export interface LiveMapDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  data?: FleetLiveOpsResponseDto | null;
  onRefresh?: () => Promise<void> | void;
  onSelectRide?: (ride: FleetLiveOpsRideDto) => void;
}

export const LiveMapDrawer: React.FC<LiveMapDrawerProps> = ({
  isOpen,
  onClose,
  data: externalData,
  onRefresh,
  onSelectRide,
}) => {
  const [internalData, setInternalData] = useState<FleetLiveOpsResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeMarkerId, setActiveMarkerId] = useState<string | null>(null);

  const data = externalData !== undefined ? externalData : internalData;

  const fetchSelf = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.getLiveOperations({ status: 'ALL' });
      setInternalData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live map locations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || externalData !== undefined) return;
    void fetchSelf();
  }, [isOpen, externalData, fetchSelf]);

  const handleRefresh = async () => {
    if (onRefresh) {
      setLoading(true);
      try {
        await onRefresh();
      } finally {
        setLoading(false);
      }
      return;
    }
    await fetchSelf();
  };

  const rides = data?.rides || [];
  const ridesWithLocation = rides.filter(
    (r) =>
      r.lastLocation &&
      Number.isFinite(r.lastLocation.latitude) &&
      Number.isFinite(r.lastLocation.longitude),
  );
  const freshCount = ridesWithLocation.filter((r) => !r.lastLocation?.isStale).length;

  // Normalize valid coordinates onto a 560x220 SVG viewport
  const lats = ridesWithLocation.map((r) => r.lastLocation!.latitude);
  const lngs = ridesWithLocation.map((r) => r.lastLocation!.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = Math.max(0.01, maxLat - minLat);
  const lngSpan = Math.max(0.01, maxLng - minLng);

  return (
    <SideDrawer
      isOpen={isOpen}
      title="Live Operations Map"
      subtitle={
        data?.lastRefreshedAt
          ? `Last refreshed ${new Date(data.lastRefreshedAt).toLocaleTimeString()} · ${freshCount} live / ${rides.length} active`
          : 'Real-time driver & active ride locations'
      }
      width="640px"
      onClose={onClose}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {/* Map Toolbar & Legend */}
        <div
          className="fleet-card-tight"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.6rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: 'var(--brand-primary)' }} />
              <span>Live GPS ({freshCount})</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: 'var(--color-warning)' }} />
              <span>Delayed GPS ({ridesWithLocation.length - freshCount})</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading}
            className="fleet-btn fleet-btn-sm fleet-btn-primary"
          >
            <RefreshCw size={13} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>

        {error && <ErrorState message={error} onRetry={() => void handleRefresh()} />}

        {ridesWithLocation.length === 0 ? (
          <EmptyState
            icon={<MapPin size={18} />}
            title="No Valid Driver Coordinates"
            description={`No active rides currently report valid GPS coordinates (stale threshold: ${data?.locationStaleAfterSeconds ?? 120}s).`}
          />
        ) : (
          <>
            {/* Spatial Coordinate Plot */}
            <div
              className="fleet-card-tight"
              style={{
                padding: '0.5rem',
                background: 'var(--bg-surface-muted)',
                overflow: 'hidden',
              }}
            >
              <svg
                viewBox="0 0 560 220"
                style={{ width: '100%', height: '220px', display: 'block', borderRadius: '6px' }}
                role="img"
                aria-label="Live fleet driver locations map"
              >
                {[44, 88, 132, 176].map((y) => (
                  <line key={y} x1="0" x2="560" y1={y} y2={y} stroke="var(--border-subtle)" strokeWidth="1" />
                ))}
                {[112, 224, 336, 448].map((x) => (
                  <line key={x} x1={x} x2={x} y1="0" y2="220" stroke="var(--border-subtle)" strokeWidth="1" />
                ))}
                {ridesWithLocation.map((r) => {
                  const loc = r.lastLocation!;
                  const x = 45 + ((loc.longitude - minLng) / lngSpan) * 470;
                  const y = 185 - ((loc.latitude - minLat) / latSpan) * 145;
                  const isSelected = activeMarkerId === r.tripId;
                  const fill = loc.isStale ? 'var(--color-warning)' : 'var(--brand-primary)';
                  return (
                    <g
                      key={r.tripId}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        setActiveMarkerId(r.tripId);
                        onSelectRide?.(r);
                      }}
                    >
                      <title>{`${r.driverName} (${r.vehiclePlate || 'No plate'}) — ${r.status}`}</title>
                      {isSelected && <circle cx={x} cy={y} r="14" fill="var(--brand-primary-subtle)" />}
                      <circle cx={x} cy={y} r="7" fill={fill} stroke="var(--bg-surface)" strokeWidth="2" />
                      <text
                        x={x}
                        y={y - 11}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="var(--text-primary)"
                      >
                        {r.vehiclePlate || r.driverName.split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Marker Details List */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {ridesWithLocation.map((r) => {
                const loc = r.lastLocation!;
                const isSelected = activeMarkerId === r.tripId;
                return (
                  <div
                    key={r.tripId}
                    onClick={() => {
                      setActiveMarkerId(r.tripId);
                      onSelectRide?.(r);
                    }}
                    className="fleet-card-tight"
                    style={{
                      cursor: 'pointer',
                      borderColor: isSelected ? 'var(--brand-primary)' : 'var(--border-subtle)',
                      background: isSelected ? 'var(--brand-primary-subtle)' : 'var(--bg-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.83rem' }}>
                        {r.driverName} · {r.vehiclePlate || 'No plate'}
                      </div>
                      <StatusBadge status={r.status} />
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                      {r.pickupAddress} → {r.dropAddress}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      GPS: {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)} ·{' '}
                      {loc.isStale ? 'Delayed' : 'Live'} ({new Date(loc.recordedAt).toLocaleTimeString()})
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </SideDrawer>
  );
};
