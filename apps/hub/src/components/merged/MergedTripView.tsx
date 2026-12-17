'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { FleetTripDetailDto } from '@adhocx/contracts';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Car,
  CheckCircle,
  CheckCircle2,
  Clock,
  DollarSign,
  FileText,
  IndianRupee,
  MapPin,
  Navigation,
  Phone,
  Radio,
  Route,
  ShieldCheck,
  Star,
  Store,
  Timer,
  TrendingUp,
  User,
  XCircle,
} from 'lucide-react';
import { PortalSectionGate } from './PortalSectionGate';
import { adminApi } from '../../portals/admin/lib/api/client';
import type { AdminTripLifecycleDetail } from '../../portals/admin/lib/api/types';
import { Button, FeedbackBanner, StatusBadge as AdminStatusBadge } from '../../portals/admin/components/common';
import { fleetApi } from '../../portals/fleet/lib/api/client';
import { TablePageSkeleton } from '../../portals/fleet/components/common/Skeletons';
import { EmptyState as FleetEmptyState, ErrorState as FleetErrorState, StatusBadge as FleetStatusBadge } from '../../portals/fleet/components/common/StatePrimitives';
import { TripRouteMap } from '../../portals/fleet/components/common/TripRouteMap';
import { ToastProvider as OpsToastProvider } from '../../portals/ops/components/common/ToastProvider';
import { OpsRouteDetailView } from '../../portals/ops/components/routes/OpsRouteDetailView';
import { CorporateHubProvider } from '../../portals/corporate/CorporateHubProvider';
import { CorporateRouteDetailView } from '../../portals/corporate/components/routes/CorporateRouteDetailView';
import { LazyGoogleRouteMap } from '../../portals/corporate/components/maps/LazyGoogleRouteMap';
import { apiRequest } from '../../portals/corporate/lib/api/client';
import { routesApi, tripsApi } from '../../portals/corporate/lib/api/corporate';
import { useSession } from '../../portals/corporate/lib/auth/SessionContext';
import type { BookingRequestItem, CorporateRoute, CustomBookingListItem, RouteTracking } from '../../portals/corporate/lib/api/types';

export const DEFAULT_SHOWCASE_TRIP_ID = '22222222-2222-4222-8222-222222220101';
export const DEFAULT_SHOWCASE_ROUTE_ID = '33333333-3333-4333-8333-333333330101';
export const DEFAULT_SHOWCASE_BOOKING_ID = '44444444-4444-4444-8444-444444440101';

function formatINR(val?: number | null) {
  if (val == null || !Number.isFinite(val)) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);
}

