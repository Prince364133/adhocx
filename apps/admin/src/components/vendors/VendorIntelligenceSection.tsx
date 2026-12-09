"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Clock, RefreshCw, TrendingUp } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { AdminVendorIntelligence } from "../../lib/api/types";
import { Button, ErrorState, StatusBadge } from "../common";

function formatINR(val?: number | null) {
  if (val == null || !Number.isFinite(val)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val);
}

export const VendorIntelligenceSection: React.FC<{ vendorId: string }> = ({
  vendorId,
}) => {
  const [data, setData] = useState<AdminVendorIntelligence | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getVendorIntelligence(vendorId);
      setData(res);
    } catch (err: any) {
      setError(err?.message || "Failed to load vendor intelligence.");
    } finally {
      setLoading(false);
    }
  }, [vendorId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="p-3 rounded-md bg-card-elevated border border-subtle text-xs text-muted">
        Loading vendor cadence &amp; escrow ledger timeline...
      </div>
    );
  }

  if (error || !data) {
    return (
      <ErrorState
        message={error || "No vendor telemetry."}
        onRetry={() => void load()}
      />
    );
  }

  return (
    <div className="p-4 rounded-md bg-card border border-subtle flex flex-col gap-3 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-2 border-b border-subtle pb-2">
        <div className="font-bold uppercase text-muted flex items-center gap-1.5">
          <TrendingUp size={13} className="text-brand" />
          <span>Booking Cadence &amp; Escrow Timeline</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge
            status={
              data.cadence.segment === "DAILY" || data.cadence.segment === "WEEKLY"
                ? "ACTIVE"
                : data.cadence.segment === "DORMANT"
                  ? "CRITICAL"
                  : "INFO"
            }
            label={`Cadence: ${data.cadence.segment}`}
            size="sm"
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void load()}
            leftIcon={<RefreshCw size={12} />}
          >
            Sync
          </Button>
        </div>
      </div>

      {data.vendor.corporateProxy && (
        <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-secondary">
            <Building2 size={14} className="text-brand" />
            <span>
              Auto-provisioned Corporate Proxy:{" "}
              <strong className="text-primary">
                {data.vendor.corporateProxy.name} ({data.vendor.corporateProxy.code})
              </strong>
            </span>
          </div>
          <Link
            href={`/companies/${data.vendor.corporateProxy.id}`}
            className="text-brand font-semibold"
          >
            Open Company →
          </Link>
        </div>
      )}

      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))" }}
      >
        <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
          <div className="text-muted">30d Active Days &amp; Velocity</div>
          <div className="font-bold text-primary text-sm">
            {data.cadence.activeDays30d}d ({data.cadence.bookings30d} reqs · {data.cadence.avgWeeklyBookings}/wk)
          </div>
          <div className="text-2xs text-muted mt-0.5">
            {data.cadence.daysSinceLastBooking != null
              ? `Last booked ${data.cadence.daysSinceLastBooking}d ago`
              : "No recent booking"}
          </div>
        </div>
        <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
          <div className="text-muted">Fulfilment / Supply Miss</div>
          <div className="font-bold text-primary text-sm">
            {data.cadence.fulfilmentRatePct}% ·{" "}
            <span className="text-danger">{data.cadence.noDriverAvailableCount} missed</span>
          </div>
        </div>
        <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
          <div className="text-muted">Total Captured Spend</div>
          <div className="font-bold text-success text-sm">
            {formatINR(data.cadence.totalSpentInr)}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto">
        {data.timeline.length === 0 ? (
          <div className="text-muted py-2">No ledger, payment, or requirement events logged yet.</div>
        ) : (
          data.timeline.map((item) => (
            <div
              key={item.id}
              className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="font-semibold text-primary truncate">{item.title}</div>
                <div className="text-muted truncate">{item.subtitle}</div>
              </div>
              <div className="text-right flex-shrink-0">
                <div className="font-bold text-primary">{formatINR(item.amountInr)}</div>
                <div className="text-muted flex items-center justify-end gap-1">
                  <Clock size={10} />
                  <span>{new Date(item.timestamp).toLocaleDateString("en-IN")}</span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
