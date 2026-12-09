'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, MapPin, Navigation } from 'lucide-react';
import { escapeHtml } from '../../lib/opsHelpers';
import {
  bearingBetweenFixes,
  createLiveVehicleOverlay,
  LiveVehicleOverlay,
  roadHeadingAtStart,
  VehicleMapFix,
} from './liveVehicleOverlay';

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

interface GoogleRouteMapProps {
  office: GoogleRouteMapOffice | null;
  stops: GoogleRouteMapStop[];
  decodedPath?: Array<{ lat: number; lng: number }>;
  highlightedStopSequence?: number | null;
  onSelectStop?: (stopSequence: number) => void;
  vehicleCategory?: string | null;
  vehicleModel?: string | null;
  vehicleRegistration?: string | null;
  vehicleAssigned?: boolean;
  tripStarted?: boolean;
  tripStartedAt?: string | null;
  tripStatus?: 'PLANNED' | 'DISPATCHING' | 'ASSIGNED' | 'IN_TRANSIT' | 'COMPLETED' | 'CANCELLED';
  gps?: {
    latitude?: number;
    longitude?: number;
    heading?: number;
    lastSeenAt: string | null;
    ageSeconds: number | null;
    freshness: 'LIVE' | 'STALE' | 'OFFLINE';
  } | null;
  trackingError?: string | null;
  height?: number | string;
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

function parseMapCoordinate(value: unknown, min: number, max: number): number | null {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return null;
  }
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= min && coordinate <= max
    ? coordinate
    : null;
}

