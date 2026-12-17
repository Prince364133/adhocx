'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BellRing, MapPin, ShieldAlert, X } from 'lucide-react';
import { getApiBaseUrl } from '../api/client';
import { useSession } from '../auth/SessionContext';
import { HUB_MOCK_MODE } from '../../../../mock/mockRouter';

export const CORPORATE_REALTIME_EVENTS = [
  'OFFICE_ARRIVED_100M',
  'ROUTE_STOP_NO_SHOW',
  'EMPLOYEE_NO_SHOW',
  'ATTENDANCE_NO_SHOW',
  'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
  'ROUTE_TOGGLED',
  'ROUTE_CANCELLED',
  'ROUTES_RECREATED',
  'CORPORATE_ROUTE_ASSIGNED',
  'CORPORATE_DISPATCH_DRIVERS_NOT_FOUND',
  'ROUTE_COMPLETED',
  'NEW_NOTIFICATION',
] as const;

export type CorporateRealtimeEventName = (typeof CORPORATE_REALTIME_EVENTS)[number] | string;

export interface CorporateRealtimeEvent {
  event: string;
  payload: Record<string, any>;
  receivedAt: number;
}

type Listener = (evt: CorporateRealtimeEvent) => void;

interface RealtimeToast {
  id: string;
  title: string;
  body: string;
  tone: 'info' | 'warning' | 'success';
  href?: string;
}

interface CorporateRealtimeCtxValue {
  connected: boolean;
  lastEvent: CorporateRealtimeEvent | null;
  subscribe: (events: CorporateRealtimeEventName[], cb: Listener) => () => void;
}

const CorporateRealtimeCtx = createContext<CorporateRealtimeCtxValue>({
  connected: false,
  lastEvent: null,
  subscribe: () => () => undefined,
});

function buildToastFromEvent(eventName: string, payload: Record<string, any>): RealtimeToast | null {
  const id = `${eventName}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  switch (eventName) {
    case 'OFFICE_ARRIVED_100M': {
      const driverName = payload.driverName || 'Cab driver';
      const vehicleNumber = payload.vehicleNumber || 'Cab';
      const officeName = payload.officeName || 'Office';
      const dist = payload.distanceMeters ?? '<=100';
      return {
        id,
        title: `Cab arrived near ${officeName}`,
        body: `${driverName} (${vehicleNumber}) is within ${dist}m of ${officeName}.`,
        tone: 'success',
        href: payload.routeId ? `/routes/${payload.routeId}` : '/routes',
      };
    }
    case 'EMPLOYEE_NO_SHOW':
    case 'ROUTE_STOP_NO_SHOW': {
      const emp = payload.employeeName || payload.employeeId || 'Employee';
      const reason = payload.reason || payload.notes || 'Did not board within 5m waiting window';
      return {
        id,
        title: `Employee No-Show: ${emp}`,
        body: String(reason),
        tone: 'warning',
        href: payload.routeId ? `/routes/${payload.routeId}` : '/cancellations',
      };
    }
    case 'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW': {
      const targetId = payload.loginRouteId ?? payload.logoutRouteId ?? payload.routeId;
      return {
        id,
        title: 'Return Trip Auto-Cancelled',
        body: 'Paired logout trip cancelled after morning no-show; logout route updated.',
        tone: 'info',
        href: targetId ? `/routes/${targetId}` : '/routes',
      };
    }
    case 'CORPORATE_DISPATCH_DRIVERS_NOT_FOUND':
      return {
        id,
        title: 'No Nearby Driver Found',
        body: `Route #${String(payload.routeId || '').slice(0, 8)} escalated to operations team.`,
        tone: 'warning',
        href: payload.routeId ? `/routes/${payload.routeId}` : '/routes',
      };
    case 'ROUTES_RECREATED':
      return {
        id,
        title: 'Routes Updated',
        body: 'Planned routes have been automatically recalculated after roster/address changes.',
        tone: 'info',
        href: '/routes',
      };
    default:
      return null;
  }
}

