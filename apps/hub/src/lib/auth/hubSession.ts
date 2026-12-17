export type HubPortal = 'admin' | 'ops' | 'corporate' | 'fleet';

export interface HubUser {
  id: string;
  role: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  [key: string]: unknown;
}

export interface TokenClaims {
  id?: string;
  sub?: string;
  role?: string;
  corporateTenantId?: string;
  corporateRole?: string;
  corporateOfficeIds?: string[];
  exp?: number;
  [key: string]: unknown;
}

const PORTAL_STORAGE_KEYS: Record<
  HubPortal,
  { token: string; refresh: string; user: string; legacyToken: string }
> = {
  admin: {
    token: 'adhocx_hub_admin_token',
    refresh: 'adhocx_hub_admin_refresh_token',
    user: 'adhocx_hub_admin_user',
    legacyToken: 'adhocx_admin_token',
  },
  ops: {
    token: 'adhocx_hub_ops_token',
    refresh: 'adhocx_hub_ops_refresh_token',
    user: 'adhocx_hub_ops_user',
    legacyToken: 'adhocx_ops_token',
  },
  corporate: {
    token: 'adhocx_hub_corporate_token',
    refresh: 'adhocx_hub_corporate_refresh_token',
    user: 'adhocx_hub_corporate_user',
    legacyToken: 'adhocx_corporate_token',
  },
  fleet: {
    token: 'adhocx_hub_fleet_token',
    refresh: 'adhocx_hub_fleet_refresh_token',
    user: 'adhocx_hub_fleet_user',
    legacyToken: 'adhocx_fleet_token',
  },
};

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(host)
    ) {
      return `${window.location.protocol}//${host}:7001/api/v1`;
    }
    if (process.env.NEXT_PUBLIC_API_URL) {
      return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, '');
    }
    if (host.includes('adhocx.com')) {
      return 'https://api.adhocx.com/api/v1';
    }
    return `${window.location.origin}/api/v1`;
  }
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  return process.env.NODE_ENV === 'production'
    ? 'https://api.adhocx.com/api/v1'
    : 'http://localhost:7001/api/v1';
}

export function decodeJwt(token: string | null): TokenClaims | null {
  if (!token) return null;
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = decodeURIComponent(
      atob(padded)
        .split('')
        .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join(''),
    );
    const claims = JSON.parse(json);
    return claims && typeof claims === 'object' ? (claims as TokenClaims) : null;
  } catch {
    return null;
  }
}

export function getPortalToken(portal: HubPortal): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const keys = PORTAL_STORAGE_KEYS[portal];
    return localStorage.getItem(keys.token) || localStorage.getItem(keys.legacyToken) || null;
  } catch {
    return null;
  }
}

export function getPortalRefreshToken(portal: HubPortal): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(PORTAL_STORAGE_KEYS[portal].refresh) || null;
  } catch {
    return null;
  }
}

export function getPortalUser(portal: HubPortal): HubUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PORTAL_STORAGE_KEYS[portal].user);
    if (raw) return JSON.parse(raw) as HubUser;
    const token = getPortalToken(portal);
    const claims = decodeJwt(token);
    if (!claims) return null;
    return {
      id: String(claims.id || claims.sub || ''),
      role: String(claims.role || ''),
      fullName: (claims.fullName as string) || null,
      email: (claims.email as string) || null,
      phone: (claims.phone as string) || null,
    };
  } catch {
    return null;
  }
}

export function setPortalSession(
  portal: HubPortal,
  accessToken: string,
  user: HubUser | null,
  refreshToken?: string,
): void {
  if (typeof window === 'undefined') return;
  const keys = PORTAL_STORAGE_KEYS[portal];
  localStorage.setItem(keys.token, accessToken);
  if (refreshToken) localStorage.setItem(keys.refresh, refreshToken);
  if (user) {
    localStorage.setItem(keys.user, JSON.stringify(user));
  } else {
    const claims = decodeJwt(accessToken);
    if (claims) {
      localStorage.setItem(
        keys.user,
        JSON.stringify({
          id: String(claims.id || claims.sub || ''),
          role: String(claims.role || ''),
          email: claims.email || null,
          phone: claims.phone || null,
        }),
      );
    }
  }
  window.dispatchEvent(new CustomEvent('hubSessionUpdated', { detail: { portal } }));
}

export function updatePortalTokens(
  portal: HubPortal,
  accessToken: string,
  refreshToken?: string,
): void {
  if (typeof window === 'undefined') return;
  const keys = PORTAL_STORAGE_KEYS[portal];
  localStorage.setItem(keys.token, accessToken);
  if (refreshToken) localStorage.setItem(keys.refresh, refreshToken);
  window.dispatchEvent(new CustomEvent('hubSessionUpdated', { detail: { portal } }));
}

export function clearPortalSession(portal: HubPortal): void {
  if (typeof window === 'undefined') return;
  const keys = PORTAL_STORAGE_KEYS[portal];
  localStorage.removeItem(keys.token);
  localStorage.removeItem(keys.refresh);
  localStorage.removeItem(keys.user);
  window.dispatchEvent(new CustomEvent('hubSessionUpdated', { detail: { portal } }));
}

export function getAllPortalStatuses(): Record<HubPortal, { signedIn: boolean; user: HubUser | null }> {
  return {
    admin: { signedIn: !!getPortalToken('admin'), user: getPortalUser('admin') },
    ops: { signedIn: !!getPortalToken('ops'), user: getPortalUser('ops') },
    corporate: { signedIn: !!getPortalToken('corporate'), user: getPortalUser('corporate') },
    fleet: { signedIn: !!getPortalToken('fleet'), user: getPortalUser('fleet') },
  };
}

const SINGLE_PORTAL_PREFIXES = [
  '/trips/admin/',
  '/trips/fleet/',
  '/trips/ops-route/',
  '/trips/corporate-route/',
  '/trips/corporate-live',
  '/trips/corporate-custom/',
  '/trips/corporate-booking/',
  '/drivers/admin/',
  '/drivers/ops/',
  '/drivers/fleet/',
];

export function isMergedHubPage(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname;
  if (p === '/trips/all' || p === '/drivers/all') return true;
  if ((p.startsWith('/trips/') || p.startsWith('/drivers/')) && !SINGLE_PORTAL_PREFIXES.some((pre) => p.startsWith(pre))) {
    return true;
  }
  return false;
}
