import 'reflect-metadata';
import { DriversService } from '../src/modules/drivers/drivers.service';

const driver = {
  id: 'driver-1',
  userId: 'user-1',
  fullName: 'Test Driver',
  trustScore: 80,
  totalTrips: 10,
  averageRating: 4.6,
  ratingCount: 1,
  acceptanceRate: 80,
  acceptedOffers: 4,
  declinedOffers: 1,
  lastCooldownAt: null,
  cooldownLevel: 0,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  user: { id: 'user-1', fullName: 'Test Driver' },
  trips: [
    {
      id: 'trip-done',
      status: 'COMPLETED',
      cancelledByRole: null,
      pickupAddress: 'Pickup, City',
      dropAddress: 'Drop, City',
      completedAt: new Date('2026-12-01T10:00:00Z'),
      cancelledAt: null,
      createdAt: new Date('2026-12-01T09:00:00Z'),
      updatedAt: new Date('2026-12-01T10:00:00Z'),
    },
    {
      id: 'trip-driver-cancel',
      status: 'CANCELLED',
      cancelledByRole: 'DRIVER',
      pickupAddress: 'A',
      dropAddress: 'B',
      completedAt: null,
      cancelledAt: new Date('2026-12-02T10:00:00Z'),
      createdAt: new Date('2026-12-02T09:00:00Z'),
      updatedAt: new Date('2026-12-02T10:00:00Z'),
    },
    {
      id: 'trip-vendor-cancel',
      status: 'CANCELLED',
      cancelledByRole: 'VENDOR',
      pickupAddress: 'C',
      dropAddress: 'D',
      completedAt: null,
      cancelledAt: new Date('2026-12-03T10:00:00Z'),
      createdAt: new Date('2026-12-03T09:00:00Z'),
      updatedAt: new Date('2026-12-03T10:00:00Z'),
    },
  ],
  reviewsReceived: [
    {
      id: 'rev-1',
      rating: 5,
      feedback: 'Great driver',
      tripId: 'trip-done',
      createdAt: new Date('2026-12-01T11:00:00Z'),
    },
  ],
  offers: [
    {
      id: 'offer-acc',
      status: 'ACCEPTED',
      distanceKm: 2.0,
      seenAt: new Date('2026-12-01T08:00:00Z'),
      countsForAr: true,
      respondedAt: new Date('2026-12-01T08:01:00Z'),
      createdAt: new Date('2026-12-01T08:00:00Z'),
    },
    {
      id: 'offer-dec',
      status: 'DECLINED',
      distanceKm: 2.0,
      seenAt: new Date('2026-12-01T08:00:00Z'),
      countsForAr: true,
      respondedAt: new Date('2026-12-01T08:02:00Z'),
      createdAt: new Date('2026-12-01T08:00:00Z'),
    },
    {
      id: 'offer-exp-far',
      status: 'EXPIRED',
      distanceKm: 20.0,
      seenAt: new Date('2026-12-01T08:00:00Z'),
      countsForAr: true,
      respondedAt: null,
      createdAt: new Date('2026-12-01T08:00:00Z'),
    },
  ],
};

function buildService(d: any) {
  const db: any = {
    driver: { findUnique: jest.fn().mockResolvedValue(d) },
  };
  return new DriversService(db, {} as any, {} as any);
}

describe('Phase 4b — trust score correctness', () => {
  it('vendor-initiated cancellations do not count against completion rate', async () => {
    const svc = buildService(driver);
    const dto: any = await svc.getTrustScoreBreakdown('user-1');

    // effectiveCompleted = max(totalTrips=10, completedInWindow=1) = 10
    // driver-cancelled = 1 → totalRecorded = 11 → 10/11 ≈ 90.9%
    // The vendor-cancelled trip is excluded entirely.
    expect(dto.metrics.completionRate.percentage).toBe(91);
    expect(dto.metrics.completionRate.description).toContain('1 cancelled');
  });

  it('score history shows real point deltas only', async () => {
    const svc = buildService(driver);
    const dto: any = await svc.getTrustScoreBreakdown('user-1');
    const history = dto.scoreHistory as any[];

    const byTitle = (t: string) => history.find((h) => h.title === t);

    // Driver-initiated cancel → real -5.0 penalty.
    expect(byTitle('Trip Cancelled by Driver')).toMatchObject({
      delta: '-5.0 pts',
      type: 'PENALTY',
    });

    // Vendor-initiated cancel → neutral INFO, no points.
    const vendorCancel = history.find((h) => h.title.includes('Cancelled by VENDOR'));
    expect(vendorCancel).toMatchObject({ delta: 'No change', type: 'INFO' });

    // Offer accept → real +0.25 reward.
    expect(byTitle('Dispatch Offer Accepted')).toMatchObject({
      delta: '+0.25 pts',
      type: 'BONUS',
    });

    // Nearby counted decline → real -1.5 penalty.
    expect(byTitle('Nearby Dispatch Offer Declined')).toMatchObject({
      delta: '-1.5 pts',
      type: 'PENALTY',
    });

    // Far expiry → not penalized → INFO.
    expect(byTitle('Dispatch Offer Expired')).toMatchObject({
      delta: 'No change',
      type: 'INFO',
    });

    // Reviews → rating pillar only, no fake point deltas.
    expect(byTitle('5-Star Passenger Feedback ("Great driver")')).toMatchObject({
      delta: 'Rating',
      type: 'INFO',
    });

    // Completed trip → real +0.5.
    expect(history.some((h) => h.delta === '+0.5 pts' && h.type === 'TRIP_COMPLETE')).toBe(true);
  });
});
