'use client';

import React from 'react';
import { TriangleAlert } from 'lucide-react';
import styles from './routes.module.css';

export interface UnfulfilledAlertCardProps {
  count: number;
  isFiltered: boolean;
  retryingAll?: boolean;
  onReviewRoutes: () => void;
  onShowAllRoutes: () => void;
  onRetryAllClick: () => void;
}

export const UnfulfilledAlertCard: React.FC<UnfulfilledAlertCardProps> = ({
  count,
  isFiltered,
  retryingAll = false,
  onReviewRoutes,
  onShowAllRoutes,
  onRetryAllClick,
}) => {
  if (count <= 0) return null;

  const title =
    count === 1
      ? '1 ride needs immediate attention'
      : `${count} rides need immediate attention`;

  const handleCardClick = () => {
    if (!isFiltered) {
      onReviewRoutes();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      className={styles.alertCard}
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !isFiltered) {
          e.preventDefault();
          onReviewRoutes();
        }
      }}
    >
      <div className={styles.alertLeft}>
        <span className={styles.alertIcon} aria-hidden="true">
          <TriangleAlert size={16} strokeWidth={1.6} />
        </span>
        <div>
          <div className={styles.alertTitle}>{title}</div>
          <div className={styles.alertSubtext}>
            No driver accepted within the 30-minute window (6 runs, 10 km). Retry the search or assign a driver manually.
          </div>
        </div>
      </div>

      <div
        className={styles.alertActions}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={styles.btnSecondary}
          disabled={retryingAll}
          onClick={(e) => {
            e.stopPropagation();
            onRetryAllClick();
          }}
        >
          {retryingAll ? 'Retrying...' : 'Retry all'}
        </button>

        <button
          type="button"
          className={styles.btnDanger}
          onClick={(e) => {
            e.stopPropagation();
            if (isFiltered) {
              onShowAllRoutes();
            } else {
              onReviewRoutes();
            }
          }}
        >
          {isFiltered ? 'Show all routes' : 'Review routes'}
        </button>
      </div>
    </div>
  );
};
