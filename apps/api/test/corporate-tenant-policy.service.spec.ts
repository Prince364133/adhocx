import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_TENANT_POLICY,
  validateTenantPolicyValues,
} from '../src/domains/corporate/tenants/corporate-tenant-policy.service';

describe('corporate tenant route policy', () => {
  it('defaults to mixed-fleet planning with bounded route constraints', () => {
    expect(validateTenantPolicyValues({})).toMatchObject({
      defaultVehicleCategory: 'ALL',
      defaultCapacity: 6,
      officeRadiusKm: 50,
      maxRouteDistanceKm: 50,
      maxDetourRatio: 1.45,
      routingPreference: 'TRAFFIC_UNAWARE',
      avoidTolls: true,
      avoidHighways: false,
    });
    expect(DEFAULT_TENANT_POLICY.officeRadiusKm).toBe(50);
  });

  it('rejects invalid route limits and optimization options', () => {
    expect(() => validateTenantPolicyValues({ maxDetourRatio: 0.9 })).toThrow(BadRequestException);
    expect(() => validateTenantPolicyValues({ officeRadiusKm: 0 })).toThrow(BadRequestException);
    expect(() => validateTenantPolicyValues({ routingPreference: 'FASTEST' as never })).toThrow(BadRequestException);
    expect(() => validateTenantPolicyValues({ avoidTolls: 'yes' as never })).toThrow(BadRequestException);
  });
});
