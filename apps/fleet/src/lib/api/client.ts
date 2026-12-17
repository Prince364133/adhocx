import type {
  CreateBulkFleetShiftsDto,
  CreateFleetAnnouncementDto,
  CreateFleetIncentiveDto,
  CreateFleetShiftDto,
  CreateFleetSupportTicketDto,
  CreateFleetVehicleDto,
  FleetAuthResponseDto,
  FleetAuthUserDto,
  FleetBankAccountDto,
  FleetDashboardResponseDto,
  FleetDriverDetailDto,
  FleetDriverSummaryDto,
  FleetEarningsResponseDto,
  FleetIncentiveDto,
  FleetIncentiveProgressDto,
  FleetLiveOpsResponseDto,
  FleetLoginDto,
  FleetNotificationDto,
  FleetPayoutRecordDto,
  FleetShiftDto,
  FleetShortfallRecordDto,
  FleetSupportAttachmentLinkDto,
  FleetSupportTicketDetailDto,
  FleetSupportTicketDto,
  FleetTripDetailDto,
  FleetTripImportResultDto,
  FleetTripListItemDto,
  FleetVehicleDto,
  PresignFleetSupportAttachmentDto,
  PresignFleetVehicleDocumentDto,
  ReassignFleetVehicleDto,
  ReplyFleetSupportTicketDto,
  RequestFleetPayoutDto,
  SubmitFleetBankAccountDto,
  UpdateFleetCodeStatusDto,
  UpdateFleetIncentiveDto,
  UpdateFleetShiftDto,
  UpdateFleetVehicleDto,
} from '@adhocx/contracts';
import { clearFleetSession, getFleetToken } from '../auth/session';

export class FleetApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly errorCode: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'FleetApiError';
  }
}

export function getFleetApiBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_FLEET_API_URL) {
    return process.env.NEXT_PUBLIC_FLEET_API_URL.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || /^(\d{1,3}\.){3}\d{1,3}$/.test(host)) {
      return `${window.location.protocol}//${host}:7001/api/v1/fleet`;
    }
    if (host.includes('adhocx.com')) {
      return 'https://api.adhocx.com/api/v1/fleet';
    }
    return `${window.location.origin}/api/v1/fleet`;
  }
  return 'http://localhost:7001/api/v1/fleet';
}

interface RequestConfig {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
}

