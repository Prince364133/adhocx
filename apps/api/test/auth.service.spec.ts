import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, BadRequestException, ConflictException } from '@nestjs/common';
import { AuthService } from '../src/modules/auth/auth.service';
import { DatabaseService } from '../src/database/database.service';
import { RedisService } from '../src/redis/redis.service';
import { UserRole } from '@adhocx/contracts';

import { NotificationsService } from '../src/modules/notifications/notifications.service';

// Google OAuth now requires a verified idToken; mock the verifier so unit tests
// can supply the payload the token would have carried.
let mockGooglePayload: any = null;
jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({
    verifyIdToken: jest.fn().mockImplementation(async () => ({
      getPayload: () => mockGooglePayload,
    })),
  })),
}));

describe('AuthService Unit Tests', () => {
  let service: AuthService;
  let db: any;
  let jwt: any;
  let redis: any;
  let notifications: any;
  const initialAllowTestOtp = process.env.ALLOW_TEST_OTP;

  afterAll(() => {
    if (initialAllowTestOtp === undefined) {
      delete process.env.ALLOW_TEST_OTP;
    } else {
      process.env.ALLOW_TEST_OTP = initialAllowTestOtp;
    }
  });

  beforeEach(async () => {
    delete process.env.ALLOW_TEST_OTP;
    db = {
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
      },
    };

    jwt = {
      signAsync: jest.fn().mockResolvedValue('test_token'),
      verifyAsync: jest.fn(),
      // Logout blacklists the token until its JWT exp claim; emulate a token
      // with one hour of remaining validity.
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
              if (key === 'GOOGLE_CLIENT_ID') return 'test-google-client-id';
              return null;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should request OTP and return request ID and expiry', async () => {
    const result = await service.requestOtp({
      phone: '+919876543210',
      role: 'DRIVER',
      isRegister: true,
    });
    expect(result).toBeDefined();
    expect(result.requestId).toBeDefined();
    expect(result.retryAfterSeconds).toBe(30);
    expect(result.expiresAt).toBeDefined();
    expect(redis.checkRateLimit).toHaveBeenCalled();
    expect(redis.set).toHaveBeenCalled();
  });

  it('should request SMS OTP with separate country code and phone number', async () => {
    db.user.findFirst.mockResolvedValue({ role: UserRole.DRIVER });
    const result = await service.requestOtp({
      countryCode: '+91',
      phone: '9876543210',
      channel: 'SMS',
      isRegister: false,
    });
    expect(result).toBeDefined();
    expect(notifications.sendOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: '+919876543210',
        channel: 'SMS',
      }),
    );
  });

  it('uses the fixed OTP without sending SMS only for local test databases', async () => {
    const previousEnv = {
      allowTestOtp: process.env.ALLOW_TEST_OTP,
      nodeEnv: process.env.NODE_ENV,
      databaseUrl: process.env.DATABASE_URL,
    };
    process.env.ALLOW_TEST_OTP = 'true';
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      'postgresql://test:test@127.0.0.1:5432/adhocx_test';
    db.user.findFirst.mockResolvedValue({ role: UserRole.EMPLOYEE });

    try {
      const result = await service.requestOtp({
        countryCode: '+91',
        phone: '9876543210',
        channel: 'SMS',
        isRegister: false,
      });

      expect(result.message).toBe('Local test OTP is ready');
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining('otp:'),
        '123456',
        expect.any(Number),
      );
      expect(notifications.sendOtp).not.toHaveBeenCalled();
    } finally {
      if (previousEnv.allowTestOtp === undefined) {
        delete process.env.ALLOW_TEST_OTP;
      } else {
        process.env.ALLOW_TEST_OTP = previousEnv.allowTestOtp;
      }
      if (previousEnv.nodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousEnv.nodeEnv;
      }
      if (previousEnv.databaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousEnv.databaseUrl;
      }
    }
  });

  it('should reject SMS OTP for roles outside the allowed app authentication flows', async () => {
    db.user.findFirst.mockResolvedValue({ role: UserRole.ADMIN });

    await expect(service.requestOtp({
      phone: '+919876543210',
      channel: 'SMS',
      isRegister: false,
    })).rejects.toThrow(BadRequestException);

    expect(notifications.sendOtp).not.toHaveBeenCalled();
  });

  it('should keep email OTP available for other account roles', async () => {
    db.user.findFirst.mockResolvedValue({ role: UserRole.ADMIN });

    await service.requestOtp({
      email: 'admin@example.com',
      channel: 'EMAIL',
      isRegister: false,
    });

    expect(notifications.sendOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'admin@example.com',
        channel: 'EMAIL',
      }),
    );
  });

  it('should reject OTP request when rate limit is exceeded', async () => {
    redis.checkRateLimit.mockResolvedValueOnce({ allowed: false, remaining: 0, resetAfter: 600 });
    await expect(service.requestOtp({
      phone: '+919876543210',
      role: 'DRIVER',
      isRegister: true,
    })).rejects.toThrow(BadRequestException);
  });

  it('should verify OTP and create new user if not exists', async () => {
    const otpRes = await service.requestOtp({
      phone: '+919876543210',
      role: 'DRIVER',
      isRegister: true,
    });
    const sentOtp = (notifications.sendOtp as jest.Mock).mock.calls[0][0].otp;
    redis.get.mockResolvedValue(sentOtp);

    db.user.findFirst.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue(null);
    db.user.create.mockResolvedValue({
      id: 'usr-1',
      phone: '+919876543210',
      role: UserRole.DRIVER,
      fullName: null,
      driver: null,
      vendor: null,
    });

    const result: any = await service.verifyOtp({
      requestId: otpRes.requestId,
      phone: '+919876543210',
      otp: sentOtp,
    });

    expect(result.accessToken).toBe('test_token');
    expect(result.user.id).toBe('usr-1');
    expect(redis.del).toHaveBeenCalledWith('ratelimit:otp_verify:+919876543210');
  });

  it('should clear any prior verify rate-limit lockout when a new OTP is requested', async () => {
    db.user.findFirst.mockResolvedValue({ id: 'usr-1', role: UserRole.DRIVER });
    await service.requestOtp({ phone: '+919876543210', isRegister: false });
    expect(redis.del).toHaveBeenCalledWith('ratelimit:otp_verify:+919876543210');
  });

  it('should reject incorrect OTP', async () => {
    const otpRes = await service.requestOtp({
      phone: '+919876543210',
      role: 'DRIVER',
      isRegister: true,
    });
    redis.get.mockResolvedValueOnce('123456');

    await expect(
      service.verifyOtp({
        requestId: otpRes.requestId,
        phone: '+919876543210',
        otp: '999999',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should blacklist token on logout', async () => {
    await service.logout('jwt_sample_token');
    expect(redis.blacklistToken).toHaveBeenCalledWith('jwt_sample_token', 3600);
  });

  it('should retrieve current user profile', async () => {
    db.user.findUnique.mockResolvedValue({
      id: 'usr-1',
      phone: '+919876543210',
      role: UserRole.DRIVER,
      fullName: 'Test Driver',
      status: 'ACTIVE',
      driver: {
        id: 'drv-1',
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'AVAILABLE',
        walletBalance: 1250.50,
      },
      createdAt: new Date(),
    });

    const user = await service.getCurrentUser('usr-1');
    expect(user.id).toBe('usr-1');
    expect(user.driverProfile?.verificationStatus).toBe('VERIFIED');
    expect(user.driverProfile?.walletBalance).toBe(1250.50);
  });

  it('should enforce 1-Account 1-Role rule on registration when mobile is already registered with another role', async () => {
    db.user.findFirst.mockResolvedValueOnce({
      id: 'existing-driver',
      phone: '+919876543210',
      role: UserRole.DRIVER,
    });

    await expect(
      service.requestOtp({
        phone: '+919876543210',
        role: 'VENDOR',
        isRegister: true,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('should enforce 1-Account 1-Role rule on registration when email is already registered with another role', async () => {
    db.user.findFirst.mockResolvedValueOnce({
      id: 'existing-vendor',
      email: 'vendor@company.com',
      role: UserRole.VENDOR,
    });

    await expect(
      service.requestOtp({
        email: 'vendor@company.com',
        role: 'DRIVER',
        isRegister: true,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('should create user without generating fake random phone number during social auth', async () => {
    db.user.findFirst.mockResolvedValueOnce(null); // no existing user
    db.user.create.mockImplementationOnce(({ data }: any) => {
      return {
        id: 'new-social-user',
        email: data.email,
        phone: data.phone,
        role: data.role,
        fullName: data.fullName,
      };
    });

    mockGooglePayload = {
      email: 'newuser@gmail.com',
      email_verified: true,
      name: 'New User',
    };
    const res = await service.socialAuth({
      provider: 'GOOGLE',
      idToken: 'fake-google-id-token',
      email: 'newuser@gmail.com',
      fullName: 'New User',
      role: 'VENDOR',
    });

    expect(res.user.email).toBe('newuser@gmail.com');
    // Ensure phone was NOT generated with a fake random number like +916...
    expect(res.user.phone).toBeUndefined();
    expect(db.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          phone: undefined,
        }),
      }),
    );
  });

  it('should auto-detect user role on social auth if account already exists with registered role', async () => {
    db.user.findFirst.mockResolvedValueOnce({
      id: 'existing-driver',
      email: 'driver@gmail.com',
      role: UserRole.DRIVER,
    });

    mockGooglePayload = {
      email: 'driver@gmail.com',
      email_verified: true,
      name: 'Existing Driver',
    };
    const res = await service.socialAuth({
      provider: 'GOOGLE',
      idToken: 'fake-google-id-token',
      email: 'driver@gmail.com',
      role: 'VENDOR',
    });
    expect(res.user.role).toBe(UserRole.DRIVER);
  });

  it('should auto-detect user role on login if account already exists with registered role', async () => {
    db.user.findFirst.mockResolvedValueOnce({
      id: 'existing-driver',
      phone: '+919876543210',
      passwordHash: 'salt:key',
      role: UserRole.DRIVER,
    });
    jest.spyOn(service as any, 'verifyPassword').mockReturnValue(true);

    const res = await service.login({
      identifier: '+919876543210',
      password: 'Password123!',
      role: 'VENDOR',
    });
    expect(res.user.role).toBe(UserRole.DRIVER);
  });
});
