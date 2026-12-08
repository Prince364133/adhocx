'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, MapPin, Navigation } from 'lucide-react';
import { useGoogleMapsApiKey } from '../../lib/maps/useGoogleMapsApiKey';

export interface GoogleRouteMapStop {
  id?: string;
  stopSequence: number;
  stopType: string;
  employeeName?: string | null;
  employeePhone?: string | null;
  addressText?: string | null;
  lat: number;
  lng: number;
  plannedEta?: string | null;
  dwellBufferSeconds?: number | null;
  status?: string;
}

export interface GoogleRouteMapOffice {
  name: string;
  addressText?: string | null;
  lat: number;
  lng: number;
}

export interface GoogleRouteMapLivePosition {
  lat: number;
  lng: number;
  recordedAt: string;
  gpsState: 'LIVE' | 'STALE' | 'OFFLINE';
}

interface GoogleRouteMapProps {
  office: GoogleRouteMapOffice | null;
  stops: GoogleRouteMapStop[];
  decodedPath?: Array<{ lat: number; lng: number }>;
  livePosition?: GoogleRouteMapLivePosition | null;
  highlightedStopSequence?: number | null;
  onSelectStop?: (stopSequence: number) => void;
  height?: number | string;
}

function escapeHtml(value?: string | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatIstTime(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
}

function isValidMapPoint(point: { lat: number; lng: number }): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    point.lat >= -85 &&
    point.lat <= 85 &&
    point.lng >= -180 &&
    point.lng <= 180
  );
}

function mercatorY(latitude: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360));
}

