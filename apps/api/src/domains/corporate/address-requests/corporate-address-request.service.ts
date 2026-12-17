import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { NotificationsService } from '../../../modules/notifications/notifications.service';
import { NotificationType } from '@adhocx/contracts';
import { H3Service } from '../../../modules/locations/h3.service';
import { GoogleGeocodingAdapter } from '../routing/google-geocoding.adapter';
import { CorporateDemandReconcilerService } from '../scheduling/corporate-demand-reconciler.service';

export interface SubmitAddressRequestDto {
  addressText: string;
  landmark?: string;
  latitude?: number;
  longitude?: number;
  reason?: string;
}

export interface RejectAddressRequestDto {
  rejectionReason?: string;
  reason?: string;
}

export interface ListAddressRequestsQuery {
  status?: string;
  employeeId?: string;
  officeId?: string;
  page?: number;
  limit?: number;
  officeScope?: string[] | null;
  managerUserId?: string;
}

const MAX_ADDRESS_LENGTH = 500;
const MAX_REASON_LENGTH = 500;

const isValidCoord = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 180;

const toNum = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

/**
 * Employee address-change approval workflow.
 *
 * Submission stores a PENDING CorporateAddressRequest snapshot and never touches
 * CorporateEmployeeLocation. Approval flips the request to APPROVED and rewrites
 * the employee's default location inside one transaction; rejection only records
 * the decision. Both decisions are guarded by a conditional updateMany on
 * status = PENDING so concurrent decisions cannot both succeed.
 */
@Injectable()
export class CorporateAddressRequestService {
  private readonly logger = new Logger(CorporateAddressRequestService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly h3Service: H3Service,
    @Optional() private readonly geocoder?: GoogleGeocodingAdapter,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly demandReconciler?: CorporateDemandReconcilerService,
  ) {}

  async reverseGeocodeAddress(
    latitude: unknown,
    longitude: unknown,
  ) {
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new BadRequestException('A valid latitude and longitude are required');
    }
    if (!this.geocoder) {
      throw new ConflictException('Address lookup is not configured');
    }

