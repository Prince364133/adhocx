import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { Sidebar } from '../components/layout/Sidebar';
import FleetShiftsPage from '../app/shifts/page';

describe('Sidebar Navigation, Forbidden Routes & Role-Based UI Gating', () => {
  it('renders authorized Fleet navigation items without standalone Notifications item and excludes forbidden modules', () => {
    const html = renderToStaticMarkup(
      <Sidebar
        fleetName="Metro Logistics"
        userRole="FLEET_OWNER"
        onRequestLogout={() => undefined}
      />,
    );

    expect(html).toContain('AdhocX Fleet Portal');
    expect(html).toContain('/adhocx_icon.svg');
    expect(html).not.toContain('Metro Logistics');
    expect(html).toContain('Dashboard');
    expect(html).toContain('Vehicle Management');
    expect(html).toContain('Vehicles &amp; Shifts');
    expect(html).toContain('Driver Management');
    expect(html).toContain('Live Operations');
    expect(html).toContain('Trips &amp; Routes');
    expect(html).toContain('Earnings &amp; Payouts');
    expect(html).toContain('Driver Incentives');
    expect(html).toContain('Support Center');
    expect(html).toContain('Account');
    expect(html).not.toContain('href="/notifications"');
    expect(html).toContain('Sign Out');

    expect(html).toContain('href="/vehicles"');
    expect(html).toContain('href="/shifts"');
    expect(html).toContain('href="/trips"');
    // Strictly excluded standalone modules per PRD
    expect(html).not.toContain('href="/settings"');
    expect(html).not.toContain('href="/coupons"');
  });

  it('renders active /shifts Vehicle and Shift Management page', () => {
    const html = renderToStaticMarkup(<FleetShiftsPage />);
    expect(html).toContain('Vehicle &amp; Shift Management');
  });

  it('enforces FLEET_OWNER gating, confirmation dialogs, and header notifications across Fleet Portal pages', () => {
    const readAppFile = (rel: string) =>
      fs.readFileSync(path.resolve(__dirname, '..', 'app', rel), 'utf8');

    const dashboardSrc = readAppFile('dashboard/page.tsx');
    expect(dashboardSrc).toContain('DashboardSkeleton');
    expect(dashboardSrc).not.toContain('Disable Code');

    const shellSrc = fs.readFileSync(
      path.resolve(__dirname, '..', 'components', 'layout', 'FleetShell.tsx'),
      'utf8',
    );
    expect(shellSrc).toContain('Mark all read');
    expect(shellSrc).toContain('Fleet Code copied');

    const driversSrc = readAppFile('drivers/page.tsx');
    expect(driversSrc).toContain('FLEET_OWNER');
    expect(driversSrc).toContain('ConfirmDialog');
    expect(driversSrc).toContain('TablePageSkeleton');

    const liveOpsSrc = readAppFile('live-operations/page.tsx');
    expect(liveOpsSrc).toContain('lastRefreshedAt');
    expect(liveOpsSrc).toContain('TablePageSkeleton');

    const earningsSrc = readAppFile('earnings/page.tsx');
    expect(earningsSrc).toContain('FLEET_OWNER');
    expect(earningsSrc).toContain('ConfirmDialog');
    expect(earningsSrc).toContain('CardsGridSkeleton');

    const incentivesSrc = readAppFile('incentives/page.tsx');
    expect(incentivesSrc).toContain('FLEET_OWNER');
    expect(incentivesSrc).toContain('ConfirmDialog');

    const supportSrc = readAppFile('support/page.tsx');
    expect(supportSrc).toContain('ConfirmDialog');
    expect(supportSrc).toContain('DrawerSkeleton');
  });
});