export async function fleetRequest<T>(path: string, config: RequestConfig = {}): Promise<T> {
  const token = getFleetToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...config.headers,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${getFleetApiBaseUrl()}${path}`, {
      method: config.method || 'GET',
      headers,
      body: config.body !== undefined ? JSON.stringify(config.body) : undefined,
      cache: 'no-store',
    });
  } catch (err: unknown) {
    throw new FleetApiError(
      0,
      'NETWORK_ERROR',
      err instanceof Error ? err.message : 'Unable to reach AdhocX API.',
    );
  }

  const json = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined' && window.location.pathname !== '/login') {
      clearFleetSession();
      window.location.replace(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
    }
    throw new FleetApiError(
      response.status,
      String(json?.error?.code || json?.errorCode || json?.code || 'REQUEST_FAILED'),
      String(json?.error?.message || json?.message || `Request failed with status ${response.status}`),
      json?.error?.details ?? json?.details,
    );
  }

  if (json && typeof json === 'object' && 'data' in json) {
    return json.data as T;
  }
  return json as T;
}

export const fleetApi = {
  login: (dto: FleetLoginDto) =>
    fleetRequest<FleetAuthResponseDto>('/auth/login', { method: 'POST', body: dto }),
  getMe: () => fleetRequest<FleetAuthUserDto>('/auth/me'),
  logout: () => fleetRequest<{ success: boolean }>('/auth/logout', { method: 'POST' }),

  getDashboard: (params?: { from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<FleetDashboardResponseDto>(`/dashboard${q}`);
  },

  getFleetCode: () =>
    fleetRequest<{ id: string; name: string; code: string; codeStatus: string; codeRotatedAt?: string }>('/code'),
  regenerateFleetCode: () =>
    fleetRequest<{ id: string; code: string; codeStatus: string; codeRotatedAt?: string }>('/code/regenerate', {
      method: 'POST',
    }),
  updateFleetCodeStatus: (dto: UpdateFleetCodeStatusDto) =>
    fleetRequest<{ id: string; code: string; codeStatus: string }>('/code/status', {
      method: 'PATCH',
      body: dto,
    }),

  listDrivers: (params?: {
    search?: string;
    status?: string;
    verificationStatus?: string;
    vehiclePlate?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.verificationStatus && params.verificationStatus !== 'ALL') {
      qs.set('verificationStatus', params.verificationStatus);
    }
    if (params?.vehiclePlate) qs.set('vehiclePlate', params.vehiclePlate);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<{ items: FleetDriverSummaryDto[]; total: number; page: number; limit: number }>(`/drivers${q}`);
  },
  getDriverDetail: (
    driverId: string,
    params?: { from?: string; to?: string; granularity?: 'DAILY' | 'MONTHLY'; source?: string; status?: string },
  ) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.granularity) qs.set('granularity', params.granularity);
    if (params?.source && params.source !== 'ALL') qs.set('source', params.source);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<FleetDriverDetailDto>(`/drivers/${driverId}${q}`);
  },
  downloadDriverExcel: async (
    driverId: string,
    params?: { from?: string; to?: string; source?: string; status?: string },
  ) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.source && params.source !== 'ALL') qs.set('source', params.source);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    const token = getFleetToken();
    const res = await fetch(`${getFleetApiBaseUrl()}/drivers/${driverId}/export.xlsx${q}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Unable to export driver Excel workbook.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fleet-driver-${driverId.slice(0, 8)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  },
  listTrips: (params?: {
    driverId?: string;
    source?: string;
    status?: string;
    from?: string;
    to?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.driverId) qs.set('driverId', params.driverId);
    if (params?.source && params.source !== 'ALL') qs.set('source', params.source);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<{ items: FleetTripListItemDto[]; total: number; page: number; limit: number }>(`/trips${q}`);
  },
  getTripDetail: (tripId: string, source?: 'ON_DEMAND' | 'CORPORATE_ETS') => {
    const q = source ? `?source=${encodeURIComponent(source)}` : '';
    return fleetRequest<FleetTripDetailDto>(`/trips/${tripId}${q}`);
  },
  downloadTripsExcel: async (params?: {
    driverId?: string;
    source?: string;
    status?: string;
    from?: string;
    to?: string;
    search?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.driverId) qs.set('driverId', params.driverId);
    if (params?.source && params.source !== 'ALL') qs.set('source', params.source);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.search) qs.set('search', params.search);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    const token = getFleetToken();
    const res = await fetch(`${getFleetApiBaseUrl()}/trips/export.xlsx${q}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Unable to export trips Excel workbook.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fleet-trips-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  },
  downloadTripImportTemplate: async () => {
    const token = getFleetToken();
    const res = await fetch(`${getFleetApiBaseUrl()}/trips/import-template.xlsx`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Unable to download the trip import template.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fleet-trip-import-template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  },
  importTripsExcel: async (file: File) => {
    const token = getFleetToken();
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${getFleetApiBaseUrl()}/trips/import.xlsx`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.message || 'Unable to import trips from this workbook.');
    }
    return res.json() as Promise<FleetTripImportResultDto>;
  },
  reassignVehicle: (driverId: string, dto: ReassignFleetVehicleDto) =>
    fleetRequest<{ id: string; fullName: string; vehiclePlate: string }>(`/drivers/${driverId}/vehicle`, {
      method: 'PATCH',
      body: dto,
    }),
  removeDriver: (driverId: string, notes?: string) =>
    fleetRequest<{ removed: boolean; driverId: string }>(`/drivers/${driverId}/remove`, {
      method: 'POST',
      body: { notes },
    }),

  getLiveOperations: (params?: { status?: string; driverId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.driverId) qs.set('driverId', params.driverId);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<FleetLiveOpsResponseDto>(`/live-operations${q}`);
  },

  getEarnings: (params?: { from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<FleetEarningsResponseDto>(`/earnings${q}`);
  },
  getEarningsExportUrl: (params?: { from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return `${getFleetApiBaseUrl()}/earnings/export${q}`;
  },
  listPayouts: (params?: { status?: string; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<{ items: FleetPayoutRecordDto[]; total: number; page: number; limit: number }>(`/payouts${q}`);
  },
  requestPayout: (dto: RequestFleetPayoutDto) =>
    fleetRequest<FleetPayoutRecordDto>('/payouts', { method: 'POST', body: dto }),
  getShortfallClaims: () => fleetRequest<FleetShortfallRecordDto[]>('/shortfall-claims'),
  getBankAccount: () => fleetRequest<FleetBankAccountDto>('/bank-account'),
  submitBankAccount: (dto: SubmitFleetBankAccountDto) =>
    fleetRequest<FleetBankAccountDto>('/bank-account', { method: 'POST', body: dto }),

  listIncentives: (params?: { status?: string; type?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.type && params.type !== 'ALL') qs.set('type', params.type);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<FleetIncentiveDto[]>(`/incentives${q}`);
  },
  createIncentive: (dto: CreateFleetIncentiveDto) =>
    fleetRequest<FleetIncentiveDto>('/incentives', { method: 'POST', body: dto }),
  updateIncentive: (id: string, dto: UpdateFleetIncentiveDto) =>
    fleetRequest<FleetIncentiveDto>(`/incentives/${id}`, { method: 'PATCH', body: dto }),
  getIncentiveDetail: async (id: string) => {
    try {
      return await fleetRequest<{
        incentive: FleetIncentiveDto;
        lastSyncedAt: string;
        summary: {
          totalAssignedDrivers: number;
          qualifiedDrivers: number;
          inProgressDrivers: number;
          notStartedDrivers: number;
          completionRatePercent: number;
          earnedRewardLiability: number;
          maxRewardLiability: number;
        };
        drivers: Array<{
          driverId: string;
          driverName: string;
          phone: string;
          vehiclePlate?: string;
          vehicleType?: string;
          availabilityStatus: string;
          completedCount: number;
          activeMinutes: number;
          targetCount: number;
          remainingCount: number;
          progressPercent: number;
          qualified: boolean;
          qualifiedAt?: string;
          earningsInWindow: number;
          lastTripAt?: string;
          updatedAt: string;
        }>;
      }>(`/incentives/${id}`);
    } catch (err) {
      if (err instanceof FleetApiError && err.status === 404) {
        const [allIncentives, progressRows, driversRes] = await Promise.all([
          fleetApi.listIncentives(),
          fleetApi.getIncentiveProgress(id).catch(() => []),
          fleetApi.listDrivers({ limit: 100 }).catch(() => ({ items: [] as FleetDriverSummaryDto[] })),
        ]);
        const incentive = allIncentives.find((item) => item.id === id);
        if (!incentive) throw err;

        const isSelected = incentive.eligibilityScope === 'SELECTED' && (incentive.eligibleDriverIds?.length ?? 0) > 0;
        const assigned = isSelected
          ? (driversRes.items || []).filter((d) => incentive.eligibleDriverIds?.includes(d.id))
          : (driversRes.items || []);

        const progressMap = new Map((progressRows || []).map((p) => [p.driverId, p]));
        const isTimeBased = incentive.type === 'TIME_BASED';
        const targetCount = isTimeBased
          ? Math.max(1, incentive.requiredDurationMinutes ?? 1)
          : Math.max(1, incentive.targetTrips ?? 1);

        const drivers = assigned.map((d) => {
          const p = progressMap.get(d.id);
          const completedCount = p?.completedCount ?? 0;
          const activeMinutes = p?.activeMinutes ?? 0;
          const currentMetric = isTimeBased ? activeMinutes : completedCount;
          const qualified = Boolean(p?.qualified) || currentMetric >= targetCount;
          const progressPercent = Math.min(100, Math.round((currentMetric / targetCount) * 100));
          return {
            driverId: d.id,
            driverName: d.fullName,
            phone: d.phone,
            vehiclePlate: d.vehiclePlate,
            vehicleType: d.vehicleType,
            availabilityStatus: d.availabilityStatus,
            completedCount,
            activeMinutes,
            targetCount,
            remainingCount: Math.max(0, targetCount - currentMetric),
            progressPercent,
            qualified,
            qualifiedAt: p?.qualifiedAt,
            earningsInWindow: 0,
            lastTripAt: undefined,
            updatedAt: p?.updatedAt || new Date().toISOString(),
          };
        });

        const qualifiedDrivers = drivers.filter((d) => d.qualified).length;
        const inProgressDrivers = drivers.filter((d) => !d.qualified && (d.completedCount > 0 || d.activeMinutes > 0)).length;
        return {
          incentive,
          lastSyncedAt: new Date().toISOString(),
          summary: {
            totalAssignedDrivers: drivers.length,
            qualifiedDrivers,
            inProgressDrivers,
            notStartedDrivers: Math.max(0, drivers.length - qualifiedDrivers - inProgressDrivers),
            completionRatePercent: drivers.length > 0 ? Math.round((qualifiedDrivers / drivers.length) * 100) : 0,
            earnedRewardLiability: qualifiedDrivers * (incentive.rewardAmount ?? 0),
            maxRewardLiability: drivers.length * (incentive.rewardAmount ?? 0),
          },
          drivers,
        };
      }
      throw err;
    }
  },
  getIncentiveProgress: (id: string) =>
    fleetRequest<FleetIncentiveProgressDto[]>(`/incentives/${id}/progress`),

  listVehicleCategories: () =>
    fleetRequest<{
      categories: Array<{
        vehicleType: string;
        displayName: string;
        seatingCapacity: string;
        description: string;
      }>;
    }>('/vehicles/categories'),
  listVehicles: (params?: { status?: string; vehicleType?: string; search?: string; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.vehicleType && params.vehicleType !== 'ALL') qs.set('vehicleType', params.vehicleType);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<{
      items: (FleetVehicleDto & { rawDocumentKeys?: Record<string, string>; documents?: any[] })[];
      total: number;
      page: number;
      limit: number;
      counts: Record<string, number>;
    }>(`/vehicles${q}`);
  },
  getVehicleDetail: (id: string) =>
    fleetRequest<
      FleetVehicleDto & {
        rawDocumentKeys?: Record<string, string>;
        documents?: any[];
        upcomingShifts?: Array<{
          id: string;
          title: string;
          shiftStart: string;
          shiftEnd: string;
          status: string;
          driverId: string;
          driverName?: string;
          driverPhone?: string;
        }>;
      }
    >(`/vehicles/${id}`),
  createVehicle: (dto: CreateFleetVehicleDto) =>
    fleetRequest<FleetVehicleDto>('/vehicles', { method: 'POST', body: dto }),
  updateVehicle: (id: string, dto: UpdateFleetVehicleDto) =>
    fleetRequest<FleetVehicleDto>(`/vehicles/${id}`, { method: 'PATCH', body: dto }),
  deleteVehicle: (id: string) =>
    fleetRequest<{ deleted: boolean; id: string }>(`/vehicles/${id}`, { method: 'DELETE' }),
  presignVehicleDocument: (dto: PresignFleetVehicleDocumentDto) =>
    fleetRequest<{
      key: string;
      uploadUrl: string;
      method: 'PUT' | 'POST';
      uploadMode: 'S3_PRESIGNED' | 'MULTIPART_FALLBACK';
      expiresInSeconds: number;
    }>('/vehicles/documents/presign', { method: 'POST', body: dto }),
  uploadVehicleDocument: async (
    documentType: string,
    file: File,
  ): Promise<{ key: string; previewUrl?: string }> => {
    const contentType = file.type || 'image/jpeg';
    const presign = await fleetApi.presignVehicleDocument({
      documentType,
      fileName: file.name,
      contentType,
    });

    if (presign.uploadMode === 'S3_PRESIGNED') {
      try {
        const putRes = await fetch(presign.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': contentType },
          body: file,
        });
        if (putRes.ok) {
          return { key: presign.key };
        }
      } catch {
        // Fall back to API multipart upload if R2 bucket CORS blocks browser PUT
      }
    }

    const token = getFleetToken();
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${getFleetApiBaseUrl()}/vehicles/documents/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const errMsg = json?.error?.message || json?.message || `Document upload failed (${res.status})`;
      throw new FleetApiError(res.status, json?.error?.code || 'VEHICLE_DOC_UPLOAD_FAILED', errMsg);
    }
    const payload = json && typeof json === 'object' && 'data' in json ? json.data : json;
    return { key: payload.key, previewUrl: payload.previewUrl };
  },

  listShifts: (params?: { vehicleId?: string; driverId?: string; status?: string; from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params?.vehicleId) qs.set('vehicleId', params.vehicleId);
    if (params?.driverId) qs.set('driverId', params.driverId);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<FleetShiftDto[]>(`/shifts${q}`);
  },
  createShift: (dto: CreateFleetShiftDto) =>
    fleetRequest<FleetShiftDto>('/shifts', { method: 'POST', body: dto }),
  createBulkShifts: (dto: CreateBulkFleetShiftsDto) =>
    fleetRequest<{ created: FleetShiftDto[]; count: number }>('/shifts/bulk', { method: 'POST', body: dto }),
  updateShift: (id: string, dto: UpdateFleetShiftDto) =>
    fleetRequest<FleetShiftDto>(`/shifts/${id}`, { method: 'PATCH', body: dto }),

  listSupportTickets: (params?: { status?: string; category?: string; search?: string; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<{ items: FleetSupportTicketDto[]; total: number; page: number; limit: number }>(
      `/support/tickets${q}`,
    );
  },
  createSupportTicket: (dto: CreateFleetSupportTicketDto) =>
    fleetRequest<FleetSupportTicketDto>('/support/tickets', { method: 'POST', body: dto }),
  getSupportTicketDetail: (id: string) =>
    fleetRequest<FleetSupportTicketDetailDto>(`/support/tickets/${id}`),
  replySupportTicket: (id: string, dto: ReplyFleetSupportTicketDto) =>
    fleetRequest<{ ticket: FleetSupportTicketDto; message: FleetSupportTicketDetailDto['messages'][number] }>(
      `/support/tickets/${id}/messages`,
      { method: 'POST', body: dto },
    ),
  presignSupportAttachment: (dto: PresignFleetSupportAttachmentDto) =>
    fleetRequest<{
      key: string;
      uploadUrl: string;
      method: 'PUT' | 'POST';
      uploadMode: 'S3_PRESIGNED' | 'MULTIPART_FALLBACK';
      expiresInSeconds: number;
    }>('/support/attachments/presign', { method: 'POST', body: dto }),
  uploadSupportAttachment: async (file: File): Promise<FleetSupportAttachmentLinkDto> => {
    const mimeType = file.type || 'application/octet-stream';
    const presign = await fleetApi.presignSupportAttachment({
      fileName: file.name,
      mimeType,
    });

    if (presign.uploadMode === 'S3_PRESIGNED') {
      try {
        const putRes = await fetch(presign.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': mimeType },
          body: file,
        });
        if (putRes.ok) {
          return {
            key: presign.key,
            fileName: file.name,
            mimeType,
          };
        }
      } catch {
        // Browser-to-R2 PUT can fail with a CORS/network error when bucket CORS
        // does not allow the current origin; fall back to managed API multipart upload.
      }
    }

    const token = getFleetToken();
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${getFleetApiBaseUrl()}/support/attachments/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const errMsg = json?.error?.message || json?.message || `Attachment upload failed (${res.status})`;
      throw new FleetApiError(res.status, json?.error?.code || 'ATTACHMENT_UPLOAD_FAILED', errMsg);
    }
    return (json && typeof json === 'object' && 'data' in json ? json.data : json) as FleetSupportAttachmentLinkDto;
  },

  listNotifications: (params?: { unreadOnly?: boolean; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.unreadOnly) qs.set('unreadOnly', 'true');
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return fleetRequest<{
      items: FleetNotificationDto[];
      unreadCount: number;
      total: number;
      page: number;
      limit: number;
    }>(`/notifications${q}`);
  },
  markNotificationRead: (id: string) =>
    fleetRequest<FleetNotificationDto>(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () =>
    fleetRequest<{ updatedCount: number }>('/notifications/read-all', { method: 'POST' }),
  createAnnouncement: (dto: CreateFleetAnnouncementDto) =>
    fleetRequest<FleetNotificationDto>('/notifications/announcements', { method: 'POST', body: dto }),
};
