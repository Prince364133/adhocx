import { CorporateTenantService } from '../src/domains/corporate/tenants/corporate-tenant.service';
import { DatabaseService } from '../src/database/database.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { H3Service } from '../src/modules/locations/h3.service';
import { ConflictException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { CorporateTenantController } from '../src/domains/corporate/tenants/corporate-tenant.controller';

describe('CorporateTenantService', () => {
  let service: CorporateTenantService;
  let mockDb: any;
  let mockAudit: any;
  let mockH3Service: any;
  let mockGeocoder: any;
  let mockNotifications: any;

  beforeEach(() => {
    mockDb = {
      corporateTenant: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      corporateOffice: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      corporateEmployee: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      corporateEmployeeLocation: {
        create: jest.fn(),
        updateMany: jest.fn(),
      },
      user: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      driver: { findFirst: jest.fn() },
      vendor: { findFirst: jest.fn() },
      $transaction: jest.fn((callback) => callback(mockDb)),
    };

    mockAudit = {
      log: jest.fn(),
    };

    mockH3Service = {
      latLngToCell: jest.fn(
        (lat: number, lng: number, res: number) =>
          `h3_hex_${res}_${lat.toFixed(2)}_${lng.toFixed(2)}`,
      ),
    };

    mockGeocoder = {
      geocode: jest.fn(async () => ({ lat: 17.4604, lng: 78.3637, matchedAddress: 'Kondapur', partialMatch: false, isRealGeocode: true })),
    };
    mockNotifications = {
      sendEmployeeCredentials: jest.fn().mockResolvedValue(true),
    };
    mockDb.user.findFirst.mockResolvedValue(null);
    mockDb.user.create.mockResolvedValue({ id: 'employee-user-1' });
    mockDb.user.update.mockResolvedValue({});

    service = new CorporateTenantService(
      mockDb as unknown as DatabaseService,
      mockAudit as unknown as AuditService,
      mockH3Service as unknown as H3Service,
      mockGeocoder,
      undefined,
      mockNotifications as any,
    );
  });

  describe('Tenant Onboarding', () => {
    it('lists companies with profile overview data and normalized office coordinates', async () => {
      mockDb.corporateTenant.count.mockResolvedValue(1);
      mockDb.corporateTenant.findMany.mockResolvedValue([
        {
          id: 'tenant-101',
          code: 'ACME',
          name: 'Acme',
          legalEntityName: 'Acme Ltd',
          status: 'ACTIVE',
          offices: [{ id: 'office-1', latitude: '17.4', longitude: '78.4' }],
        },
      ]);

      const result = await service.listTenants({ page: 1, limit: 20 });

      expect(mockDb.corporateTenant.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            offices: expect.objectContaining({ take: 10 }),
            policies: expect.objectContaining({ take: 1 }),
            users: expect.objectContaining({ take: 5 }),
            _count: { select: { offices: true, employees: true, routes: true } },
          }),
        }),
      );
      expect(result.items).toHaveLength(1);
      expect(result.items[0].offices[0]).toMatchObject({ latitude: 17.4, longitude: 78.4 });
      expect(result.pagination.total).toBe(1);
    });

    it('should create a corporate tenant with uppercase code', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue(null);
      mockDb.corporateTenant.create.mockResolvedValue({
        id: 'tenant-101',
        code: 'ACME',
        name: 'Acme Technologies',
        legalEntityName: 'Acme Tech India Pvt Ltd',
        gstin: '36AAACA1234A1Z5',
        status: 'ACTIVE',
      });

      const result = await service.createTenant({
        code: 'acme',
        name: 'Acme Technologies',
        legalEntityName: 'Acme Tech India Pvt Ltd',
        gstin: '36AAACA1234A1Z5',
      });

      expect(mockDb.corporateTenant.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          code: 'ACME',
          status: 'ACTIVE',
        }),
      });
      expect(mockDb.user.create).not.toHaveBeenCalled();
      expect(result.id).toBe('tenant-101');
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CORPORATE_TENANT_CREATED' }),
      );
    });

    describe('company phone login + HQ office provisioning', () => {
      const dto = {
        code: 'acme', name: 'Acme Technologies', legalEntityName: 'Acme Tech India Pvt Ltd',
        primaryContactPhone: '+91 98765 43210', primaryContactName: 'Asha', primaryContactEmail: 'asha@acme.com',
        registeredAddress: 'Plot 5, Hitech City', city: 'Hyderabad', state: 'Telangana', pinCode: '500081',
      } as any;
      beforeEach(() => {
        mockDb.corporateTenant.findUnique.mockResolvedValue(null);
        mockDb.corporateTenant.create.mockResolvedValue({ id: 'tenant-101', code: 'ACME', name: 'Acme Technologies' });
        mockDb.user = { findFirst: jest.fn(), update: jest.fn(), create: jest.fn(async ({ data }: any) => ({ id: 'u-new', ...data })) };
      });

      it('never converts an existing driver (or vendor/staff) account into the corporate admin', async () => {
        for (const existing of [
          { id: 'u-drv', role: 'DRIVER', driver: { id: 'd1' }, vendor: null },
          { id: 'u-ven', role: 'VENDOR', driver: null, vendor: { id: 'v1' } },
          { id: 'u-ops', role: 'OPS', driver: null, vendor: null },
          { id: 'u-other', role: 'CORPORATE_ADMIN', corporateTenantId: 'other-tenant', driver: null, vendor: null },
        ]) {
          mockDb.user.findFirst.mockResolvedValueOnce(existing);
          await service.createTenant(dto);
        }
        expect(mockDb.user.update).not.toHaveBeenCalled();
        expect(mockDb.user.create).not.toHaveBeenCalled();
      });

      it('provisions a corporate super admin for a fresh company number', async () => {
        mockDb.user.findFirst.mockResolvedValueOnce(null);
        await service.createTenant(dto);
        expect(mockDb.user.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ role: 'CORPORATE_ADMIN', corporateRole: 'CORP_SUPER_ADMIN', corporateTenantId: 'tenant-101' }),
        });
      });

      it('creates the HQ office at the geocoded address, and skips it rather than invent a location', async () => {
        mockDb.user.findFirst.mockResolvedValue(null);
        await service.createTenant(dto);
        expect(mockGeocoder.geocode).toHaveBeenCalledWith('Plot 5, Hitech City, Hyderabad, Telangana, 500081, India');
        expect(mockDb.corporateOffice.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ code: 'ACME-HQ', latitude: 17.4604, longitude: 78.3637, isActive: true }),
        });

        mockDb.corporateOffice.create.mockClear();
        mockGeocoder.geocode.mockRejectedValueOnce(new Error('ZERO_RESULTS'));
        const tenant = await service.createTenant(dto);
        expect(tenant.id).toBe('tenant-101'); // company is still created
        expect(mockDb.corporateOffice.create).not.toHaveBeenCalled();
      });
    });

    it('atomically creates an active Corporate Super Admin account from the primary contact', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue(null);
      mockDb.corporateTenant.create.mockResolvedValue({
        id: 'tenant-101',
        code: 'ACME',
        name: 'Acme Technologies',
        legalEntityName: 'Acme Tech India Pvt Ltd',
        status: 'ACTIVE',
      });
      mockDb.user.findFirst.mockResolvedValue(null);
      mockDb.driver.findFirst.mockResolvedValue(null);
      mockDb.vendor.findFirst.mockResolvedValue(null);
      mockDb.user.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'user-101',
        ...data,
      }));

      const result = await service.createTenant({
        code: 'acme',
        name: 'Acme Technologies',
        legalEntityName: 'Acme Tech India Pvt Ltd',
        primaryContactName: 'Ananya Sharma',
        primaryContactEmail: 'ADMIN@ACME.IN',
        primaryContactPhone: '9014758927',
        createPortalAdmin: true,
      });

      expect(mockDb.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          fullName: 'Ananya Sharma',
          email: 'admin@acme.in',
          phone: '+919014758927',
          role: 'CORPORATE_ADMIN',
          corporateRole: 'CORP_SUPER_ADMIN',
          corporateTenantId: 'tenant-101',
          status: 'ACTIVE',
        }),
      });
      expect(result.portalAccess).toEqual({
        created: true,
        corporateRole: 'CORP_SUPER_ADMIN',
        loginMethod: 'SMS_OTP',
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CORPORATE_USER_INVITED',
          entityId: 'user-101',
        }),
      );
    });

    it('rejects portal provisioning when the primary contact is incomplete', async () => {
      await expect(
        service.createTenant({
          code: 'ACME',
          name: 'Acme Technologies',
          legalEntityName: 'Acme Tech India Pvt Ltd',
          createPortalAdmin: true,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockDb.corporateTenant.create).not.toHaveBeenCalled();
      expect(mockDb.user.create).not.toHaveBeenCalled();
    });

    it('should throw ConflictException if tenant code is already registered', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'existing-id' });

      await expect(
        service.createTenant({
          code: 'ACME',
          name: 'Acme Dupe',
          legalEntityName: 'Acme Dupe Pvt Ltd',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Office Campus Management', () => {
    it('should create an office campus and compute H3 Res 8 index', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });
      mockDb.corporateOffice.create.mockResolvedValue({
        id: 'office-1',
        tenantId: 'tenant-101',
        code: 'HYD_HQ',
        name: 'Hyderabad Headquarters',
        addressText: 'HITEC City, Madhapur, Hyderabad',
        latitude: 17.4474,
        longitude: 78.3762,
        h3Res8Index: 'h3_hex_8_17.45',
      });

      const result = await service.createOffice('tenant-101', {
        code: 'hyd_hq',
        name: 'Hyderabad Headquarters',
        addressText: 'HITEC City, Madhapur, Hyderabad',
        latitude: 17.4474,
        longitude: 78.3762,
      });

      expect(mockH3Service.latLngToCell).toHaveBeenCalledWith(17.4474, 78.3762, 8);
      expect(result.h3Res8Index).toBe('h3_hex_8_17.45');
      expect(result.code).toBe('HYD_HQ');
    });

    it('should reject office creation with invalid latitude/longitude', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });

      await expect(
        service.createOffice('tenant-101', {
          code: 'BAD_COORDS',
          name: 'Bad Coordinates Office',
          addressText: 'Nowhere',
          latitude: 120.5, // Invalid > 90
          longitude: 78.3,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Employee Management & Geocoding', () => {
    it('filters manager employee lists to their own reports, including legacy manager-role tokens', async () => {
      mockDb.corporateEmployee.count.mockResolvedValue(0);
      mockDb.corporateEmployee.findMany.mockResolvedValue([]);

      const result = await service.listEmployees('tenant-101', { managerUserId: 'manager-1' });

      expect(mockDb.corporateEmployee.count).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-101', managerUserId: 'manager-1' },
      });
      expect(result.items).toEqual([]);
      expect(result.pagination.total).toBe(0);

      const controller = Object.create(CorporateTenantController.prototype) as any;
      controller.tenantService = {
        listEmployees: jest.fn().mockResolvedValue(result),
      };
      await controller.listEmployees(
        'tenant-101',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { user: { id: 'manager-1', role: 'CORP_MANAGER' } },
      );
      expect(controller.tenantService.listEmployees).toHaveBeenCalledWith(
        'tenant-101',
        expect.objectContaining({ managerUserId: 'manager-1' }),
      );
    });

    it('explains when a manager assignment phone belongs to a driver account', async () => {
      mockDb.corporateEmployee.findFirst.mockResolvedValue({
        id: 'emp-1',
        fullName: 'Employee One',
        email: 'employee@example.com',
        phoneNumber: '9876543210',
        userId: null,
      });
      mockDb.user.findFirst
        .mockResolvedValueOnce({ id: 'driver-user-1', role: 'DRIVER' })
        .mockResolvedValueOnce({ id: 'driver-user-1', role: 'DRIVER' });
      mockDb.corporateEmployee.findUnique.mockResolvedValue({ userId: null });

      await expect(
        service.setEmployeeManagerAccess(
          'tenant-101',
          'emp-1',
          { corporateRole: 'TRANSPORT' },
          { role: 'ADMIN' },
        ),
      ).rejects.toThrow(
        'This mobile number is already registered to a DRIVER account. Resolve the account conflict before assigning manager access.',
      );
    });

    it('revokes existing sessions before promoting an employee account to manager', async () => {
      const employee = {
        id: 'emp-1',
        fullName: 'Employee One',
        email: 'employee@example.com',
        phoneNumber: '9876543210',
        userId: 'employee-user-1',
      };
      mockDb.corporateEmployee.findFirst.mockResolvedValue(employee);
      mockDb.user.findFirst.mockResolvedValue({
        id: 'employee-user-1',
        role: 'EMPLOYEE',
        corporateRole: null,
        corporateOfficeIds: [],
      });
      const redis = { revokeUserSessions: jest.fn().mockResolvedValue(undefined) };
      const serviceWithRedis = new CorporateTenantService(
        mockDb as unknown as DatabaseService,
        mockAudit as unknown as AuditService,
        mockH3Service as unknown as H3Service,
        mockGeocoder,
        redis as any,
        mockNotifications as any,
      );

      await serviceWithRedis.setEmployeeManagerAccess(
        'tenant-101',
        'emp-1',
        { corporateRole: 'TRANSPORT', officeIds: [] },
        { userId: 'admin-1', role: 'ADMIN' },
      );

      expect(redis.revokeUserSessions).toHaveBeenCalledWith('employee-user-1', true);
      expect(mockDb.user.update).toHaveBeenCalledWith({
        where: { id: 'employee-user-1' },
        data: {
          role: 'CORPORATE_MANAGER',
          corporateRole: 'TRANSPORT',
          corporateOfficeIds: [],
        },
      });
    });

    it('does not promote an employee if active sessions cannot be revoked', async () => {
      const employee = {
        id: 'emp-1',
        fullName: 'Employee One',
        email: 'employee@example.com',
        phoneNumber: '9876543210',
        userId: 'employee-user-1',
      };
      mockDb.corporateEmployee.findFirst.mockResolvedValue(employee);
      mockDb.user.findFirst.mockResolvedValue({
        id: 'employee-user-1',
        role: 'EMPLOYEE',
        corporateRole: null,
        corporateOfficeIds: [],
      });
      const redis = { revokeUserSessions: jest.fn().mockRejectedValue(new Error('redis unavailable')) };
      const serviceWithRedis = new CorporateTenantService(
        mockDb as unknown as DatabaseService,
        mockAudit as unknown as AuditService,
        mockH3Service as unknown as H3Service,
        mockGeocoder,
        redis as any,
        mockNotifications as any,
      );

      await expect(
        serviceWithRedis.setEmployeeManagerAccess(
          'tenant-101',
          'emp-1',
          { corporateRole: 'TRANSPORT', officeIds: [] },
          { userId: 'admin-1', role: 'ADMIN' },
        ),
      ).rejects.toThrow(ServiceUnavailableException);
      expect(mockDb.user.update).not.toHaveBeenCalled();
    });

    it('should create employee with geocoded coordinates and H3 cell index', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });
      mockDb.corporateOffice.findFirst.mockResolvedValue({
        id: 'office-1',
        latitude: { toNumber: () => 17.4474 },
        longitude: { toNumber: () => 78.3762 },
      });
      mockDb.corporateEmployee.findFirst
        .mockResolvedValueOnce(null) // Check existing duplicate code
        .mockResolvedValueOnce({
          // getEmployeeById return
          id: 'emp-1',
          employeeCode: 'EMP001',
          fullName: 'John Doe',
          locations: [{ latitude: 17.45, longitude: 78.38, h3Res8Index: 'h3_hex_8_17.45' }],
        });

      mockDb.corporateEmployee.create.mockResolvedValue({
        id: 'emp-1',
        tenantId: 'tenant-101',
        employeeCode: 'EMP001',
        fullName: 'John Doe',
      });

      const result = await service.createEmployee('tenant-101', {
        officeId: 'office-1',
        employeeCode: 'emp001',
        fullName: 'John Doe',
        email: 'john@acme.com',
        phoneNumber: '+919876543210',
        gender: 'MALE' as any,
        homeAddress: 'Plot 42, Jubilee Hills, Hyderabad',
        latitude: 17.45,
        longitude: 78.38,
      });

      expect(mockH3Service.latLngToCell).toHaveBeenCalledWith(17.45, 78.38, 8);
      expect(result.employeeCode).toBe('EMP001');
      expect(mockDb.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          email: 'john@acme.com',
          passwordHash: expect.stringMatching(/^[a-f0-9]{32}:[a-f0-9]{128}:210000$/),
          mustChangePassword: true,
        }),
      });
      expect(mockNotifications.sendEmployeeCredentials).toHaveBeenCalledWith(
        'john@acme.com',
        'John Doe',
        expect.stringMatching(/^\d{10}$/),
      );
      expect(result.credentialsEmailStatus).toBe('SENT');
    });

    it('hashes and emails a custom temporary password without returning it', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });
      mockDb.corporateOffice.findFirst.mockResolvedValue({ id: 'office-1' });
      mockDb.corporateEmployee.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'emp-custom',
          employeeCode: 'EMP010',
          fullName: 'Custom Employee',
        });
      mockDb.corporateEmployee.create.mockResolvedValue({
        id: 'emp-custom',
        tenantId: 'tenant-101',
        employeeCode: 'EMP010',
        fullName: 'Custom Employee',
      });

      const result = await service.createEmployee('tenant-101', {
        officeId: 'office-1',
        employeeCode: 'EMP010',
        fullName: 'Custom Employee',
        email: 'custom@acme.com',
        phoneNumber: '+919876543212',
        homeAddress: 'Kondapur, Hyderabad',
        latitude: 17.45,
        longitude: 78.38,
        temporaryPassword: 'a-custom-passphrase',
      });

      const createData = mockDb.user.create.mock.calls[0][0].data;
      expect(createData).toMatchObject({ mustChangePassword: true });
      expect(createData.passwordHash).toMatch(/^[a-f0-9]{32}:[a-f0-9]{128}:210000$/);
      expect(createData.passwordHash).not.toBe('a-custom-passphrase');
      expect(mockNotifications.sendEmployeeCredentials).toHaveBeenCalledWith(
        'custom@acme.com',
        'Custom Employee',
        'a-custom-passphrase',
      );
      expect(JSON.stringify(result)).not.toContain('a-custom-passphrase');
    });

    it('rejects custom temporary passwords shorter than the employee password minimum', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });

      await expect(
        service.createEmployee('tenant-101', {
          employeeCode: 'EMP011',
          fullName: 'Short Password',
          email: 'short@acme.com',
          phoneNumber: '+919876543213',
          homeAddress: 'Kondapur, Hyderabad',
          temporaryPassword: 'too-short',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockDb.corporateEmployee.create).not.toHaveBeenCalled();
    });

    it('sends a fresh 10-digit password before confirming the employee reset', async () => {
      mockDb.corporateEmployee.findFirst.mockResolvedValue({
        id: 'emp-reset',
        userId: 'user-reset',
        fullName: 'Alex Employee',
      });
      mockDb.user.findUnique.mockResolvedValue({
        id: 'user-reset',
        email: 'alex@acme.com',
        passwordHash: 'old-hash',
        mustChangePassword: false,
      });

      const result = await service.resetEmployeePassword('tenant-101', 'emp-reset', 'manager-1');

      expect(result).toEqual({ success: true, emailSent: true });
      expect(mockDb.user.update).toHaveBeenCalledWith({
        where: { id: 'user-reset' },
        data: { passwordHash: expect.stringMatching(/^[a-f0-9]{32}:[a-f0-9]{128}:210000$/), mustChangePassword: true },
      });
      expect(mockNotifications.sendEmployeeCredentials).toHaveBeenCalledWith(
        'alex@acme.com',
        'Alex Employee',
        expect.stringMatching(/^\d{10}$/),
      );
    });

    it('restores the previous password if the reset email cannot be delivered', async () => {
      mockDb.corporateEmployee.findFirst.mockResolvedValue({
        id: 'emp-reset',
        userId: 'user-reset',
        fullName: 'Alex Employee',
      });
      mockDb.user.findUnique.mockResolvedValue({
        id: 'user-reset',
        email: 'alex@acme.com',
        passwordHash: 'old-hash',
        mustChangePassword: false,
      });
      mockNotifications.sendEmployeeCredentials.mockResolvedValue(false);

      await expect(
        service.resetEmployeePassword('tenant-101', 'emp-reset', 'manager-1'),
      ).rejects.toThrow('Password was not changed because the credential email could not be delivered');
      expect(mockDb.user.update).toHaveBeenLastCalledWith({
        where: { id: 'user-reset' },
        data: { passwordHash: 'old-hash', mustChangePassword: false },
      });
    });

    it('geocodes the home address when latitude/longitude are omitted (no invented point)', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });
      mockDb.corporateOffice.findFirst.mockResolvedValue({
        id: 'office-1',
        latitude: { toNumber: () => 17.4474 },
        longitude: { toNumber: () => 78.3762 },
      });
      mockDb.corporateEmployee.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'emp-2',
          employeeCode: 'EMP002',
          locations: [{ h3Res8Index: 'h3_hex_8_resolved' }],
        });

      mockDb.corporateEmployee.create.mockResolvedValue({ id: 'emp-2' });

      const result = await service.createEmployee('tenant-101', {
        officeId: 'office-1',
        employeeCode: 'EMP002',
        fullName: 'Jane Smith',
        email: 'jane@acme.com',
        phoneNumber: '+919876543211',
        gender: 'FEMALE' as any,
        homeAddress: 'Kondapur, Hyderabad',
        // coordinates omitted
      });

      expect(mockGeocoder.geocode).toHaveBeenCalledWith('Kondapur, Hyderabad');
      expect(mockH3Service.latLngToCell).toHaveBeenCalledWith(17.4604, 78.3637, 8);
      expect(result.id).toBe('emp-2');
    });

    it('rejects an employee without coordinates when the address cannot be located', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });
      mockDb.corporateOffice.findFirst.mockResolvedValue({ id: 'office-1', latitude: { toNumber: () => 17.44 }, longitude: { toNumber: () => 78.37 } });
      mockDb.corporateEmployee.findFirst.mockResolvedValueOnce(null);
      mockGeocoder.geocode.mockRejectedValueOnce(new Error('GOOGLE_MAPS_API_KEY is not configured'));
      await expect(
        service.createEmployee('tenant-101', {
          officeId: 'office-1', employeeCode: 'EMP009', fullName: 'No Pin', email: 'np@acme.com',
          phoneNumber: '+919876543219', gender: 'MALE' as any, homeAddress: 'Somewhere unknown',
        }),
      ).rejects.toThrow(/provide latitude and longitude/);
      expect(mockDb.corporateEmployee.create).not.toHaveBeenCalled();
    });

    it('should throw ConflictException on duplicate employee code', async () => {
      mockDb.corporateTenant.findUnique.mockResolvedValue({ id: 'tenant-101' });
      mockDb.corporateOffice.findFirst.mockResolvedValue({ id: 'office-1' });
      mockDb.corporateEmployee.findFirst.mockResolvedValue({ id: 'existing-emp' });

      await expect(
        service.createEmployee('tenant-101', {
          officeId: 'office-1',
          employeeCode: 'DUPE_CODE',
          fullName: 'Duplicate Emp',
          email: 'dupe@acme.com',
          phoneNumber: '+919876543299',
          gender: 'MALE' as any,
          homeAddress: 'Hyderabad',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });
});
