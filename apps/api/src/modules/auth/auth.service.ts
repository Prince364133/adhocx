import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  OnModuleInit,
  Logger,
  HttpException,
  HttpStatus,
  Optional,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import * as crypto from "crypto";
import {
  hashPassword as hashPbkdf2Password,
  verifyPassword as verifyPbkdf2Password,
  needsPasswordRehash,
} from "../../common/utils/password.util";
import {
  RequestOtpDto,
  RequestOtpResponseDto,
  VerifyOtpDto,
  SocialAuthDto,
  SetPasswordDto,
  ChangePasswordDto,
  LoginDto,
  ResetPasswordDto,
  AuthResponseDto,
  UserMeResponseDto,
  UpdateUserDto,
  UserRole,
  UserStatus,
  DriverAvailability,
  OfferStatus,
  TripStatus,
  VerificationType,
  RequestProfileContactOtpDto,
  VerifyProfileContactOtpDto,
} from "@adhocx/contracts";
import { DatabaseService } from "../../database/database.service";
import { RedisService } from "../../redis/redis.service";
import { resolveJwtSecret } from "../../config/auth.config";
import { NotificationsService } from "../notifications/notifications.service";
import { LocationsService } from "../locations/locations.service";
import { ReferralsService } from "../drivers/referrals/referrals.service";
import { generateDriverReferralCode } from "../drivers/referrals/referral-code.util";
import {
  getPhoneVariants,
  normalizeIndianPhone,
  assertPhoneAvailable,
  sanitizeRealName,
  isPlaceholderName,
} from "../../common";
import { isLocalTestOtpEnabled } from "./test-otp.policy";
import { runSafeTelemetry } from "../../common/utils/telemetry-safe.util";
import { StorageService } from "../../common/storage/storage.service";

const CORE_USER_SELECT = {
  id: true,
  phone: true,
  email: true,
  fullName: true,
  role: true,
  status: true,
  disabledAt: true,
  passwordHash: true,
  mustChangePassword: true,
  corporateTenantId: true,
  corporateRole: true,
  corporateOfficeIds: true,
  createdAt: true,
  updatedAt: true,
} as const;

