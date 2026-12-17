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
    category === 'primary' ? 'var(--brand-primary)' :
    category === 'success' ? 'var(--color-success)' :
    category === 'warning' ? 'var(--color-warning)' :
    category === 'danger' ? 'var(--color-danger)' :
    category === 'info' ? 'var(--color-info)' : highlightColor;

  const accentColor = categoryColor || highlightColor || 'var(--brand-primary)';
  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={onClick ? active : undefined}
      style={{ '--summary-accent': accentColor } as React.CSSProperties}
      className={`cu-summary-card${onClick ? ' cu-summary-card--interactive' : ''}${active ? ' cu-summary-card--active' : ''}`}
    >
      <div className="cu-summary-card__header">
        <div className="cu-summary-card__title">
          {icon && (
            <span className="cu-summary-card__icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="cu-summary-card__label">{label}</span>
        </div>

        {effectiveTrend && (
          <span
            className={`cu-summary-card__trend${effectiveTrend.isPositive ? ' cu-summary-card__trend--positive' : effectiveTrend.isAlert || effectiveTrend.isPositive === false ? ' cu-summary-card__trend--negative' : ''}`}
          >
            {effectiveTrend.isLive ? (
              <>
                <span className="pulse-green" aria-hidden="true" />
                Live
              </>
            ) : (
              effectiveTrend.value
            )}
          </span>
        )}
      </div>

      <div>
        {loading ? (
          <SkeletonBone style={{ width: '48%', height: 30 }} />
        ) : (
          <span className="cu-summary-card__value">
            {value}
          </span>
        )}

        {loading
          ? subtext !== undefined && <SkeletonBone style={{ width: '70%', height: 11, marginTop: 6 }} />
          : subtext && <div className="cu-summary-card__subtext">{subtext}</div>}
      </div>
    </Tag>
  );
};

export default MetricCard;
