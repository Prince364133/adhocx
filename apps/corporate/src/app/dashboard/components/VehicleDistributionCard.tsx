'use client';

import React from 'react';
import { SkeletonBone } from '@adhocx/ui/page-loading';
import {
  formatPctOneDecimal,
  formatRangeCompact,
  type DateRange,
  type VehicleDistributionSummary,
} from '../dashboardMetrics';
import styles from '../CorporateOverview.module.css';

interface VehicleDistributionCardProps {
  summary: VehicleDistributionSummary;
  appliedRange: DateRange;
  loading?: boolean;
}

function VehicleSilhouetteIcon({ categoryKey }: { categoryKey: string }) {
  if (categoryKey === 'SUV' || categoryKey === 'TEMPO_TRAVELLER' || categoryKey === 'SHUTTLE_BUS') {
    return (
      <svg width="26" height="16" viewBox="0 0 28 16" fill="none" aria-hidden="true">
        <path
          d="M2 10.5L3.4 5.2C3.7 4.2 4.6 3.5 5.6 3.5H16.8C17.8 3.5 18.7 4.1 19.3 4.9L21.5 7.5H24.6C25.9 7.5 27 8.6 27 9.9V11.5C27 12.1 26.5 12.5 26 12.5H24.2C24 13.9 22.8 15 21.3 15C19.8 15 18.6 13.9 18.4 12.5H9.6C9.4 13.9 8.2 15 6.7 15C5.2 15 4 13.9 3.8 12.5H2.5C1.9 12.5 1.5 12 1.6 11.4L2 10.5Z"
          fill="#5728B2"
        />
        <path d="M5.6 5.2L4.8 7.5H11.5V5.2H5.6Z" fill="#EDE9FE" />
        <path d="M13 5.2V7.5H19.4L17.6 5.2H13Z" fill="#EDE9FE" />
        <circle cx="6.7" cy="12.5" r="2.1" fill="#1E1B4B" />
        <circle cx="6.7" cy="12.5" r="0.9" fill="#E2E8F0" />
        <circle cx="21.3" cy="12.5" r="2.1" fill="#1E1B4B" />
        <circle cx="21.3" cy="12.5" r="0.9" fill="#E2E8F0" />
      </svg>
    );
  }

  return (
    <svg width="26" height="16" viewBox="0 0 28 16" fill="none" aria-hidden="true">
      <path
        d="M1.8 10.5L3.3 7.6L6.6 4.4C7.2 3.8 8 3.5 8.8 3.5H16.4C17.4 3.5 18.4 4 19.1 4.7L21.6 7.4H24.8C26 7.4 27 8.4 27 9.6V11.5C27 12.1 26.5 12.5 26 12.5H24.1C23.9 13.9 22.7 15 21.2 15C19.7 15 18.5 13.9 18.3 12.5H9.7C9.5 13.9 8.3 15 6.8 15C5.3 15 4.1 13.9 3.9 12.5H2.5C1.9 12.5 1.5 12 1.6 11.4L1.8 10.5Z"
        fill="#5728B2"
      />
      <path d="M7.8 5L5.7 7.4H12.2V5H7.8Z" fill="#EDE9FE" />
      <path d="M13.5 5V7.4H19.5L17.3 5H13.5Z" fill="#EDE9FE" />
      <circle cx="6.8" cy="12.5" r="2.1" fill="#1E1B4B" />
      <circle cx="6.8" cy="12.5" r="0.9" fill="#E2E8F0" />
      <circle cx="21.2" cy="12.5" r="2.1" fill="#1E1B4B" />
      <circle cx="21.2" cy="12.5" r="0.9" fill="#E2E8F0" />
    </svg>
  );
}

export function VehicleDistributionCard({
  summary,
  appliedRange,
  loading = false,
}: VehicleDistributionCardProps) {
  const { totalBookings, items } = summary;

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>Vehicle booking distribution</h2>
          <p className={styles.cardSubtitle}>
            Bookings · {formatRangeCompact(appliedRange)}
          </p>
        </div>
      </div>

      {loading ? (
        <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <SkeletonBone style={{ width: '55%', height: 16 }} />
          <SkeletonBone style={{ width: '100%', height: 34 }} />
          <SkeletonBone style={{ width: '100%', height: 34 }} />
        </div>
      ) : (
        <>
          <div className={styles.vehicleTotalLine}>
            {totalBookings.toLocaleString()} total vehicle bookings
          </div>

          {items.length === 0 ? (
            <p className={styles.emptyNote}>
              No vehicle bookings recorded for the selected date range.
            </p>
          ) : (
            <div className={styles.vehicleList}>
              {items.map((item) => (
                <div key={item.key} className={styles.vehicleItem}>
                  <div className={styles.vehicleItemTop}>
                    <div className={styles.vehicleLabelWrap}>
                      <VehicleSilhouetteIcon categoryKey={item.key} />
                      <span>{item.label}</span>
                    </div>

                    <div className={styles.vehicleNumbers}>
                      <span className={styles.vehicleCount}>{item.count.toLocaleString()}</span>
                      <span className={styles.vehiclePct}>
                        {formatPctOneDecimal(item.count, totalBookings)}
                      </span>
                    </div>
                  </div>

                  <div className={styles.vehicleTrack}>
                    <div
                      className={styles.vehicleFill}
                      style={{ width: `${Math.min(100, Math.max(0, item.pct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
