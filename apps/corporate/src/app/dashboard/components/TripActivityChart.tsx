'use client';

import React, { useId, useState } from 'react';
import type { DailyTripPoint } from '../dashboardMetrics';
import styles from '../CorporateOverview.module.css';

interface TripActivityChartProps {
  data: DailyTripPoint[];
}

function computeNiceAxis(rawMax: number): { maxVal: number; ticks: number[] } {
  const safeMax = Math.max(4, rawMax);
  const niceSteps = [1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 500, 1000];
  const minStepNeeded = Math.ceil((safeMax * 1.15) / 4);
  const step =
    niceSteps.find((s) => s >= minStepNeeded) ??
    Math.ceil(minStepNeeded / 100) * 100;
  const maxVal = step * 4;
  return {
    maxVal,
    ticks: [0, step, step * 2, step * 3, maxVal],
  };
}

interface SplineSegment {
  cp1x: number;
  cp1y: number;
  cp2x: number;
  cp2y: number;
  x: number;
  y: number;
}

/** Monotone cubic spline segments (Fritsch-Carlson) so smooth curves never overshoot below 0. */
function buildSplineSegments(pts: Array<{ x: number; y: number }>): SplineSegment[] {
  const n = pts.length;
  if (n < 2) return [];

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dX = pts[i + 1].x - pts[i].x;
    const dY = pts[i + 1].y - pts[i].y;
    dx.push(dX);
    dy.push(dY);
    slopes.push(dX !== 0 ? dY / dX : 0);
  }

  const tangents: number[] = [slopes[0]];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents.push(0);
    } else {
      tangents.push((slopes[i - 1] + slopes[i]) / 2);
    }
  }
  tangents.push(slopes[n - 2]);

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slopes[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const mag = Math.hypot(a, b);
      if (mag > 3) {
        const scale = 3 / mag;
        tangents[i] = scale * a * slopes[i];
        tangents[i + 1] = scale * b * slopes[i];
      }
    }
  }

  const segments: SplineSegment[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    segments.push({
      cp1x: pts[i].x + h / 3,
      cp1y: pts[i].y + (tangents[i] * h) / 3,
      cp2x: pts[i + 1].x - h / 3,
      cp2y: pts[i + 1].y - (tangents[i + 1] * h) / 3,
      x: pts[i + 1].x,
      y: pts[i + 1].y,
    });
  }
  return segments;
}

function buildCurvePaths(
  pts: Array<{ x: number; y: number }>,
  splitIdx: number,
  baseline: number,
): { solidD: string; dashedD: string; areaD: string } {
  if (pts.length === 0) return { solidD: '', dashedD: '', areaD: '' };
  const segments = buildSplineSegments(pts);
  const fullD =
    `M ${pts[0].x} ${pts[0].y} ` +
    segments.map((s) => `C ${s.cp1x} ${s.cp1y}, ${s.cp2x} ${s.cp2y}, ${s.x} ${s.y}`).join(' ');

  const solidD =
    splitIdx >= 0
      ? `M ${pts[0].x} ${pts[0].y} ` +
        segments
          .slice(0, splitIdx)
          .map((s) => `C ${s.cp1x} ${s.cp1y}, ${s.cp2x} ${s.cp2y}, ${s.x} ${s.y}`)
          .join(' ')
      : fullD;

  const dashedD =
    splitIdx >= 0
      ? `M ${pts[splitIdx].x} ${pts[splitIdx].y} ` +
        segments
          .slice(splitIdx)
          .map((s) => `C ${s.cp1x} ${s.cp1y}, ${s.cp2x} ${s.cp2y}, ${s.x} ${s.y}`)
          .join(' ')
      : '';

  const areaD =
    pts.length > 1
      ? `${fullD} L ${pts[pts.length - 1].x} ${baseline} L ${pts[0].x} ${baseline} Z`
      : '';

  return { solidD, dashedD, areaD };
}

const SCHEDULED_STROKE = '#4E22A3';
const COMPLETED_STROKE = '#64748B';

