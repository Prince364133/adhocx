'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { FleetLiveOpsResponseDto, FleetLiveOpsRideDto } from '@adhocx/contracts';
import {
  Activity,
  Car,
  Check,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  Navigation,
  RefreshCw,
  User,
} from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { FleetFilterBar } from '../../components/common/FleetFilterBar';
import { TablePageSkeleton } from '../../components/common/Skeletons';
import { EmptyState, ErrorState, SideDrawer, StatusBadge } from '../../components/common/StatePrimitives';

export default function FleetLiveOperationsPage() {
  const [status, setStatus] = useState('ALL');
  const [driverFilter, setDriverFilter] = useState('');
  const [data, setData] = useState<FleetLiveOpsResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRide, setSelectedRide] = useState<FleetLiveOpsRideDto | null>(null);
  const [copiedKey, setCopiedKey] = useState<'trip' | 'gps' | null>(null);

  const handleCopyText = async (text: string, key: 'trip' | 'gps') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Ignore clipboard restriction
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const loadLiveOps = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.getLiveOperations({ status });
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live operations.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [status]);

  useEffect(() => {
    void loadLiveOps(false);
  }, [loadLiveOps]);

  const rides = (data?.rides || []).filter((r) => {
    if (!driverFilter.trim()) return true;
    const q = driverFilter.trim().toLowerCase();
    return (
      r.driverName.toLowerCase().includes(q) ||
      (r.vehiclePlate || '').toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {/* Compact Operational Toolbar */}
      <FleetFilterBar
        search={driverFilter}
        onSearchChange={setDriverFilter}
        searchPlaceholder="Filter by driver or plate..."
        selects={[
          {
            id: 'live-ops-status-filter',
            ariaLabel: 'Filter active rides by status',
            value: status,
            onChange: setStatus,
            minWidth: '165px',
            options: [
              { value: 'ALL', label: 'All Active Statuses' },
              { value: 'ASSIGNED', label: 'Assigned' },
              { value: 'ARRIVED', label: 'Arrived' },
              { value: 'IN_PROGRESS', label: 'In Progress' },
            ],
          },
        ]}
        hasActiveFilters={Boolean(driverFilter.trim() || status !== 'ALL')}
        onReset={() => {
          setDriverFilter('');
          setStatus('ALL');
        }}
        rightSlot={
          <>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.25rem 0.6rem',
                borderRadius: '7px',
                background: 'var(--bg-surface-muted)',
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
              }}
            >
              <span>Available: <strong>{data?.summary.driversAvailable ?? 0}</strong></span>
              <span>·</span>
              <span>On Trip: <strong>{data?.summary.driversOnTrip ?? 0}</strong></span>
              <span>·</span>
              <span>Active: <strong>{data?.summary.activeRides ?? 0}</strong></span>
            </div>
            {data?.lastRefreshedAt && (
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                Last refreshed: {new Date(data.lastRefreshedAt).toLocaleTimeString()}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadLiveOps(true)}
              disabled={refreshing}
              className="fleet-btn fleet-btn-sm fleet-btn-primary"
            >
              <RefreshCw size={13} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={() => void loadLiveOps(true)} />}

      {/* Operational Rides Table */}
      {loading ? (
        <TablePageSkeleton />
      ) : rides.length === 0 ? (
        <EmptyState
          icon={<Activity size={18} />}
          title="No Active Fleet Rides"
          description="There are no active assigned, arrived, or in-progress rides matching your filters."
        />
      ) : (
        <div className="fleet-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="fleet-table-wrap">
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Driver & Vehicle</th>
                  <th>Status</th>
                  <th>Route</th>
                  <th>Updated</th>
                  <th style={{ textAlign: 'right' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {rides.map((ride) => (
                  <tr key={ride.tripId} onClick={() => setSelectedRide(ride)} style={{ cursor: 'pointer' }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{ride.driverName}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {[ride.vehiclePlate, ride.vehicleType].filter(Boolean).join(' · ') || 'No vehicle info'}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={ride.status} />
                      {ride.lastLocation?.isStale && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--color-warning)', marginTop: '0.2rem' }}>
                          Delayed GPS
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontSize: '0.8rem' }}>{ride.pickupAddress}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>→ {ride.dropAddress}</div>
                    </td>
                    <td style={{ fontSize: '0.76rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {new Date(ride.lastUpdatedAt).toLocaleTimeString()}
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setSelectedRide(ride)}
                        className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ride Details Side Drawer */}
      <SideDrawer
        isOpen={Boolean(selectedRide)}
        title="Active Ride Details"
        subtitle={selectedRide ? `${selectedRide.driverName} · ${selectedRide.vehiclePlate || 'Commercial'}` : undefined}
        width="480px"
        onClose={() => setSelectedRide(null)}
      >
        {selectedRide && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', fontSize: '0.84rem' }}>
            {/* Driver & Status Header Card */}
            <div
              className="fleet-card-tight"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', minWidth: 0 }}>
                <span
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '9999px',
                    background: 'var(--brand-primary-subtle)',
                    border: '1px solid rgba(87, 40, 178, 0.22)',
                    color: 'var(--brand-primary)',
                    fontSize: '0.85rem',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {(selectedRide.driverName || 'D')
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('')}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                    {selectedRide.driverName}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                    <Car size={12} />
                    <span>{[selectedRide.vehiclePlate, selectedRide.vehicleType].filter(Boolean).join(' · ') || 'No vehicle info'}</span>
                  </div>
                </div>
              </div>
              <StatusBadge status={selectedRide.status} />
            </div>

            {/* Trip Metadata & Timestamps */}
            <div
              className="fleet-card-tight"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '0.75rem',
              }}
            >
              <div>
                <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                  Trip Reference
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.2rem' }}>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {selectedRide.tripId.slice(0, 12)}...
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(selectedRide.tripId, 'trip')}
                    className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    style={{ padding: '0.15rem 0.4rem', fontSize: '0.7rem' }}
                  >
                    {copiedKey === 'trip' ? <Check size={11} color="var(--color-success)" /> : <Copy size={11} />}
                    <span>{copiedKey === 'trip' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                  Started At
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.2rem', fontWeight: 600, fontSize: '0.78rem' }}>
                  <Clock size={12} color="var(--text-muted)" />
                  <span>{selectedRide.startedAt ? new Date(selectedRide.startedAt).toLocaleString() : 'Pending start'}</span>
                </div>
              </div>
            </div>

            {/* Route Timeline Card */}
            <div className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Route Itinerary
              </div>
              <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'stretch' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: '0.25rem' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '9999px', background: '#10b981', flexShrink: 0 }} />
                  <span style={{ width: '2px', flex: 1, background: 'var(--border-subtle)', margin: '0.25rem 0' }} />
                  <MapPin size={14} color="var(--brand-primary)" style={{ flexShrink: 0 }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1, minWidth: 0 }}>
                  <div>
                    <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', fontWeight: 600 }}>Pickup Location</div>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4, marginTop: '0.12rem' }}>
                      {selectedRide.pickupAddress}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', fontWeight: 600 }}>Drop-off Location</div>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4, marginTop: '0.12rem' }}>
                      {selectedRide.dropAddress}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* GPS Telemetry Card */}
            {selectedRide.lastLocation && (
              <div
                className="fleet-card-tight"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Navigation size={13} color="var(--brand-primary)" />
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      GPS Telemetry
                    </span>
                    <span
                      style={{
                        padding: '0.1rem 0.45rem',
                        borderRadius: '9999px',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        background: selectedRide.lastLocation.isStale ? 'var(--color-warning-bg)' : 'var(--color-success-bg)',
                        color: selectedRide.lastLocation.isStale ? 'var(--color-warning)' : 'var(--color-success)',
                      }}
                    >
                      {selectedRide.lastLocation.isStale ? 'Stale' : 'Live'}
                    </span>
                  </div>
                  <div style={{ fontFamily: 'monospace', fontSize: '0.78rem', fontWeight: 600, marginTop: '0.25rem' }}>
                    {selectedRide.lastLocation.latitude.toFixed(5)}, {selectedRide.lastLocation.longitude.toFixed(5)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        `${selectedRide.lastLocation!.latitude.toFixed(5)}, ${selectedRide.lastLocation!.longitude.toFixed(5)}`,
                        'gps',
                      )
                    }
                    className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                  >
                    {copiedKey === 'gps' ? <Check size={12} color="var(--color-success)" /> : <Copy size={12} />}
                    <span>{copiedKey === 'gps' ? 'Copied' : 'Copy'}</span>
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${selectedRide.lastLocation.latitude},${selectedRide.lastLocation.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                    style={{ textDecoration: 'none' }}
                  >
                    <ExternalLink size={12} />
                    <span>Map</span>
                  </a>
                </div>
              </div>
            )}

            {/* Quick Navigation Actions */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.6rem', marginTop: '0.2rem' }}>
              <Link
                href={`/drivers/${selectedRide.driverId}`}
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                style={{ textDecoration: 'none', justifyContent: 'center' }}
              >
                <User size={13} />
                <span>View Driver</span>
              </Link>
              <Link
                href={`/trips/${selectedRide.tripId}`}
                className="fleet-btn fleet-btn-sm fleet-btn-primary"
                style={{ textDecoration: 'none', justifyContent: 'center' }}
              >
                <ExternalLink size={13} />
                <span>View Trip Details</span>
              </Link>
            </div>
          </div>
        )}
      </SideDrawer>
    </div>
  );
}
