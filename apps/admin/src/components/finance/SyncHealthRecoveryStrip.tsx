"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type {
  FailedTransactionItem,
  FinanceSyncStatusResponse,
} from "../../lib/api/types";
import { Button, StatusBadge } from "../common";

const formatINR = (val: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val || 0);

interface SyncHealthRecoveryStripProps {
  syncStatus?: FinanceSyncStatusResponse | null;
  retryingKey?: string | null;
  onRetry?: (item: FailedTransactionItem) => Promise<void> | void;
  onFeedback?: (feedback: { type: "success" | "error"; message: string }) => void;
  onRetried?: () => Promise<void> | void;
}

export const SyncHealthRecoveryStrip: React.FC<SyncHealthRecoveryStripProps> = ({
  syncStatus: externalSyncStatus,
  retryingKey: externalRetryingKey,
  onRetry: externalOnRetry,
  onFeedback,
  onRetried,
}) => {
  const [internalSyncStatus, setInternalSyncStatus] =
    useState<FinanceSyncStatusResponse | null>(null);
  const [internalRetryingKey, setInternalRetryingKey] = useState<string | null>(
    null,
  );
  const [showSyncDrawer, setShowSyncDrawer] = useState(false);

  const isControlled = externalSyncStatus !== undefined;
  const syncStatus = isControlled ? externalSyncStatus : internalSyncStatus;
  const retryingKey =
    externalRetryingKey !== undefined ? externalRetryingKey : internalRetryingKey;

  const loadSyncStatus = useCallback(async () => {
    try {
      const res = await adminApi.getFinanceSyncStatus();
      setInternalSyncStatus(res);
    } catch {
      // Optional diagnostic strip should not block primary page rendering
    }
  }, []);

  useEffect(() => {
    if (!isControlled) {
      void loadSyncStatus();
    }
  }, [isControlled, loadSyncStatus]);

  const handleRetry = async (item: FailedTransactionItem) => {
    if (externalOnRetry) {
      await externalOnRetry(item);
      return;
    }
    const key = `${item.type}:${item.id}`;
    setInternalRetryingKey(key);
    try {
      const res = await adminApi.retryFailedTransaction(item.type, item.id);
      onFeedback?.({
        type: "success",
        message:
          res.message ||
          `Retry executed for ${item.reference} (${res.outcome})`,
      });
      await loadSyncStatus();
      await onRetried?.();
    } catch (err: any) {
      onFeedback?.({
        type: "error",
        message: err?.message || `Failed to retry ${item.reference}`,
      });
    } finally {
      setInternalRetryingKey(null);
    }
  };

  if (!syncStatus) return null;

  return (
    <div
      className="bg-card border border-subtle rounded-lg mb-4 flex flex-col gap-3"
      style={{ padding: "0.75rem 1rem" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <div className="flex items-center gap-2">
            {syncStatus.totalFailedCount > 0 ? (
              <AlertTriangle size={16} color="var(--color-warning)" />
            ) : (
              <CheckCircle2 size={16} color="var(--color-success)" />
            )}
            <span className="font-semibold text-primary">
              Sync Health:{" "}
              {syncStatus.totalFailedCount > 0
                ? `${syncStatus.totalFailedCount} Failed Item${syncStatus.totalFailedCount === 1 ? "" : "s"} Need Attention`
                : "Healthy — Zero Failed Items"}
            </span>
          </div>
          <span className="text-xs text-muted">
            Last Sync Date:{" "}
            <strong className="text-primary">
              {new Date(syncStatus.lastSyncAt).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </strong>{" "}
            · Time:{" "}
            <strong className="text-primary">
              {new Date(syncStatus.lastSyncAt).toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {syncStatus.totalFailedCount > 0 && (
            <StatusBadge status="FAILED" size="sm" />
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowSyncDrawer((prev) => !prev)}
          >
            {showSyncDrawer
              ? "Hide Recovery Queue"
              : `Inspect Queue (${syncStatus.totalFailedCount} Failed · ${syncStatus.retryHistory.length} Retried)`}
          </Button>
        </div>
      </div>

      {showSyncDrawer && (
        <div
          className="pt-3 border-t border-subtle grid gap-4"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}
        >
          <div className="flex flex-col gap-2">
            <div className="text-xs font-bold uppercase text-muted">
              Failed Transactions &amp; Payouts ({syncStatus.failedItems.length})
            </div>
            {syncStatus.failedItems.length === 0 ? (
              <div className="text-xs text-muted p-3 rounded-sm bg-base">
                No failed payments, settlements, or gateway events found.
              </div>
            ) : (
              <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
                {syncStatus.failedItems.map((item) => {
                  const rowKey = `${item.type}:${item.id}`;
                  return (
                    <div
                      key={rowKey}
                      className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-primary">
                            {item.reference}
                          </span>
                          <StatusBadge status={item.status} size="sm" />
                        </div>
                        <div className="text-xs text-secondary truncate">
                          {item.partyName} · {formatINR(item.amount)} · {item.type}
                        </div>
                        <div className="text-xs text-muted truncate">
                          {item.reason}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!item.canRetry || retryingKey === rowKey}
                        isLoading={retryingKey === rowKey}
                        onClick={() => void handleRetry(item)}
                      >
                        {item.canRetry ? "Retry" : "Review"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div className="text-xs font-bold uppercase text-muted">
              Transaction Retry History ({syncStatus.retryHistory.length})
            </div>
            {syncStatus.retryHistory.length === 0 ? (
              <div className="text-xs text-muted p-3 rounded-sm bg-base">
                No admin retry actions logged yet.
              </div>
            ) : (
              <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
                {syncStatus.retryHistory.map((hist) => (
                  <div
                    key={hist.id}
                    className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-primary">
                        {hist.reference} ({hist.targetType})
                      </span>
                      <StatusBadge status={hist.outcome} size="sm" />
                    </div>
                    <div className="text-xs text-secondary">{hist.message}</div>
                    <div className="text-xs text-muted">
                      By {hist.retriedByName} ·{" "}
                      {new Date(hist.retriedAt).toLocaleString("en-IN")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
