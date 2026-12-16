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
  User,
} from 'lucide-react';
import { decodeToken, isPortalRole, setSession } from '../../lib/auth/session';
import { authApi } from '../../lib/api/corporate';
import type { AuthUser } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import { ThemeToggle } from '../../components/common/Theme/ThemeToggle';
import { PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import styles from './Login.module.css';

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
    <main className={styles.split}>
      {/* ── Left: corporate transportation illustration ── */}
      <section className={styles.visualPanel} aria-hidden="true">
        <Image
          src="/adhocx_Corporate-commute-illustration.jpeg"
          alt=""
          fill
          unoptimized
          priority
          className={styles.visualImage}
        />
        <div className={styles.visualCurve} />
        <div className={styles.visualOverlay} />

        {/* Logo at top-left */}
        <Image
          src="/adhocx_logo.svg"
          alt="Adhoc Corporate"
          width={760}
          height={253}
          priority
          className={styles.visualLogoTop}
        />

        {/* Brand text overlay at bottom-left */}
        <div className={styles.visualBrand}>
          <h2 className={styles.visualHeading}>Simplifying the way your workforce moves.</h2>
          <p className={styles.visualDescription}>Manage employee commutes, track trips and simplify corporate transportation — all in one place.</p>
        </div>
      </section>

      {/* ── Right: login form panel ── */}
      <section className={styles.formPanel} aria-label="Corporate Portal sign in">
        <div className={styles.themeToggle}>
          <ThemeToggle />
        </div>

        <div className={styles.card}>
          {/* Brand */}
          <div className={styles.brand}>
            <h1 className={styles.heading}>Welcome back</h1>
            <p className={styles.subheading}>Sign in to manage your employee transportation.</p>
          </div>

          {/* Error Alert Box */}
          {errorMessage && (
            <div role="alert" className={styles.errorAlert}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ fontWeight: 500, flex: 1 }}>{errorMessage}</div>
            </div>
          )}

          {/* Credentials Form */}
          <form onSubmit={handlePasswordSubmit} className={styles.form}>
            {/* Corporate Email or Mobile Input */}
            <div className={styles.field}>
              <label
                htmlFor="corporate-identifier-password"
                className={styles.label}
              >
                Corporate email or mobile number
              </label>
              <div className={styles.emailWrap}>
                <div className={styles.emailIcon}>
                  <User size={15} />
                </div>
                <input
                  id="corporate-identifier-password"
                  type="text"
                  autoComplete="username"
                  value={loginIdentifier}
                  onChange={(e) => {
                    setLoginIdentifier(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder="name@company.com"
                  required
                  disabled={isLoading}
                  className={`${styles.input} ${styles.emailInput}`}
                />
              </div>
            </div>

            {/* Password with Eye Visibility Toggle */}
            <div className={styles.field}>
              <label
                htmlFor="corporate-password"
                className={styles.label}
              >
                Password
              </label>
              <div className={styles.passwordWrap}>
                <div className={styles.passwordIcon}>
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
                  className={`${styles.input} ${styles.passwordInput}`}
                />
                <button
                  type="button"
                  id="toggle-corporate-password"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className={styles.passwordToggle}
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
              className={styles.submitButton}
            >
              {isLoading ? (
                <>
                  <Loader2 size={16} className="spin" />
                  <span>Signing In...</span>
                </>
              ) : (
                <>
                  <span>Log in</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          {/* Security & Compliance Notice */}
          <div className={styles.secureNote}>
            <ShieldCheck size={14} />
            <span>Secure access to your corporate workspace.</span>
          </div>
        </div>
      </section>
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
