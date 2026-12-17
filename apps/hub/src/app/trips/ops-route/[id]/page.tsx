'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { ToastProvider } from '../../../../portals/ops/components/common/ToastProvider';
import { OpsRouteDetailView } from '../../../../portals/ops/components/routes/OpsRouteDetailView';

export default function HubOpsRouteDetailPage() {
  const params = useParams<{ id: string }>();
  const routeId =
    typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';

  return (
    <ToastProvider>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
            Migrated View: Ops Panel — Route Detail (/routes/[id])
          </span>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Source: apps/ops/src/components/routes/OpsRouteDetailView.tsx
          </span>
        </div>
        <OpsRouteDetailView routeId={routeId} />
      </div>
    </ToastProvider>
  );
}
