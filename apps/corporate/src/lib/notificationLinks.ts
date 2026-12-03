import type { InAppNotificationItem } from './api/types';

const ALLOWED_DESTINATIONS = new Set([
  '/dashboard',
  '/employees',
  '/employee-support',
  '/billing',
  '/billing/invoices',
  '/routes',
  '/routes-list',
  '/cancellations',
  '/support',
  '/rosters',
  '/bookings',
  '/live',
  '/safety',
  '/reports',
  '/company-profile',
  '/offices',
  '/help',
  '/settings',
  '/manager',
]);

/** Resolve a notification's actionUrl/route to a safe same-origin portal path, or null. */
export function resolveNotificationDestination(
  notification: InAppNotificationItem,
): string | null {
  const candidate = notification.data?.actionUrl ?? notification.data?.route;
  if (typeof candidate !== 'string' || !candidate.trim()) return null;

  try {
    const url = new URL(candidate, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const isInvoiceDetail = /^\/billing\/invoices\/[^/]+$/.test(path);
    const isRouteDetail = /^\/routes\/[^/]+$/.test(path);
    const isManagerPage = /^\/manager(?:\/|$)/.test(path);
    if (
      !ALLOWED_DESTINATIONS.has(path) &&
      !isInvoiceDetail &&
      !isRouteDetail &&
      !isManagerPage
    ) {
      return null;
    }
    return `${path}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
