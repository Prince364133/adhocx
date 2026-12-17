import { setBounded } from '../../../common/utils/bounded-map';
import { Injectable, Logger } from '@nestjs/common';
import * as https from 'https';
import { createHash } from 'crypto';
import { RedisService } from '../../../redis/redis.service';

export interface GeocodedAddressResult {
  lat: number;
  lng: number;
  matchedAddress: string;
  partialMatch: boolean;
  isRealGeocode: boolean;
}

export interface ReverseGeocodedAddressResult {
  formattedAddress: string;
  houseNumber: string;
  building: string;
  locality: string;
  landmark: string;
  city: string;
  state: string;
  pinCode: string;
}

export interface PlaceSuggestion {
  placeId: string;
  description: string;
  mainText: string;
  secondaryText: string;
}

@Injectable()
export class GoogleGeocodingAdapter {
  private readonly logger = new Logger(GoogleGeocodingAdapter.name);
  private readonly apiKey: string;
  private readonly memoryCache = new Map<string, GeocodedAddressResult>();

  constructor(private readonly redis: RedisService) {
    this.apiKey = process.env.GOOGLE_MAPS_API_KEY ?? '';
  }

  /** Full-address digest: a truncated prefix collided for long addresses in the same complex. */
  static cacheKey(normalized: string): string {
    return `corporate:geocode:v2:${createHash('sha256').update(normalized).digest('hex')}`;
  }

  /**
   * Geocodes an address string using Google Geocoding API with Redis & in-memory caching.
   */
  async geocode(address: string): Promise<GeocodedAddressResult> {
    const raw = (address || '').trim();
    if (!raw) {
      throw new Error('Address cannot be blank');
    }

    const normalized = raw.toLowerCase().replace(/\s+/g, ' ');

    // 1. Check in-memory cache
    const memCached = this.memoryCache.get(normalized);
    if (memCached) {
      return memCached;
    }

    // 2. Check Redis cache
    const redisKey = GoogleGeocodingAdapter.cacheKey(normalized);
    try {
      const redisCached = await this.redis.get(redisKey);
      if (redisCached) {
        const parsed: GeocodedAddressResult = JSON.parse(redisCached);
        setBounded(this.memoryCache, normalized, parsed, 5000);
        return parsed;
      }
    } catch {
      // Redis failover - proceed to API
    }

    if (!this.apiKey) {
      throw new Error('GOOGLE_MAPS_API_KEY is not configured; cannot geocode address.');
    }

    const result = await this.fetchGoogleGeocode(raw);
    setBounded(this.memoryCache, normalized, result, 5000);
    try {
      await this.redis.set(redisKey, JSON.stringify(result), 86400 * 7);
    } catch {
      // Redis is an optional cache; the verified Google result remains usable.
    }
    return result;
  }

  async reverseGeocode(
    latitude: number,
    longitude: number,
  ): Promise<ReverseGeocodedAddressResult> {
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new Error('A valid latitude and longitude are required');
    }
    if (!this.apiKey) {
      throw new Error('GOOGLE_MAPS_API_KEY is not configured; cannot reverse geocode');
    }

