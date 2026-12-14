import { Test, TestingModule } from '@nestjs/testing';
import {
  FulfillmentMode,
  RequirementStatus,
  TripStatus,
  UserRole,
} from '@adhocx/contracts';
import { RequirementsService } from '../src/modules/requirements/requirements.service';
import { TripsService } from '../src/modules/trips/trips.service';
import { DatabaseService } from '../src/database/database.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { DispatchService } from '../src/modules/dispatch/dispatch.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { LocationsService } from '../src/modules/locations/locations.service';
import { DistancePricingService } from '../src/modules/pricing/distance-pricing.service';

describe('Phase 13: Requirements Quantity Preservation & Metadata Mapping', () => {
  let requirementsService: RequirementsService;
  let tripsService: TripsService;
  let db: any;

  beforeEach(async () => {
    db = {
      $transaction: jest.fn(async (cb: any) => cb(db)),
      vendor: {
        findUnique: jest.fn().mockResolvedValue({ id: 'vnd-1', userId: 'u-vnd-1' }),
        update: jest.fn().mockResolvedValue({ id: 'vnd-1', escrowBalance: 900 }),
      },
      ledgerEntry: {
        create: jest.fn().mockResolvedValue({}),
      },
      requirement: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn().mockResolvedValue(1),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      trip: {
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
      },
      driver: {
        update: jest.fn().mockResolvedValue({ walletBalance: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      assignment: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      tripEvent: {
        create: jest.fn().mockResolvedValue({}),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    const reqModule: TestingModule = await Test.createTestingModule({
      providers: [
        RequirementsService,
        { provide: DatabaseService, useValue: db },
        { provide: AuditService, useValue: { log: jest.fn() } },
        { provide: DispatchService, useValue: { triggerDispatch: jest.fn() } },
        { provide: NotificationsService, useValue: { sendPushToUser: jest.fn().mockResolvedValue(undefined), emitEvent: jest.fn() } },
        { provide: DistancePricingService, useValue: {} },
      ],
    }).compile();
    requirementsService = reqModule.get<RequirementsService>(RequirementsService);

    const tripsModule: TestingModule = await Test.createTestingModule({
      providers: [
        TripsService,
        { provide: DatabaseService, useValue: db },
        { provide: DispatchService, useValue: { cancelOffersForRequirement: jest.fn().mockResolvedValue(undefined) } },
        { provide: AuditService, useValue: { log: jest.fn().mockResolvedValue(undefined) } },
        { provide: NotificationsService, useValue: { sendPushToUser: jest.fn().mockResolvedValue(undefined), emitEvent: jest.fn() } },
        { provide: LocationsService, useValue: {} },
      ],
    }).compile();
    tripsService = tripsModule.get<TripsService>(TripsService);
  });

  it('mapToDto extracts passengers and selectedRouteDistanceMeters cleanly', async () => {
    db.requirement.findMany.mockResolvedValue([
      {
        id: 'req-1',
        vendorId: 'vnd-1',
        fulfillmentMode: FulfillmentMode.DIRECT_DISPATCH,
        vehicleType: 'SEDAN',
        quantity: 2,
        assignedQuantity: 0,
        pickupLat: 17.4,
        pickupLng: 78.4,
        pickupAddress: 'Office Hub',
        dropLat: 17.5,
        dropLng: 78.5,
        dropAddress: 'Destination',
        reportingTime: new Date('2026-12-20T09:00:00Z'),
        ratePerVehicle: 900,
        totalAmount: 1800,
        status: RequirementStatus.POSTED,
        dispatchWaves: 1,
        notes: 'BatchID: B1 | Group: Shift A | Passengers: 3 | Security Escort: Required',
        pricingSnapshot: { distanceM: 20670, hasEscort: true, escortFarePaise: 15000 },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const result = await requirementsService.getRequirementsByVendor('u-vnd-1', {});
    expect(result.items).toHaveLength(1);
    expect(result.items[0].passengers).toBe(3);
    expect(result.items[0].selectedRouteDistanceMeters).toBe(20670);
    expect(result.items[0].quantity).toBe(2);
    expect(result.items[0].isScheduled).toBe(true);
  });

  it('TripsService.cancelTrip preserves original Requirement.quantity >= 1 when marking CANCELLED', async () => {
    const tripRecord = {
      id: 'trip-1',
      requirementId: 'req-1',
      assignmentId: 'assign-1',
      driverId: 'drv-1',
      vendorId: 'vnd-1',
      status: TripStatus.ASSIGNED,
      driver: { id: 'drv-1', userId: 'u-drv-1', fullName: 'Driver 1', phone: '+919000000001', user: { id: 'u-drv-1' } },
      vendor: { id: 'vnd-1', userId: 'u-vnd-1', organizationName: 'Vendor 1' },
      requirement: {
        id: 'req-1',
        quantity: 1,
        assignedQuantity: 1,
        status: RequirementStatus.FULFILLED,
        ratePerVehicle: 900,
        totalAmount: 900,
        vendor: { id: 'vnd-1', userId: 'u-vnd-1', organizationName: 'Vendor 1', user: { id: 'u-vnd-1' } },
      },
    };
    db.trip.findUnique.mockResolvedValue(tripRecord);
    db.requirement.findUnique.mockResolvedValue({
      id: 'req-1',
      quantity: 1,
      assignedQuantity: 0,
      status: RequirementStatus.FULFILLED,
    });
    db.trip.count.mockResolvedValue(0);

    await tripsService.cancelTrip('trip-1', 'u-vnd-1', UserRole.VENDOR, {
      reason: 'Schedule changed',
    });

    const reqUpdateCall = db.requirement.update.mock.calls.find(
      (call: any[]) => call[0]?.where?.id === 'req-1',
    );
    expect(reqUpdateCall).toBeDefined();
    expect(reqUpdateCall[0].data.status).toBe(RequirementStatus.CANCELLED);
    // Crucial check: quantity is NEVER overwritten or decremented to 0
    expect(reqUpdateCall[0].data.quantity).toBeUndefined();
  });
});
