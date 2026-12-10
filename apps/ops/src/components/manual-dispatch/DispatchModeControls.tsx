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
  onUpdated: (config: OpsDispatchConfigDto) => void;
}

export const DispatchModeControls: React.FC<Props> = ({ config, onUpdated }) => {
  const toast = useToast();
  const [automation, setAutomation] = useState<boolean | null>(null);
  const [manual, setManual] = useState<boolean | null>(null);
  const [ttl, setTtl] = useState<string>('');
  const [migrate, setMigrate] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (!config) return;
    setAutomation(config.automationEnabled);
    setManual(config.manualAssignmentEnabled);
    setTtl(String(config.manualOfferTtlSeconds ?? 120));
  }, [config]);

  if (!config) return null;

  const effective = config.effectivePolicy;
  const dirty =
    automation !== config.automationEnabled ||
    manual !== config.manualAssignmentEnabled ||
    Number(ttl) !== config.manualOfferTtlSeconds;

  const save = async () => {
    setSaving(true);
    try {
      const payload: UpdateOpsDispatchConfigDto = {
        automationEnabled: automation ?? config.automationEnabled,
        manualAssignmentEnabled: manual ?? config.manualAssignmentEnabled,
        manualOfferTtlSeconds: Number(ttl) || config.manualOfferTtlSeconds,
        migrateOpenRequirements: migrate || undefined,
        reason: reason.trim() || undefined,
      };
      const updated = await opsApi.updateManualDispatchConfig(payload);
      onUpdated(updated);
      toast.success('Dispatch mode updated', 'Ops dispatch config saved');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update dispatch config', 'Config update failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleStyle = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    borderRadius: '10px',
    border: `1px solid ${active ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
    backgroundColor: active ? 'var(--brand-primary-subtle, rgba(87,40,178,0.12))' : 'var(--bg-surface)',
    color: active ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-secondary)',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 600,
  });

  return (
    <div
      style={{
        border: '1px solid var(--border-subtle)',
        borderRadius: '12px',
        backgroundColor: 'var(--bg-surface)',
        padding: '14px 16px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '220px' }}>
        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>Dispatch mode</span>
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

      <button type="button" style={toggleStyle(Boolean(automation))} onClick={() => setAutomation(!(automation ?? false))}>
        <Zap size={15} /> Auto dispatch {automation ? 'ON' : 'OFF'}
      </button>
      <button type="button" style={toggleStyle(Boolean(manual))} onClick={() => setManual(!(manual ?? false))}>
        <UserCheck size={15} /> Manual queue {manual ? 'ON' : 'OFF'}
      </button>

      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
        Offer TTL
        <input
          type="number"
          min={30}
          max={900}
          value={ttl}
          onChange={(e) => setTtl(e.target.value)}
          style={{
            width: '76px',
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

      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason (optional)"
        style={{
          minWidth: '180px',
          padding: '8px 10px',
          borderRadius: '8px',
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          fontSize: '12px',
        }}
      />

      <Button size="sm" onClick={save} isLoading={saving} disabled={!dirty} leftIcon={<Save size={14} />}>
        Save mode
      </Button>

      <div style={{ marginLeft: 'auto', fontSize: '11px', color: 'var(--text-muted)' }}>
        Updated {formatIstDateTime(config.updatedAt)}
      </div>
    </div>
  );
};
