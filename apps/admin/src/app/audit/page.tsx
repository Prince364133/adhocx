"use client";

import React, { useCallback, useEffect, useState, useMemo } from "react";
import { FileText, ShieldCheck, Car, Wallet, Download } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import { AuditLogItem } from "../../lib/api/types";
import {
  PageHeader,
  KpiStrip,
  FilterBar,
  DataTable,
  StatusBadge,
  Button,
  Drawer,
  ErrorState,
} from "../../components/common";

const ROLE_TABS = [
  { id: "ALL", label: "All Events" },
  { id: "ADMIN", label: "Admin Actions" },
  { id: "DRIVER", label: "Driver Activity" },
  { id: "VENDOR", label: "Enterprise / Vendor" },
  { id: "SYSTEM", label: "System Automated" },
];

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("ALL");
  const [entityFilter, setEntityFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadAuditLogs = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await adminApi.getAuditLogs({
        limit: 150,
        entityName: entityFilter !== "ALL" ? entityFilter : undefined,
        actorRole: activeTab !== "ALL" ? activeTab : undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        search: searchQuery.trim() || undefined,
      });
      setLogs(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load compliance audit logs.");
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [entityFilter, activeTab, fromDate, toDate, searchQuery]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  const handleExportCsv = () => {
    const header = [
      "Timestamp",
      "Actor",
      "Role",
      "Action",
      "Entity",
      "EntityId",
      "IP",
      "CorrelationId",
    ];
    const rows = filteredLogs.map((l) => [
      new Date(l.createdAt).toISOString(),
      l.actorPhone || l.actorId || "System",
      l.actorRole || "SYSTEM",
      l.action,
      l.entityName,
      l.entityId || "",
      l.ipAddress || "",
      l.correlationId || "",
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (activeTab !== "ALL" && log.actorRole?.toUpperCase() !== activeTab) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        log.action.toLowerCase().includes(q) ||
        log.entityName.toLowerCase().includes(q) ||
        (log.actorPhone && log.actorPhone.toLowerCase().includes(q)) ||
        (log.entityId && log.entityId.toLowerCase().includes(q))
      );
    });
  }, [logs, activeTab, searchQuery]);

  // Aggregate metrics
  const metrics = useMemo(() => {
    const adminEvents = logs.filter((l) => l.actorRole === "ADMIN").length;
    const supplyEvents = logs.filter((l) => l.actorRole === "DRIVER").length;
    const financialEvents = logs.filter(
      (l) => l.entityName === "SETTLEMENT" || l.entityName === "PAYMENT",
    ).length;

    return {
      total: logs.length,
      adminEvents,
      supplyEvents,
      financialEvents,
    };
  }, [logs]);

  return (
    <main className="admin-page">
      {/* Page Header */}
      <PageHeader
        title="Audit Logs & Compliance"
        subtitle="Immutable compliance ledger tracing every administrative mutation across the platform"
        liveStatus="Append-Only Ledger"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={filteredLogs.length === 0}
              leftIcon={<Download size={14} />}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadAuditLogs()}
              leftIcon="↻"
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* Unified Reference KPI Strip */}
      <KpiStrip
        columns={4}
        items={[
          {
            label: "Total Audit Events",
            value: metrics.total,
            subtext: "Fetched ledger batch",
            tone: "primary",
            icon: <FileText size={14} />,
          },
          {
            label: "Admin Interventions",
            value: metrics.adminEvents,
            subtext: "Manual operator actions",
            tone: "warning",
            icon: <ShieldCheck size={14} />,
          },
          {
            label: "Supply Transitions",
            value: metrics.supplyEvents,
            subtext: "Driver & vehicle updates",
            tone: "success",
            icon: <Car size={14} />,
          },
          {
            label: "Financial Actions",
            value: metrics.financialEvents,
            subtext: "Payout & settlement entries",
            tone: "info",
            icon: <Wallet size={14} />,
          },
        ]}
      />

      {/* Unified Audit Log Table with Embedded Filter Toolbar */}
      {loadError ? (
        <ErrorState message={loadError} onRetry={() => void loadAuditLogs()} />
      ) : (
      <DataTable
        title="Compliance Activity Stream"
        subtitle="Select any log row to inspect full before/after metadata in the right-side drawer."
        countLabel={`${filteredLogs.length} entries`}
        toolbar={
          <div className="flex flex-col gap-3 w-full">
            <FilterBar
              tabs={ROLE_TABS.map((t) => ({
                id: t.id,
                label: t.label,
                count:
                  t.id === "ALL"
                    ? logs.length
                    : logs.filter((l) => l.actorRole?.toUpperCase() === t.id)
                        .length,
              }))}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder="Search action, entity, actor phone or ID..."
              style={{ marginBottom: 0 }}
            />
            <div className="flex items-center gap-2 flex-wrap">
              <select
                className="form-select"
                style={{ width: "auto", minWidth: "180px" }}
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                aria-label="Filter by Entity"
              >
                <option value="ALL">All Entities</option>
                <option value="DRIVER">DRIVER</option>
                <option value="VENDOR">VENDOR</option>
                <option value="SETTLEMENT">SETTLEMENT</option>
                <option value="PAYMENT">PAYMENT</option>
                <option value="CORPORATE_TENANT">CORPORATE_TENANT</option>
                <option value="PRICING_PLAN">PRICING_PLAN</option>
                <option value="APP_VERSION_CONFIG">APP_VERSION_CONFIG</option>
                <option value="USER">USER</option>
              </select>
              <input
                type="date"
                className="form-input tabular-nums"
                style={{ width: "auto" }}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From date"
              />
              <input
                type="date"
                className="form-input tabular-nums"
                style={{ width: "auto" }}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To date"
              />
              {(entityFilter !== "ALL" || fromDate || toDate || searchQuery || activeTab !== "ALL") && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEntityFilter("ALL");
                    setActiveTab("ALL");
                    setFromDate("");
                    setToDate("");
                    setSearchQuery("");
                  }}
                >
                  Reset Filters
                </Button>
              )}
            </div>
          </div>
        }
        columns={[
          {
            header: "TIMESTAMP",
            accessor: (log) => (
              <div className="text-sm text-secondary whitespace-nowrap">
                <div>{new Date(log.createdAt).toLocaleDateString()}</div>
                <div className="text-muted text-xs">
                  {new Date(log.createdAt).toLocaleTimeString()}
                </div>
              </div>
            ),
          },
          {
            header: "ACTOR & ROLE",
            accessor: (log) => (
              <div>
                <div
                  className="font-semibold text-primary"
                  style={{ fontSize: "0.78125rem" }}
                >
                  {log.actorPhone || "System"}
                </div>
                <div
                  className="text-2xs text-mono text-brand"
                  style={{ marginTop: "0.1rem" }}
                >
                  {log.actorRole || "SYSTEM"}
                </div>
              </div>
            ),
          },
          {
            header: "ACTION",
            accessor: (log) => <StatusBadge status={log.action} size="sm" />,
          },
          {
            header: "TARGET ENTITY",
            accessor: (log) => (
              <div>
                <span className="font-semibold text-sm text-primary">
                  {log.entityName}
                </span>
                <div
                  title={log.entityId || undefined}
                  className="text-mono text-xs text-muted"
                  style={{ marginTop: "0.1rem" }}
                >
                  {log.entityId
                    ? `#${log.entityId.length > 10 ? `${log.entityId.slice(0, 8)}…` : log.entityId}`
                    : "—"}
                </div>
              </div>
            ),
          },
          {
            header: "PAYLOAD",
            align: "right",
            accessor: (log) => (
              <Button
                variant="outline"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedLog(log);
                }}
              >
                Inspect
              </Button>
            ),
          },
        ]}
        data={filteredLogs}
        keyExtractor={(log) => log.id}
        loading={loading}
        onRowClick={(log) => setSelectedLog(log)}
        emptyTitle="No audit records found"
        emptySubtitle="No audit events match your selected role filter or search term."
      />
      )}

      {/* Slide-out Audit Payload Drawer */}
      <Drawer
        isOpen={!!selectedLog}
        onClose={() => setSelectedLog(null)}
        title={
          selectedLog ? `Audit Event: ${selectedLog.action}` : "Audit Event"
        }
        subtitle={selectedLog ? `Journal Entry #${selectedLog.id}` : ""}
        footer={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSelectedLog(null)}
          >
            Close Inspector
          </Button>
        }
      >
        {selectedLog && (
          <div className="flex flex-col" style={{ gap: "0.9rem" }}>
            {/* Event Summary Card */}
            <div
              className="rounded-md bg-card border border-subtle flex flex-col gap-2"
              style={{ padding: "0.9rem" }}
            >
              <div
                className="text-sm font-semibold text-primary border-b border-subtle"
                style={{ paddingBottom: "0.4rem" }}
              >
                Event Metadata
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Actor Identity:</span>
                <span className="font-semibold text-primary">
                  {selectedLog.actorPhone || "System"}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Role Authority:</span>
                <span className="text-mono text-brand">
                  {selectedLog.actorRole || "SYSTEM"}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Target Entity:</span>
                <span className="font-semibold text-primary">
                  {selectedLog.entityName}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Target Entity ID:</span>
                <span className="text-mono text-secondary">
                  {selectedLog.entityId || "N/A"}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Origin IP Address:</span>
                <span className="text-mono text-muted">
                  {selectedLog.ipAddress || "—"}
                </span>
              </div>
              {selectedLog.correlationId && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Correlation ID:</span>
                  <span className="text-mono text-secondary">
                    {selectedLog.correlationId}
                  </span>
                </div>
              )}
              {selectedLog.userAgent && (
                <div className="flex flex-col gap-1 text-xs pt-1 border-t border-subtle">
                  <span className="text-muted">User Agent:</span>
                  <span className="text-mono text-secondary break-all">
                    {selectedLog.userAgent}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-muted">Recorded Timestamp:</span>
                <span className="text-primary">
                  {new Date(selectedLog.createdAt).toLocaleString()}
                </span>
              </div>
            </div>

            {/* Before vs After Diff Viewer */}
            {(selectedLog.beforeState || selectedLog.afterState) && (
              <div
                className="rounded-md bg-card border border-subtle"
                style={{ padding: "0.9rem" }}
              >
                <div className="text-sm font-semibold text-primary mb-2">
                  Before vs. After State Diff
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "0.65rem",
                  }}
                >
                  <div>
                    <div className="text-xs font-semibold text-danger mb-1">
                      Before State
                    </div>
                    <pre
                      className="m-0 text-mono text-xs bg-base border border-subtle p-2.5 rounded-sm overflow-x-auto"
                      style={{ color: "var(--text-secondary)", lineHeight: 1.4 }}
                    >
                      {selectedLog.beforeState
                        ? JSON.stringify(selectedLog.beforeState, null, 2)
                        : "// null"}
                    </pre>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-success mb-1">
                      After State
                    </div>
                    <pre
                      className="m-0 text-mono text-xs bg-base border border-subtle p-2.5 rounded-sm overflow-x-auto"
                      style={{ color: "var(--text-primary)", lineHeight: 1.4 }}
                    >
                      {selectedLog.afterState
                        ? JSON.stringify(selectedLog.afterState, null, 2)
                        : "// null"}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {/* JSON Payload Viewer */}
            <div
              className="rounded-md bg-card border border-subtle"
              style={{ padding: "0.9rem" }}
            >
              <div className="text-sm font-semibold text-primary mb-2">
                Journal Payload Data (Immutable JSON)
              </div>
              <pre
                className="m-0 text-mono text-sm bg-base border border-subtle p-3 rounded-sm overflow-x-auto"
                style={{ color: "var(--brand-secondary)", lineHeight: 1.45 }}
              >
                {selectedLog.payload
                  ? JSON.stringify(selectedLog.payload, null, 2)
                  : "// No structured payload recorded"}
              </pre>
            </div>
          </div>
        )}
      </Drawer>
    </main>
  );
}
