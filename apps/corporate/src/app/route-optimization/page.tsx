'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';

export default function RouteOptimizationRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/settings/routing');
  }, [router]);

  return <ContentLoadingSkeleton kind="list" label="Redirecting to route planning settings…" />;
}
