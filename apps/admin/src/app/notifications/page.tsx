"use client";

import React, {
  useEffect,
  useState,
  useMemo,
  useCallback,
  useRef,
} from "react";
import {
  Send,
  Smartphone,
  CheckCircle2,
  XCircle,
  Radio,
  Users,
  Car,
  Building2,
  RefreshCw,
  Search,
  Eye,
  X,
  Layers,
  Calendar,
  UserCheck,
  Plus,
  Check,
  Briefcase,
  Globe,
  Compass,
  Clock3,
  type LucideIcon,
} from "lucide-react";
import { adminApi } from "../../lib/api/client";
import {
  NotificationCampaignItem,
  NotificationMetrics,
  AudienceFilter,
  BroadcastPushPayload,
  TestPushPayload,
  AudienceEstimateResult,
  NotificationBroadcastProgress,
  NotificationBroadcastProgressRecipient,
  NotificationCampaignRecipient,
  NotificationCampaignRecipientResponse,
  UserListItem,
} from "../../lib/api/types";
import {
  PageHeader,
  KpiStrip,
  Button,
  Card,
  DataTable,
  Column,
  ConfirmDialog,
  FeedbackBanner,
  Modal,
  Input,
  Textarea,
  StatusBadge,
} from "../../components/common";
import { NotificationDeliveryModal } from "../../components/notifications/NotificationDeliveryModal";

type AudienceMode = "ALL" | "DRIVER" | "VENDOR" | "EMPLOYEE" | "SPECIFIC";
type DevicePlatformFilter = "ALL" | "ANDROID" | "IOS" | "WEB";
type DeliveryStatusKey =
  "SENT" | "PENDING" | "PARTIAL" | "DELIVERED" | "FAILED";

const PAGE_SIZE = 10;

const AUDIENCE_OPTIONS: Array<{
  id: AudienceMode;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    id: "ALL",
    label: "All Users",
    description: "All active users, drivers, vendors & staff",
    icon: Users,
  },
  {
    id: "DRIVER",
    label: "Drivers Only",
    description: "Registered fleet drivers",
    icon: Car,
  },
  {
    id: "VENDOR",
    label: "Vendors Only",
    description: "Corporate & transport vendors",
    icon: Building2,
  },
  {
    id: "EMPLOYEE",
    label: "Corporate & Employees",
    description: "Corporate employees, managers & riders",
    icon: Briefcase,
  },
  {
    id: "SPECIFIC",
    label: "Specific Users",
    description: "Select specific users or phone numbers",
    icon: UserCheck,
  },
];

const DEVICE_PLATFORM_OPTIONS: Array<{
  id: DevicePlatformFilter;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    id: "ALL",
    label: "All Devices",
    description: "Android, iOS & Web portals",
    icon: Layers,
  },
  {
    id: "ANDROID",
    label: "Android App",
    description: "Fleet & driver Android devices",
    icon: Smartphone,
  },
  {
    id: "IOS",
    label: "iOS App",
    description: "Apple iPhone & iPad devices",
    icon: Compass,
  },
  {
    id: "WEB",
    label: "Web Portal",
    description: "Desktop & browser portals",
    icon: Globe,
  },
];

function getCampaignDeliveryStatus(
  c: NotificationCampaignItem,
): DeliveryStatusKey {
  if (c.recipientTrackingEnabled && c.recipientCounts) {
    const { delivered, failed, pending } = c.recipientCounts;
    if (pending > 0 && (delivered > 0 || failed > 0)) return "PARTIAL";
    if (pending > 0) return "PENDING";
    if (delivered > 0 && failed > 0) return "PARTIAL";
    if (delivered > 0) return "DELIVERED";
    if (failed > 0) return "FAILED";
    const status = (c.status || "").toUpperCase();
    return status === "PENDING" || status === "FAILED" || status === "PARTIAL"
      ? status
      : "SENT";
  }

  const status = (c.status || "").toUpperCase();
  if (
    status === "FAILED" ||
    status === "PENDING" ||
    status === "PARTIAL" ||
    status === "DELIVERED"
  ) {
    return status;
  }
  return "SENT";
}

function getRecipientCount(c: NotificationCampaignItem): number {
  if (c.recipientTrackingEnabled && c.recipientCounts) {
    return c.recipientCounts.sent;
  }
  if (typeof c.totalTargeted === "number" && c.totalTargeted > 0) {
    return c.totalTargeted;
  }
  return (c.successCount || 0) + (c.failureCount || 0);
}

function getCampaignAudienceSearchValues(c: NotificationCampaignItem): string[] {
  const phones = c.targetFilter?.phones ?? [];
  const userIds = c.targetFilter?.userIds ?? [];
  if (phones.length > 0 || userIds.length > 0) {
    return ["Specific Users", ...phones, ...userIds];
  }

  const role = (c.targetRole || c.targetFilter?.role || "ALL").toUpperCase();
  if (role === "DRIVER") return ["Drivers Only", role];
  if (role === "VENDOR") return ["Vendors Only", role];
  return ["All Users", role];
}

function formatDate(isoString?: string): string {
  if (!isoString) return "—";
  try {
    return new Date(isoString).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoString;
  }
}

async function fetchAllCampaigns() {
  const pageSize = 100;
  const firstPage = await adminApi.getNotificationCampaigns(1, pageSize);
  const campaigns = [...firstPage.campaigns];
  const pageCount = Math.ceil(firstPage.total / pageSize);

  for (let page = 2; page <= pageCount; page++) {
    const result = await adminApi.getNotificationCampaigns(page, pageSize);
    campaigns.push(...result.campaigns);
  }

  if (campaigns.length < firstPage.total) {
    throw new Error("Campaign history returned fewer records than expected.");
  }

  return { campaigns, total: firstPage.total };
}