export function TripActivityChart({ data }: TripActivityChartProps) {
  const gradientId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data.length) {
    return <p className={styles.emptyNote}>No trips were recorded for the selected date range.</p>;
  }

  const chartWidth = 640;
  const chartHeight = 225;
  const paddingLeft = 42;
  const paddingRight = 24;
  const paddingTop = 34;
  const paddingBottom = 34;
  const plotWidth = chartWidth - paddingLeft - paddingRight;
  const plotHeight = chartHeight - paddingTop - paddingBottom;
  const baseline = paddingTop + plotHeight;

  const rawMax = Math.max(0, ...data.map((d) => Math.max(d.scheduled, d.completed)));
  const { maxVal, ticks } = computeNiceAxis(rawMax);

  const points = data.map((point, index) => {
    const x =
      data.length === 1
        ? paddingLeft + plotWidth / 2
        : paddingLeft + (index / (data.length - 1)) * plotWidth;
    const scheduledY = baseline - (point.scheduled / maxVal) * plotHeight;
    const completedY = baseline - (point.completed / maxVal) * plotHeight;
    return { ...point, x, scheduledY, completedY, index };
  });

  const todayIdx = points.findIndex((p) => p.isToday);
  const splitIdx = todayIdx > 0 ? todayIdx - 1 : -1;

  const scheduledPaths = buildCurvePaths(
    points.map((p) => ({ x: p.x, y: p.scheduledY })),
    splitIdx,
    baseline,
  );
  const completedPaths = buildCurvePaths(
    points.map((p) => ({ x: p.x, y: p.completedY })),
    splitIdx,
    baseline,
  );

  // Show static peak callouts on the scheduled curve when not hovering
  const staticLabelIndices = new Set<number>();
  if (rawMax > 0) {
    points.forEach((pt, idx) => {
      const prev = idx > 0 ? points[idx - 1].scheduled : -1;
      const next = idx < points.length - 1 ? points[idx + 1].scheduled : -1;
      const isStrictPeak =
        idx > 0 && idx < points.length - 1 && pt.scheduled > prev && pt.scheduled > next && pt.scheduled > 0;
      if (isStrictPeak || (pt.isToday && pt.scheduled > 0) || (points.length <= 2 && pt.scheduled > 0)) {
        staticLabelIndices.add(idx);
      }
    });
    if (staticLabelIndices.size === 0) {
      const maxPoint = points.reduce(
        (best, cur) => (cur.scheduled > best.scheduled ? cur : best),
        points[0],
      );
      if (maxPoint && maxPoint.scheduled > 0) staticLabelIndices.add(maxPoint.index);
    }
  }

  const labelStep = data.length <= 10 ? 1 : Math.ceil(data.length / 7);
  const showTodayLegend = todayIdx >= 0;
  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div>
      <div style={{ position: 'relative', width: '100%' }}>
        <svg
          role="img"
          aria-label="Trips per day activity trend comparing scheduled and completed trips"
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          style={{ display: 'block', width: '100%', height: 'auto', overflow: 'visible' }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5728B2" stopOpacity={0.14} />
              <stop offset="100%" stopColor="#5728B2" stopOpacity={0.01} />
            </linearGradient>
          </defs>

          {/* Y-axis unit label */}
          <text
            x={paddingLeft - 8}
            y={14}
            textAnchor="end"
            fontSize="11"
            fontWeight="500"
            fill="var(--text-muted, #64748B)"
          >
            Trips
          </text>

          {/* Horizontal Gridlines & Ticks */}
          {ticks.map((tick) => {
            const y = baseline - (tick / maxVal) * plotHeight;
            return (
              <g key={tick}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={chartWidth - paddingRight}
                  y2={y}
                  stroke="var(--border-subtle, #E2E8F0)"
                  strokeWidth="1"
                  strokeDasharray={tick === 0 ? undefined : '2 3'}
                  strokeOpacity={tick === 0 ? 1 : 0.7}
                />
                <text
                  x={paddingLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--text-muted, #64748B)"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Area Fill under Scheduled (primary) curve */}
          {scheduledPaths.areaD && <path d={scheduledPaths.areaD} fill={`url(#${gradientId})`} />}

          {/* Completed Curve (neutral slate secondary line) */}
          {points.length > 1 && completedPaths.solidD && (
            <path
              d={completedPaths.solidD}
              fill="none"
              stroke={COMPLETED_STROKE}
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          )}
          {points.length > 1 && completedPaths.dashedD && (
            <path
              d={completedPaths.dashedD}
              fill="none"
              stroke={COMPLETED_STROKE}
              strokeWidth="1.75"
              strokeDasharray="5 4"
              strokeLinecap="round"
            />
          )}

          {/* Scheduled Curve (primary brand purple line) */}
          {points.length > 1 && scheduledPaths.solidD && (
            <path
              d={scheduledPaths.solidD}
              fill="none"
              stroke={SCHEDULED_STROKE}
              strokeWidth="2.25"
              strokeLinecap="round"
            />
          )}
          {points.length > 1 && scheduledPaths.dashedD && (
            <path
              d={scheduledPaths.dashedD}
              fill="none"
              stroke={SCHEDULED_STROKE}
              strokeWidth="2.25"
              strokeDasharray="5 4"
              strokeLinecap="round"
            />
          )}

          {/* Points, Hover Columns & Labels */}
          {points.map((pt, idx) => {
            const isHovered = hoveredIdx === idx;
            const showXLabel = idx === 0 || idx === points.length - 1 || idx % labelStep === 0;
            const showStaticValue = hoveredIdx === null && staticLabelIndices.has(idx);

            return (
              <g key={pt.date}>
                <rect
                  x={pt.x - plotWidth / Math.max(2, points.length * 2)}
                  y={paddingTop - 10}
                  width={plotWidth / Math.max(1, points.length)}
                  height={plotHeight + 24}
                  fill="transparent"
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <title>{`${pt.label}: ${pt.scheduled} scheduled, ${pt.completed} completed`}</title>
                </rect>

                {isHovered && (
                  <line
                    x1={pt.x}
                    y1={paddingTop}
                    x2={pt.x}
                    y2={baseline}
                    stroke="#5728B2"
                    strokeOpacity={0.25}
                    strokeDasharray="3 3"
                    pointerEvents="none"
                  />
                )}

                {showXLabel && (
                  <text
                    x={pt.x}
                    y={baseline + 22}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isHovered ? '600' : '400'}
                    fill={isHovered ? 'var(--text-primary, #0F172A)' : 'var(--text-muted, #64748B)'}
                  >
                    {pt.label}
                  </text>
                )}

                {/* Completed Point Circle */}
                <circle
                  cx={pt.x}
                  cy={pt.completedY}
                  r={pt.isToday ? (isHovered ? 4.5 : 3.5) : isHovered ? 4.5 : 2.8}
                  fill={pt.isToday ? 'var(--bg-surface, #FFFFFF)' : COMPLETED_STROKE}
                  stroke={COMPLETED_STROKE}
                  strokeWidth={pt.isToday ? 2 : isHovered ? 1.8 : 1.4}
                  pointerEvents="none"
                />

                {/* Scheduled Point Circle */}
                <circle
                  cx={pt.x}
                  cy={pt.scheduledY}
                  r={pt.isToday ? (isHovered ? 5.5 : 4.2) : isHovered ? 5 : 3.4}
                  fill={pt.isToday ? 'var(--bg-surface, #FFFFFF)' : SCHEDULED_STROKE}
                  stroke={SCHEDULED_STROKE}
                  strokeWidth={pt.isToday ? 2.4 : isHovered ? 2 : 1.5}
                  pointerEvents="none"
                />

                {/* Static Peak Callout */}
                {showStaticValue && (
                  <text
                    x={pt.x}
                    y={Math.max(18, pt.scheduledY - 11)}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    fill="var(--text-primary, #0F172A)"
                    pointerEvents="none"
                  >
                    {pt.scheduled}
                  </text>
                )}
              </g>
            );
          })}

          {/* Hover Tooltip */}
          {hoveredPoint && (() => {
            const boxWidth = 158;
            const boxHeight = 42;
            const boxX = Math.max(
              paddingLeft,
              Math.min(chartWidth - paddingRight - boxWidth, hoveredPoint.x - boxWidth / 2),
            );
            const topPointY = Math.min(hoveredPoint.scheduledY, hoveredPoint.completedY);
            const boxY = Math.max(4, topPointY - boxHeight - 10);

            return (
              <g pointerEvents="none">
                <rect
                  x={boxX}
                  y={boxY}
                  width={boxWidth}
                  height={boxHeight}
                  rx={6}
                  fill="var(--text-primary, #0F172A)"
                  fillOpacity={0.94}
                />
                <text
                  x={boxX + boxWidth / 2}
                  y={boxY + 16}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  fill="var(--text-inverse, #FFFFFF)"
                >
                  {hoveredPoint.label}
                </text>
                <text
                  x={boxX + boxWidth / 2}
                  y={boxY + 32}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="500"
                  fill="var(--text-inverse, #FFFFFF)"
                >
                  {`Sched: ${hoveredPoint.scheduled}  ·  Comp: ${hoveredPoint.completed}`}
                </text>
              </g>
            );
          })()}
        </svg>
      </div>

      <div className={styles.chartLegendRow}>
        {showTodayLegend && (
          <span className={styles.chartLegendItem}>
            <span className={styles.hollowLegendDot} />
            <span>Today, in progress</span>
          </span>
        )}
        <span className={styles.chartLegendItem}>
          <span className={styles.legendSwatchScheduled} />
          <span>Scheduled</span>
        </span>
        <span className={styles.chartLegendItem}>
          <span className={styles.legendSwatchCompleted} />
          <span>Completed</span>
        </span>
      </div>
    </div>
  );
}
