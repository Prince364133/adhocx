import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import {
  CORPORATE_DRIVER_SELF_KEY,
  CORPORATE_RESOURCE_KEY,
  CORPORATE_TENANT_SCOPED_KEY,
  CorporateResourceMetadata,
} from '../decorators/corporate-resource.decorator';
import {
  CORPORATE_PERMISSION_KEY,
  CorporatePermission,
  CorporateRole,
  corporateOfficeScope,
  corporateRoleHas,
  effectivePortalCorporateRole,
} from '../../domains/corporate/tenants/corporate-permissions';
import { normalizeCorporateManagerRole } from '../utils/corporate-manager';

const TENANT_SELECT = { id: true, code: true, name: true, status: true } as const;
const OWNED_SELECT = { id: true, tenantId: true, tenant: { select: TENANT_SELECT } } as const;
/** Office-owned resources also return their office for the WS-F office-scope check. */
const OFFICE_OWNED_SELECT = { ...OWNED_SELECT, officeId: true } as const;

export interface CorporateTenantSummary {
  id: string;
  code: string;
  name: string;
  status: string;
}

/** Minimal projection of a corporate resource needed for an access decision. */
interface ResolvedResource {
  id: string;
  tenantId: string | null;
  tenant: CorporateTenantSummary | null;
  /** route / stop / sos: the assigned Driver row id and that driver's User id. */
  routeDriverId?: string | null;
  routeDriverUserId?: string | null;
  /** request / stop: the employee who owns it. */
  employeeId?: string | null;
  /** request / ticket / stop / employee: the owning employee's manager (CORPORATE_MANAGER scope). */
  employeeManagerUserId?: string | null;
  /** stop: the owning employee's office, checked in addition to the route office. */
  employeeOfficeId?: string | null;
  /** ticket: author of a company-wide (employee-less) ticket. */
  ticketRaisedByUserId?: string | null;
  /** route: caller is a CORPORATE_MANAGER with at least one stop on this route. */
  managerHasEmployeeStop?: boolean;
  /** route (EMPLOYEE callers only): caller has a stop on this route. */
  employeeOnRoute?: boolean;
  /** driver: the User id that owns this Driver row. */
  driverUserId?: string | null;
  /** roster / employee / office: the office the resource belongs to (office scope). */
  officeId?: string | null;
}

const CORPORATE_TENANT_ROLES = new Set<string>([UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER]);

const isPresent = (v: unknown): boolean => v !== undefined && v !== null && v !== '';

/**
 * Tenant id that a tenant-scoped handler must use. For corporate admins/managers
 * this is always the tenant from their token (the guard stored it on the request);
 * any client-supplied candidate that disagrees is rejected. Needed for multipart
 * handlers, whose body is only parsed (by the FileInterceptor) after guards ran.
 */
export function resolveScopedTenantId(request: any, ...candidates: Array<string | undefined | null>): string | undefined {
  const scope: string | undefined = request?.corporateTenantScope;
  if (scope) {
    for (const candidate of candidates) {
      if (isPresent(candidate) && String(candidate) !== scope) {
        throw new ForbiddenException('Cross-tenant access denied');
      }
    }
    return scope;
  }
  return candidates.find(isPresent) ?? undefined;
}

/**
 * Declarative corporate access control. Runs after JwtAuthGuard + RolesGuard and
 * reads @CorporateResource / @CorporateTenantScoped metadata from the handler.
 *
 * - ADMIN: unrestricted (resource is still loaded so missing ids give 404).
 * - CORPORATE_ADMIN / CORPORATE_MANAGER: resource tenant must equal the
 *   `corporateTenantId` claim; tenant-scoped handlers get tenantId forced to it.
 *   A client-supplied tenant id never overrides the claim.
 * - DRIVER: only routes/stops assigned to the Driver row owned by the caller;
 *   offer endpoints require body.driverId to be the caller's own Driver row.
 * - EMPLOYEE: only their own transport request / stop / support ticket, or a route they ride on;
 *   tenant-scoped self-service handlers are bound to the employee's own tenant.
 *
 * Corporate portal access uses only the authenticated CORPORATE_ADMIN / CORPORATE_MANAGER role
 * (`MANAGER` is normalized to CORPORATE_MANAGER); stale corporate sub-role claims do not override it.
 * The matching portal permission role must hold the handler's @CorporatePermission.
 * Office-scoped users (non-empty `corporateOfficeIds`)
 * are limited to those offices: an officeId in params/query/body and the office of a resolved
 * roster / employee / office resource must be in scope. The role and scope are bound to
 * `request.corporateRole` / `request.corporateOfficeScope` (null = all offices) for list filtering.
 *
 * At most one database read per request (two for driver offer endpoints).
 * The resolved tenant is bound to `request.corporateTenant` for @CurrentTenant.
 */
