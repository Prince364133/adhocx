import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import * as h3 from 'h3-js';
import { UserRole } from '@adhocx/contracts';
import { DatabaseService } from '../../src/database/database.service';
import { CorporateRoutingController } from '../../src/domains/corporate/routing/corporate-routing.controller';
import { RouteSolverService } from '../../src/domains/corporate/routing/route-solver.service';
import { CorporateAutoPlannerService } from '../../src/domains/corporate/scheduling/corporate-auto-planner.service';
import { CorporateShiftDemandService } from '../../src/domains/corporate/scheduling/corporate-shift-demand.service';
import { CorporateShiftTemplateService } from '../../src/domains/corporate/scheduling/corporate-shift-template.service';
import { CorporateTenantPolicyService } from '../../src/domains/corporate/tenants/corporate-tenant-policy.service';
import { addDays } from '../../src/domains/corporate/scheduling/shift-calendar';
import { IST_OFFSET_MINUTES, toDateOnly } from '../../src/domains/corporate/replanning/cutoff-policy';

const DATABASE_URL = process.env.CORPORATE_AUTOPLAN_DATABASE_URL ?? '';
const isSafeTarget = (() => {
  if (!DATABASE_URL) return false;
  try {
    const url = new URL(DATABASE_URL);
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && /(sim|test)/i.test(url.pathname);
  } catch {
    return false;
  }
})();

if (DATABASE_URL && !isSafeTarget) {
  throw new Error('CORPORATE_AUTOPLAN_DATABASE_URL must target a local *_sim or *_test database');
}

const describePostgres = isSafeTarget ? describe : describe.skip;
if (!isSafeTarget) {
  console.warn('[corporate-auto-planner] skipped: set CORPORATE_AUTOPLAN_DATABASE_URL to a local *_sim/*_test database');
}

jest.setTimeout(120_000);

