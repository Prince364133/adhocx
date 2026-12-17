'use client';

import React from 'react';
import { SkeletonBone } from '@adhocx/ui/page-loading';
import {
  formatIstTime12h,
  formatPctOneDecimal,
  type LiveCommuteSummary,
} from '../dashboardMetrics';
import styles from '../CorporateOverview.module.css';

interface LiveCommuteStatusCardProps {
  summary: LiveCommuteSummary;
  loading?: boolean;
}

export function LiveCommuteStatusCard({
  summary,
  loading = false,
}: LiveCommuteStatusCardProps) {
  const updatedLabel = formatIstTime12h(summary.updatedAtIso);
  const total = summary.totalScheduled;

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>Live commute status</h2>
          <p className={styles.cardSubtitle}>Employee journeys today, not vehicle trips.</p>
        </div>

        <div className={styles.cardMetaRight}>
          <span className={styles.pillLive}>
            <span className={styles.liveDot} />
            Live
          </span>
          <span className={styles.updatedText}>Updated {updatedLabel}</span>
        </div>
      </div>

      {loading ? (
        <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <SkeletonBone style={{ width: '42%', height: 28 }} />
          <SkeletonBone style={{ width: '100%', height: 10, borderRadius: 999 }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12, marginTop: 18 }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonBone key={i} style={{ width: '100%', height: 34 }} />
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className={styles.commuteTotalRow}>
            <span className={styles.commuteTotalNumber}>{total.toLocaleString()}</span>
            <span className={styles.commuteTotalLabel}>scheduled journeys</span>
          </div>

          <div
            className={styles.segmentedBar}
            role="img"
            aria-label={`Live commute status distribution across ${total} scheduled journeys`}
          >
            {total > 0 &&
              summary.segments.map((seg) => {
                if (seg.count <= 0) return null;
                return (
                  <div
                    key={seg.key}
                    title={`${seg.label}: ${seg.count} (${formatPctOneDecimal(seg.count, total)})`}
                    className={styles.segmentedPiece}
                    style={{
                      width: `${seg.pct}%`,
                      backgroundColor: seg.color,
                    }}
                  />
                );
              })}
          </div>

          <hr className={styles.commuteDivider} />

          <div className={styles.commuteLegendGrid}>
            {summary.segments.map((seg) => (
              <div key={seg.key} className={styles.commuteLegendItem}>
                <div className={styles.commuteLegendTop}>
                  <span className={styles.dot} style={{ backgroundColor: seg.color }} />
                  <span>{seg.label}</span>
                </div>
                <div className={styles.commuteLegendNumbers}>
                  <span className={styles.commuteLegendCount}>{seg.count.toLocaleString()}</span>
                  <span className={styles.commuteLegendPct}>
                    {formatPctOneDecimal(seg.count, total)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
