'use client';

import React from 'react';
import { SkeletonBone } from '@adhocx/ui/page-loading';

export interface MetricCardProps {
  label: string;
  value: string | number;
  loading?: boolean;
  subtext?: string;
  icon?: React.ReactNode;
  trend?: {
    value: string;
    isPositive?: boolean;
    isLive?: boolean;
  };
  highlightColor?: string;
  onClick?: () => void;
  active?: boolean;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  loading = false,
  subtext,
  icon,
  trend,
  highlightColor,
  onClick,
  active = false,
}) => {
  const accentColor = highlightColor || 'var(--brand-primary, #5728B2)';

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-pressed={onClick ? active : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: active ? `1px solid ${accentColor}` : '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-lg, 10px)',
        padding: 'var(--space-4, 16px) var(--space-5, 20px)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        position: 'relative',
        overflow: 'hidden',
        boxShadow: active ? `0 0 0 1px ${accentColor}` : 'var(--shadow-card)',
        cursor: onClick ? 'pointer' : 'default',
        transition: 'background-color 0.2s, border-color 0.2s, box-shadow 0.2s',
      }}
    >
      {highlightColor && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '3px',
            backgroundColor: highlightColor,
          }}
        />
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
        <span
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--text-secondary)',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
          }}
        >
          {label}
        </span>
        {icon && (
          <div
            style={{
              color: highlightColor || 'var(--brand-blue-500, #5728B2)',
              opacity: 0.85,
            }}
          >
            {icon}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
        {loading ? (
          <SkeletonBone style={{ width: '58%', height: 28, marginTop: 2 }} />
        ) : (
          <span
            style={{
              fontSize: '28px',
              fontWeight: 700,
              color: 'var(--text-primary)',
              letterSpacing: '-0.02em',
            }}
          >
            {value}
          </span>
        )}
        {trend && !loading && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: trend.isLive ? '3px 8px' : 0,
              borderRadius: 'var(--radius-pill)',
              fontSize: '11px',
              fontWeight: 700,
              color: trend.isLive
                ? 'var(--color-success, #16A34A)'
                : trend.isPositive
                  ? 'var(--color-success, #16A34A)'
                  : 'var(--color-danger, #DC2626)',
              backgroundColor: trend.isLive ? 'var(--color-success-bg)' : 'transparent',
              border: trend.isLive ? '1px solid var(--color-success-border)' : 'none',
            }}
          >
            {trend.isLive && <span className="pulse-green" />}
            {trend.value}
          </span>
        )}
      </div>

      {loading ? (
        subtext !== undefined && <SkeletonBone style={{ width: '70%', height: 11, marginTop: 6 }} />
      ) : subtext ? (
        <div
          style={{
            fontSize: '12px',
            color: 'var(--text-muted)',
            marginTop: '6px',
          }}
        >
          {subtext}
        </div>
      ) : null}
    </div>
  );
};
