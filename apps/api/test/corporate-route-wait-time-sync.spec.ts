import { UserRole } from '@adhocx/contracts';
import { CorporateTenantPolicyService, DEFAULT_TENANT_POLICY } from '../src/domains/corporate/tenants/corporate-tenant-policy.service';
import { CorporateRouteDirectionsService } from '../src/domains/corporate/routing/corporate-route-directions.service';
import { CorporateRoutingController } from '../src/domains/corporate/routing/corporate-routing.controller';
import { CorporateRoutePlannerService } from '../src/domains/corporate/routing/corporate-route-planner.service';
import { FakeDb, fakeAudit } from './helpers/ws-f-fake-db';

function withRouteRelations(db: FakeDb): FakeDb {
  const routeTable = db.table('corporateRoute') as any;
  routeTable.def = {
    relations: {
      office: (r: any, d: FakeDb) => d.table('corporateOffice').rows.get(r.officeId) ?? null,
      stops: (r: any, d: FakeDb) =>
        [...d.table('corporateRouteStop').rows.values()]
          .filter((s: any) => s.routeId === r.id)
          .sort((a: any, b: any) => a.stopSequence - b.stopSequence),
    },
    relationTables: { office: 'corporateOffice', stops: 'corporateRouteStop' },
  };
  const stopTable = db.table('corporateRouteStop') as any;
  stopTable.def = {
    ...(stopTable.def ?? {}),
    relations: {
      employee: (s: any, d: FakeDb) => (s.employeeId ? d.table('corporateEmployee').rows.get(s.employeeId) ?? null : null),
      route: (s: any, d: FakeDb) => d.table('corporateRoute').rows.get(s.routeId) ?? null,
    },
    relationTables: { employee: 'corporateEmployee', route: 'corporateRoute' },
  };
  return db;
}

function createInMemoryRedis() {
  const store = new Map<string, string>();
  return {
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    del: jest.fn(async (key: string) => {
      store.delete(key);
    }),
    acquireLockToken: jest.fn(async () => 'lock-token'),
  };
}

