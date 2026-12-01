import { ReviewsService } from '../src/modules/reviews/reviews.service';

describe('ReviewsService', () => {
  it('keeps corporate feedback in the driver rating aggregate', async () => {
    const tx = {
      review: {
        create: jest.fn().mockResolvedValue({
          id: 'review-1',
          tripId: 'trip-1',
          reviewerId: 'vendor-user',
          revieweeId: 'driver-user',
          driverId: 'driver-1',
          rating: 5,
          feedback: 'Good trip',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          reviewer: { fullName: 'Vendor' },
          reviewee: { fullName: 'Driver' },
        }),
        findMany: jest.fn().mockResolvedValue([{ rating: 5 }, { rating: 3 }]),
      },
      corporateTripFeedback: {
        findMany: jest.fn().mockResolvedValue([{ rating: 4 }]),
      },
      driver: {
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const db = {
      trip: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'trip-1',
          status: 'COMPLETED',
          driverId: 'driver-1',
          vendor: { userId: 'vendor-user' },
          driver: { userId: 'driver-user' },
        }),
      },
      review: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const notifications = { emitEvent: jest.fn() };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new ReviewsService(db as never, notifications as never, audit as never);

    await service.createReview('vendor-user', {
      tripId: 'trip-1',
      rating: 5,
      feedback: 'Good trip',
    });

    expect(tx.driver.update).toHaveBeenCalledWith({
      where: { id: 'driver-1' },
      data: { averageRating: 4, ratingCount: 3 },
    });
  });
});
