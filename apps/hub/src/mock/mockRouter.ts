import driverMock from './driverMockData.json';
import tripMock from './tripMockData.json';

export const HUB_MOCK_MODE = true;

function stripQuery(endpoint: string): { path: string; search: URLSearchParams } {
  const [rawPath, rawQs = ''] = endpoint.split('?');
  return {
    path: rawPath.replace(/\/+$/, '') || '/',
    search: new URLSearchParams(rawQs),
  };
}

export function resolveAdminMock<T>(endpoint: string, method = 'GET'): T {
  const { path, search } = stripQuery(endpoint);

  if (method !== 'GET') {
    return { success: true, id: driverMock.driverId } as T;
  }

  if (/^\/admin\/drivers\/[^/]+\/analytics$/.test(path)) {
    const granularity = search.get('granularity') || 'month';
    return (granularity === 'day' ? driverMock.analyticsDay : driverMock.analyticsMonth) as unknown as T;
  }

  if (/^\/admin\/drivers\/[^/]+\/availability-logs$/.test(path)) {
    return driverMock.availabilityLogs as unknown as T;
  }

  if (/^\/admin\/drivers\/[^/]+\/trips$/.test(path)) {
    const statusFilter = search.get('status');
    const items = statusFilter
      ? driverMock.unifiedTrips.filter((t) => t.status === statusFilter)
      : driverMock.unifiedTrips;
    return {
      items,
      total: items.length,
      page: 1,
      limit: 50,
      totalPages: 1,
    } as unknown as T;
  }

  if (/^\/admin\/drivers\/[^/]+$/.test(path)) {
    return driverMock.adminDriver as unknown as T;
  }

  if (/^\/admin\/trips\/[^/]+\/route-geometry$/.test(path)) {
    const trip = driverMock.unifiedTrips[1] || driverMock.unifiedTrips[0];
    return {
      tripId: trip.id,
      pickup: {
        lat: trip.pickupLat ?? 12.985,
        lng: trip.pickupLng ?? 77.7366,
        address: trip.pickupAddress,
      },
      drop: {
        lat: trip.dropLat ?? 13.1986,
        lng: trip.dropLng ?? 77.7066,
        address: trip.dropAddress,
      },
      encodedPolyline: null,
      decodedPath: [
        [12.985, 77.7366],
        [13.045, 77.695],
        [13.128, 77.682],
        [13.1986, 77.7066],
      ],
      recordedPath: [
        { lat: 12.985, lng: 77.7366, speedKph: 28, recordedAt: '2026-12-16T05:10:00.000Z' },
        { lat: 13.045, lng: 77.695, speedKph: 46, recordedAt: '2026-12-16T05:32:00.000Z' },
        { lat: 13.128, lng: 77.682, speedKph: 62, recordedAt: '2026-12-16T05:54:00.000Z' },
        { lat: 13.1986, lng: 77.7066, speedKph: 14, recordedAt: '2026-12-16T06:18:00.000Z' },
      ],
    } as unknown as T;
  }

  if (/^\/corporate\/routes\/[^/]+\/directions$/.test(path)) {
    return {
      routeId: tripMock.routeId,
      encodedPolyline: '',
      decodedPath: tripMock.routeDirections.pathTuples,
      legs: tripMock.routeDirections.legs,
      distanceMeters: tripMock.routeDirections.totalDistanceMeters,
      durationSeconds: tripMock.routeDirections.totalDurationSeconds,
    } as unknown as T;
  }

  if (/^\/admin\/finance\/driver\/[^/]+$/.test(path)) {
    return driverMock.financialHistory as unknown as T;
  }

  if (/^\/admin\/fleets/.test(path)) {
    return {
      items: driverMock.fleetsList,
      total: driverMock.fleetsList.length,
      page: 1,
      limit: 100,
      totalPages: 1,
    } as unknown as T;
  }

  if (path === '/pricing/tiers') {
    return driverMock.pricingTiers as unknown as T;
  }

  if (/^\/admin\/(vendors|fleets|corporates|vehicles)\/[^/]+\/documents$/.test(path)) {
    return {
      documents: driverMock.adminDriver.documents,
      kycDocuments: {},
    } as unknown as T;
  }

  if (/^\/admin\/trips\/[^/]+\/lifecycle$/.test(path)) {
    return tripMock.adminTripLifecycle as unknown as T;
  }

  return {} as T;
}

