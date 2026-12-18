"use client";

import React from "react";

export interface SegmentedTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number | string;
  icon?: React.ReactNode;
  badge?: string;
}

export interface SegmentedTabsProps<T extends string = string> {
  title?: string;
  subtitle?: string;
  tabs: SegmentedTabItem<T>[];
  activeTab: T;
  onChange: (id: T) => void;
  rightSlot?: React.ReactNode;
  style?: React.CSSProperties;
}

export function SegmentedTabs<T extends string = string>({
  title,
  subtitle,
  tabs,
  activeTab,
  onChange,
  rightSlot,
  style = {},
}: SegmentedTabsProps<T>) {
  return (
    <div className="module-bar" style={style}>
      {(title || subtitle) && (
        <div className="min-w-0">
          {title && <div className="module-bar-title">{title}</div>}
          {subtitle && (
            <div
              className={"admin-static-94e4fbc11b text-control text-muted"}

            >
              {subtitle}
            </div>
          )}
        </div>
      )}

      <div
        className="module-bar-tabs"
        style={{
          marginLeft: !title && !subtitle ? 0 : "auto",
          flex: !title && !subtitle ? 1 : undefined,
        }}
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              aria-pressed={isActive}
              className={`module-tab-btn${isActive ? " active" : ""}`}
            >
              {tab.icon && (
                <span className="inline-flex items-center">{tab.icon}</span>
              )}
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={"admin-static-ad1e0746d3 text-caption font-bold rounded-full"}
                  style={{background: isActive
                      ? "rgba(255, 255, 255, 0.22)"
                      : "var(--bg-surface-elevated)", color: isActive ? "#ffffff" : "var(--text-secondary)"}}
                >
                  {tab.count}
                </span>
              )}
              {tab.badge && (
                <span
                  className={"admin-static-69c5b5c77e font-bold rounded-full"}
                  style={{background: isActive
                      ? "rgba(255, 255, 255, 0.22)"
                      : "var(--brand-primary-subtle)", color: isActive ? "#ffffff" : "var(--text-brand)"}}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
        {rightSlot}
      </div>
    </div>
  );
}
