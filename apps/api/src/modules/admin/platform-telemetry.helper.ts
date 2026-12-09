import { BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';

function isSchemaMissingError(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'P2021' ||
    code === 'P2022' ||
    msg.includes('does not exist') ||
    msg.includes('unknown field')
  );
}

export async function getUser360Telemetry(db: DatabaseService, userId: string) {
  const client = db as any;

  const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (isSchemaMissingError(err)) return fallback;
      return fallback;
    }
  };

  const [
    devices,
    notifTotal,
    notifRead,
    notifClicked,
    couponsRedeemed,
    disputes,
    loginAttempts,
  ] = await Promise.all([
    safe(
      () =>
        client.deviceToken?.findMany({
          where: { userId },
          orderBy: { lastActiveAt: 'desc' },
          take: 20,
          select: {
            id: true,
            platform: true,
            deviceModel: true,
            appVersion: true,
            isActive: true,
            lastActiveAt: true,
            createdAt: true,
          },
        }) ?? Promise.resolve([]),
      [],
    ),
    safe(() => db.notification.count({ where: { userId } }), 0),
    safe(() => db.notification.count({ where: { userId, isRead: true } }), 0),
    safe(
      () =>
        client.notification?.count({ where: { userId, isClicked: true } }) ??
        Promise.resolve(0),
      0,
    ),
    safe(
      () =>
        client.couponRedemption?.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: {
            coupon: { select: { code: true, description: true } },
          },
        }) ?? Promise.resolve([]),
      [],
    ),
    safe(
      () =>
        client.dispute?.findMany({
          where: { OR: [{ reporterId: userId }, { accusedId: userId }] },
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: {
            id: true,
            category: true,
            status: true,
            reporterId: true,
            accusedId: true,
            description: true,
            createdAt: true,
          },
        }) ?? Promise.resolve([]),
      [],
    ),
    safe(
      () =>
        client.loginAttempt?.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: {
            id: true,
            channel: true,
            success: true,
            failureReason: true,
            ipAddress: true,
            createdAt: true,
          },
        }) ?? Promise.resolve([]),
      [],
    ),
  ]);

  const filedCount = (disputes as any[]).filter((d) => d.reporterId === userId).length;
  const againstCount = (disputes as any[]).filter((d) => d.accusedId === userId).length;

  return {
    devices: (devices as any[]).map((d) => ({
      id: d.id,
      platform: d.platform,
      deviceModel: d.deviceModel || null,
      appVersion: d.appVersion || null,
      isActive: Boolean(d.isActive),
      lastActiveAt: d.lastActiveAt ? new Date(d.lastActiveAt).toISOString() : null,
    })),
    notificationStats: {
      total: Number(notifTotal || 0),
      read: Number(notifRead || 0),
      clicked: Number(notifClicked || 0),
      unread: Math.max(0, Number(notifTotal || 0) - Number(notifRead || 0)),
    },
    couponsRedeemed: (couponsRedeemed as any[]).map((c) => ({
      id: c.id,
      code: c.coupon?.code || c.couponId,
      description: c.coupon?.description || null,
      discountAmount: Number(c.discountAmount || 0),
      redeemedAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
    })),
    disputesSummary: {
      filedCount,
      againstCount,
      recent: (disputes as any[]).map((d) => ({
        id: d.id,
        category: d.category,
        status: d.status,
        role: d.reporterId === userId ? 'REPORTER' : 'ACCUSED',
        description: d.description,
        createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
      })),
    },
    recentLoginAttempts: (loginAttempts as any[]).map((l) => ({
      id: l.id,
      channel: l.channel,
      success: Boolean(l.success),
      failureReason: l.failureReason || null,
      ipAddress: l.ipAddress || null,
      createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : null,
    })),
  };
}

