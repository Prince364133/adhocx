'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, Check, CheckCheck, Copy, ExternalLink, Menu, Moon, RefreshCw, Sun } from 'lucide-react';
import type { FleetAuthUserDto, FleetNotificationDto } from '@adhocx/contracts';
import { fleetApi } from '../../lib/api/client';
import { clearFleetSession, getFleetToken, getStoredFleetUser, setFleetSession } from '../../lib/auth/session';
import { Sidebar } from './Sidebar';
import { ConfirmDialog, ErrorState } from '../common/StatePrimitives';
import { DashboardSkeleton } from '../common/Skeletons';
import { DateRangeFilterCard } from '../common/DateRangeFilterCard';
import {
  FleetDashboardFilterProvider,
  FleetPeriodPreset,
  useFleetDashboardFilter,
} from '../common/FleetDashboardFilterContext';

const FLEET_DASHBOARD_PERIOD_OPTIONS: {
  value: FleetPeriodPreset;
  label: string;
}[] = [
  { value: 'DEFAULT', label: 'Last 30 Days' },
  { value: 'TODAY', label: 'Today' },
  { value: 'YESTERDAY', label: 'Yesterday' },
  { value: 'THIS_WEEK', label: 'This Week' },
  { value: 'THIS_MONTH', label: 'This Month' },
  { value: 'CUSTOM', label: 'Custom Range' },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/drivers': 'Driver Management',
  '/live-operations': 'Live Operations',
  '/earnings': 'Earnings & Payouts',
  '/incentives': 'Driver Incentives',
  '/shifts': 'Shift & Ride Management',
  '/support': 'Support Center',
  '/account': 'Account',
  '/notifications': 'Notifications',
};

export const FleetShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <FleetDashboardFilterProvider>
    <FleetShellInner>{children}</FleetShellInner>
  </FleetDashboardFilterProvider>
);

