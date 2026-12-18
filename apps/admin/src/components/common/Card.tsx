"use client";

import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "elevated" | "interactive" | "accent";
  padding?: "none" | "sm" | "md" | "lg" | "xl";
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = "default",
  padding = "md",
  title,
  subtitle,
  actions,
  className = "",
  style = {},
  ...props
}) => {
  return (
    <div
      {...props}
      className={`card card--${variant} card--padding-${padding} ${className}`}
      style={style}
    >
      {(title || subtitle || actions) && (
        <div className={`card-component-header${padding === "none" ? " is-flush" : ""}`}>
          <div className="min-w-0">
            {title && (
              <h3 className="card-title m-0 font-bold text-primary">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="card-subtitle text-control-lg text-muted">
                {subtitle}
              </p>
            )}
          </div>
          {actions && <div className="flex-shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
};
