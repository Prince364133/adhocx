"use client";

import React, { Suspense, useEffect, useState, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Bell, CheckCheck, ExternalLink, X, Send, LogOut, ShieldAlert } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { ConfirmDialog } from "./common/ConfirmDialog";
import { adminApi, getApiBaseUrl, getStoredAdminUser } from "../lib/api/client";
import { InAppNotificationItem } from "../lib/api/types";

type HealthStatus = "checking" | "healthy" | "degraded" | "offline";

type HeaderProps = {
  title?: string;
  subtitle?: string;
};

const CONTEXT_LABELS: Record<string, string> = {
  driver: "Drivers",
  fleet: "Fleet",
  vendor: "Vendors",
  corporate: "Corporate",
};

const HeaderTitleText: React.FC<{ title?: string }> = ({ title }) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const context = searchParams.get("context");
  const contextPrefix = context && CONTEXT_LABELS[context] ? `${CONTEXT_LABELS[context]} · ` : "";

  const getSectionTitle = () => {
    if (title) return title;
    if (pathname.startsWith("/dashboard")) return "Marketplace Overview";
    if (pathname.startsWith("/analytics")) return "Platform Analytics";
    if (pathname.startsWith("/business-insights"))
      return `${contextPrefix}Business Insights`;
    if (pathname.startsWith("/notifications"))
      return "Push Notifications & Campaign Hub";
    if (pathname.startsWith("/verifications"))
      return `${contextPrefix}Verification Center`;
    if (pathname.startsWith("/drivers")) return "Drivers Directory";
    if (pathname.startsWith("/fleets")) return "Fleet Management";
    if (pathname.startsWith("/companies")) return "Corporate Clients";
    if (pathname.startsWith("/users")) return "Platform Users";
    if (pathname.startsWith("/vendors")) return "Corporate Vendors";
    if (pathname.startsWith("/safety/sos")) return "Emergency SOS";
    if (pathname.startsWith("/requirements")) return "Requirements & Sourcing";
    if (pathname.startsWith("/assignments")) return "Assignment Operations";
    if (pathname.startsWith("/trips")) return "Trips & Telemetry Tracking";
    if (pathname.startsWith("/coupons")) return "Coupons & Promotions";
    if (pathname.startsWith("/blogs")) return "Blog CMS Publisher";
    if (pathname.startsWith("/settlements"))
      return `${contextPrefix}Financial Settlements & Payouts`;
    if (pathname.startsWith("/finance"))
      return "Finance & Accounting Operations";
    if (pathname.startsWith("/reports"))
      return "Finance & Accounting Operations";
    if (pathname.startsWith("/feature-flags"))
      return "Feature Flags & Platform Controls";
    if (pathname.startsWith("/pricing")) return "Pricing Engine & Tariffs";
    if (pathname.startsWith("/audit")) return "Audit Logs & Compliance";
    if (pathname.startsWith("/disputes"))
      return `${contextPrefix}Support & Disputes`;
    if (pathname.startsWith("/support"))
      return `${contextPrefix}Support & Disputes`;
    return "Control Portal";
  };

  return <>{getSectionTitle()}</>;
};

