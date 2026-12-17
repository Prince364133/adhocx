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
  UploadCloud,
  Image as ImageIcon,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { adminApi, resolveDocumentUrl } from "../../lib/api/client";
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
  CorporateTenantListItem,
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

const BLUE_PRIMARY = "var(--brand-primary)";
const BLUE_TEXT = "var(--text-brand)";
const BLUE_FOCUS = "var(--border-focus)";
const BLUE_HOVER = "var(--brand-primary-hover)";
const BLUE_SUBTLE = "var(--brand-primary-subtle)";
const BLUE_BORDER = "var(--brand-primary-border)";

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
    label: "All Apps & Users",
    description: "Driver, Vendor & Employee apps",
    icon: Users,
  },
  {
    id: "DRIVER",
    label: "Driver App",
    description: "Fleet & independent drivers (com.adhocx.app)",
    icon: Car,
  },
  {
    id: "VENDOR",
    label: "Vendor App",
    description: "Corporate & transport vendors (com.adhocx.vendor)",
    icon: Building2,
  },
  {
    id: "EMPLOYEE",
    label: "Employee App",
    description: "Corporate employees & managers (com.adhocx.employee)",
    icon: Briefcase,
  },
  {
    id: "SPECIFIC",
    label: "Specific Users",
    description: "Select individual users or phone numbers",
    icon: UserCheck,
  },
];

const APP_USER_FILTER_OPTIONS = [
  { id: "ALL", label: "All Apps" },
  { id: "DRIVER_APP", label: "Driver App" },
  { id: "VENDOR_APP", label: "Vendor App" },
  { id: "EMPLOYEE_APP", label: "Employee App" },
] as const;

const FALLBACK_VEHICLE_TYPES = ["MINI", "SEDAN", "SUV", "LUXURY", "TEMPO_TRAVELLER"];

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

const inputBaseStyle: React.CSSProperties = {
  width: "100%",
  padding: "0.48rem 0.72rem",
  borderRadius: "var(--radius-md)",
  border: "1px solid var(--border-light, #CBD5E1)",
  fontSize: "0.78rem",
  background: "var(--bg-card, #FFFFFF)",
  color: "var(--text-primary)",
  outline: "none",
  fontFamily: "inherit",
  transition: "border-color 0.15s ease, box-shadow 0.15s ease",
};

function applyBlueFocus(
  e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
) {
  e.currentTarget.style.borderColor = BLUE_FOCUS;
  e.currentTarget.style.boxShadow = "0 0 0 3px var(--brand-primary-subtle)";
}

