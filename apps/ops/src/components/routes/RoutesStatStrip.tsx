'use client';

import React from 'react';
import styles from './routes.module.css';

export interface RoutesStatStripProps {
  totalRoutes: number;
  employeesScheduled: number;
  driverAssigned: number;
  unfulfilled: number;
}

export const RoutesStatStrip: React.FC<RoutesStatStripProps> = ({
  totalRoutes,
  employeesScheduled,
  driverAssigned,
  unfulfilled,
}) => {
  return (
    <section className={styles.statStrip} aria-label="Route metrics summary">
      <div className={styles.statCell}>
        <span className={styles.statLabel}>Routes</span>
        <span className={styles.statValue}>{totalRoutes}</span>
      </div>

      <div className={styles.statCell}>
        <span className={styles.statLabel}>Employees scheduled</span>
        <span className={styles.statValue}>{employeesScheduled}</span>
      </div>

      <div className={styles.statCell}>
        <span className={styles.statLabel}>Driver assigned</span>
        <span className={styles.statValue}>{driverAssigned}</span>
      </div>

      <div className={styles.statCell}>
        <span className={styles.statLabel}>Unfulfilled</span>
        <span
          className={`${styles.statValue} ${unfulfilled > 0 ? styles.statValueDanger : ''}`}
        >
          {unfulfilled}
        </span>
      </div>
    </section>
  );
};
