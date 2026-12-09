import { Logger } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

/**
 * Executes an additive Phase 2 telemetry/audit write without ever blocking
 * or failing the primary business transaction when a schema migration is pending.
 */
export async function runSafeTelemetry(
  logger: Logger,
  label: string,
  operation: () => Promise<unknown>,
): Promise<void> {
  try {
    await operation();
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'P2021' || code === 'P2022') {
      logger.debug(`[Telemetry] Skipped ${label} (pending migration ${code})`);
      return;
    }
    logger.warn(`[Telemetry] Failed ${label}: ${err?.message ?? err}`);
  }
}

/**
 * Appends a DriverAvailabilityLog transition and closes the previous open interval
 * with an accurate duration in seconds.
 */
export async function recordDriverAvailabilityChange(
  db: DatabaseService,
  logger: Logger,
  params: {
    driverId: string;
    previousStatus?: string | null;
    newStatus: string;
    source?: string;
    at?: Date;
  },
): Promise<void> {
  const prev = String(params.previousStatus || 'OFFLINE');
  const next = String(params.newStatus || 'OFFLINE');
  if (prev === next) return;

  const at = params.at ?? new Date();
  await runSafeTelemetry(logger, `DriverAvailabilityLog(${params.driverId})`, async () => {
    const client = db as any;
    if (!client.driverAvailabilityLog) return;

    const latest = await client.driverAvailabilityLog.findFirst({
      where: { driverId: params.driverId, endedAt: null },
      orderBy: { startedAt: 'desc' },
      select: { id: true, startedAt: true },
    });

    if (latest) {
      const durationSec = Math.max(
        0,
        Math.round((at.getTime() - new Date(latest.startedAt).getTime()) / 1000),
      );
      await client.driverAvailabilityLog.update({
        where: { id: latest.id },
        data: { endedAt: at, durationSec },
      });
    }

    await client.driverAvailabilityLog.create({
      data: {
        driverId: params.driverId,
        previousStatus: prev,
        newStatus: next,
        source: params.source || 'SYSTEM',
        startedAt: at,
      },
    });
  });
}
