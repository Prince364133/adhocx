'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, PauseCircle, RefreshCw, SlidersHorizontal, UserCheck, Zap } from 'lucide-react';
import type { OpsDispatchConfigDto } from '@adhocx/contracts';
import { opsApi } from '../../lib/api/opsClient';
import { useToast } from '../common/ToastProvider';

interface Props {
  config: OpsDispatchConfigDto | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onUpdated: (config: OpsDispatchConfigDto) => void;
}

type ModePreset = {
  id: 'AUTO' | 'MANUAL' | 'AUTO_MANUAL' | 'PAUSED';
  label: string;
  description: string;
  automation: boolean;
  manual: boolean;
};

const MODE_PRESETS: ModePreset[] = [
  {
    id: 'AUTO',
    label: 'Automation Only',
    description: 'Automatic matching & wave offers',
    automation: true,
    manual: false,
  },
  {
    id: 'MANUAL',
    label: 'Manual Only',
    description: 'Ops team assigns drivers directly',
    automation: false,
    manual: true,
  },
  {
    id: 'AUTO_MANUAL',
    label: 'Auto + Manual',
    description: 'Automation first, fallback to manual queue',
    automation: true,
    manual: true,
  },
  {
    id: 'PAUSED',
    label: 'Paused',
    description: 'Hold new dispatch waves',
    automation: false,
    manual: false,
  },
];

function modeIcon(id: ModePreset['id'], size = 14) {
  switch (id) {
    case 'AUTO':
      return <Zap size={size} />;
    case 'MANUAL':
      return <UserCheck size={size} />;
    case 'AUTO_MANUAL':
      return <SlidersHorizontal size={size} />;
    case 'PAUSED':
      return <PauseCircle size={size} />;
  }
}

export const DispatchModeControls: React.FC<Props> = ({ config, loading, error, onRetry, onUpdated }) => {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!config) {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          fontSize: '12px',
          color: error ? 'var(--color-danger, #B91C1C)' : 'var(--text-muted)',
        }}
      >
        <span>
          {loading
            ? 'Loading mode…'
            : error
              ? 'Mode unavailable'
              : 'Mode unavailable'}
        </span>
        {onRetry && !loading && (
          <button
            type="button"
            onClick={onRetry}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '3px 8px',
              borderRadius: '6px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={11} /> Retry
          </button>
        )}
      </div>
    );
  }

  const activePreset =
    MODE_PRESETS.find(
      (preset) =>
        preset.automation === config.automationEnabled &&
        preset.manual === config.manualAssignmentEnabled,
    ) ?? MODE_PRESETS[0];

  const handleSelectMode = async (preset: ModePreset) => {
    setOpen(false);
    if (
      preset.automation === config.automationEnabled &&
      preset.manual === config.manualAssignmentEnabled
    ) {
      return;
    }

    setSaving(true);
    try {
      const updated = await opsApi.updateManualDispatchConfig({
        automationEnabled: preset.automation,
        manualAssignmentEnabled: preset.manual,
      });
      onUpdated(updated);
      toast.success('Dispatch mode updated', `Active mode: ${preset.label}`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update dispatch mode', 'Mode update failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select dispatch mode"
        disabled={saving}
        onClick={() => setOpen((prev) => !prev)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          minWidth: '164px',
          padding: '6px 10px',
          borderRadius: '8px',
          border: `1px solid ${open ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          fontSize: '12px',
          fontWeight: 600,
          cursor: saving ? 'wait' : 'pointer',
          boxShadow: open ? '0 0 0 3px var(--focus-ring, rgba(87, 40, 178, 0.14))' : 'var(--shadow-sm)',
          transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <span style={{ color: activePreset.id === 'PAUSED' ? 'var(--color-warning, #D97706)' : 'var(--brand-blue-500, #5728B2)', display: 'inline-flex', flexShrink: 0 }}>
            {saving ? <Loader2 size={13} className="ops-spin" /> : modeIcon(activePreset.id, 13)}
          </span>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {activePreset.label}
          </span>
        </span>
        <ChevronDown
          size={14}
          style={{
            color: 'var(--text-muted)',
            flexShrink: 0,
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Dispatch mode options"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            width: '248px',
            padding: '6px',
            borderRadius: '10px',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            boxShadow: 'var(--shadow-elevated, 0 10px 25px rgba(0, 0, 0, 0.14))',
            zIndex: 60,
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
          }}
        >
          {MODE_PRESETS.map((preset) => {
            const isSelected = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => void handleSelectMode(preset)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid transparent',
                  backgroundColor: isSelected ? 'var(--brand-primary-subtle, rgba(87, 40, 178, 0.1))' : 'transparent',
                  color: 'var(--text-primary)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  transition: 'background-color 0.12s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0 }}>
                  <span
                    style={{
                      marginTop: '2px',
                      color: isSelected ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-muted)',
                      display: 'inline-flex',
                      flexShrink: 0,
                    }}
                  >
                    {modeIcon(preset.id, 14)}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '12.5px',
                        fontWeight: isSelected ? 700 : 600,
                        color: isSelected ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-primary)',
                        lineHeight: 1.25,
                      }}
                    >
                      {preset.label}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', lineHeight: 1.3 }}>
                      {preset.description}
                    </div>
                  </div>
                </div>
                {isSelected && (
                  <Check size={14} style={{ color: 'var(--brand-blue-500, #5728B2)', marginTop: '2px', flexShrink: 0 }} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
