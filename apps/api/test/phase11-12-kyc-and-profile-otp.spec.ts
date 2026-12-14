import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  DriverAvailability,
  InvalidStateTransitionError,
  UserRole,
  UserStatus,
  VerificationStatus,
  VerificationType,
} from '@adhocx/contracts';
import { assertPhoneAvailable } from '../src/common';
import { DriversService } from '../src/modules/drivers/drivers.service';
import { LocationsService } from '../src/modules/locations/locations.service';
import { VendorsService } from '../src/modules/vendors/vendors.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { AdminService } from '../src/modules/admin/admin.service';
import { DatabaseService } from '../src/database/database.service';
import { StorageService } from '../src/common/storage/storage.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { RedisService } from '../src/redis/redis.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';

describe('Phase 11 & 12: Identity Documents, Document Update Verification & Profile OTP Security', () => {
  describe('Phase 11: Signed Doc URLs & Document Update Verification Workflow', () => {
    let driversService: DriversService;
    let adminService: AdminService;
    let vendorsService: VendorsService;
    let authService: AuthService;
    let locations: any;
    let db: any;
    let storage: any;
    let audit: any;
    let notifications: any;

    beforeEach(async () => {
      locations = {
        removeDriverFromAvailable: jest.fn().mockResolvedValue(undefined),
      };
      db = {
        driver: {
          findUnique: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({}),
        },
        vendor: {
          findUnique: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          count: jest.fn().mockResolvedValue(0),
          update: jest.fn().mockResolvedValue({}),
          upsert: jest.fn().mockResolvedValue({}),
        },
        offer: {
          findMany: jest.fn().mockResolvedValue([]),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        driverAvailabilityLog: {
          create: jest.fn().mockResolvedValue({}),
        },
        user: {
          findUnique: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn(),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({}),
          findMany: jest.fn().mockResolvedValue([]),
        },
        kycReviewHistory: {
          create: jest.fn().mockResolvedValue({}),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };

      storage = {
        saveFile: jest.fn().mockResolvedValue({
          url: '/uploads/new_dl.jpg',
          filename: 'new_dl.jpg',
          size: 128,
          checksum: 'abc123',
        }),
        getDocumentAccessUrl: jest.fn(async (raw: string) =>
          raw.includes('?sig=') ? raw : `https://signed.adhocx.test${raw.startsWith('/') ? '' : '/'}${raw}?sig=signed`,
        ),
      };

      audit = { log: jest.fn().mockResolvedValue(undefined) };
      notifications = {
        emitEvent: jest.fn(),
        sendPushToUser: jest.fn().mockResolvedValue({ success: true }),
        sendKycStatusNotification: jest.fn().mockResolvedValue(undefined),
      };

      const driversModule: TestingModule = await Test.createTestingModule({
        providers: [
          DriversService,
          { provide: DatabaseService, useValue: db },
          { provide: StorageService, useValue: storage },
          { provide: AuditService, useValue: audit },
          { provide: LocationsService, useValue: locations },
          {
            provide: RedisService,
            useValue: { del: jest.fn().mockResolvedValue(undefined) },
          },
          { provide: NotificationsService, useValue: notifications },
        ],
      }).compile();
      driversService = driversModule.get<DriversService>(DriversService);

      const vendorsModule: TestingModule = await Test.createTestingModule({
        providers: [
          VendorsService,
          { provide: DatabaseService, useValue: db },
          { provide: StorageService, useValue: storage },
          { provide: AuditService, useValue: audit },
          { provide: NotificationsService, useValue: notifications },
        ],
      }).compile();
      vendorsService = vendorsModule.get<VendorsService>(VendorsService);

      const authModuleH6: TestingModule = await Test.createTestingModule({
        providers: [
          AuthService,
          JwtService,
          { provide: DatabaseService, useValue: db },
          {
            provide: RedisService,
            useValue: {
              get: jest.fn().mockResolvedValue(null),
              set: jest.fn().mockResolvedValue(undefined),
              del: jest.fn().mockResolvedValue(undefined),
              checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }),
            },
          },
          { provide: NotificationsService, useValue: notifications },
          { provide: StorageService, useValue: storage },
          {
            provide: ConfigService,
            useValue: {
              get: jest.fn((key: string) =>
                key === 'auth.jwtAccessSecret' ? 'h6_access' : key === 'auth.jwtRefreshSecret' ? 'h6_refresh' : null,
              ),
            },
          },
        ],
      }).compile();
      authService = authModuleH6.get<AuthService>(AuthService);

      const adminModule: TestingModule = await Test.createTestingModule({
        providers: [
          AdminService,
          { provide: DatabaseService, useValue: db },
          { provide: AuditService, useValue: audit },
          { provide: NotificationsService, useValue: notifications },
          { provide: StorageService, useValue: storage },
          {
            provide: RedisService,
            useValue: {
              revokeUserSessions: jest.fn().mockResolvedValue(undefined),
              unrevokeUser: jest.fn().mockResolvedValue(undefined),
            },
          },
        ],
      }).compile();
      adminService = adminModule.get<AdminService>(AdminService);
    });

    it('DriversService.getProfile returns signed access URLs for all top-level documents and docsList', async () => {
      db.driver.findUnique.mockResolvedValue({
        id: 'drv-1',
        userId: 'usr-1',
        fullName: 'Ravi Kumar',
        phone: '+919876543210',
        verificationStatus: VerificationStatus.VERIFIED,
        verificationType: VerificationType.ONBOARDING_VERIFICATION,
        availabilityStatus: DriverAvailability.AVAILABLE,
        walletBalance: 100,
        dlFrontUrl: '/uploads/dl_f.jpg',
        dlBackUrl: '/uploads/dl_b.jpg',
        aadharFrontUrl: '/uploads/adh_f.jpg',
        aadharBackUrl: '/uploads/adh_b.jpg',
        panDocUrl: '/uploads/pan.pdf',
        rcDocUrl: '/uploads/rc_f.jpg',
        insuranceDocUrl: '/uploads/ins.jpg',
        vehiclePhotoUrl: '/uploads/veh.jpg',
        kycDocuments: {
          rcBackUrl: '/uploads/permit.pdf',
          profilePhotoUrl: '/uploads/selfie.jpg',
        },
        user: { phone: '+919876543210', email: 'ravi@example.com' },
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-02T00:00:00Z'),
      });

      const profile = await driversService.getProfile('usr-1');

      expect(profile.dlFrontUrl).toContain('?sig=signed');
      expect(profile.dlBackUrl).toContain('?sig=signed');
      expect(profile.aadharFrontUrl).toContain('?sig=signed');
      expect(profile.aadharBackUrl).toContain('?sig=signed');
      expect(profile.panDocUrl).toContain('?sig=signed');
      expect(profile.rcDocUrl).toContain('?sig=signed');
      expect(profile.rcBackUrl).toContain('?sig=signed');
      expect(profile.insuranceDocUrl).toContain('?sig=signed');
      expect(profile.vehiclePhotoUrl).toContain('?sig=signed');
      expect(profile.profilePhotoUrl).toContain('?sig=signed');
      expect(profile.verificationType).toBe(VerificationType.ONBOARDING_VERIFICATION);
    });

    it('stages reviewable doc re-uploads while verified, submits DOCUMENT_UPDATE_VERIFICATION + OFFLINE, and Admin restores VERIFIED', async () => {
      const driverRow: any = {
        id: 'drv-2',
        userId: 'usr-2',
        fullName: 'Suresh',
        phone: '+919876543211',
        verificationStatus: VerificationStatus.VERIFIED,
        verificationType: VerificationType.ONBOARDING_VERIFICATION,
        availabilityStatus: DriverAvailability.AVAILABLE,
        pendingDocumentChanges: null,
        kycDocuments: { profilePhotoUrl: '/uploads/p.jpg' },
        walletBalance: 0,
        user: { phone: '+919876543211' },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      db.driver.findUnique.mockImplementation(async () => ({ ...driverRow }));
      db.driver.update.mockImplementation(async ({ data }: any) => {
        Object.assign(driverRow, data);
        return { ...driverRow };
      });

      // Uploading reviewable doc stages DL without forcing immediate verificationStatus drop
      await driversService.uploadDocument(
        'usr-2',
        { documentType: 'DRIVING_LICENSE' },
        { buffer: Buffer.from('img'), originalname: 'dl.jpg', mimetype: 'image/jpeg', size: 3 },
      );
      expect(driverRow.pendingDocumentChanges?.stagedDocTypes).toContain('DRIVING_LICENSE');
      expect(driverRow.verificationStatus).toBe(VerificationStatus.VERIFIED);

      // Uploading PROFILE_PHOTO must NOT stage document verification
      await driversService.uploadDocument(
        'usr-2',
        { documentType: 'PROFILE_PHOTO' },
        { buffer: Buffer.from('pic'), originalname: 'selfie.jpg', mimetype: 'image/jpeg', size: 3 },
      );
      expect(driverRow.pendingDocumentChanges?.stagedDocTypes).not.toContain('PROFILE_PHOTO');

      // Submitting document update transitions to UNDER_REVIEW + DOCUMENT_UPDATE_VERIFICATION + OFFLINE + removes from GEO pool + expires offers
      db.offer.findMany.mockResolvedValue([{ id: 'off-open-1' }]);
      const submitted = await driversService.submitDocumentUpdate('usr-2', {
        updatedDocTypes: ['DRIVING_LICENSE'],
      });
      expect(driverRow.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
      expect(driverRow.verificationType).toBe(VerificationType.DOCUMENT_UPDATE_VERIFICATION);
      expect(driverRow.availabilityStatus).toBe(DriverAvailability.OFFLINE);
      expect(locations.removeDriverFromAvailable).toHaveBeenCalledWith('drv-2');
      expect(db.offer.updateMany).toHaveBeenCalled();
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'driver:drv-2',
        'OFFER_EXPIRED',
        expect.objectContaining({ offerId: 'off-open-1' }),
      );
      expect(submitted.verificationType).toBe(VerificationType.DOCUMENT_UPDATE_VERIFICATION);
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'admin:verifications',
        'DOCUMENT_UPDATE_SUBMITTED',
        expect.objectContaining({
          entityId: 'drv-2',
          verificationType: VerificationType.DOCUMENT_UPDATE_VERIFICATION,
        }),
      );

      // Admin approves update -> restores VERIFIED, clears pending changes & resets verificationType
      const approved = await adminService.verifyDriver('drv-2', 'admin-1', {
        notes: 'Updated DL verified',
      });
      expect(approved.verificationStatus).toBe(VerificationStatus.VERIFIED);
      expect(driverRow.verificationType).toBe(VerificationType.ONBOARDING_VERIFICATION);
      expect(driverRow.pendingDocumentChanges).toBeNull();
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'ADMIN_DRIVER_VERIFIED',
          metadata: expect.objectContaining({
            verificationType: VerificationType.DOCUMENT_UPDATE_VERIFICATION,
          }),
        }),
      );
    });

    it('supports vendor document upload, signed getProfile docs, AdminService.listVendors signing/type, and signed AuthService.getCurrentUser dlFrontUrl', async () => {
      const vendorRow: any = {
        id: 'vnd-h6',
        userId: 'usr-vnd-h6',
        organizationName: 'H6 Freight Corp',
        fullName: 'Nanda H6',
        phone: '+919182217194',
        verificationStatus: VerificationStatus.VERIFIED,
        verificationType: VerificationType.ONBOARDING_VERIFICATION,
        pendingDocumentChanges: null,
        kycDocuments: {
          gstCertificateUrl: '/uploads/gst_cert.pdf',
        },
        createdAt: new Date(),
        updatedAt: new Date(),
        user: {
          id: 'usr-vnd-h6',
          role: UserRole.VENDOR,
          fullName: 'Nanda H6',
          phone: '+919182217194',
          email: 'nanda.h6@acme.com',
          status: UserStatus.ACTIVE,
        },
      };
      db.user.findUnique.mockResolvedValue(vendorRow.user);
      db.vendor.findUnique.mockResolvedValue(vendorRow);
      db.vendor.update.mockImplementation(async ({ data }: any) => {
        Object.assign(vendorRow, data);
        return vendorRow;
      });

      const uploaded = await vendorsService.uploadDocument(
        'usr-vnd-h6',
        { documentType: 'GST_CERTIFICATE', contentBase64: 'JVBERi0=', filename: 'gst.pdf', mimeType: 'application/pdf' },
      );
      expect(uploaded.fileUrl).toContain('?sig=signed');
      expect(vendorRow.pendingDocumentChanges?.stagedDocTypes).toContain('GST_CERTIFICATE');

      const vProfile = (await vendorsService.getProfile('usr-vnd-h6')) as any;
      expect(vProfile.documents.length).toBeGreaterThanOrEqual(1);
      expect(vProfile.documents[0].fileUrl).toContain('?sig=signed');

      db.vendor.findMany.mockResolvedValue([vendorRow]);
      db.vendor.count.mockResolvedValue(1);
      const adminVendors = await adminService.listVendors({ page: 1, limit: 10 });
      expect(adminVendors.items[0].verificationType).toBe(VerificationType.ONBOARDING_VERIFICATION);
      expect(adminVendors.items[0].documents[0].fileUrl).toContain('?sig=signed');

      db.user.findUnique.mockResolvedValueOnce({
        id: 'usr-drv-h6',
        role: UserRole.DRIVER,
        status: UserStatus.ACTIVE,
        fullName: 'Driver H6',
        phone: '+919876543210',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        driver: {
          id: 'drv-h6',
          verificationStatus: VerificationStatus.VERIFIED,
          availabilityStatus: DriverAvailability.AVAILABLE,
          dlFrontUrl: '/uploads/dl_front_raw.jpg',
          kycDocuments: {},
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      });
      const currentUser = await authService.getCurrentUser('usr-drv-h6');
      expect(currentUser.driverProfile?.dlFrontUrl).toContain('?sig=signed');
    });
  });

  describe('Phase 12: Locked Identity Fields & Authenticated Email/Phone OTP', () => {
    let authService: AuthService;
    let driversService: DriversService;
    let vendorsService: VendorsService;
    let db: any;
    let redis: any;
    let redisStore: Map<string, string>;
    let notifications: any;
    let storage: any;

    beforeEach(async () => {
      redisStore = new Map();
      redis = {
        get: jest.fn(async (k: string) => redisStore.get(k) ?? null),
        set: jest.fn(async (k: string, v: string) => {
          redisStore.set(k, v);
        }),
        del: jest.fn(async (k: string) => {
          redisStore.delete(k);
        }),
        checkRateLimit: jest.fn().mockResolvedValue({ allowed: true, remaining: 5, resetAfter: 60 }),
        unrevokeUser: jest.fn().mockResolvedValue(undefined),
      };

      db = {
        $transaction: jest.fn(async (cb: any) => cb(db)),
        user: {
          findUnique: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({}),
        },
        driver: {
          findUnique: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({}),
        },
        vendor: {
          findUnique: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({}),
          upsert: jest.fn(),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({}),
        },
      };

      notifications = {
        sendOtp: jest.fn().mockResolvedValue({ success: true, channel: 'EMAIL', messageId: 'msg-1' }),
      };

      storage = {
        saveFile: jest.fn().mockResolvedValue({ url: '/uploads/vendor_avatar.jpg' }),
        getDocumentAccessUrl: jest.fn(async (raw: string) => `https://signed.adhocx.test${raw}?sig=v`),
      };

      const authModule = await Test.createTestingModule({
        providers: [
          AuthService,
          JwtService,
          { provide: DatabaseService, useValue: db },
          { provide: RedisService, useValue: redis },
          { provide: NotificationsService, useValue: notifications },
          {
            provide: ConfigService,
            useValue: {
              get: jest.fn((key: string) =>
                key === 'auth.jwtAccessSecret' ? 'p12_access' : key === 'auth.jwtRefreshSecret' ? 'p12_refresh' : null,
              ),
            },
          },
        ],
      }).compile();
      authService = authModule.get<AuthService>(AuthService);

      const driversModule = await Test.createTestingModule({
        providers: [
          DriversService,
          { provide: DatabaseService, useValue: db },
          { provide: StorageService, useValue: storage },
          { provide: AuditService, useValue: { log: jest.fn() } },
        ],
      }).compile();
      driversService = driversModule.get<DriversService>(DriversService);

      const vendorsModule = await Test.createTestingModule({
        providers: [
          VendorsService,
          { provide: DatabaseService, useValue: db },
          { provide: StorageService, useValue: storage },
        ],
      }).compile();
      vendorsService = vendorsModule.get<VendorsService>(VendorsService);
    });

    it('sends SMTP OTP for email change, rejects wrong OTP, and atomically updates email on valid OTP', async () => {
      const userObj: any = {
        id: 'usr-12',
        role: UserRole.VENDOR,
        status: UserStatus.ACTIVE,
        fullName: 'Anita Rao',
        phone: '+919876543210',
        email: 'old@company.com',
        createdAt: new Date(),
        driver: null,
        vendor: {
          id: 'vnd-12',
          organizationName: 'Acme Corp',
          fullName: 'Anita Rao',
          phone: '+919876543210',
          verificationStatus: VerificationStatus.VERIFIED,
          kycDocuments: { companyDetails: { email: 'old@company.com' } },
        },
      };
      db.user.findUnique.mockImplementation(async () => ({ ...userObj }));
      db.vendor.findUnique.mockImplementation(async () => ({ ...userObj.vendor }));
      db.user.update.mockImplementation(async ({ data }: any) => {
        Object.assign(userObj, data);
        return userObj;
      });

      await authService.requestProfileContactOtp('usr-12', {
        channel: 'EMAIL',
        value: 'new.email@company.com',
      });

      expect(notifications.sendOtp).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'new.email@company.com',
          channel: 'EMAIL',
          otp: expect.stringMatching(/^\d{6}$/),
        }),
      );

      const sentOtp = notifications.sendOtp.mock.calls[0][0].otp;

      await expect(
        authService.verifyProfileContactOtp('usr-12', {
          channel: 'EMAIL',
          value: 'new.email@company.com',
          otp: '000000',
        }),
      ).rejects.toThrow(UnauthorizedException);

      const updatedMe = await authService.verifyProfileContactOtp('usr-12', {
        channel: 'EMAIL',
        value: 'new.email@company.com',
        otp: sentOtp,
      });

      expect(userObj.email).toBe('new.email@company.com');
      expect(updatedMe.email).toBe('new.email@company.com');
    });

    it('sends SMS OTP for phone change and rejects duplicate phone across accounts', async () => {
      const userObj: any = {
        id: 'usr-13',
        role: UserRole.DRIVER,
        status: UserStatus.ACTIVE,
        fullName: 'Kiran Patel',
        phone: '+919876543210',
        email: 'kiran@example.com',
        createdAt: new Date(),
        driver: {
          id: 'drv-13',
          fullName: 'Kiran Patel',
          phone: '+919876543210',
          verificationStatus: VerificationStatus.VERIFIED,
          availabilityStatus: DriverAvailability.AVAILABLE,
          walletBalance: 0,
          kycDocuments: {},
        },
        vendor: null,
      };
      db.user.findUnique.mockImplementation(async () => ({ ...userObj }));
      db.user.update.mockImplementation(async ({ data }: any) => {
        Object.assign(userObj, data);
        return userObj;
      });
      db.driver.update.mockImplementation(async ({ data }: any) => {
        Object.assign(userObj.driver, data);
        return userObj.driver;
      });

      // Duplicate check rejects already-registered phone
      db.user.findFirst.mockResolvedValueOnce({ id: 'other-user', status: 'ACTIVE' });
      await expect(
        authService.requestProfileContactOtp('usr-13', {
          channel: 'PHONE',
          value: '9123456789',
        }),
      ).rejects.toThrow(ConflictException);

      db.user.findFirst.mockResolvedValue(null);
      await authService.requestProfileContactOtp('usr-13', {
        channel: 'PHONE',
        value: '9123456789',
      });
      expect(notifications.sendOtp).toHaveBeenCalledWith(
        expect.objectContaining({ phone: '+919123456789', channel: 'SMS' }),
      );

      const smsOtp = notifications.sendOtp.mock.calls[0][0].otp;
      const updated = await authService.verifyProfileContactOtp('usr-13', {
        channel: 'PHONE',
        value: '+919123456789',
        otp: smsOtp,
      });
      expect(updated.phone).toBe('+919123456789');
      expect(userObj.driver.phone).toBe('+919123456789');
    });

    it('blocks direct PATCH edits to locked fullName/DOB/gender/email/phone and preserves Vendor VERIFIED status', async () => {
      db.user.findUnique.mockResolvedValue({
        id: 'usr-lock',
        role: UserRole.DRIVER,
        fullName: 'Pradeep Kudipudi',
        email: 'pradeep@gmail.com',
        phone: '+919663333691',
        driver: { id: 'drv-lock', fullName: 'Pradeep Kudipudi', phone: '+919663333691' },
        vendor: null,
      });

      await expect(
        authService.updateUserProfile('usr-lock', { fullName: 'Different Name' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        authService.updateUserProfile('usr-lock', { email: 'hacker@gmail.com' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        authService.updateUserProfile('usr-lock', { phone: '+919999988888' }),
      ).rejects.toThrow(BadRequestException);

      db.driver.findUnique.mockResolvedValue({
        id: 'drv-lock',
        userId: 'usr-lock',
        fullName: 'Pradeep Kudipudi',
        phone: '+919663333691',
        verificationStatus: VerificationStatus.VERIFIED,
        availabilityStatus: DriverAvailability.AVAILABLE,
        kycDocuments: {
          dateOfBirth: '12 Nov 2002',
          gender: 'Male',
          address: 'Hyderabad',
        },
        user: {
          id: 'usr-lock',
          fullName: 'Pradeep Kudipudi',
          email: 'pradeep@gmail.com',
          phone: '+919663333691',
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(
        driversService.updateProfile('usr-lock', { fullName: 'Changed Name' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        driversService.updateProfile('usr-lock', { dateOfBirth: '01 Jan 1990' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        driversService.updateProfile('usr-lock', { gender: 'Female' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        driversService.updateProfile('usr-lock', { email: 'other@gmail.com' }),
      ).rejects.toThrow(BadRequestException);

      // Routine address/emergency update succeeds
      await expect(
        driversService.updateProfile('usr-lock', {
          address: 'Madhapur, Hyderabad',
          emergencyContactName: 'Priya',
        }),
      ).resolves.toBeDefined();

      // Vendor VERIFIED status must be preserved on updateProfile + profile photo URL is signed
      const vendorRow: any = {
        id: 'vnd-verified',
        userId: 'usr-vnd',
        organizationName: 'Acme Logistics',
        fullName: 'Nanda Kumar',
        phone: '+919182217194',
        verificationStatus: VerificationStatus.VERIFIED,
        kycDocuments: {
          logoUrl: '/uploads/vendor_avatar.jpg',
          companyDetails: { dateOfBirth: '10 May 1990', gender: 'Male' },
        },
        createdAt: new Date(),
        updatedAt: new Date(),
        user: {
          id: 'usr-vnd',
          role: UserRole.VENDOR,
          fullName: 'Nanda Kumar',
          phone: '+919182217194',
          email: 'nanda@acme.com',
        },
      };
      db.user.findUnique.mockResolvedValue(vendorRow.user);
      db.vendor.findUnique.mockResolvedValue(vendorRow);
      db.vendor.upsert.mockImplementation(async ({ update }: any) => ({
        ...vendorRow,
        ...update,
        verificationStatus: update.verificationStatus ?? vendorRow.verificationStatus,
      }));

      const vUpdated = await vendorsService.updateProfile('usr-vnd', {
        address: 'HITEC City, Hyderabad',
      });
      expect(vUpdated.verificationStatus).toBe(VerificationStatus.VERIFIED);

      await expect(
        vendorsService.updateProfile('usr-vnd', { fullName: 'Someone Else' }),
      ).rejects.toThrow(BadRequestException);

      const photoRes = await vendorsService.uploadProfilePhoto('usr-vnd', {
        contentBase64: 'dGVzdA==',
      });
      expect(photoRes.photoUrl).toContain('?sig=v');

      // assertPhoneAvailable surfaces ACCOUNT_DISABLED on Driver/Vendor fallbacks too
      const disabledFallbackDb: any = {
        user: { findFirst: jest.fn().mockResolvedValue(null) },
        driver: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'drv-dis',
            userId: 'usr-dis',
            user: { status: 'DISABLED' },
          }),
        },
        vendor: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      await expect(
        assertPhoneAvailable(disabledFallbackDb, '+919876543210'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'ACCOUNT_DISABLED' }),
      });

      disabledFallbackDb.driver.findFirst.mockResolvedValue(null);
      disabledFallbackDb.vendor.findFirst.mockResolvedValue({
        id: 'vnd-dis',
        userId: 'usr-v-dis',
        user: { status: 'DISABLED' },
      });
      await expect(
        assertPhoneAvailable(disabledFallbackDb, '+919876543210'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'ACCOUNT_DISABLED' }),
      });

      // VendorsService.createProfile validates verification status transitions (rejects SUSPENDED -> UNDER_REVIEW)
      db.vendor.findUnique.mockResolvedValueOnce({
        ...vendorRow,
        verificationStatus: VerificationStatus.SUSPENDED,
      });
      await expect(
        vendorsService.createProfile(
          'usr-vnd',
          { organizationName: 'Acme Logistics', gstNumber: '36AABCU9603R1ZM' } as any,
          vendorRow.phone,
        ),
      ).rejects.toThrow(InvalidStateTransitionError);
    });
  });
});
