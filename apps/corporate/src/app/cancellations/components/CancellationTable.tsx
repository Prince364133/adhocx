"use client";

import { SkeletonBone } from "@adhocx/ui/page-loading";
import { XCircle } from "lucide-react";
import { LazyScrollSentinel } from "../../../components/common/Loading/LazyScrollSentinel";
import { EmptyState } from "../../../components/common/Status/StateViews";
import { useLazySlice } from "../../../lib/hooks/useInfiniteScroll";
import type {
  BookingRequestItem,
  RouteListItem,
  RouteStop,
} from "../../../lib/api/types";

export type CancellationTableEntry =
  | { kind: "cancelled"; record: BookingRequestItem }
  | { kind: "noShow"; route: RouteListItem; stop: RouteStop };

export function getEntryLocations(
  entry: CancellationTableEntry,
): [string, string] {
  const isCancellation = entry.kind === "cancelled";
  const office = isCancellation
    ? entry.record.roster?.office?.name ?? "Office"
    : entry.route.office?.name ?? "Office";
  const direction = isCancellation
    ? entry.record.direction
    : entry.route.direction;

  return direction === "LOGIN"
    ? ["Employee pickup", office]
    : [office, "Employee drop-off"];
}

interface CancellationTableProps {
  records: CancellationTableEntry[];
  loading: boolean;
  emptyMessage: string;
}

const columns = [
  "Employee ID",
  "Employee Name",
  "Booking ID",
  "Route",
  "Office",
  "Travel Date",
  "Shift Time",
  "Direction",
  "Last Updated",
  "Trip Outcome",
];

const columnWidths = [
  100,
  150,
  110,
  210,
  140,
  120,
  110,
  100,
  150,
  175,
];

