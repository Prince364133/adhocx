'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Layers } from 'lucide-react';
import type { HubPortal } from '../../lib/auth/hubSession';

const PORTAL_COLORS: Record<HubPortal, { bg: string; fg: string; border: string; label: string }> = {
  admin: { bg: 'rgba(87, 40, 178, 0.10)', fg: '#5728B2', border: 'rgba(87, 40, 178, 0.35)', label: 'ADMIN PORTAL' },
  ops: { bg: 'rgba(3, 105, 161, 0.10)', fg: '#0369A1', border: 'rgba(3, 105, 161, 0.35)', label: 'OPS PANEL' },
  fleet: { bg: 'rgba(180, 83, 9, 0.10)', fg: '#B45309', border: 'rgba(180, 83, 9, 0.35)', label: 'FLEET PORTAL' },
  corporate: { bg: 'rgba(21, 128, 61, 0.10)', fg: '#15803D', border: 'rgba(21, 128, 61, 0.35)', label: 'CORPORATE DASHBOARD' },
};

export function PortalSectionGate({
  id,
  index,
  portal,
  title,
  source,
  children,
}: {
  id: string;
  index: number;
  portal: HubPortal;
  title: string;
  source: string;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const theme = PORTAL_COLORS[portal];

  return (
    <section
      id={id}
      style={{
        border: `2px solid ${theme.border}`,
        borderRadius: '14px',
        background: 'var(--bg-canvas)',
        overflow: 'hidden',
        scrollMarginTop: '20px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          padding: '0.75rem 1rem',
          background: theme.bg,
          borderBottom: collapsed ? 'none' : `1px solid ${theme.border}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 26,
              height: 26,
              borderRadius: '6px',
              border: `1px solid ${theme.border}`,
              background: 'var(--bg-surface)',
              color: theme.fg,
              cursor: 'pointer',
            }}
            aria-label={collapsed ? 'Expand section' : 'Collapse section'}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
          </button>

          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 800,
              padding: '0.18rem 0.55rem',
              borderRadius: '9999px',
              background: theme.fg,
              color: '#fff',
            }}
          >
            #{index} · {theme.label}
          </span>

          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            {title}
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
            }}
          >
            <Layers size={12} />
            <code>{source}</code>
          </span>
        </div>
      </div>

      {!collapsed && <div style={{ padding: '1rem' }}>{children}</div>}
    </section>
  );
}
