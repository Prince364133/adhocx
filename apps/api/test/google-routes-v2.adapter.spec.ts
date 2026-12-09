import { GoogleRoutesV2Adapter } from '../src/domains/corporate/routing/google-routes-v2.adapter';
import { CorporateRouteDirectionsService } from '../src/domains/corporate/routing/corporate-route-directions.service';

describe('GoogleRoutesV2Adapter & CorporateRouteDirectionsService road accuracy', () => {
  const originalKey = process.env.GOOGLE_MAPS_API_KEY;

  beforeEach(() => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-google-key';
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.GOOGLE_MAPS_API_KEY;
    } else {
      process.env.GOOGLE_MAPS_API_KEY = originalKey;
    }
    jest.restoreAllMocks();
  });

  it('omits departureTime for TRAFFIC_UNAWARE and requests HIGH_QUALITY polyline', async () => {
    const adapter = new GoogleRoutesV2Adapter();
    const postSpy = jest.spyOn(adapter as any, 'postJson').mockResolvedValue({
      routes: [
        {
          duration: '900s',
          distanceMeters: 4200,
          polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
          legs: [{ duration: '900s', distanceMeters: 4200 }],
        },
      ],
    });

    const result = await adapter.computeRoute(
      { lat: 17.3228, lng: 78.528 },
      [{ lat: 17.4316, lng: 78.5298 }],
      { lat: 17.5062, lng: 78.5562 },
      new Date('2026-12-09T10:00:00.000Z'),
      { routingPreference: 'TRAFFIC_UNAWARE', avoidTolls: true, avoidHighways: true },
    );

    expect(result.isRealRoad).toBe(true);
    expect(result.decodedPath.length).toBeGreaterThanOrEqual(2);

    const payload = JSON.parse(String(postSpy.mock.calls[0][2]));
    expect(payload.routingPreference).toBe('TRAFFIC_UNAWARE');
    expect(payload.departureTime).toBeUndefined();
    expect(payload.polylineQuality).toBe('HIGH_QUALITY');
    expect(payload.polylineEncoding).toBe('ENCODED_POLYLINE');
    expect(payload.optimizeWaypointOrder).toBe(false);
    expect(payload.routeModifiers).toEqual({ avoidTolls: true, avoidHighways: true });
  });

  it('clamps past departureTime into the future for TRAFFIC_AWARE_OPTIMAL', async () => {
    const adapter = new GoogleRoutesV2Adapter();
    const postSpy = jest.spyOn(adapter as any, 'postJson').mockResolvedValue({
      routes: [
        {
          duration: '600s',
          distanceMeters: 3000,
          polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
          legs: [{ duration: '600s', distanceMeters: 3000 }],
        },
      ],
    });

    const past = new Date(Date.now() - 3600_000);
    await adapter.computeRoute(
      { lat: 17.3228, lng: 78.528 },
      [],
      { lat: 17.4316, lng: 78.5298 },
      past,
      { routingPreference: 'TRAFFIC_AWARE_OPTIMAL' },
    );

    const payload = JSON.parse(String(postSpy.mock.calls[0][2]));
    expect(payload.routingPreference).toBe('TRAFFIC_AWARE_OPTIMAL');
    expect(Date.parse(payload.departureTime)).toBeGreaterThan(Date.now());
  });

  it('stitches leg polylines when top-level route polyline is omitted', async () => {
    const adapter = new GoogleRoutesV2Adapter();
    jest.spyOn(adapter as any, 'postJson').mockResolvedValue({
      routes: [
        {
          duration: '1200s',
          distanceMeters: 5000,
          legs: [
            { duration: '600s', distanceMeters: 2500, polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' } },
            { duration: '600s', distanceMeters: 2500, polyline: { encodedPolyline: '_mqNvxq`@_seK_seK' } },
          ],
        },
      ],
    });

    const result = await adapter.computeRoute(
      { lat: 17.3228, lng: 78.528 },
      [{ lat: 17.4316, lng: 78.5298 }],
      { lat: 17.5062, lng: 78.5562 },
      new Date(Date.now() + 300_000),
      { routingPreference: 'TRAFFIC_UNAWARE' },
    );

    expect(result.isRealRoad).toBe(true);
    expect(result.decodedPath.length).toBeGreaterThanOrEqual(4);
  });

  it('retries without routeModifiers if avoidTolls/avoidHighways fails', async () => {
    const adapter = new GoogleRoutesV2Adapter();
    const postSpy = jest
      .spyOn(adapter as any, 'postJson')
      .mockRejectedValueOnce(new Error('HTTP 400: no route with avoidHighways'))
      .mockResolvedValueOnce({
        routes: [
          {
            duration: '800s',
            distanceMeters: 4000,
            polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
            legs: [{ duration: '800s', distanceMeters: 4000 }],
          },
        ],
      });

    const result = await adapter.computeRoute(
      { lat: 17.3228, lng: 78.528 },
      [],
      { lat: 17.4316, lng: 78.5298 },
      new Date(),
      { routingPreference: 'TRAFFIC_UNAWARE', avoidTolls: true, avoidHighways: true },
    );

    expect(result.isRealRoad).toBe(true);
    expect(postSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(postSpy.mock.calls[1][2])).routeModifiers).toBeUndefined();
  });

  it('ignores stale fallback cache entries and skips caching fallback results', async () => {
    const redisStore = new Map<string, string>();
    redisStore.set(
      'corp:route:dir:route-1',
      JSON.stringify({ routeId: 'route-1', isRealRoad: false, decodedPath: [{ lat: 17.3, lng: 78.5 }] }),
    );
    const mockRedis: any = {
      acquireLockToken: jest.fn(async () => 'lock-1'),
      get: jest.fn(async (k: string) => redisStore.get(k) ?? null),
      set: jest.fn(async (k: string, v: string) => {
        redisStore.set(k, v);
      }),
    };
    const mockDb: any = {
      corporateTenantPolicy: { findFirst: jest.fn(async () => ({ routingPreference: 'TRAFFIC_UNAWARE' })) },
    };
    const mockAdapter: any = {
      computeRoute: jest.fn(async () => ({
        durationSeconds: 700,
        distanceMeters: 3200,
        distanceKm: 3.2,
        optimizedIntermediateWaypointIndex: [],
        legs: [{ durationSeconds: 700, distanceMeters: 3200 }],
        encodedPolyline: 'abc',
        decodedPath: [
          [17.3276, 78.529],
          [17.3228, 78.528],
        ],
        isRealRoad: true,
      })),
    };

    const service = new CorporateRouteDirectionsService(mockDb, mockAdapter, mockRedis);
    const res = await service.getDirectionsForRoute('route-1', {
      routeRecord: {
        id: 'route-1',
        tenantId: 'tenant-1',
        direction: 'LOGIN',
        targetPickup1Time: new Date('2026-12-09T03:10:00.000Z'),
        office: { id: 'off-1', name: 'HQ', addressText: 'Meerpet', latitude: 17.3228, longitude: 78.528 },
        stops: [
          {
            id: 'stop-1',
            stopSequence: 1,
            stopType: 'PICKUP',
            employeeId: 'emp-1',
            employeeName: 'Nanda',
            latitude: 17.3276,
            longitude: 78.529,
          },
          {
            id: 'stop-invalid',
            stopSequence: 2,
            stopType: 'PICKUP',
            employeeId: 'emp-2',
            employeeName: 'Ungeocoded',
            latitude: 0,
            longitude: 0,
          },
        ],
      },
    });

    expect(res.isRealRoad).toBe(true);
    expect(mockAdapter.computeRoute).toHaveBeenCalledTimes(1);
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    expect(res.legs).toHaveLength(1);
  });
});
