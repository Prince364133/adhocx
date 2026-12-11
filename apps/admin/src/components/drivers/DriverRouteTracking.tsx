"use client";

import React, { useState, useMemo, useCallback } from "react";
import {
  Route,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Clock,
  IndianRupee,
  CheckCircle2,
  Filter,
  Search,
  Package,
  X,
  Calendar,
} from "lucide-react";
import { DriverDetail } from "../../lib/api/types";
import { KpiStrip, Button, Drawer, StatusBadge } from "../common";

// Types for stops and telemetry
export interface RouteStop {
  id: string;
  stopNumber: number;
  type: "PICKUP" | "DELIVERY";
  corporateName: string;
  pickupLocation: string;
  deliveryLocation: string;
  latitude: number | null;
  longitude: number | null;
  distanceKm: number | null;
  actualTravelTimeMins: number | null;
  scheduledTime: string | null;
  arrivalTime: string | null;
  departureTime: string | null;
  orderStatus: "COMPLETED" | "IN_PROGRESS" | "PENDING" | "CANCELLED";
  orderAmount: number;
  driverEarnings: number;
  date: string;
  day: string;
  year: number;
  monthIndex: number;
  passengerCount?: number;
}

const WEEKDAYS = [
  "ALL",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;
const STATUS_OPTIONS = [
  "ALL",
  "COMPLETED",
  "IN_PROGRESS",
  "PENDING",
  "CANCELLED",
] as const;

const formatCurrency = (amt: number) =>
  "₹" + Math.round(amt).toLocaleString("en-IN");

function _haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function formatTimeOrNull(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeStopStatus(
  status?: string | null,
): RouteStop["orderStatus"] {
  const upper = String(status || "").toUpperCase();
  if (upper === "COMPLETED" || upper === "FULFILLED") return "COMPLETED";
  if (
    upper === "IN_PROGRESS" ||
    upper === "STARTED" ||
    upper === "ARRIVED" ||
    upper === "EN_ROUTE"
  ) {
    return "IN_PROGRESS";
  }
  if (upper === "CANCELLED" || upper === "NO_SHOW") return "CANCELLED";
  return "PENDING";
}

interface DriverRouteTrackingProps {
  driver: DriverDetail;
}

export const DriverRouteTracking: React.FC<DriverRouteTrackingProps> = ({
  driver,
}) => {
  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [corporateFilter, setCorporateFilter] = useState<string>("ALL");
  const [dayFilter, setDayFilter] = useState<string>("ALL");
  const currentYear = new Date().getFullYear();
  const [searchQuery, setSearchQuery] = useState("");

  // Map Interactive States
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [hoveredStopId, setHoveredStopId] = useState<string | null>(null);
  const [selectedTrip, setSelectedTrip] = useState<RouteStop | null>(null);

  // Extract real route stops strictly from API trip records and corporate routes
  const rawStops: RouteStop[] = useMemo(() => {
    if (!driver) return [];

    const actualTrips: any[] = Array.isArray((driver as any).trips)
      ? (driver as any).trips
      : [];
    const corporateRoutes: any[] = Array.isArray(
      (driver as any).corporateRoutes,
    )
      ? (driver as any).corporateRoutes
      : [];

    const stops: RouteStop[] = [];

    // 1. Process real corporate routes if assigned
    corporateRoutes.forEach((route: any) => {
      const tenant = route.tenant || {};
      const office = route.office || {};
      const corpName = tenant.companyName || tenant.name || "Corporate Fleet";
      const rawDate = route.shiftDate || route.createdAt;
      const parsedDate = rawDate ? new Date(rawDate) : null;
      const validDate =
        parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;

      const dateStr = validDate
        ? validDate.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })
        : "—";
      const dayStr = validDate
        ? validDate
            .toLocaleDateString("en-IN", { weekday: "long" })
            .toUpperCase()
        : "";

      const year = validDate ? validDate.getFullYear() : currentYear;
      const monthIndex = validDate ? validDate.getMonth() : -1;

      const routeStops: any[] = Array.isArray(route.stops) ? route.stops : [];
      routeStops.forEach((s: any) => {
        const pLat = toFiniteNumber(s.latitude);
        const pLng = toFiniteNumber(s.longitude);
        const isDelivery = s.stopType === "DROP" || s.stopType === "DELIVERY";
        const distKm = route.estDistanceMeters
          ? Math.round((Number(route.estDistanceMeters) / 1000) * 10) / 10
          : null;

        const actualMins =
          s.actualArrivalTime && s.actualDepartureTime
            ? Math.max(
                1,
                Math.round(
                  (new Date(s.actualDepartureTime).getTime() -
                    new Date(s.actualArrivalTime).getTime()) /
                    60000,
                ),
              )
            : null;

        stops.push({
          id: s.id || `corp_${s.stopSequence}`,
          stopNumber: stops.length + 1,
          type: isDelivery ? "DELIVERY" : "PICKUP",
          corporateName: corpName,
          pickupLocation:
            s.addressText ||
            (s.employeeName
              ? `Pickup: ${s.employeeName}`
              : "Corporate Pickup Point"),
          deliveryLocation:
            office.address || office.name || "Corporate Office Hub",
          latitude: pLat,
          longitude: pLng,
          distanceKm: distKm,
          actualTravelTimeMins: actualMins,
          scheduledTime: formatTimeOrNull(s.plannedEta),
          arrivalTime: formatTimeOrNull(s.actualArrivalTime),
          departureTime: formatTimeOrNull(s.actualDepartureTime),
          orderStatus: normalizeStopStatus(s.status || route.status),
          orderAmount: 0,
          driverEarnings: 0,
          date: dateStr,
          day: dayStr,
          year,
          monthIndex,
          passengerCount: 1,
        });
      });
    });

    // 2. Process real commercial trips
    const commercialStops = actualTrips.map((trip: any, idx: number) => {
      const req = trip.requirement || {};
      const vendor = trip.vendor || req.vendor || {};
      const corpName =
        vendor.organizationName ||
        vendor.companyName ||
        vendor.contactPerson ||
        "—";

      const rawDate =
        trip.completedAt ||
        trip.startedAt ||
        trip.reportingTime ||
        trip.createdAt;
      const parsedDate = rawDate ? new Date(rawDate) : null;
      const validDate =
        parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;

      const dateStr = validDate
        ? validDate.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })
        : "—";
      const dayStr = validDate
        ? validDate
            .toLocaleDateString("en-IN", { weekday: "long" })
            .toUpperCase()
        : "";

      const lat =
        toFiniteNumber(req.pickupLat) ?? toFiniteNumber(trip.pickupLat);
      const lng =
        toFiniteNumber(req.pickupLng) ?? toFiniteNumber(trip.pickupLng);

      const directDistanceKm =
        toFiniteNumber(trip.actualDistanceKm) ??
        toFiniteNumber(trip.distanceKm) ??
        toFiniteNumber(req.estimatedDistanceKm);
      const distanceMeters =
        toFiniteNumber(trip.distanceMeters) ??
        toFiniteNumber(req.distanceMeters) ??
        toFiniteNumber(req.pricing?.distanceM);
      const distanceKm =
        directDistanceKm !== null
          ? Math.round(directDistanceKm * 10) / 10
          : distanceMeters !== null
            ? Math.round((distanceMeters / 1000) * 10) / 10
            : null;

      let actualTravelTimeMins: number | null = null;
      if (trip.startedAt && trip.completedAt) {
        const startMs = new Date(trip.startedAt).getTime();
        const endMs = new Date(trip.completedAt).getTime();
        if (
          Number.isFinite(startMs) &&
          Number.isFinite(endMs) &&
          endMs >= startMs
        ) {
          actualTravelTimeMins = Math.round((endMs - startMs) / 60000);
        }
      }

      const earnings = Number(trip.totalDriverEarnings ?? trip.driverRate ?? 0);
      const orderAmt = Number(req.totalAmount ?? 0);

      return {
        id: String(trip.id || `trip_${idx}`),
        stopNumber: idx + 1,
        type: "PICKUP" as const,
        corporateName: corpName,
        pickupLocation: trip.pickupAddress || req.pickupAddress || "—",
        deliveryLocation: trip.dropAddress || req.dropAddress || "—",
        latitude: lat,
        longitude: lng,
        distanceKm,
        actualTravelTimeMins,
        scheduledTime: formatTimeOrNull(trip.reportingTime || req.reportingTime),
        arrivalTime: formatTimeOrNull(trip.startedAt),
        departureTime: formatTimeOrNull(trip.completedAt),
        orderStatus: normalizeStopStatus(trip.status),
        orderAmount: Number.isFinite(orderAmt) ? orderAmt : 0,
        driverEarnings: Number.isFinite(earnings) ? earnings : 0,
        date: dateStr,
        day: dayStr,
        year: validDate ? validDate.getFullYear() : 0,
        monthIndex: validDate ? validDate.getMonth() : -1,
        passengerCount: req.quantity ?? undefined,
      };
    });

    return [...stops, ...commercialStops];
  }, [driver, currentYear]);

  // Unique corporate names for filter dropdown
  const uniqueCorporates = useMemo(() => {
    const set = new Set<string>();
    rawStops.forEach((s) => {
      if (s.corporateName && s.corporateName !== "—") {
        set.add(s.corporateName);
      }
    });
    return Array.from(set);
  }, [rawStops]);

  // Filtered route stops
  const filteredStops = useMemo(() => {
    return rawStops.filter((stop) => {
      if (statusFilter !== "ALL" && stop.orderStatus !== statusFilter)
        return false;
      if (corporateFilter !== "ALL" && stop.corporateName !== corporateFilter)
        return false;
      if (dayFilter !== "ALL" && stop.day !== dayFilter) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const match =
          stop.corporateName.toLowerCase().includes(q) ||
          stop.pickupLocation.toLowerCase().includes(q) ||
          stop.deliveryLocation.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [rawStops, statusFilter, corporateFilter, dayFilter, searchQuery]);

  // Summary Metrics (strictly from real stops)
  const summaryMetrics = useMemo(() => {
    const totalOrders = filteredStops.length;
    const completedTrips = filteredStops.filter(
      (s) => s.orderStatus === "COMPLETED",
    ).length;
    const totalDistance = filteredStops.reduce(
      (sum, s) => sum + (s.distanceKm ?? 0),
      0,
    );
    const totalEarnings = filteredStops.reduce(
      (sum, s) => sum + s.driverEarnings,
      0,
    );
    const totalActualMins = filteredStops.reduce(
      (sum, s) => sum + (s.actualTravelTimeMins ?? 0),
      0,
    );
    const activeHours = (totalActualMins / 60).toFixed(1);

    return {
      totalOrders,
      completedTrips,
      totalDistance: Math.round(totalDistance * 10) / 10,
      totalEarnings,
      activeHours,
    };
  }, [filteredStops]);

  // Stops that have valid GPS coordinates
  const mappableStops = useMemo(
    () =>
      filteredStops.filter(
        (s): s is RouteStop & { latitude: number; longitude: number } =>
          s.latitude !== null && s.longitude !== null,
      ),
    [filteredStops],
  );

  const liveGpsPoint = useMemo(() => {
    const lat = toFiniteNumber(driver?.currentLat);
    const lng = toFiniteNumber(driver?.currentLng);
    if (lat === null || lng === null) return null;
    return { lat, lng };
  }, [driver]);

  // Project latitude/longitude dynamically from real coordinates
  const mapWidth = 620;
  const mapHeight = 420;
  const mapPadding = 45;

  const mapBounds = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = mappableStops.map((s) => ({
      lat: s.latitude,
      lng: s.longitude,
    }));
    if (liveGpsPoint) pts.push(liveGpsPoint);
    if (pts.length === 0) return null;

    let minLat = Math.min(...pts.map((p) => p.lat));
    let maxLat = Math.max(...pts.map((p) => p.lat));
    let minLng = Math.min(...pts.map((p) => p.lng));
    let maxLng = Math.max(...pts.map((p) => p.lng));

    const latSpan = maxLat - minLat;
    const lngSpan = maxLng - minLng;
    const latPad = latSpan > 0 ? latSpan * 0.15 : 0.01;
    const lngPad = lngSpan > 0 ? lngSpan * 0.15 : 0.01;

    minLat -= latPad;
    maxLat += latPad;
    minLng -= lngPad;
    maxLng += lngPad;

    return { minLat, maxLat, minLng, maxLng };
  }, [mappableStops, liveGpsPoint]);

  const projectCoords = useCallback((lat: number, lng: number) => {
    if (!mapBounds) {
      return { x: mapWidth / 2, y: mapHeight / 2 };
    }
    const clampedLat = Math.max(
      mapBounds.minLat,
      Math.min(mapBounds.maxLat, lat),
    );
    const clampedLng = Math.max(
      mapBounds.minLng,
      Math.min(mapBounds.maxLng, lng),
    );

    const x =
      mapPadding +
      ((clampedLng - mapBounds.minLng) /
        (mapBounds.maxLng - mapBounds.minLng || 1)) *
        (mapWidth - mapPadding * 2);

    const y =
      mapHeight -
      mapPadding -
      ((clampedLat - mapBounds.minLat) /
        (mapBounds.maxLat - mapBounds.minLat || 1)) *
        (mapHeight - mapPadding * 2);

    return { x, y };
  }, [mapBounds]);

  // Driver Live Marker Coordinates (real GPS only)
  const driverLiveCoords = useMemo(() => {
    if (!liveGpsPoint || !mapBounds) return null;
    return projectCoords(liveGpsPoint.lat, liveGpsPoint.lng);
  }, [liveGpsPoint, mapBounds, projectCoords]);

  // Pan and Zoom Event Handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - panOffset.x, y: e.clientY - panOffset.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPanOffset({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleZoom = (delta: number) => {
    setZoomLevel((prev) => Math.min(3, Math.max(0.8, prev + delta)));
  };

  const handleResetMap = () => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
    setSelectedStopId(null);
  };

  // Currently focused stop
  const activeFocusedStop = useMemo(() => {
    return (
      filteredStops.find((s) => s.id === selectedStopId) ||
      filteredStops.find((s) => s.id === hoveredStopId) ||
      null
    );
  }, [filteredStops, selectedStopId, hoveredStopId]);

  return (
    <div className="w-full pb-2">
      {/* SECTION: Driver Earnings Summary Cards */}
      <KpiStrip
        columns={5}
        style={{ marginBottom: "1.15rem" }}
        items={[
          {
            label: "Orders",
            value: summaryMetrics.totalOrders,
            subtext: "Assigned corporate stops",
            tone: "primary",
            icon: <Package size={15} />,
          },
          {
            label: "Distance",
            value: `${summaryMetrics.totalDistance} km`,
            subtext: "Cumulative route distance",
            tone: "primary",
            icon: <Route size={15} />,
          },
          {
            label: "Active Hours",
            value: `${summaryMetrics.activeHours} hrs`,
            subtext: "Time on active dispatch",
            tone: "info",
            icon: <Clock size={15} />,
          },
          {
            label: "Earnings",
            value: formatCurrency(summaryMetrics.totalEarnings),
            subtext: "Net route driver payout",
            tone: "warning",
            icon: <IndianRupee size={15} />,
          },
          {
            label: "Completed Trips",
            value: summaryMetrics.completedTrips,
            subtext: "Fulfilled commercial orders",
            tone: "success",
            icon: <CheckCircle2 size={15} />,
          },
        ]}
      />

      {/* SECTION: Multi-Criteria Filter Bar */}
      <div className="bg-surface border rounded-xl py-4 px-5 mb-6 shadow-sm flex items-center flex-wrap gap-4 justify-between">
        <div className="flex items-center gap-3 flex-wrap flex-1">
          <div className="flex items-center text-secondary text-base font-bold gap-tight">
            <Filter size={15} />
            <span>Filters:</span>
          </div>

          {/* Search Box */}
          <div className="relative" style={{ minWidth: "180px" }}>
            <Search
              size={13}
              style={{
                position: "absolute",
                left: "0.65rem",
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
                pointerEvents: "none",
              }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search corporate or stop"
              className="rounded-md bg-base text-primary text-base font-semibold"
              style={{
                paddingLeft: "2rem",
                paddingRight: "0.65rem",
                paddingTop: "0.4rem",
                paddingBottom: "0.4rem",
                border: "1px solid var(--border-light)",
                width: "100%",
              }}
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md bg-base text-primary text-base font-semibold"
            style={{
              padding: "0.4rem 0.65rem",
              border: "1px solid var(--border-light)",
            }}
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s === "ALL" ? "All Status" : s}
              </option>
            ))}
          </select>

          {/* Corporate Filter */}
          <select
            value={corporateFilter}
            onChange={(e) => setCorporateFilter(e.target.value)}
            className="rounded-md bg-base text-primary text-base font-semibold"
            style={{
              padding: "0.4rem 0.65rem",
              border: "1px solid var(--border-light)",
              maxWidth: "200px",
            }}
          >
            <option value="ALL">All Corporates</option>
            {uniqueCorporates.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {/* Day Filter */}
          <select
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="rounded-md bg-base text-primary text-base font-semibold"
            style={{
              padding: "0.4rem 0.65rem",
              border: "1px solid var(--border-light)",
            }}
          >
            {WEEKDAYS.map((d) => (
              <option key={d} value={d}>
                Day: {d}
              </option>
            ))}
          </select>
        </div>

        {(statusFilter !== "ALL" ||
          corporateFilter !== "ALL" ||
          dayFilter !== "ALL" ||
          searchQuery) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setStatusFilter("ALL");
              setCorporateFilter("ALL");
              setDayFilter("ALL");
              setSearchQuery("");
            }}
            style={{ color: "var(--color-danger)", fontSize: "0.78rem" }}
          >
            <X size={14} style={{ marginRight: "0.25rem" }} />
            Reset Filters
          </Button>
        )}
      </div>

      {/* SECTION: MAIN SECTION - Interactive Map (Left) + Route Details Table (Right) */}
      <div
        className="grid gap-6 items-stretch"
        style={{
          gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1fr)",
          marginBottom: "1.75rem",
        }}
      >
        {/* LEFT: Large Interactive Route Map */}
        <div
          className="bg-surface border rounded-xl p-5 shadow-sm flex flex-col relative"
          style={{ minHeight: "520px" }}
        >
          {/* Map Header */}
          <div
            className="flex items-center justify-between mb-3"
            style={{ paddingTop: "0.15rem" }}
          >
            <div>
              <h3
                className="m-0 font-extrabold text-primary"
                style={{ fontSize: "1.1rem" }}
              >
                Route Map
              </h3>
              <div className="text-sm text-muted mt-snug">
                Multiple corporate pickup and delivery points
              </div>
            </div>

            {/* Map Controls (+ / - zoom, reset view) */}
            <div className="flex items-center gap-tight">
              <button
                type="button"
                onClick={() => handleZoom(0.2)}
                title="Zoom In"
                className="rounded-md bg-surface-elevated border text-primary flex items-center justify-center cursor-pointer"
                style={{ width: "32px", height: "32px" }}
              >
                <ZoomIn size={16} />
              </button>
              <button
                type="button"
                onClick={() => handleZoom(-0.2)}
                title="Zoom Out"
                className="rounded-md bg-surface-elevated border text-primary flex items-center justify-center cursor-pointer"
                style={{ width: "32px", height: "32px" }}
              >
                <ZoomOut size={16} />
              </button>
              <button
                type="button"
                onClick={handleResetMap}
                title="Reset View"
                className="rounded-md bg-surface-elevated border text-primary flex items-center justify-center cursor-pointer"
                style={{ width: "32px", height: "32px" }}
              >
                <RotateCcw size={15} />
              </button>
            </div>
          </div>

          {/* Interactive Map Canvas / SVG Container */}
          <div
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            className="flex-1 w-full rounded-lg relative overflow-hidden"
            style={{
              background: "var(--bg-map-canvas, #0F172A)",
              cursor: isDragging ? "grabbing" : "grab",
              userSelect: "none",
              boxShadow: "inset 0 2px 4px rgba(0,0,0,0.4)",
            }}
          >
            <svg
              viewBox={`0 0 ${mapWidth} ${mapHeight}`}
              className="w-full h-full"
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomLevel})`,
                transformOrigin: "center center",
                transition: isDragging ? "none" : "transform 0.15s ease-out",
              }}
            >
              <defs>
                {/* Street grid pattern */}
                <pattern
                  id="streetGrid"
                  width="40"
                  height="40"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 40 0 L 0 0 0 40"
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.05)"
                    strokeWidth="1"
                  />
                  <path
                    d="M 0 20 L 40 20 M 20 0 L 20 40"
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.025)"
                    strokeWidth="0.5"
                  />
                </pattern>

                {/* Route Glow Filter */}
                <filter
                  id="routeGlow"
                  x="-20%"
                  y="-20%"
                  width="140%"
                  height="140%"
                >
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>

              {/* Map Dark Urban Terrain Background */}
              <rect width="100%" height="100%" fill="var(--bg-map-surface, #0B132B)" />
              <rect width="100%" height="100%" fill="url(#streetGrid)" />

              {/* Stylized Urban Corridors & Arterial Highways */}
              <path
                d="M 20 180 Q 220 120 380 210 T 600 240"
                fill="none"
                stroke="rgba(255, 255, 255, 0.14)"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M 80 400 Q 240 280 340 120 T 560 60"
                fill="none"
                stroke="rgba(255, 255, 255, 0.12)"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <path
                d="M 160 50 Q 280 200 480 340"
                fill="none"
                stroke="rgba(255, 255, 255, 0.09)"
                strokeWidth="4"
                strokeLinecap="round"
              />

              {/* Connecting Active Route Polyline */}
              {mappableStops.length > 1 && (
                <>
                  {/* Glowing Underlay */}
                  <path
                    d={mappableStops
                      .map((s, idx) => {
                        const pt = projectCoords(s.latitude, s.longitude);
                        return `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`;
                      })
                      .join(" ")}
                    fill="none"
                    stroke="var(--text-brand)"
                    strokeWidth="8"
                    strokeOpacity="0.35"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Core Route Line */}
                  <path
                    d={mappableStops
                      .map((s, idx) => {
                        const pt = projectCoords(s.latitude, s.longitude);
                        return `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`;
                      })
                      .join(" ")}
                    fill="none"
                    stroke="var(--brand-lavender)"
                    strokeWidth="3.5"
                    strokeDasharray="8 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {/* Driver Live Marker with Pulsating Halo */}
              {driverLiveCoords && (
                <g
                  transform={`translate(${driverLiveCoords.x}, ${driverLiveCoords.y})`}
                >
                  {/* Pulsating live radar ring */}
                  <circle r="22" fill="rgba(var(--brand-primary-rgb), 0.25)">
                    <animate
                      attributeName="r"
                      values="14;28;14"
                      dur="2s"
                      repeatCount="indefinite"
                    />
                    <animate
                      attributeName="opacity"
                      values="0.6;0;0.6"
                      dur="2s"
                      repeatCount="indefinite"
                    />
                  </circle>
                  {/* Core Driver Dot */}
                  <circle
                    r="8"
                    fill="var(--brand-primary)"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                </g>
              )}

              {/* Stop Markers */}
              {mappableStops.map((stop) => {
                const pt = projectCoords(stop.latitude, stop.longitude);
                const isSelected = selectedStopId === stop.id;
                const isHovered = hoveredStopId === stop.id;
                const isDelivery = stop.type === "DELIVERY";

                return (
                  <g
                    key={stop.id}
                    transform={`translate(${pt.x}, ${pt.y})`}
                    onClick={() => setSelectedStopId(stop.id)}
                    onMouseEnter={() => setHoveredStopId(stop.id)}
                    onMouseLeave={() => setHoveredStopId(null)}
                    style={{ cursor: "pointer" }}
                  >
                    {/* Selection/Hover Glow */}
                    {(isSelected || isHovered) && (
                      <circle
                        r="16"
                        fill={
                          isDelivery
                            ? "rgba(var(--brand-orange-rgb), 0.35)"
                            : "rgba(var(--brand-primary-rgb), 0.35)"
                        }
                      />
                    )}
                    {/* Stop Circle */}
                    <circle
                      r="10"
                      fill={
                        isDelivery
                          ? "var(--brand-orange)"
                          : "var(--brand-primary)"
                      }
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    {/* Stop Number */}
                    <text
                      x="0"
                      y="0"
                      dy="4"
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="11"
                      fontWeight="bold"
                    >
                      {stop.stopNumber}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Empty State Overlay */}
            {mappableStops.length === 0 && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center text-muted"
                style={{ padding: "2rem" }}
              >
                <Route size={28} style={{ opacity: 0.5, marginBottom: "0.5rem" }} />
                <div className="font-bold text-base" style={{ color: "var(--text-primary)" }}>
                  No route GPS telemetry recorded
                </div>
                <div className="text-sm mt-1">
                  {rawStops.length === 0
                    ? "This driver has no completed or assigned trips with GPS coordinates yet."
                    : "None of the matching trips include latitude/longitude coordinates."}
                </div>
              </div>
            )}

            {/* Active Marker Floating Details Popup */}
            {activeFocusedStop && (
              <div
                className="absolute rounded-lg shadow-elevated flex items-center justify-between flex-wrap gap-3"
                style={{
                  bottom: "16px",
                  left: "16px",
                  right: "16px",
                  background: "rgba(15, 23, 42, 0.95)",
                  backdropFilter: "blur(8px)",
                  border: "1px solid rgba(255, 255, 255, 0.15)",
                  padding: "0.85rem 1.15rem",
                  color: "#ffffff",
                  zIndex: 20,
                }}
              >
                <div>
                  <div
                    className="flex items-center gap-2"
                    style={{ marginBottom: "0.2rem" }}
                  >
                    <span
                      className="rounded-full font-extrabold text-caption"
                      style={{
                        padding: "0.15rem 0.45rem",
                        background:
                          activeFocusedStop.type === "DELIVERY"
                            ? "var(--brand-orange)"
                            : "var(--brand-primary)",
                      }}
                    >
                      Stop {activeFocusedStop.stopNumber} ·{" "}
                      {activeFocusedStop.type}
                    </span>
                    <strong
                      className="text-body-xl"
                      style={{ color: "#F8FAFC" }}
                    >
                      {activeFocusedStop.corporateName}
                    </strong>
                  </div>
                  <div className="text-compact" style={{ color: "#94A3B8" }}>
                    📍 {activeFocusedStop.pickupLocation} →{" "}
                    {activeFocusedStop.deliveryLocation}
                  </div>
                </div>

                <div className="flex items-center gap-5 text-base">
                  <div>
                    <span style={{ color: "#94A3B8" }}>Scheduled: </span>
                    <strong style={{ color: "var(--color-success)" }}>
                      {activeFocusedStop.scheduledTime || "—"}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: "#94A3B8" }}>Distance: </span>
                    <strong>
                      {activeFocusedStop.distanceKm != null
                        ? `${activeFocusedStop.distanceKm} km`
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: "#94A3B8" }}>Payout: </span>
                    <strong style={{ color: "var(--brand-orange)" }}>
                      {formatCurrency(activeFocusedStop.driverEarnings)}
                    </strong>
                  </div>
                  <button
                    onClick={() => setSelectedStopId(null)}
                    className="border-0 cursor-pointer"
                    style={{
                      background: "none",
                      color: "#94A3B8",
                      padding: "2px",
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Route Information Table & Detailed Stops */}
        <div
          className="bg-surface border rounded-xl p-5 shadow-sm flex flex-col"
          style={{ maxHeight: "560px" }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between mb-4 pb-3 border-b"
            style={{ paddingTop: "0.15rem" }}
          >
            <div>
              <h3
                className="m-0 font-extrabold text-primary"
                style={{ fontSize: "1.1rem" }}
              >
                Route Details
              </h3>
              <div className="text-sm text-muted mt-snug">
                Corporate stops sequence & timing breakdown
              </div>
            </div>
            <span
              className="text-sm font-bold text-brand bg-brand-subtle rounded-full"
              style={{ padding: "0.2rem 0.6rem" }}
            >
              {filteredStops.length} Total Stops
            </span>
          </div>

          {/* Scrollable Stops List */}
          <div className="overflow-y-auto flex-1 pr-1">
            {filteredStops.length > 0 ? (
              <div className="flex flex-col gap-3">
                {filteredStops.map((stop) => {
                  const isSelected = selectedStopId === stop.id;
                  const isDelivery = stop.type === "DELIVERY";

                  return (
                    <div
                      key={stop.id}
                      onClick={() => setSelectedStopId(stop.id)}
                      onMouseEnter={() => setHoveredStopId(stop.id)}
                      onMouseLeave={() => setHoveredStopId(null)}
                      className="p-4 rounded-lg cursor-pointer"
                      style={{
                        background: isSelected
                          ? "var(--brand-primary-subtle)"
                          : "var(--bg-surface-elevated)",
                        border: `1.5px solid ${isSelected ? "var(--border-focus)" : "var(--border)"}`,
                        transition: "all 0.15s ease",
                      }}
                    >
                      {/* Stop Title & Time */}
                      <div className="flex items-center justify-between mb-tight">
                        <div className="font-extrabold text-primary text-value">
                          {stop.stopNumber}. {stop.corporateName}
                        </div>
                        <span
                          className="font-bold rounded-full text-label"
                          style={{
                            padding: "0.15rem 0.5rem",
                            background:
                              stop.orderStatus === "COMPLETED"
                                ? "var(--color-success-bg)"
                                : stop.orderStatus === "IN_PROGRESS"
                                  ? "rgba(var(--brand-primary-rgb), 0.15)"
                                  : "var(--bg-surface)",
                            color:
                              stop.orderStatus === "COMPLETED"
                                ? "var(--color-success)"
                                : stop.orderStatus === "IN_PROGRESS"
                                  ? "var(--text-brand)"
                                  : "var(--text-secondary)",
                          }}
                        >
                          {stop.orderStatus}
                        </span>
                      </div>

                      <div className="text-base text-secondary font-semibold mb-2">
                        {isDelivery ? "Delivery" : "Trip"} •{" "}
                        {stop.scheduledTime || "—"}
                      </div>

                      {/* Locations */}
                      <div
                        className="text-sm text-muted"
                        style={{ lineHeight: "1.4", marginBottom: "0.65rem" }}
                      >
                        <div>
                          <strong className="text-secondary">From:</strong>{" "}
                          {stop.pickupLocation}
                        </div>
                        <div>
                          <strong className="text-secondary">To:</strong>{" "}
                          {stop.deliveryLocation}
                        </div>
                      </div>

                      {/* Detailed Metric Badges */}
                      <div
                        className="grid gap-2 pt-2 border-t border-subtle text-sm"
                        style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
                      >
                        <div>
                          <div className="text-muted">Distance</div>
                          <div className="font-bold text-primary">
                            {stop.distanceKm != null
                              ? `${stop.distanceKm} km`
                              : "—"}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted">Actual Time</div>
                          <div className="font-bold text-primary">
                            {stop.actualTravelTimeMins != null
                              ? `${stop.actualTravelTimeMins}m`
                              : "—"}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-muted">Payout</div>
                          <div className="font-extrabold text-success">
                            {formatCurrency(stop.driverEarnings)}
                          </div>
                        </div>
                      </div>

                      {/* View Trip Details Button */}
                      <div className="pt-2 mt-2 border-t border-subtle">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTrip(stop);
                          }}
                          style={{ width: "100%" }}
                        >
                          View Trip Details
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-12 px-6 text-center text-muted text-md">
                {rawStops.length === 0
                  ? "No trips have been recorded for this driver yet."
                  : "No stops match the selected filter criteria."}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION: Route Performance Graph */}
      <div className="bg-surface border rounded-xl p-6 shadow-sm mb-6">
        <div
          className="flex items-center justify-between flex-wrap gap-4 mb-5 pb-3 border-b"
          style={{ paddingTop: "0.15rem" }}
        >
          <div>
            <h3 className="m-0 font-extrabold text-primary text-title-lg">
              Route Performance
            </h3>
            <div className="text-sm text-muted mt-snug">
              Earnings & Distance breakdown by month
            </div>
          </div>
        </div>

        {filteredStops.length > 0 ? (
          <div className="space-y-4">
            {filteredStops.reduce((acc: any[], stop) => {
              const monthKey = `${stop.year}-${stop.monthIndex}`;
              const existing = acc.find((m) => m.key === monthKey);
              if (existing) {
                existing.earnings += stop.driverEarnings;
                existing.distance += stop.distanceKm || 0;
                existing.trips += 1;
              } else {
                const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
                acc.push({
                  key: monthKey,
                  month: `${monthNames[stop.monthIndex]} ${stop.year}`,
                  earnings: stop.driverEarnings,
                  distance: stop.distanceKm || 0,
                  trips: 1,
                });
              }
              return acc;
            }, []).map((monthData) => {
              const maxEarnings = Math.max(...filteredStops.reduce((acc: any[], stop) => {
                const monthKey = `${stop.year}-${stop.monthIndex}`;
                const existing = acc.find((m) => m.key === monthKey);
                if (existing) {
                  existing.earnings += stop.driverEarnings;
                } else {
                  acc.push({ key: monthKey, earnings: stop.driverEarnings });
                }
                return acc;
              }, []).map((m) => m.earnings), 1);
              const earningsPercent = (monthData.earnings / maxEarnings) * 100;
              const maxDistance = Math.max(...filteredStops.reduce((acc: any[], stop) => {
                const monthKey = `${stop.year}-${stop.monthIndex}`;
                const existing = acc.find((m) => m.key === monthKey);
                if (existing) {
                  existing.distance += stop.distanceKm || 0;
                } else {
                  acc.push({ key: monthKey, distance: stop.distanceKm || 0 });
                }
                return acc;
              }, []).map((m) => m.distance), 1);
              const distancePercent = (monthData.distance / maxDistance) * 100;

              return (
                <div
                  key={monthData.key}
                  className="bg-card-elevated border rounded-lg p-5 hover:border-brand transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <span className="font-bold text-primary text-lg">{monthData.month}</span>
                      <span className="ml-3 text-xs font-semibold text-muted bg-surface px-2 py-1 rounded-full">
                        {monthData.trips} trip{monthData.trips !== 1 ? "s" : ""}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {/* Earnings Bar */}
                    <div>
                      <div className="flex justify-between text-sm mb-2">
                        <span className="text-muted flex items-center gap-2">
                          <IndianRupee size={14} className="text-success" />
                          Earnings
                        </span>
                        <span className="font-bold text-success text-lg">{formatCurrency(monthData.earnings)}</span>
                      </div>
                      <div className="h-4 bg-surface rounded-full overflow-hidden relative">
                        <div
                          className="h-full bg-success transition-all duration-300 group-hover:bg-success-hover"
                          style={{ width: `${earningsPercent}%` }}
                        />
                      </div>
                    </div>

                    {/* Distance Bar */}
                    <div>
                      <div className="flex justify-between text-sm mb-2">
                        <span className="text-muted flex items-center gap-2">
                          <Route size={14} className="text-brand" />
                          Distance
                        </span>
                        <span className="font-bold text-brand text-lg">{monthData.distance.toFixed(1)} km</span>
                      </div>
                      <div className="h-4 bg-surface rounded-full overflow-hidden relative">
                        <div
                          className="h-full bg-brand transition-all duration-300 group-hover:bg-brand-hover"
                          style={{ width: `${distancePercent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-12 text-center text-muted">
            <Route size={48} className="mx-auto mb-4 opacity-30" />
            <div className="text-lg font-semibold">No route data available</div>
            <div className="text-sm mt-2">Select different filters to see trip performance data</div>
          </div>
        )}
      </div>

      {/* SECTION: Trip Frequency Graph */}
      <div className="bg-surface border rounded-xl p-6 shadow-sm">
        <div
          className="flex items-center justify-between flex-wrap gap-4 mb-5 pb-3 border-b"
          style={{ paddingTop: "0.15rem" }}
        >
          <div>
            <h3 className="m-0 font-extrabold text-primary text-title-lg">
              Trip Frequency
            </h3>
            <div className="text-sm text-muted mt-snug">
              Number of trips per day of week
            </div>
          </div>
        </div>

        {filteredStops.length > 0 ? (
          <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(7, 1fr)" }}>
            {WEEKDAYS.slice(1).map((day) => {
              const dayTrips = filteredStops.filter((s) => s.day === day);
              const count = dayTrips.length;
              const maxCount = Math.max(...WEEKDAYS.slice(1).map((d) => filteredStops.filter((s) => s.day === d).length), 1);
              const barHeight = maxCount > 0 ? (count / maxCount) * 100 : 0;
              return (
                <div
                  key={day}
                  className="flex flex-col items-center gap-3 p-4 bg-card-elevated border rounded-lg hover:border-brand transition-all group"
                >
                  <span className="text-xs font-bold text-muted uppercase tracking-wide">{day.slice(0, 3)}</span>
                  <div className="w-full bg-surface rounded-lg overflow-hidden relative" style={{ height: "150px" }}>
                    <div
                      className="bg-gradient-to-t from-brand to-brand-light transition-all duration-300 group-hover:from-brand-hover group-hover:to-brand-light-hover"
                      style={{
                        height: `${barHeight}%`,
                        minHeight: count > 0 ? "6px" : "0",
                      }}
                    />
                    {count > 0 && (
                      <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-surface px-2 py-1 rounded-full text-xs font-bold text-primary opacity-0 group-hover:opacity-100 transition-opacity">
                        {count}
                      </div>
                    )}
                  </div>
                  <div className="text-center">
                    <span className="text-2xl font-extrabold text-primary">{count}</span>
                    <span className="text-xs text-muted block mt-1">trip{count !== 1 ? "s" : ""}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-12 text-center text-muted">
            <Calendar size={48} className="mx-auto mb-4 opacity-30" />
            <div className="text-lg font-semibold">No trip frequency data available</div>
            <div className="text-sm mt-2">Select different filters to see trip frequency patterns</div>
          </div>
        )}
      </div>

      {/* Trip Detail Drawer */}
      <Drawer
        isOpen={!!selectedTrip}
        onClose={() => setSelectedTrip(null)}
        title="Complete Trip Details"
        subtitle={selectedTrip ? `${selectedTrip.corporateName} • ${selectedTrip.date}` : ""}
        width="min(92vw, 500px)"
      >
        {selectedTrip && (
          <div className="flex flex-col gap-4">
            {/* Trip Summary Card */}
            <div className="bg-gradient-to-r from-brand-subtle to-surface border rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <div className="text-xs text-muted uppercase font-bold tracking-wide mb-1">
                    Trip #{selectedTrip.stopNumber}
                  </div>
                  <div className="text-xl font-extrabold text-primary">
                    {selectedTrip.type}
                  </div>
                </div>
                <StatusBadge status={selectedTrip.orderStatus} size="md" />
              </div>
              <div className="flex items-center gap-4 text-sm text-secondary">
                <span className="flex items-center gap-1">
                  <Package size={14} />
                  {selectedTrip.corporateName}
                </span>
                <span>•</span>
                <span>{selectedTrip.date}</span>
              </div>
            </div>

            {/* Locations Card */}
            <div className="bg-card border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Route size={18} className="text-brand" />
                <h3 className="font-bold text-primary text-lg m-0">Route Locations</h3>
              </div>
              <div className="space-y-4">
                <div className="flex gap-3">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-success-subtle text-success flex items-center justify-center font-bold text-sm">
                    P
                  </div>
                  <div className="flex-1">
                    <div className="text-xs text-muted mb-1">Pickup Location</div>
                    <div className="font-semibold text-primary">{selectedTrip.pickupLocation}</div>
                  </div>
                </div>
                <div className="h-px bg-subtle ml-4" />
                <div className="flex gap-3">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-danger-subtle text-danger flex items-center justify-center font-bold text-sm">
                    D
                  </div>
                  <div className="flex-1">
                    <div className="text-xs text-muted mb-1">Delivery Location</div>
                    <div className="font-semibold text-primary">{selectedTrip.deliveryLocation}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Trip Metrics Grid */}
            <div className="bg-card border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Clock size={18} className="text-brand" />
                <h3 className="font-bold text-primary text-lg m-0">Trip Metrics</h3>
              </div>
              <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
                <div className="bg-surface-elevated rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Distance Traveled</div>
                  <div className="text-2xl font-extrabold text-primary">
                    {selectedTrip.distanceKm != null ? `${selectedTrip.distanceKm} km` : "—"}
                  </div>
                </div>
                <div className="bg-surface-elevated rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Actual Time Taken</div>
                  <div className="text-2xl font-extrabold text-primary">
                    {selectedTrip.actualTravelTimeMins != null ? `${selectedTrip.actualTravelTimeMins}m` : "—"}
                  </div>
                </div>
                <div className="bg-surface-elevated rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Scheduled Time</div>
                  <div className="text-lg font-bold text-brand">{selectedTrip.scheduledTime || "—"}</div>
                </div>
                <div className="bg-surface-elevated rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Arrival Time</div>
                  <div className="text-lg font-bold text-success">{selectedTrip.arrivalTime || "—"}</div>
                </div>
                <div className="bg-surface-elevated rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Departure Time</div>
                  <div className="text-lg font-bold text-success">{selectedTrip.departureTime || "—"}</div>
                </div>
                <div className="bg-surface-elevated rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Passengers</div>
                  <div className="text-lg font-bold text-primary">{selectedTrip.passengerCount || "—"}</div>
                </div>
              </div>
            </div>

            {/* Financials Card */}
            <div className="bg-card border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <IndianRupee size={18} className="text-brand" />
                <h3 className="font-bold text-primary text-lg m-0">Trip Financials</h3>
              </div>
              <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
                <div className="bg-surface-elevated rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Order Amount</div>
                  <div className="text-2xl font-extrabold text-primary">
                    {formatCurrency(selectedTrip.orderAmount)}
                  </div>
                </div>
                <div className="bg-success-subtle border border-success-subtle rounded-lg p-4">
                  <div className="text-xs text-muted mb-1">Driver Earnings</div>
                  <div className="text-2xl font-extrabold text-success">
                    {formatCurrency(selectedTrip.driverEarnings)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