    return this.geocoder.reverseGeocode(latitude, longitude);
  }

  async geocodeAddress(address: unknown) {
    if (typeof address !== 'string' || address.trim().length < 3) {
      throw new BadRequestException('Enter at least 3 characters of an address');
    }
    const query = address.trim();
    if (query.length > MAX_ADDRESS_LENGTH) {
      throw new BadRequestException('Address is too long');
    }
    if (!this.geocoder) {
      throw new ConflictException('Address lookup is not configured');
    }

    const result = await this.geocoder.geocode(query);
    if (!result.isRealGeocode) {
      throw new ServiceUnavailableException(
        'Google address lookup is unavailable; try again later',
      );
    }
    return {
      latitude: result.lat,
      longitude: result.lng,
      formattedAddress: result.matchedAddress,
    };
  }

  async autocompleteAddress(input: unknown) {
    if (typeof input !== 'string' || input.trim().length < 2) return [];
    if (!this.geocoder) {
      throw new ConflictException('Address lookup is not configured');
    }
    return this.geocoder.autocomplete(input.trim());
  }

  async placeDetails(placeId: unknown) {
    if (typeof placeId !== 'string' || !placeId.trim()) {
      throw new BadRequestException('A placeId is required');
    }
    if (!this.geocoder) {
      throw new ConflictException('Address lookup is not configured');
    }
    return this.geocoder.placeDetails(placeId.trim());
  }

  // ---------------------------------------------------------------------------
  // EMPLOYEE SELF-SERVICE (/corporate/me/address-requests)
  // ---------------------------------------------------------------------------

  private async resolveEmployee(userId: string) {
    const employee = await this.db.corporateEmployee.findFirst({
      where: {
        userId,
        isActive: true,
        tenant: { status: 'ACTIVE' },
      },
      include: {
        tenant: { select: { id: true, code: true, name: true } },
        office: { select: { id: true, name: true, latitude: true, longitude: true, h3Res8Index: true } },
        locations: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] },
      },
    });
    if (!employee) {
      throw new NotFoundException(`Employee profile not found for user ${userId}`);
    }
    return employee;
  }

  private defaultLocationOf(employee: any) {
    const locations = Array.isArray(employee?.locations) ? employee.locations : [];
    return locations.find((l: any) => l.isDefault) ?? locations[0] ?? null;
  }

  private serialize(request: any) {
    if (!request) return request;
    return {
      id: request.id,
      tenantId: request.tenantId,
      employeeId: request.employeeId,
      status: request.status,
      previousAddress: request.previousAddress,
      proposedAddress: request.proposedAddress,
      landmark: request.landmark ?? null,
      latitude: toNum(request.latitude),
      longitude: toNum(request.longitude),
      h3Res8Index: request.h3Res8Index ?? null,
      reason: request.reason ?? null,
      decidedById: request.decidedById ?? null,
      decidedAt: request.decidedAt ?? null,
      rejectionReason: request.rejectionReason ?? null,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      ...(request.employee
        ? {
            employee: {
              id: request.employee.id,
              employeeCode: request.employee.employeeCode,
              fullName: request.employee.fullName,
              officeId: request.employee.officeId,
              officeName: request.employee.office?.name ?? null,
            },
          }
        : {}),
    };
  }

  private validateSubmission(dto: SubmitAddressRequestDto) {
    const addressText = (dto?.addressText ?? '').trim();
    if (!addressText) {
      throw new BadRequestException('addressText is required');
    }
    if (addressText.length > MAX_ADDRESS_LENGTH) {
      throw new BadRequestException(`addressText must be at most ${MAX_ADDRESS_LENGTH} characters`);
    }
    const landmark = dto?.landmark?.trim() || null;
    const reason = dto?.reason?.trim() || null;
    if (reason && reason.length > MAX_REASON_LENGTH) {
      throw new BadRequestException(`reason must be at most ${MAX_REASON_LENGTH} characters`);
    }
    const hasLat = dto?.latitude !== undefined && dto?.latitude !== null;
    const hasLng = dto?.longitude !== undefined && dto?.longitude !== null;
    if (hasLat !== hasLng) {
      throw new BadRequestException('latitude and longitude must be provided together');
    }
    let latitude: number | null = null;
    let longitude: number | null = null;
    if (hasLat && hasLng) {
      const lat = Number(dto!.latitude);
      const lng = Number(dto!.longitude);
      if (!isValidCoord(lat) || !isValidCoord(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new BadRequestException('latitude/longitude are out of range');
      }
      latitude = lat;
      longitude = lng;
    }
    return { addressText, landmark, reason, latitude, longitude };
  }

  /**
   * POST /corporate/me/address-requests
   * Stores a PENDING request only — the registered address is never modified here.
   */
  async submitAddressRequest(userId: string, dto: SubmitAddressRequestDto) {
    const input = this.validateSubmission(dto);
    const emp = await this.resolveEmployee(userId);
    const current = this.defaultLocationOf(emp);

    let { latitude, longitude } = input;
    if (latitude === null || longitude === null) {
      const geocoded = await this.tryGeocode(input.addressText);
      if (geocoded) {
        latitude = geocoded.lat;
        longitude = geocoded.lng;
      }
    }
    const h3Res8Index =
      latitude !== null && longitude !== null
        ? this.h3Service.latLngToCell(latitude, longitude, 8)
        : null;

    const created = await this.db.corporateAddressRequest.create({
      data: {
        tenantId: emp.tenantId,
        employeeId: emp.id,
        previousAddress: current?.addressText ?? '',
        proposedAddress: input.addressText,
        landmark: input.landmark,
        latitude,
        longitude,
        h3Res8Index,
        reason: input.reason,
        status: 'PENDING',
      },
    });

    await this.audit.log({
      action: 'CORPORATE_ADDRESS_REQUEST_SUBMITTED',
      userId,
      entityId: created.id,
      entityType: 'CORPORATE_ADDRESS_REQUEST',
      metadata: { employeeId: emp.id, tenantId: emp.tenantId },
    });

    if (emp.managerUserId && this.notifications) {
      await this.notifications
        .sendPushToUser(emp.managerUserId, {
          title: 'Address change request',
          body: `${emp.fullName ?? 'An employee'} requested an address change.`,
          type: NotificationType.SYSTEM,
          saveInApp: true,
          actionUrl: '/manager/employees',
          data: { requestId: created.id, employeeId: emp.id },
        })
        .catch((err) => this.logger.warn(`Failed to notify manager of address request: ${err?.message ?? err}`));
    }

    return this.serialize(created);
  }

  /**
   * GET /corporate/me/address-requests
   * The authenticated employee's own request history, newest first.
   */
  async listMyAddressRequests(userId: string) {
    const emp = await this.resolveEmployee(userId);
    const items = await this.db.corporateAddressRequest.findMany({
      where: { employeeId: emp.id, tenantId: emp.tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return items.map((r: any) => this.serialize(r));
  }

  // ---------------------------------------------------------------------------
  // TENANT MANAGEMENT (/corporate/tenants/:id/address-requests)
  // ---------------------------------------------------------------------------

  async listTenantAddressRequests(tenantId: string, query: ListAddressRequestsQuery) {
    const page = Math.max(1, query?.page || 1);
    const limit = Math.min(100, Math.max(1, query?.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = { tenantId };
    const status = query?.status?.trim().toUpperCase();
    if (status) {
      if (!['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
        throw new BadRequestException('status must be one of PENDING, APPROVED, REJECTED');
      }
      where.status = status;
    }
    if (query?.employeeId) where.employeeId = query.employeeId;

    const employeeWhere: Record<string, unknown> = {};
    if (query?.managerUserId) employeeWhere.managerUserId = query.managerUserId;
    const officeScope = query?.officeScope ?? null;
    if (officeScope) {
      if (query?.officeId && !officeScope.includes(query.officeId)) {
        throw new ForbiddenException('Office is outside your corporate office scope');
      }
      employeeWhere.officeId = query?.officeId ? query.officeId : { in: officeScope };
    } else if (query?.officeId) {
      employeeWhere.officeId = query.officeId;
    }
    if (Object.keys(employeeWhere).length > 0) where.employee = employeeWhere;

    const [total, items] = await Promise.all([
      this.db.corporateAddressRequest.count({ where }),
      this.db.corporateAddressRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              officeId: true,
              office: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    return {
      items: items.map((r: any) => this.serialize(r)),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  private async loadRequestForDecision(
    tenantId: string,
    requestId: string,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const request = await this.db.corporateAddressRequest.findFirst({
      where: { id: requestId, tenantId },
      include: {
        employee: {
          include: {
            office: { select: { id: true, name: true, latitude: true, longitude: true, h3Res8Index: true } },
            locations: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] },
          },
        },
      },
    });
    if (!request) {
      throw new NotFoundException(`Address request ${requestId} not found under tenant ${tenantId}`);
    }
    if (officeScope && request.employee?.officeId && !officeScope.includes(request.employee.officeId)) {
      throw new ForbiddenException('Request belongs to an office outside your corporate office scope');
    }
    if (managerUserId && request.employee?.managerUserId !== managerUserId) {
      throw new ForbiddenException('Request belongs to an employee outside your team');
    }
    return request;
  }

  /**
   * PATCH /corporate/tenants/:id/address-requests/:requestId/approve
   * Marks the request APPROVED and rewrites the employee's default pickup
   * location with the proposed address — atomically in one transaction.
   */
  async approveAddressRequest(
    tenantId: string,
    requestId: string,
    actorUserId: string | undefined,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const request = await this.loadRequestForDecision(tenantId, requestId, officeScope, managerUserId);
    if (request.status !== 'PENDING') {
      throw new ConflictException(`Address request is already ${request.status}`);
    }

    const employee = request.employee;
    const current = this.defaultLocationOf(employee);
    const lat = toNum(request.latitude) ?? (current ? toNum(current.latitude) : null);
    const lng = toNum(request.longitude) ?? (current ? toNum(current.longitude) : null);
    const h3Res8Index =
      lat !== null && lng !== null
        ? this.h3Service.latLngToCell(lat, lng, 8)
        : current?.h3Res8Index ?? employee.office?.h3Res8Index ?? null;

    await this.db.$transaction(async (tx: any) => {
      // Conditional update is the concurrency guard: only the first decision wins.
      const claimed = await tx.corporateAddressRequest.updateMany({
        where: { id: requestId, tenantId, status: 'PENDING' },
        data: {
          status: 'APPROVED',
          decidedById: actorUserId ?? null,
          decidedAt: new Date(),
          rejectionReason: null,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Address request is no longer pending');
      }

      const locationData: Record<string, any> = {
        addressText: request.proposedAddress,
        landmark: request.landmark ?? null,
      };
      if (lat !== null && lng !== null) {
        locationData.latitude = lat;
        locationData.longitude = lng;
        locationData.h3Res8Index = h3Res8Index;
      }

      if (current) {
        await tx.corporateEmployeeLocation.update({
          where: { id: current.id },
          data: locationData,
        });
      } else {
        if (lat === null || lng === null || !h3Res8Index) {
          throw new BadRequestException(
            'Cannot approve: no coordinates available for the proposed address and the employee has no existing location',
          );
        }
        await tx.corporateEmployeeLocation.create({
          data: {
            employeeId: employee.id,
            addressText: request.proposedAddress,
            landmark: request.landmark ?? null,
            latitude: lat,
            longitude: lng,
            h3Res8Index,
            isDefault: true,
          },
        });
      }
    });

    const updated = await this.db.corporateAddressRequest.findUnique({ where: { id: requestId } });

    await this.audit.log({
      action: 'CORPORATE_ADDRESS_REQUEST_APPROVED',
      userId: actorUserId,
      entityId: requestId,
      entityType: 'CORPORATE_ADDRESS_REQUEST',
      metadata: { employeeId: employee.id, tenantId },
    });

    await this.notifyRequestEmployee(employee, requestId, true, null);

    if (this.demandReconciler) {
      await this.demandReconciler
        .reconcileEmployeeChange(tenantId, employee.id, {
          reason: 'ADDRESS_APPROVED',
          actorUserId,
          addressChanged: true,
        })
        .catch((err) =>
          this.logger.warn(`Auto-route reconciliation after address approval failed: ${err?.message ?? err}`),
        );
    }

    return this.serialize(updated);
  }

  /**
   * PATCH /corporate/tenants/:id/address-requests/:requestId/reject
   * Marks the request REJECTED with the manager's reason; the registered
   * address is left untouched.
   */
  async rejectAddressRequest(
    tenantId: string,
    requestId: string,
    actorUserId: string | undefined,
    dto: RejectAddressRequestDto | undefined,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const request = await this.loadRequestForDecision(tenantId, requestId, officeScope, managerUserId);
    if (request.status !== 'PENDING') {
      throw new ConflictException(`Address request is already ${request.status}`);
    }

    const reason = (dto?.rejectionReason ?? dto?.reason ?? '').trim() || null;
    if (reason && reason.length > MAX_REASON_LENGTH) {
      throw new BadRequestException(`rejectionReason must be at most ${MAX_REASON_LENGTH} characters`);
    }

    await this.db.$transaction(async (tx: any) => {
      const claimed = await tx.corporateAddressRequest.updateMany({
        where: { id: requestId, tenantId, status: 'PENDING' },
        data: {
          status: 'REJECTED',
          decidedById: actorUserId ?? null,
          decidedAt: new Date(),
          rejectionReason: reason,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Address request is no longer pending');
      }
    });

    const updated = await this.db.corporateAddressRequest.findUnique({ where: { id: requestId } });

    await this.audit.log({
      action: 'CORPORATE_ADDRESS_REQUEST_REJECTED',
      userId: actorUserId,
      entityId: requestId,
      entityType: 'CORPORATE_ADDRESS_REQUEST',
      metadata: { employeeId: request.employeeId, tenantId, rejectionReason: reason },
    });

    await this.notifyRequestEmployee(request.employee, requestId, false, reason);

    return this.serialize(updated);
  }

  private async notifyRequestEmployee(
    employee: { userId?: string | null; fullName?: string | null } | null | undefined,
    requestId: string,
    approved: boolean,
    reason?: string | null,
  ) {
    if (!employee?.userId || !this.notifications) return;
    await this.notifications
      .sendPushToUser(employee.userId, {
        title: approved ? 'Address change approved' : 'Address change rejected',
        body: approved
          ? 'Your address change request was approved.'
          : `Your address change request was rejected${reason ? `: ${reason}` : '.'}`,
        type: NotificationType.SYSTEM,
        saveInApp: true,
        actionUrl: `/address-requests?requestId=${encodeURIComponent(requestId)}`,
        data: {
          kind: 'address-request',
          requestId,
          status: approved ? 'APPROVED' : 'REJECTED',
        },
      })
      .catch((err) => this.logger.warn(`Failed to notify employee of address decision: ${err?.message ?? err}`));
  }

  private async tryGeocode(addressText: string): Promise<{ lat: number; lng: number } | null> {
    if (!this.geocoder) return null;
    try {
      const result = await this.geocoder.geocode(addressText);
      if (result && Number.isFinite(result.lat) && Number.isFinite(result.lng)) {
        return { lat: result.lat, lng: result.lng };
      }
    } catch (error) {
      this.logger.warn(`Geocoding failed for address request, storing without coordinates: ${error}`);
    }
    return null;
  }
}
