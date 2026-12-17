'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Car,
  ExternalLink,
  KeyRound,
  Layers,
  MapPin,
  RefreshCw,
  Route,
  UserCheck,
} from 'lucide-react';
import {
  getAllPortalStatuses,
  getPortalToken,
  type HubPortal,
  type HubUser,
} from '../lib/auth/hubSession';
import { adminApi } from '../portals/admin/lib/api/client';
import { opsApi } from '../portals/ops/lib/api/opsClient';
import { fleetApi } from '../portals/fleet/lib/api/client';
import { routesApi, tripsApi } from '../portals/corporate/lib/api/corporate';

interface QuickSample {
  id: string;
  label: string;
  sublabel?: string;
  href: string;
}

const TRIP_VARIANTS = [
  {
    key: 'corporate-route',
    portal: 'corporate' as HubPortal,
    title: 'Corporate Route Detail',
    source: 'apps/corporate/src/components/routes/CorporateRouteDetailView.tsx',
    desc: 'Company & shift timings, arrival window, dispatch status, cab/driver card, Google Route Map, ordered employee stops.',
    buildHref: (id: string) => `/trips/corporate-route/${encodeURIComponent(id)}`,
  },
  {
    key: 'corporate-live',
    portal: 'corporate' as HubPortal,
    title: 'Corporate Live Trips Tracker',
    source: 'apps/corporate/src/app/live/trips/page.tsx',
    desc: 'Active IN_TRANSIT + scheduled routes sidebar, live map tracking, Info / Employees / Timeline tabs, 6h dispatch toggle.',
    buildHref: (id: string) => `/trips/corporate-live/${encodeURIComponent(id)}`,
    directHref: '/trips/corporate-live',
  },
  {
    key: 'corporate-custom',
    portal: 'corporate' as HubPortal,
    title: 'Corporate Custom Booking Trip',
    source: 'apps/corporate/src/app/live/custom-booking-trips/[tripId]/page.tsx',
    desc: '8-tab single-trip view (Overview, Live Map, Driver, Vehicle, Route, Timeline, Statistics, Exceptions) with 15s polling.',
    buildHref: (id: string) => `/trips/corporate-custom/${encodeURIComponent(id)}`,
  },
  {
    key: 'corporate-booking',
    portal: 'corporate' as HubPortal,
    title: 'Corporate Booking Request Detail',
    source: 'apps/corporate/src/app/bookings/details/page.tsx',
    desc: 'Booking request status, employee/trip info, and cancellation flow.',
    buildHref: (id: string) => `/trips/corporate-booking/${encodeURIComponent(id)}`,
  },
  {
    key: 'ops-route',
    portal: 'ops' as HubPortal,
    title: 'Ops Route Detail',
    source: 'apps/ops/src/components/routes/OpsRouteDetailView.tsx',
    desc: 'Live GPS, GoogleRouteMap, StopItineraryDrawer, plus Ops mutations (Edit Route, Reassign Driver, Cancel, Stop CRUD, Force Dispatch).',
    buildHref: (id: string) => `/trips/ops-route/${encodeURIComponent(id)}`,
  },
  {
    key: 'fleet-trip',
    portal: 'fleet' as HubPortal,
    title: 'Fleet Trip Detail',
    source: 'apps/fleet/src/app/trips/[tripId]/page.tsx',
    desc: 'ON_DEMAND & CORPORATE_ETS trip view with TripRouteMap, financial attribution card, customer/driver info, timeline.',
    buildHref: (id: string) => `/trips/fleet/${encodeURIComponent(id)}`,
  },
  {
    key: 'admin-trip',
    portal: 'admin' as HubPortal,
    title: 'Admin Trip Lifecycle (Full Page)',
    source: 'apps/admin/src/components/trips/TripLifecycleDrawer.tsx',
    desc: 'Dual-sided unit economics (client expense, driver payout, net margin %), cycle times, stage timeline, dispatch waves & offer funnel.',
    buildHref: (id: string) => `/trips/admin/${encodeURIComponent(id)}`,
  },
];