const darkMapStyles = [
  { elementType: 'geometry', stylers: [{ color: '#242424' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#B0B0B0' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#242424' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#383838' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#292929' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#383838' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#292929' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#303030' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#181818' }] },
];

export function GoogleRouteMap({
  office,
  stops,
  decodedPath,
  livePosition,
  highlightedStopSequence,
  onSelectStop,
  height = 540,
}: GoogleRouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const polylineRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);

  const { apiKey, error: apiKeyError } = useGoogleMapsApiKey();
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [themeRevision, setThemeRevision] = useState(0);

  useEffect(() => {
    if (apiKeyError) setMapError(apiKeyError);
  }, [apiKeyError]);

  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setThemeRevision((revision) => revision + 1));
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => observer.disconnect();
  }, []);

  const validStops = useMemo(
    () =>
      [...stops]
        .filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)))
        .sort((a, b) => a.stopSequence - b.stopSequence),
    [stops],
  );

  const pathPoints = useMemo(() => {
    if (decodedPath && decodedPath.length >= 2) {
      return decodedPath.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    }
    const pts = validStops.map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) }));
    if (office && Number.isFinite(Number(office.lat)) && Number.isFinite(Number(office.lng))) {
      const last = pts[pts.length - 1];
      if (!last || Math.abs(last.lat - office.lat) > 0.0002 || Math.abs(last.lng - office.lng) > 0.0002) {
        pts.push({ lat: Number(office.lat), lng: Number(office.lng) });
      }
    }
    return pts;
  }, [decodedPath, validStops, office]);
  const mapPoints = useMemo(
    () =>
      [
        ...pathPoints,
        ...validStops.map((stop) => ({ lat: Number(stop.lat), lng: Number(stop.lng) })),
        ...(office ? [{ lat: Number(office.lat), lng: Number(office.lng) }] : []),
        ...(livePosition ? [{ lat: livePosition.lat, lng: livePosition.lng }] : []),
      ].filter(isValidMapPoint),
    [pathPoints, validStops, office, livePosition],
  );
  const hasCoordinates = mapPoints.length > 0;
  const projectFallbackPoint = useMemo(() => {
    if (!mapPoints.length) return null;

    const xs = mapPoints.map((point) => point.lng);
    const ys = mapPoints.map((point) => mercatorY(point.lat));
    const xPadding = Math.max((Math.max(...xs) - Math.min(...xs)) * 0.15, 0.00003);
    const yPadding = Math.max((Math.max(...ys) - Math.min(...ys)) * 0.15, 0.00003);
    const west = Math.min(...xs) - xPadding;
    const east = Math.max(...xs) + xPadding;
    const south = Math.min(...ys) - yPadding;
    const north = Math.max(...ys) + yPadding;
    const width = 800;
    const height = 440;
    const margin = 36;
    const scale = Math.min((width - margin * 2) / (east - west), (height - margin * 2) / (north - south));
    const offsetX = (width - (east - west) * scale) / 2;
    const offsetY = (height - (north - south) * scale) / 2;

    return (point: { lat: number; lng: number }) => ({
      x: offsetX + (point.lng - west) * scale,
      y: offsetY + (north - mercatorY(point.lat)) * scale,
    });
  }, [mapPoints]);
  const fallbackRoutePath = useMemo(() => {
    if (!projectFallbackPoint) return '';

    return pathPoints
      .filter(isValidMapPoint)
      .map((point) => projectFallbackPoint(point))
      .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
      .join(' ');
  }, [pathPoints, projectFallbackPoint]);
  const openStreetMapUrl = useMemo(() => {
    if (!mapPoints.length) return null;

    const centerLat = mapPoints.reduce((sum, point) => sum + point.lat, 0) / mapPoints.length;
    const centerLng = mapPoints.reduce((sum, point) => sum + point.lng, 0) / mapPoints.length;
    return `https://www.openstreetmap.org/?mlat=${centerLat}&mlon=${centerLng}#map=14/${centerLat}/${centerLng}`;
  }, [mapPoints]);

  useEffect(() => {
    if (!apiKey) return;

    const existingMaps = (window as any).google?.maps;
    if (existingMaps && (typeof existingMaps.Map === 'function' || typeof existingMaps.importLibrary === 'function')) {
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
      setMapError('Unable to reach Google Maps API. Verify browser key restrictions or network access.');
    };
    document.head.appendChild(script);
  }, [apiKey]);

  useEffect(() => {
    if (!mapReady || !containerRef.current) return;
    if (!hasCoordinates) {
      setMapError('No saved route or GPS coordinates are available for this trip.');
      return;
    }
    setMapError(null);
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

      const defaultCenter =
        office && Number.isFinite(Number(office.lat))
          ? { lat: Number(office.lat), lng: Number(office.lng) }
          : validStops[0]
            ? { lat: Number(validStops[0].lat), lng: Number(validStops[0].lng) }
            : livePosition && Number.isFinite(Number(livePosition.lat))
              ? { lat: Number(livePosition.lat), lng: Number(livePosition.lng) }
              : { lat: 17.4435, lng: 78.3772 };
      const root = document.documentElement;
      const isDark = root.getAttribute('data-theme') === 'dark' || root.classList.contains('dark');
      const routeColor =
        getComputedStyle(root).getPropertyValue('--color-map-route').trim() || (isDark ? '#A3A3A3' : '#4F46E5');

      if (!mapRef.current) {
        mapRef.current = new MapConstructor(containerRef.current, {
          center: defaultCenter,
          zoom: 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          styles: isDark ? darkMapStyles : [],
        });
      } else {
        mapRef.current.setOptions({ styles: isDark ? darkMapStyles : [] });
      }

      for (const m of markersRef.current) m.setMap(null);
      markersRef.current = [];
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      if (!infoWindowRef.current && google.maps.InfoWindow) {
        infoWindowRef.current = new google.maps.InfoWindow();
      }

      const bounds = new google.maps.LatLngBounds();

      if (pathPoints.length >= 2) {
        polylineRef.current = new google.maps.Polyline({
          path: pathPoints,
          geodesic: true,
          strokeColor: routeColor,
          strokeOpacity: 0.92,
          strokeWeight: 5,
          map: mapRef.current,
        });
        for (const p of pathPoints) bounds.extend(p);
      }

      for (const stop of validStops) {
        const isOfficeStop = stop.stopType === 'DROPOFF' && !stop.employeeName;
        if (isOfficeStop) continue;

        const pos = { lat: Number(stop.lat), lng: Number(stop.lng) };
        bounds.extend(pos);
        const isHighlighted = highlightedStopSequence === stop.stopSequence;
        const isBoarded = stop.status === 'BOARDED' || stop.status === 'COMPLETED';

        const marker = new google.maps.Marker({
          position: pos,
          map: mapRef.current,
          label: {
            text: String(stop.stopSequence),
            color: '#FFFFFF',
            fontWeight: '700',
            fontSize: '12px',
          },
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: isHighlighted ? 14 : 11,
            fillColor: isBoarded ? '#10B981' : isHighlighted ? '#F59E0B' : routeColor,
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 2,
          },
          title: `${stop.stopSequence}. ${stop.employeeName || 'Pickup Stop'}`,
          zIndex: isHighlighted ? 200 : 100 + stop.stopSequence,
        });

        marker.addListener('click', () => {
          onSelectStop?.(stop.stopSequence);
          if (infoWindowRef.current) {
            const dwellMin = Math.round((stop.dwellBufferSeconds ?? 600) / 60);
            infoWindowRef.current.setContent(
              `<div style="font-family:system-ui,sans-serif;min-width:190px;padding:4px 2px;color:var(--map-popup-text)">
                <div style="font-weight:700;font-size:13px;margin-bottom:4px">Stop #${stop.stopSequence}: ${escapeHtml(stop.employeeName || 'Employee')}</div>
                ${stop.employeePhone ? `<div style="font-size:12px;margin-bottom:3px">Phone: <strong>${escapeHtml(stop.employeePhone)}</strong></div>` : ''}
                <div style="font-size:12px;color:var(--map-popup-secondary);margin-bottom:4px">${escapeHtml(stop.addressText || 'Pickup point')}</div>
                <div style="font-size:11px;color:var(--map-popup-muted)">ETA: ${escapeHtml(formatIstTime(stop.plannedEta))} IST · Wait: ${dwellMin} min</div>
              </div>`,
            );
            infoWindowRef.current.open(mapRef.current, marker);
          }
        });

        markersRef.current.push(marker);
      }

      if (
        livePosition &&
        Number.isFinite(livePosition.lat) &&
        Number.isFinite(livePosition.lng)
      ) {
        const position = { lat: livePosition.lat, lng: livePosition.lng };
        bounds.extend(position);
        const vehicleMarker = new google.maps.Marker({
          position,
          map: mapRef.current,
          label: {
            text: 'GPS',
            color: '#FFFFFF',
            fontWeight: '700',
            fontSize: '10px',
          },
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 13,
            fillColor: livePosition.gpsState === 'LIVE' ? '#2563EB' : '#64748B',
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 2.5,
          },
          title: `${livePosition.gpsState} position recorded ${formatIstTime(livePosition.recordedAt)}`,
          zIndex: 300,
        });
        markersRef.current.push(vehicleMarker);
      }

      if (office && Number.isFinite(Number(office.lat)) && Number.isFinite(Number(office.lng))) {
        const officePos = { lat: Number(office.lat), lng: Number(office.lng) };
        bounds.extend(officePos);
        const officeMarker = new google.maps.Marker({
          position: officePos,
          map: mapRef.current,
          label: {
            text: 'HQ',
            color: '#FFFFFF',
            fontWeight: '700',
            fontSize: '10px',
          },
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 13,
            fillColor: '#059669',
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 2.5,
          },
          title: `Office: ${office.name}`,
          zIndex: 180,
        });
        officeMarker.addListener('click', () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(
              `<div style="font-family:system-ui,sans-serif;min-width:180px;padding:4px 2px;color:var(--map-popup-text)">
                <div style="font-weight:700;font-size:13px;color:#059669">Destination Office</div>
                <div style="font-weight:600;font-size:12px">${escapeHtml(office.name)}</div>
                <div style="font-size:11px;color:var(--map-popup-secondary);margin-top:2px">${escapeHtml(office.addressText || '')}</div>
              </div>`,
            );
            infoWindowRef.current.open(mapRef.current, officeMarker);
          }
        });
        markersRef.current.push(officeMarker);
      }

      if (!bounds.isEmpty()) {
        mapRef.current.fitBounds(bounds, { top: 44, right: 44, bottom: 44, left: 44 });
      }
    }

    void renderMap();
    return () => {
      cancelled = true;
    };
  }, [mapReady, pathPoints, validStops, office, livePosition, hasCoordinates, highlightedStopSequence, onSelectStop, themeRevision]);

  if (mapError) {
    return (
      <div
        style={{
          height,
          borderRadius: '12px',
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-canvas)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 14px' }}>
          {hasCoordinates ? (
            <MapPin size={18} color="var(--color-success-text)" />
          ) : (
            <AlertTriangle size={18} color="var(--color-warning-text)" />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {hasCoordinates ? 'Coordinate Route Preview' : 'Route Map Unavailable'}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: 2 }}>
              {hasCoordinates
                ? `${mapError || 'Google Maps is unavailable.'} Showing the saved route coordinates instead.`
                : 'No valid route or GPS coordinates are available.'}
            </div>
          </div>
        </div>
        {hasCoordinates && projectFallbackPoint ? (
          <div style={{ flex: 1, minHeight: 220, padding: '8px 12px 0' }}>
            <svg
              viewBox="0 0 800 440"
              role="img"
              aria-label="Coordinate-based route overview with numbered pickup stops and office destination"
              style={{ display: 'block', width: '100%', height: '100%', background: 'var(--bg-surface)', borderRadius: 8 }}
            >
              <path
                d={fallbackRoutePath}
                fill="none"
                stroke="var(--color-map-route, #4F46E5)"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={decodedPath && decodedPath.length >= 2 ? undefined : '10 9'}
              />
              {validStops.filter((stop) => isValidMapPoint({ lat: Number(stop.lat), lng: Number(stop.lng) })).map((stop) => {
                const point = projectFallbackPoint({ lat: Number(stop.lat), lng: Number(stop.lng) });
                const isHighlighted = highlightedStopSequence === stop.stopSequence;
                const fillColor =
                  stop.status === 'BOARDED' || stop.status === 'COMPLETED'
                    ? '#10B981'
                    : isHighlighted
                      ? '#F59E0B'
                      : '#4F46E5';

                return (
                  <g
                    key={`fallback-stop-${stop.stopSequence}-${stop.id || stop.lat}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Select stop ${stop.stopSequence}: ${stop.employeeName || stop.stopType}`}
                    onClick={() => onSelectStop?.(stop.stopSequence)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelectStop?.(stop.stopSequence);
                      }
                    }}
                    style={{ cursor: onSelectStop ? 'pointer' : 'default' }}
                  >
                    <circle cx={point.x} cy={point.y} r={isHighlighted ? 16 : 13} fill={fillColor} stroke="#FFFFFF" strokeWidth="3" />
                    <text
                      x={point.x}
                      y={point.y + 4}
                      fill="#FFFFFF"
                      fontSize="12"
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      {stop.stopSequence}
                    </text>
                  </g>
                );
              })}
              {office && isValidMapPoint({ lat: Number(office.lat), lng: Number(office.lng) }) && (() => {
                const point = projectFallbackPoint({ lat: Number(office.lat), lng: Number(office.lng) });
                return (
                  <g aria-label={`Office destination: ${office.name}`}>
                    <circle cx={point.x} cy={point.y} r="15" fill="#059669" stroke="#FFFFFF" strokeWidth="3" />
                    <text x={point.x} y={point.y + 4} fill="#FFFFFF" fontSize="10" fontWeight="700" textAnchor="middle">
                      HQ
                    </text>
                  </g>
                );
              })()}
              {livePosition && isValidMapPoint(livePosition) && (() => {
                const point = projectFallbackPoint(livePosition);
                return (
                  <g aria-label={`${livePosition.gpsState} vehicle position`}>
                    <circle cx={point.x} cy={point.y} r="15" fill="#2563EB" stroke="#FFFFFF" strokeWidth="3" />
                    <text x={point.x} y={point.y + 4} fill="#FFFFFF" fontSize="9" fontWeight="700" textAnchor="middle">
                      GPS
                    </text>
                  </g>
                );
              })()}
            </svg>
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 220, display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>
            Route location data is not available.
          </div>
        )}
        {openStreetMapUrl && (
          <a
            href={openStreetMapUrl}
            target="_blank"
            rel="noreferrer"
            style={{ padding: '4px 14px 0', fontSize: 12, color: 'var(--text-secondary)', textDecoration: 'underline' }}
          >
            View this area on OpenStreetMap
          </a>
        )}
        {validStops.length > 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              overflowY: 'auto',
              maxHeight: 150,
              padding: '10px 12px',
            }}
          >
            {validStops.map((s) => (
              <div
                key={`${s.stopSequence}-${s.id || s.lat}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '12px',
                }}
              >
                <MapPin size={14} />
                <span style={{ fontWeight: 600 }}>#{s.stopSequence} {s.employeeName || s.stopType}</span>
                <span style={{ color: 'var(--text-muted)', marginLeft: 'auto', fontFamily: 'monospace' }}>
                  {Number(s.lat).toFixed(4)}, {Number(s.lng).toFixed(4)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', height, borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div
        style={{
          position: 'absolute',
          bottom: 12,
          left: 12,
          backgroundColor: 'rgba(15, 23, 42, 0.85)',
          color: '#FFFFFF',
          padding: '6px 10px',
          borderRadius: '8px',
          fontSize: '11px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          backdropFilter: 'blur(4px)',
        }}
      >
        <Navigation size={12} />
        <span>
          {decodedPath && decodedPath.length >= 2 ? 'Google Maps Live Traffic Road Path' : 'Planned Stop Waypoints'} ·{' '}
          {validStops.filter((s) => !(s.stopType === 'DROPOFF' && !s.employeeName)).length} Pickups → Office
        </span>
      </div>
    </div>
  );
}

