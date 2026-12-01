'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { opsApi } from '../lib/api/opsClient';
import { CorporateTenantOption } from '../lib/api/opsTypes';
import { CompanyCard } from '../components/operations/CompanyCard';
import { MetricCard } from '../components/common/MetricCard';
import { Button } from '../components/common/Button';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Car,
  LayoutGrid,
  List,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';

const COMPANY_STORAGE_KEY = 'adhocx_ops_selected_tenant';

type HubFilter = 'ALL' | 'ACTIVE' | 'IN_TRANSIT' | 'EXCEPTIONS';
type HubSort = 'PRIORITY' | 'CABS' | 'OTP' | 'NAME';
type HubView = 'GRID' | 'LIST';

export default function CompanyHubPage() {
  const router = useRouter();
  const [tenants, setTenants] = useState<CorporateTenantOption[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<HubFilter>('ALL');
  const [sortBy, setSortBy] = useState<HubSort>('PRIORITY');
  const [viewMode, setViewMode] = useState<HubView>('GRID');
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  const persistSelectedTenant = useCallback((id: string) => {
    setSelectedTenantId(id);
    try {
      localStorage.setItem(COMPANY_STORAGE_KEY, id);
      window.dispatchEvent(new Event('adhocx:ops-tenant-changed'));
    } catch {}
  }, []);

  const loadTenants = useCallback(async () => {
    setLoading(true);
    try {
      const res = await opsApi.getTenants({ limit: 100 });
      const items = res?.items ?? [];
      setTenants(items);

      let remembered = '';
      try {
        remembered = localStorage.getItem(COMPANY_STORAGE_KEY) ?? '';
      } catch {}

      const initial = items.find((t) => t.id === remembered)?.id ?? items[0]?.id ?? '';
      setSelectedTenantId(initial);
      if (initial) persistSelectedTenant(initial);
      setLastSyncedAt(
        new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Kolkata',
        }),
      );
    } catch (err) {
      console.error('Failed to load tenants:', err);
    } finally {
      setLoading(false);
    }
  }, [persistSelectedTenant]);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  function handleSelectTenant(id: string) {
    persistSelectedTenant(id);
    router.push(`/routes?tenantId=${encodeURIComponent(id)}`);
  }

  function handleQuickNavigate(id: string, path: string) {
    persistSelectedTenant(id);
    router.push(`${path}?tenantId=${encodeURIComponent(id)}`);
  }

  async function handleRefresh() {
    setRefreshing(true);
    await loadTenants();
    setRefreshing(false);
  }

  const filterCounts = useMemo(() => {
    let active = 0;
    let inTransit = 0;
    let exceptions = 0;
    for (const t of tenants) {
      if (t.status === 'ACTIVE') active += 1;
      if ((t.inTransitCount ?? 0) > 0) inTransit += 1;
      if ((t.delayedCount ?? 0) + (t.unassignedCount ?? 0) > 0) exceptions += 1;
    }
    return { all: tenants.length, active, inTransit, exceptions };
  }, [tenants]);

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = tenants.filter((t) => {
      if (statusFilter === 'ACTIVE' && t.status !== 'ACTIVE') return false;
      if (statusFilter === 'IN_TRANSIT' && (t.inTransitCount ?? 0) === 0) return false;
      if (
        statusFilter === 'EXCEPTIONS' &&
        (t.delayedCount ?? 0) + (t.unassignedCount ?? 0) === 0
      ) {
        return false;
      }

      if (!q) return true;
      const officeMatch = (t.offices ?? []).some(
        (o) =>
          o.name.toLowerCase().includes(q) ||
          (o.code || '').toLowerCase().includes(q),
      );
      return (
        t.name.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        officeMatch
      );
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'CABS':
          return (b.activeCabsCount ?? 0) - (a.activeCabsCount ?? 0);
        case 'OTP':
          return (b.onTimePunctualityPct ?? -1) - (a.onTimePunctualityPct ?? -1);
        case 'NAME':
          return a.name.localeCompare(b.name);
        case 'PRIORITY':
        default: {
          const excA = (a.delayedCount ?? 0) * 2 + (a.unassignedCount ?? 0);
          const excB = (b.delayedCount ?? 0) * 2 + (b.unassignedCount ?? 0);
          if (excB !== excA) return excB - excA;
          const cabsDiff = (b.activeCabsCount ?? 0) - (a.activeCabsCount ?? 0);
          if (cabsDiff !== 0) return cabsDiff;
          return a.name.localeCompare(b.name);
        }
      }
    });
  }, [tenants, search, statusFilter, sortBy]);

  // Aggregated operational metrics
  const totalCabs = tenants.reduce((sum, t) => sum + (t.activeCabsCount ?? 0), 0);
  const totalRiders = tenants.reduce((sum, t) => sum + (t.inTransitPassengersCount ?? t.inTransitCount ?? 0), 0);
  const totalInTransitRoutes = tenants.reduce((sum, t) => sum + (t.inTransitCount ?? 0), 0);
  const totalExceptions = tenants.reduce(
    (sum, t) => sum + ((t.delayedCount ?? 0) + (t.unassignedCount ?? 0)),
    0,
  );

  const hasActiveFilters = Boolean(search.trim() || statusFilter !== 'ALL');

  const filterChips: Array<{ key: HubFilter; label: string; count: number }> = [
    { key: 'ALL', label: 'All Clients', count: filterCounts.all },
    { key: 'ACTIVE', label: 'Active', count: filterCounts.active },
    { key: 'IN_TRANSIT', label: 'In Transit', count: filterCounts.inTransit },
    { key: 'EXCEPTIONS', label: 'Attention Needed', count: filterCounts.exceptions },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: 1480, margin: '0 auto' }}>
      {/* Page Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                color: 'var(--brand-blue-500, #5728B2)',
              }}
            >
              <span
                style={{
                  width: '7px',
                  height: '7px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-success, #16A34A)',
                  boxShadow: '0 0 0 3px rgba(22, 163, 74, 0.16)',
                }}
              />
              Multi-Tenant Fleet Command
            </span>
            {lastSyncedAt && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                · Synced {lastSyncedAt} IST
              </span>
            )}
          </div>
          <h1 className="h1-text" style={{ color: 'var(--text-primary)' }}>
            Corporate Operations Hub
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '13.5px', marginTop: '4px' }}>
            Select a client workspace to monitor live commute shifts, dispatch cabs, and manage employee routes.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Button
            variant="outline"
            size="md"
            leftIcon={<RefreshCw size={14} className={refreshing ? 'spin' : ''} />}
            isLoading={refreshing}
            onClick={handleRefresh}
          >
            Refresh Hub
          </Button>
        </div>
      </div>

      {/* Real-Time Operational Fleet Metrics Banner (interactive filter shortcuts) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '14px',
        }}
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => setStatusFilter('ALL')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setStatusFilter('ALL');
            }
          }}
          style={{
            cursor: 'pointer',
            borderRadius: 'var(--radius-lg, 10px)',
            outline: statusFilter === 'ALL' ? 'none' : undefined,
          }}
          title="Show all enterprise clients"
        >
          <MetricCard
            label="Enterprise Clients"
            value={tenants.length}
            subtext="Active transport contracts"
            icon={<Building2 size={20} />}
            highlightColor="var(--brand-blue-500, #5728B2)"
          />
        </div>
        <div
          role="button"
          tabIndex={0}
          onClick={() => setStatusFilter((prev) => (prev === 'ACTIVE' ? 'ALL' : 'ACTIVE'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setStatusFilter((prev) => (prev === 'ACTIVE' ? 'ALL' : 'ACTIVE'));
            }
          }}
          style={{ cursor: 'pointer', borderRadius: 'var(--radius-lg, 10px)' }}
          title="Filter active clients"
        >
          <MetricCard
            label="Active Fleet On Road"
            value={`${totalCabs} Cabs`}
            subtext="Yellow-plate verified"
            icon={<Car size={20} />}
            highlightColor="var(--color-success, #16A34A)"
          />
        </div>
        <div
          role="button"
          tabIndex={0}
          onClick={() => setStatusFilter((prev) => (prev === 'IN_TRANSIT' ? 'ALL' : 'IN_TRANSIT'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setStatusFilter((prev) => (prev === 'IN_TRANSIT' ? 'ALL' : 'IN_TRANSIT'));
            }
          }}
          style={{ cursor: 'pointer', borderRadius: 'var(--radius-lg, 10px)' }}
          title="Filter companies with in-transit routes"
        >
          <MetricCard
            label="In-Transit Riders"
            value={`${totalRiders} Riders`}
            subtext={`${totalInTransitRoutes} In-Transit Routes`}
            icon={<Users size={20} />}
            trend={totalInTransitRoutes > 0 ? { value: 'LIVE', isLive: true } : undefined}
            highlightColor="var(--brand-blue-400, #733DD9)"
          />
        </div>
        <div
          role="button"
          tabIndex={0}
          onClick={() => setStatusFilter((prev) => (prev === 'EXCEPTIONS' ? 'ALL' : 'EXCEPTIONS'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setStatusFilter((prev) => (prev === 'EXCEPTIONS' ? 'ALL' : 'EXCEPTIONS'));
            }
          }}
          style={{ cursor: 'pointer', borderRadius: 'var(--radius-lg, 10px)' }}
          title="Filter companies needing dispatcher attention"
        >
          <MetricCard
            label="Active Exceptions"
            value={totalExceptions}
            subtext={totalExceptions > 0 ? 'Click to filter affected clients' : 'All fleets on schedule'}
            icon={<AlertTriangle size={20} />}
            highlightColor={totalExceptions > 0 ? 'var(--color-danger, #DC2626)' : 'var(--color-success, #16A34A)'}
          />
        </div>
      </div>

      {/* Interactive Command Toolbar: Search, Filter Pills, Sort, View Switcher */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          backgroundColor: 'var(--bg-surface)',
          padding: '14px 16px',
          borderRadius: '12px',
          border: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          {/* Search Input */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '9px',
              flex: '1 1 280px',
              maxWidth: '460px',
              backgroundColor: 'var(--bg-surface-muted)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '9px',
              padding: '7px 11px',
            }}
          >
            <Search size={15} color="var(--brand-blue-500, #5728B2)" style={{ flexShrink: 0 }} />
            <input
              type="text"
              aria-label="Search company by name, code, or office"
              placeholder="Search company name, code (INFOSYS), or office hub..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: '100%',
                backgroundColor: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                style={{
                  border: 'none',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  borderRadius: '5px',
                  width: '20px',
                  height: '20px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Sort & View Mode Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <select
              aria-label="Sort companies"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as HubSort)}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-surface-muted)',
                color: 'var(--text-primary)',
                fontSize: '12px',
                fontWeight: 600,
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="PRIORITY">Sort: Exceptions First</option>
              <option value="CABS">Sort: Active Cabs</option>
              <option value="OTP">Sort: On-Time OTP</option>
              <option value="NAME">Sort: Name (A–Z)</option>
            </select>

            <div
              role="group"
              aria-label="Company view mode"
              style={{
                display: 'inline-flex',
                backgroundColor: 'var(--bg-surface-muted)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '8px',
                padding: '2px',
                gap: '2px',
              }}
            >
              <button
                type="button"
                aria-label="Grid view"
                title="Card Grid View"
                onClick={() => setViewMode('GRID')}
                style={{
                  width: '30px',
                  height: '28px',
                  borderRadius: '6px',
                  border: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  backgroundColor: viewMode === 'GRID' ? 'var(--brand-blue-500, #5728B2)' : 'transparent',
                  color: viewMode === 'GRID' ? '#FFFFFF' : 'var(--text-secondary)',
                }}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                aria-label="List view"
                title="Compact List View"
                onClick={() => setViewMode('LIST')}
                style={{
                  width: '30px',
                  height: '28px',
                  borderRadius: '6px',
                  border: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  backgroundColor: viewMode === 'LIST' ? 'var(--brand-blue-500, #5728B2)' : 'transparent',
                  color: viewMode === 'LIST' ? '#FFFFFF' : 'var(--text-secondary)',
                }}
              >
                <List size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Filter Chips & Results Count */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            paddingTop: '2px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {filterChips.map((chip) => {
              const active = statusFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setStatusFilter(chip.key)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '5px 11px',
                    borderRadius: 'var(--radius-pill)',
                    border: `1px solid ${active ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
                    backgroundColor: active ? 'var(--brand-blue-500, #5728B2)' : 'var(--bg-surface-muted)',
                    color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    fontFamily: 'inherit',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span>{chip.label}</span>
                  <span
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: '999px',
                      backgroundColor: active ? 'rgba(255, 255, 255, 0.2)' : 'var(--bg-surface)',
                      color: active ? '#FFFFFF' : 'var(--text-primary)',
                    }}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px', color: 'var(--text-secondary)' }}>
            <span>
              Showing <strong style={{ color: 'var(--text-primary)' }}>{filteredTenants.length}</strong> of{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{tenants.length}</strong> companies
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                }}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--brand-blue-500, #5728B2)',
                  fontFamily: 'inherit',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Company Cards Grid / Compact List */}
      {loading ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
            gap: '16px',
          }}
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="ops-skeleton"
              style={{
                height: '248px',
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '14px',
                border: '1px solid var(--border-subtle)',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <div style={{ width: '42px', height: '42px', borderRadius: '11px', backgroundColor: 'var(--bg-surface-muted)' }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ width: '55%', height: '14px', borderRadius: '4px', backgroundColor: 'var(--bg-surface-muted)' }} />
                  <div style={{ width: '35%', height: '12px', borderRadius: '4px', backgroundColor: 'var(--bg-surface-muted)' }} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div style={{ height: '54px', borderRadius: '10px', backgroundColor: 'var(--bg-surface-muted)' }} />
                <div style={{ height: '54px', borderRadius: '10px', backgroundColor: 'var(--bg-surface-muted)' }} />
                <div style={{ height: '54px', borderRadius: '10px', backgroundColor: 'var(--bg-surface-muted)' }} />
                <div style={{ height: '54px', borderRadius: '10px', backgroundColor: 'var(--bg-surface-muted)' }} />
              </div>
              <div style={{ height: '24px', borderRadius: '6px', backgroundColor: 'var(--bg-surface-muted)' }} />
            </div>
          ))}
        </div>
      ) : filteredTenants.length === 0 ? (
        <div
          style={{
            padding: '48px 24px',
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '14px',
            border: '1px dashed var(--border-strong)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <Building2 size={36} color="var(--text-muted)" style={{ marginBottom: '12px' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>No companies found</h3>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px', marginBottom: '16px' }}>
            No corporate client matched your current search or filter criteria.
          </p>
          {hasActiveFilters && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearch('');
                setStatusFilter('ALL');
              }}
            >
              Clear Search &amp; Filters
            </Button>
          )}
        </div>
      ) : viewMode === 'GRID' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
            gap: '16px',
          }}
        >
          {filteredTenants.map((t) => (
            <CompanyCard
              key={t.id}
              tenant={t}
              isSelected={selectedTenantId === t.id}
              onSelect={handleSelectTenant}
              onQuickNavigate={handleQuickNavigate}
            />
          ))}
        </div>
      ) : (
        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '14px',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
            overflowX: 'auto',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '780px' }}>
            <thead>
              <tr
                style={{
                  borderBottom: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface-muted)',
                  textAlign: 'left',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                <th style={{ padding: '12px 16px' }}>Company</th>
                <th style={{ padding: '12px 14px' }}>Status</th>
                <th style={{ padding: '12px 14px' }}>Active Cabs</th>
                <th style={{ padding: '12px 14px' }}>In-Transit</th>
                <th style={{ padding: '12px 14px' }}>On-Time OTP</th>
                <th style={{ padding: '12px 14px' }}>Exceptions</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Quick Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTenants.map((t) => {
                const isSelected = selectedTenantId === t.id;
                const delayed = t.delayedCount ?? 0;
                const unassigned = t.unassignedCount ?? 0;
                const totalIssues = delayed + unassigned;
                const riders = t.inTransitPassengersCount ?? t.inTransitCount ?? 0;
                const routesCount = t.inTransitCount ?? 0;

                return (
                  <tr
                    key={t.id}
                    onClick={() => handleSelectTenant(t.id)}
                    style={{
                      borderBottom: '1px solid var(--border-subtle)',
                      backgroundColor: isSelected ? 'var(--brand-primary-subtle)' : 'transparent',
                      cursor: 'pointer',
                    }}
                  >
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '13.5px' }}>
                          {t.name}
                        </span>
                        <span className="code-tag" style={{ fontSize: '10.5px' }}>{t.code}</span>
                      </div>
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-pill)',
                          backgroundColor: t.status === 'ACTIVE' ? 'var(--color-success-bg)' : 'var(--bg-surface-muted)',
                          color: t.status === 'ACTIVE' ? 'var(--color-success)' : 'var(--text-muted)',
                        }}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {t.activeCabsCount ?? 0} Cabs
                    </td>
                    <td style={{ padding: '12px 14px', color: 'var(--text-primary)' }}>
                      <strong>{riders}</strong> Riders{' '}
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>({routesCount} routes)</span>
                    </td>
                    <td
                      style={{
                        padding: '12px 14px',
                        fontWeight: 700,
                        color: t.onTimePunctualityPct != null ? 'var(--color-success, #16A34A)' : 'var(--text-muted)',
                      }}
                    >
                      {t.onTimePunctualityPct != null ? `${t.onTimePunctualityPct}%` : '—'}
                    </td>
                    <td
                      style={{
                        padding: '12px 14px',
                        fontWeight: 700,
                        color: delayed > 0 ? 'var(--color-danger, #DC2626)' : totalIssues > 0 ? 'var(--brand-amber-600)' : 'var(--color-success)',
                      }}
                    >
                      {totalIssues > 0 ? `${delayed} Dly · ${unassigned} Unas` : '0 Issues'}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          title="Fleet Live Map"
                          onClick={() => handleQuickNavigate(t.id, '/map')}
                          style={{
                            border: '1px solid var(--border-subtle)',
                            backgroundColor: 'var(--bg-surface-muted)',
                            color: 'var(--text-secondary)',
                            borderRadius: '7px',
                            padding: '5px 8px',
                            fontSize: '11px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                          }}
                        >
                          <MapPin size={12} /> Map
                        </button>
                        <button
                          type="button"
                          title="Route Optimizer"
                          onClick={() => handleQuickNavigate(t.id, '/planner')}
                          style={{
                            border: '1px solid var(--border-subtle)',
                            backgroundColor: 'var(--bg-surface-muted)',
                            color: 'var(--text-secondary)',
                            borderRadius: '7px',
                            padding: '5px 8px',
                            fontSize: '11px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                          }}
                        >
                          <Sparkles size={12} /> AI Plan
                        </button>
                        <Button size="sm" variant="primary" rightIcon={<ArrowRight size={12} />} onClick={() => handleSelectTenant(t.id)}>
                          Routes
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