export function CorporateRealtimeProvider({ children }: { children: React.ReactNode }) {
  const { status, user, tenantId } = useSession();
  const router = useRouter();
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<CorporateRealtimeEvent | null>(null);
  const [toasts, setToasts] = useState<RealtimeToast[]>([]);
  const listenersRef = useRef<Set<{ events: Set<string>; cb: Listener }>>(new Set());
  const toastTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const subscribe = useCallback((events: CorporateRealtimeEventName[], cb: Listener) => {
    const entry = { events: new Set(events), cb };
    listenersRef.current.add(entry);
    return () => {
      listenersRef.current.delete(entry);
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    if (HUB_MOCK_MODE) return;
    if (status !== 'ready' || !user?.id) return;
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;

    const channel =
      user.role === 'CORPORATE_ADMIN' && tenantId ? `corporate:${tenantId}` : `user:${user.id}`;
    const url = `${getApiBaseUrl()}/notifications/events?channel=${encodeURIComponent(channel)}`;

    let cancelled = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const dispatch = (eventName: string, rawData: string) => {
      let parsed: Record<string, any>;
      try {
        const json = JSON.parse(rawData);
        parsed = (json && typeof json === 'object' ? json.payload ?? json : {}) as Record<string, any>;
      } catch {
        parsed = {};
      }
      const evt: CorporateRealtimeEvent = {
        event: eventName,
        payload: parsed,
        receivedAt: Date.now(),
      };
      setLastEvent(evt);

      for (const entry of listenersRef.current) {
        if (entry.events.size === 0 || entry.events.has(eventName) || entry.events.has('*')) {
          try {
            entry.cb(evt);
          } catch {
            // Isolate per-listener failure
          }
        }
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('adhocx:notifications-updated'));
      }

      const toast = buildToastFromEvent(eventName, parsed);
      if (toast) {
        setToasts((prev) => [toast, ...prev].slice(0, 4));
        const timerId = setTimeout(() => {
          toastTimersRef.current.delete(timerId);
          setToasts((prev) => prev.filter((t) => t.id !== toast.id));
        }, 8000);
        toastTimersRef.current.add(timerId);
      }
    };

    const connect = () => {
      if (cancelled) return;
      es = new EventSource(url, { withCredentials: true });
      es.onopen = () => {
        if (cancelled) return;
        attempts = 0;
        setConnected(true);
      };

      for (const eventName of CORPORATE_REALTIME_EVENTS) {
        es.addEventListener(eventName, (message: MessageEvent) => {
          dispatch(eventName, message.data);
        });
      }

      es.onmessage = (message: MessageEvent) => {
        try {
          const decoded = JSON.parse(message.data);
          if (decoded && typeof decoded === 'object' && typeof decoded.event === 'string') {
            dispatch(decoded.event, message.data);
          }
        } catch {
          // Ignore malformed keepalive/message frames
        }
      };

      es.onerror = () => {
        setConnected(false);
        try {
          es?.close();
        } catch {
          // ignore
        }
        if (cancelled) return;
        const delayMs = Math.min(30_000, 1500 * Math.pow(2, Math.min(attempts, 5)));
        attempts += 1;
        reconnectTimer = setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      cancelled = true;
      setConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      for (const timerId of toastTimersRef.current) {
        clearTimeout(timerId);
      }
      toastTimersRef.current.clear();
      try {
        es?.close();
      } catch {
        // ignore
      }
    };
  }, [status, user?.id, user?.role, tenantId]);

  return (
    <CorporateRealtimeCtx.Provider value={{ connected, lastEvent, subscribe }}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            maxWidth: 380,
            width: 'calc(100vw - 40px)',
          }}
        >
          {toasts.map((toast) => {
            const borderColor =
              toast.tone === 'success'
                ? '#10B981'
                : toast.tone === 'warning'
                  ? '#F59E0B'
                  : 'var(--brand-primary)';
            return (
              <div
                key={toast.id}
                role="status"
                onClick={() => {
                  dismissToast(toast.id);
                  if (toast.href) router.push(toast.href);
                }}
                style={{
                  cursor: toast.href ? 'pointer' : 'default',
                  padding: '12px 14px',
                  borderRadius: 12,
                  backgroundColor: 'var(--bg-surface)',
                  border: `1px solid ${borderColor}`,
                  boxShadow: '0 10px 25px rgba(0,0,0,0.12)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                }}
              >
                <div style={{ color: borderColor, marginTop: 2, flexShrink: 0 }}>
                  {toast.tone === 'success' ? (
                    <MapPin size={18} />
                  ) : toast.tone === 'warning' ? (
                    <ShieldAlert size={18} />
                  ) : (
                    <BellRing size={18} />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {toast.title}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, lineHeight: 1.4 }}>
                    {toast.body}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss alert"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissToast(toast.id);
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    padding: 2,
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </CorporateRealtimeCtx.Provider>
  );
}

export function useCorporateRealtime(
  events?: CorporateRealtimeEventName[],
  onEvent?: Listener,
): CorporateRealtimeCtxValue {
  const ctx = useContext(CorporateRealtimeCtx);
  const eventsKey = (events ?? []).join('|');
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    if (!cbRef.current || !events || events.length === 0) return;
    return ctx.subscribe(events, (evt) => cbRef.current?.(evt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.subscribe, eventsKey]);

  return ctx;
}
