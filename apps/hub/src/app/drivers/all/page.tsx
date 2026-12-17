'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  DEFAULT_SHOWCASE_DRIVER_ID,
  MergedDriverView,
} from '../../../components/merged/MergedDriverView';

function AllDriversInner() {
  const sp = useSearchParams();
  return <MergedDriverView initialDriverId={sp.get('driverId') || DEFAULT_SHOWCASE_DRIVER_ID} />;
}

export default function AllDriversMergedPage() {
  return (
    <Suspense fallback={<div className="fleet-card">Loading all Driver Detail views...</div>}>
      <AllDriversInner />
    </Suspense>
  );
}
