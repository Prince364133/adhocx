'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, MoreHorizontal } from 'lucide-react';
import { CorporateRouteItem } from '../../lib/api/opsTypes';
import {
  canCancelRoute,
  canDeleteRoute,
  canEditRoute,
  canReassignRoute,
  isOfficeHubStop,
} from '../../lib/opsHelpers';
import styles from './routes.module.css';

export function getEffectiveDispatchStatus(route: CorporateRouteItem): string {
  if (route.dispatchStatus) return route.dispatchStatus;
  if (
    route.driverId ||
    route.status === 'ASSIGNED' ||
    route.status === 'IN_TRANSIT' ||
    route.status === 'COMPLETED'
  ) {
    return 'DRIVER_ASSIGNED';
  }
  return route.status === 'DISPATCHING' ? 'OFFERED' : 'PENDING';
}

export function isUnfulfilledRoute(route: CorporateRouteItem): boolean {
  return getEffectiveDispatchStatus(route) === 'NO_DRIVERS_FOUND' && !route.driverId;
}

function formatIstTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

function formatShiftDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

function formatVehicleCategory(cat?: string | null): string {
  if (!cat) return '—';
  const trimmed = cat.trim();
  const upper = trimmed.toUpperCase();
  if (upper.length <= 3) return upper;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

function formatDistanceKm(meters?: number | null): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) {
    return '— km';
  }
  return `${Number((meters / 1000).toFixed(1))} km`;
}

const STATUS_META: Record<
  CorporateRouteItem['status'],
  { label: string; dotColor: string }
> = {
  PLANNED: { label: 'Planned', dotColor: '#9ca3af' },
  DISPATCHING: { label: 'Dispatching', dotColor: '#f59e0b' },
  ASSIGNED: { label: 'Assigned', dotColor: '#3b82f6' },
  IN_TRANSIT: { label: 'In transit', dotColor: '#4f46e5' },
  COMPLETED: { label: 'Completed', dotColor: '#22c55e' },
  CANCELLED: { label: 'Cancelled', dotColor: '#9ca3af' },
};

export interface RouteRowProps {
  route: CorporateRouteItem;
  isExpanded: boolean;
  isRetrying: boolean;
  onToggleExpand: () => void;
  onOpenRoute: (route: CorporateRouteItem) => void;
  onRetryDispatch: (routeId: string) => void;
  onAssignRoute: (route: CorporateRouteItem) => void;
  onReassignRoute: (route: CorporateRouteItem) => void;
  onEditRoute: (route: CorporateRouteItem) => void;
  onCancelRoute: (route: CorporateRouteItem) => void;
  onDeleteRoute: (route: CorporateRouteItem) => void;
  onOpenStopsDrawer: (route: CorporateRouteItem) => void;
}

