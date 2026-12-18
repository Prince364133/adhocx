import {
  AdminMetrics,
  BusinessDashboardData,
  DriverListItem,
  DriverDetail,
  VendorListItem,
  UserListItem,
  CorporateVendorDetail,
  VendorFulfillmentResponse,
  UserProfileDetail,
  RequirementListItem,
  TripListItem,
  TripEvent,
  SettlementListItem,
  AuditLogItem,
  DisputeListItem,
  CouponListItem,
  CouponRedemptionItem,
  CouponMetrics,
  CreateCouponPayload,
  UpdateCouponPayload,
  BlogPostItem,
  CreateBlogPostInput,
  UpdateBlogPostInput,
  BlogMetrics,
  AssignmentItem,
  AdminPaymentItem,
  AdminPaymentMetrics,
  VehicleCategory,
  CreateVehicleCategoryPayload,
  UpdateVehicleCategoryPayload,
  CorridorAnalytics,
  OperationalReportData,
  TripFrequencyReport,
  DailyFinancialReport,
  FinancialCompanyOption,
  FinancialCompanySource,
  SupportTicketItem,
  NotificationCampaignItem,
  NotificationCampaignRecipientResponse,
  NotificationCampaignRecipientCounts,
  FleetListItem,
  FleetDetail,
  DriverFleetAssociationItem,
  FleetMetrics,
  DriverFleetMetrics,
  AdminFleetBankAccountSubmission,
  AdminFleetPortalUserItem,
  AdminFleetPayoutItem,
  AdminFleetPayoutMetrics,
  AdminFleetShortfallItem,
  AdminFleetSupportTicket,
  AdminFleetSupportMetrics,
  FleetPayoutStatusType,
  AdminFleetSupportStatusType,
  NotificationBroadcastProgress,
  NotificationMetrics,
  AudienceFilter,
  BroadcastPushPayload,
  TestPushPayload,
  InAppNotificationItem,
  AudienceEstimateResult,
  CorporatePayoutBatch,
  CorporatePayoutBatchListItem,
  CorporatePayoutReconciliation,
  CorporateClientRateCard,
  CorporateDriverRateCard,
  CreateCorporateClientRateCardInput,
  CreateCorporateDriverRateCardInput,
  CorporateInvoiceDispute,
  CorporateCreditNote,
  CorporateSupportTicket,
  CorporateTicketMessage,
  CorporateTicketActivity,
  CorporateTicketStatus,
  CorporateTicketPriority,
  CorporateSosAlert,
  CorporateSosStatus,
  CorporateSosSmsDeliveryItem,
  TripSosAlertItem,
  CorporateTenantListItem,
  CorporateTenantProfile,
  CreateCorporateTenantInput,
  UpdateCorporateTenantInput,
  CorporateOfficeItem,
  CorporateOfficeInput,
  CorporateDepartmentItem,
  CorporateDepartmentInput,
  CorporateEmployeeItem,
  CorporateTransportZoneItem,
  CorporateTransportZoneInput,
  CorporateCompanyUser,
  InviteCorporateCompanyUserInput,
  DistancePricingPlan,
  PlatformPolicyConfig,
  CreateDistancePricingPlanPayload,
  CreatePricingSlabInput,
  PeakHourWindow,
  PricingAuditItem,
  DistanceSimulationResult,
  DigioVerificationItem,
  DigioEntityVerificationsResponse,
  DigioAdminDriverSuiteResult,
  DigioComplianceAlert,
  FinanceDashboardData,
  FinanceCancellationChargeReport,
  FinanceTransactionItem,
  DriverFinancialHistoryDetail,
  PayoutTripBreakdownItem,
  FinanceSyncStatusResponse,
  FeatureFlagItem,
  CreateFeatureFlagPayload,
  UpdateFeatureFlagPayload,
  AnalyticsTrendsData,
  AdminTripLifecycleItem,
  AdminTripLifecycleDetail,
  AdminRequirementOverviewItem,
  FrequencyCohortReport,
  LeadCaptureItem,
  AdminCorporateIntelligence,
  AdminFleetIntelligence,
  AdminVendorIntelligence,
  FinanceEnterpriseSummary,
  CorporateInvoiceListItem,
  AppVersionConfigsResponse,
  AppVersionConfigItem,
} from "./types";

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const port = window.location.port;

    // Direct port 7002 access, localhost, or direct loopback access -> route to local backend API on port 7001
    if (
      port === "7002" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(host)
    ) {
      const protocol = window.location.protocol;
      return `${protocol}//${host}:7001/api/v1`;
    }

    // Use explicit environment variable if set (e.g. Cloudflare Workers deployment)
    if (process.env.NEXT_PUBLIC_API_URL) {
      return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
    }

    // In production domain on Cloudflare Workers, target the API origin directly
    if (host.includes("adhocx.com")) {
      return "https://api.adhocx.com/api/v1";
    }

    return `${window.location.origin}/api/v1`;
  }

  // Use explicit environment variable if set
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  }

  return process.env.NODE_ENV === "production"
    ? "https://api.adhocx.com/api/v1"
    : "http://localhost:7001/api/v1";
}

export function getOpsBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_OPS_URL?.trim().replace(
    /\/+$/,
    "",
  );

  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const port = window.location.port;
    const protocol = window.location.protocol;

    // Local app development routes to the local Ops portal on port 7004.
    if (
      port === "7002" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(host)
    ) {
      return `${protocol}//${host}:7004`;
    }

    if (configured) {
      return configured;
    }

    if (host.includes("adhocx.com")) {
      const opsHost = host.startsWith("admin.")
        ? host.replace(/^admin\./, "ops.")
        : "ops.adhocx.com";
      return `https://${opsHost}`;
    }

    return `${protocol}//${host}:7004`;
  }

  return configured || "http://localhost:7004";
}

export {
  resolveDocumentUrl,
  handleDocumentImageError,
} from "./resolveDocumentUrl";

export function getStoredAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("adhocx_admin_token");
}

export function getStoredAdminUser(): any | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("adhocx_admin_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getStoredAdminRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("adhocx_admin_refresh_token");
}

export function updateAdminTokens(token: string, refreshToken?: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("adhocx_admin_token", token);
  if (refreshToken)
    localStorage.setItem("adhocx_admin_refresh_token", refreshToken);
  document.cookie = `adhocx_admin_token=${encodeURIComponent(token)}; path=/; max-age=${7 * 24 * 3600}; SameSite=Lax`;
}

export function setAdminSession(
  token: string,
  user: any,
  refreshToken?: string,
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("adhocx_admin_token", token);
  if (refreshToken)
    localStorage.setItem("adhocx_admin_refresh_token", refreshToken);
  localStorage.setItem("adhocx_admin_user", JSON.stringify(user));
  // Synchronize cookie for Next.js server-side middleware (7 days)
  document.cookie = `adhocx_admin_token=${encodeURIComponent(token)}; path=/; max-age=${7 * 24 * 3600}; SameSite=Lax`;
  // Dispatch event to notify components of user data change
  window.dispatchEvent(new Event("adminUserUpdated"));
}

export function clearAdminSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem("adhocx_admin_token");
  localStorage.removeItem("adhocx_admin_refresh_token");
  localStorage.removeItem("adhocx_admin_user");
  document.cookie =
    "adhocx_admin_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax";
}

let isAdminRefreshing = false;
let adminRefreshSubscribers: ((token: string | null) => void)[] = [];

function subscribeAdminRefresh(cb: (token: string | null) => void) {
  adminRefreshSubscribers.push(cb);
}

function onAdminRefreshed(token: string | null) {
  adminRefreshSubscribers.forEach((cb) => cb(token));
  adminRefreshSubscribers = [];
}

async function refreshAdminAccessToken(): Promise<string | null> {
  const refreshToken = getStoredAdminRefreshToken();
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) return null;
    const json = await res.json();
    const data = json.data || json;
    if (data?.accessToken) {
      updateAdminTokens(data.accessToken, data.refreshToken || refreshToken);
      return data.accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  formData?: FormData;
  headers?: Record<string, string>;
  token?: string;
  timeoutMs?: number;
  /**
   * When true, a 403 is thrown as an ApiError (so the screen can show its "not authorised" state or a
   * maker-checker refusal) instead of clearing the session. A 401 still signs the admin out.
   */
  allowForbidden?: boolean;
  _retry?: boolean;
};

/**
 * API client for communicating with the AdhocX backend.
 * Handles auth headers, JSON serialization, and error mapping.
 */
