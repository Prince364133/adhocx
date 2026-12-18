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
import { UserRole } from '@adhocx/contracts';
import { DatabaseService } from '../../../database/database.service';
import { RedisService } from '../../../redis/redis.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { assertPhoneAvailable } from '../../../common/utils/uniqueness.util';
import { sanitizeRealName } from '../../../common/utils/name.util';
import { hashPassword } from '../../../common/utils/password.util';
import {
  CorporateRole,
  corporateOfficeScope,
  effectiveCorporateRole,
  isCorporateRole,
  userRoleForCorporateRole,
} from './corporate-permissions';

export interface InviteCorporateUserInput {
  fullName: string;
  email?: string;
  phone?: string;
  password?: string;
  corporateRole: CorporateRole | string;
  /** Office scope. Omitted / empty => all offices of the tenant. */
  officeIds?: string[];
}

export interface UpdateCorporateUserInput {
  fullName?: string;
  email?: string;
  phone?: string;
  password?: string;
  corporateRole?: CorporateRole | string;
  officeIds?: string[];
  isActive?: boolean;
}

/** The authenticated caller (request.user) of an invite / update. */
export interface CorporateActor {
  id: string;
  role: string;
  corporateRole?: string | null;
  corporateOfficeIds?: string[] | null;
}

const PUBLIC_USER_SELECT = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  role: true,
  status: true,
  corporateTenantId: true,
  corporateRole: true,
  corporateOfficeIds: true,
  createdAt: true,
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CORPORATE_USER_ROLES = [UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER];

/**
 * Corporate portal users (CP-ADM-01/02). An invited user is an ordinary `users` row
 * (CORPORATE_ADMIN for CORP_SUPER_ADMIN, CORPORATE_MANAGER otherwise) linked to the tenant, with
 * `corporateRole` + `corporateOfficeIds`. No password is set: the user signs in with the existing
 * OTP flow (POST /auth/otp/request + /auth/otp/verify finds the account by phone / email) and the
 * token carries the role / scope claims (AuthService.buildCorporateClaims).
 */
