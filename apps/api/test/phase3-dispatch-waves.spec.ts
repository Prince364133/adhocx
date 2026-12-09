import 'reflect-metadata';
import { RequirementsService } from '../src/modules/requirements/requirements.service';

const baseRequirement = {
  id: '11111111-1111-1111-1111-111111111111',
  vendorId: 'vendor-1',
  fulfillmentMode: 'DIRECT_DISPATCH',
  vehicleType: 'SEDAN',
  quantity: 1,
  assignedQuantity: 0,
  pickupLat: 17.385,
  pickupLng: 78.4867,
  pickupAddress: 'Hitec City, Hyderabad',
  dropLat: 17.44,
  dropLng: 78.39,
  dropAddress: 'Madhapur, Hyderabad',
  reportingTime: new Date('2026-12-10T10:00:00Z'),
  ratePerVehicle: 500,
  totalAmount: 500,
  status: 'NO_DRIVER_AVAILABLE',
  dispatchWaves: 3,
  notes: null,
  createdAt: new Date('2026-12-09T10:00:00Z'),
  updatedAt: new Date('2026-12-09T11:00:00Z'),
  offers: [
    {
      id: 'offer-1',
      requirementId: '11111111-1111-1111-1111-111111111111',
      driverId: 'driver-1',
      vehicleType: 'SEDAN',
      offeredRate: 450,
      status: 'EXPIRED',
      waveNumber: 1,
      expiresAt: new Date('2026-12-09T10:05:00Z'),
      respondedAt: null,
      createdAt: new Date('2026-12-09T10:00:30Z'),
      driver: {
        fullName: 'Driver One',
        phone: '999',
        averageRating: 4.8,
        trustScore: 96,
        vehicleType: 'SEDAN',
        vehicleModel: 'Swift Dzire',
        vehiclePlate: 'TS09AB1234',
        vehicles: [],
        user: { fullName: 'Driver One', phone: '999' },
      },
    },
    {
      id: 'offer-2',
      requirementId: '11111111-1111-1111-1111-111111111111',
      driverId: 'driver-2',
      vehicleType: 'SEDAN',
      offeredRate: 460,
      status: 'DECLINED',
      waveNumber: 3,
      expiresAt: new Date('2026-12-09T10:20:00Z'),
      respondedAt: new Date('2026-12-09T10:15:00Z'),
      createdAt: new Date('2026-12-09T10:15:30Z'),
      driver: {
        fullName: 'Driver Two',
        phone: '998',
        averageRating: 4.7,
        trustScore: 92,
        vehicleType: 'SEDAN',
        vehicleModel: 'Ertiga',
        vehiclePlate: 'TS10CD5678',
        vehicles: [],
        user: { fullName: 'Driver Two', phone: '998' },
      },
    },
  ],
  assignments: [],
  dispatchWaveLogs: [
    {
      waveNumber: 1,
      radiusKm: 2,
      candidatesFound: 3,
      offersSent: 1,
      outcome: 'OFFERS_SENT',
      dispatchedAt: new Date('2026-12-09T10:00:30Z'),
      completedAt: null,
    },
    {
      waveNumber: 2,
      radiusKm: 5,
      candidatesFound: 0,
      offersSent: 0,
      outcome: 'NO_SUPPLY',
      dispatchedAt: new Date('2026-12-09T10:06:00Z'),
      completedAt: new Date('2026-12-09T10:06:00Z'),
    },
    {
      waveNumber: 3,
      radiusKm: 10,
      candidatesFound: 2,
      offersSent: 1,
      outcome: 'OFFERS_SENT',
      dispatchedAt: new Date('2026-12-09T10:15:30Z'),
      completedAt: null,
    },
  ],
  pricingSnapshot: null,
  zonalQuote: null,
};

function buildService(requirement: any) {
  const db: any = {
    vendor: {
      findUnique: jest.fn().mockResolvedValue({ id: 'vendor-1', userId: 'user-1' }),
    },
    requirement: {
      findUnique: jest.fn().mockResolvedValue(requirement),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const service = new RequirementsService(db, {} as any, {} as any, {} as any, {} as any);
  return { service, db };
}

describe('Phase 3 — dispatch wave visibility in requirement detail', () => {
  it('returns every dispatch wave log, not just the latest wave', async () => {
    const { service } = buildService(baseRequirement);
    const dto: any = await service.getRequirementDetails('11111111-1111-1111-1111-111111111111', 'user-1', 'VENDOR');

    expect(dto.dispatchWaves).toBe(3);
    expect(dto.waveLogs).toHaveLength(3);
    expect(dto.waveLogs.map((w: any) => w.waveNumber)).toEqual([1, 2, 3]);
    expect(dto.waveLogs[1]).toMatchObject({
      radiusKm: 5,
      candidatesFound: 0,
      offersSent: 0,
      outcome: 'NO_SUPPLY',
    });
    expect(dto.waveLogs[0].dispatchedAt).toBe('2026-12-09T10:00:30.000Z');
  });

  it('exposes waveNumber on each offer so the UI can group by wave', async () => {
    const { service } = buildService(baseRequirement);
    const dto: any = await service.getRequirementDetails('11111111-1111-1111-1111-111111111111', 'user-1', 'VENDOR');

    expect(dto.offers).toHaveLength(2);
    expect(dto.offers[0].waveNumber).toBe(1);
    expect(dto.offers[1].waveNumber).toBe(3);
  });

  it('returns an empty waveLogs array when no waves were recorded', async () => {
    const { service } = buildService({ ...baseRequirement, dispatchWaveLogs: [], dispatchWaves: 0 });
    const dto: any = await service.getRequirementDetails('11111111-1111-1111-1111-111111111111', 'user-1', 'VENDOR');

    expect(dto.waveLogs).toEqual([]);
    expect(dto.dispatchWaves).toBe(0);
  });
});
