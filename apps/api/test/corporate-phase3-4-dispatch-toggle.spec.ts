import { ConflictException } from '@nestjs/common';
import { CorporateDispatchService, CorporateDispatchKeys } from '../src/domains/corporate/dispatch/corporate-dispatch.service';
import { CorporateDispatchSchedulerService } from '../src/domains/corporate/dispatch/corporate-dispatch-scheduler.service';
import { CorporateOperationsService } from '../src/domains/corporate/operations/corporate-operations.service';
import { CorporateRoutingController } from '../src/domains/corporate/routing/corporate-routing.controller';
import { istWallClockToUtc } from '../src/domains/corporate/replanning/cutoff-policy';
import { attachSortedSets } from './helpers/fake-sorted-sets';

describe('Phase 3 & 4: Dispatch T-30m (10m @ 10km + 20m arrival) and Route ON/OFF Toggle (6h Rule)', () => {
  const MIN = 60_000;

  describe('Phase 3 dispatch window & radius verification', () => {
    it('starts search at T-30m (07:15 IST for 07:45 IST pickup), searches 10 km immediately, leaves >=20m arrival, and skips disabled routes', async () => {
      const pickup1Ms = istWallClockToUtc('2026-12-20', '07:45').getTime(); // 02:15Z
      const kv = new Map<string, { value: string; expiresAtMs?: number }>();
      const sets = new Map<string, Set<string>>();
      let nowMs = pickup1Ms - 35 * MIN; // 07:10 IST

      const redisClient: any = {
        get: jest.fn(async (k: string) => kv.get(k)?.value ?? null),
        set: jest.fn(async (k: string, value: string, ...args: any[]) => {
          let exSec: number | undefined;
          let nx = false;
          for (let i = 0; i < args.length; i++) {
            if (args[i] === 'EX') exSec = Number(args[++i]);
            if (args[i] === 'NX') nx = true;
          }
          if (nx && kv.has(k)) return null;
          kv.set(k, { value, expiresAtMs: exSec ? nowMs + exSec * 1000 : undefined });
          return 'OK';
        }),
        del: jest.fn(async (k: string) => {
          kv.delete(k);
          sets.delete(k);
          return 1;
        }),
        ttl: jest.fn(async () => 60),
        sadd: jest.fn(async (k: string, m: string) => {
          if (!sets.has(k)) sets.set(k, new Set());
          sets.get(k)!.add(m);
          return 1;
        }),
        srem: jest.fn(async () => 1),
        smembers: jest.fn(async (k: string) => Array.from(sets.get(k) || [])),
        expire: jest.fn(async () => 1),
      };
      const redisService: any = {
        getClient: jest.fn(() => redisClient),
        acquireLockToken: jest.fn(async () => 'tok'),
        releaseLockToken: jest.fn(async () => undefined),
      };
      attachSortedSets(redisClient, redisService);

      const routes = new Map<string, any>([
        [
          'route-enabled',
          {
            id: 'route-enabled',
            tenantId: 't1',
            officeId: 'off-1',
            shiftDate: new Date('2026-12-20T00:00:00.000Z'),
            shiftTime: '09:00',
            direction: 'LOGIN',
            vehicleCategory: 'SEDAN',
            assignedPassengerCount: 3,
            estDistanceMeters: 50_000,
            estDurationSeconds: 4500, // 75m (07:45 IST -> 09:00 IST)
            status: 'PLANNED',
            isEnabled: true,
            dispatchStatus: 'PENDING',
            dispatchAttempts: 0,
            targetPickup1Time: new Date(pickup1Ms),
            targetOfficeArrivalTime: istWallClockToUtc('2026-12-20', '09:00'),
            driverId: null,
            vehicleId: null,
            tenant: { id: 't1', name: 'Acme Corp' },
            office: { id: 'off-1', name: 'HQ', latitude: 17.44, longitude: 78.38 },
            stops: [{ stopSequence: 1, stopType: 'PICKUP', latitude: 17.41, longitude: 78.35, dwellBufferSeconds: 300 }],
          },
        ],
        [
          'route-disabled',
          {
            id: 'route-disabled',
            tenantId: 't1',
            officeId: 'off-1',
            shiftDate: new Date('2026-12-20T00:00:00.000Z'),
            shiftTime: '09:00',
            direction: 'LOGIN',
            vehicleCategory: 'SEDAN',
            assignedPassengerCount: 2,
            estDistanceMeters: 20_000,
            estDurationSeconds: 2700,
            status: 'PLANNED',
            isEnabled: false,
            dispatchStatus: 'PENDING',
            dispatchAttempts: 0,
            targetPickup1Time: new Date(pickup1Ms),
            targetOfficeArrivalTime: istWallClockToUtc('2026-12-20', '09:00'),
            driverId: null,
            vehicleId: null,
            tenant: { id: 't1', name: 'Acme Corp' },
            office: { id: 'off-1', name: 'HQ', latitude: 17.44, longitude: 78.38 },
            stops: [{ stopSequence: 1, stopType: 'PICKUP', latitude: 17.42, longitude: 78.36, dwellBufferSeconds: 300 }],
          },
        ],
      ]);

      const driver1 = {
        id: 'drv-1',
        userId: 'u-drv-1',
        fullName: 'Ramesh',
        phone: '+919900000001',
        vehicleType: 'SEDAN',
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'AVAILABLE',
        vehicles: [{ id: 'veh-1', driverId: 'drv-1', vehicleType: 'SEDAN', verificationStatus: 'VERIFIED', seats: 4, insuranceExpiry: new Date('2027-12-31T00:00:00Z') }],
      };

      const db: any = {
        corporateTenantPolicy: { findFirst: jest.fn(async () => null) }, // Use updated platform defaults!
        corporateRoute: {
          findMany: jest.fn(async ({ where }: any) =>
            Array.from(routes.values()).filter((r) => {
              if (where?.status && r.status !== where.status) return false;
              if (where?.isEnabled !== undefined && r.isEnabled !== where.isEnabled) return false;
              return true;
            }),
          ),
          findUnique: jest.fn(async ({ where }: any) => routes.get(where.id) ?? null),
          update: jest.fn(async ({ where, data }: any) => {
            const r = routes.get(where.id);
            Object.assign(r, data);
            return r;
          }),
          updateMany: jest.fn(async ({ where, data }: any) => {
            const r = routes.get(where.id);
            if (!r) return { count: 0 };
            if (where.status && r.status !== where.status) return { count: 0 };
            if (where.isEnabled !== undefined && r.isEnabled !== where.isEnabled) return { count: 0 };
            Object.assign(r, data);
            return { count: 1 };
          }),
        },
        driver: {
          findMany: jest.fn(async () => [driver1]),
          findUnique: jest.fn(async () => driver1),
        },
        vehicle: { findFirst: jest.fn(async () => ({ id: 'veh-1', registrationNumber: 'TS09AA1234', model: 'Dzire' })) },
        corporateDriverRateCard: { findFirst: jest.fn(async () => null) },
        corporateDriverEarning: { create: jest.fn(async ({ data }: any) => data) },
        $transaction: jest.fn(async (fn: any) => fn(db)),
      };

      const findNearbyDrivers = jest.fn(async () => [{ driverId: 'drv-1', distanceKm: 7.5 }]);
      const trafficEstimator: any = {
        estimateRouteDuration: jest.fn(async () => ({
          durationInTrafficSec: 3600,
          staticDurationSec: 3600,
          distanceMeters: 50_000,
          source: 'GOOGLE',
        })),
      };
      const dispatch = new CorporateDispatchService(
        db,
        redisService,
        { emitEvent: jest.fn(), sendPushToUser: jest.fn(async () => undefined) } as any,
        { log: jest.fn(async () => undefined) } as any,
        { findNearbyDrivers } as any,
        trafficEstimator,
      );
      const scheduler = new CorporateDispatchSchedulerService(
        db,
        dispatch,
        { emitEvent: jest.fn() } as any,
        { log: jest.fn(async () => undefined) } as any,
        redisService,
      );

      // At T-35m (07:10 IST): still too early (search starts T-30m)
      let res = await scheduler.tick(nowMs);
      expect(res.dispatchedRoutes).toEqual([]);
      expect(routes.get('route-enabled').status).toBe('PLANNED');

      // At T-30m (07:15 IST): searches within 10 km immediately; route-disabled is skipped
      nowMs = pickup1Ms - 30 * MIN;
      res = await scheduler.tick(nowMs);
      expect(res.dispatchedRoutes).toEqual(['route-enabled']);
      expect(findNearbyDrivers).toHaveBeenCalledWith(17.41, 78.35, 10);
      expect(kv.has(CorporateDispatchKeys.offer('route-enabled'))).toBe(true);
      expect(routes.get('route-disabled').status).toBe('PLANNED');

      // Direct call to dispatchRoute for disabled route returns ROUTE_DISABLED
      const disabledAttempt = await dispatch.dispatchRoute('route-disabled');
      expect(disabledAttempt.status).toBe('ROUTE_DISABLED');
    });
  });

  describe('Phase 4 Route ON/OFF Toggle with 6-Hour Cutoff Enforcement', () => {
    function buildOpsHarness(routeInit: any) {
      let routeState = { ...routeInit };
      const stopsState = routeInit.stops.map((s: any) => ({ ...s }));
      const requestsState = new Map<string, any>(
        stopsState
          .filter((s: any) => s.transportRequestId)
          .map((s: any) => [s.transportRequestId, { id: s.transportRequestId, status: 'PLANNED' }]),
      );

      const db: any = {
        corporateTenantPolicy: { findFirst: jest.fn(async () => null) }, // default 6h cutoff
        corporateRoute: {
          findUnique: jest.fn(async () => ({ ...routeState, stops: stopsState.map((s: any) => ({ ...s })) })),
          updateMany: jest.fn(async ({ where, data }: any) => {
            if (where.status && routeState.status !== where.status) return { count: 0 };
            if (where.isEnabled !== undefined && routeState.isEnabled !== where.isEnabled) return { count: 0 };
            routeState = { ...routeState, ...data };
            return { count: 1 };
          }),
        },
        corporateRouteStop: {
          updateMany: jest.fn(async ({ where, data }: any) => {
            let count = 0;
            for (const s of stopsState) {
              const idMatch = !where.id?.in || where.id.in.includes(s.id);
              const statusMatch = !where.status?.in && !where.status
                ? true
                : typeof where.status === 'string'
                  ? s.status === where.status
                  : where.status.in.includes(s.status);
              if (idMatch && statusMatch) {
                s.status = data.status;
                count++;
              }
            }
            return { count };
          }),
        },
        corporateTransportRequest: {
          updateMany: jest.fn(async ({ where, data }: any) => {
            let count = 0;
            for (const req of requestsState.values()) {
              if (where.id?.in && !where.id.in.includes(req.id)) continue;
              req.status = data.status;
              count++;
            }
            return { count };
          }),
        },
        $transaction: jest.fn(async (fn: any) => fn(db)),
      };

      const redis: any = {
        acquireLockToken: jest.fn(async () => 'lock-tok'),
        releaseLockToken: jest.fn(async () => undefined),
        zrem: jest.fn(async () => 1),
      };
      const notifications: any = { emitEvent: jest.fn(), sendPushToUser: jest.fn(async () => undefined) };
      const riderNotifier: any = { notifyRouteCancelled: jest.fn(async () => []) };
      const ops = new CorporateOperationsService(
        db,
        redis,
        notifications,
        { log: jest.fn(async () => undefined) } as any,
        {} as any,
        riderNotifier,
      );
      return { ops, notifications, riderNotifier, getRoute: () => routeState, getStops: () => stopsState, getRequests: () => requestsState };
    }

    it('keeps 6:00 PM ride running when toggled OFF at 1:00 PM (< 6 hours notice)', async () => {
      const now1pm = istWallClockToUtc('2026-12-20', '13:00');
      const pickup6pm = istWallClockToUtc('2026-12-20', '18:00');
      const harness = buildOpsHarness({
        id: 'route-6pm',
        tenantId: 't1',
        shiftDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '18:00',
        direction: 'LOGOUT',
        status: 'PLANNED',
        isEnabled: true,
        driverId: null,
        targetPickup1Time: pickup6pm,
        stops: [{ id: 's1', employeeId: 'emp-1', transportRequestId: 'req-1', status: 'PENDING', employee: { id: 'emp-1', managerUserId: 'mgr-1', isActive: true } }],
      });

      await expect(
        harness.ops.toggleRouteEnabled('route-6pm', { enabled: false }, { id: 'corp-1', role: 'CORPORATE_ADMIN' }, { now: now1pm }),
      ).rejects.toThrow(ConflictException);
      expect(harness.getRoute().isEnabled).toBe(true);
      expect(harness.getRoute().status).toBe('PLANNED');
    });

    it('turns OFF a 7:30 PM route at 1:00 PM (>= 6 hours notice) and turns it back ON cleanly', async () => {
      const now1pm = istWallClockToUtc('2026-12-20', '13:00');
      const pickup730pm = istWallClockToUtc('2026-12-20', '19:30');
      const harness = buildOpsHarness({
        id: 'route-730pm',
        tenantId: 't1',
        shiftDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '19:30',
        direction: 'LOGOUT',
        status: 'PLANNED',
        isEnabled: true,
        driverId: null,
        targetPickup1Time: pickup730pm,
        stops: [{ id: 's1', employeeId: 'emp-1', transportRequestId: 'req-1', status: 'PENDING', employee: { id: 'emp-1', managerUserId: 'mgr-1', isActive: true } }],
      });

      const offRes = await harness.ops.toggleRouteEnabled(
        'route-730pm',
        { enabled: false, reason: 'Holiday evening cancel' },
        { id: 'corp-1', role: 'CORPORATE_ADMIN' },
        { now: now1pm },
      );
      expect(offRes.isEnabled).toBe(false);
      expect(offRes.status).toBe('CANCELLED');
      expect(harness.getRoute().isEnabled).toBe(false);
      expect(harness.getStops()[0].status).toBe('CANCELLED');
      expect(harness.getRequests().get('req-1').status).toBe('CANCELLED');
      expect(harness.notifications.emitEvent).toHaveBeenCalledWith(
        'corporate:t1',
        'ROUTE_TOGGLED',
        expect.objectContaining({ routeId: 'route-730pm', isEnabled: false, status: 'CANCELLED' }),
      );

      const onRes = await harness.ops.toggleRouteEnabled(
        'route-730pm',
        { enabled: true },
        { id: 'corp-1', role: 'CORPORATE_ADMIN' },
        { now: now1pm },
      );
      expect(onRes.isEnabled).toBe(true);
      expect(onRes.status).toBe('PLANNED');
      expect(harness.getStops()[0].status).toBe('PENDING');
      expect(harness.getRequests().get('req-1').status).toBe('PLANNED');
    });

    it('CorporateRoutingController.toggleRouteEnabled passes actor context cleanly', async () => {
      const toggleMock = jest.fn(async () => ({ routeId: 'r1', isEnabled: false, status: 'CANCELLED' }));
      const ctrl = new CorporateRoutingController({} as any, {} as any, undefined, undefined, { toggleRouteEnabled: toggleMock } as any);
      await ctrl.toggleRouteEnabled('r1', { enabled: false }, { user: { id: 'u1', role: 'CORPORATE_ADMIN' } });
      expect(toggleMock).toHaveBeenCalledWith('r1', { enabled: false }, { id: 'u1', role: 'CORPORATE_ADMIN' });
    });
  });
});
