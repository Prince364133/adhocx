import { getFleetProfilePhotoUrl } from '../src/domains/fleet/fleet-profile-photo.util';

describe('getFleetProfilePhotoUrl', () => {
  it('reads the fleet photo URL from existing KYC JSON without a database column', () => {
    expect(getFleetProfilePhotoUrl({ profilePhotoUrl: ' https://cdn.example.com/fleet.png ' }))
      .toBe('https://cdn.example.com/fleet.png');
  });

  it('returns undefined for missing or malformed photo metadata', () => {
    expect(getFleetProfilePhotoUrl(null)).toBeUndefined();
    expect(getFleetProfilePhotoUrl([])).toBeUndefined();
    expect(getFleetProfilePhotoUrl({ profilePhotoUrl: '' })).toBeUndefined();
    expect(getFleetProfilePhotoUrl({ profilePhotoUrl: 42 })).toBeUndefined();
  });
});
