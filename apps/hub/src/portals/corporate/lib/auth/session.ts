import {
  clearPortalSession,
  decodeJwt,
  getPortalRefreshToken,
  getPortalToken,
  getPortalUser,
  setPortalSession,
  updatePortalTokens,
  type TokenClaims,
} from '../../../../lib/auth/hubSession';

export const SESSION_COOKIE = 'adhocx_corporate_token';

export interface SessionUser {
  id: string;
  role: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
}

export type { TokenClaims };

export function decodeToken(token: string | null): TokenClaims | null {
  return decodeJwt(token);
}

export function getStoredToken(): string | null {
  return getPortalToken('corporate');
}

export function getStoredRefreshToken(): string | null {
  return getPortalRefreshToken('corporate');
}

export function updateTokens(accessToken: string, refreshToken?: string): void {
  updatePortalTokens('corporate', accessToken, refreshToken);
}

export function getStoredUser(): SessionUser | null {
  return getPortalUser('corporate') as SessionUser | null;
}

export function setSession(accessToken: string, refreshToken: string | undefined, user: SessionUser): void {
  setPortalSession('corporate', accessToken, user as unknown as Record<string, unknown> & { id: string; role: string }, refreshToken);
}

export function clearSession(): void {
  clearPortalSession('corporate');
}

export const PORTAL_USER_ROLES = ['CORPORATE_ADMIN', 'CORPORATE_MANAGER'] as const;

export function isPortalRole(role: string | undefined | null): boolean {
  return !!role && (PORTAL_USER_ROLES as readonly string[]).includes(role.toUpperCase());
}

export function getSessionClaims(): TokenClaims | null {
  return decodeToken(getStoredToken());
}
