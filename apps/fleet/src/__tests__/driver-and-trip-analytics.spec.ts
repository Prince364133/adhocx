import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fleetApi } from '../lib/api/client';

describe('Fleet Driver Analytics, Trip Detail & Excel Export', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('passes analytics query params in getDriverDetail and trip params in listTrips/getTripDetail', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'd1', items: [] }),
    });
    vi.stubGlobal('fetch', fetchSpy);

    await fleetApi.getDriverDetail('d1', {
      from: '2026-12-01',
      to: '2026-12-04',
      granularity: 'MONTHLY',
      source: 'CORPORATE_ETS',
      status: 'COMPLETED',
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/drivers/d1?from=2026-12-01&to=2026-12-04&granularity=MONTHLY&source=CORPORATE_ETS&status=COMPLETED'),
      expect.any(Object),
    );

    await fleetApi.listTrips({ source: 'ON_DEMAND', status: 'COMPLETED', page: 2, limit: 20 });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/trips?source=ON_DEMAND&status=COMPLETED&page=2&limit=20'),
      expect.any(Object),
    );

    await fleetApi.getTripDetail('t1', 'CORPORATE_ETS');
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/trips/t1?source=CORPORATE_ETS'),
      expect.any(Object),
    );
  });

  it('renders Driver Detail side menu, Daily/Monthly rejection toggle, documents, and Excel export', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../app/drivers/[driverId]/page.tsx'),
      'utf8',
    );
    expect(src).toContain('Overview & Rejection Rate');
    expect(src).toContain('Trips & Earnings');
    expect(src).toContain('Offer Accept / Reject Log');
    expect(src).toContain('Vehicle & Assignment');
    expect(src).toContain('Uploaded Documents');
    expect(src).toContain('Export Excel (.xlsx)');
    expect(src).toContain('Per Day');
    expect(src).toContain('Monthly');
    expect(src).toContain('downloadDriverExcel');
  });

  it('renders Trip Detail route map, financial attribution, and client/driver details', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../app/trips/[tripId]/page.tsx'),
      'utf8',
    );
    expect(src).toContain('Route Map & Stops');
    expect(src).toContain('Financial Attribution (Money From This Trip)');
    expect(src).toContain('Net Fleet Earnings');
    expect(src).toContain('Client / Customer Details');
    expect(src).toContain('Assigned Driver & Vehicle');
    expect(src).toContain('TripRouteMap');
  });

  it('uses the calendar range picker and imports trips from the ledger', () => {
    const tripsSrc = fs.readFileSync(
      path.resolve(__dirname, '../app/trips/page.tsx'),
      'utf8',
    );
    const accountSrc = fs.readFileSync(
      path.resolve(__dirname, '../app/account/page.tsx'),
      'utf8',
    );

    expect(tripsSrc).toContain('DateRangePickerPopover');
    expect(tripsSrc).toContain('Import Excel (.xlsx)');
    expect(tripsSrc).toContain('Download Template');
    expect(tripsSrc).not.toContain('Export Excel (.xlsx)');
    expect(tripsSrc).not.toContain('type="date"');
    expect(accountSrc).not.toContain('Request Profile Update');
  });
});
