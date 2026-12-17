'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import {
  clearPortalSession,
  decodeJwt,
  getAllPortalStatuses,
  getApiBaseUrl,
  setPortalSession,
  type HubPortal,
  type HubUser,
} from '../../lib/auth/hubSession';

const PORTALS: Array<{ key: HubPortal; label: string; hint: string }> = [
  { key: 'admin', label: 'Admin Portal', hint: 'POST /auth/admin/login' },
  { key: 'ops', label: 'Ops Panel', hint: 'POST /auth/login (OPS / ADMIN)' },
  { key: 'corporate', label: 'Corporate Dashboard', hint: 'POST /auth/login (CORPORATE_*)' },
  { key: 'fleet', label: 'Fleet Portal', hint: 'POST /fleet/auth/login (FLEET_OWNER)' },
];

function LoginContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialPortal = (searchParams.get('portal') as HubPortal) || 'admin';
  const redirectUrl = searchParams.get('redirect') || '/';

  const [portal, setPortal] = useState<HubPortal>(
    ['admin', 'ops', 'corporate', 'fleet'].includes(initialPortal) ? initialPortal : 'admin',
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfaSessionToken, setMfaSessionToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [manualToken, setManualToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<
    Record<HubPortal, { signedIn: boolean; user: HubUser | null }>
  >({
    admin: { signedIn: false, user: null },
    ops: { signedIn: false, user: null },
    corporate: { signedIn: false, user: null },
    fleet: { signedIn: false, user: null },
  });

  useEffect(() => {
    setStatuses(getAllPortalStatuses());
  }, []);

  const refreshStatuses = () => setStatuses(getAllPortalStatuses());

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const baseUrl = getApiBaseUrl();
      let endpoint = '/auth/login';
      if (portal === 'admin') endpoint = '/auth/admin/login';
      if (portal === 'fleet') endpoint = '/fleet/auth/login';

      const res = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          json?.error?.message || json?.message || `Login failed (${res.status})`,
        );
      }
      const data = json?.data || json;
      if (data?.mfaRequired && data?.mfaSessionToken) {
        setMfaSessionToken(data.mfaSessionToken);
        setSuccess('MFA required. Enter your verification code below.');
        return;
      }
      if (!data?.accessToken) {
        throw new Error('Server did not return an accessToken.');
      }
      setPortalSession(portal, data.accessToken, data.user || null, data.refreshToken);
      refreshStatuses();
      setSuccess(`Signed in to ${portal.toUpperCase()} session.`);
      if (searchParams.get('redirect')) {
        router.push(redirectUrl);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaSessionToken) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/admin/mfa-verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaSessionToken, mfaCode: mfaCode.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error?.message || json?.message || 'MFA verification failed.');
      }
      const data = json?.data || json;
      setPortalSession('admin', data.accessToken, data.user || null, data.refreshToken);
      setMfaSessionToken(null);
      setMfaCode('');
      refreshStatuses();
      setSuccess('Admin MFA verified and session saved.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'MFA verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveManualToken = (e: React.FormEvent) => {
    e.preventDefault();
    const tok = manualToken.trim();
    if (!tok) return;
    const claims = decodeJwt(tok);
    setPortalSession(
      portal,
      tok,
      claims
        ? {
            id: String(claims.id || claims.sub || ''),
            role: String(claims.role || portal.toUpperCase()),
            email: (claims.email as string) || null,
          }
        : null,
    );
    setManualToken('');
    refreshStatuses();
    setSuccess(`Token stored for ${portal.toUpperCase()} context.`);
  };

  return (
    <div style={{ maxWidth: '760px', margin: '2rem auto', padding: '0 1rem' }}>
      <div style={{ marginBottom: '1rem' }}>
        <Link
          href="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            color: 'var(--brand-primary)',
            fontWeight: 600,
            fontSize: '0.84rem',
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={14} />
          Back to Hub Launcher
        </Link>
      </div>

      <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>
            Hub Multi-Portal Authentication
          </h1>
          <p style={{ margin: '0.3rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Sign in to one or more AdhocX portal roles so you can inspect and compare Trip &amp; Driver pages across Admin, Ops, Corporate, and Fleet in one place.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '0.5rem' }}>
          {PORTALS.map((p) => {
            const active = portal === p.key;
            const st = statuses[p.key];
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setPortal(p.key);
                  setError(null);
                  setSuccess(null);
                  setMfaSessionToken(null);
                }}
                style={{
                  padding: '0.65rem 0.75rem',
                  borderRadius: '8px',
                  border: active ? '2px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                  background: active ? 'var(--brand-primary-subtle)' : 'var(--bg-surface)',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                  <span>{p.label}</span>
                  {st.signedIn && <CheckCircle2 size={14} color="var(--color-success)" />}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  {st.signedIn ? st.user?.email || st.user?.role || 'Active' : p.hint}
                </div>
              </button>
            );
          })}
        </div>

        {error && (
          <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.82rem', fontWeight: 600 }}>
            {error}
          </div>
        )}
        {success && (
          <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--color-success-bg)', color: 'var(--color-success)', fontSize: '0.82rem', fontWeight: 600 }}>
            {success}
          </div>
        )}

        {mfaSessionToken ? (
          <form onSubmit={handleMfaVerify} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div>
              <label className="fleet-label">Admin MFA Code</label>
              <input
                type="text"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="Enter 6-digit MFA code"
                className="fleet-input"
                required
              />
            </div>
            <button type="submit" disabled={loading} className="fleet-btn fleet-btn-primary">
              <ShieldCheck size={15} />
              <span>{loading ? 'Verifying...' : 'Verify MFA'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handlePasswordLogin} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div>
              <label className="fleet-label">Identifier (Email / Phone / Admin ID)</label>
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={`Enter ${portal} email or phone`}
                className="fleet-input"
                required
              />
            </div>
            <div>
              <label className="fleet-label">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="fleet-input"
                required
              />
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="submit" disabled={loading} className="fleet-btn fleet-btn-primary">
                <KeyRound size={15} />
                <span>{loading ? 'Signing in...' : `Sign in as ${portal.toUpperCase()}`}</span>
              </button>
              {statuses[portal].signedIn && (
                <button
                  type="button"
                  onClick={() => {
                    clearPortalSession(portal);
                    refreshStatuses();
                    setSuccess(`Cleared ${portal.toUpperCase()} session.`);
                  }}
                  className="fleet-btn fleet-btn-danger"
                >
                  Clear {portal.toUpperCase()} Session
                </button>
              )}
            </div>
          </form>
        )}

        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.85rem' }}>
          <form onSubmit={handleSaveManualToken} style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            <label className="fleet-label">Or Paste Existing JWT Token for {portal.toUpperCase()}</label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Paste Bearer JWT token..."
                className="fleet-input"
              />
              <button type="submit" className="fleet-btn fleet-btn-secondary">
                Save Token
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function HubLoginPage() {
  return (
    <Suspense fallback={<div style={{ padding: '2rem', textAlign: 'center' }}>Loading...</div>}>
      <LoginContent />
    </Suspense>
  );
}