export function GoogleRouteMap({
  office,
  stops,
  decodedPath,
  highlightedStopSequence,
  onSelectStop,
  vehicleCategory,
  vehicleModel,
  vehicleRegistration,
  vehicleAssigned = false,
  tripStarted = false,
  tripStartedAt,
  tripStatus = 'PLANNED',
  gps,
  trackingError,
  height = 540,
}: GoogleRouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const vehicleOverlayRef = useRef<LiveVehicleOverlay | null>(null);
  const markersRef = useRef<any[]>([]);
  const stopMarkersRef = useRef<Array<{ marker: any; stop: GoogleRouteMapStop }>>([]);
  const polylineRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);
  const [mapInstanceReady, setMapInstanceReady] = useState(false);
  const [vehicleOverlayError, setVehicleOverlayError] = useState<string | null>(null);

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '';
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(
    apiKey ? null : 'Google Maps browser API key (NEXT_PUBLIC_GOOGLE_MAPS_KEY) is not configured.',
  );

  const validStops = useMemo(
    () =>
      [...stops]
        .flatMap((stop) => {
          const lat = parseMapCoordinate(stop.lat, -90, 90);
          const lng = parseMapCoordinate(stop.lng, -180, 180);
          return lat === null || lng === null ? [] : [{ ...stop, lat, lng }];
        })
        .sort((a, b) => a.stopSequence - b.stopSequence),
    [stops],
  );

  useEffect(() => {
    if (process.env.NODE_ENV === 'development' && stops.length !== validStops.length) {
      console.warn('[GoogleRouteMap] Ignored route stops with invalid coordinates.', {
        receivedCount: stops.length,
        renderedCount: validStops.length,
      });
    }
  }, [stops.length, validStops.length]);

  const firstPickup = validStops.find((stop) => stop.stopType === 'PICKUP') ?? null;

  const decodedRoadPoints = useMemo(() => {
    if (!decodedPath || decodedPath.length < 2) return null;
    const decodedPoints = decodedPath.flatMap((point) => {
      const lat = parseMapCoordinate(point.lat, -90, 90);
      const lng = parseMapCoordinate(point.lng, -180, 180);
      return lat === null || lng === null ? [] : [{ lat, lng }];
    });
    return decodedPoints.length >= 2 ? decodedPoints : null;
  }, [decodedPath]);

  const isLogoutRoute = useMemo(
    () =>
      validStops.some((stop) => stop.stopType === 'DROPOFF' && Boolean(stop.employeeName)) ||
      (validStops[0]?.stopType === 'PICKUP' && !validStops[0]?.employeeName),
    [validStops],
  );

  const pathPoints = useMemo(() => {
    if (decodedRoadPoints) {
      const routeStart = decodedRoadPoints[0];
      const isOriginFirstPickup =
        firstPickup !== null &&
        validStops[0] !== undefined &&
        firstPickup.stopSequence === validStops[0].stopSequence &&
        Math.abs(routeStart.lat - firstPickup.lat) <= 0.005 &&
        Math.abs(routeStart.lng - firstPickup.lng) <= 0.005;
      if (
        isOriginFirstPickup &&
        (routeStart.lat !== firstPickup.lat || routeStart.lng !== firstPickup.lng)
      ) {
        // Road geometry may start at a snapped point; connect it to the raw pickup coordinate.
        return [{ lat: firstPickup.lat, lng: firstPickup.lng }, ...decodedRoadPoints];
      }
      return decodedRoadPoints;
    }
    const pts = validStops.map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) }));
    if (office && Number.isFinite(Number(office.lat)) && Number.isFinite(Number(office.lng))) {
      const officePt = { lat: Number(office.lat), lng: Number(office.lng) };
      if (isLogoutRoute) {
        const first = pts[0];
        if (!first || Math.abs(first.lat - officePt.lat) > 0.0002 || Math.abs(first.lng - officePt.lng) > 0.0002) {
          pts.unshift(officePt);
        }
      } else {
        const last = pts[pts.length - 1];
        if (!last || Math.abs(last.lat - officePt.lat) > 0.0002 || Math.abs(last.lng - officePt.lng) > 0.0002) {
          pts.push(officePt);
        }
      }
    }
    return pts;
  }, [decodedRoadPoints, validStops, office, firstPickup, isLogoutRoute]);

  const initialPickupHeading = useMemo(() => {
    const roadHeading = roadHeadingAtStart(decodedRoadPoints);
    if (roadHeading !== null) return roadHeading;
    if (!firstPickup) return null;
    const from: VehicleMapFix = {
      latitude: firstPickup.lat,
      longitude: firstPickup.lng,
      lastSeenAt: null,
    };
    const firstPickupIndex = validStops.indexOf(firstPickup);
    for (const stop of validStops.slice(firstPickupIndex + 1)) {
      const heading = bearingBetweenFixes(from, {
        latitude: stop.lat,
        longitude: stop.lng,
        lastSeenAt: null,
      });
      if (heading !== null) return heading;
    }
    if (office && Number.isFinite(office.lat) && Number.isFinite(office.lng)) {
      return bearingBetweenFixes(from, {
        latitude: office.lat,
        longitude: office.lng,
        lastSeenAt: null,
      });
    }
    return null;
  }, [decodedRoadPoints, firstPickup, validStops, office]);
  const canDisplayRouteVehicle =
    vehicleAssigned || firstPickup !== null || Boolean(vehicleCategory || vehicleModel || gps);

  useEffect(() => {
    if (process.env.NODE_ENV === 'development' && canDisplayRouteVehicle && !vehicleAssigned) {
      console.info('[GoogleRouteMap] Showing a planned vehicle marker; no vehicle is assigned to this route.');
    }
  }, [canDisplayRouteVehicle, vehicleAssigned]);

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
            : { lat: 17.4435, lng: 78.3772 };

      if (!mapRef.current) {
        mapRef.current = new MapConstructor(containerRef.current, {
          center: defaultCenter,
          zoom: 12,
          mapTypeControl: false,
          streetViewControl: false,
          clickableIcons: false,
          fullscreenControl: true,
        });
      }
      setMapInstanceReady(true);

      // Clear previous markers & polyline
      for (const m of markersRef.current) m.setMap(null);
      markersRef.current = [];
      stopMarkersRef.current = [];
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      if (!infoWindowRef.current && google.maps.InfoWindow) {
        infoWindowRef.current = new google.maps.InfoWindow();
      }

      const bounds = new google.maps.LatLngBounds();

      // Draw actual road polyline
      if (pathPoints.length >= 2) {
        const arrowPath = google.maps.SymbolPath?.FORWARD_CLOSED_ARROW;
        polylineRef.current = new google.maps.Polyline({
          path: pathPoints,
          geodesic: true,
          strokeColor: '#4F46E5',
          strokeOpacity: 0.92,
          strokeWeight: 5,
          ...(arrowPath
            ? {
                icons: [
                  {
                    icon: {
                      path: arrowPath,
                      scale: 2.2,
                      strokeColor: '#FFFFFF',
                      strokeWeight: 1.2,
                      fillColor: '#4F46E5',
                      fillOpacity: 1,
                    },
                    offset: '36px',
                    repeat: '140px',
                  },
                ],
              }
            : {}),
          map: mapRef.current,
        });
        for (const p of pathPoints) bounds.extend(p);
      }

      // Pickup / employee markers
      for (const stop of validStops) {
        const isOfficeStop = !stop.employeeName;
        if (isOfficeStop) continue;

        const pos = { lat: Number(stop.lat), lng: Number(stop.lng) };
        bounds.extend(pos);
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
            scale: 11,
            fillColor: isBoarded ? '#10B981' : '#4F46E5',
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 2,
          },
          title: `${stop.stopSequence}. ${stop.employeeName || 'Pickup Stop'}`,
          zIndex: 100 + stop.stopSequence,
        });

        marker.addListener('click', () => {
          onSelectStop?.(stop.stopSequence);
          if (infoWindowRef.current) {
            const dwellMin = Math.round((stop.dwellBufferSeconds ?? 600) / 60);
            infoWindowRef.current.setContent(
              `<div style="font-family:system-ui,sans-serif;min-width:190px;padding:4px 2px;color:#0f172a">
                <div style="font-weight:700;font-size:13px;margin-bottom:4px">Stop #${escapeHtml(stop.stopSequence)}: ${escapeHtml(stop.employeeName || 'Employee')}</div>
                ${stop.employeePhone ? `<div style="font-size:12px;margin-bottom:3px">Phone: <strong>${escapeHtml(stop.employeePhone)}</strong></div>` : ''}
                <div style="font-size:12px;color:#475569;margin-bottom:4px">${escapeHtml(stop.addressText || 'Pickup point')}</div>
                <div style="font-size:11px;color:#64748b">ETA: ${escapeHtml(formatIstTime(stop.plannedEta))} IST · Wait: ${escapeHtml(dwellMin)} min</div>
              </div>`,
            );
            infoWindowRef.current.open(mapRef.current, marker);
          }
        });

        markersRef.current.push(marker);
        stopMarkersRef.current.push({ marker, stop });
      }

      // Office Hub marker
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
              `<div style="font-family:system-ui,sans-serif;min-width:180px;padding:4px 2px;color:#0f172a">
                <div style="font-weight:700;font-size:13px;color:#059669">Destination Office</div>
                <div style="font-weight:600;font-size:12px">${escapeHtml(office.name)}</div>
                <div style="font-size:11px;color:#475569;margin-top:2px">${escapeHtml(office.addressText || '')}</div>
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
  }, [mapReady, pathPoints, validStops, office, onSelectStop]);

  useEffect(() => {
    const google = (window as any).google;
    if (!google?.maps?.SymbolPath) return;
    for (const { marker, stop } of stopMarkersRef.current) {
      const isHighlighted = highlightedStopSequence === stop.stopSequence;
      const isBoarded = stop.status === 'BOARDED' || stop.status === 'COMPLETED';
      marker.setIcon({
        path: google.maps.SymbolPath.CIRCLE,
        scale: isHighlighted ? 14 : 11,
        fillColor: isBoarded ? '#10B981' : isHighlighted ? '#F59E0B' : '#4F46E5',
        fillOpacity: 1,
        strokeColor: '#FFFFFF',
        strokeWeight: 2,
      });
      marker.setZIndex(isHighlighted ? 200 : 100 + stop.stopSequence);
    }
  }, [highlightedStopSequence, mapReady]);

  useEffect(() => {
    if (!mapInstanceReady || !mapRef.current || !canDisplayRouteVehicle) return;
    const google = (window as any).google;
    if (!google?.maps?.Marker) {
      setVehicleOverlayError('Google Maps Marker is unavailable.');
      return;
    }
    let overlay: LiveVehicleOverlay;
    try {
      overlay = createLiveVehicleOverlay(google, mapRef.current);
      vehicleOverlayRef.current = overlay;
      setVehicleOverlayError(null);
    } catch (error) {
      setVehicleOverlayError(
        error instanceof Error ? error.message : 'Unable to initialize the vehicle marker.',
      );
      return;
    }
    return () => {
      overlay.destroy();
      if (vehicleOverlayRef.current === overlay) vehicleOverlayRef.current = null;
    };
  }, [mapInstanceReady, canDisplayRouteVehicle]);

  const gpsFix = useMemo<VehicleMapFix | null>(() => {
    if (
      !gps ||
      typeof gps.latitude !== 'number' ||
      typeof gps.longitude !== 'number' ||
      !Number.isFinite(gps.latitude) ||
      !Number.isFinite(gps.longitude) ||
      Math.abs(gps.latitude) > 90 ||
      Math.abs(gps.longitude) > 180
    ) {
      return null;
    }
    return {
      latitude: gps.latitude,
      longitude: gps.longitude,
      heading: typeof gps.heading === 'number' && Number.isFinite(gps.heading) ? gps.heading : undefined,
      lastSeenAt: gps.lastSeenAt,
    };
  }, [gps]);

  const isTripEnded = tripStatus === 'COMPLETED' || tripStatus === 'CANCELLED';
  const startedAtMillis = tripStartedAt ? Date.parse(tripStartedAt) : NaN;
  const gpsFixIsAfterStart =
    !Number.isFinite(startedAtMillis) ||
    (gpsFix?.lastSeenAt !== null &&
      gpsFix?.lastSeenAt !== undefined &&
      Number.isFinite(Date.parse(gpsFix.lastSeenAt)) &&
      Date.parse(gpsFix.lastSeenAt) >= startedAtMillis);
  const selectedGpsFix = (tripStarted || isTripEnded) && gpsFixIsAfterStart ? gpsFix : null;
  const positionSource: 'GPS' | 'PICKUP' | null = !canDisplayRouteVehicle
    ? null
    : selectedGpsFix
      ? 'GPS'
      : !isTripEnded && firstPickup
        ? 'PICKUP'
        : null;
  const selectedFix = useMemo<VehicleMapFix | null>(() => {
    if (positionSource === 'GPS') return selectedGpsFix;
    if (positionSource === 'PICKUP' && firstPickup) {
      return {
        latitude: firstPickup.lat,
        longitude: firstPickup.lng,
        heading: initialPickupHeading ?? undefined,
        lastSeenAt: null,
      };
    }
    return null;
  }, [positionSource, selectedGpsFix, firstPickup, initialPickupHeading]);
  const fixKey =
    selectedFix && positionSource === 'GPS'
      ? `GPS|${selectedFix.lastSeenAt ?? ''}|${selectedFix.latitude}|${selectedFix.longitude}|${selectedFix.heading ?? ''}`
      : selectedFix && positionSource === 'PICKUP' && firstPickup
        ? `PICKUP|${firstPickup.id ?? firstPickup.stopSequence}|${selectedFix.latitude}|${selectedFix.longitude}|${selectedFix.heading ?? ''}`
        : null;

  const roadPathForOverlay = useMemo(
    () => decodedRoadPoints ?? pathPoints,
    [decodedRoadPoints, pathPoints],
  );

  useEffect(() => {
    if (!canDisplayRouteVehicle) return;
    vehicleOverlayRef.current?.update({
      fix: selectedFix,
      fixKey,
      source: positionSource,
      fallbackHeading: initialPickupHeading,
      roadPath: roadPathForOverlay,
      category: vehicleCategory,
      model: vehicleModel,
    });
  }, [
    selectedFix,
    fixKey,
    positionSource,
    vehicleCategory,
    vehicleModel,
    mapInstanceReady,
    canDisplayRouteVehicle,
    initialPickupHeading,
    roadPathForOverlay,
  ]);

  const hasGpsCoordinates = selectedGpsFix !== null;
  const trackingStatus = isTripEnded
    ? hasGpsCoordinates
      ? `${tripStatus} · FINAL POSITION`
      : `${tripStatus} · TRACKING ENDED`
    : !tripStarted
      ? 'TRIP NOT STARTED · FIRST PICKUP'
      : trackingError
        ? 'FEED UNAVAILABLE'
        : !hasGpsCoordinates
          ? 'WAITING FOR GPS'
          : gps?.freshness ?? 'WAITING FOR GPS';
  const vehicleDisplayStatus = vehicleOverlayError
    ? 'Vehicle marker unavailable'
    : vehicleAssigned
      ? isTripEnded
        ? trackingStatus
        : !tripStarted
          ? 'First pickup · trip not started'
          : positionSource === 'PICKUP'
            ? trackingError
              ? 'GPS feed unavailable · planned pickup shown'
              : 'Waiting for first post-start GPS fix · pickup shown'
            : trackingError
              ? hasGpsCoordinates
                ? 'Tracking feed unavailable · showing last known position'
                : 'Tracking feed unavailable · waiting for a fix'
              : `${trackingStatus}${hasGpsCoordinates && gps?.ageSeconds !== null && gps?.ageSeconds !== undefined ? ` · ${gps.ageSeconds}s ago` : ''}`
      : isTripEnded
        ? trackingStatus
        : !firstPickup && !selectedGpsFix
          ? 'Pickup coordinates unavailable'
          : positionSource === 'GPS'
            ? `${trackingStatus} · route vehicle unassigned`
            : tripStarted
              ? trackingError
                ? 'Route unassigned · GPS unavailable · planned pickup shown'
                : 'Route unassigned · waiting for GPS · planned pickup shown'
              : 'Planned vehicle · awaiting assignment';

  if (mapError) {
    return (
      <div
        style={{
          height,
          borderRadius: '10px',
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '18px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-warning, #B45309)' }}>
          <AlertTriangle size={18} />
          <div>
            <div style={{ fontSize: '13px', fontWeight: 700 }}>Interactive Google Map Unavailable</div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: 2 }}>{mapError}</div>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto', marginTop: '12px' }}>
          {validStops.map((s) => (
            <div
              key={`${s.stopSequence}-${s.id || s.lat}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '8px 10px',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-muted, rgba(148,163,184,0.08))',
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
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', height, borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {canDisplayRouteVehicle && (vehicleCategory || vehicleModel || gps || trackingError || firstPickup) ? (
        <div
          title={
            trackingError ||
            vehicleOverlayError ||
            (!firstPickup && !selectedGpsFix
              ? 'No valid pickup coordinates are available for this route.'
              : !vehicleAssigned
                ? 'Planned vehicle marker; no vehicle is currently assigned.'
                : undefined)
          }
          aria-live="polite"
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 3,
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: '9px 12px',
            border: '1px solid rgba(255,255,255,0.22)',
            borderRadius: 12,
            color: '#FFFFFF',
            background: 'rgba(15, 23, 42, 0.88)',
            boxShadow: '0 8px 24px rgba(15,23,42,0.22)',
            backdropFilter: 'blur(10px)',
            fontSize: 11,
            pointerEvents: 'auto',
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: trackingError || vehicleOverlayError
                ? '#F59E0B'
                : trackingStatus === 'LIVE'
                  ? '#34D399'
                  : trackingStatus === 'STALE'
                    ? '#FBBF24'
                    : '#94A3B8',
              boxShadow:
                trackingStatus === 'LIVE' && !trackingError && !vehicleOverlayError
                  ? '0 0 0 4px rgba(52,211,153,0.15)'
                  : undefined,
            }}
          />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: 11, letterSpacing: '0.02em' }}>
              {vehicleRegistration || vehicleCategory || vehicleModel || 'Planned vehicle'}
            </strong>
            <span style={{ color: 'rgba(226,232,240,0.86)', fontSize: 10 }}>
              {vehicleDisplayStatus}
            </span>
          </span>
        </div>
      ) : null}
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
          {decodedRoadPoints ? 'Google Maps Road Path' : 'Planned Stop Waypoints'} ·{' '}
          {isLogoutRoute
            ? `Office → ${validStops.filter((s) => Boolean(s.employeeName)).length} Dropoffs`
            : `${validStops.filter((s) => Boolean(s.employeeName)).length} Pickups → Office`}
        </span>
      </div>
    </div>
  );
}

