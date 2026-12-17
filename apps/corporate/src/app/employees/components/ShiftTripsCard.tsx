'use client';

import React from 'react';
import { ContentLoadingSkeleton, SkeletonBone } from '@adhocx/ui/page-loading';
import type { DailyTripVolumePoint, ShiftCoverageSegment } from '../employeeMetrics';
import styles from '../EmployeeDirectory.module.css';

interface ShiftTripsCardProps {
  shiftSegments: ShiftCoverageSegment[];
  shiftLoading?: boolean;
  shiftError?: string | null;
  dailyTrips: DailyTripVolumePoint[];
  totalTrips7d: number;
  maxDailyTrips: number;
  tripsLoading?: boolean;
  tripsError?: string | null;
}

export function ShiftTripsCard({
  shiftSegments,
  shiftLoading = false,
  shiftError = null,
  dailyTrips,
  totalTrips7d,
  maxDailyTrips,
  tripsLoading = false,
  tripsError = null,
}: ShiftTripsCardProps) {
  return (
    <section className={styles.panelCard} aria-label="Shifts and trips">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Shifts &amp; trips</h2>
          <p className={styles.panelSubtitle}>Shift coverage and daily trip volume</p>
        </div>
      </div>

      {/* Shift Coverage Bar */}
      <div>
        <div className={styles.shiftSectionLabel}>Shift</div>
        {shiftLoading ? (
          <SkeletonBone style={{ width: '100%', height: 28 }} />
        ) : shiftError ? (
          <p role="alert" style={{ fontSize: 12, color: 'var(--color-danger-text)', margin: 0 }}>
            {shiftError}
          </p>
        ) : shiftSegments.length === 0 ? (
          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
            No active shift templates assigned yet.
          </p>
        ) : (
          <>
            <div className={styles.shiftStackedBar} role="img" aria-label="Shift coverage distribution">
              {shiftSegments.map((seg) =>
                seg.count > 0 ? (
                  <div
                    key={seg.id}
                    title={`${seg.name}: ${seg.count} (${seg.pct}%)`}
                    style={{
                      width: `${Math.max(2, seg.pct)}%`,
                      height: '100%',
                      backgroundColor: seg.color,
                    }}
                  />
                ) : null,
              )}
            </div>
            <div className={styles.shiftStackedLegend}>
              {shiftSegments.map((seg) => (
                <span key={seg.id} className={styles.shiftLegendItem}>
                  <span
                    className={styles.genderSquare}
                    style={{ backgroundColor: seg.color, borderRadius: 2 }}
                  />
                  <span>{seg.name}</span>
                  <strong>{seg.pct}%</strong>
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Trips per day · last 7 days */}
      <div>
        <div className={styles.tripsHeaderRow}>
          <span className={styles.tripsHeaderTitle}>Trips per day · last 7 days</span>
          {!tripsLoading && !tripsError && (
            <span className={styles.tripsTotalPill}>{totalTrips7d.toLocaleString()} total</span>
          )}
        </div>

        {tripsLoading ? (
          <div style={{ marginTop: 10 }}>
            <ContentLoadingSkeleton kind="chart" height={120} label="Loading 7-day trip volume…" />
          </div>
        ) : tripsError ? (
          <p role="alert" style={{ fontSize: 12, color: 'var(--color-danger-text)', margin: '10px 0 0' }}>
            {tripsError}
          </p>
        ) : (
          <div className={styles.tripsBarGrid} role="img" aria-label="Trips per day for the last 7 days">
            {dailyTrips.map((point) => {
              const barHeight =
                maxDailyTrips > 0 && point.count > 0
                  ? Math.max(12, Math.round((point.count / maxDailyTrips) * 82))
                  : 4;
              return (
                <div
                  key={point.date}
                  className={styles.tripsBarCol}
                  title={`${point.day} (${point.date}): ${point.count} trips`}
                >
                  <span className={styles.tripsBarCount}>{point.count}</span>
                  <div
                    className={`${styles.tripsBarRect} ${point.isPeak ? styles.tripsBarRectPeak : ''}`}
                    style={{ height: `${barHeight}px` }}
                  />
                  <span className={styles.tripsBarDay}>{point.day}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
