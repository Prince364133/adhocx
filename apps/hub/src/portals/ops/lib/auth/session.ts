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

export const OPS_TOKEN_KEY = 'adhocx_hub_ops_token';
export const OPS_REFRESH_TOKEN_KEY = 'adhocx_hub_ops_refresh_token';
export const OPS_USER_KEY = 'adhocx_hub_ops_user';
export const OPS_SESSION_COOKIE = 'adhocx_ops_token';

export interface OpsUser {
  id: string;
  role: string;
  fullName: string;
  email: string;
  phone?: string;
}

export type { TokenClaims };

export function decodeToken(token: string | null): TokenClaims | null {
  return decodeJwt(token);
}

export function getStoredOpsToken(): string | null {
  return getPortalToken('ops');
}

export function getStoredOpsRefreshToken(): string | null {
  return getPortalRefreshToken('ops');
}

export function updateOpsTokens(accessToken: string, refreshToken?: string): void {
  updatePortalTokens('ops', accessToken, refreshToken);
}

export function getStoredOpsUser(): OpsUser | null {
  return getPortalUser('ops') as unknown as OpsUser | null;
}

export function setOpsSession(accessToken: string, refreshToken: string | undefined, user: OpsUser): void {
  setPortalSession('ops', accessToken, user as unknown as Record<string, unknown> & { id: string; role: string }, refreshToken);
}

export function clearOpsSession(): void {
  clearPortalSession('ops');
}
