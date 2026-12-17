'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronDown, RefreshCw } from 'lucide-react';
import { schedulingApi } from '../../../lib/api/corporate';
import type { ShiftTemplate } from '../../../lib/api/types';
import { useSession } from '../../../lib/auth/SessionContext';
import { Button } from '../Buttons/Button';

export interface FilterBarShiftOption {
  value: string;
  label: string;
}

export interface FilterBarProps {
  showOffices?: boolean;
  showDateRange?: boolean;
  showRefresh?: boolean;
  dateRangeLabel?: string;
  showShifts?: boolean;
  shifts?: FilterBarShiftOption[];
  selectedOffice?: string;
  onOfficeChange?: (office: string) => void;
  selectedShift?: string;
  onShiftChange?: (shift: string) => void;
  showTripTypes?: boolean;
  selectedTripType?: string;
  onTripTypeChange?: (tripType: string) => void;
  showExceptionTypes?: boolean;
  selectedExceptionType?: string;
  onExceptionTypeChange?: (exceptionType: string) => void;
  liveStatusText?: string;
  onRefresh?: () => void;
}

function formatCurrentWeekRange(): string {
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - 6);
  const startFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(start);
  const endFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(end);
  return `${startFmt} – ${endFmt}`;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  showOffices = true,
  showDateRange = true,
  showRefresh = true,
  dateRangeLabel,
  showShifts = false,
  shifts,
  selectedOffice: controlledOffice,
  onOfficeChange,
  selectedShift: controlledShift,
  onShiftChange,
  showTripTypes = false,
  selectedTripType: controlledTripType,
  onTripTypeChange,
  showExceptionTypes = false,
  selectedExceptionType: controlledExceptionType,
  onExceptionTypeChange,
  liveStatusText,
  onRefresh,
}) => {
  const { tenantId, offices } = useSession();
  const [internalOffice, setInternalOffice] = useState('All Offices');
  const [internalShift, setInternalShift] = useState('All Shifts');
  const [internalTripType, setInternalTripType] = useState('All Trip Types');
  const [internalExceptionType, setInternalExceptionType] = useState('All Exception Types');
  const [shiftTemplates, setShiftTemplates] = useState<ShiftTemplate[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const resolvedDateLabel = useMemo(
    () => dateRangeLabel ?? formatCurrentWeekRange(),
    [dateRangeLabel],
  );

  useEffect(() => {
    if (!showShifts || shifts || !tenantId) return;
    let active = true;
    schedulingApi
      .shiftTemplates(tenantId)
      .then((rows) => {
        if (active && Array.isArray(rows)) setShiftTemplates(rows);
      })
      .catch(() => {
        if (active) setShiftTemplates([]);
      });
    return () => {
      active = false;
    };
  }, [showShifts, shifts, tenantId]);

  const shiftOptions: FilterBarShiftOption[] = useMemo(() => {
    if (shifts) return shifts;
    return shiftTemplates.map((tpl) => ({
      value: tpl.id,
      label: `${tpl.name} (${tpl.loginTime} - ${tpl.logoutTime})`,
    }));
  }, [shifts, shiftTemplates]);

  const activeOffice = controlledOffice ?? internalOffice;
  const activeShift = controlledShift ?? internalShift;
  const activeTripType = controlledTripType ?? internalTripType;
  const activeExceptionType = controlledExceptionType ?? internalExceptionType;

  const handleRefresh = () => {
    setIsRefreshing(true);
    if (onRefresh) onRefresh();
    setTimeout(() => setIsRefreshing(false), 800);
  };

  const selectClass = 'cu-select';

  return (
    <div className="cu-header-controls" style={{ justifyContent: 'flex-end' }}>
      {/* Live Indicator Pill */}
      {liveStatusText && (
        <div className="cu-pill cu-pill--live" style={{ padding: '5px 12px', fontSize: '12px' }}>
          <span className="cu-live-dot cu-live-dot--pulse" />
          <span>{liveStatusText}</span>
        </div>
      )}

      {/* Offices Dropdown */}
      {showOffices && (
        <div className="cu-select-wrap">
          <select
            value={activeOffice}
            onChange={(e) => {
              setInternalOffice(e.target.value);
              onOfficeChange?.(e.target.value);
            }}
            className={selectClass}
          >
            <option value="All Offices">All Offices</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="cu-select-chevron" />
        </div>
      )}

      {/* Date Range Pill */}
      {showDateRange && (
        <div className="cu-pill" style={{ padding: '7px 12px', fontSize: '12px', gap: '6px' }}>
          <Calendar size={13} color="var(--text-muted)" />
          <span>{resolvedDateLabel}</span>
        </div>
      )}

      {/* Shifts Dropdown */}
      {showShifts && (
        <div className="cu-select-wrap">
          <select
            value={activeShift}
            onChange={(e) => {
              setInternalShift(e.target.value);
              onShiftChange?.(e.target.value);
            }}
            className={selectClass}
          >
            <option value="All Shifts">All Shifts</option>
            {shiftOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="cu-select-chevron" />
        </div>
      )}

      {/* Trip Types Dropdown */}
      {showTripTypes && (
        <div className="cu-select-wrap">
          <select
            value={activeTripType}
            onChange={(e) => {
              setInternalTripType(e.target.value);
              onTripTypeChange?.(e.target.value);
            }}
            className={selectClass}
          >
            <option value="All Trip Types">All Trip Types</option>
            <option value="LOGIN">Login (Pickup)</option>
            <option value="LOGOUT">Logout (Drop)</option>
          </select>
          <ChevronDown size={14} className="cu-select-chevron" />
        </div>
      )}

      {/* Exception Types Dropdown */}
      {showExceptionTypes && (
        <div className="cu-select-wrap">
          <select
            value={activeExceptionType}
            onChange={(e) => {
              setInternalExceptionType(e.target.value);
              onExceptionTypeChange?.(e.target.value);
            }}
            className={selectClass}
          >
            <option value="All Exception Types">All Exception Types</option>
            <option value="Delayed Pickups">Delayed Pickups</option>
            <option value="Unassigned Trips">Unassigned Trips</option>
            <option value="GPS Stale">GPS Stale (&gt;5m)</option>
            <option value="Route Deviations">Route Deviations</option>
            <option value="Safety Alerts">Safety Alerts</option>
          </select>
          <ChevronDown size={14} className="cu-select-chevron" />
        </div>
      )}

      {showRefresh && (
        <Button size="sm" onClick={handleRefresh} leftIcon={<RefreshCw size={12} className={isRefreshing ? 'spin' : ''} />}>
          Refresh
        </Button>
      )}
    </div>
  );
};
