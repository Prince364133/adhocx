'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, Search } from 'lucide-react';
import type { OpsManualRequirementListItemDto } from '@adhocx/contracts';
import { StatusBadge } from '../common/StatusBadge';
import {
  REQUIREMENT_QUEUES,
  RequirementQueue,
  formatIstTime,
  requirementGroupKey,
  requirementGroupLabel,
} from '../../lib/manualDispatch';

interface Props {
  items: OpsManualRequirementListItemDto[];
  queue: RequirementQueue;
  onQueueChange: (queue: RequirementQueue) => void;
  search: string;
  onSearchChange: (value: string) => void;
  selectedId: string | null;
  onSelect: (item: OpsManualRequirementListItemDto) => void;
  loading: boolean;
  onRefresh: () => void;
}

function shortAddress(addr?: string): string {
  if (!addr) return '—';
  return addr.length > 42 ? `${addr.slice(0, 42)}…` : addr;
}

export const RequirementQueuePanel: React.FC<Props> = ({
  items,
  queue,
  onQueueChange,
  search,
  onSearchChange,
  selectedId,
  onSelect,
  loading,
  onRefresh,
}) => {
  // Track groups explicitly toggled by the user; multi-requirement groups start minimized by default.
  const [groupToggles, setGroupToggles] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const map = new Map<string, OpsManualRequirementListItemDto[]>();
    for (const item of items) {
      const key = requirementGroupKey(item);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([key, list]) => ({
      key,
      label: requirementGroupLabel(list[0]),
      items: list,
      needsManual: list.filter((i) => i.manualQueueAt).length,
    }));
  }, [items]);

  const toggleGroup = (key: string, currentlyCollapsed: boolean) => {
    setGroupToggles((prev) => ({
      ...prev,
      [key]: !currentlyCollapsed,
    }));
  };

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-surface)',
        borderRight: '1px solid var(--border-subtle)',
        minWidth: 0,
      }}
    >
      <div style={{ padding: '12px', borderBottom: '1px solid var(--border-subtle)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>Requirement queue</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{items.length} shown</div>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh queue"
            style={{
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '8px',
              padding: '6px',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'inline-flex',
            }}
          >
            <RefreshCw size={14} className={loading ? 'ops-spin' : ''} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', paddingBottom: '8px' }}>
          {REQUIREMENT_QUEUES.map((q) => {
            const active = queue === q.id;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => onQueueChange(q.id)}
                style={{
                  border: `1px solid ${active ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
                  backgroundColor: active ? 'var(--brand-primary-subtle, rgba(87,40,178,0.12))' : 'var(--bg-surface)',
                  color: active ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-secondary)',
                  borderRadius: '999px',
                  padding: '5px 10px',
                  fontSize: '11px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                }}
              >
                {q.label}
              </button>
            );
          })}
        </div>

        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '9px', color: 'var(--text-muted)' }} />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search vendor, address, batch…"
            style={{
              width: '100%',
              padding: '8px 10px 8px 30px',
              borderRadius: '9px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface-muted)',
              color: 'var(--text-primary)',
              fontSize: '12px',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '10px' }}>
        {loading && items.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '12px', padding: '20px 8px' }}>Loading requirements…</div>
        ) : groups.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '12px', padding: '20px 8px' }}>
            No requirements in this queue.
          </div>
        ) : (
          groups.map((group) => {
            const defaultCollapsed = group.items.length > 1;
            const collapsed = groupToggles[group.key] ?? defaultCollapsed;
            return (
              <div key={group.key} style={{ marginBottom: '10px' }}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key, collapsed)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px',
                    borderRadius: '9px',
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface-muted)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  <span style={{ flex: 1, fontSize: '12px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {group.label}
                  </span>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {group.items.length} req · {group.needsManual} manual
                  </span>
                </button>

                {!collapsed && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                    {group.items.map((item) => {
                      const active = selectedId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelect(item)}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '10px',
                            borderRadius: '10px',
                            border: `1px solid ${active ? 'var(--brand-blue-500, #5728B2)' : 'var(--border-subtle)'}`,
                            backgroundColor: active ? 'var(--brand-primary-subtle, rgba(87,40,178,0.10))' : 'var(--bg-surface)',
                            cursor: 'pointer',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 700 }}>{item.vendorName || item.vendorOrganizationName || 'Vendor'}</span>
                            <StatusBadge status={item.status} size="sm" />
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                            <div>{shortAddress(item.pickupLocation?.address)}</div>
                            <div style={{ color: 'var(--text-muted)' }}>→ {shortAddress(item.dropLocation?.address)}</div>
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px', fontSize: '10px', color: 'var(--text-muted)' }}>
                            <span>{item.vehicleType}</span>
                            <span>·</span>
                            <span>{item.assignedQuantity}/{item.quantity} assigned</span>
                            {item.pendingOfferCount > 0 && <span>· {item.pendingOfferCount} offer pending</span>}
                            <span>· {formatIstTime(item.reportingTime)}</span>
                          </div>
                          {item.manualQueueReason && (
                            <div style={{ marginTop: '6px', fontSize: '10px', color: 'var(--color-warning, #B45309)' }}>
                              {item.manualQueueReason.replace(/_/g, ' ')}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
