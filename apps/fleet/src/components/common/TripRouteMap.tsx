'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';

export interface TripRouteMapStop {
  sequence: number;
  type: string;
  address: string;
  latitude?: number;
  longitude?: number;
  passengerName?: string;
  status?: string;
  plannedEta?: string;
}

export interface TripRouteMapProps {
  pickup: { address: string; lat?: number; lng?: number };
  drop: { address: string; lat?: number; lng?: number };
  stops: TripRouteMapStop[];
  distanceKm?: number;
  durationMinutes?: number;
  height?: number;
}

interface LatLngPoint {
  lat: number;
  lng: number;
}

const DEFAULT_CENTER = { lat: 17.385, lng: 78.4867 };

function isValidCoord(lat: unknown, lng: unknown): lat is number {
  const la = Number(lat);
  const ln = Number(lng);
  return (
    Number.isFinite(la) &&
    Number.isFinite(ln) &&
    la >= -90 &&
    la <= 90 &&
    ln >= -180 &&
    ln <= 180
  );
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Real Google Map for a fleet trip route: road polyline (Directions API when
 * available), pickup/drop pins, and numbered intermediate stop markers with
 * info windows. Falls back to a straight-line path when Directions is
 * unavailable and shows a clear empty state when coordinates are missing.
 */
export const TripRouteMap: React.FC<TripRouteMapProps> = ({
  pickup,
  drop,
  stops,
  distanceKm,
  durationMinutes,
  height = 300,
}) => {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '';
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const polylineRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(
    apiKey ? null : 'Google Maps API key (NEXT_PUBLIC_GOOGLE_MAPS_KEY) is not configured.',
  );

  const geoStops = useMemo(
    () =>
      [...stops]
        .filter((s) => isValidCoord(s.latitude, s.longitude))
        .sort((a, b) => a.sequence - b.sequence),
    [stops],
  );

  const pickupPoint = useMemo<LatLngPoint | null>(
    () => (isValidCoord(pickup.lat, pickup.lng) ? { lat: Number(pickup.lat), lng: Number(pickup.lng) } : null),
    [pickup.lat, pickup.lng],
  );
  const dropPoint = useMemo<LatLngPoint | null>(
    () => (isValidCoord(drop.lat, drop.lng) ? { lat: Number(drop.lat), lng: Number(drop.lng) } : null),
    [drop.lat, drop.lng],
  );

  const samePoint = (a: LatLngPoint, b: LatLngPoint) =>
    Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

  // Ordered route points: pickup → every geocoded stop → drop, de-duplicated.
  const routePoints = useMemo<LatLngPoint[]>(() => {
    const pts: LatLngPoint[] = [];
    const push = (p: LatLngPoint | null) => {
      if (p && (pts.length === 0 || !samePoint(pts[pts.length - 1], p))) pts.push(p);
    };
    push(pickupPoint);
    for (const s of geoStops) push({ lat: Number(s.latitude), lng: Number(s.longitude) });
    push(dropPoint);
    return pts;
  }, [pickupPoint, dropPoint, geoStops]);

  // Intermediate stops that do not coincide with the pickup/drop endpoints.
  const intermediateStops = useMemo(
    () =>
      geoStops.filter((s) => {
        const p = { lat: Number(s.latitude), lng: Number(s.longitude) };
        return !(
          (pickupPoint && samePoint(p, pickupPoint)) ||
          (dropPoint && samePoint(p, dropPoint))
        );
      }),
    [geoStops, pickupPoint, dropPoint],
  );

  const hasMapPoints = routePoints.length >= 1;

  // Load Google Maps JS SDK once
  useEffect(() => {
    if (!apiKey) return;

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
  }, [apiKey]);

  // Render map, road route, and markers
  useEffect(() => {
    if (!mapReady || !containerRef.current || !hasMapPoints) return;
    let cancelled = false;

    async function renderMap() {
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

      const center =
        routePoints.length === 1
          ? routePoints[0]
          : {
              lat: routePoints.reduce((s, p) => s + p.lat, 0) / routePoints.length,
              lng: routePoints.reduce((s, p) => s + p.lng, 0) / routePoints.length,
            };

      if (!mapRef.current) {
        mapRef.current = new MapConstructor(containerRef.current, {
          center,
          zoom: routePoints.length === 1 ? 14 : 12,
          mapTypeControl: false,
          streetViewControl: false,
          clickableIcons: false,
          fullscreenControl: true,
        });
      }
      const map = mapRef.current;

      if (!infoWindowRef.current && google.maps.InfoWindow) {
        infoWindowRef.current = new google.maps.InfoWindow();
      }

      for (const m of markersRef.current) m.setMap(null);
      markersRef.current = [];
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }

      const bounds = new google.maps.LatLngBounds();
      for (const p of routePoints) bounds.extend(p);

      const drawPath = (path: LatLngPoint[]) => {
        if (path.length < 2) return;
        polylineRef.current = new google.maps.Polyline({
          path,
          geodesic: true,
          strokeColor: '#4F46E5',
          strokeOpacity: 0.9,
          strokeWeight: 5,
          map,
        });
        for (const p of path) bounds.extend(p);
      };

      const addMarker = (
        pos: LatLngPoint,
        opts: { label: string; color: string; title: string; html: string; zIndex?: number },
      ) => {
        bounds.extend(pos);
        const marker = new google.maps.Marker({
          position: pos,
          map,
          label: { text: opts.label, color: '#FFFFFF', fontWeight: '700', fontSize: '11px' },
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 12,
            fillColor: opts.color,
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 2,
          },
          title: opts.title,
          zIndex: opts.zIndex ?? 10,
        });
        marker.addListener('click', () => {
          infoWindowRef.current?.setContent(
            `<div style="font-family:system-ui,sans-serif;min-width:180px;padding:4px 2px;color:#0f172a">${opts.html}</div>`,
          );
          infoWindowRef.current?.open(map, marker);
        });
        markersRef.current.push(marker);
      };

      // Try Directions API for the real road route; fall back to straight lines.
      let usedDirections = false;
      if (typeof google.maps.DirectionsService === 'function' && routePoints.length >= 2) {
        const waypoints = routePoints.slice(1, -1).map((p) => ({ location: p, stopover: true }));
        try {
          const directions = await new Promise<any>((resolve, reject) => {
            new google.maps.DirectionsService().route(
              {
                origin: routePoints[0],
                destination: routePoints[routePoints.length - 1],
                waypoints,
                travelMode: google.maps.TravelMode.DRIVING,
              },
              (result: any, status: any) => {
                if (status === 'OK' && result) resolve(result);
                else reject(new Error(`Directions status: ${status}`));
              },
            );
          });
          if (!cancelled && directions?.routes?.[0]?.overview_path) {
            const path = directions.routes[0].overview_path.map((p: any) => ({
              lat: p.lat(),
              lng: p.lng(),
            }));
            drawPath(path);
            usedDirections = true;
          }
        } catch {
          // Directions unavailable — fall back to straight-line path below.
        }
      }
      if (!usedDirections) {
        drawPath(routePoints);
      }

      // Pickup marker
      const pickupPos = pickupPoint ?? routePoints[0];
      addMarker(pickupPos, {
        label: 'P',
        color: '#10B981',
        title: 'Pickup',
        zIndex: 50,
        html: `<div style="font-weight:700;font-size:13px;color:#059669">Pickup</div><div style="font-size:12px;color:#475569">${escapeHtml(pickup.address)}</div>`,
      });

      // Intermediate stop markers (numbered by sequence)
      for (const s of intermediateStops) {
        const pos = { lat: Number(s.latitude), lng: Number(s.longitude) };
        const boarded = s.status === 'COMPLETED' || s.status === 'BOARDED';
        addMarker(pos, {
          label: String(s.sequence),
          color: boarded ? '#10B981' : '#4F46E5',
          title: `Stop ${s.sequence}`,
          zIndex: 40 + s.sequence,
          html: `<div style="font-weight:700;font-size:13px">Stop #${s.sequence}${s.passengerName ? `: ${escapeHtml(s.passengerName)}` : ''}</div>
            <div style="font-size:12px;color:#475569">${escapeHtml(s.address || '')}</div>
            ${s.status ? `<div style="font-size:11px;color:#64748b;margin-top:2px">Status: ${escapeHtml(s.status)}</div>` : ''}`,
        });
      }

      // Drop marker
      const dropPos = dropPoint ?? routePoints[routePoints.length - 1];
      addMarker(dropPos, {
        label: 'D',
        color: '#EF4444',
        title: 'Drop',
        zIndex: 60,
        html: `<div style="font-weight:700;font-size:13px;color:#DC2626">Drop</div><div style="font-size:12px;color:#475569">${escapeHtml(drop.address)}</div>`,
      });

      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, { top: 40, right: 40, bottom: 40, left: 40 });
      }
    }

    void renderMap();
    return () => {
      cancelled = true;
    };
  }, [mapReady, hasMapPoints, routePoints, pickupPoint, dropPoint, intermediateStops, pickup, drop]);

  return (
    <div
      className="fleet-card-tight"
      style={{
        padding: 0,
        overflow: 'hidden',
        position: 'relative',
        height,
        background: 'var(--bg-surface-muted)',
      }}
    >
      {!hasMapPoints ? (
        <div
          style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            color: 'var(--text-muted)',
            fontSize: '0.8rem',
          }}
        >
          <MapPin size={20} />
          <span>GPS coordinates unavailable for this trip</span>
        </div>
      ) : mapError ? (
        <div
          style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            textAlign: 'center',
            gap: '0.4rem',
          }}
        >
          <MapPin size={20} color="var(--text-muted)" />
          <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>Google Maps Unavailable</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', maxWidth: '320px' }}>{mapError}</div>
        </div>
      ) : (
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} aria-label="Trip route map" />
      )}

      {hasMapPoints && (distanceKm != null || durationMinutes != null) && (
        <div
          style={{
            position: 'absolute',
            left: '10px',
            bottom: '10px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            padding: '0.3rem 0.6rem',
            fontSize: '0.72rem',
            fontWeight: 600,
            color: 'var(--text-secondary)',
            boxShadow: '0 2px 6px rgba(15,23,42,0.12)',
            pointerEvents: 'none',
          }}
        >
          {distanceKm != null ? `${distanceKm} km` : ''}
          {distanceKm != null && durationMinutes != null ? ' · ' : ''}
          {durationMinutes != null ? `${durationMinutes} min` : ''}
        </div>
      )}
    </div>
  );
};
