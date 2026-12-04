'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { setFleetSession } from '../../lib/auth/session';

export default function FleetLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Please enter both your Fleet Admin phone/email and password.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await fleetApi.login({ identifier: identifier.trim(), password });
      setFleetSession(result.accessToken, result.user);
      const rawRedirect =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('redirect')
          : null;
      const safeRedirect =
        rawRedirect && rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
          ? rawRedirect
          : '/dashboard';
      router.replace(safeRedirect);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
        position: 'relative',
        overflow: 'hidden',
        background:
          'radial-gradient(ellipse 80% 70% at 50% -15%, rgba(87, 40, 178, 0.16), transparent), var(--bg-canvas)',
      }}
    >
      {/* Subtle decorative background accents */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '-140px',
          right: '-100px',
          width: '420px',
          height: '420px',
          borderRadius: '9999px',
          background: 'radial-gradient(circle, rgba(87, 40, 178, 0.14) 0%, transparent 70%)',
          filter: 'blur(40px)',
          pointerEvents: 'none',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          bottom: '-120px',
          left: '-80px',
          width: '360px',
          height: '360px',
          borderRadius: '9999px',
          background: 'radial-gradient(circle, rgba(255, 98, 0, 0.1) 0%, transparent 70%)',
          filter: 'blur(40px)',
          pointerEvents: 'none',
        }}
      />

      <div
        className="fleet-card"
        style={{
          maxWidth: '420px',
          width: '100%',
          padding: '1.9rem 1.75rem',
          borderRadius: '14px',
          boxShadow: 'var(--shadow-md)',
          position: 'relative',
          zIndex: 10,
        }}
      >
        {/* Header & Official AdhocX Branding */}
        <div style={{ textAlign: 'center', marginBottom: '1.45rem' }}>
          <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '0.28rem', marginBottom: '0.85rem' }}>
            <img
              src="/adhocx_logo.svg"
              alt="AdhocX"
              style={{ height: '30px', width: 'auto', display: 'block' }}
            />
            <span
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: '0.16em',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
              }}
            >
              AdhocX Fleet Portal
            </span>
          </div>

          <h1
            style={{
              margin: '0 0 0.35rem',
              fontSize: '1.3rem',
              fontWeight: 800,
              color: 'var(--text-primary)',
              letterSpacing: '-0.02em',
            }}
          >
            Fleet Portal Sign In
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: '0.86rem',
              color: 'var(--text-secondary)',
              lineHeight: 1.45,
            }}
          >
            Sign in with your Fleet Owner or Fleet Manager credentials to manage operations.
          </p>
        </div>

        {/* Error Alert Box */}
        {error && (
          <div
            id="fleet-login-error-alert"
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.55rem',
              marginBottom: '1.1rem',
              padding: '0.75rem 0.9rem',
              borderRadius: '8px',
              background: 'var(--color-danger-bg)',
              border: '1px solid rgba(185, 28, 28, 0.25)',
              color: 'var(--color-danger)',
              fontSize: '0.82rem',
              fontWeight: 600,
              lineHeight: 1.45,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{error}</span>
          </div>
        )}

        {/* Credentials Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label
              htmlFor="fleet-identifier"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                marginBottom: '0.35rem',
              }}
            >
              Email or Phone
            </label>
            <div style={{ position: 'relative' }}>
              <Mail
                size={16}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              />
              <input
                id="fleet-identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="owner@fleetdomain.com or +91..."
                disabled={submitting}
                className="fleet-input"
                style={{
                  height: '42px',
                  paddingLeft: '2.45rem',
                  borderRadius: '10px',
                  background: 'var(--bg-surface-muted)',
                  borderColor: 'var(--border-subtle)',
                  fontSize: '0.88rem',
                }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="fleet-password"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                marginBottom: '0.35rem',
              }}
            >
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <Lock
                size={16}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              />
              <input
                id="fleet-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                disabled={submitting}
                className="fleet-input"
                style={{
                  height: '42px',
                  paddingLeft: '2.45rem',
                  paddingRight: '2.6rem',
                  borderRadius: '10px',
                  background: 'var(--bg-surface-muted)',
                  borderColor: 'var(--border-subtle)',
                  fontSize: '0.88rem',
                }}
              />
              <button
                type="button"
                id="toggle-fleet-password-visibility"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: '0.6rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0.25rem',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="fleet-btn fleet-btn-primary"
            style={{
              height: '42px',
              width: '100%',
              borderRadius: '10px',
              fontSize: '0.9rem',
              fontWeight: 700,
              marginTop: '0.2rem',
            }}
          >
            {submitting ? (
              <>
                <Loader2 size={16} />
                <span>Signing In...</span>
              </>
            ) : (
              <>
                <span>Sign In to Fleet Portal</span>
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        {/* Footer Security Badge */}
        <div
          style={{
            marginTop: '1.35rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.45rem',
            fontSize: '0.76rem',
            fontWeight: 600,
            color: 'var(--text-muted)',
          }}
        >
          <ShieldCheck size={15} color="var(--color-success)" />
          <span>Protected Fleet Portal · Server-Side Enforced</span>
        </div>
      </div>
    </main>
  );
}