export default function NotificationsPage() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const broadcastInFlightRef = useRef(false);
  const broadcastProgressPhaseRef =
    useRef<NotificationBroadcastProgress["phase"] | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [alert, setAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Metrics & Campaigns
  const [metrics, setMetrics] = useState<NotificationMetrics>({
    totalSent: 0,
    totalDelivered: 0,
    totalFailed: 0,
    totalPending: 0,
    totalCampaigns: 0,
    activeDevicesCount: 0,
    devicesByPlatform: { android: 0, ios: 0, web: 0 },
    deliverySuccessRate: 0,
    inAppNotificationsCount: 0,
  });
  const [campaigns, setCampaigns] = useState<NotificationCampaignItem[]>([]);
  const [totalCampaignsCount, setTotalCampaignsCount] = useState(0);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Create Notification Form
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");

  // Audience Selection
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("ALL");
  const [devicePlatform, setDevicePlatform] = useState<DevicePlatformFilter>("ALL");
  const [selectedUsers, setSelectedUsers] = useState<UserListItem[]>([]);
  const [manualPhones, setManualPhones] = useState<string[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [availableUsers, setAvailableUsers] = useState<UserListItem[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Audience Estimate
  const [audienceEstimate, setAudienceEstimate] =
    useState<AudienceEstimateResult>({
      matchingUsers: 0,
      matchingDevices: 0,
      platformBreakdown: { android: 0, ios: 0, web: 0 },
    });

  // Campaign History Filters & Pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | DeliveryStatusKey>(
    "ALL",
  );
  const [currentPage, setCurrentPage] = useState(1);

  // Modals
  const [isConfirmBroadcastOpen, setIsConfirmBroadcastOpen] = useState(false);
  const [isBroadcastProgressOpen, setIsBroadcastProgressOpen] =
    useState(false);
  const [broadcastOperationId, setBroadcastOperationId] = useState<
    string | null
  >(null);
  const [broadcastProgress, setBroadcastProgress] =
    useState<NotificationBroadcastProgress | null>(null);
  const [broadcastProgressError, setBroadcastProgressError] = useState<
    string | null
  >(null);
  const [broadcastProgressSearch, setBroadcastProgressSearch] = useState("");
  const [recentProgressByCampaignId, setRecentProgressByCampaignId] = useState<
    Record<string, string>
  >({});
  const [selectedCampaignLiveProgress, setSelectedCampaignLiveProgress] =
    useState<NotificationBroadcastProgress | null>(null);
  const [selectedCampaignProgressError, setSelectedCampaignProgressError] =
    useState<string | null>(null);
  const [isTestPushOpen, setIsTestPushOpen] = useState(false);
  const [testPhoneOrToken, setTestPhoneOrToken] = useState("");
  const [testTitle, setTestTitle] = useState("");
  const [testBody, setTestBody] = useState("");
  const [testImageUrl, setTestImageUrl] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [selectedCampaign, setSelectedCampaign] =
    useState<NotificationCampaignItem | null>(null);
  const [recipientDetails, setRecipientDetails] =
    useState<NotificationCampaignRecipientResponse | null>(null);
  const [loadingRecipientDetails, setLoadingRecipientDetails] = useState(false);
  const [recipientDetailsError, setRecipientDetailsError] = useState<
    string | null
  >(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [metricsResult, campaignResult] = await Promise.allSettled([
        adminApi.getNotificationMetrics(),
        fetchAllCampaigns(),
      ]);

      if (metricsResult.status === "fulfilled") {
        setMetrics(metricsResult.value);
        setMetricsError(null);
      } else {
        setMetricsError(
          metricsResult.reason instanceof Error
            ? metricsResult.reason.message
            : "Unable to load notification metrics.",
        );
      }

      if (campaignResult.status === "fulfilled") {
        setCampaigns(campaignResult.value.campaigns);
        setTotalCampaignsCount(campaignResult.value.total);
        setHistoryError(null);
      } else {
        setHistoryError(
          campaignResult.reason instanceof Error
            ? campaignResult.reason.message
            : "Unable to load campaign history.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    broadcastProgressPhaseRef.current = broadcastProgress?.phase ?? null;
  }, [broadcastProgress]);

  useEffect(() => {
    if (!isBroadcastProgressOpen || !broadcastOperationId) return;

    let active = true;
    let requestInFlight = false;
    const refreshProgress = async () => {
      if (
        requestInFlight ||
        broadcastProgressPhaseRef.current === "COMPLETED" ||
        broadcastProgressPhaseRef.current === "FAILED"
      ) {
        return;
      }

      requestInFlight = true;
      try {
        const progress =
          await adminApi.getNotificationBroadcastProgress(
            broadcastOperationId,
          );
        if (active) {
          setBroadcastProgress(progress);
          setBroadcastProgressError(null);
        }
      } catch (error) {
        if (active) {
          setBroadcastProgressError(
            error instanceof Error
              ? error.message
              : "Live notification progress could not be loaded.",
          );
        }
      } finally {
        requestInFlight = false;
      }
    };

    void refreshProgress();
    const timer = setInterval(() => void refreshProgress(), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [broadcastOperationId, isBroadcastProgressOpen]);

  const selectedCampaignId = selectedCampaign?.id;
  useEffect(() => {
    if (!selectedCampaignId) {
      setRecipientDetails(null);
      setRecipientDetailsError(null);
      setLoadingRecipientDetails(false);
      return;
    }

    let active = true;
    setRecipientDetails(null);
    setRecipientDetailsError(null);
    setLoadingRecipientDetails(true);
    adminApi
      .getNotificationCampaignRecipients(selectedCampaignId)
      .then((details) => {
        if (active) setRecipientDetails(details);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setRecipientDetailsError(
          error instanceof Error
            ? error.message
            : "Unable to load recipient delivery details.",
        );
      })
      .finally(() => {
        if (active) setLoadingRecipientDetails(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCampaignId]);

  const selectedCampaignProgressId = selectedCampaignId
    ? recentProgressByCampaignId[selectedCampaignId]
    : undefined;
  useEffect(() => {
    if (!selectedCampaignId || !selectedCampaignProgressId) {
      setSelectedCampaignLiveProgress(null);
      setSelectedCampaignProgressError(null);
      return;
    }

    let active = true;
    setSelectedCampaignLiveProgress(null);
    setSelectedCampaignProgressError(null);
    adminApi
      .getNotificationBroadcastProgress(selectedCampaignProgressId)
      .then((progress) => {
        if (active) setSelectedCampaignLiveProgress(progress);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setSelectedCampaignProgressError(
          error instanceof Error
            ? error.message
            : "Live recipient/device details could not be loaded.",
        );
      });

    return () => {
      active = false;
    };
  }, [selectedCampaignId, selectedCampaignProgressId]);

  // Keep selected user IDs and manually entered phones as separate filter inputs.
  const activeAudienceFilter = useMemo<AudienceFilter | null>(() => {
    const platformFilter = devicePlatform !== "ALL" ? devicePlatform : undefined;

    if (audienceMode !== "SPECIFIC") {
      return {
        role: audienceMode,
        ...(platformFilter ? { platform: platformFilter } : {}),
      };
    }

    if (selectedUsers.length === 0 && manualPhones.length === 0) {
      return null;
    }

    if (manualPhones.length === 0) {
      return {
        role: "ALL",
        userIds: selectedUsers.map((u) => u.id),
        ...(platformFilter ? { platform: platformFilter } : {}),
      };
    }

    const phonesFromSelected = selectedUsers
      .map((u) => u.phone)
      .filter((p): p is string => Boolean(p && p !== "Not Available"));

    const allPhones = Array.from(
      new Set([...phonesFromSelected, ...manualPhones]),
    );
    if (allPhones.length > 0) {
      return {
        role: "ALL",
        phones: allPhones,
        ...(platformFilter ? { platform: platformFilter } : {}),
      };
    }

    return {
      role: "ALL",
      userIds: selectedUsers.map((u) => u.id),
      ...(platformFilter ? { platform: platformFilter } : {}),
    };
  }, [audienceMode, devicePlatform, selectedUsers, manualPhones]);

  // Re-estimate audience reach when target changes
  useEffect(() => {
    if (!activeAudienceFilter) {
      setAudienceEstimate({
        matchingUsers: 0,
        matchingDevices: 0,
        platformBreakdown: { android: 0, ios: 0, web: 0 },
      });
      setEstimating(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setEstimating(true);
      try {
        const res = await adminApi
          .estimateNotificationAudience(activeAudienceFilter)
          .catch(() => null);
        if (!cancelled && res && typeof res.matchingUsers === "number") {
          setAudienceEstimate(res);
        }
      } finally {
        if (!cancelled) setEstimating(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeAudienceFilter]);

  // Load searchable users when Specific Users mode is active
  useEffect(() => {
    if (audienceMode !== "SPECIFIC") return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingUsers(true);
      try {
        const list = await adminApi
          .getUsers({
            status: "ACTIVE",
            search: userSearchQuery.trim() || undefined,
            limit: 20,
          })
          .catch(() => [] as UserListItem[]);
        if (!cancelled) {
          setAvailableUsers(Array.isArray(list) ? list : []);
        }
      } finally {
        if (!cancelled) setLoadingUsers(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [audienceMode, userSearchQuery]);

  // Campaign Overview metrics
  const overviewStats = useMemo(() => {
    const trackedRecipientCounts = campaigns.reduce(
      (acc, campaign) => {
        const counts = campaign.recipientCounts;
        if (!campaign.recipientTrackingEnabled || !counts) return acc;
        acc.sent += counts.sent;
        acc.delivered += counts.delivered;
        acc.failed += counts.failed;
        acc.pending += counts.pending;
        return acc;
      },
      { sent: 0, delivered: 0, failed: 0, pending: 0 },
    );

    return {
      totalSent: Math.max(metrics.totalSent, trackedRecipientCounts.sent),
      totalDelivered: Math.max(
        metrics.totalDelivered,
        trackedRecipientCounts.delivered,
      ),
      totalFailed: Math.max(metrics.totalFailed, trackedRecipientCounts.failed),
      totalPending: Math.max(
        metrics.totalPending,
        trackedRecipientCounts.pending,
      ),
      totalCampaigns: Math.max(
        metrics.totalCampaigns || 0,
        campaigns.length,
        totalCampaignsCount,
      ),
    };
  }, [campaigns, metrics, totalCampaignsCount]);

  // Status counts for Campaign History
  const statusCounts = useMemo(() => {
    const counts = {
      all: totalCampaignsCount,
      sent: 0,
      delivered: 0,
      failed: 0,
      pending: 0,
      partial: 0,
    };
    campaigns.forEach((campaign) => {
      const status = getCampaignDeliveryStatus(campaign);
      if (status === "DELIVERED") counts.delivered++;
      else if (status === "FAILED") counts.failed++;
      else if (status === "PENDING") counts.pending++;
      else if (status === "PARTIAL") counts.partial++;
      else counts.sent++;
    });
    return counts;
  }, [campaigns, totalCampaignsCount]);

  // Filtered & paginated campaigns
  const filteredCampaigns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (q) {
        const matchesTitle = c.title?.toLowerCase().includes(q);
        const matchesBody = c.body?.toLowerCase().includes(q);
        const matchesAudience = getCampaignAudienceSearchValues(c).some(
          (value) => value.toLowerCase().includes(q),
        );
        const matchesStatus = getCampaignDeliveryStatus(c)
          .toLowerCase()
          .includes(q);
        const matchesDate = formatDate(c.createdAt).toLowerCase().includes(q);
        if (
          !matchesTitle &&
          !matchesBody &&
          !matchesAudience &&
          !matchesStatus &&
          !matchesDate
        ) {
          return false;
        }
      }
      if (
        statusFilter !== "ALL" &&
        getCampaignDeliveryStatus(c) !== statusFilter
      ) {
        return false;
      }
      return true;
    });
  }, [campaigns, searchQuery, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredCampaigns.length / PAGE_SIZE),
  );
  const paginatedCampaigns = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredCampaigns.slice(start, start + PAGE_SIZE);
  }, [filteredCampaigns, currentPage]);

  const specificCount = selectedUsers.length + manualPhones.length;
  const isAudienceReady = audienceMode !== "SPECIFIC" || specificCount > 0;
  const canBroadcast = Boolean(
    title.trim() && body.trim() && isAudienceReady && !submitting,
  );

  function toggleSpecificUser(user: UserListItem) {
    setSelectedUsers((prev) => {
      const exists = prev.some((u) => u.id === user.id);
      return exists ? prev.filter((u) => u.id !== user.id) : [...prev, user];
    });
  }

  function handleAddManualPhone() {
    const trimmed = userSearchQuery.trim();
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length < 10) return;

    if (!manualPhones.includes(trimmed)) {
      setManualPhones((prev) => [...prev, trimmed]);
    }
    setUserSearchQuery("");
  }

  function clearForm() {
    setTitle("");
    setBody("");
    setImageUrl("");
    setSelectedUsers([]);
    setManualPhones([]);
    setUserSearchQuery("");
    setDevicePlatform("ALL");
  }

  async function handleBroadcastPush() {
    if (broadcastInFlightRef.current) return;

    if (!title.trim() || !body.trim()) {
      setAlert({
        type: "error",
        message:
          "Please enter both Notification Title and Notification Message before sending.",
      });
      return;
    }

    if (!activeAudienceFilter) {
      setAlert({
        type: "error",
        message: "Please select at least one specific user or phone number.",
      });
      return;
    }

    broadcastInFlightRef.current = true;
    setSubmitting(true);
    let operationId: string | null = null;
    try {
      const payload: BroadcastPushPayload = {
        title: title.trim(),
        body: body.trim(),
        imageUrl: imageUrl.trim() || undefined,
        filter: activeAudienceFilter,
      };

      const newOperationId = crypto.randomUUID();
      operationId = newOperationId;
      const startedAt = new Date().toISOString();
      setBroadcastOperationId(newOperationId);
      setBroadcastProgress({
        operationId: newOperationId,
        phase: "PREPARING",
        title: payload.title,
        audience: getAudienceLabelForConfirm(),
        startedAt,
        updatedAt: startedAt,
        campaignId: null,
        failureMessage: null,
        recipientDetailsPersisted: null,
        counts: {
          targetedUsers: 0,
          targetedDevices: 0,
          providerResponses: 0,
          providerNotAttempted: 0,
          providerAccepted: 0,
          providerFailed: 0,
          awaitingProviderResponse: 0,
          usersWithAcceptedDevice: 0,
          usersFullyFailed: 0,
          usersWithoutActiveDevice: 0,
          confirmedDelivered: 0,
        },
        recipients: [],
      });
      setBroadcastProgressError(null);
      setBroadcastProgressSearch("");
      setIsConfirmBroadcastOpen(false);
      setIsBroadcastProgressOpen(true);

      const res = await adminApi.broadcastPushNotification(
        payload,
        newOperationId,
      );
      setRecentProgressByCampaignId((current) => ({
        ...current,
        [res.campaignId]: newOperationId,
      }));
      try {
        const finalProgress =
          await adminApi.getNotificationBroadcastProgress(newOperationId);
        setBroadcastProgress(finalProgress);
      } catch (error) {
        setBroadcastProgressError(
          error instanceof Error
            ? error.message
            : "Final recipient/device details could not be loaded.",
        );
      }

      const usersTargeted = res.totalTargetedUsers ?? 0;
      const devicesTargeted = res.totalTargetedDevices ?? 0;
      const providerAccepted = res.successCount ?? 0;
      const failed = res.failureCount ?? 0;

      if (usersTargeted === 0) {
        setAlert({
          type: "error",
          message:
            "No active users matched the selected audience. Verify your selection and try again.",
        });
      } else if (providerAccepted === 0 && failed > 0) {
        setAlert({
          type: "error",
          message: `Campaign recorded, but FCM rejected ${failed} device send(s). Check the provider failure details in Campaign Details.`,
        });
      } else if (providerAccepted === 0 && devicesTargeted === 0) {
        setAlert({
          type: "error",
          message: `Campaign recorded for ${usersTargeted} user(s), but it was not sent as a push notification because no active FCM device tokens are registered.`,
        });
      } else if (providerAccepted === 0) {
        setAlert({
          type: "error",
          message: `Campaign recorded, but FCM accepted no device sends. ${devicesTargeted} device(s) remain pending; verify the Firebase provider configuration and recipient tokens before retrying.`,
        });
      } else if (failed > 0) {
        setAlert({
          type: "error",
          message: `FCM accepted ${providerAccepted} device send(s), but ${failed} failed. The campaign was partially accepted; check Campaign Details for failure reasons.`,
        });
      } else {
        setAlert({
          type: "success",
          message: `FCM accepted ${providerAccepted} device send(s) for ${usersTargeted} user(s). ${res.recipientCounts.pending} recipient(s) remain pending until device delivery is confirmed.`,
        });
      }

      setIsConfirmBroadcastOpen(false);
      if (providerAccepted > 0) clearForm();
      await loadData();
    } catch (err: any) {
      setIsConfirmBroadcastOpen(false);
      if (operationId) {
        try {
          const progress =
            await adminApi.getNotificationBroadcastProgress(operationId);
          setBroadcastProgress(progress);
        } catch (progressError) {
          setBroadcastProgressError(
            progressError instanceof Error
              ? progressError.message
              : "Live delivery progress could not be loaded.",
          );
        }
      }
      const requestError =
        err?.message ||
        "Failed to dispatch notification. Please verify FCM credentials and backend status.";
      setAlert({
        type: "error",
        message: `${requestError} If the request timed out, check Campaign Details before retrying because the API may still be processing it.`,
      });
    } finally {
      broadcastInFlightRef.current = false;
      setSubmitting(false);
    }
  }

  function openTestPushModal() {
    setTestTitle(title.trim() || "AdhocX Test Notification");
    setTestBody(
      body.trim() ||
        "This is a live test notification from AdhocX Push Notifications.",
    );
    setTestImageUrl(imageUrl.trim());
    setIsTestPushOpen(true);
  }

  async function handleSendTestPush() {
    const target = testPhoneOrToken.trim();
    if (!target) {
      setAlert({
        type: "error",
        message:
          "Please enter a phone number or FCM registration token to send a test notification.",
      });
      return;
    }

    setSendingTest(true);
    try {
      const isToken = target.length > 30 || target.includes(":");
      const payload: TestPushPayload = {
        title: testTitle.trim() || "AdhocX Test Notification",
        body:
          testBody.trim() ||
          "This is a live test notification from AdhocX Push Notifications.",
        imageUrl: testImageUrl.trim() || undefined,
        targetToken: isToken ? target : undefined,
        targetPhone: !isToken ? target : undefined,
        data: { test: "true", sentAt: new Date().toISOString() },
      };

      const res = await adminApi.sendTestPushNotification(payload);
      if (res.totalTokens === 0) {
        setAlert({
          type: "success",
          message: `User identified and in-app notification saved for ${target} (no active FCM device token registered yet).`,
        });
      } else if (res.successCount > 0) {
        setAlert({
          type: "success",
          message: `FCM accepted the test notification for ${res.successCount} device(s); device delivery is not confirmed${res.failureCount > 0 ? ` (${res.failureCount} failed)` : ""}.`,
        });
      } else if (res.failureCount === 0) {
        setAlert({
          type: "success",
          message: `No FCM provider response was received. The test notification remains pending for ${res.totalTokens} device(s).`,
        });
      } else {
        setAlert({
          type: "error",
          message: `Test push submission failed (${res.failureCount} failed). Verify the phone number or FCM device token.`,
        });
      }

      setIsTestPushOpen(false);
      await loadData();
    } catch (err: any) {
      setAlert({
        type: "error",
        message:
          err?.message ||
          "Failed to send test notification. Verify recipient phone or FCM token.",
      });
    } finally {
      setSendingTest(false);
    }
  }

  function renderAudienceBadge(c: NotificationCampaignItem) {
    const phones = c.targetFilter?.phones;
    const userIds = c.targetFilter?.userIds;

    if (phones && phones.length > 0) {
      return (
        <span
          className={"admin-static-ff314c2112 inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"}

        >
          <UserCheck size={12} />
          {phones.length === 1
            ? phones[0]
            : `Specific Users (${phones.length})`}
        </span>
      );
    }

    if (userIds && userIds.length > 0) {
      return (
        <span
          className={"admin-static-ff314c2112 inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"}

        >
          <UserCheck size={12} />
          Specific Users ({userIds.length})
        </span>
      );
    }

    const role = (c.targetRole || c.targetFilter?.role || "ALL").toUpperCase();
    if (role === "DRIVER") {
      return (
        <span
          className={"admin-static-b4eb4a0a48 inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"}

        >
          <Car size={12} />
          Drivers Only
        </span>
      );
    }

    if (role === "VENDOR") {
      return (
        <span
          className={"admin-static-cba2e7ce05 inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"}

        >
          <Building2 size={12} />
          Vendors Only
        </span>
      );
    }

    return (
      <span
        className={"admin-static-28d4e6a7a3 notification-audience-badge inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"}
      >
        <Users size={12} />
        All Users
      </span>
    );
  }

  function renderStatusBadge(c: NotificationCampaignItem, showCounts = false) {
    const status = getCampaignDeliveryStatus(c);
    const recipientCounts = c.recipientTrackingEnabled
      ? c.recipientCounts
      : undefined;

    const badgeConfig: Record<
      DeliveryStatusKey,
      {
        label: string;
        icon: React.ReactNode;
      }
    > = {
      DELIVERED: {
        label: "Delivered",
        icon: <CheckCircle2 size={13} />,
      },
      FAILED: {
        label: "Failed",
        icon: <XCircle size={13} />,
      },
      PENDING: {
        label: "Pending",
        icon: <Clock3 size={12} />,
      },
      PARTIAL: {
        label: "Partial",
        icon: <Clock3 size={12} />,
      },
      SENT: {
        label: "Sent",
        icon: <Send size={12} />,
      },
    };

    const cfg = badgeConfig[status];
    const hasPartialBreakdown =
      showCounts &&
      recipientCounts &&
      (recipientCounts.delivered > 0 ||
        recipientCounts.failed > 0 ||
        recipientCounts.pending > 0);

    return (
      <div
        className={"admin-static-7b6baf332a inline-flex flex-col items-start"}

      >
        <span
          className={`admin-static-4cd09be8fe notification-status-badge notification-status-badge--${status} inline-flex items-center rounded-full text-sm font-bold whitespace-nowrap gap-tight`}
        >
          {cfg.icon}
          {cfg.label}
        </span>
        {hasPartialBreakdown && recipientCounts && (
          <span className="text-muted whitespace-nowrap text-caption">
            {recipientCounts.delivered} delivered · {recipientCounts.failed}{" "}
            failed · {recipientCounts.pending} pending
          </span>
        )}
      </div>
    );
  }

  function getAudienceLabelForConfirm(): string {
    let roleText = "All Users";
    if (audienceMode === "SPECIFIC") {
      roleText = `Specific Users (${specificCount} selected)`;
    } else if (audienceMode === "DRIVER") {
      roleText = "Drivers Only";
    } else if (audienceMode === "VENDOR") {
      roleText = "Vendors Only";
    } else if (audienceMode === "EMPLOYEE") {
      roleText = "Corporate & Employees";
    }

    let platformText = "All Devices (Android, iOS & Web)";
    if (devicePlatform === "ANDROID") platformText = "Android App Only";
    if (devicePlatform === "IOS") platformText = "iOS App Only";
    if (devicePlatform === "WEB") platformText = "Web Portal Only";

    return `${roleText} · ${platformText}`;
  }

  const campaignColumns: Column<NotificationCampaignItem>[] = [
    {
      header: "Campaign Name",
      accessor: (c) => (
        <div className={"admin-static-75c5924920 flex items-center gap-3"} >
          {c.imageUrl && (
            <img
              src={c.imageUrl}
              alt=""
              className={"admin-static-f3f32a7fcc rounded-sm object-cover border border-subtle flex-shrink-0"}

              onError={(e) => {
                (e.target as HTMLElement).style.display = "none";
              }}
            />
          )}
          <div className="min-w-0">
            <div className="font-semibold text-primary overflow-hidden text-ellipsis whitespace-nowrap text-body-lg">
              {c.title || "Untitled Campaign"}
            </div>
            <div className="text-sm text-muted overflow-hidden text-ellipsis whitespace-nowrap mt-snug">
              {c.body || "—"}
            </div>
          </div>
        </div>
      ),
    },
    {
      header: "Target Audience",
      accessor: (c) => renderAudienceBadge(c),
    },
    {
      header: "Date & Time",
      accessor: (c) => (
        <span className="inline-flex items-center text-secondary whitespace-nowrap gap-compact text-body-sm">
          <Calendar size={13} color="var(--text-muted)" />
          {formatDate(c.createdAt)}
        </span>
      ),
    },
    {
      header: "Total Recipients",
      accessor: (c) => {
        const count = getRecipientCount(c);
        return (
          <span className="inline-flex items-center font-semibold text-primary whitespace-nowrap gap-tight">
            <Users size={13} color="var(--text-muted)" />
            {count.toLocaleString()}{" "}
            {c.recipientTrackingEnabled
              ? count === 1
                ? "user"
                : "users"
              : count === 1
                ? "targeted device (legacy)"
                : "targeted devices (legacy)"}
          </span>
        );
      },
    },
    {
      header: "Delivery Status",
      accessor: (c) => renderStatusBadge(c, true),
    },
    {
      header: "Action",
      align: "right",
      accessor: (c) => (
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Eye size={13} className="text-brand" />}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedCampaign(c);
          }}
          className="admin-static-d2943729e1 notification-outline-action"
        >
          View Details
        </Button>
      ),
    },
  ];

  const searchLooksLikePhone = userSearchQuery.replace(/\D/g, "").length >= 10;
  const selectedRecipientDetails =
    recipientDetails?.campaignId === selectedCampaign?.id
      ? recipientDetails
      : null;
  const selectedCampaignLiveDetails =
    selectedCampaignLiveProgress?.campaignId === selectedCampaign?.id
      ? selectedCampaignLiveProgress
      : null;
  const liveCampaignRecipients: NotificationCampaignRecipient[] =
    selectedCampaignLiveDetails?.recipients.map((recipient) => {
      const timestamp =
        recipient.devices
          .map((device) => device.attemptedAt)
          .filter((value): value is string => Boolean(value))
          .sort()
          .at(-1) ?? selectedCampaignLiveDetails.updatedAt;
      const status = recipient.status === "FAILED" ? "FAILED" : "PENDING";

      return {
        id: recipient.userId,
        userId: recipient.userId,
        name: recipient.name,
        phone: recipient.phone,
        role: recipient.role,
        email: recipient.email,
        profile: recipient.profile,
        devices: recipient.devices,
        status,
        deviceCount: recipient.deviceCount,
        providerAcceptedCount: recipient.providerAcceptedCount,
        providerFailedCount: recipient.providerFailedCount,
        timestamp,
        deliveredAt: null,
        failedAt: status === "FAILED" ? timestamp : null,
        failureReason: recipient.failureReason,
      };
    }) ?? [];
  const _selectedCampaignDetailsRecipients =
    selectedRecipientDetails?.trackingAvailable
      ? selectedRecipientDetails.recipients
      : liveCampaignRecipients;
  const _selectedCampaignDeliveryCounts =
    selectedRecipientDetails?.trackingAvailable &&
    selectedRecipientDetails.counts
      ? selectedRecipientDetails.counts
      : selectedCampaignLiveDetails
        ? {
            sent: selectedCampaignLiveDetails.counts.targetedUsers,
            delivered: selectedCampaignLiveDetails.counts.confirmedDelivered,
            failed: selectedCampaignLiveDetails.counts.usersFullyFailed,
            pending:
              selectedCampaignLiveDetails.counts.targetedUsers -
              selectedCampaignLiveDetails.counts.usersFullyFailed -
              selectedCampaignLiveDetails.counts.confirmedDelivered,
          }
        : null;
  const _filteredBroadcastRecipients = useMemo(() => {
    const recipients = broadcastProgress?.recipients ?? [];
    const query = broadcastProgressSearch.trim().toLowerCase();
    if (!query) return recipients;

    return recipients.filter(
      (recipient: NotificationBroadcastProgressRecipient) => {
        const searchableValues = [
          recipient.userId,
          recipient.name,
          recipient.email,
          recipient.phone,
          recipient.role,
          recipient.status,
          recipient.profile.accountStatus,
          recipient.profile.driver?.vehiclePlate,
          recipient.profile.driver?.vehicleModel,
          recipient.profile.vendor?.organizationName,
          ...recipient.devices.flatMap((device) => [
            device.deviceTokenId,
            device.platform,
            device.model,
            device.appVersion,
            device.maskedToken,
            device.status,
            device.failureReason,
          ]),
        ];
        return searchableValues.some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(query),
        );
      },
    );
  }, [broadcastProgress?.recipients, broadcastProgressSearch]);
  const _broadcastProgressPercent = broadcastProgress
    ? broadcastProgress.counts.targetedDevices > 0
      ? Math.min(
          100,
          Math.round(
            (broadcastProgress.counts.providerResponses /
              broadcastProgress.counts.targetedDevices) *
              100,
          ),
        )
      : broadcastProgress.phase === "COMPLETED"
        ? 100
        : 0
    : 0;
  const _broadcastPhaseLabel = {
    PREPARING: "Resolving audience",
    SENDING: "Sending to devices",
    SAVING: "Saving campaign results",
    COMPLETED: "Broadcast processing complete",
    FAILED: "Broadcast failed",
  }[broadcastProgress?.phase ?? "PREPARING"];

  return (
    <main className="admin-page">
      {/* Page Header */}
      <PageHeader
        title="Push Notifications & Campaign Studio"
        subtitle="Create and send Firebase Cloud Messaging (FCM) notifications to users, drivers, and vendors."
        liveStatus="FCM Engine Active"
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            }
            onClick={loadData}
            disabled={loading}
          >
            Refresh
          </Button>
        }
      />

      {/* Feedback Banner */}
      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
          autoDismissMs={6000}
        />
      )}
      {metricsError && (
        <FeedbackBanner
          type="error"
          message={`Notification metrics could not be loaded: ${metricsError}`}
          onDismiss={() => setMetricsError(null)}
        />
      )}

      {/* 1. CAMPAIGN OVERVIEW */}
      <section
        aria-label="Campaign Overview"
        className={"admin-static-94e4fbc11b w-full"}

      >
        <KpiStrip
          columns={4}
          items={[
            {
              label: "Total Notifications Sent",
              value: overviewStats.totalSent.toLocaleString(),
              subtext: "Recipient totals for tracked campaigns",
              tone: "primary",
              icon: <Send size={14} />,
            },
            {
              label: "Confirmed Deliveries",
              value: overviewStats.totalDelivered.toLocaleString(),
              subtext: "Confirmed by recipient devices",
              tone: "success",
              icon: <CheckCircle2 size={14} />,
            },
            {
              label: "Failed Notifications",
              value: overviewStats.totalFailed.toLocaleString(),
              subtext: "Provider-reported recipient failures",
              tone: "danger",
              icon: <XCircle size={14} />,
            },
            {
              label: "Total Campaigns",
              value: overviewStats.totalCampaigns.toLocaleString(),
              subtext: "Broadcast & targeted runs",
              tone: "info",
              icon: <Layers size={14} />,
            },
          ]}
        />
      </section>

      {/* 1B. ENGAGEMENT CONVERSION & DEVICE OS/VERSION MATRIX */}
      <section aria-label="Notification Engagement & Device Matrix" className="w-full mt-compact">
        <div
          className="admin-static-2df4e006bf"
        >
          <Card padding="md">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-bold text-primary m-0">
                  In-App Engagement & Notification CTR
                </h3>
                <p className="text-xs text-muted m-0 mt-0.5">
                  Tracked reads, notification clicks, opt-outs & stale FCM tokens
                </p>
              </div>
              <span className="text-xs font-semibold text-brand tabular-nums">
                {metrics.inAppNotificationsCount.toLocaleString()} alerts
              </span>
            </div>
            <div
              className="admin-static-0565d36102"
            >
              <div className="rounded-md border border-subtle bg-card-elevated p-2.5">
                <div className="text-2xs text-muted uppercase font-semibold">Read Rate</div>
                <div className="text-lg font-extrabold text-primary tabular-nums mt-0.5">
                  {metrics.readRatePct ?? 0}%
                </div>
                <div className="text-2xs text-secondary tabular-nums">
                  {metrics.inAppReadCount ?? 0} read
                </div>
              </div>
              <div className="rounded-md border border-subtle bg-card-elevated p-2.5">
                <div className="text-2xs text-muted uppercase font-semibold">Click CTR</div>
                <div className="text-lg font-extrabold text-success tabular-nums mt-0.5">
                  {metrics.clickThroughRatePct ?? 0}%
                </div>
                <div className="text-2xs text-secondary tabular-nums">
                  {metrics.inAppClickedCount ?? 0} clicked
                </div>
              </div>
              <div className="rounded-md border border-subtle bg-card-elevated p-2.5">
                <div className="text-2xs text-muted uppercase font-semibold">Opt-Outs</div>
                <div className="text-lg font-extrabold text-warning tabular-nums mt-0.5">
                  {metrics.optOutUsersCount ?? 0}
                </div>
                <div className="text-2xs text-secondary">Push disabled</div>
              </div>
              <div className="rounded-md border border-subtle bg-card-elevated p-2.5">
                <div className="text-2xs text-muted uppercase font-semibold">Stale 30d</div>
                <div className="text-lg font-extrabold text-danger tabular-nums mt-0.5">
                  {metrics.staleDevices30dCount ?? 0}
                </div>
                <div className="text-2xs text-secondary">Inactive devices</div>
              </div>
            </div>
          </Card>

          <Card padding="md">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-primary m-0">
                Active DeviceToken OS × App Version Matrix
              </h3>
              <span className="text-xs text-muted tabular-nums">
                {metrics.activeDevicesCount} active token(s)
              </span>
            </div>
            {metrics.deviceMatrix && metrics.deviceMatrix.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>OS Platform</th>
                      <th>App Version</th>
                      <th className="admin-static-5f326564a5">Active Tokens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.deviceMatrix.slice(0, 6).map((row, idx) => (
                      <tr key={`${row.platform}-${row.appVersion}-${idx}`}>
                        <td>
                          <StatusBadge status={row.platform} size="sm" />
                        </td>
                        <td className="text-mono text-xs text-primary tabular-nums">
                          {row.appVersion}
                        </td>
                        <td
                          className={"admin-static-5f326564a5 font-semibold text-primary tabular-nums"}

                        >
                          {row.count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs text-muted py-3">
                No active device tokens recorded yet.
              </div>
            )}
          </Card>
        </div>
      </section>
      <section
        aria-label="Create Notification and Audience Selection"
        className="w-full mt-compact"
      >
        <Card padding="lg" className="admin-static-b7aa1ec004">
          <div className="flex flex-col gap-6">
            {/* Section Header */}
            <div
              className={"admin-static-32145e17af flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-subtle"}

            >
              <div>
                <h2
                  className={"admin-static-e0d4ae66dc font-bold text-primary m-0 text-title-md"}

                >
                  Create Notification
                </h2>
                <p
                  className={"admin-static-afec14e667 text-base text-secondary"}

                >
                  Compose your push message, select the target audience, and
                  send via Firebase Cloud Messaging.
                </p>
              </div>
              <div
                className={"admin-static-1924146945 notification-audience-badge inline-flex items-center rounded-full font-semibold gap-snug text-body-sm"}
              >
                <Users size={14} />
                <span>
                  {estimating
                    ? "Calculating reach..."
                    : audienceMode === "SPECIFIC" && specificCount === 0
                      ? "Select at least 1 specific user"
                      : `Estimated Reach: ${audienceEstimate.matchingUsers} user(s) · ${audienceEstimate.matchingDevices} device(s)`}
                </span>
              </div>
            </div>

            {/* Notification Content Fields */}
            <div className={"admin-static-1b599bb3b7 flex flex-col"} >
              <div
                className={"admin-static-971379bb11 grid"}

              >
                {/* Notification Title */}
                <div>
                  <div className="flex justify-between items-center mb-compact">
                    <label
                      htmlFor="notif-title"
                      className="font-semibold text-primary text-body-lg"
                    >
                      Notification Title{" "}
                      <span className="admin-static-c7bff90490">*</span>
                    </label>
                    <span className="text-muted text-label">
                      {title.length} / 65
                    </span>
                  </div>
                  <input
                    id="notif-title"
                    type="text"
                    maxLength={65}
                    placeholder="e.g. Weekend Fleet Incentive Bonus"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="notification-form-input"
                  />
                </div>

                {/* Optional Image URL */}
                <div>
                  <div className="flex justify-between items-center mb-compact">
                    <label
                      htmlFor="notif-image-url"
                      className="font-semibold text-primary text-body-lg"
                    >
                      Optional Image URL
                    </label>
                    <span className="text-muted text-label">
                      Banner image (optional)
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      id="notif-image-url"
                      type="url"
                      placeholder="https://example.com/banner.jpg"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      className={`notification-form-input${imageUrl ? " has-trailing-action" : ""}`}
                    />
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl("")}
                        title="Clear image URL"
                        className={"admin-static-3b76af347c absolute center-y border-0 cursor-pointer text-muted flex items-center top-1/2"}

                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Notification Message */}
              <div>
                <div className="flex justify-between items-center mb-compact">
                  <label
                    htmlFor="notif-message"
                    className="font-semibold text-primary text-body-lg"
                  >
                    Notification Message{" "}
                    <span className="admin-static-c7bff90490">*</span>
                  </label>
                  <span className="text-muted text-label">
                    {body.length} / 240
                  </span>
                </div>
                <textarea
                  id="notif-message"
                  rows={3}
                  maxLength={240}
                  placeholder="Write a clear message for the notification recipients..."
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="notification-form-input notification-form-input--textarea"
                />
              </div>
            </div>

            {/* 3. AUDIENCE SELECTION */}
            <div
              className={"admin-static-cefacb3f87 border-t border-subtle"}

            >
              <div className="admin-static-6d6ac12cf0">
                <h3 className="font-bold text-primary m-0 text-title-sm">
                  Audience Selection
                </h3>
                <p
                  className={"admin-static-dee597fa8a text-secondary text-body-sm"}

                >
                  Choose who should receive this notification.
                </p>
              </div>

              <div
                className={"admin-static-ff53512312 grid"}

              >
                {AUDIENCE_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  const isSelected = audienceMode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setAudienceMode(option.id)}
                      className={`admin-static-efa5302360 notification-option-card text-left rounded-lg cursor-pointer flex items-start gap-3${isSelected ? " is-selected" : ""}`}
                    >
                      <div
                        className={`admin-static-ce67b792c2 notification-option-icon flex items-center justify-center flex-shrink-0${isSelected ? " is-selected" : ""}`}
                      >
                        <Icon size={17} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-primary text-body-xl">
                            {option.label}
                          </span>
                          <span
                            className={`admin-static-3e32597019 notification-option-radio rounded-full inline-flex items-center justify-center flex-shrink-0${isSelected ? " is-selected" : ""}`}
                          >
                            {isSelected && (
                              <span
                                className={"admin-static-4f00ffce62 notification-option-radio-dot rounded-full"}
                              />
                            )}
                          </span>
                        </div>
                        <p
                          className={"admin-static-33260ed56d mt-1 mr-0 mb-0 ml-0 text-secondary"}

                        >
                          {option.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Specific Users Picker */}
              {audienceMode === "SPECIFIC" && (
                <div
                  className={"admin-static-15911f38c9 notification-recipient-panel mt-4 rounded-md bg-card-elevated flex flex-col gap-relaxed"}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="font-bold text-primary text-body-lg">
                      Select Specific Users
                    </span>
                    <span
                      className="notification-recipient-count font-semibold text-compact"
                    >
                      {specificCount} {specificCount === 1 ? "user" : "users"}{" "}
                      selected
                    </span>
                  </div>

                  {/* Selected Chips */}
                  {specificCount > 0 && (
                    <div className="flex flex-wrap gap-snug">
                      {selectedUsers.map((u) => (
                        <span
                          key={u.id}
                          className={"admin-static-bf691dd451 notification-recipient-chip inline-flex items-center rounded-full bg-card font-semibold gap-compact text-compact"}
                        >
                          <span>{u.fullName || u.phone}</span>
                          {u.phone && u.fullName && (
                            <span className="text-muted font-medium">
                              ({u.phone})
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleSpecificUser(u)}
                            aria-label={`Remove ${u.fullName || u.phone}`}
                            className={"admin-static-b0e873b422 border-0 cursor-pointer text-muted inline-flex p-0"}

                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                      {manualPhones.map((phone) => (
                        <span
                          key={phone}
                          className={"admin-static-bf691dd451 notification-recipient-chip inline-flex items-center rounded-full bg-card font-semibold gap-compact text-compact"}
                        >
                          <Smartphone size={12} />
                          <span>{phone}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setManualPhones((prev) =>
                                prev.filter((p) => p !== phone),
                              )
                            }
                            aria-label={`Remove ${phone}`}
                            className={"admin-static-b0e873b422 border-0 cursor-pointer text-muted inline-flex p-0"}

                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Search & Add Phone Row */}
                  <div className={"admin-static-9a63ec18c7 flex flex-wrap"} >
                    <div
                      className={"admin-static-b7e63b9b81 relative flex-1"}

                    >
                      <Search
                        size={15}
                        className="admin-static-5190f8d97e"
                      />
                      <input
                        type="text"
                        placeholder="Search user by name, phone, or email (or enter phone number)..."
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && searchLooksLikePhone) {
                            e.preventDefault();
                            handleAddManualPhone();
                          }
                        }}
                        className="notification-form-input notification-form-input--with-icon"
                      />
                    </div>
                    {searchLooksLikePhone && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        leftIcon={<Plus size={14} />}
                        onClick={handleAddManualPhone}
                        className="admin-static-d2943729e1 notification-add-phone"
                      >
                        Add Phone
                      </Button>
                    )}
                  </div>

                  {/* User Directory List */}
                  <div
                    className={"admin-static-d5c37e856a overflow-y-auto rounded-md border border-subtle bg-card"}

                  >
                    {loadingUsers ? (
                      <div
                        className={"admin-static-d26b6b47f6 text-center text-muted text-body-sm"}

                      >
                        Loading active users...
                      </div>
                    ) : availableUsers.length === 0 ? (
                      <div
                        className={"admin-static-d26b6b47f6 text-center text-muted text-body-sm"}

                      >
                        No matching users found. You can enter a phone number
                        above and click &ldquo;Add Phone&rdquo;.
                      </div>
                    ) : (
                      availableUsers.map((user) => {
                        const checked = selectedUsers.some(
                          (u) => u.id === user.id,
                        );
                        return (
                          <button
                            key={user.id}
                            type="button"
                            onClick={() => toggleSpecificUser(user)}
                            className={`admin-static-6f5bfbda6a notification-user-option w-full flex items-center justify-between gap-3 border-0 border-b border-subtle cursor-pointer text-left${checked ? " is-selected" : ""}`}
                          >
                            <div
                              className={"admin-static-9a63ec18c7 flex items-center min-w-0"}

                            >
                              <span
                                className={`admin-static-4e3d3a0727 notification-user-checkbox inline-flex items-center justify-center flex-shrink-0${checked ? " is-selected" : ""}`}
                              >
                                {checked && <Check size={11} strokeWidth={3} />}
                              </span>
                              <div className="min-w-0">
                                <div
                                  className={"admin-static-d0a85d1e47 font-semibold text-primary overflow-hidden text-ellipsis whitespace-nowrap"}

                                >
                                  {user.fullName || "Unnamed User"}
                                </div>
                                <div className="text-muted text-control">
                                  {user.phone || user.email || user.id}
                                </div>
                              </div>
                            </div>
                            <span
                              className={"admin-static-3e1e63febb text-xs font-bold uppercase rounded-full bg-card-elevated text-secondary border border-subtle flex-shrink-0"}

                            >
                              {user.role || "USER"}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Device Platform Filter */}
              <div className="mt-5">
                <div className="admin-static-6d6ac12cf0">
                  <h4 className="font-bold text-primary m-0 text-title-xs">
                    Device Platform Filter
                  </h4>
                  <p
                    className={"admin-static-dee597fa8a text-secondary text-body-sm"}

                  >
                    Target specific device operating systems or broadcast to all active endpoints.
                  </p>
                </div>
                <div
                  className={"admin-static-ff53512312 grid"}

                >
                  {DEVICE_PLATFORM_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const isSelected = devicePlatform === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setDevicePlatform(option.id)}
                        className={`admin-static-5225de2584 notification-option-card text-left rounded-lg cursor-pointer flex items-start gap-3${isSelected ? " is-selected" : ""}`}
                      >
                        <div
                          className={`admin-static-0b757e0b0c notification-option-icon flex items-center justify-center flex-shrink-0${isSelected ? " is-selected" : ""}`}
                        >
                          <Icon size={16} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-primary text-body-lg">
                              {option.label}
                            </span>
                            <span
                              className={`admin-static-e91715e2db notification-option-radio rounded-full inline-flex items-center justify-center flex-shrink-0${isSelected ? " is-selected" : ""}`}
                            >
                              {isSelected && (
                                <span
                                  className={"admin-static-c8067e34ce notification-option-radio-dot rounded-full"}
                                />
                              )}
                            </span>
                          </div>
                          <p
                            className={"admin-static-d7c31c45e7 mt-1 mr-0 mb-0 ml-0 text-secondary"}

                          >
                            {option.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Audience Reach & Device Distribution Card */}
              <div
                className={"admin-static-c762c4e620 mt-5 p-4 rounded-lg border flex flex-col md:flex-row items-start md:items-center justify-between gap-4"}

              >
                <div className="flex items-center gap-3">
                  <div
                    className="notification-audience-summary-icon"
                  >
                    <Radio size={20} className={estimating ? "animate-pulse" : ""} />
                  </div>
                  <div>
                    <div className="font-extrabold text-primary text-body-lg flex items-center gap-2">
                      <span>Audience Delivery Estimation</span>
                      {estimating && (
                        <span className="text-xs text-muted font-normal animate-pulse">
                          (Recalculating...)
                        </span>
                      )}
                    </div>
                    <p className="text-secondary text-xs m-0">
                      Real-time calculation based on registered users, active FCM device tokens, and platform preferences.
                    </p>
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-2">
                  <span
                    className={"admin-static-e64acfacce inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"}

                  >
                    <Users size={13} />
                    {audienceEstimate.matchingUsers} Target Users
                  </span>
                  <span
                    className="notification-audience-badge inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"
                  >
                    <Smartphone size={13} />
                    {audienceEstimate.matchingDevices} Push Devices
                  </span>
                  <div className="flex items-center gap-1 text-xs text-muted ml-1">
                    <span className="px-2 py-0.5 rounded bg-surface border text-[11px]">
                      📱 {audienceEstimate.platformBreakdown?.android ?? 0} Android
                    </span>
                    <span className="px-2 py-0.5 rounded bg-surface border text-[11px]">
                      🍏 {audienceEstimate.platformBreakdown?.ios ?? 0} iOS
                    </span>
                    <span className="px-2 py-0.5 rounded bg-surface border text-[11px]">
                      🌐 {audienceEstimate.platformBreakdown?.web ?? 0} Web
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons Bar */}
            <div className="flex items-center justify-between flex-wrap gap-3 pt-5 border-t border-subtle">
              <Button
                type="button"
                variant="outline"
                size="md"
                leftIcon={<Smartphone size={16} className="text-brand" />}
                onClick={openTestPushModal}
                className="admin-static-d2943729e1 notification-outline-action"
              >
                Send Test Notification
              </Button>

              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={clearForm}
                  disabled={!title && !body && !imageUrl && specificCount === 0}
                >
                  Clear
                </Button>

                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  leftIcon={<Send size={15} />}
                  onClick={() => setIsConfirmBroadcastOpen(true)}
                  disabled={!canBroadcast}
                >
                  Send / Broadcast Notification
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </section>

      {/* 4. CAMPAIGN HISTORY & 5. NOTIFICATION STATUS */}
      <section
        aria-label="Campaign History and Notification Status"
        className="w-full mt-1"
      >
        <div className="flex flex-col gap-4 w-full">
          {historyError && (
            <FeedbackBanner
              type="error"
              message={`Campaign history could not be loaded: ${historyError}`}
              onDismiss={() => setHistoryError(null)}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadData()}
                  disabled={loading}
                >
                  Retry
                </Button>
              }
            />
          )}

          {/* History Header + Notification Status Filter Bar */}
          <div
            className={"admin-static-32145e17af flex items-center justify-between flex-wrap gap-relaxed"}

          >
            <div>
              <h2
                className={"admin-static-e0d4ae66dc font-bold text-primary m-0 text-title-md"}

              >
                Campaign History
              </h2>
              <p
                className={"admin-static-dee597fa8a text-base text-secondary"}

              >
                Sent, pending confirmation, delivered, and failed campaigns.
              </p>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              {/* 5. Notification Status Pills */}
              <div
                role="tablist"
                aria-label="Notification Status"
                className="notification-status-tabs flex items-center gap-1 bg-surface-elevated p-1 rounded-md border border-subtle"
              >
                {(
                  [
                    {
                      id: "ALL",
                      label: "All",
                      count: statusCounts.all,
                    },
                    {
                      id: "SENT",
                      label: "Sent",
                      count: statusCounts.sent,
                    },
                    {
                      id: "PENDING",
                      label: "Pending",
                      count: statusCounts.pending,
                    },
                    {
                      id: "PARTIAL",
                      label: "Partial",
                      count: statusCounts.partial,
                    },
                    {
                      id: "DELIVERED",
                      label: "Delivered",
                      count: statusCounts.delivered,
                    },
                    {
                      id: "FAILED",
                      label: "Failed",
                      count: statusCounts.failed,
                    },
                  ] as const
                ).map((tab) => {
                  const isActive = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setStatusFilter(tab.id)}
                      className={`admin-static-10c93caa29 notification-status-tab rounded-sm border-0 cursor-pointer inline-flex items-center text-control-lg gap-tight${isActive ? " is-active" : ""}`}
                    >
                      {tab.id !== "ALL" && (
                        <span
                          className={`admin-static-c8067e34ce notification-status-dot notification-status-dot--${tab.id.toLowerCase()} rounded-full inline-block`}
                        />
                      )}
                      <span>{tab.label}</span>
                      <span
                        className={`admin-static-40a860a6ee notification-status-tab-count rounded-full text-xs font-bold${isActive ? " is-active" : ""}`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search Input */}
              <div
                className={"admin-static-ea19b9b4bb relative"}

              >
                <Search
                  size={15}
                  className="admin-static-5190f8d97e"
                />
                <input
                  type="text"
                  placeholder="Search title, message, audience..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="notification-form-input notification-form-input--search"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear campaign search"
                    className={"admin-static-5092e432f6 absolute center-y border-0 text-muted cursor-pointer flex top-1/2"}

                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Clean Full-Width Table */}
          <DataTable
            columns={campaignColumns}
            data={paginatedCampaigns}
            loading={loading}
            emptyIcon={<Radio size={24} />}
            emptyTitle="No Notification Campaigns Found"
            emptySubtitle={
              searchQuery || statusFilter !== "ALL"
                ? "No campaigns match the current search or status filter."
                : "Sent broadcast notifications will appear here."
            }
            pagination={
              filteredCampaigns.length > PAGE_SIZE
                ? {
                    currentPage,
                    totalPages,
                    totalItems: filteredCampaigns.length,
                    pageSize: PAGE_SIZE,
                    onPageChange: setCurrentPage,
                  }
                : undefined
            }
          />
        </div>
      </section>

      {/* UNIFIED MODAL: Campaign Details + Delivery Matrix (History) */}
      <NotificationDeliveryModal
        isOpen={!!selectedCampaign}
        onClose={() => setSelectedCampaign(null)}
        campaign={selectedCampaign}
        recipientDetails={selectedRecipientDetails}
        loadingRecipientDetails={loadingRecipientDetails}
        recipientDetailsError={recipientDetailsError ?? selectedCampaignProgressError}
        liveProgress={selectedCampaignLiveDetails}
      />

      {/* MODAL: SEND TEST NOTIFICATION */}
      <Modal
        isOpen={isTestPushOpen}
        onClose={() => setIsTestPushOpen(false)}
        title="Send Test Notification"
        subtitle="Verify Firebase Cloud Messaging delivery to a device before broadcasting"
        size="sm"
        maxWidth="500px"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsTestPushOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              leftIcon={<Send size={14} />}
              onClick={handleSendTestPush}
              disabled={!testPhoneOrToken.trim() || sendingTest}
              loading={sendingTest}
            >
              {sendingTest ? "Sending..." : "Send Test Notification"}
            </Button>
          </>
        }
      >
        <div className={"admin-static-55a75f7d85 flex flex-col"} >
          <Input
            id="test-target"
            label="Phone Number or FCM Device Token"
            required
            placeholder="e.g. +91 98765 43210 or FCM token"
            value={testPhoneOrToken}
            onChange={(e) => setTestPhoneOrToken(e.target.value)}
          />

          <Input
            id="test-title"
            label="Notification Title"
            placeholder="AdhocX Test Notification"
            value={testTitle}
            onChange={(e) => setTestTitle(e.target.value)}
          />

          <Textarea
            id="test-body"
            label="Notification Message"
            rows={3}
            placeholder="This is a live test notification from AdhocX."
            value={testBody}
            onChange={(e) => setTestBody(e.target.value)}
          />

          <Input
            id="test-image"
            type="url"
            label="Optional Image URL"
            placeholder="https://example.com/banner.jpg"
            value={testImageUrl}
            onChange={(e) => setTestImageUrl(e.target.value)}
          />
        </div>
      </Modal>

      {/* UNIFIED MODAL: Live Broadcast Progress */}
      <NotificationDeliveryModal
        isOpen={isBroadcastProgressOpen}
        onClose={() => { if (!submitting) setIsBroadcastProgressOpen(false); }}
        liveProgress={broadcastProgress}
        liveProgressError={broadcastProgressError}
        isSubmitting={submitting}
        fallbackTitle={title}
        fallbackAudience={getAudienceLabelForConfirm()}
      />

      {/* CONFIRMATION DIALOG: BROADCAST */}
      <ConfirmDialog
        isOpen={isConfirmBroadcastOpen}
        onClose={() => setIsConfirmBroadcastOpen(false)}
        onConfirm={handleBroadcastPush}
        title="Confirm Notification Broadcast"
        description="This will immediately dispatch a push notification via Firebase Cloud Messaging to the selected audience."
        confirmLabel={submitting ? "Sending..." : "Confirm & Send"}
        variant="confirm"
        isLoading={submitting}
        details={
          <div className={"admin-static-52ca813ab0 flex flex-col"} >
            <div>
              <strong>Target Audience: </strong>
              <span className="font-semibold text-brand">
                {getAudienceLabelForConfirm()}
              </span>
            </div>
            <div>
              <strong>Estimated Reach: </strong>
              <span>
                {audienceEstimate.matchingUsers} user(s) (
                {audienceEstimate.matchingDevices} active device(s))
              </span>
            </div>
            <div>
              <strong>Title: </strong>
              <span>{title}</span>
            </div>
          </div>
        }
      />
    </main>
  );
}
