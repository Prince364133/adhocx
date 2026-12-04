import { NotFoundException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { FleetDriversService } from '../src/domains/fleet/portal/drivers/fleet-drivers.service';
import { FleetTripsService } from '../src/domains/fleet/portal/trips/fleet-trips.service';
import { FleetExcelExportService } from '../src/domains/fleet/portal/export/fleet-excel-export.service';

describe('Fleet Driver Rejection Analytics, Documents, Trips & Excel Export', () => {
  it('computes daily & monthly rejection rates across On-Demand & Corporate offers and signs KYC documents', async () => {
    const mockDb: any = {
      driver: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'd1',
          fullName: 'Vikram Fleet',
          phone: '9876543210',
          verificationStatus: 'VERIFIED',
          availabilityStatus: 'ONLINE',
          vehiclePlate: 'TS09AB1234',
          vehicleType: 'SEDAN',
          vehicleModel: 'Dzire',
          fleetAssignedAt: new Date('2026-11-01T00:00:00Z'),
          averageRating: 4.9,
          ratingCount: 25,
          trustScore: 98.5,
          acceptanceRate: 60,
          acceptedOffers: 3,
          declinedOffers: 2,
          dlFrontUrl: 'kyc/d1/dl-front.jpg',
          rcDocUrl: 'https://cdn.example.com/rc.pdf',
          kycDocuments: {},
          user: { email: 'vikram@fleet.test' },
          vehicles: [
            {
              id: 'v1',
              registrationNumber: 'TS09AB1234',
              vehicleType: 'SEDAN',
              model: 'Dzire',
              rcNumber: 'RC123',
              verificationStatus: 'VERIFIED',
            },
          ],
          trips: [
            {
              id: 't1',
              status: 'COMPLETED',
              pickupAddress: 'HITEC City',
              dropAddress: 'RGIA Airport',
              totalDriverEarnings: 950,
              driverRate: 900,
              startedAt: new Date('2026-12-01T10:00:00Z'),
              completedAt: new Date('2026-12-01T11:00:00Z'),
              createdAt: new Date('2026-12-01T09:50:00Z'),
              pricingSnapshot: { distanceM: 32500 },
            },
          ],
          settlements: [],
        }),
      },
      corporateRoute: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      offer: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'o1',
            status: 'ACCEPTED',
            createdAt: new Date('2026-12-01T09:00:00Z'),
            respondedAt: new Date('2026-12-01T09:00:20Z'),
            requirement: { pickupAddress: 'A', dropAddress: 'B' },
            assignment: { trip: { id: 't1' } },
          },
          {
            id: 'o2',
            status: 'DECLINED',
            declineReason: 'DRIVER_PASSED',
            createdAt: new Date('2026-12-01T12:00:00Z'),
            respondedAt: new Date('2026-12-01T12:00:15Z'),
            requirement: { pickupAddress: 'C', dropAddress: 'D' },
          },
        ]),
      },
      corporateDriverOffer: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'co1',
            status: 'REJECTED',
            rejectReason: 'Too far',
            createdAt: new Date('2026-12-02T08:00:00Z'),
            respondedAt: new Date('2026-12-02T08:00:30Z'),
            route: { id: 'r1', estDistanceMeters: 15000, office: { name: 'HQ' }, stops: [] },
          },
          {
            id: 'co2',
            status: 'ACCEPTED',
            createdAt: new Date('2026-12-02T09:00:00Z'),
            respondedAt: new Date('2026-12-02T09:00:10Z'),
            route: { id: 'r2', estDistanceMeters: 12000, office: { name: 'HQ' }, stops: [] },
          },
        ]),
      },
    };
    const mockStorage: any = {
      getDocumentAccessUrl: jest.fn(async (key: string) => `https://signed.example.com/${key}`),
    };

    const service = new FleetDriversService(mockDb, mockStorage);
    const detail = await service.getDriverDetail('fleet-1', 'd1');

    expect(detail.offerStats).toEqual({
      totalOffered: 4,
      accepted: 2,
      rejected: 2,
      expired: 0,
      pending: 0,
      rejectionRatePct: 50,
      acceptanceRatePct: 50,
    });
    expect(detail.dailyRejectionSeries).toHaveLength(2);
    expect(detail.dailyRejectionSeries![0]).toMatchObject({
      periodKey: '2026-12-01',
      offered: 2,
      accepted: 1,
      rejected: 1,
      rejectionRatePct: 50,
      earnings: 950,
    });
    expect(detail.monthlyRejectionSeries).toHaveLength(1);
    expect(detail.monthlyRejectionSeries![0]).toMatchObject({
      periodKey: '2026-12',
      offered: 4,
      rejected: 2,
      rejectionRatePct: 50,
    });
    expect(detail.documents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'dlFront',
          url: 'https://signed.example.com/kyc/d1/dl-front.jpg',
        }),
        expect.objectContaining({
          key: 'rcDoc',
          url: 'https://cdn.example.com/rc.pdf',
        }),
      ]),
    );
  });

  it('enforces fleet isolation on getTripDetail and exports styled Excel workbooks', async () => {
    const mockDb: any = {
      trip: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      corporateRoute: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    const tripsService = new FleetTripsService(mockDb);
    await expect(tripsService.getTripDetail('fleet-1', 'missing-trip')).rejects.toThrow(
      NotFoundException,
    );

    const mockDriversService: any = {
      getDriverDetail: jest.fn().mockResolvedValue({
        id: 'd1',
        fullName: 'Vikram Fleet',
        phone: '9876543210',
        verificationStatus: 'VERIFIED',
        availabilityStatus: 'ONLINE',
        tripsInPeriod: 1,
        earningsInPeriod: 950,
        offerStats: {
          totalOffered: 2,
          accepted: 1,
          rejected: 1,
          expired: 0,
          pending: 0,
          rejectionRatePct: 50,
          acceptanceRatePct: 50,
        },
        dailyRejectionSeries: [
          {
            periodKey: '2026-12-01',
            label: '12-01',
            offered: 2,
            accepted: 1,
            rejected: 1,
            expired: 0,
            rejectionRatePct: 50,
            acceptanceRatePct: 50,
            earnings: 950,
          },
        ],
        monthlyRejectionSeries: [
          {
            periodKey: '2026-12',
            label: '2026-12',
            offered: 2,
            accepted: 1,
            rejected: 1,
            expired: 0,
            rejectionRatePct: 50,
            acceptanceRatePct: 50,
            earnings: 950,
          },
        ],
        trips: [
          {
            id: 't1',
            source: 'ON_DEMAND',
            status: 'COMPLETED',
            pickupAddress: 'HITEC City',
            dropAddress: 'RGIA Airport',
            distanceKm: 32.5,
            earnings: 950,
          },
        ],
        offers: [],
        monthlyActivity: [],
        payouts: [],
      }),
    };

    const exporter = new FleetExcelExportService(mockDriversService, tripsService);
    const buf = await exporter.exportDriverWorkbook('fleet-1', 'd1', {});
    expect(Buffer.isBuffer(buf)).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      'Driver Summary',
      'Daily Analytics',
      'Monthly Analytics',
      'Trips & Earnings',
      'Offer Log',
    ]);
  }, 20000);

  it('persists declineReason on Offer in OffersService.declineOffer', async () => {
    const { OffersService } = await import('../src/modules/offers/offers.service');
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const baseOffer = {
      id: 'o1',
      driverId: 'd1',
      requirementId: 'req1',
      vehicleType: 'SEDAN',
      offeredRate: 500,
      status: 'SENT',
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      requirement: {
        id: 'req1',
        pickupLat: 12.97,
        pickupLng: 77.59,
        pickupAddress: 'Pickup',
        dropLat: 12.98,
        dropLng: 77.6,
        dropAddress: 'Drop',
        reportingTime: new Date(),
      },
    };
    const mockDb: any = {
      driver: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1', userId: 'u1', fleetId: 'f1' }),
      },
      offer: {
        findUnique: jest.fn().mockResolvedValue(baseOffer),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ ...baseOffer, status: 'DECLINED', declineReason: 'DRIVER_PASSED' }),
        updateMany,
      },
    };
    const service = new OffersService(
      mockDb,
      { emitEvent: jest.fn(), notifyOfferDeclined: jest.fn(), dispatchRequirement: jest.fn().mockResolvedValue(undefined) } as any,
      { sendPushNotification: jest.fn() } as any,
      { log: jest.fn() } as any,
    );
    const res = await service.declineOffer('u1', 'o1', 'DRIVER_PASSED');
    expect(res).toMatchObject({ status: 'DECLINED' });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'DECLINED',
          declineReason: 'DRIVER_PASSED',
        }),
      }),
    );
  });
});

