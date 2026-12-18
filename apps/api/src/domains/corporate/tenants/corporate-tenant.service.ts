import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { DatabaseService } from '../../../database/database.service';
import { RedisService } from '../../../redis/redis.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { NotificationsService } from '../../../modules/notifications/notifications.service';
import { H3Service } from '../../../modules/locations/h3.service';
import { sanitizeRealName } from '../../../common/utils/name.util';
import { assertPhoneAvailable, normalizeIndianPhone, getPhoneVariants } from '../../../common/utils/uniqueness.util';
import {
  generateDefaultPassword,
  hashPassword,
} from '../../../common/utils/password.util';
import { calculateTierMaxSeats } from '../../../modules/pricing/pricing.service';
import {
  CreateCorporateTenantDto,
  UpdateCorporateTenantDto,
  UpdateCorporateTenantProfileDto,
  CreateCorporateOfficeDto,
  UpdateCorporateOfficeDto,
  CreateCorporateEmployeeDto,
  UpdateCorporateEmployeeDto,
  CreateEmployeeLocationDto,
  CorporateGender,
  CorporateTenantStatus,
  UserRole,
} from '@adhocx/contracts';
import { CorporateRole, isCorporateRole, userRoleForCorporateRole } from './corporate-permissions';
import { GoogleGeocodingAdapter } from '../routing/google-geocoding.adapter';
import { CorporateDemandReconcilerService } from '../scheduling/corporate-demand-reconciler.service';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generateEmployeeTemporaryPassword(): string {
  return crypto.randomInt(1_000_000_000, 10_000_000_000).toString();
}

type EmployeeCredentialEmailStatus = 'SENT' | 'DELIVERY_FAILED' | 'EXISTING_ACCOUNT' | 'UNAVAILABLE';

@Injectable()
export class CorporateTenantService {
  private readonly logger = new Logger(CorporateTenantService.name);

