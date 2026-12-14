import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { TripsService } from '../src/modules/trips/trips.service';
import { DatabaseService } from '../src/database/database.service';
import { DispatchService } from '../src/modules/dispatch/dispatch.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { AuditService } from '../src/modules/audit/audit.service';
import {
  TripStatus,
  RequirementStatus,
  AssignmentStatus,
  DriverAvailability,
  UserRole,
} from '@adhocx/contracts';

describe('TripsService Unit Tests', () => {
  let service: TripsService;
  let db: any;
  let dispatchService: any;
  let notifications: any;
  let audit: any;

  beforeEach(async () => {
    db = {
      trip: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      driver: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      requirement: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      assignment: {
        update: jest.fn(),
      },
      vendor: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'vnd-user-1' }),
      },
      tripEvent: {
        create: jest.fn().mockResolvedValue({ id: 'evt-1' }),
      },
      $transaction: jest.fn(),
    };

    dispatchService = {
      dispatchRequirement: jest.fn().mockResolvedValue({ offersCreated: 1 }),
    };

    notifications = {
      emitEvent: jest.fn(),
      sendPushToUser: jest.fn().mockResolvedValue({ success: true }),
    };

    audit = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TripsService,
        { provide: DatabaseService, useValue: db },
        { provide: DispatchService, useValue: dispatchService },
        { provide: NotificationsService, useValue: notifications },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();

    service = module.get<TripsService>(TripsService);
  });

  it('should mark trip as ARRIVED, send OTP to vendor, and record event', async () => {
    const now = new Date();
    db.trip.findUnique.mockResolvedValue({
      id: 'trip-1',
      driverId: 'drv-1',
      status: TripStatus.ASSIGNED,
      otp: '5678',
      driver: { currentLat: 28.6, currentLng: 77.2, fullName: 'Driver Ram', phone: '+919876543210' },
    });
    db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });

    db.trip.update.mockResolvedValue({
      id: 'trip-1',
      requirementId: 'req-1',
      assignmentId: 'asg-1',
      vendorId: 'vnd-1',
      driverId: 'drv-1',
      vehicleType: 'SEDAN',
      pickupAddress: 'Connaught Place',
      dropAddress: 'Noida',
      reportingTime: now,
      status: TripStatus.ARRIVED,
      otp: '5678',
      driverRate: 1500,
      totalDriverEarnings: 1500,
      createdAt: now,
      updatedAt: now,
      requirement: {
        pickupLat: 28.6,
        pickupLng: 77.2,
        dropLat: 28.5,
        dropLng: 77.3,
        vendor: { phone: '+919999988888', user: {} },
      },
      driver: { fullName: 'Driver Ram', vehiclePlate: 'DL01AB1234' },
    });

    const result = await service.markArrived('trip-1', 'usr-drv-1');

    expect(result.status).toBe(TripStatus.ARRIVED);
    expect(db.tripEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'DRIVER_ARRIVED' }),
      }),
    );
    expect(notifications.emitEvent).toHaveBeenCalledWith(
      'vendor:vnd-1',
      'TRIP_DRIVER_ARRIVED',
      expect.objectContaining({ otp: '5678' }),
    );
  });

  it('lists platform trips for operations with status and pagination filters', async () => {
    db.trip.findMany.mockResolvedValue([]);

    await expect(
      service.getTripsForOperations({
        status: TripStatus.IN_PROGRESS,
        page: 2,
        limit: 10,
      }),
    ).resolves.toEqual([]);

    expect(db.trip.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: TripStatus.IN_PROGRESS },
        skip: 10,
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  it('should start trip with valid OTP and transition status to IN_PROGRESS', async () => {
    const now = new Date();
    db.trip.findUnique.mockResolvedValue({
      id: 'trip-1',
      driverId: 'drv-1',
      status: TripStatus.ARRIVED,
      otp: '1234',
      driver: { id: 'drv-1' },
    });
    db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });
    db.driver.update.mockResolvedValue({ id: 'drv-1' });

    db.trip.update.mockResolvedValue({
      id: 'trip-1',
      requirementId: 'req-1',
      assignmentId: 'asg-1',
      vendorId: 'vnd-1',
      driverId: 'drv-1',
      vehicleType: 'SEDAN',
      pickupAddress: 'Pickup',
      dropAddress: 'Drop',
      reportingTime: now,
      status: TripStatus.IN_PROGRESS,
      startedAt: now,
      driverRate: 1500,
      createdAt: now,
      updatedAt: now,
      requirement: { status: RequirementStatus.FULFILLED },
    });

    const result = await service.startTrip('trip-1', 'usr-drv-1', {
      otp: '1234',
      currentLocation: { latitude: 28.6139, longitude: 77.2090 },
    });

    expect(result.status).toBe(TripStatus.IN_PROGRESS);
    expect(db.tripEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'TRIP_STARTED' }),
      }),
    );
    expect(db.requirement.update).toHaveBeenCalledWith({
      where: { id: 'req-1' },
      data: { status: RequirementStatus.IN_PROGRESS },
    });
    expect(notifications.emitEvent).toHaveBeenCalledWith(
      'vendor:vnd-1',
      'TRIP_STARTED',
      expect.anything(),
    );
  });

  it('should reject starting trip if OTP does not match', async () => {
    db.trip.findUnique.mockResolvedValue({
      id: 'trip-1',
      driverId: 'drv-1',
      status: TripStatus.ARRIVED,
      otp: '4321',
      driver: { id: 'drv-1' },
    });
    db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });

    await expect(
      service.startTrip('trip-1', 'usr-drv-1', {
        otp: '9999',
        currentLocation: { latitude: 28.5, longitude: 77.2 },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject invalid transition (e.g. COMPLETED -> ARRIVED)', async () => {
    db.trip.findUnique.mockResolvedValue({
      id: 'trip-1',
      driverId: 'drv-1',
      status: TripStatus.COMPLETED,
      driver: { id: 'drv-1' },
    });
    db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });

    await expect(service.markArrived('trip-1', 'usr-drv-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should complete trip, compute total earnings, and release driver to AVAILABLE', async () => {
    const now = new Date();
    db.trip.findUnique.mockResolvedValue({
      id: 'trip-1',
      driverId: 'drv-1',
      assignmentId: 'asg-1',
      requirementId: 'req-1',
      driverRate: 1500,
      status: TripStatus.IN_PROGRESS,
      driver: { id: 'drv-1' },
    });
    db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });

    let tx: any;
    db.$transaction.mockImplementation(async (callback: any) => {
      tx = {
        trip: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn().mockResolvedValue({
            id: 'trip-1',
            requirementId: 'req-1',
            assignmentId: 'asg-1',
            vendorId: 'vnd-1',
            driverId: 'drv-1',
            vehicleType: 'SEDAN',
            pickupAddress: 'Pickup',
            dropAddress: 'Drop',
            status: TripStatus.COMPLETED,
            completedAt: now,
            driverRate: 1500,
            tollCharges: 100,
            parkingCharges: 50,
            totalDriverEarnings: 1650,
            createdAt: now,
            updatedAt: now,
          }),
          count: jest.fn().mockResolvedValue(0), // All trips completed
        },
        assignment: {
          update: jest.fn().mockResolvedValue({ id: 'asg-1', status: AssignmentStatus.COMPLETED }),
        },
        driver: {
          update: jest.fn().mockResolvedValue({ id: 'drv-1', availabilityStatus: DriverAvailability.AVAILABLE }),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        requirement: {
          update: jest.fn().mockResolvedValue({ id: 'req-1', status: RequirementStatus.COMPLETED }),
        },
        ledgerEntry: {
          create: jest.fn().mockResolvedValue({ id: 'led-1' }),
        },
      };

      return callback(tx);
    });

    const result = await service.completeTrip('trip-1', 'usr-drv-1', {
      tollCharges: 100,
      parkingCharges: 50,
      currentLocation: { latitude: 28.5355, longitude: 77.3910 },
    });

    expect(result.status).toBe(TripStatus.COMPLETED);
    expect(result.totalDriverEarnings).toBe(1650);
    expect(tx.driver.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ walletBalance: { increment: 1650 } }) }),
    );
    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(1);
    expect(tx.ledgerEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ accountType: 'DRIVER', amount: 1650, referenceType: 'TRIP_EARNINGS' }),
      }),
    );
    expect(db.tripEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'TRIP_COMPLETED' }),
      }),
    );
    expect(notifications.emitEvent).toHaveBeenCalledWith(
      'driver:drv-1',
      'TRIP_COMPLETED',
      expect.objectContaining({ totalEarnings: 1650 }),
    );
  });

  it('cancels pre-start trip without auto-redispatch when driver cancels, refunds vendor, preserves requirement quantity, and notifies vendor', async () => {
    const now = new Date();
    db.trip.findUnique.mockResolvedValue({
      id: 'trip-1',
      driverId: 'drv-1',
      vendorId: 'vnd-1',
      assignmentId: 'asg-1',
      requirementId: 'req-1',
      status: TripStatus.ASSIGNED,
      driver: { id: 'drv-1', userId: 'usr-drv-1' },
      requirement: {
        id: 'req-1',
        quantity: 1,
        assignedQuantity: 1,
        ratePerVehicle: 1800,
        vendor: { id: 'vnd-1', userId: 'usr-vnd-1' },
      },
    });

    let tx: any;
    db.$transaction.mockImplementation(async (callback: any) => {
      tx = {
        trip: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          count: jest.fn().mockResolvedValue(0),
          findUnique: jest.fn().mockResolvedValue({
            id: 'trip-1',
            requirementId: 'req-1',
            assignmentId: 'asg-1',
            vendorId: 'vnd-1',
            driverId: 'drv-1',
            vehicleType: 'SEDAN',
            pickupAddress: 'Pickup',
            dropAddress: 'Drop',
            status: TripStatus.CANCELLED,
            cancelledByRole: UserRole.DRIVER,
            cancellationReason: 'Flat tyre',
            driverRate: 1500,
            totalDriverEarnings: 0,
            createdAt: now,
            updatedAt: now,
          }),
        },
        assignment: {
          update: jest.fn().mockResolvedValue({ id: 'asg-1', status: AssignmentStatus.CANCELLED }),
        },
        driver: {
          update: jest.fn().mockResolvedValue({ id: 'drv-1', availabilityStatus: DriverAvailability.AVAILABLE }),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        vendor: {
          update: jest.fn().mockResolvedValue({ id: 'vnd-1', escrowBalance: 1800 }),
        },
        ledgerEntry: {
          create: jest.fn().mockResolvedValue({ id: 'led-1' }),
        },
        requirement: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn().mockResolvedValue({ id: 'req-1', quantity: 1, assignedQuantity: 0, status: RequirementStatus.FULFILLED }),
          update: jest.fn().mockResolvedValue({ id: 'req-1', quantity: 1, assignedQuantity: 0, status: RequirementStatus.CANCELLED }),
        },
      };
      return callback(tx);
    });

    const result = await service.cancelTrip('trip-1', 'usr-drv-1', UserRole.DRIVER, {
      reason: 'Flat tyre',
    });

    expect(result.status).toBe(TripStatus.CANCELLED);
    expect(tx.requirement.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { assignedQuantity: { decrement: 1 } } }),
    );
    expect(tx.requirement.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: RequirementStatus.CANCELLED }),
      }),
    );
    const reqUpdateData = tx.requirement.update.mock.calls[0][0].data;
    expect(reqUpdateData.quantity).toBeUndefined();
    expect(tx.driver.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ trustScore: { decrement: 5.0 } }) }),
    );
    expect(tx.vendor.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { escrowBalance: { increment: 1800 } } }),
    );
    expect(dispatchService.dispatchRequirement).not.toHaveBeenCalled();
    expect(notifications.sendPushToUser).toHaveBeenCalledWith(
      'usr-vnd-1',
      expect.objectContaining({ title: 'Ride Cancelled by Driver' }),
    );
    expect(db.tripEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'TRIP_CANCELLED' }),
      }),
    );
  });

  it('should report passenger no-show when trip is ARRIVED', async () => {
    const now = new Date();
    db.trip.findUnique.mockResolvedValue({
      id: 'trip-1',
      driverId: 'drv-1',
      assignmentId: 'asg-1',
      requirementId: 'req-1',
      status: TripStatus.ARRIVED,
      driver: { id: 'drv-1' },
    });
    db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });

    db.$transaction.mockImplementation(async (callback: any) => {
      const tx = {
        trip: {
          update: jest.fn().mockResolvedValue({
            id: 'trip-1',
            requirementId: 'req-1',
            assignmentId: 'asg-1',
            vendorId: 'vnd-1',
            driverId: 'drv-1',
            vehicleType: 'SEDAN',
            pickupAddress: 'Pickup',
            dropAddress: 'Drop',
            status: TripStatus.NO_SHOW,
            driverRate: 1500,
            totalDriverEarnings: 0,
            createdAt: now,
            updatedAt: now,
          }),
        },
        assignment: {
          update: jest.fn().mockResolvedValue({ id: 'asg-1' }),
        },
        driver: {
          update: jest.fn().mockResolvedValue({ id: 'drv-1' }),
        },
      };
      return callback(tx);
    });

    const result = await service.reportNoShow('trip-1', 'usr-drv-1');
    expect(result.status).toBe(TripStatus.NO_SHOW);
    expect(db.tripEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'PASSENGER_NO_SHOW' }),
      }),
    );
  });

  describe('corporate zonal completion', () => {
    const now = new Date();
    const zonalTrip = (status: TripStatus) => ({
      id: 'trip-z1',
      driverId: 'drv-1',
      vendorId: 'vnd-1',
      assignmentId: 'asg-1',
      requirementId: 'req-z1',
      vehicleType: 'SUV',
      pickupAddress: 'Kokapet',
      dropAddress: 'Shamirpet',
      driverRate: 1275,
      status,
      createdAt: now,
      updatedAt: now,
      driver: { id: 'drv-1', trustScore: 90 },
      requirement: {
        fulfillmentMode: 'DIRECT_DISPATCH',
        pickupLat: 17.385,
        pickupLng: 78.3245,
        dropLat: 17.604,
        dropLng: 78.5714,
        zonalQuote: {
          hubId: 'KOKAPET',
          zoneId: 'ZONE_1',
          rateVersion: '2026.1',
          hasEscort: true,
          baseFarePaise: 150000,
          escortFarePaise: 50000,
          totalFarePaise: 200000,
          driverFarePaise: 127500,
        },
      },
    });

    let tx: any;
    beforeEach(() => {
      db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });
      tx = {
        trip: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn().mockResolvedValue({ ...zonalTrip(TripStatus.COMPLETED), completedAt: now, totalDriverEarnings: 1275 }),
          count: jest.fn().mockResolvedValue(0),
        },
        assignment: { update: jest.fn() },
        driver: { update: jest.fn().mockResolvedValue({ walletBalance: 1275 }), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        requirement: { update: jest.fn() },
        ledgerEntry: { create: jest.fn() },
      };
      db.$transaction.mockImplementation(async (cb: any) => cb(tx));
    });

    it('Simulation 2 / D AT03: credits the fixed driver quote and books escort payable separately', async () => {
      db.trip.findUnique.mockResolvedValue(zonalTrip(TripStatus.IN_PROGRESS));

      await service.completeTrip('trip-z1', 'usr-drv-1', {
        tollCharges: 150,
        parkingCharges: 40,
        currentLocation: { latitude: 17.604, longitude: 78.5714 },
        accuracyM: 10,
      } as any);

      expect(tx.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ walletBalance: { increment: 1275 } }) }),
      );
      const entries = tx.ledgerEntry.create.mock.calls.map((c: any) => c[0].data);
      expect(entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ accountType: 'DRIVER', amount: 1275 }),
          expect.objectContaining({ accountType: 'ESCORT_PAYABLE', referenceType: 'ZONAL_ESCORT_PAYABLE', amount: 500 }),
        ]),
      );
      expect(entries).not.toContainEqual(expect.objectContaining({ accountType: 'PLATFORM' }));
      // Tolls/parking are recorded as claims for ops approval, never auto-paid on zonal trips.
      expect(tx.trip.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ tollCharges: 0, parkingCharges: 0, totalDriverEarnings: 1275 }) }),
      );
      expect(db.tripEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            metadata: expect.objectContaining({ pendingOpsApproval: { tollCharges: 150, parkingCharges: 40 } }),
          }),
        }),
      );
      // Vendor channel never receives the driver payout.
      const vendorEvent = notifications.emitEvent.mock.calls.find((c: any) => c[0] === 'vendor:vnd-1' && c[1] === 'TRIP_COMPLETED');
      expect(vendorEvent[2].totalEarnings).toBeUndefined();
    });

    it('D AT07: a concurrent duplicate completion does not credit twice', async () => {
      db.trip.findUnique
        .mockResolvedValueOnce(zonalTrip(TripStatus.IN_PROGRESS))
        .mockResolvedValueOnce({ ...zonalTrip(TripStatus.COMPLETED), completedAt: now });
      tx.trip.updateMany.mockResolvedValue({ count: 0 });

      const result = await service.completeTrip('trip-z1', 'usr-drv-1', {
        currentLocation: { latitude: 17.604, longitude: 78.5714 },
        accuracyM: 10,
      } as any);

      expect(result.status).toBe(TripStatus.COMPLETED);
      expect(tx.driver.update).not.toHaveBeenCalled();
      expect(tx.ledgerEntry.create).not.toHaveBeenCalled();
    });

    it('D AT07: a retried completion of an already completed trip is a no-op', async () => {
      db.trip.findUnique.mockResolvedValue({ ...zonalTrip(TripStatus.COMPLETED), completedAt: now });

      const result = await service.completeTrip('trip-z1', 'usr-drv-1', {} as any);

      expect(result.status).toBe(TripStatus.COMPLETED);
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it('distance pricing trip with escort credits driver slab payout, platform spread, and ESCORT_PAYABLE separately', async () => {
      const distanceTrip = {
        id: 'trip-d1',
        requirementId: 'req-d1',
        assignmentId: 'asg-d1',
        vendorId: 'vnd-1',
        driverId: 'drv-1',
        vehicleType: 'SEDAN',
        pickupAddress: 'HITEC City',
        dropAddress: 'Charminar',
        reportingTime: now,
        startedAt: now,
        status: TripStatus.IN_PROGRESS,
        driverRate: 1200,
        createdAt: now,
        updatedAt: now,
        pricingSnapshot: {
          distanceM: 22400,
          planVersion: '1',
          vendorPricePaise: 180000,
          driverPayoutPaise: 120000,
          grossSpreadPaise: 30000,
          hasEscort: true,
          escortFarePaise: 30000,
        },
        requirement: {
          id: 'req-d1',
          vendorId: 'vnd-1',
          ratePerVehicle: 1800,
          pricingSnapshot: null,
          zonalQuote: null,
          vendor: { userId: 'usr-vnd-1', organizationName: 'Acme Corp' },
        },
        driver: { id: 'drv-1', userId: 'usr-drv-1', fullName: 'Ram', user: { fullName: 'Ram' } },
      };
      db.trip.findUnique.mockResolvedValue(distanceTrip);
      tx.trip.findUnique.mockResolvedValue({ ...distanceTrip, status: TripStatus.COMPLETED, completedAt: now, totalDriverEarnings: 1200 });

      await service.completeTrip('trip-d1', 'usr-drv-1', {} as any);

      expect(tx.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ walletBalance: { increment: 1200 } }) }),
      );
      const entries = tx.ledgerEntry.create.mock.calls.map((c: any) => c[0].data);
      expect(entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ accountType: 'DRIVER', amount: 1200 }),
          expect.objectContaining({ accountType: 'PLATFORM', referenceType: 'DISTANCE_PLATFORM_SPREAD', amount: 300 }),
          expect.objectContaining({ accountType: 'ESCORT_PAYABLE', referenceType: 'DISTANCE_ESCORT_PAYABLE', amount: 300 }),
        ]),
      );
    });
  });

  describe('100m geofence, post-OTP cancel rules & chat push', () => {
    it('blocks markArrived when driver is > 100m away from pickup and succeeds within <= 100m', async () => {
      db.trip.findUnique.mockResolvedValue({
        id: 'trip-geo-1',
        driverId: 'drv-1',
        vendorId: 'vnd-1',
        status: TripStatus.ASSIGNED,
        otp: '4321',
        reportingTime: new Date(),
        driver: { id: 'drv-1', userId: 'usr-drv-1', fullName: 'Driver Ram', currentLat: 28.6139, currentLng: 77.209 },
        requirement: {
          pickupLat: 28.6139,
          pickupLng: 77.209,
          dropLat: 28.5355,
          dropLng: 77.391,
          vendor: { userId: 'usr-vnd-1' },
        },
      });
      db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });

      // ~222m north of pickup -> rejected
      await expect(
        service.markArrived('trip-geo-1', 'usr-drv-1', {
          currentLocation: { latitude: 28.6159, longitude: 77.209 },
          accuracyM: 10,
        }),
      ).rejects.toThrow(BadRequestException);

      db.trip.update.mockResolvedValue({
        id: 'trip-geo-1',
        requirementId: 'req-1',
        assignmentId: 'asg-1',
        vendorId: 'vnd-1',
        driverId: 'drv-1',
        vehicleType: 'SEDAN',
        pickupAddress: 'CP',
        dropAddress: 'Noida',
        reportingTime: new Date(),
        status: TripStatus.ARRIVED,
        otp: '4321',
        driverRate: 1000,
        createdAt: new Date(),
        updatedAt: new Date(),
        driver: { id: 'drv-1', fullName: 'Driver Ram', vehiclePlate: 'DL01AB1234' },
        requirement: { pickupLat: 28.6139, pickupLng: 77.209, dropLat: 28.5355, dropLng: 77.391, vendor: { userId: 'usr-vnd-1' } },
      });

      // ~55m north of pickup -> accepted
      const res = await service.markArrived('trip-geo-1', 'usr-drv-1', {
        currentLocation: { latitude: 28.6144, longitude: 77.209 },
        accuracyM: 10,
      });
      expect(res.status).toBe(TripStatus.ARRIVED);
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'usr-vnd-1',
        expect.objectContaining({ title: expect.stringContaining('Arrived') }),
      );
    });

    it('blocks completeTrip when driver is > 100m away from destination', async () => {
      db.trip.findUnique.mockResolvedValue({
        id: 'trip-geo-2',
        driverId: 'drv-1',
        status: TripStatus.IN_PROGRESS,
        driver: { id: 'drv-1', userId: 'usr-drv-1' },
        requirement: { pickupLat: 28.6139, pickupLng: 77.209, dropLat: 28.5355, dropLng: 77.391 },
      });
      db.driver.findUnique.mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1' });

      await expect(
        service.completeTrip('trip-geo-2', 'usr-drv-1', {
          currentLocation: { latitude: 28.5385, longitude: 77.391 },
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('strictly forbids DRIVER cancellation after OTP verification (IN_PROGRESS)', async () => {
      db.trip.findUnique.mockResolvedValue({
        id: 'trip-post-1',
        driverId: 'drv-1',
        status: TripStatus.IN_PROGRESS,
        driver: { id: 'drv-1', userId: 'usr-drv-1' },
        requirement: { vendor: { userId: 'usr-vnd-1' } },
      });

      await expect(
        service.cancelTrip('trip-post-1', 'usr-drv-1', UserRole.DRIVER, { reason: 'Changed mind' }),
      ).rejects.toThrow('Drivers cannot cancel a ride after OTP verification.');
    });

    it('allows VENDOR post-OTP cancellation <= 100m of pickup with ₹100 fine + ₹900 wallet refund, and blocks > 100m', async () => {
      const baseTrip = {
        id: 'trip-post-2',
        requirementId: 'req-2',
        assignmentId: 'asg-2',
        vendorId: 'vnd-1',
        driverId: 'drv-1',
        vehicleType: 'SEDAN',
        pickupAddress: 'Pickup',
        dropAddress: 'Drop',
        reportingTime: new Date(),
        status: TripStatus.IN_PROGRESS,
        driverRate: 750,
        createdAt: new Date(),
        updatedAt: new Date(),
        pricingSnapshot: { vendorPricePaise: 100000, driverPayoutPaise: 75000 },
        requirement: {
          id: 'req-2',
          quantity: 1,
          assignedQuantity: 1,
          ratePerVehicle: 1000,
          pickupLat: 17.44,
          pickupLng: 78.38,
          dropLat: 17.36,
          dropLng: 78.47,
          status: RequirementStatus.IN_PROGRESS,
          vendor: { id: 'vnd-1', userId: 'usr-vnd-1' },
        },
        driver: {
          id: 'drv-1',
          userId: 'usr-drv-1',
          fleetId: null,
          currentLat: 17.4404, // ~44m from pickup
          currentLng: 78.38,
          lastLocationAt: new Date(),
        },
      };

      // Case 1: > 100m away -> rejected
      db.trip.findUnique.mockResolvedValueOnce({
        ...baseTrip,
        driver: { ...baseTrip.driver, currentLat: 17.442, currentLng: 78.38 }, // ~222m away
      });
      db.trip.updateMany = jest.fn().mockResolvedValue({ count: 1 });
      await expect(
        service.cancelTrip('trip-post-2', 'usr-vnd-1', UserRole.VENDOR, { reason: 'Cancel test' }),
      ).rejects.toThrow(BadRequestException);

      // Case 2: <= 100m away -> ₹100 fine (₹50 driver share + ₹50 platform) + ₹900 vendor refund
      db.trip.findUnique.mockResolvedValueOnce(baseTrip);
      let tx: any;
      db.$transaction.mockImplementation(async (cb: any) => {
        tx = {
          trip: {
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            findUnique: jest.fn().mockResolvedValue({
              ...baseTrip,
              status: TripStatus.CANCELLED,
              cancellationFineAmount: 100,
              cancellationRefundAmount: 900,
              cancelledByRole: UserRole.VENDOR,
            }),
            count: jest.fn().mockResolvedValue(0),
          },
          assignment: { update: jest.fn() },
          driver: { update: jest.fn().mockResolvedValue({ id: 'drv-1', walletBalance: 50 }), updateMany: jest.fn() },
          vendor: {
            update: jest.fn().mockResolvedValue({ id: 'vnd-1', escrowBalance: 900 }),
            findUnique: jest.fn().mockResolvedValue({ id: 'vnd-1', escrowBalance: 900 }),
          },
          ledgerEntry: { create: jest.fn() },
          requirement: {
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            findUnique: jest.fn().mockResolvedValue({ id: 'req-2', quantity: 1, assignedQuantity: 0, status: RequirementStatus.IN_PROGRESS }),
            update: jest.fn(),
          },
        };
        return cb(tx);
      });

      const res = await service.cancelTrip('trip-post-2', 'usr-vnd-1', UserRole.VENDOR, { reason: 'No longer needed' });
      expect(res.status).toBe(TripStatus.CANCELLED);
      expect(tx.vendor.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { escrowBalance: { increment: 900 } } }),
      );
      expect(tx.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ walletBalance: { increment: 50 } }) }),
      );
      const ledgerRefs = tx.ledgerEntry.create.mock.calls.map((c: any) => c[0].data);
      expect(ledgerRefs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ accountType: 'VENDOR', amount: 900, referenceType: 'TRIP_POST_OTP_CANCEL_REFUND' }),
          expect.objectContaining({ accountType: 'VENDOR', entryType: 'DEBIT', amount: 100, referenceType: 'TRIP_CANCELLATION_FINE' }),
          expect.objectContaining({ accountType: 'DRIVER', amount: 50, referenceType: 'DRIVER_CANCEL_COMPENSATION' }),
        ]),
      );
    });

    it('emits TRIP_CHAT_MESSAGE directly on user recipient SSE channel and triggers push', async () => {
      db.trip.findUnique.mockResolvedValue({
        id: 'trip-chat-1',
        vendorId: 'vnd-1',
        driverId: 'drv-1',
        driver: { userId: 'usr-drv-1', fullName: 'Driver Ram' },
        requirement: { vendor: { userId: 'usr-vnd-1', fullName: 'Acme Admin' } },
      });
      db.user = { findUnique: jest.fn().mockResolvedValue({ fullName: 'Acme Admin' }) };
      db.tripEvent.create.mockResolvedValueOnce({ id: 'evt-chat-1', createdAt: new Date() });

      await service.sendTripMessage('trip-chat-1', 'usr-vnd-1', UserRole.VENDOR, 'I am at Gate 2');

      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'user:usr-drv-1',
        'TRIP_CHAT_MESSAGE',
        expect.objectContaining({ tripId: 'trip-chat-1', text: 'I am at Gate 2' }),
      );
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'usr-drv-1',
        expect.objectContaining({
          saveInApp: true,
          actionUrl: '/trips/trip-chat-1/chat',
          data: expect.objectContaining({ type: 'TRIP_CHAT_MESSAGE', tripId: 'trip-chat-1' }),
        }),
      );
    });
  });
});
