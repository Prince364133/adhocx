"use client";

import React from "react";
import { Search, X } from "lucide-react";

export interface TabOption {
  id: string;
  label: string;
  count?: number;
}

export interface FilterBarProps {
  search?: string;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  tabs?: TabOption[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  tabVariant?: "pills" | "segments";
  extraFilters?: React.ReactNode;
  rightSlot?: React.ReactNode;
  onReset?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  search,
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Search...",
  tabs,
  activeTab,
  onTabChange,
  tabVariant = "pills",
  extraFilters,
  rightSlot,
  onReset,
  className = "",
  style,
}) => {
  const effectiveSearch = search !== undefined ? search : searchQuery || "";

  return (
    <div
      className={`filter-bar ${className}`}
      style={style}
    >
      <div
        className={"admin-static-9a63ec18c7 flex items-center justify-between flex-wrap"}

      >
        {onSearchChange && (
          <div
            className={"admin-static-2cb5c4fdd8 relative"}

          >
            <Search
              size={13}
              className="admin-static-07d8d69805"
            />
            <input
              type="text"
              value={effectiveSearch}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className={"admin-static-4823ee144c form-input"}
              style={{paddingRight: effectiveSearch ? "1.85rem" : "0.65rem"}}
            />
            {effectiveSearch && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
                className={"admin-static-4b5ee83e40 absolute right-2 top-1/2 center-y bg-transparent border-0 text-muted cursor-pointer inline-flex items-center"}

              >
                <X size={13} />
              </button>
            )}
          </div>
        )}

        <div
          className="flex items-center gap-snug flex-wrap"
          style={{ marginLeft: onSearchChange ? "auto" : 0 }}
        >
          {tabs &&
            tabs.length > 0 &&
            (tabVariant === "segments" ? (
              <div className="tabs flex-wrap">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onTabChange?.(tab.id)}
                      aria-pressed={isActive}
                      className={`tab-item${isActive ? " active" : ""}`}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== undefined && (
                        <span
                          className={"admin-static-40a860a6ee rounded-full text-caption font-bold"}
                          style={{background: isActive
                              ? "var(--brand-primary-subtle)"
                              : "var(--bg-card)", color: isActive
                              ? "var(--text-brand)"
                              : "var(--text-secondary)"}}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-tight flex-wrap">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onTabChange?.(tab.id)}
                      aria-pressed={isActive}
                      className={`filter-pill-chip${isActive ? " active" : ""}`}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== undefined && (
                        <span
                          className={"admin-static-1da2094f82 rounded-full text-micro font-bold"}
                          style={{background: isActive
                              ? "var(--brand-primary)"
                              : "var(--bg-surface-elevated)", color: isActive ? "#ffffff" : "var(--text-muted)"}}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}

          {extraFilters}
          {rightSlot}

          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="filter-pill-chip"
              title="Reset active filters"
            >
              Reset
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
