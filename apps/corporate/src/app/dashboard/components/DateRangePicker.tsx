'use client';

import React, { FormEvent, useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';
import {
  formatRangeDisplay,
  getDateRangeLength,
  getTodayInIndia,
  MAX_RANGE_DAYS,
  shiftDateIso,
  type DateRange,
} from '../dashboardMetrics';
import styles from '../CorporateOverview.module.css';

interface DateRangePickerProps {
  appliedRange: DateRange;
  loading?: boolean;
  onApply: (range: DateRange) => void;
}

export function DateRangePicker({
  appliedRange,
  loading = false,
  onApply,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [draftRange, setDraftRange] = useState<DateRange>(appliedRange);
  const [validationError, setValidationError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftRange(appliedRange);
  }, [appliedRange]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const today = getTodayInIndia();
  const presets = [
    { label: 'Today', days: 1 },
    { label: 'Last 7 days', days: 7 },
    { label: 'Last 14 days', days: 14 },
    { label: 'Last 30 days', days: 30 },
  ];

  function selectPreset(days: number) {
    const next: DateRange = {
      from: shiftDateIso(today, -(days - 1)),
      to: today,
    };
    setDraftRange(next);
    setValidationError(null);
    setOpen(false);
    onApply(next);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const length = getDateRangeLength(draftRange);
    if (length === null || length < 1) {
      setValidationError('Enter a valid start and end date.');
      return;
    }
    if (length > MAX_RANGE_DAYS) {
      setValidationError(`Choose a date range of ${MAX_RANGE_DAYS} days or fewer.`);
      return;
    }
    setValidationError(null);
    setOpen(false);
    onApply({ ...draftRange });
  }

  const activeLen = getDateRangeLength(appliedRange);

  return (
    <div className={styles.headerControls} ref={containerRef}>
      <button
        type="button"
        className={styles.rangeTrigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Select dashboard date range"
        onClick={() => setOpen((prev) => !prev)}
      >
        <Calendar size={15} color="var(--text-muted)" />
        <span>{formatRangeDisplay(appliedRange)}</span>
        <ChevronDown
          size={15}
          color="var(--text-muted)"
          style={{
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      <p className={styles.rangeHint}>
        Cards tagged <strong>Live</strong> or <strong>Current</strong> ignore this range.
      </p>

      {open && (
        <div role="dialog" aria-label="Date range selector" className={styles.rangePopover}>
          <div className={styles.presetGrid}>
            {presets.map((preset) => {
              const isPresetActive =
                appliedRange.to === today && activeLen === preset.days;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => selectPreset(preset.days)}
                  className={`${styles.presetBtn} ${isPresetActive ? styles.presetBtnActive : ''}`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className={styles.customDateForm}>
            <div className={styles.dateInputRow}>
              <label className={styles.dateFieldLabel}>
                From
                <input
                  aria-label="Start date"
                  type="date"
                  required
                  value={draftRange.from}
                  onChange={(event) => {
                    setDraftRange((cur) => ({ ...cur, from: event.target.value }));
                    setValidationError(null);
                  }}
                  className={styles.dateInput}
                />
              </label>
              <label className={styles.dateFieldLabel}>
                To
                <input
                  aria-label="End date"
                  type="date"
                  required
                  value={draftRange.to}
                  onChange={(event) => {
                    setDraftRange((cur) => ({ ...cur, to: event.target.value }));
                    setValidationError(null);
                  }}
                  className={styles.dateInput}
                />
              </label>
            </div>

            {validationError && (
              <p role="alert" style={{ margin: 0, fontSize: 11.5, color: 'var(--color-danger-text)' }}>
                {validationError}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className={styles.applyRangeBtn}
            >
              Apply range
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
