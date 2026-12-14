import { ConfigService } from '@nestjs/config';
import { CorporateTripExecutionService } from '../src/domains/corporate/execution/corporate-trip-execution.service';
import { CorporateRiderNotifier } from '../src/domains/corporate/execution/corporate-rider-notifier.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';

describe('Phase 7 & 8: 100m Office Arrival Alert, Live Corporate SSE & Employee Realtime Delivery', () => {
  const TENANT_ID = 't1';
  const OFFICE = {
    id: 'off-1',
    tenantId: TENANT_ID,
    name: 'HITEC Cyber Tower',
    addressText: 'HITEC City, Hyderabad',
    latitude: 17.44,
    longitude: 78.38,
  };

  function buildTelemetryHarness() {
    let routeRow: any = {
      id: 'route-1',
      tenantId: TENANT_ID,
      officeId: OFFICE.id,
      driverId: 'drv-1',
      vehicleId: 'veh-1',
      direction: 'LOGIN',
      status: 'IN_TRANSIT',
      officeArrivalAlertSentAt: null as Date | null,
      office: OFFICE,
      driver: { id: 'drv-1', userId: 'u-drv-1', fullName: 'Suresh Kumar', phone: '+919900000010' },
      vehicle: { id: 'veh-1', registrationNumber: 'TS09AB1234', model: 'Dzire' },
      stops: [
        {
          id: 'stop-1',
          routeId: 'route-1',
          stopSequence: 1,
          stopType: 'PICKUP',
          employeeId: 'emp-1',
          status: 'BOARDED',
          actualArrivalTime: new Date('2026-12-20T02:15:00.000Z'),
          actualDepartureTime: new Date('2026-12-20T02:16:00.000Z'),
          employee: { id: 'emp-1', userId: 'u-emp-1', fullName: 'Anita Sharma', phoneNumber: '+919900000001' },
        },
      ],
    };

    const redisStore = new Map<string, string>();
    const redis: any = {
      getClient: () => ({
        get: jest.fn(async (k: string) => redisStore.get(k) ?? null),
        set: jest.fn(async (k: string, val: string, ...args: any[]) => {
          const isNx = args.includes('NX');
          if (isNx && redisStore.has(k)) return null;
          redisStore.set(k, val);
          return 'OK';
        }),
        del: jest.fn(async (k: string) => {
          redisStore.delete(k);
          return 1;
        }),
      }),
    };

    const emittedEvents: Array<{ channel: string; event: string; payload: any }> = [];
    const pushCalls: Array<{ userId: string; payload: any }> = [];

    const notifications: any = {
      emitEvent: jest.fn((channel: string, event: string, payload: any) => {
        emittedEvents.push({ channel, event, payload });
      }),
      sendPushToUser: jest.fn(async (userId: string, payload: any) => {
        pushCalls.push({ userId, payload });
      }),
    };

    const db: any = {
      corporateRoute: {
        findUnique: jest.fn(async ({ where }: any) => (where.id === routeRow.id ? { ...routeRow } : null)),
        update: jest.fn(async ({ data }: any) => {
          routeRow = { ...routeRow, ...data };
          return { ...routeRow };
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (where.id !== routeRow.id) return { count: 0 };
          if (where.officeArrivalAlertSentAt === null && routeRow.officeArrivalAlertSentAt !== null) {
            return { count: 0 };
          }
          routeRow = { ...routeRow, ...data };
          return { count: 1 };
        }),
      },
      corporateEmployee: {
        findUnique: jest.fn(async ({ where }: any) => {
          const stop = routeRow.stops.find((s: any) => s.employeeId === where.id);
          return stop?.employee ?? null;
        }),
      },
      corporateRouteStop: {
        findUnique: jest.fn(async ({ where }: any) => {
          const stop = routeRow.stops.find((s: any) => s.id === where.id);
          if (!stop) return null;
          return { ...stop, route: routeRow };
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          return (
            routeRow.stops.find((s: any) => {
              if (where?.routeId && s.routeId !== where.routeId) return false;
              if (where?.status && s.status !== where.status) return false;
              return true;
            }) ?? null
          );
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = routeRow.stops.findIndex((s: any) => s.id === where.id);
          routeRow.stops[idx] = { ...routeRow.stops[idx], ...data };
          return routeRow.stops[idx];
        }),
      },
      corporateVehiclePosition: {
        create: jest.fn(async ({ data }: any) => data),
        findMany: jest.fn(async () => []),
      },
      user: {
        findMany: jest.fn(async () => [{ id: 'u-corp-admin' }, { id: 'u-corp-mgr' }]),
      },
      $transaction: jest.fn(async (fn: any) => fn(db)),
    };

    const svc = new CorporateTripExecutionService(
      db,
      redis,
      notifications,
      { log: jest.fn(async () => undefined) } as any,
    );

    return {
      svc,
      db,
      notifications,
      emittedEvents,
      pushCalls,
      getRoute: () => routeRow,
      setStops: (stops: any[]) => {
        routeRow.stops = stops;
        redisStore.delete(`corporate:route:plan:${routeRow.id}`);
      },
    };
  }

  describe('Phase 7: 100m Office Arrival Alert + EMPLOYEE_NO_SHOW corporate event', () => {
    it('does NOT alert at 150m or while pickups remain PENDING, and alerts strictly ONCE across 95m -> 105m -> 80m jitter', async () => {
      const h = buildTelemetryHarness();

      // Still has an unvisited pickup -> even at 50m of office, must not trigger arrival alert
      h.setStops([
        {
          id: 'stop-1',
          routeId: 'route-1',
          stopSequence: 1,
          stopType: 'PICKUP',
          employeeId: 'emp-1',
          status: 'PENDING',
        },
      ]);
      const t0 = Date.now();
      await h.svc.ingestRouteTelemetry('route-1', {
        latitude: 17.4404,
        longitude: 78.38,
        recordedAt: new Date(t0 + 1000).toISOString(),
      });
      expect(h.emittedEvents.filter((e) => e.event === 'OFFICE_ARRIVED_100M')).toHaveLength(0);

      // Pickup boarded now, vehicle at ~150m north (+0.00136 lat ≈ 151m) -> outside 100m
      h.setStops([
        {
          id: 'stop-1',
          routeId: 'route-1',
          stopSequence: 1,
          stopType: 'PICKUP',
          employeeId: 'emp-1',
          status: 'BOARDED',
        },
      ]);
      await h.svc.ingestRouteTelemetry('route-1', {
        latitude: 17.44136,
        longitude: 78.38,
        recordedAt: new Date(t0 + 5000).toISOString(),
      });
      expect(h.emittedEvents.filter((e) => e.event === 'OFFICE_ARRIVED_100M')).toHaveLength(0);

      // Crosses 100m geofence at ~85m (+0.00076 lat ≈ 84m) -> triggers alert & push once!
      await h.svc.ingestRouteTelemetry('route-1', {
        latitude: 17.44076,
        longitude: 78.38,
        recordedAt: new Date(t0 + 10000).toISOString(),
      });
      const officeEvents1 = h.emittedEvents.filter((e) => e.event === 'OFFICE_ARRIVED_100M');
      expect(officeEvents1).toHaveLength(2); // corporate:t1 + admin:operations
      expect(officeEvents1[0].channel).toBe(`corporate:${TENANT_ID}`);
      expect(officeEvents1[0].payload).toMatchObject({
        routeId: 'route-1',
        officeName: OFFICE.name,
        driverName: 'Suresh Kumar',
        vehicleNumber: 'TS09AB1234',
        boardedCount: 1,
      });
      expect(h.pushCalls).toHaveLength(2);
      expect(h.pushCalls[0].payload.title).toContain('Arrived Near HITEC Cyber Tower');
      expect(h.getRoute().officeArrivalAlertSentAt).toBeInstanceOf(Date);

      // Jitters out to 105m then back to 50m -> MUST NOT duplicate alert or push!
      await h.svc.ingestRouteTelemetry('route-1', {
        latitude: 17.44095,
        longitude: 78.38,
        recordedAt: new Date(t0 + 15000).toISOString(),
      });
      await h.svc.ingestRouteTelemetry('route-1', {
        latitude: 17.44045,
        longitude: 78.38,
        recordedAt: new Date(t0 + 20000).toISOString(),
      });
      expect(h.emittedEvents.filter((e) => e.event === 'OFFICE_ARRIVED_100M')).toHaveLength(2);
      expect(h.pushCalls).toHaveLength(2);
    });

    it('emits EMPLOYEE_NO_SHOW on corporate tenant channel when driver marks no-show', async () => {
      const h = buildTelemetryHarness();
      h.setStops([
        {
          id: 'stop-1',
          routeId: 'route-1',
          stopSequence: 1,
          stopType: 'PICKUP',
          employeeId: 'emp-1',
          status: 'ARRIVED',
          dwellBufferSeconds: 300,
          actualArrivalTime: new Date(Date.now() - 320_000),
          employee: { id: 'emp-1', userId: 'u-emp-1', fullName: 'Anita Sharma' },
        },
      ]);

      await h.svc.markNoShow('route-1', 'stop-1', { reason: 'Employee unreachable on phone' });

      const empNoShow = h.emittedEvents.find(
        (e) => e.channel === `corporate:${TENANT_ID}` && e.event === 'EMPLOYEE_NO_SHOW',
      );
      expect(empNoShow).toBeDefined();
      expect(empNoShow?.payload).toMatchObject({
        routeId: 'route-1',
        stopId: 'stop-1',
        employeeId: 'emp-1',
        employeeName: 'Anita Sharma',
        reason: 'Employee unreachable on phone',
      });
    });

    it('fires OFFICE_ARRIVED_100M fallback in completeRoute if telemetry missed the 100m fence', async () => {
      const h = buildTelemetryHarness();
      await h.svc.completeRoute('route-1');
      const corporateArrival = h.emittedEvents.find(
        (e) => e.channel === `corporate:${TENANT_ID}` && e.event === 'OFFICE_ARRIVED_100M',
      );
      expect(corporateArrival).toBeDefined();
    });
  });

  describe('Phase 8: Employee Alias Channels & Rider Lifecycle OTP/No-Show Notifications', () => {
    it('NotificationsService.resolveAliasChannels includes employee:<id> and corporate:<tenantId> for admins & managers', async () => {
      const db: any = {
        driver: { findUnique: jest.fn(async () => null) },
        vendor: { findUnique: jest.fn(async () => null) },
        corporateEmployee: { findFirst: jest.fn(async () => ({ id: 'emp-42' })) },
        user: {
          findUnique: jest.fn(async () => ({
            role: 'CORPORATE_MANAGER',
            corporateTenantId: 'corp-99',
          })),
        },
      };
      const svc = new NotificationsService({ get: jest.fn() } as unknown as ConfigService, db);
      const aliases = await svc.resolveAliasChannels('u-123', 'user:u-123');
      expect(aliases).toContain('employee:emp-42');
      expect(aliases).toContain('corporate:corp-99');
    });

    it('CorporateRiderNotifierService emits individual boardingOtp push & dual employee:/user: SSE events cleanly', async () => {
      const emitted: Array<{ channel: string; event: string; payload: any }> = [];
      const pushes: Array<{ userId: string; payload: any }> = [];
      const db: any = {
        corporateEmployee: {
          findUnique: jest.fn(async () => ({
            id: 'emp-1',
            userId: 'u-emp-1',
            fullName: 'Anita Sharma',
            phoneNumber: '+919900000001',
          })),
        },
      };
      const redis: any = {
        getClient: () => ({
          set: jest.fn(async () => 'OK'),
        }),
      };
      const notifications: any = {
        emitEvent: jest.fn((channel: string, event: string, payload: any) => {
          emitted.push({ channel, event, payload });
        }),
        sendPushToUser: jest.fn(async (userId: string, payload: any) => {
          pushes.push({ userId, payload });
        }),
      };

      const notifier = new CorporateRiderNotifier(db, redis, notifications);
      await notifier.notify('ARRIVED', {
        routeId: 'route-1',
        tenantId: TENANT_ID,
        employeeId: 'emp-1',
        stopId: 'stop-1',
        stopSequence: 1,
        payload: {
          driverName: 'Suresh',
          vehiclePlate: 'TS09AB1234',
          boardingOtp: '7845',
          arrivedAt: new Date().toISOString(),
        },
      });

      expect(emitted).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            channel: 'employee:emp-1',
            event: 'CAB_ARRIVED_AT_STOP',
            payload: expect.objectContaining({ boardingOtp: '7845' }),
          }),
          expect.objectContaining({
            channel: 'user:u-emp-1',
            event: 'CAB_ARRIVED_AT_STOP',
            payload: expect.objectContaining({ boardingOtp: '7845' }),
          }),
        ]),
      );
      expect(pushes).toHaveLength(1);
      expect(pushes[0].userId).toBe('u-emp-1');
      expect(pushes[0].payload.saveInApp).toBe(true);
      expect(pushes[0].payload.data).toMatchObject({
        action: 'CORPORATE_RIDE_ARRIVED',
        boardingOtp: '7845',
      });
    });
  });
});