describePostgres('Corporate shift to routes on real PostgreSQL', () => {
  let prisma: PrismaClient;
  let db: DatabaseService;
  let tenantId: string | undefined;
  let officeId = '';
  let employeeIds: string[] = [];
  let shiftDate = '';
  const audit = { log: async () => undefined } as any;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    await prisma.$connect();
    db = prisma as unknown as DatabaseService;

    tenantId = randomUUID();
    officeId = randomUUID();
    const tenantCode = `AUTOPLAN-${tenantId.slice(0, 8)}`;
    await prisma.corporateTenant.create({
      data: {
        id: tenantId,
        code: tenantCode,
        name: 'Auto Planner Integration',
        legalEntityName: 'Auto Planner Integration Test',
      },
    });

    const officeLatitude = 17.4474;
    const officeLongitude = 78.3762;
    const officeH3 = h3.latLngToCell(officeLatitude, officeLongitude, 8);
    await prisma.corporateOffice.create({
      data: {
        id: officeId,
        tenantId,
        code: 'TEST',
        name: 'Integration Office',
        addressText: 'Integration office',
        latitude: officeLatitude,
        longitude: officeLongitude,
        h3Res8Index: officeH3,
      },
    });

    employeeIds = Array.from({ length: 10 }, () => randomUUID());
    await prisma.corporateEmployee.createMany({
      data: employeeIds.map((id, index) => ({
        id,
        tenantId: tenantId!,
        officeId,
        employeeCode: `AUTO-${index + 1}`,
        fullName: `Auto Planner Employee ${index + 1}`,
        email: `${id}@example.test`,
        phoneNumber: `+919${String(index).padStart(10, '0')}`,
        gender: index % 2 === 0 ? 'FEMALE' : 'MALE',
      })),
    });

    await prisma.corporateEmployeeLocation.createMany({
      data: employeeIds.map((employeeId, index) => {
        const latitude = officeLatitude + 0.002 + (index % 5) * 0.0004;
        const longitude = officeLongitude + 0.002 + Math.floor(index / 5) * 0.0004;
        return {
          id: randomUUID(),
          employeeId,
          addressText: `Integration home ${index + 1}`,
          latitude,
          longitude,
          h3Res8Index: h3.latLngToCell(latitude, longitude, 8),
          isDefault: true,
        };
      }),
    });

    const policyService = new CorporateTenantPolicyService(db, audit);
    const policy = await policyService.createPolicyVersion(tenantId, {
      defaultVehicleCategory: 'SEDAN',
      defaultCapacity: 3,
      effectiveFrom: new Date(),
    });
    expect(policy.defaultCapacity).toBe(3);

    const now = new Date();
    const istToday = toDateOnly(new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000));
    shiftDate = addDays(istToday, 2);

    const routeSolver = new RouteSolverService(db, audit);
    const planner = new CorporateAutoPlannerService(db, routeSolver, policyService, audit, undefined, {
      enabled: true,
      horizonDays: 3,
    });
    const demand = new CorporateShiftDemandService(db);
    const shifts = new CorporateShiftTemplateService(db, audit, planner, demand);
    await shifts.createShiftTemplate(tenantId, {
      name: 'Integration recurring shift',
      loginTime: '08:00',
      logoutTime: '17:00',
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      employeeIds,
    });
  });

  afterAll(async () => {
    if (prisma && tenantId) {
      await prisma.corporateRouteStop.deleteMany({ where: { route: { tenantId } } });
      await prisma.corporateRoute.deleteMany({ where: { tenantId } });
      await prisma.corporateTransportRequest.deleteMany({ where: { tenantId } });
      await prisma.corporateShiftTemplate.deleteMany({ where: { tenantId } });
      await prisma.corporateEmployee.deleteMany({ where: { tenantId } });
      await prisma.corporateOffice.deleteMany({ where: { tenantId } });
      await prisma.corporateTenantPolicy.deleteMany({ where: { tenantId } });
      await prisma.corporateTenant.deleteMany({ where: { id: tenantId } });
    }
    if (prisma) await prisma.$disconnect();
  });

  it('materializes demand, plans with the existing optimizer, persists routes and serves them to Ops idempotently', async () => {
    const date = new Date(`${shiftDate}T00:00:00.000Z`);
    const requests = await prisma.corporateTransportRequest.findMany({
      where: { tenantId, scheduledDate: date },
    });
    expect(requests).toHaveLength(20);
    expect(requests.filter((request) => request.direction === 'LOGIN')).toHaveLength(10);
    expect(requests.filter((request) => request.direction === 'LOGOUT')).toHaveLength(10);
    expect(requests.every((request) => request.status === 'PLANNED')).toBe(true);

    const routes = await prisma.corporateRoute.findMany({
      where: { tenantId, shiftDate: date },
      include: { stops: true },
    });
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.every((route) =>
      route.officeId === officeId
      && route.maxCapacity === 3
      && route.status === 'PLANNED'
      && route.driverId === null
      && route.vehicleId === null,
    )).toBe(true);
    expect(routes.reduce((count, route) => count + route.stops.filter((stop) => stop.employeeId !== null).length, 0))
      .toBe(20);
    expect(new Set(routes.flatMap((route) => route.stops
      .map((stop) => stop.transportRequestId)
      .filter((id): id is string => id !== null))).size).toBe(20);

    const controller = new CorporateRoutingController({} as RouteSolverService, db);
    const opsRoutes: any[] = await controller.listRoutes(
      tenantId,
      undefined,
      shiftDate,
      undefined,
      undefined,
      undefined,
      '1000',
      '0',
      'true',
      undefined,
      undefined,
      undefined,
      { user: { role: UserRole.OPS } },
    );
    expect(opsRoutes.map((route) => route.id).sort()).toEqual(routes.map((route) => route.id).sort());

    const planner = new CorporateAutoPlannerService(
      db,
      new RouteSolverService(db, audit),
      new CorporateTenantPolicyService(db, audit),
      audit,
      undefined,
      { enabled: true, horizonDays: 3 },
    );
    await planner.tick();

    expect(await prisma.corporateRoute.count({ where: { tenantId, shiftDate: date } })).toBe(routes.length);
    expect(await prisma.corporateTransportRequest.count({
      where: { tenantId, scheduledDate: date, status: 'PLANNED' },
    })).toBe(20);
    expect(opsRoutes.reduce((count, route) => count + route.stops.filter((stop: any) => stop.employee).length, 0))
      .toBe(20);
  });
});
