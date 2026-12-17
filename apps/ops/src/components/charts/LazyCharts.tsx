'use client';

import dynamic from 'next/dynamic';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';

export const LazyDonutChart = dynamic(
  () => import('./DonutChart').then((mod) => mod.DonutChart),
  {
    ssr: false,
    loading: () => (
      <ContentLoadingSkeleton
        kind="chart"
        height={185}
        label="Loading breakdown chart…"
      />
    ),
  },
);
