import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { RequirementStatus, TripAddressUpdateQuoteDto, TripStatus, UserRole } from '@adhocx/contracts';
import { CorporateCustomBookingsService } from '../src/domains/corporate/bookings/corporate-custom-bookings.service';
import { DistancePricingService } from '../src/modules/pricing/distance-pricing.service';
import { RequirementsService } from '../src/modules/requirements/requirements.service';
import { computeTripGeofenceStatus } from '../src/modules/trips/trip-geofence.util';
import {
  CancelCorporateBookingDto,
  CorporateBookingQueryDto,
  CorporateCustomBookingQuoteDto,
  CreateCorporateBookingsDto,
} from '../src/domains/corporate/bookings/corporate-custom-bookings.types';

describe('Corporate Custom Bookings & Postpaid Guardrails', () => {
  describe('custom booking list filters', () => {
    it('counts the same booking categories used by the summary filter cards', async () => {
      const db: any = {
        requirement: {
          findMany: jest.fn().mockResolvedValue([
            { status: RequirementStatus.POSTED, quantity: 2, assignedQuantity: 0, totalAmount: 300 },
            { status: RequirementStatus.PARTIALLY_FULFILLED, quantity: 2, assignedQuantity: 1, totalAmount: 400 },
            { status: RequirementStatus.COMPLETED, quantity: 1, assignedQuantity: 1, totalAmount: 200 },
            { status: RequirementStatus.CANCELLED, quantity: 1, assignedQuantity: 0, totalAmount: 100 },
          ]),
        },
      };
      const service = new CorporateCustomBookingsService(db, {} as any, {} as any, {} as any);

      await expect(service.getSummary('tenant-1')).resolves.toMatchObject({
        totalBookings: 4,
        assignedBookings: 2,
        unassignedBookings: 2,
        completed: 1,
        cancelled: 1,
      });
    });

    it.each([
      ['ASSIGNED', { assignedQuantity: { gt: 0 } }],
      ['UNASSIGNED', { assignedQuantity: 0 }],
      ['COMPLETED', { status: { in: [RequirementStatus.FULFILLED, RequirementStatus.COMPLETED] } }],
      ['CANCELLED', { status: RequirementStatus.CANCELLED }],
    ])('maps %s to the corresponding booking query', async (status, filter) => {
      const db: any = {
        requirement: {
          count: jest.fn().mockResolvedValue(0),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const service = new CorporateCustomBookingsService(db, {} as any, {} as any, {} as any);

      await service.listBookings('tenant-1', { status } as CorporateBookingQueryDto);

      expect(db.requirement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { corporateTenantId: 'tenant-1', ...filter },
        }),
      );
    });

    it('combines manager team scope with search instead of replacing either filter', async () => {
      const db: any = {
        corporateEmployee: {
          findMany: jest.fn().mockResolvedValue([{ id: 'report-1' }]),
        },
        requirement: {
          count: jest.fn().mockResolvedValue(0),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const service = new CorporateCustomBookingsService(db, {} as any, {} as any, {} as any);

      await service.listBookings(
        'tenant-1',
        { search: 'airport' } as CorporateBookingQueryDto,
        'manager-1',
      );

      expect(db.requirement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            corporateTenantId: 'tenant-1',
            OR: [
              { riderEmployeeId: { in: ['report-1'] } },
              {
                customBookingItinerary: {
                  path: ['passengers'],
                  array_contains: [{ id: 'report-1' }],
                },
              },
            ],
            AND: [
              {
                OR: [
                  { pickupAddress: { contains: 'airport', mode: 'insensitive' } },
                  { dropAddress: { contains: 'airport', mode: 'insensitive' } },
                  { notes: { contains: 'airport', mode: 'insensitive' } },
                ],
              },
            ],
          },
        }),
      );
    });

    it('intersects manager-owned employees with their assigned office scope', async () => {
      const db: any = {
        corporateEmployee: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        requirement: {
          count: jest.fn().mockResolvedValue(0),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const service = new CorporateCustomBookingsService(db, {} as any, {} as any, {} as any);

      await service.listBookings(
        'tenant-1',
        {} as CorporateBookingQueryDto,
        'manager-1',
        ['office-a'],
      );

      expect(db.corporateEmployee.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          managerUserId: 'manager-1',
          officeId: { in: ['office-a'] },
        },
        select: { id: true },
      });
      expect(db.requirement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { corporateTenantId: 'tenant-1', id: { in: [] } } }),
      );
    });
  });

  describe('ValidationPipe compatibility with CorporateAccessGuard tenantId injection', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    });

    const validateBody = (metatype: any, payload: any) =>
      pipe.transform(payload, { type: 'body', metatype } as ArgumentMetadata);

    const validateQuery = (metatype: any, payload: any) =>
      pipe.transform(payload, { type: 'query', metatype } as ArgumentMetadata);

    it('accepts injected tenantId on CorporateCustomBookingQuoteDto, CreateCorporateBookingsDto, CancelCorporateBookingDto, and CorporateBookingQueryDto', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';

      const quoteDto = await validateBody(CorporateCustomBookingQuoteDto, {
        tenantId,
        pickup: { latitude: 17.44, longitude: 78.38, address: 'Hitech City' },
        drop: { latitude: 17.41, longitude: 78.44, address: 'Begumpet' },
        vehicleCategory: 'SEDAN',
      });
      expect(quoteDto.tenantId).toBe(tenantId);

      const createDto = await validateBody(CreateCorporateBookingsDto, {
        tenantId,
        batchName: 'Offsite cabs',
        bookings: [
          {
            vehicleType: 'SEDAN',
            quantity: 1,
            pickupLocation: { latitude: 17.44, longitude: 78.38, address: 'Hitech City' },
            dropLocation: { latitude: 17.41, longitude: 78.44, address: 'Begumpet' },
            reportingTime: new Date().toISOString(),
          },
        ],
      });
      expect(createDto.tenantId).toBe(tenantId);

      const cancelDto = await validateBody(CancelCorporateBookingDto, {
        tenantId,
        reason: 'Schedule changed',
      });
      expect(cancelDto.tenantId).toBe(tenantId);

      const queryDto = await validateQuery(CorporateBookingQueryDto, {
        tenantId,
        status: 'ACTIVE',
        page: '1',
        limit: '20',
      });
      expect(queryDto.tenantId).toBe(tenantId);
      expect(queryDto.page).toBe(1);
    });
  });

  describe('Postpaid corporate bookings skip prepaid vendor wallet charges', () => {
    it('skips vendor escrow debit/refund when amending addresses on a corporateTenantId requirement', async () => {
      const reqId = '22222222-2222-4222-8222-222222222222';
      const db: any = {
        vendor: {
          findUnique: jest.fn().mockResolvedValue({ id: 'ven-corp', userId: 'u-corp', escrowBalance: 0 }),
          updateMany: jest.fn(),
          update: jest.fn(),
        },
        requirement: {
          findUnique: jest.fn().mockResolvedValue({
            id: reqId,
            vendorId: 'ven-corp',
            corporateTenantId: 'ten-1',
            status: 'DISPATCHING',
            quantity: 1,
            assignedQuantity: 0,
            ratePerVehicle: 500,
            totalAmount: 500,
            pickupAddress: 'Old Pickup',
            pickupLat: 17.44,
            pickupLng: 78.38,
            dropAddress: 'Old Drop',
            dropLat: 17.41,
            dropLng: 78.44,
            reportingTime: new Date(Date.now() + 3600_000),
            vehicleType: 'SEDAN',
            vendor: { userId: 'u-corp' },
            pricingSnapshot: {
              hasEscort: false,
              vendorPricePaise: 50000,
            },
            offers: [],
          }),
          update: jest.fn().mockResolvedValue({
            id: reqId,
            vendorId: 'ven-corp',
            vehicleType: 'SEDAN',
            quantity: 1,
            assignedQuantity: 0,
            pickupAddress: 'Old Pickup',
            pickupLat: 17.44,
            pickupLng: 78.38,
            dropAddress: 'RGIA Airport',
            dropLat: 17.24,
            dropLng: 78.43,
            reportingTime: new Date(Date.now() + 3600_000),
            ratePerVehicle: 850,
            totalAmount: 850,
            status: 'DISPATCHING',
            createdAt: new Date(),
            updatedAt: new Date(),
            pricingSnapshot: { vendorPricePaise: 85000 },
          }),
        },
        tripPricingSnapshot: { upsert: jest.fn().mockResolvedValue({}) },
        ledgerEntry: { create: jest.fn() },
        $transaction: jest.fn((cb: any) => cb(db)),
      };
      const distancePricing: Partial<DistancePricingService> = {
        quoteTripRouteAmendment: jest.fn().mockResolvedValue({
          planId: 'plan-1',
          planVersion: 1,
          distanceM: 25000,
          displayedKm: 25,
          routeSummary: 'Outer Ring Rd',
          slabId: 'slab-1',
          vendorPricePaise: 85000,
          driverPayoutPaise: 68000,
          grossSpreadPaise: 17000,
          hasEscort: false,
          escortFarePaise: 0,
        }),
      };
      const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
      const notifications: any = { emitEvent: jest.fn(), send: jest.fn() };
      const dispatchService: any = { dispatchRequirement: jest.fn().mockResolvedValue(undefined) };

      const service = new RequirementsService(
        db,
        dispatchService,
        notifications,
        audit,
        distancePricing as DistancePricingService,
      );

      const preview = (await service.updateRequirementAddresses(
        reqId,
        'u-corp',
        'CORPORATE_ADMIN',
        {
          dropLocation: { latitude: 17.24, longitude: 78.43, address: 'RGIA Airport' },
          previewOnly: true,
        },
      )) as TripAddressUpdateQuoteDto;
      expect(preview.walletDeltaRupees).toBe(0);
      expect(preview.hasSufficientBalance).toBe(true);
      expect(preview.newVendorPriceRupees).toBe(850);

      const applied: any = await service.updateRequirementAddresses(
        reqId,
        'u-corp',
        'CORPORATE_ADMIN',
        {
          dropLocation: { latitude: 17.24, longitude: 78.43, address: 'RGIA Airport' },
          previewOnly: false,
        },
      );
      expect(applied.ratePerVehicle).toBe(850);
      expect(db.vendor.updateMany).not.toHaveBeenCalled();
      expect(db.ledgerEntry.create).not.toHaveBeenCalled();
      expect(db.tripPricingSnapshot.upsert).toHaveBeenCalledTimes(1);
    });

    it('omits prepaid wallet refund estimate for postpaid corporate trips in geofence status', () => {
      const status = computeTripGeofenceStatus(
        {
          status: TripStatus.IN_PROGRESS,
          otpVerifiedAt: new Date(),
          pickupLat: 17.44,
          pickupLng: 78.38,
          dropLat: 17.41,
          dropLng: 78.44,
          requirement: {
            corporateTenantId: 'ten-1',
            ratePerVehicle: 1000,
            totalAmount: 1000,
          },
        },
        { latitude: 17.4401, longitude: 78.3801 },
        UserRole.VENDOR,
      );
      expect(status.canVendorCancelPostOtp).toBe(true);
      expect(status.postOtpCancellationFineInr).toBe(100);
      expect(status.estimatedRefundInr).toBeUndefined();
    });
  });
});
