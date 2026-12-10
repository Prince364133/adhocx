import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import {
  computeTripGeofenceStatus,
  isValidLatLng,
  resolveEffectiveTripCoordinates,
} from '../src/modules/trips/trip-geofence.util';
import { TripStatus, UserRole } from '@adhocx/contracts';

describe('Phase 4d: Strict realtime channel authorization', () => {
  const config = { get: jest.fn().mockReturnValue(null) } as any;

  const makeService = (db: any) =>
    new NotificationsService(config, db, undefined, undefined);

  const driverUser = { id: 'user-driver', role: UserRole.DRIVER };
  const vendorUser = { id: 'user-vendor', role: UserRole.VENDOR };
  const adminUser = { id: 'user-admin', role: UserRole.ADMIN };
  const corpAdmin = {
    id: 'user-corp-admin',
    role: UserRole.CORPORATE_ADMIN,
    corporateTenantId: 'tenant-1',
  };
  const corpManager = {
    id: 'user-corp-mgr',
    role: UserRole.CORPORATE_MANAGER,
    corporateTenantId: 'tenant-1',
  };

  const db = {
    driver: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.userId === 'user-driver' ? { id: 'driver-1' } : null,
      ),
    },
    vendor: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.userId === 'user-vendor' ? { id: 'vendor-1' } : null,
      ),
    },
    trip: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id === 'trip-1') {
          return {
            driver: { userId: 'user-driver' },
            requirement: { vendor: { userId: 'user-vendor' }, corporateTenantId: null },
          };
        }
        return null;
      }),
    },
  };

  let service: NotificationsService;
  beforeEach(() => {
    jest.clearAllMocks();
    service = makeService(db);
  });

  it('defaults to and allows the caller own user channel', async () => {
    await expect(service.authorizeRealtimeChannel(driverUser)).resolves.toBe('user:user-driver');
    await expect(service.authorizeRealtimeChannel(driverUser, 'events')).resolves.toBe('user:user-driver');
    await expect(service.authorizeRealtimeChannel(driverUser, 'user:user-driver')).resolves.toBe('user:user-driver');
  });

  it('rejects subscription to another user channel', async () => {
    await expect(service.authorizeRealtimeChannel(driverUser, 'user:user-vendor')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows driver channel only for the owning driver', async () => {
    await expect(service.authorizeRealtimeChannel(driverUser, 'driver:driver-1')).resolves.toBe('driver:driver-1');
    await expect(service.authorizeRealtimeChannel(vendorUser, 'driver:driver-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorizeRealtimeChannel(driverUser, 'driver:driver-999')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows vendor channel only for the owning vendor', async () => {
    await expect(service.authorizeRealtimeChannel(vendorUser, 'vendor:vendor-1')).resolves.toBe('vendor:vendor-1');
    await expect(service.authorizeRealtimeChannel(driverUser, 'vendor:vendor-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('restricts admin and broadcast channels to ADMIN/OPS', async () => {
    await expect(service.authorizeRealtimeChannel(adminUser, 'admin:finance')).resolves.toBe('admin:finance');
    await expect(service.authorizeRealtimeChannel(adminUser, 'broadcast:all')).resolves.toBe('broadcast:all');
    await expect(service.authorizeRealtimeChannel(driverUser, 'admin:finance')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorizeRealtimeChannel(driverUser, 'broadcast:all')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('enforces corporate tenant scoping', async () => {
    await expect(service.authorizeRealtimeChannel(corpAdmin, 'corporate:tenant-1')).resolves.toBe('corporate:tenant-1');
    await expect(service.authorizeRealtimeChannel(corpAdmin, 'corporate:tenant-1:sos')).resolves.toBe('corporate:tenant-1:sos');
    await expect(service.authorizeRealtimeChannel(corpAdmin, 'corporate:tenant-2')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorizeRealtimeChannel(corpManager, 'corporate:tenant-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorizeRealtimeChannel(driverUser, 'corporate:tenant-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorizeRealtimeChannel(adminUser, 'corporate:tenant-2')).resolves.toBe('corporate:tenant-2');
  });

  it('allows trip channel only for participants', async () => {
    await expect(service.authorizeRealtimeChannel(driverUser, 'trip:trip-1')).resolves.toBe('trip:trip-1');
    await expect(service.authorizeRealtimeChannel(vendorUser, 'trip:trip-1')).resolves.toBe('trip:trip-1');
    await expect(service.authorizeRealtimeChannel(adminUser, 'trip:trip-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorizeRealtimeChannel(driverUser, 'trip:nonexistent')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects unknown channel prefixes', async () => {
    await expect(service.authorizeRealtimeChannel(driverUser, 'secret:channel')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorizeRealtimeChannel(driverUser, 'route:route-1')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('Phase 4d: 100m geofence robustness', () => {
  it('isValidLatLng accepts valid and rejects out-of-range coordinates', () => {
    expect(isValidLatLng(28.6139, 77.209)).toBe(true);
    expect(isValidLatLng(-33.86, 151.2)).toBe(true);
    expect(isValidLatLng(91, 0)).toBe(false);
    expect(isValidLatLng(0, 181)).toBe(false);
    expect(isValidLatLng(NaN, 0)).toBe(false);
    expect(isValidLatLng(Infinity, 0)).toBe(false);
  });

  it('resolveEffectiveTripCoordinates nulls out-of-range coordinate pairs', () => {
    const corrupt = resolveEffectiveTripCoordinates({
      pickupLat: 999,
      pickupLng: 999,
      dropLat: 28.6,
      dropLng: 77.2,
    });
    expect(corrupt.pickupLat).toBeNull();
    expect(corrupt.pickupLng).toBeNull();
    expect(corrupt.dropLat).toBe(28.6);

    const valid = resolveEffectiveTripCoordinates({
      pickupLat: '28.6139',
      pickupLng: '77.2090',
      dropLat: '19.0760',
      dropLng: '72.8777',
    });
    expect(valid.pickupLat).toBeCloseTo(28.6139);
    expect(valid.dropLng).toBeCloseTo(72.8777);
  });

  it('computeTripGeofenceStatus never reports canMarkArrived for corrupt positions', () => {
    const trip = {
      status: TripStatus.ASSIGNED,
      pickupLat: 28.6139,
      pickupLng: 77.209,
      dropLat: 19.076,
      dropLng: 72.8777,
    };
    // Driver position with impossible latitude must not satisfy the geofence.
    const corruptPos = { latitude: 999, longitude: 999 };
    const res = computeTripGeofenceStatus(trip, corruptPos as any, UserRole.DRIVER);
    expect(res.pickupDistanceMeters).not.toBeLessThanOrEqual(res.geofenceRadiusMeters);
    expect(res.canMarkArrived).toBe(false);

    // NaN distance must also fail closed.
    const nanPos = { latitude: NaN, longitude: NaN };
    const res2 = computeTripGeofenceStatus(trip, nanPos as any, UserRole.DRIVER);
    expect(res2.canMarkArrived).toBe(false);
    expect(res2.canCompleteTrip).toBe(false);
  });
});
