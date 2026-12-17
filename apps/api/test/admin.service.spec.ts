import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { AdminService } from '../src/modules/admin/admin.service';
import { DatabaseService } from '../src/database/database.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { RedisService } from '../src/redis/redis.service';
import { StorageService } from '../src/common/storage/storage.service';
import {
  VerificationStatus,
  InvalidStateTransitionError,
} from '@adhocx/contracts';

describe('AdminService Unit Tests', () => {
  let service: AdminService;
  let db: any;
  let audit: any;
  let redis: any;

  beforeEach(async () => {
    redis = {
      revokeUserSessions: jest.fn().mockResolvedValue(undefined),
      unrevokeUser: jest.fn().mockResolvedValue(undefined),
    };

    db = {
      $transaction: jest.fn(async (cb: any, _options?: any) => cb(db)),
      driver: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn().mockResolvedValue(10),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      vendor: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn().mockResolvedValue(5),
        create: jest.fn(),
      },
      user: {
        count: jest.fn().mockResolvedValue(20),
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        delete: jest.fn(),
      },
      payment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      ledgerEntry: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      requirement: {
        count: jest.fn().mockResolvedValue(3),
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      trip: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      assignment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      settlement: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
      },
      corporateTenant: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      corporateInvoice: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      corporateDriverEarning: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      corporatePayout: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      auditLog: {
        findMany: jest.fn(),
      },
    };

    audit = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: DatabaseService, useValue: db },
        { provide: AuditService, useValue: audit },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
  });

  it('should verify driver KYC when status is UNDER_REVIEW and emit audit log', async () => {
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      verificationStatus: VerificationStatus.UNDER_REVIEW,
    });
    db.driver.update.mockResolvedValue({
      id: 'drv-1',
      verificationStatus: VerificationStatus.VERIFIED,
    });

    const result = await service.verifyDriver('drv-1', 'admin-1', { notes: 'All documents valid' });
    expect(result.verificationStatus).toBe(VerificationStatus.VERIFIED);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'admin-1',
        action: 'ADMIN_DRIVER_VERIFIED',
        entityType: 'DRIVER',
        entityId: 'drv-1',
      }),
    );
  });

  it('should reject driver KYC with mandatory reason and emit audit log without revoking sessions', async () => {
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      userId: 'user-drv-1',
      verificationStatus: VerificationStatus.UNDER_REVIEW,
    });
    db.driver.update.mockResolvedValue({
      id: 'drv-1',
      verificationStatus: VerificationStatus.REJECTED,
    });

    const result = await service.rejectDriver('drv-1', 'admin-1', {
      reason: 'Blurred driving license',
    });

    expect(result.verificationStatus).toBe(VerificationStatus.REJECTED);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ADMIN_DRIVER_REJECTED',
      }),
    );
    expect(redis.revokeUserSessions).not.toHaveBeenCalled();
  });

  it('should reject vendor KYC without revoking user sessions', async () => {
    db.vendor.findUnique.mockResolvedValue({
      id: 'vnd-1',
      userId: 'user-vnd-1',
      verificationStatus: VerificationStatus.UNDER_REVIEW,
    });
    db.vendor.update.mockResolvedValue({
      id: 'vnd-1',
      verificationStatus: VerificationStatus.REJECTED,
    });

    const result = await service.rejectVendor('vnd-1', 'admin-1', {
      reason: 'Incomplete GST certificate',
    });

    expect(result.verificationStatus).toBe(VerificationStatus.REJECTED);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ADMIN_VENDOR_REJECTED',
      }),
    );
    expect(redis.revokeUserSessions).not.toHaveBeenCalled();
  });

  it('should reject invalid transition (e.g. PENDING -> VERIFIED)', async () => {
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      verificationStatus: VerificationStatus.PENDING,
    });

    await expect(
      service.verifyDriver('drv-1', 'admin-1', { notes: 'Premature verify' }),
    ).rejects.toThrow(InvalidStateTransitionError);
  });

  it('should still approve UNDER_REVIEW driver even if Digio compliance alert lookup throws', async () => {
    const failingDigio = {
      getDriverComplianceAlerts: jest.fn().mockRejectedValue(new Error('Digio lookup unavailable')),
    };
    const svcWithDigio = new AdminService(db, audit, undefined, undefined, redis, failingDigio as any);
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-2',
      verificationStatus: VerificationStatus.UNDER_REVIEW,
    });
    db.driver.update.mockResolvedValue({
      id: 'drv-2',
      verificationStatus: VerificationStatus.VERIFIED,
    });

    const result = await svcWithDigio.verifyDriver('drv-2', 'admin-1', {});
    expect(result.verificationStatus).toBe(VerificationStatus.VERIFIED);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ADMIN_DRIVER_VERIFIED',
        entityId: 'drv-2',
      }),
    );
  });

  it('should suspend verified driver and revoke user sessions', async () => {
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      userId: 'user-drv-1',
      verificationStatus: VerificationStatus.VERIFIED,
    });
    db.driver.update.mockResolvedValue({
      id: 'drv-1',
      verificationStatus: VerificationStatus.SUSPENDED,
    });

    const result = await service.suspendDriver('drv-1', 'admin-1', {
      reason: 'Multiple customer complaints',
    });

    expect(result.verificationStatus).toBe(VerificationStatus.SUSPENDED);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ADMIN_DRIVER_SUSPENDED',
      }),
    );
    expect(redis.revokeUserSessions).toHaveBeenCalledWith('user-drv-1');
  });

  it('should reactivate suspended driver and unrevoke user', async () => {
    db.driver.findUnique.mockResolvedValue({
      id: 'drv-1',
      userId: 'user-drv-1',
      verificationStatus: VerificationStatus.SUSPENDED,
    });
    db.driver.update.mockResolvedValue({
      id: 'drv-1',
      verificationStatus: VerificationStatus.VERIFIED,
    });

    const result = await service.reactivateDriver('drv-1', 'admin-1', {
      notes: 'Investigation concluded',
    });

    expect(result.verificationStatus).toBe(VerificationStatus.VERIFIED);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ADMIN_DRIVER_REACTIVATED',
      }),
    );
    expect(redis.unrevokeUser).toHaveBeenCalledWith('user-drv-1');
  });

  it('should revoke user sessions when permanently deleting a user account', async () => {
    db.user.findUnique.mockResolvedValue({
      id: 'u-del-1',
      role: 'DRIVER',
      phone: '+919999999999',
      fullName: 'Departing Driver',
    });

    db.user.delete.mockResolvedValue({});

    await service.deleteUser('u-del-1', 'admin-1');

    expect(db.user.delete).toHaveBeenCalledWith({ where: { id: 'u-del-1' } });
    expect(redis.revokeUserSessions).toHaveBeenCalledWith('u-del-1');
  });

  it('should return daily trip counts for the last 30 UTC days', async () => {
    db.driver.findMany.mockResolvedValue([]);
    db.settlement.findMany.mockResolvedValue([]);
    db.trip.findMany.mockImplementation(({ where }: { where?: { createdAt?: { gte: Date } } }) => {
      if (!where?.createdAt?.gte) return Promise.resolve([]);
      const firstDay = where.createdAt.gte;
      const secondDay = new Date(firstDay);
      secondDay.setUTCDate(secondDay.getUTCDate() + 1);
      return Promise.resolve([
        { createdAt: firstDay },
        { createdAt: firstDay },
        { createdAt: secondDay },
      ]);
    });

    const report = await service.getOperationalReports();

    expect(report.tripFrequency).toHaveLength(30);
    expect(report.tripFrequency[0].count).toBe(2);
    expect(report.tripFrequency[1].count).toBe(1);
    expect(report.tripFrequency.slice(2).every((day) => day.count === 0)).toBe(true);
  });

  it('should return the selected month report in India time and validate leap-year dates', async () => {
    const februaryTripDate = new Date('2024-02-29T12:00:00.000Z');
    const februaryIndiaBoundaryTripDate = new Date('2024-02-28T19:00:00.000Z');
    db.trip.findMany.mockResolvedValue([
      { createdAt: februaryTripDate },
      { createdAt: februaryIndiaBoundaryTripDate },
    ]);
    db.trip.groupBy.mockResolvedValue([{ status: 'COMPLETED', _count: { _all: 1 } }]);

    const report = await service.getTripFrequencyReport('2024', '2');

    expect(report.dailyTrips).toHaveLength(29);
    expect(report.totalTrips).toBe(2);
    expect(report.dailyTrips[28]).toEqual({ date: '2024-02-29', count: 2 });
    expect(db.trip.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          createdAt: {
            gte: new Date('2024-01-31T18:30:00.000Z'),
            lt: new Date('2024-02-29T18:30:00.000Z'),
          },
        },
      }),
    );
    expect(report.statusBreakdown).toEqual([{ status: 'COMPLETED', count: 1 }]);

    await expect(service.getTripFrequencyReport('2024', '2', '30')).rejects.toThrow(
      'The selected day is not valid for this month.',
    );
  });

  it('should report pending settlement requests separately from driver wallet balances', async () => {
    db.driver.findMany.mockResolvedValue([]);
    db.settlement.aggregate.mockResolvedValue({ _sum: { amount: 425 } });

    const report = await service.getFinanceDashboard('30D');

    expect(report.metrics.pendingSettlementRequests).toBe(425);
    expect(db.settlement.aggregate).toHaveBeenCalledWith({
      where: { status: { in: ['PENDING', 'PROCESSING'] } },
      _sum: { amount: true },
    });
  });

  it('should surface finance aggregation errors instead of returning zero metrics', async () => {
    db.settlement.aggregate.mockRejectedValue(new Error('database unavailable'));

    await expect(service.getFinanceDashboard('30D')).rejects.toThrow(
      'database unavailable',
    );
  });

  it('should include trip details when a day in the selected month is opened', async () => {
    const trip = {
      id: 'trip-1',
      status: 'COMPLETED',
      createdAt: new Date('2024-02-29T12:00:00.000Z'),
      vehicleType: 'SEDAN',
      pickupAddress: 'Pickup',
      dropAddress: 'Dropoff',
      driver: { fullName: 'Test Driver' },
    };
    db.trip.findMany.mockResolvedValueOnce([{ createdAt: trip.createdAt }]).mockResolvedValueOnce([trip]);
    db.trip.groupBy.mockResolvedValue([{ status: 'COMPLETED', _count: { _all: 1 } }]);
    db.trip.count.mockResolvedValue(1);

    const report = await service.getTripFrequencyReport('2024', '2', '29');

    expect(report.selectedDay).toBe('2024-02-29');
    expect(report.selectedDayTotal).toBe(1);
    expect(report.selectedDayTrips).toEqual([{ ...trip, createdAt: trip.createdAt.toISOString() }]);
  });

  it('should return a Monday-to-Sunday weekly report and reject invalid dates', async () => {
    const monday = new Date('2024-02-26T10:00:00.000Z');
    db.trip.findMany.mockResolvedValue([{ createdAt: monday }, { createdAt: new Date('2024-03-03T10:00:00.000Z') }]);
    db.trip.groupBy.mockResolvedValue([{ status: 'COMPLETED', _count: { _all: 2 } }]);

    const report = await service.getWeeklyTripFrequencyReport('2024-02-26');

    expect(report.dailyTrips).toHaveLength(7);
    expect(report.dailyTrips[0]).toEqual({ date: '2024-02-26', count: 1 });
    expect(report.dailyTrips[6]).toEqual({ date: '2024-03-03', count: 1 });
    expect(report.totalTrips).toBe(2);
    expect(report.weekStart).toBe('2024-02-26');
    expect(report.weekEnd).toBe('2024-03-03');

    await expect(service.getWeeklyTripFrequencyReport('2024-02-27')).rejects.toThrow(
      'The week-start date must be a valid Monday.',
    );
    await expect(service.getWeeklyTripFrequencyReport('2024-02-26', '2024-03-04')).rejects.toThrow(
      'The selected date must be a valid date in the selected week.',
    );
  });

  it('should include trip details for a selected day within the requested week', async () => {
    const trip = {
      id: 'trip-weekly-1',
      status: 'ASSIGNED',
      createdAt: new Date('2024-02-28T10:00:00.000Z'),
      vehicleType: 'SEDAN',
      pickupAddress: 'Pickup',
      dropAddress: 'Dropoff',
      driver: { fullName: 'Test Driver' },
    };
    db.trip.findMany.mockResolvedValueOnce([{ createdAt: trip.createdAt }]).mockResolvedValueOnce([trip]);
    db.trip.groupBy.mockResolvedValue([{ status: 'ASSIGNED', _count: { _all: 1 } }]);
    db.trip.count.mockResolvedValue(1);

    const report = await service.getWeeklyTripFrequencyReport('2024-02-26', '2024-02-28');

    expect(report.selectedDay).toBe('2024-02-28');
    expect(report.selectedDayTotal).toBe(1);
    expect(report.selectedDayTrips).toEqual([{ ...trip, createdAt: trip.createdAt.toISOString() }]);
  });

  it('should calculate date-filtered booking, payout, and escrow metrics for the India business date', async () => {
    db.payment.findMany
      .mockResolvedValueOnce([{ amount: 1000 }, { amount: 500 }])
      .mockResolvedValueOnce([{ amount: 300 }]);
    db.settlement.findMany.mockResolvedValue([{ amount: 100 }, { amount: 25 }]);

    const report = await service.getDailyFinancialReport('2026-11-10');

    expect(report).toEqual({
      date: '2026-11-10',
      currency: 'INR',
      grossBookingValue: 1500,
      expenditure: 125,
      activeEscrowHoldValue: 300,
      capturedPaymentCount: 2,
      settledPayoutCount: 2,
      activeEscrowHoldCount: 1,
    });
    expect(db.payment.findMany).toHaveBeenNthCalledWith(1, {
      where: {
        status: 'CAPTURED',
        updatedAt: {
          gte: new Date('2026-11-09T18:30:00.000Z'),
          lt: new Date('2026-11-10T18:30:00.000Z'),
        },
      },
      select: { amount: true },
    });
    expect(db.settlement.findMany).toHaveBeenCalledWith({
      where: {
        status: 'SETTLED',
        processedAt: {
          gte: new Date('2026-11-09T18:30:00.000Z'),
          lt: new Date('2026-11-10T18:30:00.000Z'),
        },
      },
      select: { amount: true },
    });
    expect(db.payment.findMany).toHaveBeenNthCalledWith(2, {
      where: {
        status: { in: ['AUTHORIZED', 'PENDING'] },
        createdAt: {
          gte: new Date('2026-11-09T18:30:00.000Z'),
          lt: new Date('2026-11-10T18:30:00.000Z'),
        },
      },
      select: { amount: true },
    });

    await expect(service.getDailyFinancialReport('2026-02-30')).rejects.toThrow(
      'A valid report date is required.',
    );
  });

  it('should list vendors and corporate tenants sorted alphabetically A-Z for financial filters', async () => {
    db.vendor.findMany.mockResolvedValue([
      { id: 'v-2', organizationName: 'zeta Logistics', fullName: 'Zeta' },
      { id: 'v-1', organizationName: 'Alpha Fleet Co', fullName: 'Alpha' },
      { id: 'v-3', organizationName: '   ', fullName: '   ' },
    ]);
    db.corporateTenant.findMany.mockResolvedValue([
      { id: 't-1', name: 'Beta Mobility', legalEntityName: 'Beta Pvt Ltd', code: 'BETA' },
    ]);

    const companies = await service.getFinancialCompanies();
    expect(companies).toEqual([
      { id: 'VENDOR:v-1', entityId: 'v-1', companyType: 'VENDOR', name: 'Alpha Fleet Co', code: null },
      { id: 'CORPORATE_TENANT:t-1', entityId: 't-1', companyType: 'CORPORATE_TENANT', name: 'Beta Mobility', code: 'BETA' },
      { id: 'VENDOR:v-2', entityId: 'v-2', companyType: 'VENDOR', name: 'zeta Logistics', code: null },
    ]);
  });

  it('should filter daily financial metrics for a selected vendor company', async () => {
    db.payment.findMany
      .mockResolvedValueOnce([{ amount: 2400 }])
      .mockResolvedValueOnce([{ amount: 500 }]);
    db.trip.findMany.mockResolvedValueOnce([{ driverId: 'drv-1' }]);
    db.settlement.findMany.mockResolvedValue([{ amount: 1200 }]);

    const report = await service.getDailyFinancialReport('2026-11-10', 'vendor-1', 'VENDOR');

    expect(report).toEqual({
      date: '2026-11-10',
      currency: 'INR',
      grossBookingValue: 2400,
      expenditure: 1200,
      activeEscrowHoldValue: 500,
      capturedPaymentCount: 1,
      settledPayoutCount: 1,
      activeEscrowHoldCount: 1,
    });
    expect(db.payment.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ vendorId: 'vendor-1', status: 'CAPTURED' }),
      }),
    );
    expect(db.settlement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'SETTLED', driverId: { in: ['drv-1'] } }),
      }),
    );
  });

  it('should filter daily financial metrics for a selected corporate tenant company', async () => {
    db.corporateInvoice.findMany.mockResolvedValue([{ totalAmountPaise: BigInt(150000) }]);
    db.corporateDriverEarning.findMany.mockResolvedValue([{ id: 'earn-1', totalEarnedPaise: BigInt(80000) }]);
    db.corporatePayout.findMany.mockResolvedValue([
      { netPaise: BigInt(72000), grossPaise: BigInt(80000), earningIds: ['earn-1'] },
    ]);

    const report = await service.getDailyFinancialReport('2026-11-10', 'CORPORATE_TENANT:tenant-1');

    expect(report).toEqual({
      date: '2026-11-10',
      currency: 'INR',
      grossBookingValue: 1500,
      expenditure: 720,
      activeEscrowHoldValue: 0,
      capturedPaymentCount: 1,
      settledPayoutCount: 1,
      activeEscrowHoldCount: 0,
    });
  });

  it('should return vendor fulfillment counts and actual arrived driver details', async () => {
    const arrivalAt = new Date('2026-11-17T06:30:00.000Z');
    db.vendor.findUnique.mockResolvedValue({
      id: 'vendor-1',
      organizationName: 'Acme Transport',
      fullName: 'Asha Vendor',
      phone: '+911111111111',
      address: 'Hyderabad',
    });
    db.requirement.findMany.mockResolvedValue([
      {
        id: 'requirement-1',
        quantity: 2,
        createdAt: new Date('2026-11-16T08:15:00.000Z'),
        reportingTime: new Date('2026-11-18T07:00:00.000Z'),
        status: 'PARTIALLY_FULFILLED',
        vehicleType: 'SEDAN',
        pickupAddress: 'Madhapur, Hyderabad',
        dropAddress: 'Gachibowli, Hyderabad',
        assignments: [
          {
            id: 'assignment-1',
            driverId: 'driver-1',
            status: 'CONFIRMED',
            assignedAt: new Date('2026-11-16T09:00:00.000Z'),
            driver: {
              fullName: 'Asha Driver',
              phone: '+911234567890',
              vehicleType: 'SEDAN',
              vehicleModel: 'Model A',
              vehiclePlate: 'TS01AB1234',
              user: { fullName: 'Asha Driver', phone: '+911234567890' },
            },
            vehicle: null,
            trip: {
              id: 'trip-1',
              status: 'ARRIVED',
              startedAt: null,
              completedAt: null,
              cancelledAt: null,
              vehicle: null,
              events: [{ createdAt: arrivalAt }],
            },
          },
          {
            id: 'assignment-2',
            driverId: 'driver-2',
            status: 'CONFIRMED',
            assignedAt: new Date('2026-11-16T09:30:00.000Z'),
            driver: {
              fullName: 'Pending Driver',
              phone: '+919876543210',
              vehicleType: 'SEDAN',
              vehicleModel: null,
              vehiclePlate: null,
              user: { fullName: 'Pending Driver', phone: '+919876543210' },
            },
            vehicle: null,
            trip: {
              id: 'trip-2',
              status: 'ASSIGNED',
              startedAt: null,
              completedAt: null,
              cancelledAt: null,
              vehicle: null,
              events: [],
            },
          },
        ],
      },
    ]);

    const result = await service.getVendorFulfillment('vendor-1');

    expect(result.summary).toEqual({
      requiredDrivers: 2,
      arrivedDrivers: 1,
      pendingDrivers: 1,
      cancelledDrivers: 0,
      notAssignedDrivers: 0,
    });
    expect(result).toMatchObject({
      vendorId: 'vendor-1',
      vendorName: 'Acme Transport',
      vendorContactName: 'Asha Vendor',
      vendorPhone: '+911111111111',
      vendorAddress: 'Hyderabad',
    });
    expect(result.requirements[0].createdAt).toBe(
      '2026-11-16T08:15:00.000Z',
    );
    expect(result.requirements[0]).toMatchObject({
      pickupAddress: 'Madhapur, Hyderabad',
      dropAddress: 'Gachibowli, Hyderabad',
      cancelledDrivers: 0,
      notAssignedDrivers: 0,
    });
    expect(result.requirements[0].drivers).toEqual([
      expect.objectContaining({
        assignmentId: 'assignment-1',
        tripId: 'trip-1',
        driverId: 'driver-1',
        name: 'Asha Driver',
        phone: '+911234567890',
        vehicleType: 'SEDAN',
        vehicleModel: 'Model A',
        vehicleRegistration: 'TS01AB1234',
        assignedAt: '2026-11-16T09:00:00.000Z',
        tripStatus: 'ARRIVED',
        arrivalAt: arrivalAt.toISOString(),
        assignmentStatus: 'CONFIRMED',
        attendanceStatus: 'ARRIVED',
        hasArrived: true,
      }),
      expect.objectContaining({
        assignmentId: 'assignment-2',
        tripId: 'trip-2',
        assignmentStatus: 'CONFIRMED',
        attendanceStatus: 'PENDING',
        arrivalAt: null,
        assignedAt: '2026-11-16T09:30:00.000Z',
        hasArrived: false,
      }),
    ]);
  });

  it('should separate cancelled assignments and unassigned driver positions', async () => {
    const assignedAt = new Date('2026-11-16T09:00:00.000Z');
    db.vendor.findUnique.mockResolvedValue({
      id: 'vendor-1',
      organizationName: 'Acme Transport',
      fullName: 'Asha Vendor',
      phone: '+911111111111',
      address: 'Hyderabad',
    });
    const assignment = (
      id: string,
      driverId: string,
      status: string,
      tripStatus: string,
      arrivalAt?: Date,
    ) => ({
      id,
      driverId,
      status,
      assignedAt,
      driver: {
        fullName: `${driverId} Name`,
        phone: null,
        vehicleType: 'SEDAN',
        vehicleModel: null,
        vehiclePlate: null,
        user: { fullName: `${driverId} Name`, phone: null },
      },
      vehicle: null,
      trip: {
        id: `trip-${driverId}`,
        status: tripStatus,
        startedAt: null,
        completedAt: null,
        cancelledAt: null,
        vehicle: null,
        events: arrivalAt ? [{ createdAt: arrivalAt }] : [],
      },
    });
    db.requirement.findMany.mockResolvedValue([
      {
        id: 'requirement-2',
        quantity: 4,
        createdAt: new Date('2026-11-16T08:15:00.000Z'),
        reportingTime: new Date('2026-11-18T07:00:00.000Z'),
        status: 'PARTIALLY_FULFILLED',
        vehicleType: 'SEDAN',
        pickupAddress: 'Madhapur, Hyderabad',
        dropAddress: 'Gachibowli, Hyderabad',
        assignments: [
          assignment('assignment-cancelled', 'driver-cancelled', 'CANCELLED', 'CANCELLED'),
          assignment(
            'assignment-arrived',
            'driver-arrived',
            'CONFIRMED',
            'ARRIVED',
            new Date('2026-11-18T06:30:00.000Z'),
          ),
          assignment('assignment-pending', 'driver-pending', 'PENDING', 'ASSIGNED'),
        ],
      },
    ]);

    const result = await service.getVendorFulfillment('vendor-1');

    expect(result.summary).toMatchObject({
      requiredDrivers: 4,
      arrivedDrivers: 1,
      pendingDrivers: 1,
      cancelledDrivers: 1,
      notAssignedDrivers: 2,
    });
    expect(result.requirements[0].drivers.map((driver: any) => driver.attendanceStatus)).toEqual([
      'CANCELLED',
      'ARRIVED',
      'PENDING',
    ]);
    expect(result.requirements[0]).toMatchObject({
      cancelledDrivers: 1,
      notAssignedDrivers: 2,
    });
  });

  it('should aggregate platform operational metrics', async () => {
    const metrics = await service.getOperationalMetrics();
    expect(metrics.totalDrivers).toBe(10);
    expect(metrics.totalVendors).toBe(5);
    expect(metrics.activeRequirements).toBe(3);
    expect(metrics.activeTrips).toBe(2);
    expect(metrics.pendingSettlements).toBe(1);
  });

  it('should query platform audit logs', async () => {
    const now = new Date();
    db.auditLog.findMany.mockResolvedValue([
      {
        id: 'log-1',
        actorId: 'admin-1',
        actorRole: 'ADMIN',
        action: 'ADMIN_DRIVER_VERIFIED',
        entityName: 'DRIVER',
        entityId: 'drv-1',
        payload: { notes: 'Approved' },
        ipAddress: '127.0.0.1',
        createdAt: now,
        actor: { id: 'admin-1', phone: '+919999999999', role: 'ADMIN' },
      },
    ]);

    const logs = await service.getAuditLogs(10);
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('ADMIN_DRIVER_VERIFIED');
    expect(logs[0].actorPhone).toBe('+919999999999');
  });

  describe('createVendor (Admin Manual Vendor Onboarding)', () => {
    const validDto = {
      organizationName: 'Acme Fleet Logistics Pvt Ltd',
      fullName: 'Ramesh Sharma',
      phone: '9876543210',
      email: 'ramesh@acmefleet.com',
      gstNumber: '29ABCDE1234F1Z5',
      city: 'Bengaluru',
      address: 'Indiranagar 100ft Road',
      verificationStatus: VerificationStatus.VERIFIED,
    };

    it('should successfully create User (role: VENDOR, status: ACTIVE) and Vendor (status: VERIFIED) and write audit log', async () => {
      const mockCreatedUser = {
        id: 'usr-vendor-1',
        phone: '+919876543210',
        email: 'ramesh@acmefleet.com',
        fullName: 'Ramesh Sharma',
        role: 'VENDOR',
        status: 'ACTIVE',
      };
      const mockCreatedVendor = {
        id: 'vnd-1',
        userId: 'usr-vendor-1',
        organizationName: 'Acme Fleet Logistics Pvt Ltd',
        fullName: 'Ramesh Sharma',
        phone: '+919876543210',
        gstNumber: '29ABCDE1234F1Z5',
        address: 'Indiranagar 100ft Road',
        verificationStatus: VerificationStatus.VERIFIED,
        user: mockCreatedUser,
      };

      db.user.create.mockResolvedValue(mockCreatedUser);
      db.vendor.create.mockResolvedValue(mockCreatedVendor);

      const result = await service.createVendor('admin-super-1', validDto);

      expect(db.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { timeout: 30000, maxWait: 10000 },
      );
      expect(db.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          phone: '+919876543210',
          email: 'ramesh@acmefleet.com',
          fullName: 'Ramesh Sharma',
          role: 'VENDOR',
          status: 'ACTIVE',
        }),
      });
      expect(db.vendor.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'usr-vendor-1',
          organizationName: 'Acme Fleet Logistics Pvt Ltd',
          fullName: 'Ramesh Sharma',
          phone: '+919876543210',
          gstNumber: '29ABCDE1234F1Z5',
          address: 'Indiranagar 100ft Road',
          verificationStatus: VerificationStatus.VERIFIED,
        }),
        include: { user: true },
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'admin-super-1',
          action: 'ADMIN_VENDOR_CREATED',
          entityType: 'VENDOR',
          entityId: 'vnd-1',
          metadata: expect.objectContaining({
            organizationName: 'Acme Fleet Logistics Pvt Ltd',
            phone: '+919876543210',
            email: 'ramesh@acmefleet.com',
            verificationStatus: VerificationStatus.VERIFIED,
          }),
        }),
      );
      expect(result).toEqual(mockCreatedVendor);
    });

    it('should throw BadRequestException if phone number is invalid', async () => {
      await expect(
        service.createVendor('admin-1', {
          ...validDto,
          phone: '12345',
        }),
      ).rejects.toThrow('A valid 10-digit Indian phone number is required.');
    });

    it('should throw ConflictException if phone number is already registered', async () => {
      db.user.findFirst.mockResolvedValueOnce({
        id: 'usr-existing',
        phone: '+919876543210',
        role: 'DRIVER',
      });

      await expect(
        service.createVendor('admin-1', validDto),
      ).rejects.toThrow(/already registered to another account/);
    });

    it('should throw ConflictException if email address is already registered', async () => {
      db.user.findFirst
        .mockResolvedValueOnce(null) // phone check passes
        .mockResolvedValueOnce({
          id: 'usr-existing-email',
          email: 'ramesh@acmefleet.com',
          role: 'CORPORATE_ADMIN',
        });

      await expect(
        service.createVendor('admin-1', validDto),
      ).rejects.toThrow(/is already registered under role CORPORATE_ADMIN/);
    });
  });

  describe('getDriverSummary & listDrivers ordering', () => {
    it('should aggregate total, status counts, and fleet vs independent buckets', async () => {
      db.driver.groupBy.mockResolvedValueOnce([
        { verificationStatus: VerificationStatus.VERIFIED, fleetId: null, _count: { _all: 23 } },
        { verificationStatus: VerificationStatus.VERIFIED, fleetId: 'flt-1', _count: { _all: 1 } },
        { verificationStatus: VerificationStatus.UNDER_REVIEW, fleetId: null, _count: { _all: 48 } },
        { verificationStatus: VerificationStatus.PENDING, fleetId: null, _count: { _all: 103 } },
        { verificationStatus: VerificationStatus.REJECTED, fleetId: null, _count: { _all: 2 } },
        { verificationStatus: VerificationStatus.SUSPENDED, fleetId: null, _count: { _all: 1 } },
      ]);
      db.driver.count
        .mockResolvedValueOnce(53) // pendingWithDocs
        .mockResolvedValueOnce(114) // registeredLast3Days
        .mockResolvedValueOnce(64); // submittedLast3Days

      const summary = await service.getDriverSummary();

      expect(summary).toEqual({
        total: 178,
        registeredLast3Days: 114,
        submittedLast3Days: 64,
        verified: 24,
        underReview: 48,
        pending: 103,
        pendingWithDocs: 53,
        rejected: 2,
        suspended: 1,
        fleetDrivers: 1,
        independentDrivers: 177,
        fleet: {
          total: 1,
          verified: 1,
          underReview: 0,
          pending: 0,
          rejected: 0,
          suspended: 0,
        },
        independent: {
          total: 177,
          verified: 23,
          underReview: 48,
          pending: 103,
          rejected: 2,
          suspended: 1,
        },
      });
    });

    it('should sort UNDER_REVIEW drivers by updatedAt desc then createdAt desc', async () => {
      db.driver.findMany.mockResolvedValueOnce([]);
      db.driver.count.mockResolvedValueOnce(0);

      await service.listDrivers({ verificationStatus: VerificationStatus.UNDER_REVIEW, page: 1, limit: 100 });

      expect(db.driver.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ verificationStatus: VerificationStatus.UNDER_REVIEW }),
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
          take: 100,
        }),
      );
    });

    it('should sort unfiltered driver listing by createdAt desc', async () => {
      db.driver.findMany.mockResolvedValueOnce([]);
      db.driver.count.mockResolvedValueOnce(0);

      await service.listDrivers({ page: 1, limit: 50 });

      expect(db.driver.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      );
    });
  });

  describe('Phase 3 Business Dashboard (Doc 1)', () => {
    it('should compute all 6 Document 1 sections, unified payout obligations & alerts', async () => {
      const now = new Date();
      const stale = new Date(now.getTime() - 72 * 3_600_000);

      db.driver.findMany.mockResolvedValueOnce([
        {
          id: 'drv-1',
          fullName: 'Ramesh',
          verificationStatus: VerificationStatus.VERIFIED,
          availabilityStatus: 'AVAILABLE',
          totalTrips: 4,
          lastLocationAt: now,
          vehicleType: 'SEDAN',
          fleetId: 'flt-1',
          createdAt: stale,
          updatedAt: now,
        },
        {
          id: 'drv-2',
          fullName: 'Suresh',
          verificationStatus: VerificationStatus.UNDER_REVIEW,
          availabilityStatus: 'OFFLINE',
          totalTrips: 0,
          lastLocationAt: null,
          vehicleType: 'SUV',
          fleetId: null,
          createdAt: stale,
          updatedAt: stale,
        },
      ]);
      db.fleet = {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'flt-1',
            name: 'Prime Cabs',
            status: 'ACTIVE',
            drivers: [
              {
                id: 'drv-1',
                verificationStatus: VerificationStatus.VERIFIED,
                availabilityStatus: 'AVAILABLE',
                lastLocationAt: now,
                totalTrips: 4,
              },
            ],
          },
        ]),
      };
      db.vendor.findMany.mockResolvedValueOnce([
        {
          id: 'vnd-1',
          organizationName: 'Acme Travel',
          fullName: 'Acme',
          verificationStatus: VerificationStatus.VERIFIED,
          createdAt: stale,
          corporateTenantId: null,
        },
      ]);
      db.corporateTenant = {
        findMany: jest.fn().mockResolvedValue([
          { id: 'corp-1', name: 'Dormant Corp', status: 'ACTIVE', createdAt: stale },
        ]),
      };
      db.user.count.mockResolvedValueOnce(15);
      db.requirement.findMany.mockResolvedValueOnce([
        {
          id: 'req-1',
          vendorId: 'vnd-1',
          corporateTenantId: null,
          vehicleType: 'SEDAN',
          quantity: 1,
          assignedQuantity: 1,
          status: 'COMPLETED',
          pickupAddress: 'Hitech City, Hyderabad',
          reportingTime: now,
          totalAmount: 1500,
          createdAt: now,
        },
      ]);
      db.trip.findMany.mockResolvedValueOnce([
        {
          id: 'trp-1',
          driverId: 'drv-1',
          vendorId: 'vnd-1',
          vehicleType: 'SEDAN',
          status: 'COMPLETED',
          driverRate: 1100,
          tollCharges: 0,
          parkingCharges: 0,
          totalDriverEarnings: 1100,
          reportingTime: now,
          createdAt: now,
          completedAt: now,
          pricingSnapshot: {
            grossSpreadPaise: 40000,
            vendorPricePaise: 150000,
            driverPayoutPaise: 110000,
          },
          requirement: { corporateTenantId: null, totalAmount: 1500, quantity: 1 },
        },
      ]);
      db.settlement.findMany = jest.fn().mockResolvedValueOnce([{ amount: 500 }]);
      db.fleetPayoutRequest = { findMany: jest.fn().mockResolvedValueOnce([{ amount: 1200 }]) };
      db.corporatePayout = { findMany: jest.fn().mockResolvedValueOnce([{ netPaise: 30000 }]) };

      const result = await service.getBusinessDashboard('30D');

      expect(result.overview.totalDrivers).toBe(2);
      expect(result.overview.activeDrivers).toBe(1);
      expect(result.overview.activeFleets).toBe(1);
      expect(result.overview.pendingDriverFleetPayoutsInr).toBe(2000);
      expect(result.overview.completedTripMarginInr).toBe(400);
      expect(result.marketplaceHealth.drivers.pendingKyc).toBe(1);
      expect(result.marketplaceHealth.corporates.noRecentBookings).toBe(1);
      expect(result.demandSupply.byVehicleCategory.length).toBeGreaterThan(0);
      expect(result.bookingPerformance.completionRatePct).toBe(100);
      expect(result.businessAlerts.some((a) => a.code === 'DORMANT_CORPORATES')).toBe(true);
      expect(result.businessAlerts.some((a) => a.code === 'KYC_BACKLOG_SLA')).toBe(true);
    });

    it('should surface database errors in getOperationalMetrics instead of silently returning zeroes', async () => {
      db.driver.count.mockRejectedValueOnce(new Error('DB connection lost'));

      await expect(service.getOperationalMetrics()).rejects.toThrow('DB connection lost');
    });
  });

  describe('Phase 4 Trip Lifecycle & Frequency Cohorts', () => {
    it('should compute trip lifecycle duration and dual-sided unit economics', async () => {
      const createdAt = new Date('2026-12-08T08:00:00.000Z');
      const startedAt = new Date('2026-12-08T08:15:00.000Z');
      const completedAt = new Date('2026-12-08T09:00:00.000Z');

      db.trip.findMany.mockResolvedValueOnce([
        {
          id: 'trip-life-1',
          requirementId: 'req-1',
          status: 'COMPLETED',
          vehicleType: 'SEDAN',
          pickupAddress: 'Hitech City, Hyderabad',
          dropAddress: 'RGIA Airport, Hyderabad',
          reportingTime: createdAt,
          createdAt,
          startedAt,
          completedAt,
          cancelledAt: null,
          pickupProximityNotifiedAt: startedAt,
          driverRate: 1000,
          tollCharges: 100,
          parkingCharges: 50,
          totalDriverEarnings: 1150,
          vendor: {
            id: 'vnd-1',
            organizationName: 'Acme Logistics',
            fullName: 'Acme',
            phone: '+919999999999',
            corporateTenantId: null,
          },
          driver: {
            id: 'drv-1',
            fullName: 'Ramesh',
            phone: '+918888888888',
            vehiclePlate: 'TS09AB1234',
            fleet: { name: 'Prime Fleet' },
          },
          assignment: { assignedAt: new Date('2026-12-08T08:05:00.000Z') },
          requirement: {
            createdAt,
            totalAmount: 1600,
            quantity: 1,
            corporateTenantId: null,
            pricingSnapshot: null,
          },
          pricingSnapshot: null,
          reviews: [{ rating: 5 }],
        },
      ]);
      db.trip.count.mockResolvedValueOnce(1);
      db.corporateTenant = { findMany: jest.fn().mockResolvedValueOnce([]) };

      const res = await service.listTripsLifecycle({ page: 1, limit: 20 });

      expect(res.total).toBe(1);
      expect(res.items[0].totalLifecycleMinutes).toBe(60);
      expect(res.items[0].inTransitMinutes).toBe(45);
      expect(res.items[0].customerExpenseInr).toBe(1600);
      expect(res.items[0].driverTotalEarningInr).toBe(1150);
      expect(res.items[0].netPlatformSpreadInr).toBe(450);
      expect(res.items[0].bookedBy.name).toBe('Acme Logistics');
      expect(res.items[0].rating).toBe(5);
    });

    it('should classify accounts into frequency cohorts (Daily / Weekly / Dormant)', async () => {
      const now = new Date();
      db.vendor.findMany.mockResolvedValueOnce([
        { id: 'v-dormant', organizationName: 'Idle Travels', fullName: 'Idle', phone: '+919000000001' },
      ]);
      db.corporateTenant = {
        findMany: jest.fn().mockResolvedValueOnce([
          { id: 'c-active', name: 'Daily Corp', code: 'DAILY1', status: 'ACTIVE' },
        ]),
      };
      // 20 distinct days in last 30d -> DAILY
      db.requirement.findMany.mockResolvedValueOnce(
        Array.from({ length: 20 }, (_, i) => ({
          id: `r-${i}`,
          vendorId: 'proxy',
          corporateTenantId: 'c-active',
          totalAmount: 1000,
          createdAt: new Date(now.getTime() - i * 86_400_000),
        })),
      );

      const report = await service.getFrequencyCohorts();

      expect(report.summary.DAILY).toBe(1);
      expect(report.summary.DORMANT).toBe(1);
      expect(report.accounts.find((a) => a.id === 'c-active')?.cadence).toBe('DAILY');
      expect(report.accounts.find((a) => a.id === 'v-dormant')?.cadence).toBe('DORMANT');
    });
  });

  describe('Phase 5 Deep Corporate, Fleet & Vendor Intelligence', () => {
    it('should compute corporate ETS safety score, on-time SLA & request queues', async () => {
      const now = new Date();
      db.corporateTenant = {
        findUnique: jest.fn().mockResolvedValueOnce({
          id: 'corp-1',
          name: 'Acme Tech',
          code: 'ACME',
          status: 'ACTIVE',
        }),
      };
      db.corporateRoute = {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'rt-1',
            shiftDate: now,
            shiftTime: '09:00',
            direction: 'LOGIN',
            vehicleCategory: 'SEDAN',
            status: 'COMPLETED',
            atRisk: false,
            assignedPassengerCount: 3,
            driver: { fullName: 'Ramesh', vehiclePlate: 'TS09AB1234' },
          },
        ]),
      };
      db.corporateRouteStop = {
        findMany: jest.fn().mockResolvedValueOnce([
          { plannedEta: now, actualArrivalTime: new Date(now.getTime() + 120_000), status: 'ARRIVED' },
        ]),
      };
      db.corporateVehiclePosition = {
        findMany: jest.fn().mockResolvedValueOnce([
          { speedKph: 45, batteryPct: 80, accuracyM: 12, receivedAt: now },
          { speedKph: 85, batteryPct: 15, accuracyM: 10, receivedAt: now },
        ]),
      };
      db.corporateTripFeedback = {
        findMany: jest.fn().mockResolvedValueOnce([
          { id: 'fb-1', rating: 5, feltSafe: true, tags: ['POLITE'], comment: 'Great ride', createdAt: now, driver: { fullName: 'Ramesh' } },
        ]),
      };
      db.corporateNoShowReactivationRequest = {
        findMany: jest.fn().mockResolvedValueOnce([{ id: 'ns-1', monthKey: '2026-12', explanation: 'Medical leave', submittedAt: now, employee: { fullName: 'Priya', employeeCode: 'E101' } }]),
      };
      db.requirement.findMany.mockResolvedValueOnce([{ id: 'req-c1', status: 'COMPLETED', totalAmount: 900 }]);

      const intel = await service.getCorporateIntelligence('corp-1');

      expect(intel.summary.routes30d).toBe(1);
      expect(intel.summary.onTimeSlaPct).toBe(100);
      expect(intel.summary.feltSafePct).toBe(100);
      expect(intel.summary.pendingRequestsTotal).toBe(1);
      expect(intel.telemetryHealth.overspeedAlerts).toBe(1);
      expect(intel.telemetryHealth.lowBatteryPings).toBe(1);
    });

    it('should compute vendor booking cadence, corporate proxy & escrow timeline', async () => {
      const now = new Date();
      db.vendor.findUnique.mockResolvedValueOnce({
        id: 'vnd-1',
        organizationName: 'Acme Logistics',
        fullName: 'Acme',
        verificationStatus: VerificationStatus.VERIFIED,
        escrowBalance: 4500,
        corporateTenantId: 'corp-1',
        createdAt: now,
      });
      db.corporateTenant = {
        findUnique: jest.fn().mockResolvedValueOnce({ id: 'corp-1', name: 'Acme Tech', code: 'ACME', status: 'ACTIVE' }),
      };
      db.requirement.findMany.mockResolvedValueOnce([
        {
          id: 'req-1',
          status: 'COMPLETED',
          vehicleType: 'SEDAN',
          quantity: 1,
          pickupAddress: 'Hitech City',
          dropAddress: 'Airport',
          totalAmount: 1500,
          createdAt: now,
        },
      ]);
      db.payment.findMany.mockResolvedValueOnce([
        { id: 'pay-1', amount: 1500, status: 'CAPTURED', paymentMethod: 'WALLET', transactionRef: 'TXN1', createdAt: now },
      ]);
      db.ledgerEntry.findMany.mockResolvedValueOnce([
        { id: 'led-1', entryType: 'DEBIT', amount: 1500, balanceAfter: 4500, referenceType: 'REQUIREMENT_HOLD', description: 'Held for req-1', createdAt: now },
      ]);

      const vIntel = await service.getVendorIntelligence('vnd-1');

      expect(vIntel.vendor.corporateProxy?.code).toBe('ACME');
      expect(vIntel.cadence.segment).toBe('MONTHLY');
      expect(vIntel.cadence.totalSpentInr).toBe(1500);
      expect(vIntel.timeline.length).toBe(3);
    });
  });

  describe('Phase 6 Enterprise Finance, Quote Funnel & Bank Ledger', () => {
    it('should aggregate subscriptions, quote conversion funnel & bank ledger', async () => {
      const now = new Date();
      const future = new Date(now.getTime() + 15 * 86_400_000);

      db.driverSubscriptionPayment = {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'sub-1',
            driverId: 'drv-1',
            amount: 499,
            discountAmount: 100,
            finalAmount: 399,
            paymentMethod: 'WALLET',
            paymentRef: 'WAL-1',
            couponCode: 'SAVE100',
            periodStart: now,
            periodEnd: future,
            createdAt: now,
            driver: { fullName: 'Ramesh', phone: '+919999999999' },
          },
        ]),
      };
      db.tripQuote = {
        findMany: jest.fn().mockResolvedValueOnce([
          { id: 'q-1', status: 'CONFIRMED', isPeak: true, vendorPricePaise: 150000, driverPayoutPaise: 110000, createdAt: now },
          { id: 'q-2', status: 'EXPIRED', isPeak: false, vendorPricePaise: 90000, driverPayoutPaise: 70000, createdAt: now },
        ]),
      };
      db.tripPricingSnapshot = {
        findMany: jest.fn().mockResolvedValueOnce([
          { id: 'sn-1', vendorPricePaise: 150000, driverPayoutPaise: 110000, grossSpreadPaise: 40000, overrideReason: null },
        ]),
      };
      db.settlement.findMany = jest.fn().mockResolvedValueOnce([
        {
          id: 'stl-1',
          driverId: 'drv-1',
          bankAccountName: 'Ramesh K',
          bankAccountNumber: '1234567890',
          bankIfsc: 'HDFC0001234',
          bankName: 'HDFC Bank',
          status: 'SETTLED',
          createdAt: now,
          driver: { id: 'drv-1', fullName: 'Ramesh', phone: '+919999999999' },
        },
      ]);

      const summary = await service.getFinanceEnterpriseSummary();

      expect(summary.subscriptions.totalRevenueInr).toBe(399);
      expect(summary.subscriptions.activeSubscribers).toBe(1);
      expect(summary.quoteFunnel.totalQuotes).toBe(2);
      expect(summary.quoteFunnel.conversionRatePct).toBe(50);
      expect(summary.quoteFunnel.confirmedSpreadInr).toBe(400);
      expect(summary.bankLedger.totalAccounts).toBe(1);
      expect(summary.bankLedger.verifiedCount).toBe(1);
    });
  });

  describe('Phase 7 User 360, AppVersionConfig & Audit Diffs', () => {
    it('should enrich getUserDetails with devices, notifications, coupons, disputes & login attempts', async () => {
      const now = new Date('2026-12-08T10:00:00Z');
      db.user.findUnique = jest.fn().mockResolvedValueOnce({
        id: 'usr-360',
        fullName: 'Vikram Sharma',
        email: 'vikram@corp.in',
        phone: '+919800011223',
        role: 'CUSTOMER',
        status: 'ACTIVE',
        lastLoginAt: now,
        lastActiveAt: now,
        createdAt: now,
        updatedAt: now,
        vendor: null,
        corporateEmployee: null,
        corporateTenant: { name: 'Acme Logistics' },
        auditLogs: [],
      });
      db.deviceToken = {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'dt-1',
            platform: 'ANDROID',
            deviceModel: 'Pixel 8',
            appVersion: '1.0.45',
            isActive: true,
            lastActiveAt: now,
          },
        ]),
      };
      db.notification = {
        count: jest
          .fn()
          .mockResolvedValueOnce(10)
          .mockResolvedValueOnce(7)
          .mockResolvedValueOnce(3),
      };
      db.couponRedemption = {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'cr-1',
            discountAmount: 150,
            createdAt: now,
            coupon: { code: 'WELCOME150', description: 'First trip discount' },
          },
        ]),
      };
      db.dispute = {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'disp-1',
            category: 'BILLING',
            status: 'OPEN',
            reporterId: 'usr-360',
            accusedId: 'drv-9',
            description: 'Wait fee query',
            createdAt: now,
          },
        ]),
      };
      db.loginAttempt = {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'la-1',
            channel: 'OTP',
            success: true,
            failureReason: null,
            ipAddress: '10.0.0.1',
            createdAt: now,
          },
        ]),
      };

      const details = await service.getUserDetails('usr-360');

      expect(details.devices).toHaveLength(1);
      expect(details.notificationStats).toEqual({
        total: 10,
        read: 7,
        clicked: 3,
        unread: 3,
      });
      expect(details.couponsRedeemed).toHaveLength(1);
      expect(details.disputesSummary.filedCount).toBe(1);
      expect(details.recentLoginAttempts).toHaveLength(1);
    });

    it('should preserve userAgent, beforeState, afterState & correlationId in getAuditLogs', async () => {
      const now = new Date('2026-12-08T10:00:00Z');
      db.auditLog.findMany = jest.fn().mockResolvedValueOnce([
        {
          id: 'aud-1',
          actorId: 'admin-1',
          actorRole: 'ADMIN',
          action: 'APP_VERSION_CONFIG_UPDATED',
          entityName: 'APP_VERSION_CONFIG',
          entityId: 'ver-1',
          payload: { platform: 'ANDROID_DRIVER' },
          beforeState: { minSupportedVersionCode: 25 },
          afterState: { minSupportedVersionCode: 30 },
          tenantId: null,
          correlationId: 'corr-123',
          ipAddress: '127.0.0.1',
          userAgent: 'Mozilla/5.0',
          createdAt: now,
          actor: { id: 'admin-1', phone: '+919999999999', role: 'ADMIN' },
        },
      ]);

      const rows = await service.getAuditLogs({ entityName: 'APP_VERSION_CONFIG' });

      expect(rows).toHaveLength(1);
      expect(rows[0].userAgent).toBe('Mozilla/5.0');
      expect(rows[0].correlationId).toBe('corr-123');
      expect(rows[0].beforeState).toEqual({ minSupportedVersionCode: 25 });
      expect(rows[0].afterState).toEqual({ minSupportedVersionCode: 30 });
    });

    it('should upsert AppVersionConfig and emit audit log diff', async () => {
      db.appVersionConfig = {
        findUnique: jest.fn().mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValueOnce({
          id: 'ver-1',
          platform: 'ANDROID_DRIVER',
          latestVersionName: '1.0.50',
          latestVersionCode: 55,
          minSupportedVersionCode: 30,
          forceUpdate: true,
        }),
      };

      const saved = await service.upsertAppVersionConfig('admin-1', {
        platform: 'ANDROID_DRIVER',
        latestVersionName: '1.0.50',
        latestVersionCode: 55,
        minSupportedVersionCode: 30,
        forceUpdate: true,
        releaseNotes: ['Bug fixes'],
      });

      expect(saved.latestVersionCode).toBe(55);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'APP_VERSION_CONFIG_CREATED',
          entityType: 'APP_VERSION_CONFIG',
        }),
      );
    });
  });

  describe('Phase 8 Unified Marketplace Trip SOS Commands', () => {
    it('should list, acknowledge & resolve TripSosAlert incidents with audit trails', async () => {
      const now = new Date('2026-12-08T12:00:00Z');
      db.tripSosAlert = {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'tsos-1',
            tripId: 'trip-99',
            triggeredByUserId: 'drv-user-1',
            triggeredByRole: 'DRIVER',
            latitude: 12.9716,
            longitude: 77.5946,
            status: 'NEW',
            notes: 'Panic button pressed',
            createdAt: now,
            trip: {
              id: 'trip-99',
              status: 'STARTED',
              driver: { id: 'drv-1', fullName: 'Arjun', phone: '+919988776655', vehiclePlate: 'KA01AB1234', vehicleModel: 'Dzire' },
              requirement: {
                id: 'req-1',
                pickupAddress: 'Whitefield',
                dropAddress: 'Airport',
                vendor: { id: 'v-1', organizationName: 'Infosys BPO', fullName: 'Ops', phone: '+919800000001' },
              },
            },
          },
        ]),
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'tsos-1', tripId: 'trip-99', status: 'NEW', acknowledgedAt: null }),
        update: jest
          .fn()
          .mockResolvedValueOnce({ id: 'tsos-1', status: 'ACKNOWLEDGED' })
          .mockResolvedValueOnce({ id: 'tsos-1', status: 'RESOLVED' }),
      };

      const rows = await service.listTripSosAlerts();
      expect(rows).toHaveLength(1);
      expect(rows[0].driver?.vehiclePlate).toBe('KA01AB1234');

      const acked = await service.acknowledgeTripSosAlert('tsos-1', 'admin-1', 'Caller contacted');
      expect(acked.status).toBe('ACKNOWLEDGED');

      const resolved = await service.resolveTripSosAlert('tsos-1', 'admin-1', 'All safe', 'RESOLVED');
      expect(resolved.status).toBe('RESOLVED');
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'TRIP_SOS_RESOLVED', entityType: 'TRIP_SOS_ALERT' }),
      );
    });
  });

  describe('Manual Multi-Entity Document Upload, Vehicle/Vendor/Fleet/Corporate Signing & Wallet Adjustments', () => {
    let storageMock: any;
    let serviceWithStorage: AdminService;

    beforeEach(async () => {
      storageMock = {
        saveFile: jest.fn(async (file: any) => ({
          url: `/uploads/${file.originalname || 'doc.jpg'}`,
          originalName: file.originalname || 'doc.jpg',
          mimeType: file.mimetype || 'image/jpeg',
          size: file.size || 100,
        })),
        getDocumentAccessUrl: jest.fn(async (raw: string, ttl?: number) => `${raw}?signed=1&ttl=${ttl ?? 900}`),
      };

      db.kycReviewHistory = {
        create: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      };
      db.auditLog = {
        ...db.auditLog,
        findMany: jest.fn().mockResolvedValue([]),
      };
      db.review = { findMany: jest.fn().mockResolvedValue([]) };
      db.corporateRoute = { findMany: jest.fn().mockResolvedValue([]) };
      db.tripPricingSnapshot = { findMany: jest.fn().mockResolvedValue([]) };
      db.vehicle = { findUnique: jest.fn(), update: jest.fn() };
      db.fleet = { findUnique: jest.fn(), update: jest.fn() };
      db.corporateTenant.update = jest.fn();
      db.ledgerEntry = {
        ...db.ledgerEntry,
        create: jest.fn().mockResolvedValue({ id: 'led-manual-1' }),
      };

      const mod: TestingModule = await Test.createTestingModule({
        providers: [
          AdminService,
          { provide: DatabaseService, useValue: db },
          { provide: AuditService, useValue: audit },
          { provide: RedisService, useValue: redis },
          { provide: StorageService, useValue: storageMock },
        ],
      }).compile();
      serviceWithStorage = mod.get<AdminService>(AdminService);
    });

    it('should initialize kycDocuments.documents on RC_BACK upload and sign with 60m TTL', async () => {
      db.driver.findUnique.mockResolvedValue({
        id: 'drv-1',
        kycDocuments: {}, // No documents array beforehand (regression check!)
        verificationStatus: VerificationStatus.UNDER_REVIEW,
        updatedAt: new Date('2026-12-17T00:00:00Z'),
      });
      db.driver.update.mockResolvedValue({});

      const res = await serviceWithStorage.uploadDriverDocument(
        'drv-1',
        'admin-1',
        'RC_BACK',
        {
          buffer: Buffer.from('jpegdata'),
          originalname: 'WhatsApp Image.jpeg',
          mimetype: '', // Windows empty MIME fallback test
          size: 8,
        },
        'Received on WhatsApp',
      );

      expect(res.success).toBe(true);
      expect(res.documentType).toBe('RC_BACK');
      expect(res.url).toContain('ttl=3600');
      expect(storageMock.saveFile).toHaveBeenCalledWith(
        expect.objectContaining({ mimetype: 'image/jpeg' }),
        expect.objectContaining({ maxSizeBytes: 10 * 1024 * 1024 }),
      );
      expect(db.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'drv-1' },
          data: expect.objectContaining({
            kycDocuments: expect.objectContaining({
              rcBackUrl: '/uploads/WhatsApp Image.jpeg',
              documents: expect.arrayContaining([
                expect.objectContaining({ documentType: 'RC_BACK', fileUrl: '/uploads/WhatsApp Image.jpeg' }),
              ]),
            }),
          }),
        }),
      );
    });

    it('should support extra driver compliance slots (COMMERCIAL_PERMIT, FITNESS_CERTIFICATE, PUC, BANK_PASSBOOK)', async () => {
      for (const [slot, expectedType] of [
        ['COMMERCIAL_PERMIT', 'COMMERCIAL_PERMIT'],
        ['FITNESS_CERTIFICATE', 'FITNESS_CERTIFICATE'],
        ['PUC', 'PUC'],
        ['BANK_PASSBOOK', 'BANK_PASSBOOK'],
      ]) {
        db.driver.findUnique.mockResolvedValueOnce({ id: 'drv-2', kycDocuments: {} });
        db.driver.update.mockResolvedValueOnce({});
        const res = await serviceWithStorage.uploadDriverDocument('drv-2', 'admin-1', slot, {
          buffer: Buffer.from('pdfdata'),
          originalname: `${slot.toLowerCase()}.pdf`,
          mimetype: 'application/pdf',
          size: 7,
        });
        expect(res.documentType).toBe(expectedType);
      }
    });

    it('should return signed top-level documents and signed vehicle documents in getDriverDetails', async () => {
      db.driver.findUnique.mockResolvedValueOnce({
        id: 'drv-3',
        userId: 'usr-3',
        fullName: 'Ravi',
        phone: '+919999999999',
        verificationStatus: VerificationStatus.VERIFIED,
        dlFrontUrl: '/uploads/dl.jpg',
        rcDocUrl: '/uploads/rc_front.jpg',
        kycDocuments: {
          rcFrontUrl: '/uploads/rc_front.jpg',
          rcBackUrl: '/uploads/rc_back.jpg',
          commercialPermitUrl: '/uploads/permit.pdf',
        },
        vehicles: [
          {
            id: 'veh-1',
            registrationNumber: 'TS09AB1234',
            kycDocuments: { insuranceUrl: '/uploads/veh_ins.pdf' },
            updatedAt: new Date('2026-12-17T00:00:00Z'),
          },
        ],
        createdAt: new Date('2026-12-01T00:00:00Z'),
        updatedAt: new Date('2026-12-17T00:00:00Z'),
        user: { email: 'ravi@example.com', status: 'ACTIVE' },
        assignments: [],
        trips: [],
      });

      const details = await serviceWithStorage.getDriverDetails('drv-3');
      expect((details as any).rcFrontUrl).toContain('ttl=3600');
      expect((details as any).rcBackUrl).toContain('ttl=3600');
      expect((details as any).documents.length).toBeGreaterThanOrEqual(4);
      expect((details as any).vehicles[0].documents).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            documentType: 'INSURANCE',
            fileUrl: expect.stringContaining('ttl=3600'),
          }),
        ]),
      );
    });

    it('should upload, list signed, and remove documents for VENDOR, FLEET, CORPORATE, and VEHICLE entities', async () => {
      const entityCases: Array<{
        type: 'VENDOR' | 'FLEET' | 'CORPORATE' | 'VEHICLE';
        repo: any;
        slot: string;
        canonical: string;
      }> = [
        { type: 'VENDOR', repo: db.vendor, slot: 'GST', canonical: 'GST_CERTIFICATE' },
        { type: 'FLEET', repo: db.fleet, slot: 'MSA', canonical: 'FLEET_AGREEMENT' },
        { type: 'CORPORATE', repo: db.corporateTenant, slot: 'SIGNED_MSA', canonical: 'SIGNED_MSA' },
        { type: 'VEHICLE', repo: db.vehicle, slot: 'FC', canonical: 'FITNESS_CERTIFICATE' },
      ];

      for (const tc of entityCases) {
        tc.repo.findUnique.mockResolvedValue({
          id: `id-${tc.type}`,
          kycDocuments: {},
          verificationStatus: VerificationStatus.VERIFIED,
          status: 'ACTIVE',
          updatedAt: new Date('2026-12-17T00:00:00Z'),
        });
        tc.repo.update.mockImplementation(async ({ data }: any) => {
          tc.repo.findUnique.mockResolvedValueOnce({
            id: `id-${tc.type}`,
            kycDocuments: data.kycDocuments,
            status: 'ACTIVE',
            updatedAt: new Date('2026-12-17T00:00:00Z'),
          });
          return {};
        });

        const up = await serviceWithStorage.uploadEntityDocument(
          tc.type,
          `id-${tc.type}`,
          'admin-1',
          tc.slot,
          {
            buffer: Buffer.from('img'),
            originalname: `${tc.type.toLowerCase()}.png`,
            mimetype: '',
            size: 3,
          },
        );
        expect(up.documentType).toBe(tc.canonical);
        expect(up.url).toContain('ttl=3600');

        const listed = await serviceWithStorage.getEntityDocuments(tc.type, `id-${tc.type}`);
        expect(listed.documents).toEqual(
          expect.arrayContaining([expect.objectContaining({ documentType: tc.canonical })]),
        );

        const removed = await serviceWithStorage.removeEntityDocument(
          tc.type,
          `id-${tc.type}`,
          'admin-1',
          tc.canonical,
        );
        expect(removed.success).toBe(true);
      }

      await expect(
        serviceWithStorage.uploadEntityDocument('VENDOR', 'id-VENDOR', 'admin-1', 'BAD_SLOT', {
          buffer: Buffer.from('a'),
          originalname: 'a.jpg',
          mimetype: 'image/jpeg',
          size: 1,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should handle uploadGeneralMedia and atomic adjustVendorWallet CREDIT/DEBIT guards', async () => {
      const media = await serviceWithStorage.uploadGeneralMedia(
        'admin-1',
        { buffer: Buffer.from('cover'), originalname: 'cover.webp', mimetype: 'image/webp', size: 5 },
        'blog_cover',
      );
      expect(media.success).toBe(true);
      expect(media.signedUrl).toContain('ttl=3600');

      db.vendor.findUnique.mockResolvedValue({ id: 'vnd-1', escrowBalance: 1000, organizationName: 'Estemperaneo' });
      db.vendor.update.mockResolvedValue({ id: 'vnd-1', escrowBalance: 6000 });

      const creditRes = await serviceWithStorage.adjustVendorWallet('vnd-1', 'admin-1', {
        amount: 5000,
        entryType: 'CREDIT',
        referenceRef: 'UTR12345',
        notes: 'NEFT top-up',
      });
      expect(creditRes.newBalance).toBe(6000);
      expect(db.ledgerEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            accountType: 'VENDOR',
            entryType: 'CREDIT',
            referenceType: 'ADMIN_MANUAL_TOPUP',
            referenceId: 'UTR12345',
            balanceAfter: 6000,
          }),
        }),
      );

      await expect(
        serviceWithStorage.adjustVendorWallet('vnd-1', 'admin-1', {
          amount: 2000,
          entryType: 'DEBIT',
          notes: 'Over-debit test',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should surface driver bank details cleanly and support reviewDriverBank VERIFIED/REJECTED', async () => {
      db.driver.findUnique.mockResolvedValueOnce({
        id: 'drv-bank-1',
        userId: 'usr-bank-1',
        fullName: 'Suresh Verma',
        phone: '+919876543210',
        verificationStatus: VerificationStatus.UNDER_REVIEW,
        kycDocuments: {
          bankAccountName: 'Suresh Verma',
          bankAccountNumber: '123456789012',
          bankIfsc: 'HDFC0001234',
          bankName: 'HDFC Bank',
          bankVerificationStatus: 'PENDING',
          bankVerificationSubmittedAt: '2026-12-17T08:00:00.000Z',
        },
        vehicles: [],
        trips: [],
        corporateRoutes: [],
        createdAt: new Date('2026-12-17T00:00:00Z'),
        updatedAt: new Date('2026-12-17T08:00:00Z'),
        user: { email: 'suresh@example.com', status: 'ACTIVE' },
      });

      const detailsForAdmin: any = await serviceWithStorage.getDriverDetails('drv-bank-1', 'ADMIN');
      expect(detailsForAdmin.bankAccountName).toBe('Suresh Verma');
      expect(detailsForAdmin.bankAccountNumber).toBe('123456789012');
      expect(detailsForAdmin.bankIfsc).toBe('HDFC0001234');
      expect(detailsForAdmin.bankVerificationStatus).toBe('PENDING');

      db.driver.findUnique.mockResolvedValueOnce({
        id: 'drv-bank-1',
        userId: 'usr-bank-1',
        fullName: 'Suresh Verma',
        kycDocuments: {
          bankAccountName: 'Suresh Verma',
          bankAccountNumber: '123456789012',
          bankIfsc: 'HDFC0001234',
          bankName: 'HDFC Bank',
          bankVerificationStatus: 'PENDING',
        },
      });
      db.driver.update.mockResolvedValueOnce({ id: 'drv-bank-1' });

      const approved = await serviceWithStorage.reviewDriverBank('drv-bank-1', 'admin-1', {
        status: 'VERIFIED',
      });
      expect(approved.bankVerificationStatus).toBe('VERIFIED');
      expect(db.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'drv-bank-1' },
          data: expect.objectContaining({
            kycDocuments: expect.objectContaining({
              bankVerificationStatus: 'VERIFIED',
              bankVerified: true,
              bankVerificationReason: null,
            }),
          }),
        }),
      );

      db.driver.findUnique.mockResolvedValueOnce({
        id: 'drv-bank-1',
        userId: 'usr-bank-1',
        fullName: 'Suresh Verma',
        kycDocuments: {
          bankAccountName: 'Suresh Verma',
          bankAccountNumber: '123456789012',
          bankIfsc: 'HDFC0001234',
          bankName: 'HDFC Bank',
          bankVerificationStatus: 'PENDING',
        },
      });
      await expect(
        serviceWithStorage.reviewDriverBank('drv-bank-1', 'admin-1', {
          status: 'REJECTED',
          reason: '   ',
        }),
      ).rejects.toThrow(BadRequestException);

      db.driver.findUnique.mockResolvedValueOnce({
        id: 'drv-bank-1',
        userId: 'usr-bank-1',
        fullName: 'Suresh Verma',
        kycDocuments: {
          bankAccountName: 'Suresh Verma',
          bankAccountNumber: '123456789012',
          bankIfsc: 'HDFC0001234',
          bankName: 'HDFC Bank',
          bankVerificationStatus: 'PENDING',
        },
      });
      db.driver.update.mockResolvedValueOnce({ id: 'drv-bank-1' });

      const rejected = await serviceWithStorage.reviewDriverBank('drv-bank-1', 'admin-1', {
        status: 'REJECTED',
        reason: 'Account holder name mismatch',
      });
      expect(rejected.bankVerificationStatus).toBe('REJECTED');
      expect(rejected.bankVerificationReason).toBe('Account holder name mismatch');
    });
  });
});
