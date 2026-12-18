import { describe, expect, it } from 'vitest';
import { effectivePortalCorporateRole, roleHas } from './permissions';
import { isCorporateManagerRole, isPortalRole } from './session';

describe('corporate portal access roles', () => {
  it('recognizes MANAGER as the existing corporate manager role', () => {
    expect(isPortalRole('MANAGER')).toBe(true);
    expect(isCorporateManagerRole('MANAGER')).toBe(true);
    expect(effectivePortalCorporateRole('MANAGER')).toBe('TRANSPORT');
  });

  it('keeps Corporate Admin full access and limits Manager to manager permissions', () => {
    const adminRole = effectivePortalCorporateRole('CORPORATE_ADMIN');
    const managerRole = effectivePortalCorporateRole('CORPORATE_MANAGER');

    expect(roleHas(adminRole, 'bookings:read')).toBe(true);
    expect(roleHas(adminRole, 'tenant:write')).toBe(true);
    expect(roleHas(managerRole, 'bookings:read')).toBe(true);
    expect(roleHas(managerRole, 'tenant:write')).toBe(false);
  });
});
