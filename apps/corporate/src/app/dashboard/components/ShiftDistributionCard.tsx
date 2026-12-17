'use client';

import React from 'react';
import Link from 'next/link';
import { SkeletonBone } from '@adhocx/ui/page-loading';
import {
  formatPctOneDecimal,
  type ShiftDistributionSummary,
} from '../dashboardMetrics';
import styles from '../CorporateOverview.module.css';

interface ShiftDistributionCardProps {
  summary: ShiftDistributionSummary;
  loading?: boolean;
}

export function ShiftDistributionCard({
  summary,
  loading = false,
}: ShiftDistributionCardProps) {
  const { totalAssigned, items } = summary;

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>Employee shift distribution</h2>
          <p className={styles.cardSubtitle}>Employees assigned to each company shift.</p>
        </div>

        <div className={styles.cardMetaRight}>
          <span className={styles.pillCurrent}>Current</span>
          <span className={styles.updatedText}>
            {totalAssigned.toLocaleString()} total assigned employees
          </span>
        </div>
      </div>

      {loading ? (
        <div style={{ marginTop: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBone key={i} style={{ width: '100%', height: 34 }} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className={styles.emptyNote}>
          No active shift templates found.{' '}
          <Link href="/manager/schedule-management" style={{ color: 'var(--brand-primary)', fontWeight: 600 }}>
            Configure shifts
          </Link>
        </p>
      ) : (
        <>
          <div className={styles.shiftColHeaderRow}>
            <span className={styles.shiftColHeaderText}>Share of assigned employees</span>
          </div>

          <div className={styles.shiftRows}>
            {items.map((shift) => (
              <div key={shift.id} className={styles.shiftRow}>
                <div>
                  <div className={styles.shiftName}>{shift.name}</div>
                  <div className={styles.shiftTime}>{shift.timeRange}</div>
                </div>

                <div className={`${styles.progressTrack} ${styles.shiftBarCell}`}>
                  <div
                    className={styles.progressFill}
                    style={{ width: `${Math.min(100, Math.max(0, shift.pct))}%` }}
                  />
                </div>

                <span className={styles.shiftCount}>{shift.count.toLocaleString()}</span>
                <span className={styles.shiftPct}>
                  {formatPctOneDecimal(shift.count, totalAssigned)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
