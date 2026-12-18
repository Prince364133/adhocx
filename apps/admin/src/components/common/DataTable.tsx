"use client";

import React from "react";
import { Inbox, ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { EmptyState } from "../EmptyState";
import { Pagination, type PaginationProps } from "./Pagination";

export type { PaginationProps };

export interface Column<T> {
  key?: string;
  header?: React.ReactNode;
  label?: React.ReactNode;
  title?: string;
  tooltip?: string;
  width?: string;
  align?: "left" | "center" | "right";
  sortable?: boolean;
  sortValue?: (row: T) => string | number | null | undefined;
  render?: (row: T, index: number) => React.ReactNode;
  accessor?: keyof T | ((row: T, index: number) => React.ReactNode);
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  data?: T[];
  keyExtractor?: (row: T, index: number) => string | number;
  loading?: boolean;
  onRowClick?: (row: T) => void;
  emptyIcon?: React.ReactNode;
  emptyTitle?: string;
  emptySubtitle?: string;
  emptyMessage?: string;
  pagination?: PaginationProps;
  title?: string;
  subtitle?: string;
  countLabel?: string;
  toolbar?: React.ReactNode;
  maxHeight?: string;
}

export function DataTable<T extends Record<string, any>>({
  columns,
  data = [],
  keyExtractor,
  loading = false,
  onRowClick,
  emptyIcon,
  emptyTitle = "No matching records",
  emptySubtitle = "Adjust your active filters or search query to inspect entries.",
  emptyMessage,
  pagination,
  title,
  subtitle,
  countLabel,
  toolbar,
  maxHeight,
}: DataTableProps<T>) {
  const safeData = React.useMemo(
    () => (Array.isArray(data) ? data : []),
    [data],
  );
  const effectiveEmptyDesc = emptyMessage || emptySubtitle;

  const [sortKey, setSortKey] = React.useState<string | null>(null);
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");

  const handleSort = (key?: string, sortable?: boolean) => {
    if (!sortable || !key) return;
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const sortedData = React.useMemo(() => {
    if (!sortKey) return safeData;
    const activeCol = columns.find((col, idx) => {
      const colKey =
        col.key ||
        (typeof col.accessor === "string" ? col.accessor : `col-${idx}`);
      return colKey === sortKey;
    });
    return [...safeData].sort((a, b) => {
      const aVal = activeCol?.sortValue ? activeCol.sortValue(a) : a[sortKey];
      const bVal = activeCol?.sortValue ? activeCol.sortValue(b) : b[sortKey];
      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;
      if (typeof aVal === "number" && typeof bVal === "number") {
        return sortDir === "asc" ? aVal - bVal : bVal - aVal;
      }
      return sortDir === "asc"
        ? String(aVal).localeCompare(String(bVal), undefined, { numeric: true })
        : String(bVal).localeCompare(String(aVal), undefined, { numeric: true });
    });
  }, [safeData, columns, sortKey, sortDir]);

  const hasTopBar = Boolean(title || subtitle || countLabel || toolbar);

  return (
    <div className="table-container bg-card border rounded-xl overflow-hidden shadow-card">
      {hasTopBar && (
        <div
          className={"admin-static-5f3565fd77 flex flex-col gap-3"}
          style={{borderBottom: toolbar ? "none" : "1px solid var(--border)"}}
        >
          {(title || subtitle || countLabel) && (
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                {title && (
                  <h3
                    className={"admin-static-7b975e3e28 m-0 font-bold text-primary"}

                  >
                    {title}
                  </h3>
                )}
                {subtitle && (
                  <p
                    className={"admin-static-e2681a1013 text-control-lg text-muted"}

                  >
                    {subtitle}
                  </p>
                )}
              </div>
              {countLabel && (
                <span
                  className={"admin-static-941d87ddda font-medium text-muted whitespace-nowrap"}

                >
                  {countLabel}
                </span>
              )}
            </div>
          )}
          {toolbar}
        </div>
      )}

      {loading ? (
        <div className="overflow-x-auto">
          <table
            className={"admin-static-97a92178cd data-table w-full text-left"}

          >
            <thead>
              <tr className="border-b bg-card">
                {columns.map((col, idx) => (
                  <th
                    key={col.key || `col-${idx}`}
                    className={"admin-static-98270c6a1f text-caption font-semibold text-secondary whitespace-nowrap"}
                    style={{textAlign: col.align || "left", width: col.width}}
                  >
                    {col.header || col.label || col.title || ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...Array(5)].map((_, rIdx) => (
                <tr key={rIdx} className="border-b border-subtle">
                  {columns.map((_, cIdx) => (
                    <td key={cIdx} className="admin-static-6def5fc379">
                      <div
                        className={"admin-static-7ec4898503 animate-shimmer rounded-xs"}
                        style={{width:
                            cIdx === 0
                              ? "70%"
                              : cIdx === columns.length - 1
                                ? "45%"
                                : "58%"}}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : sortedData.length === 0 ? (
        <EmptyState
          icon={emptyIcon || <Inbox size={26} color="var(--text-muted)" />}
          title={emptyTitle}
          description={effectiveEmptyDesc}
        />
      ) : (
        <div
          className="overflow-x-auto"
          style={{ maxHeight: maxHeight || undefined }}
        >
          <table
            className={"admin-static-97a92178cd data-table w-full text-left"}

          >
            <thead>
              <tr className="border-b bg-card">
                {columns.map((col, idx) => {
                  const colKey =
                    col.key ||
                    (typeof col.accessor === "string"
                      ? col.accessor
                      : `col-${idx}`);
                  const isActiveSort = Boolean(col.sortable && sortKey === colKey);
                  return (
                    <th
                      key={colKey}
                      onClick={() => handleSort(colKey, col.sortable)}
                      aria-sort={
                        col.sortable
                          ? isActiveSort
                            ? sortDir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                          : undefined
                      }
                      title={
                        col.tooltip ||
                        (col.sortable ? "Click header to sort column" : undefined)
                      }
                      className={"admin-static-23e574bc68 text-caption font-semibold text-secondary whitespace-nowrap"}
                      style={{textAlign: col.align || "left", width: col.width, cursor: col.sortable ? "pointer" : "default"}}
                    >
                      <span
                        className={"admin-static-48b783bb7b inline-flex items-center"}

                      >
                        {col.header || col.label || col.title || ""}
                        {col.sortable && (
                          <span
                            className={isActiveSort ? "text-brand inline-flex items-center" : "text-muted inline-flex items-center"}
                            aria-hidden="true"
                          >
                            {!isActiveSort ? (
                              <ArrowUpDown size={12} />
                            ) : sortDir === "asc" ? (
                              <ArrowUp size={12} />
                            ) : (
                              <ArrowDown size={12} />
                            )}
                          </span>
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {sortedData.map((row, idx) => {
                const key = keyExtractor
                  ? keyExtractor(row, idx)
                  : (row.id ?? idx);
                return (
                  <tr
                    key={key}
                    onClick={() => onRowClick?.(row)}
                    className="admin-static-11098d64ca" style={{borderBottom:
                        idx === sortedData.length - 1
                          ? "none"
                          : "1px solid var(--border-subtle)", cursor: onRowClick ? "pointer" : "default"}}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor =
                        "var(--bg-card-elevated)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                  >
                    {columns.map((col, cIdx) => {
                      const colKey =
                        col.key ||
                        (typeof col.accessor === "string"
                          ? col.accessor
                          : `col-${cIdx}`);
                      let cellContent: React.ReactNode = null;
                      if (col.render) {
                        cellContent = col.render(row, idx);
                      } else if (col.accessor) {
                        cellContent =
                          typeof col.accessor === "function"
                            ? col.accessor(row, idx)
                            : row[col.accessor as keyof T];
                      } else if (col.key) {
                        cellContent = row[col.key as keyof T];
                      }

                      return (
                        <td
                          key={colKey}
                          className={"admin-static-6f9164ec79 text-primary"}
                          style={{textAlign: col.align || "left"}}
                        >
                          {cellContent}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination && (
        <Pagination
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          pageSize={pagination.pageSize}
          onPageChange={pagination.onPageChange}
        />
      )}
    </div>
  );
}
