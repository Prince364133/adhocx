import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { AuthService } from '../src/modules/auth/auth.service';
import { DatabaseService } from '../src/database/database.service';
import { RedisService } from '../src/redis/redis.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { CorporateTenantService } from '../src/domains/corporate/tenants/corporate-tenant.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { H3Service } from '../src/modules/locations/h3.service';
import {
  verifyPassword as verifyPbkdf2Password,
} from '../src/common/utils/password.util';
import { UserRole } from '@adhocx/contracts';

describe('Employee password authentication', () => {
  let service: AuthService;
  let db: any;
  let jwt: any;
  let redis: any;
  let notifications: any;

  beforeEach(async () => {
    delete process.env.ALLOW_TEST_OTP;
    db = {
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      corporateEmployee: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };

    jwt = {
      signAsync: jest.fn().mockResolvedValue('test_token'),
      verifyAsync: jest.fn(),
      decode: jest
        .fn()
        .mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 }),
    };

    redis = {
      checkRateLimit: jest.fn().mockResolvedValue({ allowed: true, remaining: 2, resetAfter: 600 }),
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      del: jest.fn().mockResolvedValue(undefined),
      blacklistToken: jest.fn().mockResolvedValue(undefined),
      isTokenBlacklisted: jest.fn().mockResolvedValue(false),
    };

    notifications = {
      sendOtp: jest.fn().mockResolvedValue({ success: true, channel: 'SMS', messageId: 'msg_1' }),
      sendEmail: jest.fn().mockResolvedValue({ success: true }),
      sendPush: jest.fn().mockResolvedValue({ success: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: DatabaseService, useValue: db },
        { provide: JwtService, useValue: jwt },
        { provide: RedisService, useValue: redis },
        { provide: NotificationsService, useValue: notifications },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'app.nodeEnv') return 'development';
              if (key === 'auth.otpTtlSeconds') return 300;
              if (key === 'auth.otpResendDelaySeconds') return 30;
              if (key === 'auth.jwtAccessSecret') return 'test_secret';
              if (key === 'auth.jwtAccessExpiresIn') return '15m';
              if (key === 'auth.jwtRefreshSecret') return 'test_refresh_secret';
              if (key === 'auth.jwtRefreshExpiresIn') return '7d';
              return null;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('POST /auth/login (mobile + password)', () => {
    it('rejects an unknown mobile number without revealing account existence', async () => {
      db.user.findFirst.mockResolvedValue(null);

      let thrown: any;
      try {
        await service.login({ identifier: '9876543210', password: 'whatever1' });
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(UnauthorizedException);
      expect(thrown.message).toBe(
        'Invalid mobile number or password. Please try again or use Forgot Password.',
      );
    });

    it('rejects a wrong password with the identical message as an unknown number', async () => {
      db.user.findFirst.mockResolvedValue({
        id: 'u1',
        phone: '+919876543210',
        passwordHash: 'salt:hash:210000',
        role: UserRole.EMPLOYEE,
        status: 'ACTIVE',
      });
      jest.spyOn(service as any, 'verifyPassword').mockResolvedValue(false);

      let thrown: any;
      try {
        await service.login({ identifier: '9876543210', password: 'wrong-pass' });
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(UnauthorizedException);
      expect(thrown.message).toBe(
        'Invalid mobile number or password. Please try again or use Forgot Password.',
      );
    });

    it('rejects an account with no password using the same generic message', async () => {
      db.user.findFirst.mockResolvedValue({
        id: 'u1',
        phone: '+919876543210',
        passwordHash: null,
        role: UserRole.EMPLOYEE,
        status: 'ACTIVE',
      });

      await expect(
        service.login({ identifier: '9876543210', password: 'whatever1' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('returns access and refresh tokens on valid credentials', async () => {
      db.user.findFirst.mockResolvedValue({
        id: 'u1',
        phone: '+919876543210',
        passwordHash: 'salt:hash:210000',
        role: UserRole.EMPLOYEE,
        status: 'ACTIVE',
        fullName: 'Emp One',
      });
      jest.spyOn(service as any, 'verifyPassword').mockResolvedValue(true);

      const res = await service.login({
        identifier: '9876543210',
        password: 'correct-pass',
      });
      expect(res.accessToken).toBeDefined();
      expect(res.refreshToken).toBeDefined();
      expect(res.user.id).toBe('u1');
    });
  });

  describe('forgot-password OTP request (purpose=PASSWORD_RESET)', () => {
    it('answers generically and sends no OTP for an unregistered number', async () => {
      db.user.findFirst.mockResolvedValue(null);

      const res = await service.requestOtp({
        phone: '9876543210',
        countryCode: '+91',
        channel: 'SMS',
        isRegister: false,
        purpose: 'PASSWORD_RESET',
      });

      expect(res.message).toBe(
        'If this mobile number is registered, a verification code has been sent.',
      );
      expect(notifications.sendOtp).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalledWith(
        expect.stringContaining('otp:'),
        expect.anything(),
        expect.anything(),
      );
    });

    it('sends an OTP to a registered employee number with a generic message', async () => {
      db.user.findFirst.mockResolvedValue({
        id: 'u1',
        phone: '+919876543210',
        role: UserRole.EMPLOYEE,
        status: 'ACTIVE',
      });

      const res = await service.requestOtp({
        phone: '9876543210',
        countryCode: '+91',
        channel: 'SMS',
        isRegister: false,
        purpose: 'PASSWORD_RESET',
      });

      expect(notifications.sendOtp).toHaveBeenCalledWith(
        expect.objectContaining({ phone: '+919876543210', channel: 'SMS' }),
      );
      expect(res.message).toBe(
        'If this mobile number is registered, a verification code has been sent.',
      );
    });
  });

  describe('POST /auth/password (change password)', () => {
    it('requires the current password when one is already set', async () => {
      db.user.findUnique.mockResolvedValue({
        id: 'u1',
        passwordHash: 'old-hash',
        status: 'ACTIVE',
      });

      await expect(
        service.setPassword('u1', { password: 'brand-new-pass' } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects an incorrect current password', async () => {
      db.user.findUnique.mockResolvedValue({
        id: 'u1',
        passwordHash: 'old-hash',
        status: 'ACTIVE',
      });
      jest.spyOn(service as any, 'verifyPassword').mockResolvedValue(false);

      await expect(
        service.setPassword('u1', {
          currentPassword: 'wrong-current',
          password: 'brand-new-pass',
        } as any),
      ).rejects.toThrow(UnauthorizedException);
      expect(db.user.update).not.toHaveBeenCalled();
    });

    it('updates the hash when the current password is correct', async () => {
      db.user.findUnique.mockResolvedValue({
        id: 'u1',
        passwordHash: 'old-hash',
        status: 'ACTIVE',
      });
      jest.spyOn(service as any, 'verifyPassword').mockResolvedValue(true);
      db.user.update.mockResolvedValue({ id: 'u1' });

      const res = await service.setPassword('u1', {
        currentPassword: 'right-current',
        password: 'brand-new-pass',
      } as any);

      expect(res.success).toBe(true);
      const update = db.user.update.mock.calls.find(
        (c: any[]) => c[0]?.data?.passwordHash,
      );
      expect(update).toBeDefined();
      const stored = update[0].data.passwordHash as string;
      expect(stored).not.toBe('brand-new-pass');
      expect(stored.split(':')).toHaveLength(3);
      expect(await verifyPbkdf2Password('brand-new-pass', stored)).toBe(true);
    });

    it('allows first-time password creation without a current password', async () => {
      db.user.findUnique.mockResolvedValue({
        id: 'u1',
        passwordHash: null,
        status: 'ACTIVE',
      });
      db.user.update.mockResolvedValue({ id: 'u1' });

      const res = await service.setPassword('u1', {
        password: 'first-pass-1',
      } as any);
      expect(res.success).toBe(true);
    });
  });

  describe('POST /auth/password/reset (OTP recovery)', () => {
    it('rejects an invalid OTP', async () => {
      redis.get.mockResolvedValue(null);

      await expect(
        service.resetPassword({
          identifier: '9876543210',
          otp: '000000',
          password: 'new-pass-1',
        } as any),
      ).rejects.toThrow(UnauthorizedException);
      expect(db.user.update).not.toHaveBeenCalled();
    });

    it('resets the password with a valid OTP and stores only a hash', async () => {
      redis.get.mockImplementation(async (key: string) =>
        key.startsWith('otp_direct:') ? '123456' : null,
      );
      db.user.findFirst.mockResolvedValue({ id: 'u1', phone: '+919876543210' });
      db.user.update.mockResolvedValue({ id: 'u1' });

      const res = await service.resetPassword({
        identifier: '9876543210',
        otp: '123456',
        password: 'new-pass-1',
      } as any);

      expect(res.success).toBe(true);
      const update = db.user.update.mock.calls.find(
        (c: any[]) => c[0]?.data?.passwordHash,
      );
      expect(update).toBeDefined();
      const stored = update[0].data.passwordHash as string;
      expect(stored).not.toBe('new-pass-1');
      expect(await verifyPbkdf2Password('new-pass-1', stored)).toBe(true);
      // OTP material is invalidated after a successful reset.
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp_direct:'));
    });

    it('cannot reuse the same OTP for a second reset', async () => {
      redis.get.mockImplementation(async (key: string) =>
        key.startsWith('otp_direct:') ? '123456' : null,
      );
      db.user.findFirst.mockResolvedValue({ id: 'u1' });
      db.user.update.mockResolvedValue({ id: 'u1' });

      await service.resetPassword({
        identifier: '9876543210',
        otp: '123456',
        password: 'new-pass-1',
      } as any);

      // invalidateOtps deleted the keys; a second attempt finds nothing.
      redis.get.mockResolvedValue(null);
      await expect(
        service.resetPassword({
          identifier: '9876543210',
          otp: '123456',
          password: 'another-pass',
        } as any),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('OTP purpose separation (verifyOtp)', () => {
    const storedOtp = (purpose: string | null) =>
      redis.get.mockImplementation(async (key: string) => {
        if (key.startsWith('otp_direct:')) return '123456';
        if (key.startsWith('otp_purpose:')) return purpose;
        return null;
      });

    it('recovery verification returns a recovery-only result with no tokens', async () => {
      storedOtp('PASSWORD_RESET');

      const res: any = await service.verifyOtp({
        phone: '9876543210',
        countryCode: '+91',
        otp: '123456',
        role: 'EMPLOYEE',
        purpose: 'PASSWORD_RESET',
      } as any);

      expect(res.success).toBe(true);
      expect(res.accessToken).toBeUndefined();
      expect(res.refreshToken).toBeUndefined();
      expect(jwt.signAsync).not.toHaveBeenCalled();
      // Recovery verify must not resolve/create a user or issue a session.
      expect(db.user.findFirst).not.toHaveBeenCalled();
      expect(db.user.create).not.toHaveBeenCalled();
      // The code is still converted into the single-use reset credential.
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining('otp_reset:'),
        '123456',
        expect.any(Number),
      );
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp_direct:'));
      expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('otp_purpose:'));
    });

    it('a recovery OTP cannot be used for normal login', async () => {
      storedOtp('PASSWORD_RESET');

      await expect(
        service.verifyOtp({
          phone: '9876543210',
          countryCode: '+91',
          otp: '123456',
          role: 'EMPLOYEE',
        } as any),
      ).rejects.toThrow(UnauthorizedException);
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });

    it('a normal login OTP cannot be used for password recovery', async () => {
      storedOtp('LOGIN');

      await expect(
        service.verifyOtp({
          phone: '9876543210',
          countryCode: '+91',
          otp: '123456',
          role: 'EMPLOYEE',
          purpose: 'PASSWORD_RESET',
        } as any),
      ).rejects.toThrow(UnauthorizedException);
      // The mismatched attempt must not consume the login OTP.
      expect(redis.del).not.toHaveBeenCalledWith(
        expect.stringContaining('otp_direct:'),
      );
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });

    it('a legacy OTP without a stored purpose still works for normal login', async () => {
      storedOtp(null);
      db.user.findFirst.mockResolvedValue({
        id: 'u1',
        phone: '+919876543210',
        role: UserRole.DRIVER,
        status: 'ACTIVE',
        fullName: 'Driver One',
      });

      const res: any = await service.verifyOtp({
        phone: '9876543210',
        countryCode: '+91',
        otp: '123456',
        role: 'DRIVER',
      } as any);

      expect(res.accessToken).toBeDefined();
      expect(res.refreshToken).toBeDefined();
    });

    it('a login-purpose OTP still issues tokens for existing roles', async () => {
      storedOtp('LOGIN');
      db.user.findFirst.mockResolvedValue({
        id: 'u2',
        phone: '+919876543210',
        role: UserRole.VENDOR,
        status: 'ACTIVE',
        fullName: 'Vendor One',
      });

      const res: any = await service.verifyOtp({
        phone: '9876543210',
        countryCode: '+91',
        otp: '123456',
        role: 'VENDOR',
      } as any);

      expect(res.accessToken).toBeDefined();
      expect(res.refreshToken).toBeDefined();
    });

    it('rejects an invalid recovery OTP before any purpose handling', async () => {
      redis.get.mockResolvedValue(null);

      await expect(
        service.verifyOtp({
          phone: '9876543210',
          countryCode: '+91',
          otp: '000000',
          purpose: 'PASSWORD_RESET',
        } as any),
      ).rejects.toThrow(UnauthorizedException);
      expect(redis.set).not.toHaveBeenCalledWith(
        expect.stringContaining('otp_reset:'),
        expect.anything(),
        expect.anything(),
      );
    });

    it('a replayed recovery OTP is rejected after single-use conversion', async () => {
      let calls = 0;
      redis.get.mockImplementation(async (key: string) => {
        if (key.startsWith('otp_direct:')) {
          calls += 1;
          return calls === 1 ? '123456' : null; // deleted after first verify
        }
        if (key.startsWith('otp_purpose:')) return 'PASSWORD_RESET';
        return null;
      });

      const dto: any = {
        phone: '9876543210',
        countryCode: '+91',
        otp: '123456',
        purpose: 'PASSWORD_RESET',
      };
      await service.verifyOtp(dto);
      await expect(service.verifyOtp(dto)).rejects.toThrow(UnauthorizedException);
    });

    it('the verified recovery OTP authorizes exactly one password reset', async () => {
      storedOtp('PASSWORD_RESET');
      await service.verifyOtp({
        phone: '9876543210',
        countryCode: '+91',
        otp: '123456',
        purpose: 'PASSWORD_RESET',
      } as any);

      // resetPassword now sees only the single-use otp_reset credential.
      redis.get.mockImplementation(async (key: string) => {
        if (key.startsWith('otp_reset:')) return '123456';
        return null;
      });
      db.user.findFirst.mockResolvedValue({ id: 'u1', phone: '+919876543210' });
      db.user.update.mockResolvedValue({ id: 'u1' });

      const res = await service.resetPassword({
        identifier: '9876543210',
        otp: '123456',
        password: 'recovered-pass',
      } as any);
      expect(res.success).toBe(true);
    });
  });
});

describe('Employee provisioning default password (CorporateTenantService)', () => {
  let tenantService: CorporateTenantService;
  let db: any;
  let notifications: any;

  beforeEach(() => {
    db = {
      user: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      corporateEmployee: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };
    notifications = {
      sendEmployeeCredentialsEmail: jest
        .fn()
        .mockResolvedValue({ success: true, messageId: 'm1' }),
    };

    tenantService = new CorporateTenantService(
      db as unknown as DatabaseService,
      { log: jest.fn() } as unknown as AuditService,
      { latLngToCell: jest.fn() } as unknown as H3Service,
      undefined,
      undefined,
      notifications as unknown as NotificationsService,
    );
  });

  it('creates the login account with only a PBKDF2 hash and emails credentials', async () => {
    db.user.findFirst.mockResolvedValue(null);
    db.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-new', ...data }));
    db.corporateEmployee.update.mockResolvedValue({});

    await tenantService.ensureEmployeeLoginAccount('emp-1', 'tenant-1', {
      fullName: 'Ravi Kumar',
      phoneNumber: '9876543210',
      email: 'ravi@corp.com',
    });

    expect(db.user.create).toHaveBeenCalledTimes(1);
    const data = db.user.create.mock.calls[0][0].data;
    expect(data.role).toBe(UserRole.EMPLOYEE);
    expect(data.corporateTenantId).toBe('tenant-1');
    expect(data.passwordHash).toMatch(/^[^:]+:[^:]+:\d+$/);
    expect(data.passwordHash.split(':')[2]).toBe('210000');

    expect(notifications.sendEmployeeCredentialsEmail).toHaveBeenCalledTimes(1);
    const mail = notifications.sendEmployeeCredentialsEmail.mock.calls[0][0];
    expect(mail.email).toBe('ravi@corp.com');
    expect(mail.mobileNumber).toContain('9876543210');
    expect(typeof mail.password).toBe('string');
    expect(mail.password.length).toBeGreaterThanOrEqual(6);
    // The emailed plaintext password must verify against the stored hash.
    expect(await verifyPbkdf2Password(mail.password, data.passwordHash)).toBe(true);
  });

  it('backfills a password for an existing employee account that has none', async () => {
    db.user.findFirst.mockResolvedValue({
      id: 'u-old',
      role: UserRole.EMPLOYEE,
      corporateTenantId: 'tenant-1',
      status: 'ACTIVE',
      passwordHash: null,
      email: 'old@corp.com',
    });
    db.corporateEmployee.findUnique.mockResolvedValue(null);
    db.corporateEmployee.update.mockResolvedValue({});
    db.user.update.mockResolvedValue({});

    await tenantService.ensureEmployeeLoginAccount('emp-1', 'tenant-1', {
      fullName: 'Old Emp',
      phoneNumber: '9876543210',
      email: 'old@corp.com',
    });

    const pwUpdate = db.user.update.mock.calls.find(
      (c: any[]) => c[0]?.data?.passwordHash,
    );
    expect(pwUpdate).toBeDefined();
    expect(notifications.sendEmployeeCredentialsEmail).toHaveBeenCalledTimes(1);
  });

  it('does not touch an account that already has a password', async () => {
    db.user.findFirst.mockResolvedValue({
      id: 'u-set',
      role: UserRole.EMPLOYEE,
      corporateTenantId: 'tenant-1',
      status: 'ACTIVE',
      passwordHash: 'existing:hash:210000',
      email: 'set@corp.com',
    });
    db.corporateEmployee.findUnique.mockResolvedValue(null);
    db.corporateEmployee.update.mockResolvedValue({});
    db.user.update.mockResolvedValue({});

    await tenantService.ensureEmployeeLoginAccount('emp-1', 'tenant-1', {
      fullName: 'Set Emp',
      phoneNumber: '9876543210',
      email: 'set@corp.com',
    });

    expect(db.user.create).not.toHaveBeenCalled();
    const pwUpdate = db.user.update.mock.calls.find(
      (c: any[]) => c[0]?.data?.passwordHash,
    );
    expect(pwUpdate).toBeUndefined();
    expect(notifications.sendEmployeeCredentialsEmail).not.toHaveBeenCalled();
  });

  it('never creates a second account for an existing employee phone', async () => {
    db.user.findFirst.mockResolvedValue({
      id: 'u-emp',
      role: UserRole.EMPLOYEE,
      corporateTenantId: 'tenant-1',
      status: 'ACTIVE',
      passwordHash: 'existing:hash:210000',
      email: 'dup@corp.com',
    });
    db.corporateEmployee.findUnique.mockResolvedValue({ id: 'emp-1' });
    db.corporateEmployee.update.mockResolvedValue({});
    db.user.update.mockResolvedValue({});

    await tenantService.ensureEmployeeLoginAccount('emp-1', 'tenant-1', {
      fullName: 'Dup Emp',
      phoneNumber: '9876543210',
      email: 'dup@corp.com',
    });

    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('skips linking when the phone belongs to a non-employee account', async () => {
    db.user.findFirst.mockResolvedValue({
      id: 'u-driver',
      role: UserRole.DRIVER,
      corporateTenantId: null,
      status: 'ACTIVE',
      passwordHash: 'x:y:210000',
      email: 'drv@x.com',
    });

    await tenantService.ensureEmployeeLoginAccount('emp-1', 'tenant-1', {
      fullName: 'Conflict Emp',
      phoneNumber: '9876543210',
      email: 'c@corp.com',
    });

    expect(db.corporateEmployee.update).not.toHaveBeenCalled();
    expect(db.user.create).not.toHaveBeenCalled();
    expect(notifications.sendEmployeeCredentialsEmail).not.toHaveBeenCalled();
  });
});
