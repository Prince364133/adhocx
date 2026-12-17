'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { ContentLoadingSkeleton, SkeletonBone } from '@adhocx/ui/page-loading';
import {
  Radio,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { LazyScrollSentinel } from '../../../components/common/Loading/LazyScrollSentinel';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { routesApi } from '../../../lib/api/corporate';
import type { CorporateRoute } from '../../../lib/api/types';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';

export default function ActiveRoutesListPage() {
  const [routes, setRoutes] = useState<CorporateRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadRoutes = () => {
    setLoading(true);
    setLoadError(null);
    routesApi
      .list({ status: 'IN_TRANSIT' })
      .then((data) => {
        setRoutes(data);
      })
      .catch((err) => {
        console.warn('Failed to load active routes:', err);
        setRoutes([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load active routes.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadRoutes();
  }, []);

  const { visibleItems: visibleRoutes, hasMore, sentinelRef } = useLazySlice(
    routes,
    routes.length,
    15,
  );

  return (
    <div className="cu-page">
      {/* Top Header */}
      <div className="cu-page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h1 className="cu-page-title" style={{ fontSize: 20 }}>
              Active Routes Live Progress
            </h1>
            <span className="cu-pill cu-pill--success cu-pill--live">
              <Radio size={12} /> {loading ? <SkeletonBone style={{ width: 90, height: 14, borderRadius: 4 }} /> : `${routes.length} Routes Live Now`}
            </span>
          </div>
          <p className="cu-page-subtitle">
            Real-time multi-stop progression, current stop telemetry, and delay monitoring
          </p>
        </div>

        <div className="cu-header-controls">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw size={13} className={loading ? 'spin' : ''} />}
            onClick={loadRoutes}
            disabled={loading}
          >
            Refresh Telemetry
          </Button>
        </div>
      </div>

      {/* Active Routes Cards */}
      {loadError ? (
        <InlineAlert tone="danger">{loadError}</InlineAlert>
      ) : loading ? (
        <div className="cu-card cu-card--flat">
          <ContentLoadingSkeleton kind="list" count={4} label="Loading live active routes…" />
        </div>
      ) : routes.length === 0 ? (
        <div className="cu-empty">
          <div className="cu-empty-text" style={{ maxWidth: 'none' }}>
            No routes currently in transit. Dispatched routes will appear with live progress here.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {visibleRoutes.map((route) => {
            const cabNumber = route.vehicle?.licensePlate || route.vehicle?.registrationNumber || '—';
            const driverName = route.driver?.fullName || route.driver?.name || '—';
            const stops = route.stops || [];

            return (
              <div
                key={route.id}
                className="cu-card"
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="cu-pill cu-pill--info">
                      {route.routeCode ?? route.id}
                    </span>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                      Vehicle: {cabNumber}
                    </span>
                    <span className="small-text" style={{ color: 'var(--text-secondary)' }}>
                      Driver: {driverName}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="cu-pill cu-pill--success">
                      {route.status}
                    </span>
                    <Link
                      href={`/routes/details?id=${route.id}`}
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--brand-primary)',
                        textDecoration: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span>Route Cockpit</span>
                      <ChevronRight size={14} />
                    </Link>
                  </div>
                </div>

                {/* Stops sequence strip */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
                  {stops.map((stop, idx) => (
                    <div
                      key={stop.id || idx}
                      className={`cu-pill ${stop.status === 'BOARDED' ? 'cu-pill--success' : 'cu-pill--neutral'}`}
                    >
                      {idx + 1}. {stop.addressText || stop.employeeName || stop.employee?.fullName || `Stop ${idx + 1}`}
                    </div>
                  ))}
                  {stops.length === 0 && (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      No saved stops are available.
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          <LazyScrollSentinel
            sentinelRef={sentinelRef}
            hasMore={hasMore}
            label="Loading more active routes…"
          />
        </div>
      )}
    </div>
  );
}
