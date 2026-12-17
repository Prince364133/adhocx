'use client';

import React, { useState } from 'react';
import { formatPctOneDecimal, type TripStatusBreakdown } from '../dashboardMetrics';
import styles from '../CorporateOverview.module.css';

interface TripStatusDonutProps {
  breakdown: TripStatusBreakdown;
}

export function TripStatusDonut({ breakdown }: TripStatusDonutProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const { total, segments } = breakdown;

  const size = 176;
  const thickness = 20;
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
    <div className={styles.donutWrapper}>
      <div className={styles.donutSvgBox}>
        <svg
          role="img"
          aria-label={`Trip status breakdown: ${total} total trips`}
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
                key={arc.key}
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

      <div className={styles.donutLegendList}>
        {segments.map((seg, idx) => {
          const isHovered = hoveredIdx === idx;
          return (
            <div
              key={seg.key}
              className={`${styles.donutLegendRow} ${isHovered ? styles.donutLegendRowActive : ''}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <div className={styles.donutLegendLeft}>
                <span className={styles.dot} style={{ backgroundColor: seg.color }} />
                <span>{seg.label}</span>
              </div>
              <div className={styles.donutLegendRight}>
                <span className={styles.donutLegendCount}>{seg.count.toLocaleString()}</span>
                <span className={styles.donutLegendPct}>
                  {formatPctOneDecimal(seg.count, total)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
