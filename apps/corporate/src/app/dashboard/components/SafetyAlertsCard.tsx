'use client';

import React from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { SkeletonBone } from '@adhocx/ui/page-loading';
import { formatIstTime12h, formatRelativeAge } from '../dashboardMetrics';
import type { SosAlert } from '../../../lib/api/types';
import styles from '../CorporateOverview.module.css';

export interface ActiveSosPreview {
  alert: SosAlert;
  personName: string;
  tripCode: string;
}

interface SafetyAlertsCardProps {
  activeCount: number;
  totalInRange: number;
  resolvedInRange: number;
  latestActive: ActiveSosPreview | null;
  loading?: boolean;
}

export function SafetyAlertsCard({
  activeCount,
  totalInRange,
  resolvedInRange,
  latestActive,
  loading = false,
}: SafetyAlertsCardProps) {
  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <h2 className={styles.cardTitle}>Safety &amp; SOS alerts</h2>
        <span className={styles.pillLive}>
          <span className={styles.liveDot} />
          Live
        </span>
      </div>

      {loading ? (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
            <SkeletonBone style={{ width: '70%', height: 42 }} />
            <SkeletonBone style={{ width: '70%', height: 42 }} />
            <SkeletonBone style={{ width: '70%', height: 42 }} />
          </div>
          <SkeletonBone style={{ width: '100%', height: 108, borderRadius: 10 }} />
        </div>
      ) : (
        <>
          <div className={styles.safetyStatsGrid}>
            <div className={styles.safetyStatBox}>
              <span className={styles.safetyStatLabel}>Active</span>
              <span
                className={`${styles.safetyStatValue} ${
                  activeCount > 0 ? styles.safetyStatValueDanger : ''
                }`}
              >
                {activeCount.toLocaleString()}
              </span>
            </div>

            <div className={styles.safetyStatBox}>
              <span className={styles.safetyStatLabel}>Total</span>
              <span className={styles.safetyStatValue}>{totalInRange.toLocaleString()}</span>
              <span className={styles.safetyStatCaption}>Selected dates</span>
            </div>

            <div className={styles.safetyStatBox}>
              <span className={styles.safetyStatLabel}>Resolved</span>
              <span className={styles.safetyStatValue}>{resolvedInRange.toLocaleString()}</span>
            </div>
          </div>

          {latestActive ? (
            <div className={styles.sosAlertBox}>
              <div className={styles.sosAlertTop}>
                <div className={styles.sosPersonWrap}>
                  <ShieldAlert size={16} color="#DC2626" fill="#FEE2E2" />
                  <span className={styles.sosPersonName}>{latestActive.personName}</span>
                </div>

                <span className={styles.attentionPill}>
                  <AlertCircle size={12} />
                  Requires attention
                </span>
              </div>

              <Link
                href={`/routes/${latestActive.alert.routeId}`}
                className={styles.sosTripLink}
              >
                Trip {latestActive.tripCode}
              </Link>

              <span className={styles.sosMetaText}>
                Reported {formatIstTime12h(latestActive.alert.createdAt)} ·{' '}
                {formatRelativeAge(latestActive.alert.createdAt)}
              </span>

              <div className={styles.sosFooterAction}>
                <Link
                  href={`/safety/${latestActive.alert.id}?id=${latestActive.alert.id}`}
                  className={styles.viewAlertBtn}
                >
                  View alert details
                </Link>
              </div>
            </div>
          ) : (
            <div className={styles.sosClearBox}>
              <div className={styles.sosClearHeader}>
                <CheckCircle2 size={16} />
                <span>No active SOS alerts</span>
              </div>
              <p className={styles.sosMetaText} style={{ margin: 0 }}>
                All active employee commutes are currently clear.
              </p>
              <div className={styles.sosFooterAction}>
                <Link href="/safety" className={styles.sosClearLink}>
                  View safety log
                </Link>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
