'use client';

import React, { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { MergedDriverView } from '../../../components/merged/MergedDriverView';

function DynamicDriverMergedInner() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === 'string' ? params.id : '';
  return <MergedDriverView initialDriverId={id} />;
}

export default function DynamicDriverMergedPage() {
  return (
    <Suspense fallback={<div className="fleet-card">Loading all Driver Detail views...</div>}>
      <DynamicDriverMergedInner />
    </Suspense>
  );
}
