"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  MapPin,
  RotateCcw,
  Navigation,
  Clock,
  IndianRupee,
  Calendar,
  AlertCircle,
} from "lucide-react";
import { DriverUnifiedTripItem } from "../../lib/api/types";

export interface RouteStopPin {
  sequence: number;
  label: string;
  address?: string | null;
  lat: number;
  lng: number;
}

interface DriverGoogleRouteMapProps {
  selectedTrip: DriverUnifiedTripItem | null;
  decodedPath: Array<[number, number]>;
  intermediateStops?: RouteStopPin[];
  driverLiveCoords?: { lat: number; lng: number } | null;
  loadingRoute?: boolean;
  height?: number;
}

declare global {
  interface Window {
    google?: any;
    __adhocxGoogleMapsPromise?: Promise<void>;
  }
}

function loadGoogleMapsScript(apiKey: string): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.google?.maps) return Promise.resolve();
  if (window.__adhocxGoogleMapsPromise) return window.__adhocxGoogleMapsPromise;

  window.__adhocxGoogleMapsPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-adhocx-gmaps="true"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Google Maps script")),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.dataset.adhocxGmaps = "true";
    script.onload = () => resolve();
    script.onerror = () => {
      window.__adhocxGoogleMapsPromise = undefined;
      reject(new Error("Failed to load Google Maps JS API"));
    };
    document.head.appendChild(script);
  });

  return window.__adhocxGoogleMapsPromise;
}

function isValidCoord(lat: unknown, lng: unknown): boolean {
  const la = Number(lat);
  const lo = Number(lng);
  return (
    Number.isFinite(la) &&
    Number.isFinite(lo) &&
    la >= -90 &&
    la <= 90 &&
    lo >= -180 &&
    lo <= 180 &&
    !(la === 0 && lo === 0)
  );
}

