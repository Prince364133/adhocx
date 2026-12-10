import { ManualDispatchService } from '../src/modules/manual-dispatch/manual-dispatch.service';

/**
 * Unit coverage for the OPS-011 eligibility hardening inside ManualDispatchService:
 * duty hours, scheduled-trip overlap, seat capacity, DL/insurance expiry.
 * The evaluator is private; tests invoke it through the prototype with stubbed deps.
 */

function makeService() {
  const svc = Object.create(ManualDispatchService.prototype) as any;
  // requirementWindow() only needs haversine distance; pin it to 10 km (~24 min at 25 km/h).
  svc.locations = { calculateDistanceKm: () => 10 };
  return svc as ManualDispatchService;
}

const REQUIREMENT = {
  vehicleType: 'SEDAN',
  pickupLat: 12.97,
  pickupLng: 77.59,
  dropLat: 12.99,
  dropLng: 77.61,
  reportingTime: new Date(Date.now() + 60 * 60 * 1000), // +1h
};

function makeDriver(overrides: any = {}): any {
  return {
    id: 'drv-1',
    userId: 'usr-1',
    fullName: 'Test Driver',
    verificationStatus: 'VERIFIED',
    availabilityStatus: 'AVAILABLE',
    vehicleType: 'SEDAN',
    currentLat: 12.98,
    currentLng: 77.6,
    lastLocationAt: new Date(),
    user: { status: 'ACTIVE' },
    vehicles: [{ vehicleType: 'SEDAN', seatCapacity: 4, insuranceExpiry: new Date(Date.now() + 365 * 864e5) }],
    trips: [],
    ...overrides,
  };
}

const CAPACITIES = new Map<string, number>([
  ['SEDAN', 3],
  ['SUV', 6],
]);

function evaluate(svc: ManualDispatchService, driver: any, requirement: any = REQUIREMENT, profile?: any) {
  return (svc as any).evaluateDriverEligibility(driver, requirement, undefined, profile, CAPACITIES);
}

describe('ManualDispatchService eligibility hardening', () => {
  const svc = makeService();

  it('passes a clean available driver', () => {
    const res = evaluate(svc, makeDriver(), REQUIREMENT, { dutySeconds24h: 0, activeWindows: [] });
    expect(res.eligible).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('rejects when committed duty exceeds 12h in the rolling 24h window', () => {
    const res = evaluate(svc, makeDriver(), REQUIREMENT, {
      dutySeconds24h: 12 * 3600 - 600, // 11h50m committed + ~24m requirement > 12h
      activeWindows: [],
    });
    expect(res.eligible).toBe(false);
    expect(res.reasons).toContain('DUTY_HOURS_EXCEEDED');
  });

  it('allows duty just under the cap', () => {
    const res = evaluate(svc, makeDriver(), REQUIREMENT, {
      dutySeconds24h: 10 * 3600,
      activeWindows: [],
    });
    expect(res.reasons).not.toContain('DUTY_HOURS_EXCEEDED');
  });

  it('flags ROUTE_TIME_OVERLAP for a scheduled ASSIGNED trip inside the window', () => {
    const reqStart = new Date(REQUIREMENT.reportingTime).getTime();
    const res = evaluate(svc, makeDriver(), REQUIREMENT, {
      dutySeconds24h: 0,
      activeWindows: [{ startMs: reqStart - 30 * 60_000, endMs: reqStart + 10 * 60_000, status: 'ASSIGNED' }],
    });
    expect(res.eligible).toBe(false);
    expect(res.reasons).toContain('ROUTE_TIME_OVERLAP');
  });

  it('flags DRIVER_HAS_ACTIVE_TRIP for an IN_PROGRESS trip overlapping the window', () => {
    const reqStart = new Date(REQUIREMENT.reportingTime).getTime();
    const res = evaluate(svc, makeDriver(), REQUIREMENT, {
      dutySeconds24h: 0,
      activeWindows: [{ startMs: reqStart - 2 * 3600_000, endMs: reqStart + 3600_000, status: 'IN_PROGRESS' }],
    });
    expect(res.reasons).toContain('DRIVER_HAS_ACTIVE_TRIP');
  });

  it('allows a future ASSIGNED trip outside the turnaround window', () => {
    const reqStart = new Date(REQUIREMENT.reportingTime).getTime();
    const res = evaluate(svc, makeDriver(), REQUIREMENT, {
      dutySeconds24h: 0,
      activeWindows: [{ startMs: reqStart + 6 * 3600_000, endMs: reqStart + 8 * 3600_000, status: 'ASSIGNED' }],
    });
    expect(res.reasons).not.toContain('ROUTE_TIME_OVERLAP');
    expect(res.reasons).not.toContain('DRIVER_HAS_ACTIVE_TRIP');
  });

  it('rejects INSUFFICIENT_SEAT_CAPACITY when itinerary needs more seats than any vehicle', () => {
    const requirement = {
      ...REQUIREMENT,
      customBookingItinerary: { passengers: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }, { id: 'p4' }, { id: 'p5' }] },
    };
    const res = evaluate(svc, makeDriver(), requirement, { dutySeconds24h: 0, activeWindows: [] });
    expect(res.eligible).toBe(false);
    expect(res.reasons).toContain('INSUFFICIENT_SEAT_CAPACITY');
  });

  it('passes capacity when a vehicle seatCapacity covers the itinerary', () => {
    const requirement = {
      ...REQUIREMENT,
      customBookingItinerary: { passengers: [{ id: 'p1' }, { id: 'p2' }] },
    };
    const res = evaluate(svc, makeDriver(), requirement, { dutySeconds24h: 0, activeWindows: [] });
    expect(res.reasons).not.toContain('INSUFFICIENT_SEAT_CAPACITY');
  });

  it('rejects DL_EXPIRED drivers', () => {
    const res = evaluate(svc, makeDriver({ dlExpiry: new Date(Date.now() - 864e5) }), REQUIREMENT, {
      dutySeconds24h: 0,
      activeWindows: [],
    });
    expect(res.reasons).toContain('DL_EXPIRED');
  });

  it('rejects INSURANCE_EXPIRED when every vehicle insurance lapsed before trip end', () => {
    const res = evaluate(
      svc,
      makeDriver({
        vehicles: [{ vehicleType: 'SEDAN', seatCapacity: 4, insuranceExpiry: new Date(Date.now() + 864e5) }],
      }),
      REQUIREMENT,
      { dutySeconds24h: 0, activeWindows: [] },
    );
    // insurance expires tomorrow but requirement is ~1.4h out — still valid; use past date instead
    const res2 = evaluate(
      svc,
      makeDriver({
        vehicles: [{ vehicleType: 'SEDAN', seatCapacity: 4, insuranceExpiry: new Date(Date.now() - 864e5) }],
      }),
      REQUIREMENT,
      { dutySeconds24h: 0, activeWindows: [] },
    );
    expect(res.reasons).not.toContain('INSURANCE_EXPIRED');
    expect(res2.reasons).toContain('INSURANCE_EXPIRED');
  });

  it('warns INSURANCE_UNVERIFIED when a vehicle lacks insurance data', () => {
    const res = evaluate(
      svc,
      makeDriver({ vehicles: [{ vehicleType: 'SEDAN', seatCapacity: 4 }] }),
      REQUIREMENT,
      { dutySeconds24h: 0, activeWindows: [] },
    );
    expect(res.warnings).toContain('INSURANCE_UNVERIFIED');
    expect(res.reasons).not.toContain('INSURANCE_EXPIRED');
  });
});
