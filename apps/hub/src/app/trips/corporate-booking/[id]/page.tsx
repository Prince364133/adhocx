'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import {
  Car,
  User,
  MapPin,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Edit2,
  XCircle,
  FileText,
  History,
  Route,
  ArrowRight,
} from 'lucide-react';
import { tripsApi } from '../../../../portals/corporate/lib/api/corporate';
import type { BookingRequestItem } from '../../../../portals/corporate/lib/api/types';
import { useSession } from '../../../../portals/corporate/lib/auth/SessionContext';
import { CorporateHubProvider } from '../../../../portals/corporate/CorporateHubProvider';

function BookingDetailsContent() {
  const { tenantId } = useSession();
  const activeTenantId = tenantId;

  const params = useParams();
  const searchParams = useSearchParams();
  const bookingId = (Array.isArray(params?.id) ? params.id[0] : params?.id) || searchParams.get('id');

  const [booking, setBooking] = useState<BookingRequestItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!activeTenantId) {
      setBooking(null);
      setLoadError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    setBooking(null);
    tripsApi
      .requests({ tenantId: activeTenantId })
      .then((res) => {
        const items = res?.items || [];
        const match = bookingId ? items.find((item) => item.id === bookingId) : items[0];
        setBooking(match ?? null);
      })
      .catch((err) => {
        console.warn('Failed to load booking details:', err);
        setLoadError(err instanceof Error ? err.message : 'Failed to load booking details.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [activeTenantId, bookingId]);

  const handleCancel = async () => {
    if (!activeTenantId || !booking?.employee?.id) {
      setActionError('This booking is missing the employee record required to cancel it.');
      return;
    }
    if (!window.confirm(`Cancel request ${booking.id.slice(0, 8)}?`)) return;

    setCancelling(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await tripsApi.rescheduleOrCancel(booking.id, {
        employeeId: booking.employee.id,
        action: 'CANCEL',
      });
      setActionMessage('Cancellation request submitted.');
      try {
        const refreshed = await tripsApi.requests({ tenantId: activeTenantId });
        const updatedBooking = refreshed.items.find((item) => item.id === booking.id);
        if (updatedBooking) setBooking(updatedBooking);
      } catch (err) {
        setActionError(
          `Cancellation was submitted, but the booking status could not be refreshed: ${
            err instanceof Error ? err.message : 'unknown error'
          }`,
        );
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to cancel booking request.');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return <PageLoadingSkeleton variant="detail" />;
  }

  if (!booking) {
    return (
      <div className="surface-card" style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
        {loadError ? <span role="alert">{loadError}</span> : 'Booking request not found.'}
      </div>
    );
  }

  const empName = booking.employee?.fullName || '—';
  const empCode = booking.employee?.employeeCode || '—';
  const officeName = booking.roster?.office?.name || '—';
  const reqShortId = booking.id.slice(0, 8);
  const initials = empName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Title & Action Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
              Booking Details — {reqShortId}
            </h1>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: 'var(--radius-pill)',
                backgroundColor: booking.status === 'COMPLETED' ? 'var(--color-success-bg)' : 'var(--color-blue-bg)',
                color: booking.status === 'COMPLETED' ? 'var(--color-success)' : 'var(--brand-primary)',
                border: '1px solid currentColor',
              }}
            >
              {booking.status}
            </span>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '4px 0 0 0' }}>
            Complete booking request and vehicle allocation details
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={() => void handleCancel()}
            disabled={cancelling || Boolean(actionMessage) || booking.status === 'CANCELLED'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'var(--color-danger-bg)',
              color: '#DC2626',
              border: '1px solid var(--color-danger-border)',
              borderRadius: 'var(--radius-md)',
              padding: '8px 14px',
              fontSize: '13px',
              fontWeight: 700,
              cursor: cancelling || actionMessage || booking.status === 'CANCELLED' ? 'not-allowed' : 'pointer',
            }}
          >
            <XCircle size={14} />
            <span>{cancelling ? 'Cancelling…' : booking.status === 'CANCELLED' ? 'Cancelled' : 'Cancel Request'}</span>
          </button>
        </div>
      </div>
      {(actionError || actionMessage) && (
        <div
          role={actionError ? 'alert' : 'status'}
          className="surface-card"
          style={{ padding: 12, color: actionError ? '#B91C1C' : '#15803D' }}
        >
          {actionError || actionMessage}
        </div>
      )}

      {/* Main 2-Column Details Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px' }}>
        {/* Left: Employee Profile & Booking Request Info */}
        <div className="surface-card" style={{ padding: '24px', backgroundColor: 'var(--bg-surface)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px' }}>
            <div style={{ width: 48, height: 48, borderRadius: '50%', backgroundColor: 'var(--brand-action)', color: '#FFFFFF', fontSize: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {initials}
            </div>
            <div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>{empName}</div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{empCode}</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '1px solid var(--border-color)', paddingTop: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Destination Office</span>
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{officeName}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Assigned Shift</span>
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{booking.scheduledDate} {booking.shiftTime}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Direction</span>
              <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--brand-primary)', backgroundColor: 'var(--color-blue-bg)', padding: '2px 8px', borderRadius: 4 }}>
                {booking.direction === 'LOGIN' ? 'Login Pickup' : 'Logout Drop'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Department</span>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                {booking.employee?.department || '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Trip Assignment & Live Progress */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="surface-card" style={{ padding: '24px', backgroundColor: 'var(--bg-surface)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Fulfillment Status
              </h3>
              <span style={{ fontSize: '12px', color: 'var(--color-success)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                {booking.status}
              </span>
            </div>

            {/* Progress Step Bar */}
            {(() => {
              const normalizedStatus = (booking.status || '').toUpperCase();
              const isTerminated = ['CANCELLED', 'REJECTED', 'NO_SHOW', 'FAILED'].includes(normalizedStatus);
              const isCompleted = normalizedStatus === 'COMPLETED' || normalizedStatus === 'DROPPED';
              const isRouted =
                isCompleted ||
                Boolean(booking.routeStop) ||
                ['PLANNED', 'ASSIGNED', 'ROSTERED', 'DISPATCHED', 'IN_TRANSIT', 'BOARDED', 'IN_PROGRESS'].includes(normalizedStatus);

              const step1Color = isTerminated ? 'var(--color-danger)' : 'var(--color-success)';
              const step1Bg = isTerminated ? 'var(--color-danger-bg)' : 'var(--color-success-bg)';
              const step2Bg = isTerminated
                ? 'var(--bg-surface)'
                : isCompleted
                  ? 'var(--color-success-bg)'
                  : isRouted
                    ? 'var(--color-blue-bg)'
                    : 'var(--bg-surface)';
              const step2Color = isTerminated
                ? 'var(--text-muted)'
                : isCompleted
                  ? 'var(--color-success)'
                  : isRouted
                    ? 'var(--brand-action)'
                    : 'var(--text-muted)';
              const step3Bg = isCompleted ? 'var(--color-success-bg)' : 'var(--bg-surface)';
              const step3Color = isCompleted ? 'var(--color-success)' : 'var(--text-muted)';

              return (
                <div style={{ backgroundColor: 'var(--bg-surface-muted)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ width: 22, height: 22, borderRadius: '50%', backgroundColor: step1Bg, color: step1Color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {isTerminated ? <XCircle size={14} /> : <CheckCircle2 size={14} />}
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {isTerminated ? normalizedStatus.replace('_', ' ') : 'Request Logged'}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                          {isTerminated ? 'Closed' : 'System Processed'}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        height: 2,
                        flex: 1,
                        backgroundColor: !isTerminated && isRouted ? 'var(--brand-action)' : 'var(--border-color)',
                        margin: '0 12px',
                      }}
                    />

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          backgroundColor: step2Bg,
                          color: step2Color,
                          border: !isRouted || isTerminated ? '1px solid var(--border-color)' : 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Car size={14} />
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 700, color: !isTerminated && isRouted ? 'var(--brand-primary)' : 'var(--text-muted)' }}>
                          {isRouted && !isTerminated ? 'Routed' : 'Pending Route'}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                          {isRouted && !isTerminated ? 'Vehicle Assigned' : 'Awaiting Assignment'}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        height: 2,
                        flex: 1,
                        backgroundColor: isCompleted ? 'var(--color-success)' : 'var(--border-color)',
                        margin: '0 12px',
                      }}
                    />

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          backgroundColor: step3Bg,
                          color: step3Color,
                          border: isCompleted ? 'none' : '1px solid var(--border-color)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {isCompleted ? <CheckCircle2 size={14} /> : <MapPin size={14} />}
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 700, color: isCompleted ? 'var(--color-success)' : 'var(--text-primary)' }}>
                          {officeName}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                          {isCompleted ? 'Completed' : 'Destination'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BookingDetailsPage() {
  return (
    <CorporateHubProvider>
      <Suspense fallback={<PageLoadingSkeleton variant="detail" />}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
              Migrated View: Corporate Portal — Booking Request Detail (/bookings/[id])
            </span>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Source: apps/corporate/src/app/bookings/details/page.tsx
            </span>
          </div>
          <BookingDetailsContent />
        </div>
      </Suspense>
    </CorporateHubProvider>
  );
}