export async function listAppVersionConfigs(db: DatabaseService) {
  const client = db as any;
  try {
    const configs = client.appVersionConfig
      ? await client.appVersionConfig.findMany({
          orderBy: { updatedAt: 'desc' },
        })
      : [];
    return {
      configs: configs.map((c: any) => ({
        id: c.id,
        platform: c.platform,
        latestVersionName: c.latestVersionName,
        latestVersionCode: c.latestVersionCode,
        minSupportedVersionCode: c.minSupportedVersionCode,
        forceUpdate: Boolean(c.forceUpdate),
        releaseNotes: Array.isArray(c.releaseNotes) ? c.releaseNotes : [],
        apkUrl: c.apkUrl || null,
        playStoreUrl: c.playStoreUrl || null,
        isActive: Boolean(c.isActive),
        updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
      })),
      envFallback: {
        latestVersionName: process.env.MOBILE_LATEST_VERSION_NAME || '1.0.45',
        latestVersionCode: parseInt(process.env.MOBILE_LATEST_VERSION_CODE || '52', 10),
        minSupportedVersionCode: parseInt(process.env.MOBILE_MIN_VERSION_CODE || '25', 10),
        forceUpdate: process.env.MOBILE_FORCE_UPDATE === 'true',
      },
    };
  } catch (err) {
    if (isSchemaMissingError(err)) {
      return {
        configs: [],
        envFallback: {
          latestVersionName: process.env.MOBILE_LATEST_VERSION_NAME || '1.0.45',
          latestVersionCode: parseInt(process.env.MOBILE_LATEST_VERSION_CODE || '52', 10),
          minSupportedVersionCode: parseInt(process.env.MOBILE_MIN_VERSION_CODE || '25', 10),
          forceUpdate: process.env.MOBILE_FORCE_UPDATE === 'true',
        },
      };
    }
    throw err;
  }
}

export async function upsertAppVersionConfig(
  db: DatabaseService,
  audit: AuditService,
  adminId: string,
  dto: {
    platform: string;
    latestVersionName: string;
    latestVersionCode: number;
    minSupportedVersionCode: number;
    forceUpdate?: boolean;
    releaseNotes?: string[];
    apkUrl?: string;
    playStoreUrl?: string;
    isActive?: boolean;
  },
) {
  const platform = String(dto.platform || '').trim().toUpperCase();
  if (!platform) {
    throw new BadRequestException('platform is required (e.g. ANDROID_DRIVER, ANDROID_VENDOR, IOS)');
  }
  if (!dto.latestVersionName?.trim()) {
    throw new BadRequestException('latestVersionName is required');
  }
  const latestCode = Number(dto.latestVersionCode);
  const minCode = Number(dto.minSupportedVersionCode);
  if (!Number.isFinite(latestCode) || latestCode < 1 || !Number.isFinite(minCode) || minCode < 1) {
    throw new BadRequestException('Version codes must be positive integers');
  }

  const client = db as any;
  const existing = await client.appVersionConfig.findUnique({ where: { platform } });

  const data = {
    latestVersionName: dto.latestVersionName.trim(),
    latestVersionCode: latestCode,
    minSupportedVersionCode: minCode,
    forceUpdate: Boolean(dto.forceUpdate),
    releaseNotes: Array.isArray(dto.releaseNotes) ? dto.releaseNotes : [],
    apkUrl: dto.apkUrl?.trim() || null,
    playStoreUrl: dto.playStoreUrl?.trim() || null,
    isActive: dto.isActive !== undefined ? Boolean(dto.isActive) : true,
    updatedByUserId: adminId,
  };

  const saved = existing
    ? await client.appVersionConfig.update({ where: { platform }, data })
    : await client.appVersionConfig.create({ data: { platform, ...data } });

  await audit.log({
    userId: adminId,
    actorRole: 'ADMIN',
    action: existing ? 'APP_VERSION_CONFIG_UPDATED' : 'APP_VERSION_CONFIG_CREATED',
    entityType: 'APP_VERSION_CONFIG',
    entityId: saved.id,
    beforeState: existing ? { ...existing } : undefined,
    afterState: { ...saved },
    metadata: { platform },
  });

  return saved;
}

