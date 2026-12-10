import 'reflect-metadata';
import { sanitizeStopAddress } from '../src/common/utils/address.util';
import { RequirementsService } from '../src/modules/requirements/requirements.service';

describe('Phase 2 — notification address sanitization', () => {
  describe('sanitizeStopAddress', () => {
    it('replaces bare lat,lng coordinate strings with the fallback label', () => {
      expect(sanitizeStopAddress('17.3850, 78.4867', 'Pickup Location')).toBe(
        'Pickup Location',
      );
      expect(sanitizeStopAddress('-33.86,151.20', 'Drop Location')).toBe(
        'Drop Location',
      );
      expect(sanitizeStopAddress('  12.34 , -56.78  ', 'Pickup Location')).toBe(
        'Pickup Location',
      );
    });

    it('preserves real addresses and falls back on empty values', () => {
      expect(
        sanitizeStopAddress('Hitec City, Hyderabad', 'Pickup Location'),
      ).toBe('Hitec City, Hyderabad');
      expect(sanitizeStopAddress('', 'Pickup Location')).toBe('Pickup Location');
      expect(sanitizeStopAddress(null, 'Drop Location')).toBe('Drop Location');
      expect(sanitizeStopAddress(undefined, 'Drop Location')).toBe(
        'Drop Location',
      );
      // Non-coordinate numeric text is still a valid address fragment.
      expect(sanitizeStopAddress('Gate 2, Block A', 'Pickup Location')).toBe(
        'Gate 2, Block A',
      );
    });
  });

  describe('RequirementsService.mapToDto', () => {
    it('never emits raw coordinate strings as pickup/drop addresses', () => {
      const service = new RequirementsService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );

      const dto = (service as any).mapToDto({
        id: 'req-1',
        vendorId: 'vendor-1',
        fulfillmentMode: 'DIRECT_DISPATCH',
        vehicleType: 'SEDAN',
        quantity: 1,
        assignedQuantity: 0,
        pickupLat: 17.385,
        pickupLng: 78.4867,
        pickupAddress: '17.3850,78.4867',
        dropLat: 17.44,
        dropLng: 78.39,
        dropAddress: 'Hitec City, Hyderabad',
        reportingTime: new Date('2026-12-10T10:00:00Z'),
        totalAmount: 500,
        status: 'POSTED',
        createdAt: new Date('2026-12-09T10:00:00Z'),
        updatedAt: new Date('2026-12-09T10:00:00Z'),
      });

      expect(dto.pickupLocation.address).toBe('Pickup Location');
      expect(dto.dropLocation.address).toBe('Hitec City, Hyderabad');
      // Coordinates themselves remain available for navigation.
      expect(dto.pickupLocation.latitude).toBeCloseTo(17.385);
      expect(dto.pickupLocation.longitude).toBeCloseTo(78.4867);
    });
  });
});
