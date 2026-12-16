import { BadRequestException } from '@nestjs/common';
import {
  buildDriverAnalytics,
  buildDriverAvailabilityLogs,
  buildDriverKpiAndClients,
  buildDriverReviews,
  buildDriverUnifiedTrips,
  parseDriverDateRange,
} from '../src/modules/admin/driver-analytics.helper';

describe('driver-analytics.helper (Phase 1)', () => {
  const mockDb: any = {
    trip: {
      findMany: jest.fn(),
    },
    corporateRoute: {
      findMany: jest.fn(),
    },
    corporateDriverEarning: {
      findMany: jest.fn(),
    },
    driverAvailabilityLog: {
      findMany: jest.fn(),
    },
    review: {
      findMany: jest.fn(),
    },
    corporateTripFeedback: {
      findMany: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.trip.findMany.mockResolvedValue([
      {
        id: 'trip-1',
        status: 'COMPLETED',
        actualDistanceM: 12500,
        selectedRouteDistanceM: 12000,
        actualDurationSeconds: 1800,
        totalDriverEarnings: 450,
        driverRate: 400,
        startedAt: new Date('2026-12-10T04:00:00.000Z'),
        completedAt: new Date('2026-12-10T04:30:00.000Z'),
        createdAt: new Date('2026-12-10T03:50:00.000Z'),
        pickupAddress: 'Hitech City',
        dropAddress: 'Airport',
        pickupLat: 17.4435,
        pickupLng: 78.3772,
        dropLat: 17.2403,
        dropLng: 78.4294,
        customGuestCount: 1,
        customPassengerDetails: [{ name: 'Rohan', phone: '+919999999999' }],
        vendorId: 'vendor-1',
        vendor: {
          id: 'vendor-1',
          organizationName: 'Acme Travels',
          fullName: 'Ravi',
          phone: '+919888888888',
          user: { email: 'ravi@acme.in' },
        },
        requirement: null,
      },
      {
        id: 'trip-2',
        status: 'CANCELLED',
        actualDistanceM: 0,
        selectedRouteDistanceM: 5000,
        actualDurationSeconds: 0,
        totalDriverEarnings: 200,
        driverRate: 200,
        startedAt: null,
        completedAt: null,
        createdAt: new Date('2026-12-11T06:00:00.000Z'),
        pickupAddress: 'Madhapur',
        dropAddress: 'Gachibowli',
        vendorId: null,
        vendor: null,
        requirement: null,
      },
    ]);

    mockDb.corporateRoute.findMany.mockResolvedValue([
      {
        id: 'route-1',
        status: 'COMPLETED',
        shiftDate: new Date('2026-12-10T00:00:00.000Z'),
        actualDistanceMeters: 18000,
        estDistanceMeters: 17500,
        actualDurationSeconds: 2400,
        estDurationSeconds: 2100,
        startedAt: new Date('2026-12-10T10:00:00.000Z'),
        completedAt: new Date('2026-12-10T10:40:00.000Z'),
        createdAt: new Date('2026-12-10T09:30:00.000Z'),
        assignedPassengerCount: 2,
        tenantId: 'tenant-1',
        tenant: { id: 'tenant-1', name: 'Infosys Hyd' },
        office: { id: 'off-1', name: 'STP Campus', addressText: 'Pocharam' },
        stops: [
          {
            id: 'stop-1',
            stopSequence: 1,
            stopType: 'PICKUP',
            addressText: 'Kukatpally',
            latitude: 17.4948,
            longitude: 78.3996,
            employeeName: 'Ananya',
            employeePhone: '+919111111111',
            status: 'PICKED_UP',
          },
        ],
      },
    ]);

    mockDb.corporateDriverEarning.findMany.mockResolvedValue([
      { routeId: 'route-1', totalEarnedPaise: 65000, createdAt: new Date('2026-12-10T10:45:00.000Z') },
    ]);

    mockDb.driverAvailabilityLog.findMany.mockResolvedValue([
      {
        id: 'log-1',
        previousStatus: 'OFFLINE',
        newStatus: 'AVAILABLE',
        durationSec: 7200,
        source: 'DRIVER_APP',
        startedAt: new Date('2026-12-10T03:00:00.000Z'),
        endedAt: new Date('2026-12-10T05:00:00.000Z'),
      },
      {
        id: 'log-2',
        previousStatus: 'AVAILABLE',
        newStatus: 'BUSY',
        durationSec: 3600,
        source: 'TRIP_START',
        startedAt: new Date('2026-12-11T05:00:00.000Z'),
        endedAt: new Date('2026-12-11T06:00:00.000Z'),
      },
    ]);

    mockDb.review.findMany.mockResolvedValue([
      {
        id: 'rev-1',
        tripId: 'trip-1',
        rating: 5,
        feedback: 'Very polite and punctual',
        reviewer: { fullName: 'Rohan' },
        createdAt: new Date('2026-12-10T05:00:00.000Z'),
      },
    ]);

    mockDb.corporateTripFeedback.findMany.mockResolvedValue([
      {
        id: 'cfb-1',
        routeId: 'route-1',
        rating: 4,
        feltSafe: true,
        tags: ['SAFE_DRIVING'],
        comment: 'Smooth ride',
        employee: { fullName: 'Ananya' },
        createdAt: new Date('2026-12-10T11:00:00.000Z'),
      },
    ]);
  });

  it('parseDriverDateRange handles lifetime, valid range, and rejects invalid/inverted ranges', () => {
    expect(parseDriverDateRange()).toEqual({
      isCustom: false,
      start: null,
      end: null,
      startIso: null,
      endIso: null,
    });

    const valid = parseDriverDateRange('2026-12-01', '2026-12-10');
    expect(valid.isCustom).toBe(true);
    expect(valid.start).toBeInstanceOf(Date);
    expect(valid.end).toBeInstanceOf(Date);

    expect(() => parseDriverDateRange('not-a-date')).toThrow(BadRequestException);
    expect(() => parseDriverDateRange('2026-12-15', '2026-12-10')).toThrow(BadRequestException);
  });

  it('buildDriverKpiAndClients aggregates lifetime KPIs, daily averages, and clients', async () => {
    const range = parseDriverDateRange();
    const { kpiSummary, clientsSummary } = await buildDriverKpiAndClients(
      mockDb,
      'driver-1',
      range,
    );

    expect(kpiSummary.totalTrips).toBe(3);
    expect(kpiSummary.completedTrips).toBe(2);
    expect(kpiSummary.cancelledTrips).toBe(1);
    expect(kpiSummary.onDemandTrips).toBe(2);
    expect(kpiSummary.corporateRoutes).toBe(1);
    // 12.5 km (trip-1) + 0 km (trip-2 cancelled, actualDistanceM=0) + 18.0 km (route-1) = 30.5 km
    expect(kpiSummary.totalDistanceKm).toBe(30.5);
    // 450 (trip-1 completed) + 0 (trip-2 cancelled) + 650 (route-1 paise/100) = 1100
    expect(kpiSummary.totalEarnings).toBe(1100);
    // (7200 + 3600) / 3600 = 3.0 hrs
    expect(kpiSummary.totalActiveHours).toBe(3);
    expect(kpiSummary.activeDaysCount).toBe(2);
    expect(kpiSummary.dailyAvgTrips).toBe(1.5);
    expect(kpiSummary.dailyAvgActiveHours).toBe(1.5);

    expect(clientsSummary).toHaveLength(2);
    expect(clientsSummary.map((c) => c.name).sort()).toEqual(['Acme Travels', 'Infosys Hyd']);
  });

  it('buildDriverAnalytics buckets by day and filters by custom date range', async () => {
    const range = parseDriverDateRange('2026-12-10', '2026-12-10');
    const res = await buildDriverAnalytics(mockDb, 'driver-1', 'day', range);

    expect(res.granularity).toBe('day');
    expect(res.range.isCustom).toBe(true);
    expect(res.buckets).toHaveLength(1);
    expect(res.buckets[0]).toMatchObject({
      dateKey: '2026-12-10',
      tripsCount: 2,
      completedCount: 2,
      distanceKm: 30.5,
      earnings: 1100,
    });
  });

  it('buildDriverAvailabilityLogs returns active hours and session logs', async () => {
    const res = await buildDriverAvailabilityLogs(
      mockDb,
      'driver-1',
      parseDriverDateRange(),
    );
    expect(res.totalActiveHours).toBe(3);
    expect(res.activeDaysCount).toBe(2);
    expect(res.dailyAvgActiveHours).toBe(1.5);
    expect(res.logs).toHaveLength(2);
  });

  it('buildDriverUnifiedTrips returns unified trips with customer and passenger details', async () => {
    const res = await buildDriverUnifiedTrips(mockDb, 'driver-1', {
      range: parseDriverDateRange(),
      page: 1,
      limit: 10,
    });

    expect(res.total).toBe(3);
    const corp = res.items.find((i) => i.sourceType === 'CORPORATE');
    expect(corp?.customer.name).toBe('Infosys Hyd');
    expect(corp?.customer.officeName).toBe('STP Campus');
    expect(corp?.customer.passengers[0].name).toBe('Ananya');

    const onDemand = res.items.find((i) => i.id === 'trip-1');
    expect(onDemand?.customer.name).toBe('Acme Travels');
    expect(onDemand?.customer.passengers[0].name).toBe('Rohan');
  });

  it('buildDriverReviews merges on-demand reviews and corporate feedback', async () => {
    const res = await buildDriverReviews(mockDb, 'driver-1');
    expect(res.reviews).toHaveLength(2);
    expect(res.safetySummary).toEqual({ feltSafeCount: 1, totalFeedbacks: 1 });
  });
});
