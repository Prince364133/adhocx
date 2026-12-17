'use client';

import React from 'react';
import { SessionProvider } from './lib/auth/SessionContext';
import { CorporateRealtimeProvider } from './lib/realtime/CorporateRealtimeContext';

export function CorporateHubProvider({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <CorporateRealtimeProvider>{children}</CorporateRealtimeProvider>
    </SessionProvider>
  );
}
