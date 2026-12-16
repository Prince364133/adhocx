import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CorporateAddressRequestService } from '../src/domains/corporate/address-requests/corporate-address-request.service';
import { H3Service } from '../src/modules/locations/h3.service';

describe('CorporateAddressRequestService (Task 2 address-change workflow)', () => {
  let service: CorporateAddressRequestService;
  let db: any;
  let audit: any;
  let geocoder: any;
  let notifications: any;

  const employee = {
    id: 'emp-1',
    tenantId: 'tenant-1',
    officeId: 'office-1',
    userId: 'user-emp-1',
    isActive: true,
    tenant: { id: 'tenant-1', code: 'ACME', name: 'Acme', status: 'ACTIVE' },
    office: {
      id: 'office-1',
      name: 'HQ',
      latitude: 17.385,
      longitude: 78.487,
      h3Res8Index: 'officeh3',
    },
    locations: [
      {
        id: 'loc-1',
        employeeId: 'emp-1',
        addressText: 'Kukatpally, Hyderabad',
        landmark: 'Near Metro',
        latitude: 17.4948,
        longitude: 78.3996,
        h3Res8Index: 'oldh3',
        isDefault: true,
      },
    ],
  };

  const pendingRequest = {
    id: 'req-1',
    tenantId: 'tenant-1',
    employeeId: 'emp-1',
    previousAddress: 'Kukatpally, Hyderabad',
    proposedAddress: 'Miyapur, Hyderabad',
    landmark: 'Near Mindspace',
    latitude: 17.496,
    longitude: 78.354,
    h3Res8Index: 'reqh3',
    reason: 'Moved closer to office',
    status: 'PENDING',
    decidedById: null,
    decidedAt: null,
    rejectionReason: null,
    createdAt: new Date('2026-11-30T10:00:00Z'),
    updatedAt: new Date('2026-11-30T10:00:00Z'),
    employee,
  };

  beforeEach(() => {
    db = {
      corporateEmployee: { findFirst: jest.fn() },
      corporateAddressRequest: {
        create: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      corporateEmployeeLocation: {
        update: jest.fn(),
        create: jest.fn(),
      },
      $transaction: jest.fn((cb: any) => cb(db)),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    geocoder = {
      geocode: jest.fn(),
      reverseGeocode: jest.fn(),
    };
    notifications = { sendPushToUser: jest.fn().mockResolvedValue(undefined) };
    service = new CorporateAddressRequestService(
      db,
      audit,
      new H3Service(),
      geocoder,
      notifications,
    );
  });

  describe('employee submission', () => {
    it('reverse geocodes valid map coordinates and rejects out-of-range coordinates', async () => {
      const result = {
        formattedAddress: '1 Main Street, Hyderabad',
        houseNumber: '1',
        building: 'Main Street',
        locality: 'Madhapur',
        landmark: '',
        city: 'Hyderabad',
        state: 'Telangana',
        pinCode: '500081',
      };
      geocoder.reverseGeocode.mockResolvedValue(result);

      await expect(service.reverseGeocodeAddress(17.44, 78.38)).resolves.toEqual(result);
      expect(geocoder.reverseGeocode).toHaveBeenCalledWith(17.44, 78.38);
      await expect(
        service.reverseGeocodeAddress(91, 78.38),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.reverseGeocodeAddress(null, 78.38),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(geocoder.reverseGeocode).toHaveBeenCalledTimes(1);
    });

    it('geocodes edited addresses and never returns synthetic map coordinates', async () => {
      geocoder.geocode.mockResolvedValue({
        lat: 17.44,
        lng: 78.38,
        matchedAddress: 'Madhapur, Hyderabad',
        partialMatch: false,
        isRealGeocode: true,
      });

      await expect(
        service.geocodeAddress('Madhapur, Hyderabad'),
      ).resolves.toEqual({
        latitude: 17.44,
        longitude: 78.38,
        formattedAddress: 'Madhapur, Hyderabad',
      });
      expect(geocoder.geocode).toHaveBeenCalledWith('Madhapur, Hyderabad');

      geocoder.geocode.mockResolvedValueOnce({
        lat: 17.44,
        lng: 78.38,
        matchedAddress: 'Offline fallback',
        partialMatch: false,
        isRealGeocode: false,
      });
      await expect(
        service.geocodeAddress('Some address'),
      ).rejects.toThrow('Google address lookup is unavailable');
      await expect(service.geocodeAddress('  ')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('stores a PENDING request and never touches CorporateEmployeeLocation', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateAddressRequest.create.mockImplementation(async ({ data }: any) => ({
        id: 'req-new',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await service.submitAddressRequest('user-emp-1', {
        addressText: 'Miyapur, Hyderabad',
        landmark: 'Near Mindspace',
        latitude: 17.496,
        longitude: 78.354,
        reason: 'Moved closer to office',
      });

      expect(result.status).toBe('PENDING');
      expect(result.previousAddress).toBe('Kukatpally, Hyderabad');
      const createData = db.corporateAddressRequest.create.mock.calls[0][0].data;
      expect(createData.status).toBe('PENDING');
      expect(createData.employeeId).toBe('emp-1');
      expect(createData.h3Res8Index).toBeTruthy();
      // Rule 1: submission must not update the registered address.
      expect(db.corporateEmployeeLocation.update).not.toHaveBeenCalled();
      expect(db.corporateEmployeeLocation.create).not.toHaveBeenCalled();
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it('geocodes when coordinates are not supplied', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      geocoder.geocode.mockResolvedValue({ lat: 17.4, lng: 78.4 });
      db.corporateAddressRequest.create.mockImplementation(async ({ data }: any) => ({
        id: 'req-geo',
        ...data,
      }));

      await service.submitAddressRequest('user-emp-1', { addressText: 'Somewhere, Hyderabad' });

      expect(geocoder.geocode).toHaveBeenCalledWith('Somewhere, Hyderabad');
      const createData = db.corporateAddressRequest.create.mock.calls[0][0].data;
      expect(Number(createData.latitude)).toBeCloseTo(17.4);
      expect(createData.h3Res8Index).toBeTruthy();
    });

    it('rejects invalid submissions', async () => {
      await expect(
        service.submitAddressRequest('user-emp-1', { addressText: '   ' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.submitAddressRequest('user-emp-1', {
          addressText: 'Valid',
          latitude: 200,
          longitude: 78,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('scopes history to the authenticated employee only', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateAddressRequest.findMany.mockResolvedValue([]);

      await service.listMyAddressRequests('user-emp-1');

      expect(db.corporateAddressRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { employeeId: 'emp-1', tenantId: 'tenant-1' },
        }),
      );
    });
  });

  describe('manager approval', () => {
    it('approves a PENDING request and updates the default location in one transaction', async () => {
      db.corporateAddressRequest.findFirst.mockResolvedValue(pendingRequest);
      db.corporateAddressRequest.updateMany.mockResolvedValue({ count: 1 });
      db.corporateAddressRequest.findUnique.mockResolvedValue({
        ...pendingRequest,
        status: 'APPROVED',
        decidedById: 'mgr-1',
        decidedAt: new Date(),
      });

      const result = await service.approveAddressRequest('tenant-1', 'req-1', 'mgr-1');

      expect(db.$transaction).toHaveBeenCalled();
      expect(db.corporateAddressRequest.updateMany).toHaveBeenCalledWith({
        where: { id: 'req-1', tenantId: 'tenant-1', status: 'PENDING' },
        data: expect.objectContaining({
          status: 'APPROVED',
          decidedById: 'mgr-1',
        }),
      });
      // Rule 2: the existing default location is updated with the approved address.
      expect(db.corporateEmployeeLocation.update).toHaveBeenCalledWith({
        where: { id: 'loc-1' },
        data: expect.objectContaining({
          addressText: 'Miyapur, Hyderabad',
          landmark: 'Near Mindspace',
        }),
      });
      expect(result.status).toBe('APPROVED');
      expect(result.decidedById).toBe('mgr-1');
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'user-emp-1',
        expect.objectContaining({
          actionUrl: '/address-requests?requestId=req-1',
          data: {
            kind: 'address-request',
            requestId: 'req-1',
            status: 'APPROVED',
          },
        }),
      );
    });

    it('rejects a second decision on an already-decided request', async () => {
      db.corporateAddressRequest.findFirst.mockResolvedValue({
        ...pendingRequest,
        status: 'APPROVED',
      });

      await expect(
        service.approveAddressRequest('tenant-1', 'req-1', 'mgr-1'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it('rolls back when the conditional claim loses a concurrent race', async () => {
      db.corporateAddressRequest.findFirst.mockResolvedValue(pendingRequest);
      db.corporateAddressRequest.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.approveAddressRequest('tenant-1', 'req-1', 'mgr-1'),
      ).rejects.toBeInstanceOf(ConflictException);
      // Location must not be touched when the claim fails.
      expect(db.corporateEmployeeLocation.update).not.toHaveBeenCalled();
      expect(db.corporateEmployeeLocation.create).not.toHaveBeenCalled();
    });

    it('returns 404 for requests outside the tenant', async () => {
      db.corporateAddressRequest.findFirst.mockResolvedValue(null);

      await expect(
        service.approveAddressRequest('tenant-other', 'req-1', 'mgr-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('enforces office scope for scoped managers', async () => {
      db.corporateAddressRequest.findFirst.mockResolvedValue(pendingRequest);

      await expect(
        service.approveAddressRequest('tenant-1', 'req-1', 'mgr-1', ['office-9']),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('manager rejection', () => {
    it('rejects a PENDING request, stores the reason, and never touches the location', async () => {
      db.corporateAddressRequest.findFirst.mockResolvedValue(pendingRequest);
      db.corporateAddressRequest.updateMany.mockResolvedValue({ count: 1 });
      db.corporateAddressRequest.findUnique.mockResolvedValue({
        ...pendingRequest,
        status: 'REJECTED',
        decidedById: 'mgr-1',
        rejectionReason: 'Address could not be verified',
      });

      const result = await service.rejectAddressRequest(
        'tenant-1',
        'req-1',
        'mgr-1',
        { rejectionReason: 'Address could not be verified' },
      );

      expect(db.corporateAddressRequest.updateMany).toHaveBeenCalledWith({
        where: { id: 'req-1', tenantId: 'tenant-1', status: 'PENDING' },
        data: expect.objectContaining({
          status: 'REJECTED',
          decidedById: 'mgr-1',
          rejectionReason: 'Address could not be verified',
        }),
      });
      expect(db.corporateEmployeeLocation.update).not.toHaveBeenCalled();
      expect(db.corporateEmployeeLocation.create).not.toHaveBeenCalled();
      expect(result.status).toBe('REJECTED');
      expect(result.rejectionReason).toBe('Address could not be verified');
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'user-emp-1',
        expect.objectContaining({
          actionUrl: '/address-requests?requestId=req-1',
          data: {
            kind: 'address-request',
            requestId: 'req-1',
            status: 'REJECTED',
          },
        }),
      );
    });
  });

  describe('tenant listing', () => {
    it('filters by tenant, status and office scope', async () => {
      db.corporateAddressRequest.count.mockResolvedValue(0);
      db.corporateAddressRequest.findMany.mockResolvedValue([]);

      await service.listTenantAddressRequests('tenant-1', {
        status: 'pending',
        officeScope: ['office-1'],
        page: 1,
        limit: 10,
      });

      const where = db.corporateAddressRequest.findMany.mock.calls[0][0].where;
      expect(where.tenantId).toBe('tenant-1');
      expect(where.status).toBe('PENDING');
      expect(where.employee.officeId).toEqual({ in: ['office-1'] });
    });

    it('rejects invalid status filters', async () => {
      await expect(
        service.listTenantAddressRequests('tenant-1', { status: 'BOGUS' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
