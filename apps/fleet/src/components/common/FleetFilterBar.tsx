'use client';

import React from 'react';
import { RotateCcw, Search } from 'lucide-react';

export interface FleetFilterSelectOption {
  value: string;
  label: string;
}

export interface FleetFilterSelectConfig {
  id: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: FleetFilterSelectOption[];
  minWidth?: string;
}

export interface FleetFilterTextConfig {
  id: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  minWidth?: string;
}

export interface FleetFilterBarProps {
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  textFilters?: FleetFilterTextConfig[];
  selects?: FleetFilterSelectConfig[];
  fromDate?: string;
  toDate?: string;
  onFromDateChange?: (value: string) => void;
  onToDateChange?: (value: string) => void;
  dateRangePicker?: React.ReactNode;
  hasActiveFilters?: boolean;
  onReset?: () => void;
  rightSlot?: React.ReactNode;
}

export const FleetFilterBar: React.FC<FleetFilterBarProps> = ({
  search,
  onSearchChange,
  searchPlaceholder = 'Search...',
  textFilters = [],
  selects = [],
  fromDate,
  toDate,
  onFromDateChange,
  onToDateChange,
  dateRangePicker,
  hasActiveFilters = false,
  onReset,
  rightSlot,
}) => {
  return (
    <div
      className="fleet-card-tight"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.6rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '0.55rem',
          flex: '1 1 320px',
          minWidth: 0,
        }}
      >
        {onSearchChange !== undefined && (
          <div style={{ position: 'relative', flex: '1 1 210px', maxWidth: '290px' }}>
            <Search
              size={14}
              color="var(--text-muted)"
              style={{
                position: 'absolute',
                left: '0.65rem',
                top: '50%',
                transform: 'translateY(-50%)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              value={search || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="fleet-input"
              style={{ paddingLeft: '2rem', fontSize: '0.78rem' }}
            />
          </div>
        )}

        {textFilters.map((tf) => (
          <input
            key={tf.id}
            type="text"
            value={tf.value}
            onChange={(e) => tf.onChange(e.target.value)}
            placeholder={tf.placeholder}
            aria-label={tf.ariaLabel || tf.placeholder}
            className="fleet-input"
            style={{ width: 'auto', minWidth: tf.minWidth || '160px', fontSize: '0.78rem' }}
          />
        ))}

        {selects.map((sel) => (
          <select
            key={sel.id}
            aria-label={sel.ariaLabel}
            value={sel.value}
            onChange={(e) => sel.onChange(e.target.value)}
            className="fleet-select"
            style={{ width: 'auto', minWidth: sel.minWidth || '145px', fontSize: '0.78rem' }}
          >
            {sel.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ))}

        {dateRangePicker}

        {onFromDateChange && (
          <input
            type="date"
            aria-label="From date"
            value={fromDate || ''}
            onChange={(e) => onFromDateChange(e.target.value)}
            className="fleet-input"
            style={{ width: 'auto', fontSize: '0.78rem' }}
          />
        )}

        {onToDateChange && (
          <input
            type="date"
            aria-label="To date"
            value={toDate || ''}
            onChange={(e) => onToDateChange(e.target.value)}
            className="fleet-input"
            style={{ width: 'auto', fontSize: '0.78rem' }}
          />
        )}

        {hasActiveFilters && onReset && (
          <button
            type="button"
            onClick={onReset}
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
            title="Reset filters"
          >
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>
        )}
      </div>

      {rightSlot && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {rightSlot}
        </div>
      )}
    </div>
  );
};
