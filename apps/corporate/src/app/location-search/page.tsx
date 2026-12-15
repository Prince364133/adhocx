'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { MapPin, Navigation, Search, X, Locate } from 'lucide-react';
import { PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import { Button } from '../../components/common/Buttons/Button';
import { useGoogleMapsApiKey } from '../../lib/maps/useGoogleMapsApiKey';
import styles from './LocationSearch.module.css';

interface SelectedLocation {
  address: string;
  latitude: number;
  longitude: number;
}

const DEFAULT_MAP_CENTER = { lat: 17.385, lng: 78.4867 };

function LocationSearchInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const mode = searchParams.get('mode') || 'pickup';
  const embedded = searchParams.get('embedded') === 'true';
  const initialQuery = searchParams.get('q') || '';
  const { apiKey, error: apiKeyError } = useGoogleMapsApiKey();

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const geocoderRef = useRef<any>(null);
  const reverseGeocodeRequest = useRef(0);
  const selectPointRef = useRef<(latitude: number, longitude: number) => void>(() => {});

  const [query, setQuery] = useState(initialQuery);
  const [selectedLocation, setSelectedLocation] = useState<SelectedLocation | null>(null);
  const [loading, setLoading] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapInitialized, setMapInitialized] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [reverseGeocoding, setReverseGeocoding] = useState(false);
  const [reverseGeocodeError, setReverseGeocodeError] = useState<string | null>(null);
  const [gettingLocation, setGettingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  useEffect(() => {
    if (!embedded) return;

    const previousBackgroundColor = document.body.style.backgroundColor;
    document.body.style.backgroundColor = 'transparent';
    return () => {
      document.body.style.backgroundColor = previousBackgroundColor;
    };
  }, [embedded]);

  useEffect(() => {
    if (apiKeyError) setMapError(apiKeyError);
  }, [apiKeyError]);

  const placeMarker = useCallback((location: SelectedLocation) => {
    const maps = (window as any).google?.maps;
    const map = mapRef.current;
    if (!maps || !map) return;

    const position = { lat: location.latitude, lng: location.longitude };
    if (!markerRef.current) {
      markerRef.current = new maps.Marker({
        map,
        position,
        draggable: true,
        title: 'Drag to adjust the location',
      });
      markerRef.current.addListener('dragend', (event: any) => {
        if (event.latLng) {
          selectPointRef.current(event.latLng.lat(), event.latLng.lng());
        }
      });
    } else {
      markerRef.current.setPosition(position);
    }

    map.panTo(position);
    map.setZoom(Math.max(Number(map.getZoom()) || 12, 16));
  }, []);

  const selectPoint = useCallback((latitude: number, longitude: number) => {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

    const location = {
      address: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
      latitude,
      longitude,
    };
    const requestId = ++reverseGeocodeRequest.current;
    setSelectedLocation(location);
    setQuery(location.address);
    setReverseGeocodeError(null);
    setReverseGeocoding(true);
    placeMarker(location);

    if (!geocoderRef.current) {
      setReverseGeocoding(false);
      setReverseGeocodeError('Google address lookup is not ready. The selected coordinates can still be used.');
      return;
    }

    try {
      geocoderRef.current.geocode(
        { location: { lat: latitude, lng: longitude } },
        (results: Array<{ formatted_address?: string }> | null, status: string) => {
          if (requestId !== reverseGeocodeRequest.current) return;

          setReverseGeocoding(false);
          const address = status === 'OK' ? results?.[0]?.formatted_address : undefined;
          if (address) {
            setSelectedLocation({ ...location, address });
            setQuery(address);
          } else {
            setReverseGeocodeError('Google could not find a street address for this pin. Its coordinates can still be used.');
          }
        },
      );
    } catch (error) {
      if (requestId === reverseGeocodeRequest.current) {
        setReverseGeocoding(false);
        setReverseGeocodeError(error instanceof Error ? error.message : 'Google address lookup failed.');
      }
    }
  }, [placeMarker]);

  selectPointRef.current = selectPoint;

  const searchLocations = useCallback(async (searchQuery: string) => {
    const address = searchQuery.trim();
    if (!address) {
      setSearchError('Enter an address, landmark, or place name to search.');
      return;
    }
    if (!geocoderRef.current) {
      setSearchError('Google Maps is still loading. Try searching again in a moment.');
      return;
    }

    setLoading(true);
    setSearchError(null);
    setReverseGeocodeError(null);
    try {
      const location = await new Promise<SelectedLocation>((resolve, reject) => {
        geocoderRef.current.geocode(
          { address },
          (results: Array<{ formatted_address?: string; geometry?: { location?: any } }> | null, status: string) => {
            const result = results?.[0];
            const position = result?.geometry?.location;
            if (status === 'OK' && result?.formatted_address && position) {
              resolve({
                address: result.formatted_address,
                latitude: position.lat(),
                longitude: position.lng(),
              });
              return;
            }

            const statusMessage = status === 'ZERO_RESULTS'
              ? 'No matching location was found. Try a more specific address.'
              : status === 'REQUEST_DENIED'
                ? 'Google rejected the Geocoding request. Enable Geocoding API and check browser-key referrer restrictions and billing.'
                : `Google location search failed (${status}).`;
            reject(new Error(statusMessage));
          },
        );
      });
      setSelectedLocation(location);
      setQuery(location.address);
      placeMarker(location);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Google could not find that location. Try another search.');
    } finally {
      setLoading(false);
    }
  }, [placeMarker]);

  useEffect(() => {
    if (!initialQuery || !mapInitialized) return;
    void searchLocations(initialQuery);
  }, [initialQuery, mapInitialized, searchLocations]);

  useEffect(() => {
    if (!apiKey) return;

    const maps = (window as any).google?.maps;
    if (typeof maps?.Map === 'function' || typeof maps?.importLibrary === 'function') {
      setMapReady(true);
      setMapError(null);
      return;
    }

    const existingScript = document.getElementById('google-maps-script') as HTMLScriptElement | null;
    const handleLoad = () => {
      const loadedMaps = (window as any).google?.maps;
      if (typeof loadedMaps?.Map === 'function' || typeof loadedMaps?.importLibrary === 'function') {
        setMapReady(true);
        setMapError(null);
      } else {
        setMapError('Google Maps loaded without the Maps JavaScript library.');
      }
    };
    const handleError = () => {
      setMapError('Unable to load Google Maps. Check the browser key restrictions and network access.');
    };

    if (existingScript) {
      existingScript.addEventListener('load', handleLoad);
      existingScript.addEventListener('error', handleError);
      return () => {
        existingScript.removeEventListener('load', handleLoad);
        existingScript.removeEventListener('error', handleError);
      };
    }

    const script = document.createElement('script');
    script.id = 'google-maps-script';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=geometry,marker`;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleError);
    document.head.appendChild(script);

    return () => {
      script.removeEventListener('load', handleLoad);
      script.removeEventListener('error', handleError);
    };
  }, [apiKey]);

  useEffect(() => {
    if (!mapReady || !mapContainerRef.current || mapRef.current) return;

    const mapContainer = mapContainerRef.current;
    let cancelled = false;
    let clickListener: { remove: () => void } | null = null;
    const initializeMap = async () => {
      const maps = (window as any).google?.maps;
      if (!maps) {
        setMapError('Google Maps is not available in this browser session.');
        return;
      }

      let MapConstructor = maps.Map;
      let GeocoderConstructor = maps.Geocoder;
      if (typeof maps.importLibrary === 'function') {
        try {
          const [mapLibrary, geocodingLibrary] = await Promise.all([
            typeof MapConstructor === 'function' ? Promise.resolve(null) : maps.importLibrary('maps'),
            typeof GeocoderConstructor === 'function' ? Promise.resolve(null) : maps.importLibrary('geocoding'),
          ]);
          MapConstructor = MapConstructor ?? mapLibrary?.Map;
          GeocoderConstructor = GeocoderConstructor ?? geocodingLibrary?.Geocoder;
        } catch (error) {
          if (!cancelled) {
            setMapError(error instanceof Error ? error.message : 'Unable to initialize the Google Maps libraries.');
          }
          return;
        }
      }
      if (cancelled || typeof MapConstructor !== 'function') {
        if (!cancelled) setMapError('Google Maps could not initialize the map library.');
        return;
      }

      const map = new MapConstructor(mapContainer, {
        center: DEFAULT_MAP_CENTER,
        zoom: 12,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
      });
      mapRef.current = map;
      geocoderRef.current = typeof GeocoderConstructor === 'function' ? new GeocoderConstructor() : null;
      setMapInitialized(true);
      clickListener = map.addListener('click', (event: any) => {
        if (event.latLng) {
          selectPointRef.current(event.latLng.lat(), event.latLng.lng());
        }
      });
    };
    void initializeMap();
    return () => {
      cancelled = true;
      clickListener?.remove();
      markerRef.current?.setMap(null);
      markerRef.current = null;
      geocoderRef.current = null;
      mapRef.current = null;
      setMapInitialized(false);
    };
  }, [mapReady]);

  useEffect(() => {
    if (!mapReady || !selectedLocation) return;
    placeMarker(selectedLocation);
  }, [mapReady, placeMarker, selectedLocation]);

  const handleSelect = () => {
    if (!selectedLocation || reverseGeocoding) return;
    if (embedded) {
      window.parent.postMessage(
        { type: 'location-picker-select', mode, location: selectedLocation },
        window.location.origin,
      );
      return;
    }
    sessionStorage.setItem('selectedLocation', JSON.stringify({ ...selectedLocation, mode }));
    router.push(searchParams.get('return') || '/custom-bookings');
  };

  const handleClose = () => {
    if (embedded) {
      window.parent.postMessage({ type: 'location-picker-close' }, window.location.origin);
      return;
    }
    router.push(searchParams.get('return') || '/custom-bookings');
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void searchLocations(query);
  };

  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported by your browser.');
      return;
    }

    setGettingLocation(true);
    setLocationError(null);
    setSearchError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setGettingLocation(false);
        selectPoint(latitude, longitude);
      },
      (error) => {
        setGettingLocation(false);
        let errorMessage = 'Unable to get your current location.';
        switch (error.code) {
          case error.PERMISSION_DENIED:
            errorMessage = 'Location permission denied. Please enable location access.';
            break;
          case error.POSITION_UNAVAILABLE:
            errorMessage = 'Location information is unavailable.';
            break;
          case error.TIMEOUT:
            errorMessage = 'Location request timed out. Please try again.';
            break;
        }
        setLocationError(errorMessage);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  };

  return (
    <div className={styles.overlay} onClick={handleClose}>
      <div className={styles.sheet} onClick={(event) => event.stopPropagation()}>
        <div className={styles.header}>
          <button type="button" onClick={handleClose} aria-label="Close location picker" className={styles.closeButton}>
            <X size={20} />
          </button>
          <div>
            <h2>{mode === 'pickup' ? 'Select pickup location' : 'Select drop location'}</h2>
            <p>Search an address, then click or drag the pin to fine-tune it.</p>
          </div>
        </div>

        <div className={styles.searchBar}>
          <form onSubmit={handleSubmit}>
            <div className={styles.searchInput}>
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search a location"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search address, landmark, or place name"
                autoFocus
              />
            </div>
            <Button type="submit" size="sm" disabled={loading || !mapInitialized || !query.trim()}>
              {loading ? 'Searching…' : 'Search'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleGetCurrentLocation}
              disabled={gettingLocation || !mapInitialized}
              title="Use your current location"
            >
              {gettingLocation ? (
                'Locating…'
              ) : (
                <>
                  <Locate size={14} />
                  Current Location
                </>
              )}
            </Button>
          </form>
          {searchError && <p className={styles.errorMessage} role="alert">{searchError}</p>}
          {locationError && <p className={styles.errorMessage} role="alert">{locationError}</p>}
        </div>

        <div className={styles.mapFrame}>
          <div ref={mapContainerRef} className={styles.mapCanvas} aria-label="Google Map location picker" />
          {mapError && <div className={styles.mapMessage} role="alert">{mapError}</div>}
          {!mapReady && !mapError && <div className={styles.mapMessage}>Loading Google Maps…</div>}
          {mapReady && (
            <div className={styles.mapHint}>
              <Navigation size={14} />
              Click the map to place the pin, or drag it to adjust.
            </div>
          )}
        </div>

        {reverseGeocodeError && <p className={styles.warningMessage} role="status">{reverseGeocodeError}</p>}

        <div className={styles.footer}>
          <div className={styles.selectedLocation}>
            <MapPin size={17} aria-hidden="true" />
            <div>
              <strong>{selectedLocation?.address || 'No location selected yet'}</strong>
              {selectedLocation && (
                <span>
                  {selectedLocation.latitude.toFixed(5)}, {selectedLocation.longitude.toFixed(5)}
                  {reverseGeocoding ? ' · Looking up address…' : ''}
                </span>
              )}
            </div>
          </div>
          <Button variant="primary" size="sm" onClick={handleSelect} disabled={!selectedLocation || reverseGeocoding}>
            Use this {mode === 'pickup' ? 'pickup' : 'drop'} location
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function LocationSearchPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton variant="table" />}>
      <LocationSearchInner />
    </Suspense>
  );
}
