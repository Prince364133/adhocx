import { BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TestingModule, Test } from '@nestjs/testing';
import { AuthService } from '../src/modules/auth/auth.service';
import { DriversService } from '../src/modules/drivers/drivers.service';
import { DatabaseService } from '../src/database/database.service';
import { StorageService } from '../src/common/storage/storage.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { VerificationStatus, DriverAvailability } from '@adhocx/contracts';

/**
 * Full-lifecycle stateful simulation of the Driver & Fleet Driver onboarding
 * state machine: verifies that PENDING drafts stay non-onboarded across
 * back-and-forth logins/uploads, partial/underage/out-of-range KYC submissions
 * fail with 400 KYC_INCOMPLETE, fleet codes survive draft resumes, and only a
 * complete 4-pillar submission transitions verificationStatus to UNDER_REVIEW.
 */
describe('Driver & Fleet Driver Onboarding State-Machine Simulation', () => {
  let authService: AuthService;
  let driversService: DriversService;
  let usersById: Map<string, any>;
  let driversByUserId: Map<string, any>;
  let vehiclesByDriverId: Map<string, any>;
  let fleetsByCode: Map<string, any>;
  let fleetHistory: any[];
  let fleetNotifications: any[];
  let uploadSeq: number;

  const createStatefulDb = () => {
    const hydrateDriverRelations = (drv: any) => {
      if (!drv) return null;
      const usr = usersById.get(drv.userId) ?? null;
      const fleet = drv.fleetId
        ? Array.from(fleetsByCode.values()).find((f) => f.id === drv.fleetId) ?? null
        : null;
      return { ...drv, user: usr, fleet };
    };

    const db: any = {
      user: {
        findUnique: jest.fn(async ({ where, include, select }: any) => {
          const user = where.id
            ? usersById.get(where.id)
            : Array.from(usersById.values()).find(
                (u) =>
                  (where.phone && u.phone === where.phone) ||
                  (where.email && u.email === where.email),
              );
          if (!user) return null;
          if (include?.driver || select?.driver) {
            const drv = driversByUserId.get(user.id) ?? null;
            return {
              ...user,
              driver: drv ? hydrateDriverRelations(drv) : null,
              vendor: null,
            };
          }
          return { ...user };
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          const all = Array.from(usersById.values());
          return (
            all.find(
              (u) =>
                (where.phone && u.phone === where.phone) ||
                (where.email && u.email === where.email),
            ) ?? null
          );
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const existing = usersById.get(where.id);
          if (!existing) throw new Error(`User ${where.id} not found`);
          const updated = { ...existing, ...data, updatedAt: new Date() };
          usersById.set(existing.id, updated);
          return updated;
        }),
      },
      driver: {
        findUnique: jest.fn(async ({ where }: any) => {
          const drv = where.userId
            ? driversByUserId.get(where.userId)
            : Array.from(driversByUserId.values()).find((d) => d.id === where.id);
          return drv ? hydrateDriverRelations(drv) : null;
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          const all = Array.from(driversByUserId.values());
          const found = all.find(
            (d) =>
              (!where?.NOT?.id || d.id !== where.NOT.id) &&
              (!where?.NOT?.userId || d.userId !== where.NOT.userId) &&
              (!where?.vehiclePlate || d.vehiclePlate === where.vehiclePlate) &&
              (!where?.phone || d.phone === where.phone),
          );
          return found ? hydrateDriverRelations(found) : null;
        }),
        create: jest.fn(async ({ data }: any) => {
          const drv = {
            id: `drv-${driversByUserId.size + 1}`,
            walletBalance: 0,
            totalTrips: 0,
            trustScore: 100,
            averageRating: 5,
            ratingCount: 0,
            acceptanceRate: 100,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          driversByUserId.set(drv.userId, drv);
          return hydrateDriverRelations(drv);
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const current = where.userId
            ? driversByUserId.get(where.userId)
            : Array.from(driversByUserId.values()).find((d) => d.id === where.id);
          if (!current) throw new Error('Driver not found');
          const next = { ...current, ...data, updatedAt: new Date() };
          driversByUserId.set(current.userId, next);
          return hydrateDriverRelations(next);
        }),
      },
      vehicle: {
        findFirst: jest.fn(async ({ where }: any) => {
          const all = Array.from(vehiclesByDriverId.values());
          return (
            all.find(
              (v) =>
                (!where?.driverId || v.driverId === where.driverId) &&
                (!where?.registrationNumber ||
                  v.registrationNumber === where.registrationNumber) &&
                (!where?.NOT?.driverId || v.driverId !== where.NOT.driverId),
            ) ?? null
          );
        }),
        create: jest.fn(async ({ data }: any) => {
          const v = { id: `veh-${vehiclesByDriverId.size + 1}`, ...data };
          vehiclesByDriverId.set(v.driverId, v);
          return v;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const existing = Array.from(vehiclesByDriverId.values()).find(
            (v) => v.id === where.id,
          );
          if (!existing) throw new Error('Vehicle not found');
          const next = { ...existing, ...data };
          vehiclesByDriverId.set(existing.driverId, next);
          return next;
        }),
      },
      vehiclePricingTier: {
        findUnique: jest.fn(async ({ where }: any) => ({
          isActive: where.vehicleType !== 'INACTIVE',
        })),
      },
      fleet: {
        findUnique: jest.fn(async ({ where }: any) => {
          return fleetsByCode.get(where.code) ?? null;
        }),
      },
      fleetDriverHistory: {
        create: jest.fn(async ({ data }: any) => {
          fleetHistory.push(data);
          return data;
        }),
      },
      fleetNotification: {
        create: jest.fn(async ({ data }: any) => {
          fleetNotifications.push(data);
          return data;
        }),
      },
      offer: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    return db;
  };

  beforeEach(async () => {
    usersById = new Map();
    driversByUserId = new Map();
    vehiclesByDriverId = new Map();
    fleetHistory = [];
    fleetNotifications = [];
    uploadSeq = 0;

    fleetsByCode = new Map([
      [
        'FLT-CNGQK7',
        {
          id: 'fleet-goway-1',
          code: 'FLT-CNGQK7',
          name: 'Goway Commercial Fleet',
          status: 'ACTIVE',
          codeStatus: 'ENABLED',
        },
      ],
    ]);

    const db = createStatefulDb();
    const redis = {
      get: jest.fn(async () => null),
      set: jest.fn(async () => undefined),
      del: jest.fn(async () => undefined),
      isUserRevoked: jest.fn(async () => false),
      getMinTokenIssuedAt: jest.fn(async () => null),
      isTokenBlacklisted: jest.fn(async () => false),
      checkRateLimit: jest.fn(async () => ({ allowed: true, remaining: 5, resetAfter: 60 })),
    };

    authService = new AuthService(
      db,
      new JwtService({ secret: 'sim-jwt-secret-key-at-least-32-chars!!' }),
      { get: jest.fn(() => 'test') } as any,
      redis as any,
      { sendOtp: jest.fn() } as any,
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DriversService,
        { provide: DatabaseService, useValue: db },
        {
          provide: StorageService,
          useValue: {
            getDocumentAccessUrl: jest.fn(async (url: string) => url),
            saveFile: jest.fn(async ({ originalname }: any) => {
              uploadSeq++;
              return {
                url: `https://cdn.adhocx.com/uploads/${uploadSeq}_${originalname}`,
                filename: `${uploadSeq}_${originalname}`,
                size: 2048,
                checksum: `chk_${uploadSeq}`,
              };
            }),
          },
        },
        {
          provide: AuditService,
          useValue: { log: jest.fn().mockResolvedValue(undefined) },
        },
      ],
    }).compile();

    driversService = module.get<DriversService>(DriversService);
  });

  const seedDriverUser = (id: string, phone: string) => {
    usersById.set(id, {
      id,
      phone,
      email: null,
      fullName: 'AdhocX User',
      role: 'DRIVER',
      hasPassword: true,
      passwordHash: 'hash',
      driver: null,
      vendor: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  };

  it('Normal driver: stays PENDING & isOnboarded=false across back-and-forth partial uploads until complete 4-pillar submit', async () => {
    seedDriverUser('u-norm-1', '+919876543210');

    // Initial login state -> not onboarded
    let me = await authService.getCurrentUser('u-norm-1');
    expect(me.isOnboarded).toBe(false);

    // Step 1: Save Basic Details draft
    await driversService.updateProfile('u-norm-1', {
      fullName: 'Ravi Kumar',
      phone: '+919876543210',
      dateOfBirth: '14/05/1992',
      gender: 'Male',
      address: 'Madhapur, Hyderabad',
      emergencyContactName: 'Suresh Kumar',
      emergencyContactPhone: '+919876500001',
    });

    // Step 2 (partial): Upload Driving License ONLY + save partial vehicle plate
    await driversService.uploadDocument(
      'u-norm-1',
      { documentType: 'DRIVING_LICENSE', contentBase64: 'dGVzdA==' },
      { buffer: Buffer.from('dl'), originalname: 'dl.jpg', mimetype: 'image/jpeg', size: 2 },
    );
    await driversService.updateProfile('u-norm-1', {
      vehicleType: 'SEDAN',
      vehiclePlate: 'TS09AB1234',
    });

    // Simulate navigating back and forth 3 times (session refreshes + profile reads)
    for (let i = 0; i < 3; i++) {
      me = await authService.getCurrentUser('u-norm-1');
      const profile = await driversService.getProfile('u-norm-1');
      expect(profile.verificationStatus).toBe(VerificationStatus.PENDING);
      expect(me.isOnboarded).toBe(false);
    }

    // Attempt partial KYC submit (missing Aadhaar Back, PAN, Selfie, Vehicle Year/Color/RC Back/Insurance)
    await expect(
      driversService.submitKyc('u-norm-1', {
        vehicleType: 'SEDAN',
        vehicleModel: 'Maruti Dzire',
      }),
    ).rejects.toThrow(BadRequestException);

    // Still PENDING & isOnboarded=false after rejected incomplete submit
    me = await authService.getCurrentUser('u-norm-1');
    expect(me.isOnboarded).toBe(false);
    expect(driversByUserId.get('u-norm-1').verificationStatus).toBe(VerificationStatus.PENDING);

    // Reject underage DOB (under 18) even with all docs
    await expect(
      driversService.submitKyc('u-norm-1', {
        fullName: 'Ravi Kumar',
        phone: '+919876543210',
        dateOfBirth: '10/05/2015',
        gender: 'Male',
        address: 'Madhapur, Hyderabad',
        emergencyContactName: 'Suresh Kumar',
        emergencyContactPhone: '+919876500001',
        dlFrontUrl: 'https://cdn.adhocx.com/dl.jpg',
        aadharFrontUrl: 'https://cdn.adhocx.com/af.jpg',
        aadharBackUrl: 'https://cdn.adhocx.com/ab.jpg',
        panDocUrl: 'https://cdn.adhocx.com/pan.jpg',
        profilePhotoUrl: 'https://cdn.adhocx.com/selfie.jpg',
        vehicleType: 'SEDAN',
        vehicleModel: 'Maruti Dzire',
        vehiclePlate: 'TS09AB1234',
        modelYear: '2023',
        vehicleColor: 'White',
        rcFrontUrl: 'https://cdn.adhocx.com/rcf.jpg',
        rcBackUrl: 'https://cdn.adhocx.com/rcb.jpg',
        insuranceDocUrl: 'https://cdn.adhocx.com/ins.jpg',
      }),
    ).rejects.toThrow(BadRequestException);

    // Reject out-of-range modelYear
    await expect(
      driversService.submitKyc('u-norm-1', {
        dateOfBirth: '14/05/1992',
        aadharFrontUrl: 'https://cdn.adhocx.com/af.jpg',
        aadharBackUrl: 'https://cdn.adhocx.com/ab.jpg',
        panDocUrl: 'https://cdn.adhocx.com/pan.jpg',
        profilePhotoUrl: 'https://cdn.adhocx.com/selfie.jpg',
        vehicleType: 'SEDAN',
        vehicleModel: 'Maruti Dzire',
        vehiclePlate: 'TS09AB1234',
        modelYear: '1850',
        vehicleColor: 'White',
        rcFrontUrl: 'https://cdn.adhocx.com/rcf.jpg',
        rcBackUrl: 'https://cdn.adhocx.com/rcb.jpg',
        insuranceDocUrl: 'https://cdn.adhocx.com/ins.jpg',
      }),
    ).rejects.toThrow(BadRequestException);

    // Complete all 4 pillars cleanly
    const submitted = await driversService.submitKyc('u-norm-1', {
      dateOfBirth: '14/05/1992',
      aadharFrontUrl: 'https://cdn.adhocx.com/af.jpg',
      aadharBackUrl: 'https://cdn.adhocx.com/ab.jpg',
      panDocUrl: 'https://cdn.adhocx.com/pan.jpg',
      profilePhotoUrl: 'https://cdn.adhocx.com/selfie.jpg',
      vehicleType: 'SEDAN',
      vehicleModel: 'Maruti Dzire',
      vehiclePlate: 'TS09AB1234',
      modelYear: '2023',
      vehicleColor: 'White',
      rcFrontUrl: 'https://cdn.adhocx.com/rcf.jpg',
      rcBackUrl: 'https://cdn.adhocx.com/rcb.jpg',
      insuranceDocUrl: 'https://cdn.adhocx.com/ins.jpg',
    });

    expect(submitted.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
    me = await authService.getCurrentUser('u-norm-1');
    expect(me.isOnboarded).toBe(true);
  });

  it('Fleet driver: persists draft fleetCode across Step 1 resume, enforces 4 pillars, and links fleet on final submit', async () => {
    seedDriverUser('u-flt-1', '+919988776655');

    // Step 1 with Fleet Code FLT-CNGQK7
    await driversService.updateProfile('u-flt-1', {
      fullName: 'Vikram Singh',
      phone: '+919988776655',
      dateOfBirth: '20/08/1990',
      gender: 'Male',
      address: 'Banjara Hills, Hyderabad',
      emergencyContactName: 'Meera Singh',
      emergencyContactPhone: '+919988770011',
      fleetCode: 'flt-cngqk7',
    });

    // Simulate app restart/resume before completion: draft fleetCode must hydrate, user remains PENDING
    const draftProfile = await driversService.getProfile('u-flt-1');
    expect(draftProfile.fleetCode).toBe('FLT-CNGQK7');
    expect(draftProfile.verificationStatus).toBe(VerificationStatus.PENDING);

    let me = await authService.getCurrentUser('u-flt-1');
    expect(me.isOnboarded).toBe(false);

    // Partial submit for fleet driver must still fail
    await expect(
      driversService.submitKyc('u-flt-1', {
        vehicleType: 'SUV',
        vehiclePlate: 'TS08XY9999',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(fleetHistory).toHaveLength(0);

    // Complete 4 pillars -> submitKyc picks up persisted draftFleetCode even if omitted
    const submitted = await driversService.submitKyc('u-flt-1', {
      dlFrontUrl: 'https://cdn.adhocx.com/dl.jpg',
      aadharFrontUrl: 'https://cdn.adhocx.com/af.jpg',
      aadharBackUrl: 'https://cdn.adhocx.com/ab.jpg',
      panDocUrl: 'https://cdn.adhocx.com/pan.jpg',
      profilePhotoUrl: 'https://cdn.adhocx.com/selfie.jpg',
      vehicleType: 'SUV',
      vehicleModel: 'Toyota Innova Crysta',
      vehiclePlate: 'TS08XY9999',
      modelYear: '2024',
      vehicleColor: 'Silver',
      rcFrontUrl: 'https://cdn.adhocx.com/rcf.jpg',
      rcBackUrl: 'https://cdn.adhocx.com/rcb.jpg',
      insuranceDocUrl: 'https://cdn.adhocx.com/ins.jpg',
    });

    expect(submitted.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
    expect(submitted.isFleetDriver).toBe(true);
    expect(submitted.fleetId).toBe('fleet-goway-1');
    expect(submitted.fleetCode).toBe('FLT-CNGQK7');
    expect(fleetHistory).toHaveLength(1);
    expect(fleetNotifications).toHaveLength(1);

    me = await authService.getCurrentUser('u-flt-1');
    expect(me.isOnboarded).toBe(true);
  });

  it('Rejected driver: blocked on incomplete re-apply and clears rejectionReason on complete re-submit', async () => {
    seedDriverUser('u-rej-1', '+919112233445');
    driversByUserId.set('u-rej-1', {
      id: 'drv-rej-1',
      userId: 'u-rej-1',
      fullName: 'Sandeep Rao',
      phone: '+919112233445',
      verificationStatus: VerificationStatus.REJECTED,
      rejectionReason: 'Aadhaar back image blurry',
      availabilityStatus: DriverAvailability.OFFLINE,
      vehicleType: 'SEDAN',
      vehicleModel: 'Honda Amaze',
      vehiclePlate: 'TS07CD5678',
      dlFrontUrl: 'https://cdn.adhocx.com/dl.jpg',
      aadharFrontUrl: 'https://cdn.adhocx.com/af.jpg',
      aadharBackUrl: null, // cleared for re-upload
      panDocUrl: 'https://cdn.adhocx.com/pan.jpg',
      rcDocUrl: 'https://cdn.adhocx.com/rcf.jpg',
      insuranceDocUrl: 'https://cdn.adhocx.com/ins.jpg',
      kycDocuments: {
        profilePhotoUrl: 'https://cdn.adhocx.com/selfie.jpg',
        dateOfBirth: '11/03/1991',
        gender: 'Male',
        address: 'Jubilee Hills, Hyderabad',
        emergencyContactName: 'Kiran Rao',
        emergencyContactPhone: '+919112233000',
        modelYear: '2021',
        vehicleColor: 'Grey',
        rcFrontUrl: 'https://cdn.adhocx.com/rcf.jpg',
        rcBackUrl: 'https://cdn.adhocx.com/rcb.jpg',
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Incomplete re-apply while aadharBackUrl is null must fail & stay REJECTED
    await expect(
      driversService.submitKyc('u-rej-1', {
        vehicleType: 'SEDAN',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(driversByUserId.get('u-rej-1').verificationStatus).toBe(VerificationStatus.REJECTED);

    // Re-apply after uploading missing Aadhaar Back transitions back to UNDER_REVIEW
    const resubmitted = await driversService.submitKyc('u-rej-1', {
      aadharBackUrl: 'https://cdn.adhocx.com/ab_sharp.jpg',
    });
    expect(resubmitted.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
    expect(resubmitted.rejectionReason).toBeUndefined();
  });
});
