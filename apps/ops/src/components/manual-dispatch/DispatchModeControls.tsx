'use client';

import React, { useState } from 'react';
import { Save, Zap, UserCheck } from 'lucide-react';
import type { OpsDispatchConfigDto, UpdateOpsDispatchConfigDto } from '@adhocx/contracts';
import { opsApi } from '../../lib/api/opsClient';
import { Button } from '../common/Button';
import { useToast } from '../common/ToastProvider';
import { formatIstDateTime } from '../../lib/manualDispatch';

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
  automation: boolean;
  manual: boolean;
};

const MODE_PRESETS: ModePreset[] = [
  { id: 'AUTO', label: 'Automation Only', automation: true, manual: false },
  { id: 'MANUAL', label: 'Manual Only', automation: false, manual: true },
  { id: 'AUTO_MANUAL', label: 'Auto + Manual', automation: true, manual: true },
  { id: 'PAUSED', label: 'Paused', automation: false, manual: false },
];

export const DispatchModeControls: React.FC<Props> = ({ config, loading, error, onRetry, onUpdated }) => {
  const toast = useToast();
  const [automation, setAutomation] = useState<boolean | null>(null);
  const [manual, setManual] = useState<boolean | null>(null);
  const [ttl, setTtl] = useState<string>('');
  const [migrate, setMigrate] = useState(false);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (!config) return;
    setAutomation(config.automationEnabled);
    setManual(config.manualAssignmentEnabled);
    setTtl(String(config.manualOfferTtlSeconds ?? 120));
  }, [config]);

  if (!config) {
    return (
      <div
        style={{
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          backgroundColor: 'var(--bg-surface)',
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          fontSize: '12px',
          color: error ? 'var(--color-danger, #B91C1C)' : 'var(--text-muted)',
        }}
      >
        <span>
          {loading
            ? 'Loading dispatch mode configuration (Automation / Manual)…'
            : error
              ? `Dispatch mode configuration unavailable: ${error}`
              : 'Dispatch mode configuration unavailable.'}
        </span>
        {onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry} isLoading={Boolean(loading)}>
            Retry config
          </Button>
        )}
      </div>
    );
  }

  const effective = config.effectivePolicy;
  const dirty =
    automation !== config.automationEnabled ||
    manual !== config.manualAssignmentEnabled ||
    Number(ttl) !== config.manualOfferTtlSeconds ||
    migrate;

  const save = async () => {
    setSaving(true);
    try {
      const payload: UpdateOpsDispatchConfigDto = {
        automationEnabled: automation ?? config.automationEnabled,
        manualAssignmentEnabled: manual ?? config.manualAssignmentEnabled,
        manualOfferTtlSeconds: Number(ttl) || config.manualOfferTtlSeconds,
        migrateOpenRequirements: migrate || undefined,
      };
      const updated = await opsApi.updateManualDispatchConfig(payload);
      onUpdated(updated);
      setMigrate(false);
      toast.success('Dispatch mode updated', `Active mode: ${updated.effectivePolicy.replace(/_/g, ' ')}`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update dispatch config', 'Config update failed');
    } finally {
      setSaving(false);
    }
  };

  const modeBtnStyle = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '7px 12px',
    borderRadius: '9px',
    border: `1px solid ${active ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
    backgroundColor: active ? 'var(--brand-primary-subtle, rgba(87,40,178,0.12))' : 'var(--bg-surface)',
    color: active ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-secondary)',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: 600,
  });

  return (
    <div
      style={{
        border: '1px solid var(--border-subtle)',
        borderRadius: '12px',
        backgroundColor: 'var(--bg-surface)',
        padding: '12px 16px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginRight: '4px' }}>
        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>Dispatch Mode</span>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 700,
            padding: '3px 8px',
            borderRadius: '999px',
            backgroundColor: 'var(--bg-surface-muted)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {effective.replace(/_/g, ' ')}
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {MODE_PRESETS.map((preset) => {
          const active = automation === preset.automation && manual === preset.manual;
          const icon =
            preset.id === 'AUTO' ? <Zap size={13} /> : preset.id === 'MANUAL' ? <UserCheck size={13} /> : null;
          return (
            <button
              key={preset.id}
              type="button"
              style={modeBtnStyle(active)}
              onClick={() => {
                setAutomation(preset.automation);
                setManual(preset.manual);
              }}
            >
              {icon}
              {preset.label}
            </button>
          );
        })}
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
        Offer TTL
        <input
          type="number"
          min={30}
          max={900}
          value={ttl}
          onChange={(e) => setTtl(e.target.value)}
          style={{
            width: '72px',
            padding: '6px 8px',
            borderRadius: '8px',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        />
        sec
      </label>

      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
        <input type="checkbox" checked={migrate} onChange={(e) => setMigrate(e.target.checked)} />
        Migrate open requirements
      </label>

      <Button size="sm" onClick={save} isLoading={saving} disabled={!dirty} leftIcon={<Save size={14} />}>
        Save mode
      </Button>

      <div style={{ marginLeft: 'auto', fontSize: '11px', color: 'var(--text-muted)' }}>
        Updated {formatIstDateTime(config.updatedAt)}
      </div>
    </div>
  );
};
