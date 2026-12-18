"use client";

import React, { useEffect, useState, useMemo } from "react";
import { TrendingUp, Calendar, Route } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import { DriverAnalyticsBucket } from "../../lib/api/types";

type Granularity = "day" | "month" | "year";

interface DriverPerformanceChartsProps {
  driverId: string;
  dateRange?: { startDate?: string; endDate?: string };
}

function formatCurrency(amt: number): string {
  return "₹" + Math.round(amt).toLocaleString("en-IN");
}

function formatDurationMins(mins: number): string {
  if (!mins || mins <= 0) return "0m";
  const hrs = Math.floor(mins / 60);
  const rem = Math.round(mins % 60);
  if (hrs > 0) return `${hrs}h ${rem}m`;
  return `${rem}m`;
}

const GranularityTabs: React.FC<{
  value: Granularity;
  onChange: (g: Granularity) => void;
}> = ({ value, onChange }) => (
  <div
    className="admin-static-7f1170f5bd"
  >
    {(["day", "month", "year"] as const).map((g) => {
      const isActive = value === g;
      return (
        <button
          key={g}
          type="button"
          onClick={() => onChange(g)}
          className="admin-static-aefd4f1660" style={{background: isActive ? "var(--bg-surface, #ffffff)" : "transparent", color: isActive ? "#1d4ed8" : "var(--text-muted, #64748b)", boxShadow: isActive ? "0 1px 2px rgba(15, 23, 42, 0.08)" : "none"}}
        >
          {g}
        </button>
      );
    })}
  </div>
);

export const DriverPerformanceCharts: React.FC<
  DriverPerformanceChartsProps
