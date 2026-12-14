'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Users, X } from 'lucide-react';
import type {
  OpsDispatchConfigDto,
  OpsDriverTelemetryFixDto,
  OpsManualDispatchMetricsDto,
  OpsManualRequirementDetailDto,
  OpsManualRequirementListItemDto,
  OpsOnlineDriverDto,
} from '@adhocx/contracts';
import { getApiBaseUrl, opsApi } from '../../lib/api/opsClient';
import { useToast } from '../../components/common/ToastProvider';
import { Button } from '../../components/common/Button';
import { DispatchModeControls } from '../../components/manual-dispatch/DispatchModeControls';
import { RequirementQueuePanel } from '../../components/manual-dispatch/RequirementQueuePanel';
import { RequirementDetailPanel } from '../../components/manual-dispatch/RequirementDetailPanel';
import { OpsDispatchMap } from '../../components/manual-dispatch/OpsDispatchMap';
import { DriverListDrawer } from '../../components/manual-dispatch/DriverListDrawer';
import { DriverDetailDrawer } from '../../components/manual-dispatch/DriverDetailDrawer';
import { AssignDriverModal } from '../../components/manual-dispatch/AssignDriverModal';
import { normalizedRoutePoints, RequirementQueue } from '../../lib/manualDispatch';

const POLL_MS = 12000;

export default function ManualDispatchPage() {
  const toast = useToast();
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
  const [driverDetailOpen, setDriverDetailOpen] = useState(false);
  const [driverDetailLoading, setDriverDetailLoading] = useState(false);

  const [assignDriver, setAssignDriver] = useState<OpsOnlineDriverDto | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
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
      const res = await opsApi.getManualDispatchOnlineDrivers({
        nearRequirementId: requirementId ?? undefined,
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'AVAILABLE',
        limit: 500,
      });
      setDrivers(res.items ?? []);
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

  const refreshAll = useCallback(() => {
    void loadConfig();
    void loadRequirements();
    void loadMetrics();
    if (selectedRequirementId) void loadRequirementDetail(selectedRequirementId);
    void loadDrivers(selectedRequirementId);
  }, [loadConfig, loadRequirements, loadMetrics, loadRequirementDetail, loadDrivers, selectedRequirementId]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    void loadRequirements();
  }, [loadRequirements]);

  useEffect(() => {
    if (!selectedRequirementId) {
      setRequirementDetail(null);
      setSelectedDriver(null);
      setDriverDetailOpen(false);
      void loadDrivers(null);
      return;
    }
    void loadRequirementDetail(selectedRequirementId);
    void loadDrivers(selectedRequirementId);
  }, [selectedRequirementId, loadRequirementDetail, loadDrivers]);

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

    const applyFixes = (raw: string) => {
      let fixes: OpsDriverTelemetryFixDto[];
      try {
        fixes = JSON.parse(raw);
      } catch {
        return;
      }
      if (!Array.isArray(fixes)) return;
      const byId = new Map(fixes.map((f) => [f.driverId, f]));
      setDrivers((prev) => prev.map((d) => (byId.has(d.driverId) ? applyDriver(d, byId.get(d.driverId)!) : d)));
      setSelectedDriver((prev) => (prev && byId.has(prev.driverId) ? applyDriver(prev, byId.get(prev.driverId)!) : prev));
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
      es?.close();
    };
  }, []);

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

  const routePoints = useMemo(
    () => (requirementDetail ? normalizedRoutePoints(requirementDetail) : []),
    [requirementDetail],
  );

  const selectRequirement = useCallback((item: OpsManualRequirementListItemDto) => {
    setSelectedRequirementId(item.id);
  }, []);

  const selectDriver = useCallback(
    (driver: OpsOnlineDriverDto) => {
      setSelectedDriver(driver);
      setDriverDetailOpen(true);
      if (selectedRequirementId) {
        setDriverDetailLoading(true);
        void opsApi
          .getManualDispatchDriverBrief(driver.driverId, selectedRequirementId)
          .then(setSelectedDriver)
          .catch(() => undefined)
          .finally(() => setDriverDetailLoading(false));
      }
    },
    [selectedRequirementId],
  );

  const openAssign = useCallback((driver: OpsOnlineDriverDto | null) => {
    setAssignDriver(driver);
    setAssignOpen(true);
  }, []);

  const manualEnabled = Boolean(config?.manualAssignmentEnabled);
  const bothOff = config ? !config.automationEnabled && !config.manualAssignmentEnabled : false;

  return (
    <div style={{ height: 'calc(100vh - 64px)', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div style={{ padding: '14px 18px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Manual Dispatch</h1>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
            {requirementsTotal} requirements · {drivers.length} online drivers
            {bothOff ? ' · automation and manual assignment are both off' : ''}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <Button variant="outline" size="sm" onClick={() => setDriverListOpen(true)} leftIcon={<Users size={14} />}>
            Drivers
          </Button>
          <Button variant="outline" size="sm" onClick={refreshAll} leftIcon={<RefreshCw size={14} />}>
            Refresh
          </Button>
        </div>
      </div>

      <div style={{ padding: '0 18px 12px' }}>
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
                    openAssign(null);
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

      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(320px, 30%) minmax(0, 70%)', gap: '12px', padding: '0 18px 18px' }}>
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

        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ flex: 1, minHeight: 0 }}>
            <OpsDispatchMap
              routePoints={routePoints}
              encodedPolyline={requirementDetail?.encodedPolyline ?? null}
              requirements={requirements}
              selectedRequirementId={selectedRequirementId}
              onSelectRequirement={selectRequirement}
              drivers={drivers}
              selectedDriverId={selectedDriver?.driverId ?? null}
              onSelectDriver={selectDriver}
              onAssignDriver={openAssign}
              onOpenDrivers={() => setDriverListOpen(true)}
              height="100%"
            />
          </div>
          <div
            style={{
              maxHeight: '34vh',
              overflowY: 'auto',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              backgroundColor: 'var(--bg-surface)',
              padding: '12px',
            }}
          >
            <RequirementDetailPanel
              requirement={requirementDetail}
              loading={detailLoading}
              manualEnabled={manualEnabled}
              onAssign={() => openAssign(null)}
              onChanged={refreshAll}
            />
          </div>
        </div>
      </div>

      <DriverListDrawer
        isOpen={driverListOpen}
        onClose={() => setDriverListOpen(false)}
        drivers={drivers}
        loading={driversLoading}
        selectedDriverId={selectedDriver?.driverId ?? null}
        onSelectDriver={selectDriver}
        onAssignDriver={openAssign}
        manualEnabled={manualEnabled}
      />

      <DriverDetailDrawer
        isOpen={driverDetailOpen}
        onClose={() => setDriverDetailOpen(false)}
        driver={selectedDriver}
        loading={driverDetailLoading}
        manualEnabled={manualEnabled}
        onAssign={(driver) => {
          setDriverDetailOpen(false);
          openAssign(driver);
        }}
      />

      <AssignDriverModal
        isOpen={assignOpen}
        onClose={() => setAssignOpen(false)}
        requirement={requirementDetail}
        driver={assignDriver}
        nearbyDrivers={drivers}
        config={config}
        onCreated={refreshAll}
      />
    </div>
  );
}