export function resolveFleetMock<T>(endpoint: string, method = 'GET'): T {
  const { path, search } = stripQuery(endpoint);

  if (method !== 'GET') {
    return { success: true } as T;
  }

  if (/^\/drivers\/[^/]+$/.test(path)) {
    return driverMock.fleetDriver as unknown as T;
  }

  if (/^\/trips\/[^/]+$/.test(path)) {
    const source = search.get('source');
    if (source === 'CORPORATE_ETS') {
      return tripMock.fleetCorporateEtsTrip as unknown as T;
    }
    return tripMock.fleetOnDemandTrip as unknown as T;
  }

  if (path === '/trips') {
    return {
      items: driverMock.fleetDriver.trips,
      total: driverMock.fleetDriver.trips.length,
      page: 1,
      limit: 20,
    } as unknown as T;
  }

  if (path === '/drivers') {
    return {
      items: [driverMock.fleetDriver],
      total: 1,
      page: 1,
      limit: 20,
    } as unknown as T;
  }

  return {} as T;
}

export function resolveOpsMock<T>(endpoint: string, method = 'GET'): T {
  const { path } = stripQuery(endpoint);

  if (method !== 'GET') {
    return tripMock.corporateRoute as unknown as T;
  }

  if (/^\/corporate\/ops\/drivers\/[^/]+$/.test(path)) {
    return driverMock.opsDriver as unknown as T;
  }

  if (/^\/corporate\/ops\/routes\/[^/]+\/detail$/.test(path)) {
    return {
      route: tripMock.corporateRoute,
      livePosition: tripMock.corporateRoute.gps,
    } as unknown as T;
  }

  if (/^\/corporate\/routes\/[^/]+\/directions$/.test(path)) {
    return tripMock.routeDirections as unknown as T;
  }

  if (/^\/corporate\/routes\/[^/]+$/.test(path)) {
    return {
      ...tripMock.corporateRoute,
      directions: tripMock.routeDirections,
    } as unknown as T;
  }

  if (/^\/corporate\/ops\/routes\/[^/]+\/eligible-drivers$/.test(path)) {
    return {
      items: [
        {
          id: driverMock.driverId,
          fullName: driverMock.adminDriver.fullName,
          phone: driverMock.adminDriver.phone,
          vehiclePlate: driverMock.adminDriver.vehiclePlate,
          vehicleModel: driverMock.adminDriver.vehicleModel,
          vehicleType: driverMock.adminDriver.vehicleType,
          distanceKm: 1.4,
        },
      ],
    } as unknown as T;
  }

  if (path === '/pricing/tiers') {
    return driverMock.pricingTiers as unknown as T;
  }

  return {} as T;
}

export function resolveCorporateMock<T>(endpoint: string, method = 'GET'): T {
  const { path } = stripQuery(endpoint);

  if (method !== 'GET') {
    return { success: true } as T;
  }

  if (/^\/corporate\/tenants\/[^/]+\/offices$/.test(path)) {
    return [tripMock.corporateRoute.office] as unknown as T;
  }

  if (/^\/corporate\/tenants\/[^/]+$/.test(path)) {
    return tripMock.corporateRoute.tenant as unknown as T;
  }

  if (path === '/corporate/routes/portal' || path === '/corporate/routes') {
    return [tripMock.corporateRoute] as unknown as T;
  }

  if (/^\/corporate\/routes\/[^/]+\/directions$/.test(path)) {
    return tripMock.routeDirections as unknown as T;
  }

  if (/^\/corporate\/routes\/[^/]+$/.test(path)) {
    return {
      ...tripMock.corporateRoute,
      directions: tripMock.routeDirections,
    } as unknown as T;
  }

  if (/^\/corporate\/trips\/routes\/[^/]+\/tracking$/.test(path)) {
    return tripMock.routeTracking as unknown as T;
  }

  if (/^\/corporate\/trips\/routes\/[^/]+\/timeline$/.test(path)) {
    return { routeId: tripMock.routeId, items: [], truncated: false } as unknown as T;
  }

  if (path === '/corporate/trips/requests') {
    return {
      items: [tripMock.bookingRequestItem],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    } as unknown as T;
  }

  if (path === '/corporate/custom-bookings/bookings') {
    return {
      items: [tripMock.customBookingListItem],
      total: 1,
      page: 1,
      pageSize: 100,
      totalPages: 1,
    } as unknown as T;
  }

  if (/^\/trips\/[^/]+$/.test(path)) {
    return tripMock.customTripDetail as unknown as T;
  }

  return {} as T;
}

export { driverMock, tripMock };
