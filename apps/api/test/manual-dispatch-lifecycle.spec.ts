import { ForbiddenException, BadRequestException } from '@nestjs/common';
import {
  DriverAvailability,
  OfferSource,
  OfferStatus,
  RequirementStatus,
  UserRole,
  VerificationStatus,
} from '@adhocx/contracts';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { OffersService } from '../src/modules/offers/offers.service';
import { ManualDispatchService } from '../src/modules/manual-dispatch/manual-dispatch.service';
import { TelemetryStreamHub } from '../src/domains/corporate/tracking/telemetry-stream-hub';
import { RedisPubSubService } from '../src/redis/redis-pubsub.service';

describe('Manual Dispatch End-to-End Lifecycle Guards', () => {
  it('authorizes ops:manual-dispatch SSE channel for OPS/ADMIN and rejects non-ops callers', async () => {
    const svc = Object.create(NotificationsService.prototype) as NotificationsService;

    await expect(
      svc.authorizeRealtimeChannel({ id: 'u-ops', role: UserRole.OPS }, 'ops:manual-dispatch'),
    ).resolves.toBe('ops:manual-dispatch');

    await expect(
      svc.authorizeRealtimeChannel({ id: 'u-admin', role: UserRole.ADMIN }, 'ops:manual-dispatch'),
    ).resolves.toBe('ops:manual-dispatch');

    await expect(
      svc.authorizeRealtimeChannel({ id: 'u-drv', role: UserRole.DRIVER }, 'ops:manual-dispatch'),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      svc.authorizeRealtimeChannel({ id: 'u-vnd', role: UserRole.VENDOR }, 'ops:manual-dispatch'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('streams driver fixes on openKeyedStream without fixFilter ReferenceError', async () => {
    const saved = { url: process.env.REDIS_URL, host: process.env.REDIS_HOST };
    delete process.env.REDIS_URL;
    delete process.env.REDIS_HOST;
    const pubsub = new RedisPubSubService({ get: () => undefined } as any);
    await pubsub.onModuleInit();
    const hub = new TelemetryStreamHub(pubsub);

    try {
      const received: any[] = [];
      const sub = hub
        .openKeyedStream<{ driverId: string; lat: number; lng: number; updatedAt: number }>(
          'telemetry:ops:drivers',
          { userId: 'ops-1' },
          (fix) => fix.driverId,
          (fix) => fix.lat > 10,
        )
        .subscribe((evt) => received.push(evt));

      await pubsub.publish('telemetry:ops:drivers', { driverId: 'd-skip', lat: 5, lng: 77, updatedAt: 1 });
      await pubsub.publish('telemetry:ops:drivers', { driverId: 'd-keep', lat: 17.4, lng: 78.3, updatedAt: 2 });

      await new Promise((r) => setTimeout(r, 650));
      sub.unsubscribe();

      const fixEvents = received.filter((e) => e.type === 'fixes');
      expect(fixEvents.length).toBeGreaterThanOrEqual(1);
      expect(fixEvents[0].data).toEqual([{ driverId: 'd-keep', lat: 17.4, lng: 78.3, updatedAt: 2 }]);
    } finally {
      hub.onModuleDestroy();
      await pubsub.onModuleDestroy();
      if (saved.url !== undefined) process.env.REDIS_URL = saved.url;
      if (saved.host !== undefined) process.env.REDIS_HOST = saved.host;
    }
  });

  it('keeps OPS_MANUAL vehicle-mismatch override offers visible in OffersService.getOffersForDriver', async () => {
    const future = new Date(Date.now() + 60_000);
    const db: any = {
      driver: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'drv-1',
          userId: 'usr-drv-1',
          vehicleType: 'SEDAN',
          fleetId: null,
        }),
      },
      trip: { findMany: jest.fn().mockResolvedValue([]) },
      offer: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'off-manual',
            requirementId: 'req-1',
            driverId: 'drv-1',
            vehicleType: 'SUV',
            offeredRate: 2000,
            status: OfferStatus.SENT,
            source: OfferSource.OPS_MANUAL,
            waveNumber: 0,
            seenAt: new Date(),
            expiresAt: future,
            createdAt: new Date(),
            requirement: {
              pickupLat: 17.44,
              pickupLng: 78.38,
              pickupAddress: 'Pickup',
              dropLat: 17.48,
              dropLng: 78.42,
              dropAddress: 'Drop',
              reportingTime: future,
              vehicleType: 'SUV',
              vendor: { organizationName: 'Acme' },
              pricingSnapshot: null,
            },
          },
          {
            id: 'off-auto-mismatch',
            requirementId: 'req-2',
            driverId: 'drv-1',
            vehicleType: 'SUV',
            offeredRate: 2000,
            status: OfferStatus.SENT,
            source: OfferSource.AUTOMATIC,
            waveNumber: 1,
            seenAt: new Date(),
            expiresAt: future,
            createdAt: new Date(),
            requirement: {
              pickupLat: 17.44,
              pickupLng: 78.38,
              pickupAddress: 'Pickup 2',
              dropLat: 17.48,
              dropLng: 78.42,
              dropAddress: 'Drop 2',
              reportingTime: future,
              vehicleType: 'SUV',
              vendor: { organizationName: 'Acme' },
              pricingSnapshot: null,
            },
          },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const maps: any = {
      computeRoadRoute: jest.fn().mockResolvedValue({ distanceKm: 12.5, durationMinutes: 25 }),
    };
    const svc = new OffersService(db, {} as any, {} as any, {} as any, undefined, maps);

    const offers = await svc.getOffersForDriver('usr-drv-1');
    expect(offers.map((o) => o.id)).toEqual(['off-manual']);
    expect(offers[0].source).toBe(OfferSource.OPS_MANUAL);
  });

  it('declining an OPS_MANUAL offer emits MANUAL_OFFER_DECLINED with driverName and skips auto-redispatch', async () => {
    const future = new Date(Date.now() + 60_000);
    const db: any = {
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'drv-1', userId: 'usr-drv-1', fullName: 'Ramesh Kumar', fleetId: null }),
      },
      offer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'off-m1',
          requirementId: 'req-1',
          driverId: 'drv-1',
          vehicleType: 'SEDAN',
          offeredRate: 1200,
          status: OfferStatus.SENT,
          source: OfferSource.OPS_MANUAL,
          waveNumber: 0,
          seenAt: new Date(),
          expiresAt: future,
          createdAt: new Date(),
          requirement: {
            id: 'req-1',
            pickupLat: 17.44,
            pickupLng: 78.38,
            pickupAddress: 'Pickup',
            dropLat: 17.48,
            dropLng: 78.42,
            dropAddress: 'Drop',
            reportingTime: future,
            manualQueueAt: new Date(),
            manualQueueReason: 'MANUAL_MODE',
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const dispatchService: any = { dispatchRequirement: jest.fn() };
    const notifications: any = { emitEvent: jest.fn() };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
    const svc = new OffersService(db, dispatchService, notifications, audit);

    const out = await svc.declineOffer('off-m1', 'usr-drv-1', 'Too far');
    expect(out.status).toBe(OfferStatus.DECLINED);
    expect(dispatchService.dispatchRequirement).not.toHaveBeenCalled();
    expect(notifications.emitEvent).toHaveBeenCalledWith(
      'ops:manual-dispatch',
      'MANUAL_OFFER_DECLINED',
      expect.objectContaining({
        offerId: 'off-m1',
        requirementId: 'req-1',
        driverId: 'drv-1',
        driverName: 'Ramesh Kumar',
        reason: 'Too far',
      }),
    );
  });

  it('listOnlineDrivers enforces VERIFIED + AVAILABLE + ACTIVE + nearby radius, and includeOffline search keeps no-GPS drivers', async () => {
    const db: any = {
      driver: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'drv-coords',
            userId: 'u1',
            fullName: 'Active Cab',
            phone: '+919999900001',
            availabilityStatus: DriverAvailability.AVAILABLE,
            verificationStatus: VerificationStatus.VERIFIED,
            currentLat: 17.44,
            currentLng: 78.38,
            lastLocationAt: null,
            vehicles: [],
            trips: [],
            user: { email: 'a@example.com' },
          },
          {
            id: 'drv-far',
            userId: 'u3',
            fullName: 'Far Cab',
            phone: '+919999900003',
            availabilityStatus: DriverAvailability.AVAILABLE,
            verificationStatus: VerificationStatus.VERIFIED,
            currentLat: 17.7,
            currentLng: 78.6,
            lastLocationAt: new Date(),
            vehicles: [],
            trips: [],
            user: { email: 'c@example.com' },
          },
          {
            id: 'drv-nogps',
            userId: 'u2',
            fullName: 'Offline No GPS',
            phone: '+919999900002',
            availabilityStatus: DriverAvailability.OFFLINE,
            verificationStatus: VerificationStatus.VERIFIED,
            currentLat: null,
            currentLng: null,
            lastLocationAt: null,
            vehicles: [],
            trips: [],
            user: { email: 'b@example.com' },
          },
        ]),
        count: jest.fn().mockResolvedValue(3),
      },
      requirement: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'req-1',
          pickupLat: 17.44,
          pickupLng: 78.38,
          dropLat: 17.5,
          dropLng: 78.4,
          vehicleType: 'SEDAN',
          reportingTime: new Date(Date.now() + 3600_000),
        }),
      },
      trip: { findMany: jest.fn().mockResolvedValue([]) },
      vehiclePricingTier: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const locations: any = {
      getDriverLocationMeta: jest.fn().mockResolvedValue(new Map()),
      calculateDistanceKm: jest.fn((_pickupLat: number, _pickupLng: number, driverLat: number) =>
        driverLat > 17.6 ? 25 : 1.2,
      ),
    };
    const svc = new ManualDispatchService(
      db,
      {} as any,
      locations,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const onlineRes = await svc.listOnlineDrivers({ page: 1, limit: 50, nearRequirementId: 'req-1' });
    expect(onlineRes.items.map((d) => d.driverId)).toEqual(['drv-coords']);
    expect(onlineRes.total).toBe(1);
    expect(db.driver.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          availabilityStatus: 'AVAILABLE',
          verificationStatus: VerificationStatus.VERIFIED,
          user: { status: 'ACTIVE' },
          AND: expect.arrayContaining([
            {
              OR: [
                { lastLocationAt: { not: null } },
                { currentLat: { not: null }, currentLng: { not: null } },
              ],
            },
          ]),
        }),
      }),
    );

    const searchRes = await svc.listOnlineDrivers({
      page: 1,
      limit: 50,
      nearRequirementId: 'req-1',
      includeOffline: 'true',
      search: 'Cab',
    });
    expect(searchRes.items.map((d) => d.driverId)).toEqual(['drv-coords', 'drv-far', 'drv-nogps']);
  });

  it('releases Redis idempotency lock when createManualOffer rejects an ineligible or terminal request', async () => {
    const db: any = {
      requirement: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'req-1',
          status: RequirementStatus.COMPLETED,
          quantity: 1,
          assignedQuantity: 1,
          offers: [],
        }),
      },
    };
    const opsConfigService: any = {
      getConfig: jest.fn().mockResolvedValue({
        automationEnabled: false,
        manualAssignmentEnabled: true,
        manualOfferTtlSeconds: 120,
      }),
    };
    const redis: any = {
      get: jest.fn().mockResolvedValue(null),
      acquireLock: jest.fn().mockResolvedValue(true),
      releaseLock: jest.fn().mockResolvedValue(undefined),
    };
    const svc = new ManualDispatchService(
      db,
      opsConfigService,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      redis,
    );

    await expect(
      svc.createManualOffer('req-1', { driverId: 'drv-1', idempotencyKey: 'k-1' }, { id: 'ops-1', role: UserRole.OPS } as any),
    ).rejects.toThrow(BadRequestException);

    expect(redis.releaseLock).toHaveBeenCalledWith('idem-lock:idem:ops-manual-offer:req-1:ops-1:k-1');
  });

  it('allows reassigning the same driver after decline: skips behavior cooldown, warns instead of blocking on cooldown, and never replays declined offers', async () => {
    const behavior: any = { recordOutcome: jest.fn() };
    const dbDecline: any = {
      driver: { findUnique: jest.fn().mockResolvedValue({ id: 'drv-1', userId: 'u1', fullName: 'Vikram', fleetId: null }) },
      offer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'off-dec',
          requirementId: 'req-1',
          driverId: 'drv-1',
          vehicleType: 'SEDAN',
          offeredRate: 1000,
          status: OfferStatus.SENT,
          source: OfferSource.OPS_MANUAL,
          waveNumber: 0,
          seenAt: new Date(),
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          requirement: {
            id: 'req-1',
            pickupLat: 17.44,
            pickupLng: 78.38,
            pickupAddress: 'Pickup',
            dropLat: 17.48,
            dropLng: 78.42,
            dropAddress: 'Drop',
            reportingTime: new Date(Date.now() + 60_000),
            manualQueueAt: new Date(),
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const offersSvc = new OffersService(
      dbDecline,
      { dispatchRequirement: jest.fn() } as any,
      { emitEvent: jest.fn() } as any,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      behavior,
    );
    await offersSvc.declineOffer('off-dec', 'u1', 'Busy');
    expect(behavior.recordOutcome).not.toHaveBeenCalled();

    const mdSvc = Object.create(ManualDispatchService.prototype) as any;
    mdSvc.locations = { calculateDistanceKm: () => 5 };
    mdSvc.db = {
      offer: { findUnique: jest.fn().mockResolvedValue({ id: 'off-dec', status: OfferStatus.DECLINED, expiresAt: new Date(Date.now() + 60_000) }) },
      requirement: { findUnique: jest.fn().mockResolvedValue({ id: 'req-1', status: RequirementStatus.DISPATCHING, quantity: 1, assignedQuantity: 0 }) },
    };
    await expect(mdSvc.replayManualOffer('off-dec', 'req-1')).resolves.toBeNull();

    const elig = mdSvc.evaluateDriverEligibility(
      {
        id: 'drv-1',
        verificationStatus: VerificationStatus.VERIFIED,
        availabilityStatus: DriverAvailability.AVAILABLE,
        cooldownUntil: new Date(Date.now() + 10 * 60_000),
        currentLat: 17.44,
        currentLng: 78.38,
        lastLocationAt: new Date(),
        user: { status: 'ACTIVE' },
        vehicles: [],
        trips: [],
      },
      { vehicleType: 'SEDAN', pickupLat: 17.44, pickupLng: 78.38, dropLat: 17.48, dropLng: 78.42, reportingTime: new Date(Date.now() + 3600_000) },
      undefined,
      { dutySeconds24h: 0, activeWindows: [] },
      new Map([['SEDAN', 4]]),
    );
    expect(elig.eligible).toBe(true);
    expect(elig.warnings).toContain('DRIVER_IN_COOLDOWN');
  });

  it('idempotently returns ACCEPTED on duplicate accept by the same driver without throwing a conflict error', async () => {
    const future = new Date(Date.now() + 60_000);
    const db: any = {
      driver: { findUnique: jest.fn().mockResolvedValue({ id: 'drv-1', userId: 'u1', fullName: 'Vikram', fleetId: null }) },
      offer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'off-acc',
          requirementId: 'req-1',
          driverId: 'drv-1',
          vehicleType: 'SEDAN',
          offeredRate: 1500,
          status: OfferStatus.ACCEPTED,
          source: OfferSource.AUTOMATIC,
          waveNumber: 1,
          expiresAt: future,
          createdAt: new Date(),
          requirement: {
            id: 'req-1',
            pickupLat: 17.44,
            pickupLng: 78.38,
            pickupAddress: 'Pickup',
            dropLat: 17.48,
            dropLng: 78.42,
            dropAddress: 'Drop',
            reportingTime: future,
          },
        }),
      },
      $transaction: jest.fn(),
    };
    const svc = new OffersService(db, {} as any, {} as any, {} as any);
    const res = await svc.acceptOffer('off-acc', 'u1');
    expect(res.status).toBe(OfferStatus.ACCEPTED);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('listRequirements supports IN_PROGRESS queue filter for active trips', async () => {
    const db: any = {
      requirement: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'req-prog',
            vendorId: 'v1',
            status: RequirementStatus.FULFILLED,
            vehicleType: 'SEDAN',
            quantity: 1,
            assignedQuantity: 1,
            pickupAddress: 'Pickup',
            pickupLat: 17.44,
            pickupLng: 78.38,
            dropAddress: 'Drop',
            dropLat: 17.5,
            dropLng: 78.42,
            reportingTime: new Date('2026-12-11T10:00:00Z'),
            createdAt: new Date('2026-12-11T09:00:00Z'),
            updatedAt: new Date('2026-12-11T09:05:00Z'),
            totalAmount: 1500,
            vendor: { organizationName: 'Acme Corp', user: { fullName: 'Vendor Ops', phone: '+919900000001' } },
            offers: [],
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const svc = new ManualDispatchService(
      db,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const res = await svc.listRequirements({ queue: 'IN_PROGRESS', page: 1, limit: 20 });
    expect(res.items.map((r) => r.id)).toEqual(['req-prog']);
    expect(db.requirement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: {
            in: [RequirementStatus.PARTIALLY_FULFILLED, RequirementStatus.FULFILLED, RequirementStatus.IN_PROGRESS],
          },
          assignments: {
            some: { trip: { status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] } } },
          },
        }),
      }),
    );
  });

  it('getRequirement returns optimized route polyline metrics and preserves cancelled assignment tripStatus', async () => {
    const googleMaps: any = {
      computeOptimizedMultiStopRoute: jest.fn().mockResolvedValue({
        encodedPolyline: 'abcEncodedPolyline',
        distanceKm: 14.3,
        durationMinutes: 32,
        provider: 'GOOGLE_ROUTES_V2',
        isFallback: false,
      }),
    };
    const db: any = {
      requirement: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'req-detail',
          vendorId: 'v1',
          status: RequirementStatus.DISPATCHING,
          vehicleType: 'SEDAN',
          quantity: 1,
          assignedQuantity: 0,
          pickupAddress: 'Pickup',
          pickupLat: 17.44,
          pickupLng: 78.38,
          dropAddress: 'Drop',
          dropLat: 17.5,
          dropLng: 78.42,
          reportingTime: new Date('2026-12-11T10:00:00Z'),
          createdAt: new Date('2026-12-11T09:00:00Z'),
          updatedAt: new Date('2026-12-11T09:05:00Z'),
          totalAmount: 1500,
          vendor: { organizationName: 'Acme Corp', user: { fullName: 'Vendor Ops', phone: '+919900000001' } },
          offers: [],
          assignments: [
            {
              id: 'asgn-1',
              requirementId: 'req-detail',
              driverId: 'drv-1',
              status: 'CANCELLED',
              createdAt: new Date('2026-12-11T09:10:00Z'),
              driver: { fullName: 'Pradip', phone: '+919999900010', vehicles: [] },
              trip: { id: 'trip-1', status: 'CANCELLED' },
            },
          ],
          pricingSnapshot: null,
        }),
      },
    };
    const svc = new ManualDispatchService(
      db,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      googleMaps,
      {} as any,
    );

    const detail = await svc.getRequirement('req-detail');
    expect(googleMaps.computeOptimizedMultiStopRoute).toHaveBeenCalledWith([
      { latitude: 17.44, longitude: 78.38 },
      { latitude: 17.5, longitude: 78.42 },
    ]);
    expect(detail.encodedPolyline).toBe('abcEncodedPolyline');
    expect(detail.routeDistanceKm).toBe(14.3);
    expect(detail.routeDurationMinutes).toBe(32);
    expect(detail.assignments).toHaveLength(1);
    expect(detail.assignments?.[0]?.tripStatus).toBe('CANCELLED');
  });
});
