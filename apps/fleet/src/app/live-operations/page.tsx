'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { FleetLiveOpsResponseDto, FleetLiveOpsRideDto } from '@adhocx/contracts';
import { Activity, MapPin, RefreshCw, Search } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { TablePageSkeleton } from '../../components/common/Skeletons';
import { EmptyState, ErrorState, SideDrawer, StatusBadge } from '../../components/common/StatePrimitives';
import { LiveMapDrawer } from '../../components/common/LiveMapDrawer';

export default function FleetLiveOperationsPage() {
  const [status, setStatus] = useState('ALL');
  const [driverFilter, setDriverFilter] = useState('');
  const [data, setData] = useState<FleetLiveOpsResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRide, setSelectedRide] = useState<FleetLiveOpsRideDto | null>(null);
  const [showMapPanel, setShowMapPanel] = useState(false);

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

  const locatedRides = rides.filter((r) => r.lastLocation && !r.lastLocation.isStale);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {/* Compact Operational Toolbar */}
      <div
        className="fleet-card-tight"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.65rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', flex: '1 1 320px' }}>
          <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: '280px' }}>
            <Search
              size={14}
              color="var(--text-muted)"
              style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
            />
            <input
              type="text"
              value={driverFilter}
              onChange={(e) => setDriverFilter(e.target.value)}
              placeholder="Filter by driver or plate..."
              className="fleet-input"
              style={{ paddingLeft: '2rem' }}
            />
          </div>
          <select
            aria-label="Filter active rides by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="fleet-select"
            style={{ width: '165px' }}
          >
            <option value="ALL">All Active Statuses</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="ARRIVED">Arrived</option>
            <option value="IN_PROGRESS">In Progress</option>
          </select>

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
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {data?.lastRefreshedAt && (
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Last refreshed: {new Date(data.lastRefreshedAt).toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowMapPanel((v) => !v)}
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
          >
            <MapPin size={13} />
            <span>{showMapPanel ? 'Hide Map' : 'Map View'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadLiveOps(true)}
            disabled={refreshing}
            className="fleet-btn fleet-btn-sm fleet-btn-primary"
          >
            <RefreshCw size={13} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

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

      {/* Shared Right-Side Map Drawer */}
      <LiveMapDrawer
        isOpen={showMapPanel}
        onClose={() => setShowMapPanel(false)}
        data={data}
        onRefresh={() => loadLiveOps(true)}
        onSelectRide={(ride) => setSelectedRide(ride)}
      />

      {/* Ride Details Side Drawer */}
      <SideDrawer
        isOpen={Boolean(selectedRide)}
        title="Active Ride Details"
        subtitle={selectedRide ? `${selectedRide.tripId} · ${selectedRide.driverName}` : undefined}
        width="440px"
        onClose={() => setSelectedRide(null)}
      >
        {selectedRide && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', fontSize: '0.84rem' }}>
            <div className="fleet-card-tight" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Driver</div>
                <div style={{ fontWeight: 700, marginTop: '0.15rem' }}>{selectedRide.driverName}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Status</div>
                <div style={{ marginTop: '0.15rem' }}>
                  <StatusBadge status={selectedRide.status} />
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Vehicle</div>
                <div style={{ fontWeight: 600, marginTop: '0.15rem' }}>
                  {[selectedRide.vehiclePlate, selectedRide.vehicleType].filter(Boolean).join(' · ') || '—'}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Started</div>
                <div style={{ marginTop: '0.15rem' }}>
                  {selectedRide.startedAt ? new Date(selectedRide.startedAt).toLocaleString() : 'Pending start'}
                </div>
              </div>
            </div>

            <div className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Pickup</div>
                <div style={{ fontWeight: 600 }}>{selectedRide.pickupAddress}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Drop</div>
                <div style={{ fontWeight: 600 }}>{selectedRide.dropAddress}</div>
              </div>
              {selectedRide.lastLocation && (
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  Last GPS: {selectedRide.lastLocation.latitude.toFixed(4)}, {selectedRide.lastLocation.longitude.toFixed(4)}
                  {selectedRide.lastLocation.isStale ? ' (Stale)' : ' (Live)'}
                </div>
              )}
            </div>
          </div>
        )}
      </SideDrawer>
    </div>
  );
}
