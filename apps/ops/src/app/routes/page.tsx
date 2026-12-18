'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Building2 } from 'lucide-react';
import { opsApi } from '../../lib/api/opsClient';
import {
  CorporateRouteItem,
  CorporateRoutesSummary,
  CorporateTenantOption,
} from '../../lib/api/opsTypes';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { CancelRouteModal } from '../../components/operations/CancelRouteModal';
import { EditRouteModal } from '../../components/operations/EditRouteModal';
import { ReassignDriverModal } from '../../components/operations/ReassignDriverModal';
import { StopItineraryDrawer } from '../../components/operations/StopItineraryDrawer';
import { CreateRouteModal } from '../../components/routes/CreateRouteModal';
import { RoutesHeader } from '../../components/routes/RoutesHeader';
import { RoutesStatStrip } from '../../components/routes/RoutesStatStrip';
import { RoutesStatusTab, RoutesTable } from '../../components/routes/RoutesTable';
import { UnfulfilledAlertCard } from '../../components/routes/UnfulfilledAlertCard';
import { getEffectiveDispatchStatus } from '../../components/routes/RouteRow';
import styles from '../../components/routes/routes.module.css';

const COMPANY_STORAGE_KEY = 'adhocx_ops_selected_tenant';
const PAGE_SIZE = 25;

const EMPTY_SUMMARY: CorporateRoutesSummary = {
  total: 0,
  passengers: 0,
  driverAssigned: 0,
  unfulfilled: 0,
  byStatus: {
    PLANNED: 0,
    DISPATCHING: 0,
    ASSIGNED: 0,
    IN_TRANSIT: 0,
    COMPLETED: 0,
    CANCELLED: 0,
  },
  filteredTotal: 0,
};

function csvEscape(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let nextIndex = 0;

  async function runNext() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      try {
        const value = await worker(items[current]);
        results[current] = { status: 'fulfilled', value };
      } catch (reason) {
        results[current] = { status: 'rejected', reason };
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runNext());
  await Promise.all(workers);
  return results;
}

function OpsRoutesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTenantId = searchParams.get('tenantId')?.trim() || '';
  const urlDispatchStatus = searchParams.get('dispatchStatus')?.trim() || '';

  const [selectedTenantId, setSelectedTenantId] = useState<string>(urlTenantId);
  const [tenantResolved, setTenantResolved] = useState<boolean>(Boolean(urlTenantId));
  const [company, setCompany] = useState<CorporateTenantOption | null>(null);

  const [routes, setRoutes] = useState<CorporateRouteItem[]>([]);
  const [summary, setSummary] = useState<CorporateRoutesSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);
  const [retryingRouteId, setRetryingRouteId] = useState<string | null>(null);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [shiftDate, setShiftDate] = useState(() => searchParams.get('shiftDate') || '');
  const [direction, setDirection] = useState<'ALL' | 'LOGIN' | 'LOGOUT'>('ALL');
  const [officeId, setOfficeId] = useState<string>('ALL');
  const [dispatchFilter, setDispatchFilter] = useState<string>(
    () => urlDispatchStatus || 'ALL',
  );
  const [activeTab, setActiveTab] = useState<RoutesStatusTab>(() =>
    urlDispatchStatus === 'NO_DRIVERS_FOUND' ? 'UNFULFILLED' : 'ALL',
  );
  const [page, setPage] = useState<number>(1);
  const [expandedRouteIds, setExpandedRouteIds] = useState<Set<string>>(() => new Set());

  // Route Management Modals & Drawer
  const [drawerRoute, setDrawerRoute] = useState<CorporateRouteItem | null>(null);
  const [editRoute, setEditRoute] = useState<CorporateRouteItem | null>(null);
  const [reassignRoute, setReassignRoute] = useState<CorporateRouteItem | null>(null);
  const [cancelRoute, setCancelRoute] = useState<CorporateRouteItem | null>(null);
  const [deleteRoute, setDeleteRoute] = useState<CorporateRouteItem | null>(null);
  const [deletingRoute, setDeletingRoute] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  // Retry-all confirmation modal
  const [retryAllConfirmOpen, setRetryAllConfirmOpen] = useState(false);
  const [retryingAll, setRetryingAll] = useState(false);

  // Tenant resolution (preserved)
  useEffect(() => {
    if (urlTenantId) {
      setSelectedTenantId(urlTenantId);
      setTenantResolved(true);
      try {
        localStorage.setItem(COMPANY_STORAGE_KEY, urlTenantId);
        window.dispatchEvent(new Event('adhocx:ops-tenant-changed'));
      } catch {}
      return;
    }

    let remembered = '';
    try {
      remembered = localStorage.getItem(COMPANY_STORAGE_KEY)?.trim() || '';
    } catch {}

    if (remembered) {
      setSelectedTenantId(remembered);
      setTenantResolved(true);
      router.replace(`/routes?tenantId=${encodeURIComponent(remembered)}`);
      return;
    }

    setSelectedTenantId('');
    setTenantResolved(true);
    setLoading(false);
  }, [urlTenantId, router]);

  // Keep state synced if URL dispatchStatus changes externally
  useEffect(() => {
    if (urlDispatchStatus === 'NO_DRIVERS_FOUND') {
      setDispatchFilter('NO_DRIVERS_FOUND');
      setActiveTab('UNFULFILLED');
    } else if (!urlDispatchStatus && dispatchFilter === 'NO_DRIVERS_FOUND' && activeTab === 'UNFULFILLED') {
      setDispatchFilter('ALL');
      setActiveTab('ALL');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlDispatchStatus]);

  useEffect(() => {
    if (!selectedTenantId) {
      setCompany(null);
      return;
    }

    let cancelled = false;
    void opsApi
      .getTenant(selectedTenantId)
      .then((res) => {
        if (!cancelled) setCompany(res);
      })
      .catch(() => {
        if (!cancelled) setCompany(null);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedTenantId]);

  const effectiveStatusParam =
    activeTab !== 'ALL' && activeTab !== 'UNFULFILLED' ? activeTab : undefined;
  const effectiveDispatchParam =
    activeTab === 'UNFULFILLED'
      ? 'NO_DRIVERS_FOUND'
      : dispatchFilter !== 'ALL'
      ? dispatchFilter
      : undefined;

  const syncUrlDispatchStatus = useCallback(
    (nextDispatch: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (selectedTenantId && !params.get('tenantId')) {
        params.set('tenantId', selectedTenantId);
      }
      if (nextDispatch) {
        params.set('dispatchStatus', nextDispatch);
      } else {
        params.delete('dispatchStatus');
      }
      const query = params.toString();
      router.replace(query ? `/routes?${query}` : '/routes', { scroll: false });
    },
    [router, searchParams, selectedTenantId],
  );

  const loadRoutesAndSummary = useCallback(async () => {
    if (!tenantResolved) return;
    if (!selectedTenantId) {
      setRoutes([]);
      setSummary(EMPTY_SUMMARY);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    const offset = (page - 1) * PAGE_SIZE;

    try {
      const [routesData, rawSummaryData] = await Promise.all([
        opsApi.getRoutes({
          tenantId: selectedTenantId,
          officeId: officeId !== 'ALL' ? officeId : undefined,
          shiftDate: shiftDate || undefined,
          direction: direction !== 'ALL' ? direction : undefined,
          status: effectiveStatusParam,
          dispatchStatus: effectiveDispatchParam,
          search: searchQuery.trim() || undefined,
          includeStops: true,
          limit: PAGE_SIZE,
          offset,
        }),
        opsApi
          .getRoutesSummary({
            tenantId: selectedTenantId,
            officeId: officeId !== 'ALL' ? officeId : undefined,
            shiftDate: shiftDate || undefined,
            direction: direction !== 'ALL' ? direction : undefined,
            status: effectiveStatusParam,
            dispatchStatus: effectiveDispatchParam,
            search: searchQuery.trim() || undefined,
          })
          .catch(() => null),
      ]);

      const scopedRoutes = (Array.isArray(routesData) ? routesData : []).filter(
        (route) => !route.tenantId || route.tenantId === selectedTenantId,
      );
      setRoutes(scopedRoutes);

      let summaryData: CorporateRoutesSummary;
      if (rawSummaryData) {
        summaryData = rawSummaryData;
      } else {
        const unfulfilledSample = await opsApi
          .getRoutes({
            tenantId: selectedTenantId,
            dispatchStatus: 'NO_DRIVERS_FOUND',
            limit: 1,
          })
          .catch(() => []);
        summaryData = {
          total: scopedRoutes.length,
          passengers: scopedRoutes.reduce((s, r) => s + (r.assignedPassengerCount || 0), 0),
          driverAssigned: scopedRoutes.filter((r) =>
            Boolean(
              r.driverId ||
                r.status === 'ASSIGNED' ||
                r.status === 'IN_TRANSIT' ||
                r.status === 'COMPLETED',
            ),
          ).length,
          unfulfilled: unfulfilledSample.length,
          byStatus: EMPTY_SUMMARY.byStatus,
          filteredTotal: scopedRoutes.length,
        };
      }

      setSummary(summaryData);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load corporate routes.');
    } finally {
      setLoading(false);
    }
  }, [
    tenantResolved,
    selectedTenantId,
    officeId,
    shiftDate,
    direction,
    effectiveStatusParam,
    effectiveDispatchParam,
    searchQuery,
    page,
  ]);

  useEffect(() => {
    if (!tenantResolved) return;
    const timer = setTimeout(() => {
      void loadRoutesAndSummary();
    }, 180);
    return () => clearTimeout(timer);
  }, [tenantResolved, loadRoutesAndSummary]);

  useEffect(() => {
    const handleSidebarRefresh = () => {
      void loadRoutesAndSummary();
    };
    window.addEventListener('adhocx:ops-routes-refresh', handleSidebarRefresh);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('adhocx-ops');
      channel.onmessage = (event) => {
        if (event?.data?.type === 'routes-refresh') {
          void loadRoutesAndSummary();
        }
      };
    } catch {
      // ignore if BroadcastChannel is unavailable
    }

    return () => {
      window.removeEventListener('adhocx:ops-routes-refresh', handleSidebarRefresh);
      channel?.close();
    };
  }, [loadRoutesAndSummary]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('adhocx:ops-routes-loading', { detail: { loading } }));
  }, [loading]);

  // Handlers
  const handleSync = () => {
    window.dispatchEvent(new CustomEvent('adhocx:ops-routes-refresh'));
  };

  const handleExport = () => {
    if (routes.length === 0) return;
    const headers = [
      'Route ID',
      'Company',
      'Office',
      'Direction',
      'Shift Date',
      'Shift Time',
      'Pickup 1 (IST)',
      'Office Arrival (IST)',
      'Vehicle Category',
      'Distance (km)',
      'Passengers',
      'Max Capacity',
      'Stops',
      'Driver',
      'Vehicle Plate',
      'Status',
      'Dispatch Status',
    ];
    const rows = routes.map((r) => [
      `#${r.id.slice(0, 8)}`,
      r.tenant?.name || companyDisplayName,
      r.office?.name || '',
      r.direction,
      String(r.shiftDate).slice(0, 10),
      r.shiftTime,
      r.targetPickup1Time || '',
      r.targetOfficeArrivalTime || '',
      r.vehicleCategory,
      r.estDistanceMeters ? (r.estDistanceMeters / 1000).toFixed(1) : '',
      r.assignedPassengerCount,
      r.maxCapacity,
      r.stops?.length ?? r._count?.stops ?? 0,
      r.driver?.fullName || 'Unassigned',
      r.vehicle?.registrationNumber || '',
      r.status,
      getEffectiveDispatchStatus(r),
    ]);

    const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `routes-${companyDisplayCode || selectedTenantId.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleTabChange = (tab: RoutesStatusTab) => {
    setPage(1);
    setActiveTab(tab);
    if (tab === 'UNFULFILLED') {
      setDispatchFilter('NO_DRIVERS_FOUND');
      syncUrlDispatchStatus('NO_DRIVERS_FOUND');
    } else if (dispatchFilter === 'NO_DRIVERS_FOUND') {
      setDispatchFilter('ALL');
      syncUrlDispatchStatus(null);
    }
  };

  const handleReviewUnfulfilled = () => {
    setPage(1);
    setActiveTab('UNFULFILLED');
    setDispatchFilter('NO_DRIVERS_FOUND');
    syncUrlDispatchStatus('NO_DRIVERS_FOUND');
  };

  const handleShowAllRoutes = () => {
    setPage(1);
    setActiveTab('ALL');
    setDispatchFilter('ALL');
    syncUrlDispatchStatus(null);
  };

  const handleDispatchFilterChange = (val: string) => {
    setPage(1);
    setDispatchFilter(val);
    if (val === 'NO_DRIVERS_FOUND') {
      setActiveTab('UNFULFILLED');
      syncUrlDispatchStatus('NO_DRIVERS_FOUND');
    } else {
      if (activeTab === 'UNFULFILLED') {
        setActiveTab('ALL');
      }
      syncUrlDispatchStatus(val !== 'ALL' ? val : null);
    }
  };

  const handleToggleExpand = (routeId: string) => {
    setExpandedRouteIds((prev) => {
      const next = new Set(prev);
      if (next.has(routeId)) next.delete(routeId);
      else next.add(routeId);
      return next;
    });
  };

  const handleRetryDispatch = async (routeId: string) => {
    setRetryingRouteId(routeId);
    setDispatchNotice(null);
    try {
      const res = await opsApi.forceDispatchRoute(routeId);
      if (res.status === 'OFFERED') {
        setDispatchNotice(
          `Dispatched route within ${res.searchRadiusKm ?? 10} km (${res.offeredDriverName || 'nearest eligible driver notified'}).`,
        );
      } else if (res.status === 'NO_DRIVERS_FOUND') {
        setDispatchNotice('No available drivers found within 10 km of Pickup 1 right now.');
      } else {
        setDispatchNotice(`Dispatch scan returned: ${res.status}.`);
      }
      await loadRoutesAndSummary();
    } catch (err: any) {
      setDispatchNotice(err?.message || 'Could not trigger dispatch retry.');
    } finally {
      setRetryingRouteId(null);
    }
  };

  const handleConfirmRetryAll = async () => {
    if (!selectedTenantId) return;
    setRetryingAll(true);
    setDispatchNotice(null);
    try {
      const unfulfilledRoutes = await opsApi.getRoutes({
        tenantId: selectedTenantId,
        dispatchStatus: 'NO_DRIVERS_FOUND',
        limit: 200,
      });
      const targets = (Array.isArray(unfulfilledRoutes) ? unfulfilledRoutes : []).filter(
        (r) => !r.driverId,
      );
      if (targets.length === 0) {
        setDispatchNotice('No unfulfilled routes remaining to retry.');
        setRetryAllConfirmOpen(false);
        await loadRoutesAndSummary();
        return;
      }

      const settled = await runWithConcurrency(targets, 3, (r) =>
        opsApi.forceDispatchRoute(r.id),
      );
      const started = settled.filter(
        (res) => res.status === 'fulfilled' && res.value.status !== 'ALREADY_ASSIGNED',
      ).length;
      setDispatchNotice(`Retry started for ${started} of ${targets.length} routes`);
      setRetryAllConfirmOpen(false);
      await loadRoutesAndSummary();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to retry driver search.');
    } finally {
      setRetryingAll(false);
    }
  };

  const handleAssignNewWindow = (route: CorporateRouteItem) => {
    const tId = route.tenantId || selectedTenantId;
    const params = new URLSearchParams();
    params.set('corporateRouteId', route.id);
    if (tId) params.set('tenantId', tId);
    const win = window.open(`/manual-dispatch?${params.toString()}`, 'adhocx-manual-dispatch');
    win?.focus();
  };

  const handleOpenDrawer = async (route: CorporateRouteItem) => {
    setDrawerRoute(route);
    try {
      const full = await opsApi.getRouteById(route.id, false);
      setDrawerRoute(full);
    } catch {
      // keep list summary if fetch fails
    }
  };

  const handleConfirmDeleteRoute = async () => {
    if (!deleteRoute) return;
    setDeletingRoute(true);
    setDispatchNotice(null);
    setErrorMsg(null);
    try {
      await opsApi.deleteRoute(deleteRoute.id);
      setDispatchNotice(`Route #${deleteRoute.id.slice(0, 8)} deleted.`);
      setDeleteRoute(null);
      await loadRoutesAndSummary();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not delete route.');
    } finally {
      setDeletingRoute(false);
    }
  };

  const offices = useMemo(() => company?.offices ?? [], [company]);
  const companyDisplayName = company?.name || routes[0]?.tenant?.name || 'Selected Company';
  const companyDisplayCode = company?.code || routes[0]?.tenant?.code || '';
  const filteredTotal = summary.filteredTotal ?? routes.length;
  const isUnfulfilledFilterActive =
    activeTab === 'UNFULFILLED' || dispatchFilter === 'NO_DRIVERS_FOUND';

  if (tenantResolved && !selectedTenantId) {
    return (
      <div style={{ maxWidth: 720, margin: '40px auto' }}>
        <div
          style={{
            padding: 40,
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: 12,
            border: '1px solid var(--border-subtle)',
          }}
        >
          <Building2 size={38} style={{ color: 'var(--brand-primary, #4f46e5)', marginBottom: 12 }} />
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
            Select a Company from Company Hub
          </h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '8px 0 20px' }}>
            Routes &amp; Trips are scoped per corporate client. Choose a company card from the hub to view its routes and trips.
          </p>
          <Link href="/" style={{ textDecoration: 'none' }}>
            <Button variant="primary" leftIcon={<ArrowLeft size={15} />}>
              Go to Company Hub
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.routesRoot}>
      <div className={styles.routesContainer}>
        {/* 1. Header */}
        <RoutesHeader
          companyName={companyDisplayName}
          companyCode={companyDisplayCode}
          syncing={loading}
          onSync={handleSync}
          onExport={handleExport}
          onNewRoute={() => setCreateModalOpen(true)}
          exportDisabled={routes.length === 0}
        />

        {/* 2. Stat Strip */}
        <RoutesStatStrip
          totalRoutes={summary.total}
          employeesScheduled={summary.passengers}
          driverAssigned={summary.driverAssigned}
          unfulfilled={summary.unfulfilled}
        />

        {/* 3. Attention Card */}
        <UnfulfilledAlertCard
          count={summary.unfulfilled}
          isFiltered={isUnfulfilledFilterActive}
          retryingAll={retryingAll}
          onReviewRoutes={handleReviewUnfulfilled}
          onShowAllRoutes={handleShowAllRoutes}
          onRetryAllClick={() => setRetryAllConfirmOpen(true)}
        />

        {dispatchNotice && (
          <div className={styles.noticeBar} role="status">
            <span>{dispatchNotice}</span>
            <button
              type="button"
              className={styles.btnSmall}
              onClick={() => setDispatchNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {errorMsg && (
          <div className={styles.errorBar} role="alert">
            {errorMsg}
          </div>
        )}

        {/* 4. Main Panel: Tabs + Filter Bar + Table + Footer */}
        <RoutesTable
          routes={routes}
          loading={loading}
          summary={summary}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          searchQuery={searchQuery}
          onSearchChange={(val) => {
            setPage(1);
            setSearchQuery(val);
          }}
          shiftDate={shiftDate}
          onShiftDateChange={(val) => {
            setPage(1);
            setShiftDate(val);
          }}
          direction={direction}
          onDirectionChange={(val) => {
            setPage(1);
            setDirection(val);
          }}
          officeId={officeId}
          onOfficeChange={(val) => {
            setPage(1);
            setOfficeId(val);
          }}
          offices={offices}
          dispatchStatus={dispatchFilter}
          onDispatchStatusChange={handleDispatchFilterChange}
          expandedRouteIds={expandedRouteIds}
          onToggleExpand={handleToggleExpand}
          retryingRouteId={retryingRouteId}
          onOpenRoute={(route) => router.push(`/routes/${route.id}`)}
          onRetryDispatch={(id) => void handleRetryDispatch(id)}
          onAssignRoute={handleAssignNewWindow}
          onReassignRoute={(route) => setReassignRoute(route)}
          onEditRoute={(route) => setEditRoute(route)}
          onCancelRoute={(route) => setCancelRoute(route)}
          onDeleteRoute={(route) => {
            setErrorMsg(null);
            setDeleteRoute(route);
          }}
          onOpenStopsDrawer={(route) => void handleOpenDrawer(route)}
          page={page}
          pageSize={PAGE_SIZE}
          filteredTotal={filteredTotal}
          onPageChange={setPage}
        />
      </div>

      {/* Modals & Drawers */}
      <CreateRouteModal
        isOpen={createModalOpen}
        tenantId={selectedTenantId}
        company={company}
        onClose={() => setCreateModalOpen(false)}
        onCreated={(created) => {
          setDispatchNotice(`Route #${created.id.slice(0, 8)} created.`);
          setPage(1);
          void loadRoutesAndSummary();
        }}
      />

      <StopItineraryDrawer
        route={drawerRoute}
        isOpen={Boolean(drawerRoute)}
        onClose={() => setDrawerRoute(null)}
        onRouteUpdated={() => {
          void loadRoutesAndSummary();
          if (drawerRoute) {
            void opsApi.getRouteById(drawerRoute.id, false).then(setDrawerRoute).catch(() => {});
          }
        }}
      />

      <EditRouteModal
        route={editRoute}
        isOpen={Boolean(editRoute)}
        onClose={() => setEditRoute(null)}
        onSuccess={() => {
          setDispatchNotice('Route updated successfully.');
          void loadRoutesAndSummary();
        }}
      />

      <ReassignDriverModal
        route={reassignRoute}
        isOpen={Boolean(reassignRoute)}
        onClose={() => setReassignRoute(null)}
        onSuccess={() => {
          setDispatchNotice('Driver reassignment initiated.');
          void loadRoutesAndSummary();
        }}
      />

      <CancelRouteModal
        route={cancelRoute}
        isOpen={Boolean(cancelRoute)}
        onClose={() => setCancelRoute(null)}
        onSuccess={() => {
          setDispatchNotice('Route cancelled.');
          void loadRoutesAndSummary();
        }}
      />

      <Modal
        isOpen={retryAllConfirmOpen}
        onClose={() => {
          if (!retryingAll) setRetryAllConfirmOpen(false);
        }}
        title={`Retry driver search for ${summary.unfulfilled} ${summary.unfulfilled === 1 ? 'route' : 'routes'}?`}
        subtitle="Runs autonomous driver discovery within 10 km (up to 3 concurrent routes)."
        width="440px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            This will trigger a fresh driver offer scan for every unfulfilled route in {companyDisplayName}.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={retryingAll}
              onClick={() => setRetryAllConfirmOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={styles.btnDanger}
              disabled={retryingAll}
              onClick={() => void handleConfirmRetryAll()}
            >
              {retryingAll ? 'Retrying...' : 'Retry all'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(deleteRoute)}
        onClose={() => {
          setDeleteRoute(null);
          setErrorMsg(null);
        }}
        title="Delete Corporate Route"
        subtitle={
          deleteRoute
            ? `Route RT-${deleteRoute.id.slice(0, 8).toUpperCase()} · ${deleteRoute.assignedPassengerCount} Passengers`
            : undefined
        }
        width="440px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {errorMsg && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger-border)',
                color: 'var(--color-danger, #DC2626)',
                fontSize: 12,
              }}
            >
              {errorMsg}
            </div>
          )}
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Permanently delete this unstarted route and its pending stops/transport requests? This action cannot be undone.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <Button
              variant="ghost"
              onClick={() => {
                setDeleteRoute(null);
                setErrorMsg(null);
              }}
              disabled={deletingRoute}
            >
              Keep Route
            </Button>
            <Button
              variant="danger"
              isLoading={deletingRoute}
              onClick={() => void handleConfirmDeleteRoute()}
            >
              Delete Route
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function OpsRoutesPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            padding: 48,
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
            maxWidth: 1400,
            margin: '0 auto',
          }}
        >
          Loading company routes...
        </div>
      }
    >
      <OpsRoutesContent />
    </Suspense>
  );
}
