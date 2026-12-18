'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { tenantApi, authApi } from '../api/corporate';
import type { Office, Tenant } from '../api/types';
import { CorporatePermission, CorporateRole, effectivePortalCorporateRole, roleHas } from './permissions';
import {
  clearSession,
  decodeToken,
  getStoredToken,
  getStoredUser,
  isCorporateManagerRole,
  isPortalRole,
  SessionUser,
  TokenClaims,
} from './session';

export interface PortalSession {
  status: 'loading' | 'anonymous' | 'forbidden' | 'ready';
  user: SessionUser | null;
  claims: TokenClaims | null;
  tenantId: string | null;
  tenant: Tenant | null;
  offices: Office[];
  officeScope: string[] | null;
  corporateRole: CorporateRole | null;
  isCorporateManager: boolean;
  isCorporateAdmin: boolean;
  tenantError: unknown;
  can: (permission: CorporatePermission) => boolean;
  logout: () => Promise<void>;
  acceptSession: (token: string, user: SessionUser) => void;
  reloadTenant: () => Promise<void>;
  switchOffice?: (officeId: string | null) => void;
}

const Ctx = createContext<PortalSession | null>(null);

export function SessionProvider({
  children,
  opsMode = false,
  opsSession,
}: {
  children: React.ReactNode;
  opsMode?: boolean;
  opsSession?: { token: string | null; user: SessionUser | null };
}) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [booted, setBooted] = useState(false);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [offices, setOffices] = useState<Office[]>([]);
  const [tenantError, setTenantError] = useState<unknown>(null);
  const [selectedOfficeScope, setSelectedOfficeScope] = useState<string[] | null>(null);
  const [opsTenantId, setOpsTenantId] = useState<string | null>(null);

  useEffect(() => {
    const storedToken = opsMode ? opsSession?.token ?? null : getStoredToken();
    const storedUser = opsMode ? opsSession?.user ?? null : getStoredUser();
    setToken(storedToken);
    setUser(storedUser);
    setBooted(true);
  }, [opsMode, opsSession?.token, opsSession?.user]);

  useEffect(() => {
    if (!opsMode) return;

    const syncOpsTenant = () => {
      try {
        setOpsTenantId(localStorage.getItem('adhocx_ops_selected_tenant'));
      } catch {
        setOpsTenantId(null);
      }
    };

    syncOpsTenant();
    window.addEventListener('adhocx:ops-tenant-changed', syncOpsTenant);
    return () => window.removeEventListener('adhocx:ops-tenant-changed', syncOpsTenant);
  }, [opsMode]);

  const claims = useMemo(() => {
    if (token) {
      const decoded = decodeToken(token);
      if (decoded) return decoded;
    }
    return null;
  }, [token]);

  const tenantId = opsMode ? opsTenantId ?? claims?.corporateTenantId ?? null : claims?.corporateTenantId ?? null;
  const portalRole = claims?.role
    ? isPortalRole(claims.role) || (opsMode && ['ADMIN', 'OPS'].includes(claims.role.toUpperCase()))
    : false;
  const corporateRole =
    opsMode && claims?.role && ['ADMIN', 'OPS'].includes(claims.role.toUpperCase())
      ? 'CORP_SUPER_ADMIN'
      : effectivePortalCorporateRole(claims?.role);
  const isCorporateManager = !opsMode && isCorporateManagerRole(claims?.role);
  const officeScope = isCorporateManager
    ? null
    : selectedOfficeScope
      || (claims?.corporateOfficeIds && claims.corporateOfficeIds.length > 0
        ? claims.corporateOfficeIds
        : null);

  const acceptSession = useCallback((accessToken: string, sessionUser: SessionUser) => {
    setToken(accessToken);
    setUser(sessionUser);
  }, []);

  const reloadTenant = useCallback(async () => {
    if (!token || !tenantId) {
      setTenant(null);
      setOffices([]);
      setTenantError(null);
      return;
    }
    setTenantError(null);

    const MAX_RETRIES = 2;
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        if (isCorporateManager) {
          setOffices(await tenantApi.offices(tenantId));
          setTenant(null);
          setTenantError(null);
          return;
        }

        const [tenantResult, officesResult] = await Promise.allSettled([
          tenantApi.get(tenantId),
          tenantApi.offices(tenantId),
        ]);

        if (tenantResult.status === 'fulfilled') {
          setTenant(tenantResult.value);
          setOffices(officesResult.status === 'fulfilled' ? officesResult.value : []);
          return;
        } else {
          lastError = tenantResult.reason;
          if (attempt < MAX_RETRIES) {
            await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
            continue;
          }
          setTenant(null);
          setTenantError(lastError);
          setOffices(officesResult.status === 'fulfilled' ? officesResult.value : []);
        }
      } catch (err) {
        lastError = err;
        if (attempt < MAX_RETRIES) {
          await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
          continue;
        }
        setTenantError(err);
        setTenant(null);
        setOffices([]);
      }
    }
  }, [isCorporateManager, tenantId, token]);

  useEffect(() => {
    if (booted && tenantId && (claims?.corporateTenantId || opsMode)) {
      void reloadTenant();
    }
  }, [booted, claims?.corporateTenantId, opsMode, reloadTenant, tenantId]);

  const logout = useCallback(async () => {
    try {
      if (token) {
        await authApi.logout();
      }
    } catch {
      // ignore
    }
    clearSession();
    setToken(null);
    setUser(null);
    window.location.href = '/login';
  }, [token]);

  const switchOffice = useCallback((officeId: string | null) => {
    setSelectedOfficeScope(officeId ? [officeId] : null);
  }, []);

  const value: PortalSession = {
    status: !booted ? 'loading' : !token || !user ? 'anonymous' : !portalRole || (!opsMode && !tenantId) ? 'forbidden' : 'ready',
    user,
    claims,
    tenantId,
    tenant,
    offices,
    officeScope,
    corporateRole: corporateRole || null,
    isCorporateManager,
    isCorporateAdmin: corporateRole === 'CORP_SUPER_ADMIN',
    tenantError,
    can: (p) => roleHas(corporateRole, p),
    logout,
    acceptSession,
    reloadTenant,
    switchOffice,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): PortalSession {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSession must be used within SessionProvider');
  return c;
}
