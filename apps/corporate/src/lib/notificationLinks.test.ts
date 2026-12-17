import { beforeAll, describe, expect, it } from 'vitest';
import type { InAppNotificationItem } from './api/types';
import { buildStructuredDestination, resolveNotificationDestination } from './notificationLinks';

const ORIGIN = 'http://localhost:7006';

beforeAll(() => {
  // resolveNotificationDestination reads window.location.origin for same-origin checks.
  (globalThis as Record<string, unknown>).window = {
    location: { origin: ORIGIN },
  };
});

function notification(data?: Record<string, unknown> | null): InAppNotificationItem {
  return {
    id: 'n1',
    userId: 'u1',
    title: 'Test',
    body: 'Body',
    type: 'SYSTEM',
    data: data ?? null,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
}

describe('buildStructuredDestination', () => {
  it('returns null for empty or missing data', () => {
    expect(buildStructuredDestination(null)).toBeNull();
    expect(buildStructuredDestination(undefined)).toBeNull();
    expect(buildStructuredDestination({})).toBeNull();
  });

  it('deep links a ticket notification to the ticket drawer', () => {
    expect(buildStructuredDestination({ ticketId: 't-123' })).toBe('/support?ticket=t-123');
  });

  it('deep links ticket notifications with message or activity context to the ticket detail view', () => {
    expect(
      buildStructuredDestination({ ticketId: 't-1', messageId: 'm-9' }),
    ).toBe('/support?ticket=t-1&message=m-9');
    expect(
      buildStructuredDestination({ ticketId: 't-1', activityId: 'a-7' }),
    ).toBe('/support?ticket=t-1&activity=a-7');
    expect(
      buildStructuredDestination({ ticketId: 't-1', messageId: 'm-9', activityId: 'a-7' }),
    ).toBe('/support?ticket=t-1&message=m-9&activity=a-7');
  });

  it('maps other module resource ids to their detail views', () => {
    expect(buildStructuredDestination({ tripId: 'trip-1' })).toBe('/live/trips/trip-1');
    expect(buildStructuredDestination({ routeId: 'r-1' })).toBe('/routes/r-1');
    expect(buildStructuredDestination({ invoiceId: 'inv-1' })).toBe('/billing/invoices/inv-1');
    expect(buildStructuredDestination({ bookingId: 'b-1' })).toBe('/bookings/b-1');
    expect(buildStructuredDestination({ officeId: 'o-1' })).toBe('/offices/o-1');
    expect(buildStructuredDestination({ employeeId: 'e-1' })).toBe('/employees?employee=e-1');
    expect(buildStructuredDestination({ incidentId: 'i-1' })).toBe('/safety/incidents/i-1');
  });

  it('rejects unsafe ids that could escape the path', () => {
    expect(buildStructuredDestination({ ticketId: '../../admin' })).toBeNull();
    expect(buildStructuredDestination({ routeId: 'a/b' })).toBeNull();
    expect(buildStructuredDestination({ employeeId: 'x?y=z' })).toBeNull();
  });
});

describe('resolveNotificationDestination', () => {
  it('returns null when there is nothing to navigate to', () => {
    expect(resolveNotificationDestination(notification())).toBeNull();
    expect(resolveNotificationDestination(notification({}))).toBeNull();
  });

  it('deep links ticket_created notifications', () => {
    const dest = resolveNotificationDestination(
      notification({ ticketId: 't-1', kind: 'ticket_created', actionUrl: '/support' }),
    );
    expect(dest).toBe('/support?ticket=t-1');
  });

  it('deep links ticket_reply notifications to the ticket detail page', () => {
    const dest = resolveNotificationDestination(
      notification({ ticketId: 't-1', kind: 'ticket_reply', messageId: 'm-42' }),
    );
    expect(dest).toBe('/support?ticket=t-1&message=m-42');
  });

  it('deep links ticket_status and ticket_reopened notifications', () => {
    for (const kind of ['ticket_status', 'ticket_reopened']) {
      expect(
        resolveNotificationDestination(notification({ ticketId: 't-2', kind, actionUrl: '/support' })),
      ).toBe('/support?ticket=t-2');
    }
  });

  it('resolves counterparty notifications that carry no actionUrl', () => {
    const dest = resolveNotificationDestination(
      notification({ ticketId: 't-3', ticketNumber: 'TCK-1', messageId: 'm-7', senderRole: 'EMPLOYEE' }),
    );
    expect(dest).toBe('/support?ticket=t-3&message=m-7');
  });

  it('honours explicit actionUrl for whitelisted module paths', () => {
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/billing/invoices' })),
    ).toBe('/billing/invoices');
    expect(
      resolveNotificationDestination(notification({ route: '/manager/updates-approvals' })),
    ).toBe('/manager/updates-approvals');
  });

  it('supports detail paths for invoices, routes, tickets, trips, and offices', () => {
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/billing/invoices/inv-9' })),
    ).toBe('/billing/invoices/inv-9');
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/routes/route-9' })),
    ).toBe('/routes/route-9');
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/support/tickets/t-9' })),
    ).toBe('/support/tickets/t-9');
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/live/trips/tr-9' })),
    ).toBe('/live/trips/tr-9');
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/offices/office-9' })),
    ).toBe('/offices/office-9');
  });

  it('rejects external and non-whitelisted destinations', () => {
    expect(
      resolveNotificationDestination(notification({ actionUrl: 'https://evil.example.com/x' })),
    ).toBeNull();
    expect(
      resolveNotificationDestination(notification({ actionUrl: '//evil.example.com' })),
    ).toBeNull();
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/not-a-portal-page' })),
    ).toBeNull();
    expect(
      resolveNotificationDestination(notification({ actionUrl: 'javascript:alert(1)' })),
    ).toBeNull();
  });

  it('never navigates externally even when structured ids are present', () => {
    const dest = resolveNotificationDestination(
      notification({ ticketId: 't-1', actionUrl: 'https://evil.example.com' }),
    );
    expect(dest).toBe('/support?ticket=t-1');
    expect(dest?.startsWith('/')).toBe(true);
  });

  it('prefers an explicit actionUrl that targets a different whitelisted module', () => {
    const dest = resolveNotificationDestination(
      notification({ ticketId: 't-1', actionUrl: '/reports' }),
    );
    expect(dest).toBe('/reports');
  });

  it('falls back to the structured link when actionUrl is not whitelisted', () => {
    const dest = resolveNotificationDestination(
      notification({ ticketId: 't-1', actionUrl: '/settings/routing' }),
    );
    expect(dest).toBe('/support?ticket=t-1');
  });

  it('deepens a same-module actionUrl with structured ids', () => {
    const dest = resolveNotificationDestination(
      notification({ ticketId: 't-1', messageId: 'm-1', actionUrl: '/support?foo=bar' }),
    );
    expect(dest).toBe('/support?ticket=t-1&message=m-1');
  });

  it('rewrites legacy /employee-support actionUrls to /support', () => {
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/employee-support' })),
    ).toBe('/support');
    expect(
      resolveNotificationDestination(notification({ actionUrl: '/manager/employee-support?x=1' })),
    ).toBe('/support?x=1');
  });
});