// ─────────────────────────────────────────────────────────────────────────────
// Section 1: Admin Trip Lifecycle
// ─────────────────────────────────────────────────────────────────────────────
function AdminTripLifecycleSection({ tripId }: { tripId: string }) {
  const [detail, setDetail] = useState<AdminTripLifecycleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!tripId) return;
    setLoading(true);
    setError(null);
    try {
      setDetail(await adminApi.getTripLifecycleDetail(tripId));
    } catch (err: any) {
      setError(err?.message || 'Failed to load Admin trip lifecycle.');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  if (loading) return <div className="card p-6 text-sm text-muted">Loading Admin trip lifecycle, dispatch offers, and economics...</div>;
  if (error) return <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} action={<Button variant="outline" size="sm" onClick={() => void loadDetail()}>Retry</Button>} />;
  if (!detail) return <div className="card p-6 text-sm text-muted">No trip lifecycle detail available for {tripId}.</div>;

  return (
    <div className="flex flex-col gap-4">
      <div className="p-4 rounded-md bg-card-elevated border border-subtle flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-3">
            <h3 className="m-0 text-lg font-bold text-primary">Trip #{detail.id.slice(0, 8).toUpperCase()} Lifecycle</h3>
            <AdminStatusBadge status={detail.status} />
          </div>
          <div className="text-xs text-muted flex items-center gap-2">
            <Radio size={13} className="text-brand" />
            <span>{detail.telemetryPointCount} GPS breadcrumbs logged</span>
          </div>
        </div>
        <div className="text-xs text-muted">{detail.vehicleType} · Reporting {new Date(detail.reportingTime).toLocaleString('en-IN')}</div>
        <div className="flex items-start gap-2 text-xs text-secondary mt-1">
          <MapPin size={14} className="text-brand flex-shrink-0" style={{ marginTop: '2px' }} />
          <span><strong className="text-primary">{detail.pickupAddress}</strong> → <strong className="text-primary">{detail.dropAddress}</strong></span>
        </div>
        {detail.selectedRouteSummary && (
          <div className="text-xs text-muted">
            Route: {detail.selectedRouteSummary}
            {detail.selectedRouteDistanceM ? ` (${(detail.selectedRouteDistanceM / 1000).toFixed(1)} km)` : ''}
          </div>
        )}
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        <div className="p-3.5 rounded-md bg-card border border-subtle flex flex-col gap-1">
          <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5">
            {detail.bookedBy.kind === 'CORPORATE' ? <Building2 size={13} className="text-brand" /> : <Store size={13} className="text-brand" />}
            <span>Booked By ({detail.bookedBy.kind})</span>
          </div>
          <div className="text-sm font-bold text-primary">{detail.bookedBy.name}</div>
          <div className="text-xs text-secondary">{detail.bookedBy.phone || 'No phone'}{detail.bookedBy.corporateCode ? ` · ${detail.bookedBy.corporateCode}` : ''}</div>
        </div>
        <div className="p-3.5 rounded-md bg-card border border-subtle flex flex-col gap-1">
          <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5">
            <Car size={13} className="text-brand" />
            <span>Assigned Driver &amp; Vehicle</span>
          </div>
          <div className="text-sm font-bold text-primary">
            {detail.driver.id ? <Link href={`/drivers/${detail.driver.id}`} style={{ color: 'var(--brand-primary)', textDecoration: 'none' }}>{detail.driver.fullName}</Link> : detail.driver.fullName}
            {detail.driver.averageRating ? ` (${detail.driver.averageRating.toFixed(1)} ★)` : ''}
          </div>
          <div className="text-xs text-secondary">{detail.driver.phone || '—'} · {detail.driver.vehiclePlate || 'No plate'}{detail.driver.fleetName ? ` · Fleet: ${detail.driver.fleetName}` : ''}</div>
        </div>
      </div>

      <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-3">
        <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-2">
          <IndianRupee size={13} className="text-brand" />
          <span>Dual-Sided Unit Economics &amp; Margin</span>
        </div>
        <div className="grid gap-3 text-xs" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
            <div className="text-muted">User / Client Expense</div>
            <div className="text-base font-bold text-primary mt-0.5">{formatINR(detail.economics.customerExpenseInr)}</div>
          </div>
          <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
            <div className="text-muted">Driver Total Earning</div>
            <div className="text-base font-bold text-success mt-0.5">{formatINR(detail.economics.driverTotalEarningInr)}</div>
            <div className="text-muted" style={{ fontSize: '0.68rem' }}>Base {formatINR(detail.economics.driverBaseInr)} + Toll {formatINR(detail.economics.driverTollInr)} + Park {formatINR(detail.economics.driverParkingInr)}</div>
          </div>
          <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
            <div className="text-muted">Net Platform Spread</div>
            <div className={`text-base font-bold mt-0.5 ${detail.economics.netPlatformSpreadInr >= 0 ? 'text-brand' : 'text-danger'}`}>{formatINR(detail.economics.netPlatformSpreadInr)}</div>
            <div className="text-muted" style={{ fontSize: '0.68rem' }}>{detail.economics.marginPct}% margin</div>
          </div>
        </div>
      </div>

      <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2.5">
        <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-2">
          <Clock size={13} className="text-brand" />
          <span>Lifecycle Cycle Times</span>
        </div>
        <div className="grid gap-2 text-xs" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))' }}>
          {[
            { label: 'Dispatch Wait', val: detail.durations.dispatchWaitMinutes },
            { label: 'Arrival Delay', val: detail.durations.arrivalDelayMinutes ?? null },
            { label: 'Pickup Wait', val: detail.durations.pickupWaitMinutes },
            { label: 'In-Transit', val: detail.durations.inTransitMinutes },
            { label: 'Total Cycle', val: detail.durations.totalLifecycleMinutes },
          ].map((d) => (
            <div key={d.label} className="p-2 rounded-sm bg-card-elevated border border-subtle">
              <div className="text-muted">{d.label}</div>
              <div className="font-bold text-primary text-sm tabular-nums">{d.val != null ? `${d.val} min` : '—'}</div>
            </div>
          ))}
        </div>
        {detail.actuals && (
          <div className="flex flex-wrap gap-3 text-xs text-secondary pt-1 border-t border-subtle">
            {detail.actuals.actualDistanceM != null && <span>Actual Distance: <strong className="text-primary">{(detail.actuals.actualDistanceM / 1000).toFixed(2)} km</strong></span>}
            {detail.actuals.waitTimeSeconds != null && <span>Wait Time: <strong className="text-primary">{Math.round(detail.actuals.waitTimeSeconds / 60)} min</strong></span>}
            {detail.actuals.otpVerifiedAt && <span>OTP Verified: <strong className="text-success">{new Date(detail.actuals.otpVerifiedAt).toLocaleTimeString('en-IN')}</strong></span>}
            {detail.actuals.cancellationReason && <span>Cancel Reason: <strong className="text-danger">{detail.actuals.cancellationReason}</strong></span>}
          </div>
        )}
      </div>

      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2.5">
          <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">End-to-End Stage Timeline</div>
          <div className="flex flex-col gap-2">
            {detail.timeline.map((step, idx) => (
              <div key={`${step.stage}-${idx}`} className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs">
                <div><div className="font-semibold text-primary">{step.label}</div><div className="text-muted">{step.detail}</div></div>
                <span className="text-mono text-secondary flex-shrink-0">{new Date(step.timestamp).toLocaleString('en-IN')}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2.5">
          <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">Dispatch Offers History ({detail.offers.length})</div>
          {detail.offers.length === 0 ? (
            <div className="text-xs text-muted">No individual driver offers recorded.</div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {detail.offers.map((off) => (
                <div key={off.id} className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-primary">Wave {off.waveNumber} · {off.driverName}</span>
                    <div className="text-muted">Offered {formatINR(off.offeredRate)}{off.distanceKm != null ? ` · ${off.distanceKm.toFixed(1)} km` : ''}{off.etaMinutes != null ? ` · ${off.etaMinutes} min ETA` : ''}{off.declineReason ? ` · Declined: ${off.declineReason}` : ''}</div>
                  </div>
                  <AdminStatusBadge status={off.status} size="sm" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {detail.dispatchWaves && detail.dispatchWaves.length > 0 && (
        <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
          <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">Dispatch Expansion Waves ({detail.dispatchWaves.length})</div>
          <div className="flex flex-col gap-1.5">
            {detail.dispatchWaves.map((w) => (
              <div key={w.id} className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs">
                <div><span className="font-semibold text-primary">Wave #{w.waveNumber}</span><span className="text-muted ml-2 tabular-nums">Radius {w.radiusKm ?? '—'} km · {w.candidatesFound} candidates · {w.offersSent} sent</span></div>
                <AdminStatusBadge status={w.outcome || 'COMPLETED'} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}

      {detail.events && detail.events.length > 0 && (
        <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
          <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">Trip Events Feed ({detail.events.length})</div>
          <div className="flex flex-col gap-1.5">
            {detail.events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-2 text-xs border-b border-subtle pb-1">
                <AdminStatusBadge status={ev.eventType} size="sm" />
                <span className="text-mono text-muted tabular-nums">{new Date(ev.createdAt).toLocaleString('en-IN')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {detail.reviews.length > 0 && (
        <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
          <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5">
            <Star size={13} color="var(--color-warning)" />
            <span>Post-Trip Rating &amp; Feedback</span>
          </div>
          {detail.reviews.map((rev) => (
            <div key={rev.id} className="text-xs text-secondary"><strong className="text-primary">{rev.rating} / 5 ★</strong> by {rev.reviewerName}{rev.feedback ? ` — "${rev.feedback}"` : ''}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section 2 & 3: Fleet Trip Detail (On-Demand + Corporate ETS)
// ─────────────────────────────────────────────────────────────────────────────
function FleetTripSection({ id, source }: { id: string; source: 'ON_DEMAND' | 'CORPORATE_ETS' }) {
  const [detail, setDetail] = useState<FleetTripDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTrip = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      setDetail(await fleetApi.getTripDetail(id, source));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load Fleet trip details.');
    } finally {
      setLoading(false);
    }
  }, [id, source]);

  useEffect(() => {
    void loadTrip();
  }, [loadTrip]);

  if (loading) return <TablePageSkeleton />;
  if (error) return <FleetErrorState message={error} onRetry={loadTrip} />;
  if (!detail) return <FleetEmptyState title="Trip Not Found" description={`No ${source} trip found for ID ${id}.`} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div className="fleet-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>Trip #{detail.id.slice(0, 8)}</h3>
            <FleetStatusBadge status={detail.status} />
            <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '4px', background: detail.source === 'CORPORATE_ETS' ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)', color: detail.source === 'CORPORATE_ETS' ? '#3b82f6' : '#10b981' }}>
              {detail.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}
            </span>
            {detail.otpVerified && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.72rem', fontWeight: 700, color: '#10b981' }}><ShieldCheck size={13} /> OTP Verified</span>}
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
            pickup={{ address: detail.route.pickupAddress, lat: detail.route.pickupLat, lng: detail.route.pickupLng }}
            drop={{ address: detail.route.dropAddress, lat: detail.route.dropLat, lng: detail.route.dropLng }}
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
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Base Fare / Route Fare</span><strong>{formatINR(detail.financials.baseFare)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Toll Charges</span><strong>{formatINR(detail.financials.tollCharges)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Parking Charges</span><strong>{formatINR(detail.financials.parkingCharges)}</strong></div>
            {detail.financials.approachBonus > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Approach Bonus</span><strong>{formatINR(detail.financials.approachBonus)}</strong></div>}
            {detail.financials.escortFee > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Escort Fee</span><strong>{formatINR(detail.financials.escortFee)}</strong></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '0.55rem', borderTop: '1px solid var(--border-subtle)', fontSize: '1rem' }}>
              <span style={{ fontWeight: 700 }}>Net Fleet Earnings</span>
              <strong style={{ color: '#10b981' }}>{formatINR(detail.financials.netFleetEarnings)}</strong>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Settlement Status: <strong>{detail.financials.payoutStatus || 'FLEET_MANAGED'}</strong></div>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.9rem' }}>
        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem' }}><Building2 size={15} color="var(--brand-primary)" /><span>Client / Customer Details</span></div>
          <div><strong>Name:</strong> {detail.customer.name}</div>
          {detail.customer.organization && <div><strong>Organization:</strong> {detail.customer.organization}</div>}
          {detail.customer.officeName && <div><strong>Office:</strong> {detail.customer.officeName}</div>}
          {detail.customer.passengerCount != null && <div><strong>Passengers:</strong> {detail.customer.passengerCount}</div>}
          {detail.customer.phoneMasked && <div><strong>Contact:</strong> {detail.customer.phoneMasked}</div>}
        </div>
        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem' }}><User size={15} color="var(--brand-primary)" /><span>Assigned Driver &amp; Vehicle</span></div>
          <div><strong>Driver:</strong> <Link href={`/drivers/${detail.driver.id}`} style={{ color: 'var(--brand-primary)', fontWeight: 700 }}>{detail.driver.fullName}</Link></div>
          <div><strong>Phone:</strong> {detail.driver.phone || '—'}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}><Car size={14} color="var(--text-muted)" /><span>{[detail.driver.vehiclePlate, detail.driver.vehicleType, detail.driver.vehicleModel].filter(Boolean).join(' · ') || '—'}</span></div>
        </div>
        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem' }}><Clock size={15} color="var(--brand-primary)" /><span>Timestamps &amp; Timeline</span></div>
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

// ─────────────────────────────────────────────────────────────────────────────
// Section 6: Corporate Custom Booking Trip (ALL 8 Tabs Expanded Simultaneously)
// ─────────────────────────────────────────────────────────────────────────────
function CorporateCustomAllSections({ tripId }: { tripId: string }) {
  const [tripDetails, setTripDetails] = useState<any>(null);
  const [bookingDetails, setBookingDetails] = useState<CustomBookingListItem | null>(null);
  const [tracking, setTracking] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const tripData = await apiRequest<any>(`/trips/${tripId}`);
        if (!active) return;
        setTripDetails(tripData);
        try {
          const trackingData = await apiRequest<any>(`/corporate/trips/routes/${tripId}/tracking`);
          if (active) setTracking(trackingData);
        } catch {
          // tracking optional
        }
        try {
          const bookingsResponse = await apiRequest<{ items: CustomBookingListItem[] }>('/corporate/custom-bookings/bookings?limit=100');
          const booking = bookingsResponse.items?.find((b) => b.drivers?.some((d: any) => d.tripId === tripId));
          if (active && booking) setBookingDetails(booking);
        } catch {
          // optional
        }
      } catch (err: any) {
        if (active) setError(err?.message || 'Failed to load custom booking trip.');
      } finally {
        if (active) setLoading(false);
      }
    }
    if (tripId) void load();
    return () => { active = false; };
  }, [tripId]);

  if (loading) return <div className="surface-card" style={{ padding: 24 }}>Loading Corporate Custom Booking Trip...</div>;
  if (error) return <div className="surface-card" style={{ padding: 24, color: 'var(--color-danger)' }}><AlertCircle size={18} style={{ verticalAlign: 'middle', marginRight: 8 }} />{error}</div>;
  if (!tripDetails) return <div className="surface-card" style={{ padding: 24 }}>Trip not found.</div>;

  const driverName = tripDetails.driverName || tripDetails.driver?.fullName || bookingDetails?.drivers?.[0]?.driverName || 'Unknown Driver';
  const driverPhone = tripDetails.driverPhone || tripDetails.driver?.phone || bookingDetails?.drivers?.[0]?.driverPhone || '—';
  const vehiclePlate = tripDetails.vehiclePlate || tripDetails.driver?.vehiclePlate || bookingDetails?.drivers?.[0]?.vehiclePlate || '—';
  const vehicleModel = tripDetails.vehicleModel || tripDetails.driver?.vehicleModel || '—';
  const vehicleType = tripDetails.driver?.vehicleType || tripDetails.requirement?.vehicleType || '—';
  const pickupAddress = tripDetails.pickupAddress || tripDetails.requirement?.pickupAddress || bookingDetails?.pickupAddress || '—';
  const dropAddress = tripDetails.dropAddress || tripDetails.requirement?.dropAddress || bookingDetails?.dropAddress || '—';
  const status = tripDetails.status || bookingDetails?.status || 'UNKNOWN';
  const distanceKm = tripDetails.actualDistance ? (tripDetails.actualDistance / 1000).toFixed(1) : tripDetails.requirement?.distanceKm ? tripDetails.requirement.distanceKm.toFixed(1) : '—';
  const fareAmount = tripDetails.fareAmount ? `₹${Number(tripDetails.fareAmount).toFixed(2)}` : '—';
  const pickupLat = tripDetails.pickupLatitude || tripDetails.requirement?.pickupLat || 0;
  const pickupLng = tripDetails.pickupLongitude || tripDetails.requirement?.pickupLng || 0;
  const dropLat = tripDetails.dropLatitude || tripDetails.requirement?.dropLat || 0;
  const dropLng = tripDetails.dropLongitude || tripDetails.requirement?.dropLng || 0;
  const tripDuration = tripDetails.startedAt && tripDetails.completedAt ? Math.round((new Date(tripDetails.completedAt).getTime() - new Date(tripDetails.startedAt).getTime()) / 60000) : null;
  const currentLocation = tracking?.position || tripDetails.currentLocation;
  const gpsState = tracking?.gpsState || (tripDetails.currentLocation ? 'LIVE' : 'OFFLINE');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Overview */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        <div className="surface-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}><FileText size={18} color="#5728B2" /><h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Overview · Trip Summary</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Trip ID</span><strong>{tripId}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Status</span><strong style={{ color: '#5728B2' }}>{status}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Distance</span><strong>{distanceKm} km</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Fare</span><strong style={{ color: '#5728B2' }}>{fareAmount}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: 'var(--text-secondary)' }}>Duration</span><strong>{tripDuration ? `${tripDuration} min` : '—'}</strong></div>
          </div>
        </div>

        <div className="surface-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}><CheckCircle size={18} color="#16A34A" /><h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Current Status</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
            <strong>{status}</strong>
            {tripDetails.startedAt && <div>Started: {new Date(tripDetails.startedAt).toLocaleString()}</div>}
            {tripDetails.completedAt && <div>Completed: {new Date(tripDetails.completedAt).toLocaleString()}</div>}
            {tripDetails.estimatedArrival && <div>ETA: {new Date(tripDetails.estimatedArrival).toLocaleTimeString()}</div>}
          </div>
        </div>
      </div>

      {/* Live Map */}
      <div className="surface-card" style={{ padding: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
          <span style={{ fontSize: '14px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}><Navigation size={15} color="#5728B2" />Live Map (Custom Booking)</span>
          <span style={{ fontSize: '12px', fontWeight: 600 }}>GPS: {gpsState}</span>
        </div>
        <LazyGoogleRouteMap
          height={340}
          office={null}
          stops={[
            { id: 'pickup', stopSequence: 1, stopType: 'PICKUP', employeeName: null, employeePhone: null, addressText: pickupAddress, lat: pickupLat, lng: pickupLng, plannedEta: null, dwellBufferSeconds: null, status: 'PENDING' },
            { id: 'drop', stopSequence: 2, stopType: 'DROP', employeeName: null, employeePhone: null, addressText: dropAddress, lat: dropLat, lng: dropLng, plannedEta: null, dwellBufferSeconds: null, status: 'PENDING' },
          ]}
          livePosition={currentLocation ? { lat: currentLocation.lat, lng: currentLocation.lng, recordedAt: currentLocation.recordedAt, gpsState } : null}
        />
      </div>

      {/* Driver + Vehicle + Route Pickup/Drop */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
        <div className="surface-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}><User size={18} color="#5728B2" /><h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Driver Details</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
            <div><strong>Name:</strong> {driverName}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Phone size={12} />{driverPhone}</div>
            <div><strong>Rating:</strong> {tripDetails.driver?.rating ? `★ ${tripDetails.driver.rating.toFixed(1)}` : '—'}</div>
            <div><strong>Trust Score:</strong> {tripDetails.driver?.trustScore ? `${tripDetails.driver.trustScore}%` : '—'}</div>
            <div><strong>Total Trips:</strong> {tripDetails.driver?.totalTrips || '—'}</div>
          </div>
        </div>

        <div className="surface-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}><Car size={18} color="#5728B2" /><h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Vehicle Details</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
            <div><strong>Plate:</strong> {vehiclePlate}</div>
            <div><strong>Model:</strong> {vehicleModel}</div>
            <div><strong>Type:</strong> {vehicleType}</div>
            <div><strong>Capacity:</strong> {tripDetails.requirement?.quantity || '—'} passengers</div>
          </div>
        </div>

        <div className="surface-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}><MapPin size={18} color="#16A34A" /><h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Route Pickup &amp; Drop</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
            <div><strong>Pickup:</strong> {pickupAddress}</div>
            <div><strong>Drop:</strong> {dropAddress}</div>
            <div><strong>Est. Distance:</strong> {distanceKm} km</div>
          </div>
        </div>
      </div>

      {/* Statistics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
        <div className="surface-card" style={{ padding: '14px' }}><div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}><Route size={15} color="#5728B2" />Distance</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{distanceKm} km</div></div>
        <div className="surface-card" style={{ padding: '14px' }}><div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}><Timer size={15} color="#5728B2" />Duration</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{tripDuration ? `${tripDuration} min` : '—'}</div></div>
        <div className="surface-card" style={{ padding: '14px' }}><div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}><DollarSign size={15} color="#5728B2" />Fare</div><div style={{ fontSize: 20, fontWeight: 800, color: '#5728B2', marginTop: 4 }}>{fareAmount}</div></div>
        <div className="surface-card" style={{ padding: '14px' }}><div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}><TrendingUp size={15} color="#5728B2" />Rating</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{tripDetails.driver?.rating ? `★ ${tripDetails.driver.rating.toFixed(1)}` : '—'}</div></div>
      </div>

      {/* Timeline + Exceptions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        <div className="surface-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}><Clock size={18} color="#5728B2" /><h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Trip Timeline</h3></div>
          {tripDetails.events?.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {tripDetails.events.map((ev: any, idx: number) => (
                <div key={ev.id || idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                  <strong>{String(ev.type || ev.eventType || '').replace(/_/g, ' ')}</strong>
                  <span style={{ color: 'var(--text-secondary)' }}>{new Date(ev.timestamp || ev.createdAt).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          ) : <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No timeline events.</div>}
        </div>

        <div className="surface-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}><AlertTriangle size={18} color="#D97706" /><h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Exceptional Situations</h3></div>
          {tripDetails.exceptions?.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {tripDetails.exceptions.map((ex: any) => (
                <div key={ex.id} style={{ padding: 10, borderRadius: 8, background: '#FEF3C7', fontSize: 12 }}>
                  <strong>{ex.type}</strong> ({ex.severity}) — {ex.description}
                </div>
              ))}
            </div>
          ) : <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No exceptional situations reported for this trip.</div>}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section 7: Corporate Live Trips Tracker (All Info/Employees/Timeline Visible)
// ─────────────────────────────────────────────────────────────────────────────
function CorporateLiveAllSections({ routeId }: { routeId: string }) {
  const session = useSession();
  const [routes, setRoutes] = useState<CorporateRoute[]>([]);
  const [scheduledRoutes, setScheduledRoutes] = useState<CorporateRoute[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<CorporateRoute | null>(null);
  const [tracking, setTracking] = useState<RouteTracking | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      routesApi.list(session.tenantId || undefined, { status: 'IN_TRANSIT' }),
      routesApi.list(session.tenantId || undefined, { limit: 50 }),
    ])
      .then(([activeData, allData]) => {
        const activeList = Array.isArray(activeData) ? activeData : [];
        const allList = Array.isArray(allData) ? allData : [];
        setRoutes(activeList);
        setScheduledRoutes(allList);
        const match =
          activeList.find((r) => r.id === routeId) ||
          allList.find((r) => r.id === routeId) ||
          activeList[0] ||
          allList[0] ||
          null;
        setSelectedRoute(match);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [routeId, session.tenantId]);

  useEffect(() => {
    if (!selectedRoute?.id) return;
    routesApi.tracking(selectedRoute.id).then(setTracking).catch(() => setTracking(null));
  }, [selectedRoute?.id]);

  if (loading) return <div className="surface-card" style={{ padding: 24 }}>Loading Corporate Live Trip Tracker...</div>;
  if (!selectedRoute) return <div className="surface-card" style={{ padding: 24 }}>No corporate routes available to display.</div>;

  const stops = selectedRoute.stops || [];
  const mapStops = stops.map((stop) => ({
    id: stop.id,
    stopSequence: stop.stopSequence,
    stopType: stop.stopType,
    employeeName: stop.employee?.fullName ?? null,
    employeePhone: stop.employee?.phoneNumber ?? null,
    addressText: stop.addressText ?? stop.address ?? null,
    lat: Number(stop.latitude),
    lng: Number(stop.longitude),
    plannedEta: stop.plannedEta,
    dwellBufferSeconds: stop.dwellBufferSeconds,
    status: stop.status,
  }));
  const distanceKm = selectedRoute.estDistanceMeters ? (selectedRoute.estDistanceMeters / 1000).toFixed(1) : '—';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
            Live Trip — {selectedRoute.vehicle?.licensePlate || selectedRoute.vehicle?.registrationNumber || selectedRoute.id.slice(0, 8)} ({selectedRoute.status})
          </h3>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            Driver: {selectedRoute.driver?.fullName || selectedRoute.driver?.name || '—'} · Distance: {distanceKm} km · {selectedRoute.assignedPassengerCount}/{selectedRoute.maxCapacity} seats
          </div>
        </div>
        {(routes.length > 0 || scheduledRoutes.length > 0) && (
          <select
            value={selectedRoute.id}
            onChange={(e) => {
              const target = [...routes, ...scheduledRoutes].find((r) => r.id === e.target.value);
              if (target) setSelectedRoute(target);
            }}
            className="fleet-select"
            style={{ width: 'auto', fontSize: '12px' }}
          >
            {[...routes, ...scheduledRoutes.filter((s) => !routes.some((r) => r.id === s.id))].slice(0, 20).map((r) => (
              <option key={r.id} value={r.id}>{r.id.slice(0, 8)} · {r.shiftTime} · {r.status}</option>
            ))}
          </select>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
        <div className="surface-card" style={{ padding: '14px' }}>
          <LazyGoogleRouteMap
            height={320}
            office={selectedRoute.office ? { name: selectedRoute.office.name || 'Office', lat: Number(selectedRoute.office.latitude), lng: Number(selectedRoute.office.longitude) } : null}
            stops={mapStops}
            livePosition={tracking?.position ? { lat: tracking.position.lat, lng: tracking.position.lng, recordedAt: tracking.position.recordedAt, gpsState: tracking.gpsState } : null}
          />
        </div>

        <div className="surface-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>Waypoints &amp; Passengers ({stops.length})</h4>
          {stops.map((stop, idx) => (
            <div key={stop.id || idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '8px 10px', borderRadius: 8, background: 'var(--bg-surface-muted)' }}>
              <div>
                <strong>#{stop.stopSequence || idx + 1} · {stop.employee?.fullName || (stop as any).employeeName || stop.stopType}</strong>
                <div style={{ color: 'var(--text-secondary)', fontSize: '11px' }}>{stop.addressText || stop.address || '—'}</div>
              </div>
              <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: '#DCFCE7', color: '#16A34A' }}>{stop.status}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section 8: Corporate Booking Request Detail
// ─────────────────────────────────────────────────────────────────────────────
function CorporateBookingSection({ bookingId }: { bookingId: string }) {
  const { tenantId } = useSession();
  const [booking, setBooking] = useState<BookingRequestItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) { setLoading(false); return; }
    setLoading(true);
    tripsApi
      .requests({ tenantId })
      .then((res) => {
        const items = res?.items || [];
        setBooking(items.find((i) => i.id === bookingId) ?? items[0] ?? null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load booking request.'))
      .finally(() => setLoading(false));
  }, [tenantId, bookingId]);

  if (loading) return <div className="surface-card" style={{ padding: 24 }}>Loading Booking Request...</div>;
  if (error) return <div className="surface-card" style={{ padding: 24, color: 'var(--color-danger)' }}>{error}</div>;
  if (!booking) return <div className="surface-card" style={{ padding: 24 }}>Booking request {bookingId} not found for current tenant.</div>;

  return (
    <div className="surface-card" style={{ padding: '20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
      <div>
        <div style={{ fontSize: '16px', fontWeight: 800 }}>Booking #{booking.id.slice(0, 8)} · {booking.status}</div>
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: 6 }}>
          <div><strong>Employee:</strong> {booking.employee?.fullName || '—'} ({booking.employee?.employeeCode || '—'})</div>
          <div><strong>Office:</strong> {booking.roster?.office?.name || '—'}</div>
          <div><strong>Shift:</strong> {booking.scheduledDate} {booking.shiftTime} ({booking.direction})</div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'flex-end' }}>
        <span style={{ fontSize: '12px', fontWeight: 700, padding: '4px 10px', borderRadius: '9999px', background: 'var(--color-success-bg)', color: 'var(--color-success)' }}>{booking.status}</span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Unified All-In-One Trip & Route Page
// ─────────────────────────────────────────────────────────────────────────────
export function MergedTripView({
  initialTripId,
  initialRouteId,
  initialBookingId,
}: {
  initialTripId?: string;
  initialRouteId?: string;
  initialBookingId?: string;
}) {
  const router = useRouter();
  const [tripId, setTripId] = useState(initialTripId || DEFAULT_SHOWCASE_TRIP_ID);
  const [routeId, setRouteId] = useState(initialRouteId || DEFAULT_SHOWCASE_ROUTE_ID);
  const [bookingId, setBookingId] = useState(initialBookingId || DEFAULT_SHOWCASE_BOOKING_ID);

  const [tripInput, setTripInput] = useState(tripId);
  const [routeInput, setRouteInput] = useState(routeId);
  const [bookingInput, setBookingInput] = useState(bookingId);

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const t = tripInput.trim() || DEFAULT_SHOWCASE_TRIP_ID;
    const r = routeInput.trim() || DEFAULT_SHOWCASE_ROUTE_ID;
    const b = bookingInput.trim() || DEFAULT_SHOWCASE_BOOKING_ID;
    setTripId(t);
    setRouteId(r);
    setBookingId(b);
    router.replace(`/trips/${encodeURIComponent(t)}?routeId=${encodeURIComponent(r)}&bookingId=${encodeURIComponent(b)}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      {/* Sticky Control & Jump Bar */}
      <div
        className="fleet-card"
        style={{
          position: 'sticky',
          top: '54px',
          zIndex: 45,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.65rem',
          borderColor: 'var(--brand-primary)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--brand-primary)', textDecoration: 'none' }}>
              <ArrowLeft size={14} />
              Hub
            </Link>
            <h1 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              All-In-One Trip &amp; Route Detail (All 8 Screens Stacked — Nothing Removed)
            </h1>
          </div>
        </div>

        <form onSubmit={handleApply} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr)) auto', gap: '0.5rem', alignItems: 'end' }}>
          <div>
            <label className="fleet-label" style={{ marginBottom: 2, fontSize: '0.68rem' }}>Trip ID (Admin / Fleet On-Demand / Custom)</label>
            <input type="text" value={tripInput} onChange={(e) => setTripInput(e.target.value)} className="fleet-input" style={{ height: '30px', fontSize: '0.75rem' }} />
          </div>
          <div>
            <label className="fleet-label" style={{ marginBottom: 2, fontSize: '0.68rem' }}>Corporate Route ID (Ops / Corporate / Fleet ETS)</label>
            <input type="text" value={routeInput} onChange={(e) => setRouteInput(e.target.value)} className="fleet-input" style={{ height: '30px', fontSize: '0.75rem' }} />
          </div>
          <div>
            <label className="fleet-label" style={{ marginBottom: 2, fontSize: '0.68rem' }}>Booking Request ID (Corporate Booking)</label>
            <input type="text" value={bookingInput} onChange={(e) => setBookingInput(e.target.value)} className="fleet-input" style={{ height: '30px', fontSize: '0.75rem' }} />
          </div>
          <button type="submit" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ height: '30px' }}>
            <span>Apply IDs</span>
            <ArrowRight size={12} />
          </button>
        </form>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>Jump to:</span>
          <a href="#trip-admin" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>1. Admin Lifecycle</a>
          <a href="#trip-fleet-ondemand" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>2. Fleet On-Demand</a>
          <a href="#trip-fleet-ets" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>3. Fleet Corp ETS</a>
          <a href="#trip-ops-route" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>4. Ops Route</a>
          <a href="#trip-corp-route" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>5. Corp Route</a>
          <a href="#trip-corp-custom" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>6. Corp Custom (8 Tabs)</a>
          <a href="#trip-corp-live" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>7. Corp Live</a>
          <a href="#trip-corp-booking" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>8. Corp Booking</a>
        </div>
      </div>

      {/* 1. Admin Trip Lifecycle */}
      <PortalSectionGate
        id="trip-admin"
        index={1}
        portal="admin"
        title="Admin Trip Lifecycle (Unit Economics, Cycle Times, Stage Timeline, Dispatch Waves & Offers)"
        source="apps/admin/src/components/trips/TripLifecycleDrawer.tsx"
      >
        <AdminTripLifecycleSection tripId={tripId} />
      </PortalSectionGate>

      {/* 2. Fleet On-Demand Trip Detail */}
      <PortalSectionGate
        id="trip-fleet-ondemand"
        index={2}
        portal="fleet"
        title="Fleet Trip Detail — On-Demand (TripRouteMap, Financial Attribution, Customer/Driver/Timeline)"
        source="apps/fleet/src/app/trips/[tripId]/page.tsx?source=ON_DEMAND"
      >
        <FleetTripSection id={tripId} source="ON_DEMAND" />
      </PortalSectionGate>

      {/* 3. Fleet Corporate ETS Trip Detail */}
      <PortalSectionGate
        id="trip-fleet-ets"
        index={3}
        portal="fleet"
        title="Fleet Trip Detail — Corporate ETS (Multi-Stop TripRouteMap, Financial Attribution, Timeline)"
        source="apps/fleet/src/app/trips/[tripId]/page.tsx?source=CORPORATE_ETS"
      >
        <FleetTripSection id={routeId} source="CORPORATE_ETS" />
      </PortalSectionGate>

      {/* 4. Ops Route Detail */}
      <PortalSectionGate
        id="trip-ops-route"
        index={4}
        portal="ops"
        title="Ops Route Detail (Live GPS, GoogleRouteMap, Ordered Stops, Edit/Reassign/Cancel/Force Dispatch)"
        source="apps/ops/src/components/routes/OpsRouteDetailView.tsx"
      >
        <OpsToastProvider>
          <OpsRouteDetailView routeId={routeId} />
        </OpsToastProvider>
      </PortalSectionGate>

      {/* 5. Corporate Route Detail */}
      <PortalSectionGate
        id="trip-corp-route"
        index={5}
        portal="corporate"
        title="Corporate Route Detail (Summary, Arrival Window, Cab/Driver Card, LazyGoogleRouteMap, Stops)"
        source="apps/corporate/src/components/routes/CorporateRouteDetailView.tsx"
      >
        <CorporateHubProvider>
          <CorporateRouteDetailView routeId={routeId} />
        </CorporateHubProvider>
      </PortalSectionGate>

      {/* 6. Corporate Custom Booking Trip (All 8 Tabs Expanded) */}
      <PortalSectionGate
        id="trip-corp-custom"
        index={6}
        portal="corporate"
        title="Corporate Custom Booking Trip — All 8 Sections Expanded (Overview, Map, Driver, Vehicle, Route, Stats, Timeline, Exceptions)"
        source="apps/corporate/src/app/live/custom-booking-trips/[tripId]/page.tsx"
      >
        <CorporateHubProvider>
          <CorporateCustomAllSections tripId={tripId} />
        </CorporateHubProvider>
      </PortalSectionGate>

      {/* 7. Corporate Live Trips Tracker */}
      <PortalSectionGate
        id="trip-corp-live"
        index={7}
        portal="corporate"
        title="Corporate Live Trips Tracker (Live Route Map + Waypoints & Passengers)"
        source="apps/corporate/src/app/live/trips/page.tsx"
      >
        <CorporateHubProvider>
          <CorporateLiveAllSections routeId={routeId} />
        </CorporateHubProvider>
      </PortalSectionGate>

      {/* 8. Corporate Booking Request Detail */}
      <PortalSectionGate
        id="trip-corp-booking"
        index={8}
        portal="corporate"
        title="Corporate Booking Request Detail"
        source="apps/corporate/src/app/bookings/details/page.tsx"
      >
        <CorporateHubProvider>
          <CorporateBookingSection bookingId={bookingId} />
        </CorporateHubProvider>
      </PortalSectionGate>
    </div>
  );
}
