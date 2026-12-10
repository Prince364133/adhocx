'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { OpsOnlineDriverDto, OpsRoutePointDto } from '@adhocx/contracts';
import { createVehicleSvg, normalizedHeading } from '../maps/liveVehicleOverlay';
import { resolveVehicleModelKey } from '../maps/vehicleModels';
import { escapeHtml } from '../../lib/opsHelpers';
import { driverFreshnessColor, routePointKindLabel } from '../../lib/manualDispatch';

interface Props {
  routePoints: OpsRoutePointDto[];
  drivers: OpsOnlineDriverDto[];
  selectedDriverId: string | null;
  onSelectDriver: (driver: OpsOnlineDriverDto) => void;
  onAssignDriver: (driver: OpsOnlineDriverDto) => void;
  height?: number | string;
}

const DEFAULT_CENTER = { lat: 17.4435, lng: 78.3772 };
const DRIVER_ICON_SIZE = 44;
const iconUrlCache = new Map<string, string>();

function driverIconUrl(driver: OpsOnlineDriverDto, selected: boolean): { url: string; size: any; anchor: any } {
  const google = (window as any).google;
  const profile = resolveVehicleModelKey(driver.vehicleType, driver.vehicleModel);
  const heading = normalizedHeading(driver.heading);
  const key = `${profile}|${heading}|${selected ? 'sel' : 'norm'}`;
  let url = iconUrlCache.get(key);
  if (!url) {
    const scale = selected ? 1.15 : 1;
    const svg = createVehicleSvg(profile, heading).replace('<svg ', `<svg width="${Math.round(144 * scale)}" height="${Math.round(144 * scale)}" `);
    url = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
    if (iconUrlCache.size > 400) iconUrlCache.clear();
    iconUrlCache.set(key, url);
  }
  const size = selected ? Math.round(DRIVER_ICON_SIZE * 1.15) : DRIVER_ICON_SIZE;
  return {
    url,
    size: google?.maps ? new google.maps.Size(size, size) : undefined,
    anchor: google?.maps ? new google.maps.Point(size / 2, size / 2) : undefined,
  };
}

function clusterKey(lat: number, lng: number, zoom: number): string {
  const cell = Math.max(0.002, 0.35 / Math.pow(2, Math.max(0, zoom - 10)));
  return `${Math.floor(lat / cell)}:${Math.floor(lng / cell)}`;
}

