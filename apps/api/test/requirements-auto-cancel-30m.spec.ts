import { OfferStatus, RequirementStatus } from '@adhocx/contracts';
import { RequirementsService } from '../src/modules/requirements/requirements.service';

describe('Phase 6: 30-minute NO_DRIVER_AVAILABLE auto-cancel & wallet refund', () => {
  const makeService = (state: {
    requirements: any[];
    vendors: Record<string, { id: string; userId: string; escrowBalance: number }>;
    ledger: any[];
  }) => {
    const db: any = {
      requirement: {
        findMany: jest.fn(async ({ where }: any) => {
          const cutoff: Date = where.createdAt.lte;
          return state.requirements.filter(
            (r) =>
              r.status === RequirementStatus.NO_DRIVER_AVAILABLE &&
              r.assignedQuantity === 0 &&
              r.createdAt <= cutoff &&
              !(r.trips?.length > 0),
          );
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const r = state.requirements.find(
            (x) =>
              x.id === where.id &&
              x.status === where.status &&
              x.assignedQuantity === where.assignedQuantity,
          );
          if (!r) return { count: 0 };
          r.status = data.status;
          return { count: 1 };
        }),
      },
      vendor: {
        update: jest.fn(async ({ where, data }: any) => {
          const v = state.vendors[where.id];
          v.escrowBalance += Number(data.escrowBalance.increment);
          return { ...v };
        }),
      },
      ledgerEntry: {
        findFirst: jest.fn(async ({ where }: any) => {
          return (
            state.ledger.find(
              (l) =>
                l.referenceType === where.referenceType &&
                l.referenceId === where.referenceId,
            ) ?? null
          );
        }),
        create: jest.fn(async ({ data }: any) => {
          state.ledger.push(data);
          return data;
        }),
      },
      offer: {
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      $transaction: jest.fn(async (cb: any) => cb(db)),
    };

    const notifications: any = {
      emitEvent: jest.fn(),
      sendPushToUser: jest.fn().mockResolvedValue({ success: true }),
    };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };

    const service = new RequirementsService(
      db,
      {} as any,
      notifications,
      audit,
      {} as any,
    );

    return { service, db, notifications, audit };
  };

  it('auto-cancels & refunds only NO_DRIVER_AVAILABLE bookings >= 30 mins old and skips < 30m or driver-accepted trips', async () => {
    const now = new Date('2026-12-11T10:00:00.000Z');
    const state = {
      vendors: {
        'vnd-1': { id: 'vnd-1', userId: 'usr-vnd-1', escrowBalance: 500 },
      },
      ledger: [] as any[],
      requirements: [
        {
          id: 'req-29m',
          vendorId: 'vnd-1',
          quantity: 1,
          assignedQuantity: 0,
          ratePerVehicle: 900,
          totalAmount: 900,
          status: RequirementStatus.NO_DRIVER_AVAILABLE,
          createdAt: new Date(now.getTime() - 29 * 60 * 1000),
          trips: [],
          vendor: { id: 'vnd-1', userId: 'usr-vnd-1' },
        },
        {
          id: 'req-31m-nodrv',
          vendorId: 'vnd-1',
          quantity: 1,
          assignedQuantity: 0,
          ratePerVehicle: 900,
          totalAmount: 900,
          status: RequirementStatus.NO_DRIVER_AVAILABLE,
          createdAt: new Date(now.getTime() - 31 * 60 * 1000),
          trips: [],
          vendor: { id: 'vnd-1', userId: 'usr-vnd-1' },
        },
        {
          id: 'req-35m-has-trip',
          vendorId: 'vnd-1',
          quantity: 1,
          assignedQuantity: 1,
          ratePerVehicle: 900,
          totalAmount: 900,
          status: RequirementStatus.FULFILLED,
          createdAt: new Date(now.getTime() - 35 * 60 * 1000),
          trips: [{ id: 'trip-1', status: 'ASSIGNED' }],
          vendor: { id: 'vnd-1', userId: 'usr-vnd-1' },
        },
      ],
    };

    const { service, db, notifications } = makeService(state);

    const res1 = await service.autoCancelExpiredNoDriverRequirements(now);
    expect(res1.cancelledIds).toEqual(['req-31m-nodrv']);
    expect(res1.totalRefundedInr).toBe(900);
    expect(state.vendors['vnd-1'].escrowBalance).toBe(1400);
    expect(state.requirements.find((r) => r.id === 'req-29m')!.status).toBe(
      RequirementStatus.NO_DRIVER_AVAILABLE,
    );
    expect(state.requirements.find((r) => r.id === 'req-35m-has-trip')!.status).toBe(
      RequirementStatus.FULFILLED,
    );
    expect(state.ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountType: 'VENDOR',
          amount: 900,
          referenceType: 'NO_DRIVER_30M_AUTO_REFUND',
          referenceId: 'req-31m-nodrv',
        }),
      ]),
    );
    expect(db.offer.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { requirementId: 'req-31m-nodrv', status: OfferStatus.SENT },
      }),
    );
    expect(notifications.sendPushToUser).toHaveBeenCalledWith(
      'usr-vnd-1',
      expect.objectContaining({ title: 'Booking Auto-Cancelled & Refunded' }),
    );

    // Idempotent second run: nothing else cancelled or refunded
    const res2 = await service.autoCancelExpiredNoDriverRequirements(now);
    expect(res2.cancelledIds).toEqual([]);
    expect(res2.totalRefundedInr).toBe(0);
    expect(state.vendors['vnd-1'].escrowBalance).toBe(1400);
  });
});
