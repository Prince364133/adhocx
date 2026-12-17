'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FleetLiveOpsResponseDto, FleetLiveOpsRideDto } from '@adhocx/contracts';
import { MapPin, RefreshCw } from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { ErrorState, SideDrawer, StatusBadge } from './StatePrimitives';

export interface LiveMapDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  data?: FleetLiveOpsResponseDto | null;
  onRefresh?: () => Promise<void> | void;
  onSelectRide?: (ride: FleetLiveOpsRideDto) => void;
}

const DEFAULT_MAP_CENTER = { lat: 17.385, lng: 78.4867 };

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const LiveMapDrawer: React.FC<LiveMapDrawerProps> = ({
  isOpen,
  onClose,
  data: externalData,
  onRefresh,
  onSelectRide,
}) => {
  const [internalData, setInternalData] = useState<FleetLiveOpsResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeMarkerId, setActiveMarkerId] = useState<string | null>(null);

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '';
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(
    apiKey ? null : 'Google Maps API key (NEXT_PUBLIC_GOOGLE_MAPS_KEY) is not configured.',
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const infoWindowRef = useRef<any>(null);

  const data = externalData !== undefined ? externalData : internalData;

  const fetchSelf = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.getLiveOperations({ status: 'ALL' });
      setInternalData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live map locations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || externalData !== undefined) return;
    void fetchSelf();
  }, [isOpen, externalData, fetchSelf]);

  // Load Google Maps JavaScript SDK when drawer opens
  useEffect(() => {
    if (!isOpen || !apiKey) return;

    const existingMaps = (window as any).google?.maps;
    if (
      existingMaps &&
      (typeof existingMaps.Map === 'function' || typeof existingMaps.importLibrary === 'function')
    ) {
      setMapReady(true);
      setMapError(null);
      return;
    }

    const existingScript = document.getElementById('google-maps-script') as HTMLScriptElement | null;
    if (existingScript) {
      const handleLoad = () => {
        setMapReady(true);
        setMapError(null);
      };
      const handleErr = () => setMapError('Failed to load Google Maps JavaScript SDK.');
      existingScript.addEventListener('load', handleLoad);
      existingScript.addEventListener('error', handleErr);
      return () => {
        existingScript.removeEventListener('load', handleLoad);
        existingScript.removeEventListener('error', handleErr);
      };
    }

    const script = document.createElement('script');
    script.id = 'google-maps-script';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=geometry,marker`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      setMapReady(true);
      setMapError(null);
    };
    script.onerror = () => {
      setMapError('Unable to reach Google Maps API. Verify key restrictions or network access.');
    };
    document.head.appendChild(script);
  }, [isOpen, apiKey]);

  const handleRefresh = async () => {
    if (onRefresh) {
      setLoading(true);
      try {
        await onRefresh();
      } finally {
        setLoading(false);
      }
      return;
    }
    await fetchSelf();
  };

  const rides = data?.rides || [];
  const ridesWithLocation = useMemo(
    () =>
      (data?.rides || []).filter(
        (r) =>
          r.lastLocation &&
          Number.isFinite(r.lastLocation.latitude) &&
          Number.isFinite(r.lastLocation.longitude),
      ),
    [data?.rides],
  );
  const freshCount = ridesWithLocation.filter((r) => !r.lastLocation?.isStale).length;

  // Render & update Google Map + driver markers
  useEffect(() => {
    if (!isOpen || !mapReady || !containerRef.current) return;
    let cancelled = false;

    async function renderGoogleMap() {
      const google = (window as any).google;
      if (!google?.maps || !containerRef.current || cancelled) return;

      let MapConstructor = google.maps.Map;
      if (typeof MapConstructor !== 'function' && typeof google.maps.importLibrary === 'function') {
        try {
          const lib = await google.maps.importLibrary('maps');
          MapConstructor = lib.Map;
        } catch (err: any) {
          if (!cancelled) setMapError(err?.message || 'Unable to initialize Google Maps library.');
          return;
        }
      }
      if (typeof MapConstructor !== 'function' || cancelled) return;

      if (!mapRef.current) {
        mapRef.current = new MapConstructor(containerRef.current, {
          center: DEFAULT_MAP_CENTER,
          zoom: 11,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
        });
      }

      const map = mapRef.current;

      if (!infoWindowRef.current) {
        infoWindowRef.current = new google.maps.InfoWindow();
      }

      // Clear previous markers
      for (const m of markersRef.current) {
        m.setMap(null);
      }
      markersRef.current = [];

      if (ridesWithLocation.length === 0) {
        map.setCenter(DEFAULT_MAP_CENTER);
        map.setZoom(11);
        return;
      }

      const bounds = new google.maps.LatLngBounds();

      for (const ride of ridesWithLocation) {
        const loc = ride.lastLocation!;
        const position = { lat: loc.latitude, lng: loc.longitude };
        bounds.extend(position);

        const isSelected = activeMarkerId === ride.tripId;
        const fillColor = loc.isStale ? '#d97706' : '#4f46e5';

        const marker = new google.maps.Marker({
          map,
          position,
          title: `${ride.driverName} (${ride.vehiclePlate || 'No plate'})`,
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: isSelected ? 10 : 8,
            fillColor,
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
          },
          zIndex: isSelected ? 10 : 1,
        });

        marker.addListener('click', () => {
          setActiveMarkerId(ride.tripId);
          onSelectRide?.(ride);

          const html = `
            <div style="font-family:sans-serif;font-size:12px;line-height:1.45;min-width:180px;">
              <div style="font-weight:700;color:#0f172a;">${escapeHtml(ride.driverName)} · ${escapeHtml(ride.vehiclePlate || 'No plate')}</div>
              <div style="color:#475569;margin-top:2px;">${escapeHtml(ride.pickupAddress)} → ${escapeHtml(ride.dropAddress)}</div>
              <div style="color:#64748b;margin-top:4px;">${loc.isStale ? 'Delayed GPS' : 'Live GPS'} · ${escapeHtml(new Date(loc.recordedAt).toLocaleTimeString())}</div>
            </div>
          `;
          infoWindowRef.current.setContent(html);
          infoWindowRef.current.open(map, marker);
        });

        markersRef.current.push(marker);
      }

      if (ridesWithLocation.length === 1) {
        const only = ridesWithLocation[0].lastLocation!;
        map.setCenter({ lat: only.latitude, lng: only.longitude });
        map.setZoom(14);
      } else {
        map.fitBounds(bounds, 48);
      }
    }

    void renderGoogleMap();

    return () => {
      cancelled = true;
    };
  }, [isOpen, mapReady, ridesWithLocation, activeMarkerId, onSelectRide]);

  // Reset map instance when drawer closes so reopening attaches cleanly
  useEffect(() => {
    if (!isOpen) {
      for (const m of markersRef.current) {
        m.setMap(null);
      }
      markersRef.current = [];
      mapRef.current = null;
      infoWindowRef.current = null;
    }
  }, [isOpen]);

  return (
    <SideDrawer
      isOpen={isOpen}
      title="Live Operations Map"
      subtitle={
        data?.lastRefreshedAt
          ? `Last refreshed ${new Date(data.lastRefreshedAt).toLocaleTimeString()} · ${freshCount} live / ${rides.length} active`
          : 'Real-time driver & active ride locations'
      }
      width="640px"
      onClose={onClose}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {/* Map Toolbar & Legend */}
        <div
          className="fleet-card-tight"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.6rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: 'var(--brand-primary)' }} />
              <span>Live GPS ({freshCount})</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: 'var(--color-warning)' }} />
              <span>Delayed GPS ({ridesWithLocation.length - freshCount})</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading}
            className="fleet-btn fleet-btn-sm fleet-btn-primary"
          >
            <RefreshCw size={13} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>

        {error && <ErrorState message={error} onRetry={() => void handleRefresh()} />}

        {/* Google Maps Viewport */}
        <div
          className="fleet-card-tight"
          style={{
            padding: 0,
            overflow: 'hidden',
            position: 'relative',
            minHeight: '360px',
            background: 'var(--bg-surface-muted)',
          }}
        >
          {mapError ? (
            <div
              style={{
                height: '360px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1.5rem',
                textAlign: 'center',
                gap: '0.5rem',
              }}
            >
              <MapPin size={22} color="var(--text-muted)" />
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                Google Maps Unavailable
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', maxWidth: '360px' }}>
                {mapError}
              </div>
            </div>
          ) : (
            <div
              ref={containerRef}
              style={{ width: '100%', height: '360px' }}
              aria-label="Google Maps live driver locations"
            />
          )}

          {ridesWithLocation.length === 0 && !mapError && (
            <div
              style={{
                position: 'absolute',
                left: '12px',
                right: '12px',
                bottom: '12px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '8px',
                padding: '0.55rem 0.75rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: '0.76rem',
                color: 'var(--text-secondary)',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.1)',
                pointerEvents: 'none',
              }}
            >
              <MapPin size={14} color="var(--brand-primary)" style={{ flexShrink: 0 }} />
              <span>
                No active rides currently report valid GPS coordinates (stale threshold:{' '}
                {data?.locationStaleAfterSeconds ?? 120}s).
              </span>
            </div>
          )}
        </div>

        {/* Marker Details List */}
        {ridesWithLocation.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {ridesWithLocation.map((r) => {
              const loc = r.lastLocation!;
              const isSelected = activeMarkerId === r.tripId;
              return (
                <div
                  key={r.tripId}
                  onClick={() => {
                    setActiveMarkerId(r.tripId);
                    onSelectRide?.(r);
                    if (mapRef.current) {
                      mapRef.current.panTo({ lat: loc.latitude, lng: loc.longitude });
                      mapRef.current.setZoom(14);
                    }
                  }}
                  className="fleet-card-tight"
                  style={{
                    cursor: 'pointer',
                    borderColor: isSelected ? 'var(--brand-primary)' : 'var(--border-subtle)',
                    background: isSelected ? 'var(--brand-primary-subtle)' : 'var(--bg-surface)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.83rem' }}>
                      {r.driverName} · {r.vehiclePlate || 'No plate'}
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    {r.pickupAddress} → {r.dropAddress}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    GPS: {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)} ·{' '}
                    {loc.isStale ? 'Delayed' : 'Live'} ({new Date(loc.recordedAt).toLocaleTimeString()})
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </SideDrawer>
  );
};
