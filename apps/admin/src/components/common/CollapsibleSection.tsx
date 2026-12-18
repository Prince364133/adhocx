"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";

export interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  headerRight?: React.ReactNode;
  defaultOpen?: boolean;
  isOpen?: boolean;
  onToggle?: (open: boolean) => void;
  children: React.ReactNode;
  style?: React.CSSProperties;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  subtitle,
  icon,
  badge,
  headerRight,
  defaultOpen = false,
  isOpen: controlledOpen,
  onToggle,
  children,
  style = {},
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const handleToggle = () => {
    const next = !open;
    if (onToggle) onToggle(next);
    if (controlledOpen === undefined) setInternalOpen(next);
  };

  return (
    <div
      className="card collapsible-section-card"
      style={style}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
          className={"admin-static-7c154d995f collapsible-section-trigger w-full flex items-center justify-between bg-card border-0 cursor-pointer text-left text-primary"}
      >
        <div className="flex items-center gap-medium min-w-0 flex-1">
          {icon && (
            <span className="text-brand inline-flex items-center flex-shrink-0">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={"admin-static-be13156b7a text-title-sm font-bold text-primary"}

              >
                {title}
              </span>
              {badge}
            </div>
            {subtitle && (
              <div
                className={"admin-static-d40438daa3 text-muted"}

              >
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div
          className={"admin-static-9a63ec18c7 flex items-center flex-shrink-0"}

        >
          {headerRight && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center"
            >
              {headerRight}
            </div>
          )}
          <span
            className={"admin-static-ca3dffb149 inline-flex items-center justify-center text-muted"}
            style={{transform: open ? "rotate(180deg)" : "rotate(0deg)"}}
          >
            <ChevronDown size={16} />
          </span>
        </div>
      </button>

      <div className={`collapsible-grid${open ? " is-open" : ""}`}>
        <div className="collapsible-inner">
          <div
            className={"admin-static-1dba7d2423 border-t bg-card"}

          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};
