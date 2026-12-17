'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Layers, Moon, Route, Sun, UserCheck } from 'lucide-react';

const TRIP_SECTIONS = [
  { href: '#trip-admin', label: '1. Admin Lifecycle' },
  { href: '#trip-fleet-ondemand', label: '2. Fleet On-Demand' },
  { href: '#trip-fleet-ets', label: '3. Fleet Corp ETS' },
  { href: '#trip-ops-route', label: '4. Ops Route' },
  { href: '#trip-corp-route', label: '5. Corporate Route' },
  { href: '#trip-corp-custom', label: '6. Corporate Custom (8 Tabs)' },
  { href: '#trip-corp-live', label: '7. Corporate Live Tracker' },
  { href: '#trip-corp-booking', label: '8. Corporate Booking' },
];

const DRIVER_SECTIONS = [
  { href: '#driver-admin', label: '1. Admin Driver 360' },
  { href: '#driver-fleet', label: '2. Fleet Driver (5 Sections)' },
  { href: '#driver-ops', label: '3. Ops Driver Detail' },
];

export function HubShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      setIsDark(document.documentElement.classList.contains('dark'));
    }
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    try {
      localStorage.setItem('adhocx_theme', next ? 'dark' : 'light');
    } catch {
      // ignore
    }
    document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', next);
    document.documentElement.classList.toggle('light', !next);
  };

  const isDriverActive = pathname.startsWith('/drivers');
  const isTripActive = !isDriverActive;

  const navItemStyle = (active: boolean): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    padding: '0.65rem 0.85rem',
    borderRadius: '10px',
    fontWeight: 700,
    fontSize: '0.88rem',
    textDecoration: 'none',
    background: active ? 'var(--brand-primary)' : 'transparent',
    color: active ? '#ffffff' : 'var(--text-primary)',
    border: active ? '1px solid var(--brand-primary)' : '1px solid transparent',
  });

  const subLinkStyle: React.CSSProperties = {
    display: 'block',
    padding: '0.32rem 0.65rem',
    borderRadius: '6px',
    fontSize: '0.75rem',
    fontWeight: 500,
    color: 'var(--text-secondary)',
    textDecoration: 'none',
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        background: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <aside
        style={{
          width: '250px',
          flexShrink: 0,
          position: 'sticky',
          top: 0,
          height: '100vh',
          overflowY: 'auto',
          background: 'var(--bg-surface)',
          borderRight: '1px solid var(--border-subtle)',
          padding: '1rem 0.85rem',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
          <Link
            href="/trips"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontWeight: 800,
              fontSize: '1rem',
              color: 'var(--brand-primary)',
              textDecoration: 'none',
              padding: '0.25rem 0.4rem',
            }}
          >
            <Layers size={20} />
            <span>hub.adhocx.com</span>
          </Link>

          <nav aria-label="Primary Navigation" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            <div>
              <Link href="/trips" style={navItemStyle(isTripActive)}>
                <Route size={17} />
                <span>Trip Details</span>
              </Link>
              {isTripActive && (
                <div
                  style={{
                    marginTop: '0.35rem',
                    marginLeft: '0.65rem',
                    paddingLeft: '0.55rem',
                    borderLeft: '2px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.12rem',
                  }}
                >
                  {TRIP_SECTIONS.map((item) => (
                    <a key={item.href} href={item.href} style={subLinkStyle}>
                      {item.label}
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div>
              <Link href="/drivers" style={navItemStyle(isDriverActive)}>
                <UserCheck size={17} />
                <span>Driver Details</span>
              </Link>
              {isDriverActive && (
                <div
                  style={{
                    marginTop: '0.35rem',
                    marginLeft: '0.65rem',
                    paddingLeft: '0.55rem',
                    borderLeft: '2px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.12rem',
                  }}
                >
                  {DRIVER_SECTIONS.map((item) => (
                    <a key={item.href} href={item.href} style={subLinkStyle}>
                      {item.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </nav>
        </div>

        <div
          style={{
            paddingTop: '0.85rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <button
            type="button"
            onClick={toggleTheme}
            className="fleet-btn fleet-btn-sm fleet-btn-secondary"
            style={{ width: '100%', justifyContent: 'center' }}
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
            <span>{isDark ? 'Light Theme' : 'Dark Theme'}</span>
          </button>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textAlign: 'center' }}>
            Mock JSON Data Mode
          </div>
        </div>
      </aside>

      <main style={{ flex: 1, minWidth: 0, padding: '1.25rem' }}>{children}</main>
    </div>
  );
}
