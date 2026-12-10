import 'reflect-metadata';
import {
  computeCancellationChargeSplit,
  TripGeofenceConfig,
} from '../src/modules/trips/trip-geofence.util';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { AdminService } from '../src/modules/admin/admin.service';

describe('Phase 4a — cancellation charge 50/50 split', () => {
  it('splits a ₹100 fine into ₹50 driver / ₹50 platform', () => {
    const split = computeCancellationChargeSplit(100, 50);
    expect(split).toEqual({ driverShareInr: 50, platformShareInr: 50 });
  });

  it('keeps the rounding remainder on the platform side', () => {
    const split = computeCancellationChargeSplit(99, 50);
    expect(split.driverShareInr + split.platformShareInr).toBeCloseTo(99, 2);
    expect(split.driverShareInr).toBe(49.5);
    expect(split.platformShareInr).toBe(49.5);
  });

  it('handles zero fine and out-of-range percentages safely', () => {
    expect(computeCancellationChargeSplit(0, 50)).toEqual({
      driverShareInr: 0,
      platformShareInr: 0,
    });
    const capped = computeCancellationChargeSplit(100, 250);
    expect(capped.driverShareInr).toBe(100);
    expect(capped.platformShareInr).toBe(0);
    const floored = computeCancellationChargeSplit(100, -10);
    expect(floored.driverShareInr).toBe(0);
    expect(floored.platformShareInr).toBe(100);
  });

  it('keeps the driver share fixed at 50%', () => {
    expect(TripGeofenceConfig.cancellationDriverSharePercent).toBe(50);
  });

  it('preserves the full fine to the cent for odd-cent values', () => {
    const split = computeCancellationChargeSplit(99.99, 50);
    expect(split).toEqual({ driverShareInr: 50, platformShareInr: 49.99 });
    expect(Number((split.driverShareInr + split.platformShareInr).toFixed(2))).toBe(99.99);
  });
});

describe('Phase 4a — vendor wallet ledger visibility', () => {
  const buildPayments = (entries: any[]) => {
    const db: any = {
      vendor: { findUnique: jest.fn().mockResolvedValue({ id: 'vendor-1' }) },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue(entries) },
    };
    return new PaymentsService(db, {} as any, {} as any);
  };

  const entry = (over: any) => ({
    id: 'e1',
    accountType: 'VENDOR',
    accountId: 'vendor-1',
    entryType: 'DEBIT',
    amount: 100,
    balanceAfter: 9000,
    referenceType: 'TRIP_CANCELLATION_FINE',
    referenceId: 'trip-1',
    description: 'Cancellation charge ₹100 for trip p-1',
    createdAt: new Date('2026-12-09T10:00:00Z'),
    ...over,
  });

  it('does not mark cancellation charges/refunds as CANCELLED status', async () => {
    const svc = buildPayments([
      entry({ id: 'fine', referenceType: 'TRIP_CANCELLATION_FINE', entryType: 'DEBIT' }),
      entry({
        id: 'refund',
        referenceType: 'TRIP_POST_OTP_CANCEL_REFUND',
        entryType: 'CREDIT',
        amount: 400,
        description: 'Post-OTP cancellation refund for trip p-1',
      }),
      entry({
        id: 'topup-cancel',
        referenceType: 'WALLET_TOPUP_CANCELLED',
        description: 'Wallet Top-up (Cancelled by user)',
      }),
    ]);

    const txns: any[] = await svc.getVendorWalletTransactions('user-1');
    const byId = Object.fromEntries(txns.map((t) => [t.id, t]));

    expect(byId['fine'].status).toBe('COMPLETED');
    expect(byId['fine'].entryType).toBe('DEBIT');
    expect(byId['refund'].status).toBe('COMPLETED');
    expect(byId['refund'].entryType).toBe('CREDIT');
    expect(byId['topup-cancel'].status).toBe('CANCELLED');
  });

  it('excludes informational cancellation fine debits from totalSpent', async () => {
    const svc = buildPayments([
      entry({ id: 'booking', referenceType: 'REQUIREMENT_BOOKING', amount: 500, entryType: 'DEBIT' }),
      entry({ id: 'fine', referenceType: 'TRIP_CANCELLATION_FINE', amount: 100, entryType: 'DEBIT' }),
      entry({ id: 'refund', referenceType: 'TRIP_POST_OTP_CANCEL_REFUND', amount: 400, entryType: 'CREDIT' }),
    ]);
    const db = (svc as any).db;
    db.vendor.findUnique.mockResolvedValue({ id: 'vendor-1', escrowBalance: 9400 });

    const summary: any = await svc.getVendorWalletSummary('user-1');
    // 500 booking debit + 0 (fine excluded) = 500; refund is a credit, not counted.
    expect(summary.totalSpent).toBe(500);
    expect(summary.walletBalance).toBe(9400);
  });
});

