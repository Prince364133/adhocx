"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MessageSquare, RefreshCw } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { CorporateSosSmsDeliveryItem } from "../../lib/api/types";
import { Button, StatusBadge } from "../common";

interface SosSmsDeliveryPanelProps {
  alertId: string;
}

export const SosSmsDeliveryPanel: React.FC<SosSmsDeliveryPanelProps> = ({
  alertId,
}) => {
  const [deliveries, setDeliveries] = useState<CorporateSosSmsDeliveryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadDeliveries = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await adminApi.listCorporateSosSmsDeliveries(alertId);
      setDeliveries(Array.isArray(rows) ? rows : []);
    } catch (_) {
      setDeliveries([]);
    } finally {
      setLoading(false);
    }
  }, [alertId]);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  const failedCount = deliveries.filter(
    (d) => d.status === "FAILED" || d.status === "PENDING",
  ).length;

  const handleRetry = async () => {
    setRetrying(true);
    setBanner(null);
    try {
      const res = await adminApi.retryCorporateSosSms(alertId);
      setBanner({
        type: res.failed > 0 ? "error" : "success",
        text: `Retried ${res.attempted} SMS: ${res.sent} sent, ${res.simulated} simulated, ${res.failed} failed.`,
      });
      await loadDeliveries();
    } catch (err: any) {
      setBanner({
        type: "error",
        text: err?.message || "Failed to retry emergency-contact SMS deliveries.",
      });
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      style={{
        padding: "14px",
        backgroundColor: "var(--bg-surface)",
        borderRadius: "var(--radius-md, 8px)",
        border: "1px solid var(--border-subtle)",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-sm font-bold text-primary">
          <MessageSquare size={15} className="text-brand" />
          <span>Emergency Contact SMS Fan-Out ({deliveries.length})</span>
        </div>
        {failedCount > 0 && (
          <Button
            size="sm"
            variant="danger"
            isLoading={retrying}
            leftIcon={<RefreshCw size={12} />}
            onClick={() => void handleRetry()}
          >
            Retry Failed SMS ({failedCount})
          </Button>
        )}
      </div>

      {banner && (
        <div
          className="text-xs font-medium px-3 py-2 rounded-sm border"
          style={{
            background:
              banner.type === "success"
                ? "var(--color-success-bg)"
                : "var(--color-danger-bg)",
            borderColor:
              banner.type === "success"
                ? "var(--color-success-border)"
                : "var(--color-danger-border)",
            color:
              banner.type === "success"
                ? "var(--color-success)"
                : "var(--color-danger)",
          }}
        >
          {banner.text}
        </div>
      )}

      {loading ? (
        <div className="text-xs text-muted">Loading SMS delivery logs...</div>
      ) : deliveries.length === 0 ? (
        <div className="text-xs text-muted">
          No emergency-contact SMS deliveries logged for this alert.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Contact</th>
                <th>Phone</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="text-xs font-semibold text-primary">
                    {d.recipientName}
                  </td>
                  <td className="text-mono text-xs text-secondary tabular-nums">
                    {d.recipientPhone}
                  </td>
                  <td>
                    <StatusBadge status={d.status} size="sm" />
                  </td>
                  <td className="text-xs text-secondary tabular-nums">
                    {d.attemptCount}
                  </td>
                  <td className="text-xs text-muted">
                    {d.error ? (
                      <span className="text-danger">{d.error}</span>
                    ) : d.providerMessageId ? (
                      <span className="text-mono">{d.providerMessageId}</span>
                    ) : d.sentAt ? (
                      new Date(d.sentAt).toLocaleTimeString("en-IN")
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