function clearBlueFocus(
  e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
) {
  e.currentTarget.style.borderColor = "var(--border-light, #CBD5E1)";
  e.currentTarget.style.boxShadow = "none";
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
  const [uploadedImageName, setUploadedImageName] = useState("");
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const bannerFileInputRef = useRef<HTMLInputElement | null>(null);
  const [actionUrl, setActionUrl] = useState("");

  // Audience Selection & Group Filters
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("ALL");
  const [devicePlatform, setDevicePlatform] = useState<DevicePlatformFilter>("ALL");
  const [driverSegment, setDriverSegment] = useState<"ALL" | "FLEET" | "INDEPENDENT">("ALL");
  const [verificationGroup, setVerificationGroup] = useState<string>("ALL");
  const [availabilityGroup, setAvailabilityGroup] = useState<string>("ALL");
  const [selectedVehicleTypes, setSelectedVehicleTypes] = useState<string[]>([]);
  const [vehicleTypeOptions, setVehicleTypeOptions] = useState<string[]>(FALLBACK_VEHICLE_TYPES);
  const [corporateTenants, setCorporateTenants] = useState<CorporateTenantListItem[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<string>("ALL");
  const [employeeRoleGroup, setEmployeeRoleGroup] = useState<"ALL" | "EMPLOYEES_ONLY" | "MANAGERS_ONLY">("ALL");
  const [specificAppFilter, setSpecificAppFilter] = useState<"ALL" | "DRIVER_APP" | "VENDOR_APP" | "EMPLOYEE_APP">("ALL");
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
  const [testTargetMode, setTestTargetMode] = useState<"USER" | "MANUAL">("USER");
  const [testAppFilter, setTestAppFilter] = useState<"ALL" | "DRIVER_APP" | "VENDOR_APP" | "EMPLOYEE_APP">("ALL");
  const [testUserSearch, setTestUserSearch] = useState("");
  const [testDirectoryUsers, setTestDirectoryUsers] = useState<UserListItem[]>([]);
  const [loadingTestUsers, setLoadingTestUsers] = useState(false);
  const [testSelectedUser, setTestSelectedUser] = useState<UserListItem | null>(null);
  const [testPhoneOrToken, setTestPhoneOrToken] = useState("");
  const [testTitle, setTestTitle] = useState("");
  const [testBody, setTestBody] = useState("");
  const [testImageUrl, setTestImageUrl] = useState("");
  const [testImageName, setTestImageName] = useState("");
  const [uploadingTestImage, setUploadingTestImage] = useState(false);
  const testImageInputRef = useRef<HTMLInputElement | null>(null);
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
          const isInitialStartupRace =
            broadcastInFlightRef.current &&
            error instanceof Error &&
            /unavailable or has expired/i.test(error.message);
          if (!isInitialStartupRace) {
            setBroadcastProgressError(
              error instanceof Error
                ? error.message
                : "Live notification progress could not be loaded.",
            );
          }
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
      const appTarget =
        audienceMode === "DRIVER"
          ? "DRIVER_APP"
          : audienceMode === "VENDOR"
            ? "VENDOR_APP"
            : audienceMode === "EMPLOYEE"
              ? "EMPLOYEE_APP"
              : undefined;

      const employeeRoles =
        audienceMode === "EMPLOYEE"
          ? employeeRoleGroup === "EMPLOYEES_ONLY"
            ? ["EMPLOYEE"]
            : employeeRoleGroup === "MANAGERS_ONLY"
              ? ["CORPORATE_ADMIN", "CORPORATE_MANAGER"]
              : undefined
          : undefined;

      return {
        role: audienceMode,
        ...(appTarget ? { appTarget } : {}),
        ...(platformFilter ? { platform: platformFilter } : {}),
        ...(audienceMode === "DRIVER" && driverSegment !== "ALL"
          ? { driverSegment }
          : {}),
        ...((audienceMode === "DRIVER" || audienceMode === "VENDOR") &&
        verificationGroup !== "ALL"
          ? { verificationStatus: verificationGroup }
          : {}),
        ...(audienceMode === "DRIVER" && availabilityGroup !== "ALL"
          ? { availability: availabilityGroup }
          : {}),
        ...(audienceMode === "DRIVER" && selectedVehicleTypes.length > 0
          ? { vehicleTypes: selectedVehicleTypes }
          : {}),
        ...(audienceMode === "EMPLOYEE" && selectedTenantId !== "ALL"
          ? { corporateTenantId: selectedTenantId }
          : {}),
        ...(employeeRoles ? { employeeRoles } : {}),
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
  }, [
    audienceMode,
    devicePlatform,
    driverSegment,
    verificationGroup,
    availabilityGroup,
    selectedVehicleTypes,
    selectedTenantId,
    employeeRoleGroup,
    selectedUsers,
    manualPhones,
  ]);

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

  // Load corporate tenants & vehicle categories for group filters
  useEffect(() => {
    let active = true;
    void adminApi
      .getCorporateTenants({ limit: 100 })
      .then((res) => {
        if (active && Array.isArray(res?.items)) {
          setCorporateTenants(res.items);
        }
      })
      .catch(() => null);
    void adminApi
      .getPricingTiers()
      .then((tiers) => {
        if (active && Array.isArray(tiers) && tiers.length > 0) {
          const names = Array.from(
            new Set(
              tiers
                .map((t) => String(t.vehicleType || "").trim().toUpperCase())
                .filter(Boolean),
            ),
          );
          if (names.length > 0) setVehicleTypeOptions(names);
        }
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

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
            role: specificAppFilter !== "ALL" ? specificAppFilter : undefined,
            search: userSearchQuery.trim() || undefined,
            limit: 30,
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
  }, [audienceMode, specificAppFilter, userSearchQuery]);

  // Load searchable users when Test Notification modal is open in USER mode
  useEffect(() => {
    if (!isTestPushOpen || testTargetMode !== "USER") return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingTestUsers(true);
      try {
        const list = await adminApi
          .getUsers({
            status: "ACTIVE",
            role: testAppFilter !== "ALL" ? testAppFilter : undefined,
            search: testUserSearch.trim() || undefined,
            limit: 25,
          })
          .catch(() => [] as UserListItem[]);
        if (!cancelled) {
          setTestDirectoryUsers(Array.isArray(list) ? list : []);
        }
      } finally {
        if (!cancelled) setLoadingTestUsers(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isTestPushOpen, testTargetMode, testAppFilter, testUserSearch]);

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
    setUploadedImageName("");
    setActionUrl("");
    setSelectedUsers([]);
    setManualPhones([]);
    setUserSearchQuery("");
    setDevicePlatform("ALL");
    setDriverSegment("ALL");
    setVerificationGroup("ALL");
    setAvailabilityGroup("ALL");
    setSelectedVehicleTypes([]);
    setSelectedTenantId("ALL");
    setEmployeeRoleGroup("ALL");
  }

  async function handleUploadBannerImage(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingBanner(true);
    try {
      const res = await adminApi.uploadAdminMedia(file, "notification_banner");
      const resolvedUrl = resolveDocumentUrl(res.signedUrl || res.url);
      setImageUrl(resolvedUrl);
      setUploadedImageName(res.fileName || file.name);
      setAlert({
        type: "success",
        message: `Notification image "${res.fileName || file.name}" uploaded successfully.`,
      });
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to upload notification image.",
      });
    } finally {
      setUploadingBanner(false);
    }
  }

  async function handleUploadTestImage(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingTestImage(true);
    try {
      const res = await adminApi.uploadAdminMedia(file, "notification_banner");
      const resolvedUrl = resolveDocumentUrl(res.signedUrl || res.url);
      setTestImageUrl(resolvedUrl);
      setTestImageName(res.fileName || file.name);
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to upload test notification image.",
      });
    } finally {
      setUploadingTestImage(false);
    }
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
        actionUrl: actionUrl.trim() || undefined,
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
      const requestError =
        err?.message ||
        "Failed to dispatch notification. Please verify FCM credentials and backend status.";
      if (operationId) {
        try {
          const progress =
            await adminApi.getNotificationBroadcastProgress(operationId);
          setBroadcastProgress(progress);
        } catch {
          setBroadcastProgress((current) =>
            current
              ? {
                  ...current,
                  phase: "FAILED",
                  updatedAt: new Date().toISOString(),
                  failureMessage: requestError,
                }
              : current,
          );
          setBroadcastProgressError(null);
        }
      }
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
    setTestImageName(uploadedImageName);
    setIsTestPushOpen(true);
  }

  async function handleSendTestPush() {
    const manualTarget = testPhoneOrToken.trim();
    if (testTargetMode === "USER" && !testSelectedUser) {
      setAlert({
        type: "error",
        message:
          "Please select a user from Driver, Vendor, or Employee app to send a test notification.",
      });
      return;
    }
    if (testTargetMode === "MANUAL" && !manualTarget) {
      setAlert({
        type: "error",
        message:
          "Please enter a phone number or FCM registration token to send a test notification.",
      });
      return;
    }

    setSendingTest(true);
    try {
      const isToken =
        testTargetMode === "MANUAL" &&
        (manualTarget.length > 30 || manualTarget.includes(":"));
      const payload: TestPushPayload = {
        title: testTitle.trim() || "AdhocX Test Notification",
        body:
          testBody.trim() ||
          "This is a live test notification from AdhocX Push Notifications.",
        imageUrl: testImageUrl.trim() || undefined,
        actionUrl: actionUrl.trim() || undefined,
        targetUserId:
          testTargetMode === "USER" ? testSelectedUser?.id : undefined,
        targetToken:
          testTargetMode === "MANUAL" && isToken ? manualTarget : undefined,
        targetPhone:
          testTargetMode === "MANUAL" && !isToken ? manualTarget : undefined,
        data: { test: "true", sentAt: new Date().toISOString() },
      };

      const targetLabel =
        testTargetMode === "USER"
          ? `${testSelectedUser?.fullName || testSelectedUser?.phone || testSelectedUser?.id} (${testSelectedUser?.role || "USER"})`
          : manualTarget;

      const res = await adminApi.sendTestPushNotification(payload);
      if (res.totalTokens === 0) {
        setAlert({
          type: "success",
          message: `User identified and in-app notification saved for ${targetLabel} (no active FCM device token registered yet).`,
        });
      } else if (res.successCount > 0) {
        setAlert({
          type: "success",
          message: `FCM accepted the test notification for ${targetLabel} across ${res.successCount} device(s)${res.failureCount > 0 ? ` (${res.failureCount} failed)` : ""}.`,
        });
      } else if (res.failureCount === 0) {
        setAlert({
          type: "success",
          message: `No FCM provider response was received. The test notification remains pending for ${res.totalTokens} device(s).`,
        });
      } else {
        setAlert({
          type: "error",
          message: `Test push submission failed (${res.failureCount} failed). Verify the recipient or FCM device token.`,
        });
      }

      setIsTestPushOpen(false);
      await loadData();
    } catch (err: any) {
      setAlert({
        type: "error",
        message:
          err?.message ||
          "Failed to send test notification. Verify recipient phone, user, or FCM token.",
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
          className="inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"
          style={{
            padding: "0.25rem 0.625rem",
            background: "rgba(217, 119, 6, 0.1)",
            color: "#B45309",
            border: "1px solid rgba(217, 119, 6, 0.25)",
          }}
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
          className="inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"
          style={{
            padding: "0.25rem 0.625rem",
            background: "rgba(217, 119, 6, 0.1)",
            color: "#B45309",
            border: "1px solid rgba(217, 119, 6, 0.25)",
          }}
        >
          <UserCheck size={12} />
          Specific Users ({userIds.length})
        </span>
      );
    }

    const role = (c.targetRole || c.targetFilter?.role || "ALL").toUpperCase();
    if (role === "DRIVER" || role === "DRIVER_APP") {
      return (
        <span
          className="inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"
          style={{
            padding: "0.25rem 0.625rem",
            background: "rgba(22, 163, 74, 0.1)",
            color: "#15803D",
            border: "1px solid rgba(22, 163, 74, 0.25)",
          }}
        >
          <Car size={12} />
          Driver App
        </span>
      );
    }

    if (role === "VENDOR" || role === "VENDOR_APP") {
      return (
        <span
          className="inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"
          style={{
            padding: "0.25rem 0.625rem",
            background: "rgba(2, 132, 199, 0.1)",
            color: "#0369A1",
            border: "1px solid rgba(2, 132, 199, 0.25)",
          }}
        >
          <Building2 size={12} />
          Vendor App
        </span>
      );
    }

    if (role === "EMPLOYEE" || role === "EMPLOYEE_APP") {
      return (
        <span
          className="inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"
          style={{
            padding: "0.25rem 0.625rem",
            background: "rgba(124, 58, 237, 0.1)",
            color: "#6D28D9",
            border: "1px solid rgba(124, 58, 237, 0.25)",
          }}
        >
          <Briefcase size={12} />
          Employee App
        </span>
      );
    }

    return (
      <span
        className="inline-flex items-center rounded-full text-sm font-semibold whitespace-nowrap gap-tight"
        style={{
          padding: "0.25rem 0.625rem",
          background: BLUE_SUBTLE,
          color: BLUE_HOVER,
          border: `1px solid ${BLUE_BORDER}`,
        }}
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
        bg: string;
        color: string;
        border: string;
        icon: React.ReactNode;
      }
    > = {
      DELIVERED: {
        label: "Delivered",
        bg: "var(--color-success-bg)",
        color: "var(--color-success)",
        border: "var(--color-success-border)",
        icon: <CheckCircle2 size={13} />,
      },
      FAILED: {
        label: "Failed",
        bg: "var(--color-danger-bg)",
        color: "var(--color-danger)",
        border: "var(--color-danger-border)",
        icon: <XCircle size={13} />,
      },
      PENDING: {
        label: "Pending",
        bg: "var(--color-warning-bg)",
        color: "var(--color-warning)",
        border: "var(--color-warning-border)",
        icon: <Clock3 size={12} />,
      },
      PARTIAL: {
        label: "Partial",
        bg: "var(--color-warning-bg)",
        color: "var(--color-warning)",
        border: "var(--color-warning-border)",
        icon: <Clock3 size={12} />,
      },
      SENT: {
        label: "Sent",
        bg: BLUE_SUBTLE,
        color: BLUE_TEXT,
        border: BLUE_BORDER,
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
        className="inline-flex flex-col items-start"
        style={{ gap: "0.2rem" }}
      >
        <span
          className="inline-flex items-center rounded-full text-sm font-bold whitespace-nowrap gap-tight"
          style={{
            padding: "0.25rem 0.65rem",
            background: cfg.bg,
            color: cfg.color,
            border: `1px solid ${cfg.border}`,
          }}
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
    let roleText = "All Apps & Users";
    if (audienceMode === "SPECIFIC") {
      roleText = `Specific Users (${specificCount} selected)`;
    } else if (audienceMode === "DRIVER") {
      const parts = ["Driver App"];
      if (driverSegment === "FLEET") parts.push("Fleet Drivers");
      if (driverSegment === "INDEPENDENT") parts.push("Independent Drivers");
      if (verificationGroup !== "ALL") parts.push(verificationGroup);
      if (availabilityGroup !== "ALL") parts.push(availabilityGroup);
      if (selectedVehicleTypes.length > 0)
        parts.push(selectedVehicleTypes.join("/"));
      roleText = parts.join(" · ");
    } else if (audienceMode === "VENDOR") {
      roleText =
        verificationGroup !== "ALL"
          ? `Vendor App · ${verificationGroup}`
          : "Vendor App";
    } else if (audienceMode === "EMPLOYEE") {
      const parts = ["Employee App"];
      if (employeeRoleGroup === "EMPLOYEES_ONLY") parts.push("Employees Only");
      if (employeeRoleGroup === "MANAGERS_ONLY")
        parts.push("Admins & Managers");
      if (selectedTenantId !== "ALL") {
        const tenant = corporateTenants.find((t) => t.id === selectedTenantId);
        if (tenant) parts.push(tenant.name);
      }
      roleText = parts.join(" · ");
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
        <div className="flex items-center gap-3" style={{ maxWidth: "340px" }}>
          {c.imageUrl && (
            <img
              src={c.imageUrl}
              alt=""
              className="rounded-sm object-cover border border-subtle flex-shrink-0"
              style={{ width: "36px", height: "36px" }}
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
          leftIcon={<Eye size={13} color={BLUE_TEXT} />}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedCampaign(c);
          }}
          style={{
            borderColor: BLUE_BORDER,
            color: BLUE_HOVER,
            background: "var(--bg-card)",
          }}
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
        className="w-full"
        style={{ marginTop: "0.1rem" }}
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
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: "1rem",
          }}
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
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                gap: "0.75rem",
              }}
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
                      <th style={{ textAlign: "right" }}>Active Tokens</th>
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
                          className="font-semibold text-primary tabular-nums"
                          style={{ textAlign: "right" }}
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
        <Card padding="lg" style={{ width: "100%" }}>
          <div className="flex flex-col gap-6">
            {/* Section Header */}
            <div
              className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-subtle"
              style={{ paddingTop: "0.15rem" }}
            >
              <div>
                <h2
                  className="font-bold text-primary m-0 text-title-md"
                  style={{ letterSpacing: "-0.015em" }}
                >
                  Create Notification
                </h2>
                <p
                  className="text-base text-secondary"
                  style={{ margin: "0.2rem 0 0 0" }}
                >
                  Compose your push message, select the target audience, and
                  send via Firebase Cloud Messaging.
                </p>
              </div>
              <div
                className="inline-flex items-center rounded-full font-semibold gap-snug text-body-sm"
                style={{
                  padding: "0.35rem 0.75rem",
                  background: BLUE_SUBTLE,
                  color: BLUE_HOVER,
                  border: `1px solid ${BLUE_BORDER}`,
                }}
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
            <div className="flex flex-col" style={{ gap: "1.15rem" }}>
              <div
                className="grid"
                style={{
                  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                  gap: "1.15rem",
                }}
              >
                {/* Notification Title */}
                <div>
                  <div className="flex justify-between items-center mb-compact">
                    <label
                      htmlFor="notif-title"
                      className="font-semibold text-primary text-body-lg"
                    >
                      Notification Title{" "}
                      <span style={{ color: "#DC2626" }}>*</span>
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
                    onFocus={applyBlueFocus}
                    onBlur={clearBlueFocus}
                    style={inputBaseStyle}
                  />
                </div>

                {/* Banner Image Upload (replaces URL link) */}
                <div>
                  <div className="flex justify-between items-center mb-compact">
                    <label className="font-semibold text-primary text-body-lg">
                      Notification Image
                    </label>
                    <span className="text-muted text-label">
                      JPG, PNG or WEBP (optional, max 10MB)
                    </span>
                  </div>
                  <input
                    ref={bannerFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleUploadBannerImage}
                  />
                  {imageUrl ? (
                    <div
                      className="flex items-center justify-between gap-3 rounded-md border border-subtle bg-card-elevated"
                      style={{ padding: "0.45rem 0.65rem" }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={imageUrl}
                          alt="Uploaded notification banner"
                          className="rounded-sm object-cover border border-subtle flex-shrink-0"
                          style={{ width: "44px", height: "44px" }}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-primary text-body-sm overflow-hidden text-ellipsis whitespace-nowrap">
                            {uploadedImageName || "Uploaded banner image"}
                          </div>
                          <div className="text-2xs text-success font-medium">
                            Ready to attach to push notification
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => bannerFileInputRef.current?.click()}
                          disabled={uploadingBanner}
                        >
                          {uploadingBanner ? "Uploading..." : "Replace"}
                        </Button>
                        <button
                          type="button"
                          onClick={() => {
                            setImageUrl("");
                            setUploadedImageName("");
                          }}
                          title="Remove uploaded image"
                          className="border-0 cursor-pointer text-muted flex items-center"
                          style={{ background: "none", padding: "0.25rem" }}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => bannerFileInputRef.current?.click()}
                      disabled={uploadingBanner}
                      className="w-full flex items-center justify-between gap-3 rounded-md cursor-pointer text-left"
                      style={{
                        padding: "0.55rem 0.8rem",
                        border: `1px dashed ${BLUE_BORDER}`,
                        background: "var(--bg-card-elevated)",
                        color: "var(--text-primary)",
                        fontFamily: "inherit",
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="flex items-center justify-center rounded-md flex-shrink-0"
                          style={{
                            width: "30px",
                            height: "30px",
                            background: BLUE_SUBTLE,
                            color: BLUE_PRIMARY,
                          }}
                        >
                          <ImageIcon size={15} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-primary text-body-sm">
                            {uploadingBanner
                              ? "Uploading image..."
                              : "Upload notification banner image"}
                          </div>
                          <div className="text-2xs text-muted">
                            Stored securely and delivered in rich push alerts
                          </div>
                        </div>
                      </div>
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-semibold flex-shrink-0"
                        style={{ color: BLUE_TEXT }}
                      >
                        <UploadCloud size={14} />
                        Choose File
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Optional Target Screen / Deep Link */}
              <div>
                <div className="flex justify-between items-center mb-compact">
                  <label
                    htmlFor="notif-action-route"
                    className="font-semibold text-primary text-body-lg"
                  >
                    Tap Action / Destination Screen
                  </label>
                  <span className="text-muted text-label">
                    Where the app opens when tapped (optional)
                  </span>
                </div>
                <select
                  id="notif-action-route"
                  value={actionUrl}
                  onChange={(e) => setActionUrl(e.target.value)}
                  style={inputBaseStyle}
                >
                  <option value="">Default (Notifications Center / Feed)</option>
                  <option value="/notifications">Notifications Feed (/notifications)</option>
                  <option value="/opportunities">Driver Opportunities (/opportunities)</option>
                  <option value="/trips">Trips & Rides (/trips)</option>
                  <option value="/wallet">Wallet & Earnings (/wallet)</option>
                  <option value="/kyc">KYC & Verification (/kyc)</option>
                  <option value="/support">Help & Support (/support)</option>
                </select>
              </div>

              {/* Notification Message */}
              <div>
                <div className="flex justify-between items-center mb-compact">
                  <label
                    htmlFor="notif-message"
                    className="font-semibold text-primary text-body-lg"
                  >
                    Notification Message{" "}
                    <span style={{ color: "#DC2626" }}>*</span>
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
                  onFocus={applyBlueFocus}
                  onBlur={clearBlueFocus}
                  style={{
                    ...inputBaseStyle,
                    resize: "vertical",
                    lineHeight: 1.5,
                  }}
                />
              </div>
            </div>

            {/* 3. AUDIENCE SELECTION */}
            <div
              className="border-t border-subtle"
              style={{ paddingTop: "1.45rem" }}
            >
              <div style={{ marginBottom: "0.85rem" }}>
                <h3 className="font-bold text-primary m-0 text-title-sm">
                  Audience Selection
                </h3>
                <p
                  className="text-secondary text-body-sm"
                  style={{ margin: "0.15rem 0 0 0" }}
                >
                  Choose who should receive this notification.
                </p>
              </div>

              <div
                className="grid"
                style={{
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: "0.875rem",
                }}
              >
                {AUDIENCE_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  const isSelected = audienceMode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setAudienceMode(option.id)}
                      className="text-left rounded-lg cursor-pointer flex items-start gap-3"
                      style={{
                        padding: "0.95rem 1.05rem",
                        border: isSelected
                          ? `2px solid ${BLUE_FOCUS}`
                          : "1px solid var(--border-subtle)",
                        background: isSelected ? BLUE_SUBTLE : "var(--bg-card)",
                        transition: "all 0.16s ease",
                        fontFamily: "inherit",
                      }}
                    >
                      <div
                        className="flex items-center justify-center flex-shrink-0"
                        style={{
                          width: "34px",
                          height: "34px",
                          borderRadius: "8px",
                          background: isSelected
                            ? BLUE_PRIMARY
                            : "var(--bg-card-elevated)",
                          color: isSelected
                            ? "#FFFFFF"
                            : "var(--text-secondary)",
                        }}
                      >
                        <Icon size={17} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-primary text-body-xl">
                            {option.label}
                          </span>
                          <span
                            className="rounded-full inline-flex items-center justify-center flex-shrink-0"
                            style={{
                              width: "16px",
                              height: "16px",
                              border: `2px solid ${isSelected ? BLUE_FOCUS : "var(--border-light)"}`,
                            }}
                          >
                            {isSelected && (
                              <span
                                className="rounded-full"
                                style={{
                                  width: "8px",
                                  height: "8px",
                                  background: BLUE_PRIMARY,
                                }}
                              />
                            )}
                          </span>
                        </div>
                        <p
                          className="mt-1 mr-0 mb-0 ml-0 text-secondary"
                          style={{ fontSize: "0.775rem", lineHeight: 1.35 }}
                        >
                          {option.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Group Refinement Filters for Specific App / Group Targeting */}
              {(audienceMode === "DRIVER" ||
                audienceMode === "VENDOR" ||
                audienceMode === "EMPLOYEE") && (
                <div
                  className="mt-4 rounded-md bg-card-elevated flex flex-col gap-3"
                  style={{
                    padding: "0.95rem 1.1rem",
                    border: `1px solid ${BLUE_BORDER}`,
                  }}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="inline-flex items-center gap-2 font-bold text-primary text-body-lg">
                      <SlidersHorizontal size={15} color={BLUE_PRIMARY} />
                      Specific Group Filters
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDriverSegment("ALL");
                        setVerificationGroup("ALL");
                        setAvailabilityGroup("ALL");
                        setSelectedVehicleTypes([]);
                        setSelectedTenantId("ALL");
                        setEmployeeRoleGroup("ALL");
                      }}
                      className="text-xs font-semibold border-0 cursor-pointer"
                      style={{ background: "none", color: BLUE_TEXT }}
                    >
                      Reset group filters
                    </button>
                  </div>

                  {audienceMode === "DRIVER" && (
                    <div
                      className="grid"
                      style={{
                        gridTemplateColumns:
                          "repeat(auto-fit, minmax(190px, 1fr))",
                        gap: "0.75rem",
                      }}
                    >
                      <div>
                        <label className="block text-xs font-semibold text-secondary mb-1">
                          Driver Segment
                        </label>
                        <select
                          value={driverSegment}
                          onChange={(e) =>
                            setDriverSegment(
                              e.target.value as "ALL" | "FLEET" | "INDEPENDENT",
                            )
                          }
                          style={inputBaseStyle}
                        >
                          <option value="ALL">All Drivers (Fleet & Independent)</option>
                          <option value="FLEET">Fleet Drivers Only</option>
                          <option value="INDEPENDENT">Independent Drivers Only</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-secondary mb-1">
                          KYC Verification Status
                        </label>
                        <select
                          value={verificationGroup}
                          onChange={(e) => setVerificationGroup(e.target.value)}
                          style={inputBaseStyle}
                        >
                          <option value="ALL">All Verification States</option>
                          <option value="VERIFIED">Verified Drivers</option>
                          <option value="PENDING">Pending KYC</option>
                          <option value="UNDER_REVIEW">Under Review</option>
                          <option value="REJECTED">Rejected KYC</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-secondary mb-1">
                          Live Availability
                        </label>
                        <select
                          value={availabilityGroup}
                          onChange={(e) => setAvailabilityGroup(e.target.value)}
                          style={inputBaseStyle}
                        >
                          <option value="ALL">All Availability States</option>
                          <option value="AVAILABLE">Online / Available</option>
                          <option value="ON_TRIP">Currently On Trip</option>
                          <option value="OFFLINE">Offline</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-secondary mb-1">
                          Vehicle Categories
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {vehicleTypeOptions.map((vt) => {
                            const active = selectedVehicleTypes.includes(vt);
                            return (
                              <button
                                key={vt}
                                type="button"
                                onClick={() =>
                                  setSelectedVehicleTypes((prev) =>
                                    prev.includes(vt)
                                      ? prev.filter((item) => item !== vt)
                                      : [...prev, vt],
                                  )
                                }
                                className="rounded-full text-2xs font-bold cursor-pointer"
                                style={{
                                  padding: "0.22rem 0.55rem",
                                  border: `1px solid ${active ? BLUE_FOCUS : "var(--border-subtle)"}`,
                                  background: active
                                    ? BLUE_PRIMARY
                                    : "var(--bg-card)",
                                  color: active
                                    ? "#FFFFFF"
                                    : "var(--text-secondary)",
                                  fontFamily: "inherit",
                                }}
                              >
                                {vt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {audienceMode === "VENDOR" && (
                    <div style={{ maxWidth: "280px" }}>
                      <label className="block text-xs font-semibold text-secondary mb-1">
                        Vendor Verification Group
                      </label>
                      <select
                        value={verificationGroup}
                        onChange={(e) => setVerificationGroup(e.target.value)}
                        style={inputBaseStyle}
                      >
                        <option value="ALL">All Active Vendors</option>
                        <option value="VERIFIED">Verified Vendors Only</option>
                        <option value="PENDING">Pending Verification</option>
                        <option value="UNDER_REVIEW">Under Review</option>
                      </select>
                    </div>
                  )}

                  {audienceMode === "EMPLOYEE" && (
                    <div
                      className="grid"
                      style={{
                        gridTemplateColumns:
                          "repeat(auto-fit, minmax(220px, 1fr))",
                        gap: "0.75rem",
                      }}
                    >
                      <div>
                        <label className="block text-xs font-semibold text-secondary mb-1">
                          Corporate Company / Tenant
                        </label>
                        <select
                          value={selectedTenantId}
                          onChange={(e) => setSelectedTenantId(e.target.value)}
                          style={inputBaseStyle}
                        >
                          <option value="ALL">All Corporate Companies</option>
                          {corporateTenants.map((tenant) => (
                            <option key={tenant.id} value={tenant.id}>
                              {tenant.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-secondary mb-1">
                          Corporate Role Group
                        </label>
                        <select
                          value={employeeRoleGroup}
                          onChange={(e) =>
                            setEmployeeRoleGroup(
                              e.target.value as
                                | "ALL"
                                | "EMPLOYEES_ONLY"
                                | "MANAGERS_ONLY",
                            )
                          }
                          style={inputBaseStyle}
                        >
                          <option value="ALL">
                            All Employee App Users (Riders & Managers)
                          </option>
                          <option value="EMPLOYEES_ONLY">
                            Commuting Employees Only
                          </option>
                          <option value="MANAGERS_ONLY">
                            Corporate Admins & Managers Only
                          </option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Specific Users Picker */}
              {audienceMode === "SPECIFIC" && (
                <div
                  className="mt-4 rounded-md bg-card-elevated flex flex-col gap-relaxed"
                  style={{
                    padding: "1rem 1.15rem",
                    border: `1px solid ${BLUE_BORDER}`,
                  }}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="font-bold text-primary text-body-lg">
                      Select Specific Users Across Apps
                    </span>
                    <span
                      className="font-semibold text-compact"
                      style={{ color: BLUE_HOVER }}
                    >
                      {specificCount} {specificCount === 1 ? "user" : "users"}{" "}
                      selected
                    </span>
                  </div>

                  {/* Filter User Directory by App */}
                  <div className="flex flex-wrap gap-1.5">
                    {APP_USER_FILTER_OPTIONS.map((appOpt) => {
                      const active = specificAppFilter === appOpt.id;
                      return (
                        <button
                          key={appOpt.id}
                          type="button"
                          onClick={() => setSpecificAppFilter(appOpt.id)}
                          className="rounded-full text-xs font-semibold cursor-pointer"
                          style={{
                            padding: "0.25rem 0.65rem",
                            border: `1px solid ${active ? BLUE_FOCUS : "var(--border-subtle)"}`,
                            background: active ? BLUE_PRIMARY : "var(--bg-card)",
                            color: active ? "#FFFFFF" : "var(--text-secondary)",
                            fontFamily: "inherit",
                          }}
                        >
                          {appOpt.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Chips */}
                  {specificCount > 0 && (
                    <div className="flex flex-wrap gap-snug">
                      {selectedUsers.map((u) => (
                        <span
                          key={u.id}
                          className="inline-flex items-center rounded-full bg-card font-semibold gap-compact text-compact"
                          style={{
                            padding: "0.25rem 0.6rem",
                            border: `1px solid ${BLUE_BORDER}`,
                            color: BLUE_HOVER,
                          }}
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
                            className="border-0 cursor-pointer text-muted inline-flex p-0"
                            style={{ background: "none" }}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                      {manualPhones.map((phone) => (
                        <span
                          key={phone}
                          className="inline-flex items-center rounded-full bg-card font-semibold gap-compact text-compact"
                          style={{
                            padding: "0.25rem 0.6rem",
                            border: `1px solid ${BLUE_BORDER}`,
                            color: BLUE_HOVER,
                          }}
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
                            className="border-0 cursor-pointer text-muted inline-flex p-0"
                            style={{ background: "none" }}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Search & Add Phone Row */}
                  <div className="flex flex-wrap" style={{ gap: "0.65rem" }}>
                    <div
                      className="relative flex-1"
                      style={{ minWidth: "220px" }}
                    >
                      <Search
                        size={15}
                        style={{
                          position: "absolute",
                          left: "0.75rem",
                          top: "50%",
                          transform: "translateY(-50%)",
                          color: "var(--text-muted)",
                          pointerEvents: "none",
                        }}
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
                        onFocus={applyBlueFocus}
                        onBlur={clearBlueFocus}
                        style={{
                          ...inputBaseStyle,
                          paddingLeft: "2.2rem",
                          paddingTop: "0.5rem",
                          paddingBottom: "0.5rem",
                        }}
                      />
                    </div>
                    {searchLooksLikePhone && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        leftIcon={<Plus size={14} />}
                        onClick={handleAddManualPhone}
                        style={{
                          borderColor: BLUE_FOCUS,
                          color: BLUE_TEXT,
                          background: "var(--bg-card)",
                        }}
                      >
                        Add Phone
                      </Button>
                    )}
                  </div>

                  {/* User Directory List */}
                  <div
                    className="overflow-y-auto rounded-md border border-subtle bg-card"
                    style={{ maxHeight: "190px" }}
                  >
                    {loadingUsers ? (
                      <div
                        className="text-center text-muted text-body-sm"
                        style={{ padding: "1.1rem" }}
                      >
                        Loading active users...
                      </div>
                    ) : availableUsers.length === 0 ? (
                      <div
                        className="text-center text-muted text-body-sm"
                        style={{ padding: "1.1rem" }}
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
                            className="w-full flex items-center justify-between gap-3 border-0 border-b border-subtle cursor-pointer text-left"
                            style={{
                              padding: "0.6rem 0.85rem",
                              background: checked ? BLUE_SUBTLE : "transparent",
                              fontFamily: "inherit",
                            }}
                          >
                            <div
                              className="flex items-center min-w-0"
                              style={{ gap: "0.65rem" }}
                            >
                              <span
                                className="inline-flex items-center justify-center flex-shrink-0"
                                style={{
                                  width: "16px",
                                  height: "16px",
                                  borderRadius: "4px",
                                  border: `1.5px solid ${checked ? BLUE_FOCUS : "var(--border-light)"}`,
                                  background: checked
                                    ? BLUE_PRIMARY
                                    : "var(--bg-card)",
                                  color: "#FFFFFF",
                                }}
                              >
                                {checked && <Check size={11} strokeWidth={3} />}
                              </span>
                              <div className="min-w-0">
                                <div
                                  className="font-semibold text-primary overflow-hidden text-ellipsis whitespace-nowrap"
                                  style={{ fontSize: "0.825rem" }}
                                >
                                  {user.fullName || "Unnamed User"}
                                </div>
                                <div className="text-muted text-control">
                                  {user.phone || user.email || user.id}
                                </div>
                              </div>
                            </div>
                            <span
                              className="text-xs font-bold uppercase rounded-full bg-card-elevated text-secondary border border-subtle flex-shrink-0"
                              style={{ padding: "0.15rem 0.5rem" }}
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
                <div style={{ marginBottom: "0.85rem" }}>
                  <h4 className="font-bold text-primary m-0 text-title-xs">
                    Device Platform Filter
                  </h4>
                  <p
                    className="text-secondary text-body-sm"
                    style={{ margin: "0.15rem 0 0 0" }}
                  >
                    Target specific device operating systems or broadcast to all active endpoints.
                  </p>
                </div>
                <div
                  className="grid"
                  style={{
                    gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                    gap: "0.875rem",
                  }}
                >
                  {DEVICE_PLATFORM_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const isSelected = devicePlatform === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setDevicePlatform(option.id)}
                        className="text-left rounded-lg cursor-pointer flex items-start gap-3"
                        style={{
                          padding: "0.85rem 1rem",
                          border: isSelected
                            ? `2px solid ${BLUE_FOCUS}`
                            : "1px solid var(--border-subtle)",
                          background: isSelected ? BLUE_SUBTLE : "var(--bg-card)",
                          transition: "all 0.16s ease",
                          fontFamily: "inherit",
                        }}
                      >
                        <div
                          className="flex items-center justify-center flex-shrink-0"
                          style={{
                            width: "32px",
                            height: "32px",
                            borderRadius: "8px",
                            background: isSelected
                              ? BLUE_PRIMARY
                              : "var(--bg-card-elevated)",
                            color: isSelected
                              ? "#FFFFFF"
                              : "var(--text-secondary)",
                          }}
                        >
                          <Icon size={16} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-primary text-body-lg">
                              {option.label}
                            </span>
                            <span
                              className="rounded-full inline-flex items-center justify-center flex-shrink-0"
                              style={{
                                width: "15px",
                                height: "15px",
                                border: `2px solid ${isSelected ? BLUE_FOCUS : "var(--border-light)"}`,
                              }}
                            >
                              {isSelected && (
                                <span
                                  className="rounded-full"
                                  style={{
                                    width: "7px",
                                    height: "7px",
                                    background: BLUE_PRIMARY,
                                  }}
                                />
                              )}
                            </span>
                          </div>
                          <p
                            className="mt-1 mr-0 mb-0 ml-0 text-secondary"
                            style={{ fontSize: "0.75rem", lineHeight: 1.3 }}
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
                className="mt-5 p-4 rounded-lg border flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
                style={{
                  background: "var(--bg-card-elevated)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ background: BLUE_SUBTLE, color: BLUE_PRIMARY }}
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"
                    style={{
                      background: "rgba(16, 185, 129, 0.12)",
                      color: "#10B981",
                      border: "1px solid rgba(16, 185, 129, 0.25)",
                    }}
                  >
                    <Users size={13} />
                    {audienceEstimate.matchingUsers} Target Users
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"
                    style={{
                      background: BLUE_SUBTLE,
                      color: BLUE_PRIMARY,
                      border: `1px solid ${BLUE_BORDER}`,
                    }}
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
                leftIcon={<Smartphone size={16} color={BLUE_TEXT} />}
                onClick={openTestPushModal}
                style={{
                  borderColor: BLUE_BORDER,
                  color: BLUE_HOVER,
                  background: "var(--bg-card)",
                }}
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
            className="flex items-center justify-between flex-wrap gap-relaxed"
            style={{ paddingTop: "0.15rem" }}
          >
            <div>
              <h2
                className="font-bold text-primary m-0 text-title-md"
                style={{ letterSpacing: "-0.015em" }}
              >
                Campaign History
              </h2>
              <p
                className="text-base text-secondary"
                style={{ margin: "0.15rem 0 0 0" }}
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
                      dotColor: null,
                    },
                    {
                      id: "SENT",
                      label: "Sent",
                      count: statusCounts.sent,
                      dotColor: BLUE_TEXT,
                    },
                    {
                      id: "PENDING",
                      label: "Pending",
                      count: statusCounts.pending,
                      dotColor: "var(--color-warning)",
                    },
                    {
                      id: "PARTIAL",
                      label: "Partial",
                      count: statusCounts.partial,
                      dotColor: "var(--color-warning)",
                    },
                    {
                      id: "DELIVERED",
                      label: "Delivered",
                      count: statusCounts.delivered,
                      dotColor: "var(--color-success)",
                    },
                    {
                      id: "FAILED",
                      label: "Failed",
                      count: statusCounts.failed,
                      dotColor: "var(--color-danger)",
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
                      className="rounded-sm border-0 cursor-pointer inline-flex items-center text-control-lg gap-tight"
                      style={{
                        padding: "0.3rem 0.65rem",
                        fontWeight: isActive ? 600 : 500,
                        color: isActive
                          ? "var(--text-primary)"
                          : "var(--text-secondary)",
                        background: isActive
                          ? "var(--bg-surface)"
                          : "transparent",
                        boxShadow: isActive ? "var(--shadow-sm)" : "none",
                        fontFamily: "inherit",
                      }}
                    >
                      {tab.dotColor && (
                        <span
                          className="rounded-full inline-block"
                          style={{
                            width: "7px",
                            height: "7px",
                            background: tab.dotColor,
                          }}
                        />
                      )}
                      <span>{tab.label}</span>
                      <span
                        className="rounded-full text-xs font-bold"
                        style={{
                          padding: "0.05rem 0.4rem",
                          background: isActive ? BLUE_SUBTLE : "var(--bg-base)",
                          color: isActive ? BLUE_TEXT : "var(--text-muted)",
                        }}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search Input */}
              <div
                className="relative"
                style={{ width: "240px", maxWidth: "100%" }}
              >
                <Search
                  size={15}
                  style={{
                    position: "absolute",
                    left: "0.75rem",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--text-muted)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  type="text"
                  placeholder="Search title, message, audience..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={applyBlueFocus}
                  onBlur={clearBlueFocus}
                  style={{
                    ...inputBaseStyle,
                    padding: "0.42rem 1.75rem 0.42rem 2.1rem",
                    fontSize: "0.8rem",
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear campaign search"
                    className="absolute center-y border-0 text-muted cursor-pointer flex top-1/2"
                    style={{
                      right: "0.55rem",
                      background: "none",
                      padding: "0.15rem",
                    }}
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
        subtitle="Verify live Firebase Cloud Messaging delivery to any user across Driver, Vendor, or Employee app"
        size="md"
        maxWidth="560px"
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
              disabled={
                (testTargetMode === "USER"
                  ? !testSelectedUser
                  : !testPhoneOrToken.trim()) ||
                sendingTest ||
                uploadingTestImage
              }
              loading={sendingTest}
            >
              {sendingTest ? "Sending..." : "Send Test Notification"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col" style={{ gap: "0.9rem" }}>
          {/* Target Mode Toggle */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTestTargetMode("USER")}
              className="flex-1 rounded-md text-xs font-semibold cursor-pointer"
              style={{
                padding: "0.45rem 0.7rem",
                border: `1px solid ${testTargetMode === "USER" ? BLUE_FOCUS : "var(--border-subtle)"}`,
                background:
                  testTargetMode === "USER" ? BLUE_SUBTLE : "var(--bg-card)",
                color:
                  testTargetMode === "USER"
                    ? BLUE_HOVER
                    : "var(--text-secondary)",
                fontFamily: "inherit",
              }}
            >
              Pick User (Driver / Vendor / Employee)
            </button>
            <button
              type="button"
              onClick={() => setTestTargetMode("MANUAL")}
              className="flex-1 rounded-md text-xs font-semibold cursor-pointer"
              style={{
                padding: "0.45rem 0.7rem",
                border: `1px solid ${testTargetMode === "MANUAL" ? BLUE_FOCUS : "var(--border-subtle)"}`,
                background:
                  testTargetMode === "MANUAL" ? BLUE_SUBTLE : "var(--bg-card)",
                color:
                  testTargetMode === "MANUAL"
                    ? BLUE_HOVER
                    : "var(--text-secondary)",
                fontFamily: "inherit",
              }}
            >
              Phone Number or FCM Token
            </button>
          </div>

          {testTargetMode === "USER" ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-1.5">
                {APP_USER_FILTER_OPTIONS.map((appOpt) => {
                  const active = testAppFilter === appOpt.id;
                  return (
                    <button
                      key={appOpt.id}
                      type="button"
                      onClick={() => setTestAppFilter(appOpt.id)}
                      className="rounded-full text-xs font-semibold cursor-pointer"
                      style={{
                        padding: "0.2rem 0.6rem",
                        border: `1px solid ${active ? BLUE_FOCUS : "var(--border-subtle)"}`,
                        background: active ? BLUE_PRIMARY : "var(--bg-card)",
                        color: active ? "#FFFFFF" : "var(--text-secondary)",
                        fontFamily: "inherit",
                      }}
                    >
                      {appOpt.label}
                    </button>
                  );
                })}
              </div>

              <Input
                id="test-user-search"
                label="Search Recipient User"
                placeholder="Search by name, phone, or email..."
                value={testUserSearch}
                onChange={(e) => setTestUserSearch(e.target.value)}
              />

              {testSelectedUser && (
                <div
                  className="flex items-center justify-between rounded-md"
                  style={{
                    padding: "0.45rem 0.7rem",
                    background: BLUE_SUBTLE,
                    border: `1px solid ${BLUE_BORDER}`,
                  }}
                >
                  <div className="text-xs font-semibold text-primary">
                    Selected: {testSelectedUser.fullName || testSelectedUser.phone}{" "}
                    ({testSelectedUser.role})
                  </div>
                  <button
                    type="button"
                    onClick={() => setTestSelectedUser(null)}
                    className="border-0 cursor-pointer text-muted"
                    style={{ background: "none" }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              <div
                className="overflow-y-auto rounded-md border border-subtle bg-card"
                style={{ maxHeight: "150px" }}
              >
                {loadingTestUsers ? (
                  <div className="text-center text-muted text-xs py-3">
                    Searching users...
                  </div>
                ) : testDirectoryUsers.length === 0 ? (
                  <div className="text-center text-muted text-xs py-3">
                    No matching active users found.
                  </div>
                ) : (
                  testDirectoryUsers.map((user) => {
                    const selected = testSelectedUser?.id === user.id;
                    return (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => setTestSelectedUser(user)}
                        className="w-full flex items-center justify-between gap-2 border-0 border-b border-subtle cursor-pointer text-left"
                        style={{
                          padding: "0.45rem 0.7rem",
                          background: selected ? BLUE_SUBTLE : "transparent",
                          fontFamily: "inherit",
                        }}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-primary truncate">
                            {user.fullName || "Unnamed User"}
                          </div>
                          <div className="text-2xs text-muted truncate">
                            {user.phone || user.email || user.id}
                          </div>
                        </div>
                        <span className="text-2xs font-bold uppercase px-2 py-0.5 rounded-full bg-card-elevated border border-subtle text-secondary flex-shrink-0">
                          {user.role || "USER"}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <Input
              id="test-target"
              label="Phone Number or FCM Device Token"
              required
              placeholder="e.g. +91 98765 43210 or FCM token"
              value={testPhoneOrToken}
              onChange={(e) => setTestPhoneOrToken(e.target.value)}
            />
          )}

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

          {/* Test Notification Image Upload */}
          <div>
            <div className="flex justify-between items-center mb-1">
              <span className="text-xs font-semibold text-primary">
                Optional Notification Image
              </span>
              <span className="text-2xs text-muted">JPG, PNG or WEBP</span>
            </div>
            <input
              ref={testImageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleUploadTestImage}
            />
            {testImageUrl ? (
              <div
                className="flex items-center justify-between gap-2 rounded-md border border-subtle bg-card-elevated"
                style={{ padding: "0.4rem 0.6rem" }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={testImageUrl}
                    alt="Test notification preview"
                    className="rounded-sm object-cover border border-subtle flex-shrink-0"
                    style={{ width: "36px", height: "36px" }}
                  />
                  <span className="text-xs font-medium text-primary truncate">
                    {testImageName || "Uploaded banner image"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => testImageInputRef.current?.click()}
                    disabled={uploadingTestImage}
                  >
                    {uploadingTestImage ? "Uploading..." : "Replace"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setTestImageUrl("");
                      setTestImageName("");
                    }}
                    className="border-0 cursor-pointer text-muted"
                    style={{ background: "none" }}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<UploadCloud size={14} />}
                onClick={() => testImageInputRef.current?.click()}
                disabled={uploadingTestImage}
              >
                {uploadingTestImage ? "Uploading..." : "Upload Image"}
              </Button>
            )}
          </div>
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
          <div className="flex flex-col" style={{ gap: "0.38rem" }}>
            <div>
              <strong>Target Audience: </strong>
              <span className="font-semibold" style={{ color: BLUE_TEXT }}>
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
