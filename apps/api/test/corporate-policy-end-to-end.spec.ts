import { BadRequestException } from '@nestjs/common';
import { CorporateTenantPolicyService, DEFAULT_TENANT_POLICY } from '../src/domains/corporate/tenants/corporate-tenant-policy.service';
import { CorporateRoutingController } from '../src/domains/corporate/routing/corporate-routing.controller';
import { CorporateRoutePlannerService } from '../src/domains/corporate/routing/corporate-route-planner.service';
import { CorporateTripExecutionService } from '../src/domains/corporate/execution/corporate-trip-execution.service';
import { CorporateSafetyService } from '../src/domains/corporate/safety/corporate-safety.service';
import { CorporateReplanningService } from '../src/domains/corporate/replanning/corporate-replanning.service';
import { isWithinNightShiftWindow, istWallClockToUtc } from '../src/domains/corporate/replanning/cutoff-policy';
import { resolvePlannerDefaultsFromPolicy } from '../../ops/src/lib/policyHelpers';
import { FakeDb, FakeRedis, fakeAudit } from './helpers/ws-f-fake-db';

describe('Corporate Settings -> Ops & Backend End-to-End Policy Synchronization', () => {
  it('saves all 13 Corporate Settings fields, retrieves active policy, and maps all 13 fields into Ops Planner defaults', async () => {
    const db = new FakeDb();
    const audit = fakeAudit();
    const now = new Date('2026-12-08T10:00:00.000Z');
    db.table('corporateTenant').rows.set('t1', { id: 't1', code: 'ACME', name: 'Acme', status: 'ACTIVE' });
    (db as any).vehiclePricingTier = {
      findMany: jest.fn(async () => [
        { vehicleType: 'SEDAN', seatingCapacity: '4 seats', isActive: true },
        { vehicleType: 'SUV', seatingCapacity: '6 seats', isActive: true },
      ]),
    };

    const policySvc = new CorporateTenantPolicyService(db as any, audit as any);
    const saved = await policySvc.createPolicyVersion(
      't1',
      {
        defaultVehicleCategory: 'ALL',
        defaultCapacity: 4,
        officeRadiusKm: 25,
        maxRouteDistanceKm: 35,
        maxDetourRatio: 1.35,
        maxRideMinutes: 90,
        routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
        officeArrivalBufferMinutes: 20,
        stopDwellMinutes: 7,
        avoidTolls: false,
        avoidHighways: true,
        nightShiftStart: '21:00',
        nightShiftEnd: '05:30',
      },
      'corp-admin-1',
      now,
    );

    const effective = await policySvc.getEffectivePolicy('t1', now);
    expect(effective).toMatchObject({
      version: saved.version,
      defaultVehicleCategory: 'ALL',
      defaultCapacity: 4,
      officeRadiusKm: 25,
      maxRouteDistanceKm: 35,
      maxDetourRatio: 1.35,
      maxRideMinutes: 90,
      routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
      officeArrivalBufferMinutes: 20,
      stopDwellMinutes: 7,
      avoidTolls: false,
      avoidHighways: true,
      nightShiftStart: '21:00',
      nightShiftEnd: '05:30',
    });

    const opsDefaults = resolvePlannerDefaultsFromPolicy(effective as any);
    expect(opsDefaults).toEqual({
      vehicleCategory: 'ALL',
      cabCapacity: 4,
      officeRadiusKm: 25,
      maxTripKm: 35,
      maxDetourRatio: 1.35,
      maxRideMinutes: 90,
      stopDwellMinutes: 7,
      bufferMinutes: 20,
      routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
      avoidTolls: false,
      avoidHighways: true,
      nightShiftStart: '21:00',
      nightShiftEnd: '05:30',
      policyVersion: saved.version,
    });
  });

  it('buildPlanOptions leaves omitted fields undefined so planFromFile uses active tenant policy (including mixed-fleet ALL capacity)', async () => {
    const planFromFile = jest.fn(async () => ({ routes: [] }));
    const controller = new CorporateRoutingController({} as any, {} as any, { planFromFile } as any);

    await controller.planFromFile(
      { buffer: Buffer.from('csv'), originalname: 'roster.csv' } as any,
      { tenantId: 't1', officeId: 'o1', direction: 'LOGIN' },
    );

    expect(planFromFile).toHaveBeenCalledWith(
      expect.any(Buffer),
      'roster.csv',
      expect.objectContaining({
        tenantId: 't1',
        officeId: 'o1',
        vehicleCategory: undefined,
        officeRadiusKm: undefined,
        maxTripKm: undefined,
        maxDetourRatio: undefined,
        maxRideMinutes: undefined,
        routingPreference: undefined,
        avoidTolls: undefined,
        avoidHighways: undefined,
      }),
    );

    // Verify planFromFile & commitPlanToDatabase enforce policy defaultCapacity even when defaultVehicleCategory is ALL
    const createdRoutes: any[] = [];
    const db: any = {
      vehiclePricingTier: {
        findMany: jest.fn(async () => [
          { vehicleType: 'SEDAN', seatingCapacity: '4 seats', isActive: true },
          { vehicleType: 'SUV', seatingCapacity: '6 seats', isActive: true },
        ]),
      },
      corporateOffice: {
        findUnique: jest.fn(async () => ({
          id: 'o1',
          tenantId: 't1',
          name: 'HQ',
          addressText: 'Mindspace, Hyderabad',
          latitude: 17.44,
          longitude: 78.38,
        })),
      },
      corporateTenantPolicy: {
        findFirst: jest.fn(async () => ({
          ...DEFAULT_TENANT_POLICY,
          defaultVehicleCategory: 'ALL',
          defaultCapacity: 2,
          stopDwellMinutes: 6,
          officeRadiusKm: 25,
          maxRouteDistanceKm: 30,
          routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
          avoidTolls: false,
          avoidHighways: true,
          nightShiftStart: '21:00',
          nightShiftEnd: '05:00',
        })),
      },
      corporateEmployee: { findFirst: jest.fn(async () => null) },
      corporateRoute: {
        create: jest.fn(async ({ data }: any) => {
          const r = { id: 'r1', ...data };
          createdRoutes.push(r);
          return r;
        }),
      },
      corporateRouteStop: { create: jest.fn(async ({ data }: any) => data) },
      $transaction: jest.fn(async (fn: any) => fn(db)),
    };

    const planner = new CorporateRoutePlannerService({} as any, {} as any, db);
    await expect(
      planner.commitPlanToDatabase({
        tenantId: 't1',
        officeId: 'o1',
        shiftDate: '2026-12-10',
        shiftTime: '09:00',
        direction: 'LOGIN',
        vehicleCategory: 'ALL',
        plan: {
          office: { name: 'HQ', lat: 17.44, lng: 78.38 },
          routes: [
            {
              cab: 1,
              cabType: 'SUV',
              departureDateTime: '2026-12-10T02:30:00.000Z',
              requiredArrivalDateTime: '2026-12-10T03:30:00.000Z',
              distanceKm: 5,
              driveMinutes: 15,
              stops: [
                { name: 'Emp 1', phoneNumber: '+919900000001', address: 'A', lat: 17.45, lng: 78.39 },
                { name: 'Emp 2', phoneNumber: '+919900000002', address: 'B', lat: 17.46, lng: 78.40 },
                { name: 'Emp 3', phoneNumber: '+919900000003', address: 'C', lat: 17.47, lng: 78.41 },
              ],
            },
          ],
        } as any,
      }),
    ).rejects.toThrow(/seats 2/);
  });

  it('evaluates nightShiftStart/nightShiftEnd boundaries accurately across routing and safety', async () => {
    expect(isWithinNightShiftWindow('21:30', '21:00', '05:00')).toBe(true);
    expect(isWithinNightShiftWindow('20:30', '21:00', '05:00')).toBe(false);
    expect(isWithinNightShiftWindow('05:30', '21:00', '05:00')).toBe(false);
    expect(isWithinNightShiftWindow('02:00', '01:00', '04:00')).toBe(true);

    // Safety service uses tenant nightShiftStart / nightShiftEnd for telemetry loss severity
    const db: any = {
      corporateRoute: {
        findMany: jest.fn(async () => [
          {
            id: 'r-night',
            tenantId: 't1',
            shiftTime: '20:30',
            driverId: 'd1',
            updatedAt: new Date(Date.now() - 10 * 60_000),
            tenant: { name: 'Acme' },
            driver: { fullName: 'Ravi', phone: '+919900000001' },
          },
        ]),
        update: jest.fn(async () => ({})),
      },
      corporateTenantPolicy: {
        findFirst: jest.fn(async () => ({ nightShiftStart: '21:00', nightShiftEnd: '05:00' })),
      },
      corporateTripEvent: { findFirst: jest.fn(async () => null) },
    };
    const notifications = { emitEvent: jest.fn() };
    const safety = new CorporateSafetyService(db, notifications as any, fakeAudit() as any);
    await safety.detectTelemetryLoss(180);

    // 20:30 is outside custom 21:00..05:00 window, so severity is P1_HIGH (not P0_CRITICAL)
    expect(notifications.emitEvent).toHaveBeenCalledWith(
      'admin:command-center:tracking-loss',
      'CORPORATE_TRACKING_LOSS_ALERT',
      expect.objectContaining({ isNightShift: false, severity: 'P1_HIGH' }),
    );
  });

  it('CorporateTripExecutionService honors configured stop dwell seconds for arriveAtStop and markNoShow', async () => {
    const redisClient = { set: jest.fn(async () => 'OK'), del: jest.fn(async () => 1) };
    const redis: any = { getClient: () => redisClient };
    const db: any = {
      corporateRoute: {
        findUnique: jest.fn(async () => ({
          id: 'r1',
          tenantId: 't1',
          driverId: 'd1',
          status: 'ASSIGNED',
          stops: [
            {
              id: 's1',
              stopSequence: 1,
              stopType: 'PICKUP',
              employeeId: 'e1',
              status: 'PENDING',
              latitude: 17.45,
              longitude: 78.38,
              boardingOtp: '1234',
              dwellBufferSeconds: 480, // 8 minutes from tenant policy
            },
          ],
        })),
        update: jest.fn(async () => ({})),
      },
      corporateRouteStop: {
        update: jest.fn(async () => ({})),
        findUnique: jest.fn(async () => ({
          id: 's1',
          routeId: 'r1',
          stopType: 'PICKUP',
          employeeId: 'e1',
          status: 'ARRIVED',
          dwellBufferSeconds: 480,
          actualArrivalTime: new Date(Date.now() - 360 * 1000), // 6 min elapsed (< 8 min)
          route: { tenantId: 't1', driverId: 'd1' },
        })),
      },
    };
    const notifications = { emitEvent: jest.fn() };
    const riderNotifier: any = { notifyArrived: jest.fn(async () => ({})), notifyDropped: jest.fn(async () => ({})) };
    const exec = new CorporateTripExecutionService(db, redis, notifications as any, fakeAudit() as any, riderNotifier);

    const arrived = await exec.arriveAtStop('r1', 's1', { driverLatitude: 17.45, driverLongitude: 78.38 });
    expect(arrived.countdownRemainingSeconds).toBe(480);
    expect(redisClient.set).toHaveBeenCalledWith('corporate:stop:timer:s1', expect.any(String), 'EX', 480);

    await expect(exec.markNoShow('r1', 's1', {})).rejects.toThrow(BadRequestException);
    await expect(exec.markNoShow('r1', 's1', {})).rejects.toThrow(/8-minute wait window/);
  });

  it('CorporateReplanningService applies tenant stopDwellMinutes and officeArrivalBufferMinutes when creating/replanning routes', async () => {
    const db = new FakeDb();
    const redis = new FakeRedis();
    const notifications = { emitEvent: jest.fn() };
    const now = new Date('2026-12-08T10:00:00.000Z');

    db.table('corporateTenant').rows.set('t1', { id: 't1', code: 'ACME', name: 'Acme', status: 'ACTIVE' });
    db.table('corporateOffice').rows.set('o1', { id: 'o1', tenantId: 't1', code: 'HQ', latitude: 17.44, longitude: 78.37, isActive: true });
    db.table('corporateTenantPolicy').rows.set('p1', {
      id: 'p1',
      tenantId: 't1',
      version: 1,
      effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
      ...DEFAULT_TENANT_POLICY,
      stopDwellMinutes: 8,
      officeArrivalBufferMinutes: 15,
      cancelCutoffHours: 1,
    });
    db.table('corporateEmployee').rows.set('e1', { id: 'e1', tenantId: 't1', officeId: 'o1', employeeCode: 'E1', fullName: 'Alice', gender: 'FEMALE' });
    db.table('corporateTransportRequest').rows.set('req1', {
      id: 'req1',
      tenantId: 't1',
      employeeId: 'e1',
      scheduledDate: new Date('2026-12-10T00:00:00.000Z'),
      shiftTime: '08:00',
      direction: 'LOGIN',
      pickupLat: 17.46,
      pickupLng: 78.39,
      dropoffLat: 17.44,
      dropoffLng: 78.37,
      h3PickupIndex: '8860a25997fffff',
      status: 'APPROVED',
      idempotencyHash: 'h1',
    });

    const replan = new CorporateReplanningService(db as any, redis as any, notifications as any, fakeAudit() as any);
    const res = await replan.rescheduleRequest('req1', '09:00', { now });

    expect(res.insertion?.routeId).toBeTruthy();
    const createdStop = [...db.table('corporateRouteStop').rows.values()].find((s: any) => s.employeeId === 'e1')!;
    expect(createdStop.dwellBufferSeconds).toBe(480);

    const createdRoute = db.table('corporateRoute').rows.get(res.insertion!.routeId)!;
    const expectedAnchor = new Date(istWallClockToUtc('2026-12-10', '09:00').getTime() - 15 * 60_000);
    expect(new Date(createdRoute.targetOfficeArrivalTime).getTime()).toBe(expectedAnchor.getTime());
  });
});
