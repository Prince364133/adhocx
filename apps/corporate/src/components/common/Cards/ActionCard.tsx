'use client';

import React from 'react';
import { ChevronRight } from 'lucide-react';

export interface ActionCardProps {
  title: string;
  description?: string;
  icon: React.ReactNode;
  tag?: 'current' | 'live' | 'new' | 'alert' | null;
  value?: string | number;
  loading?: boolean;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
}

export const ActionCard: React.FC<ActionCardProps> = ({
  title,
  description,
  icon,
  tag,
  value,
  loading = false,
  onClick,
  href,
  disabled = false,
}) => {
  const isClickable = !disabled && (onClick || href);
  const Wrapper = href ? 'a' : 'div';

  const content = (
    <Wrapper
      href={href}
      onClick={onClick}
      className={`cu-summary-card${isClickable ? ' cu-summary-card--interactive' : ''}${disabled ? ' cu-summary-card--disabled' : ''}`}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
    >
      <div className="cu-summary-card__header">
        <div className="cu-summary-card__title">
          <span className="cu-summary-card__icon" aria-hidden="true">{icon}</span>
          <span className="cu-summary-card__label">{title}</span>
          {tag && (
            <span className={`cu-summary-card__badge cu-summary-card__badge--${tag}`}>
              {tag === 'live' && <span className="cu-live-dot" />}
              {tag === 'current' ? 'Current' : tag === 'live' ? 'Live' : tag === 'new' ? 'New' : tag === 'alert' ? 'Alert' : ''}
            </span>
          )}
        </div>
        {isClickable && <ChevronRight size={16} className="cu-summary-card__arrow" />}
      </div>

      <div className="cu-summary-card__body">
        {loading ? (
          <div className="cu-summary-card__skeleton" />
        ) : value !== undefined ? (
          <span className="cu-summary-card__value">{value}</span>
        ) : description ? (
          <span className="cu-summary-card__description">{description}</span>
        ) : (
          <div className="cu-summary-card__placeholder" />
        )}
      </div>
    </Wrapper>
  );

  return content;
};

export default ActionCard;