@Injectable()
export class CorporateAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user || !user.id || !user.role) {
      throw new UnauthorizedException('Authentication required');
    }
    const rawRole = String(user.role).trim().toUpperCase();
    const role = normalizeCorporateManagerRole(rawRole) ?? rawRole;
    const scopedUser = role === rawRole ? user : { ...user, role };

    const handler = context.getHandler();
    const resource = this.reflector.get<CorporateResourceMetadata | undefined>(CORPORATE_RESOURCE_KEY, handler);
    const tenantScoped = this.reflector.get<boolean | undefined>(CORPORATE_TENANT_SCOPED_KEY, handler);
    const driverSelf = this.reflector.get<boolean | undefined>(CORPORATE_DRIVER_SELF_KEY, handler);

    if (driverSelf && role !== UserRole.ADMIN && role !== UserRole.OPS) {
      if (role !== UserRole.DRIVER) {
        throw new ForbiddenException('Driver-only endpoint');
      }
      const own: any = await this.db.driver.findUnique({ where: { userId: user.id }, select: { id: true } });
      if (!own) {
        throw new ForbiddenException('No driver profile linked to this account');
      }
      request.corporateDriverId = own.id;
    }

    if (CORPORATE_TENANT_ROLES.has(role)) {
      this.applyCorporateRole(request, handler, scopedUser);
    }

    if (tenantScoped) {
      await this.applyTenantScope(request, role, scopedUser);
    }

    if (resource) {
      const id = this.readResourceId(request, resource);
      if (!id) {
        throw new BadRequestException(`${resource.param} is required`);
      }
      const resolved = await this.resolve(resource, id, request, role, scopedUser);
      if (!resolved) {
        throw new NotFoundException(`Corporate ${resource.kind} ${id} not found`);
      }
      await this.authorize(resource, resolved, request, role, scopedUser);
      if (resolved.tenant) {
        request.corporateTenant = resolved.tenant;
      }
    }

    return true;
  }

  // ---------------------------------------------------------------------------
  // WS-F: corporate role permission + office scope (no database read)
  // ---------------------------------------------------------------------------

  private applyCorporateRole(request: any, handler: any, user: any): void {
    const corporateRole = effectivePortalCorporateRole(user);
    const officeScope = corporateOfficeScope(user);
    const method = String(request?.method ?? 'GET').toUpperCase();
    request.corporateRole = corporateRole;
    request.corporateOfficeScope = officeScope;

    if (String(user?.role ?? '').trim().toUpperCase() === UserRole.CORPORATE_MANAGER) {
      this.assertManagerModuleAccess(request);
    }

    const permission = this.reflector.get<CorporatePermission | undefined>(CORPORATE_PERMISSION_KEY, handler);
    if (permission && (!corporateRole || !corporateRoleHas(corporateRole, permission))) {
      throw new ForbiddenException(`Corporate role ${corporateRole ?? 'NONE'} lacks permission ${permission}`);
    }

    // READ_ONLY corporate accounts can read everything in scope and mutate nothing.
    if (corporateRole === CorporateRole.READ_ONLY && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      throw new ForbiddenException('Read-only corporate accounts cannot perform write operations');
    }

    if (officeScope) {
      const body = request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body) ? request.body : undefined;
      for (const candidate of [request.params?.officeId, request.query?.officeId, body?.officeId]) {
        if (isPresent(candidate) && !officeScope.includes(String(candidate))) {
          throw new ForbiddenException('Office is outside your corporate office scope');
        }
      }
    }
  }

  private assertManagerModuleAccess(request: any): void {
    const method = String(request?.method ?? 'GET').toUpperCase();
    const path = String(request?.path ?? request?.url ?? request?.originalUrl ?? '')
      .split('?')[0]
      .toLowerCase();
    const isRead = ['GET', 'HEAD', 'OPTIONS'].includes(method);

    if (
      /\/corporate\/(?:billing|invoices)(?:\/|$)/.test(path) ||
      /\/corporate\/custom-bookings\/bookings\/billing-summary(?:\/|$)/.test(path)
    ) {
      throw new ForbiddenException('Billing and invoices are not available to corporate managers');
    }

    if (/\/corporate\/(?:support|safety\/support-tickets|rider\/tickets)(?:\/|$)/.test(path)) {
      throw new ForbiddenException('Support is not available to corporate managers');
    }

    if (/\/corporate\/tenants\/[^/]+(?:\/(?:profile|logo|users|integrations)(?:\/|$)|$)/.test(path)) {
      throw new ForbiddenException('Company profile administration is not available to corporate managers');
    }

    if (/\/(?:cancellations|no-shows?)(?:[-/]|$)/.test(path) && !isRead) {
      throw new ForbiddenException('Cancellations and no-show records are read-only for corporate managers');
    }

    if (
      /\/corporate\/(?:routing|routes|dispatch|operations\/routes|trips\/routes)(?:\/|$)/.test(path) &&
      !isRead
    ) {
      throw new ForbiddenException('Route information is read-only for corporate managers');
    }
    if (/\/corporate\/tenants\/[^/]+\/policy(?:\/|$)/.test(path) && !isRead) {
      throw new ForbiddenException('Route planning settings are read-only for corporate managers');
    }
    if (/\/corporate\/trips\/requests\/[^/]+\/(?:reschedule|admin-reschedule)$/.test(path) && !isRead) {
      throw new ForbiddenException('Managers cannot cancel or reschedule employee trip requests');
    }
  }

  // ---------------------------------------------------------------------------
  // Tenant-scoped list / create endpoints
  // ---------------------------------------------------------------------------

  private async applyTenantScope(request: any, role: string, user: any): Promise<void> {
    if (role === UserRole.ADMIN || role === UserRole.OPS) {
      return;
    }
    // Employee self-service handlers (/corporate/trips/me/*): bound to the employee's own tenant.
    if (role === UserRole.EMPLOYEE && !user.corporateEmployeeId) {
      throw new ForbiddenException('No corporate employee profile linked to this account');
    }
    if (!CORPORATE_TENANT_ROLES.has(role) && role !== UserRole.EMPLOYEE) {
      throw new ForbiddenException('Access denied: tenant-scoped corporate endpoint');
    }
    const claimTenantId = this.requireTenantClaim(user);

    const candidates = [
      request.headers?.['x-corporate-tenant-id'],
      request.query?.tenantId,
      request.body && typeof request.body === 'object' ? request.body.tenantId : undefined,
    ];
    for (const candidate of candidates) {
      if (isPresent(candidate) && String(candidate) !== claimTenantId) {
        throw new ForbiddenException('Cross-tenant access denied');
      }
    }

    const tenant = await this.db.corporateTenant.findUnique({
      where: { id: claimTenantId },
      select: TENANT_SELECT,
    });
    if (!tenant) {
      throw new ForbiddenException('Corporate tenant of this account no longer exists');
    }
    this.assertTenantActive(tenant);

    // Force the tenant id the handler will read to the caller's own tenant.
    if (request.query && typeof request.query === 'object') {
      request.query.tenantId = claimTenantId;
    } else {
      request.query = { tenantId: claimTenantId };
    }
    if (request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body)) {
      request.body.tenantId = claimTenantId;
    }
    request.corporateTenantScope = claimTenantId;
    request.corporateTenant = tenant;
  }

  // ---------------------------------------------------------------------------
  // Resource resolution (one minimal select per request)
  // ---------------------------------------------------------------------------

  private readResourceId(request: any, meta: CorporateResourceMetadata): string | undefined {
    const source = meta.from === 'body' ? request.body : meta.from === 'query' ? request.query : request.params;
    const value = source?.[meta.param];
    return isPresent(value) ? String(value) : undefined;
  }

  private async resolve(
    meta: CorporateResourceMetadata,
    id: string,
    request: any,
    role: string,
    user: any,
  ): Promise<ResolvedResource | null> {
    const routeAccessSelect = {
      tenantId: true,
      officeId: true,
      driverId: true,
      tenant: { select: TENANT_SELECT },
      driver: { select: { userId: true } },
    } as const;

    switch (meta.kind) {
      case 'route': {
        const employeeId: string | undefined = role === UserRole.EMPLOYEE ? user.corporateEmployeeId : undefined;
        const managerUserId: string | undefined =
          role === UserRole.CORPORATE_MANAGER ? String(user.id || user.sub || '') || undefined : undefined;
        const officeScope: string[] | null = request.corporateOfficeScope ?? null;
        const route: any = await this.db.corporateRoute.findUnique({
          where: { id },
          select: {
            id: true,
            ...routeAccessSelect,
            ...(employeeId || managerUserId
              ? {
                  stops: {
                    where: employeeId
                      ? { employeeId }
                      : {
                          employee: {
                            managerUserId,
                            ...(officeScope ? { officeId: { in: officeScope } } : {}),
                          },
                        },
                    select: { id: true },
                    take: 1,
                  },
                }
              : {}),
          },
        });
        if (!route) return null;
        const hasCallerStop = Array.isArray(route.stops) && route.stops.length > 0;
        return {
          id: route.id,
          tenantId: route.tenantId,
          officeId: route.officeId ?? null,
          tenant: route.tenant ?? null,
          routeDriverId: route.driverId,
          routeDriverUserId: route.driver?.userId ?? null,
          employeeOnRoute: employeeId ? hasCallerStop : undefined,
          managerHasEmployeeStop: managerUserId ? hasCallerStop : undefined,
        };
      }
      case 'stop': {
        const stop: any = await this.db.corporateRouteStop.findUnique({
          where: { id },
          select: {
            id: true,
            routeId: true,
            employeeId: true,
            employee: { select: { managerUserId: true, officeId: true } },
            route: { select: routeAccessSelect },
          },
        });
        if (!stop) return null;
        // Nested /routes/:id/stops/:stopId — the stop must belong to that route.
        const parentRouteId = meta.param !== 'id' ? request.params?.id : undefined;
        if (parentRouteId && stop.routeId !== parentRouteId) return null;
        return {
          id: stop.id,
          tenantId: stop.route?.tenantId ?? null,
          officeId: stop.route?.officeId ?? null,
          tenant: stop.route?.tenant ?? null,
          routeDriverId: stop.route?.driverId ?? null,
          routeDriverUserId: stop.route?.driver?.userId ?? null,
          employeeId: stop.employeeId,
          employeeManagerUserId: stop.employee?.managerUserId ?? null,
          employeeOfficeId: stop.employee?.officeId ?? null,
        };
      }
      case 'sos': {
        const alert: any = await this.db.corporateSosAlert.findUnique({
          where: { id },
          select: { id: true, route: { select: routeAccessSelect } },
        });
        if (!alert) return null;
        return {
          id: alert.id,
          tenantId: alert.route?.tenantId ?? null,
          officeId: alert.route?.officeId ?? null,
          tenant: alert.route?.tenant ?? null,
          routeDriverId: alert.route?.driverId ?? null,
          routeDriverUserId: alert.route?.driver?.userId ?? null,
        };
      }
      case 'ticket': {
        const ticket: any = await this.db.corporateSupportTicket.findUnique({
          where: { id },
          select: {
            id: true,
            tenantId: true,
            employeeId: true,
            raisedByUserId: true,
            tenant: { select: TENANT_SELECT },
            employee: { select: { officeId: true, managerUserId: true } },
          },
        });
        return ticket
          ? {
              id: ticket.id,
              tenantId: ticket.tenantId,
              officeId: ticket.employee?.officeId ?? null,
              tenant: ticket.tenant ?? null,
              employeeId: ticket.employeeId,
              employeeManagerUserId: ticket.employee?.managerUserId ?? null,
              ticketRaisedByUserId: ticket.raisedByUserId ?? null,
            }
          : null;
      }
      case 'request': {
        const req: any = await this.db.corporateTransportRequest.findUnique({
          where: { id },
          select: {
            id: true,
            tenantId: true,
            employeeId: true,
            tenant: { select: TENANT_SELECT },
            employee: { select: { officeId: true, managerUserId: true } },
          },
        });
        return req
          ? {
              id: req.id,
              tenantId: req.tenantId,
              officeId: req.employee?.officeId ?? null,
              tenant: req.tenant ?? null,
              employeeId: req.employeeId,
              employeeManagerUserId: req.employee?.managerUserId ?? null,
            }
          : null;
      }
      case 'roster':
        return this.tenantOwned(await this.db.corporateRoster.findUnique({ where: { id }, select: OFFICE_OWNED_SELECT }));
      case 'invoice':
        return this.tenantOwned(await this.db.corporateInvoice.findUnique({ where: { id }, select: OWNED_SELECT }));
      case 'office': {
        const office: any = await this.db.corporateOffice.findUnique({ where: { id }, select: OWNED_SELECT });
        return office ? { ...this.tenantOwned(office)!, officeId: office.id } : null;
      }
      case 'employee': {
        const emp: any = await this.db.corporateEmployee.findUnique({
          where: { id },
          select: { ...OFFICE_OWNED_SELECT, managerUserId: true },
        });
        return emp
          ? {
              ...this.tenantOwned(emp)!,
              employeeId: emp.id,
              employeeManagerUserId: emp.managerUserId ?? null,
            }
          : null;
      }
      case 'tenant': {
        const tenant: any = await this.db.corporateTenant.findUnique({ where: { id }, select: TENANT_SELECT });
        return tenant ? { id: tenant.id, tenantId: tenant.id, tenant } : null;
      }
      case 'driver': {
        const driver: any = await this.db.driver.findUnique({ where: { id }, select: { id: true, userId: true } });
        return driver ? { id: driver.id, tenantId: null, tenant: null, driverUserId: driver.userId } : null;
      }
      default:
        throw new ForbiddenException(`Unsupported corporate resource ${(meta as any).kind}`);
    }
  }

  private tenantOwned(row: any): ResolvedResource | null {
    return row ? { id: row.id, tenantId: row.tenantId, tenant: row.tenant ?? null, officeId: row.officeId ?? null } : null;
  }

  // ---------------------------------------------------------------------------
  // Authorization rules
  // ---------------------------------------------------------------------------

  private async authorize(
    meta: CorporateResourceMetadata,
    res: ResolvedResource,
    request: any,
    role: string,
    user: any,
  ): Promise<void> {
    if (role === UserRole.ADMIN || role === UserRole.OPS) {
      return;
    }

    if (CORPORATE_TENANT_ROLES.has(role)) {
      const claimTenantId = this.requireTenantClaim(user);
      if (!res.tenantId || res.tenantId !== claimTenantId) {
        throw new ForbiddenException('Cross-tenant access denied');
      }
      if (res.tenant) this.assertTenantActive(res.tenant);
      const officeScope: string[] | null = request.corporateOfficeScope ?? null;
      if (
        officeScope &&
        ['office', 'roster', 'employee', 'request', 'stop', 'route', 'sos'].includes(meta.kind) &&
        !res.officeId
      ) {
        throw new ForbiddenException('Resource is not assigned to an office in your corporate office scope');
      }
      if (officeScope && res.officeId && !officeScope.includes(res.officeId)) {
        throw new ForbiddenException('Resource belongs to an office outside your corporate office scope');
      }
      if (officeScope && res.employeeOfficeId && !officeScope.includes(res.employeeOfficeId)) {
        throw new ForbiddenException('Employee belongs to an office outside your corporate office scope');
      }
      if (role === UserRole.CORPORATE_MANAGER) {
        this.assertManagerEmployeeScope(meta.kind, res, user);
      }
      return;
    }

    if (role === UserRole.DRIVER) {
      return this.authorizeDriver(meta, res, request, user);
    }

    if (role === UserRole.EMPLOYEE) {
      return this.authorizeEmployee(meta, res, request, user);
    }

    throw new ForbiddenException('Access denied');
  }

  /**
   * CORPORATE_MANAGER callers only ever reach resources that involve their own
   * employees (`CorporateEmployee.managerUserId === caller`). Routes qualify when
   * at least one stop belongs to their team; company-wide tickets only when the
   * manager authored them. Tenant/office-level resources are unaffected.
   */
  private assertManagerEmployeeScope(kind: string, res: ResolvedResource, user: any): void {
    const managerId = String(user?.id || user?.sub || '');
    if (!managerId) {
      throw new ForbiddenException('Manager identity is required');
    }
    switch (kind) {
      case 'employee':
      case 'request':
      case 'stop':
        if (res.employeeManagerUserId !== managerId) {
          throw new ForbiddenException('Resource belongs to an employee outside your team');
        }
        return;
      case 'ticket':
        if (res.employeeId) {
          if (res.employeeManagerUserId !== managerId) {
            throw new ForbiddenException('Resource belongs to an employee outside your team');
          }
          return;
        }
        if (res.ticketRaisedByUserId !== managerId) {
          throw new ForbiddenException('Access denied to this ticket');
        }
        return;
      case 'route':
      case 'sos':
        if (!res.managerHasEmployeeStop) {
          throw new ForbiddenException('Route has no stops for your team');
        }
        return;
      default:
        return;
    }
  }

  private async authorizeDriver(
    meta: CorporateResourceMetadata,
    res: ResolvedResource,
    request: any,
    user: any,
  ): Promise<void> {
    if (meta.kind === 'driver') {
      if (res.driverUserId !== user.id) {
        throw new ForbiddenException('Drivers may only access their own records');
      }
      return;
    }

    if (meta.kind !== 'route' && meta.kind !== 'stop') {
      throw new ForbiddenException('Access denied');
    }

    const body = request.body && typeof request.body === 'object' ? request.body : undefined;

    if (meta.driverMode === 'offer') {
      // Route is not assigned yet: the acting driver must be the caller.
      const own: any = await this.db.driver.findUnique({ where: { userId: user.id }, select: { id: true } });
      if (!own) {
        throw new ForbiddenException('No driver profile linked to this account');
      }
      if (isPresent(body?.driverId) && String(body.driverId) !== own.id) {
        throw new ForbiddenException('driverId does not match the authenticated driver');
      }
      if (body) body.driverId = own.id;
      return;
    }

    if (!res.routeDriverUserId || res.routeDriverUserId !== user.id) {
      throw new ForbiddenException('Route is not assigned to this driver');
    }
    if (isPresent(body?.driverId) && String(body.driverId) !== res.routeDriverId) {
      throw new ForbiddenException('driverId does not match the authenticated driver');
    }
  }

  private authorizeEmployee(
    meta: CorporateResourceMetadata,
    res: ResolvedResource,
    request: any,
    user: any,
  ): void {
    const ownEmployeeId: string | undefined = user.corporateEmployeeId;
    if (!ownEmployeeId) {
      throw new ForbiddenException('No corporate employee profile linked to this account');
    }
    if (user.corporateTenantId && res.tenantId && res.tenantId !== user.corporateTenantId) {
      throw new ForbiddenException('Cross-tenant access denied');
    }

    switch (meta.kind) {
      case 'request': {
        if (res.employeeId !== ownEmployeeId) {
          throw new ForbiddenException('Transport request does not belong to this employee');
        }
        const body = request.body && typeof request.body === 'object' ? request.body : undefined;
        if (isPresent(body?.employeeId) && String(body.employeeId) !== ownEmployeeId) {
          throw new ForbiddenException('employeeId does not match the authenticated employee');
        }
        if (body) body.employeeId = ownEmployeeId;
        return;
      }
      case 'stop':
        if (res.employeeId !== ownEmployeeId) {
          throw new ForbiddenException('Stop does not belong to this employee');
        }
        return;
      case 'ticket':
        if (res.employeeId !== ownEmployeeId) {
          throw new ForbiddenException('Support ticket does not belong to this employee');
        }
        return;
      case 'route':
        if (!res.employeeOnRoute) {
          throw new ForbiddenException('Employee is not on this route');
        }
        return;
      default:
        throw new ForbiddenException('Access denied');
    }
  }

  private requireTenantClaim(user: any): string {
    const claim = user.corporateTenantId;
    if (!claim) {
      throw new ForbiddenException('Account is not linked to a corporate tenant');
    }
    return String(claim);
  }

  private assertTenantActive(tenant: CorporateTenantSummary): void {
    if (tenant.status !== 'ACTIVE') {
      throw new ForbiddenException(`Corporate tenant ${tenant.name} is ${tenant.status}`);
    }
  }
}