function formatIndiaDate(date: string): string {
  const value = date.includes("T")
    ? new Date(date)
    : new Date(`${date.slice(0, 10)}T00:00:00+05:30`);
  if (Number.isNaN(value.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(value);
}

function formatIndiaTime(date: string): string {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(value);
}

function SkeletonRows() {
  return (
    <div aria-label="Loading cancellation records" role="status">
      {Array.from({ length: 5 }, (_, row) => (
        <div
          key={row}
          style={{
            minWidth: 1300,
            height: 58,
            display: "grid",
            gridTemplateColumns: columnWidths.map((width) => `${width}px`).join(" "),
            alignItems: "center",
            gap: 12,
            padding: "0 14px",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          {columns.map((column, index) => (
            <SkeletonBone
              key={`${column}-${index}`}
              style={{
                width: index === 1 ? "82%" : "62%",
                height: 12,
                borderRadius: 6,
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CancellationTable({
  records,
  loading,
  emptyMessage,
}: CancellationTableProps) {
  const firstEntry = records[0];
  const firstEntryId = firstEntry
    ? firstEntry.kind === "cancelled"
      ? firstEntry.record.id
      : `${firstEntry.route.id}-${firstEntry.stop.id}`
    : "";
  const { visibleItems: visibleRecords, hasMore, sentinelRef } = useLazySlice(
    records,
    `${records.length}:${firstEntryId}`,
    20,
  );

  return (
    <section
      className="surface-card"
      id="cancellation-records"
      aria-label="Cancellation and absence records"
      style={{ overflow: "hidden" }}
    >
      <div
        style={{
          padding: "18px 20px",
          borderBottom: "1px solid var(--border-subtle)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h2
            style={{
              fontSize: 15,
              fontWeight: 700,
              color: "var(--text-primary)",
            }}
          >
            Employee trip history
          </h2>
          <p style={{ marginTop: 3, fontSize: 12, color: "var(--text-muted)" }}>
            Employees who cancelled trips and employees recorded as no-show
          </p>
        </div>
        <span
          aria-live="polite"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "5px 10px",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-pill)",
            backgroundColor: "var(--bg-surface-muted)",
            color: "var(--text-secondary)",
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          {loading ? (
            <SkeletonBone style={{ width: 68, height: 12, borderRadius: 6 }} />
          ) : (
            `${records.length} ${records.length === 1 ? "record" : "records"}`
          )}
        </span>
      </div>

      {loading ? (
        <div style={{ overflowX: "auto" }}>
          <SkeletonRows />
        </div>
      ) : records.length === 0 ? (
        <div style={{ padding: 20 }}>
          <EmptyState
            title="No matching employee trips found"
            message={emptyMessage}
          />
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              minWidth: 1300,
              borderCollapse: "collapse",
              tableLayout: "fixed",
              textAlign: "center",
              fontSize: 12,
            }}
          >
            <colgroup>
              {columnWidths.map((width, index) => (
                <col key={columns[index]} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr
                style={{
                  backgroundColor: "var(--bg-surface-muted)",
                  borderBottom: "1px solid var(--border-subtle)",
                }}
              >
                {columns.map((column) => (
                  <th
                    key={column}
                    scope="col"
                    style={{
                      padding: "12px 14px",
                      color: "var(--text-secondary)",
                      fontSize: 11,
                      fontWeight: 700,
                      textTransform: "uppercase",
                      letterSpacing: "0.035em",
                      whiteSpace: "nowrap",
                      textAlign: "center",
                      verticalAlign: "middle",
                      overflow: "hidden",
                    }}
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRecords.map((entry) => {
                const isCancellation = entry.kind === "cancelled";
                const employeeId = isCancellation
                  ? entry.record.employee?.employeeCode ?? "—"
                  : entry.stop.employee?.employeeCode ?? "—";
                const employeeName = isCancellation
                  ? entry.record.employee?.fullName ?? "—"
                  : entry.stop.employeeName ??
                    entry.stop.employee?.fullName ??
                    "—";
                const bookingId = isCancellation
                  ? entry.record.id
                  : entry.stop.transportRequest?.id ?? "—";
                const [pickupLocation, dropLocation] = getEntryLocations(entry);
                const officeName = isCancellation
                  ? entry.record.roster?.office?.name ?? "—"
                  : entry.route.office?.name ?? "—";
                const travelDate = isCancellation
                  ? entry.record.scheduledDate
                  : entry.route.shiftDate;
                const pickupTime = isCancellation
                  ? entry.record.shiftTime
                  : formatIndiaTime(
                      entry.stop.plannedEta ??
                        entry.stop.plannedTime ??
                        entry.route.targetPickup1Time,
                    );
                const lastUpdated = isCancellation
                  ? entry.record.updatedAt
                  : entry.stop.updatedAt ??
                    entry.stop.actualDepartureTime ??
                    entry.stop.actualArrivalTime ??
                    entry.stop.plannedEta ??
                    null;
                const isAutoLoginNoShow =
                  isCancellation &&
                  (entry.record.status === "AUTO_CANCELLED_LOGIN_NO_SHOW" ||
                    entry.record.modificationReason === "AUTO_CANCELLED_LOGIN_NO_SHOW" ||
                    entry.record.cancellationReason === "AUTO_CANCELLED_LOGIN_NO_SHOW");
                const outcomeLabel = isCancellation
                  ? isAutoLoginNoShow
                    ? "Auto-Cancelled (Login No-Show)"
                    : "Cancelled"
                  : "No-show";
                const reasonText = isCancellation
                  ? entry.record.cancellationReason ||
                    entry.record.modificationReason ||
                    entry.record.notes ||
                    null
                  : entry.stop.noShowReason || entry.stop.reason || null;
                const direction = isCancellation
                  ? entry.record.direction
                  : entry.route.direction;

                return (
                  <tr
                    key={
                      entry.kind === "cancelled"
                        ? `cancelled-${entry.record.id}`
                        : `no-show-${entry.route.id}-${entry.stop.id}`
                    }
                    style={{
                      borderBottom: "1px solid var(--border-subtle)",
                      backgroundColor: "var(--bg-surface)",
                    }}
                  >
                    <td
                      style={{
                        padding: "13px 14px",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflow: "hidden",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <span className="code-tag" style={{ maxWidth: "100%", overflowWrap: "anywhere" }}>
                        {employeeId}
                      </span>
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-primary)",
                        fontWeight: 600,
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflowWrap: "anywhere",
                        overflow: "hidden",
                      }}
                    >
                      {employeeName}
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-secondary)",
                        fontWeight: 600,
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflowWrap: "anywhere",
                        overflow: "hidden",
                      }}
                    >
                      {bookingId}
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-secondary)",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflow: "hidden",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 4, overflowWrap: "anywhere" }}>
                        <span style={{ maxWidth: "45%", overflowWrap: "anywhere" }}>{pickupLocation}</span>
                        <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>→</span>
                        <span style={{ maxWidth: "45%", overflowWrap: "anywhere" }}>{dropLocation}</span>
                      </div>
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-secondary)",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflowWrap: "anywhere",
                        overflow: "hidden",
                      }}
                    >
                      {officeName}
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-secondary)",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflow: "hidden",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {formatIndiaDate(travelDate)}
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-secondary)",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflow: "hidden",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {pickupTime}
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-secondary)",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflow: "hidden",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {direction}
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        color: "var(--text-secondary)",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflow: "hidden",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {lastUpdated
                        ? `${formatIndiaDate(lastUpdated)} ${formatIndiaTime(
                            lastUpdated,
                          )}`
                        : "—"}
                    </td>
                    <td
                      style={{
                        padding: "13px 14px",
                        textAlign: "center",
                        verticalAlign: "middle",
                        overflow: "hidden",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          minWidth: 96,
                          minHeight: 26,
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 5,
                          boxSizing: "border-box",
                          padding: "4px 10px",
                          border: `1px solid ${
                            isCancellation
                              ? "var(--color-danger-border)"
                              : "var(--color-warning-border)"
                          }`,
                          borderRadius: "var(--radius-pill)",
                          backgroundColor: isCancellation
                            ? "var(--color-danger-bg)"
                            : "var(--color-warning-bg)",
                          color: isCancellation
                            ? "var(--color-danger)"
                            : "var(--color-warning)",
                          fontSize: 11,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {isCancellation && <XCircle size={13} />}
                        {outcomeLabel}
                      </span>
                      {reasonText && (
                        <div
                          title={reasonText}
                          style={{
                            marginTop: 4,
                            fontSize: 11,
                            color: "var(--text-muted)",
                            lineHeight: 1.3,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {reasonText}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <LazyScrollSentinel
            sentinelRef={sentinelRef}
            hasMore={hasMore}
            label="Loading more records…"
          />
        </div>
      )}
    </section>
  );
}
