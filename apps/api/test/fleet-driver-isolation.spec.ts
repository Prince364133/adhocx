import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DriversService } from '../src/modules/drivers/drivers.service';
import { LedgerService } from '../src/modules/ledger/ledger.service';
import { SettlementsService } from '../src/modules/settlements/settlements.service';
import { SubscriptionsService } from '../src/modules/subscriptions/subscriptions.service';
import { ReferralsService } from '../src/modules/drivers/referrals/referrals.service';
import { DistancePricingService } from '../src/modules/pricing/distance-pricing.service';
import { DriverQuoteController } from '../src/modules/pricing/driver-quote.controller';

describe('Driver Fleet Code Association & Earnings Redaction', () => {
  function createService(dbOverrides: any) {
    const mockDb: any = {
      driver: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      fleet: {
        findUnique: jest.fn(),
      },
      fleetDriverHistory: {
        create: jest.fn(),
      },
      fleetNotification: {
        create: jest.fn(),
      },
      $transaction: jest.fn().mockResolvedValue([]),
      ...dbOverrides,
    };
    const mockStorage: any = { getDocumentAccessUrl: jest.fn() };
    const mockAudit: any = { log: jest.fn() };
    return { service: new DriversService(mockDb, mockStorage, mockAudit), db: mockDb };
  }

  it('rejects already-associated driver with ALREADY_IN_FLEET conflict (one-fleet rule)', async () => {
    const { service } = createService({
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', fleetId: 'existing-fleet' }),
      },
    });
    await expect(
      service.validateAndAssociateFleetCode('user-1', { fleetCode: 'FLT-123456' }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects invalid Fleet Code (404)', async () => {
    const { service } = createService({
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', fleetId: null }),
      },
      fleet: { findUnique: jest.fn().mockResolvedValue(null) },
    });
    await expect(
      service.validateAndAssociateFleetCode('user-1', { fleetCode: 'FLT-NONE' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects disabled Fleet Code (400)', async () => {
    const { service } = createService({
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', fleetId: null }),
      },
      fleet: {
        findUnique: jest.fn().mockResolvedValue({ id: 'f1', status: 'ACTIVE', codeStatus: 'DISABLED' }),
      },
    });
    await expect(
      service.validateAndAssociateFleetCode('user-1', { fleetCode: 'FLT-OFF' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('associates unlinked existing driver cleanly without creating duplicate account', async () => {
    const { service, db } = createService({
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', fullName: 'Ravi', phone: '9876543210', fleetId: null }),
        update: jest.fn().mockReturnValue({}),
      },
      fleet: {
        findUnique: jest.fn().mockResolvedValue({ id: 'f1', name: 'Metro Fleet', code: 'FLT-OK1234', status: 'ACTIVE', codeStatus: 'ACTIVE' }),
      },
    });

    const result = await service.validateAndAssociateFleetCode('user-1', { fleetCode: 'flt-ok1234' });
    expect(result.associated).toBe(true);
    expect(result.driverId).toBe('d1');
    expect(result.fleetCode).toBe('FLT-OK1234');
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('omits walletBalance from driver profile when driver belongs to a fleet', async () => {
    const { service } = createService({
      driver: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'd1',
          userId: 'u1',
          fullName: 'Fleet Driver',
          phone: '9876543210',
          verificationStatus: 'VERIFIED',
          availabilityStatus: 'AVAILABLE',
          walletBalance: 9999,
          fleetId: 'f1',
          kycDocuments: {},
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
    });

    const profile = await service.getProfile('u1');
    expect(profile.walletBalance).toBeUndefined();
    expect(profile.isFleetDriver).toBe(true);
    expect(profile.fleetId).toBe('f1');
  });

  it('checks Fleet Code read-only without mutating driver association', async () => {
    const { service } = createService({
      fleet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'f1',
          name: 'Metro Fleet',
          code: 'FLT-ABC123',
          status: 'ACTIVE',
          codeStatus: 'ACTIVE',
        }),
      },
    });
    const res = await service.checkFleetCode({ fleetCode: 'flt-abc123' });
    expect(res).toEqual({
      valid: true,
      fleetId: 'f1',
      fleetName: 'Metro Fleet',
      fleetCode: 'FLT-ABC123',
    });
  });

  it('redacts rewardAmount from getMyFleetIncentives unless showMonetaryRewardToDrivers is true', async () => {
    const { service } = createService({
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', fleetId: 'f1' }),
      },
      fleetIncentive: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'inc1',
            name: '20 Rides Target',
            type: 'TARGET_BASED',
            eligibilityScope: 'ALL',
            eligibleDriverIds: [],
            targetTrips: 20,
            rewardAmount: 1500,
            startsAt: new Date(),
            endsAt: new Date(),
            status: 'ACTIVE',
            progresses: [{ completedCount: 5, activeMinutes: 100, qualified: false }],
          },
        ]),
      },
    });

    const list = await service.getMyFleetIncentives('u1');
    expect(list).toHaveLength(1);
    expect((list[0] as any).rewardAmount).toBeUndefined();
    expect(list[0].showMonetaryReward).toBe(false);
    expect(list[0].progress.completedCount).toBe(5);
  });

  it('blocks fleet driver access to Ledger, Settlements, Subscriptions wallet, and Referrals with 403', async () => {
    const mockDb: any = {
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', userId: 'u1', fleetId: 'f1', walletBalance: 500, createdAt: new Date() }),
        findFirst: jest.fn().mockResolvedValue({ id: 'd1', userId: 'u1', fleetId: 'f1', walletBalance: 500, createdAt: new Date() }),
      },
      ledgerEntry: { create: jest.fn() },
    };

    const ledger = new LedgerService(mockDb);
    await expect(ledger.getDriverWalletSummary('u1')).rejects.toThrow(ForbiddenException);
    await expect(ledger.getDriverLedger('d1')).rejects.toThrow(ForbiddenException);

    const settlements = new SettlementsService(mockDb, ledger, { emitEvent: jest.fn() } as any, { log: jest.fn() } as any);
    await expect(
      settlements.requestWithdrawal('u1', {
        amount: 1000,
        bankAccountName: 'Test',
        bankAccountNumber: '123456',
        bankIfsc: 'SBIN0001234',
        bankName: 'SBI',
      }),
    ).rejects.toThrow(ForbiddenException);

    const subs = new SubscriptionsService(
      mockDb,
      { getPolicyConfig: jest.fn() } as any,
      { log: jest.fn() } as any,
      { emitEvent: jest.fn() } as any,
    );
    const subStatus = await subs.getDriverSubscriptionStatus('u1');
    expect(subStatus.walletBalance).toBe(0);
    await expect(subs.paySubscriptionFromWallet('u1', {})).rejects.toThrow(ForbiddenException);

    const referrals = new ReferralsService(mockDb);
    await expect(referrals.claimReward('u1', '00000000-0000-0000-0000-000000000001')).rejects.toThrow(
      ForbiddenException,
    );

    await expect(settlements.getDriverSettlements('u1')).rejects.toThrow(ForbiddenException);
    mockDb.settlement = {
      findUnique: jest.fn().mockResolvedValue({
        id: 's1',
        driver: { id: 'd1', userId: 'u1', fleetId: 'f1' },
      }),
    };
    await expect(settlements.getSettlementById('s1', 'u1', 'DRIVER')).rejects.toThrow(ForbiddenException);
  });

  it('credits FLEET ledger without touching driver.walletBalance in LedgerService.creditDriver', async () => {
    const ledgerCreate = jest.fn().mockResolvedValue({});
    const driverUpdate = jest.fn();
    const txDb: any = {
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', fleetId: 'f1', walletBalance: 0 }),
        update: driverUpdate,
      },
      ledgerEntry: { create: ledgerCreate },
    };
    const mockDb: any = {
      $transaction: jest.fn(async (fn: any) => fn(txDb)),
    };
    const ledger = new LedgerService(mockDb);
    await ledger.creditDriver({
      driverId: 'd1',
      amount: 350,
      description: 'Trip earning',
      referenceId: 't1',
      referenceType: 'TRIP_EARNINGS',
    });
    expect(driverUpdate).not.toHaveBeenCalled();
    expect(ledgerCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          accountType: 'FLEET',
          accountId: 'f1',
          amount: 350,
        }),
      }),
    );
  });

  it('allows an existing independent driver (even with completed trips) to switch to Fleet Driver via validateAndAssociateFleetCode', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const historyCreate = jest.fn().mockResolvedValue({});
    const notifCreate = jest.fn().mockResolvedValue({});
    const { service } = createService({
      driver: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'd1',
          fullName: 'Ramesh',
          phone: '9999999999',
          fleetId: null,
          totalTrips: 3,
        }),
        updateMany,
      },
      fleet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'f1',
          name: 'Metro Fleet',
          code: 'FLT-ABC123',
          status: 'ACTIVE',
          codeStatus: 'ACTIVE',
        }),
      },
      fleetDriverHistory: { create: historyCreate },
      fleetNotification: { create: notifCreate },
    });
    const res = await service.validateAndAssociateFleetCode('u1', { fleetCode: 'FLT-ABC123' });
    expect(res).toEqual(
      expect.objectContaining({
        associated: true,
        fleetId: 'f1',
        fleetCode: 'FLT-ABC123',
      }),
    );
  });

  it('blocks fleet drivers from rate cards in DistancePricingService and DriverQuoteController', async () => {
    const mockDb: any = {
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', fleetId: 'f1' }),
      },
    };
    const pricingSvc = new DistancePricingService(mockDb, {} as any);
    await expect(pricingSvc.assertDriverCanViewPricing('u1')).rejects.toThrow(ForbiddenException);
    await expect(
      pricingSvc.assertDriverCanViewPricing('u-any', { role: 'FLEET_DRIVER' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      pricingSvc.assertDriverCanViewPricing('u-any', { driverProfile: { isFleetDriver: true } }),
    ).rejects.toThrow(ForbiddenException);

    const mockPricingArg: any = {
      assertDriverCanViewPricing: jest.fn(async (userId: string, caller?: any) =>
        pricingSvc.assertDriverCanViewPricing(userId, caller),
      ),
      getActiveDriverRateCard: jest.fn().mockResolvedValue({ planId: 'p1', slabs: [] }),
    };
    const controller = new DriverQuoteController(mockPricingArg);

    await expect(
      controller.getDriverRateCard({ id: 'u1', role: 'DRIVER' as any, isApproved: true }, 'SEDAN'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.getDriverRateCard({ id: 'u2', role: 'FLEET_DRIVER' as any, isApproved: true }, 'SEDAN'),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPricingArg.getActiveDriverRateCard).not.toHaveBeenCalled();

    // Independent driver and admin are still allowed
    mockDb.driver.findUnique.mockResolvedValueOnce({ id: 'd2', fleetId: null });
    await expect(
      controller.getDriverRateCard({ id: 'u-indep', role: 'DRIVER' as any, isApproved: true }, 'SEDAN'),
    ).resolves.toMatchObject({ planId: 'p1' });

    await expect(
      controller.getDriverRateCard({ id: 'u-admin', role: 'ADMIN' as any, isApproved: true }, 'SEDAN'),
    ).resolves.toMatchObject({ planId: 'p1' });
  });
});
