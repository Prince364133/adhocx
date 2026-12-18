"use client";

import React from "react";
import { Search, RotateCw, X } from "lucide-react";
import {
  BankOwnerFilter,
  EntityFilter,
  StatusFilter,
} from "../../hooks/useVerificationCenter";

interface FilterBarProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  entityFilter: EntityFilter;
  onEntityFilterChange: (filter: EntityFilter) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (status: StatusFilter) => void;
  bankOwnerFilter?: BankOwnerFilter;
  onBankOwnerFilterChange?: (owner: BankOwnerFilter) => void;
  onRefresh: () => void;
  isLoading: boolean;
  totalCount: number;
  bankPendingCount?: number;
  scopedContext?: string | null;
}

export const VerificationFilterBar: React.FC<FilterBarProps> = ({
  searchQuery,
  onSearchChange,
  entityFilter,
  onEntityFilterChange,
  statusFilter,
  onStatusFilterChange,
  bankOwnerFilter = "ALL",
  onBankOwnerFilterChange,
  onRefresh,
  isLoading,
  totalCount,
  bankPendingCount = 0,
  scopedContext,
}) => {
  const ctx = (scopedContext || "").toLowerCase();
  const placeholder =
    ctx === "vehicle"
      ? "Search by Registration Plate, Model, Fleet Name, or Submitter..."
      : ctx === "bank"
        ? "Search by Account Holder, Driver/Fleet Name, Phone, Account No, IFSC, or Bank..."
        : "Search by Driver Name, Mobile, License, Plate, PAN, or Bank IFSC...";

  const statusPills: ReadonlyArray<{ id: StatusFilter; label: string }> =
    ctx === "bank"
      ? [
          { id: "ALL", label: "All" },
          { id: "UNDER_REVIEW", label: "Pending Review" },
          { id: "VERIFIED", label: "Verified" },
          { id: "REJECTED", label: "Declined" },
        ]
      : [
          { id: "ALL", label: "All" },
          { id: "VERIFIED", label: "Approved" },
          { id: "UNDER_REVIEW", label: "Under Review" },
          ...(entityFilter === "ALL" || entityFilter === "DRIVER"
            ? [
                {
                  id: "BANK_PENDING" as const,
                  label:
                    bankPendingCount > 0
                      ? `Bank Review (${bankPendingCount})`
                      : "Bank Review",
                },
              ]
            : []),
          { id: "PENDING", label: "Incomplete" },
          { id: "REJECTED", label: "Declined" },
        ];

  return (
    <div
      className="card mb-4 flex flex-col gap-3"
      style={{ padding: "0.9rem 1.05rem" }}
    >
      {/* Top row: Search input & Refresh */}
      <div className="flex items-center flex-wrap" style={{ gap: "0.65rem" }}>
        <div className="relative" style={{ flex: "1 1 280px" }}>
          <Search
            size={14}
            style={{
              position: "absolute",
              left: "0.78rem",
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
              pointerEvents: "none",
            }}
          />
          <input
            type="text"
            placeholder={placeholder}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="form-input pl-8"
            style={{
              paddingRight: searchQuery ? "1.85rem" : "0.68rem",
              height: "32px",
              fontSize: "0.775rem",
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear verification search"
              className="absolute top-1/2 center-y bg-transparent border-0 text-muted cursor-pointer inline-flex"
              style={{ right: "0.55rem", padding: "0.15rem" }}
            >
              <X size={13} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="btn btn-secondary btn-sm"
          style={{ height: "32px" }}
        >
          <RotateCw size={13} className={isLoading ? "animate-spin" : ""} />
          <span>{isLoading ? "Syncing..." : "Refresh Queue"}</span>
        </button>
      </div>

      {/* Bottom row: Context Tabs & Status Pills */}
      <div className="flex justify-between items-center flex-wrap gap-3 border-t border-subtle pt-3">
        {ctx === "bank" ? (
          <div className="tabs">
            {(
              [
                { id: "ALL", label: "All Bank Submissions" },
                { id: "DRIVER", label: "Drivers" },
                { id: "FLEET", label: "Fleets" },
              ] as const
            ).map((tab) => {
              const isSelected = bankOwnerFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onBankOwnerFilterChange?.(tab.id)}
                  className={`tab-item${isSelected ? " active" : ""}`}
                  style={{
                    background: isSelected
                      ? "var(--brand-primary)"
                      : "transparent",
                    color: isSelected ? "#ffffff" : "var(--text-secondary)",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : !scopedContext ? (
          <div className="tabs">
            {(
              [
                { id: "ALL", label: "All Applicants" },
                { id: "DRIVER", label: "Drivers (KYC)" },
                { id: "VEHICLE", label: "Vehicle Verification" },
                { id: "BANK", label: "Bank Verification" },
                { id: "FLEET", label: "Fleets" },
                { id: "VENDOR", label: "Vendors (Enterprise)" },
                { id: "CORPORATE", label: "Corporate" },
              ] as const
            ).map((tab) => {
              const isSelected = entityFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onEntityFilterChange(tab.id)}
                  className={`tab-item${isSelected ? " active" : ""}`}
                  style={{
                    background: isSelected
                      ? "var(--brand-primary)"
                      : "transparent",
                    color: isSelected ? "#ffffff" : "var(--text-secondary)",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-body-sm font-semibold text-brand">
            {ctx === "vehicle"
              ? "Fleet Panel Vehicle Review Queue"
              : "Driver KYC Verification Queue"}
          </div>
        )}

        <div className="flex gap-compact items-center flex-wrap">
          <span className="text-label text-muted font-semibold">Status:</span>
          {statusPills.map((pill) => {
            const isSelected = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => onStatusFilterChange(pill.id)}
                className={`filter-pill-chip${isSelected ? " active" : ""}`}
              >
                {pill.label}
              </button>
            );
          })}
          <span className="ml-tight text-control-lg text-muted">
            <strong className="text-primary">{totalCount}</strong> results
          </span>
        </div>
      </div>
    </div>
  );
};
