"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Route,
  Clock,
  IndianRupee,
  Calendar,
  MapPin,
  Users,
  ChevronRight,
} from "lucide-react";
import {
  DriverDetail,
  DriverUnifiedTripItem,
} from "../../lib/api/types";
import { adminApi } from "../../lib/api/client";
import { Drawer, StatusBadge, Button } from "../common";
import {
  DriverGoogleRouteMap,
  RouteStopPin,
} from "./DriverGoogleRouteMap";
import { DriverPerformanceCharts } from "./DriverPerformanceCharts";

interface DriverRouteTrackingProps {
  driver: DriverDetail;
  dateRange?: { startDate?: string; endDate?: string };
}

const formatCurrency = (amt: number) =>
  "₹" + Math.round(amt).toLocaleString("en-IN");

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTimeOnly(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const DriverRouteTracking: React.FC<DriverRouteTrackingProps> = ({
  driver,
  dateRange,
}) => {
  const [trips, setTrips] = useState<DriverUnifiedTripItem[]>([]);
  const [tripsLoading, setTripsLoading] = useState(false);

  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [detailDrawerTrip, setDetailDrawerTrip] =
    useState<DriverUnifiedTripItem | null>(null);

  const [decodedPath, setDecodedPath] = useState<Array<[number, number]>>([]);
  const [intermediateStops, setIntermediateStops] = useState<RouteStopPin[]>(
    [],
  );
  const [loadingRoute, setLoadingRoute] = useState(false);

  // Load unified trips from backend
  useEffect(() => {
    let active = true;
    setTripsLoading(true);
    adminApi
      .getDriverUnifiedTrips(driver.id, {
        startDate: dateRange?.startDate,
        endDate: dateRange?.endDate,
        limit: 50,
      })
      .then((res) => {
        if (!active) return;
        const list = res.items || [];
        setTrips(list);
        setActiveTripId((prev) =>
          prev && list.some((t) => t.id === prev)
            ? prev
            : list[0]?.id || null,
        );
      })
      .catch(() => {
        if (active) setTrips([]);
      })
      .finally(() => {
        if (active) setTripsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [driver.id, dateRange?.startDate, dateRange?.endDate]);

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) || null,
    [trips, activeTripId],
  );

  // Fetch route geometry when activeTrip changes
  useEffect(() => {
    let active = true;
    if (!activeTrip) {
      setDecodedPath([]);
      setIntermediateStops([]);
      return;
    }

    setLoadingRoute(true);
    if (activeTrip.sourceType === "CORPORATE") {
      // Extract intermediate stops from driver.corporateRoutes if available
      const rawRoute = (driver.corporateRoutes || []).find(
        (r: any) => r.id === activeTrip.id,
      );
      const stops: RouteStopPin[] = Array.isArray(rawRoute?.stops)
        ? rawRoute.stops
            .filter(
              (s: any) =>
                s.latitude !== null &&
                s.latitude !== undefined &&
                s.longitude !== null &&
                s.longitude !== undefined,
            )
            .map((s: any) => ({
              sequence: Number(s.stopSequence || 1),
              label: s.employeeName || "Stop",
              address: s.addressText,
              lat: Number(s.latitude),
              lng: Number(s.longitude),
            }))
        : [];
      setIntermediateStops(stops);

      adminApi
        .getCorporateRouteDirections(activeTrip.id)
        .then((dir) => {
          if (!active) return;
          setDecodedPath(Array.isArray(dir?.decodedPath) ? dir.decodedPath : []);
        })
        .catch(() => {
          if (active) setDecodedPath([]);
        })
        .finally(() => {
          if (active) setLoadingRoute(false);
        });
    } else {
      setIntermediateStops([]);
      adminApi
        .getTripRouteGeometry(activeTrip.id)
        .then((geom) => {
          if (!active) return;
          if (Array.isArray(geom?.decodedPath) && geom.decodedPath.length >= 2) {
            setDecodedPath(geom.decodedPath);
          } else if (
            Array.isArray(geom?.recordedPath) &&
            geom.recordedPath.length >= 2
          ) {
            setDecodedPath(
              geom.recordedPath.map((p) => [p.lat, p.lng] as [number, number]),
            );
          } else {
            setDecodedPath([]);
          }
        })
        .catch(() => {
          if (active) setDecodedPath([]);
        })
        .finally(() => {
          if (active) setLoadingRoute(false);
        });
    }

    return () => {
      active = false;
    };
  }, [activeTrip, driver.corporateRoutes]);

  const driverLiveCoords = useMemo(() => {
    const lat = Number((driver as any).currentLat);
    const lng = Number((driver as any).currentLng);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      !(lat === 0 && lng === 0)
    ) {
      return { lat, lng };
    }
    return null;
  }, [driver]);

  const handleSelectTrip = useCallback((trip: DriverUnifiedTripItem) => {
    setActiveTripId(trip.id);
  }, []);

  return (
    <div style={{ width: "100%", paddingBottom: "0.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* TOP ROW: Interactive Route Map (Left) + Clickable Route Details (Right) */}
      <div className="driver-two-col-grid">
        {/* LEFT: Interactive Google Map */}
        <div
          className="bg-surface border rounded-xl shadow-sm"
          style={{
            padding: "1rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.75rem",
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "0.5rem",
              paddingBottom: "0.65rem",
              borderBottom: "1px solid var(--border)",
            }}
          >
            <div>
              <h3 className="m-0 font-bold text-primary" style={{ fontSize: "0.95rem", lineHeight: 1.3 }}>
                Route Map
              </h3>
              <div className="text-muted" style={{ fontSize: "0.75rem", marginTop: "0.15rem" }}>
                Interactive geographical route, pickup/drop-off markers & path
              </div>
            </div>
            {activeTrip && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDetailDrawerTrip(activeTrip)}
              >
                Inspect Trip
              </Button>
            )}
          </div>

          <DriverGoogleRouteMap
            selectedTrip={activeTrip}
            decodedPath={decodedPath}
            intermediateStops={intermediateStops}
            driverLiveCoords={driverLiveCoords}
            loadingRoute={loadingRoute}
            height={320}
          />
        </div>

        {/* RIGHT: Route Details Trip List */}
        <div
          className="bg-surface border rounded-xl shadow-sm"
          style={{
            padding: "1rem",
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              paddingBottom: "0.65rem",
              borderBottom: "1px solid var(--border)",
              marginBottom: "0.65rem",
            }}
          >
            <div>
              <h3 className="m-0 font-bold text-primary" style={{ fontSize: "0.95rem", lineHeight: 1.3 }}>
                Route Details
              </h3>
              <div className="text-muted" style={{ fontSize: "0.75rem", marginTop: "0.15rem" }}>
                Click any trip to view its route on the map & full details
              </div>
            </div>
            <span
              style={{
                padding: "0.22rem 0.65rem",
                borderRadius: "9999px",
                background: "var(--support-blue-soft, #eff6ff)",
                border: "1px solid var(--support-accent-border, #dbeafe)",
                color: "#1d4ed8",
                fontSize: "0.72rem",
                fontWeight: 700,
                whiteSpace: "nowrap",
              }}
            >
              {trips.length} {trips.length === 1 ? "Trip" : "Trips"}
            </span>
          </div>

          <div
            className="overflow-auto flex-1"
            style={{ maxHeight: "320px", minHeight: "260px" }}
          >
            {tripsLoading ? (
              <div className="py-12 text-center text-sm text-muted">
                Loading driver trips...
              </div>
            ) : trips.length === 0 ? (
              <div className="py-12 text-center text-muted flex flex-col items-center gap-2">
                <MapPin size={28} className="opacity-40" />
                <div className="text-sm font-semibold text-primary">
                  No trips recorded
                </div>
                <div className="text-xs">
                  No trips found for this driver in the selected period.
                </div>
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-surface-elevated border-b z-10">
                  <tr className="text-[11px] uppercase tracking-wider text-muted font-bold">
                    <th className="py-2.5 px-2.5">Trip Number</th>
                    <th className="py-2.5 px-2">Date</th>
                    <th className="py-2.5 px-2">Time</th>
                    <th className="py-2.5 px-2 text-right">Earnings</th>
                    <th className="py-2.5 px-2 text-right">Distance</th>
                    <th className="py-2.5 px-2 text-right">Info</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {trips.map((trip, idx) => {
                    const isSelected = trip.id === activeTripId;
                    const tripDateObj = new Date(trip.tripDate);
                    const dateStr = Number.isNaN(tripDateObj.getTime())
                      ? "—"
                      : tripDateObj.toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                        });
                    const timeStr = formatTimeOnly(
                      trip.startedAt || trip.tripDate,
                    );

                    return (
                      <tr
                        key={trip.id}
                        onClick={() => handleSelectTrip(trip)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-brand-subtle"
                            : "hover:bg-surface-elevated"
                        }`}
                      >
                        <td className="py-2.5 px-2.5">
                          <div className="font-bold text-primary">
                            Trip {idx + 1}
                          </div>
                          <div className="text-[11px] text-brand font-semibold">
                            {trip.tripCode}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-secondary whitespace-nowrap">
                          {dateStr}
                        </td>
                        <td className="py-2.5 px-2 text-secondary whitespace-nowrap tabular-nums">
                          {timeStr}
                        </td>
                        <td className="py-2.5 px-2 text-right font-bold text-primary whitespace-nowrap tabular-nums">
                          {formatCurrency(trip.earnings)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-secondary whitespace-nowrap tabular-nums">
                          {trip.distanceKm} km
                        </td>
                        <td className="py-2.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveTripId(trip.id);
                              setDetailDrawerTrip(trip);
                            }}
                            title="View full trip & customer details"
                            className="p-1 rounded hover:bg-surface border border-transparent hover:border-subtle text-brand bg-transparent cursor-pointer inline-flex items-center"
                          >
                            <ChevronRight size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* SECTION: Side-by-Side Route Performance & Trip Frequency Graphs */}
      <DriverPerformanceCharts driverId={driver.id} dateRange={dateRange} />

      {/* Complete Trip & Customer Details Drawer */}
      <Drawer
        isOpen={Boolean(detailDrawerTrip)}
        onClose={() => setDetailDrawerTrip(null)}
        title={
          detailDrawerTrip
            ? `${detailDrawerTrip.tripCode} — Trip Details`
            : "Trip Details"
        }
        subtitle={
          detailDrawerTrip
            ? `${detailDrawerTrip.customer.name} • ${formatDateTime(detailDrawerTrip.tripDate)}`
            : ""
        }
        width="min(92vw, 520px)"
      >
        {detailDrawerTrip && (
          <div className="flex flex-col gap-4">
            {/* Header Summary */}
            <div className="p-4 rounded-xl border bg-surface-elevated flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-muted font-semibold uppercase">
                  {detailDrawerTrip.sourceType === "CORPORATE"
                    ? "Corporate Route"
                    : "On-Demand Trip"}
                </div>
                <div className="text-base font-extrabold text-primary mt-0.5">
                  {detailDrawerTrip.id}
                </div>
              </div>
              <StatusBadge status={detailDrawerTrip.status} size="md" />
            </div>

            {/* Locations */}
            <div className="p-4 rounded-xl border bg-surface flex flex-col gap-3">
              <div className="flex items-center gap-2 font-bold text-sm text-primary">
                <Route size={16} color="var(--text-brand)" />
                <span>Pickup & Drop-off Locations</span>
              </div>
              <div className="text-xs">
                <div className="text-muted">Pickup Location</div>
                <div className="font-semibold text-primary mt-0.5">
                  {detailDrawerTrip.pickupAddress}
                </div>
              </div>
              <div className="text-xs border-t pt-2">
                <div className="text-muted">Drop-off Location</div>
                <div className="font-semibold text-primary mt-0.5">
                  {detailDrawerTrip.dropAddress}
                </div>
              </div>
            </div>

            {/* Timings, Distance, Earnings */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted flex items-center gap-1">
                  <Calendar size={12} /> Trip Date
                </div>
                <div className="text-sm font-bold text-primary mt-1">
                  {formatDateTime(detailDrawerTrip.tripDate)}
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted flex items-center gap-1">
                  <Clock size={12} /> Start → Completion
                </div>
                <div className="text-sm font-bold text-primary mt-1">
                  {formatTimeOnly(detailDrawerTrip.startedAt)} →{" "}
                  {formatTimeOnly(detailDrawerTrip.completedAt)}
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Total Distance</div>
                <div className="text-base font-extrabold text-primary mt-1">
                  {detailDrawerTrip.distanceKm} km
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-surface">
                <div className="text-xs text-muted">Total Duration</div>
                <div className="text-base font-extrabold text-primary mt-1">
                  {detailDrawerTrip.durationMinutes} min
                </div>
              </div>
              <div className="p-3 rounded-lg border bg-success-subtle col-span-2 flex items-center justify-between">
                <span className="text-xs font-bold text-secondary flex items-center gap-1">
                  <IndianRupee size={13} /> Driver Earnings / Payout
                </span>
                <span className="text-lg font-extrabold text-success">
                  {formatCurrency(detailDrawerTrip.earnings)}
                </span>
              </div>
            </div>

            {/* Customer & Passenger Details */}
            <div className="p-4 rounded-xl border bg-surface flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-sm text-primary">
                  <Users size={16} color="var(--text-brand)" />
                  <span>Customer & Passenger Details</span>
                </div>
                <span className="text-xs px-2 py-0.5 rounded bg-surface-elevated border text-muted">
                  {detailDrawerTrip.customer.type}
                </span>
              </div>
              <div className="text-xs grid grid-cols-2 gap-2">
                <div>
                  <div className="text-muted">Client / Organization</div>
                  <div className="font-bold text-primary">
                    {detailDrawerTrip.customer.name}
                  </div>
                </div>
                {detailDrawerTrip.customer.officeName && (
                  <div>
                    <div className="text-muted">Office</div>
                    <div className="font-semibold text-primary">
                      {detailDrawerTrip.customer.officeName}
                    </div>
                  </div>
                )}
                {detailDrawerTrip.customer.phone && (
                  <div>
                    <div className="text-muted">Contact Phone</div>
                    <div className="font-semibold text-primary">
                      {detailDrawerTrip.customer.phone}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-muted">Passengers</div>
                  <div className="font-semibold text-primary">
                    {detailDrawerTrip.customer.passengerCount}
                  </div>
                </div>
              </div>

              {detailDrawerTrip.customer.passengers.length > 0 && (
                <div className="border-t pt-2.5 flex flex-col gap-2">
                  <div className="text-xs font-bold text-muted uppercase">
                    Passenger / Stop Roster
                  </div>
                  {detailDrawerTrip.customer.passengers.map((p, idx) => (
                    <div
                      key={`${p.name}-${idx}`}
                      className="p-2 rounded border bg-surface-elevated text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-primary">
                          {p.stopSequence ? `#${p.stopSequence} ` : ""}
                          {p.name}
                          {p.phone ? ` (${p.phone})` : ""}
                        </div>
                        {p.stopAddress && (
                          <div className="text-muted truncate">
                            {p.stopAddress}
                          </div>
                        )}
                      </div>
                      {p.status && <StatusBadge status={p.status} size="sm" />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
