'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';

export type FleetPeriodPreset =
  | 'DEFAULT'
  | 'TODAY'
  | 'YESTERDAY'
  | 'THIS_WEEK'
  | 'THIS_MONTH'
  | 'CUSTOM';

export interface FleetDashboardPeriodState {
  period: FleetPeriodPreset;
  fromDate: string;
  toDate: string;
}

interface FleetDashboardFilterContextValue {
  periodState: FleetDashboardPeriodState;
  setPeriodPreset: (period: FleetPeriodPreset) => void;
  setCustomPeriodRange: (fromDate: string, toDate: string) => void;
  resetPeriod: () => void;
}

const DEFAULT_PERIOD_STATE: FleetDashboardPeriodState = {
  period: 'DEFAULT',
  fromDate: '',
  toDate: '',
};

const FleetDashboardFilterContext = createContext<FleetDashboardFilterContextValue | null>(
  null,
);

export const FleetDashboardFilterProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [periodState, setPeriodState] =
    useState<FleetDashboardPeriodState>(DEFAULT_PERIOD_STATE);

  const setPeriodPreset = useCallback((period: FleetPeriodPreset) => {
    setPeriodState((prev) => ({
      period,
      fromDate: period === 'CUSTOM' ? prev.fromDate : '',
      toDate: period === 'CUSTOM' ? prev.toDate : '',
    }));
  }, []);

  const setCustomPeriodRange = useCallback((fromDate: string, toDate: string) => {
    setPeriodState({
      period: 'CUSTOM',
      fromDate,
      toDate,
    });
  }, []);

  const resetPeriod = useCallback(() => {
    setPeriodState(DEFAULT_PERIOD_STATE);
  }, []);

  return (
    <FleetDashboardFilterContext.Provider
      value={{
        periodState,
        setPeriodPreset,
        setCustomPeriodRange,
        resetPeriod,
      }}
    >
      {children}
    </FleetDashboardFilterContext.Provider>
  );
};

export function useFleetDashboardFilter(): FleetDashboardFilterContextValue {
  const ctx = useContext(FleetDashboardFilterContext);
  const [fallbackState, setFallbackState] =
    useState<FleetDashboardPeriodState>(DEFAULT_PERIOD_STATE);

  const fallbackSetPreset = useCallback((period: FleetPeriodPreset) => {
    setFallbackState((prev) => ({
      period,
      fromDate: period === 'CUSTOM' ? prev.fromDate : '',
      toDate: period === 'CUSTOM' ? prev.toDate : '',
    }));
  }, []);

  const fallbackSetCustom = useCallback((fromDate: string, toDate: string) => {
    setFallbackState({ period: 'CUSTOM', fromDate, toDate });
  }, []);

  const fallbackReset = useCallback(() => {
    setFallbackState(DEFAULT_PERIOD_STATE);
  }, []);

  if (ctx) return ctx;

  return {
    periodState: fallbackState,
    setPeriodPreset: fallbackSetPreset,
    setCustomPeriodRange: fallbackSetCustom,
    resetPeriod: fallbackReset,
  };
}