export const Header: React.FC<HeaderProps> = ({ title, subtitle }) => {
  const router = useRouter();

  // Admin user & session state
  const [adminUser, setAdminUser] = useState<any>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Notification state
  const [notifications, setNotifications] = useState<InAppNotificationItem[]>(
    [],
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Live API health state
  const [healthStatus, setHealthStatus] = useState<HealthStatus>("checking");
  const [healthTooltip, setHealthTooltip] = useState(
    "Checking API health status...",
  );

  useEffect(() => {
    const user = getStoredAdminUser();
    if (user) {
      setAdminUser(user);
    }

    // Listen for user data updates (e.g., after session verification refreshes data)
    const handleUserUpdate = () => {
      const updatedUser = getStoredAdminUser();
      if (updatedUser) {
        setAdminUser(updatedUser);
      }
    };

    window.addEventListener("adminUserUpdated", handleUserUpdate);
    return () => {
      window.removeEventListener("adminUserUpdated", handleUserUpdate);
    };
  }, []);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await adminApi.logoutAdmin();
    } finally {
      router.replace("/login");
    }
  };

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let intervalId: number | null = null;

    async function loadNotifications() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const data = await adminApi.getInAppNotifications({ limit: 8 });
        if (!active) return;
        if (data && Array.isArray(data.notifications)) {
          setNotifications(data.notifications);
          setUnreadCount(data.unreadCount || 0);
        }
      } catch {
        // Graceful fallback in dev mode if notifications endpoint is pending
      } finally {
        inFlight = false;
      }
    }

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      if (!active || document.hidden) return;
      intervalId = window.setInterval(() => {
        if (!document.hidden) {
          void loadNotifications();
        }
      }, 20_000);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        void loadNotifications();
        startPolling();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (!document.hidden) {
      void loadNotifications();
      startPolling();
    }

    return () => {
      active = false;
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let activeController: AbortController | null = null;
    let activeTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let intervalId: number | null = null;

    async function checkApiHealth() {
      if (!active || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      activeController = controller;
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      activeTimeoutId = timeoutId;

      try {
        const res = await fetch(`${getApiBaseUrl()}/health`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!active || activeController !== controller) return;
        if (!res.ok) {
          setHealthStatus("offline");
          setHealthTooltip(`API health check failed (HTTP ${res.status})`);
          return;
        }
        const json = await res.json().catch(() => null);
        if (!active || activeController !== controller) return;
        const report = json?.data ?? json;
        const status = String(report?.status ?? "").toUpperCase();
        const dbStatus = report?.components?.database?.status;
        const redisStatus = report?.components?.redis?.status;
        const details =
          dbStatus || redisStatus
            ? ` (DB: ${dbStatus ?? "UNKNOWN"}, Redis: ${redisStatus ?? "UNKNOWN"})`
            : "";

        if (status === "OK" || status === "UP" || status === "HEALTHY") {
          setHealthStatus("healthy");
          setHealthTooltip(`API Healthy${details}`);
        } else if (status === "DEGRADED") {
          setHealthStatus("degraded");
          setHealthTooltip(`API Degraded${details}`);
        } else {
          setHealthStatus("offline");
          setHealthTooltip(`API Offline${details}`);
        }
      } catch {
        if (!active || activeController !== controller) return;
        setHealthStatus("offline");
        setHealthTooltip("API Offline — unable to reach /health endpoint");
      } finally {
        clearTimeout(timeoutId);
        if (activeTimeoutId === timeoutId) activeTimeoutId = null;
        if (activeController === controller) activeController = null;
        inFlight = false;
      }
    }

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      if (!active || document.hidden) return;
      intervalId = window.setInterval(() => {
        if (!document.hidden) {
          void checkApiHealth();
        }
      }, 30_000);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        void checkApiHealth();
        startPolling();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (!document.hidden) {
      void checkApiHealth();
      startPolling();
    }

    return () => {
      active = false;
      stopPolling();
      if (activeTimeoutId !== null) {
        clearTimeout(activeTimeoutId);
        activeTimeoutId = null;
      }
      activeController?.abort();
      activeController = null;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function handleMarkRead(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await adminApi.markInAppNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {}
  }

  async function handleMarkAllRead() {
    setLoading(true);
    try {
      await adminApi.markAllInAppNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
    } finally {
      setLoading(false);
    }
  }

  function handleNotificationClick(n: InAppNotificationItem) {
    if (!n.isRead) {
      adminApi.markInAppNotificationRead(n.id).catch(() => {});
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === n.id ? { ...item, isRead: true } : item,
        ),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }

    if (n.data?.actionUrl || n.data?.route) {
      const target = n.data.actionUrl || n.data.route;
      if (target.startsWith("http")) {
        window.open(target, "_blank");
      } else {
        router.push(target);
      }
      setIsOpen(false);
    }
  }

  return (
    <header className="admin-header relative">
      <div className="flex items-center gap-3">
        <div>
          <h2
            className={"admin-static-e0d4ae66dc text-title-md font-bold text-primary m-0"}

          >
            <Suspense fallback={<>{title || "Control Portal"}</>}>
              <HeaderTitleText title={title} />
            </Suspense>
          </h2>
          {subtitle && (
            <p
              className={"admin-static-9012b138b1 text-caption text-muted"}

            >
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Link
          href="/safety/sos"
          title="Emergency SOS Desk (P0)"
          className={"admin-static-721aa78ccb inline-flex items-center gap-1 rounded-md border px-2 font-bold no-underline"}

        >
          <ShieldAlert size={13} />
          <span>SOS</span>
        </Link>

        {/* Notification Bell Dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className={"admin-static-a8e75ad08f relative flex items-center justify-center rounded-md border cursor-pointer"}
            style={{background: isOpen
                ? "var(--brand-primary-subtle)"
                : "var(--bg-surface-elevated)", color: isOpen ? "var(--text-brand)" : "var(--text-secondary)"}}
            title="Notification Center"
          >
            <Bell size={14} />
            {unreadCount > 0 && (
              <span
                className={"admin-static-f2c17c3aaf absolute font-extrabold flex items-center justify-center"}

              >
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>

          {/* Notification Popover Dropdown */}
          {isOpen && (
            <div
              className={"admin-static-5fdf391b8d animate-dropdown absolute right-0 bg-surface border rounded-xl shadow-elevated flex flex-col overflow-hidden"}

            >
              {/* Header */}
              <div
                className={"admin-static-3105550eab border-b flex items-center justify-between bg-surface-elevated"}

              >
                <div className="flex items-center gap-2">
                  <Bell size={16} color="var(--text-brand)" />
                  <span
                    className={"admin-static-1722f7ad95 font-bold text-primary"}

                  >
                    Notifications
                  </span>
                  {unreadCount > 0 && (
                    <span
                      className={"admin-static-a648ccbd31 text-caption font-bold rounded-full bg-brand-subtle text-brand"}

                    >
                      {unreadCount} unread
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-compact">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      disabled={loading}
                      className={"admin-static-09f0246bd5 bg-transparent border-0 text-brand text-sm font-semibold cursor-pointer flex items-center gap-1 rounded-sm"}

                    >
                      <CheckCheck size={14} />
                      Mark all read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className={"admin-static-8a6cc9fa27 bg-transparent border-0 text-muted cursor-pointer"}

                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Feed List */}
              <div className={"admin-static-cfbb21c8cd overflow-y-auto"} >
                {notifications.length === 0 ? (
                  <div className="py-10 px-4 text-center text-muted">
                    <Bell
                      size={32}
                      className="admin-static-1e9fca78d8"
                    />
                    <p className="text-body font-medium m-0">
                      No notifications yet
                    </p>
                    <p className="text-sm mt-1 mr-0 mb-0 ml-0">
                      Real-time updates and dispatched alerts will appear here.
                    </p>
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => handleNotificationClick(n)}
                      className={"admin-static-87c46874de border-b cursor-pointer flex gap-3 items-start"}
                      style={{background: n.isRead
                          ? "transparent"
                          : "rgba(var(--brand-indigo-rgb), 0.06)"}}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.background =
                          "var(--bg-surface-elevated)")
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.background = n.isRead
                          ? "transparent"
                          : "rgba(var(--brand-indigo-rgb), 0.06)")
                      }
                    >
                      {/* Status Dot */}
                      <div className="mt-1">
                        {!n.isRead ? (
                          <div
                            className={"admin-static-d329d30301 rounded-full bg-brand"}

                          />
                        ) : (
                          <div
                            className={"admin-static-18e8a2a041 rounded-full"}

                          />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-body-md text-primary overflow-hidden text-ellipsis whitespace-nowrap"
                            style={{ fontWeight: n.isRead ? 600 : 700 }}
                          >
                            {n.title}
                          </span>
                          <span className="text-micro text-muted flex-shrink-0">
                            {n.createdAt
                              ? new Date(n.createdAt).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : ""}
                          </span>
                        </div>

                        <p
                          className={"admin-static-e838da691d text-sm text-secondary mt-1 mr-0 mb-0 ml-0"}

                        >
                          {n.body}
                        </p>

                        {(n.data?.route || n.data?.actionUrl) && (
                          <div className="inline-flex items-center gap-1 text-caption text-brand font-semibold mt-tight">
                            <span>Open</span>
                            <ExternalLink size={10} />
                          </div>
                        )}
                      </div>

                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={(e) => handleMarkRead(n.id, e)}
                          title="Mark as read"
                          className={"admin-static-8a6cc9fa27 bg-transparent border-0 text-muted cursor-pointer"}

                        >
                          <CheckCheck size={14} />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Footer */}
              <div
                className={"admin-static-4987e28388 border-t bg-surface-elevated flex items-center justify-between"}

              >
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    router.push("/notifications");
                  }}
                  className="bg-transparent border-0 text-brand text-sm font-bold cursor-pointer flex items-center gap-tight"
                >
                  <Send size={12} />
                  <span>Open Push Campaign Hub</span>
                </button>

                <span className="text-micro text-muted">
                  API:{" "}
                  {healthStatus === "healthy"
                    ? "Healthy"
                    : healthStatus === "degraded"
                      ? "Degraded"
                      : healthStatus === "offline"
                        ? "Offline"
                        : "Checking..."}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Theme Switcher */}
        <ThemeToggle />

        {/* Live API Health Status */}
        <div
          className={"admin-static-3e43a68088 " + (`admin-header-status inline-flex items-center gap-tight rounded-full text-micro font-semibold ${
            healthStatus === "healthy"
              ? "bg-success-subtle text-success"
              : healthStatus === "offline"
                ? "bg-danger-subtle text-danger"
                : ""
          }`)}
          style={{border:
              healthStatus === "healthy"
                ? "1px solid var(--color-success-border)"
                : healthStatus === "degraded"
                  ? "1px solid var(--color-warning)"
                  : healthStatus === "offline"
                    ? "1px solid var(--color-danger-border)"
                    : "1px solid var(--border-light)", background:
              healthStatus === "degraded"
                ? "rgba(245, 158, 11, 0.14)"
                : healthStatus === "checking"
                  ? "var(--bg-surface-elevated)"
                  : undefined, color:
              healthStatus === "degraded"
                ? "var(--color-warning)"
                : healthStatus === "checking"
                  ? "var(--text-muted)"
                  : undefined}}
          title={healthTooltip}
        >
          <span
            className={"admin-static-f06f8ef56f " + (healthStatus === "healthy" ? "pulse-dot success" : "rounded-full")}
            style={{background:
                healthStatus === "degraded"
                  ? "var(--color-warning)"
                  : healthStatus === "offline"
                    ? "var(--color-danger)"
                    : healthStatus === "checking"
                      ? "var(--text-muted)"
                      : undefined}}
          />
          <span>
            {healthStatus === "healthy"
              ? "Healthy"
              : healthStatus === "degraded"
                ? "Degraded"
                : healthStatus === "offline"
                  ? "Offline"
                  : "Checking..."}
          </span>
        </div>

        {/* Admin Profile & Logout */}
        <div
          className={"admin-static-37dff984a7 admin-header-profile flex items-center gap-2 border-l"}

        >
          <div
            className={"admin-static-1edb0b5d67 flex flex-col items-end"}

          >
            <span className="font-semibold text-primary">
              {adminUser?.fullName || "Administrator"}
            </span>
            {(adminUser?.email || adminUser?.phone) && (
              <span
                className={"admin-static-9d17cdbdf4 text-brand font-semibold"}

              >
                {adminUser.email || adminUser.phone}
              </span>
            )}
          </div>

          <button
            type="button"
            id="admin-header-logout-btn"
            onClick={() => setShowLogoutConfirm(true)}
            disabled={isLoggingOut}
            title="Sign Out of Admin Control Portal"
            className={"admin-static-1d732428f7 inline-flex items-center justify-center rounded-md bg-danger-subtle text-danger text-label font-semibold"}
            style={{cursor: isLoggingOut ? "not-allowed" : "pointer"}}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--color-danger)";
              e.currentTarget.style.color = "#ffffff";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "var(--color-danger-bg)";
              e.currentTarget.style.color = "var(--color-danger)";
            }}
          >
            <LogOut size={12} />
            <span>{isLoggingOut ? "Signing Out..." : "Log Out"}</span>
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        onConfirm={handleLogout}
        title="Sign Out of AdhocX Admin?"
        description="You will be signed out of the current administrative session and redirected to the login screen."
        confirmLabel="Sign Out"
        variant="danger"
        isLoading={isLoggingOut}
      />
    </header>
  );
};
