'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import type { OpsManualRequirementListItemDto, OpsOnlineDriverDto, OpsRoutePointDto } from '@adhocx/contracts';
import { escapeHtml } from '../../lib/opsHelpers';
import { driverFreshnessColor, routePointKindLabel } from '../../lib/manualDispatch';

interface Props {
  routePoints: OpsRoutePointDto[];
  encodedPolyline?: string | null;
  requirements?: OpsManualRequirementListItemDto[];
  selectedRequirementId?: string | null;
  onSelectRequirement?: (item: OpsManualRequirementListItemDto) => void;
  drivers: OpsOnlineDriverDto[];
  selectedDriverId: string | null;
  onSelectDriver: (driver: OpsOnlineDriverDto) => void;
  onAssignDriver: (driver: OpsOnlineDriverDto) => void;
  onOpenDrivers?: () => void;
  height?: number | string;
}

const DEFAULT_CENTER = { lat: 17.4435, lng: 78.3772 };
const iconUrlCache = new Map<string, string>();

function locatorPinUrl(
  fillColor: string,
  badgeText: string,
  selected: boolean,
  sizePx = 40,
): { url: string; size: any; anchor: any } {
  const google = (window as any).google;
  const scale = selected ? 1.2 : 1;
  const dim = Math.round(sizePx * scale);
  const key = `${fillColor}|${badgeText}|${dim}|${selected ? '1' : '0'}`;
  let url = iconUrlCache.get(key);
  if (!url) {
    const stroke = selected ? '#FACC15' : '#FFFFFF';
    const strokeW = selected ? '3' : '2.2';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 40 48">
      <path d="M20 2C11.16 2 4 9.16 4 18c0 11.2 14.1 26.2 15.1 27.2a1.3 1.3 0 0 0 1.8 0C21.9 44.2 36 29.2 36 18 36 9.16 28.84 2 20 2z" fill="${fillColor}" stroke="${stroke}" stroke-width="${strokeW}"/>
      <circle cx="20" cy="17.5" r="8.5" fill="#FFFFFF"/>
      <text x="20" y="21" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10" font-weight="800" fill="${fillColor}">${escapeHtml(badgeText)}</text>
    </svg>`;
    url = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
    if (iconUrlCache.size > 200) iconUrlCache.clear();
    iconUrlCache.set(key, url);
  }
  return {
    url,
    size: google?.maps ? new google.maps.Size(dim, dim) : undefined,
    anchor: google?.maps ? new google.maps.Point(dim / 2, dim) : undefined,
  };
}

function driverLocatorIcon(driver: OpsOnlineDriverDto, selected: boolean) {
  const tag = (driver.vehicleType || 'C').trim().slice(0, 1).toUpperCase() || 'C';
  return locatorPinUrl('#DC2626', tag, selected, 38);
}

function clusterKey(lat: number, lng: number, zoom: number): string {
  const cell = Math.max(0.002, 0.35 / Math.pow(2, Math.max(0, zoom - 10)));
  return `${Math.floor(lat / cell)}:${Math.floor(lng / cell)}`;
}

export const OpsDispatchMap: React.FC<Props> = ({
  routePoints,
  encodedPolyline,
  requirements = [],
  selectedRequirementId,
  onSelectRequirement,
  drivers,
  selectedDriverId,
  onSelectDriver,
  onAssignDriver,
  onOpenDrivers,
  height = 560,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const routeMarkersRef = useRef<any[]>([]);
  const vendorMarkersRef = useRef<any[]>([]);
  const driverMarkersRef = useRef<any[]>([]);
  const clusterMarkersRef = useRef<any[]>([]);
  const polylineRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);
  const didInitialFitRef = useRef(false);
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

  const clearRouteOverlay = () => {
    for (const m of routeMarkersRef.current) m.setMap(null);
    routeMarkersRef.current = [];
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
  };

  const clearDriverOverlay = () => {
    for (const m of driverMarkersRef.current) m.setMap(null);
    for (const m of clusterMarkersRef.current) m.setMap(null);
    driverMarkersRef.current = [];
    clusterMarkersRef.current = [];
  };

  const clearVendorOverlay = () => {
    for (const m of vendorMarkersRef.current) m.setMap(null);
    vendorMarkersRef.current = [];
  };

  // Draw route markers + road polyline and fit bounds only when the selected route changes.
  useEffect(() => {
    const map = mapRef.current;
    const google = (window as any).google;
    if (!map || !google?.maps || !mapReady) return;
    let cancelled = false;
    clearRouteOverlay();

    const bounds = new google.maps.LatLngBounds();

    for (const point of routePoints) {
      const pos = { lat: point.latitude, lng: point.longitude };
      bounds.extend(pos);
      const pinColor = point.kind === 'PICKUP' ? '#16A34A' : point.kind === 'DROPOFF' ? '#1E293B' : '#D97706';
      const pinBadge = point.kind === 'PICKUP' ? 'P' : point.kind === 'DROPOFF' ? 'D' : String(point.sequence);
      const marker = new google.maps.Marker({
        position: pos,
        map,
        icon: locatorPinUrl(pinColor, pinBadge, point.kind === 'PICKUP', point.kind === 'PICKUP' ? 40 : 34),
        title: `${routePointKindLabel(point.kind)} ${point.sequence}: ${point.address || ''}`,
        zIndex: point.kind === 'PICKUP' ? 220 : 120 + point.sequence,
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

    if (routePoints.length > 0) {
      // Include nearby online drivers in the initial route fit so operator sees both route and nearby cabs.
      for (const d of driversRef.current) {
        if (Number.isFinite(d.currentLat) && Number.isFinite(d.currentLng)) {
          bounds.extend({ lat: d.currentLat!, lng: d.currentLng! });
        }
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
        didInitialFitRef.current = true;
      }
    }

    // Prefer server-computed shortest/optimized Google Routes v2 polyline, then client DirectionsService.
    if (encodedPolyline && google.maps.geometry?.encoding?.decodePath) {
      try {
        const decoded = google.maps.geometry.encoding.decodePath(encodedPolyline);
        if (decoded && decoded.length >= 2) {
          polylineRef.current = new google.maps.Polyline({
            path: decoded,
            geodesic: true,
            strokeColor: '#2563EB',
            strokeOpacity: 0.92,
            strokeWeight: 5,
            map,
          });
          return () => {
            cancelled = true;
            clearRouteOverlay();
          };
        }
      } catch {
        // fall through to DirectionsService
      }
    }

    if (routePoints.length >= 2 && google.maps.DirectionsService) {
      const origin = routePoints[0];
      const destination = routePoints[routePoints.length - 1];
      const waypoints = routePoints.slice(1, -1).map((p) => ({ location: { lat: p.latitude, lng: p.longitude }, stopover: true }));
      new google.maps.DirectionsService().route(
        {
          origin: { lat: origin.latitude, lng: origin.longitude },
          destination: { lat: destination.latitude, lng: destination.longitude },
          waypoints,
          optimizeWaypoints: waypoints.length > 1,
          travelMode: google.maps.TravelMode.DRIVING,
        },
        (result: any, status: string) => {
          if (cancelled) return;
          if (status !== 'OK' || !result?.routes?.[0]) {
            drawFallback();
            return;
          }
          polylineRef.current = new google.maps.Polyline({
            path: result.routes[0].overview_path,
            geodesic: true,
            strokeColor: '#2563EB',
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
      if (cancelled || routePoints.length < 2) return;
      polylineRef.current = new google.maps.Polyline({
        path: routePoints.map((p) => ({ lat: p.latitude, lng: p.longitude })),
        geodesic: true,
        strokeColor: '#2563EB',
        strokeOpacity: 0,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.85, scale: 3, strokeColor: '#2563EB' },
            offset: '0',
            repeat: '16px',
          },
        ],
        map,
      });
    }

    return () => {
      cancelled = true;
      clearRouteOverlay();
    };
  }, [mapReady, routePoints, encodedPolyline]);

  // Render active vendor pickup locations on the map for verification & quick selection.
  useEffect(() => {
    const map = mapRef.current;
    const google = (window as any).google;
    if (!map || !google?.maps || !mapReady) return;
    clearVendorOverlay();

    for (const item of requirements) {
      if (item.id === selectedRequirementId) continue;
      const lat = item.pickupLocation?.latitude;
      const lng = item.pickupLocation?.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const marker = new google.maps.Marker({
        position: { lat, lng },
        map,
        icon: locatorPinUrl('#5728B2', 'V', false, 34),
        title: `${item.vendorName || item.vendorOrganizationName || 'Vendor'} · ${item.vehicleType}`,
        zIndex: 140,
      });
      marker.addListener('click', () => {
        onSelectRequirement?.(item);
        if (infoWindowRef.current) {
          infoWindowRef.current.setContent(
            `<div style="font-family:system-ui,sans-serif;min-width:190px;padding:4px 2px;color:#0f172a">
              <div style="font-weight:700;font-size:13px">${escapeHtml(item.vendorName || item.vendorOrganizationName || 'Active Vendor')}</div>
              <div style="font-size:11px;color:#475569;margin-top:3px">${escapeHtml(item.vehicleType)} · ${item.assignedQuantity}/${item.quantity} assigned</div>
              <div style="font-size:11px;color:#64748b;margin-top:3px">${escapeHtml(item.pickupLocation?.address || 'Pickup')}</div>
            </div>`,
          );
          infoWindowRef.current.open(map, marker);
        }
      });
      vendorMarkersRef.current.push(marker);
    }

    return () => {
      clearVendorOverlay();
    };
  }, [mapReady, requirements, selectedRequirementId, onSelectRequirement]);

  // Render online driver red locator icons & zoom-aware clusters without resetting user zoom/pan.
  useEffect(() => {
    const map = mapRef.current;
    const google = (window as any).google;
    if (!map || !google?.maps || !mapReady) return;
    clearDriverOverlay();

    const locatedDrivers = drivers.filter(
      (d) => Number.isFinite(d.currentLat) && Number.isFinite(d.currentLng),
    );

    if (!didInitialFitRef.current && routePoints.length === 0 && locatedDrivers.length > 0) {
      const bounds = new google.maps.LatLngBounds();
      for (const d of locatedDrivers) {
        bounds.extend({ lat: d.currentLat!, lng: d.currentLng! });
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
        didInitialFitRef.current = true;
      }
    }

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
        const marker = new google.maps.Marker({
          position: { lat: avgLat, lng: avgLng },
          map,
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 16,
            fillColor: '#DC2626',
            fillOpacity: 0.94,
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
        const selected = driver.driverId === selectedDriverIdRef.current;
        const marker = new google.maps.Marker({
          position: pos,
          map,
          icon: driverLocatorIcon(driver, selected),
          title: driver.name,
          zIndex: selected ? 400 : 250,
        });
        marker.addListener('click', () => {
          onSelectDriver(driver);
          if (infoWindowRef.current) {
            const eligible = driver.eligibility?.eligible !== false;
            const phoneLine = driver.phone
              ? `<div style="font-size:12px;margin-top:3px"><a href="tel:${escapeHtml(driver.phone)}" style="color:#5728B2;font-weight:600;text-decoration:none">${escapeHtml(driver.phone)}</a></div>`
              : '';
            const tripsLine = `${driver.totalTrips ?? 0} trips · Rating ${driver.rating ?? '—'}`;
            infoWindowRef.current.setContent(
              `<div style="font-family:system-ui,sans-serif;min-width:215px;padding:4px 2px;color:#0f172a">
                <div style="display:flex;align-items:center;gap:8px">
                  <span style="width:10px;height:10px;border-radius:50%;background:${driverFreshnessColor(driver.locationFreshness)}"></span>
                  <div style="font-weight:700;font-size:13px">${escapeHtml(driver.name)}</div>
                </div>
                ${phoneLine}
                <div style="font-size:12px;color:#475569;margin-top:4px">${escapeHtml(`${driver.vehicleType || ''} ${driver.vehicleModel || ''}`.trim() || 'Vehicle')} · ${escapeHtml(driver.vehiclePlate || driver.registrationNumber || '—')}</div>
                <div style="font-size:11px;color:#64748b;margin-top:3px">${escapeHtml(tripsLine)}</div>
                <div style="font-size:11px;color:#64748b;margin-top:2px">${driver.distanceToPickupKm != null ? `${driver.distanceToPickupKm.toFixed(1)} km to pickup` : 'Distance unavailable'} · ${eligible ? 'Eligible' : 'Ineligible'}</div>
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

    return () => {
      clearDriverOverlay();
    };
  }, [mapReady, drivers, selectedDriverId, zoom, routePoints.length, onSelectDriver, onAssignDriver]);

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

  return (
    <div style={{ position: 'relative', height, width: '100%', borderRadius: '12px', overflow: 'hidden' }}>
      <div ref={containerRef} style={{ height: '100%', width: '100%' }} />
      {onOpenDrivers && (
        <button
          type="button"
          onClick={onOpenDrivers}
          style={{
            position: 'absolute',
            top: '12px',
            left: '12px',
            zIndex: 5,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 12px',
            borderRadius: '10px',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            boxShadow: '0 2px 10px rgba(0,0,0,0.14)',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <Users size={14} /> Active Drivers ({drivers.length})
        </button>
      )}
      <div
        style={{
          position: 'absolute',
          bottom: '12px',
          left: '12px',
          zIndex: 5,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '12px',
          padding: '6px 12px',
          borderRadius: '999px',
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-secondary)',
          boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
          fontSize: '11px',
          fontWeight: 600,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#DC2626' }} />
          Active Drivers
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#16A34A' }} />
          Pickup
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#5728B2' }} />
          Active Vendors
        </span>
      </div>
    </div>
  );
};