  // Fallback Hyderabad coordinates for pilot geocoding when external API is unreachable

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly h3Service: H3Service,
    @Optional() private readonly geocoder?: GoogleGeocodingAdapter,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly demandReconciler?: CorporateDemandReconcilerService,
  ) {}

  // ---------------------------------------------------------------------------
  // TENANT MANAGEMENT
  // ---------------------------------------------------------------------------

  async createTenant(dto: CreateCorporateTenantDto, actorUserId?: string) {
    if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(dto.code?.trim().toUpperCase() ?? '')) {
      throw new BadRequestException('Company code must contain 1-32 letters, numbers, hyphens, or underscores');
    }
    if (!dto.name?.trim() || !dto.legalEntityName?.trim()) {
      throw new BadRequestException('Company name and legal business name are required');
    }
    const profile = this.validateTenantProfile(dto);
    let portalAdmin: { fullName: string; email: string; phone: string; passwordHash?: string } | undefined;

    if (dto.createPortalAdmin) {
      const fullName = sanitizeRealName(dto.primaryContactName);
      const email = dto.primaryContactEmail?.trim().toLowerCase();
      const phone = normalizeIndianPhone(dto.primaryContactPhone);
      const rawPassword = dto.portalAdminPassword?.trim() ?? '';
      if (!fullName) {
        throw new BadRequestException('A valid primary contact name is required to create the Corporate Super Admin account');
      }
      if (!email || !EMAIL_PATTERN.test(email)) {
        throw new BadRequestException('A valid primary contact email is required to create the Corporate Super Admin account');
      }
      if (!phone || phone.replace(/\D/g, '').length < 10) {
        throw new BadRequestException('A valid primary contact phone number is required to create the Corporate Super Admin account');
      }
      if (rawPassword && rawPassword.length < 8) {
        throw new BadRequestException('Corporate portal password must be at least 8 characters');
      }
      const passwordHash = rawPassword ? await hashPassword(rawPassword) : undefined;
      portalAdmin = { fullName, email, phone, passwordHash };
    }

    const created = await this.db.$transaction(async (tx) => {
      const existing = await tx.corporateTenant.findUnique({
        where: { code: dto.code.trim().toUpperCase() },
      });
      if (existing) {
        throw new ConflictException(`Corporate tenant with code '${dto.code}' already exists`);
      }

      const tenant = await tx.corporateTenant.create({
        data: {
          code: dto.code.trim().toUpperCase(),
          name: dto.name.trim(),
          legalEntityName: dto.legalEntityName.trim(),
          gstin: dto.gstin?.trim() || null,
          ...profile,
          status: 'ACTIVE',
        },
      });

      if (typeof (tx as any).corporateTenantPolicy?.create === 'function') {
        const vehicleTiers = typeof (tx as any).vehiclePricingTier?.findMany === 'function'
          ? await (tx as any).vehiclePricingTier.findMany({
              where: { isActive: true },
              select: { vehicleType: true, seatingCapacity: true },
            })
          : [];
        const maxActiveCapacity = vehicleTiers.length > 0
          ? Math.max(...vehicleTiers.map((tier: any) => calculateTierMaxSeats(tier.vehicleType, tier.seatingCapacity)))
          : 6;
        await tx.corporateTenantPolicy.create({
          data: {
            tenantId: tenant.id,
            version: 1,
            effectiveFrom: new Date(),
            createdById: actorUserId ?? null,
            defaultVehicleCategory: 'ALL',
            defaultCapacity: Math.min(6, maxActiveCapacity),
          },
        });
      }

      let portalUser;
      if (portalAdmin) {
        await assertPhoneAvailable(tx, portalAdmin.phone);
        const existingEmail = await tx.user.findFirst({
          where: { email: { equals: portalAdmin.email, mode: 'insensitive' } },
          select: { id: true },
        });
        if (existingEmail) {
          throw new ConflictException('This primary contact email is already registered to another account');
        }

        const corporateRole = CorporateRole.CORP_SUPER_ADMIN;
        portalUser = await tx.user.create({
          data: {
            fullName: portalAdmin.fullName,
            email: portalAdmin.email,
            phone: portalAdmin.phone,
            ...(portalAdmin.passwordHash ? { passwordHash: portalAdmin.passwordHash } : {}),
            role: userRoleForCorporateRole(corporateRole) as any,
            corporateRole: corporateRole as any,
            corporateTenantId: tenant.id,
            corporateOfficeIds: [],
            status: 'ACTIVE',
          },
        });
      }

      return { tenant, portalUser };
    }).catch((error: any) => {
      if (error?.code === 'P2002') {
        throw new ConflictException('A company or primary contact account with these details already exists');
      }
      throw error;
    });

    const { tenant } = created;
    let portalUser = created.portalUser;

    this.logger.log(
      `Created corporate tenant ${tenant.name} (${tenant.code})${portalUser ? ' with Corporate Super Admin access' : ''}`,
    );

    // 1. Provision or link initial Corporate Portal admin user using company phone number (if not already created above)
    const contactPhone = dto.primaryContactPhone?.trim() || null;
    const normalizedPhone = contactPhone ? normalizeIndianPhone(contactPhone) : undefined;
    if (!portalUser && normalizedPhone) {
      try {
        const variants = getPhoneVariants(normalizedPhone);
        const existingUser = await this.db.user.findFirst({
          where: {
            phone: { in: variants.length > 0 ? variants : [normalizedPhone] },
          },
          include: { driver: { select: { id: true } }, vendor: { select: { id: true } } },
        });

        if (existingUser) {
          const protectedRoles: string[] = [
            UserRole.ADMIN, UserRole.OPS, UserRole.DRIVER, UserRole.VENDOR, UserRole.EMPLOYEE, UserRole.CORPORATE_MANAGER,
          ];
          const alreadyOtherTenant = existingUser.corporateTenantId && existingUser.corporateTenantId !== tenant.id;
          if (protectedRoles.includes(existingUser.role) || existingUser.driver || existingUser.vendor || alreadyOtherTenant) {
            this.logger.warn(
              `Company phone ${normalizedPhone} belongs to existing ${existingUser.role} account ${existingUser.id}; not converting it to a corporate admin for ${tenant.name}`,
            );
          } else {
            portalUser = await this.db.user.update({
              where: { id: existingUser.id },
              data: {
                corporateTenantId: tenant.id,
                role: UserRole.CORPORATE_ADMIN,
                corporateRole: CorporateRole.CORP_SUPER_ADMIN,
                corporateOfficeIds: [],
                status: 'ACTIVE',
                ...(existingUser.fullName ? {} : { fullName: dto.primaryContactName?.trim() || `${tenant.name} Admin` }),
                ...(existingUser.email ? {} : { email: dto.primaryContactEmail?.trim().toLowerCase() || undefined }),
              },
            });
            this.logger.log(`Linked existing user ${existingUser.id} (${normalizedPhone}) to tenant ${tenant.name} as CORP_SUPER_ADMIN`);
          }
        } else {
          portalUser = await this.db.user.create({
            data: {
              phone: normalizedPhone,
              email: dto.primaryContactEmail?.trim().toLowerCase() || undefined,
              fullName: dto.primaryContactName?.trim() || `${tenant.name} Admin`,
              role: UserRole.CORPORATE_ADMIN,
              corporateRole: CorporateRole.CORP_SUPER_ADMIN,
              corporateTenantId: tenant.id,
              corporateOfficeIds: [],
              status: 'ACTIVE',
            },
          });
          this.logger.log(`Provisioned corporate admin user ${portalUser.id} (${normalizedPhone}) for tenant ${tenant.name}`);
        }
      } catch (userErr: any) {
        this.logger.warn(`Could not provision corporate admin user for tenant ${tenant.code}: ${userErr.message}`);
      }
    }

    // 2. Ensure initial primary campus/office exists for corporate operations
    let hqOfficeCreated = false;
    let hqOfficeWarning: string | undefined;
    try {
      const officeAddress =
        dto.registeredAddress?.trim() ||
        (dto.city ? `${dto.city.trim()}${dto.state ? `, ${dto.state.trim()}` : ''}` : `${tenant.name} Headquarters`);
      const officeCode = `${tenant.code}-HQ`.slice(0, 32);
      let lat = dto.officeLatitude !== undefined ? Number(dto.officeLatitude) : NaN;
      let lng = dto.officeLongitude !== undefined ? Number(dto.officeLongitude) : NaN;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        const geocodeQuery = [dto.registeredAddress, dto.city, dto.state, dto.pinCode, dto.country || 'India']
          .map((part) => part?.trim())
          .filter(Boolean)
          .join(', ');
        const hq = await this.geocodeStrict(geocodeQuery);
        lat = hq.latitude;
        lng = hq.longitude;
      }
      const h3Res8 = this.h3Service.latLngToCell(lat, lng, 8);
      await this.db.corporateOffice.create({
        data: {
          tenantId: tenant.id,
          code: officeCode,
          name: dto.officeName?.trim() || `${tenant.name} HQ`,
          addressText: officeAddress,
          city: dto.city?.trim() || null,
          state: dto.state?.trim() || null,
          pinCode: dto.pinCode?.trim() || null,
          country: dto.country?.trim() || 'India',
          contactName: dto.primaryContactName?.trim() || null,
          contactEmail: dto.primaryContactEmail?.trim() || null,
          contactPhone: normalizedPhone || null,
          latitude: lat,
          longitude: lng,
          h3Res8Index: h3Res8,
          isActive: true,
        },
      });
      hqOfficeCreated = true;
      this.logger.log(`Provisioned primary office ${officeCode} for tenant ${tenant.name}`);
    } catch (officeErr: any) {
      hqOfficeWarning = `Primary HQ office could not be auto-geocoded (${officeErr.message}). Please add office coordinates under Offices before committing routes.`;
      this.logger.warn(`Could not create initial primary office for tenant ${tenant.code}: ${officeErr.message}`);
    }

    await this.audit.log({
      action: 'CORPORATE_TENANT_CREATED',
      userId: actorUserId,
      entityId: tenant.id,
      entityType: 'CORPORATE_TENANT',
      metadata: { code: tenant.code, name: tenant.name, hqOfficeCreated },
    });

    if (portalUser) {
      await this.audit.log({
        action: 'CORPORATE_USER_INVITED',
        userId: actorUserId,
        actorRole: UserRole.ADMIN,
        entityId: portalUser.id,
        entityType: 'USER',
        metadata: {
          tenantId: tenant.id,
          corporateRole: CorporateRole.CORP_SUPER_ADMIN,
          autoProvisionedFromPrimaryContact: true,
        },
      });
    }

    return {
      ...tenant,
      hqOfficeCreated,
      ...(hqOfficeWarning ? { hqOfficeWarning } : {}),
      ...(portalUser
        ? {
            portalAccess: {
              created: true,
              corporateRole: CorporateRole.CORP_SUPER_ADMIN,
              loginMethod: 'SMS_OTP' as const,
            },
          }
        : {}),
    };
  }

  async listTenants(query?: {
    search?: string;
    status?: CorporateTenantStatus | string;
    page?: number;
    limit?: number;
    minimal?: boolean;
  }) {
    const page = Math.max(1, query?.page || 1);
    const limit = Math.min(100, Math.max(1, query?.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query?.status) {
      const normalizedStatus = String(query.status).trim().toUpperCase();
      where.status = normalizedStatus === 'INACTIVE' ? 'TERMINATED' : normalizedStatus;
    }
    if (query?.search) {
      const s = query.search.trim();
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { code: { contains: s, mode: 'insensitive' } },
        { legalEntityName: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [total, rawItems] = await Promise.all([
      this.db.corporateTenant.count({ where }),
      this.db.corporateTenant.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          offices: {
            orderBy: { createdAt: 'asc' },
            take: 10,
            select: {
              id: true,
              code: true,
              name: true,
              addressText: true,
              latitude: true,
              longitude: true,
            },
          },
          policies: {
            where: { effectiveFrom: { lte: new Date() } },
            orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
            take: 1,
          },
          users: {
            where: { role: { in: ['CORPORATE_ADMIN', 'CORPORATE_MANAGER'] as any } },
            orderBy: { createdAt: 'asc' },
            take: 5,
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              corporateRole: true,
              status: true,
            },
          },
          _count: {
            select: {
              offices: true,
              employees: true,
              routes: true,
            },
          },
        },
      }),
    ]);

    const tenantIds = rawItems.map((t: any) => t.id);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000);
    const liveRoutes =
      !query?.minimal && tenantIds.length > 0 && typeof (this.db as any).corporateRoute?.findMany === 'function'
        ? await this.db.corporateRoute.findMany({
            where: {
              tenantId: { in: tenantIds },
              shiftDate: { gte: thirtyDaysAgo },
            },
            select: {
              tenantId: true,
              status: true,
              driverId: true,
              assignedPassengerCount: true,
              targetOfficeArrivalTime: true,
              updatedAt: true,
            },
          })
        : [];

    const statsByTenant = new Map<
      string,
      {
        activeCabsCount: number;
        inTransitCount: number;
        inTransitPassengersCount: number;
        delayedCount: number;
        unassignedCount: number;
        completedCount: number;
        onTimeCompletedCount: number;
      }
    >();

    const now = Date.now();
    for (const r of liveRoutes) {
      const bucket = statsByTenant.get(r.tenantId) ?? {
        activeCabsCount: 0,
        inTransitCount: 0,
        inTransitPassengersCount: 0,
        delayedCount: 0,
        unassignedCount: 0,
        completedCount: 0,
        onTimeCompletedCount: 0,
      };
      const status = String(r.status);
      if (['PLANNED', 'DISPATCHING', 'ASSIGNED', 'IN_TRANSIT'].includes(status)) {
        bucket.activeCabsCount += 1;
      }
      if (status === 'IN_TRANSIT') {
        bucket.inTransitCount += 1;
        bucket.inTransitPassengersCount += Number((r as any).assignedPassengerCount ?? 0);
        if (r.targetOfficeArrivalTime && new Date(r.targetOfficeArrivalTime).getTime() + 10 * 60_000 < now) {
          bucket.delayedCount += 1;
        }
      }
      if ((status === 'PLANNED' || status === 'DISPATCHING') && !r.driverId) {
        bucket.unassignedCount += 1;
      }
      if (status === 'COMPLETED') {
        bucket.completedCount += 1;
        if (
          !r.targetOfficeArrivalTime ||
          !r.updatedAt ||
          new Date(r.updatedAt).getTime() <= new Date(r.targetOfficeArrivalTime).getTime() + 10 * 60_000
        ) {
          bucket.onTimeCompletedCount += 1;
        }
      }
      statsByTenant.set(r.tenantId, bucket);
    }

    const items = rawItems.map((tenant: any) => {
      const s = statsByTenant.get(tenant.id);
      const onTimePunctualityPct =
        s && s.completedCount > 0 ? Math.round((s.onTimeCompletedCount / s.completedCount) * 1000) / 10 : null;
      return {
        ...tenant,
        activeCabsCount: s?.activeCabsCount ?? 0,
        inTransitCount: s?.inTransitCount ?? 0,
        inTransitPassengersCount: s?.inTransitPassengersCount ?? 0,
        delayedCount: s?.delayedCount ?? 0,
        unassignedCount: s?.unassignedCount ?? 0,
        onTimePunctualityPct,
        offices: (tenant.offices ?? []).map((o: any) => ({
          ...o,
          latitude: Number(o.latitude),
          longitude: Number(o.longitude),
        })),
      };
    });

    return {
      items,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getTenantById(tenantId: string) {
    try {
      const tenant: any = await this.db.corporateTenant.findUnique({
        where: { id: tenantId },
        include: {
          offices: { orderBy: { createdAt: 'asc' } },
          policies: {
            orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
            take: 1,
          },
          users: {
            where: { role: { in: ['CORPORATE_ADMIN', 'CORPORATE_MANAGER'] as any } },
            orderBy: { createdAt: 'asc' },
            take: 10,
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              corporateRole: true,
              status: true,
            },
          },
          _count: {
            select: {
              employees: true,
              routes: true,
              rosters: true,
              invoices: true,
            },
          },
        },
      });

      if (!tenant) {
        throw new NotFoundException(`Corporate tenant ${tenantId} not found`);
      }

      return {
        ...tenant,
        offices: (tenant.offices ?? []).map((o: any) => ({
          ...o,
          latitude: Number(o.latitude || 0),
          longitude: Number(o.longitude || 0),
        })),
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      this.logger.error(`Failed to fetch tenant ${tenantId}: ${error instanceof Error ? error.message : String(error)}`);
      throw new ServiceUnavailableException('Unable to load organization information. Please try again.');
    }
  }

  async updateTenant(tenantId: string, dto: UpdateCorporateTenantDto, actorUserId?: string) {
    const tenant = await this.getTenantById(tenantId);

    const normalizedStatus =
      dto.status !== undefined
        ? String(dto.status).trim().toUpperCase() === 'INACTIVE'
          ? 'TERMINATED'
          : dto.status
        : undefined;

    const updated = await this.db.corporateTenant.update({
      where: { id: tenantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.legalEntityName !== undefined ? { legalEntityName: dto.legalEntityName.trim() } : {}),
        ...this.validateTenantProfile(dto),
        ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl?.trim() || null } : {}),
        ...(normalizedStatus !== undefined ? { status: normalizedStatus as any } : {}),
      },
    });

    await this.audit.log({
      action: 'CORPORATE_TENANT_UPDATED',
      userId: actorUserId,
      entityId: tenant.id,
      entityType: 'CORPORATE_TENANT',
      metadata: { updates: dto },
    });

    return updated;
  }

  /**
   * Permanently delete a corporate tenant and all operational child records + tenant-only
   * user accounts from the database. Preserves immutable billing integrity by blocking
   * deletion when issued credit notes or batched driver payouts already exist.
   */
  async deleteTenant(tenantId: string, actorUserId?: string) {
    const tenant: any = await this.db.corporateTenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, code: true },
    });
    if (!tenant) {
      throw new NotFoundException(`Corporate tenant ${tenantId} not found`);
    }

    const dbAny = this.db as any;
    const [creditNoteCount, batchedEarningCount] = await Promise.all([
      dbAny.corporateCreditNote?.count
        ? dbAny.corporateCreditNote.count({ where: { tenantId } })
        : Promise.resolve(0),
      dbAny.corporateDriverEarning?.count
        ? dbAny.corporateDriverEarning.count({
            where: {
              route: { tenantId },
              payoutBatchId: { not: null },
            },
          })
        : Promise.resolve(0),
    ]);

    if (creditNoteCount > 0 || batchedEarningCount > 0) {
      throw new ConflictException(
        'Cannot permanently delete company because immutable credit notes or settled driver payout batches exist. Change company status to Terminated instead.',
      );
    }

    const result = await this.db.$transaction(async (tx: any) => {
      const del = async (model: string, where: Record<string, unknown>) => {
        if (tx[model]?.deleteMany) {
          await tx[model].deleteMany({ where });
        }
      };

      await del('corporateInvoiceDispute', { tenantId });
      await del('corporateInvoiceLine', { invoice: { tenantId } });
      await del('corporateInvoice', { tenantId });
      await del('corporateDriverEarning', { route: { tenantId } });
      await del('corporateDriverOffer', { tenantId });
      await del('corporateTripFeedback', { tenantId });
      await del('corporateSosAlert', { tenantId });
      await del('corporateRouteStop', { route: { tenantId } });
      await del('corporateTransportRequest', { tenantId });
      await del('corporateRosterEntry', { roster: { tenantId } });
      await del('corporateRoster', { tenantId });
      await del('corporateRoute', { tenantId });
      await del('corporateSupportTicket', { tenantId });
      await del('corporateEmployee', { tenantId });
      await del('corporateTransportZone', { tenantId });
      await del('corporateOffice', { tenantId });

      const tenantUsers: any[] = tx.user?.findMany
        ? await tx.user.findMany({
            where: { corporateTenantId: tenantId },
            select: {
              id: true,
              role: true,
              driver: { select: { id: true } },
              vendor: { select: { id: true } },
            },
          })
        : [];

      const pureUserIds = tenantUsers
        .filter((u) => String(u.role).toUpperCase() !== UserRole.ADMIN && !u.driver && !u.vendor)
        .map((u) => u.id);
      const detachedUserIds = tenantUsers
        .filter((u) => !pureUserIds.includes(u.id))
        .map((u) => u.id);

      if (detachedUserIds.length > 0 && tx.user?.updateMany) {
        await tx.user.updateMany({
          where: { id: { in: detachedUserIds } },
          data: {
            corporateTenantId: null,
            corporateRole: null,
            corporateOfficeIds: [],
          },
        });
      }

      if (pureUserIds.length > 0 && tx.user?.deleteMany) {
        await tx.user.deleteMany({
          where: { id: { in: pureUserIds } },
        });
      }

      await tx.corporateTenant.delete({ where: { id: tenantId } });

      return {
        allUserIds: tenantUsers.map((u) => u.id),
        deletedUsersCount: pureUserIds.length,
        detachedUsersCount: detachedUserIds.length,
      };
    });

    if (typeof this.redis?.revokeUserSessions === 'function') {
      await Promise.all(
        result.allUserIds.map((uid: string) =>
          this.redis!.revokeUserSessions(uid).catch(() => undefined),
        ),
      );
    }

    await this.audit.log({
      action: 'CORPORATE_TENANT_DELETED',
      userId: actorUserId,
      entityId: tenantId,
      entityType: 'CORPORATE_TENANT',
      metadata: {
        code: tenant.code,
        name: tenant.name,
        deletedUsersCount: result.deletedUsersCount,
        detachedUsersCount: result.detachedUsersCount,
      },
    });

    this.logger.log(
      `Corporate tenant "${tenant.name}" (${tenant.code}) permanently deleted from DB by ${actorUserId || 'SYSTEM'} (${result.deletedUsersCount} users deleted)`,
    );
    return {
      success: true,
      id: tenantId,
      deletedUsers: result.deletedUsersCount,
      message: `Company "${tenant.name}" permanently deleted from database.`,
    };
  }

  async updateTenantProfile(
    tenantId: string,
    dto: UpdateCorporateTenantProfileDto,
    actorUserId?: string,
  ) {
    await this.getTenantById(tenantId);
    const name = dto.name.trim();
    const legalEntityName = dto.legalEntityName.trim();
    if (!name || !legalEntityName) {
      throw new BadRequestException('Organization name and legal business name are required');
    }
    const gstin = dto.gstin?.trim().toUpperCase() || null;
    const cin = dto.cin?.trim().toUpperCase() || null;
    const email = dto.primaryContactEmail?.trim() || null;
    const website = dto.website?.trim() || null;
    const phone = dto.primaryContactPhone?.trim() || null;
    const logoUrl = dto.logoUrl?.trim() || null;
    if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin)) {
      throw new BadRequestException('GSTIN must be a valid 15-character registration number');
    }
    if (cin && !/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(cin)) {
      throw new BadRequestException('CIN must be a valid 21-character registration number');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Primary contact email must be valid');
    }
    if (phone && phone.replace(/\D/g, '').length < 10) {
      throw new BadRequestException('Primary contact phone must contain at least 10 digits');
    }
    for (const [label, url] of [['Company website', website], ['Company logo URL', logoUrl]] as const) {
      if (!url) continue;
      try {
        const parsedUrl = new URL(url);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          throw new Error('Unsupported protocol');
        }
      } catch {
        throw new BadRequestException(`${label} must be a valid HTTP or HTTPS URL`);
      }
    }
    if (dto.billingSameAsRegistered === false && !dto.billingAddress?.trim()) {
      throw new BadRequestException('Billing address is required when it differs from the registered address');
    }

    const updated = await this.db.corporateTenant.update({
      where: { id: tenantId },
      data: {
        name,
        legalEntityName,
        gstin: dto.gstin === undefined ? undefined : gstin,
        industry: dto.industry === undefined ? undefined : dto.industry?.trim() || null,
        website: dto.website === undefined ? undefined : website,
        logoUrl: dto.logoUrl === undefined ? undefined : logoUrl,
        registeredAddress: dto.registeredAddress === undefined ? undefined : dto.registeredAddress?.trim() || null,
        city: dto.city === undefined ? undefined : dto.city?.trim() || null,
        state: dto.state === undefined ? undefined : dto.state?.trim() || null,
        pinCode: dto.pinCode === undefined ? undefined : dto.pinCode?.trim() || null,
        country: dto.country === undefined ? undefined : dto.country?.trim() || null,
        primaryContactName: dto.primaryContactName === undefined ? undefined : dto.primaryContactName?.trim() || null,
        primaryContactEmail: dto.primaryContactEmail === undefined ? undefined : email,
        primaryContactPhone: dto.primaryContactPhone === undefined ? undefined : phone,
        cin: dto.cin === undefined ? undefined : cin,
        registeredBusinessAddress:
          dto.registeredBusinessAddress === undefined ? undefined : dto.registeredBusinessAddress?.trim() || null,
        billingAddress:
          dto.billingSameAsRegistered === true
            ? null
            : dto.billingAddress === undefined
              ? undefined
              : dto.billingAddress?.trim() || null,
        billingSameAsRegistered: dto.billingSameAsRegistered,
      },
    });

    await this.audit.log({
      action: 'CORPORATE_TENANT_PROFILE_UPDATED',
      userId: actorUserId,
      entityId: updated.id,
      entityType: 'CORPORATE_TENANT',
      metadata: { tenantId: updated.id },
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // OFFICE CAMPUS MANAGEMENT
  // ---------------------------------------------------------------------------

  async createOffice(tenantId: string, dto: CreateCorporateOfficeDto, actorUserId?: string) {
    await this.getTenantById(tenantId);
    this.validateOfficeContact(dto);
    if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(dto.code?.trim().toUpperCase() ?? '')) {
      throw new BadRequestException('Office code must contain 1-32 letters, numbers, hyphens, or underscores');
    }
    if (!dto.name?.trim() || !dto.addressText?.trim()) {
      throw new BadRequestException('Office name and address are required');
    }

    const lat = Number(dto.latitude);
    const lng = Number(dto.longitude);

    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new BadRequestException('Invalid geographic coordinates provided for office');
    }

    // Compute H3 Resolution 8 index for office spatial matching
    const h3Res8Index = this.h3Service.latLngToCell(lat, lng, 8);

    const office = await this.db.corporateOffice.create({
      data: {
        tenantId,
        code: dto.code.trim().toUpperCase(),
        name: dto.name.trim(),
        addressText: dto.addressText.trim(),
        city: dto.city?.trim() || null,
        state: dto.state?.trim() || null,
        pinCode: dto.pinCode?.trim() || null,
        country: dto.country?.trim() || null,
        contactName: dto.contactName?.trim() || null,
        contactEmail: dto.contactEmail?.trim().toLowerCase() || null,
        contactPhone: dto.contactPhone?.trim() || null,
        isActive: dto.isActive ?? true,
        latitude: lat,
        longitude: lng,
        h3Res8Index,
      },
    });

    await this.audit.log({
      action: 'CORPORATE_OFFICE_CREATED',
      userId: actorUserId,
      entityId: office.id,
      entityType: 'CORPORATE_OFFICE',
      metadata: { tenantId, code: office.code, h3Res8Index },
    });

    return office;
  }

  async listOffices(tenantId: string, officeScope?: string[] | null, includeInactive = false) {
    try {
      await this.getTenantById(tenantId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      this.logger.warn(`Tenant validation failed for office list, proceeding: ${error instanceof Error ? error.message : String(error)}`);
    }

    return this.db.corporateOffice.findMany({
      where: {
        tenantId,
        ...(officeScope ? { id: { in: officeScope } } : {}),
        ...(!includeInactive ? { isActive: true } : {}),
      },
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            employees: true,
            routes: true,
          },
        },
      },
    });
  }

  async updateOffice(
    tenantId: string,
    officeId: string,
    dto: UpdateCorporateOfficeDto,
    actorUserId?: string,
  ) {
    const office = await this.getOfficeById(tenantId, officeId);
    this.validateOfficeContact(dto);
    if (dto.code !== undefined && !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(dto.code.trim().toUpperCase())) {
      throw new BadRequestException('Office code must contain 1-32 letters, numbers, hyphens, or underscores');
    }
    if (dto.name !== undefined && !dto.name.trim()) {
      throw new BadRequestException('Office name is required');
    }
    if (dto.addressText !== undefined && !dto.addressText.trim()) {
      throw new BadRequestException('Office address is required');
    }
    const hasLatitude = dto.latitude !== undefined;
    const hasLongitude = dto.longitude !== undefined;
    if (hasLatitude !== hasLongitude) {
      throw new BadRequestException('latitude and longitude must be updated together');
    }

    let coordinates: { latitude?: number; longitude?: number; h3Res8Index?: string } = {};
    if (hasLatitude && hasLongitude) {
      const latitude = Number(dto.latitude);
      const longitude = Number(dto.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        throw new BadRequestException('Invalid geographic coordinates provided for office');
      }
      coordinates = {
        latitude,
        longitude,
        h3Res8Index: this.h3Service.latLngToCell(latitude, longitude, 8),
      };
    }

    if (dto.isActive === false && office.isActive) {
      const [activeRoute, pendingRoster] = await Promise.all([
        this.db.corporateRoute.findFirst({
          where: {
            tenantId,
            officeId,
            status: { in: ['PLANNED', 'DISPATCHING', 'ASSIGNED', 'IN_TRANSIT'] },
          },
          select: { id: true },
        }),
        this.db.corporateRoster.findFirst({
          where: {
            tenantId,
            officeId,
            status: { in: ['DRAFT', 'APPROVED', 'PUBLISHED'] },
            rosterDate: { gte: new Date(new Date().toISOString().slice(0, 10)) },
          },
          select: { id: true },
        }),
      ]);
      if (activeRoute || pendingRoster) {
        throw new BadRequestException('Reassign or cancel active routes and future rosters before deactivating this office');
      }
    }

    const updated = await this.db.corporateOffice.update({
      where: { id: officeId },
      data: {
        ...(dto.code !== undefined ? { code: dto.code.trim().toUpperCase() } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.addressText !== undefined ? { addressText: dto.addressText.trim() } : {}),
        ...(dto.city !== undefined ? { city: dto.city.trim() || null } : {}),
        ...(dto.state !== undefined ? { state: dto.state.trim() || null } : {}),
        ...(dto.pinCode !== undefined ? { pinCode: dto.pinCode.trim() || null } : {}),
        ...(dto.country !== undefined ? { country: dto.country.trim() || null } : {}),
        ...(dto.contactName !== undefined ? { contactName: dto.contactName.trim() || null } : {}),
        ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail.trim().toLowerCase() || null } : {}),
        ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone.trim() || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...coordinates,
      },
    });

    await this.audit.log({
      action: dto.isActive === false ? 'CORPORATE_OFFICE_DEACTIVATED' : 'CORPORATE_OFFICE_UPDATED',
      userId: actorUserId,
      entityId: officeId,
      entityType: 'CORPORATE_OFFICE',
      metadata: { tenantId, updates: dto },
    });

    const coordsChanged =
      coordinates.latitude !== undefined &&
      coordinates.longitude !== undefined &&
      (Number(office.latitude) !== coordinates.latitude ||
        Number(office.longitude) !== coordinates.longitude);

    if (coordsChanged && this.demandReconciler) {
      await this.demandReconciler
        .reconcileOfficeCoordinatesChange(tenantId, officeId, {
          latitude: coordinates.latitude!,
          longitude: coordinates.longitude!,
          h3Res8Index: coordinates.h3Res8Index,
          actorUserId,
        })
        .catch((err) =>
          this.logger.warn(
            `Failed to rebuild PLANNED routes after office ${officeId} coordinates update: ${err?.message ?? err}`,
          ),
        );
    }

    return updated;
  }

  async getOfficeById(tenantId: string, officeId: string) {
    const office = await this.db.corporateOffice.findFirst({
      where: { id: officeId, tenantId },
      include: {
        tenant: true,
        _count: {
          select: { employees: true, routes: true },
        },
      },
    });

    if (!office) {
      throw new NotFoundException(`Office ${officeId} not found for tenant ${tenantId}`);
    }

    return office;
  }

  // ---------------------------------------------------------------------------
  // EMPLOYEE MANAGEMENT & GEOCODING
  // ---------------------------------------------------------------------------

  async createEmployee(
    tenantId: string,
    dto: CreateCorporateEmployeeDto,
    actorUserId?: string,
    actorRole?: UserRole,
  ) {
    await this.getTenantById(tenantId);
    if (
      dto.temporaryPassword !== undefined &&
      (typeof dto.temporaryPassword !== 'string' ||
        dto.temporaryPassword.length < 10 ||
        dto.temporaryPassword.length > 100)
    ) {
      throw new BadRequestException('temporaryPassword must be between 10 and 100 characters');
    }

    const isManager = actorRole === UserRole.CORPORATE_MANAGER;
    let officeId = dto.officeId;
    let managerUserId = dto.managerUserId ?? null;
    if (isManager) {
      if (!actorUserId) throw new ForbiddenException('A signed-in manager is required to add an employee');
      const manager = await this.db.user.findFirst({
        where: { id: actorUserId, corporateTenantId: tenantId, role: UserRole.CORPORATE_MANAGER },
        select: { id: true },
      });
      if (!manager) throw new ForbiddenException('The signed-in manager does not belong to this corporate tenant');
      if (managerUserId && managerUserId !== actorUserId) {
        throw new ForbiddenException('Managers can only assign employees to themselves');
      }
      managerUserId = actorUserId;
      const activeOffices = await this.db.corporateOffice.findMany({
        where: { tenantId, isActive: true },
        select: { id: true },
      });
      if (activeOffices.length !== 1) {
        throw new BadRequestException('Manager employee creation requires exactly one active office configured for this tenant');
      }
      officeId = activeOffices[0].id;
    }

    if (!officeId) throw new BadRequestException('officeId is required');
    const office = await this.db.corporateOffice.findFirst({
      where: { id: officeId, tenantId, isActive: true },
    });
    if (!office) {
      throw new BadRequestException(`Office ${officeId} not found under tenant ${tenantId}`);
    }

    if (managerUserId) {
      const manager = await this.db.user.findFirst({
        where: { id: managerUserId, corporateTenantId: tenantId, role: UserRole.CORPORATE_MANAGER },
        select: { id: true },
      });
      if (!manager) throw new BadRequestException('managerUserId must identify a manager in this corporate tenant');
    }

    // Check duplicate employee code within tenant
    const existing = await this.db.corporateEmployee.findFirst({
      where: {
        tenantId,
        employeeCode: dto.employeeCode.trim().toUpperCase(),
      },
    });
    if (existing) {
      throw new ConflictException(
        `Employee with code '${dto.employeeCode}' already exists for this corporate tenant`,
      );
    }

    // Geocoding Fallback: If coordinates not provided or 0, resolve via fallback
    let lat = dto.latitude ? Number(dto.latitude) : 0;
    let lng = dto.longitude ? Number(dto.longitude) : 0;

    if (!lat || !lng || isNaN(lat) || isNaN(lng)) {
      const resolved = await this.geocodeStrict(dto.homeAddress);
      lat = resolved.latitude;
      lng = resolved.longitude;
    }

    const h3Res8Index = this.h3Service.latLngToCell(lat, lng, 8);

    const normalizedPhone = normalizeIndianPhone(dto.phoneNumber) || dto.phoneNumber.trim();
    const cleanedEmail = dto.email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanedEmail)) {
      throw new BadRequestException('A valid employee email address is required');
    }
    const emailOwner = await this.db.user.findFirst({
      where: { email: { equals: cleanedEmail, mode: 'insensitive' } },
      select: { id: true, phone: true },
    });
    const phoneVariants = getPhoneVariants(normalizedPhone);
    if (emailOwner && !phoneVariants.includes(emailOwner.phone ?? '')) {
      throw new ConflictException(`Email address ${cleanedEmail} is already registered to another account`);
    }

    const employee = await this.db.$transaction(async (tx) => {
      const emp = await tx.corporateEmployee.create({
        data: {
          tenantId,
          officeId,
          managerUserId,
          employeeCode: dto.employeeCode.trim().toUpperCase(),
          fullName: dto.fullName.trim(),
          email: cleanedEmail,
          phoneNumber: normalizedPhone,
          gender: dto.gender ?? CorporateGender.OTHER,
          department: dto.department?.trim() || null,
          costCenter: dto.costCenter?.trim() || null,
          isActive: true,
        },
      });

      await tx.corporateEmployeeLocation.create({
        data: {
          employeeId: emp.id,
          addressText: dto.homeAddress.trim(),
          landmark: dto.landmark?.trim() || null,
          latitude: lat,
          longitude: lng,
          h3Res8Index,
          isDefault: true,
        },
      });

      return emp;
    });

    const credentialsEmailStatus = await this.ensureEmployeeLoginAccount(
      employee.id,
      tenantId,
      {
        fullName: employee.fullName,
        phoneNumber: normalizedPhone,
        email: cleanedEmail,
        temporaryPassword: dto.temporaryPassword,
      },
      { throwOnMissingEmail: true, preferLegacyEmail: true },
    );

    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_CREATED',
      userId: actorUserId,
      entityId: employee.id,
      entityType: 'CORPORATE_EMPLOYEE',
      metadata: { tenantId, employeeCode: employee.employeeCode, h3Res8Index },
    });

    const result = await this.getEmployeeById(tenantId, employee.id);
    return { ...result, credentialsEmailStatus };
  }

  /**
   * Ensures the employee has a User login account (EMPLOYEE role) and, when the
   * account has no password yet, generates a temporary/default password, stores
   * only its PBKDF2 hash, and emails the credentials to the employee's
   * registered address. Idempotent: existing accounts are never duplicated and
   * employees who already have a password are untouched.
   */
  async ensureEmployeeLoginAccount(
    employeeId: string,
    tenantId: string,
    info: { fullName: string; phoneNumber?: string | null; email?: string | null; temporaryPassword?: string },
    options?: { throwOnMissingEmail?: boolean; preferLegacyEmail?: boolean },
  ): Promise<EmployeeCredentialEmailStatus> {
    const normalizedPhone = info.phoneNumber ? normalizeIndianPhone(info.phoneNumber) : null;
    if (!normalizedPhone || normalizedPhone.replace(/\D/g, '').length < 10 || /^0+$/.test(normalizedPhone.replace(/\D/g, ''))) {
      return 'UNAVAILABLE';
    }
    const variants = getPhoneVariants(normalizedPhone);
    const existingUser = await this.db.user.findFirst({
      where: { phone: { in: variants.length > 0 ? variants : [normalizedPhone] } },
      select: {
        id: true,
        role: true,
        corporateTenantId: true,
        status: true,
        passwordHash: true,
        email: true,
      },
    });

    if (existingUser) {
      if (existingUser.role === UserRole.EMPLOYEE) {
        const alreadyLinked = await this.db.corporateEmployee.findUnique({
          where: { userId: existingUser.id },
          select: { id: true },
        });
        if (!alreadyLinked || alreadyLinked.id === employeeId) {
          await this.db.corporateEmployee.update({
            where: { id: employeeId },
            data: { userId: existingUser.id },
          });
          const userUpdate: Record<string, unknown> = {
            corporateTenantId: tenantId,
            fullName: info.fullName || undefined,
            status: 'ACTIVE',
          };
          const incomingEmail = (info.email || '').trim().toLowerCase();
          if (
            incomingEmail &&
            EMAIL_PATTERN.test(incomingEmail) &&
            !incomingEmail.endsWith('@roster.corporate.local') &&
            existingUser.email?.toLowerCase() !== incomingEmail
          ) {
            userUpdate.email = incomingEmail;
          }
          await this.db.user.update({ where: { id: existingUser.id }, data: userUpdate });
          // Backfill credentials for accounts provisioned before password
          // auth existed — never overwrites an existing password.
          if (!existingUser.passwordHash) {
            const targetEmail = (typeof userUpdate.email === 'string'
              ? userUpdate.email
              : existingUser.email || incomingEmail || '').trim().toLowerCase();
            if (
              targetEmail &&
              EMAIL_PATTERN.test(targetEmail) &&
              !targetEmail.endsWith('@roster.corporate.local')
            ) {
              const password =
                info.temporaryPassword ??
                (options?.preferLegacyEmail
                  ? generateEmployeeTemporaryPassword()
                  : generateDefaultPassword());
              await this.db.user.update({
                where: { id: existingUser.id },
                data: {
                  passwordHash: await hashPassword(password),
                  mustChangePassword: true,
                },
              });
              const emailSent = await this.dispatchEmployeeCredentialsEmail(
                targetEmail,
                info.fullName,
                normalizedPhone,
                password,
                Boolean(options?.preferLegacyEmail),
              );
              if (!emailSent) {
                await this.db.user.update({
                  where: { id: existingUser.id },
                  data: { passwordHash: null },
                });
                return 'DELIVERY_FAILED';
              }
              return 'SENT';
            }
          }
          return 'EXISTING_ACCOUNT';
        }
        return 'UNAVAILABLE';
      } else {
        this.logger.warn(
          `Employee ${employeeId} phone ${normalizedPhone} belongs to ${existingUser.role} account ${existingUser.id}; skipping auto-link`,
        );
      }
      return 'UNAVAILABLE';
    }

    const rawEmail = (info.email || '').trim().toLowerCase();
    let safeEmail: string | undefined;
    if (rawEmail && EMAIL_PATTERN.test(rawEmail) && !rawEmail.endsWith('@roster.corporate.local')) {
      const emailTaken = await this.db.user.findFirst({
        where: { email: { equals: rawEmail, mode: 'insensitive' } },
        select: { id: true },
      });
      if (!emailTaken) safeEmail = rawEmail;
    }

    if (!safeEmail && options?.throwOnMissingEmail) {
      throw new BadRequestException('A valid, unused employee email address is required to send account credentials');
    }

    const password =
      info.temporaryPassword ??
      (options?.preferLegacyEmail
        ? generateEmployeeTemporaryPassword()
        : generateDefaultPassword());
    const passwordHash = safeEmail ? await hashPassword(password) : null;
    const createdUser = await this.db.user.create({
      data: {
        phone: normalizedPhone,
        email: safeEmail,
        fullName: info.fullName || undefined,
        role: UserRole.EMPLOYEE as any,
        corporateTenantId: tenantId,
        status: 'ACTIVE',
        passwordHash,
        mustChangePassword: Boolean(passwordHash),
      },
    });
    if (createdUser?.id && typeof this.db.corporateEmployee?.update === 'function') {
      await this.db.corporateEmployee.update({
        where: { id: employeeId },
        data: { userId: createdUser.id },
      });
    }
    if (!safeEmail) {
      this.logger.warn(
        `Employee credentials email skipped for user ${createdUser?.id ?? 'new'}: no usable email address`,
      );
      return 'UNAVAILABLE';
    }
    const emailSent = await this.dispatchEmployeeCredentialsEmail(
      safeEmail,
      info.fullName,
      normalizedPhone,
      password,
      Boolean(options?.preferLegacyEmail),
    );
    if (!emailSent && createdUser?.id) {
      await this.db.user.update({
        where: { id: createdUser.id },
        data: { passwordHash: null },
      });
    }
    return emailSent ? 'SENT' : 'DELIVERY_FAILED';
  }

  /** Best-effort credentials email supporting both legacy and mobile-aware signatures. */
  private async dispatchEmployeeCredentialsEmail(
    email: string,
    fullName: string,
    mobileNumber: string,
    password: string,
    preferLegacyEmail: boolean,
  ): Promise<boolean> {
    if (!this.notifications) return false;
    try {
      if (preferLegacyEmail && typeof this.notifications.sendEmployeeCredentials === 'function') {
        return Boolean(await this.notifications.sendEmployeeCredentials(email, fullName, password));
      }
      if (typeof this.notifications.sendEmployeeCredentialsEmail === 'function') {
        const result = await this.notifications.sendEmployeeCredentialsEmail({
          email,
          fullName,
          mobileNumber,
          password,
        });
        return Boolean(result?.success);
      }
      if (typeof this.notifications.sendEmployeeCredentials === 'function') {
        return Boolean(await this.notifications.sendEmployeeCredentials(email, fullName, password));
      }
      return false;
    } catch (err: any) {
      this.logger.warn(
        `Employee credentials email failed for ${email}: ${err?.message ?? err}`,
      );
      return false;
    }
  }

  async resetEmployeePassword(
    tenantId: string,
    employeeId: string,
    actorUserId: string | undefined,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const employee = await this.getEmployeeById(tenantId, employeeId, officeScope, managerUserId);
    if (!employee.userId) {
      throw new BadRequestException('This employee does not have a linked login account');
    }

    const user = await this.db.user.findUnique({
      where: { id: employee.userId },
      select: { id: true, email: true, passwordHash: true, mustChangePassword: true },
    });
    if (!user?.email) {
      throw new BadRequestException('A verified email address is required to reset this employee password');
    }
    if (!this.notifications) {
      throw new ServiceUnavailableException('Employee credential email service is unavailable');
    }

    const password = generateEmployeeTemporaryPassword();
    const previousPasswordHash = user.passwordHash;
    await this.db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(password), mustChangePassword: true },
    });
    const emailSent = await this.notifications.sendEmployeeCredentials(user.email, employee.fullName, password);
    if (!emailSent) {
      await this.db.user.update({
        where: { id: user.id },
        data: { passwordHash: previousPasswordHash, mustChangePassword: user.mustChangePassword },
      });
      throw new ServiceUnavailableException('Password was not changed because the credential email could not be delivered');
    }

    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_PASSWORD_RESET',
      userId: actorUserId,
      entityId: employeeId,
      entityType: 'CORPORATE_EMPLOYEE',
      metadata: { tenantId, email: user.email },
    });
    return { success: true, emailSent: true };
  }

  async listEmployees(
    tenantId: string,
    query?: {
      search?: string;
      officeId?: string;
      department?: string;
      isActive?: boolean;
      page?: number;
      limit?: number;
      /** WS-F office scope of the caller; null / undefined => all offices. */
      officeScope?: string[] | null;
      managerUserId?: string;
    },
  ) {
    const page = Math.max(1, query?.page || 1);
    const limit = Math.min(100, Math.max(1, query?.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {
      tenantId,
      ...(query?.managerUserId ? { managerUserId: query.managerUserId } : {}),
    };

    if (query?.officeId) where.officeId = query.officeId;
    if (query?.officeScope) {
      if (query.officeId && !query.officeScope.includes(query.officeId)) {
        throw new ForbiddenException('Office is outside your corporate office scope');
      }
      if (!query.officeId) where.officeId = { in: query.officeScope };
    }
    if (query?.department) where.department = query.department;
    if (query?.isActive !== undefined) where.isActive = query.isActive;

    if (query?.search) {
      const s = query.search.trim();
      where.OR = [
        { fullName: { contains: s, mode: 'insensitive' } },
        { employeeCode: { contains: s, mode: 'insensitive' } },
        { email: { contains: s, mode: 'insensitive' } },
        { phoneNumber: { contains: s } },
      ];
    }

    const [total, items] = await Promise.all([
      this.db.corporateEmployee.count({ where }),
      this.db.corporateEmployee.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        include: {
          office: { select: { id: true, name: true, code: true } },
          locations: { where: { isDefault: true }, take: 1 },
          user: {
            select: {
              role: true,
              corporateRole: true,
              corporateOfficeIds: true,
            },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getEmployeeById(
    tenantId: string,
    employeeId: string,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    const employee = await this.db.corporateEmployee.findFirst({
      // Out-of-scope employees are reported as not found (no existence leak).
      where: {
        id: employeeId,
        tenantId,
        ...(officeScope ? { officeId: { in: officeScope } } : {}),
        ...(managerUserId ? { managerUserId } : {}),
      },
      include: {
        office: true,
        locations: { orderBy: { createdAt: 'desc' } },
        user: {
          select: {
            role: true,
            corporateRole: true,
            corporateOfficeIds: true,
          },
        },
        _count: {
          select: { transportRequests: true },
        },
      },
    });

    if (!employee) {
      throw new NotFoundException(`Employee ${employeeId} not found under tenant ${tenantId}`);
    }

    return employee;
  }

  /**
   * Grants or revokes Corporate Portal manager access on an employee's existing
   * login account. Granting flips the linked User to CORPORATE_MANAGER (or
   * CORPORATE_ADMIN for CORP_SUPER_ADMIN) with the chosen corporateRole and
   * office scope; revoking (corporateRole: null) returns it to EMPLOYEE.
   * Credentials, contact details and the employee record itself are never
   * modified, and no duplicate account is created.
   */
  async setEmployeeManagerAccess(
    tenantId: string,
    employeeId: string,
    input: { corporateRole?: string | null; officeIds?: string[] },
    actor: { userId?: string; role?: string; officeScope?: string[] | null },
  ) {
    const employee: any = await this.getEmployeeById(tenantId, employeeId, actor.officeScope ?? null);
    if (actor.userId && actor.userId === employee.userId) {
      throw new ForbiddenException('You cannot change your own manager access through this endpoint');
    }

    const revoke = input?.corporateRole === null;
    if (!revoke && input?.corporateRole === undefined) {
      throw new BadRequestException('corporateRole is required (use null to remove manager access)');
    }

    let userId = employee.userId as string | null;
    if (!revoke && !userId) {
      // Provision the standard employee login first so promotion never
      // creates a second account for the same person.
      await this.ensureEmployeeLoginAccount(
        employee.id,
        tenantId,
        {
          fullName: employee.fullName,
          phoneNumber: employee.phoneNumber,
          email: employee.email,
        },
        { preferLegacyEmail: true },
      );
      const refreshed = await this.db.corporateEmployee.findUnique({
        where: { id: employee.id },
        select: { userId: true },
      });
      userId = refreshed?.userId ?? null;
    }
    if (!userId) {
      const normalizedPhone = normalizeIndianPhone(employee.phoneNumber);
      const phoneAccount = normalizedPhone
        ? await this.db.user.findFirst({
            where: { phone: { in: getPhoneVariants(normalizedPhone) } },
            select: { id: true, role: true },
          })
        : null;

      if (phoneAccount) {
        const accountRole = String(phoneAccount.role).toUpperCase();
        if (accountRole !== UserRole.EMPLOYEE) {
          throw new ConflictException(
            `This mobile number is already registered to a ${accountRole} account. Resolve the account conflict before assigning manager access.`,
          );
        }

        const linkedEmployee = await this.db.corporateEmployee.findUnique({
          where: { userId: phoneAccount.id },
          select: { id: true },
        });
        if (linkedEmployee && linkedEmployee.id !== employee.id) {
          throw new ConflictException(
            'This mobile number is already linked to another employee record. Resolve the account conflict before assigning manager access.',
          );
        }
      }

      throw new BadRequestException(
        'No login account could be created or linked. Check the employee mobile number and try again.',
      );
    }

    const user = await this.db.user.findFirst({
      where: { id: userId, corporateTenantId: tenantId },
      select: { id: true, role: true, corporateRole: true, corporateOfficeIds: true },
    });
    if (!user) {
      throw new ConflictException('The employee login account is not linked to this corporate tenant');
    }
    const userRole = String(user.role).toUpperCase();
    if (userRole === UserRole.CORPORATE_ADMIN || userRole === UserRole.ADMIN) {
      throw new ForbiddenException('Administrator accounts cannot be changed through employee manager access');
    }
    if (userRole !== UserRole.EMPLOYEE && userRole !== UserRole.CORPORATE_MANAGER) {
      throw new BadRequestException(`A ${userRole} account cannot be granted corporate manager access`);
    }

    if (revoke) {
      if (userRole !== UserRole.CORPORATE_MANAGER) {
        throw new BadRequestException('This employee does not have manager access to remove');
      }
      await this.revokeSessionsForRoleChange(user.id);
      await this.db.user.update({
        where: { id: user.id },
        data: { role: UserRole.EMPLOYEE as any, corporateRole: null, corporateOfficeIds: [] },
      });
      await this.audit.log({
        action: 'CORPORATE_EMPLOYEE_MANAGER_ACCESS_REVOKED',
        userId: actor.userId,
        entityId: employee.id,
        entityType: 'CORPORATE_EMPLOYEE',
        metadata: {
          tenantId,
          userId: user.id,
          previousCorporateRole: user.corporateRole,
          officeIds: user.corporateOfficeIds,
        },
      });
    } else {
      const corporateRole = isCorporateRole(input.corporateRole) ? input.corporateRole : null;
      if (!corporateRole) {
        throw new BadRequestException(`corporateRole must be one of ${Object.values(CorporateRole).join(', ')}`);
      }
      const officeIds = Array.isArray(input.officeIds)
        ? [...new Set(input.officeIds.filter((id): id is string => typeof id === 'string' && !!id))]
        : [];
      if (officeIds.length > 0) {
        const found = await this.db.corporateOffice.findMany({
          where: { tenantId, id: { in: officeIds } },
          select: { id: true },
        });
        if (found.length !== officeIds.length) {
          throw new BadRequestException('Every officeId must be an office of this tenant');
        }
      }
      const actorRole = String(actor.role ?? '').toUpperCase();
      if (
        actorRole !== UserRole.ADMIN &&
        actorRole !== UserRole.OPS &&
        actor.officeScope &&
        (officeIds.length === 0 || officeIds.some((id) => !actor.officeScope!.includes(id)))
      ) {
        throw new ForbiddenException('You can only grant access to offices inside your own office scope');
      }
      await this.revokeSessionsForRoleChange(user.id);
      await this.db.user.update({
        where: { id: user.id },
        data: {
          role: userRoleForCorporateRole(corporateRole) as any,
          corporateRole: corporateRole as any,
          corporateOfficeIds: officeIds,
        },
      });
      await this.audit.log({
        action: 'CORPORATE_EMPLOYEE_MANAGER_ACCESS_GRANTED',
        userId: actor.userId,
        entityId: employee.id,
        entityType: 'CORPORATE_EMPLOYEE',
        metadata: { tenantId, userId: user.id, corporateRole, officeIds, previousRole: userRole },
      });
    }

    return this.getEmployeeById(tenantId, employeeId, actor.officeScope ?? null);
  }

  private async revokeSessionsForRoleChange(userId: string): Promise<void> {
    if (!this.redis) {
      throw new ServiceUnavailableException(
        'Manager access was not changed because session revocation is unavailable.',
      );
    }

    try {
      await this.redis.revokeUserSessions(userId, true);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Could not revoke sessions for user ${userId}: ${message}`);
      throw new ServiceUnavailableException(
        'Manager access was not changed because active sessions could not be revoked.',
      );
    }
  }

  /**
   * Commute history of one employee (CP-EMP / UI-03-02): their transport requests, newest shift
   * first, with the planned vs actual pickup of the stop each was planned onto. Read-only.
   * Tenant- and office-scoped exactly like getEmployeeById (out-of-scope => 404). Returns no
   * pricing fields and no boarding OTP.
   */
  async listEmployeeRequests(
    tenantId: string,
    employeeId: string,
    officeScope?: string[] | null,
    query: { limit?: number } = {},
    managerUserId?: string,
  ) {
    await this.getEmployeeById(tenantId, employeeId, officeScope, managerUserId);
    const limit = Math.min(100, Math.max(1, Number.isFinite(query.limit) ? Number(query.limit) : 30));

    const items = await this.db.corporateTransportRequest.findMany({
      where: { tenantId, employeeId },
      orderBy: [{ scheduledDate: 'desc' }, { shiftTime: 'desc' }, { id: 'asc' }],
      take: limit,
      select: {
        id: true,
        rosterId: true,
        scheduledDate: true,
        shiftTime: true,
        direction: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        routeStop: {
          select: {
            id: true,
            routeId: true,
            stopSequence: true,
            stopType: true,
            plannedEta: true,
            actualArrivalTime: true,
            actualDepartureTime: true,
            status: true,
            noShowReason: true,
          },
        },
      },
    });

    return { employeeId, limit, items };
  }

  async updateEmployee(
    tenantId: string,
    employeeId: string,
    dto: UpdateCorporateEmployeeDto,
    actorUserId?: string,
    officeScope?: string[] | null,
    managerUserId?: string,
    actorRole?: UserRole,
  ) {
    const existing = await this.getEmployeeById(tenantId, employeeId, officeScope, managerUserId);

    if (dto.managerUserId !== undefined) {
      if (actorRole === UserRole.CORPORATE_MANAGER) {
        throw new ForbiddenException('Managers cannot reassign employee ownership');
      }
      if (dto.managerUserId !== null) {
        const manager = await this.db.user.findFirst({
          where: {
            id: dto.managerUserId,
            corporateTenantId: tenantId,
            role: UserRole.CORPORATE_MANAGER,
          },
          select: { id: true },
        });
        if (!manager) throw new BadRequestException('managerUserId must identify a manager in this corporate tenant');
      }
    }

    if (dto.officeId) {
      const office = await this.db.corporateOffice.findFirst({
        where: { id: dto.officeId, tenantId, isActive: true },
      });
      if (!office) {
        throw new BadRequestException(`Office ${dto.officeId} not found under tenant ${tenantId}`);
      }
    }

    const normalizedPhone =
      dto.phoneNumber !== undefined
        ? normalizeIndianPhone(dto.phoneNumber) || dto.phoneNumber.trim()
        : undefined;
    const cleanedEmail = dto.email !== undefined ? dto.email.trim().toLowerCase() : undefined;

    if (normalizedPhone && existing.userId) {
      const variants = getPhoneVariants(normalizedPhone);
      const phoneClash = await this.db.user.findFirst({
        where: {
          phone: { in: variants.length > 0 ? variants : [normalizedPhone] },
          id: { not: existing.userId },
        },
        select: { id: true, role: true },
      });
      if (phoneClash) {
        throw new ConflictException(
          `Phone number ${normalizedPhone} is already registered to another ${phoneClash.role} account`,
        );
      }
    }

    const currentDefaultAddress = (
      existing.locations?.find((l: any) => l.isDefault)?.addressText ??
      existing.locations?.[0]?.addressText ??
      ''
    ).trim().toLowerCase();
    const nextAddressTrimmed = dto.homeAddress !== undefined ? dto.homeAddress.trim() : '';
    const addressChanged =
      Boolean(nextAddressTrimmed) &&
      (nextAddressTrimmed.toLowerCase() !== currentDefaultAddress ||
        (dto.latitude !== undefined && dto.longitude !== undefined));

    if (addressChanged) {
      let lat = dto.latitude !== undefined ? Number(dto.latitude) : 0;
      let lng = dto.longitude !== undefined ? Number(dto.longitude) : 0;
      if (!lat || !lng || isNaN(lat) || isNaN(lng)) {
        const resolved = await this.geocodeStrict(nextAddressTrimmed);
        lat = resolved.latitude;
        lng = resolved.longitude;
      }
      const h3Res8Index = this.h3Service.latLngToCell(lat, lng, 8);
      await this.db.corporateEmployeeLocation.updateMany({
        where: { employeeId, isDefault: true },
        data: { isDefault: false },
      });
      await this.db.corporateEmployeeLocation.create({
        data: {
          employeeId,
          addressText: nextAddressTrimmed,
          landmark: dto.landmark?.trim() || null,
          latitude: lat,
          longitude: lng,
          h3Res8Index,
          isDefault: true,
        },
      });
    }

    const updated = await this.db.corporateEmployee.update({
      where: { id: employeeId },
      data: {
        fullName: dto.fullName !== undefined ? dto.fullName.trim() : undefined,
        email: cleanedEmail,
        phoneNumber: normalizedPhone,
        gender: dto.gender as any,
        officeId: dto.officeId,
        department: dto.department !== undefined ? dto.department.trim() : undefined,
        costCenter: dto.costCenter !== undefined ? dto.costCenter.trim() : undefined,
        isActive: dto.isActive,
        ...(dto.managerUserId !== undefined ? { managerUserId: dto.managerUserId } : {}),
      },
      include: {
        office: true,
        locations: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (updated.userId) {
      const userPatch: Record<string, any> = {};
      if (dto.fullName !== undefined) userPatch.fullName = dto.fullName.trim();
      if (normalizedPhone !== undefined) userPatch.phone = normalizedPhone;
      if (cleanedEmail !== undefined && EMAIL_PATTERN.test(cleanedEmail) && !cleanedEmail.endsWith('@roster.corporate.local')) {
        const emailClash = await this.db.user.findFirst({
          where: { email: { equals: cleanedEmail, mode: 'insensitive' }, id: { not: updated.userId } },
          select: { id: true },
        });
        if (!emailClash) userPatch.email = cleanedEmail;
      }
      if (dto.isActive !== undefined) {
        userPatch.status = dto.isActive ? 'ACTIVE' : 'SUSPENDED';
      }
      if (Object.keys(userPatch).length > 0) {
        await this.db.user.update({
          where: { id: updated.userId },
          data: userPatch,
        });
        if (dto.isActive === false && typeof this.redis?.revokeUserSessions === 'function') {
          await this.redis.revokeUserSessions(updated.userId).catch(() => undefined);
        }
      }
    } else if (updated.isActive) {
      await this.ensureEmployeeLoginAccount(updated.id, tenantId, {
        fullName: updated.fullName,
        phoneNumber: updated.phoneNumber,
        email: updated.email,
      });
    }

    const officeChanged = Boolean(dto.officeId && dto.officeId !== existing.officeId);
    const genderChanged = Boolean(dto.gender && dto.gender !== existing.gender);
    const activeChanged = dto.isActive !== undefined && dto.isActive !== existing.isActive;

    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_UPDATED',
      userId: actorUserId,
      entityId: employeeId,
      entityType: 'CORPORATE_EMPLOYEE',
      metadata: { updates: dto },
    });

    if (this.demandReconciler && (addressChanged || officeChanged || genderChanged || activeChanged)) {
      await this.demandReconciler
        .reconcileEmployeeChange(tenantId, employeeId, {
          reason: 'EMPLOYEE_UPDATED',
          actorUserId,
          addressChanged,
          officeChanged,
          genderChanged,
          activeChanged,
        })
        .catch((err) =>
          this.logger.warn(`Auto-route reconciliation after employee update failed: ${err?.message ?? err}`),
        );
    }

    return updated;
  }

  async deleteEmployee(
    tenantId: string,
    employeeId: string,
    actorUserId?: string,
    officeScope?: string[] | null,
    managerUserId?: string,
    forceHardDelete = false,
  ) {
    const existing = await this.getEmployeeById(tenantId, employeeId, officeScope, managerUserId);

    const activeInTransitStops = await this.db.corporateRouteStop.count({
      where: {
        employeeId,
        status: { in: ['PENDING', 'ARRIVED', 'BOARDED'] as any },
        route: { status: 'IN_TRANSIT' as any },
      },
    });
    if (activeInTransitStops > 0) {
      throw new ConflictException(
        'Cannot delete or deactivate an employee while they are on an active IN_TRANSIT route.',
      );
    }

    const [historicalStopsCount, ticketsCount, completedReqsCount, feedbackCount, rosterEntriesCount] = await Promise.all([
      this.db.corporateRouteStop.count({
        where: {
          employeeId,
          status: { in: ['BOARDED', 'NO_SHOW'] as any },
        },
      }),
      this.db.corporateSupportTicket.count({
        where: { employeeId },
      }),
      typeof (this.db as any).corporateTransportRequest?.count === 'function'
        ? this.db.corporateTransportRequest.count({
            where: { employeeId, status: { in: ['COMPLETED', 'IN_PROGRESS'] as any } },
          })
        : Promise.resolve(0),
      typeof (this.db as any).corporateTripFeedback?.count === 'function'
        ? (this.db as any).corporateTripFeedback.count({ where: { employeeId } })
        : Promise.resolve(0),
      typeof (this.db as any).corporateRosterEntry?.count === 'function'
        ? (this.db as any).corporateRosterEntry.count({ where: { employeeId } })
        : Promise.resolve(0),
    ]);

    if (
      !forceHardDelete &&
      (historicalStopsCount > 0 ||
        ticketsCount > 0 ||
        completedReqsCount > 0 ||
        feedbackCount > 0 ||
        rosterEntriesCount > 0)
    ) {
      const affectedStopsBeforeDeactivate =
        typeof (this.db as any).corporateRouteStop?.findMany === 'function'
          ? await this.db.corporateRouteStop.findMany({
              where: { employeeId, status: { in: ['PENDING', 'ARRIVED'] as any } },
              select: {
                route: { select: { id: true, tenantId: true, officeId: true, shiftDate: true, shiftTime: true, direction: true } },
              },
            })
          : [];

      await this.db.$transaction(async (tx) => {
        // Re-verify IN_TRANSIT inside transaction to avoid TOCTOU race while boarding
        if (typeof (tx as any).corporateRouteStop?.count === 'function') {
          const txInTransit = await tx.corporateRouteStop.count({
            where: {
              employeeId,
              status: { in: ['PENDING', 'ARRIVED', 'BOARDED'] as any },
              route: { status: 'IN_TRANSIT' as any },
            },
          });
          if (txInTransit > 0) {
            throw new ConflictException(
              'Cannot delete or deactivate an employee while they are on an active IN_TRANSIT route.',
            );
          }
        }

        await tx.corporateEmployee.update({
          where: { id: employeeId },
          data: { isActive: false },
        });

        await this.removeEmployeeFromShiftTemplates(tx, tenantId, employeeId);

        const openStops =
          typeof (tx as any).corporateRouteStop?.findMany === 'function'
            ? await tx.corporateRouteStop.findMany({
                where: {
                  employeeId,
                  status: { in: ['PENDING', 'ARRIVED'] as any },
                },
                select: { id: true, routeId: true },
              })
            : [];
        const affectedRouteIds = Array.from(new Set(openStops.map((s: any) => s.routeId)));

        await tx.corporateRouteStop.updateMany({
          where: {
            employeeId,
            status: { in: ['PENDING', 'ARRIVED'] as any },
          },
          data: { status: 'CANCELLED' as any },
        });

        for (const rId of affectedRouteIds) {
          if (typeof (tx as any).corporateRouteStop?.count === 'function' && typeof (tx as any).corporateRoute?.update === 'function') {
            const activePassengerCount = await tx.corporateRouteStop.count({
              where: {
                routeId: rId,
                employeeId: { not: null },
                status: { not: 'CANCELLED' as any },
              },
            });
            await tx.corporateRoute.update({
              where: { id: rId },
              data: { assignedPassengerCount: activePassengerCount },
            });
          }
        }

        await tx.corporateTransportRequest.updateMany({
          where: {
            employeeId,
            status: { in: ['APPROVED', 'PLANNED', 'ASSIGNED'] as any },
          },
          data: { status: 'CANCELLED' as any },
        });
        if (existing.userId) {
          await tx.user.update({
            where: { id: existing.userId },
            data: { status: 'SUSPENDED' },
          });
        }
      });

      if (existing.userId && typeof this.redis?.revokeUserSessions === 'function') {
        await this.redis.revokeUserSessions(existing.userId).catch(() => undefined);
      }

      if (this.demandReconciler && affectedStopsBeforeDeactivate.length > 0) {
        await this.reconcileDeletedEmployeeGroups(affectedStopsBeforeDeactivate);
      }

      await this.audit.log({
        action: 'CORPORATE_EMPLOYEE_DEACTIVATED',
        userId: actorUserId,
        entityId: employeeId,
        entityType: 'CORPORATE_EMPLOYEE',
        metadata: {
          tenantId,
          reason: 'historical_records_present',
          historicalStopsCount,
          ticketsCount,
          completedReqsCount,
          feedbackCount,
          rosterEntriesCount,
        },
      });

      return {
        id: employeeId,
        deleted: false,
        deactivated: true,
        message: 'Employee has historical trip or support records and was deactivated instead of hard-deleted.',
      };
    }

    const hardDeleteRoutes =
      typeof (this.db as any).corporateRouteStop?.findMany === 'function'
        ? await this.db.corporateRouteStop.findMany({
            where: { employeeId, status: { in: ['PENDING', 'ARRIVED'] as any } },
            select: {
              route: { select: { id: true, tenantId: true, officeId: true, shiftDate: true, shiftTime: true, direction: true } },
            },
          })
        : [];

    await this.db.$transaction(async (tx) => {
      if (typeof (tx as any).corporateRouteStop?.count === 'function') {
        const txInTransit = await tx.corporateRouteStop.count({
          where: {
            employeeId,
            status: { in: ['PENDING', 'ARRIVED', 'BOARDED'] as any },
            route: { status: 'IN_TRANSIT' as any },
          },
        });
        if (txInTransit > 0) {
          throw new ConflictException(
            'Cannot delete or deactivate an employee while they are on an active IN_TRANSIT route.',
          );
        }
      }

      const pendingStops = await tx.corporateRouteStop.findMany({
        where: { employeeId },
        select: { routeId: true },
      });
      const affectedRouteIds = Array.from(new Set(pendingStops.map((s) => s.routeId)));

      if (forceHardDelete) {
        const delByEmp = async (model: string) => {
          if ((tx as any)[model]?.deleteMany) {
            await (tx as any)[model].deleteMany({ where: { employeeId } });
          }
        };
        await delByEmp('corporateTripFeedback');
        await delByEmp('corporateSupportTicket');
        await delByEmp('corporateNoShowReactivationRequest');
        await delByEmp('corporateAddressRequest');
        await delByEmp('corporateManagerRequest');
        await delByEmp('corporateEmployeeEmergencyContact');
        await delByEmp('corporateRosterEntry');
      }

      await tx.corporateRouteStop.deleteMany({ where: { employeeId } });
      await tx.corporateTransportRequest.deleteMany({ where: { employeeId } });
      await tx.corporateEmployeeLocation.deleteMany({ where: { employeeId } });

      await this.removeEmployeeFromShiftTemplates(tx, tenantId, employeeId);

      await tx.corporateEmployee.delete({ where: { id: employeeId } });

      for (const rId of affectedRouteIds) {
        const remaining = await tx.corporateRouteStop.findMany({
          where: { routeId: rId },
          orderBy: { stopSequence: 'asc' },
        });
        for (let i = 0; i < remaining.length; i++) {
          if (remaining[i].stopSequence !== i + 1) {
            await tx.corporateRouteStop.update({
              where: { id: remaining[i].id },
              data: { stopSequence: i + 1 },
            });
          }
        }
        const empCount = remaining.filter((s) => Boolean(s.employeeId)).length;
        await tx.corporateRoute.update({
          where: { id: rId },
          data: { assignedPassengerCount: empCount },
        });
      }
    });

    if (existing.userId) {
      if (typeof this.redis?.revokeUserSessions === 'function') {
        await this.redis.revokeUserSessions(existing.userId).catch(() => undefined);
      }
      const linkedUser = await this.db.user.findUnique({
        where: { id: existing.userId },
        select: { id: true, role: true },
      });
      if (linkedUser?.role === UserRole.EMPLOYEE) {
        try {
          await this.db.user.delete({ where: { id: linkedUser.id } });
        } catch {
          await this.db.user.update({
            where: { id: linkedUser.id },
            data: { status: 'SUSPENDED', corporateTenantId: null },
          });
        }
      }
    }

    if (this.demandReconciler && hardDeleteRoutes.length > 0) {
      await this.reconcileDeletedEmployeeGroups(hardDeleteRoutes);
    }

    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_DELETED',
      userId: actorUserId,
      entityId: employeeId,
      entityType: 'CORPORATE_EMPLOYEE',
      metadata: {
        tenantId,
        employeeCode: existing.employeeCode,
        forcedHardDelete: forceHardDelete,
      },
    });

    return {
      id: employeeId,
      deleted: true,
      deactivated: false,
      message: 'Employee account permanently deleted.',
    };
  }

  /**
   * Shift templates store employeeIds as a plain string array (no FK), so employee
   * deletion/deactivation must strip the id explicitly — otherwise stale ids are
   * resubmitted on the next shift edit and fail tenant validation.
   */
  private async removeEmployeeFromShiftTemplates(
    tx: any,
    tenantId: string,
    employeeId: string,
  ): Promise<void> {
    const assignedTemplates = await tx.corporateShiftTemplate.findMany({
      where: { tenantId, employeeIds: { has: employeeId } },
      select: { id: true, employeeIds: true },
    });
    for (const template of assignedTemplates) {
      await tx.corporateShiftTemplate.update({
        where: { id: template.id },
        data: {
          employeeIds: (template.employeeIds ?? []).filter((id: string) => id !== employeeId),
          demandGeneratedThrough: null,
        },
      });
    }
  }

  async addEmployeeLocation(
    tenantId: string,
    employeeId: string,
    dto: CreateEmployeeLocationDto,
    actorUserId?: string,
    officeScope?: string[] | null,
    managerUserId?: string,
  ) {
    await this.getEmployeeById(tenantId, employeeId, officeScope, managerUserId);

    const lat = Number(dto.latitude);
    const lng = Number(dto.longitude);
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new BadRequestException('Invalid geographic coordinates provided');
    }

    const h3Res8Index = this.h3Service.latLngToCell(lat, lng, 8);

    if (dto.isDefault) {
      // Unmark previous default locations
      await this.db.corporateEmployeeLocation.updateMany({
        where: { employeeId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const location = await this.db.corporateEmployeeLocation.create({
      data: {
        employeeId,
        addressText: dto.addressText.trim(),
        landmark: dto.landmark?.trim() || null,
        latitude: lat,
        longitude: lng,
        h3Res8Index,
        isDefault: dto.isDefault ?? true,
      },
    });

    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_LOCATION_ADDED',
      userId: actorUserId,
      entityId: location.id,
      entityType: 'CORPORATE_EMPLOYEE_LOCATION',
      metadata: { employeeId, h3Res8Index },
    });

    return location;
  }

  /**
   * Resolve addresses only through Google Maps so a failed lookup cannot send a cab to an invented
   * home or office location.
   */
  private async geocodeStrict(addressText: string): Promise<{ latitude: number; longitude: number }> {
    const address = addressText?.trim();
    if (!address) {
      throw new BadRequestException('An address is required to locate this place on the map');
    }
    if (!this.geocoder) {
      throw new BadRequestException(`Could not locate "${address}". Please provide latitude and longitude.`);
    }
    try {
      const result = await this.geocoder.geocode(address);
      return { latitude: result.lat, longitude: result.lng };
    } catch (err: any) {
      throw new BadRequestException(
        `Could not locate "${address}" on the map (${err?.message ?? 'geocoding failed'}). Please provide latitude and longitude.`,
      );
    }
  }

  async getOfficeGeofences(tenantId: string, officeId: string) {
    const office = await this.getOfficeById(tenantId, officeId);

    return {
      office: {
        id: office.id,
        code: office.code,
        name: office.name,
        addressText: office.addressText,
      },
      geofence: null,
      gates: [],
      pickupPoints: [],
    };
  }

  async getTenantIntegrations(tenantId: string) {
    const tenant = await this.getTenantById(tenantId);
    return {
      tenantId: tenant.id,
      tenantName: tenant.name,
      hrms: {
        provider: null,
        status: 'NOT_CONFIGURED',
        lastSyncAt: null,
        syncInterval: null,
        autoSyncEnabled: false,
        totalEmployeesSynced: null,
      },
      webhookHealth: {
        uptimePct: null,
        avgLatencyMs: null,
        totalEventsToday: null,
        failedEventsToday: null,
      },
      fieldMappings: [],
    };
  }

  private validateTenantProfile(dto: Partial<CreateCorporateTenantDto | UpdateCorporateTenantDto>) {
    const gstin = dto.gstin?.trim().toUpperCase();
    if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin)) {
      throw new BadRequestException('GSTIN format is invalid');
    }

    const cin = dto.cin?.trim().toUpperCase();
    if (cin && !/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(cin)) {
      throw new BadRequestException('CIN format is invalid');
    }

    const primaryContactEmail = dto.primaryContactEmail?.trim().toLowerCase();
    if (primaryContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(primaryContactEmail)) {
      throw new BadRequestException('Primary contact email is invalid');
    }
    if (dto.website?.trim()) {
      try {
        const url = new URL(dto.website.trim());
        if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme');
      } catch {
        throw new BadRequestException('Company website must be a valid HTTP or HTTPS URL');
      }
    }
    if (dto.primaryContactPhone?.trim()) {
      const phone = dto.primaryContactPhone.trim();
      const digits = phone.replace(/\D/g, '');
      if (!/^[+\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
        throw new BadRequestException('Primary contact phone number is invalid');
      }
    }

    const textFields = [
      'industry',
      'website',
      'registeredAddress',
      'city',
      'state',
      'pinCode',
      'country',
      'primaryContactName',
      'primaryContactEmail',
      'primaryContactPhone',
      'billingAddress',
    ] as const;
    const normalized = Object.fromEntries(
      textFields
        .filter((key) => dto[key] !== undefined)
        .map((key) => [key, dto[key]?.trim() || null]),
    );

    return {
      ...normalized,
      ...(dto.gstin !== undefined ? { gstin: gstin || null } : {}),
      ...(dto.cin !== undefined ? { cin: cin || null } : {}),
      ...(dto.billingSameAsRegistered !== undefined
        ? { billingSameAsRegistered: dto.billingSameAsRegistered }
        : {}),
      ...(dto.billingSameAsRegistered === true ? { billingAddress: null } : {}),
    };
  }

  private validateOfficeContact(input: Partial<CreateCorporateOfficeDto | UpdateCorporateOfficeDto>) {
    if (input.contactEmail?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contactEmail.trim())) {
      throw new BadRequestException('Office contact email is invalid');
    }
    if (input.contactPhone?.trim()) {
      const phone = input.contactPhone.trim();
      const digits = phone.replace(/\D/g, '');
      if (!/^[+\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
        throw new BadRequestException('Office contact phone number is invalid');
      }
    }
  }

  private async reconcileDeletedEmployeeGroups(stops: Array<{ route?: any }>) {
    if (!this.demandReconciler) return;
    const seen = new Map<string, any>();
    for (const s of stops) {
      const r = s?.route;
      if (!r?.tenantId || !r?.officeId || !r?.shiftDate || !r?.shiftTime || !r?.direction) continue;
      const shiftDate = r.shiftDate instanceof Date ? r.shiftDate.toISOString().slice(0, 10) : String(r.shiftDate).slice(0, 10);
      const key = `${r.officeId}:${shiftDate}:${r.shiftTime}:${r.direction}`;
      if (!seen.has(key)) {
        seen.set(key, {
          tenantId: r.tenantId,
          officeId: r.officeId,
          shiftDate,
          shiftTime: r.shiftTime,
          direction: r.direction,
        });
      }
    }
    for (const group of seen.values()) {
      await this.demandReconciler
        .rebuildPlannedRoutesForGroup(group)
        .catch((err) => this.logger.warn(`Failed to rebuild route group after employee delete: ${err?.message ?? err}`));
    }
  }
}
