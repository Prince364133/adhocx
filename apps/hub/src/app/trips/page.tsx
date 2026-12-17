'use client';

import React from 'react';
import {
  DEFAULT_SHOWCASE_BOOKING_ID,
  DEFAULT_SHOWCASE_ROUTE_ID,
  DEFAULT_SHOWCASE_TRIP_ID,
  MergedTripView,
} from '../../components/merged/MergedTripView';

export default function TripDetailsPage() {
  return (
    <MergedTripView
      initialTripId={DEFAULT_SHOWCASE_TRIP_ID}
      initialRouteId={DEFAULT_SHOWCASE_ROUTE_ID}
      initialBookingId={DEFAULT_SHOWCASE_BOOKING_ID}
    />
  );
}