@Injectable()
export class CorporateTenantUsersService {
  private readonly logger = new Logger(CorporateTenantUsersService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async listUsers(tenantId: string) {
    return this.db.user.findMany({
      where: { corporateTenantId: tenantId, role: { in: CORPORATE_USER_ROLES as any } },
      select: PUBLIC_USER_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  async inviteUser(tenantId: string, input: InviteCorporateUserInput, actor: CorporateActor) {
    const corporateRole = this.parseRole(input?.corporateRole);
    const fullName = sanitizeRealName(input?.fullName);
    if (!fullName || fullName.length < 2) throw new BadRequestException('fullName must be at least 2 characters');
    const email = input?.email ? String(input.email).trim().toLowerCase() : undefined;
    const phone = input?.phone ? String(input.phone).trim().replace(/[\s-]/g, '') : undefined;
    if (!email && !phone) throw new BadRequestException('email or phone is required');
    if (email && !EMAIL_RE.test(email)) throw new BadRequestException('email is invalid');
    if (phone && phone.replace(/\D/g, '').length < 10) throw new BadRequestException('phone must have at least 10 digits');

    await this.assertTenantActive(tenantId);
    const officeIds = await this.validateOffices(tenantId, input?.officeIds);
    this.assertActorMayGrant(actor, corporateRole, officeIds);

    if (phone) await assertPhoneAvailable(this.db, phone);
    if (email) {
      const taken = await this.db.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      });
      if (taken) throw new ConflictException('This email address is already registered to another account');
    }

    let passwordHash: string | undefined;
    if (input?.password !== undefined && input.password !== null && String(input.password).length > 0) {
      const rawPwd = String(input.password);
      if (rawPwd.length < 8) throw new BadRequestException('password must be at least 8 characters');
      passwordHash = await hashPassword(rawPwd);
    }

    let user: any;
    try {
      user = await this.db.user.create({
        data: {
          fullName,
          email: email ?? undefined,
          phone: phone ?? undefined,
          ...(passwordHash ? { passwordHash } : {}),
          role: userRoleForCorporateRole(corporateRole) as any,
          status: 'ACTIVE',
          corporateTenantId: tenantId,
          corporateRole: corporateRole as any,
          corporateOfficeIds: officeIds,
        },
        select: PUBLIC_USER_SELECT,
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw new ConflictException('An account with this email or phone already exists');
      throw err;
    }

    await this.audit.log({
      action: 'CORPORATE_USER_INVITED',
      userId: actor.id,
      actorRole: actor.role,
      entityId: user.id,
      entityType: 'USER',
      metadata: { tenantId, corporateRole, officeIds },
    });
    this.logger.log(`Corporate user ${user.id} invited to tenant ${tenantId} as ${corporateRole}`);
    return user;
  }

  /** Updates a tenant corporate user's profile and access settings. */
  async updateUser(tenantId: string, userId: string, input: UpdateCorporateUserInput, actor: CorporateActor) {
    const existing: any = await this.db.user.findFirst({
      where: { id: userId, corporateTenantId: tenantId, role: { in: CORPORATE_USER_ROLES as any } },
      select: PUBLIC_USER_SELECT,
    });
    if (!existing) throw new NotFoundException(`Corporate user ${userId} not found in tenant ${tenantId}`);
    if (userId === actor.id) throw new ForbiddenException('You cannot modify your own corporate account through this endpoint');
    const fullName = input.fullName !== undefined ? sanitizeRealName(input.fullName) : undefined;
    if (fullName !== undefined && (!fullName || fullName.length < 2)) {
      throw new BadRequestException('fullName must be at least 2 characters');
    }
    const email = input.email !== undefined ? input.email.trim().toLowerCase() : undefined;
    const phone = input.phone !== undefined ? input.phone.trim().replace(/[\s-]/g, '') : undefined;
    if (email !== undefined && email && !EMAIL_RE.test(email)) throw new BadRequestException('email is invalid');
    if (phone !== undefined && phone && phone.replace(/\D/g, '').length < 10) {
      throw new BadRequestException('phone must have at least 10 digits');
    }
    if (email) {
      const taken = await this.db.user.findFirst({
        where: { id: { not: userId }, email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      });
      if (taken) throw new ConflictException('This email address is already registered to another account');
    }
    if (phone) {
      const taken = await this.db.user.findFirst({
        where: { id: { not: userId }, phone },
        select: { id: true },
      });
      if (taken) throw new ConflictException('This phone number is already registered to another account');
    }
    if (input?.isActive === false && effectiveCorporateRole(existing) === CorporateRole.CORP_SUPER_ADMIN) {
      const activeAdmins = await this.db.user.count({
        where: {
          corporateTenantId: tenantId,
          corporateRole: CorporateRole.CORP_SUPER_ADMIN as any,
          status: 'ACTIVE',
        },
      });
      if (activeAdmins <= 1) {
        throw new BadRequestException('The tenant must have at least one active Corporate Super Admin');
      }
    }

    const corporateRole =
      input?.corporateRole !== undefined
        ? this.parseRole(input.corporateRole)
        : (effectiveCorporateRole(existing) as CorporateRole);
    const officeIds =
      input?.officeIds !== undefined ? await this.validateOffices(tenantId, input.officeIds) : existing.corporateOfficeIds ?? [];
    this.assertActorMayGrant(actor, corporateRole, officeIds);
    // A scoped actor may not edit a user who reaches outside the actor's own scope either.
    this.assertActorMayGrant(actor, effectiveCorporateRole(existing) as CorporateRole, existing.corporateOfficeIds ?? []);

    let passwordHash: string | undefined;
    if (input?.password !== undefined && input.password !== null && String(input.password).length > 0) {
      const rawPwd = String(input.password);
      if (rawPwd.length < 8) throw new BadRequestException('password must be at least 8 characters');
      passwordHash = await hashPassword(rawPwd);
    }

    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        ...(fullName !== undefined ? { fullName } : {}),
        ...(email !== undefined ? { email: email || null } : {}),
        ...(phone !== undefined ? { phone: phone || null } : {}),
        ...(passwordHash ? { passwordHash } : {}),
        role: userRoleForCorporateRole(corporateRole) as any,
        corporateRole: corporateRole as any,
        corporateOfficeIds: officeIds,
        ...(input?.isActive !== undefined ? { status: input.isActive ? 'ACTIVE' : 'DEACTIVATED' } : {}),
      },
      select: PUBLIC_USER_SELECT,
    });
    await this.audit.log({
      action: input?.isActive === false
        ? 'CORPORATE_USER_DEACTIVATED'
        : input?.isActive === true
          ? 'CORPORATE_USER_REACTIVATED'
          : 'CORPORATE_USER_UPDATED',
      userId: actor.id,
      actorRole: actor.role,
      entityId: userId,
      entityType: 'USER',
      metadata: {
        tenantId,
        from: {
          fullName: existing.fullName,
          email: existing.email,
          phone: existing.phone,
          status: existing.status,
          corporateRole: existing.corporateRole,
          officeIds: existing.corporateOfficeIds,
        },
        to: {
          fullName: updated.fullName,
          email: updated.email,
          phone: updated.phone,
          status: updated.status,
          corporateRole,
          officeIds,
        },
        ...(passwordHash ? { passwordUpdated: true } : {}),
        note: 'Takes effect on the next token refresh / login',
      } as any,
    });
    return updated;
  }

  /** Removes portal manager access while preserving the account as an employee login. */
  async removeManagerAccess(tenantId: string, userId: string, actor: CorporateActor) {
    const existing: any = await this.db.user.findFirst({
      where: { id: userId, corporateTenantId: tenantId, role: UserRole.CORPORATE_MANAGER as any },
      select: PUBLIC_USER_SELECT,
    });
    if (!existing) throw new NotFoundException(`Corporate manager ${userId} not found in tenant ${tenantId}`);
    if (userId === actor.id) throw new ForbiddenException('You cannot remove your own manager access');

    this.assertActorMayGrant(
      actor,
      effectiveCorporateRole(existing) as CorporateRole,
      existing.corporateOfficeIds ?? [],
    );

    await this.revokeSessionsForRoleChange(userId);
    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        role: UserRole.EMPLOYEE as any,
        corporateRole: null,
        corporateOfficeIds: [],
      },
      select: PUBLIC_USER_SELECT,
    });
    await this.audit.log({
      action: 'CORPORATE_EMPLOYEE_MANAGER_ACCESS_REVOKED',
      userId: actor.id,
      actorRole: actor.role,
      entityId: userId,
      entityType: 'USER',
      metadata: {
        tenantId,
        previousCorporateRole: existing.corporateRole,
        officeIds: existing.corporateOfficeIds,
        note: 'All existing sessions revoked; sign in again to continue as an employee.',
      },
    });
    return updated;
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