export async function apiClient<T = unknown>(
  endpoint: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    formData,
    headers = {},
    token,
    allowForbidden = false,
    timeoutMs = 30000,
  } = options;

  const effectiveFormData =
    formData ?? (typeof FormData !== "undefined" && body instanceof FormData ? body : undefined);

  const requestHeaders: Record<string, string> = {
    ...(effectiveFormData ? {} : { "Content-Type": "application/json" }),
    ...headers,
  };

  const activeToken =
    token ||
    (typeof window !== "undefined"
      ? localStorage.getItem("adhocx_admin_token")
      : null);
  if (activeToken) {
    requestHeaders["Authorization"] = `Bearer ${activeToken}`;
  }

  const baseUrl = getApiBaseUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: requestHeaders,
      body: effectiveFormData ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal: controller.signal,
    });
  } catch (netErr: any) {
    if (netErr.name === "AbortError") {
      throw new ApiError(
        504,
        "Request timed out while contacting the API server. Please check your connection and try again.",
      );
    }
    throw new ApiError(
      503,
      "Unable to reach the API server. Please check your connection.",
    );
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    // Attempt silent refresh token rotation on 401 before signing out
    if (
      response.status === 401 &&
      !endpoint.includes("/auth/") &&
      !options._retry
    ) {
      if (!isAdminRefreshing) {
        isAdminRefreshing = true;
        const newToken = await refreshAdminAccessToken();
        isAdminRefreshing = false;

        if (newToken) {
          onAdminRefreshed(newToken);
          return apiClient<T>(endpoint, {
            ...options,
            token: newToken,
            _retry: true,
          });
        } else {
          onAdminRefreshed(null);
        }
      } else {
        const queuedToken = await new Promise<string | null>((resolve) =>
          subscribeAdminRefresh(resolve),
        );
        if (queuedToken) {
          return apiClient<T>(endpoint, {
            ...options,
            token: queuedToken,
            _retry: true,
          });
        }
      }
    }

    if (
      typeof window !== "undefined" &&
      (response.status === 401 || (response.status === 403 && !allowForbidden))
    ) {
      // Do not trigger global redirect if user is attempting login or verifying session in AdminShell
      if (!endpoint.includes("/auth/admin/login")) {
        clearAdminSession();
        if (
          !window.location.pathname.startsWith("/login") &&
          !endpoint.includes("/auth/admin/verify")
        ) {
          const redirect = encodeURIComponent(window.location.pathname);
          window.location.href = `/login?redirect=${redirect}`;
        }
      }
    }
    const errorBody = await response.json().catch(() => ({}));
    const message =
      (Array.isArray(errorBody.error?.details)
        ? errorBody.error.details.join(", ")
        : null) ||
      errorBody.error?.message ||
      (Array.isArray(errorBody.message)
        ? errorBody.message.join(", ")
        : errorBody.message) ||
      `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message, errorBody);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const json = await response.json();
  if (
    json &&
    typeof json === "object" &&
    "data" in json &&
    "success" in json &&
    (json as any).success === true
  ) {
    return (json as any).data as T;
  }

  return json as T;
}

/** Minimum length of an approval override reason (must match the API). */
export const OVERRIDE_REASON_MIN_LENGTH = 10;

/** The blocking issues from a 400 COMPLIANCE_BLOCKERS approval error, or null for any other error. */
export function complianceBlockersFromError(
  err: unknown,
): DigioComplianceAlert[] | null {
  if (!(err instanceof ApiError) || err.status !== 400) return null;
  const error = (err.body as any)?.error;
  if (error?.code !== "COMPLIANCE_BLOCKERS") return null;
  const issues = error?.details?.issues;
  return Array.isArray(issues)
    ? issues.map((i: any) => ({
        severity: i?.severity === "WARNING" ? "WARNING" : "BLOCKER",
        code: String(i?.code ?? "UNKNOWN"),
        message: String(i?.message ?? ""),
      }))
    : [];
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Convenience methods for common admin operations.
 */
export const adminApi = {
  // Operational Metrics
  getMetrics: () => apiClient<AdminMetrics>("/admin/metrics"),

  getBusinessDashboard: (params?: {
    range?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.range) searchParams.append("range", params.range);
    if (params?.startDate) searchParams.append("startDate", params.startDate);
    if (params?.endDate) searchParams.append("endDate", params.endDate);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<BusinessDashboardData>(`/admin/dashboard/business${query}`);
  },

  // Drivers & KYC
  getDriverSummary: () =>
    apiClient<import("./types").DriverSummaryStats>("/admin/drivers/summary"),

  getDrivers: async (status?: string): Promise<DriverListItem[]> => {
    const buildQuery = (page: number) => {
      const params = new URLSearchParams();
      if (status && status !== "ALL") params.set("verificationStatus", status);
      params.set("page", String(page));
      params.set("limit", "100");
      return `?${params.toString()}`;
    };

    const first = await apiClient<any>(`/admin/drivers${buildQuery(1)}`);
    if (Array.isArray(first)) return first as DriverListItem[];
    if (!first || !Array.isArray(first.items)) return [] as DriverListItem[];

    const allItems: DriverListItem[] = [...(first.items as DriverListItem[])];
    const totalPages = Math.min(Number(first.totalPages || 1), 50);
    if (totalPages <= 1) return allItems;

    const restPages = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, idx) =>
        apiClient<any>(`/admin/drivers${buildQuery(idx + 2)}`)
          .then((res) => (res && Array.isArray(res.items) ? (res.items as DriverListItem[]) : []))
          .catch(() => [] as DriverListItem[]),
      ),
    );

    const seen = new Set(allItems.map((d) => d.id));
    for (const chunk of restPages) {
      for (const item of chunk) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          allItems.push(item);
        }
      }
    }
    return allItems;
  },

  getDriverDetails: (
    id: string,
    params?: { startDate?: string; endDate?: string },
  ) => {
    const search = new URLSearchParams();
    if (params?.startDate) search.set("startDate", params.startDate);
    if (params?.endDate) search.set("endDate", params.endDate);
    const qs = search.toString();
    return apiClient<DriverDetail>(
      `/admin/drivers/${id}${qs ? `?${qs}` : ""}`,
    );
  },

  getDriverAnalytics: (
    id: string,
    params?: {
      granularity?: "day" | "month" | "year";
      startDate?: string;
      endDate?: string;
    },
  ) => {
    const search = new URLSearchParams();
    if (params?.granularity) search.set("granularity", params.granularity);
    if (params?.startDate) search.set("startDate", params.startDate);
    if (params?.endDate) search.set("endDate", params.endDate);
    const qs = search.toString();
    return apiClient<import("./types").DriverAnalyticsResponse>(
      `/admin/drivers/${id}/analytics${qs ? `?${qs}` : ""}`,
    );
  },

  getDriverAvailabilityLogs: (
    id: string,
    params?: { startDate?: string; endDate?: string },
  ) => {
    const search = new URLSearchParams();
    if (params?.startDate) search.set("startDate", params.startDate);
    if (params?.endDate) search.set("endDate", params.endDate);
    const qs = search.toString();
    return apiClient<{
      totalActiveHours: number;
      dailyAvgActiveHours: number;
      activeDaysCount: number;
      logs: import("./types").DriverAvailabilityLogItem[];
    }>(`/admin/drivers/${id}/availability-logs${qs ? `?${qs}` : ""}`);
  },

  getDriverUnifiedTrips: (
    id: string,
    params?: {
      startDate?: string;
      endDate?: string;
      status?: string;
      page?: number;
      limit?: number;
    },
  ) => {
    const search = new URLSearchParams();
    if (params?.startDate) search.set("startDate", params.startDate);
    if (params?.endDate) search.set("endDate", params.endDate);
    if (params?.status) search.set("status", params.status);
    if (params?.page) search.set("page", String(params.page));
    if (params?.limit) search.set("limit", String(params.limit));
    const qs = search.toString();
    return apiClient<{
      items: import("./types").DriverUnifiedTripItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/admin/drivers/${id}/trips${qs ? `?${qs}` : ""}`);
  },

  getTripRouteGeometry: (tripId: string) =>
    apiClient<import("./types").DriverTripRouteGeometry>(
      `/admin/trips/${tripId}/route-geometry`,
    ),

  getCorporateRouteDirections: (routeId: string) =>
    apiClient<{
      routeId: string;
      encodedPolyline?: string;
      decodedPath?: Array<[number, number]>;
      legs?: any[];
      distanceMeters?: number;
      durationSeconds?: number;
    }>(`/corporate/routes/${routeId}/directions`),

  updateDriver: (
    id: string,
    data: {
      fullName?: string;
      phone?: string;
      vehiclePlate?: string;
      vehicleModel?: string;
      vehicleType?: string;
    },
  ) =>
    apiClient(`/admin/drivers/${id}`, {
      method: "PATCH",
      body: data,
    }),

  updateDriverAvailability: (
    id: string,
    availabilityStatus: "AVAILABLE" | "OFFLINE",
  ) =>
    apiClient<{ id: string; availabilityStatus: string }>(
      `/admin/drivers/${id}/availability`,
      {
        method: "PATCH",
        body: { availabilityStatus },
      },
    ),

  /**
   * Approves a driver. When the driver has Digio compliance BLOCKERS the API answers 400
   * COMPLIANCE_BLOCKERS unless `overrideReason` (>= 10 chars) is given; see complianceBlockersFromError.
   */
  verifyDriver: (
    id: string,
    notes?: string,
    overrideReason?: string,
    verifiedChecklist?: string[],
  ) =>
    apiClient(`/admin/drivers/${id}/verify`, {
      method: "POST",
      body: {
        notes: notes || "Verified by Admin",
        ...(overrideReason && overrideReason.trim()
          ? { overrideReason: overrideReason.trim() }
          : {}),
        ...(Array.isArray(verifiedChecklist) && verifiedChecklist.length > 0
          ? { verifiedChecklist }
          : {}),
      },
    }),

  rejectDriver: (
    id: string,
    reason: string,
    rejectedItems?: Array<{
      key: string;
      label: string;
      category: string;
      note?: string;
    }>,
  ) =>
    apiClient(`/admin/drivers/${id}/reject`, {
      method: "POST",
      body: {
        reason,
        ...(Array.isArray(rejectedItems) && rejectedItems.length > 0
          ? { rejectedItems }
          : {}),
      },
    }),

  reviewDriverBank: (
    id: string,
    payload: {
      status: "VERIFIED" | "REJECTED";
      reason?: string;
      notes?: string;
    },
  ) =>
    apiClient<{
      driverId: string;
      bankAccountName?: string;
      bankAccountNumber?: string;
      bankIfsc?: string;
      bankName?: string;
      upiId?: string;
      bankVerificationStatus: "NOT_SUBMITTED" | "PENDING" | "VERIFIED" | "REJECTED";
      bankVerificationReason?: string;
      bankVerificationSubmittedAt?: string;
      bankVerificationUpdatedAt?: string;
    }>(`/admin/drivers/${id}/bank-review`, {
      method: "POST",
      body: payload,
    }),

  suspendDriver: (id: string, reason: string) =>
    apiClient(`/admin/drivers/${id}/suspend`, {
      method: "POST",
      body: { reason },
    }),

  reactivateDriver: (id: string, notes?: string) =>
    apiClient(`/admin/drivers/${id}/reactivate`, {
      method: "POST",
      body: { notes: notes || "Reactivated by Admin" },
    }),

  clearDriverCooldown: (id: string) =>
    apiClient(`/admin/drivers/${id}/clear-cooldown`, {
      method: "POST",
    }),

  uploadEntityDocument: (
    entityType: "DRIVER" | "VENDOR" | "FLEET" | "CORPORATE" | "VEHICLE",
    entityId: string,
    documentType: string,
    file: File,
    notes?: string,
  ) => {
    const pathSegment = {
      DRIVER: "drivers",
      VENDOR: "vendors",
      FLEET: "fleets",
      CORPORATE: "corporates",
      VEHICLE: "vehicles",
    }[entityType];
    const formData = new FormData();
    formData.append("document", file);
    formData.append("documentType", documentType);
    if (notes?.trim()) formData.append("notes", notes.trim());
    return apiClient<{
      success: boolean;
      entityType?: string;
      entityId?: string;
      documentType: string;
      fileName: string;
      url: string;
      rawUrl: string;
    }>(`/admin/${pathSegment}/${encodeURIComponent(entityId)}/documents`, {
      method: "POST",
      formData,
    });
  },

  listVehiclesForVerification: (params?: { status?: string; fleetId?: string; scope?: string; search?: string; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== "ALL") qs.set("status", params.status);
    if (params?.fleetId) qs.set("fleetId", params.fleetId);
    if (params?.scope) qs.set("scope", params.scope);
    if (params?.search) qs.set("search", params.search);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : "";
    return apiClient<{ items: any[]; total: number; counts?: Record<string, number> }>(`/admin/vehicles${q}`);
  },
  getVehicleDetails: (id: string) => apiClient<any>(`/admin/vehicles/${encodeURIComponent(id)}`),
  verifyVehicle: (id: string, notes?: string, verifiedChecklist?: string[]) =>
    apiClient<any>(`/admin/vehicles/${encodeURIComponent(id)}/verify`, {
      method: "POST",
      body: { notes, verifiedChecklist },
    }),
  rejectVehicle: (id: string, reason: string, rejectedItems?: any[]) =>
    apiClient<any>(`/admin/vehicles/${encodeURIComponent(id)}/reject`, {
      method: "POST",
      body: { reason, rejectedItems },
    }),

  removeEntityDocument: (
    entityType: "DRIVER" | "VENDOR" | "FLEET" | "CORPORATE" | "VEHICLE",
    entityId: string,
    documentType: string,
  ) => {
    const pathSegment = {
      DRIVER: "drivers",
      VENDOR: "vendors",
      FLEET: "fleets",
      CORPORATE: "corporates",
      VEHICLE: "vehicles",
    }[entityType];
    return apiClient<{ success: boolean; documentType: string; message: string }>(
      `/admin/${pathSegment}/${encodeURIComponent(entityId)}/documents/${encodeURIComponent(documentType)}`,
      { method: "DELETE" },
    );
  },

  getEntityDocuments: (
    entityType: "VENDOR" | "FLEET" | "CORPORATE" | "VEHICLE",
    entityId: string,
  ) => {
    const pathSegment = {
      VENDOR: "vendors",
      FLEET: "fleets",
      CORPORATE: "corporates",
      VEHICLE: "vehicles",
    }[entityType];
    return apiClient<{
      documents: Array<{
        id: string;
        documentType: string;
        title: string;
        fileUrl: string;
        verified: boolean;
        uploadedAt: string;
        notes?: string;
      }>;
      kycDocuments: Record<string, any>;
    }>(`/admin/${pathSegment}/${encodeURIComponent(entityId)}/documents`);
  },

  uploadAdminMedia: (file: File, purpose?: string) => {
    const formData = new FormData();
    formData.append("file", file);
    if (purpose) formData.append("purpose", purpose);
    return apiClient<{
      success: boolean;
      url: string;
      signedUrl: string;
      fileName: string;
      mimeType: string;
      size: number;
    }>("/admin/media/upload", {
      method: "POST",
      formData,
    });
  },

  uploadDriverDocument: (
    driverId: string,
    documentType: string,
    file: File,
    notes?: string,
  ) => adminApi.uploadEntityDocument("DRIVER", driverId, documentType, file, notes),

  removeDriverDocument: (driverId: string, documentType: string) =>
    adminApi.removeEntityDocument("DRIVER", driverId, documentType),

  // Corporate Vendors & Platform Users
  createVendor: (data: {
    organizationName: string;
    fullName: string;
    phone: string;
    email?: string;
    gstNumber?: string;
    address?: string;
    city?: string;
    verificationStatus?: string;
    password?: string;
  }) =>
    apiClient<any>("/admin/vendors", {
      method: "POST",
      body: data,
    }),

  getVendors: (status?: string, search?: string) => {
    const params = new URLSearchParams();
    if (status && status !== "ALL") params.append("verificationStatus", status);
    if (search) params.append("search", search);
    const query = params.toString() ? `?${params.toString()}` : "";
    return apiClient<any>(`/admin/vendors${query}`).then((res) => {
      if (Array.isArray(res)) return res as VendorListItem[];
      if (res && Array.isArray(res.items)) return res.items as VendorListItem[];
      return [] as VendorListItem[];
    });
  },

  getVendorDetails: async (id: string): Promise<CorporateVendorDetail> => {
    const res = await apiClient<any>(`/admin/vendors/${id}`);
    if (res && res.performanceAnalytics && Array.isArray(res.orders)) {
      return res as CorporateVendorDetail;
    }

    // If backend returned basic vendor data, synthesize enriched dossier
    const rawVendor = res || {};
    const allReqs = await apiClient<any>("/requirements").catch(() => []);
    const reqList: any[] = Array.isArray(allReqs)
      ? allReqs
      : allReqs?.items || [];
    const vendorReqs = reqList.filter(
      (r: any) => r.vendorId === id || r.vendor?.id === id,
    );

    let completedOrders = 0;
    let pendingOrders = 0;
    let cancelledOrders = 0;
    let totalRevenue = 0;

    const orders = vendorReqs.map((req: any) => {
      const amount = Number(req.totalAmount || req.ratePerVehicle || 0);
      if (req.status === "COMPLETED" || req.status === "FULFILLED") {
        completedOrders++;
        totalRevenue += amount;
      } else if (
        req.status === "POSTED" ||
        req.status === "DISPATCHING" ||
        req.status === "PARTIALLY_FULFILLED" ||
        req.status === "ASSIGNED"
      ) {
        pendingOrders++;
      } else if (
        req.status === "CANCELLED" ||
        req.status === "NO_DRIVER_AVAILABLE"
      ) {
        cancelledOrders++;
      }

      const assignedDriver =
        req.trips?.[0]?.driver?.fullName ||
        req.assignments?.[0]?.driver?.fullName ||
        "Not Assigned";
      const driverPhone =
        req.trips?.[0]?.driver?.phone ||
        req.assignments?.[0]?.driver?.phone ||
        null;

      return {
        id: req.id,
        orderId: `ORD-${req.id.slice(0, 8).toUpperCase()}`,
        orderDate: req.createdAt,
        customerName:
          rawVendor.organizationName ||
          rawVendor.fullName ||
          "Corporate Client",
        customerContact: rawVendor.phone || rawVendor.email || "Not Available",
        serviceRequirement: `${req.vehicleType || "Standard"} (${req.quantity || 1} Vehicle)`,
        vehicleType: req.vehicleType,
        pickupLocation: req.pickupAddress || "Not Available",
        deliveryLocation: req.dropAddress || "Not Available",
        assignedDriver,
        driverPhone,
        orderAmount: amount,
        paymentStatus: req.status === "COMPLETED" ? "CAPTURED" : "PENDING",
        orderStatus: req.status || "POSTED",
      };
    });

    // Compute month-by-month analytics
    const now = new Date();
    const monthsMap: Record<
      string,
      {
        month: string;
        monthKey: string;
        revenue: number;
        completedOrders: number;
        totalOrders: number;
        activeDays: Set<string>;
      }
    > = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const name = d.toLocaleString("en-US", {
        month: "short",
        year: "numeric",
      });
      monthsMap[key] = {
        month: name,
        monthKey: key,
        revenue: 0,
        completedOrders: 0,
        totalOrders: 0,
        activeDays: new Set<string>(),
      };
    }

    vendorReqs.forEach((r: any) => {
      const d = new Date(r.createdAt || Date.now());
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const dayKey = `${key}-${String(d.getDate()).padStart(2, "0")}`;
      if (monthsMap[key]) {
        monthsMap[key].totalOrders++;
        monthsMap[key].activeDays.add(dayKey);
        if (r.status === "COMPLETED" || r.status === "FULFILLED") {
          monthsMap[key].completedOrders++;
          monthsMap[key].revenue += Number(
            r.totalAmount || r.ratePerVehicle || 0,
          );
        }
      }
    });

    const performanceAnalytics = Object.values(monthsMap).map((m) => ({
      month: m.month,
      monthKey: m.monthKey,
      revenue: m.revenue,
      completedOrders: m.completedOrders,
      totalOrders: m.totalOrders,
      activeDays: m.activeDays.size,
      fulfillmentRate:
        m.totalOrders > 0
          ? Math.round((m.completedOrders / m.totalOrders) * 100)
          : 0,
    }));

    // Parse city & state from address
    let city = "Not Available";
    let state = "Not Available";
    if (rawVendor.address) {
      const parts = rawVendor.address.split(",").map((s: string) => s.trim());
      if (parts.length >= 2) {
        city = parts[parts.length - 2] || parts[0];
        state = parts[parts.length - 1];
      } else if (parts.length === 1) {
        city = parts[0];
      }
    }

    return {
      id: rawVendor.id,
      userId: rawVendor.userId || rawVendor.id,
      companyName:
        rawVendor.organizationName ||
        rawVendor.companyName ||
        "Corporate Partner",
      organizationName:
        rawVendor.organizationName ||
        rawVendor.companyName ||
        "Corporate Partner",
      companyLogoUrl: null,
      contactPerson:
        rawVendor.fullName || rawVendor.contactPerson || "Not Available",
      fullName:
        rawVendor.fullName || rawVendor.contactPerson || "Not Available",
      phone: rawVendor.phone || "Not Available",
      email: rawVendor.email || "Not Available",
      companyAddress: rawVendor.address || "Not Available",
      city,
      state,
      gstNumber: rawVendor.gstNumber || null,
      businessType: rawVendor.businessType || null,
      verificationStatus: rawVendor.verificationStatus || "PENDING",
      accountStatus: rawVendor.status || "ACTIVE",
      escrowBalance: Number(rawVendor.escrowBalance || 0),
      createdAt: rawVendor.createdAt || new Date().toISOString(),
      updatedAt: rawVendor.updatedAt || new Date().toISOString(),
      totalOrdersReceived: vendorReqs.length,
      completedOrders,
      pendingOrders,
      cancelledOrders,
      totalRevenue,
      requirementsCount: vendorReqs.length,
      orders,
      performanceAnalytics,
      recentActivities: [],
    };
  },

  getVendorFulfillment: (id: string) =>
    apiClient<VendorFulfillmentResponse>(
      `/admin/vendors/${encodeURIComponent(id)}/fulfillment`,
    ),

  updateVendor: (
    id: string,
    data: {
      organizationName?: string;
      fullName?: string;
      phone?: string;
      gstNumber?: string;
      address?: string;
      email?: string;
    },
  ) =>
    apiClient(`/admin/vendors/${id}`, {
      method: "PATCH",
      body: data,
    }),

  updateVendorStatus: (id: string, status: string, reason?: string) =>
    apiClient(`/admin/vendors/${id}/status`, {
      method: "POST",
      body: { status, reason },
    }).catch(async () => {
      // Fallback to verify or reject endpoint if status endpoint is pending EC2 deploy
      if (status === "VERIFIED") {
        return apiClient(`/admin/vendors/${id}/verify`, {
          method: "POST",
          body: { notes: reason || "Verified by Admin" },
        });
      } else if (status === "REJECTED") {
        return apiClient(`/admin/vendors/${id}/reject`, {
          method: "POST",
          body: { reason: reason || "Application rejected" },
        });
      }
      return null;
    }),

  verifyVendor: (id: string, notes?: string, verifiedChecklist?: string[]) =>
    apiClient(`/admin/vendors/${id}/verify`, {
      method: "POST",
      body: {
        notes: notes || "Verified by Admin",
        ...(Array.isArray(verifiedChecklist) && verifiedChecklist.length > 0
          ? { verifiedChecklist }
          : {}),
      },
    }),

  rejectVendor: (
    id: string,
    reason: string,
    rejectedItems?: Array<{
      key: string;
      label: string;
      category: string;
      note?: string;
    }>,
  ) =>
    apiClient(`/admin/vendors/${id}/reject`, {
      method: "POST",
      body: {
        reason,
        ...(Array.isArray(rejectedItems) && rejectedItems.length > 0
          ? { rejectedItems }
          : {}),
      },
    }),

  deleteVendor: (id: string) =>
    apiClient(`/admin/vendors/${id}`, {
      method: "DELETE",
    }),

  getUsers: async (params?: {
    status?: string;
    role?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<UserListItem[]> => {
    const queryParams = new URLSearchParams();
    if (params?.status && params.status !== "ALL")
      queryParams.append("status", params.status);
    if (params?.role && params.role !== "ALL")
      queryParams.append("role", params.role);
    if (params?.search) queryParams.append("search", params.search);
    if (params?.page) queryParams.append("page", String(params.page));
    if (params?.limit) queryParams.append("limit", String(params.limit));

    const q = queryParams.toString() ? `?${queryParams.toString()}` : "";
    const res = await apiClient<any>(`/admin/users${q}`);
    if (Array.isArray(res)) return res as UserListItem[];
    if (res && Array.isArray(res.items)) return res.items as UserListItem[];
    return [] as UserListItem[];
  },

  getUserCount: async (params?: { role?: string }): Promise<number> => {
    const limit = 100;
    type UserPage =
      | UserListItem[]
      | {
          items: UserListItem[];
          pagination?: { total?: number };
          meta?: { total?: number };
        };
    const getPage = (page: number) => {
      const queryParams = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (params?.role) queryParams.set("role", params.role);
      return apiClient<UserPage>(`/admin/users?${queryParams.toString()}`);
    };
    const getItems = (response: UserPage): UserListItem[] => {
      if (Array.isArray(response)) return response;
      if (response && Array.isArray(response.items)) return response.items;
      throw new Error("The users API returned an unsupported response.");
    };

    const firstPage = await getPage(1);
    const total = Array.isArray(firstPage)
      ? undefined
      : (firstPage.pagination?.total ?? firstPage.meta?.total);
    if (typeof total === "number" && Number.isFinite(total)) return total;

    const seenIds = new Set<string>();
    let items = getItems(firstPage);
    let page = 1;
    items.forEach((user) => seenIds.add(user.id));
    while (items.length >= limit) {
      page += 1;
      const nextPage = await getPage(page);
      const nextItems = getItems(nextPage);
      const previousSize = seenIds.size;
      nextItems.forEach((user) => seenIds.add(user.id));
      if (seenIds.size === previousSize) break;
      items = nextItems;
    }

    return seenIds.size;
  },

  getUserDetails: async (id: string): Promise<UserProfileDetail> => {
    return apiClient<UserProfileDetail>(
      `/admin/users/${encodeURIComponent(id)}`,
    );
  },

  updateUser: (
    id: string,
    data: {
      fullName?: string;
      phone?: string;
      email?: string;
      status?: string;
      address?: string;
    },
  ) =>
    apiClient(`/admin/users/${id}`, {
      method: "PATCH",
      body: data,
    }).catch(async () => {
      // Fallback to vendor update if user is linked to vendor
      return adminApi.updateVendor(id, {
        fullName: data.fullName,
        phone: data.phone,
        address: data.address,
      });
    }),

  updateUserStatus: (id: string, status: string, reason?: string) =>
    apiClient(`/admin/users/${id}/status`, {
      method: "POST",
      body: { status, reason },
    }).catch(() => null),

  deleteUser: (id: string) =>
    apiClient(`/admin/users/${id}`, {
      method: "DELETE",
    }),

  deleteDriver: (id: string) =>
    apiClient(`/admin/drivers/${id}`, {
      method: "DELETE",
    }),

  bulkDeleteDrivers: (driverIds: string[]) =>
    apiClient<{
      success: boolean;
      deletedCount: number;
      deletedIds: string[];
      failed: Array<{ id: string; reason: string }>;
    }>("/admin/drivers/bulk-delete", {
      method: "POST",
      body: { driverIds },
    }),

  // Requirements & Dispatch
  getRequirements: (status?: string) => {
    const query = status && status !== "ALL" ? `?status=${status}` : "";
    return apiClient<any>(`/requirements${query}`).then((res) => {
      const raw = Array.isArray(res) ? res : res?.items || [];
      return raw.map((r: any) => ({
        id: r.id,
        vendorName:
          r.vendorName || r.vendor?.organizationName || "Corporate Client",
        fulfillmentMode: r.fulfillmentMode,
        vehicleType: r.vehicleType,
        quantity: r.quantity,
        assignedQuantity: r.assignedQuantity ?? 0,
        pickupAddress:
          r.pickupAddress || r.pickupLocation?.address || "Pickup Location",
        dropAddress:
          r.dropAddress || r.dropLocation?.address || "Drop Location",
        reportingTime: r.reportingTime,
        status: r.status,
        vendorRate: r.ratePerVehicle ?? r.vendorRate ?? r.suggestedBudget ?? 0,
        ratePerVehicle:
          r.ratePerVehicle ?? r.vendorRate ?? r.suggestedBudget ?? 0,
        suggestedBudget: r.suggestedBudget,
        pricing: r.pricing ?? undefined,
        createdAt: r.createdAt,
      })) as RequirementListItem[];
    });
  },

  // Assignments & Match Orchestration
  getAssignments: (params?: {
    status?: string;
    search?: string;
    limit?: number;
    page?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status && params.status !== "ALL")
      searchParams.append("status", params.status);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.limit) searchParams.append("limit", String(params.limit));
    if (params?.page) searchParams.append("page", String(params.page));
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<any>(`/assignments${query}`).then((res) => {
      if (Array.isArray(res)) return res as AssignmentItem[];
      if (res && Array.isArray(res.items)) return res.items as AssignmentItem[];
      return [] as AssignmentItem[];
    });
  },

  // Trips & Live Telemetry
  getTrips: (status?: string) => {
    const query = status && status !== "ALL" ? `?status=${status}` : "";
    return apiClient<any>(`/trips${query}`).then((res) => {
      if (Array.isArray(res)) return res as TripListItem[];
      if (res && Array.isArray(res.items)) return res.items as TripListItem[];
      return [] as TripListItem[];
    });
  },

  getTripEvents: (tripId: string) =>
    apiClient<TripEvent[]>(`/trips/${tripId}/events`),

  // Payments, Escrow Ledger & Metrics
  getAdminPayments: (params?: {
    status?: string;
    type?: string;
    vendorId?: string;
    limit?: number;
    offset?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status && params.status !== "ALL")
      searchParams.append("status", params.status);
    if (params?.type && params.type !== "ALL")
      searchParams.append("type", params.type);
    if (params?.vendorId) searchParams.append("vendorId", params.vendorId);
    if (params?.limit) searchParams.append("limit", String(params.limit));
    if (params?.offset) searchParams.append("offset", String(params.offset));
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<{ items: AdminPaymentItem[]; total: number }>(
      `/payments/admin/all${query}`,
    );
  },

  getAdminPaymentMetrics: () =>
    apiClient<AdminPaymentMetrics>("/payments/admin/metrics"),

  // Vehicle category catalogue (no prices) & platform policy
  getPricingTiers: () => apiClient<VehicleCategory[]>("/pricing/tiers"),

  getPolicyConfig: () =>
    apiClient<PlatformPolicyConfig>("/pricing/policy-config"),

  updatePolicyConfig: (data: Partial<PlatformPolicyConfig>) =>
    apiClient<PlatformPolicyConfig>("/pricing/admin/policy-config", {
      method: "PATCH",
      body: data,
    }),

  createPricingTier: (data: CreateVehicleCategoryPayload) =>
    apiClient<VehicleCategory>("/pricing/admin/tiers", {
      method: "POST",
      body: data,
    }),

  updatePricingTier: (
    vehicleType: string,
    data: UpdateVehicleCategoryPayload,
  ) =>
    apiClient<VehicleCategory>(`/pricing/admin/${vehicleType}`, {
      method: "PATCH",
      body: data,
    }),

  /** Deactivates the category (history is kept). Refused while trips in that category are running. */
  deletePricingTier: (vehicleType: string) =>
    apiClient<{ success: boolean; message: string }>(
      `/pricing/admin/tiers/${vehicleType}`,
      {
        method: "DELETE",
      },
    ),

  // ── Dynamic Distance-Based Pricing Engine (PRD v1.0) ──────────────────────
  getDistancePricingPlans: (params?: {
    vehicleCategory?: string;
    status?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.vehicleCategory)
      q.set("vehicleCategory", params.vehicleCategory);
    if (params?.status) q.set("status", params.status);
    const qs = q.toString();
    return apiClient<DistancePricingPlan[]>(`/admin/pricing/plans${qs ? `?${qs}` : ''}`, { allowForbidden: true });
  },

  getDistancePricingPlan: (id: string) =>
    apiClient<DistancePricingPlan>(`/admin/pricing/plans/${id}`),

  createDistancePricingPlan: (data: CreateDistancePricingPlanPayload) =>
    apiClient<DistancePricingPlan>("/admin/pricing/plans", {
      method: "POST",
      body: data,
    }),

  updateDistancePricingSlabs: (
    id: string,
    slabs: CreatePricingSlabInput[],
    reason?: string,
    meta?: { peakWindows?: PeakHourWindow[]; config?: any },
  ) =>
    apiClient<DistancePricingPlan>(`/admin/pricing/plans/${id}/slabs`, {
      method: "PUT",
      body: { slabs, reason, ...meta },
    }),

  retireDistancePricingPlan: (id: string, reason: string) =>
    apiClient<DistancePricingPlan>(`/admin/pricing/plans/${id}/retire`, {
      method: "POST",
      body: { reason },
    }),

  publishDistancePricingPlan: (
    id: string,
    reason: string,
    effectiveFrom?: string,
  ) =>
    apiClient<DistancePricingPlan>(`/admin/pricing/plans/${id}/publish`, {
      method: "POST",
      body: { reason, effectiveFrom },
    }),

  getDistancePricingAudit: (planId?: string) =>
    apiClient<PricingAuditItem[]>(
      `/admin/pricing/audit${planId ? `?planId=${planId}` : ""}`,
    ),

  simulateDistancePricing: (data: {
    planId?: string;
    distanceKm?: number;
    distanceMeters?: number;
    pickup?: { lat: number; lng: number; address?: string };
    drop?: { lat: number; lng: number; address?: string };
    vehicleCategory?: string;
    pickupTime?: string;
    isPeak?: boolean;
    hasEscort?: boolean;
  }) =>
    apiClient<DistanceSimulationResult>("/admin/pricing/simulate", {
      method: "POST",
      body: data,
    }),

  // Operational Reports & Corridor Intelligence
  getCorridorAnalytics: () =>
    apiClient<CorridorAnalytics[]>("/admin/reports/corridors"),

  getOperationalReports: () =>
    apiClient<OperationalReportData>("/admin/reports/analytics"),

  getAnalyticsTrends: (params?: {
    range?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.range) searchParams.append("range", params.range);
    if (params?.startDate) searchParams.append("startDate", params.startDate);
    if (params?.endDate) searchParams.append("endDate", params.endDate);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<AnalyticsTrendsData>(`/admin/reports/analytics-trends${query}`);
  },

  // Platform Finance, Revenue & Payout Operations
  getFinanceDashboard: (params?: {
    range?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.range) searchParams.append("range", params.range);
    if (params?.startDate) searchParams.append("startDate", params.startDate);
    if (params?.endDate) searchParams.append("endDate", params.endDate);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<FinanceDashboardData>(`/admin/finance/dashboard${query}`);
  },

  getFinanceTransactions: (params?: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
    range?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", String(params.page));
    if (params?.limit) searchParams.append("limit", String(params.limit));
    if (params?.status && params.status !== "ALL")
      searchParams.append("status", params.status);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.range) searchParams.append("range", params.range);
    if (params?.startDate) searchParams.append("startDate", params.startDate);
    if (params?.endDate) searchParams.append("endDate", params.endDate);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<{
      items: FinanceTransactionItem[];
      total: number;
      page: number;
      limit: number;
    }>(`/admin/finance/transactions${query}`);
  },

  getDriverFinancialHistory: (driverId: string) =>
    apiClient<DriverFinancialHistoryDetail>(
      `/admin/finance/driver/${driverId}`,
    ),

  getFinanceSyncStatus: () =>
    apiClient<FinanceSyncStatusResponse>("/admin/finance/sync-status"),

  getCancellationCharges: (params?: {
    range?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.range) searchParams.append("range", params.range);
    if (params?.startDate) searchParams.append("startDate", params.startDate);
    if (params?.endDate) searchParams.append("endDate", params.endDate);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<FinanceCancellationChargeReport>(
      `/admin/finance/cancellation-charges${query}`,
    );
  },

  retryFailedTransaction: (type: string, id: string) =>
    apiClient<{
      success: boolean;
      outcome: string;
      reference: string;
      message: string;
      retriedAt: string;
    }>(`/admin/finance/transactions/${encodeURIComponent(type)}/${encodeURIComponent(id)}/retry`, {
      method: "POST",
    }),

  getTripFrequencyReport: (year: number, month: number, day?: number) => {
    const searchParams = new URLSearchParams({
      year: String(year),
      month: String(month),
    });
    if (day !== undefined) searchParams.set("day", String(day));
    return apiClient<TripFrequencyReport>(
      `/admin/reports/trips?${searchParams.toString()}`,
    );
  },

  getWeeklyTripFrequencyReport: (weekStart: string, day?: string) => {
    const searchParams = new URLSearchParams({ weekStart });
    if (day !== undefined) searchParams.set("day", day);
    return apiClient<TripFrequencyReport>(
      `/admin/reports/trips/weekly?${searchParams.toString()}`,
    );
  },

  getFinancialCompanies: async (): Promise<FinancialCompanyOption[]> => {
    try {
      const companies = await apiClient<FinancialCompanyOption[]>(
        "/admin/reports/financial-companies",
      );
      if (Array.isArray(companies)) {
        return [...companies].sort((a, b) =>
          a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
        );
      }
    } catch {
      // Fallback to existing vendor & corporate tenant endpoints if financial-companies route is unavailable
    }

    const [vendorsRes, tenantsRes] = await Promise.allSettled([
      adminApi.getVendors(),
      adminApi.getCorporateTenants({ limit: 100 }),
    ]);

    const vendorOptions: FinancialCompanyOption[] =
      vendorsRes.status === "fulfilled"
        ? (vendorsRes.value || []).flatMap((v): FinancialCompanyOption[] => {
            const name = (
              v.organizationName ||
              v.companyName ||
              v.fullName ||
              ""
            ).trim();
            return name
              ? [
                  {
                    id: `VENDOR:${v.id}`,
                    entityId: v.id,
                    companyType: "VENDOR",
                    name,
                    code: null,
                  },
                ]
              : [];
          })
        : [];

    const tenantOptions: FinancialCompanyOption[] =
      tenantsRes.status === "fulfilled"
        ? (tenantsRes.value?.items || []).flatMap(
            (t): FinancialCompanyOption[] => {
              const name = (t.name || "").trim();
              return name
                ? [
                    {
                      id: `CORPORATE_TENANT:${t.id}`,
                      entityId: t.id,
                      companyType: "CORPORATE_TENANT",
                      name,
                      code: t.code ?? null,
                    },
                  ]
                : [];
            },
          )
        : [];

    return [...vendorOptions, ...tenantOptions].sort((a, b) =>
      a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
    );
  },

  getDailyFinancialReport: (
    date: string,
    companyId?: string,
    companyType?: FinancialCompanySource,
  ) => {
    const searchParams = new URLSearchParams({ date });
    if (companyId) searchParams.set("companyId", companyId);
    if (companyType) searchParams.set("companyType", companyType);
    return apiClient<DailyFinancialReport>(
      `/admin/reports/financial-daily?${searchParams.toString()}`,
    );
  },

  // Unified Helpdesk & Support Tickets
  getSupportTickets: (params?: { status?: string; search?: string; category?: string }) => {
    const searchParams = new URLSearchParams();
    if (params?.status && params.status !== "ALL")
      searchParams.append("status", params.status);
    if (params?.category && params.category !== "ALL")
      searchParams.append("category", params.category);
    if (params?.search) searchParams.append("search", params.search);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<SupportTicketItem[]>(`/admin/support/tickets${query}`);
  },

  assignSupportTicket: (
    id: string,
    data: { desk?: "ondemand" | "corporate" | "fleet"; assigneeId?: string; assigneeName?: string },
  ) =>
    apiClient<{
      success: boolean;
      id: string;
      assignedToUserId: string;
      assignedToName: string;
      assignedAt: string;
    }>(`/admin/support/tickets/${encodeURIComponent(id)}/assign`, {
      method: "POST",
      body: data,
    }),

  resolveSupportTicket: (
    id: string,
    data: { status: "PENDING" | "UNDER_REVIEW" | "RESOLVED"; notes?: string },
  ) =>
    apiClient<SupportTicketItem>(`/admin/support/tickets/${id}/resolve`, {
      method: "POST",
      body: data,
    }),

  // Settlements & Payouts
  getSettlements: (status?: string) => {
    const query = status && status !== "ALL" ? `?status=${status}` : "";
    return apiClient<SettlementListItem[]>(`/settlements${query}`);
  },

  getSettlementTrips: (settlementId: string) =>
    apiClient<{
      settlementId: string;
      amount: number;
      status: string;
      trips: PayoutTripBreakdownItem[];
    }>(`/settlements/${encodeURIComponent(settlementId)}/trips`),

  processSettlement: (
    id: string,
    data: {
      status: "SETTLED" | "FAILED";
      transactionRef?: string;
      failureReason?: string;
    },
  ) =>
    apiClient(`/settlements/${id}/process`, {
      method: "POST",
      body: data,
    }),
  reviewSettlementBank: (
    id: string,
    data: { status: "VERIFIED" | "REJECTED"; reason?: string },
  ) =>
    apiClient<{
      settlementId: string;
      bankVerificationStatus: "VERIFIED" | "REJECTED";
    }>(`/settlements/${id}/bank-review`, { method: "POST", body: data }),

  // Disputes & Support Resolution
  getDisputes: (status?: string) => {
    const query = status && status !== "ALL" ? `?status=${status}` : "";
    return apiClient<any>(`/disputes${query}`).then((res) => {
      if (Array.isArray(res)) return res as DisputeListItem[];
      if (res && Array.isArray(res.items))
        return res.items as DisputeListItem[];
      return [] as DisputeListItem[];
    });
  },

  resolveDispute: (
    id: string,
    data: { status: "RESOLVED" | "REJECTED"; resolutionText: string },
  ) =>
    apiClient<DisputeListItem>(`/disputes/${id}/resolve`, {
      method: "PATCH",
      body: data,
    }),

  // Platform Audit Logs
  getAuditLogs: (
    limitOrFilter:
      | number
      | {
          limit?: number;
          entityName?: string;
          actorRole?: string;
          from?: string;
          to?: string;
          search?: string;
        } = 50,
  ) => {
    const q = new URLSearchParams();
    if (typeof limitOrFilter === "number") {
      q.set("limit", String(limitOrFilter));
    } else if (limitOrFilter) {
      if (limitOrFilter.limit) q.set("limit", String(limitOrFilter.limit));
      if (limitOrFilter.entityName && limitOrFilter.entityName !== "ALL")
        q.set("entityName", limitOrFilter.entityName);
      if (limitOrFilter.actorRole && limitOrFilter.actorRole !== "ALL")
        q.set("actorRole", limitOrFilter.actorRole);
      if (limitOrFilter.from) q.set("from", limitOrFilter.from);
      if (limitOrFilter.to) q.set("to", limitOrFilter.to);
      if (limitOrFilter.search?.trim())
        q.set("search", limitOrFilter.search.trim());
    }
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<AuditLogItem[]>(`/admin/audit-logs${qs}`);
  },

  // Mobile App Release & Force-Update Control (Phase 7)
  getAppVersions: () =>
    apiClient<AppVersionConfigsResponse>("/admin/app-version"),

  saveAppVersion: (dto: {
    platform: string;
    latestVersionName: string;
    latestVersionCode: number;
    minSupportedVersionCode: number;
    forceUpdate?: boolean;
    releaseNotes?: string[];
    apkUrl?: string;
    playStoreUrl?: string;
    isActive?: boolean;
  }) =>
    apiClient<AppVersionConfigItem>("/admin/app-version", {
      method: "PUT",
      body: dto,
    }),

  // Promotional Coupons & Discounts
  getCouponMetrics: () => apiClient<CouponMetrics>("/admin/coupons/metrics"),

  getCoupons: (status?: string, search?: string, applicableTo?: string) => {
    const params = new URLSearchParams();
    if (status && status !== "ALL") params.append("status", status);
    if (search && search.trim().length > 0)
      params.append("search", search.trim());
    if (applicableTo && applicableTo !== "ALL")
      params.append("applicableTo", applicableTo);
    const query = params.toString() ? `?${params.toString()}` : "";
    return apiClient<CouponListItem[]>(`/admin/coupons${query}`);
  },

  getCouponById: (id: string) =>
    apiClient<CouponListItem>(`/admin/coupons/${id}`),

  createCoupon: (payload: CreateCouponPayload) =>
    apiClient<CouponListItem>("/admin/coupons", {
      method: "POST",
      body: payload,
    }),

  updateCoupon: (id: string, payload: UpdateCouponPayload) =>
    apiClient<CouponListItem>(`/admin/coupons/${id}`, {
      method: "PATCH",
      body: payload,
    }),

  deleteCoupon: (id: string) =>
    apiClient<{ success: boolean; message: string }>(`/admin/coupons/${id}`, {
      method: "DELETE",
    }),

  getCouponRedemptions: (id: string) =>
    apiClient<CouponRedemptionItem[]>(`/admin/coupons/${id}/redemptions`),

  // Blog & SEO Content Hub Management
  getBlogs: (params?: {
    status?: string;
    category?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status && params.status !== "ALL")
      searchParams.append("status", params.status);
    if (params?.category && params.category !== "ALL")
      searchParams.append("category", params.category);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.page) searchParams.append("page", String(params.page));
    if (params?.limit) searchParams.append("limit", String(params.limit));
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient<{
      items: BlogPostItem[];
      meta: { total: number; page: number; limit: number; totalPages: number };
    }>(`/admin/blogs${query}`);
  },

  getBlogMetrics: () => apiClient<BlogMetrics>("/admin/blogs/metrics"),

  getBlog: (id: string) => apiClient<BlogPostItem>(`/admin/blogs/${id}`),

  createBlog: (data: CreateBlogPostInput) =>
    apiClient<BlogPostItem>("/admin/blogs", {
      method: "POST",
      body: data,
    }),

  updateBlog: (id: string, data: UpdateBlogPostInput) =>
    apiClient<BlogPostItem>(`/admin/blogs/${id}`, {
      method: "PATCH",
      body: data,
    }),

  deleteBlog: (id: string) =>
    apiClient<{ success: boolean; message: string }>(`/admin/blogs/${id}`, {
      method: "DELETE",
    }),

  // ── Push Notifications & Campaign Operations ──
  getNotificationMetrics: () =>
    apiClient<NotificationMetrics>("/notifications/admin/metrics"),

  getNotificationCampaigns: (page = 1, limit = 20) =>
    apiClient<{ campaigns: NotificationCampaignItem[]; total: number }>(
      `/notifications/admin/campaigns?page=${page}&limit=${limit}`,
    ),

  getNotificationCampaignRecipients: (campaignId: string) =>
    apiClient<NotificationCampaignRecipientResponse>(
      `/notifications/admin/campaigns/${campaignId}/recipients`,
    ),

  getNotificationBroadcastProgress: (operationId: string) =>
    apiClient<NotificationBroadcastProgress>(
      `/notifications/admin/broadcast-progress/${operationId}`,
    ),

  broadcastPushNotification: (
    data: BroadcastPushPayload,
    operationId?: string,
  ) =>
    apiClient<{
      campaignId: string;
      operationId: string;
      totalTargetedUsers: number;
      totalTargetedDevices: number;
      successCount: number;
      failureCount: number;
      recipientCounts: NotificationCampaignRecipientCounts;
      status: string;
      recipientDetailsPersisted: boolean;
    }>("/notifications/admin/broadcast", {
      method: "POST",
      body: data,
      headers: operationId
        ? { "x-notification-operation-id": operationId }
        : undefined,
      timeoutMs: 120000,
    }),

  estimateNotificationAudience: (filter: AudienceFilter) =>
    apiClient<AudienceEstimateResult>(
      "/notifications/admin/audience-estimate",
      {
        method: "POST",
        body: filter,
      },
    ),

  sendTestPushNotification: (data: TestPushPayload) =>
    apiClient<{
      success: boolean;
      totalTokens: number;
      successCount: number;
      failureCount: number;
    }>("/notifications/admin/test-push", {
      method: "POST",
      body: data,
    }),

  getInAppNotifications: (query?: {
    page?: number;
    limit?: number;
    unreadOnly?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (query?.page) params.append("page", String(query.page));
    if (query?.limit) params.append("limit", String(query.limit));
    if (query?.unreadOnly)
      params.append("unreadOnly", String(query.unreadOnly));
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiClient<{
      notifications: InAppNotificationItem[];
      unreadCount: number;
      total: number;
    }>(`/notifications/in-app${qs}`);
  },

  markInAppNotificationRead: (id: string) =>
    apiClient<{ success: boolean }>(`/notifications/in-app/${id}/read`, {
      method: "PATCH",
    }),

  markAllInAppNotificationsRead: () =>
    apiClient<{ success: boolean }>("/notifications/in-app/read-all", {
      method: "PATCH",
    }),

  // ── Administrative Authentication & Session ──
  loginAdmin: (credentials: { identifier: string; password: string }) =>
    apiClient<{
      accessToken?: string;
      refreshToken?: string;
      user?: any;
      requiresMfa?: boolean;
      mfaType?: string;
      mfaSessionToken?: string;
      maskedDestination?: string;
      expiresInSeconds?: number;
      message?: string;
    }>("/auth/admin/login", {
      method: "POST",
      body: credentials,
    }),

  verifyAdminMfa: (dto: { mfaSessionToken: string; mfaCode: string }) =>
    apiClient<{ accessToken: string; refreshToken: string; user: any }>(
      "/auth/admin/mfa-verify",
      {
        method: "POST",
        body: dto,
      },
    ),

  verifyAdminSession: () =>
    apiClient<{ valid: boolean; user: any }>('/auth/admin/verify', { allowForbidden: true }),

  // Corporate ETS
  getCorporateTenants: (
    params: {
      search?: string;
      status?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.search) q.set("search", params.search);
    if (params.status && params.status !== "ALL")
      q.set("status", params.status);
    q.set("page", String(params.page ?? 1));
    q.set("limit", String(params.limit ?? 100));
    return apiClient<{
      items: CorporateTenantListItem[];
      pagination: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      };
    }>(`/corporate/tenants?${q.toString()}`);
  },
  getCorporateTenant: (id: string) =>
    apiClient<CorporateTenantProfile>(
      `/corporate/tenants/${encodeURIComponent(id)}`,
    ),
  createCorporateTenant: (input: CreateCorporateTenantInput) =>
    apiClient<CorporateTenantListItem & {
      hqOfficeCreated?: boolean;
      hqOfficeWarning?: string;
      portalAccess?: {
        created: boolean;
        corporateRole: string;
        loginMethod: 'SMS_OTP';
        phone?: string;
      };
    }>('/corporate/tenants', {
      method: 'POST',
      body: input,
    }),
  updateCorporateTenant: (id: string, input: UpdateCorporateTenantInput) =>
    apiClient<CorporateTenantProfile>(
      `/corporate/tenants/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: input,
      },
    ),
  deleteCorporateTenant: (id: string) =>
    apiClient<{ success: boolean; id: string; deletedUsers?: number; message: string }>(
      `/corporate/tenants/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      },
    ),
  uploadCorporateTenantLogo: (id: string, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiClient<{ logoUrl: string }>(
      `/corporate/tenants/${encodeURIComponent(id)}/logo`,
      {
        method: "POST",
        formData,
      },
    );
  },
  getCorporateOffices: (id: string) =>
    apiClient<CorporateOfficeItem[]>(
      `/corporate/tenants/${encodeURIComponent(id)}/offices?includeInactive=true`,
    ),
  createCorporateOffice: (id: string, input: CorporateOfficeInput) =>
    apiClient<CorporateOfficeItem>(
      `/corporate/tenants/${encodeURIComponent(id)}/offices`,
      {
        method: "POST",
        body: input,
      },
    ),
  updateCorporateOffice: (
    id: string,
    officeId: string,
    input: Partial<CorporateOfficeInput>,
  ) =>
    apiClient<CorporateOfficeItem>(
      `/corporate/tenants/${encodeURIComponent(id)}/offices/${encodeURIComponent(officeId)}`,
      { method: "PATCH", body: input },
    ),
  getCorporateDepartments: (id: string) =>
    apiClient<CorporateDepartmentItem[]>(
      `/corporate/tenants/${encodeURIComponent(id)}/departments?includeInactive=true`,
    ),
  createCorporateDepartment: (id: string, input: CorporateDepartmentInput) =>
    apiClient<CorporateDepartmentItem>(
      `/corporate/tenants/${encodeURIComponent(id)}/departments`,
      {
        method: "POST",
        body: input,
      },
    ),
  updateCorporateDepartment: (
    id: string,
    departmentId: string,
    input: Partial<CorporateDepartmentInput>,
  ) =>
    apiClient<CorporateDepartmentItem>(
      `/corporate/tenants/${encodeURIComponent(id)}/departments/${encodeURIComponent(departmentId)}`,
      { method: "PATCH", body: input },
    ),
  getCorporateTransportZones: (id: string) =>
    apiClient<CorporateTransportZoneItem[]>(
      `/corporate/tenants/${encodeURIComponent(id)}/transport-zones?includeInactive=true`,
    ),
  createCorporateTransportZone: (
    id: string,
    input: CorporateTransportZoneInput,
  ) =>
    apiClient<CorporateTransportZoneItem>(
      `/corporate/tenants/${encodeURIComponent(id)}/transport-zones`,
      { method: "POST", body: input },
    ),
  updateCorporateTransportZone: (
    id: string,
    zoneId: string,
    input: Partial<CorporateTransportZoneInput>,
  ) =>
    apiClient<CorporateTransportZoneItem>(
      `/corporate/tenants/${encodeURIComponent(id)}/transport-zones/${encodeURIComponent(zoneId)}`,
      { method: "PATCH", body: input },
    ),
  getCorporateCompanyUsers: (id: string) =>
    apiClient<CorporateCompanyUser[]>(
      `/corporate/tenants/${encodeURIComponent(id)}/users`,
    ),
  inviteCorporateCompanyUser: (
    id: string,
    input: InviteCorporateCompanyUserInput,
  ) =>
    apiClient<CorporateCompanyUser>(
      `/corporate/tenants/${encodeURIComponent(id)}/users`,
      {
        method: "POST",
        body: input,
      },
    ),
  updateCorporateCompanyUser: (
    id: string,
    userId: string,
    input: {
      fullName?: string;
      email?: string | null;
      phone?: string | null;
      corporateRole?: string;
      officeIds?: string[];
      isActive?: boolean;
    },
  ) =>
    apiClient<CorporateCompanyUser>(
      `/corporate/tenants/${encodeURIComponent(id)}/users/${encodeURIComponent(userId)}`,
      { method: "PATCH", body: input },
    ),
  deleteCorporateCompanyUser: (id: string, userId: string) =>
    apiClient<{ success: boolean; id: string; detachedOnly?: boolean; message: string }>(
      `/corporate/tenants/${encodeURIComponent(id)}/users/${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    ),
  getCorporateEmployees: async (
    id: string,
    params?: { search?: string; isActive?: boolean },
  ): Promise<CorporateEmployeeItem[]> => {
    const all: CorporateEmployeeItem[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= 20; page += 1) {
      const q = new URLSearchParams({ page: String(page), limit: "100" });
      if (params?.search) q.set("search", params.search);
      if (params?.isActive !== undefined) q.set("isActive", String(params.isActive));
      const res = await apiClient<{ items?: CorporateEmployeeItem[] } | CorporateEmployeeItem[]>(
        `/corporate/tenants/${encodeURIComponent(id)}/employees?${q.toString()}`,
      );
      const chunk = Array.isArray(res) ? res : res?.items || [];
      let added = 0;
      for (const emp of chunk) {
        if (!seen.has(emp.id)) {
          seen.add(emp.id);
          all.push(emp);
          added += 1;
        }
      }
      if (chunk.length < 100 || added === 0) break;
    }
    return all;
  },
  updateCorporateEmployee: (
    id: string,
    employeeId: string,
    input: { isActive?: boolean; fullName?: string; department?: string },
  ) =>
    apiClient<CorporateEmployeeItem>(
      `/corporate/tenants/${encodeURIComponent(id)}/employees/${encodeURIComponent(employeeId)}`,
      { method: "PATCH", body: input },
    ),
  deleteCorporateEmployee: (id: string, employeeId: string, force = true) =>
    apiClient<{
      id: string;
      deleted: boolean;
      deactivated: boolean;
      message: string;
    }>(
      `/corporate/tenants/${encodeURIComponent(id)}/employees/${encodeURIComponent(employeeId)}${force ? "?force=true" : ""}`,
      { method: "DELETE" },
    ),

  getCorporateRoutes: (params: {
    tenantId: string;
    shiftDate?: string;
    shiftTime?: string;
    direction?: "LOGIN" | "LOGOUT";
    limit?: number;
    offset?: number;
  }) => {
    const q = new URLSearchParams({ tenantId: params.tenantId });
    if (params.shiftDate) q.set("shiftDate", params.shiftDate);
    if (params.shiftTime) q.set("shiftTime", params.shiftTime);
    if (params.direction) q.set("direction", params.direction);
    if (params.limit) q.set("limit", String(params.limit));
    if (params.offset) q.set("offset", String(params.offset));
    return apiClient<any[]>(`/corporate/routes?${q.toString()}`);
  },

  getCorporateRoute: (routeId: string) =>
    apiClient<any>(`/corporate/routes/${routeId}`),

  /** Manual "Start": dispatch now. Returns the dispatch outcome (OFFERED, NO_DRIVERS_FOUND, ...). */
  startCorporateRouteDispatch: (routeId: string) =>
    apiClient<{
      routeId: string;
      status:
        | "OFFERED"
        | "NO_DRIVERS_FOUND"
        | "ALL_DRIVERS_BUSY"
        | "ALREADY_ASSIGNED";
      offeredDriverName?: string;
      searchRadiusKm?: number;
    }>(`/corporate/dispatch/routes/${routeId}/start-now`, {
      method: "POST",
      body: {},
    }),

  // ── Corporate ETS: driver payout batches (maker -> checker -> provider) ──
  // `allowForbidden`: a 403 here is a maker-checker refusal or a missing role, shown in place;
  // it must not sign the admin out.
  listCorporatePayoutBatches: (
    params: { status?: string; page?: number; limit?: number } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    q.set("page", String(params.page ?? 1));
    q.set("limit", String(params.limit ?? 20));
    return apiClient<{
      items: CorporatePayoutBatchListItem[];
      pagination: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      };
    }>(`/corporate/billing/payouts/batches?${q.toString()}`, {
      allowForbidden: true,
    });
  },

  getCorporatePayoutBatch: (id: string) =>
    apiClient<CorporatePayoutBatch>(
      `/corporate/billing/payouts/batches/${id}`,
      { allowForbidden: true },
    ),

  /** Maker step. `idempotencyKey` makes a double click return the same batch. */
  createCorporatePayoutBatch: (dto: {
    driverIds?: string[];
    cutoffDate?: string;
    idempotencyKey: string;
  }) =>
    apiClient<CorporatePayoutBatch>("/corporate/billing/payouts/batches", {
      method: "POST",
      body: dto,
      allowForbidden: true,
    }),

  /** Checker step: the API refuses (403) when the approver created the batch. */
  approveCorporatePayoutBatch: (id: string) =>
    apiClient<CorporatePayoutBatch>(
      `/corporate/billing/payouts/batches/${id}/approve`,
      {
        method: "POST",
        body: {},
        allowForbidden: true,
      },
    ),

  /** Sends an APPROVED batch (or retries its FAILED payouts). Never marks anything PAID. */
  submitCorporatePayoutBatch: (id: string) =>
    apiClient<
      CorporatePayoutBatch & {
        submitted: {
          payoutId: string;
          driverId: string;
          idempotencyKey: string;
          result: string;
        }[];
      }
    >(`/corporate/billing/payouts/batches/${id}/submit`, {
      method: "POST",
      body: {},
      allowForbidden: true,
    }),

  getCorporatePayoutReconciliation: (from: string, to: string) =>
    apiClient<CorporatePayoutReconciliation>(
      `/corporate/billing/reconciliations?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      { allowForbidden: true },
    ),

  // ── Corporate ETS: versioned rate cards (no edit: a change is a new version) ──
  listCorporateClientRateCards: (
    params: {
      tenantId?: string;
      vehicleCategory?: string;
      includeRetired?: boolean;
    } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.tenantId) q.set("tenantId", params.tenantId);
    if (params.vehicleCategory)
      q.set("vehicleCategory", params.vehicleCategory);
    if (params.includeRetired) q.set("includeRetired", "true");
    return apiClient<CorporateClientRateCard[]>(
      `/corporate/billing/rate-cards/corporate?${q.toString()}`,
      {
        allowForbidden: true,
      },
    );
  },

  createCorporateClientRateCard: (dto: CreateCorporateClientRateCardInput) =>
    apiClient<CorporateClientRateCard>(
      "/corporate/billing/rate-cards/corporate",
      {
        method: "POST",
        body: dto,
        allowForbidden: true,
      },
    ),

  retireCorporateClientRateCard: (id: string, effectiveTo?: string) =>
    apiClient<CorporateClientRateCard>(
      `/corporate/billing/rate-cards/corporate/${id}/retire`,
      {
        method: "POST",
        body: effectiveTo ? { effectiveTo } : {},
        allowForbidden: true,
      },
    ),

  listCorporateDriverRateCards: (
    params: { vehicleCategory?: string; includeRetired?: boolean } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.vehicleCategory)
      q.set("vehicleCategory", params.vehicleCategory);
    if (params.includeRetired) q.set("includeRetired", "true");
    return apiClient<CorporateDriverRateCard[]>(
      `/corporate/billing/rate-cards/driver?${q.toString()}`,
      {
        allowForbidden: true,
      },
    );
  },

  createCorporateDriverRateCard: (dto: CreateCorporateDriverRateCardInput) =>
    apiClient<CorporateDriverRateCard>("/corporate/billing/rate-cards/driver", {
      method: "POST",
      body: dto,
      allowForbidden: true,
    }),

  retireCorporateDriverRateCard: (id: string, effectiveTo?: string) =>
    apiClient<CorporateDriverRateCard>(
      `/corporate/billing/rate-cards/driver/${id}/retire`,
      {
        method: "POST",
        body: effectiveTo ? { effectiveTo } : {},
        allowForbidden: true,
      },
    ),

  // ── Corporate ETS: invoice disputes and credit notes ──
  listCorporateInvoiceDisputes: (
    params: { tenantId?: string; status?: string; invoiceId?: string } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.tenantId) q.set("tenantId", params.tenantId);
    if (params.status) q.set("status", params.status);
    if (params.invoiceId) q.set("invoiceId", params.invoiceId);
    return apiClient<CorporateInvoiceDispute[]>(
      `/corporate/billing/disputes?${q.toString()}`,
      { allowForbidden: true },
    );
  },

  /** Accept issues an immutable credit note; `approvedAmountPaise` defaults to the claimed amount. */
  acceptCorporateInvoiceDispute: (
    id: string,
    dto: { approvedAmountPaise?: string; note?: string },
  ) =>
    apiClient<unknown>(`/corporate/billing/disputes/${id}/accept`, {
      method: "POST",
      body: dto,
      allowForbidden: true,
    }),

  rejectCorporateInvoiceDispute: (id: string, note: string) =>
    apiClient<CorporateInvoiceDispute>(
      `/corporate/billing/disputes/${id}/reject`,
      {
        method: "POST",
        body: { note },
        allowForbidden: true,
      },
    ),

  listCorporateCreditNotes: (
    params: { tenantId?: string; invoiceId?: string } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.tenantId) q.set("tenantId", params.tenantId);
    if (params.invoiceId) q.set("invoiceId", params.invoiceId);
    return apiClient<CorporateCreditNote[]>(
      `/corporate/billing/credit-notes?${q.toString()}`,
      { allowForbidden: true },
    );
  },

  // ── Corporate ETS: support desk (all tenants for ADMIN) ──
  listCorporateSupportTickets: (
    params: {
      tenantId?: string;
      status?: CorporateTicketStatus;
      priority?: CorporateTicketPriority;
      category?: string;
      search?: string;
      employeeTickets?: "only" | "exclude";
      limit?: number;
      offset?: number;
    } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.tenantId) q.set("tenantId", params.tenantId);
    if (params.status) q.set("status", params.status);
    if (params.priority) q.set("priority", params.priority);
    if (params.category) q.set("category", params.category);
    if (params.search) q.set("search", params.search);
    if (params.employeeTickets) q.set("employeeTickets", params.employeeTickets);
    q.set("limit", String(params.limit ?? 100));
    if (params.offset) q.set("offset", String(params.offset));
    return apiClient<CorporateSupportTicket[]>(
      `/corporate/support/tickets?${q.toString()}`,
      { allowForbidden: true },
    );
  },

  listCorporateTicketMessages: (id: string) =>
    apiClient<CorporateTicketMessage[]>(
      `/corporate/support/tickets/${id}/messages`,
    ),

  markCorporateTicketMessagesRead: (id: string) =>
    apiClient<{ success: boolean }>(
      `/corporate/support/tickets/${id}/messages/read`,
      { method: "POST" },
    ),

  sendCorporateTicketMessage: (
    id: string,
    data: { message: string; isInternal?: boolean },
  ) =>
    apiClient<CorporateTicketMessage>(
      `/corporate/support/tickets/${id}/messages`,
      {
        method: "POST",
        body: data,
      },
    ),

  replyCorporateTicketWithAttachments: (
    id: string,
    message: string,
    files: File[],
  ) => {
    const formData = new FormData();
    formData.append("message", message);
    files.forEach((f) => formData.append("attachments", f));
    return apiClient<any>(
      `/corporate/support/tickets/${encodeURIComponent(id)}/replies`,
      {
        method: "POST",
        formData,
      },
    );
  },

  assignCorporateSupportTicket: (
    id: string,
    data: {
      assignedToUserId?: string | null;
      notes?: string;
      team?: string | null;
      userId?: string | null;
    },
  ) => {
    if ("team" in data) {
      return apiClient<CorporateSupportTicket>(
        `/corporate/support/tickets/${id}/assignment`,
        {
          method: "PATCH",
          body: data,
          allowForbidden: true,
        },
      );
    }
    return apiClient<CorporateSupportTicket>(
      `/corporate/support/tickets/${id}/assign`,
      {
        method: "PATCH",
        body: data,
      },
    );
  },

  reopenCorporateSupportTicket: (id: string, reason: string) =>
    apiClient<CorporateSupportTicket>(
      `/corporate/support/tickets/${id}/reopen`,
      {
        method: "POST",
        body: { reason },
      },
    ),

  getCorporateTicketActivity: (id: string) =>
    apiClient<CorporateTicketActivity[]>(
      `/corporate/support/tickets/${id}/activity`,
    ),
  updateCorporateSupportTicketStatus: (
    id: string,
    status: CorporateTicketStatus,
    notes?: string,
  ) =>
    apiClient<CorporateSupportTicket>(
      `/corporate/support/tickets/${id}/status`,
      {
        method: "PATCH",
        body: notes ? { status, notes } : { status },
        allowForbidden: true,
      },
    ),

  getCorporateSupportTicket: (id: string) =>
    apiClient<CorporateSupportTicket>(`/corporate/support/tickets/${id}`, {
      allowForbidden: true,
    }),

  getCorporateSupportTicketSummary: () =>
    apiClient<{
      total: number;
      open: number;
      unassigned: number;
      inProgress: number;
      waitingForCorporate: number;
      resolved: number;
      closed: number;
    }>("/corporate/support/tickets/summary", { allowForbidden: true }),

  updateCorporateSupportTicketPriority: (
    id: string,
    priority: CorporateTicketPriority,
  ) =>
    apiClient<CorporateSupportTicket>(
      `/corporate/support/tickets/${id}/priority`,
      {
        method: "PATCH",
        body: { priority },
        allowForbidden: true,
      },
    ),

  addCorporateSupportComment: (id: string, message: string) =>
    apiClient<CorporateSupportTicket>(
      `/corporate/support/tickets/${id}/comments`,
      {
        method: "POST",
        body: { message },
        allowForbidden: true,
      },
    ),

  addCorporateSupportInternalNote: (id: string, message: string) =>
    apiClient<CorporateSupportTicket>(
      `/corporate/support/tickets/${id}/notes`,
      {
        method: "POST",
        body: { message },
        allowForbidden: true,
      },
    ),

  // ── Corporate ETS: SOS command centre lifecycle ──
  listCorporateSosAlerts: (
    params: {
      status?: CorporateSosStatus;
      tenantId?: string;
      routeId?: string;
      activeOnly?: boolean;
      limit?: number;
    } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    if (params.tenantId) q.set("tenantId", params.tenantId);
    if (params.routeId) q.set("routeId", params.routeId);
    if (params.activeOnly) q.set("activeOnly", "true");
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    return apiClient<CorporateSosAlert[]>(
      `/corporate/safety/alerts?${q.toString()}`,
      { allowForbidden: true },
    );
  },

  triggerCorporateSosAlert: (payload: {
    routeId: string;
    latitude: number;
    longitude: number;
    stopId?: string;
    batteryPct?: number;
    triggerReason?: string;
    audioUrl?: string;
  }) =>
    apiClient<CorporateSosAlert>("/corporate/safety/sos", {
      method: "POST",
      body: payload,
      allowForbidden: true,
    }),

  acknowledgeCorporateSosAlert: (
    id: string,
    notes?: string,
    adminName?: string,
  ) =>
    apiClient<CorporateSosAlert>(`/corporate/safety/alerts/${id}/acknowledge`, {
      method: "POST",
      body: {
        ...(notes ? { notes } : {}),
        ...(adminName ? { adminName } : {}),
      },
      allowForbidden: true,
    }),

  investigateCorporateSosAlert: (id: string, notes?: string) =>
    apiClient<CorporateSosAlert>(`/corporate/safety/alerts/${id}/investigate`, {
      method: "POST",
      body: notes ? { notes } : {},
      allowForbidden: true,
    }),

  /** notes are required by the API. */
  escalateCorporateSosAlert: (id: string, notes: string) =>
    apiClient<CorporateSosAlert>(`/corporate/safety/alerts/${id}/escalate`, {
      method: "POST",
      body: { notes },
      allowForbidden: true,
    }),

  /** notes are required by the API; outcome RESOLVED (default) or FALSE_ALARM. */
  closeCorporateSosAlert: (
    id: string,
    notes: string,
    outcome: "RESOLVED" | "FALSE_ALARM" = "RESOLVED",
  ) =>
    apiClient<CorporateSosAlert>(`/corporate/safety/alerts/${id}/close`, {
      method: "POST",
      body: { notes, outcome },
      allowForbidden: true,
    }),

  listCorporateSosSmsDeliveries: (alertId: string) =>
    apiClient<CorporateSosSmsDeliveryItem[]>(
      `/corporate/safety/alerts/${alertId}/sms-deliveries`,
      { allowForbidden: true },
    ),

  retryCorporateSosSms: (alertId: string) =>
    apiClient<{
      attempted: number;
      sent: number;
      failed: number;
      simulated: number;
      deliveries: CorporateSosSmsDeliveryItem[];
    }>(`/corporate/safety/alerts/${alertId}/sms-deliveries/retry`, {
      method: "POST",
      body: {},
      allowForbidden: true,
    }),

  listTripSosAlerts: (params?: { status?: string; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== "ALL") q.set("status", params.status);
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<TripSosAlertItem[]>(`/admin/safety/trip-sos${qs}`);
  },

  acknowledgeTripSosAlert: (id: string, notes?: string) =>
    apiClient<TripSosAlertItem>(`/admin/safety/trip-sos/${id}/acknowledge`, {
      method: "POST",
      body: notes ? { notes } : {},
    }),

  resolveTripSosAlert: (
    id: string,
    notes?: string,
    outcome: "RESOLVED" | "FALSE_ALARM" = "RESOLVED",
  ) =>
    apiClient<TripSosAlertItem>(`/admin/safety/trip-sos/${id}/resolve`, {
      method: "POST",
      body: { notes, outcome },
    }),

  // ── Digio Driver Identity, DL, Vehicle RC, Biometric & Bank Verifications ──
  getDriverDigioVerifications: (driverId: string) =>
    apiClient<DigioEntityVerificationsResponse>(
      `/kyc/digio/admin/driver/${driverId}`,
    ),

  runDriverDigioSuite: (
    driverId: string,
    payload: {
      includePan?: boolean;
      includeDl?: boolean;
      includeRc?: boolean;
      includeFaceMatch?: boolean;
      includeAadhaarMask?: boolean;
      includeBank?: boolean;
      includeFuzzyMatch?: boolean;
      dobOverride?: string;
      panOverride?: string;
      dlOverride?: string;
      rcOverride?: string;
    } = {},
  ) =>
    apiClient<DigioAdminDriverSuiteResult>(
      `/kyc/digio/admin/driver/${driverId}/run-suite`,
      {
        method: "POST",
        body: payload,
      },
    ),

  verifyPanDigio: (payload: {
    panNumber: string;
    name?: string;
    targetDriverId?: string;
  }) =>
    apiClient<DigioVerificationItem>("/kyc/digio/pan", {
      method: "POST",
      body: payload,
    }),

  verifyDlDigio: (payload: {
    dlNumber: string;
    dob: string;
    name?: string;
    targetDriverId?: string;
  }) =>
    apiClient<DigioVerificationItem>("/kyc/digio/dl", {
      method: "POST",
      body: payload,
    }),

  verifyRcDigio: (payload: {
    registrationNumber: string;
    vehicleId?: string;
    targetDriverId?: string;
  }) =>
    apiClient<DigioVerificationItem>("/kyc/digio/vehicle-rc", {
      method: "POST",
      body: payload,
    }),

  faceMatchDriverDigio: (targetDriverId: string) =>
    apiClient<DigioVerificationItem>("/kyc/digio/biometric/face-match-stored", {
      method: "POST",
      body: { targetDriverId, minimumMatch: 65 },
    }),

  livenessDriverDigio: (targetDriverId: string) =>
    apiClient<DigioVerificationItem>("/kyc/digio/biometric/liveness-stored", {
      method: "POST",
      body: { targetDriverId },
    }),

  maskAadhaarDriverDigio: (payload: {
    documentUrl: string;
    side?: "FRONT" | "BACK";
    targetDriverId?: string;
  }) =>
    apiClient<DigioVerificationItem>("/kyc/digio/aadhaar/mask-stored", {
      method: "POST",
      body: payload,
    }),

  analyzeStoredIdCardDigio: (payload: {
    frontDocUrl: string;
    backDocUrl?: string;
    expectedIds?: string[];
    saveMaskedToDriver?: boolean;
    aadhaarSide?: "FRONT" | "BACK";
    targetDriverId?: string;
  }) =>
    apiClient<DigioVerificationItem>("/kyc/digio/id-card/analyze-stored", {
      method: "POST",
      body: payload,
    }),

  verifyBankDriverDigio: (payload: {
    accountNumber: string;
    ifsc: string;
    accountHolderName?: string;
    validationMode?: "PENNY_LESS" | "PENNY_DROP" | "AUTO";
    saveToDriverProfile?: boolean;
    targetDriverId?: string;
  }) =>
    apiClient<DigioVerificationItem>("/kyc/digio/bank/verify", {
      method: "POST",
      body: payload,
    }),

  fuzzyMatchDriverDigio: (payload: {
    sourceText: string;
    targetText: string;
    context: "name" | "address";
    minConfidence?: number;
    targetDriverId?: string;
  }) =>
    apiClient<DigioVerificationItem>("/kyc/digio/fuzzy-match", {
      method: "POST",
      body: payload,
    }),

  syncDigilockerStatusDigio: (requestId: string) =>
    apiClient<DigioVerificationItem>(
      `/kyc/digio/digilocker/request/${requestId}/status`,
    ),

  syncDigilockerMediaDigio: (requestId: string) =>
    apiClient<{
      digioRequestId: string;
      attachedCount: number;
      attachedFiles: Array<{ docType: string; fileId: string; url: string }>;
    }>(`/kyc/digio/digilocker/request/${requestId}/sync-media`, {
      method: "POST",
    }),

  getFeatureFlags: () =>
    apiClient<FeatureFlagItem[]>('/admin/feature-flags'),

  toggleFeatureFlag: (key: string, isEnabled: boolean, platform?: 'android' | 'web' | 'all') =>
    apiClient<FeatureFlagItem>(`/admin/feature-flags/${encodeURIComponent(key)}/toggle`, {
      method: 'PATCH',
      body: { isEnabled, platform },
    }),

  createFeatureFlag: (data: CreateFeatureFlagPayload) =>
    apiClient<FeatureFlagItem>("/admin/feature-flags", {
      method: "POST",
      body: data,
    }),

  updateFeatureFlag: (key: string, data: UpdateFeatureFlagPayload) =>
    apiClient<FeatureFlagItem>(
      `/admin/feature-flags/${encodeURIComponent(key)}`,
      {
        method: "PATCH",
        body: data,
      },
    ),

  deleteFeatureFlag: (key: string) =>
    apiClient<{ id: string; key: string }>(
      `/admin/feature-flags/${encodeURIComponent(key)}`,
      {
        method: "DELETE",
      },
    ),

  // ── Fleet Management ──
  listFleets: (params?: {
    search?: string;
    status?: string;
    payoutStatus?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.status && params.status !== "ALL") q.set("status", params.status);
    if (params?.payoutStatus && params.payoutStatus !== "ALL")
      q.set("payoutStatus", params.payoutStatus);
    if (params?.page) q.set("page", String(params.page));
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<{
      items: FleetListItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      metrics: FleetMetrics;
    }>(`/admin/fleets${qs}`);
  },

  getFleetDetails: (id: string) =>
    apiClient<FleetDetail>(`/admin/fleets/${id}`),

  createFleet: (payload: {
    name: string;
    code?: string;
    ownerName: string;
    phone: string;
    email?: string;
    city?: string;
    address?: string;
    gstin?: string;
    notes?: string;
    portalPassword?: string;
    profilePhotoUrl: string;
  }) =>
    apiClient<FleetListItem>("/admin/fleets", {
      method: "POST",
      body: payload,
    }),

  updateFleet: (
    id: string,
    payload: Partial<{
      name: string;
      ownerName: string;
      phone: string;
      email: string;
      city: string;
      address: string;
      gstin: string;
      notes: string;
    }>,
  ) =>
    apiClient<FleetListItem>(`/admin/fleets/${id}`, {
      method: "PATCH",
      body: payload,
    }),

  updateFleetStatus: (id: string, status: "ACTIVE" | "INACTIVE", reason?: string) =>
    apiClient<FleetListItem>(`/admin/fleets/${id}/status`, {
      method: "PATCH",
      body: { status, reason },
    }),

  deleteFleet: (id: string) =>
    apiClient<{ success: boolean; id: string; detachedDrivers?: number; message: string }>(
      `/admin/fleets/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),

  regenerateFleetCode: (id: string) =>
    apiClient<FleetListItem>(`/admin/fleets/${id}/regenerate-code`, {
      method: "POST",
    }),

  listDriverFleetAssociations: (params?: {
    search?: string;
    fleetId?: string;
    associationStatus?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.fleetId && params.fleetId !== "ALL") q.set("fleetId", params.fleetId);
    if (params?.associationStatus && params.associationStatus !== "ALL")
      q.set("associationStatus", params.associationStatus);
    if (params?.page) q.set("page", String(params.page));
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<{
      items: DriverFleetAssociationItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      metrics: DriverFleetMetrics;
    }>(`/admin/fleets/drivers${qs}`);
  },

  assignDriverToFleet: (driverId: string, fleetId: string, notes?: string) =>
    apiClient<any>(`/admin/fleets/drivers/${driverId}/assign`, {
      method: "POST",
      body: { fleetId, notes },
    }),

  transferDriverFleet: (driverId: string, targetFleetId: string, notes?: string) =>
    apiClient<any>(`/admin/fleets/drivers/${driverId}/transfer`, {
      method: "POST",
      body: { targetFleetId, notes },
    }),

  removeDriverFromFleet: (driverId: string, notes?: string) =>
    apiClient<any>(`/admin/fleets/drivers/${driverId}/remove`, {
      method: "POST",
      body: { notes },
    }),

  getFleetMetrics: () =>
    apiClient<FleetMetrics>("/admin/fleets/metrics"),

  listFleetPortalUsers: (fleetId: string) =>
    apiClient<AdminFleetPortalUserItem[]>(`/admin/fleets/${fleetId}/users`),

  createFleetPortalUser: (
    fleetId: string,
    payload: {
      fullName: string;
      phone: string;
      email?: string;
      role?: "FLEET_OWNER" | "FLEET_MANAGER";
      password: string;
    },
  ) =>
    apiClient<AdminFleetPortalUserItem>(`/admin/fleets/${fleetId}/users`, {
      method: "POST",
      body: payload,
    }),

  updateFleetPortalUser: (
    fleetId: string,
    userId: string,
    payload: {
      fullName?: string;
      status?: "ACTIVE" | "INACTIVE";
      role?: "FLEET_OWNER" | "FLEET_MANAGER";
      permissions?: string[];
      password?: string;
    },
  ) =>
    apiClient<AdminFleetPortalUserItem>(
      `/admin/fleets/${fleetId}/users/${userId}`,
      {
        method: "PATCH",
        body: payload,
      },
    ),

  deleteFleetPortalUser: (fleetId: string, userId: string) =>
    apiClient<{ success: boolean; id: string; message: string }>(
      `/admin/fleets/${encodeURIComponent(fleetId)}/users/${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    ),

  listFleetPayouts: (params?: {
    status?: string;
    fleetId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== "ALL") q.set("status", params.status);
    if (params?.fleetId) q.set("fleetId", params.fleetId);
    if (params?.search) q.set("search", params.search);
    if (params?.page) q.set("page", String(params.page));
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<{
      items: AdminFleetPayoutItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      metrics: AdminFleetPayoutMetrics;
    }>(`/admin/fleets/payouts${qs}`);
  },

  getFleetPayoutTrips: (payoutId: string) =>
    apiClient<{
      payoutId: string;
      referenceCode: string;
      totalAmount: number;
      trips: PayoutTripBreakdownItem[];
    }>(`/admin/fleets/payouts/${encodeURIComponent(payoutId)}/trips`),

  processFleetPayout: (
    payoutId: string,
    payload: {
      status: FleetPayoutStatusType;
      rejectionReason?: string;
      notes?: string;
    },
  ) =>
    apiClient<AdminFleetPayoutItem>(`/admin/fleets/payouts/${payoutId}`, {
      method: "PATCH",
      body: payload,
    }),

  listFleetBankAccounts: (params?: { status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== "ALL") qs.set("status", params.status);
    if (params?.search) qs.set("search", params.search);
    const q = qs.toString() ? `?${qs.toString()}` : "";
    return apiClient<{
      items: AdminFleetBankAccountSubmission[];
      counts: Record<string, number>;
    }>(`/admin/fleets/bank-accounts${q}`);
  },

  getFleetBankAccount: (fleetId: string) =>
    apiClient<NonNullable<AdminFleetPayoutItem["bankAccount"]>>(
      `/admin/fleets/${fleetId}/bank-account`,
    ),

  verifyFleetBankAccount: (
    fleetId: string,
    payload: {
      action: "APPROVE" | "REJECT" | "DIGIO_VERIFY";
      rejectionReason?: string;
      notes?: string;
    },
  ) =>
    apiClient<NonNullable<AdminFleetPayoutItem["bankAccount"]>>(
      `/admin/fleets/${fleetId}/bank-account/verify`,
      {
        method: "POST",
        body: payload,
      },
    ),

  listFleetShortfalls: (fleetId: string) =>
    apiClient<AdminFleetShortfallItem[]>(`/admin/fleets/${fleetId}/shortfalls`),

  getFleetShortfallOfferedCount: (fleetId: string, periodStart: string, periodEnd: string) => {
    const q = new URLSearchParams({ periodStart, periodEnd });
    return apiClient<{ actualTripsOffered: number; onDemandOffered: number; corporateEtsOffered: number }>(
      `/admin/fleets/${fleetId}/shortfalls/offered-count?${q.toString()}`,
    );
  },

  listAllFleetShortfalls: (params?: { status?: string; fleetId?: string; page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== "ALL") q.set("status", params.status);
    if (params?.fleetId) q.set("fleetId", params.fleetId);
    if (params?.page) q.set("page", String(params.page));
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<{ items: AdminFleetShortfallItem[]; total: number; page: number; limit: number; totalPages: number }>(`/admin/fleets/shortfalls${qs}`);
  },

  updateFleetShortfall: (
    shortfallId: string,
    payload: {
      status?: "RECORDED" | "APPROVED" | "SETTLED" | "WAIVED";
      compensationAmount?: number;
      actualTripsOffered?: number;
      notes?: string;
    },
  ) =>
    apiClient<AdminFleetShortfallItem>(`/admin/fleets/shortfalls/${shortfallId}`, {
      method: "PATCH",
      body: payload,
    }),

  createFleetShortfall: (
    fleetId: string,
    payload: {
      periodStart: string;
      periodEnd: string;
      minimumTripsRequired: number;
      actualTripsOffered: number;
      compensationAmount?: number;
      status?: "RECORDED" | "APPROVED" | "SETTLED" | "WAIVED";
      notes?: string;
    },
  ) =>
    apiClient<AdminFleetShortfallItem>(`/admin/fleets/${fleetId}/shortfalls`, {
      method: "POST",
      body: payload,
    }),

  listFleetSupportTickets: (params?: {
    status?: string;
    category?: string;
    fleetId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== "ALL") q.set("status", params.status);
    if (params?.category && params.category !== "ALL") q.set("category", params.category);
    if (params?.fleetId) q.set("fleetId", params.fleetId);
    if (params?.search) q.set("search", params.search);
    if (params?.page) q.set("page", String(params.page));
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<{
      items: AdminFleetSupportTicket[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      metrics: AdminFleetSupportMetrics;
    }>(`/admin/fleets/support/tickets${qs}`);
  },

  getFleetSupportTicketDetail: (ticketId: string) =>
    apiClient<AdminFleetSupportTicket>(
      `/admin/fleets/support/tickets/${ticketId}`,
    ),

  replyFleetSupportTicket: (ticketId: string, body: string, attachments?: string[]) =>
    apiClient<AdminFleetSupportTicket>(
      `/admin/fleets/support/tickets/${ticketId}/reply`,
      {
        method: "POST",
        body: { body, ...(attachments && attachments.length > 0 ? { attachments } : {}) },
      },
    ),

  updateFleetSupportTicketStatus: (
    ticketId: string,
    status: AdminFleetSupportStatusType,
    resolutionNote?: string,
  ) =>
    apiClient<AdminFleetSupportTicket>(
      `/admin/fleets/support/tickets/${ticketId}/status`,
      {
        method: "PATCH",
        body: { status, resolutionNote },
      },
    ),

  // Phase 4: Native Trip Lifecycle, Requirements Overview, Frequency Cohorts & CRM Leads
  getTripsLifecycle: (params?: {
    status?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.status && params.status !== "ALL") sp.set("status", params.status);
    if (params?.search?.trim()) sp.set("search", params.search.trim());
    if (params?.fromDate) sp.set("fromDate", params.fromDate);
    if (params?.toDate) sp.set("toDate", params.toDate);
    if (params?.page) sp.set("page", String(params.page));
    if (params?.limit) sp.set("limit", String(params.limit));
    const qs = sp.toString() ? `?${sp.toString()}` : "";
    return apiClient<{
      items: AdminTripLifecycleItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/admin/trips/lifecycle${qs}`);
  },

  getTripLifecycleDetail: (tripId: string) =>
    apiClient<AdminTripLifecycleDetail>(`/admin/trips/${tripId}/lifecycle`),

  getRequirementsOverview: (params?: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.status && params.status !== "ALL") sp.set("status", params.status);
    if (params?.search?.trim()) sp.set("search", params.search.trim());
    if (params?.page) sp.set("page", String(params.page));
    if (params?.limit) sp.set("limit", String(params.limit));
    const qs = sp.toString() ? `?${sp.toString()}` : "";
    return apiClient<{
      items: AdminRequirementOverviewItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/admin/requirements/overview${qs}`);
  },

  getFrequencyCohorts: () =>
    apiClient<FrequencyCohortReport>("/admin/reports/frequency-cohorts"),

  listLeads: (params?: {
    type?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.type && params.type !== "ALL") sp.set("type", params.type);
    if (params?.status && params.status !== "ALL") sp.set("status", params.status);
    if (params?.page) sp.set("page", String(params.page));
    if (params?.limit) sp.set("limit", String(params.limit));
    const qs = sp.toString() ? `?${sp.toString()}` : "";
    return apiClient<{
      items: LeadCaptureItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/leads${qs}`);
  },

  updateLead: (id: string, body: { status?: string; notes?: string }) =>
    apiClient<LeadCaptureItem>(`/leads/${id}`, {
      method: "PATCH",
      body,
    }),

  convertLeadToCorporate: (id: string) =>
    apiClient<{ success: boolean; lead: LeadCaptureItem; corporateTenant: any }>(
      `/leads/${id}/convert`,
      { method: "POST" },
    ),

  // Phase 5: Corporate ETS, Fleet & Vendor Intelligence
  getCorporateIntelligence: (tenantId: string) =>
    apiClient<AdminCorporateIntelligence>(`/admin/companies/${tenantId}/intelligence`),

  getFleetIntelligence: (fleetId: string) =>
    apiClient<AdminFleetIntelligence>(`/admin/fleets/${fleetId}/intelligence`),

  getVendorIntelligence: (vendorId: string) =>
    apiClient<AdminVendorIntelligence>(`/admin/vendors/${vendorId}/intelligence`),

  // Phase 6: Enterprise Finance, Corporate Invoices & Unified Bank Ledger
  getFinanceEnterpriseSummary: () =>
    apiClient<FinanceEnterpriseSummary>("/admin/finance/enterprise-summary"),

  listCorporateInvoices: (params?: {
    tenantId?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.tenantId) q.set("tenantId", params.tenantId);
    if (params?.status && params.status !== "ALL") q.set("status", params.status);
    if (params?.page) q.set("page", String(params.page));
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return apiClient<{
      items: CorporateInvoiceListItem[];
      pagination?: { total: number; page: number; limit: number; totalPages: number };
    } | CorporateInvoiceListItem[]>(`/corporate/billing/invoices${qs}`, {
      allowForbidden: true,
    });
  },

  getCorporateInvoicePdfUrl: (invoiceId: string) =>
    `${getApiBaseUrl()}/corporate/billing/invoices/${invoiceId}/pdf`,

  getRazorpayGatewayHealth: () =>
    apiClient<{
      configured: boolean;
      webhookConfigured: boolean;
      mode: "LIVE" | "TEST" | "MOCK" | "MISSING";
      keyPrefix: string;
      connected: boolean;
      httpStatus: number | null;
      requestId: string | null;
      diagnosis: string;
      hint: string;
    }>("/payments/admin/gateway-health"),

  adjustVendorWallet: (
    vendorId: string,
    payload: {
      amount: number;
      entryType: "CREDIT" | "DEBIT";
      referenceRef?: string;
      notes: string;
    },
  ) =>
    apiClient<{
      success: boolean;
      vendorId: string;
      entryType: "CREDIT" | "DEBIT";
      amount: number;
      newBalance: number;
      ledgerEntryId: string;
      referenceId: string;
    }>(`/admin/vendors/${encodeURIComponent(vendorId)}/wallet-adjustment`, {
      method: "POST",
      body: payload,
    }),

  logoutAdmin: async () => {
    try {
      await apiClient("/auth/logout", { method: "POST" });
    } catch (_) {}
    clearAdminSession();
  },
};