describe('Corporate policy stopDwellMinutes propagation to Ops Route Detail', () => {
  it('syncs PENDING employee stops and invalidates directions cache on immediate policy update without touching active/completed routes', async () => {
    const db = withRouteRelations(new FakeDb());
    const redis = createInMemoryRedis();
    const audit = fakeAudit();
    const now = new Date('2026-12-08T10:00:00.000Z');

    db.table('corporateTenant').rows.set('t1', { id: 't1', code: 'ACME', name: 'Acme Corp', status: 'ACTIVE' });
    db.table('corporateTenantPolicy').rows.set('p1', {
      id: 'p1',
      tenantId: 't1',
      version: 1,
      effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
      ...DEFAULT_TENANT_POLICY,
      stopDwellMinutes: 10,
    });

    // Unstarted PLANNED route: 2 pending employee stops (600s each) + 1 office stop (0s), estDurationSeconds = 2400 (1200 drive + 1200 dwell)
    db.table('corporateRoute').rows.set('r-planned', {
      id: 'r-planned',
      tenantId: 't1',
      officeId: 'o1',
      status: 'PLANNED',
      estDurationSeconds: 2400,
    });
    db.table('corporateRouteStop').rows.set('s-p1', {
      id: 's-p1',
      routeId: 'r-planned',
      stopSequence: 1,
      stopType: 'PICKUP',
      employeeId: 'e1',
      employeeName: 'Alice',
      status: 'PENDING',
      dwellBufferSeconds: 600,
    });
    db.table('corporateRouteStop').rows.set('s-p2', {
      id: 's-p2',
      routeId: 'r-planned',
      stopSequence: 2,
      stopType: 'PICKUP',
      employeeId: 'e2',
      employeeName: 'Bob',
      status: 'PENDING',
      dwellBufferSeconds: 600,
    });
    db.table('corporateRouteStop').rows.set('s-office', {
      id: 's-office',
      routeId: 'r-planned',
      stopSequence: 3,
      stopType: 'DROPOFF',
      employeeId: null,
      employeeName: null,
      status: 'PENDING',
      dwellBufferSeconds: 0,
    });

    // Active IN_TRANSIT route: must NOT be modified
    db.table('corporateRoute').rows.set('r-transit', {
      id: 'r-transit',
      tenantId: 't1',
      officeId: 'o1',
      status: 'IN_TRANSIT',
      estDurationSeconds: 2400,
    });
    db.table('corporateRouteStop').rows.set('s-t1', {
      id: 's-t1',
      routeId: 'r-transit',
      stopSequence: 1,
      stopType: 'PICKUP',
      employeeId: 'e3',
      employeeName: 'Charlie',
      status: 'ARRIVED',
      dwellBufferSeconds: 600,
    });

    // Cached directions for r-planned
    await redis.set('corp:route:dir:r-planned', JSON.stringify({ totalDwellSeconds: 1200, legs: [] }));

    const policySvc = new CorporateTenantPolicyService(db as any, audit as any, redis as any);
    await policySvc.createPolicyVersion('t1', { stopDwellMinutes: 4 }, 'admin-1', now);

    // Unstarted route stops updated to 240s (4m), office stop remains 0s, estDurationSeconds adjusted from 2400 -> 1680
    expect(db.table('corporateRouteStop').rows.get('s-p1')!.dwellBufferSeconds).toBe(240);
    expect(db.table('corporateRouteStop').rows.get('s-p2')!.dwellBufferSeconds).toBe(240);
    expect(db.table('corporateRouteStop').rows.get('s-office')!.dwellBufferSeconds).toBe(0);
    expect(db.table('corporateRoute').rows.get('r-planned')!.estDurationSeconds).toBe(1680);

    // Directions cache invalidated
    expect(await redis.get('corp:route:dir:r-planned')).toBeNull();

    // Active IN_TRANSIT route untouched
    expect(db.table('corporateRouteStop').rows.get('s-t1')!.dwellBufferSeconds).toBe(600);
    expect(db.table('corporateRoute').rows.get('r-transit')!.estDurationSeconds).toBe(2400);
  });

  it('does not update pending routes when effectiveFrom is in the future', async () => {
    const db = withRouteRelations(new FakeDb());
    const redis = createInMemoryRedis();
    const audit = fakeAudit();
    const now = new Date('2026-12-08T10:00:00.000Z');
    const later = new Date('2026-12-09T10:00:00.000Z');

    db.table('corporateTenant').rows.set('t1', { id: 't1', code: 'ACME', name: 'Acme Corp', status: 'ACTIVE' });
    db.table('corporateRoute').rows.set('r-planned', {
      id: 'r-planned',
      tenantId: 't1',
      officeId: 'o1',
      status: 'PLANNED',
      estDurationSeconds: 1800,
    });
    db.table('corporateRouteStop').rows.set('s-p1', {
      id: 's-p1',
      routeId: 'r-planned',
      stopSequence: 1,
      stopType: 'PICKUP',
      employeeId: 'e1',
      employeeName: 'Alice',
      status: 'PENDING',
      dwellBufferSeconds: 600,
    });

    const policySvc = new CorporateTenantPolicyService(db as any, audit as any, redis as any);
    await policySvc.createPolicyVersion('t1', { stopDwellMinutes: 3, effectiveFrom: later }, 'admin-1', now);

    expect(db.table('corporateRouteStop').rows.get('s-p1')!.dwellBufferSeconds).toBe(600);
  });

  it('getRouteById returns policyStopDwellMinutes and bypasses stale directions cache when stop dwell changes', async () => {
    const redis = createInMemoryRedis();
    const mockRoutesAdapter = {
      computeRoute: jest.fn(async () => ({
        durationSeconds: 600,
        distanceMeters: 4000,
        distanceKm: 4,
        optimizedIntermediateWaypointIndex: [0],
        legs: [
          { durationSeconds: 300, distanceMeters: 2000 },
          { durationSeconds: 300, distanceMeters: 2000 },
        ],
        encodedPolyline: 'poly',
        decodedPath: [
          [17.44, 78.37],
          [17.45, 78.38],
          [17.46, 78.39],
        ],
        isRealRoad: true,
      })),
    };

    const routeRow = {
      id: 'route-1',
      tenantId: 't1',
      officeId: 'o1',
      status: 'PLANNED',
      direction: 'LOGIN',
      estDurationSeconds: 1800,
      estDistanceMeters: 4000,
      targetPickup1Time: new Date('2026-12-10T03:00:00.000Z'),
      targetOfficeArrivalTime: new Date('2026-12-10T03:30:00.000Z'),
      tenant: { id: 't1', code: 'ACME', name: 'Acme' },
      office: { id: 'o1', name: 'HQ', addressText: 'Mindspace', latitude: 17.46, longitude: 78.39 },
      stops: [
        {
          id: 's1',
          stopSequence: 1,
          stopType: 'PICKUP',
          employeeId: 'e1',
          employeeName: 'Alice',
          latitude: 17.44,
          longitude: 78.37,
          plannedEta: new Date('2026-12-10T03:00:00.000Z'),
          dwellBufferSeconds: 600, // stale DB dwell = 10m
          boardingOtp: '1234',
          status: 'PENDING',
          employee: { id: 'e1', fullName: 'Alice', phoneNumber: '+919900000001', locations: [] },
        },
        {
          id: 's2',
          stopSequence: 2,
          stopType: 'DROPOFF',
          employeeId: null,
          employeeName: null,
          latitude: 17.46,
          longitude: 78.39,
          plannedEta: new Date('2026-12-10T03:30:00.000Z'),
          dwellBufferSeconds: 0,
          boardingOtp: '------',
          status: 'PENDING',
          employee: null,
        },
      ],
    };

    // Seed stale cached directions with 600s dwell
    await redis.set(
      'corp:route:dir:route-1',
      JSON.stringify({
        routeId: 'route-1',
        totalDwellSeconds: 600,
        legs: [{ fromStopId: 's1', dwellBufferSeconds: 600 }],
      }),
    );

    const db: any = {
      corporateRoute: { findUnique: jest.fn(async () => routeRow) },
      corporateTenantPolicy: { findFirst: jest.fn(async () => ({ stopDwellMinutes: 4 })) },
    };

    const directionsSvc = new CorporateRouteDirectionsService(db, mockRoutesAdapter as any, redis as any);
    const controller = new CorporateRoutingController({} as any, db, undefined, directionsSvc);

    const detail: any = await controller.getRouteById('route-1', 'true', { user: { role: UserRole.OPS } });
    expect(detail.policyStopDwellMinutes).toBe(4);
    expect(detail.stops[0].dwellBufferSeconds).toBe(240);
    expect(detail.stops[1].dwellBufferSeconds).toBe(0);
    expect(detail.estDurationSeconds).toBe(1440);
    expect(detail.directions.totalDwellSeconds).toBe(240);
    expect(detail.directions.legs[0].dwellBufferSeconds).toBe(240);
  });

  it('uses tenant stopDwellMinutes policy in createManualRoute and addRouteStop', async () => {
    const db = withRouteRelations(new FakeDb());
    db.table('corporateTenant').rows.set('t1', { id: 't1', code: 'ACME', name: 'Acme Corp', status: 'ACTIVE' });
    db.table('corporateOffice').rows.set('o1', {
      id: 'o1',
      tenantId: 't1',
      code: 'HQ',
      name: 'Acme HQ',
      addressText: 'Mindspace, Hyderabad',
      latitude: 17.44,
      longitude: 78.37,
      isActive: true,
    });
    db.table('corporateTenantPolicy').rows.set('p1', {
      id: 'p1',
      tenantId: 't1',
      version: 1,
      effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
      ...DEFAULT_TENANT_POLICY,
      stopDwellMinutes: 7,
    });

    const planner = new CorporateRoutePlannerService({} as any, {} as any, db as any);
    const created: any = await planner.createManualRoute({
      tenantId: 't1',
      officeId: 'o1',
      shiftDate: '2026-12-10',
      shiftTime: '09:00',
      direction: 'LOGIN',
      vehicleCategory: 'SEDAN',
      maxCapacity: 3,
      stops: [{ name: 'Alice', phoneNumber: '+919900000001', address: 'Gachibowli', lat: 17.43, lng: 78.35 }],
    });

    const empStop = created.stops.find((s: any) => Boolean(s.employeeId || s.employeeName));
    expect(empStop.dwellBufferSeconds).toBe(420);

    const added: any = await planner.addRouteStop(created.id, {
      name: 'Bob',
      phoneNumber: '+919900000002',
      address: 'Kondapur',
      lat: 17.46,
      lng: 78.36,
    });
    expect(added.dwellBufferSeconds).toBe(420);
  });
});