const FleetShellInner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { periodState, setPeriodPreset, setCustomPeriodRange } =
    useFleetDashboardFilter();
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === '/login';

  const [user, setUser] = useState<FleetAuthUserDto | null>(null);
  const [verifying, setVerifying] = useState(!isLoginPage);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Fleet code copy toast & theme
  const [copiedCode, setCopiedCode] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const isDashboardPage = pathname === '/dashboard' || pathname.startsWith('/dashboard/');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem('adhocx_fleet_theme');
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const initial: 'light' | 'dark' =
      saved === 'dark' || saved === 'light' ? saved : prefersDark ? 'dark' : 'light';
    setTheme(initial);
    document.documentElement.setAttribute('data-theme', initial);
  }, []);

  const toggleTheme = () => {
    const next: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('adhocx_fleet_theme', next);
      document.documentElement.setAttribute('data-theme', next);
    }
  };

  // Notification popover state
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifItems, setNotifItems] = useState<FleetNotificationDto[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const refreshUnreadCount = useCallback(async () => {
    if (!getFleetToken()) return;
    try {
      const res = await fleetApi.listNotifications({ unreadOnly: true, limit: 1 });
      setUnreadNotifications(res.unreadCount || 0);
    } catch {
      // Non-blocking badge refresh
    }
  }, []);

  const loadPopoverNotifications = useCallback(async () => {
    setNotifLoading(true);
    try {
      const res = await fleetApi.listNotifications({ page: 1, limit: 20 });
      setNotifItems(res.items || []);
      setUnreadNotifications(res.unreadCount || 0);
    } catch {
      // Non-blocking popover load
    } finally {
      setNotifLoading(false);
    }
  }, []);

  const verifySession = useCallback(async () => {
    const token = getFleetToken();
    if (!token) {
      clearFleetSession();
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
      return;
    }
    try {
      setAuthError(null);
      const me = await fleetApi.getMe();
      setFleetSession(token, me);
      setUser(me);
      setVerifying(false);
      void refreshUnreadCount();
    } catch (err: unknown) {
      setVerifying(false);
      setAuthError(err instanceof Error ? err.message : 'Unable to verify fleet session.');
    }
  }, [pathname, refreshUnreadCount, router]);

  useEffect(() => {
    if (isLoginPage) {
      setVerifying(false);
      return;
    }
    setUser(getStoredFleetUser());
    void verifySession();
  }, [isLoginPage, verifySession]);

  useEffect(() => {
    if (typeof window === 'undefined' || isLoginPage) return;
    const onUpdated = () => {
      void refreshUnreadCount();
      if (notifOpen) void loadPopoverNotifications();
    };
    window.addEventListener('fleet:notifications-updated', onUpdated);
    return () => window.removeEventListener('fleet:notifications-updated', onUpdated);
  }, [isLoginPage, loadPopoverNotifications, notifOpen, refreshUnreadCount]);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const handleCopyHeaderCode = async () => {
    if (!user?.fleetCode) return;
    try {
      await navigator.clipboard.writeText(user.fleetCode);
    } catch {
      // Fallback ignored in restricted environments
    }
    setCopiedCode(true);
    showToast('Fleet Code copied');
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleToggleNotifPopover = () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) {
      void loadPopoverNotifications();
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await fleetApi.markNotificationRead(id);
      setNotifItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadNotifications((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await fleetApi.markAllNotificationsRead();
      setNotifItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadNotifications(0);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenNotification = async (n: FleetNotificationDto) => {
    if (!n.isRead) {
      void handleMarkRead(n.id);
    }
    setNotifOpen(false);
    if (n.actionUrl && n.actionUrl.startsWith('/')) {
      router.push(n.actionUrl);
    }
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await fleetApi.logout().catch(() => {});
    } finally {
      clearFleetSession();
      setLoggingOut(false);
      setShowLogoutConfirm(false);
      router.replace('/login');
    }
  };

  if (isLoginPage) {
    return <>{children}</>;
  }

  const pageTitle =
    Object.entries(ROUTE_TITLES).find(([prefix]) => pathname.startsWith(prefix))?.[1] ||
    'Fleet Portal';

  const badgeText = unreadNotifications > 99 ? '99+' : String(unreadNotifications);

  return (
    <div className="fleet-layout">
      <Sidebar
        fleetName={user?.fleetName}
        userRole={user?.role}
        permissions={user?.permissions}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onRequestLogout={() => {
          setMobileMenuOpen(false);
          setShowLogoutConfirm(true);
        }}
      />
      <div className="fleet-main">
        <header className="fleet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="fleet-mobile-menu-btn"
            >
              <Menu size={17} />
            </button>
            <h1
              style={{
                margin: 0,
                fontSize: '1rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {pageTitle}
            </h1>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0, flexWrap: 'wrap' }}>
            {isDashboardPage && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                <DateRangeFilterCard
                  compact
                  showCalendarIcon
                  options={FLEET_DASHBOARD_PERIOD_OPTIONS}
                  value={periodState.period}
                  customValue="CUSTOM"
                  startDate={periodState.fromDate || undefined}
                  endDate={periodState.toDate || undefined}
                  onSelectPreset={setPeriodPreset}
                  onApplyCustomRange={setCustomPeriodRange}
                  ariaLabel="Filter Fleet Dashboard by date range"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(new Event('fleet:dashboard-refresh'));
                    }
                  }}
                  className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                >
                  <RefreshCw size={13} />
                  <span>Refresh</span>
                </button>
              </div>
            )}

            {user && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.25rem 0.55rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-muted)',
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }} className="fleet-hide-xs">
                  {user.fullName}
                </span>
                <span style={{ color: 'var(--border-strong)' }}>·</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '9999px',
                      background: 'var(--color-success)',
                    }}
                  />
                  <strong style={{ color: 'var(--brand-primary)', letterSpacing: '0.02em' }}>
                    {user.fleetCode}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={handleCopyHeaderCode}
                  aria-label="Copy Fleet Code"
                  title="Copy Fleet Code"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '22px',
                    height: '22px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                    color: copiedCode ? 'var(--color-success)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {copiedCode ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="fleet-btn fleet-btn-sm fleet-btn-secondary"
              style={{ borderRadius: '9999px', padding: '0 0.5rem' }}
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>

            <div ref={notifRef} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={handleToggleNotifPopover}
                aria-label={`Notifications (${unreadNotifications} unread)`}
                aria-expanded={notifOpen}
                className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                style={{ borderRadius: '9999px', padding: '0 0.65rem', gap: '0.35rem' }}
              >
                <Bell size={14} />
                {unreadNotifications > 0 && (
                  <span
                    style={{
                      padding: '0.05rem 0.38rem',
                      borderRadius: '9999px',
                      background: 'var(--brand-primary)',
                      color: '#ffffff',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                    }}
                  >
                    {badgeText}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Notifications"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 8px)',
                    width: 'min(380px, calc(100vw - 1.5rem))',
                    maxHeight: '440px',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '10px',
                    boxShadow: 'var(--shadow-md)',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    zIndex: 70,
                  }}
                >
                  <div
                    style={{
                      padding: '0.7rem 0.85rem',
                      borderBottom: '1px solid var(--border-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <strong style={{ fontSize: '0.86rem' }}>Notifications</strong>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        ({unreadNotifications} unread)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      disabled={markingAll || unreadNotifications === 0}
                      className="fleet-btn fleet-btn-sm fleet-btn-ghost"
                      style={{ fontSize: '0.74rem' }}
                    >
                      <CheckCheck size={13} />
                      <span>{markingAll ? 'Marking...' : 'Mark all read'}</span>
                    </button>
                  </div>

                  <div style={{ flex: 1, overflowY: 'auto', padding: '0.4rem' }}>
                    {notifLoading ? (
                      <div style={{ padding: '1.25rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        Loading notifications...
                      </div>
                    ) : notifItems.length === 0 ? (
                      <div style={{ padding: '1.5rem 1rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        You are all caught up. No notifications yet.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                        {notifItems.map((n) => (
                          <div
                            key={n.id}
                            style={{
                              padding: '0.6rem 0.7rem',
                              borderRadius: '8px',
                              background: n.isRead ? 'transparent' : 'var(--brand-primary-subtle)',
                              border: `1px solid ${n.isRead ? 'var(--border-subtle)' : 'rgba(87, 40, 178, 0.2)'}`,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.3rem',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                {n.title}
                              </span>
                              {!n.isRead && (
                                <span
                                  style={{
                                    width: '7px',
                                    height: '7px',
                                    borderRadius: '9999px',
                                    background: 'var(--brand-primary)',
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                            </div>
                            <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>{n.message}</div>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.5rem',
                                marginTop: '0.15rem',
                              }}
                            >
                              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                                {new Date(n.createdAt).toLocaleString()}
                              </span>
                              <div style={{ display: 'flex', gap: '0.3rem' }}>
                                {n.actionUrl && (
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenNotification(n)}
                                    className="fleet-btn fleet-btn-sm fleet-btn-ghost"
                                    style={{ height: '24px', fontSize: '0.72rem', padding: '0 0.45rem' }}
                                  >
                                    <span>Open</span>
                                    <ExternalLink size={11} />
                                  </button>
                                )}
                                {!n.isRead && (
                                  <button
                                    type="button"
                                    onClick={() => void handleMarkRead(n.id)}
                                    className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                                    style={{ height: '24px', fontSize: '0.72rem', padding: '0 0.45rem' }}
                                  >
                                    Mark read
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="fleet-content">
          {verifying ? (
            <DashboardSkeleton />
          ) : authError ? (
            <ErrorState message={authError} onRetry={() => { setVerifying(true); void verifySession(); }} />
          ) : (
            children
          )}
        </main>
      </div>

      {toastMessage && (
        <div role="status" aria-live="polite" className="fleet-toast">
          <Check size={14} color="#4ADE80" />
          <span>{toastMessage}</span>
        </div>
      )}

      <ConfirmDialog
        isOpen={showLogoutConfirm}
        title="Sign Out of AdhocX Fleet?"
        description="You will be signed out of your current fleet administrator session."
        confirmLabel="Sign Out"
        danger
        isLoading={loggingOut}
        onConfirm={handleConfirmLogout}
        onClose={() => setShowLogoutConfirm(false)}
      />
    </div>
  );
};
