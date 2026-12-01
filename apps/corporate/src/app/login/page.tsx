'use client';

import React, { useState, Suspense } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { decodeToken, isPortalRole, setSession } from '../../lib/auth/session';
import { authApi } from '../../lib/api/corporate';
import type { AuthUser } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { PageLoadingSkeleton } from '@adhocx/ui/page-loading';

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { acceptSession } = useSession();
  const redirectUrl = searchParams.get('redirect') || '/dashboard';

  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);



  const validateCorporateAccess = (accessToken: string, user?: AuthUser | null): { ok: true; role: string } | { ok: false; error: string } => {
    const claims = decodeToken(accessToken);
    const resolvedRole = (user?.role || claims?.role || '').trim();
    const resolvedTenantId = (user?.corporateTenantId || claims?.corporateTenantId || '').trim();

    if (!isPortalRole(resolvedRole)) {
      return {
        ok: false,
        error: resolvedRole
          ? `This account (${resolvedRole}) is not authorized for the Corporate Portal. Please sign in with a Corporate Admin or Corporate Manager account.`
          : 'This account does not have a Corporate Portal role assigned. Please sign in with a Corporate Admin or Corporate Manager account.',
      };
    }

    if (!resolvedTenantId) {
      return {
        ok: false,
        error: 'This account is not linked to a Corporate Portal company yet. Please contact your AdhocX administrator to complete company provisioning.',
      };
    }

    return { ok: true, role: resolvedRole };
  };

  const applySessionAndRedirect = (
    token: string,
    user: { id: string; role: string; fullName: string; email: string; phone: string },
    refreshToken?: string,
  ) => {
    setSession(token, refreshToken, user);
    acceptSession(token, user);
    router.replace(redirectUrl);
  };

  /**
   * Password Authentication Flow (Email or +91 Mobile Number + Password)
   */
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const rawId = loginIdentifier.trim();
    if (!rawId) {
      setErrorMessage('Please enter your corporate email address or mobile number.');
      return;
    }

    let resolvedIdentifier = rawId;
    if (!rawId.includes('@')) {
      const digits = rawId.replace(/\D/g, '');
      if (digits.startsWith('91') && digits.length > 10) {
        resolvedIdentifier = `+91${digits.substring(2)}`;
      } else if (digits.startsWith('0') && digits.length > 10) {
        resolvedIdentifier = `+91${digits.substring(1)}`;
      } else if (digits.length === 10) {
        resolvedIdentifier = `+91${digits}`;
      }
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await authApi.login(resolvedIdentifier, password);
      if (res && res.accessToken) {
        const access = validateCorporateAccess(res.accessToken, res.user);
        if (!access.ok) {
          setErrorMessage(access.error);
          return;
        }
        applySessionAndRedirect(
          res.accessToken,
          {
            id: res.user?.id || '',
            role: access.role,
            fullName: res.user?.fullName || '',
            email: res.user?.email || (rawId.includes('@') ? rawId : ''),
            phone: res.user?.phone || (rawId.includes('@') ? '' : resolvedIdentifier),
          },
          res.refreshToken,
        );
        return;
      }
      throw new Error('Authentication did not return a valid session.');
    } catch (err: any) {
      const msg = err?.message || '';
      if (err?.status === 401) {
        setErrorMessage('Invalid credentials. Please verify your email/mobile number and password.');
      } else {
        setErrorMessage(msg || 'Authentication failed. Please check your network connection.');
      }
    } finally {
      setIsLoading(false);
    }
  };



  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        backgroundColor: 'var(--bg-canvas, #F8FAFC)',
        background:
          'radial-gradient(ellipse 90% 70% at 50% 0%, var(--brand-primary-subtle), var(--bg-canvas, #F8FAFC))',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        position: 'relative',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Floating Theme Toggle */}
      <div style={{ position: 'absolute', top: 16, right: 20, zIndex: 50 }}>
        <ThemeToggle />
      </div>

      {/* Decorative ambient background accents */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '-100px',
          right: '-80px',
          width: '380px',
          height: '380px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(var(--brand-primary-rgb), 0.18) 0%, rgba(0,0,0,0) 70%)',
          pointerEvents: 'none',
          filter: 'blur(45px)',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          bottom: '-100px',
          left: '-60px',
          width: '360px',
          height: '360px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(var(--login-glow-rgb), 0.15) 0%, rgba(0,0,0,0) 70%)',
          pointerEvents: 'none',
          filter: 'blur(45px)',
        }}
      />

      <div
        style={{
          width: '100%',
          maxWidth: '430px',
          backgroundColor: 'var(--bg-surface, #FFFFFF)',
          borderRadius: '16px',
          border: '1px solid var(--border-subtle, #E2E8F0)',
          boxShadow: 'var(--shadow-elevated, 0 20px 40px -15px rgba(0, 0, 0, 0.25))',
          padding: '1.75rem 2rem',
          position: 'relative',
          zIndex: 10,
          boxSizing: 'border-box',
        }}
      >
        {/* Header & Brand Logo */}
        <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
          <Image
            src="/adhocx_logo.png"
            alt="AdhocX"
            width={760}
            height={253}
            unoptimized
            style={{ display: 'block', width: '160px', height: 'auto', margin: '0 auto 0.75rem', objectFit: 'contain' }}
          />

          <div
            style={{
              fontSize: '1.38rem',
              fontWeight: 800,
              letterSpacing: '-0.025em',
              color: 'var(--text-primary, #0F172A)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              lineHeight: 1.2,
            }}
          >
            Corporate Portal
          </div>

          <p
            style={{
              fontSize: '0.78rem',
              color: 'var(--text-muted, #64748B)',
              marginTop: '0.25rem',
              fontWeight: 500,
              lineHeight: 1.35,
            }}
          >
            Enterprise Commute Management & Fleet Governance
          </p>
        </div>

        {/* Error Alert Box */}
        {errorMessage && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.55rem',
              padding: '0.65rem 0.8rem',
              borderRadius: '8px',
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger-border)',
              color: 'var(--color-danger, #DC2626)',
              fontSize: '0.78rem',
              lineHeight: 1.4,
              marginBottom: '1rem',
              boxSizing: 'border-box',
            }}
          >
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontWeight: 500, flex: 1 }}>{errorMessage}</div>
          </div>
        )}

        {/* Credentials Form (Password Mode) */}
        {true && (
          <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {/* Corporate Email or Mobile Input */}
            <div style={{ width: '100%', boxSizing: 'border-box' }}>
              <label
                htmlFor="corporate-identifier-password"
                style={{
                  display: 'block',
                  fontSize: '0.77rem',
                  fontWeight: 700,
                  color: 'var(--text-secondary, #334155)',
                  marginBottom: '0.35rem',
                }}
              >
                Corporate Email or Mobile Number
              </label>
              <input
                id="corporate-identifier-password"
                type="text"
                autoComplete="username"
                value={loginIdentifier}
                onChange={(e) => {
                  setLoginIdentifier(e.target.value);
                  setErrorMessage(null);
                }}
                placeholder="admin@company.com or 9876543210"
                required
                disabled={isLoading}
                style={{
                  width: '100%',
                  height: 38,
                  padding: '0 0.85rem',
                  borderRadius: '8px',
                  border: '1.5px solid var(--border-strong, #CBD5E1)',
                  backgroundColor: 'var(--bg-input, #FFFFFF)',
                  color: 'var(--text-primary, #0F172A)',
                  fontSize: '0.84rem',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Password with Eye Visibility Toggle */}
            <div style={{ width: '100%', boxSizing: 'border-box' }}>
              <label
                htmlFor="corporate-password"
                style={{
                  display: 'block',
                  fontSize: '0.77rem',
                  fontWeight: 700,
                  color: 'var(--text-secondary, #334155)',
                  marginBottom: '0.35rem',
                }}
              >
                Password
              </label>
              <div style={{ position: 'relative', width: '100%', boxSizing: 'border-box' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: '0.85rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted, #94A3B8)',
                    display: 'flex',
                    alignItems: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  <Lock size={15} />
                </div>
                <input
                  id="corporate-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  disabled={isLoading}
                  style={{
                    width: '100%',
                    height: 38,
                    padding: '0 2.3rem 0 2.4rem',
                    borderRadius: '8px',
                    border: '1.5px solid var(--border-strong, #CBD5E1)',
                    backgroundColor: 'var(--bg-input, #FFFFFF)',
                    color: 'var(--text-primary, #0F172A)',
                    fontSize: '0.84rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
                <button
                  type="button"
                  id="toggle-corporate-password"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute',
                    right: '0.65rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted, #94A3B8)',
                    cursor: 'pointer',
                    padding: '0.2rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {/* Primary Submit Button */}
            <button
              type="submit"
              id="corporate-login-submit-btn"
              disabled={isLoading}
              style={{
                marginTop: '0.25rem',
                width: '100%',
                height: 40,
                backgroundColor: 'var(--brand-action)',
                backgroundImage: 'linear-gradient(135deg, var(--brand-action) 0%, var(--brand-action-hover) 100%)',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                fontSize: '0.88rem',
                fontWeight: 700,
                cursor: isLoading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.45rem',
                boxShadow: '0 4px 12px rgba(var(--brand-primary-rgb), 0.3)',
                opacity: isLoading ? 0.8 : 1,
                boxSizing: 'border-box',
              }}
            >
              {isLoading ? (
                <>
                  <Loader2 size={16} className="spin" />
                  <span>Signing In...</span>
                </>
              ) : (
                <>
                  <span>Sign In as Corporate Admin</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>
        )}

        {/* Security & Compliance Notice */}
        <div
          style={{
            marginTop: '1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            fontSize: '0.7rem',
            color: 'var(--text-muted, #64748B)',
            fontWeight: 600,
          }}
        >
          <ShieldCheck size={14} color="var(--color-success)" />
          <span>Encrypted with Corporate Multi-Tenant Isolation</span>
        </div>
      </div>
    </main>
  );
}

export default function CorporateLoginPage() {
  return (
    <Suspense
      fallback={
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', backgroundColor: 'var(--bg-canvas)', padding: 16 }}>
          <PageLoadingSkeleton variant="auth" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
