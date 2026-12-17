import { describe, expect, it } from 'vitest';
import {
  computeLast7DaysTrips,
  computeRideHealth,
  computeShiftCoverage,
  computeWorkforceSummary,
  extractEmployeeArea,
  groupEmployeesByArea,
} from './employeeMetrics';
import type { AttendanceRow, ShiftTemplate } from '../../lib/api/types';

describe('employeeMetrics', () => {
  it('evaluates ride health rules accurately (0 Good, 1-2 Fair, 3+ Watch)', () => {
    expect(computeRideHealth(0)).toEqual({ status: 'Good', tone: 'success', noShows: 0 });
    expect(computeRideHealth(-2)).toEqual({ status: 'Good', tone: 'success', noShows: 0 });
    expect(computeRideHealth(1)).toEqual({ status: 'Fair', tone: 'warning', noShows: 1 });
    expect(computeRideHealth(2)).toEqual({ status: 'Fair', tone: 'warning', noShows: 2 });
    expect(computeRideHealth(3)).toEqual({ status: 'Watch', tone: 'danger', noShows: 3 });
    expect(computeRideHealth(7)).toEqual({ status: 'Watch', tone: 'danger', noShows: 7 });
  });

  it('extracts employee area from structured locality, address, or office fallback', () => {
    expect(
      extractEmployeeArea({
        areaOrLocality: 'Madhapur',
        homeAddress: '12, Road 2, Kondapur, Hyderabad, Telangana, 500084',
        office: 'HQ',
      }),
    ).toBe('Madhapur');

    expect(
      extractEmployeeArea({
        homeAddress: 'Plot 42, Jubilee Hills Road, Mehdipatnam, Hyderabad, Telangana, 500028',
      }),
    ).toBe('Mehdipatnam');

    expect(
      extractEmployeeArea({
        homeAddress: 'Road 4, Dilsukhnagar, Hyderabad, Telangana, 500060',
      }),
    ).toBe('Dilsukhnagar');

    expect(extractEmployeeArea({ office: 'KIA HQ' })).toBe('KIA HQ');
    expect(extractEmployeeArea({})).toBe('Unspecified');
  });

  it('groups employees by area sorted descending by headcount with case normalization', () => {
    const groups = groupEmployeesByArea([
      { areaOrLocality: 'Madhapur' },
      { areaOrLocality: 'madhapur' },
      { areaOrLocality: 'Mehdipatnam' },
      { homeAddress: '12, Main Rd, Kukatpally, Hyderabad, Telangana, 500072' },
    ]);

    expect(groups).toEqual([
      { area: 'Madhapur', count: 2, pct: 50 },
      { area: 'Kukatpally', count: 1, pct: 25 },
      { area: 'Mehdipatnam', count: 1, pct: 25 },
    ]);
  });

  it('computes workforce summary counts from employees and attendance rows', () => {
    const attendance = new Map<string, AttendanceRow>([
      [
        'e1',
        {
          employeeId: 'e1',
          employeeCode: 'E1',
          fullName: 'A',
          officeId: 'o1',
          department: null,
          scheduledRides: 10,
          boarded: 7,
          noShows: 3,
          cancellations: 0,
          lateDays: 1,
        },
      ],
      [
        'e2',
        {
          employeeId: 'e2',
          employeeCode: 'E2',
          fullName: 'B',
          officeId: 'o1',
          department: null,
          scheduledRides: 8,
          boarded: 7,
          noShows: 1,
          cancellations: 0,
          lateDays: 0,
        },
      ],
    ]);

    const summary = computeWorkforceSummary(
      [
        { id: 'e1', status: 'Active', gender: 'MALE', managerUserId: null },
        { id: 'e2', status: 'Active', gender: 'FEMALE', managerUserId: 'm1' },
        { id: 'e3', status: 'Inactive', gender: 'OTHER', managerUserId: null },
      ],
      attendance,
    );

    expect(summary).toEqual({
      total: 3,
      active: 2,
      inactive: 1,
      male: 1,
      female: 1,
      other: 1,
      withoutManager: 2,
      repeatNoShows: 1,
    });
  });

  it('computes 7-day trip volume and shift coverage accurately', () => {
    const trips = computeLast7DaysTrips(
      [
        { shiftDate: '2026-12-14', direction: 'LOGIN', status: 'COMPLETED', vehicleNumber: null },
        { shiftDate: '2026-12-16', direction: 'LOGIN', status: 'IN_TRANSIT', vehicleNumber: null },
        { shiftDate: '2026-12-16', direction: 'LOGOUT', status: 'PLANNED', vehicleNumber: null },
      ],
      '2026-12-16',
    );
    expect(trips.total).toBe(3);
    expect(trips.maxCount).toBe(2);
    expect(trips.points).toHaveLength(7);
    expect(trips.points[6]).toMatchObject({ date: '2026-12-16', day: 'Wed', count: 2, isPeak: true, isToday: true });

    const shifts: ShiftTemplate[] = [
      { id: 's1', name: 'shift1', loginTime: '09:00', logoutTime: '18:00', isOvernight: false, isActive: true, employeeIds: ['1', '2', '3'] },
      { id: 's2', name: 'shift2', loginTime: '14:00', logoutTime: '22:00', isOvernight: false, isActive: true, employeeIds: ['4'] },
    ];
    const coverage = computeShiftCoverage(shifts, 4);
    expect(coverage.totalAssigned).toBe(4);
    expect(coverage.segments.map((s) => ({ name: s.name, pct: s.pct }))).toEqual([
      { name: 'shift1', pct: 75 },
      { name: 'shift2', pct: 25 },
    ]);
  });
});
