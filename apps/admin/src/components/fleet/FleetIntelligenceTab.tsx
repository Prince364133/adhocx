"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Award, CalendarClock, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { AdminFleetIntelligence } from "../../lib/api/types";
import { Button, ErrorState, StatusBadge } from "../common";

function formatINR(val?: number | null) {
  if (val == null || !Number.isFinite(val)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val);
}

export const FleetIntelligenceTab: React.FC<{ fleetId: string }> = ({ fleetId }) => {
  const [data, setData] = useState<AdminFleetIntelligence | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getFleetIntelligence(fleetId);
      setData(res);
    } catch (err: any) {
      setError(err?.message || "Failed to load fleet shift and incentive intelligence.");
    } finally {
      setLoading(false);
    }
  }, [fleetId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <div className="p-4 text-sm text-muted">Loading fleet shifts &amp; incentive ROI...</div>;
  }

  return (
    <div className="flex flex-col gap-4 text-xs">
      {error && (
        <ErrorState message={error} onRetry={() => void load()} />
      )}

      {data && (
        <>
          <div className="flex items-center justify-between">
            <span className="font-bold uppercase text-muted">
              Fleet Shift Adherence &amp; Incentive ROI
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              leftIcon={<RefreshCw size={12} />}
            >
              Refresh
            </Button>
          </div>

          <div
            className="grid gap-2.5"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}
          >
            <div className="p-3 rounded-sm bg-card-elevated border border-subtle">
              <div className="text-muted">Verified / Zero-Trip</div>
              <div className="text-sm font-bold text-primary mt-0.5">
                {data.driverHealth.verified}/{data.driverHealth.total} verified ({data.driverHealth.availableNow} online) ·{" "}
                <span className="text-warning">{data.driverHealth.zeroCompletedTrips} 0-trip</span>
              </div>
            </div>
            <div className="p-3 rounded-sm bg-card-elevated border border-subtle">
              <div className="text-muted">Shifts Lifecycle</div>
              <div className="text-sm font-bold text-primary mt-0.5">
                {data.shiftSummary.active} active · {data.shiftSummary.scheduled} sched · {data.shiftSummary.completed} done · {data.shiftSummary.cancelled} cancel
              </div>
            </div>
            <div className="p-3 rounded-sm bg-card-elevated border border-subtle">
              <div className="text-muted">Incentive Payout Exposure</div>
              <div className="text-sm font-bold text-brand mt-0.5">
                {formatINR(data.incentiveRoi.totalEstimatedLiabilityInr)}
              </div>
            </div>
          </div>

          {/* Incentives ROI */}
          <div className="p-3.5 rounded-md bg-card border border-subtle flex flex-col gap-2">
            <div className="font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-1.5">
              <Award size={13} className="text-brand" />
              <span>Incentive Campaigns ({data.incentiveRoi.campaigns.length})</span>
            </div>
            {data.incentiveRoi.campaigns.length === 0 ? (
              <div className="text-muted">No incentive campaigns created by this fleet.</div>
            ) : (
              data.incentiveRoi.campaigns.map((inc) => (
                <div
                  key={inc.id}
                  className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-primary">{inc.name}</div>
                    <div className="text-muted">
                      {inc.type} · Reward {formatINR(inc.rewardAmount)} · {inc.qualifiedDrivers}/
                      {inc.enrolledDrivers} qualified
                    </div>
                  </div>
                  <div className="text-right">
                    <StatusBadge status={inc.status} size="sm" />
                    <div className="text-brand font-bold mt-0.5">
                      {formatINR(inc.estimatedPayoutInr)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Shifts Schedule */}
          <div className="p-3.5 rounded-md bg-card border border-subtle flex flex-col gap-2">
            <div className="font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-1.5">
              <CalendarClock size={13} className="text-brand" />
              <span>Fleet Shifts ({data.shifts.length})</span>
            </div>
            {data.shifts.length === 0 ? (
              <div className="text-muted">No fleet shifts scheduled yet.</div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                {data.shifts.map((sh) => (
                  <div
                    key={sh.id}
                    className="p-2 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-primary">
                        {sh.title} · {sh.driverName}
                      </div>
                      <div className="text-muted">
                        {new Date(sh.shiftStart).toLocaleString("en-IN")} –{" "}
                        {new Date(sh.shiftEnd).toLocaleTimeString("en-IN")}
                      </div>
                    </div>
                    <StatusBadge status={sh.status} size="sm" />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Portal Admin Login Recency */}
          <div className="p-3.5 rounded-md bg-card border border-subtle flex flex-col gap-2">
            <div className="font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-1.5">
              <Users size={13} className="text-brand" />
              <span>Portal Admin Activity ({data.portalLogins.length})</span>
            </div>
            {data.portalLogins.length === 0 ? (
              <div className="text-muted">No fleet portal users provisioned yet.</div>
            ) : (
              data.portalLogins.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between p-2 rounded-sm bg-card-elevated border border-subtle"
                >
                  <div>
                    <span className="font-semibold text-primary">{u.fullName}</span>{" "}
                    <span className="text-muted">({u.role})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-muted">
                      {u.lastLoginAt
                        ? `Last login ${new Date(u.lastLoginAt).toLocaleString("en-IN")}`
                        : "Never logged in"}
                    </span>
                    <ShieldCheck size={13} className="text-brand" />
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
};