> = ({ driverId, dateRange }) => {
  const [perfGranularity, setPerfGranularity] = useState<Granularity>("month");
  const [freqGranularity, setFreqGranularity] = useState<Granularity>("month");

  const [perfBuckets, setPerfBuckets] = useState<DriverAnalyticsBucket[]>([]);
  const [perfLoading, setPerfLoading] = useState(false);
  const [hoveredPerfIdx, setHoveredPerfIdx] = useState<number | null>(null);

  const [freqBuckets, setFreqBuckets] = useState<DriverAnalyticsBucket[]>([]);
  const [freqLoading, setFreqLoading] = useState(false);
  const [hoveredFreqIdx, setHoveredFreqIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setPerfLoading(true);
    setHoveredPerfIdx(null);
    adminApi
      .getDriverAnalytics(driverId, {
        granularity: perfGranularity,
        startDate: dateRange?.startDate,
        endDate: dateRange?.endDate,
      })
      .then((res) => {
        if (active) setPerfBuckets((res.buckets || []).slice(-14));
      })
      .catch(() => {
        if (active) setPerfBuckets([]);
      })
      .finally(() => {
        if (active) setPerfLoading(false);
      });
    return () => {
      active = false;
    };
  }, [driverId, perfGranularity, dateRange?.startDate, dateRange?.endDate]);

  useEffect(() => {
    let active = true;
    setFreqLoading(true);
    setHoveredFreqIdx(null);
    adminApi
      .getDriverAnalytics(driverId, {
        granularity: freqGranularity,
        startDate: dateRange?.startDate,
        endDate: dateRange?.endDate,
      })
      .then((res) => {
        if (active) setFreqBuckets((res.buckets || []).slice(-14));
      })
      .catch(() => {
        if (active) setFreqBuckets([]);
      })
      .finally(() => {
        if (active) setFreqLoading(false);
      });
    return () => {
      active = false;
    };
  }, [driverId, freqGranularity, dateRange?.startDate, dateRange?.endDate]);

  // SVG dimensions
  const svgW = 520;
  const svgH = 190;
  const padL = 44;
  const padR = 18;
  const padT = 16;
  const padB = 30;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const perfMaxEarnings = useMemo(
    () => Math.max(...perfBuckets.map((b) => b.earnings), 100),
    [perfBuckets],
  );
  const perfMaxDistance = useMemo(
    () => Math.max(...perfBuckets.map((b) => b.distanceKm), 10),
    [perfBuckets],
  );
  const freqMaxTrips = useMemo(
    () =>
      Math.max(
        ...freqBuckets.map((b) => Math.max(b.completedCount, b.tripsCount)),
        1,
      ),
    [freqBuckets],
  );

  const hoveredPerf =
    hoveredPerfIdx !== null ? perfBuckets[hoveredPerfIdx] || null : null;
  const hoveredFreq =
    hoveredFreqIdx !== null ? freqBuckets[hoveredFreqIdx] || null : null;

  return (
    <div className="driver-two-col-grid">
      {/* LEFT CARD: Route Performance (Earnings & Distance) */}
      <div
        className={"admin-static-9653cc991b bg-surface border rounded-xl shadow-sm"}

      >
        <div
          className="admin-static-1807612d6f"
        >
          <div>
            <div className="admin-static-55824741c0">
              <TrendingUp size={15} color="#2563eb" />
              <h3 className={"admin-static-b5af62a674 m-0 font-bold text-primary"} >
                Route Performance
              </h3>
            </div>
            <div className={"admin-static-0e8a14f62a text-muted"} >
              Earnings (bars) & Distance (line) breakdown
            </div>
          </div>
          <GranularityTabs
            value={perfGranularity}
            onChange={setPerfGranularity}
          />
        </div>

        <div
          className={"admin-static-fc812080ee relative flex-1 flex flex-col justify-center"}

        >
          {perfLoading ? (
            <div className="py-12 text-center text-sm text-muted">
              Loading route performance...
            </div>
          ) : perfBuckets.length === 0 ? (
            <div className="py-12 text-center text-muted flex flex-col items-center gap-2">
              <Route size={32} className="opacity-35" />
              <div className="text-sm font-semibold text-primary">
                No route performance data available
              </div>
              <div className="text-xs">
                Try switching between Day, Month, or Year filters.
              </div>
            </div>
          ) : (
            <>
              {/* Legend */}
              <div className="flex items-center gap-4 text-xs text-muted mb-2 px-1">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={"admin-static-12173ce54c inline-block w-2.5 h-2.5 rounded-xs"}

                  />
                  Earnings (₹)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={"admin-static-f2c2f9697e inline-block w-2.5 h-2.5 rounded-full"}

                  />
                  Distance (km)
                </span>
              </div>

              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-auto overflow-visible"
                role="img"
                aria-label="Route Performance Chart"
              >
                {/* Horizontal gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padT + plotH * (1 - t);
                  const val = Math.round(perfMaxEarnings * t);
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={y}
                        y2={y}
                        stroke="var(--border-light, #e2e8f0)"
                        strokeDasharray={t === 0 ? undefined : "3 3"}
                      />
                      <text
                        x={padL - 6}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fill="var(--text-muted, #64748b)"
                      >
                        {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                      </text>
                    </g>
                  );
                })}

                {/* Bars (Earnings) */}
                {perfBuckets.map((b, i) => {
                  const slotW = plotW / perfBuckets.length;
                  const barW = Math.min(28, Math.max(10, slotW * 0.48));
                  const cx = padL + slotW * i + slotW / 2;
                  const barH = (b.earnings / perfMaxEarnings) * plotH;
                  const y = padT + plotH - barH;
                  const isHovered = hoveredPerfIdx === i;

                  return (
                    <g
                      key={b.dateKey}
                      onMouseEnter={() => setHoveredPerfIdx(i)}
                      onMouseLeave={() => setHoveredPerfIdx(null)}
                      className="admin-static-9463ff4798"
                    >
                      <rect
                        x={cx - slotW / 2}
                        y={padT}
                        width={slotW}
                        height={plotH}
                        fill="transparent"
                      />
                      <rect
                        x={cx - barW / 2}
                        y={y}
                        width={barW}
                        height={Math.max(barH, b.earnings > 0 ? 3 : 0)}
                        rx={4}
                        fill={isHovered ? "#1D4ED8" : "#3B82F6"}
                        opacity={isHovered ? 1 : 0.82}
                      />
                      <text
                        x={cx}
                        y={svgH - 12}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight={isHovered ? "700" : "500"}
                        fill={
                          isHovered
                            ? "var(--text-primary, #0f172a)"
                            : "var(--text-muted, #64748b)"
                        }
                      >
                        {b.label.length > 7
                          ? b.label.slice(0, 6)
                          : b.label}
                      </text>
                    </g>
                  );
                })}

                {/* Line overlay (Distance km) */}
                {perfBuckets.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents="none"
                    points={perfBuckets
                      .map((b, i) => {
                        const slotW = plotW / perfBuckets.length;
                        const cx = padL + slotW * i + slotW / 2;
                        const cy =
                          padT +
                          plotH -
                          (b.distanceKm / perfMaxDistance) * plotH;
                        return `${cx},${cy}`;
                      })
                      .join(" ")}
                  />
                )}

                {/* Line nodes */}
                {perfBuckets.map((b, i) => {
                  const slotW = plotW / perfBuckets.length;
                  const cx = padL + slotW * i + slotW / 2;
                  const cy =
                    padT + plotH - (b.distanceKm / perfMaxDistance) * plotH;
                  const isHovered = hoveredPerfIdx === i;
                  return (
                    <circle
                      key={`pt-${b.dateKey}`}
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 5 : 3.5}
                      fill="#10B981"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                      pointerEvents="none"
                    />
                  );
                })}
              </svg>

              {/* Interactive Tooltip */}
              {hoveredPerf && (
                <div className="mt-2 p-2.5 rounded-lg border bg-surface-elevated text-xs flex items-center justify-between flex-wrap gap-2">
                  <span className="font-bold text-primary">
                    {hoveredPerf.label}
                  </span>
                  <div className="flex items-center gap-4 text-secondary font-semibold">
                    <span>Earnings: {formatCurrency(hoveredPerf.earnings)}</span>
                    <span>Distance: {hoveredPerf.distanceKm} km</span>
                    <span>
                      Time: {formatDurationMins(hoveredPerf.durationMinutes)}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* RIGHT CARD: Trip Frequency */}
      <div
        className={"admin-static-9653cc991b bg-surface border rounded-xl shadow-sm"}

      >
        <div
          className="admin-static-1807612d6f"
        >
          <div>
            <div className="admin-static-55824741c0">
              <Calendar size={15} color="#2563eb" />
              <h3 className={"admin-static-b5af62a674 m-0 font-bold text-primary"} >
                Trip Frequency
              </h3>
            </div>
            <div className={"admin-static-0e8a14f62a text-muted"} >
              Completed trips across selected period
            </div>
          </div>
          <GranularityTabs
            value={freqGranularity}
            onChange={setFreqGranularity}
          />
        </div>

        <div
          className={"admin-static-fc812080ee relative flex-1 flex flex-col justify-center"}

        >
          {freqLoading ? (
            <div className="py-12 text-center text-sm text-muted">
              Loading trip frequency...
            </div>
          ) : freqBuckets.length === 0 ? (
            <div className="py-12 text-center text-muted flex flex-col items-center gap-2">
              <Calendar size={32} className="opacity-35" />
              <div className="text-sm font-semibold text-primary">
                No trip frequency data available
              </div>
              <div className="text-xs">
                Try switching between Day, Month, or Year filters.
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-4 text-xs text-muted mb-2 px-1">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={"admin-static-12173ce54c inline-block w-2.5 h-2.5 rounded-xs"}

                  />
                  Completed Trips
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={"admin-static-c10ae537b0 inline-block w-2.5 h-2.5 rounded-xs"}

                  />
                  Total Assigned
                </span>
              </div>

              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-auto overflow-visible"
                role="img"
                aria-label="Trip Frequency Chart"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padT + plotH * (1 - t);
                  const val = Math.round(freqMaxTrips * t);
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={y}
                        y2={y}
                        stroke="var(--border-light, #e2e8f0)"
                        strokeDasharray={t === 0 ? undefined : "3 3"}
                      />
                      <text
                        x={padL - 6}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fill="var(--text-muted, #64748b)"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {freqBuckets.map((b, i) => {
                  const slotW = plotW / freqBuckets.length;
                  const barW = Math.min(28, Math.max(10, slotW * 0.48));
                  const cx = padL + slotW * i + slotW / 2;

                  const totalH = (b.tripsCount / freqMaxTrips) * plotH;
                  const compH = (b.completedCount / freqMaxTrips) * plotH;
                  const isHovered = hoveredFreqIdx === i;

                  return (
                    <g
                      key={b.dateKey}
                      onMouseEnter={() => setHoveredFreqIdx(i)}
                      onMouseLeave={() => setHoveredFreqIdx(null)}
                      className="admin-static-9463ff4798"
                    >
                      <rect
                        x={cx - slotW / 2}
                        y={padT}
                        width={slotW}
                        height={plotH}
                        fill="transparent"
                      />
                      {b.tripsCount > b.completedCount && (
                        <rect
                          x={cx - barW / 2}
                          y={padT + plotH - totalH}
                          width={barW}
                          height={Math.max(totalH, 3)}
                          rx={4}
                          fill="#CBD5E1"
                          opacity={0.7}
                        />
                      )}
                      <rect
                        x={cx - barW / 2}
                        y={padT + plotH - compH}
                        width={barW}
                        height={Math.max(compH, b.completedCount > 0 ? 3 : 0)}
                        rx={4}
                        fill={isHovered ? "#1D4ED8" : "#2563EB"}
                      />
                      <text
                        x={cx}
                        y={svgH - 12}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight={isHovered ? "700" : "500"}
                        fill={
                          isHovered
                            ? "var(--text-primary, #0f172a)"
                            : "var(--text-muted, #64748b)"
                        }
                      >
                        {b.label.length > 7
                          ? b.label.slice(0, 6)
                          : b.label}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {hoveredFreq && (
                <div className="mt-2 p-2.5 rounded-lg border bg-surface-elevated text-xs flex items-center justify-between flex-wrap gap-2">
                  <span className="font-bold text-primary">
                    {hoveredFreq.label}
                  </span>
                  <div className="flex items-center gap-4 text-secondary font-semibold">
                    <span>
                      Trips: {hoveredFreq.completedCount} completed (
                      {hoveredFreq.tripsCount} total)
                    </span>
                    <span>Earnings: {formatCurrency(hoveredFreq.earnings)}</span>
                    <span>
                      Time: {formatDurationMins(hoveredFreq.durationMinutes)}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
