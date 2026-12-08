'use client';

import { useEffect, useState } from 'react';

export function useGoogleMapsApiKey() {
  const [apiKey, setApiKey] = useState(process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (apiKey) return;

    let active = true;
    void fetch('/api/maps-config', { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error(`Maps configuration request failed (${response.status}).`);
        return response.json() as Promise<{ apiKey?: unknown }>;
      })
      .then((config) => {
        if (!active) return;
        const runtimeKey = typeof config.apiKey === 'string' ? config.apiKey.trim() : '';
        if (runtimeKey) {
          setApiKey(runtimeKey);
          setError(null);
        } else {
          setError('Google Maps browser key is missing from the running Corporate app configuration.');
        }
      })
      .catch(() => {
        if (active) setError('Unable to load Google Maps configuration from the Corporate app.');
      });

    return () => {
      active = false;
    };
  }, [apiKey]);

  return { apiKey, error };
}
