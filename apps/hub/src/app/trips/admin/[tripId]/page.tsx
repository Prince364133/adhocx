'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  Car,
  Clock,
  IndianRupee,
  MapPin,
  Radio,
  Star,
  Store,
} from 'lucide-react';
import { adminApi } from '../../../../portals/admin/lib/api/client';
import type { AdminTripLifecycleDetail } from '../../../../portals/admin/lib/api/types';
import { Button, FeedbackBanner, StatusBadge } from '../../../../portals/admin/components/common';

function formatINR(val?: number | null) {
  if (val == null || !Number.isFinite(val)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val);
}

export default function HubAdminTripDetailPage() {
  const params = useParams<{ tripId: string }>();
  const tripId = typeof params?.tripId === 'string' ? params.tripId : '';

  const [detail, setDetail] = useState<AdminTripLifecycleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!tripId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getTripLifecycleDetail(tripId);
      setDetail(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load trip lifecycle.');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
          Migrated View: Admin Portal — Trip Lifecycle Detail (promoted from TripLifecycleDrawer)
        </span>
        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          Source: apps/admin/src/components/trips/TripLifecycleDrawer.tsx
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', fontWeight: 600, color: 'var(--brand-primary)', textDecoration: 'none' }}>
          <ArrowLeft size={14} />
          Back to Hub Launcher
        </Link>
        <Button variant="outline" size="sm" onClick={() => void loadDetail()} isLoading={loading}>
          Refresh Lifecycle
        </Button>
      </div>

      {error && (
        <FeedbackBanner
          type="error"
          message={error}
          onDismiss={() => setError(null)}
          action={
            <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
              Retry
            </Button>
          }
        />
      )}

      {loading ? (
        <div className="card p-6 text-sm text-muted">Loading trip lifecycle, dispatch offers, and economics...</div>
      ) : !detail ? (
        <div className="card p-6 text-sm text-muted">No trip lifecycle detail available for ID {tripId}.</div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="p-4 rounded-md bg-card-elevated border border-subtle flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-3">
                <h1 className="m-0 text-lg font-bold text-primary">
                  Trip #{detail.id.slice(0, 8).toUpperCase()} Lifecycle
                </h1>
                <StatusBadge status={detail.status} />
              </div>
              <div className="text-xs text-muted flex items-center gap-2">
                <Radio size={13} className="text-brand" />
                <span>{detail.telemetryPointCount} GPS breadcrumbs logged</span>
              </div>
            </div>
            <div className="text-xs text-muted">
              {detail.vehicleType} · Reporting {new Date(detail.reportingTime).toLocaleString('en-IN')}
            </div>
            <div className="flex items-start gap-2 text-xs text-secondary mt-1">
              <MapPin size={14} className="text-brand flex-shrink-0" style={{ marginTop: '2px' }} />
              <span>
                <strong className="text-primary">{detail.pickupAddress}</strong> →{' '}
                <strong className="text-primary">{detail.dropAddress}</strong>
              </span>
            </div>
            {detail.selectedRouteSummary && (
              <div className="text-xs text-muted">
                Route: {detail.selectedRouteSummary}
                {detail.selectedRouteDistanceM
                  ? ` (${(detail.selectedRouteDistanceM / 1000).toFixed(1)} km)`
                  : ''}
              </div>
            )}
          </div>

          <div
            className="grid gap-3"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}
          >
            <div className="p-3.5 rounded-md bg-card border border-subtle flex flex-col gap-1">
              <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5">
                {detail.bookedBy.kind === 'CORPORATE' ? (
                  <Building2 size={13} className="text-brand" />
                ) : (
                  <Store size={13} className="text-brand" />
                )}
                <span>Booked By ({detail.bookedBy.kind})</span>
              </div>
              <div className="text-sm font-bold text-primary">{detail.bookedBy.name}</div>
              <div className="text-xs text-secondary">
                {detail.bookedBy.phone || 'No phone'}
                {detail.bookedBy.corporateCode ? ` · ${detail.bookedBy.corporateCode}` : ''}
              </div>
            </div>

            <div className="p-3.5 rounded-md bg-card border border-subtle flex flex-col gap-1">
              <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5">
                <Car size={13} className="text-brand" />
                <span>Assigned Driver &amp; Vehicle</span>
              </div>
              <div className="text-sm font-bold text-primary">
                {detail.driver.id ? (
                  <Link href={`/drivers/admin/${detail.driver.id}`} style={{ color: 'var(--brand-primary)', textDecoration: 'none' }}>
                    {detail.driver.fullName}
                  </Link>
                ) : (
                  detail.driver.fullName
                )}
                {detail.driver.averageRating ? ` (${detail.driver.averageRating.toFixed(1)} ★)` : ''}
              </div>
              <div className="text-xs text-secondary">
                {detail.driver.phone || '—'} · {detail.driver.vehiclePlate || 'No plate'}
                {detail.driver.fleetName ? ` · Fleet: ${detail.driver.fleetName}` : ''}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-3">
            <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-2">
              <IndianRupee size={13} className="text-brand" />
              <span>Dual-Sided Unit Economics &amp; Margin</span>
            </div>
            <div
              className="grid gap-3 text-xs"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}
            >
              <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
                <div className="text-muted">User / Client Expense</div>
                <div className="text-base font-bold text-primary mt-0.5">
                  {formatINR(detail.economics.customerExpenseInr)}
                </div>
              </div>
              <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
                <div className="text-muted">Driver Total Earning</div>
                <div className="text-base font-bold text-success mt-0.5">
                  {formatINR(detail.economics.driverTotalEarningInr)}
                </div>
                <div className="text-muted" style={{ fontSize: '0.68rem' }}>
                  Base {formatINR(detail.economics.driverBaseInr)} + Toll{' '}
                  {formatINR(detail.economics.driverTollInr)} + Park{' '}
                  {formatINR(detail.economics.driverParkingInr)}
                </div>
              </div>
              <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
                <div className="text-muted">Net Platform Spread</div>
                <div
                  className={`text-base font-bold mt-0.5 ${
                    detail.economics.netPlatformSpreadInr >= 0 ? 'text-brand' : 'text-danger'
                  }`}
                >
                  {formatINR(detail.economics.netPlatformSpreadInr)}
                </div>
                <div className="text-muted" style={{ fontSize: '0.68rem' }}>
                  {detail.economics.marginPct}% margin
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2.5">
            <div className="text-xs font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-2">
              <Clock size={13} className="text-brand" />
              <span>Lifecycle Cycle Times</span>
            </div>
            <div
              className="grid gap-2 text-xs"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))' }}
            >
              {[
                { label: 'Dispatch Wait', val: detail.durations.dispatchWaitMinutes },
                { label: 'Arrival Delay', val: detail.durations.arrivalDelayMinutes ?? null },
                { label: 'Pickup Wait', val: detail.durations.pickupWaitMinutes },
                { label: 'In-Transit', val: detail.durations.inTransitMinutes },
                { label: 'Total Cycle', val: detail.durations.totalLifecycleMinutes },
              ].map((d) => (
                <div key={d.label} className="p-2 rounded-sm bg-card-elevated border border-subtle">
                  <div className="text-muted">{d.label}</div>
                  <div className="font-bold text-primary text-sm tabular-nums">
                    {d.val != null ? `${d.val} min` : '—'}
                  </div>
                </div>
              ))}
            </div>
            {detail.actuals &&
              (detail.actuals.actualDistanceM != null ||
                detail.actuals.waitTimeSeconds != null ||
                detail.actuals.cancellationReason) && (
                <div className="flex flex-wrap gap-3 text-xs text-secondary pt-1 border-t border-subtle">
                  {detail.actuals.actualDistanceM != null && (
                    <span>
                      Actual Distance:{' '}
                      <strong className="text-primary tabular-nums">
                        {(detail.actuals.actualDistanceM / 1000).toFixed(2)} km
                      </strong>
                    </span>
                  )}
                  {detail.actuals.waitTimeSeconds != null && (
                    <span>
                      Wait Time:{' '}
                      <strong className="text-primary tabular-nums">
                        {Math.round(detail.actuals.waitTimeSeconds / 60)} min
                      </strong>
                    </span>
                  )}
                  {detail.actuals.otpVerifiedAt && (
                    <span>
                      OTP Verified:{' '}
                      <strong className="text-success tabular-nums">
                        {new Date(detail.actuals.otpVerifiedAt).toLocaleTimeString('en-IN')}
                      </strong>
                    </span>
                  )}
                  {detail.actuals.cancellationReason && (
                    <span>
                      Cancel Reason:{' '}
                      <strong className="text-danger">{detail.actuals.cancellationReason}</strong>
                    </span>
                  )}
                </div>
              )}
          </div>

          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2.5">
              <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">
                End-to-End Stage Timeline
              </div>
              <div className="flex flex-col gap-2">
                {detail.timeline.map((step, idx) => (
                  <div
                    key={`${step.stage}-${idx}`}
                    className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-primary">{step.label}</div>
                      <div className="text-muted">{step.detail}</div>
                    </div>
                    <span className="text-mono text-secondary flex-shrink-0">
                      {new Date(step.timestamp).toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2.5">
              <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">
                Dispatch Offers History ({detail.offers.length})
              </div>
              {detail.offers.length === 0 ? (
                <div className="text-xs text-muted">No individual driver offers recorded.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {detail.offers.map((off) => (
                    <div
                      key={off.id}
                      className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-primary">
                          Wave {off.waveNumber} · {off.driverName}
                        </span>
                        <div className="text-muted">
                          Offered {formatINR(off.offeredRate)}
                          {off.distanceKm != null ? ` · ${off.distanceKm.toFixed(1)} km` : ''}
                          {off.etaMinutes != null ? ` · ${off.etaMinutes} min ETA` : ''}
                          {off.declineReason ? ` · Declined: ${off.declineReason}` : ''}
                        </div>
                      </div>
                      <StatusBadge status={off.status} size="sm" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {detail.dispatchWaves && detail.dispatchWaves.length > 0 && (
            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
              <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">
                Dispatch Expansion Waves ({detail.dispatchWaves.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {detail.dispatchWaves.map((w) => (
                  <div
                    key={w.id}
                    className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-primary">Wave #{w.waveNumber}</span>
                      <span className="text-muted ml-2 tabular-nums">
                        Radius {w.radiusKm ?? '—'} km · {w.candidatesFound} candidates · {w.offersSent} sent
                      </span>
                    </div>
                    <StatusBadge status={w.outcome || 'COMPLETED'} size="sm" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {detail.events && detail.events.length > 0 && (
            <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-2">
              <div className="text-xs font-bold uppercase text-muted border-b border-subtle pb-2">
                Trip Events Feed ({detail.events.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {detail.events.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 text-xs border-b border-subtle pb-1">
                    <StatusBadge status={ev.eventType} size="sm" />
                    <span className="text-mono text-muted tabular-nums">
                      {new Date(ev.createdAt).toLocaleString('en-IN')}
                    </span>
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
                <div key={rev.id} className="text-xs text-secondary">
                  <strong className="text-primary">{rev.rating} / 5 ★</strong> by {rev.reviewerName}
                  {rev.feedback ? ` — "${rev.feedback}"` : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
