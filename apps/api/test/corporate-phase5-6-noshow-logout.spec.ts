import { BadRequestException } from '@nestjs/common';
import { CorporateTripExecutionService } from '../src/domains/corporate/execution/corporate-trip-execution.service';
import { CorporateReplanningService } from '../src/domains/corporate/replanning/corporate-replanning.service';
import { istWallClockToUtc } from '../src/domains/corporate/replanning/cutoff-policy';

describe('Phase 5 & 6: 100m Geofence, 5-Min No-Show & Auto-Cancel Paired LOGOUT + Route Rebuild', () => {
  const TENANT_ID = 't1';
  const OFFICE = { id: 'off-1', tenantId: TENANT_ID, name: 'HQ Office', latitude: 17.44, longitude: 78.38 };

  function buildStatefulDb() {
    const routes = new Map<string, any>();
    const stops = new Map<string, any>();
    const requests = new Map<string, any>();
    const employees = new Map<string, any>();
    const templates = new Map<string, any>();
    const drivers = new Map<string, any>([
      ['drv-1', { id: 'drv-1', userId: 'u-drv-1', fullName: 'Ramesh', phone: '+919900000010' }],
    ]);

    const attachRouteRelations = (r: any) => ({
      ...r,
      tenant: { id: TENANT_ID, name: 'Acme Corp' },
      office: OFFICE,
      stops: Array.from(stops.values())
        .filter((s) => s.routeId === r.id)
        .sort((a, b) => a.stopSequence - b.stopSequence)
        .map((s) => ({
          ...s,
          employee: s.employeeId ? employees.get(s.employeeId) ?? null : null,
          transportRequest: s.transportRequestId ? requests.get(s.transportRequestId) ?? null : null,
        })),
    });

    const attachReqRelations = (req: any) => {
      const stop = Array.from(stops.values()).find((s) => s.transportRequestId === req.id) ?? null;
      return {
        ...req,
        employee: employees.get(req.employeeId) ?? null,
        routeStop: stop
          ? {
              ...stop,
              route: routes.get(stop.routeId) ?? null,
            }
          : null,
      };
    };

    const db: any = {
      _routes: routes,
      _stops: stops,
      _requests: requests,
      _employees: employees,
      _templates: templates,
      corporateOffice: {
        findUnique: jest.fn(async () => OFFICE),
        findFirst: jest.fn(async () => OFFICE),
      },
      corporateTenantPolicy: {
        findFirst: jest.fn(async () => ({
          cancelCutoffHours: 6,
          stopDwellMinutes: 5,
          officeArrivalBufferMinutes: 0,
          maxRideMinutes: 120,
          nightShiftStart: '20:00',
          nightShiftEnd: '06:00',
        })),
      },
      corporateShiftTemplate: {
        findMany: jest.fn(async ({ where }: any) =>
          Array.from(templates.values()).filter((t) => {
            if (where?.tenantId && t.tenantId !== where.tenantId) return false;
            if (where?.isActive !== undefined && t.isActive !== where.isActive) return false;
            if (where?.employeeIds?.has && !(t.employeeIds ?? []).includes(where.employeeIds.has)) return false;
            return true;
          }),
        ),
      },
      corporateEmployee: {
        findUnique: jest.fn(async ({ where }: any) => employees.get(where.id) ?? null),
        findFirst: jest.fn(async ({ where }: any) => employees.get(where.id) ?? null),
        findMany: jest.fn(async ({ where }: any) =>
          Array.from(employees.values()).filter((e) => (where?.id?.in ? where.id.in.includes(e.id) : true)),
        ),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      corporateRoute: {
        findUnique: jest.fn(async ({ where }: any) => {
          const r = routes.get(where.id);
          return r ? attachRouteRelations(r) : null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          Array.from(routes.values())
            .filter((r) => {
              if (where?.id?.not && r.id === where.id.not) return false;
              if (where?.id?.notIn && where.id.notIn.includes(r.id)) return false;
              if (where?.tenantId && r.tenantId !== where.tenantId) return false;
              if (where?.officeId && r.officeId !== where.officeId) return false;
              if (where?.shiftTime && r.shiftTime !== where.shiftTime) return false;
              if (where?.direction && r.direction !== where.direction) return false;
              if (where?.status && (typeof where.status === 'string' ? r.status !== where.status : !where.status.in?.includes(r.status))) {
                return false;
              }
              return true;
            })
            .map(attachRouteRelations),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const r = routes.get(where.id);
          Object.assign(r, data);
          return attachRouteRelations(r);
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const r = routes.get(where.id);
          if (!r) return { count: 0 };
          if (where.status && r.status !== where.status) return { count: 0 };
          if (where.updatedAt && r.updatedAt?.getTime() !== where.updatedAt?.getTime()) return { count: 0 };
          Object.assign(r, data, { updatedAt: new Date() });
          return { count: 1 };
        }),
      },
      corporateRouteStop: {
        findUnique: jest.fn(async ({ where }: any) => {
          const s = stops.get(where.id);
          if (!s) return null;
          return {
            ...s,
            route: routes.get(s.routeId) ?? null,
            employee: s.employeeId ? employees.get(s.employeeId) ?? null : null,
          };
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          const list = Array.from(stops.values()).filter((s) => {
            if (where?.routeId && s.routeId !== where.routeId) return false;
            if (where?.status && s.status !== where.status) return false;
            return true;
          });
          return list[0] ?? null;
        }),
        delete: jest.fn(async ({ where }: any) => {
          const existing = stops.get(where.id);
          stops.delete(where.id);
          return existing ?? null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          Array.from(stops.values()).filter((s) => {
            if (where?.employeeId && s.employeeId !== where.employeeId) return false;
            if (where?.routeId && s.routeId !== where.routeId) return false;
            if (where?.status?.in && !where.status.in.includes(s.status)) return false;
            return true;
          }),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const s = stops.get(where.id);
          Object.assign(s, data);
          return s;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const s of stops.values()) {
            if (where.id?.in && !where.id.in.includes(s.id)) continue;
            if (where.id && typeof where.id === 'string' && s.id !== where.id) continue;
            if (where.routeId && s.routeId !== where.routeId) continue;
            if (where.status && (typeof where.status === 'string' ? s.status !== where.status : !where.status.in?.includes(s.status))) {
              continue;
            }
            Object.assign(s, data);
            count++;
          }
          return { count };
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const [id, s] of stops.entries()) {
            if (where.routeId && s.routeId !== where.routeId) continue;
            stops.delete(id);
            count++;
          }
          return { count };
        }),
        create: jest.fn(async ({ data }: any) => {
          const id = `stop-rebuilt-${stops.size + 1}`;
          const row = { id, ...data };
          stops.set(id, row);
          return row;
        }),
      },
      corporateTransportRequest: {
        findUnique: jest.fn(async ({ where }: any) => {
          const req = requests.get(where.id);
          return req ? attachReqRelations(req) : null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          Array.from(requests.values())
            .filter((r) => {
              if (where?.tenantId && r.tenantId !== where.tenantId) return false;
              if (where?.employeeId && r.employeeId !== where.employeeId) return false;
              if (where?.direction && r.direction !== where.direction) return false;
              if (where?.status?.in && !where.status.in.includes(r.status)) return false;
              return true;
            })
            .map(attachReqRelations),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const req = requests.get(where.id);
          Object.assign(req, data);
          return req;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const req = requests.get(where.id);
          if (!req) return { count: 0 };
          if (where.status && req.status !== where.status) return { count: 0 };
          Object.assign(req, data);
          return { count: 1 };
        }),
      },
      driver: {
        findUnique: jest.fn(async ({ where }: any) => drivers.get(where.id) ?? null),
      },
      $transaction: jest.fn(async (fn: any) => fn(db)),
    };

    return db;
  }

  describe('Phase 5: 100m geofence and 5-minute wait enforcement', () => {
    it('allows arrival within 95m and rejects arrival at 115m (outside 100m geofence)', async () => {
      const db = buildStatefulDb();
      db._routes.set('r1', {
        id: 'r1',
        tenantId: TENANT_ID,
        driverId: 'drv-1',
        status: 'IN_TRANSIT',
        direction: 'LOGIN',
        shiftDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '09:00',
        stops: [],
      });
      db._stops.set('s1', {
        id: 's1',
        routeId: 'r1',
        stopSequence: 1,
        stopType: 'PICKUP',
        employeeId: 'e1',
        status: 'PENDING',
        latitude: 17.4400,
        longitude: 78.3800,
        dwellBufferSeconds: 300,
      });

      const redis: any = {
        getClient: () => ({
          get: jest.fn(async () => null),
          set: jest.fn(async () => 'OK'),
          del: jest.fn(async () => 1),
        }),
      };
      const svc = new CorporateTripExecutionService(
        db,
        redis,
        { emitEvent: jest.fn(), sendPushToUser: jest.fn(async () => undefined) } as any,
        { log: jest.fn(async () => undefined) } as any,
      );

      // ~115m north (+0.00105 lat ≈ 116m) -> rejected
      await expect(
        svc.arriveAtStop('r1', 's1', { driverLatitude: 17.44105, driverLongitude: 78.3800 }),
      ).rejects.toThrow(/max allowed: 100m/);

      // ~85m north (+0.00076 lat ≈ 84m) -> accepted!
      const ok = await svc.arriveAtStop('r1', 's1', { driverLatitude: 17.44076, driverLongitude: 78.3800 });
      expect(ok.status).toBe('ARRIVED');
      expect(ok.countdownRemainingSeconds).toBe(300);
    });
  });

  describe('Phase 6: LOGIN NO_SHOW auto-cancels same-shift LOGOUT and rebuilds LOGOUT route', () => {
    it('cancels Emp 2 LOGOUT request and rebuilds 3-person LOGOUT route cleanly for [Emp 1, Emp 3]', async () => {
      const db = buildStatefulDb();

      for (const [id, lat, lng] of [
        ['e1', 17.41, 78.35],
        ['e2', 17.42, 78.36],
        ['e3', 17.43, 78.37],
      ] as const) {
        db._employees.set(id, {
          id,
          userId: `u-${id}`,
          fullName: `Emp ${id}`,
          employeeCode: id.toUpperCase(),
          gender: 'MALE',
          phoneNumber: '+919900000001',
          officeId: OFFICE.id,
          isActive: true,
        });
        db._requests.set(`req-in-${id}`, {
          id: `req-in-${id}`,
          tenantId: TENANT_ID,
          employeeId: id,
          scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
          shiftTime: '09:00',
          direction: 'LOGIN',
          pickupLat: lat,
          pickupLng: lng,
          dropoffLat: OFFICE.latitude,
          dropoffLng: OFFICE.longitude,
          status: 'PLANNED',
        });
        db._requests.set(`req-out-${id}`, {
          id: `req-out-${id}`,
          tenantId: TENANT_ID,
          employeeId: id,
          scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
          shiftTime: '18:00',
          direction: 'LOGOUT',
          pickupLat: OFFICE.latitude,
          pickupLng: OFFICE.longitude,
          dropoffLat: lat,
          dropoffLng: lng,
          status: 'PLANNED',
        });
      }

      db._templates.set('tpl-day', {
        id: 'tpl-day',
        tenantId: TENANT_ID,
        loginTime: '09:00',
        logoutTime: '18:00',
        isOvernight: false,
        isActive: true,
        employeeIds: ['e1', 'e2', 'e3'],
      });

      const arrivedAt5MinAgo = new Date(Date.now() - 305 * 1000);
      db._routes.set('r-login', {
        id: 'r-login',
        tenantId: TENANT_ID,
        officeId: OFFICE.id,
        driverId: 'drv-1',
        status: 'IN_TRANSIT',
        direction: 'LOGIN',
        shiftDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '09:00',
        updatedAt: new Date(),
      });
      db._stops.set('s-in-2', {
        id: 's-in-2',
        routeId: 'r-login',
        stopSequence: 2,
        stopType: 'PICKUP',
        employeeId: 'e2',
        transportRequestId: 'req-in-e2',
        status: 'ARRIVED',
        latitude: 17.42,
        longitude: 78.36,
        actualArrivalTime: arrivedAt5MinAgo,
        dwellBufferSeconds: 300,
      });

      const logoutDeparture = istWallClockToUtc('2026-12-20', '18:00');
      db._routes.set('r-logout', {
        id: 'r-logout',
        tenantId: TENANT_ID,
        officeId: OFFICE.id,
        driverId: null,
        status: 'PLANNED',
        direction: 'LOGOUT',
        shiftDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '18:00',
        vehicleCategory: 'SEDAN',
        maxCapacity: 4,
        assignedPassengerCount: 3,
        targetPickup1Time: logoutDeparture,
        targetOfficeArrivalTime: logoutDeparture,
        estDistanceMeters: 15000,
        estDurationSeconds: 2400,
        updatedAt: new Date(),
      });
      db._stops.set('s-out-1', {
        id: 's-out-1',
        routeId: 'r-logout',
        stopSequence: 1,
        stopType: 'DROPOFF',
        employeeId: 'e1',
        transportRequestId: 'req-out-e1',
        status: 'PENDING',
        latitude: 17.41,
        longitude: 78.35,
        plannedEta: new Date(logoutDeparture.getTime() + 600_000),
        boardingOtp: '1111',
        dwellBufferSeconds: 300,
      });
      db._stops.set('s-out-2', {
        id: 's-out-2',
        routeId: 'r-logout',
        stopSequence: 2,
        stopType: 'DROPOFF',
        employeeId: 'e2',
        transportRequestId: 'req-out-e2',
        status: 'PENDING',
        latitude: 17.42,
        longitude: 78.36,
        plannedEta: new Date(logoutDeparture.getTime() + 1200_000),
        boardingOtp: '2222',
        dwellBufferSeconds: 300,
      });
      db._stops.set('s-out-3', {
        id: 's-out-3',
        routeId: 'r-logout',
        stopSequence: 3,
        stopType: 'DROPOFF',
        employeeId: 'e3',
        transportRequestId: 'req-out-e3',
        status: 'PENDING',
        latitude: 17.43,
        longitude: 78.37,
        plannedEta: new Date(logoutDeparture.getTime() + 1800_000),
        boardingOtp: '3333',
        dwellBufferSeconds: 300,
      });

      const redis: any = {
        getClient: () => ({
          get: jest.fn(async () => null),
          set: jest.fn(async () => 'OK'),
          del: jest.fn(async () => 1),
        }),
        acquireLock: jest.fn(async () => true),
        releaseLock: jest.fn(async () => undefined),
        acquireLockToken: jest.fn(async () => 'tok'),
        releaseLockToken: jest.fn(async () => undefined),
      };
      const notifications: any = {
        emitEvent: jest.fn(),
        sendPushToUser: jest.fn(async () => undefined),
      };
      const audit: any = { log: jest.fn(async () => undefined) };

      const replanning = new CorporateReplanningService(db, redis, notifications, audit);
      const exec = new CorporateTripExecutionService(db, redis, notifications, audit, undefined, replanning);

      // Driver submits No-Show reason after 5 min wait at Emp 2 stop
      const result = await exec.markNoShow('r-login', 's-in-2', {
        reason: 'Not at pickup point after 5 minutes',
      });

      expect(result.status).toBe('NO_SHOW');
      expect(result.pairedLogoutCancelled).toMatchObject({
        requestId: 'req-out-e2',
        shiftDate: '2026-12-20',
        shiftTime: '18:00',
        routeId: 'r-logout',
        routeStatusAfter: 'PLANNED',
        rebuilt: true,
      });

      // Verify e2 LOGOUT request is CANCELLED and LOGIN request is UNSERVED
      expect(db._requests.get('req-in-e2').status).toBe('UNSERVED');
      expect(db._requests.get('req-out-e2').status).toBe('CANCELLED');

      // Verify r-logout route is rebuilt with ONLY 2 stops (e1 and e3) and updated passenger count
      const logoutRouteAfter = db._routes.get('r-logout');
      expect(logoutRouteAfter.status).toBe('PLANNED');
      expect(logoutRouteAfter.assignedPassengerCount).toBe(2);
      const rebuiltStops = Array.from(db._stops.values()).filter((s: any) => s.routeId === 'r-logout');
      expect(rebuiltStops.map((s: any) => s.employeeId).sort()).toEqual(['e1', 'e3']);

      // Verify Corporate Portal & Employee notifications fired
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'corporate:t1',
        'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
        expect.objectContaining({
          employeeId: 'e2',
          logoutRequestId: 'req-out-e2',
          logoutRouteId: 'r-logout',
          logoutRouteRebuilt: true,
        }),
      );
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'u-e2',
        expect.objectContaining({
          title: 'Return Trip Automatically Cancelled',
        }),
      );
    });

    it('cancels solo overnight (+1 day) LOGOUT route completely when sole LOGIN rider is NO_SHOW', async () => {
      const db = buildStatefulDb();
      db._employees.set('e1', {
        id: 'e1',
        userId: 'u-e1',
        fullName: 'Night Emp',
        employeeCode: 'E1',
        gender: 'MALE',
        phoneNumber: '+919900000001',
        officeId: OFFICE.id,
        isActive: true,
      });
      db._templates.set('tpl-night', {
        id: 'tpl-night',
        tenantId: TENANT_ID,
        loginTime: '21:00',
        logoutTime: '06:00',
        isOvernight: true,
        isActive: true,
        employeeIds: ['e1'],
      });

      db._requests.set('req-night-in', {
        id: 'req-night-in',
        tenantId: TENANT_ID,
        employeeId: 'e1',
        scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '21:00',
        direction: 'LOGIN',
        pickupLat: 17.42,
        pickupLng: 78.36,
        dropoffLat: OFFICE.latitude,
        dropoffLng: OFFICE.longitude,
        status: 'PLANNED',
      });
      db._requests.set('req-night-out', {
        id: 'req-night-out',
        tenantId: TENANT_ID,
        employeeId: 'e1',
        scheduledDate: new Date('2026-12-21T00:00:00.000Z'), // Overnight next day!
        shiftTime: '06:00',
        direction: 'LOGOUT',
        pickupLat: OFFICE.latitude,
        pickupLng: OFFICE.longitude,
        dropoffLat: 17.42,
        dropoffLng: 78.36,
        status: 'PLANNED',
      });

      db._routes.set('r-night-in', {
        id: 'r-night-in',
        tenantId: TENANT_ID,
        officeId: OFFICE.id,
        driverId: 'drv-1',
        status: 'IN_TRANSIT',
        direction: 'LOGIN',
        shiftDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '21:00',
        updatedAt: new Date(),
      });
      db._stops.set('s-night-in', {
        id: 's-night-in',
        routeId: 'r-night-in',
        stopSequence: 1,
        stopType: 'PICKUP',
        employeeId: 'e1',
        transportRequestId: 'req-night-in',
        status: 'ARRIVED',
        latitude: 17.42,
        longitude: 78.36,
        actualArrivalTime: new Date(Date.now() - 310 * 1000),
        dwellBufferSeconds: 300,
      });

      const logoutDep = istWallClockToUtc('2026-12-21', '06:00');
      db._routes.set('r-night-out', {
        id: 'r-night-out',
        tenantId: TENANT_ID,
        officeId: OFFICE.id,
        driverId: null,
        status: 'PLANNED',
        direction: 'LOGOUT',
        shiftDate: new Date('2026-12-21T00:00:00.000Z'),
        shiftTime: '06:00',
        vehicleCategory: 'SEDAN',
        maxCapacity: 4,
        assignedPassengerCount: 1,
        targetPickup1Time: logoutDep,
        targetOfficeArrivalTime: logoutDep,
        estDistanceMeters: 8000,
        estDurationSeconds: 1200,
        updatedAt: new Date(),
      });
      db._stops.set('s-night-out', {
        id: 's-night-out',
        routeId: 'r-night-out',
        stopSequence: 1,
        stopType: 'DROPOFF',
        employeeId: 'e1',
        transportRequestId: 'req-night-out',
        status: 'PENDING',
        latitude: 17.42,
        longitude: 78.36,
        plannedEta: new Date(logoutDep.getTime() + 900_000),
        boardingOtp: '9999',
        dwellBufferSeconds: 300,
      });

      const redis: any = {
        getClient: () => ({ get: jest.fn(async () => null), set: jest.fn(async () => 'OK'), del: jest.fn(async () => 1) }),
        acquireLock: jest.fn(async () => true),
        releaseLock: jest.fn(async () => undefined),
        acquireLockToken: jest.fn(async () => 'tok'),
        releaseLockToken: jest.fn(async () => undefined),
      };
      const notifications: any = { emitEvent: jest.fn(), sendPushToUser: jest.fn(async () => undefined) };
      const audit: any = { log: jest.fn(async () => undefined) };

      const replanning = new CorporateReplanningService(db, redis, notifications, audit);
      const exec = new CorporateTripExecutionService(db, redis, notifications, audit, undefined, replanning);

      const res = await exec.markNoShow('r-night-in', 's-night-in', { reason: 'Employee unreachable' });
      expect(res.pairedLogoutCancelled).toMatchObject({
        requestId: 'req-night-out',
        shiftDate: '2026-12-21',
        shiftTime: '06:00',
        routeId: 'r-night-out',
        routeStatusAfter: 'CANCELLED',
      });
      expect(db._requests.get('req-night-out').status).toBe('CANCELLED');
      expect(db._routes.get('r-night-out').status).toBe('CANCELLED');

      // Ensure <5 min wait still rejects
      db._stops.get('s-night-in').status = 'ARRIVED';
      db._stops.get('s-night-in').actualArrivalTime = new Date(Date.now() - 250 * 1000);
      await expect(exec.markNoShow('r-night-in', 's-night-in', { reason: 'Early check' })).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