    return this.fetchGoogleReverseGeocode(latitude, longitude);
  }

  async autocomplete(input: string): Promise<PlaceSuggestion[]> {
    if (!input.trim()) return [];
    if (!this.apiKey) {
      throw new Error('GOOGLE_MAPS_API_KEY is not configured');
    }
    const query = new URLSearchParams({
      input: input.trim(),
      key: this.apiKey,
    }).toString();
    return new Promise((resolve, reject) => {
      const req = https.get(
        {
          hostname: 'maps.googleapis.com',
          path: `/maps/api/place/autocomplete/json?${query}`,
          timeout: 10000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              const payload = JSON.parse(data);
              if (payload.status !== 'OK' && payload.status !== 'ZERO_RESULTS') {
                return reject(new Error(`Places autocomplete status: ${payload.status}`));
              }
              resolve((payload.predictions ?? []).slice(0, 8).map((p: any) => ({
                placeId: p.place_id,
                description: p.description,
                mainText: p.structured_formatting?.main_text ?? p.description,
                secondaryText: p.structured_formatting?.secondary_text ?? '',
              })));
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', reject);
    });
  }

  async placeDetails(placeId: string): Promise<{
    latitude: number;
    longitude: number;
    formattedAddress: string;
  }> {
    if (!placeId) throw new Error('placeId is required');
    if (!this.apiKey) {
      throw new Error('GOOGLE_MAPS_API_KEY is not configured');
    }
    const query = new URLSearchParams({
      place_id: placeId,
      fields: 'geometry/location,formatted_address',
      key: this.apiKey,
    }).toString();
    return new Promise((resolve, reject) => {
      const req = https.get(
        {
          hostname: 'maps.googleapis.com',
          path: `/maps/api/place/details/json?${query}`,
          timeout: 10000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              const payload = JSON.parse(data);
              if (payload.status !== 'OK') {
                return reject(new Error(`Place details status: ${payload.status}`));
              }
              const location = payload.result?.geometry?.location;
              if (!location) return reject(new Error('Place has no location'));
              resolve({
                latitude: location.lat,
                longitude: location.lng,
                formattedAddress: payload.result?.formatted_address ?? '',
              });
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', reject);
    });
  }

  private fetchGoogleReverseGeocode(
    latitude: number,
    longitude: number,
  ): Promise<ReverseGeocodedAddressResult> {
    return new Promise((resolve, reject) => {
      const location = `${latitude},${longitude}`;
      const query = new URLSearchParams({
        latlng: location,
        key: this.apiKey,
      }).toString();
      const req = https.get(
        {
          hostname: 'maps.googleapis.com',
          path: `/maps/api/geocode/json?${query}`,
          timeout: 10000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode}: ${data}`));
              }
              const payload = JSON.parse(data);
              if (payload.status !== 'OK' || !payload.results?.length) {
                return reject(
                  new Error(
                    `Reverse geocode status: ${payload.status} (${payload.error_message || 'No results'})`,
                  ),
                );
              }

              const result = payload.results[0];
              const components: Array<{
                long_name: string;
                types: string[];
              }> = result.address_components ?? [];
              const component = (...types: string[]) =>
                components.find((item) =>
                  types.some((type) => item.types?.includes(type)),
                )?.long_name ?? '';

              resolve({
                formattedAddress: result.formatted_address ?? '',
                houseNumber: component('street_number'),
                building: component('premise', 'route'),
                locality: component(
                  'neighborhood',
                  'sublocality_level_1',
                  'sublocality',
                  'sublocality_level_2',
                ),
                landmark: component('point_of_interest', 'establishment'),
                city: component(
                  'locality',
                  'postal_town',
                  'administrative_area_level_3',
                ),
                state: component('administrative_area_level_1'),
                pinCode: component('postal_code'),
              });
            } catch (error) {
              reject(error);
            }
          });
        },
      );

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Google reverse geocoding request timed out'));
      });
      req.on('error', reject);
    });
  }

  /**
   * Geocodes multiple addresses concurrently with a concurrency limit.
   */
  async batchGeocode(
    addresses: string[],
    concurrency = 6,
    onProgress?: (completed: number, total: number, address: string) => void,
  ): Promise<Map<string, GeocodedAddressResult>> {
    const unique = Array.from(new Set(addresses.map((a) => a.trim()).filter(Boolean)));
    const results = new Map<string, GeocodedAddressResult>();
    let completed = 0;

    const queue = [...unique];
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length > 0) {
        const addr = queue.shift();
        if (!addr) break;
        try {
          const res = await this.geocode(addr);
          results.set(addr.toLowerCase(), res);
        } catch (err) {
          this.logger.error(`Failed to geocode "${addr}":`, err);
        }
        completed++;
        if (onProgress) {
          onProgress(completed, unique.length, addr);
        }
      }
    });

    await Promise.all(workers);
    return results;
  }

  private fetchGoogleGeocode(address: string): Promise<GeocodedAddressResult> {
    return new Promise((resolve, reject) => {
      const encoded = encodeURIComponent(address);
      const path = `/maps/api/geocode/json?address=${encoded}&key=${this.apiKey}`;

      const req = https.get(
        {
          hostname: 'maps.googleapis.com',
          path,
          timeout: 10000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode}: ${data}`));
              }
              const payload = JSON.parse(data);
              if (payload.status !== 'OK' || !payload.results || payload.results.length === 0) {
                return reject(new Error(`Geocode status: ${payload.status} (${payload.error_message || 'No results'})`));
              }
              const first = payload.results[0];
              const loc = first.geometry.location;
              resolve({
                lat: Number(loc.lat),
                lng: Number(loc.lng),
                matchedAddress: first.formatted_address || address,
                partialMatch: Boolean(first.partial_match),
                isRealGeocode: true,
              });
            } catch (err) {
              reject(err);
            }
          });
        },
      );

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Google Geocoding request timed out'));
      });
      req.on('error', reject);
    });
  }

}

