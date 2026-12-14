import { BadRequestException, ConflictException } from '@nestjs/common';
import { RequirementStatus } from '@adhocx/contracts';
import { RouteSolverService } from '../src/domains/corporate/routing/route-solver.service';
import { CorporateDemandReconcilerService } from '../src/domains/corporate/scheduling/corporate-demand-reconciler.service';
import { CorporateDispatchService, CorporateDispatchKeys } from '../src/domains/corporate/dispatch/corporate-dispatch.service';
import { CorporateDispatchSchedulerService } from '../src/domains/corporate/dispatch/corporate-dispatch-scheduler.service';
import { CorporateOperationsService } from '../src/domains/corporate/operations/corporate-operations.service';
import { CorporateReplanningService } from '../src/domains/corporate/replanning/corporate-replanning.service';
import { CorporateTripExecutionService } from '../src/domains/corporate/execution/corporate-trip-execution.service';
import { CorporateRiderNotifier } from '../src/domains/corporate/execution/corporate-rider-notifier.service';
import { CorporateCustomBookingsService } from '../src/domains/corporate/bookings/corporate-custom-bookings.service';
import { istWallClockToUtc } from '../src/domains/corporate/replanning/cutoff-policy';
import { DEFAULT_TENANT_POLICY } from '../src/domains/corporate/tenants/corporate-tenant-policy.service';
import { attachSortedSets } from './helpers/fake-sorted-sets';

/**
 * Phase 9 & 10 End-to-End Corporate ETS Simulation + Custom Bookings Isolation Guard
 *
 * Exercises the real domain services together over an in-memory relational + Redis store:
 *  1. 09:00 AM - 06:00 PM shift for 3 employees (50 km total route -> 60m driving + 3x5m dwell = 75m -> 07:45 IST Pickup 1).
 *  2. Automatic route rebuild when Employee B updates home coordinates >= 6h before shift.
 *  3. Standard 6-hour cutoff rule at 1:00 PM IST:
 *     - 6:00 PM LOGOUT route (5h < 6h) stays running (`ConflictException`, `isEnabled: true`).
 *     - Next-day 09:00 AM LOGIN route (>18h >= 6h) toggles OFF (`CANCELLED`) and back ON (`PLANNED`).
 *  4. Automated dispatch: idle at T-40m (07:05 IST), searches within 10 km at T-30m (07:15 IST, 10m window, 20m arrival lead), driver accepts.
 *  5. Multi-stop execution: 100m geofence enforcement, individual 4-digit OTP boarding for Emp A & Emp C,
 *     5-min wait + No-Show bottom-sheet submission on Emp B, automatic cancellation of Emp B's 6:00 PM LOGOUT
 *     + automatic rebuild of the 6:00 PM LOGOUT route with [Emp A, Emp C], and single idempotent 100m Office arrival alert.
 *  6. Custom/manual corporate booking (`Requirement` / `Trip`) stays 100% intact across all ETS actions.
 */
