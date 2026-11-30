'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  ChevronDown,
  ExternalLink,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Radio,
  RefreshCw,
  Route,
  Shield,
  ShieldAlert,
  Sparkles,
  Truck,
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
  children?: SafetySubNavItem[];
}

type SidebarPanel = 'operations' | 'company';

type CompanyNavKey = 'routes' | 'map' | 'manual' | 'employees' | 'optimizer';

interface SafetySubNavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

interface CompanySubNavItem {
  key: CompanyNavKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ReactNode;
  featured?: boolean;
}

const COMPANY_STORAGE_KEY = 'adhocx_ops_selected_tenant';
const SIDEBAR_WIDTH_STORAGE_KEY = 'adhocx_ops_sidebar_width';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'adhocx_ops_sidebar_collapsed';
const DEFAULT_SIDEBAR_WIDTH = 248;
const MIN_SIDEBAR_WIDTH = 216;
const MAX_SIDEBAR_WIDTH = 340;
const COLLAPSED_SIDEBAR_WIDTH = 68;

const NAV_ITEMS: NavItem[] = [
  {
    href: '/',
    label: 'Company Hub',
    icon: <Building2 size={18} />,
  },
];

const SAFETY_SUB_ITEMS: SafetySubNavItem[] = [
  {
    href: '/safety',
    label: 'Safety Overview',
    icon: <Shield size={16} />,
  },
  {
    href: '/safety/cockpit',
    label: 'SOS Cockpit',
    icon: <AlertTriangle size={16} />,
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
    href: '/drivers',
    label: 'Drivers',
    icon: <Users size={18} />,
  },
  {
    href: '/safety',
    label: 'Safety & Incidents',
    icon: <ShieldAlert size={18} />,
    badgeColor: '#DC2626',
    children: SAFETY_SUB_ITEMS,
  },
  {
    href: '/support',
    label: 'Support Tickets',
    icon: <LifeBuoy size={18} />,
  },
  {
    href: '/assignments',
    label: 'Assignments',
    icon: <Truck size={18} />,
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
    key: 'manual',
    label: 'Create Manual Route',
    shortLabel: 'Route Search',
    description: 'Custom cab & stop builder',
    icon: <Plus size={16} />,
  },
  {
    key: 'employees',
    label: 'Employees',
    shortLabel: 'Employees',
    description: 'Commuters & office hubs',
    icon: <Users size={16} />,
  },
  {
    key: 'optimizer',
    label: 'Open Route Optimizer',
    shortLabel: 'Optimizer',
    description: 'AI shift & fleet planner',
    icon: <Sparkles size={16} />,
    featured: true,
  },
];

function isSafetyPath(pathname: string): boolean {
  return pathname === '/safety' || pathname.startsWith('/safety/');
}

function isSafetyChildActive(pathname: string, childHref: string): boolean {
  if (childHref === '/safety/cockpit') {
    return pathname === '/safety/cockpit' || pathname.startsWith('/safety/cockpit/');
  }
  return (
    pathname === '/safety' ||
    (pathname.startsWith('/safety/') && !pathname.startsWith('/safety/cockpit'))
  );
}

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

