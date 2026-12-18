'use client';

import React from 'react';
import { Download, Plus, RefreshCw } from 'lucide-react';
import styles from './routes.module.css';

export interface RoutesHeaderProps {
  companyName: string;
  companyCode?: string;
  syncing?: boolean;
  onSync: () => void;
  onExport: () => void;
  onNewRoute: () => void;
  exportDisabled?: boolean;
}

export const RoutesHeader: React.FC<RoutesHeaderProps> = ({
  companyName,
  companyCode,
  syncing = false,
  onSync,
  onExport,
  onNewRoute,
  exportDisabled = false,
}) => {
  return (
    <header className={styles.header}>
      <div>
        <div className={styles.breadcrumb}>Company workspace</div>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>Routes &amp; trips</h1>
          <span className={styles.companyMeta}>
            {companyName}
            {companyCode ? ` · ${companyCode}` : ''}
          </span>
        </div>
      </div>

      <div className={styles.headerActions}>
        <button
          type="button"
          className={styles.btnSecondary}
          onClick={onSync}
          disabled={syncing}
        >
          <RefreshCw
            size={16}
            strokeWidth={1.6}
            className={syncing ? styles.spinning : undefined}
          />
          <span>Sync</span>
        </button>

        <button
          type="button"
          className={styles.btnSecondary}
          onClick={onExport}
          disabled={exportDisabled}
        >
          <Download size={16} strokeWidth={1.6} />
          <span>Export</span>
        </button>

        <button
          type="button"
          className={styles.btnPrimary}
          onClick={onNewRoute}
        >
          <Plus size={16} strokeWidth={1.6} />
          <span>New route</span>
        </button>
      </div>
    </header>
  );
};
