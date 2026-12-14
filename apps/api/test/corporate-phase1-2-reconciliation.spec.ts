import { CorporateDemandReconcilerService } from '../src/domains/corporate/scheduling/corporate-demand-reconciler.service';
import { CorporateShiftTemplateService } from '../src/domains/corporate/scheduling/corporate-shift-template.service';
import { CorporateAddressRequestService } from '../src/domains/corporate/address-requests/corporate-address-request.service';
import { CorporateTenantService } from '../src/domains/corporate/tenants/corporate-tenant.service';
import { DEFAULT_TENANT_POLICY } from '../src/domains/corporate/tenants/corporate-tenant-policy.service';
import {
  RESCHEDULE_CUTOFF_HOURS,
  evaluateCutoff,
  istWallClockToUtc,
} from '../src/domains/corporate/replanning/cutoff-policy';
import { resolveEffectiveRoutePolicy } from '../src/domains/corporate/routing/route-presentation.helper';
import { computeTimings, OFFICE_ARRIVAL_BUFFER_MINUTES, STOP_DWELL_SECONDS } from '../src/domains/corporate/replanning/route-geometry';
import { RouteSolverService } from '../src/domains/corporate/routing/route-solver.service';

describe('Phase 1 & 2: 6h cutoff, 5m dwell, timing math & automatic route recreation', () => {
  describe('Phase 1 platform defaults & canonical 9:00 AM timing math', () => {
    it('sets default cutoff to 6 hours, dwell to 5 minutes, and office buffer to 0 minutes', () => {
      expect(RESCHEDULE_CUTOFF_HOURS).toBe(6);
      expect(DEFAULT_TENANT_POLICY.cancelCutoffHours).toBe(6);
      expect(DEFAULT_TENANT_POLICY.stopDwellMinutes).toBe(5);
      expect(DEFAULT_TENANT_POLICY.officeArrivalBufferMinutes).toBe(0);
      expect(STOP_DWELL_SECONDS).toBe(300);
      expect(OFFICE_ARRIVAL_BUFFER_MINUTES).toBe(0);

      const effective = resolveEffectiveRoutePolicy(null);
      expect(effective.stopDwellMinutes).toBe(5);
      expect(effective.officeArrivalBufferMinutes).toBe(0);
    });

    it('enforces the 1:00 PM vs 6:00 PM (5h < 6h blocked) and 7:00 PM (6h allowed) rule', () => {
      const now1pmIst = istWallClockToUtc('2026-12-20', '13:00');
      const ride6pmIst = istWallClockToUtc('2026-12-20', '18:00');
      const ride7pmIst = istWallClockToUtc('2026-12-20', '19:00');

      const fiveHoursOut = evaluateCutoff(ride6pmIst, 'ROUTE_DEPARTURE', now1pmIst);
      expect(fiveHoursOut.cutoffHours).toBe(6);
      expect(fiveHoursOut.allowed).toBe(false);

      const sixHoursOut = evaluateCutoff(ride7pmIst, 'ROUTE_DEPARTURE', now1pmIst);
      expect(sixHoursOut.allowed).toBe(true);
    });

    it('computes 07:45 IST first pickup for 09:00 IST login, 3 stops x 5m dwell (15m) + 60m travel', async () => {
      // Exact 3-stop solver check with 20m legs each -> 60m total driving + 15m dwell = 75m (07:45 IST pickup 1)
      const createdRoutes: any[] = [];
      const createdStops: any[] = [];
      const db: any = {
        corporateTenantPolicy: { findFirst: jest.fn(async () => null) },
        vehiclePricingTier: {
          findMany: jest.fn(async () => [{ vehicleType: 'SEDAN', seatingCapacity: 4, isActive: true }]),
        },
        corporateOffice: {
          findFirst: jest.fn(async () => ({
            id: 'office-1',
            tenantId: 't1',
            name: 'HQ',
            isActive: true,
            latitude: 17.44,
            longitude: 78.38,
          })),
        },
        corporateTransportRequest: {
          findMany: jest.fn(async () => [
            { id: 'r1', employeeId: 'e1', pickupLat: 17.41, pickupLng: 78.35, employee: { id: 'e1', fullName: 'A', phoneNumber: '+919000000001', gender: 'MALE' } },
            { id: 'r2', employeeId: 'e2', pickupLat: 17.42, pickupLng: 78.36, employee: { id: 'e2', fullName: 'B', phoneNumber: '+919000000002', gender: 'MALE' } },
            { id: 'r3', employeeId: 'e3', pickupLat: 17.43, pickupLng: 78.37, employee: { id: 'e3', fullName: 'C', phoneNumber: '+919000000003', gender: 'MALE' } },
          ]),
          updateMany: jest.fn(async () => ({ count: 3 })),
          update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
        },
        corporateRoute: {
          create: jest.fn(async ({ data }: any) => {
            const row = { id: 'route-1', ...data };
            createdRoutes.push(row);
            return row;
          }),
        },
        corporateRouteStop: {
          create: jest.fn(async ({ data }: any) => {
            createdStops.push(data);
            return data;
          }),
        },
        $transaction: jest.fn(async (fn: any) => fn(db)),
      };

      const fixedMatrix: any = {
        getMatrix: jest.fn(async (origins: any[], destinations: any[]) => ({
          source: 'GOOGLE',
          durationSec: origins.map((o: any) =>
            destinations.map((d: any) =>
              Math.abs(o.latitude - d.latitude) < 1e-9 && Math.abs(o.longitude - d.longitude) < 1e-9
                ? 0
                : 1200,
            ),
          ),
          distanceMeters: origins.map((o: any) =>
            destinations.map((d: any) =>
              Math.abs(o.latitude - d.latitude) < 1e-9 && Math.abs(o.longitude - d.longitude) < 1e-9
                ? 0
                : 10_000,
            ),
          ),
        })),
      };

      const solver = new RouteSolverService(db, { log: jest.fn() } as any, fixedMatrix);
      await solver.optimizeAndCreateRoutes({
        tenantId: 't1',
        officeId: 'office-1',
        shiftDate: '2026-12-20',
        shiftTime: '09:00',
        direction: 'LOGIN',
      });

      expect(createdRoutes).toHaveLength(1);
      // 09:00 IST = 03:30 UTC; 75 min earlier = 07:45 IST = 02:15 UTC
      expect(new Date(createdRoutes[0].targetOfficeArrivalTime).toISOString()).toBe('2026-12-20T03:30:00.000Z');
      expect(new Date(createdRoutes[0].targetPickup1Time).toISOString()).toBe('2026-12-20T02:15:00.000Z');
      const empStops = createdStops.filter((s) => s.employeeId != null);
      expect(empStops).toHaveLength(3);
      expect(empStops.every((s) => s.dwellBufferSeconds === 300)).toBe(true);
    });

    it('computeTimings keeps 300s default dwell and zero office buffer cleanly', () => {
      const loginAnchor = istWallClockToUtc('2026-12-20', '09:00');
      const office = { lat: 17.44, lng: 78.38 };
      const p1 = { lat: 17.44, lng: 78.38 };
      const timings = computeTimings('LOGIN', [p1], office, loginAnchor);
      // 1 stop -> 300s dwell + 0 drive = 5 min before anchor = 08:55 IST
      expect(timings.targetPickup1Time.toISOString()).toBe(new Date(loginAnchor.getTime() - 300_000).toISOString());
    });
  });

  describe('Phase 2 automatic demand reconciliation & route rebuilding', () => {
    it('reconcileEmployeeChange updates >=6h request coords, rebuilds PLANNED routes, and preserves <6h rides', async () => {
      const now = istWallClockToUtc('2026-12-20', '13:00'); // 13:00 IST
      const todayReq6pm = {
        id: 'req-near',
        tenantId: 't1',
        employeeId: 'emp-1',
        scheduledDate: new Date('2026-12-20T00:00:00.000Z'),
        shiftTime: '18:00',
        direction: 'LOGIN',
        status: 'PLANNED',
        routeStop: { id: 's-near', plannedEta: istWallClockToUtc('2026-12-20', '17:30'), route: { id: 'r-near', officeId: 'off-1', status: 'PLANNED', isEnabled: true } },
      };
      const tomorrowReq9am = {
        id: 'req-far',
        tenantId: 't1',
        employeeId: 'emp-1',
        scheduledDate: new Date('2026-12-21T00:00:00.000Z'),
        shiftTime: '09:00',
        direction: 'LOGIN',
        status: 'PLANNED',
        routeStop: { id: 's-far', plannedEta: istWallClockToUtc('2026-12-21', '08:00'), route: { id: 'r-far', officeId: 'off-1', status: 'PLANNED', isEnabled: true } },
      };

      const deletedRoutes: string[] = [];
      const updatedReqs: any[] = [];
      const resetReqs: any[] = [];

      const db: any = {
        corporateTenantPolicy: { findFirst: jest.fn(async () => ({ cancelCutoffHours: 6 })) },
        corporateEmployee: {
          findFirst: jest.fn(async () => ({
            id: 'emp-1',
            tenantId: 't1',
            officeId: 'off-1',
            isActive: true,
            locations: [{ latitude: 17.501, longitude: 78.401, h3Res8Index: 'h3-home-new' }],
            office: { id: 'off-1', latitude: 17.44, longitude: 78.38, h3Res8Index: 'h3-off' },
          })),
        },
        corporateTransportRequest: {
          findMany: jest.fn(async () => [todayReq6pm, tomorrowReq9am]),
          update: jest.fn(async ({ where, data }: any) => {
            updatedReqs.push({ id: where.id, ...data });
            return { id: where.id, ...data };
          }),
          updateMany: jest.fn(async ({ where, data }: any) => {
            resetReqs.push({ where, data });
            return { count: 1 };
          }),
        },
        corporateShiftTemplate: {
          findMany: jest.fn(async () => [{ id: 'tpl-1' }]),
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
        corporateRoute: {
          findMany: jest.fn(async () => [
            {
              id: 'r-far',
              status: 'PLANNED',
              driverId: null,
              isEnabled: true,
              targetPickup1Time: istWallClockToUtc('2026-12-21', '07:45'),
              stops: [{ transportRequest: { id: 'req-far', status: 'PLANNED' } }],
              _count: { driverOffers: 0, invoiceLines: 0, driverEarnings: 0, sosAlerts: 0 },
            },
          ]),
          delete: jest.fn(async ({ where }: any) => {
            deletedRoutes.push(where.id);
          }),
        },
        corporateRouteStop: {
          deleteMany: jest.fn(async () => ({ count: 1 })),
        },
        $transaction: jest.fn(async (fn: any) => fn(db)),
      };

      const demand: any = {
        syncTemplateById: jest.fn(async () => ({ planGroups: [] })),
      };
      const routeSolver: any = {
        optimizeAndCreateRoutes: jest.fn(async () => ({ routesCreated: 1 })),
      };
      const notifications: any = { emitEvent: jest.fn() };
      const audit: any = { log: jest.fn(async () => undefined) };

      const reconciler = new CorporateDemandReconcilerService(
        db,
        undefined,
        audit,
        undefined,
        notifications,
        demand,
        { plannerConfig: { horizonDays: 3 } } as any,
        routeSolver,
        { getEffectivePolicy: jest.fn(async () => DEFAULT_TENANT_POLICY) } as any,
      );

      const res = await reconciler.reconcileEmployeeChange('t1', 'emp-1', {
        reason: 'ADDRESS_APPROVED',
        addressChanged: true,
        now,
      });

      expect(res.preservedWithinCutoffCount).toBe(1); // 6 PM near-term preserved (< 6h)
      expect(res.updatedRequests).toBe(1);
      expect(updatedReqs).toEqual([
        expect.objectContaining({ id: 'req-far', pickupLat: 17.501, pickupLng: 78.401 }),
      ]);
      expect(deletedRoutes).toEqual(['r-far']);
      expect(routeSolver.optimizeAndCreateRoutes).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 't1',
          officeId: 'off-1',
          shiftDate: '2026-12-21',
          shiftTime: '09:00',
          direction: 'LOGIN',
        }),
      );
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'corporate:t1',
        'ROUTES_RECREATED',
        expect.objectContaining({ reason: 'ADDRESS_APPROVED', routesCreated: 1 }),
      );
    });

    it('reconcileShiftTemplateChange cancels stale >=6h requests for removed employees and rebuilds routes', async () => {
      const now = istWallClockToUtc('2026-12-20', '10:00');
      const staleRemovedReq = {
        id: 'req-removed-emp',
        tenantId: 't1',
        employeeId: 'emp-2',
        scheduledDate: new Date('2026-12-22T00:00:00.000Z'), // Tue (weekday 2)
        shiftTime: '09:00',
        direction: 'LOGIN',
        status: 'PLANNED',
        employee: { id: 'emp-2', officeId: 'off-1' },
        routeStop: { id: 'stop-2', plannedEta: istWallClockToUtc('2026-12-22', '08:10'), route: { id: 'route-2', officeId: 'off-1', status: 'PLANNED', isEnabled: true } },
      };

      const cancelledReqIds: string[] = [];
      const db: any = {
        corporateTenantPolicy: { findFirst: jest.fn(async () => ({ cancelCutoffHours: 6 })) },
        corporateTransportRequest: {
          findMany: jest.fn(async () => [staleRemovedReq]),
          update: jest.fn(async ({ where, data }: any) => {
            if (data.status === 'CANCELLED') cancelledReqIds.push(where.id);
            return { id: where.id, ...data };
          }),
        },
        corporateRouteStop: {
          delete: jest.fn(async () => ({})),
          deleteMany: jest.fn(async () => ({ count: 1 })),
        },
        corporateRoute: {
          findMany: jest.fn(async () => []),
        },
        corporateShiftTemplate: {
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
        $transaction: jest.fn(async (fn: any) => fn(db)),
      };

      const demand: any = { syncTemplateById: jest.fn(async () => ({ planGroups: [] })) };
      const routeSolver: any = { optimizeAndCreateRoutes: jest.fn(async () => ({ routesCreated: 1 })) };

      const reconciler = new CorporateDemandReconcilerService(
        db,
        undefined,
        { log: jest.fn(async () => undefined) } as any,
        undefined,
        { emitEvent: jest.fn() } as any,
        demand,
        { plannerConfig: { horizonDays: 3 } } as any,
        routeSolver,
        { getEffectivePolicy: jest.fn(async () => DEFAULT_TENANT_POLICY) } as any,
      );

      const res = await reconciler.reconcileShiftTemplateChange('t1', 'tpl-1', {
        action: 'UPDATED',
        previous: {
          id: 'tpl-1',
          name: 'Morning',
          loginTime: '09:00',
          logoutTime: '18:00',
          weekdays: [1, 2, 3, 4, 5],
          employeeIds: ['emp-1', 'emp-2'],
          isOvernight: false,
          isActive: true,
        },
        current: {
          id: 'tpl-1',
          name: 'Morning',
          loginTime: '09:00',
          logoutTime: '18:00',
          weekdays: [1, 2, 3, 4, 5],
          employeeIds: ['emp-1'], // emp-2 removed
          isOvernight: false,
          isActive: true,
        },
        now,
      });

      expect(cancelledReqIds).toEqual(['req-removed-emp']);
      expect(res.cancelledRequests).toBe(1);
      expect(routeSolver.optimizeAndCreateRoutes).toHaveBeenCalledTimes(1);
    });

    it('CorporateAddressRequestService, CorporateTenantService, and CorporateShiftTemplateService invoke reconciler cleanly', async () => {
      const reconcilerMock: any = {
        reconcileEmployeeChange: jest.fn(async () => ({ rebuiltGroups: 1, routesCreated: 1, cancelledRequests: 0, updatedRequests: 1, preservedWithinCutoffCount: 0 })),
        reconcileShiftTemplateChange: jest.fn(async () => ({ rebuiltGroups: 1, routesCreated: 1, cancelledRequests: 0, updatedRequests: 0, preservedWithinCutoffCount: 0 })),
        rebuildPlannedRoutesForGroup: jest.fn(async () => ({ routesCreated: 1, skippedNearCutoff: false })),
      };

      // 1. Address approval -> calls reconcileEmployeeChange
      const addrDb: any = {
        corporateAddressRequest: {
          findFirst: jest.fn(async () => ({
            id: 'ar-1',
            tenantId: 't1',
            status: 'PENDING',
            proposedAddress: 'New Home',
            latitude: 17.45,
            longitude: 78.39,
            employee: { id: 'emp-1', userId: 'u1', officeId: 'off-1', locations: [{ id: 'loc-1', isDefault: true }], office: { h3Res8Index: 'h3' } },
          })),
          updateMany: jest.fn(async () => ({ count: 1 })),
          findUnique: jest.fn(async () => ({ id: 'ar-1', status: 'APPROVED' })),
        },
        corporateEmployeeLocation: { update: jest.fn(async () => ({})) },
        $transaction: jest.fn(async (fn: any) => fn(addrDb)),
      };
      const addrSvc = new CorporateAddressRequestService(
        addrDb,
        { log: jest.fn(async () => undefined) } as any,
        { latLngToCell: jest.fn(() => 'h3-new') } as any,
        undefined,
        undefined,
        reconcilerMock,
      );
      await addrSvc.approveAddressRequest('t1', 'ar-1', 'mgr-1');
      expect(reconcilerMock.reconcileEmployeeChange).toHaveBeenCalledWith(
        't1',
        'emp-1',
        expect.objectContaining({ reason: 'ADDRESS_APPROVED', addressChanged: true }),
      );

      // 2. Shift update -> calls reconcileShiftTemplateChange
      const shiftDb: any = {
        corporateEmployee: {
          findMany: jest.fn(async () => [{ id: 'emp-1' }]),
          count: jest.fn(async () => 1),
        },
        corporateShiftTemplate: {
          findMany: jest.fn(async () => []),
          findFirst: jest.fn(async () => ({
            id: 's1',
            tenantId: 't1',
            name: 'Day',
            loginTime: '09:00',
            logoutTime: '18:00',
            weekdays: [1, 2, 3, 4, 5],
            employeeIds: ['emp-1'],
            isOvernight: false,
            isActive: true,
            updatedAt: new Date('2026-12-01T00:00:00Z'),
          })),
          updateMany: jest.fn(async () => ({ count: 1 })),
          findUnique: jest.fn(async () => ({
            id: 's1',
            tenantId: 't1',
            name: 'Day',
            loginTime: '09:30',
            logoutTime: '18:30',
            weekdays: [1, 2, 3, 4, 5],
            employeeIds: ['emp-1'],
            isOvernight: false,
            isActive: true,
          })),
        },
      };
      const shiftSvc = new CorporateShiftTemplateService(
        shiftDb,
        { log: jest.fn(async () => undefined) } as any,
        undefined,
        undefined,
        reconcilerMock,
      );
      await shiftSvc.updateShiftTemplate('t1', 's1', { loginTime: '09:30', logoutTime: '18:30' });
      expect(reconcilerMock.reconcileShiftTemplateChange).toHaveBeenCalledWith(
        't1',
        's1',
        expect.objectContaining({ action: 'UPDATED' }),
      );

      // 3. Employee update -> calls reconcileEmployeeChange
      const tenantDb: any = {
        corporateEmployee: {
          findFirst: jest.fn(async () => ({
            id: 'emp-1',
            tenantId: 't1',
            officeId: 'off-1',
            gender: 'MALE',
            isActive: true,
            userId: 'u1',
            locations: [{ isDefault: true, addressText: 'Old Address' }],
          })),
          update: jest.fn(async () => ({ id: 'emp-1', tenantId: 't1', officeId: 'off-2', isActive: true })),
        },
        corporateOffice: { findFirst: jest.fn(async () => ({ id: 'off-2', tenantId: 't1', isActive: true })) },
        user: { update: jest.fn(async () => ({})) },
      };
      const tenantSvc = new CorporateTenantService(
        tenantDb,
        { log: jest.fn(async () => undefined) } as any,
        { latLngToCell: jest.fn(() => 'h3') } as any,
        undefined,
        undefined,
        undefined,
        reconcilerMock,
      );
      await tenantSvc.updateEmployee('t1', 'emp-1', { officeId: 'off-2' });
      expect(reconcilerMock.reconcileEmployeeChange).toHaveBeenCalledWith(
        't1',
        'emp-1',
        expect.objectContaining({ reason: 'EMPLOYEE_UPDATED', officeChanged: true }),
      );
    });
  });
});