const DRIVER_VARIANTS = [
  {
    key: 'admin-driver',
    portal: 'admin' as HubPortal,
    title: 'Admin Driver 360 Detail',
    source: 'apps/admin/src/app/drivers/page.tsx + components/drivers/*',
    desc: 'Full Admin dossier: KYC/suspend/fleet actions, DriverKpiSection, DriverRouteTracking map, performance charts, Vehicle/Trust/Docs drawers.',
    buildHref: (id: string) => `/drivers/admin/${encodeURIComponent(id)}`,
  },
  {
    key: 'ops-driver',
    portal: 'ops' as HubPortal,
    title: 'Ops Driver Detail',
    source: 'apps/ops/src/app/drivers/[id]/page.tsx',
    desc: 'Profile facts, suspend/deactivate actions, corporate route history, trip history, trust/rating/acceptance metrics, verification checklist.',
    buildHref: (id: string) => `/drivers/ops/${encodeURIComponent(id)}`,
  },
  {
    key: 'fleet-driver',
    portal: 'fleet' as HubPortal,
    title: 'Fleet Driver Detail',
    source: 'apps/fleet/src/app/drivers/[driverId]/page.tsx',
    desc: 'Sidebar-sectioned view (Overview & Rejection chart, Trips & Earnings, Offer log, Vehicle, Documents) + .xlsx export.',
    buildHref: (id: string) => `/drivers/fleet/${encodeURIComponent(id)}`,
  },
];

