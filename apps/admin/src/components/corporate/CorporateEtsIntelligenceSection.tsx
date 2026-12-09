"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  MapPin,
  Radio,
  RefreshCw,
  ShieldCheck,
  Star,
} from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { AdminCorporateIntelligence } from "../../lib/api/types";
import { Button, FeedbackBanner, KpiStrip, StatusBadge } from "../common";

function formatINR(val?: number | null) {
  if (val == null || !Number.isFinite(val)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val);
}

export const CorporateEtsIntelligenceSection: React.FC<{ tenantId: string }> = ({
  tenantId,
}) => {
  const [data, setData] = useState<AdminCorporateIntelligence | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getCorporateIntelligence(tenantId);
      setData(res);
    } catch (err: any) {
      setError(err?.message || "Failed to load Corporate ETS intelligence.");
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="card p-5 text-sm text-muted">
        Loading Corporate ETS telemetry, route SLA, safety feedback, and request queues...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <FeedbackBanner
          type="error"
          message={error}
          onDismiss={() => setError(null)}
          action={
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          }
        />
      )}

      {data && (
        <>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-title-md font-semibold text-primary m-0">
                ETS Operations, Live Telemetry &amp; Safety Intelligence
              </h2>
              <p className="text-body-sm text-secondary m-0">
                Last 30 days commute performance, employee felt-safe feedback, pending request queues &amp; active policy snapshot.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              leftIcon={<RefreshCw size={13} />}
            >
              Refresh ETS
            </Button>
          </div>

          <KpiStrip
            columns={4}
            items={[
              {
                id: "routes",
                label: "30d Shift Routes",
                value: data.summary.routes30d,
                subtext: `${data.summary.atRiskRoutes} flagged at risk · ${data.summary.onTimeSlaPct}% on-time`,
                icon: <Activity size={16} color="var(--text-brand)" />,
                tone: "primary",
              },
              {
                id: "safety",
                label: "Employee Safety (Felt Safe)",
                value:
                  data.summary.feltSafePct != null ? `${data.summary.feltSafePct}%` : "—",
                subtext:
                  data.summary.avgRating != null
                    ? `${data.summary.avgRating}/5 ★ (${data.summary.feedbackCount} reviews)`
                    : "No feedback logged yet",
                icon: <ShieldCheck size={16} color="var(--color-success)" />,
                tone: "success",
              },
              {
                id: "queues",
                label: "Pending Employee Queues",
                value: data.summary.pendingRequestsTotal,
                subtext: `${data.pendingQueues.noShowReactivations.length} no-show · ${data.pendingQueues.addressRequests.length} address · ${data.pendingQueues.managerRequests.length} manager`,
                icon: <AlertTriangle size={16} color="var(--color-warning)" />,
                tone: "warning",
              },
              {
                id: "spend",
                label: "Custom vs Shift Spend",
                value: formatINR(data.summary.customSpendInr + data.summary.shiftSpendInr),
                subtext: `Shift ${formatINR(data.summary.shiftSpendInr)} · Custom ${formatINR(data.summary.customSpendInr)}`,
                icon: <Star size={16} color="var(--color-info)" />,
                tone: "info",
              },
            ]}
          />

          {/* Telemetry Health & Policy Audit */}
          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}
          >
            <div className="card p-4 flex flex-col gap-2.5 text-xs">
              <div className="font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-2">
                <Radio size={14} className="text-brand" />
                <span>24h Vehicle GPS &amp; Safety Telemetry</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">GPS Pings Recorded (24h):</span>
                <strong className="text-primary">{data.telemetryHealth.pings24h}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Average Route Speed:</span>
                <strong className="text-primary">{data.telemetryHealth.avgSpeedKph} km/h</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Overspeeding Events (&gt;80 km/h):</span>
                <strong
                  className={
                    data.telemetryHealth.overspeedAlerts > 0 ? "text-danger" : "text-success"
                  }
                >
                  {data.telemetryHealth.overspeedAlerts}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Low Device Battery Alerts (&lt;20%):</span>
                <strong
                  className={
                    data.telemetryHealth.lowBatteryPings > 0 ? "text-warning" : "text-success"
                  }
                >
                  {data.telemetryHealth.lowBatteryPings}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Last GPS Ping / Custom 30d:</span>
                <span className="text-primary font-medium tabular-nums">
                  {data.telemetryHealth.lastPingAt
                    ? new Date(data.telemetryHealth.lastPingAt).toLocaleString("en-IN")
                    : "None"}{" "}
                  · {data.summary.customBookings30d} custom
                </span>
              </div>
            </div>

            <div className="card p-4 flex flex-col gap-2.5 text-xs">
              <div className="font-bold uppercase text-muted flex items-center gap-1.5 border-b border-subtle pb-2">
                <Calendar size={14} className="text-brand" />
                <span>Active Tenant Policy &amp; Holidays</span>
              </div>
              {data.policy ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted">Policy Version:</span>
                    <strong className="text-brand">v{data.policy.version}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Cancel Cutoff / Max Ride:</span>
                    <span className="text-primary font-medium">
                      {data.policy.cancelCutoffHours}h · {data.policy.maxRideMinutes} min
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Night Safety Window:</span>
                    <span className="text-primary font-medium">
                      {data.policy.nightShiftStart} – {data.policy.nightShiftEnd}
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-muted">Using platform default ETS policy.</div>
              )}
              <div className="pt-1 border-t border-subtle text-muted flex flex-col gap-1">
                <div>
                  Configured Holidays: <strong className="text-primary">{data.holidays.length}</strong>
                </div>
                {data.holidays.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {data.holidays.slice(0, 8).map((h) => (
                      <span
                        key={h.id}
                        className="px-2 py-0.5 rounded-sm bg-card-elevated border border-subtle text-secondary tabular-nums"
                      >
                        {new Date(h.holidayDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} · {h.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Pending Request Queues & Safety Feedback */}
          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))" }}
          >
            <div className="card p-4 flex flex-col gap-2.5 text-xs">
              <div className="font-bold uppercase text-muted border-b border-subtle pb-2">
                Pending Employee Request Queues ({data.summary.pendingRequestsTotal})
              </div>
              {data.summary.pendingRequestsTotal === 0 ? (
                <div className="text-success flex items-center gap-1.5 py-2">
                  <CheckCircle2 size={14} /> Zero pending no-show, address, or manager requests.
                </div>
              ) : (
                <div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
                  {data.pendingQueues.noShowReactivations.map((req) => (
                    <div
                      key={req.id}
                      className="p-2.5 rounded-sm bg-card-elevated border border-subtle"
                    >
                      <div className="flex justify-between font-semibold text-primary">
                        <span>No-Show Unblock · {req.employee.fullName}</span>
                        <StatusBadge status="PENDING" size="sm" />
                      </div>
                      <div className="text-muted mt-1">{req.explanation}</div>
                    </div>
                  ))}
                  {data.pendingQueues.addressRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-2.5 rounded-sm bg-card-elevated border border-subtle"
                    >
                      <div className="flex justify-between font-semibold text-primary">
                        <span>
                          <MapPin size={11} className="inline mr-1" />
                          Address Change · {req.employee.fullName}
                        </span>
                        <StatusBadge status="PENDING" size="sm" />
                      </div>
                      <div className="text-muted mt-1">{req.proposedAddress}</div>
                    </div>
                  ))}
                  {data.pendingQueues.managerRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-2.5 rounded-sm bg-card-elevated border border-subtle"
                    >
                      <div className="flex justify-between font-semibold text-primary">
                        <span>
                          {req.type} · {req.employee.fullName}
                        </span>
                        <StatusBadge status="PENDING" size="sm" />
                      </div>
                      {req.reason && <div className="text-muted mt-1">{req.reason}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card p-4 flex flex-col gap-2.5 text-xs">
              <div className="font-bold uppercase text-muted border-b border-subtle pb-2">
                Employee Trip Feedback &amp; Safety Tags ({data.safetyFeedback.recent.length})
              </div>
              {data.safetyFeedback.topTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {data.safetyFeedback.topTags.map((t) => (
                    <span
                      key={t.tag}
                      className="badge badge-info"
                      style={{ fontSize: "0.7rem" }}
                    >
                      {t.tag} ({t.count})
                    </span>
                  ))}
                </div>
              )}
              {data.safetyFeedback.recent.length === 0 ? (
                <div className="text-muted py-2">No commuter trip feedback submitted yet.</div>
              ) : (
                <div className="flex flex-col gap-2 max-h-48 overflow-y-auto">
                  {data.safetyFeedback.recent.map((fb) => (
                    <div
                      key={fb.id}
                      className="p-2.5 rounded-sm bg-card-elevated border border-subtle"
                    >
                      <div className="flex justify-between items-center">
                        <strong className="text-primary">
                          {fb.rating}/5 ★ {fb.driverName ? `· ${fb.driverName}` : ""}
                        </strong>
                        {typeof fb.feltSafe === "boolean" && (
                          <StatusBadge
                            status={fb.feltSafe ? "ACTIVE" : "CRITICAL"}
                            label={fb.feltSafe ? "Felt Safe" : "Safety Flag"}
                            size="sm"
                          />
                        )}
                      </div>
                      {fb.comment && <div className="text-secondary mt-1">{fb.comment}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Routes Table */}
          <div className="card p-4 flex flex-col gap-2.5 text-xs">
            <div className="font-bold uppercase text-muted">
              Recent Shift Routes ({data.routes.length})
            </div>
            {data.routes.length === 0 ? (
              <div className="text-muted">No corporate routes scheduled in the last 30 days.</div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
                {data.routes.map((rt) => (
                  <div
                    key={rt.id}
                    className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 flex-wrap"
                  >
                    <div>
                      <span className="font-semibold text-primary">
                        {new Date(rt.shiftDate).toLocaleDateString("en-IN")} · {rt.shiftTime} (
                        {rt.direction})
                      </span>
                      <div className="text-muted">
                        {rt.vehicleCategory} · {rt.passengers} pax
                        {rt.driverName ? ` · ${rt.driverName} (${rt.vehiclePlate || ""})` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {rt.atRisk && <StatusBadge status="CRITICAL" label="At Risk" size="sm" />}
                      <StatusBadge status={rt.status} size="sm" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
