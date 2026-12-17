"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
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

function formatDisplayDate(iso?: string | null): string {
  const d = parseIsoDate(iso ?? undefined);
  if (!d) return "Select date";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

interface DateRangePickerPopoverProps {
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
    startDate ? toIsoDate(parseIsoDate(startDate) ?? new Date()) : "",
  );
  const [draftEnd, setDraftEnd] = useState<string>(
    endDate ? toIsoDate(parseIsoDate(endDate) ?? new Date()) : "",
  );

  // Sync draft state whenever popover opens
  useEffect(() => {
    if (!isOpen) return;
    const s = parseIsoDate(startDate);
    const e = parseIsoDate(endDate);
    setDraftStart(s ? toIsoDate(s) : "");
    setDraftEnd(e ? toIsoDate(e) : "");
    const anchor = e ?? s ?? new Date();
    setViewYear(anchor.getFullYear());
    setViewMonth(anchor.getMonth());
  }, [isOpen, startDate, endDate]);

  // Close on outside click or Escape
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
      if (ev.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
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
      setDraftEnd("");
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
    <div ref={containerRef} className="dash-datepicker-wrap">
      {!hideTrigger && (
        <button
          type="button"
          className={`dash-date-pill${isOpen ? " is-open" : ""}`}
          onClick={() => onOpenChange(!isOpen)}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label="Open calendar date range picker"
        >
          <Calendar size={14} />
          <span>{label}</span>
        </button>
      )}

      {isOpen && (
        <div
          className="dash-datepicker-popover"
          role="dialog"
          aria-label="Select custom date range"
        >
          <div className="dash-cal-range-summary">
            <div
              className={`dash-cal-range-chip${
                !draftStart || (draftStart && draftEnd) ? " is-active" : ""
              }`}
            >
              <span className="dash-cal-range-label">Start Date</span>
              <span className="dash-cal-range-val">
                {formatDisplayDate(draftStart)}
              </span>
            </div>
            <div
              className={`dash-cal-range-chip${
                draftStart && !draftEnd ? " is-active" : ""
              }`}
            >
              <span className="dash-cal-range-label">End Date</span>
              <span className="dash-cal-range-val">
                {formatDisplayDate(draftEnd || draftStart)}
              </span>
            </div>
          </div>

          <div className="dash-cal-header">
            <button
              type="button"
              className="dash-cal-nav-btn"
              onClick={handlePrevMonth}
              aria-label="Previous month"
            >
              <ChevronLeft size={14} />
            </button>

            <div className="dash-cal-selects">
              <select
                className="dash-cal-select"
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
                className="dash-cal-select"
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
              className="dash-cal-nav-btn"
              onClick={handleNextMonth}
              aria-label="Next month"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="dash-cal-weekdays">
            {WEEKDAYS.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>

          <div className="dash-cal-grid">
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
                "dash-cal-day",
                !day.isCurrentMonth ? "is-outside" : "",
                isToday ? "is-today" : "",
                isInRange ? "is-in-range" : "",
                isSelected ? "is-selected" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <button
                  key={day.iso}
                  type="button"
                  className={cls}
                  onClick={() => handleDayClick(day.iso)}
                  aria-label={formatDisplayDate(day.iso)}
                  aria-pressed={isSelected}
                >
                  {day.date.getDate()}
                </button>
              );
            })}
          </div>

          <div className="dash-cal-footer">
            <button
              type="button"
              className="dash-cal-btn"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="dash-cal-btn is-primary"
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