export default function HubLauncherPage() {
  const router = useRouter();
  const [statuses, setStatuses] = useState<
    Record<HubPortal, { signedIn: boolean; user: HubUser | null }>
  >({
    admin: { signedIn: false, user: null },
    ops: { signedIn: false, user: null },
    corporate: { signedIn: false, user: null },
    fleet: { signedIn: false, user: null },
  });

  const [tripInputs, setTripInputs] = useState<Record<string, string>>({});
  const [driverInputs, setDriverInputs] = useState<Record<string, string>>({});
  const [samplesLoading, setSamplesLoading] = useState(false);
  const [samples, setSamples] = useState<Record<string, QuickSample[]>>({});

  const loadSamples = async () => {
    setSamplesLoading(true);
    const next: Record<string, QuickSample[]> = {};
    const tasks: Array<Promise<void>> = [];

    if (getPortalToken('admin')) {
      tasks.push(
        adminApi
          .getTripsLifecycle({ limit: 5 })
          .then((res) => {
            next['admin-trip'] = (res.items || []).map((t) => ({
              id: t.id,
              label: `${t.id.slice(0, 8)} · ${t.status}`,
              sublabel: `${t.pickupAddress} → ${t.dropAddress}`,
              href: `/trips/admin/${encodeURIComponent(t.id)}`,
            }));
          })
          .catch(() => undefined),
      );
      tasks.push(
        adminApi
          .getDrivers('ALL')
          .then((list) => {
            const items = Array.isArray(list) ? list : (list as any)?.items || [];
            next['admin-driver'] = items.slice(0, 5).map((d: any) => ({
              id: d.id,
              label: `${d.fullName || 'Unnamed'} (${d.verificationStatus})`,
              sublabel: d.vehiclePlate || d.phone || d.id,
              href: `/drivers/admin/${encodeURIComponent(d.id)}`,
            }));
          })
          .catch(() => undefined),
      );
    }

    if (getPortalToken('ops')) {
      tasks.push(
        opsApi
          .getRoutes({ limit: 5 })
          .then((routes) => {
            next['ops-route'] = (routes || []).slice(0, 5).map((r) => ({
              id: r.id,
              label: `${r.id.slice(0, 8)} · ${r.status}`,
              sublabel: `${r.tenant?.name || 'Route'} · ${r.shiftTime || ''}`,
              href: `/trips/ops-route/${encodeURIComponent(r.id)}`,
            }));
          })
          .catch(() => undefined),
      );
      tasks.push(
        opsApi
          .getDrivers({ pageSize: 5 })
          .then((res) => {
            next['ops-driver'] = (res.items || []).slice(0, 5).map((d) => ({
              id: d.driverId,
              label: `${d.profile?.fullName || 'Unnamed'} (${d.profile?.verificationStatus || 'UNKNOWN'})`,
              sublabel: d.profile?.vehiclePlate || d.profile?.phone || d.driverId,
              href: `/drivers/ops/${encodeURIComponent(d.driverId)}`,
            }));
          })
          .catch(() => undefined),
      );
    }

    if (getPortalToken('fleet')) {
      tasks.push(
        fleetApi
          .listTrips({ limit: 5 })
          .then((res) => {
            next['fleet-trip'] = (res.items || []).map((t) => ({
              id: t.id,
              label: `${t.id.slice(0, 8)} · ${t.status}`,
              sublabel: `${t.pickupAddress} → ${t.dropAddress}`,
              href: `/trips/fleet/${encodeURIComponent(t.id)}?source=${t.source || 'ON_DEMAND'}`,
            }));
          })
          .catch(() => undefined),
      );
      tasks.push(
        fleetApi
          .listDrivers({ limit: 5 })
          .then((res) => {
            next['fleet-driver'] = (res.items || []).map((d) => ({
              id: d.id,
              label: `${d.fullName} (${d.availabilityStatus})`,
              sublabel: d.vehiclePlate || d.phone || d.id,
              href: `/drivers/fleet/${encodeURIComponent(d.id)}`,
            }));
          })
          .catch(() => undefined),
      );
    }

    if (getPortalToken('corporate')) {
      tasks.push(
        routesApi
          .list(undefined, { limit: 5 })
          .then((routes) => {
            const list = Array.isArray(routes) ? routes : [];
            next['corporate-route'] = list.slice(0, 5).map((r) => ({
              id: r.id,
              label: `${r.id.slice(0, 8)} · ${r.status}`,
              sublabel: `${r.shiftDate?.slice(0, 10) || ''} ${r.shiftTime || ''}`,
              href: `/trips/corporate-route/${encodeURIComponent(r.id)}`,
            }));
          })
          .catch(() => undefined),
      );
      tasks.push(
        tripsApi
          .requests({ limit: 5 })
          .then((res) => {
            next['corporate-booking'] = (res?.items || []).slice(0, 5).map((b: any) => ({
              id: b.id,
              label: `${b.id.slice(0, 8)} · ${b.status}`,
              sublabel: b.employee?.fullName || 'Booking request',
              href: `/trips/corporate-booking/${encodeURIComponent(b.id)}`,
            }));
          })
          .catch(() => undefined),
      );
    }

    await Promise.all(tasks);
    setSamples(next);
    setSamplesLoading(false);
  };

  useEffect(() => {
    setStatuses(getAllPortalStatuses());
    void loadSamples();
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="fleet-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Layers size={20} color="var(--brand-primary)" />
            <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>
              AdhocX Hub — Migrated Trip &amp; Driver Pages
            </h1>
          </div>
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)', maxWidth: '780px' }}>
            All Trip/Route Detail and Driver Detail views from Admin, Ops, Corporate, and Fleet are migrated here side-by-side (original apps untouched). Sign in to any portal role, pick a sample record or paste an ID, and inspect each view to choose your base design.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Link href="/login" className="fleet-btn fleet-btn-primary" style={{ textDecoration: 'none' }}>
            <KeyRound size={14} />
            <span>Manage Portal Logins</span>
          </Link>
          <button
            type="button"
            onClick={() => void loadSamples()}
            disabled={samplesLoading}
            className="fleet-btn fleet-btn-secondary"
          >
            <RefreshCw size={14} />
            <span>{samplesLoading ? 'Loading IDs...' : 'Refresh Sample IDs'}</span>
          </button>
        </div>
      </div>

      {/* Showcase Seeded IDs */}
      <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', borderColor: 'var(--brand-primary)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--brand-primary)' }}>
            Showcase Seeded IDs (Full Data — 1-Click Open)
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Driver: <code>11111111-1111-4111-8111-111111110101</code> · Trip: <code>22222222-2222-4222-8222-222222220101</code> · Route: <code>33333333-3333-4333-8333-333333330101</code>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', paddingBottom: '0.5rem', borderBottom: '1px solid var(--border-subtle)' }}>
          <Link href="/trips/all" className="fleet-btn fleet-btn-primary" style={{ textDecoration: 'none' }}>
            <Route size={15} />
            <span>ALL-IN-ONE Merged Trip &amp; Route Page (All 8 Screens)</span>
          </Link>
          <Link href="/drivers/all" className="fleet-btn fleet-btn-primary" style={{ textDecoration: 'none' }}>
            <UserCheck size={15} />
            <span>ALL-IN-ONE Merged Driver Detail Page (All 3 Screens)</span>
          </Link>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
          <Link href="/drivers/admin/11111111-1111-4111-8111-111111110101" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>Driver: Admin 360</Link>
          <Link href="/drivers/ops/11111111-1111-4111-8111-111111110101" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>Driver: Ops Detail</Link>
          <Link href="/drivers/fleet/11111111-1111-4111-8111-111111110101" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>Driver: Fleet Detail</Link>
          <Link href="/trips/admin/22222222-2222-4222-8222-222222220101" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}>Trip: Admin Lifecycle</Link>
          <Link href="/trips/fleet/22222222-2222-4222-8222-222222220101?source=ON_DEMAND" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}>Trip: Fleet On-Demand</Link>
          <Link href="/trips/fleet/33333333-3333-4333-8333-333333330101?source=CORPORATE_ETS" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}>Trip: Fleet Corporate ETS</Link>
          <Link href="/trips/corporate-custom/22222222-2222-4222-8222-222222220101" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}>Trip: Corporate Custom (8-Tab)</Link>
          <Link href="/trips/ops-route/33333333-3333-4333-8333-333333330101" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}>Route: Ops Detail</Link>
          <Link href="/trips/corporate-route/33333333-3333-4333-8333-333333330101" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}>Route: Corporate Detail</Link>
          <Link href="/trips/corporate-live/33333333-3333-4333-8333-333333330101" className="fleet-btn fleet-btn-sm fleet-btn-primary" style={{ textDecoration: 'none' }}>Route: Corporate Live</Link>
          <Link href="/trips/corporate-booking/44444444-4444-4444-8444-444444440101" className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>Booking Request</Link>
        </div>
      </div>

      {/* Trip & Route Variants */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Route size={18} color="var(--brand-primary)" />
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
            Trip &amp; Route Detail Views ({TRIP_VARIANTS.length})
          </h2>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '0.85rem' }}>
          {TRIP_VARIANTS.map((v) => {
            const signedIn = statuses[v.portal].signedIn;
            const val = tripInputs[v.key] || '';
            const variantSamples = samples[v.key] || [];
            return (
              <div key={v.key} className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>{v.title}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>{v.source}</div>
                  </div>
                  <Link
                    href={`/login?portal=${v.portal}`}
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '0.18rem 0.5rem',
                      borderRadius: '9999px',
                      textDecoration: 'none',
                      background: signedIn ? 'var(--color-success-bg)' : 'var(--color-warning-bg)',
                      color: signedIn ? 'var(--color-success)' : 'var(--color-warning)',
                    }}
                  >
                    {signedIn ? `${v.portal.toUpperCase()} Ready` : `Login ${v.portal.toUpperCase()}`}
                  </Link>
                </div>

                <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {v.desc}
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (val.trim()) router.push(v.buildHref(val.trim()));
                  }}
                  style={{ display: 'flex', gap: '0.4rem' }}
                >
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => setTripInputs((prev) => ({ ...prev, [v.key]: e.target.value }))}
                    placeholder="Enter Trip / Route ID..."
                    className="fleet-input"
                    style={{ height: '32px', fontSize: '0.78rem' }}
                  />
                  <button type="submit" disabled={!val.trim()} className="fleet-btn fleet-btn-sm fleet-btn-primary">
                    <span>Open</span>
                    <ArrowRight size={12} />
                  </button>
                  {v.directHref && (
                    <Link href={v.directHref} className="fleet-btn fleet-btn-sm fleet-btn-secondary" style={{ textDecoration: 'none' }}>
                      <ExternalLink size={12} />
                    </Link>
                  )}
                </form>

                {variantSamples.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', paddingTop: '0.4rem', borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Recent Records (1-Click Open)
                    </div>
                    {variantSamples.map((s) => (
                      <Link
                        key={s.id}
                        href={s.href}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.35rem 0.5rem',
                          borderRadius: '6px',
                          background: 'var(--bg-surface-elevated)',
                          textDecoration: 'none',
                          color: 'var(--text-primary)',
                          fontSize: '0.75rem',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <strong>{s.label}</strong>
                          {s.sublabel ? ` — ${s.sublabel}` : ''}
                        </span>
                        <MapPin size={12} color="var(--brand-primary)" style={{ flexShrink: 0 }} />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Driver Detail Variants */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <UserCheck size={18} color="var(--brand-primary)" />
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
            Driver Detail Views ({DRIVER_VARIANTS.length})
          </h2>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '0.85rem' }}>
          {DRIVER_VARIANTS.map((v) => {
            const signedIn = statuses[v.portal].signedIn;
            const val = driverInputs[v.key] || '';
            const variantSamples = samples[v.key] || [];
            return (
              <div key={v.key} className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>{v.title}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>{v.source}</div>
                  </div>
                  <Link
                    href={`/login?portal=${v.portal}`}
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '0.18rem 0.5rem',
                      borderRadius: '9999px',
                      textDecoration: 'none',
                      background: signedIn ? 'var(--color-success-bg)' : 'var(--color-warning-bg)',
                      color: signedIn ? 'var(--color-success)' : 'var(--color-warning)',
                    }}
                  >
                    {signedIn ? `${v.portal.toUpperCase()} Ready` : `Login ${v.portal.toUpperCase()}`}
                  </Link>
                </div>

                <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {v.desc}
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (val.trim()) router.push(v.buildHref(val.trim()));
                  }}
                  style={{ display: 'flex', gap: '0.4rem' }}
                >
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => setDriverInputs((prev) => ({ ...prev, [v.key]: e.target.value }))}
                    placeholder="Enter Driver ID..."
                    className="fleet-input"
                    style={{ height: '32px', fontSize: '0.78rem' }}
                  />
                  <button type="submit" disabled={!val.trim()} className="fleet-btn fleet-btn-sm fleet-btn-primary">
                    <span>Open</span>
                    <ArrowRight size={12} />
                  </button>
                </form>

                {variantSamples.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', paddingTop: '0.4rem', borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Recent Drivers (1-Click Open)
                    </div>
                    {variantSamples.map((s) => (
                      <Link
                        key={s.id}
                        href={s.href}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.35rem 0.5rem',
                          borderRadius: '6px',
                          background: 'var(--bg-surface-elevated)',
                          textDecoration: 'none',
                          color: 'var(--text-primary)',
                          fontSize: '0.75rem',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <strong>{s.label}</strong>
                          {s.sublabel ? ` — ${s.sublabel}` : ''}
                        </span>
                        <Car size={12} color="var(--brand-primary)" style={{ flexShrink: 0 }} />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
