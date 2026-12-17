'use client';

import React from 'react';
import { SkeletonBone } from '@adhocx/ui/page-loading';
import styles from '../EmployeeDirectory.module.css';

export type StatCardTone = 'purple' | 'green' | 'neutral' | 'danger' | 'warning';

export interface StatCardConfig {
  id: string;
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ReactNode;
  tone?: StatCardTone;
  badgeText?: string;
  genderBreakdown?: { male: number; female: number };
  active?: boolean;
  onClick?: () => void;
}

export function StatCard({
  config,
  loading = false,
}: {
  config: StatCardConfig;
  loading?: boolean;
}) {
  const Tag = config.onClick ? 'button' : 'div';

  return (
    <Tag
      type={config.onClick ? 'button' : undefined}
      onClick={config.onClick}
      aria-pressed={config.onClick ? Boolean(config.active) : undefined}
      className={`${styles.statCard} ${config.onClick ? styles.statCardInteractive : ''} ${
        config.active ? styles.statCardActive : ''
      }`}
    >
      <div className={styles.statHeader}>
        <div className={styles.statTitleWrap}>
          <span className={styles.statIcon} aria-hidden="true">
            {config.icon}
          </span>
          <span className={styles.statLabel}>{config.label}</span>
        </div>

        {config.badgeText && !loading && (
          <span className={styles.statBadge}>{config.badgeText}</span>
        )}
      </div>

      <div className={styles.statBody}>
        {loading ? (
          <SkeletonBone style={{ width: '48%', height: 30 }} />
        ) : (
          <div className={styles.statValue}>
            {typeof config.value === 'number' ? config.value.toLocaleString() : config.value}
          </div>
        )}

        {config.subtext && !loading && <div className={styles.statSubtext}>{config.subtext}</div>}

        {config.genderBreakdown && (
          <div className={styles.genderRow}>
            {loading ? (
              <SkeletonBone style={{ width: '100%', height: 14 }} />
            ) : (
              <>
                <span className={styles.genderItem}>
                  <span className={styles.genderDot} style={{ backgroundColor: 'var(--brand-primary)' }} />
                  <span>Male</span>
                  <strong>{config.genderBreakdown.male.toLocaleString()}</strong>
                </span>
                <span className={styles.genderItem}>
                  <span className={styles.genderDot} style={{ backgroundColor: '#94A3B8' }} />
                  <span>Female</span>
                  <strong>{config.genderBreakdown.female.toLocaleString()}</strong>
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </Tag>
  );
}
