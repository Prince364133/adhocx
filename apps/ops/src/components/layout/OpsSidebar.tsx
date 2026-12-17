'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  ExternalLink,
  Headphones,
  LayoutDashboard,
  MapPin,
  Radio,
  RefreshCw,
  Route,
  ShieldAlert,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react';
import { opsApi } from '../../lib/api/opsClient';
import { CorporateTenantOption } from '../../lib/api/opsTypes';

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
  badge?: string;
  badgeColor?: string;
}

type SidebarPanel = 'operations' | 'company';

type CompanyNavKey = 'routes' | 'map' | 'employees';

interface CompanySubNavItem {
  key: CompanyNavKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ReactNode;
  featured?: boolean;
}

const COMPANY_STORAGE_KEY = 'adhocx_ops_selected_tenant';

const NAV_ITEMS: NavItem[] = [
  {
    href: '/',
    label: 'Company Hub',
    icon: <Building2 size={18} />,
  },
];

const OPERATIONS_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Command Dashboard',
    icon: <LayoutDashboard size={18} />,
  },
  {
    href: '/live',
    label: 'Live Operations',
    icon: <Radio size={18} />,
    badge: 'LIVE',
  },
  {
    href: '/safety/cockpit',
    label: 'SOS Cockpit',
    icon: <ShieldAlert size={18} />,
    badgeColor: '#DC2626',
  },
  {
    href: '/employee-support',
    label: 'Support',
    icon: <Headphones size={18} />,
  },
  {
    href: '/assignments',
    label: 'Assignments',
    icon: <Truck size={18} />,
  },
  {
    href: '/manual-dispatch',
    label: 'Manual Dispatch',
    icon: <UserCheck size={18} />,
  },
  {
    href: '/test-optimization',
    label: 'Test Optimization',
    icon: <Route size={18} />,
    badge: 'LAB',
    badgeColor: '#16A34A',
  },
];

const COMPANY_SUB_ITEMS: CompanySubNavItem[] = [
  {
    key: 'routes',
    label: 'Routes & Trips',
    shortLabel: 'Routes',
    description: 'Scoped routes & manifests',
    icon: <Route size={16} />,
  },
  {
    key: 'map',
    label: 'Fleet Live Map',
    shortLabel: 'Live Map',
    description: 'Real-time vehicle tracking',
    icon: <MapPin size={16} />,
  },
  {
    key: 'employees',
    label: 'Employees',
    shortLabel: 'Employees',
    description: 'Commuters & office hubs',
    icon: <Users size={16} />,
  },
];

function isCompanyWorkspacePath(pathname: string): boolean {
  return (
    pathname === '/routes' ||
    pathname.startsWith('/routes/') ||
    pathname === '/map' ||
    pathname.startsWith('/map/') ||
    pathname === '/employees' ||
    pathname.startsWith('/employees/') ||
    pathname === '/planner' ||
    pathname.startsWith('/planner/')
  );
}

function resolveSidebarPanel(pathname: string): SidebarPanel {
  if (isCompanyWorkspacePath(pathname)) return 'company';
  return 'operations';
}

function resolveCompanyNavKey(pathname: string): CompanyNavKey {
  if (pathname === '/map' || pathname.startsWith('/map/')) return 'map';
  if (pathname === '/employees' || pathname.startsWith('/employees/')) return 'employees';
  return 'routes';
}

