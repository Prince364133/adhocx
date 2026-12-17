'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import type { FleetTripDetailDto } from '@adhocx/contracts';
import {
  ArrowLeft,
  Building2,
  Car,
  Clock,
  IndianRupee,
  MapPin,
  ShieldCheck,
  User,
} from 'lucide-react';
import { fleetApi } from '../../../../portals/fleet/lib/api/client';
import { TablePageSkeleton } from '../../../../portals/fleet/components/common/Skeletons';
import { EmptyState, ErrorState, StatusBadge } from '../../../../portals/fleet/components/common/StatePrimitives';
import { TripRouteMap } from '../../../../portals/fleet/components/common/TripRouteMap';

function formatINR(value: number): string {
  return `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function FleetTripDetailInner() {
  const params = useParams();
  const searchParams = useSearchParams();
  const tripId = String(params?.tripId || '');
  const sourceParam = searchParams.get('source') as 'ON_DEMAND' | 'CORPORATE_ETS' | null;

  const [detail, setDetail] = useState<FleetTripDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTrip = useCallback(async () => {
    if (!tripId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.getTripDetail(tripId, sourceParam || undefined);
      setDetail(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load trip details.');
    } finally {
      setLoading(false);
    }
  }, [tripId, sourceParam]);

  useEffect(() => {
    void loadTrip();
  }, [loadTrip]);

  if (loading) return <TablePageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={loadTrip} />;
  if (!detail) return <EmptyState title="Trip Not Found" description="This trip does not belong to your fleet." />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
          Migrated View: Fleet Portal — Trip Detail (/trips/[tripId])
        </span>
        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          Source: apps/fleet/src/app/trips/[tripId]/page.tsx
        </span>
      </div>

      <div className="fleet-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          <div style={{ display: 'flex', gap: '0.9rem', alignItems: 'center' }}>
            <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: 600, color: 'var(--brand-primary)', textDecoration: 'none' }}>
              <ArrowLeft size={14} />
              <span>Hub Launcher</span>
            </Link>
            <Link href={`/drivers/fleet/${detail.driver.id}`} style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textDecoration: 'none' }}>
              Driver: {detail.driver.fullName}
            </Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
              Trip #{detail.id.slice(0, 8)}
            </h1>
            <StatusBadge status={detail.status} />
            <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '4px', background: detail.source === 'CORPORATE_ETS' ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)', color: detail.source === 'CORPORATE_ETS' ? '#3b82f6' : '#10b981' }}>
              {detail.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}
            </span>
            {detail.otpVerified && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.72rem', fontWeight: 700, color: '#10b981' }}>
                <ShieldCheck size={13} /> OTP Verified
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '0.9rem' }}>
        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.92rem' }}>
              <MapPin size={16} color="var(--brand-primary)" />
              <span>Route Map &amp; Stops</span>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              {detail.route.distanceKm != null ? `${detail.route.distanceKm} km` : 'Distance N/A'}
              {detail.route.durationMinutes != null ? ` · ${detail.route.durationMinutes} min` : ''}
            </div>
          </div>

          <TripRouteMap
            pickup={{
              address: detail.route.pickupAddress,
              lat: detail.route.pickupLat,
              lng: detail.route.pickupLng,
            }}
            drop={{
              address: detail.route.dropAddress,
              lat: detail.route.dropLat,
              lng: detail.route.dropLng,
            }}
            stops={detail.route.stops || []}
            distanceKm={detail.route.distanceKm}
            durationMinutes={detail.route.durationMinutes}
            height={300}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.8rem' }}>
            <div><strong>Pickup:</strong> {detail.route.pickupAddress}</div>
            <div><strong>Drop:</strong> {detail.route.dropAddress}</div>
          </div>
        </div>

        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.92rem' }}>
            <IndianRupee size={16} color="#10b981" />
            <span>Financial Attribution (Money From This Trip)</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.84rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Base Fare / Route Fare</span>
              <strong>{formatINR(detail.financials.baseFare)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Toll Charges</span>
              <strong>{formatINR(detail.financials.tollCharges)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Parking Charges</span>
              <strong>{formatINR(detail.financials.parkingCharges)}</strong>
            </div>
            {detail.financials.approachBonus > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Approach Bonus</span>
                <strong>{formatINR(detail.financials.approachBonus)}</strong>
              </div>
            )}
            {detail.financials.escortFee > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Escort Fee</span>
                <strong>{formatINR(detail.financials.escortFee)}</strong>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '0.55rem', borderTop: '1px solid var(--border-subtle)', fontSize: '1rem' }}>
              <span style={{ fontWeight: 700 }}>Net Fleet Earnings</span>
              <strong style={{ color: '#10b981' }}>{formatINR(detail.financials.netFleetEarnings)}</strong>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Settlement Status: <strong>{detail.financials.payoutStatus || 'FLEET_MANAGED'}</strong>
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.9rem' }}>
        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem' }}>
            <Building2 size={15} color="var(--brand-primary)" />
            <span>Client / Customer Details</span>
          </div>
          <div><strong>Name:</strong> {detail.customer.name}</div>
          {detail.customer.organization && <div><strong>Organization:</strong> {detail.customer.organization}</div>}
          {detail.customer.officeName && <div><strong>Office:</strong> {detail.customer.officeName}</div>}
          {detail.customer.passengerCount != null && <div><strong>Passengers:</strong> {detail.customer.passengerCount}</div>}
          {detail.customer.phoneMasked && <div><strong>Contact:</strong> {detail.customer.phoneMasked}</div>}
        </div>

        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem' }}>
            <User size={15} color="var(--brand-primary)" />
            <span>Assigned Driver &amp; Vehicle</span>
          </div>
          <div>
            <strong>Driver:</strong>{' '}
            <Link href={`/drivers/fleet/${detail.driver.id}`} style={{ color: 'var(--brand-primary)', fontWeight: 700 }}>
              {detail.driver.fullName}
            </Link>
          </div>
          <div><strong>Phone:</strong> {detail.driver.phone || '—'}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Car size={14} color="var(--text-muted)" />
            <span>{[detail.driver.vehiclePlate, detail.driver.vehicleType, detail.driver.vehicleModel].filter(Boolean).join(' · ') || '—'}</span>
          </div>
        </div>

        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem' }}>
            <Clock size={15} color="var(--brand-primary)" />
            <span>Timestamps &amp; Timeline</span>
          </div>
          <div><strong>Created:</strong> {new Date(detail.timestamps.createdAt).toLocaleString('en-IN')}</div>
          {detail.timestamps.startedAt && <div><strong>Started:</strong> {new Date(detail.timestamps.startedAt).toLocaleString('en-IN')}</div>}
          {detail.timestamps.completedAt && <div><strong>Completed:</strong> {new Date(detail.timestamps.completedAt).toLocaleString('en-IN')}</div>}
          {detail.events.slice(0, 6).map((ev) => (
            <div key={ev.id} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', borderLeft: '2px solid var(--brand-primary)', paddingLeft: '0.5rem' }}>
              <strong>{ev.type}:</strong> {ev.message}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function HubFleetTripDetailPage() {
  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <FleetTripDetailInner />
    </Suspense>
  );
}
