'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  DEFAULT_SHOWCASE_BOOKING_ID,
  DEFAULT_SHOWCASE_ROUTE_ID,
  DEFAULT_SHOWCASE_TRIP_ID,
  MergedTripView,
} from '../../../components/merged/MergedTripView';

function AllTripsInner() {
  const sp = useSearchParams();
  return (
    <MergedTripView
      initialTripId={sp.get('tripId') || DEFAULT_SHOWCASE_TRIP_ID}
      initialRouteId={sp.get('routeId') || DEFAULT_SHOWCASE_ROUTE_ID}
      initialBookingId={sp.get('bookingId') || DEFAULT_SHOWCASE_BOOKING_ID}
    />
  );
}

export default function AllTripsMergedPage() {
  return (
    <Suspense fallback={<div className="fleet-card">Loading all Trip &amp; Route views...</div>}>
      <AllTripsInner />
    </Suspense>
  );
}
