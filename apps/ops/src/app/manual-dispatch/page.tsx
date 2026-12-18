'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, RefreshCw, Users, X } from 'lucide-react';
import type {
  OpsDispatchConfigDto,
  OpsDriverTelemetryFixDto,
  OpsManualDispatchMetricsDto,
  OpsManualRequirementDetailDto,
  OpsManualRequirementListItemDto,
  OpsOnlineDriverDto,
  OpsRoutePointDto,
} from '@adhocx/contracts';
import { getApiBaseUrl, opsApi } from '../../lib/api/opsClient';
import type { CorporateRouteItem, EligibleDriversResponse } from '../../lib/api/opsTypes';
import { useToast } from '../../components/common/ToastProvider';
import { Button } from '../../components/common/Button';
import { DispatchModeControls } from '../../components/manual-dispatch/DispatchModeControls';
import { RequirementQueuePanel } from '../../components/manual-dispatch/RequirementQueuePanel';
import { OpsDispatchMap } from '../../components/manual-dispatch/OpsDispatchMap';
import { DriverListDrawer } from '../../components/manual-dispatch/DriverListDrawer';
import { RequirementAssignmentDrawer } from '../../components/manual-dispatch/RequirementAssignmentDrawer';
import { CorporateRouteAssignmentDrawer } from '../../components/manual-dispatch/CorporateRouteAssignmentDrawer';
import { haversineKm, normalizedRoutePoints, RequirementQueue } from '../../lib/manualDispatch';

const POLL_MS = 12000;

function ManualDispatchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const corporateRouteId = searchParams.get('corporateRouteId')?.trim() || '';
  const corporateTenantId = searchParams.get('tenantId')?.trim() || '';

  const toast = useToast();
  const [corporateRoute, setCorporateRoute] = useState<CorporateRouteItem | null>(null);
  const [corporateRouteLoading, setCorporateRouteLoading] = useState(false);
  const [corporateEligibleDrivers, setCorporateEligibleDrivers] = useState<EligibleDriversResponse | null>(null);
  const [config, setConfig] = useState<OpsDispatchConfigDto | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const [rejectionAlert, setRejectionAlert] = useState<{
    driverName: string;
    requirementId: string;
    reason?: string;
    kind: 'DECLINED' | 'EXPIRED';
  } | null>(null);
  const [metrics, setMetrics] = useState<(OpsManualDispatchMetricsDto & { streams?: { channels: number; sinks: number; streamsByUser: number } }) | null>(null);
  const [queue, setQueue] = useState<RequirementQueue>('NEEDS_MANUAL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [requirements, setRequirements] = useState<OpsManualRequirementListItemDto[]>([]);
  const [requirementsTotal, setRequirementsTotal] = useState(0);
  const [requirementsLoading, setRequirementsLoading] = useState(true);

  const [selectedRequirementId, setSelectedRequirementId] = useState<string | null>(null);
  const [requirementDetail, setRequirementDetail] = useState<OpsManualRequirementDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [drivers, setDrivers] = useState<OpsOnlineDriverDto[]>([]);
  const [driversLoading, setDriversLoading] = useState(false);
  const [driverListOpen, setDriverListOpen] = useState(false);

  const [selectedDriver, setSelectedDriver] = useState<OpsOnlineDriverDto | null>(null);
  const [hoveredDriverId, setHoveredDriverId] = useState<string | null>(null);

  const [assignDriver, setAssignDriver] = useState<OpsOnlineDriverDto | null>(null);
  const [assignOpen, setAssignOpen] = useState<boolean>(() => Boolean(corporateRouteId));
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [search]);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    try {
      const next = await opsApi.getManualDispatchConfig();
      setConfig(next);
      setConfigError(null);
    } catch (err: any) {
      const msg = err?.message || 'Failed to load dispatch config';
      setConfigError(msg);
      toast.error(msg, 'Config error');
    } finally {
      setConfigLoading(false);
    }
  }, [toast]);

  const loadRequirements = useCallback(async () => {
    setRequirementsLoading(true);
    try {
      const res = await opsApi.getManualDispatchRequirements({
        queue,
        search: debouncedSearch || undefined,
        limit: 100,
      });
      setRequirements(res.items ?? []);
      setRequirementsTotal(res.total ?? 0);
    } catch (err: any) {
      setRequirements([]);
      toast.error(err?.message || 'Failed to load requirements', 'Queue error');
    } finally {
      setRequirementsLoading(false);
    }
  }, [queue, debouncedSearch, toast]);

  const loadRequirementDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      setRequirementDetail(await opsApi.getManualDispatchRequirement(id));
    } catch (err: any) {
      setRequirementDetail(null);
      toast.error(err?.message || 'Failed to load requirement detail', 'Detail error');
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  const loadDrivers = useCallback(async (requirementId?: string | null) => {
    setDriversLoading(true);
    try {
      if (requirementId) {
        const res = await opsApi.getManualDispatchOnlineDrivers({
          nearRequirementId: requirementId,
          verificationStatus: 'VERIFIED',
          availabilityStatus: 'AVAILABLE',
          limit: 500,
        });
        setDrivers(res.items ?? []);
      } else {
        const [locatedRes, allOnlineRes] = await Promise.all([
          opsApi.getManualDispatchOnlineDrivers({
            verificationStatus: 'VERIFIED',
            availabilityStatus: 'AVAILABLE',
            limit: 500,
          }),
          opsApi
            .searchManualDispatchDrivers({
              verificationStatus: 'VERIFIED',
              availabilityStatus: 'AVAILABLE',
              includeOffline: 'true',
              limit: 500,
            })
            .catch(() => ({ items: [] as OpsOnlineDriverDto[] })),
        ]);
        const byId = new Map<string, OpsOnlineDriverDto>();
        for (const d of locatedRes.items ?? []) {
          byId.set(d.driverId, d);
        }
        for (const d of allOnlineRes.items ?? []) {
          if (!byId.has(d.driverId)) {
            byId.set(d.driverId, d);
          }
        }
        setDrivers(Array.from(byId.values()));
      }
    } catch (err: any) {
      setDrivers([]);
      toast.error(err?.message || 'Failed to load online drivers', 'Drivers error');
    } finally {
      setDriversLoading(false);
    }
  }, [toast]);

  const loadMetrics = useCallback(async () => {
    try {
      setMetrics(await opsApi.getManualDispatchMetrics());
    } catch {
      // metrics are best-effort; the page works without them
    }
  }, []);

  const loadCorporateRoute = useCallback(async (routeId: string) => {
    setCorporateRouteLoading(true);
    try {
      const [routeData, eligData] = await Promise.all([
        opsApi.getRouteById(routeId, true),
        opsApi.getEligibleDrivers(routeId).catch(() => null),
      ]);
      let enrichedRoute = routeData;
      if (
        !routeData.directions?.encodedPolyline &&
        !(routeData.directions?.decodedPath && routeData.directions.decodedPath.length >= 2) &&
        !routeData.encodedPolyline
      ) {
        const dir = await opsApi.getRouteDirections(routeId, false).catch(() => null);
        if (dir) {
          enrichedRoute = { ...routeData, directions: dir };
        }
      }
      setCorporateRoute(enrichedRoute);
      setCorporateEligibleDrivers(eligData);
    } catch (err: any) {
      setCorporateRoute(null);
      toast.error(err?.message || 'Failed to load corporate route details', 'Route error');
    } finally {
      setCorporateRouteLoading(false);
    }
  }, [toast]);

  const refreshAll = useCallback(() => {
    void loadConfig();
    void loadRequirements();
    void loadMetrics();
    if (corporateRouteId) {
      void loadCorporateRoute(corporateRouteId);
      void loadDrivers(null);
      return;
    }
    if (selectedRequirementId) void loadRequirementDetail(selectedRequirementId);
    void loadDrivers(selectedRequirementId);
  }, [loadConfig, loadRequirements, loadMetrics, loadCorporateRoute, corporateRouteId, loadRequirementDetail, loadDrivers, selectedRequirementId]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    void loadRequirements();
  }, [loadRequirements]);

  useEffect(() => {
    if (corporateRouteId) {
      setCorporateRoute(null);
      setCorporateEligibleDrivers(null);
      setSelectedDriver(null);
      setAssignDriver(null);
      setHoveredDriverId(null);
      setAssignOpen(true);
      void loadCorporateRoute(corporateRouteId);
      void loadDrivers(null);
      return;
    }
    setCorporateRoute(null);
    setCorporateEligibleDrivers(null);
    setHoveredDriverId(null);
  }, [corporateRouteId, loadCorporateRoute, loadDrivers]);

  useEffect(() => {
    if (corporateRouteId) return;
    if (!selectedRequirementId) {
      setRequirementDetail(null);
      setSelectedDriver(null);
      void loadDrivers(null);
      return;
    }
    void loadRequirementDetail(selectedRequirementId);
    void loadDrivers(selectedRequirementId);
  }, [corporateRouteId, selectedRequirementId, loadRequirementDetail, loadDrivers]);

  useEffect(() => {
    const id = window.setInterval(refreshAll, POLL_MS);
    return () => window.clearInterval(id);
  }, [refreshAll]);

  // Live driver fixes: merge streamed positions into the online-driver list so the map moves
  // between polls. Falls back to the 12 s poll when the stream is unavailable.
  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const applyDriver = (d: OpsOnlineDriverDto, f: OpsDriverTelemetryFixDto): OpsOnlineDriverDto => ({
      ...d,
      currentLat: f.lat,
      currentLng: f.lng,
      heading: f.heading ?? d.heading,
      speedKph: f.speedKph ?? d.speedKph,
      locationAccuracyM: f.accuracyM ?? d.locationAccuracyM,
      locationUpdatedAt: new Date(f.updatedAt).toISOString(),
      locationFreshness: 'LIVE',
    });

    let newDriverTimer: ReturnType<typeof setTimeout> | null = null;
    const applyFixes = (raw: string) => {
      let fixes: OpsDriverTelemetryFixDto[];
      try {
        fixes = JSON.parse(raw);
      } catch {
        return;
      }
      if (!Array.isArray(fixes)) return;
      const byId = new Map(fixes.map((f) => [f.driverId, f]));
      let sawUnknownDriver = false;
      setDrivers((prev) => {
        const known = new Set(prev.map((d) => d.driverId));
        for (const id of byId.keys()) {
          if (!known.has(id)) {
            sawUnknownDriver = true;
            break;
          }
        }
        return prev.map((d) => (byId.has(d.driverId) ? applyDriver(d, byId.get(d.driverId)!) : d));
      });
      setSelectedDriver((prev) => (prev && byId.has(prev.driverId) ? applyDriver(prev, byId.get(prev.driverId)!) : prev));
      if (sawUnknownDriver && !newDriverTimer) {
        newDriverTimer = setTimeout(() => {
          newDriverTimer = null;
          void loadDrivers(corporateRouteId ? null : selectedRequirementId);
          if (corporateRouteId) {
            void opsApi
              .getEligibleDrivers(corporateRouteId)
              .then(setCorporateEligibleDrivers)
              .catch(() => undefined);
          }
        }, 400);
      }
    };

    const schedule = () => {
      if (closed) return;
      const delay = Math.min(1000 * 2 ** attempt++, 30000);
      retryTimer = setTimeout(() => void connect(), delay);
    };

    const connect = async () => {
      if (closed) return;
      try {
        const { ticket } = await opsApi.createStreamTicket();
        if (closed) return;
        es = new EventSource(
          `${getApiBaseUrl()}/ops/manual-dispatch/drivers/live-stream?ticket=${encodeURIComponent(ticket)}`,
        );
        es.addEventListener('fixes', (ev) => applyFixes((ev as MessageEvent).data));
        const drop = () => {
          es?.close();
          es = null;
          schedule();
        };
        es.addEventListener('reauth', drop);
        es.onerror = drop;
        es.onopen = () => {
          attempt = 0;
        };
      } catch {
        schedule();
      }
    };

    void connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (newDriverTimer) clearTimeout(newDriverTimer);
      es?.close();
    };
  }, [corporateRouteId, selectedRequirementId, loadDrivers]);

  const refreshAllRef = useRef(refreshAll);
  refreshAllRef.current = refreshAll;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  // Ops dispatch events: refresh the queue/detail promptly on manual-offer lifecycle events
  // and surface immediate rejection/expiry/acceptance popups to the operator.
  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        refreshAllRef.current();
      }, 250);
    };

    const handleLifecycleEvent = (evt: { event?: string; payload?: Record<string, any> }) => {
      const event = evt?.event;
      const payload = evt?.payload ?? {};
      const driverName = String(payload.driverName || 'Driver');
      if (event === 'MANUAL_OFFER_DECLINED') {
        const reason = payload.reason ? String(payload.reason) : undefined;
        setRejectionAlert({
          driverName,
          requirementId: String(payload.requirementId || ''),
          reason,
          kind: 'DECLINED',
        });
        toastRef.current.error(
          `${driverName} rejected the manual trip offer${reason ? ` (${reason})` : ''}. Please assign another driver.`,
          'Driver rejected ride',
        );
      } else if (event === 'MANUAL_OFFER_EXPIRED') {
        setRejectionAlert({
          driverName,
          requirementId: String(payload.requirementId || ''),
          kind: 'EXPIRED',
        });
        toastRef.current.warning(
          `Manual offer to ${driverName} expired without response. Please assign another driver.`,
          'Manual offer expired',
        );
      } else if (event === 'MANUAL_OFFER_ACCEPTED') {
        setRejectionAlert((prev) => (prev?.requirementId === payload.requirementId ? null : prev));
        toastRef.current.success(`${driverName} accepted the trip assignment.`, 'Trip assigned');
      } else if (event === 'REQUIREMENT_NEEDS_MANUAL') {
        toastRef.current.info(
          `A requirement entered the manual dispatch queue (${String(payload.manualQueueReason || 'MANUAL').replace(/_/g, ' ')}).`,
          'Manual dispatch needed',
        );
      }
    };

    const schedule = () => {
      if (closed) return;
      const delay = Math.min(1000 * 2 ** attempt++, 30000);
      retryTimer = setTimeout(() => void connect(), delay);
    };

    const connect = async () => {
      if (closed) return;
      try {
        const { ticket } = await opsApi.createStreamTicket();
        if (closed) return;
        const channel = encodeURIComponent('ops:manual-dispatch');
        es = new EventSource(
          `${getApiBaseUrl()}/notifications/events?channel=${channel}&ticket=${encodeURIComponent(ticket)}`,
        );
        es.onmessage = (ev) => {
          try {
            const evt = JSON.parse(ev.data);
            if (evt?.event && evt.event !== 'heartbeat') {
              handleLifecycleEvent(evt);
              scheduleRefresh();
            }
          } catch {
            // ignore malformed frames
          }
        };
        const drop = () => {
          es?.close();
          es = null;
          schedule();
        };
        es.onerror = drop;
        es.onopen = () => {
          attempt = 0;
        };
      } catch {
        schedule();
      }
    };

    void connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      es?.close();
    };
  }, []);

  const corporateRoutePoints = useMemo<OpsRoutePointDto[]>(() => {
    if (!corporateRoute) return [];
    const stops = [...(corporateRoute.stops ?? [])].sort((a, b) => a.stopSequence - b.stopSequence);
    const pts: OpsRoutePointDto[] = [];
    for (const s of stops) {
      const lat = Number(s.latitude);
      const lng = Number(s.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
      pts.push({
        sequence: s.stopSequence,
        kind: s.stopType === 'DROPOFF' ? 'DROPOFF' : 'PICKUP',
        address: s.addressText || s.employeeName || corporateRoute.office?.name || 'Stop',
        latitude: lat,
        longitude: lng,
      });
    }
    if (
      pts.length === 0 &&
      corporateRoute.office?.latitude &&
      corporateRoute.office?.longitude
    ) {
      pts.push({
        sequence: 1,
        kind: 'DROPOFF',
        address: corporateRoute.office.addressText || corporateRoute.office.name,
        latitude: Number(corporateRoute.office.latitude),
        longitude: Number(corporateRoute.office.longitude),
      });
    }
    return pts;
  }, [corporateRoute]);

  const routePoints = useMemo(
    () =>
      corporateRouteId
        ? corporateRoutePoints
        : requirementDetail
        ? normalizedRoutePoints(requirementDetail)
        : [],
    [corporateRouteId, corporateRoutePoints, requirementDetail],
  );

  const effectiveDrivers = useMemo(() => {
    if (!corporateRouteId) return drivers;
    const pickup = corporateRoutePoints[0];
    const eligById = new Map(
      (corporateEligibleDrivers?.drivers ?? []).map((e) => [e.driverId, e]),
    );
    return drivers
      .map((d) => {
        const dist =
          pickup &&
          typeof d.currentLat === 'number' &&
          typeof d.currentLng === 'number' &&
          Number.isFinite(d.currentLat) &&
          Number.isFinite(d.currentLng)
            ? haversineKm(pickup.latitude, pickup.longitude, d.currentLat, d.currentLng)
            : d.distanceToPickupKm;
        const etaSec =
          dist !== undefined ? Math.round((dist / 25) * 3600) : d.etaSeconds;
        const elig = eligById.get(d.driverId);
        return {
          ...d,
          distanceToPickupKm: dist,
          etaSeconds: etaSec,
          ...(elig
            ? {
                eligibility: {
                  eligible: elig.isEligible,
                  reasons: elig.rejectionReasonLabel ? [elig.rejectionReasonLabel] : [],
                  warnings: [],
                },
              }
            : {}),
        };
      })
      .sort((a, b) => (a.distanceToPickupKm ?? Infinity) - (b.distanceToPickupKm ?? Infinity));
  }, [corporateRouteId, drivers, corporateRoutePoints, corporateEligibleDrivers]);

  const selectRequirement = useCallback((item: OpsManualRequirementListItemDto) => {
    setSelectedRequirementId(item.id);
    setAssignDriver(null);
    setAssignOpen(true);
  }, []);

  const selectDriver = useCallback((driver: OpsOnlineDriverDto | null) => {
    setSelectedDriver(driver);
  }, []);

  const corporateFitPoints = useMemo(() => {
    if (!corporateRouteId || corporateRoutePoints.length === 0) return undefined;
    const pts: Array<{ lat: number; lng: number }> = [];
    const pickup1 = corporateRoutePoints[0];
    if (pickup1) pts.push({ lat: pickup1.latitude, lng: pickup1.longitude });

    const officeLat = Number(corporateRoute?.office?.latitude);
    const officeLng = Number(corporateRoute?.office?.longitude);
    if (Number.isFinite(officeLat) && Number.isFinite(officeLng) && (officeLat !== 0 || officeLng !== 0)) {
      pts.push({ lat: officeLat, lng: officeLng });
    } else if (corporateRoutePoints.length > 1) {
      const last = corporateRoutePoints[corporateRoutePoints.length - 1];
      pts.push({ lat: last.latitude, lng: last.longitude });
    }

    const nearest5Eligible = effectiveDrivers
      .filter(
        (d) =>
          d.eligibility?.eligible !== false &&
          typeof d.currentLat === 'number' &&
          typeof d.currentLng === 'number' &&
          Number.isFinite(d.currentLat) &&
          Number.isFinite(d.currentLng),
      )
      .slice(0, 5);
    for (const d of nearest5Eligible) {
      pts.push({ lat: d.currentLat!, lng: d.currentLng! });
    }
    return pts;
  }, [corporateRouteId, corporateRoutePoints, corporateRoute, effectiveDrivers]);

  const corporateFitKey = useMemo(() => {
    if (!corporateRouteId || !corporateRoute || corporateRoutePoints.length === 0 || driversLoading) {
      return null;
    }
    return `${corporateRouteId}:ready`;
  }, [corporateRouteId, corporateRoute, corporateRoutePoints.length, driversLoading]);

  const handleBackToRoutes = useCallback(() => {
    const target = corporateTenantId
      ? `/routes?tenantId=${encodeURIComponent(corporateTenantId)}`
      : '/routes';
    if (typeof window !== 'undefined' && window.opener && !window.opener.closed) {
      window.close();
      window.setTimeout(() => {
        if (!window.closed) {
          router.push(target);
        }
      }, 120);
      return;
    }
    router.push(target);
  }, [corporateTenantId, router]);

  const openAssign = useCallback(
    (driver: OpsOnlineDriverDto | null) => {
      if (corporateRouteId) {
        setAssignDriver(driver);
        setAssignOpen(true);
        return;
      }
      if (!selectedRequirementId) {
        toast.info('Select a requirement', 'Click a requirement in the queue or on the map to assign this driver.');
        return;
      }
      setAssignDriver(driver);
      setAssignOpen(true);
    },
    [corporateRouteId, selectedRequirementId, toast],
  );

  const bothOff = config ? !config.automationEnabled && !config.manualAssignmentEnabled : false;

  return (
    <div style={{ height: 'calc(100vh - 56px)', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div style={{ padding: '12px 16px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Manual Dispatch
            </h1>
            {corporateRouteId && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--brand-primary-subtle, rgba(87, 40, 178, 0.12))',
                  color: 'var(--brand-primary, #5728B2)',
                }}
              >
                Corporate Route #{corporateRouteId.slice(0, 8)}
              </span>
            )}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
            {corporateRouteId
              ? `${corporateRoute?.tenant?.name || 'Company'} · ${corporateRoute?.office?.name || 'Route'} · ${effectiveDrivers.length} online drivers`
              : `${requirementsTotal} requirements · ${drivers.length} online drivers${bothOff ? ' · automation and manual assignment are both off' : ''}`}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {corporateRouteId && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowLeft size={14} />}
              onClick={handleBackToRoutes}
            >
              Back to Routes
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setDriverListOpen(true)} leftIcon={<Users size={14} />}>
            Drivers
          </Button>
          <DispatchModeControls
            config={config}
            loading={configLoading}
            error={configError}
            onRetry={loadConfig}
            onUpdated={(next) => {
              setConfig(next);
              setConfigError(null);
            }}
          />
          <Button variant="outline" size="sm" onClick={refreshAll} leftIcon={<RefreshCw size={14} />}>
            Refresh
          </Button>
        </div>
      </div>

      {rejectionAlert && (
        <div style={{ padding: '0 18px 10px' }}>
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '10px 14px',
              borderRadius: '10px',
              border: '1px solid var(--color-danger-border, #FCA5A5)',
              backgroundColor: 'var(--color-danger-bg, #FEE2E2)',
              color: 'var(--color-danger, #B91C1C)',
              fontSize: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} />
              <span>
                <strong>{rejectionAlert.driverName}</strong>{' '}
                {rejectionAlert.kind === 'DECLINED'
                  ? `rejected the ride offer${rejectionAlert.reason ? ` (${rejectionAlert.reason})` : ''}.`
                  : 'did not respond before the manual offer expired.'}{' '}
                Select or search another driver to re-assign.
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {rejectionAlert.requirementId && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSelectedRequirementId(rejectionAlert.requirementId);
                    setAssignDriver(null);
                    setAssignOpen(true);
                    setRejectionAlert(null);
                  }}
                >
                  Assign another driver
                </Button>
              )}
              <button
                type="button"
                aria-label="Dismiss alert"
                onClick={() => setRejectionAlert(null)}
                style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', display: 'inline-flex', padding: '4px' }}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {metrics && (
        <div
          style={{
            display: 'flex',
            gap: '14px',
            flexWrap: 'wrap',
            padding: '0 18px 10px',
            fontSize: '11px',
            color: 'var(--text-muted)',
          }}
        >
          <span>
            <strong style={{ color: 'var(--text-primary)' }}>
              {Object.values(metrics.queueDepthByReason).reduce((a, b) => a + b, 0)}
            </strong>{' '}
            in manual queue
          </span>
          <span>
            <strong style={{ color: 'var(--text-primary)' }}>{metrics.pendingManualOffers}</strong> pending manual offers
          </span>
          <span>
            <strong style={{ color: 'var(--text-primary)' }}>
              {metrics.offerAcceptRate24h != null ? `${Math.round(metrics.offerAcceptRate24h * 100)}%` : '—'}
            </strong>{' '}
            accept rate (24h)
          </span>
          <span>
            <strong style={{ color: 'var(--text-primary)' }}>{metrics.queuedLast24h}</strong> queued (24h)
          </span>
          {metrics.oldestQueuedAgeMs != null && (
            <span>
              oldest queued{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {metrics.oldestQueuedAgeMs >= 3600_000
                  ? `${Math.floor(metrics.oldestQueuedAgeMs / 3600_000)}h`
                  : `${Math.max(1, Math.floor(metrics.oldestQueuedAgeMs / 60_000))}m`}
              </strong>{' '}
              ago
            </span>
          )}
          {metrics.streams && (
            <span>
              <strong style={{ color: 'var(--text-primary)' }}>{metrics.streams.streamsByUser}</strong> live streams
            </span>
          )}
        </div>
      )}

      <div
        style={{
          flex: 1,
          minHeight: 0,
          position: 'relative',
          display: corporateRouteId ? 'block' : 'grid',
          gridTemplateColumns: corporateRouteId
            ? undefined
            : assignOpen
            ? 'minmax(250px, 25%) minmax(0, 1fr) clamp(330px, 28%, 410px)'
            : 'minmax(250px, 25%) minmax(0, 75%)',
          gap: corporateRouteId ? undefined : '12px',
          padding: '0 16px 14px',
        }}
      >
        {!corporateRouteId && (
          <RequirementQueuePanel
            items={requirements}
            queue={queue}
            onQueueChange={setQueue}
            search={search}
            onSearchChange={setSearch}
            selectedId={selectedRequirementId}
            onSelect={selectRequirement}
            loading={requirementsLoading}
            onRefresh={loadRequirements}
          />
        )}

        <div style={{ minWidth: 0, width: '100%', height: '100%', position: 'relative' }}>
          <OpsDispatchMap
            routePoints={routePoints}
            encodedPolyline={
              corporateRouteId
                ? corporateRoute?.directions?.encodedPolyline ?? corporateRoute?.encodedPolyline ?? null
                : requirementDetail?.encodedPolyline ?? null
            }
            decodedPath={
              corporateRouteId
                ? corporateRoute?.directions?.decodedPath ?? null
                : null
            }
            requirements={corporateRouteId ? [] : requirements}
            selectedRequirementId={corporateRouteId ? null : selectedRequirementId}
            onSelectRequirement={selectRequirement}
            drivers={effectiveDrivers}
            selectedDriverId={selectedDriver?.driverId ?? null}
            hoveredDriverId={hoveredDriverId}
            fitPoints={corporateFitPoints}
            fitKey={corporateFitKey}
            fitPaddingRight={corporateRouteId && assignOpen ? 464 : 44}
            onSelectDriver={selectDriver}
            onAssignDriver={openAssign}
            onOpenDrivers={() => setDriverListOpen(true)}
            height="100%"
          />

          {corporateRouteId && !assignOpen && (
            <button
              type="button"
              onClick={() => setAssignOpen(true)}
              style={{
                position: 'absolute',
                top: 12,
                right: 12,
                zIndex: 25,
                height: 34,
                padding: '0 14px',
                borderRadius: 6,
                border: '1px solid #4f46e5',
                backgroundColor: '#4f46e5',
                color: '#ffffff',
                fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
                fontSize: 13,
                fontWeight: 500,
                fontVariantNumeric: 'tabular-nums',
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.18)',
                cursor: 'pointer',
              }}
            >
              Assign driver · #{corporateRouteId.slice(0, 8)}
            </button>
          )}
        </div>

        {assignOpen && (
          corporateRouteId ? (
            <div
              style={{
                position: 'absolute',
                top: 0,
                right: 16,
                bottom: 14,
                width: 440,
                maxWidth: 'calc(100% - 32px)',
                zIndex: 20,
              }}
            >
              <CorporateRouteAssignmentDrawer
                isOpen={assignOpen}
                onClose={() => setAssignOpen(false)}
                route={corporateRoute}
                loading={corporateRouteLoading}
                driversLoading={driversLoading}
                preselectedDriver={assignDriver}
                drivers={effectiveDrivers}
                eligibleDriversData={corporateEligibleDrivers}
                onSelectDriver={selectDriver}
                onHoverDriver={setHoveredDriverId}
                onRefreshEligible={() => {
                  if (corporateRouteId) void loadCorporateRoute(corporateRouteId);
                }}
                onAssigned={refreshAll}
                onBackToRoutes={handleBackToRoutes}
              />
            </div>
          ) : (
            <div
              style={{
                minWidth: 0,
                height: '100%',
                borderRadius: '12px',
                border: '1px solid var(--border-subtle)',
                overflow: 'hidden',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <RequirementAssignmentDrawer
                isOpen={assignOpen}
                onClose={() => setAssignOpen(false)}
                requirement={requirementDetail}
                loading={detailLoading}
                preselectedDriver={assignDriver}
                nearbyDrivers={drivers}
                config={config}
                onChanged={refreshAll}
              />
            </div>
          )
        )}
      </div>

      <DriverListDrawer
        isOpen={driverListOpen}
        onClose={() => setDriverListOpen(false)}
        drivers={effectiveDrivers}
        loading={driversLoading}
        selectedDriverId={selectedDriver?.driverId ?? null}
        nearRequirementId={corporateRouteId ? null : selectedRequirementId}
        onSelectDriver={selectDriver}
      />
    </div>
  );
}

export default function ManualDispatchPage() {
  return (
    <Suspense fallback={<div style={{ padding: 32, fontSize: 13, color: 'var(--text-muted)' }}>Loading Manual Dispatch...</div>}>
      <ManualDispatchContent />
    </Suspense>
  );
}
