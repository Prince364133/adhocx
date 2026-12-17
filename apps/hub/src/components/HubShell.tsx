'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Compass,
  KeyRound,
  Layers,
  Moon,
  Sun,
  ArrowRight,
  LogOut,
} from 'lucide-react';
import {
  clearPortalSession,
  getAllPortalStatuses,
  type HubPortal,
  type HubUser,
} from '../lib/auth/hubSession';

const PORTAL_META: Array<{ key: HubPortal; label: string; color: string }> = [
  { key: 'admin', label: 'Admin', color: '#5728B2' },
  { key: 'ops', label: 'Ops', color: '#0369A1' },
  { key: 'corporate', label: 'Corporate', color: '#15803D' },
  { key: 'fleet', label: 'Fleet', color: '#B45309' },
];

export function HubShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [statuses, setStatuses] = useState<
    Record<HubPortal, { signedIn: boolean; user: HubUser | null }>
  >({
    admin: { signedIn: false, user: null },
    ops: { signedIn: false, user: null },
    corporate: { signedIn: false, user: null },
    fleet: { signedIn: false, user: null },
  });
  const [isDark, setIsDark] = useState(false);
  const [quickKind, setQuickKind] = useState<
    | 'corporate-route'
    | 'corporate-live'
    | 'corporate-custom'
    | 'corporate-booking'
    | 'ops-route'
    | 'fleet-trip'
    | 'admin-trip'
    | 'admin-driver'
    | 'ops-driver'
    | 'fleet-driver'
  >('corporate-route');
  const [quickId, setQuickId] = useState('');

  useEffect(() => {
    setStatuses(getAllPortalStatuses());
    const sync = () => setStatuses(getAllPortalStatuses());
    window.addEventListener('hubSessionUpdated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('hubSessionUpdated', sync);
      window.removeEventListener('storage', sync);
    };
  }, [pathname]);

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

  const handleQuickJump = (e: React.FormEvent) => {
    e.preventDefault();
    const id = quickId.trim();
    if (!id) return;
    const encoded = encodeURIComponent(id);
    const routes: Record<typeof quickKind, string> = {
      'corporate-route': `/trips/corporate-route/${encoded}`,
      'corporate-live': `/trips/corporate-live/${encoded}`,
      'corporate-custom': `/trips/corporate-custom/${encoded}`,
      'corporate-booking': `/trips/corporate-booking/${encoded}`,
      'ops-route': `/trips/ops-route/${encoded}`,
      'fleet-trip': `/trips/fleet/${encoded}`,
      'admin-trip': `/trips/admin/${encoded}`,
      'admin-driver': `/drivers/admin/${encoded}`,
      'ops-driver': `/drivers/ops/${encoded}`,
      'fleet-driver': `/drivers/fleet/${encoded}`,
    };
    router.push(routes[quickKind]);
  };

  if (pathname === '/login') {
    return <>{children}</>;
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 60,
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
          padding: '0.55rem 1rem',
        }}
      >
        <div
          style={{
            maxWidth: '1440px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <Link
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                fontWeight: 800,
                fontSize: '0.95rem',
                color: 'var(--brand-primary)',
                textDecoration: 'none',
              }}
            >
              <Layers size={18} />
              <span>hub.adhocx.com</span>
            </Link>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                padding: '0.15rem 0.5rem',
                borderRadius: '9999px',
                background: 'var(--brand-primary-subtle)',
                color: 'var(--brand-primary)',
              }}
            >
              Comparison Staging
            </span>
            <Link
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                fontSize: '0.78rem',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                textDecoration: 'none',
              }}
            >
              <Compass size={14} />
              Launcher
            </Link>
            <Link
              href="/trips/all"
              className="fleet-btn fleet-btn-sm fleet-btn-primary"
              style={{ textDecoration: 'none' }}
            >
              Merged Trips (All)
            </Link>
            <Link
              href="/drivers/all"
              className="fleet-btn fleet-btn-sm fleet-btn-primary"
              style={{ textDecoration: 'none' }}
            >
              Merged Driver (All)
            </Link>
          </div>

          <form
            onSubmit={handleQuickJump}
            style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}
          >
            <select
              aria-label="Variant"
              value={quickKind}
              onChange={(e) => setQuickKind(e.target.value as typeof quickKind)}
              className="fleet-select"
              style={{ width: 'auto', height: '30px', fontSize: '0.75rem' }}
            >
              <optgroup label="Trip / Route Views">
                <option value="corporate-route">Trip: Corporate Route</option>
                <option value="corporate-live">Trip: Corporate Live</option>
                <option value="corporate-custom">Trip: Corporate Custom</option>
                <option value="corporate-booking">Trip: Corporate Booking</option>
                <option value="ops-route">Trip: Ops Route</option>
                <option value="fleet-trip">Trip: Fleet Detail</option>
                <option value="admin-trip">Trip: Admin Lifecycle</option>
              </optgroup>
              <optgroup label="Driver Views">
                <option value="admin-driver">Driver: Admin 360</option>
                <option value="ops-driver">Driver: Ops Detail</option>
                <option value="fleet-driver">Driver: Fleet Detail</option>
              </optgroup>
            </select>
            <input
              type="text"
              value={quickId}
              onChange={(e) => setQuickId(e.target.value)}
              placeholder="Paste Trip / Route / Driver ID..."
              className="fleet-input"
              style={{ width: '205px', height: '30px', fontSize: '0.75rem' }}
            />
            <button type="submit" className="fleet-btn fleet-btn-sm fleet-btn-primary">
              <span>Open</span>
              <ArrowRight size={12} />
            </button>
          </form>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            {PORTAL_META.map((p) => {
              const st = statuses[p.key];
              return (
                <div
                  key={p.key}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    padding: '0.2rem 0.45rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-subtle)',
                    background: st.signedIn ? 'var(--color-success-bg)' : 'var(--bg-surface)',
                    color: st.signedIn ? 'var(--color-success)' : 'var(--text-muted)',
                  }}
                >
                  <Link
                    href={`/login?portal=${p.key}`}
                    style={{
                      color: 'inherit',
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                    }}
                    title={
                      st.signedIn
                        ? `${p.label} signed in as ${st.user?.email || st.user?.fullName || st.user?.role}`
                        : `Sign in to ${p.label}`
                    }
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: st.signedIn ? 'var(--color-success)' : 'var(--text-muted)',
                      }}
                    />
                    {p.label}
                  </Link>
                  {st.signedIn && (
                    <button
                      type="button"
                      onClick={() => clearPortalSession(p.key)}
                      title={`Sign out ${p.label}`}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'inherit',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex',
                      }}
                    >
                      <LogOut size={11} />
                    </button>
                  )}
                </div>
              );
            })}
            <Link
              href="/login"
              className="fleet-btn fleet-btn-sm fleet-btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              <KeyRound size={12} />
              <span>Auth</span>
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              className="fleet-btn fleet-btn-sm fleet-btn-secondary"
              aria-label="Toggle color theme"
            >
              {isDark ? <Sun size={13} /> : <Moon size={13} />}
            </button>
          </div>
        </div>
      </header>
      <main style={{ maxWidth: '1440px', margin: '0 auto', padding: '1rem' }}>
        {children}
      </main>
    </div>
  );
}
