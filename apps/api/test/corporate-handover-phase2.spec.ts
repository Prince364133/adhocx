import { CorporateTenantService } from '../src/domains/corporate/tenants/corporate-tenant.service';
import { CorporateDemandReconcilerService } from '../src/domains/corporate/scheduling/corporate-demand-reconciler.service';
import { CorporateTripExecutionService } from '../src/domains/corporate/execution/corporate-trip-execution.service';
import { CorporateDispatchService } from '../src/domains/corporate/dispatch/corporate-dispatch.service';

describe('Handover Phase 2: Office Reconciler, LOGOUT Cab Reporting & [ALLOC-05] Lead Bound', () => {
  describe('1. Office coordinate updates recalculate >= 6h PLANNED requests/routes', () => {
    it('updateOffice updates coordinates and invokes reconcileOfficeCoordinatesChange for >= 6h requests', async () => {
      const updatedRequests: Array<{ id: string; data: any }> = [];
      const rebuildGroupCalls: any[] = [];
      const now = new Date('2026-12-20T01:00:00.000Z');
      const farFutureShiftDate = new Date('2026-12-21T00:00:00.000Z'); // > 6h away
      const nearPickupReq = {
        id: 'req-near',
        tenantId: 't1',
        scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '08:00',
        direction: 'LOGIN',
        pickupTime: new Date('2026-12-20T03:00:00.000Z'), // 2h from now (< 6h cutoff)
        employee: { officeId: 'off-1' },
        routeStop: { route: { officeId: 'off-1', status: 'PLANNED', isEnabled: true } },
      };
      const loginFarReq = {
        id: 'req-login-far',
        tenantId: 't1',
        scheduledDate: farFutureShiftDate,
        shiftTime: '09:00',
        direction: 'LOGIN',
        pickupTime: new Date('2026-12-21T03:30:00.000Z'), // > 24h away
        employee: { officeId: 'off-1' },
        routeStop: { route: { officeId: 'off-1', status: 'PLANNED', isEnabled: true } },
      };
      const logoutFarReq = {
        id: 'req-logout-far',
        tenantId: 't1',
        scheduledDate: farFutureShiftDate,
        shiftTime: '18:00',
        direction: 'LOGOUT',
        pickupTime: new Date('2026-12-21T12:30:00.000Z'),
        employee: { officeId: 'off-1' },
        routeStop: { route: { officeId: 'off-1', status: 'PLANNED', isEnabled: true } },
      };

      const db: any = {
        corporateOffice: {
          findFirst: jest.fn(async () => ({
            id: 'off-1',
            tenantId: 't1',
            name: 'Cyber Gateway',
            isActive: true,
            latitude: 17.44,
            longitude: 78.38,
            tenant: { id: 't1', name: 'Acme' },
            _count: { employees: 2, routes: 2 },
          })),
          update: jest.fn(async ({ data }: any) => ({
            id: 'off-1',
            tenantId: 't1',
            name: 'Cyber Gateway',
            ...data,
          })),
        },
        corporateTenantPolicy: { findFirst: jest.fn(async () => null) },
        corporateTransportRequest: {
          findMany: jest.fn(async () => [nearPickupReq, loginFarReq, logoutFarReq]),
          update: jest.fn(async ({ where, data }: any) => {
            updatedRequests.push({ id: where.id, data });
            return { id: where.id, ...data };
          }),
        },
        corporateRoute: {
          findMany: jest.fn(async () => []),
        },
      };

      const reconciler = new CorporateDemandReconcilerService(db);
      jest.spyOn(reconciler, 'rebuildPlannedRoutesForGroup').mockImplementation(async (group) => {
        rebuildGroupCalls.push(group);
        return { routesCreated: 1, skippedNearCutoff: false };
      });
      // Inject deterministic time via direct call first to check cutoff math
      const directSummary = await reconciler.reconcileOfficeCoordinatesChange('t1', 'off-1', {
        latitude: 17.455,
        longitude: 78.395,
        h3Res8Index: '8860a25a1ffffff',
        actorUserId: 'admin-1',
        now,
      });

      expect(directSummary.preservedWithinCutoffCount).toBe(1);
      expect(directSummary.updatedRequests).toBe(2);
      expect(updatedRequests).toEqual([
        { id: 'req-login-far', data: { dropoffLat: 17.455, dropoffLng: 78.395 } },
        {
          id: 'req-logout-far',
          data: { pickupLat: 17.455, pickupLng: 78.395, h3PickupIndex: '8860a25a1ffffff' },
        },
      ]);
      expect(rebuildGroupCalls).toHaveLength(2);

      // Verify CorporateTenantService.updateOffice invokes reconciler when coords change
      const reconcileSpy = jest.fn(async () => directSummary);
      const tenantService = new CorporateTenantService(
        db,
        { log: jest.fn(async () => undefined) } as any,
        { latLngToCell: jest.fn(() => '8860a25a1ffffff') } as any,
        undefined,
        undefined,
        undefined,
        { reconcileOfficeCoordinatesChange: reconcileSpy } as any,
      );

      await tenantService.updateOffice(
        't1',
        'off-1',
        { latitude: 17.46, longitude: 78.4 },
        'corp-admin-1',
      );
      expect(reconcileSpy).toHaveBeenCalledWith(
        't1',
        'off-1',
        expect.objectContaining({
          latitude: 17.46,
          longitude: 78.4,
          actorUserId: 'corp-admin-1',
        }),
      );
    });
  });

  describe('2. LOGOUT cab reporting <= 100m at office', () => {
    it('sends Cab Reporting at Office alert once before stops start and suppresses after boarding begins', async () => {
      let routeRow: any = {
        id: 'route-logout-1',
        tenantId: 't1',
        officeId: 'off-1',
        driverId: 'drv-1',
        vehicleId: 'veh-1',
        direction: 'LOGOUT',
        status: 'ASSIGNED',
        officeArrivalAlertSentAt: null as Date | null,
        office: {
          id: 'off-1',
          name: 'HITEC Cyber Tower',
          latitude: 17.44,
          longitude: 78.38,
        },
        driver: { id: 'drv-1', userId: 'u-drv-1', fullName: 'Ramesh Rao', phone: '+919900000011' },
        vehicle: { id: 'veh-1', registrationNumber: 'TS09XY9876', model: 'Ertiga' },
        stops: [
          { id: 'stop-1', stopSequence: 1, stopType: 'PICKUP', status: 'PENDING', pickupLat: 17.44, pickupLng: 78.38 },
        ],
      };

      const redisStore = new Map<string, string>();
      const redis: any = {
        getClient: () => ({
          get: jest.fn(async (k: string) => redisStore.get(k) ?? null),
          set: jest.fn(async (k: string, val: string, ...args: any[]) => {
            if (args.includes('NX') && redisStore.has(k)) return null;
            redisStore.set(k, val);
            return 'OK';
          }),
        }),
      };
      const emitted: Array<{ channel: string; event: string; payload: any }> = [];
      const pushes: Array<{ userId: string; payload: any }> = [];
      const notifications: any = {
        emitEvent: jest.fn((channel: string, event: string, payload: any) => {
          emitted.push({ channel, event, payload });
        }),
        sendPushToUser: jest.fn(async (userId: string, payload: any) => {
          pushes.push({ userId, payload });
        }),
      };

      const db: any = {
        corporateRoute: {
          findUnique: jest.fn(async () => ({ ...routeRow })),
          updateMany: jest.fn(async ({ where, data }: any) => {
            if (where.officeArrivalAlertSentAt === null && routeRow.officeArrivalAlertSentAt !== null) {
              return { count: 0 };
            }
            routeRow = { ...routeRow, ...data };
            return { count: 1 };
          }),
        },
        user: {
          findMany: jest.fn(async () => [{ id: 'u-corp-1' }]),
        },
      };

      const exec = new CorporateTripExecutionService(
        db,
        redis,
        notifications,
        { log: jest.fn(async () => undefined) } as any,
      );

      const first = await exec.ingestRouteTelemetry('route-logout-1', {
        latitude: 17.4402,
        longitude: 78.3802,
      } as any);

      expect(first.officeArrivedAlertSent).toBe(true);
      expect(emitted).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            channel: 'corporate:t1',
            event: 'OFFICE_ARRIVED_100M',
            payload: expect.objectContaining({ notificationKind: 'LOGOUT_REPORTING' }),
          }),
        ]),
      );
      expect(pushes[0].payload.title).toBe('Cab Reporting at HITEC Cyber Tower');

      // Second ping must be idempotent
      const second = await exec.ingestRouteTelemetry('route-logout-1', {
        latitude: 17.4401,
        longitude: 78.3801,
      } as any);
      expect(second.officeArrivedAlertSent).toBeUndefined();
      expect(pushes).toHaveLength(1);
    });
  });

  describe('3. [ALLOC-05] checkAndEscalateAtRiskRoutes respects lead bound & tenant policy', () => {
    it('flags only routes inside effective tenant/env lead window and ignores routes hours ahead', async () => {
      const nowMs = new Date('2026-12-20T03:00:00.000Z').getTime();
      const routes = [
        {
          id: 'r-urgent-15m',
          tenantId: 't-15m',
          status: 'PLANNED',
          isEnabled: true,
          atRisk: false,
          targetPickup1Time: new Date(nowMs + 12 * 60_000), // within 15m policy -> flag
          stops: [{ id: 's1' }],
        },
        {
          id: 'r-outside-15m-policy',
          tenantId: 't-15m',
          status: 'PLANNED',
          isEnabled: true,
          atRisk: false,
          targetPickup1Time: new Date(nowMs + 25 * 60_000), // outside 15m policy -> ignore
          stops: [{ id: 's2' }],
        },
        {
          id: 'r-far-future-24h',
          tenantId: 't-default',
          status: 'PLANNED',
          isEnabled: true,
          atRisk: false,
          targetPickup1Time: new Date(nowMs + 24 * 60 * 60_000), // 24h away -> ignore
          stops: [{ id: 's3' }],
        },
      ];
      const flaggedIds: string[] = [];
      const db: any = {
        corporateRoute: {
          findMany: jest.fn(async ({ where }: any) => {
            const maxDt = where.targetPickup1Time.lte.getTime();
            return routes.filter((r) => new Date(r.targetPickup1Time).getTime() <= maxDt);
          }),
          updateMany: jest.fn(async ({ where }: any) => {
            flaggedIds.push(where.id);
            return { count: 1 };
          }),
        },
        corporateTenantPolicy: {
          findMany: jest.fn(async () => [{ tenantId: 't-15m', escalationLeadMinutes: 15 }]),
        },
      };

      const dispatch = new CorporateDispatchService(
        db,
        { getClient: () => null } as any,
        { emitEvent: jest.fn() } as any,
        { log: jest.fn(async () => undefined) } as any,
        {} as any,
      );

      const escalated = await dispatch.checkAndEscalateAtRiskRoutes(nowMs);
      expect(escalated).toEqual(['r-urgent-15m']);
      expect(flaggedIds).toEqual(['r-urgent-15m']);
    });
  });
});