function resolveCompanyNavKey(pathname: string, searchTab?: string): CompanyNavKey {
  if (pathname === '/map' || pathname.startsWith('/map/')) return 'map';
  if (pathname === '/employees' || pathname.startsWith('/employees/')) return 'employees';
  if (pathname === '/planner' || pathname.startsWith('/planner/')) {
    return searchTab === 'MANUAL' ? 'manual' : 'optimizer';
  }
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
  const [safetyOpen, setSafetyOpen] = useState<boolean>(() => isSafetyPath(pathname));
  const [activeCompanyKey, setActiveCompanyKey] = useState<CompanyNavKey>(() =>
    resolveCompanyNavKey(pathname),
  );
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [companyInfo, setCompanyInfo] = useState<CorporateTenantOption | null>(null);
  const [routesRefreshing, setRoutesRefreshing] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    try {
      const savedCollapsed = localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (savedCollapsed === 'true') setIsCollapsed(true);
      const savedWidth = Number(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
      if (Number.isFinite(savedWidth) && savedWidth >= MIN_SIDEBAR_WIDTH && savedWidth <= MAX_SIDEBAR_WIDTH) {
        setSidebarWidth(savedWidth);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const syncRouteAndTenant = () => {
      setSidebarPanel(resolveSidebarPanel(pathname));
      if (isSafetyPath(pathname)) {
        setSafetyOpen(true);
      }
      if (isCompanyWorkspacePath(pathname)) {
        const searchTab =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('tab')?.trim() || ''
            : '';
        setActiveCompanyKey(resolveCompanyNavKey(pathname, searchTab));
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

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (event: MouseEvent) => {
      if (!dragStartRef.current) return;
      const delta = event.clientX - dragStartRef.current.x;
      const next = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, dragStartRef.current.width + delta),
      );
      setSidebarWidth(next);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      dragStartRef.current = null;
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  useEffect(() => {
    if (isResizing) return;
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {}
  }, [sidebarWidth, isResizing]);

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const handleStartResize = (event: React.MouseEvent<HTMLDivElement>) => {
    if (isCollapsed) return;
    event.preventDefault();
    dragStartRef.current = { x: event.clientX, width: sidebarWidth };
    setIsResizing(true);
  };

  const activeCompanyItem =
    COMPANY_SUB_ITEMS.find((item) => item.key === activeCompanyKey) ?? COMPANY_SUB_ITEMS[0];

  const getCompanyItemHref = (key: CompanyNavKey): string => {
    const tenantQuery = selectedTenantId
      ? `tenantId=${encodeURIComponent(selectedTenantId)}`
      : '';
    switch (key) {
      case 'map':
        return tenantQuery ? `/map?${tenantQuery}` : '/map';
      case 'manual':
        return tenantQuery ? `/planner?${tenantQuery}&tab=MANUAL` : '/planner?tab=MANUAL';
      case 'employees':
        return tenantQuery ? `/employees?${tenantQuery}` : '/employees';
      case 'optimizer':
        return tenantQuery ? `/planner?${tenantQuery}` : '/planner';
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

  const renderCollapseButton = () => (
    <button
      type="button"
      onClick={toggleCollapsed}
      onMouseEnter={() => setHoveredKey('sidebar:collapse')}
      onMouseLeave={() => setHoveredKey((prev) => (prev === 'sidebar:collapse' ? null : prev))}
      aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      style={{
        width: '28px',
        height: '28px',
        borderRadius: '7px',
        border: '1px solid var(--border-subtle)',
        backgroundColor:
          hoveredKey === 'sidebar:collapse' ? 'var(--bg-surface-hover)' : 'var(--bg-surface)',
        color: 'var(--text-secondary)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        flexShrink: 0,
        transition: 'all 0.15s ease-in-out',
      }}
    >
      {isCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
    </button>
  );

  const renderNavItem = (item: NavItem) => {
    const isActive =
      pathname === item.href ||
      (item.href !== '/' && pathname.startsWith(`${item.href}/`));

    if (item.children) {
      if (isCollapsed) {
        return (
          <div key={item.href} style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'center' }}>
            <Link
              href={item.href}
              title={item.label}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setSafetyOpen(true)}
              onMouseEnter={() => setHoveredKey(`op:${item.href}`)}
              onMouseLeave={() => setHoveredKey((prev) => (prev === `op:${item.href}` ? null : prev))}
              style={{
                width: '40px',
                height: '38px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 'var(--radius-md, 8px)',
                textDecoration: 'none',
                color: isActive ? '#FFFFFF' : 'var(--brand-blue-500, #5728B2)',
                backgroundColor: isActive
                  ? 'var(--brand-blue-500, #5728B2)'
                  : hoveredKey === `op:${item.href}`
                    ? 'var(--bg-surface-hover)'
                    : 'transparent',
                transition: 'all 0.15s ease-in-out',
              }}
            >
              {item.icon}
            </Link>
            {safetyOpen &&
              item.children.map((child) => {
                const childActive = isSafetyChildActive(pathname, child.href);
                const isChildHovered = hoveredKey === `safety:${child.href}`;
                return (
                  <Link
                    key={child.href}
                    href={child.href}
                    title={child.label}
                    aria-label={child.label}
                    aria-current={childActive ? 'page' : undefined}
                    onMouseEnter={() => setHoveredKey(`safety:${child.href}`)}
                    onMouseLeave={() =>
                      setHoveredKey((prev) => (prev === `safety:${child.href}` ? null : prev))
                    }
                    style={{
                      width: '34px',
                      height: '32px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '7px',
                      textDecoration: 'none',
                      color: childActive ? '#FFFFFF' : 'var(--text-muted)',
                      backgroundColor: childActive
                        ? 'var(--brand-blue-500, #5728B2)'
                        : isChildHovered
                          ? 'var(--bg-surface-hover)'
                          : 'transparent',
                      transition: 'all 0.15s ease-in-out',
                    }}
                  >
                    {child.icon}
                  </Link>
                );
              })}
          </div>
        );
      }

      const isParentHovered = hoveredKey === `op:${item.href}`;
      const isChevronHovered = hoveredKey === `op-toggle:${item.href}`;

      return (
        <div key={item.href}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <Link
              href={item.href}
              aria-current={isActive && pathname === item.href ? 'page' : undefined}
              onClick={() => setSafetyOpen(true)}
              onMouseEnter={() => setHoveredKey(`op:${item.href}`)}
              onMouseLeave={() => setHoveredKey((prev) => (prev === `op:${item.href}` ? null : prev))}
              style={{
                display: 'flex',
                alignItems: 'center',
                flex: 1,
                minWidth: 0,
                padding: '8px 12px',
                borderRadius: 'var(--radius-md, 8px)',
                textDecoration: 'none',
                fontSize: '13px',
                fontWeight: isActive ? 600 : 500,
                color: isActive ? '#FFFFFF' : 'var(--text-secondary)',
                backgroundColor: isActive
                  ? 'var(--brand-blue-500, #5728B2)'
                  : isParentHovered
                    ? 'var(--bg-surface-hover)'
                    : 'transparent',
                transition: 'background-color 0.15s ease, color 0.15s ease',
              }}
            >
              <span
                style={{
                  color: isActive ? '#FFFFFF' : 'var(--brand-blue-500, #5728B2)',
                  display: 'flex',
                  marginRight: '10px',
                  flexShrink: 0,
                }}
              >
                {item.icon}
              </span>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.label}
              </span>
            </Link>
            <button
              type="button"
              aria-label={`${safetyOpen ? 'Collapse' : 'Expand'} ${item.label}`}
              aria-expanded={safetyOpen}
              onClick={() => setSafetyOpen((open) => !open)}
              onMouseEnter={() => setHoveredKey(`op-toggle:${item.href}`)}
              onMouseLeave={() =>
                setHoveredKey((prev) => (prev === `op-toggle:${item.href}` ? null : prev))
              }
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '34px',
                height: '36px',
                marginLeft: '2px',
                border: 0,
                borderRadius: 'var(--radius-md, 8px)',
                color: isActive ? '#FFFFFF' : 'var(--text-muted)',
                backgroundColor: isActive
                  ? 'var(--brand-blue-500, #5728B2)'
                  : isChevronHovered
                    ? 'var(--bg-surface-hover)'
                    : 'transparent',
                cursor: 'pointer',
                flexShrink: 0,
                transition: 'background-color 0.15s ease, color 0.15s ease',
              }}
            >
              <ChevronDown
                size={16}
                style={{
                  transform: safetyOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.15s ease',
                }}
              />
            </button>
          </div>
          {safetyOpen && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', padding: '4px 0 4px 16px' }}>
              {item.children.map((child) => {
                const childActive = isSafetyChildActive(pathname, child.href);
                const isChildHovered = hoveredKey === `safety:${child.href}`;
                return (
                  <Link
                    key={child.href}
                    href={child.href}
                    aria-current={childActive ? 'page' : undefined}
                    onMouseEnter={() => setHoveredKey(`safety:${child.href}`)}
                    onMouseLeave={() =>
                      setHoveredKey((prev) => (prev === `safety:${child.href}` ? null : prev))
                    }
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '9px',
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-md, 8px)',
                      textDecoration: 'none',
                      fontSize: '12px',
                      fontWeight: childActive ? 600 : 500,
                      color: childActive ? '#FFFFFF' : 'var(--text-secondary)',
                      backgroundColor: childActive
                        ? 'var(--brand-blue-500, #5728B2)'
                        : isChildHovered
                          ? 'var(--bg-surface-hover)'
                          : 'transparent',
                      transition: 'background-color 0.15s ease, color 0.15s ease',
                    }}
                  >
                    <span
                      style={{
                        color: childActive ? '#FFFFFF' : 'var(--text-muted)',
                        display: 'flex',
                        flexShrink: 0,
                      }}
                    >
                      {child.icon}
                    </span>
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {child.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    const isHovered = hoveredKey === `op:${item.href}`;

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
              : isHovered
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
            : isHovered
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

  const renderCompanySubItem = (item: CompanySubNavItem) => {
    const isActive = activeCompanyKey === item.key;
    const isHovered = hoveredKey === `company:${item.key}`;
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
                ? isHovered
                  ? 'rgba(87, 40, 178, 0.16)'
                  : 'var(--brand-primary-subtle)'
                : isHovered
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
              ? isHovered
                ? 'rgba(87, 40, 178, 0.14)'
                : 'var(--brand-primary-subtle)'
              : isHovered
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

  const activeWidth = isCollapsed ? COLLAPSED_SIDEBAR_WIDTH : sidebarWidth;

  return (
    <aside
      aria-label="Operations Navigation Sidebar"
      style={{
        width: `${activeWidth}px`,
        backgroundColor: 'var(--bg-surface)',
        borderRight: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        flexShrink: 0,
        height: 'calc(100vh - 56px)',
        position: 'sticky',
        top: '56px',
        transition: isResizing
          ? 'background-color 0.2s, border-color 0.2s'
          : 'width 0.18s ease, background-color 0.2s, border-color 0.2s',
      }}
    >
      {/* Navigation Links */}
      <div
        style={{
          padding: isCollapsed ? '12px 8px' : '12px 10px',
          overflowY: 'auto',
          flex: 1,
          minHeight: 0,
        }}
      >
        {sidebarPanel === 'company' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isCollapsed ? '10px' : '12px' }}>
            {/* Compact Top Row: Back to Company Hub + Sidebar Collapse Toggle */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: isCollapsed ? 'center' : 'space-between',
                gap: '6px',
                paddingBottom: '10px',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              {!isCollapsed && (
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
              )}
              {renderCollapseButton()}
            </div>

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
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: isCollapsed ? 'center' : 'space-between',
                padding: isCollapsed ? '0 0 10px' : '0 4px 8px 8px',
                marginBottom: '6px',
              }}
            >
              {!isCollapsed && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--text-muted)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                  }}
                >
                  CORPORATE OPERATIONS
                </span>
              )}
              {renderCollapseButton()}
            </div>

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

      {/* Drag-to-Resize Handle for Adjustable Workspace Width */}
      {!isCollapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation sidebar"
          title="Drag to resize sidebar (double-click to reset)"
          onMouseDown={handleStartResize}
          onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
          onMouseEnter={() => setHoveredKey('sidebar:resize')}
          onMouseLeave={() => setHoveredKey((prev) => (prev === 'sidebar:resize' ? null : prev))}
          style={{
            position: 'absolute',
            top: 0,
            right: '-3px',
            bottom: 0,
            width: '6px',
            cursor: 'col-resize',
            zIndex: 20,
            backgroundColor:
              isResizing || hoveredKey === 'sidebar:resize'
                ? 'rgba(87, 40, 178, 0.28)'
                : 'transparent',
            transition: 'background-color 0.15s ease',
          }}
        />
      )}
    </aside>
  );
};
