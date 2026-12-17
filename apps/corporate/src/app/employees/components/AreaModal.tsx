'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { AreaGroupItem } from '../employeeMetrics';
import styles from '../EmployeeDirectory.module.css';

interface AreaModalProps {
  open: boolean;
  areas: AreaGroupItem[];
  selectedArea: string;
  onSelectArea: (area: string) => void;
  onClose: () => void;
}

export function AreaModal({
  open,
  areas,
  selectedArea,
  onSelectArea,
  onClose,
}: AreaModalProps) {
  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const previousFocus = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus?.();
    };
  }, [onClose, open]);

  const filteredAreas = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return areas;
    return areas.filter((item) => item.area.toLowerCase().includes(q));
  }, [areas, query]);

  if (!open) return null;
  const maxCount = areas[0]?.count ?? 1;

  return (
    <div
      className={`${styles.overlay} ${styles.centered}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.areaModal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="all-areas-modal-title"
      >
        <header className={styles.drawerHeader}>
          <div>
            <h2 id="all-areas-modal-title">All employee areas ({areas.length})</h2>
            <p>Click an area to filter the employee directory.</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className={styles.iconButton}
            onClick={onClose}
            aria-label="Close areas modal"
          >
            <X size={18} />
          </button>
        </header>

        <div className={styles.areaModalBody}>
          <label className={styles.searchBox} style={{ flex: 'none' }}>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Filter areas"
              placeholder="Search area…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>

          {filteredAreas.length === 0 ? (
            <p style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', margin: '18px 0' }}>
              No areas match your search.
            </p>
          ) : (
            <div className={styles.areaList}>
              {filteredAreas.map((item) => {
                const isSelected = selectedArea.toLowerCase() === item.area.toLowerCase();
                const barWidth = maxCount > 0 ? Math.max(4, Math.round((item.count / maxCount) * 100)) : 0;
                return (
                  <button
                    key={item.area}
                    type="button"
                    onClick={() => {
                      onSelectArea(isSelected ? '' : item.area);
                      onClose();
                    }}
                    className={`${styles.areaRowButton} ${isSelected ? styles.areaRowButtonActive : ''}`}
                    style={{ gridTemplateColumns: 'minmax(110px, 1fr) minmax(80px, 1.3fr) 78px' }}
                  >
                    <span className={styles.areaName} title={item.area}>{item.area}</span>
                    <div className={styles.areaTrack}>
                      <div className={styles.areaFill} style={{ width: `${barWidth}%` }} />
                    </div>
                    <span className={styles.areaCount}>
                      {item.count.toLocaleString()} ({item.pct}%)
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
