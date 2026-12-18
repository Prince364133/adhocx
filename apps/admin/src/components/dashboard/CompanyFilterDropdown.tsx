"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Check, ChevronDown, Search, X } from "lucide-react";
import { FinancialCompanyOption } from "../../lib/api/types";

interface CompanyFilterDropdownProps {
  companies: FinancialCompanyOption[];
  selectedCompanyId: string | null;
  onChange: (company: FinancialCompanyOption | null) => void;
  loading?: boolean;
}

export const CompanyFilterDropdown: React.FC<CompanyFilterDropdownProps> = ({
  companies,
  selectedCompanyId,
  onChange,
  loading = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const sortedCompanies = useMemo(() => {
    return [...companies].sort((a, b) =>
      a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
    );
  }, [companies]);

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const company of sortedCompanies) {
      const key = company.name.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const duplicates = new Set<string>();
    for (const [key, count] of counts.entries()) {
      if (count > 1) duplicates.add(key);
    }
    return duplicates;
  }, [sortedCompanies]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredCompanies = useMemo(() => {
    if (!normalizedQuery) return sortedCompanies;
    return sortedCompanies.filter((company) =>
      company.name.toLowerCase().includes(normalizedQuery),
    );
  }, [sortedCompanies, normalizedQuery]);

  const selectedCompany = useMemo(
    () =>
      sortedCompanies.find((company) => company.id === selectedCompanyId) ??
      null,
    [sortedCompanies, selectedCompanyId],
  );

  useEffect(() => {
    if (!isOpen) return;

    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setSearchQuery("");
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        setSearchQuery("");
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const handleSelect = (company: FinancialCompanyOption | null) => {
    onChange(company);
    setIsOpen(false);
    setSearchQuery("");
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Filter financial metrics by company"
        onClick={() => {
          setIsOpen((prev) => {
            const next = !prev;
            if (!next) setSearchQuery("");
            return next;
          });
        }}
        className={"admin-static-92b09d8ed7 form-input inline-flex items-center justify-between gap-snug text-compact font-medium cursor-pointer bg-surface text-primary"}
        style={{borderColor: isOpen ? "var(--border-focus)" : "var(--border)", boxShadow: isOpen ? "0 0 0 3px var(--brand-primary-subtle)" : "none"}}
      >
        <span className="inline-flex items-center gap-compact min-w-0 flex-1">
          <Building2
            size={13}
            color="var(--text-muted)"
            className="admin-static-867764b6d2"
          />
          <span className="overflow-hidden text-ellipsis whitespace-nowrap">
            {selectedCompany ? selectedCompany.name : "All Companies"}
          </span>
        </span>
        <ChevronDown
          size={13}
          color="var(--text-muted)"
          className="admin-static-b992194796" style={{transform: isOpen ? "rotate(180deg)" : "rotate(0deg)"}}
        />
      </button>

      {isOpen && (
        <div
          className={"admin-static-6110e494dd absolute right-0 bg-card border rounded-lg shadow-elevated overflow-hidden"}

        >
          {/* Search box inside dropdown */}
          <div className="p-2 border-b bg-surface">
            <div className="relative flex items-center">
              <Search
                size={13}
                color="var(--text-muted)"
                className="admin-static-4056b82be6"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search companies..."
                aria-label="Search companies"
                className={"admin-static-1e0b7573cd form-input text-control-lg"}

              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear company search"
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef.current?.focus();
                  }}
                  className={"admin-static-9acdda2dc5 absolute inline-flex items-center justify-center rounded-sm border-0 bg-transparent text-muted cursor-pointer"}

                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {/* Options list */}
          <div
            role="listbox"
            aria-label="Companies"
            className={"admin-static-e319e21a4e overflow-y-auto flex flex-col"}

          >
            {!normalizedQuery && (
              <>
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedCompanyId === null}
                  onClick={() => handleSelect(null)}
                  className={"admin-static-d4393207a6 flex items-center justify-between gap-2 w-full text-left rounded-md border-0 text-compact cursor-pointer"}
                  style={{backgroundColor:
                      selectedCompanyId === null
                        ? "var(--brand-primary-subtle)"
                        : "transparent", color:
                      selectedCompanyId === null
                        ? "var(--text-brand)"
                        : "var(--text-primary)", fontWeight: selectedCompanyId === null ? 600 : 500}}
                  onMouseEnter={(e) => {
                    if (selectedCompanyId !== null) {
                      e.currentTarget.style.backgroundColor =
                        "var(--bg-surface-elevated)";
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (selectedCompanyId !== null) {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }
                  }}
                >
                  <span>All Companies</span>
                  {selectedCompanyId === null && (
                    <Check size={13} className="admin-static-867764b6d2" />
                  )}
                </button>
                {sortedCompanies.length > 0 && (
                  <div
                    className="admin-static-1182a1c032"
                  />
                )}
              </>
            )}

            {loading && sortedCompanies.length === 0 ? (
              <div
                className={"admin-static-9995295fea text-center text-sm text-muted"}

              >
                Loading companies...
              </div>
            ) : filteredCompanies.length === 0 ? (
              <div
                className={"admin-static-9995295fea text-center text-sm text-muted"}

              >
                No matching companies
              </div>
            ) : (
              filteredCompanies.map((company) => {
                const isSelected = selectedCompanyId === company.id;
                const isDuplicateName = duplicateNames.has(
                  company.name.trim().toLowerCase(),
                );
                return (
                  <button
                    key={company.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(company)}
                    className={"admin-static-d4393207a6 flex items-center justify-between gap-2 w-full text-left rounded-md border-0 text-compact cursor-pointer"}
                    style={{backgroundColor: isSelected
                        ? "var(--brand-primary-subtle)"
                        : "transparent", color: isSelected
                        ? "var(--text-brand)"
                        : "var(--text-primary)", fontWeight: isSelected ? 600 : 400}}
                    onMouseEnter={(e) => {
                      if (!isSelected) {
                        e.currentTarget.style.backgroundColor =
                          "var(--bg-surface-elevated)";
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) {
                        e.currentTarget.style.backgroundColor = "transparent";
                      }
                    }}
                  >
                    <span className="flex items-center gap-compact min-w-0 flex-1">
                      <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                        {company.name}
                      </span>
                      {isDuplicateName && (
                        <span
                          className={"admin-static-477530c130 text-muted bg-surface-elevated rounded-sm flex-shrink-0"}

                        >
                          {company.companyType === "CORPORATE_TENANT"
                            ? company.code || "Corporate"
                            : "Vendor"}
                        </span>
                      )}
                    </span>
                    {isSelected && (
                      <Check size={13} className="admin-static-867764b6d2" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
