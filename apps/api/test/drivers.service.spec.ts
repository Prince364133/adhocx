import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DriversService } from '../src/modules/drivers/drivers.service';
import { DatabaseService } from '../src/database/database.service';
import { StorageService } from '../src/common/storage/storage.service';
import { AuditService } from '../src/modules/audit/audit.service';
import {
  DriverAvailability,
  VerificationStatus,
  InvalidStateTransitionError,
} from '@adhocx/contracts';

describe('DriversService Unit Tests', () => {
  let service: DriversService;
  let db: any;
  let storage: any;
  let audit: any;

  beforeEach(async () => {
    db = {
      driver: {
        findUnique: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
        upsert: jest.fn(),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
      },
      offer: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      vehiclePricingTier: {
        findUnique: jest.fn(async ({ where }: any) => ({
          isActive: where.vehicleType !== 'INACTIVE',
        })),
      },
    };

    storage = {
      saveFile: jest.fn().mockResolvedValue({
        url: '/uploads/sample.pdf',
        filename: 'sample.pdf',
        size: 1024,
        checksum: 'sha256_mock',
      }),
    };

    audit = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DriversService,
        { provide: DatabaseService, useValue: db },
        { provide: StorageService, useValue: storage },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();

    service = module.get<DriversService>(DriversService);
  });

  it('should update availability status when transition is legal', async () => {
    db.driver.findUnique
      .mockResolvedValueOnce({
        id: 'drv-1',
        userId: 'usr-1',
        verificationStatus: VerificationStatus.VERIFIED,
        availabilityStatus: DriverAvailability.OFFLINE,
      })
      .mockResolvedValueOnce({
        id: 'drv-1',
        userId: 'usr-1',
        fullName: 'John Driver',
        phone: '+919876543210',
        verificationStatus: VerificationStatus.VERIFIED,
        availabilityStatus: DriverAvailability.AVAILABLE,
        walletBalance: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

    db.driver.update.mockResolvedValue({ userId: 'usr-1' });

    const result = await service.updateAvailability('usr-1', {
      status: DriverAvailability.AVAILABLE,
    });

    expect(result.availabilityStatus).toBe(DriverAvailability.AVAILABLE);
    expect(db.driver.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'usr-1' },
        data: expect.objectContaining({ availabilityStatus: DriverAvailability.AVAILABLE }),
      }),
    );
  });

  it('should reject illegal availability jump (e.g. OFFLINE directly to BUSY)', async () => {
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      userId: 'usr-1',
      verificationStatus: VerificationStatus.VERIFIED,
      availabilityStatus: DriverAvailability.OFFLINE,
    });

    await expect(
      service.updateAvailability('usr-1', {
        status: DriverAvailability.BUSY,
      }),
    ).rejects.toThrow(InvalidStateTransitionError);
  });

  it.each([
    VerificationStatus.PENDING,
    VerificationStatus.UNDER_REVIEW,
    VerificationStatus.REJECTED,
  ])(
    'should block %s driver from going AVAILABLE without admin approval',
    async (status) => {
      db.driver.findUnique.mockResolvedValueOnce({
        id: 'drv-unverified',
        userId: 'usr-unverified',
        verificationStatus: status,
        availabilityStatus: DriverAvailability.OFFLINE,
      });

      await expect(
        service.updateAvailability('usr-unverified', {
          status: DriverAvailability.AVAILABLE,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(db.driver.update).not.toHaveBeenCalled();
      expect(db.driver.upsert).not.toHaveBeenCalled();
    },
  );

  it('should allow unverified driver to mark OFFLINE without promoting verificationStatus', async () => {
    db.driver.findUnique
      .mockResolvedValueOnce({
        id: 'drv-review',
        userId: 'usr-review',
        verificationStatus: VerificationStatus.UNDER_REVIEW,
        availabilityStatus: DriverAvailability.OFFLINE,
      })
      .mockResolvedValueOnce({
        id: 'drv-review',
        userId: 'usr-review',
        fullName: 'Pending Driver',
        phone: '+919876543211',
        verificationStatus: VerificationStatus.UNDER_REVIEW,
        availabilityStatus: DriverAvailability.OFFLINE,
        walletBalance: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

    db.driver.update.mockResolvedValue({ userId: 'usr-review' });

    const result = await service.updateAvailability('usr-review', {
      status: DriverAvailability.OFFLINE,
    });

    expect(result.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
    const updateArg = db.driver.update.mock.calls[0][0];
    expect(updateArg.data.verificationStatus).toBeUndefined();
  });

  it('should submit KYC and transition status to UNDER_REVIEW with audit log', async () => {
    db.driver.findUnique
      .mockResolvedValueOnce({
        id: 'drv-1',
        userId: 'usr-1',
        verificationStatus: VerificationStatus.PENDING,
      })
      .mockResolvedValueOnce({
        id: 'drv-1',
        userId: 'usr-1',
        fullName: 'John Driver',
        phone: '+919876543210',
        verificationStatus: VerificationStatus.UNDER_REVIEW,
        availabilityStatus: DriverAvailability.OFFLINE,
        walletBalance: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

    db.driver.update.mockResolvedValue({ id: 'drv-1' });

    const result = await service.submitKyc('usr-1', {
      fullName: 'John Driver',
      phone: '+919876543210',
      dateOfBirth: '15/05/1992',
      gender: 'Male',
      address: 'Sector 18, Gurugram',
      emergencyContactName: 'Mary Driver',
      emergencyContactPhone: '+919876543219',
      vehicleType: 'CUSTOM_VAN',
      vehicleModel: 'Force Traveller',
      color: 'White',
      modelYear: '2022',
      idNumber: '123456789012',
      dlNumber: 'DL-12345',
      panNumber: 'ABCDE1234F',
      rcNumber: 'DL01AB1234',
      profilePhotoUrl: '/uploads/selfie.jpg',
      dlFrontUrl: '/uploads/dl-front.jpg',
      aadharFrontUrl: '/uploads/aadhaar-front.jpg',
      aadharBackUrl: '/uploads/aadhaar-back.jpg',
      panDocUrl: '/uploads/pan.jpg',
      rcFrontUrl: '/uploads/rc-front.jpg',
      rcBackUrl: '/uploads/rc-back.jpg',
      insuranceDocUrl: '/uploads/insurance.jpg',
    });

    expect(result.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'usr-1',
        action: 'DRIVER_KYC_SUBMITTED',
      }),
    );
  });

  it('should reject incomplete submitKyc when basic details, docs, vehicle or selfie are missing', async () => {
    db.driver.findUnique.mockResolvedValueOnce({
      id: 'drv-incomplete',
      userId: 'usr-incomplete',
      fullName: 'Partial Driver',
      phone: '+919876500001',
      verificationStatus: VerificationStatus.PENDING,
      dlFrontUrl: '/uploads/dl-only.jpg',
      kycDocuments: {},
    });
    db.user.findUnique.mockResolvedValueOnce({
      id: 'usr-incomplete',
      fullName: 'Partial Driver',
      phone: '+919876500001',
    });

    await expect(
      service.submitKyc('usr-incomplete', {
        vehicleType: 'SEDAN',
      } as any),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'KYC_INCOMPLETE',
        missingFields: expect.arrayContaining([
          'Date of Birth',
          'Residential Address',
          'Emergency Contact Name',
          'Aadhaar Card (Front)',
          'PAN Card',
          'Vehicle Registration Plate',
          'Live Face Verification Selfie',
        ]),
      }),
    });
    expect(db.driver.update).not.toHaveBeenCalled();
  });

  it('should upload document via storage service and log audit', async () => {
    const result = await service.uploadDocument('usr-1', {
      filename: 'dl_front.pdf',
      mimeType: 'application/pdf',
      contentBase64: Buffer.from('dummy content').toString('base64'),
    });

    expect(result.url).toBe('/uploads/sample.pdf');
    expect(storage.saveFile).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DRIVER_DOCUMENT_UPLOADED',
      }),
    );
  });

  it('should return empty scoreHistory for rookie driver with no activity', async () => {
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-new',
      userId: 'usr-new',
      fullName: 'New Driver',
      trustScore: 100.0,
      averageRating: 5.0,
      totalTrips: 0,
      acceptanceRate: 100.0,
      trips: [],
      reviewsReceived: [],
      lastCooldownAt: null,
    });

    const breakdown = await service.getTrustScoreBreakdown('usr-new');
    expect(breakdown.isRookieProtected).toBe(true);
    expect(breakdown.scoreHistory).toEqual([]);
    expect(breakdown.currentScore).toBe(100.0);
  });

  it('should populate scoreHistory from real reviews, completed trips and cooldowns', async () => {
    const now = new Date();
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-active',
      userId: 'usr-active',
      fullName: 'Pro Driver',
      trustScore: 92.5,
      averageRating: 4.8,
      totalTrips: 12,
      acceptanceRate: 90.0,
      trips: [
        {
          id: 'trip-1',
          status: 'COMPLETED',
          pickupAddress: 'Connaught Place, New Delhi',
          dropAddress: 'Gurgaon Cyber City',
          completedAt: new Date(now.getTime() - 3600000),
          createdAt: new Date(now.getTime() - 7200000),
        },
      ],
      reviewsReceived: [
        {
          id: 'rev-1',
          rating: 5,
          feedback: 'Smooth ride',
          tripId: 'trip-1',
          createdAt: new Date(now.getTime() - 1800000),
        },
      ],
      lastCooldownAt: new Date(now.getTime() - 86400000),
      cooldownLevel: 1,
      createdAt: new Date(now.getTime() - 100000000),
    });

    const breakdown = await service.getTrustScoreBreakdown('usr-active');
    expect(breakdown.scoreHistory.length).toBeGreaterThanOrEqual(3);
    const revEntry = breakdown.scoreHistory.find((h) => h.id === 'rev_rev-1');
    expect(revEntry).toBeDefined();
    expect(revEntry?.delta).toBe('Rating');
    expect(revEntry?.type).toBe('INFO');
    expect(revEntry?.title).toContain('Smooth ride');

    const tripEntry = breakdown.scoreHistory.find((h) => h.id === 'trip_trip-1');
    expect(tripEntry).toBeDefined();
    expect(tripEntry?.delta).toBe('+0.5 pts');
    expect(tripEntry?.title).toContain('Connaught Place → Gurgaon Cyber City');
  });

  it('should persist RC_BACK, DL_BACK, and AADHAR_BACK without overwriting front URLs', async () => {
    const existingKyc = {
      rcDocUrl: '/uploads/rc-front.jpg',
      rcFrontUrl: '/uploads/rc-front.jpg',
      dlFrontUrl: '/uploads/dl-front.jpg',
      aadharFrontUrl: '/uploads/aadhar-front.jpg',
    };
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-back',
      userId: 'usr-back',
      kycDocuments: existingKyc,
    });
    db.driver.update.mockResolvedValue({});

    storage.saveFile.mockResolvedValueOnce({
      url: '/uploads/rc-back.jpg',
      filename: 'rc-back.jpg',
      size: 512,
      checksum: 'chk-1',
    });
    await service.uploadDocument('usr-back', {
      documentType: 'RC_BACK',
      filename: 'rc_back.jpg',
      mimeType: 'image/jpeg',
      contentBase64: Buffer.from('rc-back').toString('base64'),
    });
    expect(db.driver.update).toHaveBeenLastCalledWith({
      where: { id: 'drv-back' },
      data: expect.objectContaining({
        kycDocuments: expect.objectContaining({
          rcFrontUrl: '/uploads/rc-front.jpg',
          rcDocUrl: '/uploads/rc-front.jpg',
          rcBackUrl: '/uploads/rc-back.jpg',
        }),
      }),
    });
    expect(db.driver.update.mock.calls[0][0].data.rcDocUrl).toBeUndefined();

    storage.saveFile.mockResolvedValueOnce({
      url: '/uploads/dl-back.jpg',
      filename: 'dl-back.jpg',
      size: 512,
      checksum: 'chk-2',
    });
    await service.uploadDocument('usr-back', {
      documentType: 'DL_BACK',
      filename: 'dl_back.jpg',
      mimeType: 'image/jpeg',
      contentBase64: Buffer.from('dl-back').toString('base64'),
    });
    expect(db.driver.update).toHaveBeenLastCalledWith({
      where: { id: 'drv-back' },
      data: expect.objectContaining({
        dlBackUrl: '/uploads/dl-back.jpg',
        kycDocuments: expect.objectContaining({
          dlFrontUrl: '/uploads/dl-front.jpg',
          dlBackUrl: '/uploads/dl-back.jpg',
        }),
      }),
    });
    expect(db.driver.update.mock.calls[1][0].data.dlFrontUrl).toBeUndefined();

    storage.saveFile.mockResolvedValueOnce({
      url: '/uploads/aadhar-back.jpg',
      filename: 'aadhar-back.jpg',
      size: 512,
      checksum: 'chk-3',
    });
    await service.uploadDocument('usr-back', {
      documentType: 'AADHAR_BACK',
      filename: 'aadhar_back.jpg',
      mimeType: 'image/jpeg',
      contentBase64: Buffer.from('aadhar-back').toString('base64'),
    });
    expect(db.driver.update).toHaveBeenLastCalledWith({
      where: { id: 'drv-back' },
      data: expect.objectContaining({
        aadharBackUrl: '/uploads/aadhar-back.jpg',
        kycDocuments: expect.objectContaining({
          aadharFrontUrl: '/uploads/aadhar-front.jpg',
          aadharBackUrl: '/uploads/aadhar-back.jpg',
        }),
      }),
    });
    expect(db.driver.update.mock.calls[2][0].data.aadharFrontUrl).toBeUndefined();
  });

  it('should return signed accessUrl on PROFILE_PHOTO upload and signed profilePhotoUrl on getProfile', async () => {
    storage.saveFile.mockResolvedValueOnce({
      url: 'https://api.adhocx.com/uploads/fleet-avatar.jpg',
      filename: 'fleet-avatar.jpg',
      size: 2048,
      checksum: 'chk-avatar',
    });
    storage.getDocumentAccessUrl = jest.fn(
      async (raw: string) => `${raw}?exp=1999999999&sig=signed123`,
    );

    db.driver.findUnique
      .mockResolvedValueOnce({
        id: 'drv-fleet-1',
        userId: 'usr-fleet-1',
        fleetId: 'fleet-1',
        kycDocuments: {},
      })
      .mockResolvedValueOnce({
        id: 'drv-fleet-1',
        userId: 'usr-fleet-1',
        fleetId: 'fleet-1',
        fleet: { id: 'fleet-1', name: 'Metro Fleet', code: 'FLT-1' },
        fullName: 'Fleet Driver',
        phone: '+919876543210',
        verificationStatus: VerificationStatus.VERIFIED,
        availabilityStatus: DriverAvailability.AVAILABLE,
        kycDocuments: {
          profilePhotoUrl: 'https://api.adhocx.com/uploads/fleet-avatar.jpg',
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    db.driver.update.mockResolvedValue({});

    const uploaded = await service.uploadDocument('usr-fleet-1', {
      documentType: 'PROFILE_PHOTO',
      filename: 'avatar.jpg',
      mimeType: 'image/jpeg',
      contentBase64: Buffer.from('avatar').toString('base64'),
    });

    expect(uploaded.url).toBe('https://api.adhocx.com/uploads/fleet-avatar.jpg');
    expect(uploaded.accessUrl).toBe(
      'https://api.adhocx.com/uploads/fleet-avatar.jpg?exp=1999999999&sig=signed123',
    );

    const profile = await service.getProfile('usr-fleet-1');
    expect(profile.profilePhotoUrl).toBe(
      'https://api.adhocx.com/uploads/fleet-avatar.jpg?exp=1999999999&sig=signed123',
    );
  });
});

