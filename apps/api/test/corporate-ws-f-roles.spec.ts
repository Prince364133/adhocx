import { ExecutionContext, ForbiddenException, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@adhocx/contracts';
import { CorporateAccessGuard } from '../src/common/guards/corporate-access.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { CorporateBillingController } from '../src/domains/corporate/billing/corporate-billing.controller';
import { CorporateTenantController } from '../src/domains/corporate/tenants/corporate-tenant.controller';
import { CorporateRosterController } from '../src/domains/corporate/rosters/corporate-roster.controller';
import { CorporateRoutingController } from '../src/domains/corporate/routing/corporate-routing.controller';
import { CorporateTripExecutionController } from '../src/domains/corporate/execution/corporate-trip-execution.controller';
import { CorporateNoShowReactivationController } from '../src/domains/corporate/rider/corporate-no-show-reactivation.controller';
import { CorporateSafetyController } from '../src/domains/corporate/safety/corporate-safety.controller';
import { CorporateSupportTicketController } from '../src/domains/corporate/safety/corporate-support-ticket.controller';
import { CorporateDispatchController } from '../src/domains/corporate/dispatch/corporate-dispatch.controller';
import { CorporateAnalyticsController } from '../src/domains/corporate/analytics/corporate-analytics.controller';
import {
  CORPORATE_PERMISSION_KEY,
  CORPORATE_PERMISSIONS,
  CORPORATE_ROLE_PERMISSIONS,
  CorporateRole,
  effectiveCorporateRole,
  effectivePortalCorporateRole,
} from '../src/domains/corporate/tenants/corporate-permissions';
import { CorporateTenantService } from '../src/domains/corporate/tenants/corporate-tenant.service';
import { CorporateTenantUsersService } from '../src/domains/corporate/tenants/corporate-tenant-users.service';
import { CorporateOrgStructureService } from '../src/domains/corporate/tenants/corporate-org-structure.service';
import { FakeDb, fakeAudit } from './helpers/ws-f-fake-db';

const T1 = { id: 'tenant-1', code: 'ACME', name: 'Acme', status: 'ACTIVE' };
const OFFICE_A = 'office-a';
const OFFICE_B = 'office-b';

function guardDb() {
  return {
    corporateTenant: { findUnique: jest.fn(async ({ where }: any) => (where.id === T1.id ? T1 : null)) },
    corporateRoster: {
      findUnique: jest.fn(async ({ where }: any) =>
        ({ 'roster-a': { id: 'roster-a', tenantId: T1.id, officeId: OFFICE_A, tenant: T1 }, 'roster-b': { id: 'roster-b', tenantId: T1.id, officeId: OFFICE_B, tenant: T1 } } as any)[where.id] ?? null,
      ),
    },
  };
}

const ctx = (controller: any, method: string, req: any): ExecutionContext =>
  ({
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => controller.prototype[method],
    getClass: () => controller,
  }) as unknown as ExecutionContext;

const req = (
  user: any,
  init: { params?: any; query?: any; body?: any; corporateOfficeScope?: string[] | null } = {},
) =>
  ({ user, params: {}, query: {}, body: {}, headers: {}, ...init }) as any;

const corpUser = (corporateRole: CorporateRole | null, extra: any = {}) => ({
  id: `u-${corporateRole ?? 'legacy'}`,
  role: corporateRole === CorporateRole.CORP_SUPER_ADMIN ? UserRole.CORPORATE_ADMIN : UserRole.CORPORATE_MANAGER,
  corporateTenantId: T1.id,
  ...(corporateRole ? { corporateRole } : {}),
  ...extra,
});

describe('WS-F corporate roles, permission matrix and office scope', () => {
  let guard: CorporateAccessGuard;
  beforeEach(() => {
    guard = new CorporateAccessGuard(new Reflector(), guardDb() as any);
  });

  const can = async (user: any, controller: any, method: string, init: any = { params: { id: T1.id } }) => {
    try {
      await guard.canActivate(ctx(controller, method, req(user, init)));
      return true;
    } catch (e) {
      if (e instanceof ForbiddenException) return false;
      throw e;
    }
  };

  // Each role: one allowed and one denied endpoint, through the real guard + real controller metadata.
  const MATRIX: Array<[CorporateRole, string, string]> = [
    [CorporateRole.CORP_SUPER_ADMIN, 'inviteUser', '(none)'],
    [CorporateRole.TRANSPORT, 'createOffice', 'inviteUser'],
  ];

  it.each(MATRIX)('%s: allowed %s, denied %s (tenant controller)', async (role, allowed, denied) => {
    expect(await can(corpUser(role), CorporateTenantController, allowed)).toBe(true);
    if (denied !== '(none)') expect(await can(corpUser(role), CorporateTenantController, denied)).toBe(false);
  });

  it('migrated operational permissions are not granted to corporate roles', () => {
    expect(CORPORATE_PERMISSIONS.filter((permission) =>
      /^(rosters|shifts|routes|dispatch|trips|safety):/.test(permission),
    )).toEqual([]);

    const rolesGuard = new RolesGuard(new Reflector());
    const endpoints: Array<[any, string]> = [
      [CorporateRosterController, 'listRosters'],
      [CorporateRosterController, 'uploadRoster'],
      [CorporateRosterController, 'approveRoster'],
      [CorporateRoutingController, 'listRoutes'],
      [CorporateRoutingController, 'optimizeRoutes'],
      [CorporateSafetyController, 'getTrackingLossRoutes'],
      [CorporateDispatchController, 'getDispatchStatus'],
      [CorporateAnalyticsController, 'exceptions'],
    ];

    for (const [controller, method] of endpoints) {
      expect(rolesGuard.canActivate(ctx(controller, method, req({ id: 'ops', role: UserRole.OPS })))).toBe(true);
      for (const role of [UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER]) {
        expect(() =>
          rolesGuard.canActivate(ctx(controller, method, req({ id: 'corporate', role }))),
        ).toThrow(ForbiddenException);
      }
    }
  });

  it('allows authorized tenant booking reads while preserving platform access and tenant isolation', async () => {
    const handler = CorporateTripExecutionController.prototype.listRequests;
    const roles = Reflect.getMetadata(ROLES_KEY, handler);
    expect(roles).toEqual([
      UserRole.ADMIN,
      UserRole.OPS,
      UserRole.CORPORATE_ADMIN,
      UserRole.CORPORATE_MANAGER,
    ]);
    expect(Reflect.getMetadata(CORPORATE_PERMISSION_KEY, handler)).toBe('bookings:read');

    const rolesGuard = new RolesGuard(new Reflector());
    for (const role of [UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER]) {
      expect(rolesGuard.canActivate(ctx(CorporateTripExecutionController, 'listRequests', req({ id: 'user', role })))).toBe(true);
    }
    for (const role of [UserRole.ADMIN, UserRole.OPS]) {
      expect(await can({ id: 'user', role }, CorporateTripExecutionController, 'listRequests', {
        query: { tenantId: T1.id },
      })).toBe(true);
    }

    for (const role of [CorporateRole.CORP_SUPER_ADMIN, CorporateRole.TRANSPORT, CorporateRole.READ_ONLY]) {
      expect(await can(corpUser(role), CorporateTripExecutionController, 'listRequests', {
        query: { tenantId: T1.id },
      })).toBe(true);
    }
    const crossTenantRequest = req(corpUser(CorporateRole.CORP_SUPER_ADMIN), {
      query: { tenantId: 'tenant-2' },
    });
    await expect(
      guard.canActivate(ctx(CorporateTripExecutionController, 'listRequests', crossTenantRequest)),
    ).rejects.toThrow(ForbiddenException);

    const scopedRequest = req(corpUser(CorporateRole.CORP_SUPER_ADMIN), { query: {} });
    await guard.canActivate(ctx(CorporateTripExecutionController, 'listRequests', scopedRequest));
    expect(scopedRequest.query.tenantId).toBe(T1.id);
  });

  it('allows the MANAGER role to read cancellations through the corporate portal', async () => {
    const manager = { ...corpUser(CorporateRole.TRANSPORT), role: 'MANAGER' };
    expect(await can(manager, CorporateTripExecutionController, 'listRequests', {
      method: 'GET',
      path: '/api/v1/corporate/trips/requests',
      query: { tenantId: T1.id, status: 'CANCELLED' },
    })).toBe(true);
    expect(
      new RolesGuard(new Reflector()).canActivate(
        ctx(CorporateTripExecutionController, 'listRequests', req(manager)),
      ),
    ).toBe(true);
  });

  it('filters cancellation searches and no-show route results to manager employees and assigned offices', async () => {
    const manager = { ...corpUser(CorporateRole.TRANSPORT, {
      id: 'manager-1',
      corporateOfficeIds: [OFFICE_A],
    }), role: 'MANAGER' };
    expect(await can(manager, CorporateRoutingController, 'listPortalRoutes', {
      method: 'GET',
      path: '/api/v1/corporate/routes/portal',
      query: { tenantId: T1.id },
    })).toBe(true);

    const requestsDb = {
      corporateTransportRequest: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const tripController = new CorporateTripExecutionController(
      {} as any,
      {} as any,
      requestsDb as any,
    );
    await tripController.listRequests(
      T1.id,
      'CANCELLED',
      undefined,
      undefined,
      'employee',
      undefined,
      undefined,
      req(manager, { corporateOfficeScope: null }),
    );
    expect(requestsDb.corporateTransportRequest.count).toHaveBeenCalledWith({
      where: {
        tenantId: T1.id,
        employee: { managerUserId: 'manager-1', officeId: { in: [OFFICE_A] } },
        status: 'CANCELLED',
        OR: [
          { employee: { fullName: { contains: 'employee', mode: 'insensitive' } } },
          { employee: { employeeCode: { contains: 'employee', mode: 'insensitive' } } },
        ],
      },
    });

    const routesDb = { corporateRoute: { findMany: jest.fn().mockResolvedValue([]) } };
    const routingController = new CorporateRoutingController({} as any, routesDb as any);
    await routingController.listPortalRoutes(
      T1.id,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'true',
      undefined,
      undefined,
      undefined,
      req(manager, { corporateOfficeScope: null }),
    );
    expect(routesDb.corporateRoute.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: T1.id,
          officeId: { in: [OFFICE_A] },
          stops: {
            some: {
              employee: { managerUserId: 'manager-1', officeId: { in: [OFFICE_A] } },
            },
          },
        },
        include: expect.objectContaining({
          stops: expect.objectContaining({
            where: {
              employee: { managerUserId: 'manager-1', officeId: { in: [OFFICE_A] } },
            },
          }),
        }),
      }),
    );

  });

  it('READ_ONLY has no mutation permission and FINANCE has invoices but no employee PII edit', () => {
    const ro = CORPORATE_ROLE_PERMISSIONS[CorporateRole.READ_ONLY];
    expect([...ro].every((p) => p.endsWith(':read'))).toBe(true);
    expect(ro.size).toBe(CORPORATE_PERMISSIONS.filter((p) => p.endsWith(':read')).length);
    const transport = CORPORATE_ROLE_PERMISSIONS[CorporateRole.TRANSPORT];
    expect(transport.has('users:read')).toBe(false);
    expect(transport.has('invoices:read')).toBe(false);
    expect(transport.has('billing:write')).toBe(false);
    const fin = CORPORATE_ROLE_PERMISSIONS[CorporateRole.FINANCE];
    expect(fin.has('invoices:read')).toBe(true);
    expect(fin.has('employees:write')).toBe(false);
    expect(fin.has('employees:read')).toBe(false);
    expect(CORPORATE_ROLE_PERMISSIONS[CorporateRole.CORP_SUPER_ADMIN].size).toBe(CORPORATE_PERMISSIONS.length);
  });

  it('transport managers cannot access company-profile user APIs while corporate admins retain access', async () => {
    expect(await can(corpUser(CorporateRole.TRANSPORT), CorporateTenantController, 'listUsers')).toBe(false);
    expect(await can(corpUser(CorporateRole.TRANSPORT), CorporateTenantController, 'updateTenantProfile')).toBe(false);
    expect(await can(corpUser(CorporateRole.CORP_SUPER_ADMIN), CorporateTenantController, 'listUsers')).toBe(true);
    expect(await can(corpUser(CorporateRole.CORP_SUPER_ADMIN), CorporateTenantController, 'updateTenantProfile')).toBe(true);
  });

  it('enforces manager module restrictions at the API boundary while preserving Corporate Admin access', async () => {
    const manager = corpUser(CorporateRole.TRANSPORT);
    const corporateAdmin = corpUser(CorporateRole.CORP_SUPER_ADMIN);
    const request = (user: any, path: string, method: string, init: any = {}) =>
      req(user, { ...init, path, method });

    await expect(
      guard.canActivate(ctx(CorporateBillingController, 'listInvoices', request(
        manager,
        '/api/v1/corporate/billing/invoices',
        'GET',
        { query: {} },
      ))),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(ctx(CorporateTenantController, 'getTenantById', request(
        manager,
        `/api/v1/corporate/tenants/${T1.id}`,
        'GET',
        { params: { id: T1.id } },
      ))),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(ctx(CorporateSupportTicketController, 'listTickets', request(
        manager,
        '/api/v1/corporate/support/tickets',
        'GET',
        { query: {} },
      ))),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(ctx(CorporateRoutingController, 'toggleRouteEnabled', request(
        manager,
        '/api/v1/corporate/routes/route-1/toggle',
        'PATCH',
        { params: { id: 'route-1' } },
      ))),
    ).rejects.toThrow(ForbiddenException);
    const elevatedManager = { ...manager, corporateRole: CorporateRole.CORP_SUPER_ADMIN };
    await expect(
      guard.canActivate(ctx(CorporateTenantController, 'getPolicy', request(
        manager,
        `/api/v1/corporate/tenants/${T1.id}/policy`,
        'GET',
        { params: { id: T1.id } },
      ))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(ctx(CorporateTenantController, 'createPolicyVersion', request(
        elevatedManager,
        `/api/v1/corporate/tenants/${T1.id}/policy`,
        'POST',
        { params: { id: T1.id }, body: {} },
      ))),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(ctx(CorporateNoShowReactivationController, 'list', request(
        manager,
        '/api/v1/corporate/no-show-reactivation-requests',
        'GET',
        { query: {} },
      ))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(ctx(CorporateTenantController, 'approveNoShowReactivation', request(
        manager,
        `/api/v1/corporate/tenants/${T1.id}/no-show-reactivations/request-1/approve`,
        'PATCH',
        { params: { id: T1.id, requestId: 'request-1' } },
      ))),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(ctx(CorporateTripExecutionController, 'adminRescheduleOrCancel', request(
        manager,
        '/api/v1/corporate/trips/requests/request-1/admin-reschedule',
        'POST',
        { params: { id: 'request-1' } },
      ))),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      guard.canActivate(ctx(CorporateBillingController, 'listInvoices', request(
        corporateAdmin,
        '/api/v1/corporate/billing/invoices',
        'GET',
        { query: {} },
      ))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(ctx(CorporateTenantController, 'getTenantById', request(
        corporateAdmin,
        `/api/v1/corporate/tenants/${T1.id}`,
        'GET',
        { params: { id: T1.id } },
      ))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(ctx(CorporateTenantController, 'createPolicyVersion', request(
        corporateAdmin,
        `/api/v1/corporate/tenants/${T1.id}/policy`,
        'POST',
        { params: { id: T1.id }, body: {} },
      ))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(ctx(CorporateSupportTicketController, 'listTickets', request(
        corporateAdmin,
        '/api/v1/corporate/support/tickets',
        'GET',
        { query: {} },
      ))),
    ).resolves.toBe(true);
  });

  it('only authenticated Corporate Admin and Manager roles determine corporate access', async () => {
    expect(effectiveCorporateRole({ role: UserRole.CORPORATE_ADMIN })).toBe(CorporateRole.CORP_SUPER_ADMIN);
    expect(effectiveCorporateRole({ role: UserRole.CORPORATE_MANAGER })).toBe(CorporateRole.TRANSPORT);
    expect(effectiveCorporateRole({ role: 'MANAGER' })).toBe(CorporateRole.TRANSPORT);
    expect(effectiveCorporateRole({ role: UserRole.CORPORATE_MANAGER, corporateRole: CorporateRole.READ_ONLY })).toBe(CorporateRole.READ_ONLY);
    expect(effectiveCorporateRole({ role: UserRole.CORPORATE_ADMIN, corporateRole: CorporateRole.READ_ONLY })).toBe(CorporateRole.READ_ONLY);
    expect(effectiveCorporateRole({ role: UserRole.EMPLOYEE })).toBeNull();
    expect(effectivePortalCorporateRole({ role: UserRole.CORPORATE_MANAGER })).toBe(CorporateRole.TRANSPORT);
    expect(effectivePortalCorporateRole({ role: 'MANAGER' })).toBe(CorporateRole.TRANSPORT);
    expect(effectivePortalCorporateRole({ role: UserRole.CORPORATE_ADMIN })).toBe(CorporateRole.CORP_SUPER_ADMIN);

    const legacyManager = { id: 'm', role: UserRole.CORPORATE_MANAGER, corporateTenantId: T1.id };
    expect(() =>
      new RolesGuard(new Reflector()).canActivate(ctx(CorporateRosterController, 'publishRoster', req(legacyManager))),
    ).toThrow(ForbiddenException);
    expect(await can(legacyManager, CorporateTenantController, 'inviteUser')).toBe(false);
    const legacyAdmin = { id: 'a', role: UserRole.CORPORATE_ADMIN, corporateTenantId: T1.id };
    expect(await can(legacyAdmin, CorporateTenantController, 'inviteUser')).toBe(true);
  });

  it('uses the two authenticated portal roles for permissions despite stale sub-role claims', async () => {
    const manager = { ...corpUser(CorporateRole.READ_ONLY), role: 'MANAGER' };
    const admin = { ...corpUser(CorporateRole.READ_ONLY), role: UserRole.CORPORATE_ADMIN };
    expect(await can(manager, CorporateTripExecutionController, 'listRequests', {
      method: 'GET',
      path: '/api/v1/corporate/trips/requests',
      query: { tenantId: T1.id, status: 'CANCELLED' },
    })).toBe(true);
    expect(await can(admin, CorporateTripExecutionController, 'listRequests', {
      method: 'GET',
      path: '/api/v1/corporate/trips/requests',
      query: { tenantId: T1.id, status: 'CANCELLED' },
    })).toBe(true);
    expect(await can(admin, CorporateTenantController, 'updateTenantProfile')).toBe(true);
    expect(await can(manager, CorporateTenantController, 'updateTenantProfile')).toBe(false);
  });

  it('platform ADMIN bypasses the corporate permission matrix', async () => {
    expect(await can({ id: 'x', role: UserRole.ADMIN }, CorporateTenantController, 'createPolicyVersion')).toBe(true);
  });

  it('office scope: out-of-scope officeId in query/params and out-of-scope roster resources are 403', async () => {
    const scoped = corpUser(CorporateRole.CORP_SUPER_ADMIN, { corporateOfficeIds: [OFFICE_A] });
    expect(await can(scoped, CorporateTenantController, 'listEmployees', { params: { id: T1.id }, query: { officeId: OFFICE_A } })).toBe(true);
    expect(await can(scoped, CorporateTenantController, 'listEmployees', { params: { id: T1.id }, query: { officeId: OFFICE_B } })).toBe(false);
    expect(await can(scoped, CorporateTenantController, 'getOfficeById', { params: { id: T1.id, officeId: OFFICE_B } })).toBe(false);
    expect(await can(scoped, CorporateRosterController, 'getRosterById', { params: { id: 'roster-a' } })).toBe(true);
    expect(await can(scoped, CorporateRosterController, 'publishRoster', { params: { id: 'roster-b' } })).toBe(false);

    const r = req(scoped, { params: { id: T1.id } });
    await guard.canActivate(ctx(CorporateTenantController, 'listEmployees', r));
    expect(r.corporateOfficeScope).toEqual([OFFICE_A]);
    expect(r.corporateRole).toBe(CorporateRole.CORP_SUPER_ADMIN);
  });

  it('manager access ignores office IDs and remains scoped by employee assignment', async () => {
    const manager = corpUser(CorporateRole.TRANSPORT, { corporateOfficeIds: [OFFICE_A] });
    const r = req(manager, { params: { id: T1.id }, query: { officeId: OFFICE_B } });

    await guard.canActivate(ctx(CorporateTenantController, 'listEmployees', r));

    expect(r.corporateOfficeScope).toBeNull();
    expect(r.query.officeId).toBe(OFFICE_B);
  });

  it('office scope filters employee and roster lists and hides out-of-scope employees (404)', async () => {
    const db = new FakeDb();
    db.corporateTenant.rows.set(T1.id, { ...T1 });
    for (const [id, officeId] of [['e1', OFFICE_A], ['e2', OFFICE_A], ['e3', OFFICE_B]]) {
      db.corporateEmployee.rows.set(id, { id, tenantId: T1.id, officeId, fullName: id, isActive: true });
    }
    const svc = new CorporateTenantService(db as any, fakeAudit() as any, {} as any);
    const scoped = await svc.listEmployees(T1.id, { officeScope: [OFFICE_A] });
    expect(scoped.items.map((e: any) => e.id).sort()).toEqual(['e1', 'e2']);
    expect((await svc.listEmployees(T1.id, {})).items).toHaveLength(3);
    await expect(svc.getEmployeeById(T1.id, 'e3', [OFFICE_A])).rejects.toThrow(NotFoundException);
    await expect(svc.listEmployees(T1.id, { officeId: OFFICE_B, officeScope: [OFFICE_A] })).rejects.toThrow(ForbiddenException);

    db.corporateRoster.rows.set('r-a', { id: 'r-a', tenantId: T1.id, officeId: OFFICE_A, rosterDate: new Date(), shiftTime: '08:00' });
    db.corporateRoster.rows.set('r-b', { id: 'r-b', tenantId: T1.id, officeId: OFFICE_B, rosterDate: new Date(), shiftTime: '08:00' });
    const controller = new CorporateRosterController({} as any, {} as any, db as any, {} as any);
    const rosters = await controller.listRosters(T1.id, undefined, undefined, { corporateOfficeScope: [OFFICE_A] });
    expect(rosters.map((r: any) => r.id)).toEqual(['r-a']);
  });

  it('every non-ADMIN-only handler of the tenants and rosters controllers declares @CorporatePermission', () => {
    const missing: string[] = [];
    for (const c of [CorporateTenantController, CorporateRosterController]) {
      for (const name of Object.getOwnPropertyNames(c.prototype)) {
        const fn = (c.prototype as any)[name];
        if (name === 'constructor' || typeof fn !== 'function' || Reflect.getMetadata(METHOD_METADATA, fn) === undefined) continue;
        const roles: string[] = Reflect.getMetadata(ROLES_KEY, fn) ?? [];
        if (roles.every((r) => r === UserRole.ADMIN || r === UserRole.OPS)) continue;
        if (!Reflect.getMetadata(CORPORATE_PERMISSION_KEY, fn)) missing.push(`${c.name}.${name}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('WS-F corporate user invite + org structure', () => {
  let db: FakeDb;
  let users: CorporateTenantUsersService;
  const superAdmin = { id: 'u-sa', role: UserRole.CORPORATE_ADMIN, corporateRole: 'CORP_SUPER_ADMIN' };

  beforeEach(() => {
    db = new FakeDb();
    db.corporateTenant.rows.set(T1.id, { ...T1 });
    db.corporateOffice.rows.set(OFFICE_A, { id: OFFICE_A, tenantId: T1.id, code: 'A' });
    db.corporateOffice.rows.set(OFFICE_B, { id: OFFICE_B, tenantId: T1.id, code: 'B' });
    users = new CorporateTenantUsersService(db as any, fakeAudit() as any);
  });

  it('invites a FINANCE user scoped to one office; the user row maps to CORPORATE_MANAGER and is tenant-linked', async () => {
    const u = await users.inviteUser(T1.id, { fullName: 'Priya Finance', email: 'Priya@Acme.com', corporateRole: 'finance', officeIds: [OFFICE_A] }, superAdmin);
    expect(u).toMatchObject({ role: UserRole.CORPORATE_MANAGER, corporateRole: 'FINANCE', corporateTenantId: T1.id, corporateOfficeIds: [OFFICE_A], email: 'priya@acme.com' });
    expect((u as any).passwordHash).toBeUndefined();
    const sa = await users.inviteUser(T1.id, { fullName: 'Second Admin', phone: '98765 43210', corporateRole: 'CORP_SUPER_ADMIN' }, { id: 'p', role: UserRole.ADMIN });
    expect(sa.role).toBe(UserRole.CORPORATE_ADMIN);
    expect(sa.corporateOfficeIds).toEqual([]);
  });

  it('rejects an invalid role, foreign offices, a duplicate email, and a scoped admin granting "all offices"', async () => {
    await expect(users.inviteUser(T1.id, { fullName: 'X Y', email: 'x@a.com', corporateRole: 'GOD' }, superAdmin)).rejects.toThrow(BadRequestException);
    await expect(users.inviteUser(T1.id, { fullName: 'X Y', email: 'x@a.com', corporateRole: 'HR', officeIds: ['office-zzz'] }, superAdmin)).rejects.toThrow(BadRequestException);
    await users.inviteUser(T1.id, { fullName: 'X Y', email: 'x@a.com', corporateRole: 'HR' }, superAdmin);
    await expect(users.inviteUser(T1.id, { fullName: 'X Z', email: 'X@a.com', corporateRole: 'HR' }, superAdmin)).rejects.toThrow(ConflictException);
    const scopedAdmin = { ...superAdmin, corporateOfficeIds: [OFFICE_A] };
    await expect(users.inviteUser(T1.id, { fullName: 'All Offices', email: 'all@a.com', corporateRole: 'HR' }, scopedAdmin)).rejects.toThrow(ForbiddenException);
    await expect(users.inviteUser(T1.id, { fullName: 'Office B', email: 'b@a.com', corporateRole: 'HR', officeIds: [OFFICE_B] }, scopedAdmin)).rejects.toThrow(ForbiddenException);
    await expect(users.inviteUser(T1.id, { fullName: 'Office A', email: 'oa@a.com', corporateRole: 'HR', officeIds: [OFFICE_A] }, scopedAdmin)).resolves.toBeDefined();
  });

  it('departments: code unique per tenant, employees with matching text are linked through the FK', async () => {
    db.corporateEmployee.rows.set('e1', { id: 'e1', tenantId: T1.id, department: 'engineering', departmentId: null });
    db.corporateEmployee.rows.set('e2', { id: 'e2', tenantId: T1.id, department: 'Sales', departmentId: null });
    const org = new CorporateOrgStructureService(db as any, fakeAudit() as any);
    const dept = await org.create('department', T1.id, { code: 'eng', name: 'Engineering' });
    expect(dept.code).toBe('ENG');
    expect(dept.linkedEmployees).toBe(1);
    expect(db.corporateEmployee.rows.get('e1')!.departmentId).toBe(dept.id);
    expect(db.corporateEmployee.rows.get('e2')!.departmentId).toBeNull();
    await expect(org.create('department', T1.id, { code: 'ENG', name: 'Dup' })).rejects.toThrow(ConflictException);
    // Same code in a cost-center table and in another tenant is fine.
    await expect(org.create('costCenter', T1.id, { code: 'ENG', name: 'Eng CC' })).resolves.toBeDefined();
  });
});
