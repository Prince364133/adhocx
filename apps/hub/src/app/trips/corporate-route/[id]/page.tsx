'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { CorporateHubProvider } from '../../../../portals/corporate/CorporateHubProvider';
import { CorporateRouteDetailView } from '../../../../portals/corporate/components/routes/CorporateRouteDetailView';

export default function HubCorporateRouteDetailPage() {
  const params = useParams<{ id: string }>();
  const routeId =
    typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';

  return (
    <CorporateHubProvider>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div className="fleet-card-tight" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
            Migrated View: Corporate Portal — Route Detail (/routes/[id])
          </span>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Source: apps/corporate/src/components/routes/CorporateRouteDetailView.tsx
          </span>
        </div>
        <CorporateRouteDetailView routeId={routeId} />
      </div>
    </CorporateHubProvider>
  );
}
