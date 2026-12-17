import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../database/database.service';
import { AppVersionQueryDto, AppVersionResponseDto } from './dto/app-version.dto';

@Injectable()
export class AppUpdateService {
  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly db?: DatabaseService,
  ) {}

  async getVersionInfo(query?: AppVersionQueryDto): Promise<AppVersionResponseDto> {
    const rawPlat = String(query?.platform || '').trim().toUpperCase();
    const isVendorPlatform =
      rawPlat === 'ANDROID_VENDOR' ||
      rawPlat === 'IOS_VENDOR' ||
      rawPlat === 'WEB_VENDOR';

    let dbConfig: any = null;
    try {
      const client = this.db as any;
      if (client?.appVersionConfig) {
        const candidatePlatforms = isVendorPlatform
          ? [rawPlat]
          : rawPlat === 'ANDROID'
            ? ['ANDROID_DRIVER', 'ANDROID']
            : rawPlat
              ? [rawPlat]
              : [];
        if (candidatePlatforms.length > 0) {
          dbConfig = await client.appVersionConfig.findFirst({
            where: { isActive: true, platform: { in: candidatePlatforms } },
            orderBy: { updatedAt: 'desc' },
          });
        }
        if (!dbConfig && !isVendorPlatform) {
          dbConfig = await client.appVersionConfig.findFirst({
            where: { isActive: true, platform: { notIn: ['ANDROID_VENDOR', 'IOS_VENDOR', 'WEB_VENDOR'] } },
            orderBy: { updatedAt: 'desc' },
          });
        }
      }
    } catch (_) {
      dbConfig = null;
    }

    const latestVersion = isVendorPlatform
      ? dbConfig?.latestVersionName ||
        this.configService.get<string>('VENDOR_LATEST_VERSION_NAME') ||
        process.env.VENDOR_LATEST_VERSION_NAME ||
        '1.0.0'
      : dbConfig?.latestVersionName ||
        this.configService.get<string>('MOBILE_LATEST_VERSION_NAME') ||
        process.env.MOBILE_LATEST_VERSION_NAME ||
        '1.0.45';

    const latestVersionCode = isVendorPlatform
      ? dbConfig?.latestVersionCode ??
        parseInt(
          this.configService.get<string>('VENDOR_LATEST_VERSION_CODE') ||
            process.env.VENDOR_LATEST_VERSION_CODE ||
            '1',
          10,
        )
      : dbConfig?.latestVersionCode ??
        parseInt(
          this.configService.get<string>('MOBILE_LATEST_VERSION_CODE') ||
            process.env.MOBILE_LATEST_VERSION_CODE ||
            '52',
          10,
        );

    const minSupportedVersionCode = isVendorPlatform
      ? dbConfig?.minSupportedVersionCode ??
        parseInt(
          this.configService.get<string>('VENDOR_MIN_VERSION_CODE') ||
            process.env.VENDOR_MIN_VERSION_CODE ||
            '1',
          10,
        )
      : dbConfig?.minSupportedVersionCode ??
        parseInt(
          this.configService.get<string>('MOBILE_MIN_VERSION_CODE') ||
            process.env.MOBILE_MIN_VERSION_CODE ||
            '25',
          10,
        );

    const forceUpdateConfig = isVendorPlatform
      ? typeof dbConfig?.forceUpdate === 'boolean'
        ? dbConfig.forceUpdate
        : this.configService.get<string>('VENDOR_FORCE_UPDATE') === 'true' ||
          process.env.VENDOR_FORCE_UPDATE === 'true'
      : typeof dbConfig?.forceUpdate === 'boolean'
        ? dbConfig.forceUpdate
        : this.configService.get<string>('MOBILE_FORCE_UPDATE') === 'true' ||
          process.env.MOBILE_FORCE_UPDATE === 'true';

    const playStoreUrl = isVendorPlatform
      ? dbConfig?.playStoreUrl ||
        this.configService.get<string>('VENDOR_PLAY_STORE_URL') ||
        process.env.VENDOR_PLAY_STORE_URL ||
        'market://details?id=com.adhocx.vendor'
      : dbConfig?.playStoreUrl ||
        this.configService.get<string>('MOBILE_PLAY_STORE_URL') ||
        process.env.MOBILE_PLAY_STORE_URL ||
        'market://details?id=com.adhocx.app';

    const webFallbackUrl = isVendorPlatform
      ? this.configService.get<string>('VENDOR_WEB_FALLBACK_URL') ||
        process.env.VENDOR_WEB_FALLBACK_URL ||
        'https://play.google.com/store/apps/details?id=com.adhocx.vendor'
      : this.configService.get<string>('MOBILE_WEB_FALLBACK_URL') ||
        process.env.MOBILE_WEB_FALLBACK_URL ||
        'https://play.google.com/store/apps/details?id=com.adhocx.app';

    const apkUrl = isVendorPlatform
      ? dbConfig?.apkUrl ||
        this.configService.get<string>('VENDOR_APK_URL') ||
        process.env.VENDOR_APK_URL ||
        'https://pub-6b0e7f5bbf684bc7aa7bb5f04e679bf7.r2.dev/releases/adhocx-vendor-latest.apk'
      : dbConfig?.apkUrl ||
        this.configService.get<string>('MOBILE_APK_URL') ||
        process.env.MOBILE_APK_URL ||
        'https://pub-6b0e7f5bbf684bc7aa7bb5f04e679bf7.r2.dev/releases/adhocx-release-latest.apk';

    const clientVersionCode = query?.current_version_code;
    const hasUpdate =
      clientVersionCode != null && !isNaN(clientVersionCode)
        ? clientVersionCode < latestVersionCode
        : false;

    const forceUpdate =
      forceUpdateConfig ||
      (clientVersionCode != null && !isNaN(clientVersionCode)
        ? clientVersionCode < minSupportedVersionCode
        : false);

    return {
      latestVersion,
      latestVersionCode,
      minSupportedVersionCode,
      hasUpdate,
      forceUpdate,
      title: isVendorPlatform ? 'AdhocX Vendor Update Available' : 'AdhocX Update Available',
      message: isVendorPlatform
        ? `A new version of AdhocX Vendor (${latestVersion}) is available on Google Play.`
        : `A new version of AdhocX Driver (${latestVersion}) is available on Google Play.`,
      releaseNotes:
        Array.isArray(dbConfig?.releaseNotes) && dbConfig.releaseNotes.length > 0
          ? dbConfig.releaseNotes
          : isVendorPlatform
            ? [
                'Dedicated AdhocX Vendor app for corporate bookings & fleet sourcing',
                'Live dispatch wave tracking and trip assignment updates',
                'Saved fleet templates and multi-cab cart management',
              ]
            : [
                'Floating Assistive Driver HUD & Incoming Dispatch Alert Overlay',
                'Continuous attention sound & vibration patterns for incoming bookings',
                'Direct Google Maps turn-by-turn navigation shortcut',
                'Official Google Play App Signing key security synchronization',
                'Optimized GPS location tracking & fleet dispatch matching',
              ],
      playStoreUrl,
      webFallbackUrl,
      apkUrl,
      publishedAt: (dbConfig?.updatedAt ? new Date(dbConfig.updatedAt) : new Date()).toISOString(),
    };
  }
}