  /** Permanently deletes (or detaches if driver/vendor linked) a tenant corporate user row; employees/managers keep working with managerUserId SetNull. */
  async deleteUser(tenantId: string, userId: string, actor: CorporateActor) {
    const existing: any = await this.db.user.findFirst({
      where: { id: userId, corporateTenantId: tenantId, role: { in: CORPORATE_USER_ROLES as any } },
      select: {
        ...PUBLIC_USER_SELECT,
        driver: { select: { id: true } },
        vendor: { select: { id: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException(`Corporate user ${userId} not found in tenant ${tenantId}`);
    }
    if (userId === actor.id) {
      throw new ForbiddenException('You cannot delete your own corporate account');
    }
    if (String(existing.role).toUpperCase() === UserRole.ADMIN) {
      throw new BadRequestException('Cannot delete an administrator account');
    }

    this.assertActorMayGrant(
      actor,
      effectiveCorporateRole(existing) as CorporateRole,
      existing.corporateOfficeIds ?? [],
    );

    const actorRole = String(actor.role).toUpperCase();
    const isPlatformOperator = actorRole === UserRole.ADMIN || actorRole === UserRole.OPS;
    if (!isPlatformOperator && effectiveCorporateRole(existing) === CorporateRole.CORP_SUPER_ADMIN) {
      const remainingAdmins = await this.db.user.count({
        where: {
          id: { not: userId },
          corporateTenantId: tenantId,
          corporateRole: CorporateRole.CORP_SUPER_ADMIN as any,
          status: 'ACTIVE',
        },
      });
      if (remainingAdmins < 1) {
        throw new BadRequestException('The tenant must keep at least one active Corporate Super Admin');
      }
    }

    const detachedOnly = Boolean(existing.driver || existing.vendor);
    if (detachedOnly) {
      await this.db.user.update({
        where: { id: userId },
        data: {
          corporateTenantId: null,
          corporateRole: null,
          corporateOfficeIds: [],
        },
      });
    } else {
      await this.db.$transaction([
        this.db.corporateEmployee.updateMany({
          where: { managerUserId: userId },
          data: { managerUserId: null },
        }),
        this.db.corporateShiftTemplate.updateMany({
          where: { managerUserId: userId },
          data: { managerUserId: null },
        }),
        this.db.user.delete({ where: { id: userId } }),
      ]);
    }

    if (typeof this.redis?.revokeUserSessions === 'function') {
      await this.redis.revokeUserSessions(userId).catch(() => undefined);
    }

    await this.audit.log({
      action: detachedOnly ? 'CORPORATE_USER_DETACHED' : 'CORPORATE_USER_DELETED',
      userId: actor.id,
      actorRole: actor.role,
      entityId: userId,
      entityType: 'USER',
      metadata: {
        tenantId,
        fullName: existing.fullName,
        email: existing.email,
        phone: existing.phone,
        corporateRole: existing.corporateRole,
        officeIds: existing.corporateOfficeIds,
        detachedOnly,
      } as any,
    });

    this.logger.log(
      `Corporate user ${userId} (${existing.fullName}) ${detachedOnly ? 'detached from' : 'deleted from'} tenant ${tenantId} by ${actor.id}`,
    );
    return {
      success: true,
      id: userId,
      detachedOnly,
      message: detachedOnly
        ? `Corporate access removed for "${existing.fullName}" (existing driver/vendor profile preserved).`
        : `User "${existing.fullName}" permanently deleted from database.`,
    };
  }

  private parseRole(value: unknown): CorporateRole {
    const role = typeof value === 'string' ? value.trim().toUpperCase() : value;
    if (!isCorporateRole(role)) {
      throw new BadRequestException(`corporateRole must be one of ${Object.values(CorporateRole).join(', ')}`);
    }
    return role;
  }

  private async assertTenantActive(tenantId: string): Promise<void> {
    const tenant: any = await this.db.corporateTenant.findUnique({
      where: { id: tenantId },
      select: { id: true, status: true },
    });
    if (!tenant) throw new NotFoundException(`Corporate tenant ${tenantId} not found`);
    if (tenant.status !== 'ACTIVE') throw new BadRequestException(`Corporate tenant is ${tenant.status}`);
  }

  private async validateOffices(tenantId: string, officeIds: unknown): Promise<string[]> {
    if (officeIds === undefined || officeIds === null) return [];
    if (!Array.isArray(officeIds) || officeIds.some((id) => typeof id !== 'string' || !id)) {
      throw new BadRequestException('officeIds must be an array of office ids');
    }
    const unique = [...new Set(officeIds as string[])];
    if (unique.length === 0) return [];
    const found = await this.db.corporateOffice.findMany({
      where: { tenantId, id: { in: unique } },
      select: { id: true },
    });
    if (found.length !== unique.length) {
      throw new BadRequestException('Every officeId must be an office of this tenant');
    }
    return unique;
  }

  /**
   * Platform ADMIN may grant anything. A corporate caller (already holding users:invite, i.e.
   * CORP_SUPER_ADMIN) that is office-scoped may only grant a subset of its own offices, never
   * "all offices".
   */
  private assertActorMayGrant(actor: CorporateActor, _role: CorporateRole, officeIds: string[]): void {
    const actorRole = String(actor.role).toUpperCase();
    if (actorRole === UserRole.ADMIN || actorRole === UserRole.OPS) return;
    const actorScope = corporateOfficeScope(actor);
    if (!actorScope) return;
    if (officeIds.length === 0 || officeIds.some((id) => !actorScope.includes(id))) {
      throw new ForbiddenException('You can only grant access to offices inside your own office scope');
    }
  }
}
