'use client';

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Percent } from 'lucide-react';
import { ContentLoadingSkeleton, SkeletonBone } from '@adhocx/ui/page-loading';
import type { TripsAnalyticsReport } from '../../../lib/api/corporate';
import type { Dashboard } from '../../../lib/api/types';
import {
  computePctValue,
  computeTripsByDirection,
  formatPctOneDecimal,
  formatRangeCompact,
  type DateRange,
  type DirectionBreakdownSummary,
} from '../dashboardMetrics';
import styles from '../CorporateOverview.module.css';

interface TransportAnalyticsKpisProps {
  dashboard: Dashboard | null;
  loading?: boolean;
}

export function TransportAnalyticsKpis({
  dashboard,
  loading = false,
}: TransportAnalyticsKpisProps) {
  const onTimePct = dashboard?.punctuality.onTimePct;
  const avgDelay = dashboard?.punctuality.avgDelayMinutes;
  const seatPct = dashboard?.seatUtilisation.pct;

  const metrics = [
    {
      key: 'on_time_pickup',
      label: 'On-time pickup',
      value: onTimePct != null ? `${onTimePct}%` : '—',
      icon: <Clock size={15} />,
    },
    {
      key: 'avg_pickup_delay',
      label: 'Average pickup delay',
      value: avgDelay != null ? `${avgDelay} min` : '—',
      icon: <CheckCircle2 size={15} />,
    },
    {
      key: 'seat_utilization',
      label: 'Seat utilization',
      value: seatPct != null ? `${seatPct}%` : '—',
      icon: <Percent size={15} />,
    },
  ];

  return (
    <div className={styles.kpiGridThree}>
      {metrics.map((metric) => (
        <div key={metric.key} className={styles.kpiCardStatic}>
          <div className={styles.kpiTopRow}>
            <span className={styles.kpiIcon}>{metric.icon}</span>
            <span className={styles.kpiLabel}>{metric.label}</span>
          </div>

          <div className={styles.kpiValueRow}>
            {loading ? (
              <SkeletonBone style={{ width: '52%', height: 30 }} />
            ) : (
              <span className={styles.kpiValue}>{metric.value}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function TripsByDirectionContent({ breakdown }: { breakdown: DirectionBreakdownSummary }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const { total, segments } = breakdown;

  if (total <= 0 || segments.length === 0) {
    return <p className={styles.emptyNote}>No trip-direction data in this period.</p>;
  }

  const size = 164;
  const thickness = 19;
  const radius = (size - thickness) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  const nonZeroSegments = segments.filter((s) => s.count > 0);
  const gapPx = nonZeroSegments.length > 1 ? 2.5 : 0;

  let accumulatedFraction = 0;
  const arcs = segments.map((seg, idx) => {
    if (total <= 0 || seg.count <= 0) {
      return { ...seg, idx, dashArray: `0 ${circumference}`, dashOffset: 0 };
    }
    const fraction = seg.count / total;
    const rawLen = fraction * circumference;
    const visibleLen = Math.max(0, rawLen - gapPx);
    const dashArray = `${visibleLen} ${circumference}`;
    const dashOffset = -accumulatedFraction * circumference;
    accumulatedFraction += fraction;
    return { ...seg, idx, dashArray, dashOffset };
  });

  const activeSegment = hoveredIdx !== null ? segments[hoveredIdx] : null;

  return (
    <div className={styles.directionHorizontal}>
      <div className={styles.donutSvgBox} style={{ width: size, height: size }}>
        <svg
          role="img"
          aria-label={`Trips by direction: ${total} total trips`}
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          style={{ transform: 'rotate(-90deg)', display: 'block' }}
        >
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="var(--bg-surface-muted, #F1F5F9)"
            strokeWidth={thickness}
          />
          {arcs.map((arc) => {
            if (arc.count <= 0) return null;
            const isHovered = hoveredIdx === arc.idx;
            return (
              <circle
                key={arc.label}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={arc.color}
                strokeWidth={isHovered ? thickness + 3 : thickness}
                strokeDasharray={arc.dashArray}
                strokeDashoffset={arc.dashOffset}
                strokeLinecap="butt"
                style={{
                  cursor: 'pointer',
                  transition: 'stroke-width 0.15s ease, opacity 0.15s ease',
                  opacity: hoveredIdx !== null && !isHovered ? 0.55 : 1,
                }}
                onMouseEnter={() => setHoveredIdx(arc.idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            );
          })}
        </svg>

        <div className={styles.donutCenter}>
          <span className={styles.donutCenterVal}>
            {(activeSegment ? activeSegment.count : total).toLocaleString()}
          </span>
          <span className={styles.donutCenterLabel}>
            {activeSegment ? activeSegment.label : 'Total trips'}
          </span>
        </div>
      </div>

      <div className={styles.directionRows}>
        {segments.map((seg, idx) => {
          const isHovered = hoveredIdx === idx;
          const widthPct = Math.min(100, Math.max(0, computePctValue(seg.count, total)));
          return (
            <div
              key={seg.label}
              className={`${styles.directionRow} ${isHovered ? styles.directionRowActive : ''}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <div className={styles.directionRowTop}>
                <div className={styles.donutLegendLeft}>
                  <span className={styles.dot} style={{ backgroundColor: seg.color }} />
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{seg.label}</span>
                </div>
                <div className={styles.donutLegendRight}>
                  <span className={styles.donutLegendCount}>{seg.count.toLocaleString()}</span>
                  <span className={styles.donutLegendPct}>
                    {formatPctOneDecimal(seg.count, total)}
                  </span>
                </div>
              </div>

              <div className={styles.directionTrack}>
                <div
                  className={styles.directionFill}
                  style={{ width: `${widthPct}%`, backgroundColor: seg.color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface TripsByDirectionCardProps {
  reportRows: TripsAnalyticsReport['rows'];
  appliedRange: DateRange;
  loading?: boolean;
  error?: string | null;
}

export function TripsByDirectionCard({
  reportRows,
  appliedRange,
  loading = false,
  error = null,
}: TripsByDirectionCardProps) {
  const compactRangeLabel = formatRangeCompact(appliedRange);

  const directionBreakdown = useMemo(
    () => computeTripsByDirection(reportRows),
    [reportRows],
  );

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>Trips by direction</h2>
          <p className={styles.cardSubtitle}>Login vs logout · {compactRangeLabel}</p>
        </div>
      </div>

      {loading ? (
        <div style={{ marginTop: 18 }}>
          <ContentLoadingSkeleton kind="chart" height={180} label="Loading direction breakdown…" />
        </div>
      ) : !error ? (
        <TripsByDirectionContent breakdown={directionBreakdown} />
      ) : null}
    </section>
  );
}
