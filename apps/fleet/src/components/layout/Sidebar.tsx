'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  CalendarClock,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  type LucideIcon,
  Route,
  Target,
  UserCircle,
  Users,
  Wallet,
  X,
} from 'lucide-react';

interface FleetNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

const SHIFTS_ENABLED = process.env.NEXT_PUBLIC_ENABLE_FLEET_SHIFTS === 'true';

const FLEET_NAV_ITEMS: FleetNavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/drivers', label: 'Driver Management', icon: Users },
  { href: '/live-operations', label: 'Live Operations', icon: Activity },
  { href: '/trips', label: 'Trips & Routes', icon: Route },
  { href: '/earnings', label: 'Earnings & Payouts', icon: Wallet },
  { href: '/incentives', label: 'Driver Incentives', icon: Target },
  ...(SHIFTS_ENABLED
    ? [{ href: '/shifts', label: 'Shift & Ride Management', icon: CalendarClock }]
    : []),
  { href: '/support', label: 'Support Center', icon: LifeBuoy },
  { href: '/account', label: 'Account', icon: UserCircle },
];

export interface SidebarProps {
  fleetName?: string;
  userRole?: string;
  permissions?: string[];
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onRequestLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  userRole,
  permissions,
  mobileOpen = false,
  onCloseMobile,
  onRequestLogout,
}) => {
  const pathname = usePathname();

  return (
    <>
      <div
        className={`fleet-sidebar-backdrop ${mobileOpen ? 'is-open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside className={`fleet-sidebar ${mobileOpen ? 'is-open' : ''}`} aria-label="Fleet navigation">
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div
            style={{
              padding: '0.3rem 0.45rem 0.8rem',
              marginBottom: '0.5rem',
              borderBottom: '1px solid var(--sidebar-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
              <img
                src="/adhocx_icon.svg"
                alt="AdhocX logo"
                width={28}
                height={28}
                style={{ width: '28px', height: '28px', flexShrink: 0, borderRadius: '6px' }}
              />
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    color: 'var(--text-primary)',
                    letterSpacing: '-0.02em',
                    lineHeight: 1.2,
                  }}
                >
                  AdhocX Fleet Portal
                </div>
                {userRole && (
                  <div
                    style={{
                      display: 'inline-block',
                      marginTop: '0.2rem',
                      padding: '0.08rem 0.4rem',
                      borderRadius: '9999px',
                      background: 'var(--brand-primary-subtle)',
                      color: 'var(--brand-primary)',
                      fontSize: '0.64rem',
                      fontWeight: 700,
                      letterSpacing: '0.02em',
                    }}
                  >
                    {userRole.replace(/_/g, ' ')}
                  </div>
                )}
              </div>
            </div>
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="fleet-mobile-menu-btn"
                style={{ width: '28px', height: '28px', flexShrink: 0 }}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <nav className="fleet-sidebar-nav">
            {FLEET_NAV_ITEMS.filter((item) => {
              if (item.href === '/earnings' && userRole === 'FLEET_MANAGER') {
                return Boolean(permissions?.includes('VIEW_EARNINGS'));
              }
              return true;
            }).map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onCloseMobile}
                  className={`fleet-nav-link ${isActive ? 'is-active' : ''}`}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                    <Icon size={16} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.label}
                    </span>
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="fleet-sidebar-footer">
          <button
            type="button"
            onClick={onRequestLogout}
            className="fleet-btn fleet-btn-danger"
            style={{ width: '100%', justifyContent: 'flex-start' }}
          >
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
};
