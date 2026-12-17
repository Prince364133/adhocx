import { ConfigService } from '@nestjs/config';
import { AppUpdateService } from './app-update.service';

describe('AppUpdateService', () => {
  const mockConfig = (overrides: Record<string, string> = {}) =>
    ({
      get: jest.fn((key: string) => overrides[key]),
    }) as unknown as ConfigService;

  it('returns Vendor defaults and com.adhocx.vendor for ANDROID_VENDOR without forcing update on v1.0.0+1', async () => {
    const service = new AppUpdateService(mockConfig());
    const result = await service.getVersionInfo({
      platform: 'android_vendor',
      current_version_code: 1,
      current_version_name: '1.0.0',
    });

    expect(result.latestVersion).toBe('1.0.0');
    expect(result.latestVersionCode).toBe(1);
    expect(result.minSupportedVersionCode).toBe(1);
    expect(result.hasUpdate).toBe(false);
    expect(result.forceUpdate).toBe(false);
    expect(result.title).toBe('AdhocX Vendor Update Available');
    expect(result.playStoreUrl).toBe('market://details?id=com.adhocx.vendor');
    expect(result.webFallbackUrl).toBe(
      'https://play.google.com/store/apps/details?id=com.adhocx.vendor',
    );
  });

  it('preserves Driver defaults and com.adhocx.app for ANDROID platform', async () => {
    const service = new AppUpdateService(mockConfig());
    const result = await service.getVersionInfo({
      platform: 'android',
      current_version_code: 68,
      current_version_name: '1.0.61',
    });

    expect(result.playStoreUrl).toBe('market://details?id=com.adhocx.app');
    expect(result.message).toContain('AdhocX Driver');
    expect(result.hasUpdate).toBe(false);
    expect(result.forceUpdate).toBe(false);
  });
});
