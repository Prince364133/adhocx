import { Test, TestingModule } from '@nestjs/testing';
import { AdminService } from '../src/modules/admin/admin.service';
import { DriversService } from '../src/modules/drivers/drivers.service';
import { DatabaseService } from '../src/database/database.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { StorageService } from '../src/common/storage/storage.service';
import { VerificationStatus } from '@adhocx/contracts';

describe('Verification Review Checklist & Scoped Resubmission', () => {
  let adminService: AdminService;
  let driversService: DriversService;
  let db: any;
  let audit: any;

  let storedDriver: any;

  beforeEach(async () => {
    storedDriver = {
      id: 'drv-101',
      userId: 'usr-101',
      fullName: 'Ramesh Kumar',
      phone: '+919876543210',
      email: 'ramesh@example.com',
      gender: 'Male',
      dateOfBirth: '1994-05-12',
      address: 'Hyderabad',
      emergencyContactName: 'Suresh',
      emergencyContactPhone: '+919111111111',
      verificationStatus: VerificationStatus.UNDER_REVIEW,
      availabilityStatus: 'OFFLINE',
      rejectionReason: null,
      walletBalance: 0,
      dlNumber: 'TS0920180001234',
      panNumber: 'ABCDE1234F',
      rcNumber: 'TS09AB1234',
      vehicleType: 'SEDAN',
      vehicleModel: 'Dzire',
      vehicleColor: 'White',
      modelYear: '2022',
      vehiclePlate: 'TS09AB1234',
      profilePhotoUrl: '/uploads/selfie-old.jpg',
      dlFrontUrl: '/uploads/dl-old.jpg',
      dlBackUrl: null,
      aadharFrontUrl: '/uploads/aadhar-front-ok.jpg',
      aadharBackUrl: '/uploads/aadhar-back-ok.jpg',
      panDocUrl: '/uploads/pan-ok.jpg',
      rcDocUrl: '/uploads/rc-front-ok.jpg',
      rcFrontUrl: '/uploads/rc-front-ok.jpg',
      rcBackUrl: '/uploads/rc-back-ok.jpg',
      insuranceDocUrl: '/uploads/insurance-old.jpg',
      vehiclePhotoUrl: null,
      fleetOwnerId: null,
      referralCode: null,
      kycDocuments: {
        aadharFrontUrl: '/uploads/aadhar-front-ok.jpg',
        panDocUrl: '/uploads/pan-ok.jpg',
        rcFrontUrl: '/uploads/rc-front-ok.jpg',
        rcBackUrl: '/uploads/rc-back-ok.jpg',
        profilePhotoUrl: '/uploads/selfie-old.jpg',
      },
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      user: {
        id: 'usr-101',
        name: 'Ramesh Kumar',
        phone: '+919876543210',
        email: 'ramesh@example.com',
        role: 'DRIVER',
        status: 'ACTIVE',
        avatarUrl: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      fleetOwner: null,
      trips: [],
      reviews: [],
      kycReviewHistory: [],
    };

    db = {
      driver: {
        findUnique: jest.fn(async () => ({ ...storedDriver })),
        update: jest.fn(async ({ data }: any) => {
          storedDriver = { ...storedDriver, ...data };
          return { ...storedDriver };
        }),
      },
      user: {
        findUnique: jest.fn(async () => storedDriver.user),
        update: jest.fn(async ({ data }: any) => {
          storedDriver.user = { ...storedDriver.user, ...data };
          return storedDriver.user;
        }),
      },
      offer: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      vehiclePricingTier: {
        findUnique: jest.fn().mockResolvedValue({ isActive: true }),
      },
      kycReviewHistory: {
        create: jest.fn().mockResolvedValue({ id: 'hist-1' }),
      },
      driverReferral: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      digioVerification: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (cb: any) => cb(db)),
    };

    audit = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        DriversService,
        { provide: DatabaseService, useValue: db },
        { provide: AuditService, useValue: audit },
        {
          provide: StorageService,
          useValue: {
            saveFile: jest.fn(),
            getFileUrl: jest.fn((u: string) => u),
            getDocumentAccessUrl: jest.fn(async (u: string) => u),
          },
        },
      ],
    }).compile();

    adminService = module.get<AdminService>(AdminService);
    driversService = module.get<DriversService>(DriversService);
  });

  it('stores structured rejectedItems + reason on rejectDriver, surfaces them on driver profile & admin detail, and clears after resubmission + approval', async () => {
    const rejectedItems = [
      {
        key: 'PAN_CARD',
        label: 'PAN Card',
        category: 'IDENTITY_DOC',
        note: 'PAN card photo is blurry',
      },
      {
        key: 'INSURANCE',
        label: 'Commercial Insurance',
        category: 'VEHICLE_DOC',
        note: 'Policy document is expired',
      },
    ];

    await adminService.rejectDriver('drv-101', 'admin-1', {
      reason: 'PAN is blurry and insurance is expired',
      rejectedItems,
    });

    expect(storedDriver.verificationStatus).toBe(VerificationStatus.REJECTED);
    expect(storedDriver.rejectionReason).toBe('PAN is blurry and insurance is expired');
    expect(storedDriver.kycDocuments.verificationRejection).toBeDefined();
    expect(storedDriver.kycDocuments.verificationRejection.items).toHaveLength(2);
    expect(storedDriver.kycDocuments.verificationRejection.items[0].key).toBe('PAN_CARD');

    // Driver getProfile returns exact rejection reason & flagged items
    const profileWhileRejected = await driversService.getProfile('usr-101');
    expect(profileWhileRejected.verificationStatus).toBe(VerificationStatus.REJECTED);
    expect(profileWhileRejected.rejectionReason).toBe('PAN is blurry and insurance is expired');
    expect(profileWhileRejected.rejectedItems).toEqual(rejectedItems);

    // Admin detail also returns rejectedItems
    const adminDetail = await adminService.getDriverDetails('drv-101');
    expect(adminDetail.rejectedItems).toEqual(rejectedItems);

    // Driver resubmits ONLY the corrected PAN & insurance URLs while keeping untouched docs preserved
    await driversService.submitKyc('usr-101', {
      fullName: 'Ramesh Kumar',
      phone: '+919876543210',
      dateOfBirth: '12/05/1994',
      gender: 'Male',
      address: 'Hyderabad',
      emergencyContactName: 'Suresh',
      emergencyContactPhone: '+919111111111',
      documentUrls: ['/uploads/pan-fixed.jpg', '/uploads/insurance-fixed.jpg'],
      panDocUrl: '/uploads/pan-fixed.jpg',
      insuranceDocUrl: '/uploads/insurance-fixed.jpg',
      vehicle: {
        type: 'SEDAN',
        model: 'Dzire',
        color: 'White',
        registrationNumber: 'TS09AB1234',
        year: '2022',
      },
    });

    expect(storedDriver.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
    expect(storedDriver.kycDocuments.verificationRejection).toBeUndefined();
    // Untouched docs must remain intact
    expect(storedDriver.aadharFrontUrl).toBe('/uploads/aadhar-front-ok.jpg');
    expect(storedDriver.rcFrontUrl).toBe('/uploads/rc-front-ok.jpg');
    // Re-uploaded docs updated
    expect(storedDriver.panDocUrl).toBe('/uploads/pan-fixed.jpg');
    expect(storedDriver.insuranceDocUrl).toBe('/uploads/insurance-fixed.jpg');

    const profileUnderReview = await driversService.getProfile('usr-101');
    expect(profileUnderReview.rejectedItems).toBeUndefined();

    // Admin approves with complete checklist
    await adminService.verifyDriver('drv-101', 'admin-1', {
      notes: 'All checked items verified',
      verifiedChecklist: ['FULL_NAME', 'PAN_CARD', 'INSURANCE', 'AADHAR_FRONT'],
    });

    expect(storedDriver.verificationStatus).toBe(VerificationStatus.VERIFIED);
    expect(storedDriver.rejectionReason).toBeNull();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ADMIN_DRIVER_VERIFIED',
        metadata: expect.objectContaining({
          verifiedChecklist: ['FULL_NAME', 'PAN_CARD', 'INSURANCE', 'AADHAR_FRONT'],
        }),
      }),
    );
  });
});
