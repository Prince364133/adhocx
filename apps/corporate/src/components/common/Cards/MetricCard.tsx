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
    isAlert?: boolean;
  };
  highlightColor?: string;
  onClick?: () => void;
  /** Visual "selected/filter active" state, typically paired with onClick. */
  active?: boolean;
  delta?: string;
  deltaType?: 'positive' | 'negative' | 'neutral' | 'warning';
  category?: 'primary' | 'success' | 'warning' | 'danger' | 'info';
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
  delta,
  deltaType,
  category,
}) => {
  const effectiveTrend = trend || (delta ? {
    value: delta,
    isPositive: deltaType === 'positive',
    isAlert: deltaType === 'negative',
  } : undefined);

  const categoryColor =
    category === 'primary' ? 'var(--corporate-blue)' :
    category === 'success' ? 'var(--color-success)' :
    category === 'warning' ? '#F59E0B' :
    category === 'danger' ? '#DC2626' :
    category === 'info' ? '#0284C7' : highlightColor;

  const accentColor = categoryColor || highlightColor || 'var(--brand-primary)';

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
        backgroundColor: 'var(--bg-surface, #FFFFFF)',
        border: active ? `1px solid ${accentColor}` : '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-xl)',
        padding: '12px 16px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        position: 'relative',
        overflow: 'hidden',
        boxShadow: active ? `0 0 0 1px ${accentColor}` : 'var(--shadow-card)',
        cursor: onClick ? 'pointer' : 'default',
        transition: 'transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease',
      }}
      className={onClick ? 'hover:shadow-md' : ''}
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

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {icon && (
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 'var(--radius-md)',
                backgroundColor: highlightColor ? `color-mix(in srgb, ${highlightColor} 9%, transparent)` : 'var(--brand-blue-50)',
                color: highlightColor || 'var(--brand-blue-500)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {icon}
            </div>
          )}
          <span
            style={{
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              letterSpacing: '0.02em',
            }}
          >
            {label}
          </span>
        </div>

        {effectiveTrend && (
          <div>
            {effectiveTrend.isLive ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '2px 7px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '10px',
                  fontWeight: 700,
                  backgroundColor: 'var(--color-success-bg)',
                  color: 'var(--color-success)',
                  border: '1px solid var(--color-success-border)',
                }}
              >
                <span className="pulse-green" />
                Live
              </span>
            ) : effectiveTrend.isAlert ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '2px 7px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '10px',
                  fontWeight: 700,
                  backgroundColor: 'var(--color-danger-bg)',
                  color: 'var(--color-danger)',
                  border: '1px solid var(--color-danger-border)',
                }}
              >
                {effectiveTrend.value}
              </span>
            ) : (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '2px 7px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '10px',
                  fontWeight: 700,
                  backgroundColor: effectiveTrend.isPositive ? 'var(--color-success-bg)' : 'var(--color-danger-bg)',
                  color: effectiveTrend.isPositive ? 'var(--color-success)' : 'var(--color-danger)',
                  border: `1px solid ${effectiveTrend.isPositive ? 'var(--color-success-border)' : 'var(--color-danger-border)'}`,
                }}
              >
                {effectiveTrend.value}
              </span>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
        {loading ? (
          <SkeletonBone style={{ width: '58%', height: 24, marginTop: 2 }} />
        ) : (
          <span
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--text-primary)',
              letterSpacing: '-0.02em',
              lineHeight: 1.15,
            }}
          >
            {value}
          </span>
        )}
      </div>

      {loading ? (
        subtext !== undefined && <SkeletonBone style={{ width: '70%', height: 11, marginTop: 6 }} />
      ) : subtext ? (
        <div
          style={{
            fontSize: '11px',
            color: 'var(--text-muted)',
            marginTop: '4px',
            fontWeight: 500,
          }}
        >
          {subtext}
        </div>
      ) : null}
    </div>
  );
};

export default MetricCard;