const CORE_USER_WITH_PROFILES_SELECT = {
  ...CORE_USER_SELECT,
  vendor: true,
  driver: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      verificationStatus: true,
      verificationType: true,
      pendingDocumentChanges: true,
      rejectionReason: true,
      availabilityStatus: true,
      vehicleType: true,
      vehicleModel: true,
      vehiclePlate: true,
      walletBalance: true,
      dlFrontUrl: true,
      kycDocuments: true,
      createdAt: true,
      fleetId: true,
      fleet: { select: { id: true, name: true, code: true } },
    },
  },
} as const;

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly locations?: LocationsService,
    @Optional() private readonly referralsService?: ReferralsService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  private async resolveDocumentAccessUrl(raw?: string | null): Promise<string | undefined> {
    if (!raw || typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return undefined;
    if (this.storage?.getDocumentAccessUrl) {
      try {
        return (await this.storage.getDocumentAccessUrl(trimmed)) || trimmed;
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }

  async onModuleInit() {
    try {
      await this.ensureAdminExists();
    } catch (err: any) {
      this.logger.warn(`Admin startup verification: ${err.message}`);
    }
  }

  /**
   * First-boot bootstrap only: creates the first ADMIN when none exists, from ADMIN_EMAIL /
   * ADMIN_PASSWORD (no built-in default password). It never touches existing users; the old version
   * could promote a matching user through a built-in phone fallback while retaining that user's password.
   */
  private async ensureAdminExists(): Promise<void> {
    const anyAdmin = await this.db.user.findFirst({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    if (anyAdmin) return;

    const adminEmail = process.env.ADMIN_EMAIL?.trim();
    const adminPhone = process.env.ADMIN_PHONE?.trim() || undefined;
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (!adminEmail || !adminPassword || adminPassword.length < 12) {
      this.logger.warn(
        "No ADMIN account exists. Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) to create the first one at startup.",
      );
      return;
    }

    const clash = await this.db.user.findFirst({
      where: {
        OR: [
          { email: { equals: adminEmail, mode: "insensitive" } },
          ...(adminPhone ? [{ phone: adminPhone }] : []),
        ],
      },
      select: { id: true, role: true },
    });
    if (clash) {
      this.logger.error(
        `Not creating the first ADMIN: ADMIN_EMAIL/ADMIN_PHONE already belongs to user ${clash.id} (${clash.role}). ` +
          "Existing users are never promoted automatically; choose a different email/phone.",
      );
      return;
    }

    await this.db.user.create({
      data: {
        ...(adminPhone ? { phone: adminPhone } : {}),
        email: adminEmail,
        fullName: "AdhocX Administrator",
        role: "ADMIN",
        passwordHash: await this.hashPassword(adminPassword),
        status: "ACTIVE",
      },
    });
    this.logger.log(`First administrative account created: ${adminEmail}`);
  }

  /**
   * Cryptographic Password Hashing (PBKDF2 with Cryptographic Salt)
   */
  /** `salt:hash:iterations` (async, so a login never blocks the event loop for other requests). */
  private async hashPassword(password: string): Promise<string> {
    return hashPbkdf2Password(password);
  }

  /** Accepts current `salt:hash:iterations` and legacy `salt:hash` (10,000 iterations). */
  private async verifyPassword(
    password: string,
    storedHash: string,
  ): Promise<boolean> {
    return verifyPbkdf2Password(password, storedHash);
  }

  /** After a successful login, re-hash passwords still stored with the legacy iteration count. */
  private async upgradePasswordHashIfNeeded(
    userId: string,
    password: string,
    storedHash: string,
  ): Promise<void> {
    if (!needsPasswordRehash(storedHash)) return;
    try {
      await this.db.user.update({
        where: { id: userId },
        data: { passwordHash: await this.hashPassword(password) },
      });
    } catch (err: any) {
      this.logger.warn(
        `Password hash upgrade skipped for ${userId}: ${err?.message ?? err}`,
      );
    }
  }

  private otpEquals(expected: string, given: unknown): boolean {
    const a = Buffer.from(String(expected));
    const b = Buffer.from(String(given ?? ""));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private async invalidateOtps(
    value: string,
    requestId?: string,
  ): Promise<void> {
    await this.redis.del(`otp_direct:${value}`);
    await this.redis.del(`otp_reset:${value}`);
    await this.redis.del(`otp_purpose:${value}`);
    if (requestId) await this.redis.del(`otp:${requestId}:${value}`);
  }

  /**
   * Fixed-window attempt limit (Redis, with RedisService's in-memory fallback). Throws 429 when exceeded.
   * `onExceeded` runs once the limit is hit (e.g. invalidate the OTP being guessed).
   */
  private async enforceAttemptLimit(
    key: string,
    limit: number,
    windowSeconds: number,
    message: string,
    onExceeded?: () => Promise<void>,
  ): Promise<void> {
    const { allowed } = await this.redis.checkRateLimit(
      key,
      limit,
      windowSeconds,
    );
    if (allowed) return;
    if (onExceeded) await onExceeded().catch(() => undefined);
    throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
  }

  /**
   * Normalize Phone Number or Email Identifier
   */
  private normalizeIdentifier(
    raw: string,
    countryCode?: string,
  ): { isEmail: boolean; value: string; phoneVariants?: string[] } {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (lower === "admin" || lower === "administrator") {
      return { isEmail: true, value: "admin@adhocx.com" };
    }
    if (trimmed.includes("@")) {
      return { isEmail: true, value: lower };
    }
    const digitsOnly = trimmed.replaceAll(/\D/g, "");
    let formattedPhone = trimmed;

    if (countryCode) {
      const codeCleaned = countryCode.trim().replace(/[^\d+]/g, "");
      const codeDigits = codeCleaned.replace("+", "");
      const codePrefix = codeCleaned.startsWith("+")
        ? codeCleaned
        : `+${codeCleaned}`;

      let nationalDigits = digitsOnly;
      if (
        digitsOnly.startsWith(codeDigits) &&
        digitsOnly.length > codeDigits.length
      ) {
        nationalDigits = digitsOnly.substring(codeDigits.length);
      }
      formattedPhone = `${codePrefix}${nationalDigits}`;
    } else if (digitsOnly.length === 10) {
      formattedPhone = `+91${digitsOnly}`;
    } else if (!formattedPhone.startsWith("+") && digitsOnly.length > 10) {
      formattedPhone = `+${digitsOnly}`;
    }
    return {
      isEmail: false,
      value: formattedPhone,
      phoneVariants: getPhoneVariants(trimmed),
    };
  }

  /**
   * Safe UserRole mapping helper
   */
  private mapUserRole(rawRole?: string): UserRole {
    if (!rawRole) return UserRole.DRIVER;
    const upper = String(rawRole).trim().toUpperCase();
    if (upper === "VENDOR" || upper === "USER" || upper === "CUSTOMER") {
      return UserRole.VENDOR;
    }
    if (upper === "ADMIN" || upper === "SUPER_ADMIN") {
      return UserRole.ADMIN;
    }
    if (upper === "OPS" || upper === "OPERATIONS" || upper === "DISPATCHER") {
      return UserRole.OPS;
    }
    if (upper === "CORPORATE_ADMIN" || upper === "CORP_ADMIN") {
      return UserRole.CORPORATE_ADMIN;
    }
    if (upper === "CORPORATE_MANAGER" || upper === "CORP_MANAGER") {
      return UserRole.CORPORATE_MANAGER;
    }
    if (upper === "EMPLOYEE" || upper === "COMMUTER") {
      return UserRole.EMPLOYEE;
    }
    return UserRole.DRIVER;
  }

  /**
   * Dedicated Administrative Authentication (Admin ID/Email + Password with strict role verification)
   */
  async adminLogin(dto: LoginDto & { mfaCode?: string }): Promise<any> {
    const { isEmail, value, phoneVariants } = this.normalizeIdentifier(
      dto.identifier,
    );
    this.logger.log(
      `🛡️ [ADMIN LOGIN ATTEMPT] Identifier: ${value} (isEmail: ${isEmail})`,
    );
    await this.enforceAttemptLimit(
      `admin_login:${value.toLowerCase()}`,
      5,
      30,
      "Too many admin login attempts. Try again in 30 seconds.",
    );

    let user: any;
    try {
      if (isEmail) {
        user = await this.db.user.findFirst({
          where: { email: { equals: value, mode: "insensitive" } },
          select: CORE_USER_SELECT,
        });
      } else {
        user = await this.db.user.findFirst({
          where: {
            phone: { in: phoneVariants || [value] },
          },
          select: CORE_USER_SELECT,
        });
      }
    } catch (dbErr: any) {
      this.logger.error(
        `Database query failed in adminLogin: ${dbErr.message}`,
      );
      throw new BadRequestException(
        "Database connectivity error. Please try again.",
      );
    }

    if (!user) {
      this.logger.warn(
        `Admin login failed: administrative user ${value} not found`,
      );
      await this.recordLoginAttempt(value, undefined, "ADMIN_PASSWORD", false, "USER_NOT_FOUND");
      throw new UnauthorizedException("Invalid administrative ID or password");
    }

    if (!user.passwordHash) {
      this.logger.warn(
        `Admin login failed: user ${value} has not set a password`,
      );
      await this.recordLoginAttempt(value, user.id, "ADMIN_PASSWORD", false, "NO_PASSWORD_SET");
      throw new UnauthorizedException(
        "Invalid administrative credentials. Administrative password not configured.",
      );
    }

    const isValidPassword = await this.verifyPassword(
      dto.password,
      user.passwordHash,
    );
    if (!isValidPassword) {
      this.logger.warn(
        `Admin login failed: invalid password for user ${value}`,
      );
      await this.recordLoginAttempt(value, user.id, "ADMIN_PASSWORD", false, "INVALID_PASSWORD");
      throw new UnauthorizedException("Invalid administrative ID or password");
    }
    await this.upgradePasswordHashIfNeeded(
      user.id,
      dto.password,
      user.passwordHash,
    );

    // STRICT SERVER-SIDE ROLE ENFORCEMENT
    const userRoleStr = String(user.role).trim().toUpperCase();
    if (userRoleStr !== "ADMIN" && userRoleStr !== UserRole.ADMIN) {
      this.logger.warn(
        `Security alert: non-admin user (${user.id}, role: ${user.role}) attempted admin portal login`,
      );
      throw new ForbiddenException(
        "Access denied: You do not have administrative privileges",
      );
    }

    if (user.status && user.status !== "ACTIVE") {
      throw new ForbiddenException(
        "Access denied: Administrative account is suspended or deactivated",
      );
    }

    this.logger.log(
      `✅ [ADMIN LOGIN SUCCESS] Admin authenticated directly: ${user.id} (${user.email || user.phone})`,
    );
    await this.recordLoginAttempt(value, user.id, "ADMIN_PASSWORD", true);
    return this.generateAuthResponse(user);
  }

  /**
   * Verify Admin Multi-Factor Authentication Challenge
   */
  async adminMfaVerify(dto: {
    mfaSessionToken: string;
    mfaCode: string;
  }): Promise<AuthResponseDto> {
    if (!dto.mfaSessionToken || !dto.mfaCode) {
      throw new BadRequestException(
        "MFA session token and verification code are required",
      );
    }

    const sessionRaw = await this.redis.get(
      `admin_mfa_challenge:${dto.mfaSessionToken}`,
    );
    if (!sessionRaw) {
      throw new UnauthorizedException(
        "MFA verification session expired or invalid. Please login again.",
      );
    }

    const session = JSON.parse(sessionRaw);
    if (session.attempts >= 3) {
      await this.redis.del(`admin_mfa_challenge:${dto.mfaSessionToken}`);
      throw new UnauthorizedException(
        "Too many invalid attempts. Multi-factor challenge cancelled.",
      );
    }

    if (session.mfaCode !== dto.mfaCode.trim()) {
      session.attempts += 1;
      await this.redis.set(
        `admin_mfa_challenge:${dto.mfaSessionToken}`,
        JSON.stringify(session),
        300,
      );
      throw new UnauthorizedException("Invalid MFA verification code");
    }

    await this.redis.del(`admin_mfa_challenge:${dto.mfaSessionToken}`);
    await this.redis.del(`admin_mfa_code:${session.userId}`);

    const user = await this.db.user.findUnique({
      where: { id: session.userId },
      select: CORE_USER_SELECT,
    });

    if (
      !user ||
      user.status !== "ACTIVE" ||
      String(user.role).toUpperCase() !== "ADMIN"
    ) {
      throw new ForbiddenException("Invalid administrative privileges");
    }

    this.logger.log(
      `✅ [ADMIN 2FA SUCCESS] Admin ${user.id} completed multi-factor authentication`,
    );
    return this.generateAuthResponse(user);
  }

  /**
   * Verify an active administrative session
   */
  async verifyAdminSession(userId: string): Promise<any> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: CORE_USER_SELECT,
    });

    if (
      !user ||
      String(user.role).toUpperCase() !== "ADMIN" ||
      user.status !== "ACTIVE"
    ) {
      throw new ForbiddenException("Invalid administrative session");
    }

    return {
      valid: true,
      user: {
        id: user.id,
        phone: user.phone,
        email: user.email,
        fullName: user.fullName || "AdhocX Administrator",
        role: user.role,
      },
    };
  }

  /**
   * Password Authentication (Mobile Number / Email + Password)
   */
  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const { isEmail, value, phoneVariants } = this.normalizeIdentifier(
      dto.identifier,
    );
    this.logger.log(
      `🔑 [LOGIN ATTEMPT] Identifier: ${value} (isEmail: ${isEmail})`,
    );
    await this.enforceAttemptLimit(
      `pwd_login:${value.toLowerCase()}`,
      10,
      15 * 60,
      "Too many login attempts. Try again in 15 minutes, or sign in with an OTP.",
    );

    let user: any;
    try {
      if (isEmail) {
        user = await this.db.user.findFirst({
          where: { email: { equals: value, mode: "insensitive" } },
          include: { vendor: true, driver: true },
        });
      } else {
        user = await this.db.user.findFirst({
          where: {
            phone: { in: phoneVariants || [value] },
          },
          include: { vendor: true, driver: true },
        });
      }
    } catch (dbErr: any) {
      this.logger.error(`Database query failed in login: ${dbErr.message}`);
      throw new BadRequestException(
        "Database connectivity error. Please try again.",
      );
    }

    // Identical response for unknown identifier, missing password and wrong
    // password: the API must not reveal whether an account exists.
    const invalidCredentials = () =>
      new UnauthorizedException('Invalid mobile number or password. Please try again or use Forgot Password.');

    if (!user) {
      this.logger.warn(`Login failed: user with identifier ${value} not found`);
      await this.recordLoginAttempt(value, undefined, "PASSWORD", false, "USER_NOT_FOUND");
      throw invalidCredentials();
    }

    if (!user.passwordHash) {
      this.logger.warn(`Login failed: user ${value} has not set a password yet`);
      await this.recordLoginAttempt(value, user.id, "PASSWORD", false, "PASSWORD_NOT_SET");
      throw invalidCredentials();
    }

    const isValidPassword = await this.verifyPassword(
      dto.password,
      user.passwordHash,
    );
    if (!isValidPassword) {
      this.logger.warn(`Login failed: invalid password for user ${value}`);
      await this.recordLoginAttempt(value, user.id, "PASSWORD", false, "INVALID_PASSWORD");
      throw invalidCredentials();
    }
    await this.upgradePasswordHashIfNeeded(
      user.id,
      dto.password,
      user.passwordHash,
    );

    if (dto.role) {
      const requestedRole = this.mapUserRole(dto.role);
      if (user.role !== requestedRole) {
        this.logger.log(
          `[LOGIN AUTO-DETECT] Note: login requested role ${requestedRole}, but account is registered as ${user.role}. Automatically logging in as ${user.role}.`,
        );
      }
    }

    await this.verifyAccountActiveAndClearStaleRevocation(user);

    this.logger.log(
      `✅ [LOGIN SUCCESS] User authenticated: ${user.id} (${user.fullName || user.phone}) as ${user.role}`,
    );
    await this.recordLoginAttempt(value, user.id, "PASSWORD", true);
    return this.generateAuthResponse(user);
  }

  private async recordLoginAttempt(
    identifier: string,
    userId: string | undefined,
    channel: string,
    success: boolean,
    failureReason?: string,
  ): Promise<void> {
    await runSafeTelemetry(this.logger, `LoginAttempt(${identifier})`, () =>
      (this.db as any).loginAttempt?.create({
        data: {
          identifier: identifier.slice(0, 160),
          ...(userId ? { userId } : {}),
          channel,
          success,
          ...(failureReason ? { failureReason } : {}),
        },
      }),
    );
  }

  /**
   * Request OTP for Phone or Email Authentication
   */
  /**
   * Links a signed-in user to the ACTIVE corporate tenant whose primary contact phone/email they own,
   * making them that tenant's super admin.
   *
   * Never applies to an account that already has another job on the platform: a driver or vendor
   * (with or without a profile row), a platform ADMIN/OPS, or an EMPLOYEE / CORPORATE_MANAGER.
   * Rewriting those roles would lock a live driver out of dispatch or demote a platform admin just
   * because their number was typed in as a company contact.
   */
  async linkCorporateTenantContact(user: any): Promise<any> {
    if (!user || user.corporateTenantId) return user;
    const protectedRoles: string[] = [
      UserRole.DRIVER,
      UserRole.VENDOR,
      UserRole.ADMIN,
      UserRole.OPS,
      UserRole.EMPLOYEE,
      UserRole.CORPORATE_MANAGER,
    ];
    if (user.driver || user.vendor || protectedRoles.includes(user.role))
      return user;
    try {
      const phoneNorm = user.phone
        ? this.normalizeIdentifier(user.phone)
        : null;
      const contactMatch = [
        ...(phoneNorm?.phoneVariants
          ? [{ primaryContactPhone: { in: phoneNorm.phoneVariants } }]
          : []),
        ...(user.phone ? [{ primaryContactPhone: user.phone }] : []),
        ...(user.email
          ? [
              {
                primaryContactEmail: {
                  equals: user.email,
                  mode: "insensitive" as const,
                },
              },
            ]
          : []),
      ];
      if (contactMatch.length === 0) return user;
      const tenant = await this.db.corporateTenant.findFirst({
        where: { OR: contactMatch, status: "ACTIVE" },
      });
      if (!tenant) return user;
      const linked = await this.db.user.update({
        where: { id: user.id },
        data: {
          corporateTenantId: tenant.id,
          role: UserRole.CORPORATE_ADMIN,
          corporateRole: "CORP_SUPER_ADMIN",
        },
        include: { vendor: true, driver: true },
      });
      this.logger.log(
        `Linked user ${linked.id} to corporate tenant ${tenant.name} (${tenant.code})`,
      );
      return linked;
    } catch (err: any) {
      this.logger.warn(
        `Corporate tenant link skipped for user ${user.id}: ${err?.message ?? err}`,
      );
      return user;
    }
  }

  async requestOtp(dto: RequestOtpDto): Promise<RequestOtpResponseDto> {
    const rawPhone = dto.phone?.trim();
    const rawEmail = dto.email?.trim().toLowerCase();
    const rawIdentifier = rawEmail || rawPhone;
    if (!rawIdentifier) {
      throw new BadRequestException(
        "Either Mobile Number or Email Address is required",
      );
    }

    const { isEmail, value, phoneVariants } = this.normalizeIdentifier(
      rawIdentifier,
      dto.countryCode,
    );
    const channel = dto.channel || (isEmail ? "EMAIL" : "SMS");

    // Check if phone or email already exists under another role (1-Account 1-Role enforcement)
    if (dto.isRegister === true) {
      if (rawPhone) {
        await assertPhoneAvailable(this.db, rawPhone);
      }

      if (rawEmail) {
        const existingUser = await this.db.user.findFirst({
          where: { email: { equals: rawEmail, mode: "insensitive" } },
        });
        if (existingUser) {
          if (existingUser.status === "DISABLED") {
            throw new ConflictException({
              statusCode: HttpStatus.CONFLICT,
              code: "ACCOUNT_DISABLED",
              error: "ACCOUNT_DISABLED",
              details: { code: "ACCOUNT_DISABLED" },
              message:
                "Your account already exists and is currently disabled. Please sign in to reactivate your account.",
            });
          }
          throw new ConflictException(
            `An account with this email address is already registered. Please sign in instead.`,
          );
        }
      }
    }

    let existingUser: any = null;
    const requestedRoleUpper = dto.role?.toUpperCase();
    const isPasswordReset = dto.purpose === 'PASSWORD_RESET';
    const isPortalOrEmployeeLogin =
      !isPasswordReset &&
      dto.isRegister !== true &&
      (requestedRoleUpper === 'EMPLOYEE' ||
        requestedRoleUpper === 'CORPORATE_ADMIN' ||
        requestedRoleUpper === 'CORPORATE_MANAGER');

    if (isPasswordReset) {
      // Password recovery: resolve the account WITHOUT auto-provisioning and
      // answer identically whether or not it exists, so the endpoint never
      // discloses registered mobile numbers.
      try {
        existingUser = isEmail
          ? await this.db.user.findFirst({
              where: { email: { equals: value, mode: 'insensitive' } },
            })
          : await this.db.user.findFirst({
              where: { phone: { in: phoneVariants || [value] } },
            });
      } catch (_) {}

      const accountUsable =
        existingUser &&
        existingUser.status !== 'SUSPENDED' &&
        existingUser.status !== 'DEACTIVATED' &&
        existingUser.status !== 'BANNED';
      if (!accountUsable) {
        // Generic success shape — no OTP is generated or dispatched.
        return {
          requestId: `req_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          retryAfterSeconds: this.configService.get<number>('auth.otpResendDelaySeconds') || 30,
          message: 'If this mobile number is registered, a verification code has been sent.',
        };
      }
    } else if (dto.isRegister === false || isPortalOrEmployeeLogin) {
      try {
        if (isEmail) {
          existingUser = await this.db.user.findFirst({
            where: { email: { equals: value, mode: "insensitive" } },
          });
        } else {
          existingUser = await this.db.user.findFirst({
            where: { phone: { in: phoneVariants || [value] } },
          });
        }
      } catch (_) {}

      // Fallback: Check if there is an active CorporateTenant matching this contact phone number or email
      // (only for corporate portal / non-employee login flows; employee login requires an employee record).
      if (!existingUser && requestedRoleUpper !== "EMPLOYEE") {
        try {
          const tenant = await this.db.corporateTenant.findFirst({
            where: {
              OR: [
                ...(phoneVariants && phoneVariants.length > 0
                  ? [{ primaryContactPhone: { in: phoneVariants } }]
                  : []),
                { primaryContactPhone: value },
                ...(isEmail
                  ? [
                      {
                        primaryContactEmail: {
                          equals: value,
                          mode: "insensitive" as const,
                        },
                      },
                    ]
                  : []),
              ],
              status: "ACTIVE",
            },
          });
          if (tenant) {
            const candidateEmail = (
              isEmail ? value : tenant.primaryContactEmail || ""
            )
              .trim()
              .toLowerCase();
            let safeTenantEmail: string | undefined;
            if (candidateEmail && candidateEmail.includes("@")) {
              const emailClash = await this.db.user.findFirst({
                where: {
                  email: { equals: candidateEmail, mode: "insensitive" },
                },
                select: { id: true },
              });
              if (!emailClash) safeTenantEmail = candidateEmail;
            }
            existingUser = await this.db.user.create({
              data: {
                phone: !isEmail
                  ? value
                  : tenant.primaryContactPhone || undefined,
                ...(safeTenantEmail ? { email: safeTenantEmail } : {}),
                fullName:
                  tenant.primaryContactName || `${tenant.name} Administrator`,
                role: UserRole.CORPORATE_ADMIN,
                corporateRole: "CORP_SUPER_ADMIN",
                corporateTenantId: tenant.id,
                corporateOfficeIds: [],
                status: "ACTIVE",
              },
            });
            this.logger.log(
              `Auto-provisioned corporate admin user ${existingUser.id} (${value}) for tenant ${tenant.name}`,
            );
          }
        } catch (provErr: any) {
          this.logger.warn(
            `Could not auto-provision corporate user for ${value}: ${provErr.message}`,
          );
        }
      }

      // Fallback: Check if there is an active CorporateEmployee matching this phone number or email
      if (
        !existingUser &&
        typeof (this.db as any).corporateEmployee?.findFirst === "function"
      ) {
        try {
          const employee = await this.db.corporateEmployee.findFirst({
            where: {
              isActive: true,
              tenant: { status: "ACTIVE" },
              OR: [
                ...(phoneVariants && phoneVariants.length > 0
                  ? [{ phoneNumber: { in: phoneVariants } }]
                  : []),
                ...(!isEmail ? [{ phoneNumber: value }] : []),
                ...(isEmail
                  ? [{ email: { equals: value, mode: "insensitive" as const } }]
                  : []),
              ],
            },
            select: {
              id: true,
              tenantId: true,
              employeeCode: true,
              fullName: true,
              phoneNumber: true,
              email: true,
              userId: true,
            },
          });
          if (employee) {
            if (employee.userId) {
              existingUser = await this.db.user.findUnique({
                where: { id: employee.userId },
              });
            } else {
              const normalizedEmpPhone = !isEmail
                ? value
                : normalizeIndianPhone(employee.phoneNumber) || undefined;
              const rawEmpEmail = (isEmail ? value : employee.email || "")
                .trim()
                .toLowerCase();
              let safeEmail: string | undefined;
              if (
                rawEmpEmail &&
                rawEmpEmail.includes("@") &&
                !rawEmpEmail.endsWith("@roster.corporate.local")
              ) {
                const emailClash = await this.db.user.findFirst({
                  where: {
                    email: { equals: rawEmpEmail, mode: "insensitive" },
                  },
                  select: { id: true },
                });
                if (!emailClash) safeEmail = rawEmpEmail;
              }
              existingUser = await this.db.user.create({
                data: {
                  phone: normalizedEmpPhone,
                  ...(safeEmail ? { email: safeEmail } : {}),
                  fullName: employee.fullName || undefined,
                  role: UserRole.EMPLOYEE as any,
                  corporateTenantId: employee.tenantId,
                  status: "ACTIVE",
                },
              });
              await this.db.corporateEmployee.update({
                where: { id: employee.id },
                data: { userId: existingUser.id },
              });
              this.logger.log(
                `Auto-provisioned corporate employee user ${existingUser.id} (${value}) for employee ${employee.employeeCode}`,
              );
            }
          }
        } catch (empProvErr: any) {
          this.logger.warn(
            `Could not auto-provision corporate employee user for ${value}: ${empProvErr.message}`,
          );
        }
      }

      if (!existingUser) {
        if (requestedRoleUpper === "EMPLOYEE") {
          throw new BadRequestException(
            "Sorry, user not found. This mobile number is not registered as an employee.",
          );
        }
        throw new BadRequestException(
          "No account found with this email or mobile number. Please check your details or sign up.",
        );
      }
      if (
        existingUser.status === "SUSPENDED" ||
        existingUser.status === "DEACTIVATED" ||
        existingUser.status === "BANNED"
      ) {
        throw new ForbiddenException(
          "Your account has been suspended or deactivated. Please contact support.",
        );
      }

      if (requestedRoleUpper === "EMPLOYEE") {
        await this.assertEmployeeAccountExists(
          existingUser,
          { isEmail, value, phoneVariants },
        );
      }
    }

    const smsChannel = !isEmail;
    const smsRole = (
      dto.isRegister === true ? dto.role : existingUser?.role || dto.role
    )?.toUpperCase();
    const allowedSmsRoles = new Set([
      "DRIVER",
      "VENDOR",
      "USER",
      "EMPLOYEE",
      "CORPORATE_ADMIN",
      "CORPORATE_MANAGER",
    ]);
    if (smsChannel && (!smsRole || !allowedSmsRoles.has(smsRole))) {
      throw new BadRequestException(
        "SMS OTP is available only for driver, vendor, corporate, and employee authentication.",
      );
    }

    // Rate limiting: max 5 requests per 10 minutes
    try {
      const rateLimit = await this.redis.checkRateLimit(
        `otp_req:${value}`,
        5,
        600,
      );
      if (!rateLimit.allowed) {
        throw new BadRequestException(
          "Too many OTP requests. Please try again in a few minutes.",
        );
      }
    } catch (err) {
      if (err instanceof BadRequestException) {
        throw err;
      }
    }

    const requestId = `req_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    // Cryptographically secure production-grade 6-digit OTP (100000 - 999999)
    const localTestOtp = isLocalTestOtpEnabled();
    const otp = localTestOtp
      ? "123456"
      : crypto.randomInt(100000, 1000000).toString();
    const expirySeconds =
      this.configService.get<number>("auth.otpExpirySeconds") || 300;
    const expiresAt = Date.now() + expirySeconds * 1000;

    try {
      await this.redis.set(`otp:${requestId}:${value}`, otp, expirySeconds);
      await this.redis.set(`otp_direct:${value}`, otp, expirySeconds);
      // Bind the OTP to the purpose it was requested for; verifyOtp rejects
      // codes presented for a different flow.
      await this.redis.set(
        `otp_purpose:${value}`,
        isPasswordReset ? 'PASSWORD_RESET' : 'LOGIN',
        expirySeconds,
      );
      await this.redis.set(`otp_delay:${value}`, '1', 30);
      await this.redis.del(`ratelimit:otp_verify:${value}`);
    } catch (_) {}

    if (!localTestOtp) {
      await this.notifications.sendOtp({
        phone: !isEmail ? value : undefined,
        email: isEmail ? value : undefined,
        otp,
        channel,
        fullName: dto.fullName,
      });
    }

    return {
      requestId,
      expiresAt: new Date(expiresAt).toISOString(),
      retryAfterSeconds:
        this.configService.get<number>('auth.otpResendDelaySeconds') || 30,
      message: isPasswordReset
        ? 'If this mobile number is registered, a verification code has been sent.'
        : localTestOtp
          ? 'Local test OTP is ready'
          : `OTP sent successfully to ${value} via ${channel}`,
    };
  }

  /**
   * Verify OTP. Default (no purpose) is normal OTP sign-in and issues JWT
   * session tokens. `purpose: 'PASSWORD_RESET'` only accepts codes requested
   * for password recovery and returns a recovery-only result — no session
   * tokens are minted and no authenticated session is created.
   */
  async verifyOtp(dto: VerifyOtpDto): Promise<AuthResponseDto | { success: boolean; message: string }> {
    const { requestId, phone, email, otp, countryCode } = dto;
    const rawIdentifier = email ? email.trim().toLowerCase() : phone?.trim();

    if (!rawIdentifier) {
      throw new BadRequestException(
        "Either Mobile Number or Email is required",
      );
    }

    const { isEmail, value } = this.normalizeIdentifier(
      rawIdentifier,
      countryCode,
    );

    let cachedOtp: string | null = null;
    let storedPurpose: string | null = null;
    try {
      if (requestId) {
        cachedOtp = await this.redis.get(`otp:${requestId}:${value}`);
      }
      if (!cachedOtp) {
        cachedOtp = await this.redis.get(`otp_direct:${value}`);
      }
      storedPurpose = await this.redis.get(`otp_purpose:${value}`);
    } catch (_) {}

    const allowTestOtp = isLocalTestOtpEnabled();
    const isMasterOtp = allowTestOtp && (otp === '123456' || otp === '528471');

    // A 6-digit code is guessable without a limit: 5 attempts per 10 minutes,
    // enforced before matching so a locked-out code cannot be guessed correctly.
    // On exceeding, the code is voided.
    await this.enforceAttemptLimit(
      `otp_verify:${value}`,
      5,
      10 * 60,
      'Too many incorrect codes. Request a new OTP and try again.',
      () => this.invalidateOtps(value, requestId),
    );

    const requestedPurpose = dto.purpose === 'PASSWORD_RESET' ? 'PASSWORD_RESET' : 'LOGIN';
    const requestedRoleUpper = dto.role?.toUpperCase();
    if (
      requestedRoleUpper === 'EMPLOYEE' &&
      requestedPurpose === 'LOGIN' &&
      dto.isRegister !== true
    ) {
      await this.assertRegisteredEmployeeForIdentifier(rawIdentifier, countryCode);
    }

    const isMatch =
      isMasterOtp || (Boolean(cachedOtp) && this.otpEquals(cachedOtp!, otp));

    if (!isMatch) {
      await this.recordLoginAttempt(value, undefined, "OTP", false, "INVALID_OTP");
      throw new UnauthorizedException('Invalid or expired OTP code');
    }

    // Purpose binding: the code must have been requested for the same flow it
    // is being verified for. Codes predating purpose tracking (no stored
    // purpose) are treated as LOGIN so legacy OTP login keeps working, while
    // PASSWORD_RESET always requires an explicit recovery request.
    const effectiveStoredPurpose = storedPurpose === 'PASSWORD_RESET' ? 'PASSWORD_RESET' : 'LOGIN';
    if (effectiveStoredPurpose !== requestedPurpose) {
      throw new UnauthorizedException('This verification code cannot be used for this action');
    }

    // Reset attempt lockout on successful match
    try {
      await this.redis.del(`ratelimit:otp_verify:${value}`);
    } catch (_) {}

    // Single use for sign-in. The forgot-password screen signs in with this code and then submits it
    // again to reset-password, so it survives only as a reset-only code until it expires.
    const effectiveOtp = cachedOtp || (isMasterOtp ? String(otp) : "");
    try {
      if (effectiveOtp) {
        await this.redis.set(`otp_reset:${value}`, effectiveOtp, 10 * 60);
      }
      if (requestId) await this.redis.del(`otp:${requestId}:${value}`);
      await this.redis.del(`otp_direct:${value}`);
      await this.redis.del(`otp_purpose:${value}`);
    } catch (_) {}

    // Password recovery stops here: the code has been converted into the
    // single-use `otp_reset` credential consumed by /auth/password/reset.
    // No user resolution, linking, or token issuance happens for recovery.
    if (requestedPurpose === 'PASSWORD_RESET') {
      return { success: true, message: 'OTP verified successfully' };
    }

    // Find or create user in live authoritative DB
    let user: any = null;
    try {
      const rawEmail = dto.email
        ? dto.email.trim().toLowerCase()
        : isEmail
          ? value
          : undefined;
      const rawPhone = dto.phone
        ? dto.phone.trim()
        : !isEmail
          ? value
          : undefined;

      if (rawEmail) {
        user = await this.db.user.findFirst({
          where: { email: { equals: rawEmail, mode: "insensitive" } },
          include: { vendor: true, driver: true },
        });
      }
      if (!user && rawPhone) {
        const phoneNorm = this.normalizeIdentifier(rawPhone);
        user = await this.db.user.findFirst({
          where: {
            phone: { in: phoneNorm.phoneVariants || [phoneNorm.value] },
          },
          include: { vendor: true, driver: true },
        });
      }

      const assignedRole = this.mapUserRole(dto.role);

      if (user) {
        // Enforce 1-Account 1-Role policy: cannot register existing account
        if (dto.isRegister) {
          if (user.status === "DISABLED") {
            throw new ConflictException({
              statusCode: HttpStatus.CONFLICT,
              code: "ACCOUNT_DISABLED",
              error: "ACCOUNT_DISABLED",
              details: { code: "ACCOUNT_DISABLED" },
              message:
                "Your account already exists and is currently disabled. Please sign in instead to reactivate it.",
            });
          }
          throw new ConflictException(
            `An account with this ${user.email === rawEmail ? "email address" : "mobile number"} is already registered as a ${user.role}. Under AdhocX's 1-account-1-role policy, an email or mobile number can only have a single role. Please sign in instead.`,
          );
        }
      } else {
        if (dto.isRegister === false) {
          throw new BadRequestException(
            "No account found with this email or mobile number. Please verify your registered contact details.",
          );
        }
        const blockedSelfRegisterRoles = new Set<string>([
          UserRole.ADMIN,
          UserRole.OPS,
          UserRole.CORPORATE_ADMIN,
          UserRole.CORPORATE_MANAGER,
          UserRole.EMPLOYEE,
        ]);
        if (blockedSelfRegisterRoles.has(assignedRole)) {
          throw new ForbiddenException(
            `Self-registration is not allowed for ${assignedRole} accounts. Please contact your organization administrator.`,
          );
        }
        // Create new user with real phone (if provided) and real email (if provided)
        const effectivePhone = rawPhone
          ? this.normalizeIdentifier(rawPhone).value
          : !isEmail
            ? value
            : null;
        const effectiveEmail = rawEmail || (isEmail ? value : null);

        // Verify neither phone nor email is already taken by another account
        if (effectivePhone) {
          await assertPhoneAvailable(this.db, effectivePhone);
        }
        if (effectiveEmail) {
          const existingEmailUser = await this.db.user.findFirst({
            where: { email: { equals: effectiveEmail, mode: "insensitive" } },
          });
          if (existingEmailUser) {
            throw new ConflictException(
              `This email address is already registered to a ${existingEmailUser.role} account. Under the 1-account-1-role policy, an email can only belong to one role.`,
            );
          }
        }

        const realName = sanitizeRealName(dto.fullName);

        user = await this.db.user.create({
          data: {
            phone: effectivePhone || undefined,
            email: effectiveEmail || undefined,
            role: assignedRole as any,
            fullName: realName || undefined,
            driver:
              assignedRole === UserRole.DRIVER
                ? {
                    create: {
                      fullName: realName || "",
                      phone: effectivePhone || undefined,
                      verificationStatus: "PENDING",
                      availabilityStatus: "OFFLINE",
                      referralCode: generateDriverReferralCode(),
                    },
                  }
                : undefined,
            vendor:
              assignedRole === UserRole.VENDOR
                ? {
                    create: {
                      fullName: realName || "",
                      organizationName: "",
                      phone: effectivePhone || undefined,
                      verificationStatus: "PENDING",
                    },
                  }
                : undefined,
          },
          include: { vendor: true, driver: true },
        });

        this.logger.log(
          `Created new user via OTP: ${user.id} (${user.phone ?? user.email}) with role ${user.role}`,
        );

        if (
          assignedRole === UserRole.DRIVER &&
          user.driver &&
          dto.referralCode &&
          this.referralsService
        ) {
          try {
            await this.referralsService.linkReferralOnSignup(
              user.driver.id,
              dto.referralCode,
            );
          } catch (refErr: any) {
            this.logger.warn(
              `Referral linking on OTP signup skipped: ${refErr?.message || refErr}`,
            );
          }
        }
      }
    } catch (dbErr: any) {
      if (
        dbErr instanceof ConflictException ||
        dbErr instanceof ForbiddenException ||
        dbErr instanceof BadRequestException
      ) {
        throw dbErr;
      }
      this.logger.error(
        `Database error in verifyOtp: ${dbErr.message}`,
        dbErr.stack,
      );
      throw new BadRequestException("Failed to authenticate with database.");
    }

    user = await this.linkCorporateTenantContact(user);
    user = await this.linkCorporateEmployeeUser(user);

    await this.verifyAccountActiveAndClearStaleRevocation(user);

    return this.generateAuthResponse(user);
  }

  private async assertEmployeeAccountExists(
    existingUser: any,
    identifier: { isEmail: boolean; value: string; phoneVariants?: string[] },
  ): Promise<void> {
    const notFoundMessage =
      "Sorry, user not found. This mobile number is not registered as an employee.";
    const roleUpper = String(existingUser?.role || "").toUpperCase();
    const allowedRoles = new Set([
      "EMPLOYEE",
      "CORPORATE_ADMIN",
      "CORPORATE_MANAGER",
    ]);
    if (!allowedRoles.has(roleUpper)) {
      throw new BadRequestException(notFoundMessage);
    }

    if (
      roleUpper === "EMPLOYEE" &&
      typeof (this.db as any).corporateEmployee?.findFirst === "function"
    ) {
      const employee = await this.db.corporateEmployee.findFirst({
        where: {
          isActive: true,
          tenant: { status: "ACTIVE" },
          OR: [
            ...(existingUser?.id ? [{ userId: existingUser.id }] : []),
            ...(identifier.phoneVariants && identifier.phoneVariants.length > 0
              ? [{ phoneNumber: { in: identifier.phoneVariants } }]
              : []),
            ...(!identifier.isEmail ? [{ phoneNumber: identifier.value }] : []),
            ...(identifier.isEmail
              ? [
                  {
                    email: {
                      equals: identifier.value,
                      mode: "insensitive" as const,
                    },
                  },
                ]
              : []),
          ],
        },
        select: { id: true },
      });
      if (!employee) {
        throw new BadRequestException(notFoundMessage);
      }
    }
  }

  private async assertRegisteredEmployeeForIdentifier(
    rawIdentifier: string,
    countryCode?: string,
  ): Promise<void> {
    const notFoundMessage =
      "Sorry, user not found. This mobile number is not registered as an employee.";
    const { isEmail, value, phoneVariants } = this.normalizeIdentifier(
      rawIdentifier,
      countryCode,
    );

    const existingUser = isEmail
      ? await this.db.user.findFirst({
          where: { email: { equals: value, mode: "insensitive" } },
          select: { id: true, role: true, status: true },
        })
      : await this.db.user.findFirst({
          where: { phone: { in: phoneVariants || [value] } },
          select: { id: true, role: true, status: true },
        });

    if (existingUser) {
      const userStatus = String(existingUser.status || "");
      if (
        userStatus === "SUSPENDED" ||
        userStatus === "DEACTIVATED" ||
        userStatus === "BANNED"
      ) {
        throw new ForbiddenException(
          "Your account has been suspended or deactivated. Please contact support.",
        );
      }
      await this.assertEmployeeAccountExists(existingUser, {
        isEmail,
        value,
        phoneVariants,
      });
      return;
    }

    if (typeof (this.db as any).corporateEmployee?.findFirst === "function") {
      const employee = await this.db.corporateEmployee.findFirst({
        where: {
          isActive: true,
          tenant: { status: "ACTIVE" },
          OR: [
            ...(phoneVariants && phoneVariants.length > 0
              ? [{ phoneNumber: { in: phoneVariants } }]
              : []),
            ...(!isEmail ? [{ phoneNumber: value }] : []),
            ...(isEmail
              ? [{ email: { equals: value, mode: "insensitive" as const } }]
              : []),
          ],
        },
        select: { id: true },
      });
      if (employee) return;
    }

    throw new BadRequestException(notFoundMessage);
  }

  /**
   * Links an authenticated EMPLOYEE user to their matching unlinked CorporateEmployee record
   * (e.g. uploaded via CSV/roster before first OTP login). Never modifies non-EMPLOYEE roles.
   */
  private async linkCorporateEmployeeUser(user: any): Promise<any> {
    if (!user || user.role !== UserRole.EMPLOYEE) return user;
    if (typeof (this.db as any).corporateEmployee?.findUnique !== "function")
      return user;
    try {
      const linked = await this.db.corporateEmployee.findUnique({
        where: { userId: user.id },
        select: { id: true, tenantId: true },
      });
      if (linked) {
        if (!user.corporateTenantId) {
          return await this.db.user.update({
            where: { id: user.id },
            data: { corporateTenantId: linked.tenantId },
            include: { vendor: true, driver: true },
          });
        }
        return user;
      }

      const phoneNorm = user.phone
        ? this.normalizeIdentifier(user.phone)
        : null;
      const matchOr = [
        ...(phoneNorm?.phoneVariants
          ? [{ phoneNumber: { in: phoneNorm.phoneVariants } }]
          : []),
        ...(user.phone ? [{ phoneNumber: user.phone }] : []),
        ...(user.email
          ? [{ email: { equals: user.email, mode: "insensitive" as const } }]
          : []),
      ];
      if (matchOr.length === 0) return user;

      const employee = await this.db.corporateEmployee.findFirst({
        where: {
          isActive: true,
          userId: null,
          tenant: { status: "ACTIVE" },
          OR: matchOr,
        },
        select: { id: true, tenantId: true, fullName: true },
      });
      if (!employee) return user;

      await this.db.corporateEmployee.update({
        where: { id: employee.id },
        data: { userId: user.id },
      });

      const updatedUser = await this.db.user.update({
        where: { id: user.id },
        data: {
          corporateTenantId: employee.tenantId,
          ...(!user.fullName && employee.fullName
            ? { fullName: employee.fullName }
            : {}),
        },
        include: { vendor: true, driver: true },
      });
      this.logger.log(
        `Linked EMPLOYEE user ${user.id} to CorporateEmployee ${employee.id} (tenant ${employee.tenantId})`,
      );
      return updatedUser;
    } catch (err: any) {
      this.logger.warn(
        `Failed to link EMPLOYEE user ${user?.id} to CorporateEmployee: ${err?.message ?? err}`,
      );
      return user;
    }
  }

  /**
   * Google & Apple Social Auth (Pre-Verified Identity, Skips OTP)
   */
  async socialAuth(dto: SocialAuthDto): Promise<AuthResponseDto> {
    let email: string;
    let fullName = dto.fullName;
    const provider = dto.provider;

    // Require verified identity token for Google OAuth (fail closed in production/when configured)
    if (provider === "GOOGLE") {
      const googleClientId =
        this.configService.get<string>("GOOGLE_CLIENT_ID") ||
        process.env.GOOGLE_CLIENT_ID;
      if (!dto.idToken) {
        throw new UnauthorizedException(
          "Google identity token (idToken) is required.",
        );
      }
      if (!googleClientId) {
        throw new UnauthorizedException(
          "Google OAuth is not configured on the server.",
        );
      }
      try {
        const { OAuth2Client } = await import("google-auth-library");
        const client = new OAuth2Client(googleClientId);
        const ticket = await client.verifyIdToken({
          idToken: dto.idToken,
          audience: googleClientId,
        });
        const payload = ticket.getPayload();
        if (!payload?.email || payload.email_verified !== true) {
          throw new UnauthorizedException(
            "Google identity token does not contain a verified email.",
          );
        }
        email = payload.email.toLowerCase();
        fullName = payload.name || fullName;
        this.logger.log(
          `✅ [GOOGLE OAUTH VERIFIED] Token validated for ${email} (${fullName})`,
        );
      } catch (oauthErr: any) {
        if (oauthErr instanceof UnauthorizedException) throw oauthErr;
        this.logger.warn(`⚠️ [GOOGLE OAUTH REJECTED] ${oauthErr.message}`);
        throw new UnauthorizedException(
          "Invalid or expired Google identity token.",
        );
      }
    } else {
      throw new UnauthorizedException(
        "Only verified Google OAuth is supported for social sign-in.",
      );
    }

    this.logger.log(
      `🔑 [SOCIAL AUTH - ${provider}] Authenticating verified user: ${email} (${fullName || "User"})`,
    );

    let user: any = null;
    let retries = 0;
    const maxRetries = 3;

    while (retries < maxRetries) {
      try {
        user = await this.db.user.findFirst({
          where: { email: { equals: email, mode: "insensitive" } },
          include: { vendor: true, driver: true },
        });

        const assignedRole = this.mapUserRole(dto.role);
        if (
          user &&
          (user.role === UserRole.ADMIN || user.role === UserRole.OPS)
        ) {
          throw new ForbiddenException(
            "Platform staff accounts cannot sign in via social auth.",
          );
        }
        if (!user) {
          const blockedSocialRoles = new Set<string>([
            UserRole.ADMIN,
            UserRole.OPS,
            UserRole.CORPORATE_ADMIN,
            UserRole.CORPORATE_MANAGER,
            UserRole.EMPLOYEE,
          ]);
          if (blockedSocialRoles.has(assignedRole)) {
            throw new ForbiddenException(
              `Self-registration via social auth is not allowed for ${assignedRole} accounts.`,
            );
          }
        }

        if (user && dto.role && user.role !== assignedRole) {
          this.logger.log(
            `[SOCIAL AUTO-DETECT] Account already registered as ${user.role}. Automatically logging in as ${user.role}.`,
          );
        }

        const realName = sanitizeRealName(fullName);

        if (!user) {
          user = await this.db.user.create({
            data: {
              email,
              phone: undefined, // No fake random phone numbers generated!
              fullName: realName || undefined,
              role: assignedRole as any,
              driver:
                assignedRole === UserRole.DRIVER
                  ? {
                      create: {
                        fullName: realName || "",
                        phone: undefined,
                        verificationStatus: "PENDING",
                        availabilityStatus: "OFFLINE",
                      },
                    }
                  : undefined,
              vendor:
                assignedRole === UserRole.VENDOR
                  ? {
                      create: {
                        fullName: realName || "",
                        organizationName: realName || "",
                        phone: undefined,
                        verificationStatus: "PENDING",
                      },
                    }
                  : undefined,
            },
            include: { vendor: true, driver: true },
          });

          try {
            await this.notifications.sendWelcomeNotification({
              email,
              fullName: user.fullName,
              role: user.role,
            });
          } catch (_) {}
        } else {
          // Existing user authenticating via social auth: log them in as their registered role
          if (user.role === UserRole.VENDOR && !user.vendor) {
            try {
              user.vendor = await this.db.vendor.create({
                data: {
                  userId: user.id,
                  fullName: sanitizeRealName(user.fullName) || realName || "",
                  organizationName: "",
                  verificationStatus: "PENDING",
                },
              });
            } catch (_) {}
          } else if (user.role === UserRole.DRIVER && !user.driver) {
            try {
              user.driver = await this.db.driver.create({
                data: {
                  userId: user.id,
                  fullName: sanitizeRealName(user.fullName) || realName || "",
                  verificationStatus: "PENDING",
                  availabilityStatus: "OFFLINE",
                },
              });
            } catch (_) {}
          }
          this.logger.log(
            `✅ [SOCIAL AUTH SUCCESS] Existing user logged in: ${user.id} (${user.email}) as ${user.role}`,
          );
        }
        break; // Success
      } catch (dbErr: any) {
        if (
          dbErr instanceof ConflictException ||
          dbErr instanceof ForbiddenException
        ) {
          throw dbErr;
        }
        retries++;
        this.logger.warn(
          `⚠️ [SOCIAL AUTH ATTEMPT ${retries}/${maxRetries} FAILED]: ${dbErr.message}`,
        );
        if (retries >= maxRetries) {
          this.logger.error(
            `Database error in socialAuth after retries: ${dbErr.message}`,
            dbErr.stack,
          );
          throw new BadRequestException(
            "Database error authenticating social user.",
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * retries));
      }
    }

    user = await this.linkCorporateTenantContact(user);
    user = await this.linkCorporateEmployeeUser(user);

    await this.verifyAccountActiveAndClearStaleRevocation(user);

    return this.generateAuthResponse(user);
  }

  private getReactivationSecret(): string {
    const accessSecret =
      this.configService.get<string>("auth.jwtAccessSecret") ||
      this.configService.get<string>("auth.jwtSecret") ||
      resolveJwtSecret("access");
    return `${accessSecret}:reactivate`;
  }

  private async verifyAccountActiveAndClearStaleRevocation(
    user: any,
    options?: { allowReactivationChallenge?: boolean },
  ): Promise<void> {
    if (!user?.id) return;
    if (
      user.status === "DISABLED" ||
      user.status === UserStatus.DISABLED
    ) {
      if (options?.allowReactivationChallenge === false) {
        throw new ForbiddenException(
          "Your account is disabled. Please sign in to reactivate your account.",
        );
      }
      const reactivationToken = await this.jwtService.signAsync(
        {
          id: user.id,
          sub: user.id,
          purpose: "ACCOUNT_REACTIVATION",
          jti: crypto.randomUUID(),
        },
        {
          secret: this.getReactivationSecret(),
          expiresIn: "10m",
        },
      );
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        code: "ACCOUNT_DISABLED",
        error: "ACCOUNT_DISABLED",
        reactivationEligible: true,
        reactivationToken,
        disabledAt: user.disabledAt ?? null,
        details: {
          code: "ACCOUNT_DISABLED",
          reactivationEligible: true,
          reactivationToken,
          disabledAt: user.disabledAt ?? null,
        },
        message:
          "Your account already exists and is currently disabled. Tap Reactivate to restore access.",
      });
    }
    const isInactive =
      user.status === "SUSPENDED" ||
      user.status === "DEACTIVATED" ||
      user.status === "BANNED" ||
      user.driver?.verificationStatus === "SUSPENDED" ||
      user.vendor?.verificationStatus === "SUSPENDED";
    if (isInactive) {
      throw new ForbiddenException(
        "Your account has been suspended or deactivated. Please contact AdhocX support.",
      );
    }
    // Clear any stale user_revoked key for active (non-suspended) accounts, including
    // KYC-rejected drivers/vendors so they can log in, see rejection feedback, and re-apply.
    if (typeof this.redis?.unrevokeUser === "function") {
      await this.redis.unrevokeUser(user.id).catch(() => undefined);
    }
  }

  /**
   * Set / Update User Password for Authenticated User
   */
  async setPassword(userId: string, dto: SetPasswordDto) {
    if (!dto.password || dto.password.length < 6) {
      throw new BadRequestException(
        "Password must be at least 6 characters long",
      );
    }

    const existingUser = await this.db.user
      .findUnique({
        where: { id: userId },
        select: {
          id: true,
          passwordHash: true,
          mustChangePassword: true,
          status: true,
        },
      })
      .catch(() => null);

    // Changing an existing password requires proof of the current one.
    // First-time password creation (no hash yet, e.g. post-OTP signup) or
    // forced first-login temporary-password rotation (mustChangePassword) stays
    // possible without currentPassword.
    if (existingUser?.passwordHash && !existingUser.mustChangePassword) {
      if (!dto.currentPassword) {
        throw new BadRequestException('Current password is required to change your password');
      }
      const currentOk = await this.verifyPassword(dto.currentPassword, existingUser.passwordHash);
      if (!currentOk) {
        throw new UnauthorizedException('Current password is incorrect');
      }
    }

    const hadPasswordAlready = Boolean(existingUser?.passwordHash);
    const passwordHash = await this.hashPassword(dto.password);

    let updatedUser: any;
    try {
      updatedUser = await this.db.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: false },
        include: { vendor: true, driver: true },
      });
      this.logger.log(
        `🔒 Password set and persisted successfully for user ${userId}`,
      );
    } catch (err: any) {
      this.logger.error(
        `Failed to update password in DB for user ${userId}: ${err.message}`,
      );
      throw new BadRequestException("Failed to save password");
    }

    await this.verifyAccountActiveAndClearStaleRevocation(updatedUser).catch(
      (err) => {
        if (err instanceof ForbiddenException) throw err;
      },
    );

    // Only invalidate previously minted tokens when replacing an already-existing password.
    // On initial sign-up password creation (!hadPasswordAlready), the caller just verified OTP
    // moments ago and must remain signed in smoothly without any 401 eviction.
    // Never use revokeUserSessions() here — that marks the account suspended for 24h.
    if (
      hadPasswordAlready &&
      typeof this.redis?.invalidateTokensBefore === "function"
    ) {
      try {
        await this.redis.invalidateTokensBefore(
          userId,
          Math.floor(Date.now() / 1000),
        );
      } catch (err: any) {
        this.logger.warn(
          `Failed to invalidate prior tokens on password change for ${userId}: ${err.message}`,
        );
      }
    }

    const authResponse = await this.generateAuthResponse(updatedUser);

    return {
      success: true,
      message: "Password set successfully",
      ...authResponse,
    };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    if (!dto.currentPassword) {
      throw new BadRequestException("Current password is required");
    }
    if (
      !dto.newPassword ||
      dto.newPassword.length < 6 ||
      dto.newPassword.length > 100
    ) {
      throw new BadRequestException("Password must be 6-100 characters");
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException(
        "New password must be different from the current password",
      );
    }

    await this.enforceAttemptLimit(
      `password_change:${userId}`,
      5,
      15 * 60,
      "Too many password change attempts. Try again in 15 minutes.",
    );

    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, status: true },
    });
    if (!user) {
      throw new NotFoundException("User account was not found");
    }
    if (!user.passwordHash) {
      throw new BadRequestException(
        "No password is set for this account. Sign in with OTP first.",
      );
    }
    if (!(await this.verifyPassword(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException("Current password is incorrect");
    }

    const updatedUser = await this.db.user.update({
      where: { id: userId },
      data: { passwordHash: await this.hashPassword(dto.newPassword) },
      include: { vendor: true, driver: true },
    });
    await this.verifyAccountActiveAndClearStaleRevocation(updatedUser);

    if (typeof this.redis?.invalidateTokensBefore === "function") {
      try {
        await this.redis.invalidateTokensBefore(
          userId,
          Math.floor(Date.now() / 1000),
        );
      } catch (err: any) {
        this.logger.warn(
          `Failed to invalidate prior tokens on password change for ${userId}: ${err.message}`,
        );
      }
    }

    const authResponse = await this.generateAuthResponse(updatedUser);
    return {
      success: true,
      message: "Password changed successfully",
      ...authResponse,
    };
  }

  /**
   * Reset Password with Verified OTP
   */
  async resetPassword(dto: ResetPasswordDto) {
    const { isEmail, value, phoneVariants } = this.normalizeIdentifier(
      dto.identifier,
    );

    // Verify OTP against Redis cache (a code already used to sign in is still valid here once)
    let cachedOtp: string | null = null;
    let resetOnlyOtp: string | null = null;
    try {
      cachedOtp = await this.redis.get(`otp_direct:${value}`);
      resetOnlyOtp = await this.redis.get(`otp_reset:${value}`);
    } catch (_) {}

    const allowTestOtp = isLocalTestOtpEnabled();
    const isMasterOtp =
      allowTestOtp && (dto.otp === "123456" || dto.otp === "528471");

    const otpOk =
      isMasterOtp ||
      (cachedOtp && this.otpEquals(cachedOtp, dto.otp)) ||
      (resetOnlyOtp && this.otpEquals(resetOnlyOtp, dto.otp));
    if (!otpOk) {
      await this.enforceAttemptLimit(
        `otp_verify:${value}`,
        5,
        10 * 60,
        "Too many incorrect codes. Request a new OTP and try again.",
        () => this.invalidateOtps(value),
      );
      throw new UnauthorizedException("Invalid or expired OTP code");
    }

    // Reset attempt lockout on successful match
    try {
      await this.redis.del(`ratelimit:otp_verify:${value}`);
    } catch (_) {}

    // Hash new password
    const passwordHash = await this.hashPassword(dto.password);

    let user: any;
    try {
      if (isEmail) {
        user = await this.db.user.findFirst({
          where: { email: { equals: value, mode: "insensitive" } },
          include: { vendor: true, driver: true },
        });
      } else {
        user = await this.db.user.findFirst({
          where: { phone: { in: phoneVariants || [value] } },
          include: { vendor: true, driver: true },
        });
      }

      if (!user) {
        throw new BadRequestException("User account not found");
      }

      await this.db.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false },
      });

      await this.invalidateOtps(value);
      if (typeof this.redis?.invalidateTokensBefore === "function") {
        try {
          await this.redis.invalidateTokensBefore(
            user.id,
            Math.floor(Date.now() / 1000),
          );
        } catch (err: any) {
          this.logger.warn(
            `Failed to invalidate prior tokens on password reset for ${user.id}: ${err.message}`,
          );
        }
      }
      await this.verifyAccountActiveAndClearStaleRevocation(user).catch(
        () => undefined,
      );
      this.logger.log(
        `🔒 Password reset successfully for user ${user.id} (${value})`,
      );
    } catch (err: any) {
      this.logger.error(
        `Reset password failed for user ${value}: ${err.message}`,
      );
      throw new BadRequestException(
        "Failed to reset password. Please try again.",
      );
    }

    return {
      success: true,
      message:
        "Password has been reset successfully. You can now log in with your new password.",
    };
  }

  /**
   * Corporate access-control claims. corporateTenantId scopes CORPORATE_ADMIN /
   * CORPORATE_MANAGER / EMPLOYEE users to their own tenant; corporateEmployeeId
   * identifies the EMPLOYEE's own CorporateEmployee row. Omitted (undefined) for
   * everyone else so existing tokens keep exactly the same shape.
   */
  private async buildCorporateClaims(
    user: any,
  ): Promise<{
    corporateTenantId?: string;
    corporateEmployeeId?: string;
    corporateRole?: string;
    corporateOfficeIds?: string[];
  }> {
    const claims: {
      corporateTenantId?: string;
      corporateEmployeeId?: string;
      corporateRole?: string;
      corporateOfficeIds?: string[];
    } = {};
    if (!user) return claims;
    if (user.corporateTenantId) {
      claims.corporateTenantId = user.corporateTenantId;
    }
    // WS-F: fine-grained corporate role + office scope (omitted when unset: legacy mapping applies).
    if (
      user.role === UserRole.CORPORATE_ADMIN ||
      user.role === UserRole.CORPORATE_MANAGER
    ) {
      if (user.corporateRole) claims.corporateRole = user.corporateRole;
      if (
        Array.isArray(user.corporateOfficeIds) &&
        user.corporateOfficeIds.length > 0
      ) {
        claims.corporateOfficeIds = user.corporateOfficeIds;
      }
    }
    if (user.role === UserRole.EMPLOYEE) {
      const employee = await this.db.corporateEmployee.findUnique({
        where: { userId: user.id },
        select: { id: true, tenantId: true },
      });
      if (employee) {
        claims.corporateEmployeeId = employee.id;
        claims.corporateTenantId =
          claims.corporateTenantId ?? employee.tenantId;
      }
    }
    return claims;
  }

  /**
   * Computes onboarding & approval flags authoritatively from verificationStatus.
   * Draft DRIVER profiles (verificationStatus === "PENDING") must NEVER report isOnboarded=true
   * merely because partial draft documents (e.g. dlFrontUrl) or vehicle details were saved.
   */
  private resolveOnboardingFlags(user: any): {
    isOnboarded: boolean;
    isApproved: boolean;
  } {
    let isOnboarded = false;
    let isApproved = false;

    const hasVendorSubmission = Boolean(
      user?.vendor &&
      (user.vendor.verificationStatus === "VERIFIED" ||
        user.vendor.verificationStatus === "UNDER_REVIEW" ||
        (user.vendor.verificationStatus === "REJECTED" &&
          Boolean(user.vendor.address?.trim())) ||
        (Boolean(user.vendor.address?.trim()) &&
          Boolean(user.vendor.organizationName?.trim()) &&
          !isPlaceholderName(user.vendor.organizationName))),
    );

    const hasDriverSubmission = Boolean(
      user?.driver &&
      (user.driver.verificationStatus === "VERIFIED" ||
        user.driver.verificationStatus === "UNDER_REVIEW" ||
        user.driver.verificationStatus === "REJECTED"),
    );

    if (user?.role === UserRole.DRIVER) {
      isApproved = user.driver?.verificationStatus === "VERIFIED";
      isOnboarded = hasDriverSubmission;
    } else if (user?.role === UserRole.VENDOR) {
      isApproved = user.vendor?.verificationStatus === "VERIFIED";
      isOnboarded = hasVendorSubmission;
    } else if (
      user?.role === UserRole.ADMIN ||
      user?.role === UserRole.OPS ||
      user?.role === UserRole.CORPORATE_ADMIN ||
      user?.role === UserRole.CORPORATE_MANAGER ||
      user?.role === UserRole.EMPLOYEE
    ) {
      isApproved = true;
      isOnboarded = true;
    }

    if (hasVendorSubmission || hasDriverSubmission) {
      isOnboarded = true;
    }
    if (
      user?.driver?.verificationStatus === "VERIFIED" ||
      user?.vendor?.verificationStatus === "VERIFIED"
    ) {
      isOnboarded = true;
      isApproved = true;
    }

    return { isOnboarded, isApproved };
  }

  private async generateAuthResponse(user: any): Promise<AuthResponseDto> {
    const now = new Date();
    await runSafeTelemetry(this.logger, `User.lastLoginAt(${user.id})`, () =>
      (this.db.user as any).update({
        where: { id: user.id },
        data: { lastLoginAt: now, lastActiveAt: now },
      }),
    );
    const corporateClaims = await this.buildCorporateClaims(user);
    const tokenPayload = {
      jti: crypto.randomUUID(),
      id: user.id,
      phone: user.phone,
      email: user.email,
      role: user.role,
      ...corporateClaims,
    };

    const accessSecret =
      this.configService.get<string>("auth.jwtAccessSecret") ||
      resolveJwtSecret("access");
    const refreshSecret =
      this.configService.get<string>("auth.jwtRefreshSecret") ||
      resolveJwtSecret("refresh");

    const accessToken = await this.jwtService.signAsync(tokenPayload, {
      secret: accessSecret,
      expiresIn:
        this.configService.get<string>("auth.jwtAccessExpiresIn") || "7d",
    });

    const refreshToken = await this.jwtService.signAsync(tokenPayload, {
      secret: refreshSecret,
      expiresIn:
        this.configService.get<string>("auth.jwtRefreshExpiresIn") || "90d",
    });

    const hasPassword = Boolean(user.passwordHash);
    const { isOnboarded, isApproved } = this.resolveOnboardingFlags(user);

    const driverFleetId = (user.driver as any)?.fleetId || undefined;
    if (user.driver && driverFleetId && (this.db as any).fleetNotification?.create) {
      await (this.db as any).fleetNotification
        .create({
          data: {
            fleetId: driverFleetId,
            eventType: 'DRIVER_FLEET_CODE_LOGIN',
            title: 'Fleet Driver Signed In',
            message: `${user.driver.fullName || 'Fleet driver'} signed in to the AdhocX Driver app.`,
            entityType: 'DRIVER',
            entityId: user.driver.id,
            actionUrl: '/drivers',
          },
        })
        .catch(() => null);
    }

    return {
      accessToken,
      refreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      user: {
        id: user.id,
        phone:
          user.phone || user.driver?.phone || user.vendor?.phone || undefined,
        email: user.email,
        role: user.role as UserRole,
        fullName:
          user.fullName ||
          user.driver?.fullName ||
          user.vendor?.fullName ||
          undefined,
        isApproved,
        hasPassword,
        mustChangePassword: user.mustChangePassword ?? false,
        isOnboarded,
        corporateTenantId:
          corporateClaims.corporateTenantId ||
          user?.corporateTenantId ||
          undefined,
        corporateRole:
          corporateClaims.corporateRole || user?.corporateRole || undefined,
        corporateOfficeIds:
          corporateClaims.corporateOfficeIds ||
          (Array.isArray(user?.corporateOfficeIds) &&
          user.corporateOfficeIds.length > 0
            ? user.corporateOfficeIds
            : undefined),
        corporateEmployeeId: corporateClaims.corporateEmployeeId || undefined,
        vendorProfile: user.vendor
          ? {
              id: user.vendor.id,
              organizationName: user.vendor.organizationName,
              fullName: user.vendor.fullName,
              phone: user.vendor.phone || user.phone || undefined,
              address: user.vendor.address,
              gstNumber: user.vendor.gstNumber,
              verificationStatus: user.vendor.verificationStatus,
              verificationType:
                (user.vendor as any).verificationType ||
                "ONBOARDING_VERIFICATION",
              pendingDocumentChanges:
                (user.vendor as any).pendingDocumentChanges || undefined,
              rejectionReason:
                (user.vendor as any).rejectionReason || undefined,
              createdAt: user.vendor.createdAt,
            }
          : undefined,
        driverProfile: user.driver
          ? {
              id: user.driver.id,
              fullName: user.driver.fullName,
              phone: user.driver.phone || user.phone || undefined,
              verificationStatus: user.driver.verificationStatus,
              verificationType:
                (user.driver as any).verificationType ||
                "ONBOARDING_VERIFICATION",
              pendingDocumentChanges:
                (user.driver as any).pendingDocumentChanges || undefined,
              availabilityStatus: user.driver.availabilityStatus,
              vehicleType: user.driver.vehicleType || undefined,
              ...(driverFleetId
                ? { isFleetDriver: true, fleetId: driverFleetId }
                : { walletBalance: Number(user.driver.walletBalance || 0) }),
              rejectionReason: (user.driver as any).rejectionReason || undefined,
              createdAt: user.driver.createdAt,
            }
          : undefined,
      },
    };
  }

  async logout(accessToken: string, userId?: string): Promise<void> {
    if (accessToken) {
      try {
        let ttlSeconds = 7 * 24 * 3600;
        if (typeof (this.jwtService as any)?.decode === "function") {
          const decoded = (this.jwtService as any).decode(accessToken);
          if (
            decoded &&
            typeof decoded === "object" &&
            typeof decoded.exp === "number"
          ) {
            ttlSeconds = Math.max(
              60,
              Math.ceil(decoded.exp - Date.now() / 1000),
            );
          }
        }
        await this.redis.blacklistToken(accessToken, ttlSeconds);
      } catch (_) {}
    }

    let resolvedUserId = userId;
    if (
      !resolvedUserId &&
      accessToken &&
      typeof (this.jwtService as any)?.decode === "function"
    ) {
      try {
        const decoded = (this.jwtService as any).decode(accessToken);
        if (
          decoded &&
          typeof decoded === "object" &&
          typeof decoded.sub === "string"
        ) {
          resolvedUserId = decoded.sub;
        }
      } catch (_) {}
    }

    if (resolvedUserId && this.db.driver?.findUnique) {
      try {
        const driver = await this.db.driver.findUnique({
          where: { userId: resolvedUserId },
          select: { id: true, availabilityStatus: true },
        });
        if (
          driver &&
          driver.availabilityStatus !== DriverAvailability.OFFLINE
        ) {
          let hasActiveTrip = false;
          if (
            driver.availabilityStatus === DriverAvailability.BUSY &&
            this.db.trip?.findFirst
          ) {
            const activeTrip = await this.db.trip.findFirst({
              where: {
                driverId: driver.id,
                status: {
                  in: [
                    TripStatus.ASSIGNED,
                    TripStatus.ARRIVED,
                    TripStatus.IN_PROGRESS,
                  ],
                },
              },
              select: { id: true },
            });
            hasActiveTrip = Boolean(activeTrip);
          }

          if (!hasActiveTrip) {
            await this.db.driver.update({
              where: { id: driver.id },
              data: { availabilityStatus: DriverAvailability.OFFLINE },
            });
            await this.locations?.removeDriverFromAvailable(driver.id);
            if (this.db.offer?.updateMany) {
              await this.db.offer.updateMany({
                where: { driverId: driver.id, status: OfferStatus.SENT },
                data: { status: OfferStatus.CANCELLED },
              });
            }
            this.logger.log(
              `Driver ${driver.id} automatically set to OFFLINE on logout`,
            );
          }
        }
      } catch (err: any) {
        this.logger.warn(
          `Failed to set driver OFFLINE on logout for user ${resolvedUserId}: ${err?.message || err}`,
        );
      }
    }

    this.logger.log("User logged out and token invalidated");
  }

  async deleteAccount(userId: string, accessToken?: string): Promise<void> {
    this.logger.warn(
      `Account soft-deletion (DISABLED) requested for user ID: ${userId}`,
    );

    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: { driver: true, vendor: true },
    });

    if (!user) {
      throw new NotFoundException("User account not found");
    }

    // 1. Blacklist current access token in Redis
    if (accessToken) {
      try {
        await this.redis.blacklistToken(accessToken, 86400);
      } catch (_) {}
    }

    // 2. Clear Redis cache and revoke user sessions
    try {
      await this.redis.revokeUserSessions(userId);
      if (user.phone) {
        await this.redis.del(`otp:sms:${user.phone}`);
        await this.redis.del(`auth:session:${user.phone}`);
      }
      if (user.email) {
        await this.redis.del(`otp:email:${user.email}`);
        await this.redis.del(`auth:session:${user.email}`);
      }
      await this.redis.del(`auth:user:${userId}`);
    } catch (_) {}

    // 3. Soft delete: mark account as DISABLED and preserve all database records for reactivation
    const now = new Date();
    const runSoftDelete = async (tx: any) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          status: UserStatus.DISABLED as any,
          disabledAt: now,
        },
      });

      if (user.driver && typeof tx.driver?.update === "function") {
        await tx.driver.update({
          where: { id: user.driver.id },
          data: { availabilityStatus: DriverAvailability.OFFLINE as any },
        });
      }

      if (typeof tx.auditLog?.create === "function") {
        await tx.auditLog
          .create({
            data: {
              actorId: userId,
              actorRole: String(user.role || "USER"),
              action: "USER_ACCOUNT_DISABLED",
              entityName: "USER",
              entityId: userId,
              payload: {
                previousStatus: user.status,
                newStatus: UserStatus.DISABLED,
                disabledAt: now.toISOString(),
              },
            },
          })
          .catch(() => undefined);
      }
    };

    if (typeof (this.db as any).$transaction === "function") {
      await this.db.$transaction(runSoftDelete);
    } else {
      await runSoftDelete(this.db);
    }

    this.logger.log(
      `User ${userId} (${user.phone ?? user.email ?? "unknown"}) marked DISABLED (soft deleted). Records retained for reactivation.`,
    );
  }

  async reactivateAccount(reactivationToken: string): Promise<AuthResponseDto> {
    const token = reactivationToken?.trim();
    if (!token) {
      throw new BadRequestException("Reactivation token is required");
    }

    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: this.getReactivationSecret(),
      });
    } catch {
      throw new UnauthorizedException(
        "Reactivation session expired. Please sign in again to reactivate your account.",
      );
    }

    if (payload?.purpose !== "ACCOUNT_REACTIVATION") {
      throw new UnauthorizedException("Invalid reactivation token");
    }

    const userId = payload.sub || payload.id;
    const existingUser = await this.db.user.findUnique({
      where: { id: userId },
      select: CORE_USER_WITH_PROFILES_SELECT,
    });

    if (!existingUser) {
      throw new NotFoundException("User account not found");
    }

    const existingStatus = String(existingUser.status || "").toUpperCase();
    const isBlockedByAdmin =
      existingStatus === "SUSPENDED" ||
      existingStatus === "DEACTIVATED" ||
      existingStatus === "BANNED" ||
      existingUser.driver?.verificationStatus === "SUSPENDED" ||
      existingUser.vendor?.verificationStatus === "SUSPENDED";
    if (isBlockedByAdmin) {
      throw new ForbiddenException(
        "Your account has been suspended or deactivated by an administrator. Please contact AdhocX support.",
      );
    }

    const reactivatedUser = await this.db.user.update({
      where: { id: userId },
      data: {
        status: UserStatus.ACTIVE as any,
        disabledAt: null,
      },
      include: { vendor: true, driver: true },
    });

    if (typeof this.redis?.unrevokeUser === "function") {
      await this.redis.unrevokeUser(userId).catch(() => undefined);
    }

    await runSafeTelemetry(this.logger, `AuditLog.reactivateAccount(${userId})`, () =>
      (this.db as any).auditLog?.create?.({
        data: {
          actorId: userId,
          actorRole: String(reactivatedUser.role || "USER"),
          action: "USER_ACCOUNT_REACTIVATED",
          entityName: "USER",
          entityId: userId,
          payload: {
            previousStatus: existingUser.status,
            newStatus: UserStatus.ACTIVE,
          },
        },
      }),
    );

    this.logger.log(`User ${userId} account reactivated from DISABLED -> ACTIVE`);
    return this.generateAuthResponse(reactivatedUser);
  }

  async refreshToken(refreshToken: string): Promise<AuthResponseDto> {
    const refreshSecret =
      this.configService.get<string>("auth.jwtRefreshSecret") ||
      resolveJwtSecret("refresh");
    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(refreshToken, {
        secret: refreshSecret,
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired refresh token");
    }

    const userId = payload.id || payload.sub;
    if (this.redis && userId) {
      if (
        typeof this.redis.isUserRevoked === "function" &&
        (await this.redis.isUserRevoked(userId))
      ) {
        throw new UnauthorizedException(
          "User account has been suspended or session revoked",
        );
      }
      if (
        typeof this.redis.getMinTokenIssuedAt === "function" &&
        payload.iat != null
      ) {
        const minIat = await this.redis.getMinTokenIssuedAt(userId);
        if (minIat != null && Number(payload.iat) < minIat) {
          throw new UnauthorizedException(
            "Session expired after password update. Please sign in again.",
          );
        }
      }
    }

    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: CORE_USER_WITH_PROFILES_SELECT,
    });

    if (!user) {
      throw new UnauthorizedException("User account no longer exists.");
    }
    await this.verifyAccountActiveAndClearStaleRevocation(user, {
      allowReactivationChallenge: false,
    });

    // Corporate claims and role are re-derived from the database on every refresh so a
    // tenant re-assignment / employee unlink takes effect without re-login.
    const effectiveRole = (user?.role || payload.role) as UserRole;
    const corporateClaims = await this.buildCorporateClaims(
      user ? { ...user, role: effectiveRole } : null,
    );
    const tokenPayload = {
      jti: crypto.randomUUID(),
      id: payload.id,
      phone: user?.phone || payload.phone,
      email: user?.email || payload.email,
      role: effectiveRole,
      ...corporateClaims,
    };

    const accessSecret =
      this.configService.get<string>("auth.jwtAccessSecret") ||
      resolveJwtSecret("access");
    const newAccessToken = await this.jwtService.signAsync(tokenPayload, {
      secret: accessSecret,
      expiresIn:
        this.configService.get<string>("auth.jwtAccessExpiresIn") || "7d",
    });

    const newRefreshToken = await this.jwtService.signAsync(tokenPayload, {
      secret: refreshSecret,
      expiresIn:
        this.configService.get<string>("auth.jwtRefreshExpiresIn") || "90d",
    });

    const hasPassword = user ? Boolean(user.passwordHash) : true;
    let isOnboarded = false;
    let isApproved = false;

    if (user) {
      await this.verifyAccountActiveAndClearStaleRevocation(user).catch(
        () => undefined,
      );
      await runSafeTelemetry(this.logger, 'User.refreshActiveAt', () =>
        (this.db as any).user?.update({
          where: { id: user.id },
          data: { lastActiveAt: new Date() },
        }),
      );

      ({ isOnboarded, isApproved } = this.resolveOnboardingFlags(user));
    }

    const rawProfilePhoto = (user?.driver?.kycDocuments as any)?.profilePhotoUrl || (user?.vendor?.kycDocuments as any)?.logoUrl || undefined;
    const profilePhoto = await this.resolveDocumentAccessUrl(rawProfilePhoto);
    const driverFleetId = (user?.driver as any)?.fleetId || undefined;

    if (user?.driver && driverFleetId && (this.db as any).fleetNotification?.create) {
      await (this.db as any).fleetNotification
        .create({
          data: {
            fleetId: driverFleetId,
            eventType: 'DRIVER_FLEET_CODE_LOGIN',
            title: 'Fleet Driver Signed In',
            message: `${user.driver.fullName || 'Fleet driver'} signed in to the AdhocX Driver app.`,
            entityType: 'DRIVER',
            entityId: user.driver.id,
            actionUrl: '/drivers',
          },
        })
        .catch(() => null);
    }

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      user: {
        id: payload.id,
        phone: user?.phone || payload.phone || undefined,
        email: user?.email || payload.email || undefined,
        role: effectiveRole,
        fullName: user?.fullName || undefined,
        photoUrl: profilePhoto,
        isApproved,
        hasPassword,
        mustChangePassword: user?.mustChangePassword ?? false,
        isOnboarded,
        corporateTenantId:
          corporateClaims.corporateTenantId ||
          user?.corporateTenantId ||
          undefined,
        corporateRole:
          corporateClaims.corporateRole || user?.corporateRole || undefined,
        corporateOfficeIds:
          corporateClaims.corporateOfficeIds ||
          (Array.isArray(user?.corporateOfficeIds) &&
          user.corporateOfficeIds.length > 0
            ? user.corporateOfficeIds
            : undefined),
        corporateEmployeeId: corporateClaims.corporateEmployeeId || undefined,
        vendorProfile: user?.vendor
          ? {
              id: user.vendor.id,
              organizationName: user.vendor.organizationName,
              fullName: user.vendor.fullName,
              phone: user.vendor.phone || user.phone || undefined,
              address: user.vendor.address,
              gstNumber: user.vendor.gstNumber,
              verificationStatus: user.vendor.verificationStatus,
              verificationType:
                (user.vendor as any).verificationType ||
                VerificationType.ONBOARDING_VERIFICATION,
              pendingDocumentChanges:
                (user.vendor as any).pendingDocumentChanges || undefined,
              rejectionReason:
                (user.vendor as any).rejectionReason || undefined,
              createdAt: user.vendor.createdAt,
            }
          : undefined,
        driverProfile: user?.driver
          ? {
              id: user.driver.id,
              fullName: user.driver.fullName,
              phone: user.driver.phone || user.phone || undefined,
              verificationStatus: user.driver.verificationStatus,
              verificationType:
                (user.driver as any).verificationType ||
                VerificationType.ONBOARDING_VERIFICATION,
              pendingDocumentChanges:
                (user.driver as any).pendingDocumentChanges || undefined,
              availabilityStatus: user.driver.availabilityStatus,
              vehicleType: user.driver.vehicleType || undefined,
              ...(driverFleetId
                ? { isFleetDriver: true, fleetId: driverFleetId }
                : { walletBalance: Number(user.driver.walletBalance || 0) }),
              rejectionReason: (user.driver as any).rejectionReason || undefined,
              createdAt: user.driver.createdAt,
            }
          : undefined,
      },
    };
  }

  async getCurrentUser(userId: string): Promise<UserMeResponseDto> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: CORE_USER_WITH_PROFILES_SELECT,
    });

    if (!user) {
      throw new BadRequestException("User account not found");
    }

    const hasPassword = Boolean(user.passwordHash);
    const { isOnboarded } = this.resolveOnboardingFlags(user);

    const corporateClaims = await this.buildCorporateClaims(user);

    const effectivePhone =
      user.phone || user.driver?.phone || user.vendor?.phone || undefined;
    const effectiveFullName =
      sanitizeRealName(user.fullName) ||
      sanitizeRealName(user.driver?.fullName) ||
      sanitizeRealName(user.vendor?.fullName) ||
      undefined;
    const driverKyc = (user.driver?.kycDocuments as Record<string, any>) || {};
    const signedDriverPhoto = await this.resolveDocumentAccessUrl(
      driverKyc.profilePhotoUrl,
    );
    const signedVendorLogo = await this.resolveDocumentAccessUrl(
      (user.vendor?.kycDocuments as any)?.logoUrl,
    );
    const effectivePhoto = signedDriverPhoto || signedVendorLogo || undefined;
    const rawDlFront = user.driver?.dlFrontUrl || driverKyc.dlFrontUrl || undefined;
    const effectiveDlFront = (await this.resolveDocumentAccessUrl(rawDlFront)) || rawDlFront;

    // Backfill user.phone if driver or vendor has a verified phone
    if (!user.phone && effectivePhone) {
      await this.db.user
        .update({
          where: { id: userId },
          data: { phone: effectivePhone },
        })
        .catch(() => null);
    }
    if (
      user.driver &&
      !user.driver.phone &&
      effectivePhone &&
      this.db.driver?.update
    ) {
      await this.db.driver
        .update({
          where: { id: user.driver.id },
          data: { phone: effectivePhone },
        })
        .catch(() => null);
    }
    if (
      user.vendor &&
      !user.vendor.phone &&
      effectivePhone &&
      this.db.vendor?.update
    ) {
      await this.db.vendor
        .update({
          where: { id: user.vendor.id },
          data: { phone: effectivePhone },
        })
        .catch(() => null);
    }

    return {
      id: user.id,
      phone: effectivePhone,
      email: user.email || undefined,
      role: user.role as UserRole,
      fullName: effectiveFullName,
      photoUrl: effectivePhoto,
      status: user.status,
      hasPassword,
      mustChangePassword: user.mustChangePassword ?? false,
      isOnboarded,
      corporateTenantId:
        corporateClaims.corporateTenantId ||
        user.corporateTenantId ||
        undefined,
      corporateRole:
        corporateClaims.corporateRole || user.corporateRole || undefined,
      corporateOfficeIds:
        corporateClaims.corporateOfficeIds ||
        (Array.isArray(user.corporateOfficeIds) &&
        user.corporateOfficeIds.length > 0
          ? user.corporateOfficeIds
          : undefined),
      corporateEmployeeId: corporateClaims.corporateEmployeeId || undefined,
      vendorProfile: user.vendor
        ? {
            id: user.vendor.id,
            organizationName: user.vendor.organizationName,
            fullName: user.vendor.fullName,
            phone: user.vendor.phone || effectivePhone,
            address: user.vendor.address || undefined,
            gstNumber: user.vendor.gstNumber || undefined,
            verificationStatus: user.vendor.verificationStatus,
            verificationType:
              (user.vendor as any).verificationType ||
              "ONBOARDING_VERIFICATION",
            pendingDocumentChanges:
              (user.vendor as any).pendingDocumentChanges || undefined,
            rejectionReason: (user.vendor as any).rejectionReason || undefined,
            rejectedItems:
              user.vendor.verificationStatus === 'REJECTED' &&
              Array.isArray((user.vendor.kycDocuments as any)?.verificationRejection?.items)
                ? (user.vendor.kycDocuments as any).verificationRejection.items
                : undefined,
            ...((user.vendor.kycDocuments as any)?.companyDetails || {}),
          }
        : undefined,
      driverProfile: user.driver
        ? {
            id: user.driver.id,
            fullName: user.driver.fullName,
            phone: user.driver.phone || effectivePhone,
            verificationStatus: user.driver.verificationStatus,
            verificationType:
              (user.driver as any).verificationType ||
              "ONBOARDING_VERIFICATION",
            pendingDocumentChanges:
              (user.driver as any).pendingDocumentChanges || undefined,
            availabilityStatus: user.driver.availabilityStatus,
            vehicleType: user.driver.vehicleType || undefined,
            ...((user.driver as any).fleetId
              ? {
                  isFleetDriver: true,
                  fleetId: (user.driver as any).fleetId,
                  fleetName: (user.driver as any).fleet?.name || undefined,
                  fleetCode: (user.driver as any).fleet?.code || undefined,
                }
              : { walletBalance: Number(user.driver.walletBalance || 0) }),
            rejectionReason: (user.driver as any).rejectionReason || undefined,
            rejectedItems:
              user.driver.verificationStatus === 'REJECTED' &&
              Array.isArray(driverKyc?.verificationRejection?.items)
                ? driverKyc.verificationRejection.items
                : undefined,
            profilePhotoUrl: signedDriverPhoto || undefined,
            dlFrontUrl: effectiveDlFront,
            dateOfBirth: driverKyc.dateOfBirth || undefined,
            gender: driverKyc.gender || undefined,
            address: driverKyc.address || undefined,
            emergencyContactName: driverKyc.emergencyContactName || undefined,
            emergencyContactPhone: driverKyc.emergencyContactPhone || undefined,
            vehiclePlate: user.driver.vehiclePlate || undefined,
            vehicleModel: user.driver.vehicleModel || undefined,
          }
        : undefined,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async updateUserProfile(
    userId: string,
    dto: UpdateUserDto,
  ): Promise<UserMeResponseDto> {
    const cleanName = sanitizeRealName(dto.fullName);
    const cleanPhone = dto.phone
      ? dto.phone.trim().replace(/\s+/g, "")
      : undefined;
    const cleanEmail = dto.email ? dto.email.trim().toLowerCase() : undefined;

    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: { driver: true, vendor: true },
    });

    if (!user) {
      throw new NotFoundException("User profile not found");
    }

    const existingRealName =
      sanitizeRealName(user.fullName) ||
      sanitizeRealName(user.driver?.fullName) ||
      sanitizeRealName(user.vendor?.fullName);
    if (
      cleanName &&
      existingRealName &&
      !isPlaceholderName(existingRealName) &&
      cleanName.toLowerCase() !== existingRealName.toLowerCase()
    ) {
      throw new BadRequestException(
        "Full name is locked and cannot be modified once set.",
      );
    }

    if (cleanPhone) {
      const userPhoneVariants = getPhoneVariants(user.phone);
      const driverPhoneVariants = getPhoneVariants(user.driver?.phone);
      const vendorPhoneVariants = getPhoneVariants(user.vendor?.phone);
      const isOwnedPhone =
        userPhoneVariants.includes(cleanPhone) ||
        driverPhoneVariants.includes(cleanPhone) ||
        vendorPhoneVariants.includes(cleanPhone);

      if (!isOwnedPhone) {
        throw new BadRequestException(
          "Phone number can only be updated after OTP verification.",
        );
      }
    }

    if (cleanEmail && cleanEmail !== user.email?.toLowerCase()) {
      throw new BadRequestException(
        "Email address can only be updated after OTP verification.",
      );
    }

    await this.db.user.update({
      where: { id: userId },
      data: {
        ...(cleanName && (!existingRealName || isPlaceholderName(existingRealName))
          ? { fullName: cleanName }
          : {}),
      },
    });

    if (user.driver && cleanName && (!existingRealName || isPlaceholderName(existingRealName))) {
      try {
        await this.db.driver.update({
          where: { id: user.driver.id },
          data: { fullName: cleanName },
        });
      } catch (_) {}
    }

    if (user.vendor && cleanName && (!existingRealName || isPlaceholderName(existingRealName))) {
      try {
        await this.db.vendor.update({
          where: { id: user.vendor.id },
          data: { fullName: cleanName },
        });
      } catch (_) {}
    }

    this.logger.log(
      `👤 Profile updated for user ${userId}: name="${cleanName || existingRealName || ""}"`,
    );
    return this.getCurrentUser(userId);
  }

  private normalizeProfileContactTarget(
    channel: "EMAIL" | "PHONE",
    rawValue: string,
  ): { normalizedChannel: "EMAIL" | "PHONE"; target: string } {
    const normalizedChannel = String(channel || "")
      .trim()
      .toUpperCase() as "EMAIL" | "PHONE";
    if (normalizedChannel !== "EMAIL" && normalizedChannel !== "PHONE") {
      throw new BadRequestException("Channel must be EMAIL or PHONE");
    }

    const trimmed = String(rawValue || "").trim();
    if (!trimmed) {
      throw new BadRequestException(
        normalizedChannel === "EMAIL"
          ? "Email address is required"
          : "Phone number is required",
      );
    }

    if (normalizedChannel === "EMAIL") {
      const email = trimmed.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new BadRequestException("Please enter a valid email address");
      }
      return { normalizedChannel, target: email };
    }

    const digits = trimmed.replace(/\D/g, "");
    const local10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!/^[6-9]\d{9}$/.test(local10)) {
      throw new BadRequestException(
        "Please enter a valid 10-digit Indian mobile number",
      );
    }
    return { normalizedChannel, target: `+91${local10}` };
  }

  async requestProfileContactOtp(
    userId: string,
    dto: RequestProfileContactOtpDto,
  ): Promise<{
    success: boolean;
    channel: "EMAIL" | "PHONE";
    target: string;
    expiresAt: string;
    message: string;
  }> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: { driver: true, vendor: true },
    });
    if (!user) {
      throw new NotFoundException("User account not found");
    }

    const { normalizedChannel, target } = this.normalizeProfileContactTarget(
      dto.channel,
      dto.value,
    );

    await this.enforceAttemptLimit(
      `profile_otp_req:${userId}:${normalizedChannel}`,
      5,
      10 * 60,
      "Too many verification OTP requests. Please try again in a few minutes.",
    );

    if (normalizedChannel === "EMAIL") {
      if (user.email && user.email.toLowerCase() === target) {
        throw new BadRequestException(
          "New email address must be different from your current email address",
        );
      }
      const existing = await this.db.user.findFirst({
        where: {
          email: { equals: target, mode: "insensitive" },
          id: { not: userId },
        },
      });
      if (existing) {
        throw new ConflictException(
          "This email address is already registered to another account",
        );
      }
    } else {
      const ownedVariants = [
        ...getPhoneVariants(user.phone),
        ...getPhoneVariants(user.driver?.phone),
        ...getPhoneVariants(user.vendor?.phone),
      ];
      if (ownedVariants.includes(target)) {
        throw new BadRequestException(
          "New mobile number must be different from your current mobile number",
        );
      }
      await assertPhoneAvailable(this.db, target, {
        excludeUserId: userId,
        excludeDriverId: user.driver?.id,
        excludeVendorId: user.vendor?.id,
      });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const ttlSeconds = 300;
    const redisKey = `profile_otp:${userId}:${normalizedChannel}:${target}`;

    await this.redis.set(redisKey, otp, ttlSeconds);
    await this.redis
      .del(`ratelimit:profile_otp_verify:${userId}:${normalizedChannel}`)
      .catch(() => undefined);

    if (normalizedChannel === "EMAIL") {
      await this.notifications.sendOtp({
        email: target,
        channel: "EMAIL",
        otp,
        fullName: user.fullName || user.driver?.fullName || user.vendor?.fullName || undefined,
      });
    } else {
      await this.notifications.sendOtp({
        phone: target,
        channel: "SMS",
        otp,
        fullName: user.fullName || user.driver?.fullName || user.vendor?.fullName || undefined,
      });
    }

    return {
      success: true,
      channel: normalizedChannel,
      target,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      message:
        normalizedChannel === "EMAIL"
          ? `Verification OTP sent via email to ${target}`
          : `Verification OTP sent via SMS to ${target}`,
    };
  }

  async verifyProfileContactOtp(
    userId: string,
    dto: VerifyProfileContactOtpDto,
  ): Promise<UserMeResponseDto> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: { driver: true, vendor: true },
    });
    if (!user) {
      throw new NotFoundException("User account not found");
    }

    const { normalizedChannel, target } = this.normalizeProfileContactTarget(
      dto.channel,
      dto.value,
    );
    const otpInput = String(dto.otp || "").trim();
    if (!/^\d{6}$/.test(otpInput)) {
      throw new BadRequestException("Please enter a valid 6-digit OTP");
    }

    const attemptKey = `profile_otp_verify:${userId}:${normalizedChannel}`;
    const redisKey = `profile_otp:${userId}:${normalizedChannel}:${target}`;

    await this.enforceAttemptLimit(
      attemptKey,
      5,
      10 * 60,
      "Too many incorrect OTP attempts. Please request a new OTP.",
      async () => {
        await this.redis.del(redisKey).catch(() => undefined);
      },
    );

    const cachedOtp = await this.redis.get(redisKey);
    if (!cachedOtp || !this.otpEquals(cachedOtp, otpInput)) {
      throw new UnauthorizedException("Invalid or expired verification OTP");
    }

    if (normalizedChannel === "EMAIL") {
      const existing = await this.db.user.findFirst({
        where: {
          email: { equals: target, mode: "insensitive" },
          id: { not: userId },
        },
      });
      if (existing) {
        throw new ConflictException(
          "This email address is already registered to another account",
        );
      }

      const runEmailUpdate = async (tx: any) => {
        await tx.user.update({
          where: { id: userId },
          data: { email: target },
        });
        if (user.vendor && typeof tx.vendor?.findUnique === "function") {
          const v = await tx.vendor.findUnique({
            where: { id: user.vendor.id },
            select: { kycDocuments: true },
          });
          if (v && v.kycDocuments && typeof v.kycDocuments === "object") {
            const kyc = { ...(v.kycDocuments as Record<string, any>) };
            if (kyc.companyDetails && typeof kyc.companyDetails === "object") {
              kyc.companyDetails = {
                ...kyc.companyDetails,
                email: target,
              };
            }
            await tx.vendor.update({
              where: { id: user.vendor.id },
              data: { kycDocuments: kyc },
            });
          }
        }
      };

      if (typeof (this.db as any).$transaction === "function") {
        await this.db.$transaction(runEmailUpdate);
      } else {
        await runEmailUpdate(this.db);
      }
    } else {
      await assertPhoneAvailable(this.db, target, {
        excludeUserId: userId,
        excludeDriverId: user.driver?.id,
        excludeVendorId: user.vendor?.id,
      });

      const runPhoneUpdate = async (tx: any) => {
        await tx.user.update({
          where: { id: userId },
          data: { phone: target },
        });
        if (user.driver && typeof tx.driver?.update === "function") {
          await tx.driver.update({
            where: { id: user.driver.id },
            data: { phone: target },
          });
        }
        if (user.vendor && typeof tx.vendor?.update === "function") {
          await tx.vendor.update({
            where: { id: user.vendor.id },
            data: { phone: target },
          });
        }
      };

      if (typeof (this.db as any).$transaction === "function") {
        await this.db.$transaction(runPhoneUpdate);
      } else {
        await runPhoneUpdate(this.db);
      }
    }

    await this.redis.del(redisKey).catch(() => undefined);
    await this.redis.del(`ratelimit:${attemptKey}`).catch(() => undefined);
    await this.redis.del(`auth:user:${userId}`).catch(() => undefined);

    await runSafeTelemetry(
      this.logger,
      `AuditLog.profileContactUpdated(${userId})`,
      () =>
        (this.db as any).auditLog?.create?.({
          data: {
            actorId: userId,
            actorRole: String(user.role || "USER"),
            action:
              normalizedChannel === "EMAIL"
                ? "PROFILE_EMAIL_VERIFIED_AND_UPDATED"
                : "PROFILE_PHONE_VERIFIED_AND_UPDATED",
            entityName: "USER",
            entityId: userId,
            payload: { channel: normalizedChannel, target },
          },
        }),
    );

    return this.getCurrentUser(userId);
  }

  async checkPhoneAvailability(
    phone: string,
    tokenOrUserId?: string,
  ): Promise<{ available: boolean; message?: string }> {
    if (!phone || !phone.trim()) {
      return {
        available: false,
        message: "Please enter a valid mobile number.",
      };
    }

    let excludeUserId: string | undefined;
    if (tokenOrUserId) {
      if (tokenOrUserId.includes(".")) {
        try {
          const payload = this.jwtService.decode(tokenOrUserId) as any;
          excludeUserId = payload?.id || payload?.sub;
        } catch (_) {}
      } else {
        excludeUserId = tokenOrUserId;
      }
    }

    try {
      await assertPhoneAvailable(this.db, phone.trim(), {
        excludeUserId,
      });
      return { available: true };
    } catch (err: any) {
      return {
        available: false,
        message:
          err.message ||
          "This mobile number is already registered to another account. Every account must have a unique mobile number.",
      };
    }
  }
}
