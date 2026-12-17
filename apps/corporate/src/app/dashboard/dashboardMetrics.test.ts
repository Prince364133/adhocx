import { describe, expect, it } from 'vitest';
import {
  computeDailyTripActivity,
  computeLiveCommuteStatus,
  computeShiftDistribution,
  computeTripsByDirection,
  computeTripStatusBreakdown,
  computeVehicleBookingDistribution,
  formatDayAxisLabel,
  formatPctOneDecimal,
  formatRangeCompact,
  formatRangeDisplay,
  formatShiftTime12h,
  formatShortEmployeeName,
  getDateRangeLength,
} from './dashboardMetrics';
import type { CustomBookingListItem, Dashboard, RouteListItem, ShiftTemplate } from '../../lib/api/types';

function makeDashboard(overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    asOf: '2026-12-14T05:12:00.000Z',
    filter: {
      tenantId: 'tenant-1',
      officeId: null,
      from: '2026-12-08',
      to: '2026-12-14',
      direction: null,
      shiftTime: null,
      timezone: 'Asia/Kolkata',
    },
    trips: {
      total: 208,
      byStatus: {
        PLANNED: 4,
        DISPATCHING: 2,
        ASSIGNED: 2,
        IN_TRANSIT: 24,
        COMPLETED: 164,
        CANCELLED: 12,
      },
    },
    employeesServed: 300,
    requests: {
      total: 530,
      byStatus: {
        APPROVED: 8,
        PLANNED: 40,
        ASSIGNED: 40,
        IN_PROGRESS: 100,
        COMPLETED: 330,
        CANCELLED: 9,
        RESCHEDULED: 0,
        UNSERVED: 3,
      },
      cancelled: 9,
      noShows: 5,
      unserved: 0,
    },
    punctuality: {
      graceMinutes: 5,
      boardedStops: 468,
      measuredStops: 468,
      excludedNoArrival: 0,
      onTimePickups: 440,
      latePickups: 28,
      onTimePct: 94.02,
      avgDelayMinutes: 2.1,
    },
    seatUtilisation: {
      completedRoutes: 164,
      assignedSeats: 480,
      capacitySeats: 600,
      pct: 80,
    },
    safety: {
      sosAlerts: 5,
      byStatus: { ACTIVE: 1, RESOLVED: 3, FALSE_ALARM: 1 },
    },
    ...overrides,
  };
}

