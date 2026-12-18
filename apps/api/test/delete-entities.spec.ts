import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@adhocx/contracts';
import { FleetService } from '../src/domains/fleet/fleet.service';
import { FleetAdminOperationsService } from '../src/domains/fleet/fleet-admin-ops.service';
import { CorporateTenantService } from '../src/domains/corporate/tenants/corporate-tenant.service';
import { CorporateTenantUsersService } from '../src/domains/corporate/tenants/corporate-tenant-users.service';
import { AdminService } from '../src/modules/admin/admin.service';

describe('Permanent Database Deletion Operations', () => {
  describe('FleetService.deleteFleet & FleetAdminOperationsService.deleteFleetUser', () => {
    it('detaches drivers, clears child references, and deletes fleet', async () => {
      const db: any = {
        fleet: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'flt-1',
            name: 'Goway',
            code: 'FLT-CNGQK7',
            ownerName: 'Nanda',
            phone: '+919182217194',
          }),
          delete: jest.fn().mockResolvedValue({ id: 'flt-1' }),
        },
        driver: {
          findMany: jest.fn().mockResolvedValue([{ userId: 'drv-user-1' }]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        user: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        fleetPayoutRequest: {
          deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        fleetSupportTicket: {
          deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({}),
        },
        $transaction: jest.fn((cb: any) => cb(db)),
      };

      const fleetService = new FleetService(db);
      const res = await fleetService.deleteFleet('flt-1', 'admin-1');

      expect(res).toMatchObject({ success: true, id: 'flt-1', detachedDrivers: 1 });
      expect(db.driver.updateMany).toHaveBeenCalledWith({
        where: { fleetId: 'flt-1' },
        data: { fleetId: null, fleetAssignedAt: null },
      });
      expect(db.user.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['drv-user-1'] } },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(db.fleetPayoutRequest.deleteMany).toHaveBeenCalledWith({ where: { fleetId: 'flt-1' } });
      expect(db.fleetSupportTicket.deleteMany).toHaveBeenCalledWith({ where: { fleetId: 'flt-1' } });
      expect(db.fleet.delete).toHaveBeenCalledWith({ where: { id: 'flt-1' } });
    });

    it('throws NotFoundException when fleet is missing', async () => {
      const db: any = { fleet: { findUnique: jest.fn().mockResolvedValue(null) } };
      const fleetService = new FleetService(db);
      await expect(fleetService.deleteFleet('missing', 'admin-1')).rejects.toThrow(NotFoundException);
    });

    it('blocks deleteFleetUser when payout or ticket history exists, and deletes when clean', async () => {
      const db: any = {
        fleetAdminUser: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'fau-1',
            fleetId: 'flt-1',
            fullName: 'Portal User',
            phone: '+919888877777',
            email: 'p@fleet.test',
            role: 'FLEET_MANAGER',
          }),
          delete: jest.fn().mockResolvedValue({ id: 'fau-1' }),
        },
        fleetPayoutRequest: { count: jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0) },
        fleetSupportTicket: { count: jest.fn().mockResolvedValue(0) },
        auditLog: { create: jest.fn().mockResolvedValue({}) },
      };

      const ops = new FleetAdminOperationsService(db, {} as any, {} as any, {} as any);
      await expect(
        ops.deleteFleetUser('flt-1', 'fau-1', { id: 'admin-1', role: UserRole.ADMIN } as any),
      ).rejects.toThrow(ConflictException);
      expect(db.fleetAdminUser.delete).not.toHaveBeenCalled();

      const ok = await ops.deleteFleetUser('flt-1', 'fau-1', {
        id: 'admin-1',
        role: UserRole.ADMIN,
      } as any);
      expect(ok).toMatchObject({ success: true, id: 'fau-1' });
      expect(db.fleetAdminUser.delete).toHaveBeenCalledWith({ where: { id: 'fau-1' } });
    });
  });

  describe('CorporateTenantService.deleteTenant & CorporateTenantUsersService.deleteUser', () => {
    it('blocks deleteTenant when immutable credit notes exist', async () => {
      const db: any = {
        corporateTenant: {
          findUnique: jest.fn().mockResolvedValue({ id: 'ten-1', name: 'Simplicion', code: '3641' }),
        },
        corporateCreditNote: { count: jest.fn().mockResolvedValue(1) },
        corporateDriverEarning: { count: jest.fn().mockResolvedValue(0) },
      };
      const service = new CorporateTenantService(db, { log: jest.fn() } as any, {} as any);
      await expect(service.deleteTenant('ten-1', 'admin-1')).rejects.toThrow(ConflictException);
    });

    it('purges operational children, deletes pure tenant users, detaches dual-role users, and deletes tenant', async () => {
      const makeDel = () => ({ deleteMany: jest.fn().mockResolvedValue({ count: 0 }) });
      const db: any = {
        corporateTenant: {
          findUnique: jest.fn().mockResolvedValue({ id: 'ten-1', name: 'Simplicion', code: '3641' }),
          delete: jest.fn().mockResolvedValue({ id: 'ten-1' }),
        },
        corporateCreditNote: { count: jest.fn().mockResolvedValue(0) },
        corporateDriverEarning: {
          count: jest.fn().mockResolvedValue(0),
          deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        corporateInvoiceDispute: makeDel(),
        corporateInvoiceLine: makeDel(),
        corporateInvoice: makeDel(),
        corporateDriverOffer: makeDel(),
        corporateTripFeedback: makeDel(),
        corporateSosAlert: makeDel(),
        corporateRouteStop: makeDel(),
        corporateTransportRequest: makeDel(),
        corporateRosterEntry: makeDel(),
        corporateRoster: makeDel(),
        corporateRoute: makeDel(),
        corporateSupportTicket: makeDel(),
        corporateEmployee: makeDel(),
        corporateTransportZone: makeDel(),
        corporateOffice: makeDel(),
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'u-corp', role: 'CORPORATE_ADMIN', driver: null, vendor: null },
            { id: 'u-dual', role: 'EMPLOYEE', driver: { id: 'drv-1' }, vendor: null },
          ]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        $transaction: jest.fn((cb: any) => cb(db)),
      };
      const redis: any = { revokeUserSessions: jest.fn().mockResolvedValue(undefined) };
      const audit: any = { log: jest.fn().mockResolvedValue(undefined) };

      const service = new CorporateTenantService(db, audit, {} as any, undefined, redis);
      const res = await service.deleteTenant('ten-1', 'admin-1');

      expect(res).toMatchObject({ success: true, id: 'ten-1', deletedUsers: 1 });
      expect(db.corporateTransportZone.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'ten-1' } });
      expect(db.corporateOffice.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'ten-1' } });
      expect(db.user.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['u-dual'] } },
        data: { corporateTenantId: null, corporateRole: null, corporateOfficeIds: [] },
      });
      expect(db.user.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['u-corp'] } },
      });
      expect(db.corporateTenant.delete).toHaveBeenCalledWith({ where: { id: 'ten-1' } });
      expect(redis.revokeUserSessions).toHaveBeenCalledTimes(2);
    });

    it('CorporateTenantUsersService.deleteUser blocks self-delete, hard-deletes pure user, and detaches dual-role user', async () => {
      const db: any = {
        corporateEmployee: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        corporateShiftTemplate: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        user: {
          findFirst: jest.fn(),
          delete: jest.fn().mockResolvedValue({}),
          update: jest.fn().mockResolvedValue({}),
          count: jest.fn().mockResolvedValue(1),
        },
        $transaction: jest.fn((ops: any) => (Array.isArray(ops) ? Promise.all(ops) : ops(db))),
      };
      const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
      const redis: any = { revokeUserSessions: jest.fn().mockResolvedValue(undefined) };
      const usersSvc = new CorporateTenantUsersService(db, audit, redis);
      const actor = { id: 'admin-1', role: UserRole.ADMIN };

      db.user.findFirst.mockResolvedValueOnce({
        id: 'admin-1',
        role: 'CORPORATE_ADMIN',
        corporateRole: 'CORP_SUPER_ADMIN',
        corporateOfficeIds: [],
        driver: null,
        vendor: null,
      });
      await expect(usersSvc.deleteUser('ten-1', 'admin-1', actor)).rejects.toThrow(ForbiddenException);

      db.user.findFirst.mockResolvedValueOnce({
        id: 'u-mgr',
        fullName: 'Manager One',
        email: 'mgr@corp.test',
        phone: '+919000011111',
        role: 'CORPORATE_ADMIN',
        corporateRole: 'CORP_SUPER_ADMIN',
        corporateOfficeIds: [],
        driver: null,
        vendor: null,
      });
      const deleted = await usersSvc.deleteUser('ten-1', 'u-mgr', actor);
      expect(deleted).toMatchObject({ success: true, detachedOnly: false });
      expect(db.user.delete).toHaveBeenCalledWith({ where: { id: 'u-mgr' } });

      db.user.findFirst.mockResolvedValueOnce({
        id: 'u-dual',
        fullName: 'Dual Driver',
        email: 'dual@corp.test',
        phone: '+919000022222',
        role: 'CORPORATE_MANAGER',
        corporateRole: 'TRANSPORT',
        corporateOfficeIds: [],
        driver: { id: 'drv-1' },
        vendor: null,
      });
      const detached = await usersSvc.deleteUser('ten-1', 'u-dual', actor);
      expect(detached).toMatchObject({ success: true, detachedOnly: true });
      expect(db.user.update).toHaveBeenCalledWith({
        where: { id: 'u-dual' },
        data: { corporateTenantId: null, corporateRole: null, corporateOfficeIds: [] },
      });
    });

    it('CorporateTenantUsersService.removeManagerAccess returns the account to employee without deleting it', async () => {
      const db: any = {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'u-mgr',
            role: UserRole.CORPORATE_MANAGER,
            corporateRole: 'TRANSPORT',
            corporateOfficeIds: ['office-1'],
          }),
          update: jest.fn().mockResolvedValue({
            id: 'u-mgr',
            role: UserRole.EMPLOYEE,
            corporateRole: null,
            corporateOfficeIds: [],
          }),
          delete: jest.fn(),
        },
      };
      const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
      const redis: any = { revokeUserSessions: jest.fn().mockResolvedValue(undefined) };
      const usersSvc = new CorporateTenantUsersService(db, audit, redis);

      const result = await usersSvc.removeManagerAccess('ten-1', 'u-mgr', {
        id: 'admin-1',
        role: UserRole.ADMIN,
      });

      expect(result.role).toBe(UserRole.EMPLOYEE);
      expect(db.user.update).toHaveBeenCalledWith({
        where: { id: 'u-mgr' },
        data: {
          role: UserRole.EMPLOYEE,
          corporateRole: null,
          corporateOfficeIds: [],
        },
        select: expect.any(Object),
      });
      expect(db.user.delete).not.toHaveBeenCalled();
      expect(redis.revokeUserSessions).toHaveBeenCalledWith('u-mgr', true);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CORPORATE_EMPLOYEE_MANAGER_ACCESS_REVOKED' }),
      );
    });
  });

  describe('AdminService.deleteUser immutable payout guard', () => {
    it('throws ConflictException instead of violating immutable corporate_payouts trigger', async () => {
      const db: any = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u-drv',
            role: 'DRIVER',
            fullName: 'Driver Payout',
            phone: '+919111122222',
            driver: { id: 'drv-1' },
            vendor: null,
          }),
          delete: jest.fn(),
        },
        corporatePayout: {
          count: jest.fn().mockResolvedValue(2),
        },
        $transaction: jest.fn((cb: any) => cb(db)),
      };
      const adminSvc = new AdminService(
        db,
        { log: jest.fn() } as any,
        {} as any,
        {} as any,
      );

      await expect(adminSvc.deleteUser('u-drv', 'admin-1')).rejects.toThrow(ConflictException);
      expect(db.user.delete).not.toHaveBeenCalled();
    });
  });

  describe('CorporateTenantService.deleteEmployee force hard delete', () => {
    it('hard-deletes employee with history and linked login when forceHardDelete is true', async () => {
      const makeDel = () => ({ deleteMany: jest.fn().mockResolvedValue({ count: 1 }) });
      const empRecord = {
        id: 'emp-1',
        tenantId: 'ten-1',
        officeId: 'off-1',
        employeeCode: 'E001',
        fullName: 'Test Employee',
        userId: 'u-emp-1',
        office: { id: 'off-1', name: 'HQ' },
        locations: [],
      };
      const db: any = {
        corporateEmployee: {
          findFirst: jest.fn().mockResolvedValue(empRecord),
          update: jest.fn().mockResolvedValue(empRecord),
          delete: jest.fn().mockResolvedValue(empRecord),
        },
        corporateRouteStop: {
          count: jest.fn()
            .mockResolvedValueOnce(0) // outer activeInTransitStops
            .mockResolvedValueOnce(2) // historicalStopsCount
            .mockResolvedValueOnce(0), // txInTransit
          findMany: jest.fn()
            .mockResolvedValueOnce([{ routeId: 'rte-1' }])
            .mockResolvedValueOnce([]),
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({}),
        },
        corporateRoute: {
          update: jest.fn().mockResolvedValue({}),
        },
        corporateSupportTicket: {
          count: jest.fn().mockResolvedValue(1),
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        corporateTransportRequest: {
          count: jest.fn().mockResolvedValue(1),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        corporateTripFeedback: {
          count: jest.fn().mockResolvedValue(1),
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        corporateRosterEntry: {
          count: jest.fn().mockResolvedValue(1),
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        corporateShiftTemplate: {
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn().mockResolvedValue({}),
        },
        corporateNoShowReactivationRequest: makeDel(),
        corporateAddressRequest: makeDel(),
        corporateManagerRequest: makeDel(),
        corporateEmployeeEmergencyContact: makeDel(),
        corporateEmployeeLocation: makeDel(),
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u-emp-1', role: UserRole.EMPLOYEE }),
          delete: jest.fn().mockResolvedValue({ id: 'u-emp-1' }),
          update: jest.fn(),
        },
        $transaction: jest.fn((cb: any) => cb(db)),
      };
      const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
      const redis: any = { revokeUserSessions: jest.fn().mockResolvedValue(undefined) };

      const service = new CorporateTenantService(db, audit, {} as any, undefined, redis);
      const res = await service.deleteEmployee('ten-1', 'emp-1', 'admin-1', null, undefined, true);

      expect(res).toMatchObject({ id: 'emp-1', deleted: true, deactivated: false });
      expect(db.corporateTripFeedback.deleteMany).toHaveBeenCalledWith({ where: { employeeId: 'emp-1' } });
      expect(db.corporateRosterEntry.deleteMany).toHaveBeenCalledWith({ where: { employeeId: 'emp-1' } });
      expect(db.corporateEmployee.delete).toHaveBeenCalledWith({ where: { id: 'emp-1' } });
      expect(db.user.delete).toHaveBeenCalledWith({ where: { id: 'u-emp-1' } });
      expect(redis.revokeUserSessions).toHaveBeenCalledWith('u-emp-1');
    });
  });
});
