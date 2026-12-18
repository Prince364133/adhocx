'use client';

import React from 'react';
import { Search } from 'lucide-react';
import styles from './routes.module.css';

export interface OfficeFilterOption {
  id: string;
  name: string;
  code?: string;
}

export interface RoutesFilterBarProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  shiftDate: string;
  onShiftDateChange: (val: string) => void;
  direction: 'ALL' | 'LOGIN' | 'LOGOUT';
  onDirectionChange: (val: 'ALL' | 'LOGIN' | 'LOGOUT') => void;
  officeId: string;
  onOfficeChange: (val: string) => void;
  offices: OfficeFilterOption[];
  dispatchStatus: string;
  onDispatchStatusChange: (val: string) => void;
}

export const RoutesFilterBar: React.FC<RoutesFilterBarProps> = ({
  searchQuery,
  onSearchChange,
  shiftDate,
  onShiftDateChange,
  direction,
  onDirectionChange,
  officeId,
  onOfficeChange,
  offices,
  dispatchStatus,
  onDispatchStatusChange,
}) => {
  return (
    <div className={styles.filterBar}>
      <div className={styles.searchWrap}>
        <span className={styles.searchIcon} aria-hidden="true">
          <Search size={16} strokeWidth={1.6} />
        </span>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search route, employee, driver, plate"
          aria-label="Search routes"
          className={`${styles.input} ${styles.searchInput}`}
        />
      </div>

      <input
        type="date"
        value={shiftDate}
        onChange={(e) => onShiftDateChange(e.target.value)}
        aria-label="Filter by shift date"
        className={`${styles.input} ${styles.dateInput}`}
      />

      <select
        value={direction}
        onChange={(e) => onDirectionChange(e.target.value as 'ALL' | 'LOGIN' | 'LOGOUT')}
        aria-label="Filter by direction"
        className={styles.select}
      >
        <option value="ALL">All directions</option>
        <option value="LOGIN">Login</option>
        <option value="LOGOUT">Logout</option>
      </select>

      <select
        value={officeId}
        onChange={(e) => onOfficeChange(e.target.value)}
        aria-label="Filter by office"
        className={styles.select}
      >
        <option value="ALL">All offices</option>
        {offices.map((office) => (
          <option key={office.id} value={office.id}>
            {office.name}
          </option>
        ))}
      </select>

      <select
        value={dispatchStatus}
        onChange={(e) => onDispatchStatusChange(e.target.value)}
        aria-label="Filter by dispatch state"
        className={styles.select}
      >
        <option value="ALL">All dispatch states</option>
        <option value="PENDING">PENDING</option>
        <option value="SEARCHING">SEARCHING</option>
        <option value="OFFERED">OFFERED</option>
        <option value="RETRY_SCHEDULED">RETRY_SCHEDULED</option>
        <option value="DRIVER_ASSIGNED">DRIVER_ASSIGNED</option>
        <option value="NO_DRIVERS_FOUND">NO_DRIVERS_FOUND</option>
      </select>
    </div>
  );
};
