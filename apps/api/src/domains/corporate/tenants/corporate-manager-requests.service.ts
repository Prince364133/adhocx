import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { NotificationType, UserRole } from '@adhocx/contracts';
import { AuditService } from '../../../modules/audit/audit.service';
import { DatabaseService } from '../../../database/database.service';
import { NotificationsService } from '../../../modules/notifications/notifications.service';
import { CorporateTenantService } from './corporate-tenant.service';

const REQUEST_STATUSES = ['PENDING', 'PROCESSING', 'APPROVED', 'REJECTED'] as const;

export interface ManualTripRequestInput {
  pickupAddress: string;
  dropoffAddress: string;
  scheduledDate: string;
  scheduledTime: string;
  reason: string;
}

@Injectable()
export class CorporateManagerRequestsService {
  private readonly logger = new Logger(CorporateManagerRequestsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly tenantService: CorporateTenantService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async submitIdUnblockRequest(userId: string) {
    const employee = await this.getEmployeeForRequest(userId, true);
    if (!employee.accessBlockedByNoShows) {
      throw new BadRequestException('An ID unblock request is available only after three consecutive no-shows have blocked access');
    }

    const recentOutcomes = await this.db.corporateRouteStop.findMany({
      where: { employeeId: employee.id, status: { in: ['NO_SHOW', 'BOARDED'] } },
      orderBy: [{ plannedEta: 'desc' }, { id: 'desc' }],
      take: 3,
      select: { status: true },
    });
    if (recentOutcomes.length < 3 || recentOutcomes.some((stop) => stop.status !== 'NO_SHOW')) {
      throw new ConflictException('The employee no longer meets the three-consecutive-no-show ID unblock rule');
    }

    const pending = await this.db.corporateManagerRequest.findFirst({
      where: { employeeId: employee.id, type: 'ID_UNBLOCK', status: 'PENDING' },
      select: { id: true },
    });
    if (pending) throw new ConflictException('An ID unblock request is already awaiting review');

    const request = await this.db.corporateManagerRequest.create({
      data: {
        tenantId: employee.tenantId,
        employeeId: employee.id,
        type: 'ID_UNBLOCK',
        submittedById: userId,
      },
    });
    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_ID_UNBLOCK_REQUESTED',
      userId,
      entityId: request.id,
      entityType: 'CORPORATE_MANAGER_REQUEST',
      metadata: { tenantId: employee.tenantId, employeeId: employee.id },
    });
    await this.notifyEmployeeManager(employee, {
      title: 'ID unblock request',
      body: `${employee.fullName ?? 'An employee'} submitted an ID unblock request.`,
      actionUrl: '/manager/updates-approvals',
      data: { requestId: request.id, type: 'ID_UNBLOCK' },
    });
    return request;
  }

  async submitAddressChangeRequest(userId: string, requestedAddress: string, reason?: string) {
    if (reason != null && typeof reason !== 'string') {
      throw new BadRequestException('The address change reason must be text');
    }
    const trimmedReason = reason?.trim() || null;
    if (trimmedReason && Array.from(trimmedReason).length > 100) {
      throw new BadRequestException('The address change reason must be 100 characters or fewer');
    }

    const employee = await this.getEmployeeForRequest(userId);
    const address = requestedAddress?.trim();
    if (!address) throw new BadRequestException('A new address is required');

    const pending = await this.db.corporateManagerRequest.findFirst({
      where: { employeeId: employee.id, type: 'ADDRESS_CHANGE', status: 'PENDING' },
      select: { id: true },
    });
    if (pending) throw new ConflictException('An address change request is already awaiting review');

    const request = await this.db.corporateManagerRequest.create({
      data: {
        tenantId: employee.tenantId,
        employeeId: employee.id,
        type: 'ADDRESS_CHANGE',
        requestedAddress: address,
        reason: trimmedReason,
        submittedById: userId,
      },
    });
    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_ADDRESS_CHANGE_REQUESTED',
      userId,
      entityId: request.id,
      entityType: 'CORPORATE_MANAGER_REQUEST',
      metadata: { tenantId: employee.tenantId, employeeId: employee.id },
    });
    await this.notifyEmployeeManager(employee, {
      title: 'Address change request',
      body: `${employee.fullName ?? 'An employee'} requested an address change.`,
      actionUrl: '/manager/updates-approvals',
      data: { requestId: request.id, type: 'ADDRESS_CHANGE' },
    });
    return request;
  }

  async getEmployeeRequestSummary(userId: string) {
    const employee = await this.getEmployeeForRequest(userId, true);
    const [stops, idUnblockRequest, addressRequests, manualTripRequests] = await Promise.all([
      this.db.corporateRouteStop.findMany({
        where: { employeeId: employee.id, status: { in: ['NO_SHOW', 'BOARDED'] } },
        orderBy: [{ plannedEta: 'desc' }, { id: 'desc' }],
        take: 100,
        select: { id: true, status: true, plannedEta: true, stopType: true },
      }),
      this.db.corporateManagerRequest.findFirst({
        where: { employeeId: employee.id, type: 'ID_UNBLOCK' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, status: true, createdAt: true, reviewNotes: true },
      }),
      this.db.corporateManagerRequest.findMany({
        where: { employeeId: employee.id, type: 'ADDRESS_CHANGE' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          status: true,
          requestedAddress: true,
          reason: true,
          reviewNotes: true,
          createdAt: true,
          reviewedAt: true,
        },
      }),
      this.db.corporateManagerRequest.findMany({
        where: { employeeId: employee.id, type: 'MANUAL_TRIP' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          status: true,
          pickupAddress: true,
          dropoffAddress: true,
          scheduledDate: true,
          scheduledTime: true,
          reason: true,
          reviewNotes: true,
          createdAt: true,
          reviewedAt: true,
        },
      }),
    ]);

    let consecutiveNoShowCount = 0;
    for (const stop of stops) {
      if (stop.status !== 'NO_SHOW') break;
      consecutiveNoShowCount += 1;
    }

    return {
      consecutiveNoShowCount,
      accessBlocked: employee.accessBlockedByNoShows,
      registeredAddress: employee.locations[0]?.addressText ?? '',
      idUnblockRequest: idUnblockRequest
        ? {
            id: idUnblockRequest.id,
            status: idUnblockRequest.status,
            createdAt: idUnblockRequest.createdAt,
            reviewNotes: idUnblockRequest.reviewNotes,
          }
        : null,
      noShowHistory: stops
        .filter((stop) => stop.status === 'NO_SHOW')
        .map((stop, index, noShows) => ({
          id: stop.id,
          number: noShows.length - index,
          date: stop.plannedEta.toISOString().slice(0, 10),
          time: stop.plannedEta.toISOString().slice(11, 16),
          tripType: stop.stopType,
          tripReference: stop.id,
          status: 'Confirmed',
        })),
      addressRequests: addressRequests.map((request) => ({
        id: request.id,
        status: request.status,
        proposedAddress: request.requestedAddress,
        reason: request.reason,
        remarks: request.reviewNotes,
        requestDate: request.createdAt.toISOString().slice(0, 10),
        decisionDate: request.reviewedAt?.toISOString().slice(0, 10) ?? null,
      })),
      manualTripRequests: manualTripRequests.map((request) => ({
        id: request.id,
        status: request.status,
        pickupAddress: request.pickupAddress,
        dropoffAddress: request.dropoffAddress,
        scheduledDate: request.scheduledDate?.toISOString().slice(0, 10) ?? null,
        scheduledTime: request.scheduledTime,
        reason: request.reason,
        reviewNotes: request.reviewNotes,
        requestDate: request.createdAt.toISOString().slice(0, 10),
        decisionDate: request.reviewedAt?.toISOString().slice(0, 10) ?? null,
      })),
    };
  }

  async submitManualTripRequest(userId: string, input: ManualTripRequestInput) {
    const employee = await this.getEmployeeForRequest(userId);
    const pickupAddress = input?.pickupAddress?.trim();
    const dropoffAddress = input?.dropoffAddress?.trim();
    const reason = input?.reason?.trim();
    const date = input?.scheduledDate;
    const time = input?.scheduledTime;
    if (!pickupAddress || !dropoffAddress || !reason) {
      throw new BadRequestException('Pickup location, drop location, date, time, and reason are required');
    }
    if (!this.isValidDate(date)) throw new BadRequestException('scheduledDate must be a valid YYYY-MM-DD date');
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time ?? '')) {
      throw new BadRequestException('scheduledTime must use 24-hour HH:mm format');
    }

    const request = await this.db.corporateManagerRequest.create({
      data: {
        tenantId: employee.tenantId,
        employeeId: employee.id,
        type: 'MANUAL_TRIP',
        pickupAddress,
        dropoffAddress,
        scheduledDate: new Date(`${date}T00:00:00.000Z`),
        scheduledTime: time,
        reason,
        submittedById: userId,
      },
    });
    await this.audit.log({
      action: 'CORPORATE_MANUAL_TRIP_REQUESTED',
      userId,
      entityId: request.id,
      entityType: 'CORPORATE_MANAGER_REQUEST',
      metadata: { tenantId: employee.tenantId, employeeId: employee.id, scheduledDate: date, scheduledTime: time },
    });
    await this.notifyEmployeeManager(employee, {
      title: 'Manual trip request',
      body: `${employee.fullName ?? 'An employee'} requested a manual trip on ${date} ${time}.`,
      actionUrl: '/manager/updates-approvals',
      data: { requestId: request.id, type: 'MANUAL_TRIP', scheduledDate: date },
    });
    return request;
  }

  async listRequests(
    tenantId: string,
    actorUserId: string,
    actorRole: UserRole,
    status?: string,
    officeScope?: string[] | null,
  ) {
    const managerUserId = await this.managerScope(tenantId, actorUserId, actorRole);
    if (status && !REQUEST_STATUSES.includes(status as (typeof REQUEST_STATUSES)[number])) {
      throw new BadRequestException('status must be PENDING, PROCESSING, APPROVED, or REJECTED');
    }

    return this.db.corporateManagerRequest.findMany({
      where: {
        tenantId,
        ...(status ? { status: status as (typeof REQUEST_STATUSES)[number] } : {}),
        ...(managerUserId
          ? {
              employee: {
                managerUserId,
                ...(Array.isArray(officeScope) ? { officeId: { in: officeScope } } : {}),
              },
            }
          : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            email: true,
            phoneNumber: true,
            managerUserId: true,
            isActive: true,
            accessBlockedByNoShows: true,
            locations: {
              select: { addressText: true, isDefault: true, createdAt: true },
              orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
              take: 1,
            },
            routeStops: {
              where: { status: { in: ['NO_SHOW', 'BOARDED'] } },
              orderBy: [{ plannedEta: 'desc' }, { id: 'desc' }],
              take: 10,
              select: { id: true, status: true, plannedEta: true, stopType: true },
            },
          },
        },
        submittedBy: { select: { id: true, fullName: true, email: true } },
        reviewedBy: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async reviewRequest(
    tenantId: string,
    requestId: string,
    actorUserId: string,
    actorRole: UserRole,
    decision: 'APPROVE' | 'REJECT',
    notes?: string,
    officeScope?: string[] | null,
  ) {
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      throw new BadRequestException('decision must be APPROVE or REJECT');
    }
    const managerUserId = await this.managerScope(tenantId, actorUserId, actorRole);
    const request = await this.db.corporateManagerRequest.findFirst({
      where: {
        id: requestId,
        tenantId,
        ...(managerUserId
          ? {
              employee: {
                managerUserId,
                ...(Array.isArray(officeScope) ? { officeId: { in: officeScope } } : {}),
              },
            }
          : {}),
      },
      include: { employee: true },
    });
    if (!request) throw new NotFoundException('Manager request not found');
    if (request.status !== 'PENDING') throw new ConflictException('This request has already been reviewed');

    const claimed = await this.db.corporateManagerRequest.updateMany({
      where: { id: request.id, tenantId, status: 'PENDING' },
      data: {
        status: 'PROCESSING',
        reviewedById: actorUserId,
        reviewNotes: notes?.trim() || null,
      },
    });
    if (claimed.count !== 1) throw new ConflictException('This request is already being reviewed');

    try {
      if (decision === 'APPROVE') {
        if (request.type === 'ID_UNBLOCK') {
          const unblocked = await this.db.corporateEmployee.updateMany({
            where: {
              id: request.employeeId,
              tenantId,
              isActive: false,
              accessBlockedByNoShows: true,
            },
            data: { isActive: true, accessBlockedByNoShows: false },
          });
          if (unblocked.count !== 1) {
            throw new ConflictException('The employee is no longer blocked by the no-show rule');
          }
        } else if (request.type === 'ADDRESS_CHANGE') {
          if (!request.requestedAddress) throw new ConflictException('The address request has no address to apply');
          await this.tenantService.updateEmployee(
            tenantId,
            request.employeeId,
            { homeAddress: request.requestedAddress },
            actorUserId,
            null,
            managerUserId,
            actorRole,
          );
        }
      }

      const updated = await this.db.corporateManagerRequest.update({
        where: { id: request.id },
        data: {
          status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          reviewedAt: new Date(),
          reviewNotes: notes?.trim() || null,
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, email: true, phoneNumber: true } },
        },
      });
      await this.audit.log({
        action: decision === 'APPROVE' ? 'CORPORATE_MANAGER_REQUEST_APPROVED' : 'CORPORATE_MANAGER_REQUEST_REJECTED',
        userId: actorUserId,
        entityId: request.id,
        entityType: 'CORPORATE_MANAGER_REQUEST',
        metadata: { tenantId, employeeId: request.employeeId, requestType: request.type },
      });
      if (request.employee?.userId && this.notifications) {
        const approved = decision === 'APPROVE';
        await this.notifications
          .sendPushToUser(request.employee.userId, {
            title: approved ? 'Request approved' : 'Request rejected',
            body: approved
              ? `Your ${request.type.toLowerCase().replace(/_/g, ' ')} request was approved.`
              : `Your ${request.type.toLowerCase().replace(/_/g, ' ')} request was rejected${notes?.trim() ? `: ${notes.trim()}` : '.'}`,
            type: NotificationType.SYSTEM,
            saveInApp: true,
            actionUrl: '/dashboard',
            data: { kind: 'manager-request', requestType: request.type, status: updated.status },
          })
          .catch((err) => this.logger.warn(`Failed to notify employee of request decision: ${err?.message ?? err}`));
      }
      return updated;
    } catch (error) {
      await this.db.corporateManagerRequest.updateMany({
        where: { id: request.id, status: 'PROCESSING' },
        data: { status: 'PENDING', reviewedById: null, reviewNotes: null },
      });
      throw error;
    }
  }

  private async getEmployeeForRequest(userId: string, allowNoShowBlocked = false) {
    const employee = await this.db.corporateEmployee.findFirst({
      where: {
        userId,
        tenant: { status: 'ACTIVE' },
        ...(allowNoShowBlocked ? {} : { isActive: true }),
      },
      select: {
        id: true,
        tenantId: true,
        isActive: true,
        accessBlockedByNoShows: true,
        managerUserId: true,
        fullName: true,
        locations: {
          select: { addressText: true },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
          take: 1,
        },
      },
    });
    if (!employee) throw new NotFoundException('An active employee profile was not found for this account');
    return employee;
  }

  private async managerScope(tenantId: string, actorUserId: string, actorRole: UserRole) {
    if (actorRole !== UserRole.CORPORATE_MANAGER) return undefined;
    const manager = await this.db.user.findFirst({
      where: { id: actorUserId, corporateTenantId: tenantId, role: UserRole.CORPORATE_MANAGER },
      select: { id: true },
    });
    if (!manager) throw new ForbiddenException('The signed-in manager does not belong to this corporate tenant');
    return manager.id;
  }

  private async notifyEmployeeManager(
    employee: { id: string; managerUserId?: string | null; fullName?: string | null },
    notification: {
      title: string;
      body: string;
      actionUrl: string;
      data?: Record<string, unknown>;
    },
  ) {
    if (!employee.managerUserId || !this.notifications) return;
    await this.notifications
      .sendPushToUser(employee.managerUserId, {
        title: notification.title,
        body: notification.body,
        type: NotificationType.SYSTEM,
        saveInApp: true,
        actionUrl: notification.actionUrl,
        data: { ...notification.data, employeeId: employee.id },
      })
      .catch((err) => this.logger.warn(`Failed to notify manager: ${err?.message ?? err}`));
  }

  private isValidDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
}
