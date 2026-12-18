"use client";

import React from "react";
import { TrendingUp, TrendingDown } from "lucide-react";

export interface MetricCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  trend?: {
    value: number;
    label?: string;
    isPositive?: boolean;
  };
  icon?: React.ReactNode;
  accentColor?: string;
  onClick?: () => void;
  active?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  subtext,
  trend,
  icon,
  accentColor = "var(--text-brand)",
  onClick,
  active = false,
  className = "",
  style = {},
}) => {
  return (
    <div
      className={`stat-card metric-card${onClick ? " stat-card--interactive" : ""}${active ? " is-active" : ""} ${className}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
      style={{
        borderTopColor: accentColor,
        ...style,
      }}
    >
      <div className="metric-card-heading">
        <span className="stat-label text-caption font-semibold text-secondary">
          {label}
        </span>
        {icon && (
          <span className="metric-card-icon rounded-md bg-card-elevated border inline-flex items-center justify-center flex-shrink-0" style={{ color: accentColor }}>
            {icon}
          </span>
        )}
      </div>

      <div className="stat-value font-bold text-primary tabular-nums">
        {value}
      </div>

      {(subtext || trend) && (
        <div className="metric-card-footer">
          {subtext && (
            <span className="text-micro text-muted">
              {subtext}
            </span>
          )}
          {trend && (
            <span className={`metric-card-trend${trend.isPositive !== false ? " is-positive" : " is-negative"}`}>
              {trend.isPositive !== false ? (
                <TrendingUp size={11} />
              ) : (
                <TrendingDown size={11} />
              )}
              <span>
                {trend.value > 0 ? `+${trend.value}%` : `${trend.value}%`}
                {trend.label ? ` ${trend.label}` : ""}
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
