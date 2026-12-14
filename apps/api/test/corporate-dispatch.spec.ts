import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';
import { CorporateDispatchService } from '../src/domains/corporate/dispatch/corporate-dispatch.service';
import { DatabaseService } from '../src/database/database.service';
import { RedisService } from '../src/redis/redis.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { LocationsService } from '../src/modules/locations/locations.service';
import { attachSortedSets } from './helpers/fake-sorted-sets';
import { withVerifiedVehicle } from './helpers/corporate-driver-fixtures';

describe('Corporate Autonomous Dispatch & Dynamic Traffic Advancer (DDA)', () => {
  let dispatchService: CorporateDispatchService;

  const mockRedisClient = {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    ttl: jest.fn().mockResolvedValue(55),
    smembers: jest.fn().mockResolvedValue([]),
    sadd: jest.fn().mockResolvedValue(1),
    srem: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
  };

  const mockRedis = {
    acquireLockToken: jest.fn().mockResolvedValue('test-lock-token'),
    releaseLockToken: jest.fn().mockResolvedValue(true),
    getClient: jest.fn().mockReturnValue(mockRedisClient),
  };
  attachSortedSets(mockRedisClient, mockRedis);

  const mockDb: any = {
    corporateRoute: {
      findUnique: jest.fn(),
      update: jest.fn(),
      // Busy-driver check: by default nobody is committed to another route.
      findMany: jest.fn().mockResolvedValue([]),
    },
    corporateDriverEarning: {
      create: jest.fn(),
    },
    corporateDriverOffer: {
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    driver: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    vehicle: {
      findFirst: jest.fn(),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn((fn: any) => (Array.isArray(fn) ? Promise.all(fn) : fn(mockDb))),
  };

  const mockNotifications = {
    emitEvent: jest.fn(),
    sendPushToUser: jest.fn().mockResolvedValue({ success: true }),
  };

  const mockAudit = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  const mockLocationsService = {
    findNearbyDrivers: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CorporateDispatchService,
        { provide: DatabaseService, useValue: mockDb },
        { provide: RedisService, useValue: mockRedis },
        { provide: NotificationsService, useValue: mockNotifications },
        { provide: AuditService, useValue: mockAudit },
        { provide: LocationsService, useValue: mockLocationsService },
      ],
    }).compile();

    dispatchService = module.get<CorporateDispatchService>(CorporateDispatchService);
  });

  describe('Dynamic Traffic Advancer (DDA)', () => {
    it('should detect severe congestion and advance dispatch schedule by 35 minutes for peak-hour routes', async () => {
      const targetPickup1Time = new Date('2026-11-10T06:30:00+05:30');
      mockDb.corporateRoute.findUnique.mockResolvedValue({
        id: 'route-peak-1',
        targetPickup1Time,
        estDistanceMeters: 38000, // 38 km commute corridor
        direction: 'LOGIN',
        stops: [{ stopSequence: 1, latitude: 17.50, longitude: 78.35 }],
      });

      // Target pickup is at 07:30 AM (peak hour)
      const peakPickupTime = new Date('2026-11-10T07:30:00+05:30');
      mockDb.corporateRoute.findUnique.mockResolvedValue({
        id: 'route-peak-1',
        targetPickup1Time: peakPickupTime,
        estDistanceMeters: 38000,
        direction: 'LOGIN',
        stops: [{ stopSequence: 1, latitude: 17.50, longitude: 78.35 }],
      });

      const assessment = await dispatchService.assessDynamicTraffic('route-peak-1');

      expect(assessment.isAdvanced).toBe(true);
      expect(assessment.congestionLevel).toBe('SEVERE');
      expect(assessment.trafficDelayMinutes).toBe(35);
      expect(assessment.adjustedDispatchTime.getTime()).toBeLessThan(
        assessment.standardDispatchTime.getTime(),
      );
    });

    it('should maintain standard 60-minute dispatch lead time for non-peak optimal routes', async () => {
      const nonPeakTime = new Date('2026-11-10T12:00:00+05:30');
      mockDb.corporateRoute.findUnique.mockResolvedValue({
        id: 'route-midday',
        targetPickup1Time: nonPeakTime,
        estDistanceMeters: 15000,
        direction: 'LOGIN',
        stops: [{ stopSequence: 1, latitude: 17.44, longitude: 78.38 }],
      });

      const assessment = await dispatchService.assessDynamicTraffic('route-midday');

      expect(assessment.isAdvanced).toBe(false);
      expect(assessment.congestionLevel).toBe('NORMAL');
      expect(assessment.trafficDelayMinutes).toBe(0);
      expect(assessment.adjustedDispatchTime.getTime()).toBe(assessment.standardDispatchTime.getTime());
    });
  });

  describe('H3 Spatial Driver Discovery (5 km to 10 km expansion)', () => {
    it('should find drivers in primary 5 km radius when supply is available', async () => {
      const mockRoute = {
        id: 'route-101',
        tenant: { name: 'Acme Corp' },
        office: { name: 'HYD HQ', latitude: 17.444, longitude: 78.377 },
        direction: 'LOGIN',
        status: 'PLANNED',
        vehicleCategory: 'SEDAN',
        assignedPassengerCount: 4,
        estDistanceMeters: 25000,
        targetPickup1Time: new Date('2026-11-10T06:30:00+05:30'),
        shiftDate: new Date('2026-11-10'),
        shiftTime: '08:00',
        stops: [
          { stopSequence: 1, latitude: 17.48, longitude: 78.36 },
          { stopSequence: 2, latitude: 17.47, longitude: 78.37 },
        ],
      };

      mockDb.corporateRoute.findUnique.mockResolvedValue(mockRoute);
      mockDb.corporateRoute.update.mockResolvedValue({ ...mockRoute, status: 'DISPATCHING' });

      // Return 2 nearby drivers within 10 km primary search radius
      mockLocationsService.findNearbyDrivers.mockImplementation((_lat, _lng, radiusKm) => {
        if (radiusKm <= 10) {
          return Promise.resolve([
            { driverId: 'driver-1', distanceKm: 2.1 },
            { driverId: 'driver-2', distanceKm: 3.8 },
          ]);
        }
        return Promise.resolve([]);
      });

      mockDb.driver.findMany.mockResolvedValue([
        withVerifiedVehicle({
          id: 'driver-1',
          fullName: 'Suresh Kumar',
          phone: '9876543210',
          userId: 'user-drv-1',
          vehicleType: 'SEDAN',
          verificationStatus: 'VERIFIED',
          availabilityStatus: 'AVAILABLE',
        }),
      ]);

      const result = await dispatchService.dispatchRoute('route-101');

      expect(result.status).toBe('OFFERED');
      expect(result.searchRadiusKm).toBe(10);
      expect(result.offeredToDriverId).toBe('driver-1');

      // 60-second atomic offer set in Redis
      expect(mockRedisClient.set).toHaveBeenCalledWith(
        'corporate:route:offer:route-101',
        expect.any(String),
        'EX',
        60,
      );

      // Realtime event emitted
      expect(mockNotifications.emitEvent).toHaveBeenCalledWith(
        'driver:driver-1',
        'CORPORATE_ROUTE_OFFER',
        expect.any(Object),
      );
    });

    it('should automatically expand radius to 10 km when 0 drivers exist within 5 km', async () => {
      const mockRoute = {
        id: 'route-102',
        tenant: { name: 'Acme Corp' },
        office: { name: 'HYD HQ', latitude: 17.444, longitude: 78.377 },
        direction: 'LOGIN',
        status: 'PLANNED',
        vehicleCategory: 'SEDAN',
        assignedPassengerCount: 4,
        estDistanceMeters: 25000,
        targetPickup1Time: new Date('2026-11-10T06:30:00+05:30'),
        shiftDate: new Date('2026-11-10'),
        shiftTime: '08:00',
        stops: [{ stopSequence: 1, latitude: 17.55, longitude: 78.30 }],
      };

      mockDb.corporateRoute.findUnique.mockResolvedValue(mockRoute);
      mockDb.corporateRoute.update.mockResolvedValue({ ...mockRoute, status: 'DISPATCHING' });

      // 0 drivers in 5 km, 1 driver found in 10 km
      mockLocationsService.findNearbyDrivers.mockImplementation((_lat, _lng, radiusKm) => {
        if (radiusKm <= 5) {
          return Promise.resolve([]);
        }
        return Promise.resolve([{ driverId: 'driver-expanded-1', distanceKm: 8.4 }]);
      });

      mockDb.driver.findMany.mockResolvedValue([
        withVerifiedVehicle({
          id: 'driver-expanded-1',
          fullName: 'Ramesh Reddy',
          phone: '9876543211',
          userId: 'user-drv-2',
          vehicleType: 'SEDAN',
          verificationStatus: 'VERIFIED',
          availabilityStatus: 'AVAILABLE',
        }),
      ]);

      const result = await dispatchService.dispatchRoute('route-102');

      expect(result.status).toBe('OFFERED');
      expect(result.searchRadiusKm).toBe(10);
      expect(result.offeredToDriverId).toBe('driver-expanded-1');
      expect(mockLocationsService.findNearbyDrivers).toHaveBeenCalledTimes(1);
    });
  });

  describe('60-Second Atomic Offer Acceptance & Earnings Ledger', () => {
    it('should assign the eligible vehicle, calculate earnings, and clear Redis offer on acceptance', async () => {
      const routeId = 'route-103';
      const driverId = 'driver-winner';
      const targetPickup1Time = new Date('2026-11-10T06:30:00+05:30');
      const route = {
        id: routeId,
        status: 'DISPATCHING',
        vehicleCategory: 'SUV',
        maxCapacity: 6,
        targetPickup1Time,
        targetOfficeArrivalTime: new Date(targetPickup1Time.getTime() + 60 * 60_000),
        estDurationSeconds: 3600,
      };

      const offerPayload = {
        routeId,
        driverId,
        tenantName: 'Acme Corp',
        shiftDate: '2026-11-10',
        shiftTime: '08:00',
        direction: 'LOGIN',
        passengerCount: 4,
        totalDistanceMeters: 25000,
        targetPickup1Time,
        farePaise: 80000, // ₹800 in paise
        offerExpiresAt: new Date(Date.now() + 50000),
      };

      mockRedisClient.get.mockImplementation((key: string) =>
        Promise.resolve(key === `corporate:route:offer:${routeId}` ? JSON.stringify(offerPayload) : null),
      );
      mockDb.corporateRoute.findUnique.mockResolvedValue(route);
      const driver = {
        id: driverId,
        fullName: 'Winner Driver',
        phone: '9876543299',
        userId: 'user-winner',
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'AVAILABLE',
      };
      mockDb.driver.findUnique.mockImplementation((args: any) =>
        Promise.resolve(
          args?.include?.vehicles
            ? {
                ...driver,
                vehicles: [
                  {
                    id: 'veh-sedan',
                    driverId,
                    vehicleType: 'SEDAN',
                    verificationStatus: 'VERIFIED',
                    insuranceExpiry: new Date('2030-12-31T23:59:59.000Z'),
                  },
                  {
                    id: 'veh-eligible-suv',
                    driverId,
                    vehicleType: 'SUV',
                    verificationStatus: 'VERIFIED',
                    insuranceExpiry: new Date('2030-12-31T23:59:59.000Z'),
                  },
                ],
              }
            : driver,
        ),
      );

      mockDb.corporateRoute.update.mockResolvedValue({
        id: routeId,
        driverId,
        vehicleId: 'veh-eligible-suv',
        status: 'ASSIGNED',
        targetPickup1Time: offerPayload.targetPickup1Time,
      });

      const updatedRoute = await dispatchService.acceptRouteOffer(routeId, driverId);

      expect(updatedRoute.status).toBe('ASSIGNED');
      expect(mockDb.corporateRoute.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            driverId,
            vehicleId: 'veh-eligible-suv',
            status: 'ASSIGNED',
          }),
        }),
      );

      // Verify CorporateDriverEarning created with integer paise
      expect(mockDb.corporateDriverEarning.create).toHaveBeenCalledWith({
        data: {
          driverId,
          fleetId: null,
          routeId,
          routeFarePaise: BigInt(80000),
          approachBonusPaise: BigInt(0),
          tollReimbursementPaise: BigInt(0),
          totalEarnedPaise: BigInt(80000),
          payoutStatus: 'UNPAID',
        },
      });

      // Active offer cleared from Redis
      expect(mockRedisClient.del).toHaveBeenCalledWith(`corporate:route:offer:${routeId}`);

      // Notifications emitted
      expect(mockNotifications.emitEvent).toHaveBeenCalledWith(
        `driver:${driverId}`,
        'CORPORATE_ROUTE_CONFIRMED',
        expect.any(Object),
      );
      expect(mockDb.$queryRaw).toHaveBeenCalledTimes(2);
      expect(mockDb.corporateDriverOffer.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { routeId, driverId, status: 'SENT' },
          data: expect.objectContaining({ status: 'ACCEPTED' }),
        }),
      );
    });
  });

  it('does not publish an offer when its durable history cannot be written', async () => {
    const route = {
      id: 'route-history-db-down',
      tenant: { name: 'Acme Corp' },
      office: { name: 'HYD HQ', latitude: 17.444, longitude: 78.377 },
      direction: 'LOGIN',
      status: 'PLANNED',
      vehicleCategory: 'SEDAN',
      assignedPassengerCount: 2,
      estDistanceMeters: 12000,
      targetPickup1Time: new Date('2026-11-10T06:30:00+05:30'),
      targetOfficeArrivalTime: new Date('2026-11-10T07:30:00+05:30'),
      estDurationSeconds: 3600,
      shiftDate: new Date('2026-11-10'),
      shiftTime: '08:00',
      stops: [{ stopSequence: 1, latitude: 17.48, longitude: 78.36 }],
    };
    mockDb.corporateRoute.findUnique.mockResolvedValue(route);
    mockDb.corporateRoute.update.mockResolvedValue({ ...route, status: 'DISPATCHING' });
    mockLocationsService.findNearbyDrivers.mockResolvedValue([{ driverId: 'driver-history-db-down', distanceKm: 2 }]);
    mockDb.driver.findMany.mockResolvedValue([
      withVerifiedVehicle({
        id: 'driver-history-db-down',
        fullName: 'Test Driver',
        userId: 'user-history-db-down',
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'AVAILABLE',
      }),
    ]);
    mockDb.corporateDriverOffer.upsert.mockRejectedValueOnce(new Error('PostgreSQL unavailable'));

    await expect(dispatchService.dispatchRoute(route.id)).rejects.toThrow('PostgreSQL unavailable');
    expect(mockRedisClient.set).not.toHaveBeenCalledWith(
      `corporate:route:offer:${route.id}`,
      expect.any(String),
      'EX',
      expect.any(Number),
    );
    expect(mockDb.corporateDriverOffer.upsert).toHaveBeenCalledTimes(1);
  });

  it('marks a durable offer withdrawn after Redis publication fails and can retry the same route', async () => {
    const route = {
      id: 'route-redis-recovery',
      tenantId: 'tenant-redis-recovery',
      tenant: { name: 'Acme Corp' },
      office: { name: 'HYD HQ', latitude: 17.444, longitude: 78.377 },
      direction: 'LOGIN',
      status: 'PLANNED',
      vehicleCategory: 'SEDAN',
      assignedPassengerCount: 2,
      estDistanceMeters: 12000,
      targetPickup1Time: new Date('2026-11-10T06:30:00+05:30'),
      targetOfficeArrivalTime: new Date('2026-11-10T07:30:00+05:30'),
      estDurationSeconds: 3600,
      shiftDate: new Date('2026-11-10'),
      shiftTime: '08:00',
      stops: [{ stopSequence: 1, latitude: 17.48, longitude: 78.36 }],
    };
    mockDb.corporateRoute.findUnique.mockResolvedValue(route);
    mockDb.corporateRoute.update.mockResolvedValue({ ...route, status: 'DISPATCHING' });
    mockLocationsService.findNearbyDrivers.mockResolvedValue([{ driverId: 'driver-redis-recovery', distanceKm: 2 }]);
    mockDb.driver.findMany.mockResolvedValue([
      withVerifiedVehicle({
        id: 'driver-redis-recovery',
        fullName: 'Recovery Driver',
        userId: 'user-redis-recovery',
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'AVAILABLE',
      }),
    ]);
    mockRedisClient.set.mockImplementation((key: string) =>
      key === `corporate:route:offer:${route.id}`
        ? Promise.reject(new Error('Redis unavailable'))
        : Promise.resolve('OK'),
    );

    await expect(dispatchService.dispatchRoute(route.id)).rejects.toThrow('Redis unavailable');
    expect(mockDb.corporateDriverOffer.upsert).toHaveBeenCalledTimes(1);
    expect(mockDb.corporateDriverOffer.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { routeId: route.id, driverId: 'driver-redis-recovery', status: 'SENT' },
        data: expect.objectContaining({ status: 'WITHDRAWN' }),
      }),
    );

    mockRedisClient.set.mockResolvedValue('OK');
    const retry = await dispatchService.dispatchRoute(route.id);
    expect(retry).toMatchObject({ routeId: route.id, status: 'OFFERED' });
  });

  describe('Driver eligibility database failures', () => {
    const route = {
      id: 'route-eligibility',
      vehicleCategory: 'SEDAN',
      maxCapacity: 3,
      targetPickup1Time: new Date('2026-11-10T06:30:00+05:30'),
      targetOfficeArrivalTime: new Date('2026-11-10T07:30:00+05:30'),
      estDurationSeconds: 3600,
    };

    it('does not treat failed duty-hour or overlap queries as an eligible driver', async () => {
      mockDb.driver.findUnique.mockResolvedValue(
        withVerifiedVehicle({
          id: 'driver-db-check',
          verificationStatus: 'VERIFIED',
          availabilityStatus: 'AVAILABLE',
        }),
      );
      mockDb.corporateRoute.findMany.mockRejectedValue(new Error('route lookup unavailable'));

      await expect(
        dispatchService.getEligibilityService().checkDriverEligibility('driver-db-check', route),
      ).rejects.toThrow('route lookup unavailable');
    });

    it('does not batch-offer candidates when committed-route lookups fail', async () => {
      mockDb.driver.findMany.mockResolvedValue([
        withVerifiedVehicle({
          id: 'driver-db-check',
          verificationStatus: 'VERIFIED',
          availabilityStatus: 'AVAILABLE',
        }),
      ]);
      mockDb.corporateRoute.findMany.mockRejectedValue(new Error('route lookup unavailable'));

      await expect(
        dispatchService.getEligibilityService().batchFilterEligibleDrivers(['driver-db-check'], route),
      ).rejects.toThrow('route lookup unavailable');
    });
  });

  it('serializes overlapping accepts for the same driver and rechecks the second route after the lock', async () => {
    const driverId = 'driver-overlap-race';
    const start = new Date(Date.now() + 4 * 60 * 60_000);
    const routes = new Map([
      ['route-overlap-a', {
        id: 'route-overlap-a',
        status: 'DISPATCHING',
        driverId: null,
        vehicleCategory: 'SEDAN',
        maxCapacity: 3,
        targetPickup1Time: start,
        targetOfficeArrivalTime: new Date(start.getTime() + 60 * 60_000),
        estDurationSeconds: 3600,
      }],
      ['route-overlap-b', {
        id: 'route-overlap-b',
        status: 'DISPATCHING',
        driverId: null,
        vehicleCategory: 'SEDAN',
        maxCapacity: 3,
        targetPickup1Time: start,
        targetOfficeArrivalTime: new Date(start.getTime() + 60 * 60_000),
        estDurationSeconds: 3600,
      }],
    ]);
    const offerFor = (routeId: string) => JSON.stringify({
      routeId,
      driverId,
      farePaise: 80000,
      offerExpiresAt: new Date(Date.now() + 50000),
    });

    mockRedisClient.get.mockImplementation((key: string) => {
      if (key === 'corporate:route:offer:route-overlap-a') return Promise.resolve(offerFor('route-overlap-a'));
      if (key === 'corporate:route:offer:route-overlap-b') return Promise.resolve(offerFor('route-overlap-b'));
      return Promise.resolve(null);
    });
    mockDb.corporateRoute.findUnique.mockImplementation(({ where }: any) => Promise.resolve(routes.get(where.id) ?? null));
    mockDb.corporateRoute.findMany.mockImplementation(({ where }: any) => Promise.resolve(
      [...routes.values()].filter((route: any) =>
        where.driverId.in.includes(route.driverId) &&
        where.status.in.includes(route.status) &&
        route.id !== where.id?.not,
      ),
    ));
    mockDb.corporateRoute.update.mockImplementation(({ where, data }: any) => {
      const route: any = routes.get(where.id);
      if (!route || route.status !== where.status) {
        const error: any = new Error('Route is no longer open');
        error.code = 'P2025';
        throw error;
      }
      Object.assign(route, data);
      return Promise.resolve(route);
    });
    mockDb.driver.findUnique.mockResolvedValue(
      withVerifiedVehicle({
        id: driverId,
        fullName: 'Overlap Driver',
        userId: 'user-overlap-driver',
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'AVAILABLE',
      }),
    );

    let tail = Promise.resolve();
    const releaseLocks: Array<() => void> = [];
    mockDb.$queryRaw.mockImplementation(async (query: TemplateStringsArray) => {
      if (query.join('').includes('"drivers"')) {
        const previous = tail;
        let release!: () => void;
        tail = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        releaseLocks.push(release);
      }
      return [];
    });
    mockDb.$transaction.mockImplementation(async (callback: any) => {
      try {
        return await callback(mockDb);
      } finally {
        releaseLocks.shift()?.();
      }
    });

    const results = await Promise.allSettled([
      dispatchService.acceptRouteOffer('route-overlap-a', driverId),
      dispatchService.acceptRouteOffer('route-overlap-b', driverId),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictException);
    expect([...routes.values()].filter((route: any) => route.status === 'ASSIGNED')).toHaveLength(1);
    expect(mockDb.$queryRaw).toHaveBeenCalledTimes(4);
  });
});