describe('Phase 4a — admin cancellation charge tracking', () => {
  it('aggregates per-trip vendor charge, driver share, platform profit and refunds', async () => {
    const cancelledAt = new Date('2026-12-09T10:00:00Z');
    const cancelledTrip = {
      id: 'trip-1',
      cancelledAt,
      vendorId: 'vendor-1',
      driverId: 'driver-1',
      cancellationReason: 'Changed plan',
      cancelledByRole: 'VENDOR',
      cancellationFineAmount: 100,
      cancellationRefundAmount: 400,
      requirement: {
        vendor: {
          organizationName: 'Acme Corp',
          user: { fullName: 'Acme Corp' },
        },
      },
      driver: { fullName: 'Driver One', user: { fullName: 'Driver One' }, fleetId: null },
    };
    const db: any = {
      trip: { findMany: jest.fn().mockResolvedValue([cancelledTrip]) },
      tripEvent: { findMany: jest.fn().mockResolvedValue([]) },
      ledgerEntry: {
        findMany: jest.fn().mockResolvedValue([
          {
            referenceId: 'trip-1',
            amount: 50,
          },
        ]),
      },
    };

    const svc = new AdminService(db, {} as any);
    const result: any = await svc.getCancellationCharges('30D');

    expect(db.trip.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'CANCELLED' }),
        orderBy: { cancelledAt: 'desc' },
      }),
    );
    expect(db.tripEvent.findMany).toHaveBeenCalledWith({
      where: { eventType: 'TRIP_CANCELLED', tripId: { in: ['trip-1'] } },
      orderBy: { createdAt: 'desc' },
    });
    expect(result.totals.totalCancellations).toBe(1);
    expect(result.totals.totalCancellationFees).toBe(100);
    expect(result.totals.totalDriverShare).toBe(50);
    expect(result.totals.totalPlatformProfit).toBe(50);
    expect(result.totals.totalRefundedToVendors).toBe(400);
    expect(result.totals.totalChargedToVendors).toBe(500);

    expect(result.trips).toHaveLength(1);
    expect(result.trips[0]).toMatchObject({
      tripId: 'trip-1',
      vendorName: 'Acme Corp',
      driverName: 'Driver One',
      cancelledByRole: 'VENDOR',
      fineInr: 100,
      driverShareInr: 50,
      platformShareInr: 50,
    });
  });

  it('uses event metadata only as a fallback for older cancellation records', async () => {
    const cancelledAt = new Date('2026-12-09T10:00:00Z');
    const events = [
      {
        id: 'ev1',
        tripId: 'trip-1',
        eventType: 'TRIP_CANCELLED',
        createdAt: new Date('2026-12-09T10:00:00Z'),
        metadata: {
          cancelledByRole: 'VENDOR',
          reason: 'Changed plan',
          fineAmountInr: 100,
          refundAmountInr: 400,
          driverShareInr: 50,
          platformShareInr: 50,
          vendorChargeInr: 500,
        },
        trip: {
          id: 'trip-1',
          vendorId: 'vendor-1',
          driverId: 'driver-1',
          cancellationReason: 'Changed plan',
          cancelledByRole: 'VENDOR',
          cancellationFineAmount: 100,
          cancellationRefundAmount: 400,
          requirement: {
            vendor: {
              organizationName: 'Acme Corp',
              user: { fullName: 'Acme Corp' },
            },
          },
          driver: { fullName: 'Driver One', user: { fullName: 'Driver One' }, fleetId: null },
        },
      },
    ];
    const db: any = {
      trip: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'trip-1',
            cancelledAt,
            vendorId: 'vendor-1',
            driverId: 'driver-1',
            cancellationReason: null,
            cancelledByRole: null,
            cancellationFineAmount: null,
            cancellationRefundAmount: null,
            requirement: {
              vendor: {
                organizationName: 'Acme Corp',
                user: { fullName: 'Acme Corp' },
              },
            },
            driver: {
              fullName: 'Driver One',
              user: { fullName: 'Driver One' },
              fleetId: null,
            },
          },
        ]),
      },
      tripEvent: { findMany: jest.fn().mockResolvedValue(events) },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new AdminService(db, {} as any);
    const result: any = await svc.getCancellationCharges('30D');

    expect(result.trips[0]).toMatchObject({
      tripId: 'trip-1',
      fineInr: 100,
      refundInr: 400,
      driverShareInr: 50,
      platformShareInr: 50,
    });
  });
});
