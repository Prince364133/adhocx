import type { InAppNotificationItem } from './api/types';

const ALLOWED_DESTINATIONS = new Set([
  '/dashboard',
  '/employees',
  '/billing',
  '/billing/invoices',
  '/billing/disputes',
  '/routes',
  '/routes-list',
  '/cancellations',
  '/support',
  '/support/tickets',
  '/rosters',
  '/rosters/approve',
  '/bookings',
  '/custom-bookings',
  '/live',
  '/live/trips',
  '/safety',
  '/safety/incidents',
  '/reports',
  '/company-profile',
  '/offices',
  '/help',
  '/settings',
  '/manager',
  '/manager/updates-approvals',
  '/manager/schedule-management',
  '/location-search',
]);

/** IDs are interpolated into paths/query strings — restrict to safe characters. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function safeId(value: unknown): string | null {
  return typeof value === 'string' && SAFE_ID.test(value) ? value : null;
}

function qs(params: Record<string, string | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
}

/**
 * Build a deep link from structured notification payload fields.
 * Returns null when the payload carries no recognised resource reference.
 * Only same-origin portal paths are produced — never external URLs.
 */
export function buildStructuredDestination(
  data: Record<string, unknown> | null | undefined,
): string | null {
  if (!data || typeof data !== 'object') return null;

  // Support tickets — employee-raised tickets are handled on the unified
  // Support page. Supports exact ticket, message, and activity entry.
  const ticketId = safeId(data.ticketId);
  if (ticketId) {
    return `/support${qs({
      ticket: ticketId,
      message: safeId(data.messageId),
      activity: safeId(data.activityId),
    })}`;
  }

  // Generic resource deep links for any other notification type that carries ids.
  const tripId = safeId(data.tripId);
  if (tripId) return `/live/trips/${encodeURIComponent(tripId)}`;

  const routeId = safeId(data.routeId) ?? safeId(data.corporateRouteId);
  if (routeId) return `/routes/${encodeURIComponent(routeId)}`;

  const invoiceId = safeId(data.invoiceId);
  if (invoiceId) return `/billing/invoices/${encodeURIComponent(invoiceId)}`;

  const disputeId = safeId(data.disputeId);
  if (disputeId) return `/billing/disputes${qs({ dispute: disputeId })}`;

  const incidentId = safeId(data.incidentId);
  if (incidentId) return `/safety/incidents/${encodeURIComponent(incidentId)}`;

  const sosId = safeId(data.sosId) ?? safeId(data.alertId);
  if (sosId) return `/safety/${encodeURIComponent(sosId)}`;

  const bookingId = safeId(data.bookingId) ?? safeId(data.transportRequestId);
  if (bookingId) return `/bookings/${encodeURIComponent(bookingId)}`;

  // Custom cab bookings (vendor pipeline requirements booked via the portal).
  const requirementId = safeId(data.requirementId);
  if (requirementId) return `/custom-bookings${qs({ booking: requirementId })}`;

  const officeId = safeId(data.officeId);
  if (officeId) return `/offices/${encodeURIComponent(officeId)}`;

  const employeeId = safeId(data.employeeId);
  if (employeeId) return `/employees${qs({ employee: employeeId })}`;

  const rosterId = safeId(data.rosterId);
  if (rosterId) return `/rosters/approve${qs({ roster: rosterId })}`;

  const shiftId = safeId(data.shiftId) ?? safeId(data.shiftTemplateId);
  if (shiftId) return `/manager/schedule-management${qs({ shift: shiftId })}`;

  const cancellationId = safeId(data.cancellationId) ?? safeId(data.requestId);
  if (cancellationId) return `/cancellations${qs({ request: cancellationId })}`;

  const updateId = safeId(data.updateRequestId) ?? safeId(data.managerRequestId);
  if (updateId) return `/manager/updates-approvals${qs({ request: updateId })}`;

  return null;
}

function pathOf(destination: string): string {
  const qIndex = destination.indexOf('?');
  return (qIndex === -1 ? destination : destination.slice(0, qIndex)).replace(/\/+$/, '') || '/';
}

/** Resolve a notification's actionUrl/route to a safe same-origin portal path, or null. */
function resolveActionUrlDestination(
  notification: InAppNotificationItem,
): string | null {
  const candidate = notification.data?.actionUrl ?? notification.data?.route;
  if (typeof candidate !== 'string' || !candidate.trim()) return null;

  try {
    const url = new URL(candidate, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    // Legacy notifications may still carry the removed /employee-support path.
    const path = (url.pathname.replace(/\/+$/, '') || '/')
      .replace(/^\/employee-support$/, '/support')
      .replace(/^\/manager\/employee-support$/, '/support');
    const isInvoiceDetail = /^\/billing\/invoices\/[^/]+$/.test(path);
    const isRouteDetail = /^\/routes\/[^/]+$/.test(path);
    const isTicketDetail = /^\/support\/tickets\/[^/]+$/.test(path);
    const isTripDetail = /^\/live\/trips\/[^/]+$/.test(path);
    const isIncidentDetail = /^\/safety\/incidents\/[^/]+$/.test(path);
    const isSafetyDetail = /^\/safety\/[^/]+$/.test(path) && !isIncidentDetail;
    const isBookingDetail = /^\/bookings\/[^/]+$/.test(path);
    const isCustomBookingPage = /^\/custom-bookings(?:\/[^/]+)?$/.test(path);
    const isLocationSearchPage = /^\/location-search(?:\/[^/]+)?$/.test(path);
    const isOfficeDetail = /^\/offices\/[^/]+$/.test(path);
    const isManagerPage = /^\/manager(?:\/|$)/.test(path);
    if (
      !ALLOWED_DESTINATIONS.has(path) &&
      !isInvoiceDetail &&
      !isRouteDetail &&
      !isTicketDetail &&
      !isTripDetail &&
      !isIncidentDetail &&
      !isSafetyDetail &&
      !isBookingDetail &&
      !isCustomBookingPage &&
      !isLocationSearchPage &&
      !isOfficeDetail &&
      !isManagerPage
    ) {
      return null;
    }
    return `${path}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/**
 * Resolve where a notification click should navigate.
 *
 * Priority:
 * 1. Structured deep link built from resource ids in `data` — used when it
 *    targets the same module as an explicit actionUrl (deepens it) or when no
 *    usable actionUrl exists.
 * 2. Explicit `data.actionUrl` / `data.route`, validated to a safe same-origin
 *    portal path.
 * 3. null — caller should only mark the notification read.
 */
export function resolveNotificationDestination(
  notification: InAppNotificationItem,
): string | null {
  const structured = buildStructuredDestination(
    notification.data as Record<string, unknown> | null | undefined,
  );
  const actionUrl = resolveActionUrlDestination(notification);

  if (structured && actionUrl) {
    // An explicit actionUrl pointing at a different module wins; a link to the
    // same module is deepened by the structured destination (adds record ids).
    return pathOf(actionUrl) === pathOf(structured) ? structured : actionUrl;
  }
  return structured ?? actionUrl;
}
