'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import {
  Car,
  CheckCircle2,
  MapPin,
  XCircle,
} from 'lucide-react';
import { tripsApi } from '../../../lib/api/corporate';
import type { BookingRequestItem } from '../../../lib/api/types';
import { useSession } from '../../../lib/auth/SessionContext';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';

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
      <div className="cu-empty">
        <div className="cu-empty-text">
          {loadError ? <span role="alert">{loadError}</span> : 'Booking request not found.'}
        </div>
      </div>
    );
  }

  const empName = booking.employee?.fullName || '—';
  const empCode = booking.employee?.employeeCode || '—';
  const officeName = booking.roster?.office?.name || '—';
  const reqShortId = booking.id.slice(0, 8);
  const initials = empName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className="cu-page">
      {/* Title & Action Header */}
      <div className="cu-page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 className="cu-page-title" style={{ fontSize: 24 }}>
              Booking Details — {reqShortId}
            </h1>
            <span className={`cu-pill ${booking.status === 'COMPLETED' ? 'cu-pill--success' : 'cu-pill--info'}`}>
              {booking.status}
            </span>
          </div>
          <p className="cu-page-subtitle">
            Complete booking request and vehicle allocation details
          </p>
        </div>

        <div className="cu-header-controls">
          <Button
            variant="danger"
            size="sm"
            leftIcon={<XCircle size={14} />}
            onClick={() => void handleCancel()}
            disabled={cancelling || Boolean(actionMessage) || booking.status === 'CANCELLED'}
          >
            {cancelling ? 'Cancelling…' : booking.status === 'CANCELLED' ? 'Cancelled' : 'Cancel Request'}
          </Button>
        </div>
      </div>
      {(actionError || actionMessage) && (
        <InlineAlert tone={actionError ? 'danger' : 'success'}>
          {actionError || actionMessage}
        </InlineAlert>
      )}

      {/* Main 2-Column Details Grid */}
      <div className="cu-grid-2col">
        {/* Left: Employee Profile & Booking Request Info */}
        <div className="cu-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px' }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                backgroundColor: 'var(--brand-action)',
                color: '#FFFFFF',
                fontSize: '16px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {initials}
            </div>
            <div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>{empName}</div>
              <div className="small-text" style={{ color: 'var(--text-secondary)' }}>{empCode}</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
            <div className="cu-kv">
              <span className="cu-kv-label">Destination Office</span>
              <span className="cu-kv-value">{officeName}</span>
            </div>
            <div className="cu-kv">
              <span className="cu-kv-label">Assigned Shift</span>
              <span className="cu-kv-value">{booking.scheduledDate} {booking.shiftTime}</span>
            </div>
            <div className="cu-kv">
              <span className="cu-kv-label">Direction</span>
              <span className={`cu-pill ${booking.direction === 'LOGIN' ? 'cu-pill--info' : 'cu-pill--warning'}`}>
                {booking.direction === 'LOGIN' ? 'Login Pickup' : 'Logout Drop'}
              </span>
            </div>
            <div className="cu-kv">
              <span className="cu-kv-label">Department</span>
              <span className="cu-kv-value cu-kv-value--sm">
                {booking.employee?.department || '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Trip Assignment & Live Progress */}
        <div className="cu-card">
          <div className="cu-card-header" style={{ marginBottom: 16 }}>
            <h3 className="cu-card-title">Fulfillment Status</h3>
            <span className="small-text" style={{ color: 'var(--color-success)', fontWeight: 700 }}>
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
  );
}

export default function BookingDetailsPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton variant="detail" />}>
      <BookingDetailsContent />
    </Suspense>
  );
}