export const RouteRow: React.FC<RouteRowProps> = ({
  route,
  isExpanded,
  isRetrying,
  onToggleExpand,
  onOpenRoute,
  onRetryDispatch,
  onAssignRoute,
  onReassignRoute,
  onEditRoute,
  onCancelRoute,
  onDeleteRoute,
  onOpenStopsDrawer,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean } | null>(null);
  const kebabBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        kebabBtnRef.current &&
        !kebabBtnRef.current.contains(target)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMenuOpen(false);
    };
    const handleScroll = () => setMenuOpen(false);

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [menuOpen]);

  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = kebabBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const openUp = window.innerHeight - rect.bottom < 220;
      setMenuPos({
        top: openUp ? rect.top - 4 : rect.bottom + 4,
        left: Math.max(12, rect.right - 176),
        openUp,
      });
    }
    setMenuOpen(true);
  };

  const unfulfilled = isUnfulfilledRoute(route);
  const showDispatchBtn =
    !unfulfilled &&
    !route.driverId &&
    (route.status === 'PLANNED' || route.status === 'DISPATCHING');
  const stopCount = route.stops?.length ?? route._count?.stops ?? 0;
  const attempts = route.dispatchAttempts ?? 0;
  const statusMeta = STATUS_META[route.status] ?? {
    label: route.status,
    dotColor: '#9ca3af',
  };

  const allowReassign = canReassignRoute(route);
  const allowEdit = canEditRoute(route);
  const allowCancel = canCancelRoute(route);
  const allowDelete = canDeleteRoute(route);
  const showDivider = allowCancel || allowDelete;

  const stops = route.stops ?? [];

  return (
    <>
      <tr
        className={styles.row}
        onClick={() => onOpenRoute(route)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenRoute(route);
          }
        }}
      >
        <td
          className={styles.tdChevron}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand();
          }}
        >
          <button
            type="button"
            className={`${styles.chevronBtn} ${isExpanded ? styles.chevronExpanded : ''}`}
            aria-label={isExpanded ? 'Collapse stops' : 'Expand stops'}
            aria-expanded={isExpanded}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand();
            }}
          >
            <ChevronRight size={16} strokeWidth={1.6} />
          </button>
        </td>

        {/* Route */}
        <td className={styles.td}>
          <div className={`${styles.cellPrimaryBold} ${styles.tabular}`}>
            #{route.id.slice(0, 8)}
          </div>
          <div className={styles.cellMuted}>
            {route.direction === 'LOGOUT' ? 'Logout' : 'Login'} ·{' '}
            {route.office?.name || 'Office'}
          </div>
        </td>

        {/* Shift */}
        <td className={styles.td}>
          <div className={`${styles.cellPrimaryBold} ${styles.tabular}`}>
            {formatShiftDateShort(route.shiftDate)}, {route.shiftTime}
          </div>
          <div className={`${styles.cellMuted} ${styles.tabular}`}>
            {formatIstTime(route.targetPickup1Time)} –{' '}
            {formatIstTime(route.targetOfficeArrivalTime)}
          </div>
        </td>

        {/* Vehicle */}
        <td className={styles.td}>
          <div className={styles.cellPrimaryBold}>
            {formatVehicleCategory(route.vehicleCategory)}
          </div>
          <div className={`${styles.cellMuted} ${styles.tabular}`}>
            {formatDistanceKm(route.estDistanceMeters)}
          </div>
        </td>

        {/* Passengers */}
        <td className={styles.td}>
          <div className={`${styles.cellPrimaryBold} ${styles.tabular}`}>
            {route.assignedPassengerCount} / {route.maxCapacity}
          </div>
          <div className={`${styles.cellMuted} ${styles.tabular}`}>
            {stopCount} {stopCount === 1 ? 'stop' : 'stops'}
          </div>
        </td>

        {/* Driver */}
        <td className={styles.td}>
          {route.driver ? (
            <>
              <div className={styles.cellPrimaryBold}>{route.driver.fullName}</div>
              <div className={styles.cellMuted}>
                {route.vehicle?.registrationNumber || 'Vehicle assigned'}
              </div>
            </>
          ) : unfulfilled ? (
            <>
              <div className={styles.cellDanger}>Not found</div>
              <div className={`${styles.cellMuted} ${styles.tabular}`}>
                {attempts || 6} of 6 runs, 10 km
              </div>
            </>
          ) : (
            <>
              <div className={styles.cellMuted} style={{ fontSize: '13px', marginTop: 0 }}>
                Unassigned
              </div>
              {attempts > 0 && (
                <div className={`${styles.cellMuted} ${styles.tabular}`}>
                  {attempts} of 6 runs
                </div>
              )}
            </>
          )}
        </td>

        {/* Status */}
        <td className={styles.td}>
          <span className={styles.statusCell}>
            <span
              className={styles.statusDot}
              style={{ backgroundColor: statusMeta.dotColor }}
              aria-hidden="true"
            />
            <span>{statusMeta.label}</span>
          </span>
        </td>

        {/* Actions */}
        <td className={styles.tdActions} onClick={(e) => e.stopPropagation()}>
          <div className={styles.actionsGroup}>
            {unfulfilled && (
              <>
                <button
                  type="button"
                  className={styles.btnSmall}
                  disabled={isRetrying}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRetryDispatch(route.id);
                  }}
                >
                  {isRetrying ? 'Retrying...' : 'Retry'}
                </button>
                <button
                  type="button"
                  className={styles.btnSmall}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAssignRoute(route);
                  }}
                >
                  Assign
                </button>
              </>
            )}

            {showDispatchBtn && (
              <button
                type="button"
                className={styles.btnSmall}
                disabled={isRetrying}
                onClick={(e) => {
                  e.stopPropagation();
                  onRetryDispatch(route.id);
                }}
              >
                {isRetrying ? 'Scanning...' : 'Dispatch'}
              </button>
            )}

            <button
              ref={kebabBtnRef}
              type="button"
              className={styles.kebabBtn}
              aria-label="Route actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={toggleMenu}
            >
              <MoreHorizontal size={16} strokeWidth={1.6} />
            </button>

            {menuOpen && menuPos && (
              <div
                ref={menuRef}
                role="menu"
                className={styles.menu}
                style={{
                  position: 'fixed',
                  top: menuPos.openUp ? undefined : menuPos.top,
                  bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
                  left: menuPos.left,
                }}
              >
                {unfulfilled && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onAssignRoute(route);
                    }}
                  >
                    Assign driver
                  </button>
                )}
                {allowReassign && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onReassignRoute(route);
                    }}
                  >
                    Reassign driver
                  </button>
                )}
                {allowEdit && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onEditRoute(route);
                    }}
                  >
                    Edit route
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenRoute(route);
                  }}
                >
                  Open map
                </button>
                {showDivider && <div className={styles.menuDivider} />}
                {allowCancel && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onCancelRoute(route);
                    }}
                  >
                    Cancel route
                  </button>
                )}
                {allowDelete && (
                  <button
                    type="button"
                    role="menuitem"
                    className={`${styles.menuItem} ${styles.menuItemDanger}`}
                    onClick={() => {
                      setMenuOpen(false);
                      onDeleteRoute(route);
                    }}
                  >
                    Delete route
                  </button>
                )}
              </div>
            )}
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className={styles.expandedRow}>
          <td colSpan={8}>
            <div className={styles.stopsWrap}>
              <div className={styles.stopsHeader}>
                <span className={styles.stopsTitle}>
                  Stops manifest ({stops.length})
                </span>
                <button
                  type="button"
                  className={styles.btnSmall}
                  onClick={() => onOpenStopsDrawer(route)}
                >
                  Manage stops &amp; OTP
                </button>
              </div>

              {stops.length === 0 ? (
                <div className={styles.cellMuted}>
                  No stops loaded for this route. Open Stop Manifest to inspect details.
                </div>
              ) : (
                <div className={styles.stopsList}>
                  {stops.map((stop, index) => {
                    const isHub = isOfficeHubStop(stop);
                    const name = isHub
                      ? route.office?.name || 'Office hub'
                      : stop.employeeName ?? stop.employee?.fullName ?? 'Employee';
                    const phone = isHub
                      ? 'Office hub'
                      : stop.employeePhone ?? stop.employee?.phoneNumber ?? 'No phone';
                    return (
                      <div key={stop.id || index} className={styles.stopCard}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <span className={styles.stopSeq}>
                            {stop.stopSequence || index + 1}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div
                              className={styles.cellPrimary}
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {name}
                            </div>
                            <div className={`${styles.cellMuted} ${styles.tabular}`}>
                              {phone}
                              {stop.plannedEta ? ` · ${formatIstTime(stop.plannedEta)}` : ''}
                            </div>
                          </div>
                        </div>
                        <span className={styles.cellMuted} style={{ fontSize: 11, marginTop: 0 }}>
                          {stop.status}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
};
