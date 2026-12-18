"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarX } from "lucide-react";
import { CancellationFilters } from "./components/CancellationFilters";
import type {
  CancellationDatePreset,
  EmployeeStatusFilter,
} from "./components/CancellationFilters";
import { CancellationSummaryCards } from "./components/CancellationSummaryCards";
import type { CancellationMetric } from "./components/CancellationSummaryCards";
import {
  CancellationTable,
  getEntryLocations,
} from "./components/CancellationTable";
import type { CancellationTableEntry } from "./components/CancellationTable";
import { ErrorState, InlineAlert } from "../../components/common/Status/StateViews";
import { useSession } from "../../lib/auth/SessionContext";
import { useCorporateRealtime } from "../../lib/realtime/CorporateRealtimeContext";
import { routesApi } from "../../lib/api/corporate";
import { cancellationsApi } from "../../lib/api/cancellations";
import type { BookingRequestItem, RouteListItem } from "../../lib/api/types";

const ROUTES_PAGE_SIZE = 1000;
const CANCELLATIONS_PAGE_SIZE = 100;

function getIndiaDateKey(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getWeekStartDateKey(dateKey: string): string {
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return shiftDateKey(dateKey, -((day + 6) % 7));
}

function isWithinPreset(
  dateValue: string,
  preset: CancellationDatePreset,
  customDate: string,
  today: string,
): boolean {
  const date = getIndiaDateKey(new Date(dateValue));
  if (!date) return false;

  switch (preset) {
    case "today":
      return date === today;
    case "yesterday":
      return date === shiftDateKey(today, -1);
    case "last7":
      return date >= shiftDateKey(today, -6) && date <= today;
    case "last30":
      return date >= shiftDateKey(today, -29) && date <= today;
    case "week":
      return date >= getWeekStartDateKey(today) && date <= today;
    case "month":
      return date.startsWith(today.slice(0, 7));
    case "custom":
      return Boolean(customDate) && date === customDate;
    case "all":
      return true;
  }
}

async function loadAllCancellations(tenantId: string): Promise<BookingRequestItem[]> {
  const firstPage = await cancellationsApi.list(tenantId, {
    page: 1,
    limit: CANCELLATIONS_PAGE_SIZE,
  });
  const records = [...firstPage.items];

  for (let page = 2; page <= firstPage.totalPages; page += 1) {
    const result = await cancellationsApi.list(tenantId, {
      page,
      limit: CANCELLATIONS_PAGE_SIZE,
    });
    records.push(...result.items);
  }

  return records;
}

async function loadRoutesWithNoShows(tenantId: string): Promise<RouteListItem[]> {
  const noShowRoutes: RouteListItem[] = [];
  let offset = 0;

  while (true) {
    const routes = await routesApi.list(tenantId, {
      includeStops: true,
      limit: ROUTES_PAGE_SIZE,
      offset,
    });
    noShowRoutes.push(
      ...routes.filter((route) =>
        route.stops?.some((stop) => stop.status === "NO_SHOW"),
      ),
    );
    if (routes.length < ROUTES_PAGE_SIZE) return noShowRoutes;
    offset += ROUTES_PAGE_SIZE;
  }
}

export default function CancellationRequestsPage() {
  const { tenantId, offices, status: sessionStatus, isCorporateManager } = useSession();
  const [records, setRecords] = useState<BookingRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [datePreset, setDatePreset] = useState<CancellationDatePreset>("all");
  const [employeeStatus, setEmployeeStatus] =
    useState<EmployeeStatusFilter>("all");
  const [customDate, setCustomDate] = useState("");
  const [search, setSearch] = useState("");
  const [office, setOffice] = useState("");
  const [route, setRoute] = useState("");
  const [noShowRoutes, setNoShowRoutes] = useState<RouteListItem[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reqParam = new URLSearchParams(window.location.search).get("request");
    if (reqParam) {
      setSearch(reqParam);
      setDatePreset("all");
      setEmployeeStatus("all");
    }
  }, []);

  const loadCancellations = useCallback(async () => {
    if (!tenantId) {
      setError(new Error("Your session is not associated with a corporate tenant."));
      setRecords([]);
      setNoShowRoutes([]);
      setRouteError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setRouteError(null);
    try {
      const [recordsResult, routesResult] = await Promise.allSettled([
        loadAllCancellations(tenantId),
        loadRoutesWithNoShows(tenantId),
      ]);
      if (recordsResult.status === "rejected") throw recordsResult.reason;
      setRecords(recordsResult.value);
      if (routesResult.status === "fulfilled") {
        setNoShowRoutes(routesResult.value);
      } else {
        setNoShowRoutes([]);
        setRouteError(
          routesResult.reason instanceof Error
            ? routesResult.reason.message
            : "The routes API returned an unexpected error.",
        );
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    if (sessionStatus === "loading") return;
    void loadCancellations();
  }, [loadCancellations, sessionStatus]);

  useCorporateRealtime(
    [
      "EMPLOYEE_NO_SHOW",
      "ROUTE_STOP_NO_SHOW",
      "ATTENDANCE_NO_SHOW",
      "LOGOUT_AUTO_CANCELLED_ON_NO_SHOW",
      "ROUTE_CANCELLED",
    ],
    () => {
      void loadCancellations();
    },
  );

  const today = getIndiaDateKey(new Date());
  const counts = useMemo(() => {
    const employeeIds = new Set<string>();
    let noShowCount = 0;

    records.forEach((record) => {
      const employee = record.employee;
      const key = employee?.id
        ? `id:${employee.id}`
        : employee?.employeeCode
          ? `code:${employee.employeeCode}`
          : employee?.fullName
            ? `name:${employee.fullName.trim().toLocaleLowerCase()}`
            : null;
      if (key) employeeIds.add(key);
    });

    noShowRoutes.forEach((routeItem) => {
      (routeItem.stops ?? [])
        .filter((stop) => stop.status === "NO_SHOW")
        .forEach((stop) => {
          noShowCount += 1;
          const employee = stop.employee;
          const key = employee?.id
            ? `id:${employee.id}`
            : employee?.employeeCode
              ? `code:${employee.employeeCode}`
              : stop.employeePhone
                ? `phone:${stop.employeePhone}`
                : employee?.fullName || stop.employeeName
                  ? `name:${(employee?.fullName ?? stop.employeeName ?? "").trim().toLocaleLowerCase()}`
                  : null;
          if (key) employeeIds.add(key);
        });
    });

    return {
      cancellations: records.length,
      noShow: routeError ? null : noShowCount,
      employees: routeError ? null : employeeIds.size,
    };
  }, [records, noShowRoutes, routeError]);

  const routeOptions = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...records.map((record) => {
              const entry: CancellationTableEntry = {
                kind: "cancelled",
                record,
              };
              const [pickupLocation, dropLocation] = getEntryLocations(entry);
              return `${pickupLocation} → ${dropLocation}`;
            }),
            ...noShowRoutes.flatMap((route) =>
              (route.stops ?? [])
                .filter((stop) => stop.status === "NO_SHOW")
                .map((stop) => {
                  const entry: CancellationTableEntry = {
                    kind: "noShow",
                    route,
                    stop,
                  };
                  const [pickupLocation, dropLocation] =
                    getEntryLocations(entry);
                  return `${pickupLocation} → ${dropLocation}`;
                }),
            ),
          ],
        ),
      ).sort(),
    [records, noShowRoutes],
  );
  const officeOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...(!isCorporateManager ? offices.map((item) => item.name) : []),
          ...records.map((record) => record.roster?.office?.name ?? ""),
          ...noShowRoutes.map((route) => route.office?.name ?? ""),
        ].filter(Boolean)),
      ).sort(),
    [isCorporateManager, offices, records, noShowRoutes],
  );

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const entries: CancellationTableEntry[] = [
      ...(employeeStatus === "noShow"
        ? []
        : records.map((record) => ({ kind: "cancelled" as const, record }))),
      ...(employeeStatus === "cancelled"
        ? []
        : noShowRoutes.flatMap((routeItem) =>
            (routeItem.stops ?? [])
              .filter((stop) => stop.status === "NO_SHOW")
              .map((stop) => ({
                kind: "noShow" as const,
                route: routeItem,
                stop,
              })),
          )),
    ];

    return entries.filter((entry) => {
      const dateValue =
        entry.kind === "cancelled"
          ? entry.record.updatedAt
          : entry.route.shiftDate;
      if (!isWithinPreset(dateValue, datePreset, customDate, today))
        return false;

      const officeName =
        entry.kind === "cancelled"
          ? entry.record.roster?.office?.name ?? ""
          : entry.route.office?.name ?? "";
      if (office && officeName !== office) return false;

      const [pickupLocation, dropLocation] = getEntryLocations(entry);
      if (
        route &&
        `${pickupLocation} → ${dropLocation}` !== route
      ) {
        return false;
      }

      if (!query) return true;
      const searchValues =
        entry.kind === "cancelled"
          ? [
              entry.record.employee?.employeeCode ?? "",
              entry.record.employee?.fullName ?? "",
              entry.record.id,
            ]
          : [
              entry.stop.employee?.employeeCode ?? "",
              entry.stop.employeeName ?? entry.stop.employee?.fullName ?? "",
              entry.stop.transportRequest?.id ?? "",
            ];
      return searchValues.some((value) =>
        value.toLocaleLowerCase().includes(query),
      );
    });
  }, [
    records,
    noShowRoutes,
    employeeStatus,
    datePreset,
    customDate,
    today,
    office,
    route,
    search,
  ]);

  const selectMetric = (metric: CancellationMetric) => {
    setEmployeeStatus(
      metric === "cancellations"
        ? "cancelled"
        : metric === "noShow"
          ? "noShow"
          : "all",
    );
  };

  const resetFilters = () => {
    setDatePreset("all");
    setEmployeeStatus("all");
    setCustomDate("");
    setSearch("");
    setOffice("");
    setRoute("");
  };

  const activeMetric: CancellationMetric =
    employeeStatus === "cancelled"
      ? "cancellations"
      : employeeStatus === "noShow"
        ? "noShow"
        : "employees";
  const emptyMessage =
    employeeStatus === "noShow"
      ? "No employees recorded as no-show were found for the selected filters."
      : employeeStatus === "cancelled"
      ? "No cancelled requests were found for the selected filters."
        : datePreset === "custom"
          ? "No requests found for the selected date."
          : "No requests found for the selected filters.";

  return (
    <div className="cu-page">
      <header className="cu-page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            aria-hidden="true"
            className="cu-kpi-icon cu-kpi-icon--tinted"
            style={{ width: 46, height: 46, borderRadius: "var(--radius-xl)" }}
          >
            <CalendarX size={22} />
          </div>
          <div>
            <h1 className="cu-page-title" style={{ fontSize: 25 }}>
              Cancellations & No Show
            </h1>
            <p className="cu-page-subtitle" style={{ marginTop: 5 }}>
              Review employees who cancelled trips and employees recorded as no-show.
            </p>
          </div>
        </div>
      </header>

      {routeError !== null && !error && (
        <InlineAlert tone="warning">
          <span>
            No-show records could not be loaded: {routeError}.
            {" "}Cancelled requests are still available.
          </span>
        </InlineAlert>
      )}

      {error ? (
        <ErrorState error={error} onRetry={() => void loadCancellations()} />
      ) : (
        <>
          <CancellationSummaryCards
            counts={counts}
            activeMetric={activeMetric}
            loading={loading}
            onSelect={selectMetric}
          />

          <CancellationFilters
            datePreset={datePreset}
            employeeStatus={employeeStatus}
            customDate={customDate}
            search={search}
            office={office}
            route={route}
            offices={officeOptions}
            routes={routeOptions}
            onDatePresetChange={(value) => {
              setDatePreset(value);
              if (value !== "custom") setCustomDate("");
            }}
            onEmployeeStatusChange={setEmployeeStatus}
            onCustomDateChange={setCustomDate}
            onSearchChange={setSearch}
            onOfficeChange={setOffice}
            onRouteChange={setRoute}
            onReset={resetFilters}
          />

          <CancellationTable
            records={filteredRecords}
            loading={loading}
            emptyMessage={emptyMessage}
          />
        </>
      )}
    </div>
  );
}
