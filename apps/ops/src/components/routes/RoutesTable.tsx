'use client';

import React from 'react';
import { CorporateRouteItem, CorporateRoutesSummary } from '../../lib/api/opsTypes';
import { RoutesFilterBar, OfficeFilterOption } from './RoutesFilterBar';
import { RouteRow } from './RouteRow';
import styles from './routes.module.css';

export type RoutesStatusTab =
  | 'ALL'
  | 'PLANNED'
  | 'DISPATCHING'
  | 'ASSIGNED'
  | 'IN_TRANSIT'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'UNFULFILLED';

export interface RoutesTableProps {
  routes: CorporateRouteItem[];
  loading: boolean;
  summary: CorporateRoutesSummary;
  activeTab: RoutesStatusTab;
  onTabChange: (tab: RoutesStatusTab) => void;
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
  expandedRouteIds: Set<string>;
  onToggleExpand: (routeId: string) => void;
  retryingRouteId: string | null;
  onOpenRoute: (route: CorporateRouteItem) => void;
  onRetryDispatch: (routeId: string) => void;
  onAssignRoute: (route: CorporateRouteItem) => void;
  onReassignRoute: (route: CorporateRouteItem) => void;
  onEditRoute: (route: CorporateRouteItem) => void;
  onCancelRoute: (route: CorporateRouteItem) => void;
  onDeleteRoute: (route: CorporateRouteItem) => void;
  onOpenStopsDrawer: (route: CorporateRouteItem) => void;
  page: number;
  pageSize: number;
  filteredTotal: number;
  onPageChange: (nextPage: number) => void;
}

const TABS: Array<{ id: RoutesStatusTab; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'PLANNED', label: 'Planned' },
  { id: 'DISPATCHING', label: 'Dispatching' },
  { id: 'ASSIGNED', label: 'Assigned' },
  { id: 'IN_TRANSIT', label: 'In transit' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'CANCELLED', label: 'Cancelled' },
  { id: 'UNFULFILLED', label: 'Unfulfilled' },
];

export const RoutesTable: React.FC<RoutesTableProps> = ({
  routes,
  loading,
  summary,
  activeTab,
  onTabChange,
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
  expandedRouteIds,
  onToggleExpand,
  retryingRouteId,
  onOpenRoute,
  onRetryDispatch,
  onAssignRoute,
  onReassignRoute,
  onEditRoute,
  onCancelRoute,
  onDeleteRoute,
  onOpenStopsDrawer,
  page,
  pageSize,
  filteredTotal,
  onPageChange,
}) => {
  const getTabCount = (id: RoutesStatusTab): number => {
    if (id === 'ALL') return summary.total;
    if (id === 'UNFULFILLED') return summary.unfulfilled;
    return summary.byStatus[id] ?? 0;
  };

  const totalPages = Math.max(1, Math.ceil(filteredTotal / pageSize));
  const safePage = Math.min(page, totalPages);

  return (
    <section className={styles.mainPanel} aria-label="Routes list">
      {/* Status Tabs */}
      <div className={styles.tabsBar} role="tablist" aria-label="Route status tabs">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const isUnfulfilled = tab.id === 'UNFULFILLED';
          const activeClass = isActive
            ? isUnfulfilled
              ? styles.tabBtnActiveDanger
              : styles.tabBtnActive
            : '';

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`${styles.tabBtn} ${activeClass}`}
              onClick={() => onTabChange(tab.id)}
            >
              <span>{tab.label}</span>
              <span className={styles.tabCount}>{getTabCount(tab.id)}</span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <RoutesFilterBar
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
        shiftDate={shiftDate}
        onShiftDateChange={onShiftDateChange}
        direction={direction}
        onDirectionChange={onDirectionChange}
        officeId={officeId}
        onOfficeChange={onOfficeChange}
        offices={offices}
        dispatchStatus={dispatchStatus}
        onDispatchStatusChange={onDispatchStatusChange}
      />

      {/* Table */}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr className={styles.theadRow}>
              <th className={`${styles.th} ${styles.thChevron}`} aria-label="Expand stops" />
              <th className={styles.th}>Route</th>
              <th className={styles.th}>Shift</th>
              <th className={styles.th}>Vehicle</th>
              <th className={styles.th}>Passengers</th>
              <th className={styles.th}>Driver</th>
              <th className={styles.th}>Status</th>
              <th className={`${styles.th} ${styles.thActions}`} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className={styles.emptyState}>
                  Loading routes...
                </td>
              </tr>
            ) : routes.length === 0 ? (
              <tr>
                <td colSpan={8} className={styles.emptyState}>
                  No routes match these filters
                </td>
              </tr>
            ) : (
              routes.map((route) => (
                <RouteRow
                  key={route.id}
                  route={route}
                  isExpanded={expandedRouteIds.has(route.id)}
                  isRetrying={retryingRouteId === route.id}
                  onToggleExpand={() => onToggleExpand(route.id)}
                  onOpenRoute={onOpenRoute}
                  onRetryDispatch={onRetryDispatch}
                  onAssignRoute={onAssignRoute}
                  onReassignRoute={onReassignRoute}
                  onEditRoute={onEditRoute}
                  onCancelRoute={onCancelRoute}
                  onDeleteRoute={onDeleteRoute}
                  onOpenStopsDrawer={onOpenStopsDrawer}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className={styles.footer}>
        <span className={styles.tabular}>
          {routes.length} of {filteredTotal} {filteredTotal === 1 ? 'route' : 'routes'}
        </span>

        <div className={styles.pagination}>
          <span className={styles.tabular}>
            Page {safePage} of {totalPages}
          </span>
          {totalPages > 1 && (
            <>
              <button
                type="button"
                className={styles.btnSmall}
                disabled={safePage <= 1 || loading}
                onClick={() => onPageChange(safePage - 1)}
              >
                Prev
              </button>
              <button
                type="button"
                className={styles.btnSmall}
                disabled={safePage >= totalPages || loading}
                onClick={() => onPageChange(safePage + 1)}
              >
                Next
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