export async function listTripSosAlerts(
  db: DatabaseService,
  status?: string,
  limit = 100,
) {
  const client = db as any;
  const take = Math.min(Math.max(Number(limit || 100), 1), 250);
  const where: any = {};
  if (status && status !== 'ALL') {
    where.status = status;
  }

  try {
    const rows = client.tripSosAlert
      ? await client.tripSosAlert.findMany({
          where,
          take,
          orderBy: { createdAt: 'desc' },
          include: {
            trip: {
              include: {
                driver: {
                  select: {
                    id: true,
                    fullName: true,
                    phone: true,
                    vehiclePlate: true,
                    vehicleModel: true,
                  },
                },
                requirement: {
                  select: {
                    id: true,
                    pickupAddress: true,
                    dropAddress: true,
                    vendor: {
                      select: { id: true, organizationName: true, fullName: true, phone: true },
                    },
                  },
                },
              },
            },
          },
        })
      : [];

    return (rows as any[]).map((r) => ({
      id: r.id,
      tripId: r.tripId,
      triggeredByUserId: r.triggeredByUserId,
      triggeredByRole: r.triggeredByRole,
      latitude: r.latitude != null ? Number(r.latitude) : null,
      longitude: r.longitude != null ? Number(r.longitude) : null,
      status: r.status,
      acknowledgedAt: r.acknowledgedAt ? new Date(r.acknowledgedAt).toISOString() : null,
      acknowledgedById: r.acknowledgedById || null,
      resolvedAt: r.resolvedAt ? new Date(r.resolvedAt).toISOString() : null,
      resolvedById: r.resolvedById || null,
      notes: r.notes || null,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
      driver: r.trip?.driver || null,
      vendor: r.trip?.requirement?.vendor || null,
      pickupAddress: r.trip?.requirement?.pickupAddress || null,
      dropAddress: r.trip?.requirement?.dropAddress || null,
      tripStatus: r.trip?.status || null,
    }));
  } catch (err) {
    if (isSchemaMissingError(err)) return [];
    throw err;
  }
}

export async function acknowledgeTripSosAlert(
  db: DatabaseService,
  audit: AuditService,
  id: string,
  adminId: string,
  notes?: string,
) {
  const client = db as any;
  const existing = await client.tripSosAlert?.findUnique({ where: { id } });
  if (!existing) {
    throw new BadRequestException(`Trip SOS Alert ${id} not found`);
  }
  const updated = await client.tripSosAlert.update({
    where: { id },
    data: {
      status: 'ACKNOWLEDGED',
      acknowledgedAt: existing.acknowledgedAt || new Date(),
      acknowledgedById: adminId,
      ...(notes?.trim() ? { notes: notes.trim() } : {}),
    },
  });
  await audit.log({
    userId: adminId,
    actorRole: 'ADMIN',
    action: 'TRIP_SOS_ACKNOWLEDGED',
    entityType: 'TRIP_SOS_ALERT',
    entityId: id,
    beforeState: { status: existing.status },
    afterState: { status: updated.status },
    metadata: { tripId: existing.tripId, notes },
  });
  return updated;
}

export async function resolveTripSosAlert(
  db: DatabaseService,
  audit: AuditService,
  id: string,
  adminId: string,
  notes?: string,
  outcome: 'RESOLVED' | 'FALSE_ALARM' = 'RESOLVED',
) {
  const client = db as any;
  const existing = await client.tripSosAlert?.findUnique({ where: { id } });
  if (!existing) {
    throw new BadRequestException(`Trip SOS Alert ${id} not found`);
  }
  const nextStatus = outcome === 'FALSE_ALARM' ? 'FALSE_ALARM' : 'RESOLVED';
  const updated = await client.tripSosAlert.update({
    where: { id },
    data: {
      status: nextStatus,
      resolvedAt: new Date(),
      resolvedById: adminId,
      ...(notes?.trim() ? { notes: notes.trim() } : {}),
    },
  });
  await audit.log({
    userId: adminId,
    actorRole: 'ADMIN',
    action: 'TRIP_SOS_RESOLVED',
    entityType: 'TRIP_SOS_ALERT',
    entityId: id,
    beforeState: { status: existing.status },
    afterState: { status: updated.status },
    metadata: { tripId: existing.tripId, outcome, notes },
  });
  return updated;
}