describe('Corporate ETS E2E Lifecycle Simulation (9:00 AM Login, 6h Rule, T-30m Dispatch, 5m No-Show, 100m Office Alert & Custom Isolation)', () => {
  const MIN = 60_000;
  const TENANT_ID = 'tenant-e2e';
  const DAY1 = '2026-12-20';
  const DAY2 = '2026-12-21';
  const OFFICE = {
    id: 'off-hq',
    tenantId: TENANT_ID,
    code: 'HQ',
    name: 'HQ Cyber Tower',
    addressText: 'HITEC City, Hyderabad',
    isActive: true,
    latitude: 17.44,
    longitude: 78.38,
  };

  function createE2EHarness() {
    const kv = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const redisClient: any = {
      get: jest.fn(async (k: string) => kv.get(k) ?? null),
      set: jest.fn(async (k: string, val: string, ...args: any[]) => {
        if (args.includes('NX') && kv.has(k)) return null;
        kv.set(k, val);
        return 'OK';
      }),
      del: jest.fn(async (k: string) => {
        kv.delete(k);
        sets.delete(k);
        return 1;
      }),
      ttl: jest.fn(async () => 60),
      incr: jest.fn(async (k: string) => {
        const next = Number(kv.get(k) ?? 0) + 1;
        kv.set(k, String(next));
        return next;
      }),
      expire: jest.fn(async () => 1),
      sadd: jest.fn(async (k: string, m: string) => {
        if (!sets.has(k)) sets.set(k, new Set());
        sets.get(k)!.add(m);
        return 1;
      }),
      srem: jest.fn(async (k: string, m: string) => {
        sets.get(k)?.delete(m);
        return 1;
      }),
      smembers: jest.fn(async (k: string) => Array.from(sets.get(k) ?? [])),
    };
    const redis: any = {
      getClient: jest.fn(() => redisClient),
      acquireLockToken: jest.fn(async (k: string) => {
        if (kv.has(k)) return null;
        kv.set(k, 'lock-tok');
        return 'lock-tok';
      }),
      releaseLockToken: jest.fn(async (k: string) => {
        kv.delete(k);
      }),
    };
    attachSortedSets(redisClient, redis);

    const employees = new Map<string, any>([
      ['emp-a', { id: 'emp-a', tenantId: TENANT_ID, userId: 'u-emp-a', employeeCode: 'E01', fullName: 'Emp A', gender: 'MALE', phoneNumber: '+919900000001', officeId: OFFICE.id, office: OFFICE, isActive: true, homeLatitude: 17.41, homeLongitude: 78.35, locations: [{ latitude: 17.41, longitude: 78.35, h3Res8Index: 'h3-a' }], managerUserId: 'u-mgr-1' }],
      ['emp-b', { id: 'emp-b', tenantId: TENANT_ID, userId: 'u-emp-b', employeeCode: 'E02', fullName: 'Emp B', gender: 'MALE', phoneNumber: '+919900000002', officeId: OFFICE.id, office: OFFICE, isActive: true, homeLatitude: 17.42, homeLongitude: 78.36, locations: [{ latitude: 17.42, longitude: 78.36, h3Res8Index: 'h3-b' }], managerUserId: 'u-mgr-1' }],
      ['emp-c', { id: 'emp-c', tenantId: TENANT_ID, userId: 'u-emp-c', employeeCode: 'E03', fullName: 'Emp C', gender: 'MALE', phoneNumber: '+919900000003', officeId: OFFICE.id, office: OFFICE, isActive: true, homeLatitude: 17.43, homeLongitude: 78.37, locations: [{ latitude: 17.43, longitude: 78.37, h3Res8Index: 'h3-c' }], managerUserId: 'u-mgr-1' }],
    ]);

    const requests = new Map<string, any>();
    const routes = new Map<string, any>();
    const stops = new Map<string, any>();
    const offers: any[] = [];
    const earnings: any[] = [];
    const notificationsSent: Array<{ channel?: string; userId?: string; event?: string; payload: any }> = [];

    // Custom booking fixtures (Phase 9 isolation target)
    const customRequirements = new Map<string, any>([
      [
        'custom-req-1',
        {
          id: 'custom-req-1',
          corporateTenantId: TENANT_ID,
          vendorId: 'vendor-e2e',
          pickupAddress: 'Airport Terminal 1',
          dropAddress: OFFICE.addressText,
          status: RequirementStatus.POSTED,
          quantity: 1,
          assignedQuantity: 0,
          totalAmount: 1850,
          createdByEmployeeId: 'emp-a',
        },
      ],
    ]);

    const driver1 = {
      id: 'drv-1',
      userId: 'u-drv-1',
      fullName: 'Ramesh Kumar',
      phone: '+919800000001',
      vehicleType: 'SEDAN',
      verificationStatus: 'VERIFIED',
      availabilityStatus: 'AVAILABLE',
      fleetId: null,
      vehicles: [
        {
          id: 'veh-1',
          driverId: 'drv-1',
          vehicleType: 'SEDAN',
          registrationNumber: 'TS09CD5678',
          model: 'Honda Amaze',
          verificationStatus: 'VERIFIED',
          seats: 4,
          insuranceExpiry: new Date('2028-01-01T00:00:00Z'),
        },
      ],
    };

    const routeStopsFor = (routeId: string) =>
      Array.from(stops.values())
        .filter((s) => s.routeId === routeId)
        .sort((a, b) => a.stopSequence - b.stopSequence)
        .map((s) => ({
          ...s,
          employee: s.employeeId ? employees.get(s.employeeId) ?? null : null,
          transportRequest: s.transportRequestId ? requests.get(s.transportRequestId) ?? null : null,
        }));

    const hydrateRoute = (r: any) => ({
      ...r,
      tenant: { id: TENANT_ID, code: 'ACME', name: 'Acme Mobility' },
      office: OFFICE,
      driver: r.driverId ? driver1 : null,
      vehicle: r.vehicleId ? driver1.vehicles[0] : null,
      stops: routeStopsFor(r.id),
      _count: { driverOffers: 0, invoiceLines: 0, driverEarnings: 0, sosAlerts: 0 },
    });

    const hydrateRequest = (req: any) => {
      const stop = Array.from(stops.values()).find((s) => s.transportRequestId === req.id) ?? null;
      return {
        ...req,
        employee: employees.get(req.employeeId) ?? null,
        routeStop: stop ? { ...stop, route: routes.get(stop.routeId) ?? null } : null,
      };
    };

    let routeSeq = 1;
    let stopSeq = 1;

    const db: any = {
      _routes: routes,
      _stops: stops,
      _requests: requests,
      _customRequirements: customRequirements,
      corporateTenant: {
        findUnique: jest.fn(async () => ({ id: TENANT_ID, name: 'Acme Mobility', code: 'ACME' })),
      },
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
          approachLeadMinutes: 20,
          dispatchWindowMinutes: 10,
          dispatchRetryIntervalMinutes: 2,
        })),
      },
      vehiclePricingTier: {
        findMany: jest.fn(async () => [
          { vehicleType: 'SEDAN', seatingCapacity: 4, isActive: true },
          { vehicleType: 'SUV', seatingCapacity: 7, isActive: true },
        ]),
      },
      corporateEmployee: {
        findUnique: jest.fn(async ({ where }: any) => employees.get(where.id) ?? null),
        findFirst: jest.fn(async ({ where }: any) => employees.get(where.id) ?? null),
        findMany: jest.fn(async ({ where }: any) =>
          Array.from(employees.values()).filter((e) => (where?.id?.in ? where.id.in.includes(e.id) : true)),
        ),
      },
      corporateShiftTemplate: {
        findMany: jest.fn(async () => [
          {
            id: 'shift-day',
            tenantId: TENANT_ID,
            name: 'Day Shift 9-6',
            loginTime: '09:00',
            logoutTime: '18:00',
            isOvernight: false,
            isActive: true,
            employeeIds: ['emp-a', 'emp-b', 'emp-c'],
          },
        ]),
      },
      corporateTransportRequest: {
        findUnique: jest.fn(async ({ where }: any) => {
          const req = requests.get(where.id);
          return req ? hydrateRequest(req) : null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          Array.from(requests.values())
            .filter((r) => {
              if (where?.tenantId && r.tenantId !== where.tenantId) return false;
              if (where?.employeeId && r.employeeId !== where.employeeId) return false;
              const officeFilter = where?.officeId ?? where?.employee?.officeId;
              if (officeFilter && r.officeId !== officeFilter) return false;
              if (where?.direction && r.direction !== where.direction) return false;
              if (where?.shiftTime && r.shiftTime !== where.shiftTime) return false;
              if (where?.scheduledDate && !(where.scheduledDate instanceof Date ? new Date(r.scheduledDate).toISOString().slice(0, 10) === where.scheduledDate.toISOString().slice(0, 10) : true)) {
                return false;
              }
              if (where?.status) {
                if (typeof where.status === 'string' && r.status !== where.status) return false;
                if (where.status.in && !where.status.in.includes(r.status)) return false;
                if (where.status.not && r.status === where.status.not) return false;
              }
              if ((where?.routeStop === null || where?.routeStop?.is === null) && Array.from(stops.values()).some((s) => s.transportRequestId === r.id)) {
                return false;
              }
              return true;
            })
            .map(hydrateRequest),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const r = requests.get(where.id);
          Object.assign(r, data);
          return r;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const r of requests.values()) {
            if (where?.id?.in && !where.id.in.includes(r.id)) continue;
            if (where?.id && typeof where.id === 'string' && r.id !== where.id) continue;
            if (where?.status) {
              if (typeof where.status === 'string' && r.status !== where.status) continue;
              if (where.status.not && r.status === where.status.not) continue;
            }
            Object.assign(r, data);
            count++;
          }
          return { count };
        }),
      },
      corporateRoute: {
        create: jest.fn(async ({ data }: any) => {
          const id = data.id || `route-${routeSeq++}`;
          const row = {
            id,
            isEnabled: true,
            dispatchStatus: 'PENDING',
            dispatchAttempts: 0,
            officeArrivalAlertSentAt: null,
            driverId: null,
            vehicleId: null,
            updatedAt: new Date(),
            ...data,
          };
          routes.set(id, row);
          return hydrateRoute(row);
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          const r = routes.get(where.id);
          return r ? hydrateRoute(r) : null;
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
              if (where?.isEnabled !== undefined && r.isEnabled !== where.isEnabled) return false;
              if (where?.shiftDate && new Date(r.shiftDate).toISOString().slice(0, 10) !== new Date(where.shiftDate).toISOString().slice(0, 10)) {
                return false;
              }
              if (where?.status) {
                if (typeof where.status === 'string' && r.status !== where.status) return false;
                if (where.status.in && !where.status.in.includes(r.status)) return false;
                if (where.status.not && r.status === where.status.not) return false;
              }
              return true;
            })
            .map(hydrateRoute),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const r = routes.get(where.id);
          const statusMismatch =
            where.status &&
            (typeof where.status === 'string'
              ? r.status !== where.status
              : (where.status.in && !where.status.in.includes(r.status)) ||
                (where.status.not && r.status === where.status.not));
          if (!r || statusMismatch) {
            const err: any = new Error('Record to update not found');
            err.code = 'P2025';
            throw err;
          }
          Object.assign(r, data, { updatedAt: new Date() });
          return hydrateRoute(r);
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const r = routes.get(where.id);
          if (!r) return { count: 0 };
          if (where.status) {
            if (typeof where.status === 'string' && r.status !== where.status) return { count: 0 };
            if (where.status.in && !where.status.in.includes(r.status)) return { count: 0 };
            if (where.status.not && r.status === where.status.not) return { count: 0 };
          }
          if (where.isEnabled !== undefined && r.isEnabled !== where.isEnabled) return { count: 0 };
          if (where.officeArrivalAlertSentAt === null && r.officeArrivalAlertSentAt !== null) return { count: 0 };
          Object.assign(r, data, { updatedAt: new Date() });
          return { count: 1 };
        }),
        delete: jest.fn(async ({ where }: any) => {
          const existing = routes.get(where.id);
          routes.delete(where.id);
          return existing ?? null;
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const id of routes.keys()) {
            if (where?.id?.in && !where.id.in.includes(id)) continue;
            if (where?.id && typeof where.id === 'string' && id !== where.id) continue;
            routes.delete(id);
            count++;
          }
          return { count };
        }),
      },
      corporateRouteStop: {
        create: jest.fn(async ({ data }: any) => {
          const id = `stop-${stopSeq++}`;
          const row = { id, ...data };
          stops.set(id, row);
          return row;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          const s = stops.get(where.id);
          if (!s) return null;
          return {
            ...s,
            route: routes.get(s.routeId) ? hydrateRoute(routes.get(s.routeId)) : null,
            employee: s.employeeId ? employees.get(s.employeeId) ?? null : null,
          };
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          const list = Array.from(stops.values()).filter((s) => {
            if (where?.routeId && s.routeId !== where.routeId) return false;
            if (where?.stopType && s.stopType !== where.stopType) return false;
            if (where?.status && s.status !== where.status) return false;
            if (where?.stopSequence?.gt !== undefined && !(s.stopSequence > where.stopSequence.gt)) return false;
            return true;
          });
          list.sort((a, b) => a.stopSequence - b.stopSequence);
          return list[0] ?? null;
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
            if (where?.id?.in && !where.id.in.includes(s.id)) continue;
            if (where?.id && typeof where.id === 'string' && s.id !== where.id) continue;
            if (where?.routeId && s.routeId !== where.routeId) continue;
            if (where?.status && (typeof where.status === 'string' ? s.status !== where.status : !where.status.in?.includes(s.status))) {
              continue;
            }
            Object.assign(s, data);
            count++;
          }
          return { count };
        }),
        delete: jest.fn(async ({ where }: any) => {
          const existing = stops.get(where.id);
          stops.delete(where.id);
          return existing ?? null;
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          let count = 0;
          for (const [id, s] of stops.entries()) {
            if (where?.routeId && s.routeId !== where.routeId) continue;
            if (where?.transportRequestId?.in && !where.transportRequestId.in.includes(s.transportRequestId)) continue;
            stops.delete(id);
            count++;
          }
          return { count };
        }),
      },
      driver: {
        findMany: jest.fn(async () => [driver1]),
        findUnique: jest.fn(async ({ where }: any) => (where.id === 'drv-1' ? driver1 : null)),
      },
      vehicle: {
        findFirst: jest.fn(async () => driver1.vehicles[0]),
      },
      corporateDriverOffer: {
        count: jest.fn(async ({ where }: any) =>
          offers.filter((o) => (!where?.routeId || o.routeId === where.routeId)).length,
        ),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const key = where?.routeId_driverId_attempt;
          const idx = offers.findIndex(
            (o) =>
              o.routeId === key?.routeId &&
              o.driverId === key?.driverId &&
              o.attempt === key?.attempt,
          );
          if (idx >= 0) {
            offers[idx] = { ...offers[idx], ...update };
            return offers[idx];
          }
          offers.push(create);
          return create;
        }),
        create: jest.fn(async ({ data }: any) => {
          offers.push(data);
          return data;
        }),
        findFirst: jest.fn(async () => null),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const o of offers) {
            if (o.routeId === where.routeId && o.driverId === where.driverId && o.status === where.status) {
              Object.assign(o, data);
              count++;
            }
          }
          return { count: count || 1 };
        }),
      },
      corporateDriverRateCard: { findFirst: jest.fn(async () => null) },
      corporateDriverEarning: {
        create: jest.fn(async ({ data }: any) => {
          earnings.push(data);
          return data;
        }),
      },
      user: {
        findMany: jest.fn(async () => [{ id: 'u-corp-admin' }, { id: 'u-mgr-1' }]),
        findFirst: jest.fn(async () => null),
      },
      requirement: {
        findMany: jest.fn(async () => Array.from(customRequirements.values())),
      },
      $transaction: jest.fn(async (fn: any) => fn(db)),
    };

    const notifications: any = {
      emitEvent: jest.fn((channel: string, event: string, payload: any) => {
        notificationsSent.push({ channel, event, payload });
      }),
      sendPushToUser: jest.fn(async (userId: string, payload: any) => {
        notificationsSent.push({ userId, payload });
        return { totalTokens: 1, successCount: 1, failureCount: 0 };
      }),
    };
    const audit: any = { log: jest.fn(async () => undefined) };

    // 50 km route with 3 pickup stops -> 20 min leg each = 60 min driving + 3*5m dwell = 75 min
    const matrixService: any = {
      getMatrix: jest.fn(async (origins: any[], destinations: any[]) => ({
        source: 'GOOGLE',
        durationSec: origins.map((o: any) =>
          destinations.map((d: any) =>
            Math.abs(o.latitude - d.latitude) < 1e-9 && Math.abs(o.longitude - d.longitude) < 1e-9 ? 0 : 1200,
          ),
        ),
        distanceMeters: origins.map((o: any) =>
          destinations.map((d: any) =>
            Math.abs(o.latitude - d.latitude) < 1e-9 && Math.abs(o.longitude - d.longitude) < 1e-9 ? 0 : 16_667,
          ),
        ),
      })),
    };

    const findNearbyDrivers = jest.fn(async () => [{ driverId: 'drv-1', distanceKm: 6.0 }]);
    const trafficEstimator: any = {
      estimateRouteDuration: jest.fn(async () => ({
        durationInTrafficSec: 3600,
        staticDurationSec: 3600,
        distanceMeters: 50_000,
        source: 'GOOGLE',
      })),
    };

    const solver = new RouteSolverService(db, audit, matrixService);
    const policyStub = {
      getEffectivePolicy: jest.fn(async () => ({
        ...DEFAULT_TENANT_POLICY,
        defaultVehicleCategory: 'SEDAN',
        defaultCapacity: 3,
        cancelCutoffHours: 6,
        stopDwellMinutes: 5,
        officeArrivalBufferMinutes: 0,
      })),
    } as any;
    const reconciler = new CorporateDemandReconcilerService(
      db,
      redis,
      audit,
      undefined,
      notifications,
      undefined,
      undefined,
      solver,
      policyStub,
    );
    const riderNotifier = new CorporateRiderNotifier(db, redis, notifications);
    const replanning = new CorporateReplanningService(db, redis, notifications, audit);
    const dispatch = new CorporateDispatchService(
      db,
      redis,
      notifications,
      audit,
      { findNearbyDrivers } as any,
      trafficEstimator,
    );
    const scheduler = new CorporateDispatchSchedulerService(db, dispatch, notifications, audit, redis);
    const ops = new CorporateOperationsService(db, redis, notifications, audit, dispatch, riderNotifier);
    const execution = new CorporateTripExecutionService(
      db,
      redis,
      notifications,
      audit,
      riderNotifier,
      replanning,
    );
    const customBookings = new CorporateCustomBookingsService(db, {} as any, {} as any, {} as any);

    return {
      db,
      employees,
      requests,
      routes,
      stops,
      customRequirements,
      notificationsSent,
      findNearbyDrivers,
      solver,
      reconciler,
      dispatch,
      scheduler,
      ops,
      execution,
      customBookings,
      kv,
    };
  }

  it('executes the complete 9:00 AM - 6:00 PM Corporate ETS lifecycle end to end while keeping custom bookings isolated', async () => {
    const h = createE2EHarness();

    // Seed requests for Day 1 (09:00 LOGIN + 18:00 LOGOUT) and Day 2 (09:00 LOGIN)
    for (const [key, emp] of h.employees.entries()) {
      h.requests.set(`req-d1-in-${key}`, {
        id: `req-d1-in-${key}`,
        tenantId: TENANT_ID,
        officeId: OFFICE.id,
        employeeId: emp.id,
        scheduledDate: new Date(`${DAY1}T00:00:00.000Z`),
        shiftTime: '09:00',
        direction: 'LOGIN',
        pickupLat: emp.homeLatitude,
        pickupLng: emp.homeLongitude,
        dropoffLat: OFFICE.latitude,
        dropoffLng: OFFICE.longitude,
        status: 'APPROVED',
      });
      h.requests.set(`req-d1-out-${key}`, {
        id: `req-d1-out-${key}`,
        tenantId: TENANT_ID,
        officeId: OFFICE.id,
        employeeId: emp.id,
        scheduledDate: new Date(`${DAY1}T00:00:00.000Z`),
        shiftTime: '18:00',
        direction: 'LOGOUT',
        pickupLat: OFFICE.latitude,
        pickupLng: OFFICE.longitude,
        dropoffLat: emp.homeLatitude,
        dropoffLng: emp.homeLongitude,
        status: 'APPROVED',
      });
      h.requests.set(`req-d2-in-${key}`, {
        id: `req-d2-in-${key}`,
        tenantId: TENANT_ID,
        officeId: OFFICE.id,
        employeeId: emp.id,
        scheduledDate: new Date(`${DAY2}T00:00:00.000Z`),
        shiftTime: '09:00',
        direction: 'LOGIN',
        pickupLat: emp.homeLatitude,
        pickupLng: emp.homeLongitude,
        dropoffLat: OFFICE.latitude,
        dropoffLng: OFFICE.longitude,
        status: 'APPROVED',
      });
    }

    // 1. Auto route creation: 3 stops * 5m dwell + 60m driving = 75m -> 07:45 IST Pickup 1 for 09:00 AM LOGIN
    await h.solver.optimizeAndCreateRoutes({
      tenantId: TENANT_ID,
      officeId: OFFICE.id,
      shiftDate: DAY1,
      shiftTime: '09:00',
      direction: 'LOGIN',
    });
    await h.solver.optimizeAndCreateRoutes({
      tenantId: TENANT_ID,
      officeId: OFFICE.id,
      shiftDate: DAY1,
      shiftTime: '18:00',
      direction: 'LOGOUT',
    });
    await h.solver.optimizeAndCreateRoutes({
      tenantId: TENANT_ID,
      officeId: OFFICE.id,
      shiftDate: DAY2,
      shiftTime: '09:00',
      direction: 'LOGIN',
    });

    const d1LoginRoute = Array.from(h.routes.values()).find(
      (r) => r.direction === 'LOGIN' && new Date(r.shiftDate).toISOString().startsWith(DAY1),
    );
    const d1LogoutRoute = Array.from(h.routes.values()).find(
      (r) => r.direction === 'LOGOUT' && new Date(r.shiftDate).toISOString().startsWith(DAY1),
    );
    const d2LoginRoute = Array.from(h.routes.values()).find(
      (r) => r.direction === 'LOGIN' && new Date(r.shiftDate).toISOString().startsWith(DAY2),
    );

    expect(d2LoginRoute).toBeDefined();
    expect(d1LoginRoute).toBeDefined();
    expect(new Date(d1LoginRoute.targetOfficeArrivalTime).toISOString()).toBe(
      istWallClockToUtc(DAY1, '09:00').toISOString(),
    );
    expect(new Date(d1LoginRoute.targetPickup1Time).toISOString()).toBe(
      istWallClockToUtc(DAY1, '07:45').toISOString(),
    );
    expect(d1LogoutRoute.assignedPassengerCount).toBe(3);

    // 2. Employee B updates address before cutoff (>6h) -> reconciler auto-recreates routes with new coords
    const empB = h.employees.get('emp-b');
    empB.homeLatitude = 17.4255;
    empB.homeLongitude = 78.3655;
    empB.locations = [{ latitude: 17.4255, longitude: 78.3655, h3Res8Index: 'h3-b-new' }];
    const reconcileRes = await h.reconciler.reconcileEmployeeChange(TENANT_ID, 'emp-b', {
      reason: 'APPROVED_ADDRESS_CHANGE',
      addressChanged: true,
      now: istWallClockToUtc('2026-12-19', '12:00'),
    });
    expect(reconcileRes.updatedRequests).toBeGreaterThanOrEqual(3);
    expect(reconcileRes.routesCreated).toBeGreaterThanOrEqual(1);

    const rebuiltD1Login = Array.from(h.routes.values()).find(
      (r) => r.direction === 'LOGIN' && new Date(r.shiftDate).toISOString().startsWith(DAY1) && r.status === 'PLANNED',
    );
    const rebuiltStopB = Array.from(h.stops.values()).find(
      (s) => s.routeId === rebuiltD1Login.id && s.employeeId === 'emp-b',
    );
    expect(rebuiltStopB.latitude).toBeCloseTo(17.4255, 4);

    // Re-locate Day 1 LOGOUT & Day 2 LOGIN route IDs after rebuild
    const rebuiltD1Logout = Array.from(h.routes.values()).find(
      (r) => r.direction === 'LOGOUT' && new Date(r.shiftDate).toISOString().startsWith(DAY1) && r.status === 'PLANNED',
    );
    const rebuiltD2Login = Array.from(h.routes.values()).find(
      (r) => r.direction === 'LOGIN' && new Date(r.shiftDate).toISOString().startsWith(DAY2) && r.status === 'PLANNED',
    );

    // 3. 6-Hour Cutoff Rule on Toggle at 1:00 PM IST on DAY1:
    //    6:00 PM LOGOUT is 5h away (<6h) -> MUST fail & keep route running;
    //    DAY2 07:45 AM LOGIN (>18h) -> toggles OFF and back ON cleanly!
    const now1pm = istWallClockToUtc(DAY1, '13:00');
    await expect(
      h.ops.toggleRouteEnabled(
        rebuiltD1Logout.id,
        { enabled: false, reason: 'Try late cancel' },
        { id: 'u-corp-admin', role: 'CORPORATE_ADMIN' },
        { now: now1pm },
      ),
    ).rejects.toThrow(ConflictException);
    expect(h.routes.get(rebuiltD1Logout.id).isEnabled).toBe(true);

    const toggledOff = await h.ops.toggleRouteEnabled(
      rebuiltD2Login.id,
      { enabled: false, reason: 'Holiday prep' },
      { id: 'u-corp-admin', role: 'CORPORATE_ADMIN' },
      { now: now1pm },
    );
    expect(toggledOff.isEnabled).toBe(false);
    expect(h.routes.get(rebuiltD2Login.id).status).toBe('CANCELLED');

    const toggledOn = await h.ops.toggleRouteEnabled(
      rebuiltD2Login.id,
      { enabled: true, reason: 'Shift restored' },
      { id: 'u-corp-admin', role: 'CORPORATE_ADMIN' },
      { now: now1pm },
    );
    expect(toggledOn.isEnabled).toBe(true);
    expect(h.routes.get(rebuiltD2Login.id).status).toBe('PLANNED');

    // Clear Day 2 routes from pending dispatch scan during Day 1 morning simulation
    const d1Pickup1Ms = new Date(rebuiltD1Login.targetPickup1Time).getTime();

    // 4. Automated dispatch: T-40m (07:05 IST) -> no dispatch; T-30m (07:15 IST) -> 10 km search; Driver accepts
    const earlyTick = await h.scheduler.tick(d1Pickup1Ms - 40 * MIN);
    expect(earlyTick.dispatchedRoutes).not.toContain(rebuiltD1Login.id);

    const t30Tick = await h.scheduler.tick(d1Pickup1Ms - 30 * MIN);
    expect(t30Tick.dispatchedRoutes).toContain(rebuiltD1Login.id);
    expect(h.findNearbyDrivers).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 10);
    expect(h.kv.has(CorporateDispatchKeys.offer(rebuiltD1Login.id))).toBe(true);

    const acceptRes = await h.dispatch.acceptRouteOffer(rebuiltD1Login.id, 'drv-1');
    expect(acceptRes.status).toBe('ASSIGNED');

    // 5. Execution: Start route, 100m stop geofence, individual OTP boarding, 5m No-Show -> LOGOUT cancel & rebuild, 100m Office alert
    await h.execution.startRoute(rebuiltD1Login.id, { driverId: 'drv-1' });
    expect(h.routes.get(rebuiltD1Login.id).status).toBe('IN_TRANSIT');

    const orderedPickups = Array.from(h.stops.values())
      .filter((s) => s.routeId === rebuiltD1Login.id && s.stopType === 'PICKUP')
      .sort((a, b) => a.stopSequence - b.stopSequence);

    // Ensure distinct employee OTPs were generated
    const otpSet = new Set(orderedPickups.map((s) => s.boardingOtp));
    expect(otpSet.size).toBe(3);

    const stopEmpA = orderedPickups.find((s) => s.employeeId === 'emp-a')!;
    const stopEmpB = orderedPickups.find((s) => s.employeeId === 'emp-b')!;
    const stopEmpC = orderedPickups.find((s) => s.employeeId === 'emp-c')!;

    // Stop 1 (Emp A): 120m rejected, 80m accepted, OTP verified
    await expect(
      h.execution.arriveAtStop(rebuiltD1Login.id, stopEmpA.id, {
        driverLatitude: Number(stopEmpA.latitude) + 0.0011, // ~122m
        driverLongitude: Number(stopEmpA.longitude),
      }),
    ).rejects.toThrow(/max allowed: 100m/);

    await h.execution.arriveAtStop(rebuiltD1Login.id, stopEmpA.id, {
      driverLatitude: Number(stopEmpA.latitude) + 0.0007, // ~78m
      driverLongitude: Number(stopEmpA.longitude),
    });
    const boardedA = await h.execution.verifyBoardingOtp(rebuiltD1Login.id, stopEmpA.id, {
      otpCode: stopEmpA.boardingOtp,
    });
    expect(boardedA.status).toBe('BOARDED');

    // Stop 2 (Emp B): Arrives, tries No-Show at 4m -> blocked; at 5m+ -> succeeds + auto-cancels LOGOUT + rebuilds 2-pax LOGOUT route
    await h.execution.arriveAtStop(rebuiltD1Login.id, stopEmpB.id, {
      driverLatitude: Number(stopEmpB.latitude),
      driverLongitude: Number(stopEmpB.longitude),
    });
    await expect(
      h.execution.markNoShow(rebuiltD1Login.id, stopEmpB.id, { reason: 'Not at gate' }),
    ).rejects.toThrow(BadRequestException);

    // Fast-forward Stop B arrival by 5m05s
    h.stops.get(stopEmpB.id).actualArrivalTime = new Date(Date.now() - 305_000);
    const noShowB = await h.execution.markNoShow(rebuiltD1Login.id, stopEmpB.id, {
      reason: 'Not at gate',
    });
    expect(noShowB.status).toBe('NO_SHOW');
    expect(noShowB.pairedLogoutCancelled).toMatchObject({
      requestId: 'req-d1-out-emp-b',
      rebuilt: true,
    });
    expect(h.requests.get('req-d1-out-emp-b').status).toBe('CANCELLED');

    const activeLogoutAfterNoShow = Array.from(h.routes.values()).find(
      (r) => r.direction === 'LOGOUT' && new Date(r.shiftDate).toISOString().startsWith(DAY1) && r.status === 'PLANNED',
    );
    expect(activeLogoutAfterNoShow.assignedPassengerCount).toBe(2);
    const remainingLogoutEmps = Array.from(h.stops.values())
      .filter((s) => s.routeId === activeLogoutAfterNoShow.id && s.employeeId)
      .map((s) => s.employeeId)
      .sort();
    expect(remainingLogoutEmps).toEqual(['emp-a', 'emp-c']);

    // Stop 3 (Emp C): Boards cleanly
    await h.execution.arriveAtStop(rebuiltD1Login.id, stopEmpC.id, {
      driverLatitude: Number(stopEmpC.latitude),
      driverLongitude: Number(stopEmpC.longitude),
    });
    const boardedC = await h.execution.verifyBoardingOtp(rebuiltD1Login.id, stopEmpC.id, {
      otpCode: stopEmpC.boardingOtp,
    });
    expect(boardedC.status).toBe('BOARDED');

    // Office 100m geofence telemetry: 150m silent -> 90m fires once -> 80m silent (idempotent)
    const tBase = Date.now();
    await h.execution.ingestRouteTelemetry(rebuiltD1Login.id, {
      latitude: OFFICE.latitude + 0.00136, // ~151m
      longitude: OFFICE.longitude,
      recordedAt: new Date(tBase + 1000).toISOString(),
    });
    expect(h.notificationsSent.filter((n) => n.event === 'OFFICE_ARRIVED_100M')).toHaveLength(0);

    await h.execution.ingestRouteTelemetry(rebuiltD1Login.id, {
      latitude: OFFICE.latitude + 0.0008, // ~89m
      longitude: OFFICE.longitude,
      recordedAt: new Date(tBase + 5000).toISOString(),
    });
    await h.execution.ingestRouteTelemetry(rebuiltD1Login.id, {
      latitude: OFFICE.latitude + 0.0007, // ~78m
      longitude: OFFICE.longitude,
      recordedAt: new Date(tBase + 10000).toISOString(),
    });
    const officeAlerts = h.notificationsSent.filter(
      (n) => n.event === 'OFFICE_ARRIVED_100M' && n.channel === `corporate:${TENANT_ID}`,
    );
    expect(officeAlerts).toHaveLength(1);
    expect(officeAlerts[0].payload).toMatchObject({
      routeId: rebuiltD1Login.id,
      driverName: 'Ramesh Kumar',
      vehicleNumber: 'TS09CD5678',
      boardedCount: 2,
    });

    // 6. Custom/manual booking remains 100% untouched throughout ETS toggles, No-Shows, and route rebuilds
    const customSummary = await h.customBookings.getSummary(TENANT_ID);
    expect(customSummary.totalBookings).toBe(1);
    expect(customSummary.cancelled).toBe(0);
    expect(h.customRequirements.get('custom-req-1').status).toBe(RequirementStatus.POSTED);
  });
});
