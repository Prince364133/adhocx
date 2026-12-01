'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical, X } from 'lucide-react';

export const EmptyState: React.FC<{
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => (
  <div
    className="fleet-card"
    style={{
      textAlign: 'center',
      padding: '1.75rem 1.25rem',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    {icon && (
      <div
        style={{
          width: '38px',
          height: '38px',
          borderRadius: '10px',
          background: 'var(--brand-primary-subtle)',
          color: 'var(--brand-primary)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '0.6rem',
        }}
      >
        {icon}
      </div>
    )}
    <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h3>
    <p style={{ margin: '0.35rem auto 0', maxWidth: '400px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
      {description}
    </p>
    {action && <div style={{ marginTop: '0.85rem' }}>{action}</div>}
  </div>
);

export const ErrorState: React.FC<{
  message: string;
  onRetry?: () => void;
}> = ({ message, onRetry }) => (
  <div
    className="fleet-card-tight"
    style={{
      borderColor: 'rgba(185, 28, 28, 0.35)',
      background: 'var(--color-danger-bg)',
      color: 'var(--color-danger)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '0.85rem',
      flexWrap: 'wrap',
    }}
  >
    <span style={{ fontSize: '0.825rem', fontWeight: 600 }}>{message}</span>
    {onRetry && (
      <button type="button" onClick={onRetry} className="fleet-btn fleet-btn-sm fleet-btn-secondary">
        Retry
      </button>
    )}
  </div>
);

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const normalized = (status || '').toUpperCase();
  const isSuccess = [
    'ACTIVE',
    'AVAILABLE',
    'VERIFIED',
    'ONBOARDED',
    'COMPLETED',
    'SETTLED',
    'APPROVED',
    'RESOLVED',
    'QUALIFIED',
  ].includes(normalized);
  const isWarn = [
    'PENDING',
    'PENDING_VERIFICATION',
    'UNDER_REVIEW',
    'REQUESTED',
    'PAUSED',
    'IN_PROGRESS',
    'ON_TRIP',
    'BUSY',
    'ARRIVED',
    'ASSIGNED',
    'OPEN',
  ].includes(normalized);
  const isDanger = ['REJECTED', 'FAILED', 'CANCELLED', 'DISABLED', 'SUSPENDED', 'HIGH'].includes(normalized);

  const bg = isSuccess
    ? 'var(--color-success-bg)'
    : isWarn
      ? 'var(--color-warning-bg)'
      : isDanger
        ? 'var(--color-danger-bg)'
        : 'var(--bg-surface-muted)';
  const fg = isSuccess
    ? 'var(--color-success)'
    : isWarn
      ? 'var(--color-warning)'
      : isDanger
        ? 'var(--color-danger)'
        : 'var(--text-secondary)';

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '0.16rem 0.5rem',
        borderRadius: '9999px',
        fontSize: '0.72rem',
        fontWeight: 600,
        letterSpacing: '0.01em',
        background: bg,
        color: fg,
        whiteSpace: 'nowrap',
      }}
    >
      {normalized.replace(/_/g, ' ')}
    </span>
  );
};

export const ConfirmDialog: React.FC<{
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  isLoading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}> = ({ isOpen, title, description, confirmLabel = 'Confirm', danger = false, isLoading, onConfirm, onClose }) => {
  if (!isOpen) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        zIndex: 100,
      }}
    >
      <div className="fleet-card" style={{ maxWidth: '400px', width: '100%', boxShadow: 'var(--shadow-md)' }}>
        <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>{title}</h3>
        <p style={{ margin: '0.5rem 0 1rem', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {description}
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="fleet-btn fleet-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className={`fleet-btn ${danger ? 'fleet-btn-danger' : 'fleet-btn-primary'}`}
          >
            {isLoading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const SideDrawer: React.FC<{
  isOpen: boolean;
  title: string;
  subtitle?: string;
  width?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ isOpen, title, subtitle, width = '500px', onClose, children }) => {
  const [rendered, setRendered] = useState(isOpen);
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => setActive(true));
      });
      return () => cancelAnimationFrame(raf);
    }
    setActive(false);
    const timer = setTimeout(() => setRendered(false), 240);
    return () => clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!rendered) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: active ? 'rgba(15, 23, 42, 0.44)' : 'rgba(15, 23, 42, 0)',
        backdropFilter: active ? 'blur(2px)' : 'blur(0px)',
        transition: 'background 0.24s ease, backdrop-filter 0.24s ease',
        display: 'flex',
        justifyContent: 'flex-end',
        zIndex: 90,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: `min(${width}, 100vw)`,
          height: '100%',
          background: 'var(--bg-surface)',
          borderLeft: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          transform: active ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <div
          style={{
            padding: '0.9rem 1.1rem',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexShrink: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h3>
            {subtitle && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>{subtitle}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="fleet-btn fleet-btn-sm fleet-btn-ghost"
            style={{ padding: '0 0.4rem' }}
          >
            <X size={16} />
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.1rem' }}>{children}</div>
      </div>
    </div>
  );
};

export interface ActionMenuItem {
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

export const ActionMenu: React.FC<{
  items: ActionMenuItem[];
  label?: string;
}> = ({ items, label = 'Row actions' }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onScrollOrResize = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  if (items.length === 0) return null;

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuWidth = 176;
      const estimatedHeight = items.length * 36 + 12;
      const openUp = rect.bottom + estimatedHeight > window.innerHeight - 12;
      setCoords({
        top: openUp ? Math.max(8, rect.top - estimatedHeight - 4) : rect.bottom + 4,
        left: Math.min(window.innerWidth - menuWidth - 8, Math.max(8, rect.right - menuWidth)),
      });
    }
    setOpen((v) => !v);
  };

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={handleToggle}
        className="fleet-btn fleet-btn-sm fleet-btn-secondary"
        style={{ padding: '0 0.45rem' }}
      >
        <MoreVertical size={14} />
      </button>
      {open && coords && (
        <div
          role="menu"
          className="fleet-menu-pop"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            width: '176px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '9px',
            boxShadow: 'var(--shadow-md)',
            padding: '0.3rem',
            zIndex: 110,
          }}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className="fleet-menu-item"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              style={{
                color: item.danger ? 'var(--color-danger)' : 'var(--text-primary)',
                cursor: item.disabled ? 'not-allowed' : 'pointer',
                opacity: item.disabled ? 0.5 : 1,
              }}
            >
              {item.icon && <span style={{ display: 'inline-flex', flexShrink: 0 }}>{item.icon}</span>}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
