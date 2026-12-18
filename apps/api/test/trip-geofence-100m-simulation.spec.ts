import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { TripStatus, RequirementStatus, UserRole } from '@adhocx/contracts';
import { TripGeofenceMonitorService } from '../src/modules/trips/trip-geofence-monitor.service';
import { TripsService } from '../src/modules/trips/trips.service';
import { DatabaseService } from '../src/database/database.service';
import { DispatchService } from '../src/modules/dispatch/dispatch.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { DistancePricingService } from '../src/modules/pricing/distance-pricing.service';
import { haversineMeters } from '../src/modules/trips/trip-geofence.util';

/**
 * Full operational simulation of:
 * 1. Dedicated TripGeofenceMonitorService tracking job across GPS approaches with 100m threshold & jitter dedup
 * 2. Bidirectional once-per-threshold notifications (Pickup <=100m -> Driver & Vendor; Drop <=100m -> Driver & Vendor)
 * 3. Strict 100m pickup/drop server enforcement on markArrived & completeTrip
 * 4. Post-OTP cancel radius lock after crossing >100m vs ₹100 fine inside <=100m
 * 5. Vendor address amendment dynamic re-pricing + wallet debit/refund deltas
 */
describe('100m Geofence, Tracking Job & Address Re-Pricing Simulation', () => {
  it('compares unrounded distance at the exact 100m boundary', () => {
    const lat = PICKUP.lat;
    let low = 0;
    let high = 0.0015;
    for (let i = 0; i < 50; i++) {
      const mid = (low + high) / 2;
      if (haversineMeters(lat, PICKUP.lng, lat + mid, PICKUP.lng) <= 100) low = mid;
      else high = mid;
    }
    const at100 = lat + low;
    const at99_99 = lat + low - 0.0000001;
    const at100_01 = lat + high + 0.0000001;

    expect(haversineMeters(lat, PICKUP.lng, at99_99, PICKUP.lng)).toBeLessThanOrEqual(100);
    expect(haversineMeters(lat, PICKUP.lng, at100, PICKUP.lng)).toBeLessThanOrEqual(100);
    expect(haversineMeters(lat, PICKUP.lng, at100_01, PICKUP.lng)).toBeGreaterThan(100);
  });
  let monitor: TripGeofenceMonitorService;
  let tripsService: TripsService;
  let notifications: any;
  let pricingMock: any;
  let dbState: {
    trip: any;
    driver: any;
    vendor: any;
    requirement: any;
    events: any[];
    ledger: any[];
    snapshot: any;
  };
  let dbMock: any;

  // Pickup at HITEC City, Hyderabad; Drop at Banjara Hills (~9km east)
  const PICKUP = { lat: 17.4435, lng: 78.3772 };
  const DROP = { lat: 17.4156, lng: 78.4347 };

  const offsetNorthMeters = (baseLat: number, metersNorth: number) => baseLat + metersNorth / 111111;

  beforeEach(async () => {
    dbState = {
      driver: {
        id: 'drv-sim-1',
        userId: 'usr-drv-sim-1',
        fullName: 'Vikram Singh',
        vehiclePlate: 'TS09UB1234',
        vehicleType: 'SEDAN',
        fleetId: null,
        walletBalance: 0,
        trustScore: 95,
        currentLat: offsetNorthMeters(PICKUP.lat, 300),
        currentLng: PICKUP.lng,
        lastLocationAt: new Date(),
      },
      vendor: {
        id: 'vnd-sim-1',
        userId: 'usr-vnd-sim-1',
        escrowBalance: 2000,
      },
      requirement: {
        id: 'req-sim-1',
        vendorId: 'vnd-sim-1',
        vehicleType: 'SEDAN',
        quantity: 1,
        assignedQuantity: 1,
        pickupLat: PICKUP.lat,
        pickupLng: PICKUP.lng,
        pickupAddress: 'Mindspace Gate 1, HITEC City',
        dropLat: DROP.lat,
        dropLng: DROP.lng,
        dropAddress: 'Road No 12, Banjara Hills',
        ratePerVehicle: 1000,
        totalAmount: 1000,
        status: RequirementStatus.FULFILLED,
        vendor: { id: 'vnd-sim-1', userId: 'usr-vnd-sim-1', fullName: 'TechCorp Desk', phone: '+919999999999' },
      },
      snapshot: {
        id: 'snap-sim-1',
        tripId: 'trip-sim-1',
        planId: 'plan-1',
        planVersion: 'v1',
        slabId: 'slab-10km',
        distanceM: 9000,
        vendorPricePaise: 100000,
        driverPayoutPaise: 80000,
        grossSpreadPaise: 20000,
        hasEscort: false,
        escortFarePaise: 0,
      },
      trip: {
        id: 'trip-sim-1',
        requirementId: 'req-sim-1',
        assignmentId: 'asg-sim-1',
        vendorId: 'vnd-sim-1',
        driverId: 'drv-sim-1',
        vehicleType: 'SEDAN',
        pickupAddress: 'Mindspace Gate 1, HITEC City',
        dropAddress: 'Road No 12, Banjara Hills',
        pickupLat: PICKUP.lat,
        pickupLng: PICKUP.lng,
        dropLat: DROP.lat,
        dropLng: DROP.lng,
        pickupProximityNotifiedAt: null,
        dropProximityNotifiedAt: null,
        postOtpLeftPickupRadiusAt: null,
        reportingTime: new Date(),
        status: TripStatus.ASSIGNED,
        otp: '5678',
        driverRate: 800,
        totalDriverEarnings: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      events: [],
      ledger: [],
    };

    const hydrateTrip = () => ({
      ...dbState.trip,
      driver: dbState.driver,
      pricingSnapshot: dbState.snapshot,
      events: dbState.events,
      requirement: {
        ...dbState.requirement,
        pricingSnapshot: dbState.snapshot,
        vendor: dbState.vendor.userId ? { ...dbState.vendor, user: { fullName: 'TechCorp Desk' } } : undefined,
      },
    });

    dbMock = {
      trip: {
        findMany: jest.fn(async () => [hydrateTrip()]),
        findUnique: jest.fn(async () => hydrateTrip()),
        findUniqueOrThrow: jest.fn(async () => hydrateTrip()),
        count: jest.fn(async () => 0),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (where.pickupProximityNotifiedAt === null && dbState.trip.pickupProximityNotifiedAt !== null) return { count: 0 };
          if (where.dropProximityNotifiedAt === null && dbState.trip.dropProximityNotifiedAt !== null) return { count: 0 };
          if (where.postOtpLeftPickupRadiusAt === null && dbState.trip.postOtpLeftPickupRadiusAt !== null) return { count: 0 };
          if (where.status && dbState.trip.status !== where.status) return { count: 0 };
          Object.assign(dbState.trip, data);
          return { count: 1 };
        }),
        update: jest.fn(async ({ data }: any) => {
          Object.assign(dbState.trip, data);
          return hydrateTrip();
        }),
      },
      driver: {
        findUnique: jest.fn(async () => dbState.driver),
        update: jest.fn(async ({ data }: any) => {
          if (data.walletBalance?.increment) dbState.driver.walletBalance += data.walletBalance.increment;
          if (data.currentLat !== undefined) dbState.driver.currentLat = data.currentLat;
          if (data.currentLng !== undefined) dbState.driver.currentLng = data.currentLng;
          if (data.lastLocationAt !== undefined) dbState.driver.lastLocationAt = data.lastLocationAt;
          if (data.availabilityStatus !== undefined) dbState.driver.availabilityStatus = data.availabilityStatus;
          if (data.totalTrips?.increment) dbState.driver.totalTrips = (dbState.driver.totalTrips ?? 0) + data.totalTrips.increment;
          return dbState.driver;
        }),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      vendor: {
        findUnique: jest.fn(async () => dbState.vendor),
        findUniqueOrThrow: jest.fn(async () => dbState.vendor),
        update: jest.fn(async ({ data }: any) => {
          if (data.escrowBalance?.increment) dbState.vendor.escrowBalance += data.escrowBalance.increment;
          return dbState.vendor;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (where.escrowBalance?.gte !== undefined && dbState.vendor.escrowBalance < where.escrowBalance.gte) {
            return { count: 0 };
          }
          if (data.escrowBalance?.decrement) dbState.vendor.escrowBalance -= data.escrowBalance.decrement;
          return { count: 1 };
        }),
      },
      requirement: {
        findUnique: jest.fn(async () => dbState.requirement),
        update: jest.fn(async ({ data }: any) => {
          const { totalAmount, assignedQuantity, ...rest } = data ?? {};
          Object.assign(dbState.requirement, rest);
          if (totalAmount !== undefined) {
            if (typeof totalAmount === 'object' && totalAmount !== null) {
              if (totalAmount.increment) dbState.requirement.totalAmount += Number(totalAmount.increment);
              if (totalAmount.decrement) dbState.requirement.totalAmount -= Number(totalAmount.decrement);
            } else {
              dbState.requirement.totalAmount = Number(totalAmount);
            }
          }
          if (assignedQuantity !== undefined) {
            if (typeof assignedQuantity === 'object' && assignedQuantity !== null) {
              if (assignedQuantity.increment) dbState.requirement.assignedQuantity += Number(assignedQuantity.increment);
              if (assignedQuantity.decrement) dbState.requirement.assignedQuantity -= Number(assignedQuantity.decrement);
            } else {
              dbState.requirement.assignedQuantity = Number(assignedQuantity);
            }
          }
          return dbState.requirement;
        }),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      assignment: { update: jest.fn() },
      tripPricingSnapshot: {
        upsert: jest.fn(async ({ create, update }: any) => {
          dbState.snapshot = { ...dbState.snapshot, ...(update ?? create) };
          return dbState.snapshot;
        }),
      },
      tripEvent: {
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `evt-${dbState.events.length + 1}`, createdAt: new Date(), ...data };
          dbState.events.push(row);
          return row;
        }),
      },
      ledgerEntry: {
        create: jest.fn(async ({ data }: any) => {
          dbState.ledger.push(data);
          return data;
        }),
      },
      $transaction: jest.fn(async (cb: any) => cb(dbMock)),
    };

    notifications = {
      emitEvent: jest.fn(),
      sendPushToUser: jest.fn().mockResolvedValue({ success: true }),
    };

    pricingMock = {
      quoteTripRouteAmendment: jest.fn(async ({ drop }: any) => {
        const isExtendedDrop = Number(drop.latitude) > DROP.lat + 0.02;
        return isExtendedDrop
          ? {
              planId: 'plan-1',
              planVersion: 'v1',
              slabId: 'slab-20km',
              distanceM: 18500,
              displayedKm: 18.5,
              routeSummary: 'via PVNR Expy',
              vendorPricePaise: 140000, // ₹1400 (+₹400 wallet debit)
              driverPayoutPaise: 112000,
              escortFarePaise: 0,
              grossSpreadPaise: 28000,
              hasEscort: false,
              isPeak: false,
            }
          : {
              planId: 'plan-1',
              planVersion: 'v1',
              slabId: 'slab-5km',
              distanceM: 4200,
              displayedKm: 4.2,
              routeSummary: 'via Jubilee Rd',
              vendorPricePaise: 80000, // ₹800 (-₹200 wallet refund)
              driverPayoutPaise: 64000,
              escortFarePaise: 0,
              grossSpreadPaise: 16000,
              hasEscort: false,
              isPeak: false,
            };
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TripGeofenceMonitorService,
        TripsService,
        { provide: DatabaseService, useValue: dbMock },
        { provide: NotificationsService, useValue: notifications },
        { provide: DispatchService, useValue: { dispatchRequirement: jest.fn() } },
        { provide: AuditService, useValue: { log: jest.fn() } },
        { provide: DistancePricingService, useValue: pricingMock },
      ],
    }).compile();

    monitor = module.get(TripGeofenceMonitorService);
    tripsService = module.get(TripsService);
  });

  it('runs end-to-end GPS trajectory simulation across pickup 100m, jitter dedup, post-OTP cancel window, address re-pricing, and destination 100m', async () => {
    const now = Date.now();

    // 1. Driver starts 250m away -> monitor sees >100m, no proximity notification, markArrived blocked
    dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 250);
    dbState.driver.lastLocationAt = new Date(now);
    const [t1] = await monitor.tick(now);
    expect(t1.pickupDistanceMeters).toBeGreaterThan(200);
    expect(t1.pickupNearbyTriggered).toBe(false);
    expect(t1.canMarkArrived).toBe(false);
    await expect(
      tripsService.markArrived('trip-sim-1', 'usr-drv-sim-1', {
        currentLocation: { latitude: dbState.driver.currentLat, longitude: PICKUP.lng },
        accuracyM: 5,
      }),
    ).rejects.toThrow(BadRequestException);

    // 2. Driver enters 95m radius -> monitor triggers PICKUP_NEARBY_100M ONCE to both vendor & driver
    dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 95);
    const [t2] = await monitor.tick(now + 10_000);
    expect(t2.pickupDistanceMeters).toBeLessThanOrEqual(100);
    expect(t2.pickupNearbyTriggered).toBe(true);
    expect(t2.canMarkArrived).toBe(true);
    expect(notifications.sendPushToUser).toHaveBeenCalledTimes(2); // 1 vendor + 1 driver

    // 3. GPS jitter bounces to 103m then back to 90m -> dedup guarantees ZERO duplicate pushes!
    dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 103);
    await monitor.tick(now + 20_000);
    dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 90);
    const [t4] = await monitor.tick(now + 30_000);
    expect(t4.pickupNearbyTriggered).toBe(false);
    expect(notifications.sendPushToUser).toHaveBeenCalledTimes(2);

    // 4. Driver taps ARRIVED at 90m -> succeeds & vendor receives TRIP_DRIVER_ARRIVED
    const arrivedRes = await tripsService.markArrived('trip-sim-1', 'usr-drv-sim-1', {
      currentLocation: { latitude: dbState.driver.currentLat, longitude: PICKUP.lng },
      accuracyM: 5,
    });
    expect(arrivedRes.status).toBe(TripStatus.ARRIVED);

    // 5. OTP verified at 40m -> trip IN_PROGRESS; Vendor is STILL within <=100m so post-OTP cancel IS allowed
    await tripsService.startTrip('trip-sim-1', 'usr-drv-sim-1', {
      otp: '5678',
      currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 40), longitude: PICKUP.lng },
      accuracyM: 5,
    });
    const detailWithin100 = await tripsService.getTripById('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR);
    expect(detailWithin100.canVendorCancelPostOtp).toBe(true);
    expect(detailWithin100.postOtpCancellationFineInr).toBe(100);
    expect(detailWithin100.estimatedRefundInr).toBe(900);

    // 6. Vendor updates destination to extended drop -> +₹400 additional prepaid debit from ₹2000 -> ₹1600
    await tripsService.updateTripAddresses('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR, {
      dropLocation: { latitude: DROP.lat + 0.05, longitude: DROP.lng, address: 'Shamshabad Airport' },
      selectedRouteDistanceMeters: 18500,
      selectedRouteSummary: 'via PVNR Expy',
    });
    expect(dbState.vendor.escrowBalance).toBe(1600);
    expect(dbState.trip.driverRate).toBe(1120);

    // 7. Vendor updates destination to shorter drop -> ₹1400 -> ₹800 => ₹600 refund? Wait: snapshot was updated to ₹1400 (140000 paise), shorter is ₹800 -> refunds ₹600 -> wallet 1600+600=2200!
    await tripsService.updateTripAddresses('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR, {
      dropLocation: { latitude: DROP.lat, longitude: DROP.lng, address: 'Road No 12, Banjara Hills' },
    });
    expect(dbState.vendor.escrowBalance).toBe(2200);

    // 8. Pickup edit attempted while IN_PROGRESS -> strictly blocked
    await expect(
      tripsService.updateTripAddresses('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR, {
        pickupLocation: { latitude: PICKUP.lat + 0.01, longitude: PICKUP.lng, address: 'Moved Pickup' },
      }),
    ).rejects.toThrow(BadRequestException);

    // 9. Driver leaves 100m pickup radius (moves 140m away) -> postOtpLeftPickupRadiusAt locked -> Vendor cancel permanently blocked
    dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 140);
    const [tLeft] = await monitor.tick(now + 40_000);
    expect(tLeft.postOtpCancelLockedTriggered).toBe(true);
    expect(tLeft.canVendorCancelPostOtp).toBe(false);
    await expect(
      tripsService.cancelTrip('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR, { reason: 'Too late cancel' }),
    ).rejects.toThrow(BadRequestException);

    // 10. Approaching Destination: 200m away cannot complete; 90m away triggers DROP_NEARBY_100M ONCE and unlocks completeTrip!
    dbState.driver.currentLat = offsetNorthMeters(DROP.lat, 200);
    dbState.driver.currentLng = DROP.lng;
    await monitor.tick(now + 50_000);
    await expect(
      tripsService.completeTrip('trip-sim-1', 'usr-drv-sim-1', {
        currentLocation: { latitude: dbState.driver.currentLat, longitude: DROP.lng },
        accuracyM: 5,
      } as any),
    ).rejects.toThrow(BadRequestException);

    notifications.sendPushToUser.mockClear();
    dbState.driver.currentLat = offsetNorthMeters(DROP.lat, 90);
    const [tDrop1] = await monitor.tick(now + 60_000);
    expect(tDrop1.dropNearbyTriggered).toBe(true);
    expect(tDrop1.canCompleteTrip).toBe(true);
    expect(notifications.sendPushToUser).toHaveBeenCalledTimes(2); // Driver + Vendor notified once

    const [tDrop2] = await monitor.tick(now + 70_000);
    expect(tDrop2.dropNearbyTriggered).toBe(false);
    expect(notifications.sendPushToUser).toHaveBeenCalledTimes(2);

    const completed = await tripsService.completeTrip('trip-sim-1', 'usr-drv-sim-1', {
      currentLocation: { latitude: offsetNorthMeters(DROP.lat, 50), longitude: DROP.lng },
      accuracyM: 5,
    } as any);
    expect(completed.status).toBe(TripStatus.COMPLETED);
    expect(haversineMeters(PICKUP.lat, PICKUP.lng, DROP.lat, DROP.lng)).toBeGreaterThan(5000);
  });

  it('credits FLEET ledger without touching personal driver wallet when vendor cancels a fleet driver trip within 100m post-OTP', async () => {
    dbState.driver.fleetId = 'flt-sim-1';
    dbState.driver.walletBalance = 0;
    dbState.vendor.escrowBalance = 2000;
    dbState.trip.status = TripStatus.IN_PROGRESS;
    dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 55);
    dbState.driver.currentLng = PICKUP.lng;

    const cancelled = await tripsService.cancelTrip('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR, {
      reason: 'Customer left gate early',
    });

    expect(cancelled.status).toBe(TripStatus.CANCELLED);
    expect(cancelled.cancelledByRole).toBe(UserRole.VENDOR);
    expect(cancelled.cancellationFineAmount).toBe(100);
    expect(cancelled.cancellationRefundAmount).toBe(900);
    // Fleet-attached driver personal wallet must remain untouched; ₹50 (50% driver share) goes to FLEET ledger
    expect(dbState.driver.walletBalance).toBe(0);
    expect(dbState.vendor.escrowBalance).toBe(2900);
    expect(dbState.ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountType: 'FLEET',
          accountId: 'flt-sim-1',
          entryType: 'CREDIT',
          amount: 50,
          referenceType: 'DRIVER_CANCEL_COMPENSATION',
        }),
        expect.objectContaining({
          accountType: 'VENDOR',
          accountId: 'vnd-sim-1',
          entryType: 'DEBIT',
          amount: 100,
          referenceType: 'TRIP_CANCELLATION_FINE',
        }),
        expect.objectContaining({
          accountType: 'VENDOR',
          accountId: 'vnd-sim-1',
          entryType: 'CREDIT',
          amount: 900,
          referenceType: 'TRIP_POST_OTP_CANCEL_REFUND',
        }),
      ]),
    );
  });

  it('syncs parent requirement totalAmount on quantity = 2 multi-cab trip amendment without corrupting unamended ratePerVehicle', async () => {
    dbState.requirement.quantity = 2;
    dbState.requirement.assignedQuantity = 2;
    dbState.requirement.ratePerVehicle = 1000;
    dbState.requirement.totalAmount = 2000;
    dbState.trip.status = TripStatus.IN_PROGRESS;

    const updated = await tripsService.updateTripAddresses('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR, {
      dropLocation: { latitude: DROP.lat + 0.05, longitude: DROP.lng, address: 'Airport Cargo Gate' },
    });

    expect((updated as any).vendorCharge).toBe(1400);
    expect(dbState.requirement.totalAmount).toBe(2400);
    expect(dbState.requirement.ratePerVehicle).toBe(1000);
  });

  describe('100m arrival edge cases (1-2m proximity, null accuracyM, coarse accuracy, stale GPS)', () => {
    it('allows markArrived at 2m from pickup when accuracyM is null/omitted and driver telemetry is fresh', async () => {
      dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 2);
      dbState.driver.currentLng = PICKUP.lng;
      dbState.driver.lastLocationAt = new Date();

      const res = await tripsService.markArrived('trip-sim-1', 'usr-drv-sim-1', {
        currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 2), longitude: PICKUP.lng },
        accuracyM: null as any,
      });

      expect(res.status).toBe(TripStatus.ARRIVED);
    });

    it('allows markArrived at 1.5m from pickup with valid accuracyM <= 100m', async () => {
      const res = await tripsService.markArrived('trip-sim-1', 'usr-drv-sim-1', {
        currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 1.5), longitude: PICKUP.lng },
        accuracyM: 12,
      });

      expect(res.status).toBe(TripStatus.ARRIVED);
    });

    it('rejects markArrived when explicit accuracyM > 100m and no accurate Redis fix exists', async () => {
      await expect(
        tripsService.markArrived('trip-sim-1', 'usr-drv-sim-1', {
          currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 2), longitude: PICKUP.lng },
          accuracyM: 250,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects markArrived at 105m from pickup even with high accuracy', async () => {
      await expect(
        tripsService.markArrived('trip-sim-1', 'usr-drv-sim-1', {
          currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 105), longitude: PICKUP.lng },
          accuracyM: 8,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects markArrived when no explicit location is passed and DB lastLocationAt is > 90s stale', async () => {
      dbState.driver.currentLat = offsetNorthMeters(PICKUP.lat, 5);
      dbState.driver.currentLng = PICKUP.lng;
      dbState.driver.lastLocationAt = new Date(Date.now() - 120_000);

      await expect(tripsService.markArrived('trip-sim-1', 'usr-drv-sim-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects startTrip when driver left >100m pickup radius before OTP verification or accuracy > 100m', async () => {
      dbState.trip.status = TripStatus.ARRIVED;
      dbState.trip.otp = '4455';

      await expect(
        tripsService.startTrip('trip-sim-1', 'usr-drv-sim-1', {
          otp: '4455',
          currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 180), longitude: PICKUP.lng },
          accuracyM: 8,
        } as any),
      ).rejects.toThrow(BadRequestException);

      await expect(
        tripsService.startTrip('trip-sim-1', 'usr-drv-sim-1', {
          otp: '4455',
          currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 10), longitude: PICKUP.lng },
          accuracyM: 250,
        } as any),
      ).rejects.toThrow(BadRequestException);

      const started = await tripsService.startTrip('trip-sim-1', 'usr-drv-sim-1', {
        otp: '4455',
        currentLocation: { latitude: offsetNorthMeters(PICKUP.lat, 25), longitude: PICKUP.lng },
        accuracyM: 6,
      } as any);
      expect(started.status).toBe(TripStatus.IN_PROGRESS);
    });

    it('gates TRIP_GEOFENCE_UPDATE and postOtpLeftPickupRadiusAt on acceptable accuracy (including 0m exact)', async () => {
      dbState.trip.status = TripStatus.IN_PROGRESS;
      dbState.trip.postOtpLeftPickupRadiusAt = null;
      notifications.emitEvent.mockClear();

      // Coarse >100m ping outside pickup must NOT lock vendor cancellation or enable UI actions
      const coarseOut = await monitor.evaluateTripPosition(
        dbState.trip,
        offsetNorthMeters(PICKUP.lat, 300),
        PICKUP.lng,
        240,
      );
      expect(coarseOut.postOtpCancelLockedTriggered).toBe(false);
      expect(coarseOut.canCompleteTrip).toBe(false);
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        `driver:${dbState.trip.driverId}`,
        'TRIP_GEOFENCE_UPDATE',
        expect.objectContaining({
          accuracyAcceptable: false,
          canCompleteTrip: false,
        }),
      );

      // Exact 0m accuracy (simulated high-precision GPS) IS acceptable
      dbState.driver.currentLat = offsetNorthMeters(DROP.lat, 30);
      dbState.driver.currentLng = DROP.lng;
      dbState.driver.gpsAccuracyM = 0;
      dbState.driver.lastLocationAt = new Date();
      const resolvedDb = await monitor.resolveFreshPositionForTrip({
        ...dbState.trip,
        driver: dbState.driver,
      });
      expect(resolvedDb?.accuracyM).toBe(0);

      const exactEval = await monitor.evaluateTripPosition(
        dbState.trip,
        dbState.driver.currentLat,
        DROP.lng,
        0,
      );
      expect(exactEval.canCompleteTrip).toBe(true);
    });

    it('auto-detects 100m arrival across ordered multi-drop stops, dedups repeat pings, and alerts vendor + driver', async () => {
      const STOP1 = { latitude: 17.432, longitude: 78.395, address: 'Stop 1 - Jubilee Hills Checkpost' };
      const STOP2 = { latitude: 17.423, longitude: 78.415, address: 'Stop 2 - Punjagutta Circle' };
      const FINAL_STOP = { latitude: DROP.lat, longitude: DROP.lng, address: dbState.trip.dropAddress };

      dbState.trip.status = TripStatus.IN_PROGRESS;
      dbState.trip.postOtpLeftPickupRadiusAt = new Date();
      dbState.trip.customRouteStops = [STOP1, STOP2, FINAL_STOP];
      const hydrated = () => ({
        ...dbState.trip,
        driver: dbState.driver,
        requirement: {
          ...dbState.requirement,
          vendor: { ...dbState.vendor, user: { fullName: 'TechCorp Desk' } },
        },
      });
      notifications.emitEvent.mockClear();
      notifications.sendPushToUser.mockClear();

      // Coarse >100m accuracy GPS ping inside Stop 1 radius must NOT auto-mark stop reached
      const coarseEval = await monitor.evaluateTripPosition(
        hydrated(),
        offsetNorthMeters(STOP1.latitude, 20),
        STOP1.longitude,
        250,
      );
      expect(coarseEval.stopReachedTriggered).toEqual([]);
      expect(coarseEval.stopStatuses?.[0].withinRadius).toBe(false);
      expect(dbState.trip.customRouteStops[0].reachedAt).toBeUndefined();

      // Outside 100m of Stop 1 (200m north): distance tracked, not reached
      const farStop1 = await monitor.evaluateTripPosition(
        hydrated(),
        offsetNorthMeters(STOP1.latitude, 200),
        STOP1.longitude,
        8,
      );
      expect(farStop1.stopReachedTriggered).toEqual([]);
      expect(farStop1.stopStatuses?.[0].withinRadius).toBe(false);
      expect(farStop1.stopStatuses?.[0].distanceMeters).toBeGreaterThan(150);

      // Inside 100m of Stop 1 (45m north): auto-detects arrival at Stop 1
      const hitStop1 = await monitor.evaluateTripPosition(
        hydrated(),
        offsetNorthMeters(STOP1.latitude, 45),
        STOP1.longitude,
        8,
      );
      expect(hitStop1.stopReachedTriggered).toHaveLength(1);
      expect(hitStop1.stopReachedTriggered[0]).toMatchObject({
        stopIndex: 0,
        address: STOP1.address,
        isFinalDrop: false,
      });
      expect(dbState.trip.customRouteStops[0].reachedAt).toBeDefined();
      expect(dbState.trip.customRouteStops[0].status).toBe('REACHED');
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        `vendor:${dbState.trip.vendorId}`,
        'STOP_REACHED_100M',
        expect.objectContaining({
          tripId: 'trip-sim-1',
          stopIndex: 0,
          stopNumber: 1,
          address: STOP1.address,
        }),
      );
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        `driver:${dbState.trip.driverId}`,
        'STOP_REACHED_100M',
        expect.objectContaining({
          tripId: 'trip-sim-1',
          stopIndex: 0,
          stopNumber: 1,
          address: STOP1.address,
          stopStatuses: expect.arrayContaining([
            expect.objectContaining({ index: 0, withinRadius: true }),
          ]),
        }),
      );
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'usr-vnd-sim-1',
        expect.objectContaining({ title: 'Stop 1 Reached (Within 100m)' }),
      );
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'usr-drv-sim-1',
        expect.objectContaining({
          title: 'Reached Stop 1 (Within 100m)',
          body: expect.stringContaining(STOP2.address),
        }),
      );

      // Driver at Stop 1 (>100m from final drop) is STILL blocked from completing the trip early
      await expect(
        tripsService.completeTrip(dbState.trip.id, 'usr-drv-sim-1', {
          currentLocation: {
            latitude: offsetNorthMeters(STOP1.latitude, 20),
            longitude: STOP1.longitude,
          },
          accuracyM: 8,
        }),
      ).rejects.toThrow(BadRequestException);

      // Repeat ping inside Stop 1 radius: deduped (does NOT fire STOP_REACHED_100M again)
      notifications.emitEvent.mockClear();
      notifications.sendPushToUser.mockClear();
      const repeatStop1 = await monitor.evaluateTripPosition(
        hydrated(),
        offsetNorthMeters(STOP1.latitude, 30),
        STOP1.longitude,
        5,
      );
      expect(repeatStop1.stopReachedTriggered).toEqual([]);
      expect(notifications.sendPushToUser).not.toHaveBeenCalled();

      // Enter 100m radius of Stop 2 -> auto-marks Stop 2 & alerts both parties
      const hitStop2 = await monitor.evaluateTripPosition(
        hydrated(),
        offsetNorthMeters(STOP2.latitude, 50),
        STOP2.longitude,
        7,
      );
      expect(hitStop2.stopReachedTriggered).toHaveLength(1);
      expect(hitStop2.stopReachedTriggered[0]).toMatchObject({
        stopIndex: 1,
        address: STOP2.address,
        isFinalDrop: false,
      });
      expect(dbState.trip.customRouteStops[1].reachedAt).toBeDefined();

      // Enter 100m radius of Final Drop -> marks final stop reached, triggers DROP_NEARBY_100M, enables trip completion
      notifications.emitEvent.mockClear();
      const hitFinal = await monitor.evaluateTripPosition(
        hydrated(),
        offsetNorthMeters(DROP.lat, 40),
        DROP.lng,
        6,
      );
      expect(hitFinal.dropNearbyTriggered).toBe(true);
      expect(hitFinal.canCompleteTrip).toBe(true);
      expect(hitFinal.stopReachedTriggered).toHaveLength(1);
      expect(hitFinal.stopReachedTriggered[0]).toMatchObject({
        stopIndex: 2,
        isFinalDrop: true,
      });
      expect(dbState.trip.customRouteStops[2].reachedAt).toBeDefined();
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        `vendor:${dbState.trip.vendorId}`,
        'TRIP_GEOFENCE_UPDATE',
        expect.objectContaining({
          canCompleteTrip: true,
          stopStatuses: expect.arrayContaining([
            expect.objectContaining({ index: 0, withinRadius: true }),
            expect.objectContaining({ index: 1, withinRadius: true }),
            expect.objectContaining({ index: 2, withinRadius: true, isFinalDrop: true }),
          ]),
        }),
      );

      // Now within 100m of Final Drop -> completeTrip succeeds cleanly
      const completed = await tripsService.completeTrip(dbState.trip.id, 'usr-drv-sim-1', {
        currentLocation: {
          latitude: offsetNorthMeters(DROP.lat, 35),
          longitude: DROP.lng,
        },
        accuracyM: 6,
      });
      expect(completed.status).toBe(TripStatus.COMPLETED);
    });

    it('serializes concurrent GPS pings per tripId so Stop 1 alerts never double-fire', async () => {
      const STOP1 = { latitude: 17.432, longitude: 78.395, address: 'Stop 1 - Concurrent Check' };
      const FINAL_STOP = { latitude: DROP.lat, longitude: DROP.lng, address: dbState.trip.dropAddress };

      dbState.trip.status = TripStatus.IN_PROGRESS;
      dbState.trip.postOtpLeftPickupRadiusAt = new Date();
      dbState.trip.customRouteStops = [STOP1, FINAL_STOP];
      const hydrated = () => ({
        ...dbState.trip,
        driver: dbState.driver,
        requirement: {
          ...dbState.requirement,
          vendor: { ...dbState.vendor, user: { fullName: 'TechCorp Desk' } },
        },
      });
      notifications.emitEvent.mockClear();
      notifications.sendPushToUser.mockClear();

      const [r1, r2, r3] = await Promise.all([
        monitor.evaluateTripPosition(hydrated(), offsetNorthMeters(STOP1.latitude, 20), STOP1.longitude, 5),
        monitor.evaluateTripPosition(hydrated(), offsetNorthMeters(STOP1.latitude, 15), STOP1.longitude, 5),
        monitor.evaluateTripPosition(hydrated(), offsetNorthMeters(STOP1.latitude, 10), STOP1.longitude, 5),
      ]);

      const totalStopTriggers =
        r1.stopReachedTriggered.length +
        r2.stopReachedTriggered.length +
        r3.stopReachedTriggered.length;
      expect(totalStopTriggers).toBe(1);
      expect(notifications.sendPushToUser).toHaveBeenCalledTimes(2); // 1 vendor + 1 driver
    });

    it('preserves intermediate waypoints and updates final customRouteStop during trip address amendment', async () => {
      const STOP1 = {
        latitude: 17.432,
        longitude: 78.395,
        address: 'Stop 1 - Madhapur',
        reachedAt: '2026-12-18T10:00:00.000Z',
        status: 'REACHED',
      };
      const OLD_FINAL = {
        latitude: DROP.lat,
        longitude: DROP.lng,
        address: dbState.trip.dropAddress,
        reachedAt: '2026-12-18T10:30:00.000Z',
        status: 'REACHED',
      };
      dbState.trip.status = TripStatus.IN_PROGRESS;
      dbState.trip.customRouteStops = [STOP1, OLD_FINAL];

      pricingMock.quoteTripRouteAmendment.mockResolvedValueOnce({
        planId: 'plan-1',
        planVersion: 'v1',
        slabId: 'slab-15km',
        distanceM: 14500,
        displayedKm: 14.5,
        routeSummary: 'Stop 1 - Madhapur → Gachibowli',
        vendorPricePaise: 120000,
        driverPayoutPaise: 95000,
        grossSpreadPaise: 25000,
        hasEscort: false,
        isPeak: false,
      });

      await tripsService.updateTripAddresses('trip-sim-1', 'usr-vnd-sim-1', UserRole.VENDOR, {
        dropLocation: { latitude: 17.4401, longitude: 78.3489, address: 'Gachibowli Circle' },
      } as any);

      expect(pricingMock.quoteTripRouteAmendment).toHaveBeenCalledWith(
        expect.objectContaining({
          waypoints: [
            expect.objectContaining({
              latitude: STOP1.latitude,
              longitude: STOP1.longitude,
              address: STOP1.address,
            }),
          ],
        }),
      );
      expect(dbState.trip.customRouteStops[0]).toMatchObject({
        address: 'Stop 1 - Madhapur',
        reachedAt: '2026-12-18T10:00:00.000Z',
      });
      expect(dbState.trip.customRouteStops[1]).toMatchObject({
        address: 'Gachibowli Circle',
        latitude: 17.4401,
        longitude: 78.3489,
      });
      expect(dbState.trip.customRouteStops[1].reachedAt).toBeUndefined();
    });
  });
});