export const OpsDispatchMap: React.FC<Props> = ({
  routePoints,
  drivers,
  selectedDriverId,
  onSelectDriver,
  onAssignDriver,
  height = 560,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const routeMarkersRef = useRef<any[]>([]);
  const driverMarkersRef = useRef<any[]>([]);
  const clusterMarkersRef = useRef<any[]>([]);
  const polylineRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);
  const driversRef = useRef(drivers);
  const selectedDriverIdRef = useRef(selectedDriverId);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(12);

  driversRef.current = drivers;
  selectedDriverIdRef.current = selectedDriverId;

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '';

  useEffect(() => {
    if (!apiKey) {
      setMapError('Google Maps browser API key (NEXT_PUBLIC_GOOGLE_MAPS_KEY) is not configured.');
      return;
    }
    const existing = (window as any).google?.maps;
    if (existing && (typeof existing.Map === 'function' || typeof existing.importLibrary === 'function')) {
      setMapReady(true);
      setMapError(null);
      return;
    }
    const existingScript = document.getElementById('google-maps-script') as HTMLScriptElement | null;
    if (existingScript) {
      const onLoad = () => {
        setMapReady(true);
        setMapError(null);
      };
      const onError = () => setMapError('Failed to load Google Maps JavaScript SDK.');
      existingScript.addEventListener('load', onLoad);
      existingScript.addEventListener('error', onError);
      return () => {
        existingScript.removeEventListener('load', onLoad);
        existingScript.removeEventListener('error', onError);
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
    script.onerror = () => setMapError('Unable to reach Google Maps API.');
    document.head.appendChild(script);
  }, [apiKey]);

  useEffect(() => {
    if (!mapReady || !containerRef.current) return;
    let cancelled = false;
    const google = (window as any).google;
    if (!google?.maps || !containerRef.current || cancelled) return;

    (async () => {
      let MapCtor = google.maps.Map;
      if (typeof MapCtor !== 'function' && typeof google.maps.importLibrary === 'function') {
        try {
          const lib = await google.maps.importLibrary('maps');
          MapCtor = lib.Map;
        } catch (err: any) {
          if (!cancelled) setMapError(err?.message || 'Unable to initialize Google Maps.');
          return;
        }
      }
      if (typeof MapCtor !== 'function' || cancelled || mapRef.current) return;

      const center =
        routePoints[0]
          ? { lat: routePoints[0].latitude, lng: routePoints[0].longitude }
          : DEFAULT_CENTER;
      const map = new MapCtor(containerRef.current, {
        center,
        zoom: 12,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        clickableIcons: false,
      });
      map.addListener('zoom_changed', () => setZoom(map.getZoom() || 12));
      mapRef.current = map;
      if (!infoWindowRef.current && google.maps.InfoWindow) {
        infoWindowRef.current = new google.maps.InfoWindow();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapReady, routePoints]);

  const clearMarkers = () => {
    for (const m of routeMarkersRef.current) m.setMap(null);
    for (const m of driverMarkersRef.current) m.setMap(null);
    for (const m of clusterMarkersRef.current) m.setMap(null);
    routeMarkersRef.current = [];
    driverMarkersRef.current = [];
    clusterMarkersRef.current = [];
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
  };

  useEffect(() => {
    const map = mapRef.current;
    const google = (window as any).google;
    if (!map || !google?.maps || !mapReady) return;
    clearMarkers();

    const bounds = new google.maps.LatLngBounds();
    const colors: Record<string, string> = {
      PICKUP: '#5728B2',
      MEDIATOR: '#D97706',
      DROPOFF: '#DC2626',
    };

    for (const point of routePoints) {
      const pos = { lat: point.latitude, lng: point.longitude };
      bounds.extend(pos);
      const marker = new google.maps.Marker({
        position: pos,
        map,
        label: {
          text: String(point.sequence),
          color: '#FFFFFF',
          fontWeight: '700',
          fontSize: '11px',
        },
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: point.kind === 'PICKUP' ? 13 : 10,
          fillColor: colors[point.kind] ?? '#5728B2',
          fillOpacity: 1,
          strokeColor: '#FFFFFF',
          strokeWeight: 2,
        },
        title: `${routePointKindLabel(point.kind)} ${point.sequence}: ${point.address || ''}`,
        zIndex: point.kind === 'PICKUP' ? 200 : 100 + point.sequence,
      });
      marker.addListener('click', () => {
        if (infoWindowRef.current) {
          infoWindowRef.current.setContent(
            `<div style="font-family:system-ui,sans-serif;min-width:180px;padding:4px 2px;color:#0f172a">
              <div style="font-weight:700;font-size:13px">${routePointKindLabel(point.kind)} #${point.sequence}</div>
              <div style="font-size:12px;color:#475569;margin-top:3px">${escapeHtml(point.address || '—')}</div>
            </div>`,
          );
          infoWindowRef.current.open(map, marker);
        }
      });
      routeMarkersRef.current.push(marker);
    }

    const locatedDrivers = drivers.filter(
      (d) => Number.isFinite(d.currentLat) && Number.isFinite(d.currentLng),
    );

    // Lightweight grid clustering for dense fleets.
    const clusters = new Map<string, OpsOnlineDriverDto[]>();
    for (const driver of locatedDrivers) {
      const key = clusterKey(driver.currentLat!, driver.currentLng!, zoom);
      const list = clusters.get(key) ?? [];
      list.push(driver);
      clusters.set(key, list);
    }

    for (const group of clusters.values()) {
      if (group.length > 1 && zoom < 15) {
        const avgLat = group.reduce((s, d) => s + d.currentLat!, 0) / group.length;
        const avgLng = group.reduce((s, d) => s + d.currentLng!, 0) / group.length;
        bounds.extend({ lat: avgLat, lng: avgLng });
        const marker = new google.maps.Marker({
          position: { lat: avgLat, lng: avgLng },
          map,
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 16,
            fillColor: '#5728B2',
            fillOpacity: 0.92,
            strokeColor: '#FFFFFF',
            strokeWeight: 2,
          },
          label: { text: String(group.length), color: '#FFFFFF', fontWeight: '700', fontSize: '11px' },
          zIndex: 50,
        });
        marker.addListener('click', () => {
          const current = map.getZoom() || zoom;
          map.setZoom(Math.min(18, current + 2));
          map.panTo({ lat: avgLat, lng: avgLng });
        });
        clusterMarkersRef.current.push(marker);
        continue;
      }

      for (const driver of group) {
        const pos = { lat: driver.currentLat!, lng: driver.currentLng! };
        bounds.extend(pos);
        const selected = driver.driverId === selectedDriverIdRef.current;
        const marker = new google.maps.Marker({
          position: pos,
          map,
          icon: driverIconUrl(driver, selected),
          title: driver.name,
          zIndex: selected ? 400 : 250,
        });
        marker.addListener('click', () => {
          onSelectDriver(driver);
          if (infoWindowRef.current) {
            const eligible = driver.eligibility?.eligible !== false;
            infoWindowRef.current.setContent(
              `<div style="font-family:system-ui,sans-serif;min-width:200px;padding:4px 2px;color:#0f172a">
                <div style="display:flex;align-items:center;gap:8px">
                  <span style="width:10px;height:10px;border-radius:50%;background:${driverFreshnessColor(driver.locationFreshness)}"></span>
                  <div style="font-weight:700;font-size:13px">${escapeHtml(driver.name)}</div>
                </div>
                <div style="font-size:12px;color:#475569;margin-top:4px">${escapeHtml(`${driver.vehicleType || ''} ${driver.vehicleModel || ''}`.trim() || 'Vehicle')} · ${escapeHtml(driver.vehiclePlate || '')}</div>
                <div style="font-size:11px;color:#64748b;margin-top:4px">${driver.distanceToPickupKm != null ? `${driver.distanceToPickupKm.toFixed(1)} km to pickup` : 'Distance unavailable'} · ${eligible ? 'Eligible' : 'Ineligible'}</div>
                <button id="ops-assign-driver-${driver.driverId}" style="margin-top:8px;width:100%;padding:7px 10px;border:0;border-radius:8px;background:#5728B2;color:#fff;font-weight:700;font-size:12px;cursor:pointer">Assign driver</button>
              </div>`,
            );
            infoWindowRef.current.open(map, marker);
            google.maps.event.addListenerOnce(infoWindowRef.current, 'domready', () => {
              const btn = document.getElementById(`ops-assign-driver-${driver.driverId}`);
              btn?.addEventListener('click', () => onAssignDriver(driver));
            });
          }
        });
        driverMarkersRef.current.push(marker);
      }
    }

    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
    }

    // Road route via DirectionsService when possible.
    if (routePoints.length >= 2 && google.maps.DirectionsService) {
      const origin = routePoints[0];
      const destination = routePoints[routePoints.length - 1];
      const waypoints = routePoints.slice(1, -1).map((p) => ({ location: { lat: p.latitude, lng: p.longitude }, stopover: true }));
      new google.maps.DirectionsService().route(
        {
          origin: { lat: origin.latitude, lng: origin.longitude },
          destination: { lat: destination.latitude, lng: destination.longitude },
          waypoints,
          travelMode: google.maps.TravelMode.DRIVING,
        },
        (result: any, status: string) => {
          if (status !== 'OK' || !result?.routes?.[0]) {
            drawFallback();
            return;
          }
          polylineRef.current = new google.maps.Polyline({
            path: result.routes[0].overview_path,
            geodesic: true,
            strokeColor: '#5728B2',
            strokeOpacity: 0.9,
            strokeWeight: 5,
            map,
          });
        },
      );
    } else {
      drawFallback();
    }

    function drawFallback() {
      if (routePoints.length < 2) return;
      polylineRef.current = new google.maps.Polyline({
        path: routePoints.map((p) => ({ lat: p.latitude, lng: p.longitude })),
        geodesic: true,
        strokeColor: '#5728B2',
        strokeOpacity: 0.75,
        strokeWeight: 4,
        strokeDasharray: [8, 6],
        map,
      });
    }
  }, [mapReady, routePoints, drivers, selectedDriverId, zoom, onSelectDriver, onAssignDriver]);

  if (mapError) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '12px',
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-surface-muted)',
          color: 'var(--text-secondary)',
          fontSize: '13px',
          padding: '20px',
          textAlign: 'center',
        }}
      >
        {mapError}
      </div>
    );
  }

  return <div ref={containerRef} style={{ height, width: '100%', borderRadius: '12px', overflow: 'hidden' }} />;
};