function readStoredTenantId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const urlTenant = new URLSearchParams(window.location.search).get('tenantId')?.trim();
    if (urlTenant) return urlTenant;
    return localStorage.getItem(COMPANY_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export const OpsSidebar: React.FC = () => {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [sidebarPanel, setSidebarPanel] = useState<SidebarPanel>(() =>
    resolveSidebarPanel(pathname),
  );
  const [activeCompanyKey, setActiveCompanyKey] = useState<CompanyNavKey>(() =>
    resolveCompanyNavKey(pathname),
  );
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [companyInfo, setCompanyInfo] = useState<CorporateTenantOption | null>(null);
  const [routesRefreshing, setRoutesRefreshing] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const isCollapsed = !isHovered;

  useEffect(() => {
    const syncRouteAndTenant = () => {
      setSidebarPanel(resolveSidebarPanel(pathname));
      if (isCompanyWorkspacePath(pathname)) {
        setActiveCompanyKey(resolveCompanyNavKey(pathname));
      }
      setSelectedTenantId(readStoredTenantId());
    };

    syncRouteAndTenant();
    window.addEventListener('adhocx:ops-tenant-changed', syncRouteAndTenant);
    window.addEventListener('popstate', syncRouteAndTenant);
    return () => {
      window.removeEventListener('adhocx:ops-tenant-changed', syncRouteAndTenant);
      window.removeEventListener('popstate', syncRouteAndTenant);
    };
  }, [pathname]);

  useEffect(() => {
    const handleRoutesLoading = (event: Event) => {
      const detail = (event as CustomEvent<{ loading?: boolean }>).detail;
      if (typeof detail?.loading === 'boolean') {
        setRoutesRefreshing(detail.loading);
      }
    };
    window.addEventListener('adhocx:ops-routes-loading', handleRoutesLoading);
    return () => window.removeEventListener('adhocx:ops-routes-loading', handleRoutesLoading);
  }, []);

  useEffect(() => {
    if (sidebarPanel !== 'company' || !selectedTenantId) {
      if (!selectedTenantId) setCompanyInfo(null);
      return;
    }

    let cancelled = false;
    void opsApi
      .getTenant(selectedTenantId)
      .then((res) => {
        if (!cancelled) setCompanyInfo(res);
      })
      .catch(() => {
        if (!cancelled) setCompanyInfo(null);
      });

    return () => {
      cancelled = true;
    };
  }, [sidebarPanel, selectedTenantId]);

  const activeCompanyItem =
    COMPANY_SUB_ITEMS.find((item) => item.key === activeCompanyKey) ?? COMPANY_SUB_ITEMS[0];

  const getCompanyItemHref = (key: CompanyNavKey): string => {
    const tenantQuery = selectedTenantId
      ? `tenantId=${encodeURIComponent(selectedTenantId)}`
      : '';
    switch (key) {
      case 'map':
        return tenantQuery ? `/map?${tenantQuery}` : '/map';
      case 'employees':
        return tenantQuery ? `/employees?${tenantQuery}` : '/employees';
      case 'routes':
      default:
        return tenantQuery ? `/routes?${tenantQuery}` : '/routes';
    }
  };

  const handleCompanyRefresh = () => {
    if (pathname === '/routes') {
      setRoutesRefreshing(true);
      window.dispatchEvent(new CustomEvent('adhocx:ops-routes-refresh'));
      return;
    }
    setRoutesRefreshing(true);
    router.refresh();
    window.setTimeout(() => setRoutesRefreshing(false), 450);
  };

  const renderNavItem = (item: NavItem) => {
    const isActive =
      pathname === item.href ||
      (item.href !== '/' && pathname.startsWith(`${item.href}/`));

    const isItemHovered = hoveredKey === `op:${item.href}`;

    if (isCollapsed) {
      return (
        <Link
          key={item.href}
          href={item.href}
          title={item.label}
          aria-label={item.label}
          aria-current={isActive ? 'page' : undefined}
          onMouseEnter={() => setHoveredKey(`op:${item.href}`)}
          onMouseLeave={() => setHoveredKey((prev) => (prev === `op:${item.href}` ? null : prev))}
          style={{
            width: '40px',
            height: '38px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 'var(--radius-md, 8px)',
            textDecoration: 'none',
            color: isActive ? '#FFFFFF' : 'var(--brand-blue-500, #5728B2)',
            backgroundColor: isActive
              ? 'var(--brand-blue-500, #5728B2)'
              : isItemHovered
                ? 'var(--bg-surface-hover)'
                : 'transparent',
            transition: 'all 0.15s ease-in-out',
          }}
        >
          {item.icon}
        </Link>
      );
    }

    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? 'page' : undefined}
        onMouseEnter={() => setHoveredKey(`op:${item.href}`)}
        onMouseLeave={() => setHoveredKey((prev) => (prev === `op:${item.href}` ? null : prev))}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          borderRadius: 'var(--radius-md, 8px)',
          textDecoration: 'none',
          fontSize: '13px',
          fontWeight: isActive ? 600 : 500,
          color: isActive ? '#FFFFFF' : 'var(--text-secondary)',
          backgroundColor: isActive
            ? 'var(--brand-blue-500, #5728B2)'
            : isItemHovered
              ? 'var(--bg-surface-hover)'
              : 'transparent',
          transition: 'all 0.15s ease-in-out',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <span
            style={{
              color: isActive ? '#FFFFFF' : 'var(--brand-blue-500, #5728B2)',
              display: 'flex',
              flexShrink: 0,
            }}
          >
            {item.icon}
          </span>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {item.label}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          {item.badge && (
            <span
              style={{
                fontSize: '10px',
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: 'var(--radius-pill)',
                backgroundColor: item.badgeColor
                  ? `rgba(${item.badgeColor === '#DC2626' ? '220, 38, 38' : '22, 163, 74'}, 0.15)`
                  : isActive
                    ? 'rgba(255, 255, 255, 0.25)'
                    : 'var(--bg-surface-muted)',
                color: item.badgeColor || (isActive ? '#FFFFFF' : 'var(--text-secondary)'),
              }}
            >
              {item.badge}
            </span>
          )}
        </div>
      </Link>
    );
  };

  const isCompanyItemHovered = (key: string) => hoveredKey === key;

  const renderCompanySubItem = (item: CompanySubNavItem) => {
    const isActive = activeCompanyKey === item.key;
    const isItemHovered = isCompanyItemHovered(`company:${item.key}`);
    const href = getCompanyItemHref(item.key);

    if (isCollapsed) {
      return (
        <Link
          key={item.key}
          href={href}
          title={`${item.label} — ${item.description}`}
          aria-label={item.label}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => setActiveCompanyKey(item.key)}
          onMouseEnter={() => setHoveredKey(`company:${item.key}`)}
          onMouseLeave={() => setHoveredKey((prev) => (prev === `company:${item.key}` ? null : prev))}
          style={{
            width: '40px',
            height: '38px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '9px',
            textDecoration: 'none',
            border: isActive
              ? '1px solid transparent'
              : item.featured
                ? '1px solid var(--color-info-border, rgba(87, 40, 178, 0.28))'
                : '1px solid transparent',
            background: isActive
              ? 'linear-gradient(135deg, #6232C4 0%, #5728B2 100%)'
              : item.featured
                ? isItemHovered
                  ? 'rgba(87, 40, 178, 0.16)'
                  : 'var(--brand-primary-subtle)'
                : isItemHovered
                  ? 'var(--bg-surface-hover)'
                  : 'transparent',
            color: isActive ? '#FFFFFF' : 'var(--brand-blue-500, #5728B2)',
            boxShadow: isActive ? '0 4px 10px -3px rgba(87, 40, 178, 0.35)' : 'none',
            transition: 'all 0.15s ease-in-out',
          }}
        >
          {item.icon}
        </Link>
      );
    }

    return (
      <Link
        key={item.key}
        href={href}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => setActiveCompanyKey(item.key)}
        onMouseEnter={() => setHoveredKey(`company:${item.key}`)}
        onMouseLeave={() => setHoveredKey((prev) => (prev === `company:${item.key}` ? null : prev))}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '7px 9px',
          borderRadius: '9px',
          textDecoration: 'none',
          border: isActive
            ? '1px solid transparent'
            : item.featured
              ? '1px solid var(--color-info-border, rgba(87, 40, 178, 0.24))'
              : '1px solid transparent',
          background: isActive
            ? 'linear-gradient(135deg, #6232C4 0%, #5728B2 100%)'
            : item.featured
              ? isItemHovered
                ? 'rgba(87, 40, 178, 0.14)'
                : 'var(--brand-primary-subtle)'
              : isItemHovered
                ? 'var(--bg-surface-hover)'
                : 'transparent',
          color: isActive ? '#FFFFFF' : 'var(--text-secondary)',
          boxShadow: isActive ? '0 4px 12px -4px rgba(87, 40, 178, 0.35)' : 'none',
          transition: 'all 0.15s ease-in-out',
        }}
      >
        <span
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '7px',
            backgroundColor: isActive
              ? 'rgba(255, 255, 255, 0.18)'
              : item.featured
                ? 'var(--bg-surface)'
                : 'var(--brand-primary-subtle)',
            color: isActive ? '#FFFFFF' : 'var(--brand-blue-500, #5728B2)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            transition: 'background-color 0.15s ease-in-out, color 0.15s ease-in-out',
          }}
        >
          {item.icon}
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontSize: '12.5px',
              fontWeight: 600,
              lineHeight: 1.25,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              color: isActive
                ? '#FFFFFF'
                : item.featured
                  ? 'var(--brand-blue-500, #5728B2)'
                  : 'var(--text-primary)',
            }}
          >
            {item.label}
          </div>
          <div
            style={{
              fontSize: '10.5px',
              lineHeight: 1.25,
              marginTop: '1px',
              color: isActive ? 'rgba(255, 255, 255, 0.85)' : 'var(--text-secondary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {item.description}
          </div>
        </div>
      </Link>
    );
  };

  return (
    <aside
      aria-label="Operations Navigation Sidebar"
      className={`ops-sidebar ${isHovered ? 'is-expanded' : ''}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        setHoveredKey(null);
      }}
    >
      {/* Navigation Links */}
      <div className="ops-sidebar-scroll">
        {sidebarPanel === 'company' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isCollapsed ? '10px' : '12px' }}>
            {/* Compact Top Row: Back to Company Hub */}
            {!isCollapsed && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  paddingBottom: '10px',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <Link
                  href="/"
                  onClick={() => setSidebarPanel('operations')}
                  onMouseEnter={() => setHoveredKey('company:back')}
                  onMouseLeave={() => setHoveredKey((prev) => (prev === 'company:back' ? null : prev))}
                  aria-label="Back to Company Hub"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '5px 8px',
                    borderRadius: '8px',
                    border: `1px solid ${hoveredKey === 'company:back' ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                    backgroundColor:
                      hoveredKey === 'company:back' ? 'var(--bg-surface-hover)' : 'var(--bg-surface-muted)',
                    color: 'var(--text-primary)',
                    textDecoration: 'none',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    letterSpacing: '-0.01em',
                    transition: 'all 0.15s ease-in-out',
                  }}
                >
                  <ArrowLeft
                    size={13}
                    style={{
                      color: 'var(--text-secondary)',
                      flexShrink: 0,
                      transform: hoveredKey === 'company:back' ? 'translateX(-2px)' : 'translateX(0)',
                      transition: 'transform 0.15s ease-in-out',
                    }}
                  />
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Company Hub
                  </span>
                </Link>
              </div>
            )}

            {isCollapsed && (
              <Link
                href="/"
                onClick={() => setSidebarPanel('operations')}
                title="Back to Company Hub"
                aria-label="Back to Company Hub"
                style={{
                  width: '40px',
                  height: '36px',
                  margin: '0 auto',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface-muted)',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textDecoration: 'none',
                }}
              >
                <ArrowLeft size={15} />
              </Link>
            )}

            {/* Active Company Context Header (No truncation, inline quick sync) */}
            {isCollapsed ? (
              <button
                type="button"
                onClick={handleCompanyRefresh}
                disabled={routesRefreshing}
                title={`${companyInfo?.name || 'Selected Company'} — Sync latest route feed`}
                aria-label="Sync latest route feed"
                style={{
                  width: '40px',
                  height: '38px',
                  margin: '0 auto',
                  borderRadius: '9px',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--brand-primary-subtle)',
                  color: 'var(--brand-blue-500, #5728B2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: routesRefreshing ? 'wait' : 'pointer',
                }}
              >
                <RefreshCw
                  size={15}
                  style={{
                    transform: routesRefreshing ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 0.4s ease',
                  }}
                />
              </button>
            ) : (
              <div
                style={{
                  padding: '10px',
                  borderRadius: '10px',
                  background: 'linear-gradient(135deg, var(--brand-primary-subtle) 0%, var(--bg-surface-muted) 100%)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                  <span
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      boxShadow: 'var(--shadow-sm)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--brand-blue-500, #5728B2)',
                      flexShrink: 0,
                    }}
                  >
                    <Building2 size={16} />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      title={companyInfo?.name || 'Selected Company'}
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        lineHeight: 1.25,
                        letterSpacing: '-0.01em',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {companyInfo?.name || 'Selected Company'}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        marginTop: '3px',
                        flexWrap: 'wrap',
                      }}
                    >
                      {companyInfo?.code && (
                        <span
                          className="code-tag"
                          style={{ fontSize: '10px', padding: '1px 5px', lineHeight: 1.2 }}
                        >
                          {companyInfo.code}
                        </span>
                      )}
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: '5px',
                            height: '5px',
                            borderRadius: 'var(--radius-pill)',
                            backgroundColor: 'var(--brand-blue-500, #5728B2)',
                            flexShrink: 0,
                          }}
                        />
                        {activeCompanyItem.shortLabel}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCompanyRefresh}
                    disabled={routesRefreshing}
                    title="Sync latest route feed"
                    aria-label="Sync latest route feed"
                    onMouseEnter={() => setHoveredKey('company:refresh')}
                    onMouseLeave={() =>
                      setHoveredKey((prev) => (prev === 'company:refresh' ? null : prev))
                    }
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '7px',
                      border: `1px solid ${hoveredKey === 'company:refresh' ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
                      backgroundColor:
                        hoveredKey === 'company:refresh' ? 'var(--bg-surface-hover)' : 'var(--bg-surface)',
                      color: 'var(--text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: routesRefreshing ? 'wait' : 'pointer',
                      opacity: routesRefreshing ? 0.7 : 1,
                      flexShrink: 0,
                      transition: 'all 0.15s ease-in-out',
                    }}
                  >
                    <RefreshCw
                      size={13}
                      style={{
                        transform: routesRefreshing ? 'rotate(180deg)' : 'rotate(0deg)',
                        transition: 'transform 0.4s ease',
                      }}
                    />
                  </button>
                </div>
              </div>
            )}

            {/* Company Routes & Tools */}
            <div>
              {!isCollapsed && (
                <div
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 700,
                    color: 'var(--text-muted)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.07em',
                    padding: '0 4px',
                    marginBottom: '6px',
                  }}
                >
                  COMPANY WORKSPACE
                </div>
              )}
              <nav aria-label="Company Routes navigation" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {COMPANY_SUB_ITEMS.map(renderCompanySubItem)}
              </nav>
            </div>
          </div>
        ) : (
          <>
            {!isCollapsed && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 8px 8px',
                  marginBottom: '6px',
                }}
              >
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--text-muted)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    whiteSpace: 'nowrap',
                  }}
                >
                  CORPORATE OPERATIONS
                </span>
              </div>
            )}

            <nav style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '16px' }}>
              {OPERATIONS_ITEMS.map(renderNavItem)}
            </nav>

            {!isCollapsed && (
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  padding: '0 8px',
                  marginBottom: '8px',
                }}
              >
                TACTICAL AIR-TRAFFIC
              </div>
            )}

            <nav style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {NAV_ITEMS.map(renderNavItem)}
            </nav>
          </>
        )}
      </div>

      {/* Bottom Switcher: Jump to Super Admin Finance/Governance (only when configured) */}
      {process.env.NEXT_PUBLIC_ADMIN_URL?.trim() && !isCollapsed && (
        <div
          style={{
            padding: 'var(--space-3, 12px)',
            borderTop: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface-muted)',
          }}
        >
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>
            GOVERNANCE &amp; FINANCE
          </div>
          <a
            href={process.env.NEXT_PUBLIC_ADMIN_URL.trim()}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 10px',
              borderRadius: 'var(--radius-md, 8px)',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontSize: '12px',
              fontWeight: 500,
              transition: 'border-color 0.15s ease',
            }}
          >
            <span>Super Admin Portal</span>
            <ExternalLink size={14} />
          </a>
        </div>
      )}

    </aside>
  );
};
