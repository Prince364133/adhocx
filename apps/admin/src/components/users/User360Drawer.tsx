"use client";

import React, { useEffect, useState } from "react";
import {
  Bell,
  Clock,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Ticket,
} from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { UserProfileDetail } from "../../lib/api/types";
import {
  Button,
  Card,
  Drawer,
  FeedbackBanner,
  KpiStrip,
  StatusBadge,
} from "../common";

interface User360DrawerProps {
  userId: string | null;
  onClose: () => void;
}

export const User360Drawer: React.FC<User360DrawerProps> = ({
  userId,
  onClose,
}) => {
  const [profile, setProfile] = useState<UserProfileDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    adminApi
      .getUserDetails(userId)
      .then((res) => {
        if (!cancelled) setProfile(res);
      })
      .catch((err: any) => {
        if (!cancelled)
          setError(err?.message || "Failed to load user 360° telemetry.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const notif = profile?.notificationStats;
  const readPct =
    notif && notif.total > 0
      ? Math.round((notif.read / notif.total) * 100)
      : 0;
  const ctrPct =
    notif && notif.total > 0
      ? Math.round((notif.clicked / notif.total) * 100)
      : 0;

  return (
    <Drawer
      isOpen={!!userId}
      onClose={onClose}
      title={profile ? `${profile.fullName} — User 360°` : "User 360° Profile"}
      subtitle={
        profile
          ? `${profile.role} · ${profile.phone || profile.email}`
          : "Loading device, notification, coupon, and login telemetry..."
      }
      width="740px"
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close 360° Inspector
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {loading && (
          <div className="flex items-center gap-2 text-sm text-secondary py-6">
            <RefreshCw size={15} className="animate-spin text-brand" />
            <span>Loading User 360° profile telemetry...</span>
          </div>
        )}

        {error && (
          <FeedbackBanner
            type="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        )}

        {profile && !loading && (
          <>
            {/* Identity & Security Telemetry */}
            <Card padding="md">
              <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge status={profile.role} size="sm" />
                  <StatusBadge status={profile.status} size="sm" />
                  {profile.mustChangePassword && (
                    <StatusBadge status="WARNING" label="Password Reset Required" size="sm" />
                  )}
                  {profile.acquisitionChannel && (
                    <StatusBadge
                      status="INFO"
                      label={`Channel: ${profile.acquisitionChannel}`}
                      size="sm"
                    />
                  )}
                </div>
                <span className="text-xs text-mono text-muted">
                  ID: {profile.id}
                </span>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
                  gap: "0.75rem",
                }}
              >
                <div>
                  <div className="text-xs text-muted">Last Login</div>
                  <div className="text-sm font-semibold text-primary mt-0.5 tabular-nums">
                    {profile.lastLoginAt
                      ? new Date(profile.lastLoginAt).toLocaleString("en-IN")
                      : "Not tracked yet"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Last Active</div>
                  <div className="text-sm font-semibold text-primary mt-0.5 tabular-nums">
                    {profile.lastActiveAt
                      ? new Date(profile.lastActiveAt).toLocaleString("en-IN")
                      : "Not tracked yet"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Corporate Tenant / Office</div>
                  <div className="text-sm font-semibold text-primary mt-0.5">
                    {profile.corporateTenantName || "Direct"}
                    {profile.corporateOfficeName
                      ? ` · ${profile.corporateOfficeName}`
                      : ""}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Location</div>
                  <div className="text-sm font-semibold text-primary mt-0.5">
                    {profile.city !== "Not Available"
                      ? `${profile.city}, ${profile.state}`
                      : profile.address}
                  </div>
                </div>
              </div>
            </Card>

            <KpiStrip
              columns={4}
              items={[
                {
                  label: "Total Orders",
                  value: profile.totalOrders,
                  subtext: `${profile.completedOrders} completed`,
                  tone: "primary",
                },
                {
                  label: "Total Spend",
                  value: `₹${Number(profile.totalAmountSpent || 0).toLocaleString("en-IN")}`,
                  subtext: `${profile.cancelledOrders} cancelled`,
                  tone: "success",
                },
                {
                  label: "Registered Devices",
                  value: profile.devices?.length ?? 0,
                  subtext: `${profile.devices?.filter((d) => d.isActive).length ?? 0} active FCM`,
                  tone: "info",
                  icon: <Smartphone size={14} />,
                },
                {
                  label: "Notification CTR",
                  value: `${ctrPct}%`,
                  subtext: `${readPct}% read (${notif?.read ?? 0}/${notif?.total ?? 0})`,
                  tone: "violet",
                  icon: <Bell size={14} />,
                },
              ]}
            />

            {/* Device Tokens */}
            <Card padding="md">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-sm font-bold text-primary">
                  <Smartphone size={15} className="text-brand" />
                  <span>Registered Devices & App Versions</span>
                </div>
                <span className="text-xs text-muted tabular-nums">
                  {profile.devices?.length ?? 0} token(s)
                </span>
              </div>
              {profile.devices && profile.devices.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Platform</th>
                        <th>Model</th>
                        <th>App Version</th>
                        <th>Status</th>
                        <th>Last Active</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profile.devices.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <StatusBadge status={d.platform} size="sm" />
                          </td>
                          <td className="text-sm text-primary">
                            {d.deviceModel || "—"}
                          </td>
                          <td className="text-mono text-xs text-secondary tabular-nums">
                            {d.appVersion || "—"}
                          </td>
                          <td>
                            <StatusBadge
                              status={d.isActive ? "ACTIVE" : "INACTIVE"}
                              size="sm"
                            />
                          </td>
                          <td className="text-xs text-muted tabular-nums">
                            {d.lastActiveAt
                              ? new Date(d.lastActiveAt).toLocaleString("en-IN")
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-sm text-muted py-2">
                  No FCM device tokens registered for this user.
                </div>
              )}
            </Card>

            {/* Coupons & Disputes */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                gap: "0.9rem",
              }}
            >
              <Card padding="md">
                <div className="flex items-center gap-2 text-sm font-bold text-primary mb-2">
                  <Ticket size={15} className="text-brand" />
                  <span>Coupons Redeemed ({profile.couponsRedeemed?.length ?? 0})</span>
                </div>
                {profile.couponsRedeemed && profile.couponsRedeemed.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {profile.couponsRedeemed.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between text-xs border-b border-subtle pb-1.5"
                      >
                        <div>
                          <span className="font-bold text-brand text-mono">
                            {c.code}
                          </span>
                          {c.description && (
                            <div className="text-muted">{c.description}</div>
                          )}
                        </div>
                        <span className="font-semibold text-success tabular-nums">
                          -₹{Number(c.discountAmount || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-muted">No coupon redemptions yet.</div>
                )}
              </Card>

              <Card padding="md">
                <div className="flex items-center gap-2 text-sm font-bold text-primary mb-2">
                  <ShieldAlert size={15} className="text-warning" />
                  <span>
                    Disputes ({profile.disputesSummary?.filedCount ?? 0} filed ·{" "}
                    {profile.disputesSummary?.againstCount ?? 0} against)
                  </span>
                </div>
                {profile.disputesSummary?.recent?.length ? (
                  <div className="flex flex-col gap-2">
                    {profile.disputesSummary.recent.map((disp) => (
                      <div
                        key={disp.id}
                        className="flex items-center justify-between gap-2 text-xs border-b border-subtle pb-1.5"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-primary">
                            {disp.category} ({disp.role})
                          </div>
                          {disp.description && (
                            <div className="text-muted truncate">
                              {disp.description}
                            </div>
                          )}
                        </div>
                        <StatusBadge status={disp.status} size="sm" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-muted">Clean dispute record.</div>
                )}
              </Card>
            </div>

            {/* Login Attempts & Audit Events */}
            <Card padding="md">
              <div className="flex items-center gap-2 text-sm font-bold text-primary mb-2">
                <KeyRound size={15} className="text-brand" />
                <span>Recent Login Attempts & Security Activity</span>
              </div>
              {profile.recentLoginAttempts &&
              profile.recentLoginAttempts.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {profile.recentLoginAttempts.map((la) => (
                    <div
                      key={la.id}
                      className="flex items-center justify-between text-xs border-b border-subtle pb-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <StatusBadge
                          status={la.success ? "SUCCESS" : "FAILED"}
                          label={la.success ? "SUCCESS" : "FAILED"}
                          size="sm"
                        />
                        <span className="font-semibold text-primary">
                          {la.channel}
                        </span>
                        {la.failureReason && (
                          <span className="text-danger">{la.failureReason}</span>
                        )}
                      </div>
                      <span className="text-muted text-mono tabular-nums">
                        {la.ipAddress || "—"} ·{" "}
                        {la.createdAt
                          ? new Date(la.createdAt).toLocaleString("en-IN")
                          : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-muted">
                  No recent login attempts recorded yet.
                </div>
              )}

              {profile.activityLogs?.length > 0 && (
                <div className="mt-3 pt-3 border-t border-subtle">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-secondary mb-2">
                    <Clock size={13} />
                    <span>Audit Activity ({profile.activityLogs.length})</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {profile.activityLogs.slice(0, 6).map((act) => (
                      <div
                        key={act.id}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="text-primary font-medium">
                          {act.action} ({act.entityName})
                        </span>
                        <span className="text-muted tabular-nums">
                          {new Date(act.timestamp).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </Drawer>
  );
};
