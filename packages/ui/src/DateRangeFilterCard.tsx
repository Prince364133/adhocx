'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import styles from './DateRangeFilterCard.module.css';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso?: string): Date | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function formatShortCalendarDate(iso?: string | null): string {
  const d = parseIsoDate(iso ?? undefined);
  if (!d) return 'Select date';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

const CalendarIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 14,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
    <line x1="16" x2="16" y1="2" y2="6" />
    <line x1="8" x2="8" y1="2" y2="6" />
    <line x1="3" x2="21" y1="10" y2="10" />
  </svg>
);

const ChevronDownIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const ChevronLeftIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m15 18-6-6 6-6" />
  </svg>
);

const ChevronRightIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m9 18 6-6-6-6" />
  </svg>
);

export interface DateRangePickerPopoverProps {
  label?: string;
  hideTrigger?: boolean;
  startDate?: string;
  endDate?: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onApply: (startIso: string, endIso: string) => void;
}

export const DateRangePickerPopover: React.FC<DateRangePickerPopoverProps> = ({
  label,
  hideTrigger = false,
  startDate,
  endDate,
  isOpen,
  onOpenChange,
  onApply,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const initialEnd = useMemo(
    () => parseIsoDate(endDate) ?? new Date(),
    [endDate],
  );
  const [viewYear, setViewYear] = useState(initialEnd.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialEnd.getMonth());
  const [draftStart, setDraftStart] = useState<string>(
    startDate ? toIsoDate(parseIsoDate(startDate) ?? new Date()) : '',
  );
  const [draftEnd, setDraftEnd] = useState<string>(
    endDate ? toIsoDate(parseIsoDate(endDate) ?? new Date()) : '',
  );

  useEffect(() => {
    if (!isOpen) return;
    const s = parseIsoDate(startDate);
    const e = parseIsoDate(endDate);
    setDraftStart(s ? toIsoDate(s) : '');
    setDraftEnd(e ? toIsoDate(e) : '');
    const anchor = e ?? s ?? new Date();
    setViewYear(anchor.getFullYear());
    setViewMonth(anchor.getMonth());
  }, [isOpen, startDate, endDate]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(ev.target as Node)
      ) {
        onOpenChange(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onOpenChange]);

  const currentYear = new Date().getFullYear();
  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = 2020; y <= currentYear + 2; y += 1) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);
    const days: { date: Date; iso: string; isCurrentMonth: boolean }[] = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + i,
      );
      days.push({
        date: d,
        iso: toIsoDate(d),
        isCurrentMonth: d.getMonth() === viewMonth,
      });
    }
    return days;
  }, [viewYear, viewMonth]);

  const todayIso = toIsoDate(new Date());

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleDayClick = (iso: string) => {
    if (!draftStart || (draftStart && draftEnd)) {
      setDraftStart(iso);
      setDraftEnd('');
      return;
    }
    if (iso < draftStart) {
      setDraftEnd(draftStart);
      setDraftStart(iso);
    } else {
      setDraftEnd(iso);
    }
  };

  const canApply = Boolean(draftStart && draftEnd);

  const handleApply = () => {
    if (!draftStart) return;
    const finalEnd = draftEnd || draftStart;
    onApply(draftStart, finalEnd);
    onOpenChange(false);
  };

  return (
    <div ref={containerRef} className={styles.datepickerWrap}>
      {!hideTrigger && (
        <button
          type="button"
          className={`${styles.datePill}${isOpen ? ` ${styles.datePillOpen}` : ''}`}
          onClick={() => onOpenChange(!isOpen)}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label="Open calendar date range picker"
        >
          <CalendarIcon size={14} />
          <span>{label}</span>
        </button>
      )}

      {isOpen && (
        <div
          className={styles.popover}
          role="dialog"
          aria-label="Select custom date range"
        >
          <div className={styles.rangeSummary}>
            <div
              className={`${styles.rangeChip}${
                !draftStart || (draftStart && draftEnd) ? ` ${styles.rangeChipActive}` : ''
              }`}
            >
              <span className={styles.rangeLabel}>Start Date</span>
              <span className={styles.rangeVal}>
                {formatShortCalendarDate(draftStart)}
              </span>
            </div>
            <div
              className={`${styles.rangeChip}${
                draftStart && !draftEnd ? ` ${styles.rangeChipActive}` : ''
              }`}
            >
              <span className={styles.rangeLabel}>End Date</span>
              <span className={styles.rangeVal}>
                {formatShortCalendarDate(draftEnd || draftStart)}
              </span>
            </div>
          </div>

          <div className={styles.calHeader}>
            <button
              type="button"
              className={styles.navBtn}
              onClick={handlePrevMonth}
              aria-label="Previous month"
            >
              <ChevronLeftIcon size={14} />
            </button>

            <div className={styles.calSelects}>
              <select
                className={styles.calSelect}
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                aria-label="Select month"
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                className={styles.calSelect}
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                aria-label="Select year"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className={styles.navBtn}
              onClick={handleNextMonth}
              aria-label="Next month"
            >
              <ChevronRightIcon size={14} />
            </button>
          </div>

          <div className={styles.weekdays}>
            {WEEKDAYS.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>

          <div className={styles.calGrid}>
            {calendarDays.map((day) => {
              const isStart = Boolean(draftStart && day.iso === draftStart);
              const isEnd = Boolean(draftEnd && day.iso === draftEnd);
              const isSelected = isStart || isEnd;
              const isInRange = Boolean(
                draftStart &&
                  draftEnd &&
                  day.iso > draftStart &&
                  day.iso < draftEnd,
              );
              const isToday = day.iso === todayIso;

              const cls = [
                styles.calDay,
                !day.isCurrentMonth ? styles.calDayOutside : '',
                isToday && !isSelected ? styles.calDayToday : '',
                isInRange ? styles.calDayInRange : '',
                isSelected ? styles.calDaySelected : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={day.iso}
                  type="button"
                  className={cls}
                  onClick={() => handleDayClick(day.iso)}
                  aria-label={formatShortCalendarDate(day.iso)}
                  aria-pressed={isSelected}
                >
                  {day.date.getDate()}
                </button>
              );
            })}
          </div>

          <div className={styles.calFooter}>
            <button
              type="button"
              className={styles.calBtn}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.calBtn} ${styles.calBtnPrimary}`}
              onClick={handleApply}
              disabled={!canApply}
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export interface DateRangeFilterOption<T extends string = string> {
  value: T;
  label: string;
}

export interface DateRangeFilterCardProps<T extends string = string> {
  options: DateRangeFilterOption<T>[];
  value: T;
  customValue?: T;
  startDate?: string;
  endDate?: string;
  onSelectPreset: (value: T) => void;
  onApplyCustomRange: (startIso: string, endIso: string) => void;
  ariaLabel?: string;
  compact?: boolean;
  showCalendarIcon?: boolean;
}

export function DateRangeFilterCard<T extends string = string>({
  options,
  value,
  customValue = 'CUSTOM' as T,
  startDate,
  endDate,
  onSelectPreset,
  onApplyCustomRange,
  ariaLabel = 'Select reporting date range',
  compact = false,
  showCalendarIcon = false,
}: DateRangeFilterCardProps<T>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const activeLabel =
    value === customValue && startDate && endDate
      ? `${formatShortCalendarDate(startDate)} – ${formatShortCalendarDate(endDate)}`
      : options.find((o) => o.value === value)?.label || options[0]?.label || 'Select Period';

  const handleOptionClick = (optValue: T) => {
    setMenuOpen(false);
    if (optValue === customValue) {
      setPickerOpen(true);
    } else {
      setPickerOpen(false);
      onSelectPreset(optValue);
    }
  };

  return (
    <div ref={menuRef} className={styles.wrap}>
      <button
        type="button"
        className={`${styles.trigger}${compact ? ` ${styles.triggerCompact}` : ''}${
          menuOpen || pickerOpen ? ` ${styles.triggerOpen}` : ''
        }`}
        onClick={() => {
          setPickerOpen(false);
          setMenuOpen((prev) => !prev);
        }}
        aria-expanded={menuOpen}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
      >
        <span className={styles.triggerLeft}>
          {showCalendarIcon && (
            <CalendarIcon size={13} className={styles.triggerIcon} />
          )}
          <span>{activeLabel}</span>
        </span>
        <ChevronDownIcon size={14} />
      </button>

      {menuOpen && (
        <div className={styles.menu} role="listbox">
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={value === opt.value}
              className={`${styles.option}${
                value === opt.value ? ` ${styles.optionActive}` : ''
              }`}
              onClick={() => handleOptionClick(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      <DateRangePickerPopover
        hideTrigger
        startDate={startDate}
        endDate={endDate}
        isOpen={pickerOpen}
        onOpenChange={setPickerOpen}
        onApply={(s, e) => onApplyCustomRange(s, e)}
      />
    </div>
  );
}
