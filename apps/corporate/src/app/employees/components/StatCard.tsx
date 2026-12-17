'use client';

import React from 'react';
import { SkeletonBone } from '@adhocx/ui/page-loading';

export type StatCardTone = 'purple' | 'green' | 'neutral' | 'danger' | 'warning';

export interface StatCardConfig {
  id: string;
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ReactNode;
  tone?: StatCardTone;
  badgeText?: string;
  genderBreakdown?: { male: number; female: number };
  active?: boolean;
  onClick?: () => void;
}

export function StatCard({
  config,
  loading = false,
}: {
  config: StatCardConfig;
  loading?: boolean;
}) {
  const Tag = config.onClick ? 'button' : 'div';

  return (
    <Tag
      type={config.onClick ? 'button' : undefined}
      onClick={config.onClick}
      aria-pressed={config.onClick ? Boolean(config.active) : undefined}
      className={`cu-summary-card${config.onClick ? ' cu-summary-card--interactive' : ''}${config.active ? ' cu-summary-card--active' : ''}`}
    >
      <div className="cu-summary-card__header">
        <div className="cu-summary-card__title">
          <span className="cu-summary-card__icon" aria-hidden="true">
            {config.icon}
          </span>
          <span className="cu-summary-card__label">{config.label}</span>
        </div>

        {config.badgeText && !loading && (
          <span className="cu-summary-card__badge">{config.badgeText}</span>
        )}
      </div>

      <div>
        {loading ? (
          <SkeletonBone style={{ width: '48%', height: 30 }} />
        ) : (
          <div className="cu-summary-card__value">
            {typeof config.value === 'number' ? config.value.toLocaleString() : config.value}
          </div>
        )}

        {config.subtext && !loading && <div className="cu-summary-card__subtext">{config.subtext}</div>}

        {config.genderBreakdown && (
          <div className="cu-summary-card__gender-row">
            {loading ? (
              <SkeletonBone style={{ width: '100%', height: 14 }} />
            ) : (
              <>
                <span className="cu-summary-card__gender-item">
                  <span className="cu-summary-card__gender-dot cu-summary-card__gender-dot--brand" />
                  <span>Male</span>
                  <strong>{config.genderBreakdown.male.toLocaleString()}</strong>
                </span>
                <span className="cu-summary-card__gender-item">
                  <span className="cu-summary-card__gender-dot cu-summary-card__gender-dot--muted" />
                  <span>Female</span>
                  <strong>{config.genderBreakdown.female.toLocaleString()}</strong>
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </Tag>
  );
}