describe('dashboardMetrics', () => {
  it('formats date ranges and shift times accurately', () => {
    expect(formatRangeDisplay({ from: '2026-12-08', to: '2026-12-14' })).toBe('8 Dec – 14 Dec 2026');
    expect(formatRangeCompact({ from: '2026-12-08', to: '2026-12-14' })).toBe('8–14 Dec 2026');
    expect(formatRangeCompact({ from: '2026-11-28', to: '2026-12-04' })).toBe('28 Nov–4 Dec 2026');
    expect(formatRangeDisplay({ from: '2026-12-14', to: '2026-12-14' })).toBe('14 Dec 2026');
    expect(formatDayAxisLabel('2026-12-08')).toBe('Tue, 8 Dec');
    expect(formatShiftTime12h('06:00')).toBe('6:00 AM');
    expect(formatShiftTime12h('14:00')).toBe('2:00 PM');
    expect(formatShiftTime12h('22:00')).toBe('10:00 PM');
    expect(getDateRangeLength({ from: '2026-12-08', to: '2026-12-14' })).toBe(7);
    expect(formatShortEmployeeName('Ananya Rao')).toBe('Ananya R.');
  });

  it('computes trip status breakdown summing to 100% of total trips', () => {
    const breakdown = computeTripStatusBreakdown(makeDashboard());
    expect(breakdown.total).toBe(208);
    expect(breakdown.segments.map((s) => s.count)).toEqual([164, 24, 12, 8]);
    const sumCounts = breakdown.segments.reduce((acc, s) => acc + s.count, 0);
    expect(sumCounts).toBe(208);
    expect(formatPctOneDecimal(164, 208)).toBe('78.8%');
    expect(formatPctOneDecimal(24, 208)).toBe('11.5%');
    expect(formatPctOneDecimal(12, 208)).toBe('5.8%');
    expect(formatPctOneDecimal(8, 208)).toBe('3.8%');
  });

  it('handles zero totals safely without NaN', () => {
    const empty = computeTripStatusBreakdown(
      makeDashboard({
        trips: { total: 0, byStatus: {} },
      }),
    );
    expect(empty.total).toBe(0);
    expect(empty.segments.every((s) => s.pct === 0)).toBe(true);
    expect(formatPctOneDecimal(0, 0)).toBe('0.0%');
  });

  it('computes live commute status across today routes and requests without double counting', () => {
    const routes: RouteListItem[] = [
      {
        id: 'r1',
        tenantId: 't1',
        officeId: 'o1',
        shiftDate: '2026-12-14',
        shiftTime: '09:00',
        direction: 'LOGIN',
        vehicleCategory: 'SEDAN',
        maxCapacity: 4,
        assignedPassengerCount: 3,
        targetPickup1Time: '',
        targetOfficeArrivalTime: '',
        estDistanceMeters: 1000,
        estDurationSeconds: 600,
        status: 'IN_TRANSIT',
        stops: [
          { id: 's1', routeId: 'r1', stopSequence: 1, stopType: 'PICKUP', plannedEta: '', latitude: 0, longitude: 0, status: 'PENDING', employee: { id: 'e1', employeeCode: 'E1', fullName: 'A' } },
          { id: 's2', routeId: 'r1', stopSequence: 2, stopType: 'PICKUP', plannedEta: '', latitude: 0, longitude: 0, status: 'BOARDED', employee: { id: 'e2', employeeCode: 'E2', fullName: 'B' } },
          { id: 's3', routeId: 'r1', stopSequence: 3, stopType: 'PICKUP', plannedEta: '', latitude: 0, longitude: 0, status: 'NO_SHOW', employee: { id: 'e3', employeeCode: 'E3', fullName: 'C' } },
          // Office anchor stop (no employee) must be ignored
          { id: 's4', routeId: 'r1', stopSequence: 4, stopType: 'DROPOFF', plannedEta: '', latitude: 0, longitude: 0, status: 'PENDING', employee: null },
        ],
      },
      {
        id: 'r2',
        tenantId: 't1',
        officeId: 'o1',
        shiftDate: '2026-12-14',
        shiftTime: '06:00',
        direction: 'LOGIN',
        vehicleCategory: 'SUV',
        maxCapacity: 6,
        assignedPassengerCount: 2,
        targetPickup1Time: '',
        targetOfficeArrivalTime: '',
        estDistanceMeters: 1000,
        estDurationSeconds: 600,
        status: 'COMPLETED',
        stops: [
          { id: 's5', routeId: 'r2', stopSequence: 1, stopType: 'PICKUP', plannedEta: '', latitude: 0, longitude: 0, status: 'BOARDED', employee: { id: 'e4', employeeCode: 'E4', fullName: 'D' } },
          { id: 's6', routeId: 'r2', stopSequence: 2, stopType: 'PICKUP', plannedEta: '', latitude: 0, longitude: 0, status: 'CANCELLED', employee: { id: 'e5', employeeCode: 'E5', fullName: 'E' } },
        ],
      },
    ];

    const todayDash = makeDashboard({
      requests: {
        total: 10,
        byStatus: { APPROVED: 2, CANCELLED: 3 },
        cancelled: 3,
        noShows: 1,
        unserved: 0,
      },
    });

    const summary = computeLiveCommuteStatus(routes, todayDash);
    // awaiting = 1 pending stop + 2 unrouted APPROVED = 3
    // onTheWay = 1 boarded on IN_TRANSIT
    // reached = 1 boarded on COMPLETED
    // noShow = 1
    // cancelled = max(1 cancelled stop, 3 cancelled requests) = 3
    expect(summary.totalScheduled).toBe(9);
    expect(summary.segments.map((s) => s.count)).toEqual([3, 1, 1, 1, 3]);
  });

  it('computes daily trip activity (scheduled excludes cancelled) and marks today accurately', () => {
    const rows = [
      { shiftDate: '2026-12-08', direction: 'LOGIN', status: 'COMPLETED', vehicleNumber: null },
      { shiftDate: '2026-12-08', direction: 'LOGOUT', status: 'CANCELLED', vehicleNumber: null },
      { shiftDate: '2026-12-14', direction: 'LOGIN', status: 'IN_TRANSIT', vehicleNumber: null },
    ];
    const series = computeDailyTripActivity(
      rows,
      { from: '2026-12-08', to: '2026-12-14' },
      '2026-12-14',
    );
    expect(series).toHaveLength(7);
    expect(series[0]).toEqual({
      date: '2026-12-08',
      label: 'Tue, 8 Dec',
      trips: 2,
      scheduled: 1,
      completed: 1,
      isToday: false,
    });
    expect(series[1]).toEqual({
      date: '2026-12-09',
      label: 'Wed, 9 Dec',
      trips: 0,
      scheduled: 0,
      completed: 0,
      isToday: false,
    });
    expect(series[6]).toEqual({
      date: '2026-12-14',
      label: 'Mon, 14 Dec',
      trips: 1,
      scheduled: 1,
      completed: 0,
      isToday: true,
    });
  });

  it('computes employee shift distribution for active shifts', () => {
    const shifts: ShiftTemplate[] = [
      { id: '1', name: 'Morning shift', loginTime: '06:00', logoutTime: '14:00', isOvernight: false, isActive: true, employeeIds: Array.from({ length: 42 }, (_, i) => `e${i}`) },
      { id: '2', name: 'Night shift', loginTime: '22:00', logoutTime: '06:00', isOvernight: true, isActive: true, employeeIds: Array.from({ length: 18 }, (_, i) => `n${i}`) },
      { id: '3', name: 'Disabled shift', loginTime: '10:00', logoutTime: '18:00', isOvernight: false, isActive: false, employeeIds: ['x1'] },
    ];
    const summary = computeShiftDistribution(shifts);
    expect(summary.totalAssigned).toBe(60);
    expect(summary.items).toHaveLength(2);
    expect(summary.items[0].name).toBe('Morning shift');
    expect(summary.items[0].timeRange).toBe('6:00 AM – 2:00 PM');
    expect(summary.items[0].pct).toBeCloseTo(70, 5);
    expect(summary.items[1].pct).toBeCloseTo(30, 5);
  });

  it('combines route vehicle categories and custom bookings within selected IST date range', () => {
    const reportRows = [
      { shiftDate: '2026-12-08', direction: 'LOGIN', status: 'COMPLETED', vehicleCategory: 'SEDAN', vehicleNumber: null },
      { shiftDate: '2026-12-09', direction: 'LOGIN', status: 'COMPLETED', vehicleCategory: 'SEDAN', vehicleNumber: null },
      { shiftDate: '2026-12-10', direction: 'LOGIN', status: 'COMPLETED', vehicleCategory: 'SUV', vehicleNumber: null },
    ];
    const customBookings: CustomBookingListItem[] = [
      {
        id: 'b1',
        batchId: null,
        vehicleType: 'SUV',
        quantity: 2,
        assignedQuantity: 2,
        status: 'COMPLETED',
        pickupAddress: 'A',
        dropAddress: 'B',
        reportingTime: '2026-12-11T05:00:00.000Z', // 10:30 IST on 2026-12-11 (inside range)
        isScheduled: false,
        hasEscort: false,
        totalAmount: 500,
        ratePerVehicle: 250,
        distanceKm: 10,
        chargeRupees: 500,
        rider: null,
        bookedBy: null,
        drivers: [],
        notes: null,
        createdAt: '2026-12-11T04:00:00.000Z',
      },
      {
        id: 'b2',
        batchId: null,
        vehicleType: 'SEDAN',
        quantity: 5,
        assignedQuantity: 0,
        status: 'CANCELLED', // excluded
        pickupAddress: 'A',
        dropAddress: 'B',
        reportingTime: '2026-12-11T05:00:00.000Z',
        isScheduled: false,
        hasEscort: false,
        totalAmount: 500,
        ratePerVehicle: 100,
        distanceKm: 10,
        chargeRupees: 500,
        rider: null,
        bookedBy: null,
        drivers: [],
        notes: null,
        createdAt: '2026-12-11T04:00:00.000Z',
      },
      {
        id: 'b3',
        batchId: null,
        vehicleType: 'SEDAN',
        quantity: 3,
        assignedQuantity: 3,
        status: 'COMPLETED',
        pickupAddress: 'A',
        dropAddress: 'B',
        reportingTime: '2026-12-01T05:00:00.000Z', // outside range
        isScheduled: false,
        hasEscort: false,
        totalAmount: 500,
        ratePerVehicle: 100,
        distanceKm: 10,
        chargeRupees: 500,
        rider: null,
        bookedBy: null,
        drivers: [],
        notes: null,
        createdAt: '2026-12-01T04:00:00.000Z',
      },
    ];

    const dist = computeVehicleBookingDistribution(
      reportRows,
      customBookings,
      { from: '2026-12-08', to: '2026-12-14' },
    );
    expect(dist.totalBookings).toBe(5);
    expect(dist.items).toEqual([
      { key: 'SUV', label: 'SUV', count: 3, pct: 60 },
      { key: 'SEDAN', label: 'Sedan', count: 2, pct: 40 },
    ]);
  });

  it('computes trips by direction ordered Login then Logout with rounded percentages', () => {
    const rows = [
      { shiftDate: '2026-12-08', direction: 'LOGOUT', status: 'COMPLETED', vehicleNumber: null },
      { shiftDate: '2026-12-08', direction: 'LOGIN', status: 'COMPLETED', vehicleNumber: null },
      { shiftDate: '2026-12-09', direction: 'LOGIN', status: 'CANCELLED', vehicleNumber: null },
    ];
    const breakdown = computeTripsByDirection(rows);
    expect(breakdown.total).toBe(3);
    expect(breakdown.segments).toEqual([
      { label: 'Login', count: 2, pct: 66.7, color: '#5728B2' },
      { label: 'Logout', count: 1, pct: 33.3, color: '#8B5CF6' },
    ]);

    const empty = computeTripsByDirection([]);
    expect(empty.total).toBe(0);
    expect(empty.segments).toEqual([]);
  });
});
