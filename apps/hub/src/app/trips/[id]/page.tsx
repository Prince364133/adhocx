'use client';

import React, { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import {
  DEFAULT_SHOWCASE_BOOKING_ID,
  DEFAULT_SHOWCASE_ROUTE_ID,
  MergedTripView,
} from '../../../components/merged/MergedTripView';

function DynamicTripMergedInner() {
  const params = useParams<{ id: string }>();
  const sp = useSearchParams();
  const id = typeof params?.id === 'string' ? params.id : '';

  return (
    <MergedTripView
      initialTripId={id}
      initialRouteId={sp.get('routeId') || (id === '22222222-2222-4222-8222-222222220101' ? DEFAULT_SHOWCASE_ROUTE_ID : id)}
      initialBookingId={sp.get('bookingId') || DEFAULT_SHOWCASE_BOOKING_ID}
    />
  );
}

export default function DynamicTripMergedPage() {
  return (
    <Suspense fallback={<div className="fleet-card">Loading all Trip &amp; Route views...</div>}>
      <DynamicTripMergedInner />
    </Suspense>
  );
}
