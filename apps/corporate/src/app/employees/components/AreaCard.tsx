'use client';

import React from 'react';
import { SkeletonBone } from '@adhocx/ui/page-loading';
import type { AreaGroupItem } from '../employeeMetrics';
import styles from '../EmployeeDirectory.module.css';

interface AreaCardProps {
  areas: AreaGroupItem[];
  selectedArea: string;
  loading?: boolean;
  error?: string | null;
  onSelectArea: (area: string) => void;
  onOpenAllAreas: () => void;
}

export function AreaCard({
  areas,
  selectedArea,
  loading = false,
  error = null,
  onSelectArea,
  onOpenAllAreas,
}: AreaCardProps) {
  const topAreas = areas.slice(0, 5);
  const maxCount = topAreas[0]?.count ?? 1;

  return (
    <section className={styles.panelCard} aria-label="Employees by area">
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>Employees by area</h2>
      </div>

      {loading ? (
        <div className={styles.areaList}>
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBone key={i} style={{ width: '100%', height: 22 }} />
          ))}
        </div>
      ) : error ? (
        <p role="alert" style={{ fontSize: 12, color: 'var(--color-danger-text)', margin: 0 }}>
          {error}
        </p>
      ) : topAreas.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, flex: 1 }}>
          No employee area records available.
        </p>
      ) : (
        <div className={styles.areaList}>
          {topAreas.map((item) => {
            const isSelected = selectedArea.toLowerCase() === item.area.toLowerCase();
            const barWidth = maxCount > 0 ? Math.max(4, Math.round((item.count / maxCount) * 100)) : 0;
            return (
              <button
                key={item.area}
                type="button"
                onClick={() => onSelectArea(isSelected ? '' : item.area)}
                aria-pressed={isSelected}
                className={`${styles.areaRowButton} ${isSelected ? styles.areaRowButtonActive : ''}`}
              >
                <span className={styles.areaName} title={item.area}>
                  {item.area}
                </span>
                <div className={styles.areaTrack}>
                  <div className={styles.areaFill} style={{ width: `${barWidth}%` }} />
                </div>
                <span className={styles.areaCount}>{item.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      )}

      {!loading && !error && areas.length > 0 && (
        <button
          type="button"
          className={styles.viewAreasButton}
          onClick={onOpenAllAreas}
        >
          View all areas ({areas.length})
        </button>
      )}
    </section>
  );
}