export const DriverGoogleRouteMap: React.FC<DriverGoogleRouteMapProps> = ({
  selectedTrip,
  decodedPath,
  intermediateStops = [],
  driverLiveCoords,
  loadingRoute = false,
  height = 430,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const overlaysRef = useRef<any[]>([]);

  const [apiKey, setApiKey] = useState<string>(
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || "",
  );
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (apiKey) return;
    fetch("/api/maps-config", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const fetchedKey = String(data?.apiKey || "").trim();
        if (fetchedKey) {
          setApiKey(fetchedKey);
          setMapError(null);
        } else {
          setMapError(
            "Google Maps browser API key (NEXT_PUBLIC_GOOGLE_MAPS_KEY / GOOGLE_MAPS_BROWSER_API_KEY) is not configured.",
          );
        }
      })
      .catch(() => {
        if (active) {
          setMapError("Unable to load Google Maps configuration.");
        }
      });
    return () => {
      active = false;
    };
  }, [apiKey]);

  useEffect(() => {
    if (!apiKey || !containerRef.current) return;
    let cancelled = false;

    loadGoogleMapsScript(apiKey)
      .then(() => {
        if (cancelled || !containerRef.current || !window.google?.maps) return;
        if (!mapRef.current) {
          mapRef.current = new window.google.maps.Map(containerRef.current, {
            center: { lat: 17.385, lng: 78.4867 },
            zoom: 12,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
            zoomControl: true,
            styles: [
              {
                featureType: "poi",
                elementType: "labels",
                stylers: [{ visibility: "off" }],
              },
            ],
          });
        }
        setMapReady(true);
        setMapError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setMapError(err?.message || "Failed to initialize Google Maps.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [apiKey]);

  const fitAllBounds = () => {
    const map = mapRef.current;
    const gmaps = window.google?.maps;
    if (!map || !gmaps) return;

    const bounds = new gmaps.LatLngBounds();
    let count = 0;

    if (
      selectedTrip &&
      isValidCoord(selectedTrip.pickupLat, selectedTrip.pickupLng)
    ) {
      bounds.extend({
        lat: Number(selectedTrip.pickupLat),
        lng: Number(selectedTrip.pickupLng),
      });
      count++;
    }
    if (
      selectedTrip &&
      isValidCoord(selectedTrip.dropLat, selectedTrip.dropLng)
    ) {
      bounds.extend({
        lat: Number(selectedTrip.dropLat),
        lng: Number(selectedTrip.dropLng),
      });
      count++;
    }
    for (const pt of decodedPath) {
      if (isValidCoord(pt[0], pt[1])) {
        bounds.extend({ lat: pt[0], lng: pt[1] });
        count++;
      }
    }
    for (const s of intermediateStops) {
      if (isValidCoord(s.lat, s.lng)) {
        bounds.extend({ lat: s.lat, lng: s.lng });
        count++;
      }
    }
    if (
      driverLiveCoords &&
      isValidCoord(driverLiveCoords.lat, driverLiveCoords.lng)
    ) {
      bounds.extend(driverLiveCoords);
      count++;
    }

    if (count > 1) {
      map.fitBounds(bounds, { top: 48, right: 48, bottom: 72, left: 48 });
    } else if (count === 1) {
      map.setCenter(bounds.getCenter());
      map.setZoom(14);
    }
  };

  useEffect(() => {
    const map = mapRef.current;
    const gmaps = window.google?.maps;
    if (!mapReady || !map || !gmaps) return;

    // Clear previous overlays
    for (const overlay of overlaysRef.current) {
      overlay.setMap(null);
    }
    overlaysRef.current = [];

    const infoWindow = new gmaps.InfoWindow();

    // Draw polyline
    const pathCoords =
      decodedPath.length >= 2
        ? decodedPath
            .filter((p) => isValidCoord(p[0], p[1]))
            .map((p) => ({ lat: p[0], lng: p[1] }))
        : selectedTrip &&
            isValidCoord(selectedTrip.pickupLat, selectedTrip.pickupLng) &&
            isValidCoord(selectedTrip.dropLat, selectedTrip.dropLng)
          ? [
              {
                lat: Number(selectedTrip.pickupLat),
                lng: Number(selectedTrip.pickupLng),
              },
              {
                lat: Number(selectedTrip.dropLat),
                lng: Number(selectedTrip.dropLng),
              },
            ]
          : [];

    if (pathCoords.length >= 2) {
      const polyline = new gmaps.Polyline({
        path: pathCoords,
        geodesic: true,
        strokeColor: "#2563EB",
        strokeOpacity: 0.9,
        strokeWeight: 4,
        map,
      });
      overlaysRef.current.push(polyline);
    }

    // Pickup Marker (A)
    if (
      selectedTrip &&
      isValidCoord(selectedTrip.pickupLat, selectedTrip.pickupLng)
    ) {
      const marker = new gmaps.Marker({
        position: {
          lat: Number(selectedTrip.pickupLat),
          lng: Number(selectedTrip.pickupLng),
        },
        map,
        label: { text: "A", color: "#FFFFFF", fontWeight: "700" },
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 12,
          fillColor: "#16A34A",
          fillOpacity: 1,
          strokeColor: "#FFFFFF",
          strokeWeight: 2,
        },
        title: `Pickup: ${selectedTrip.pickupAddress}`,
      });
      marker.addListener("click", () => {
        infoWindow.setContent(
          `<div style="font-size:12px;max-width:220px;"><strong>Pickup</strong><br/>${selectedTrip.pickupAddress}</div>`,
        );
        infoWindow.open(map, marker);
      });
      overlaysRef.current.push(marker);
    }

    // Drop-off Marker (B)
    if (
      selectedTrip &&
      isValidCoord(selectedTrip.dropLat, selectedTrip.dropLng)
    ) {
      const marker = new gmaps.Marker({
        position: {
          lat: Number(selectedTrip.dropLat),
          lng: Number(selectedTrip.dropLng),
        },
        map,
        label: { text: "B", color: "#FFFFFF", fontWeight: "700" },
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 12,
          fillColor: "#DC2626",
          fillOpacity: 1,
          strokeColor: "#FFFFFF",
          strokeWeight: 2,
        },
        title: `Drop-off: ${selectedTrip.dropAddress}`,
      });
      marker.addListener("click", () => {
        infoWindow.setContent(
          `<div style="font-size:12px;max-width:220px;"><strong>Drop-off</strong><br/>${selectedTrip.dropAddress}</div>`,
        );
        infoWindow.open(map, marker);
      });
      overlaysRef.current.push(marker);
    }

    // Intermediate corporate stops
    for (const stop of intermediateStops) {
      if (!isValidCoord(stop.lat, stop.lng)) continue;
      const marker = new gmaps.Marker({
        position: { lat: stop.lat, lng: stop.lng },
        map,
        label: {
          text: String(stop.sequence),
          color: "#FFFFFF",
          fontSize: "10px",
          fontWeight: "700",
        },
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: "#2563EB",
          fillOpacity: 0.95,
          strokeColor: "#FFFFFF",
          strokeWeight: 1.5,
        },
        title: stop.label,
      });
      marker.addListener("click", () => {
        infoWindow.setContent(
          `<div style="font-size:12px;max-width:220px;"><strong>Stop #${stop.sequence}: ${stop.label}</strong><br/>${stop.address || ""}</div>`,
        );
        infoWindow.open(map, marker);
      });
      overlaysRef.current.push(marker);
    }

    // Live Driver Position Marker
    if (
      driverLiveCoords &&
      isValidCoord(driverLiveCoords.lat, driverLiveCoords.lng)
    ) {
      const liveMarker = new gmaps.Marker({
        position: driverLiveCoords,
        map,
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: "#F59E0B",
          fillOpacity: 1,
          strokeColor: "#FFFFFF",
          strokeWeight: 2,
        },
        title: "Driver Last Known Location",
      });
      overlaysRef.current.push(liveMarker);
    }

    fitAllBounds();
  }, [mapReady, selectedTrip, decodedPath, intermediateStops, driverLiveCoords]);

  const hasAnyCoords =
    Boolean(
      selectedTrip &&
        (isValidCoord(selectedTrip.pickupLat, selectedTrip.pickupLng) ||
          isValidCoord(selectedTrip.dropLat, selectedTrip.dropLng)),
    ) ||
    decodedPath.length > 0 ||
    Boolean(
      driverLiveCoords &&
        isValidCoord(driverLiveCoords.lat, driverLiveCoords.lng),
    );

  return (
    <div
      className="relative rounded-lg overflow-hidden border bg-surface-elevated"
      style={{ height: `${height}px` }}
    >
      {/* Map Container */}
      <div
        ref={containerRef}
        className="w-full h-full"
        style={{ display: mapError ? "none" : "block" }}
      />

      {/* Recenter Button */}
      {!mapError && hasAnyCoords && (
        <button
          type="button"
          onClick={fitAllBounds}
          title="Fit route to view"
          className="absolute top-3 left-3 bg-surface border rounded-md px-2.5 py-1.5 text-xs font-semibold text-primary shadow-sm flex items-center gap-1.5 hover:bg-surface-elevated cursor-pointer"
        >
          <RotateCcw size={13} />
          <span>Fit Route</span>
        </button>
      )}

      {/* Loading Indicator */}
      {loadingRoute && (
        <div className="absolute top-3 right-14 bg-surface border rounded-md px-2.5 py-1 text-xs font-semibold text-brand shadow-sm">
          Loading route path...
        </div>
      )}

      {/* Error / Missing Key Fallback */}
      {mapError && (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2">
          <AlertCircle size={28} color="var(--color-warning)" />
          <div className="text-sm font-bold text-primary">
            Interactive Map Unavailable
          </div>
          <p className="text-xs text-muted max-w-md m-0">{mapError}</p>
        </div>
      )}

      {/* Empty Coordinates Overlay */}
      {!mapError && !hasAnyCoords && (
        <div className="absolute inset-0 bg-surface/85 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center gap-2 pointer-events-none">
          <MapPin size={28} className="text-muted" />
          <div className="text-sm font-bold text-primary">
            No Geographical Route Selected
          </div>
          <p className="text-xs text-muted max-w-xs m-0">
            Select a trip from Route Details to view pickup, drop-off, and route geometry on the map.
          </p>
        </div>
      )}

      {/* Selected Trip Bottom Summary Bar */}
      {selectedTrip && (
        <div className="absolute bottom-3 left-3 right-3 bg-surface/95 backdrop-blur-xs border rounded-lg px-3.5 py-2.5 shadow-md flex items-center justify-between flex-wrap gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-brand">{selectedTrip.tripCode}</span>
            <span className="text-muted truncate max-w-[220px]">
              {selectedTrip.customer.name}
            </span>
          </div>
          <div className="flex items-center gap-4 flex-wrap text-secondary font-semibold">
            <span className="inline-flex items-center gap-1">
              <Navigation size={12} color="var(--text-brand)" />
              {selectedTrip.distanceKm} km
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock size={12} color="var(--color-info)" />
              {selectedTrip.durationMinutes} min
            </span>
            <span className="inline-flex items-center gap-1">
              <IndianRupee size={12} color="var(--color-warning)" />
              ₹{Math.round(selectedTrip.earnings).toLocaleString("en-IN")}
            </span>
            <span className="inline-flex items-center gap-1 text-muted">
              <Calendar size={12} />
              {new Date(selectedTrip.tripDate).toLocaleString("en-IN", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
