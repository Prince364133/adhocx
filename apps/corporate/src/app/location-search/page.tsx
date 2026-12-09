'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { MapPin, Navigation, Search, X } from 'lucide-react';
import { PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import { Button } from '../../components/common/Buttons/Button';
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
  const initialQuery = searchParams.get('q') || '';
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '';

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
  const [mapError, setMapError] = useState<string | null>(
    apiKey ? null : 'Google Maps browser API key (NEXT_PUBLIC_GOOGLE_MAPS_KEY) is not configured.',
  );
  const [searchError, setSearchError] = useState<string | null>(null);
  const [reverseGeocoding, setReverseGeocoding] = useState(false);
  const [reverseGeocodeError, setReverseGeocodeError] = useState<string | null>(null);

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
    if (typeof maps?.Map === 'function') {
      setMapReady(true);
      setMapError(null);
      return;
    }

    const existingScript = document.getElementById('google-maps-script') as HTMLScriptElement | null;
    const handleLoad = () => {
      if (typeof (window as any).google?.maps?.Map === 'function') {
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

    const maps = (window as any).google?.maps;
    if (typeof maps?.Map !== 'function') {
      setMapError('Google Maps is not available in this browser session.');
      return;
    }

    const map = new maps.Map(mapContainerRef.current, {
      center: DEFAULT_MAP_CENTER,
      zoom: 12,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: true,
    });
    mapRef.current = map;
    geocoderRef.current = new maps.Geocoder();
    setMapInitialized(true);
    const clickListener = map.addListener('click', (event: any) => {
      if (event.latLng) {
        selectPointRef.current(event.latLng.lat(), event.latLng.lng());
      }
    });

    return () => {
      clickListener.remove();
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
    sessionStorage.setItem('selectedLocation', JSON.stringify({ ...selectedLocation, mode }));
    router.push(searchParams.get('return') || '/custom-bookings');
  };

  const handleClose = () => {
    router.push(searchParams.get('return') || '/custom-bookings');
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void searchLocations(query);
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
          </form>
          {searchError && <p className={styles.errorMessage} role="alert">{searchError}</p>}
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
