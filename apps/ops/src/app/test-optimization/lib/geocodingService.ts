import type { GeocodedPoint } from '../types.ts';

const GOOGLE_API_KEY =
  process.env.GOOGLE_MAPS_API_KEY ||
  process.env.GOOGLE_ROUTES_API_KEY ||
  process.env.GOOGLE_MAPS_BROWSER_API_KEY ||
  process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ||
  '';

// In-memory geocode cache for this session with LRU capacity protection
const MAX_GEOCODE_CACHE_ENTRIES = 5000;
const sessionGeocodeCache = new Map<string, GeocodedPoint>();

function cacheGeocodedPoint(key: string, point: GeocodedPoint) {
  if (sessionGeocodeCache.size >= MAX_GEOCODE_CACHE_ENTRIES) {
    const oldestKey = sessionGeocodeCache.keys().next().value;
    if (oldestKey) sessionGeocodeCache.delete(oldestKey);
  }
  sessionGeocodeCache.set(key, point);
}

/**
 * Normalizes an address string for consistent cache key lookup.
 */
export function normalizeAddressKey(address: string): string {
  return address.toLowerCase().trim().replace(/[\s,.-]+/g, ' ');
}

/**
 * Geocodes an address using Google Maps, with an in-memory cache.
 */
export async function geocodeAddress(
  address: string,
  referenceLat?: number,
  referenceLng?: number,
): Promise<GeocodedPoint> {
  const normKey = normalizeAddressKey(address);

  // 1. Session Memory Cache
  if (sessionGeocodeCache.has(normKey)) {
    return sessionGeocodeCache.get(normKey)!;
  }

  if (!GOOGLE_API_KEY) {
    throw new Error('Google Maps API key is required to geocode addresses.');
  }

  let placesError: unknown;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    let response: Response;
    try {
      const locationBias =
        referenceLat !== undefined &&
        referenceLng !== undefined &&
        Number.isFinite(referenceLat) &&
        Number.isFinite(referenceLng)
          ? {
              circle: {
                center: { latitude: referenceLat, longitude: referenceLng },
                radius: 40000.0,
              },
            }
          : undefined;
      response = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': GOOGLE_API_KEY,
          'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
        },
        body: JSON.stringify({
          textQuery: address,
          regionCode: 'IN',
          ...(locationBias ? { locationBias } : {}),
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      throw new Error(`Google Places API responded with ${response.status}.`);
    }

    const data = await response.json();
    const place = data.places?.find(
      (candidate: { location?: { latitude?: number; longitude?: number } }) =>
        typeof candidate.location?.latitude === 'number' &&
        typeof candidate.location?.longitude === 'number' &&
        Number.isFinite(candidate.location?.latitude) &&
        Number.isFinite(candidate.location?.longitude),
    );
    if (place?.location) {
      const point: GeocodedPoint = {
        lat: Number(place.location.latitude.toFixed(6)),
        lng: Number(place.location.longitude.toFixed(6)),
        formattedAddress: place.formattedAddress || address,
      };
      cacheGeocodedPoint(normKey, point);
      return point;
    }
    placesError = new Error('Google Places API returned no matching location.');
  } catch (error) {
    placesError = error;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let response: Response;
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        address,
      )}&region=in&key=${GOOGLE_API_KEY}`;
      response = await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      throw new Error(`Google Geocoding API responded with ${response.status}.`);
    }
    const data = await response.json();
    const location = data.results?.[0]?.geometry?.location;
    if (data.status === 'OK' && Number.isFinite(location?.lat) && Number.isFinite(location?.lng)) {
      const point: GeocodedPoint = {
        lat: Number(location.lat.toFixed(6)),
        lng: Number(location.lng.toFixed(6)),
        formattedAddress: data.results[0].formatted_address || address,
      };
      cacheGeocodedPoint(normKey, point);
      return point;
    }
    throw new Error(`Google Geocoding API returned ${data.status || 'no result'}.`);
  } catch (error) {
    const placesMessage = placesError instanceof Error ? ` ${placesError.message}` : '';
    const geocodingMessage = error instanceof Error ? error.message : 'Unknown geocoding failure.';
    throw new Error(`Could not geocode address.${placesMessage} ${geocodingMessage}`, {
      cause: error,
    });
  }
}

/**
 * Batch geocodes multiple addresses concurrently with a bounded concurrency pool.
 */
export async function batchGeocodeAddresses(
  addresses: string[],
  referenceLat?: number,
  referenceLng?: number,
  concurrency = 5,
): Promise<Map<string, GeocodedPoint>> {
  const uniqueAddresses = Array.from(new Set(addresses));
  const results = new Map<string, GeocodedPoint>();

  for (let i = 0; i < uniqueAddresses.length; i += concurrency) {
    const chunk = uniqueAddresses.slice(i, i + concurrency);
    const chunkPromises = chunk.map((addr) =>
      geocodeAddress(addr, referenceLat, referenceLng).then((pt) => {
        results.set(addr, pt);
      }),
    );
    await Promise.all(chunkPromises);
  }

  return results;
}
