import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { DriverAvailability, OfferStatus } from '@adhocx/contracts';
import { DatabaseService } from '../../../../database/database.service';
import { recordDriverAvailabilityChange } from '../../../../common/utils/telemetry-safe.util';
import { resolveFleetDriverShiftState } from '../../../../common/utils/fleet-shift.helper';
import { LocationsService } from '../../../../modules/locations/locations.service';
import { NotificationsService } from '../../../../modules/notifications/notifications.service';

const POLL_INTERVAL_MS = 30_000;

@Injectable()
export class FleetShiftsSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FleetShiftsSchedulerService.name);
  private poller?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly locations?: LocationsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.poller = setInterval(() => {
      void this.reconcileShifts();
    }, POLL_INTERVAL_MS);
    this.poller.unref?.();
  }

  onModuleDestroy() {
    if (this.poller) {
      clearInterval(this.poller);
      this.poller = undefined;
    }
  }

  async reconcileShifts(now = new Date()): Promise<{ completedCount: number; offlinedDrivers: number }> {
    if (this.running) return { completedCount: 0, offlinedDrivers: 0 };
    this.running = true;

    let completedCount = 0;
    let offlinedDrivers = 0;

    try {
      const expiredShifts = await this.db.fleetShift.findMany({
        where: {
          status: { in: ['SCHEDULED', 'ACTIVE'] as any },
          shiftEnd: { lte: now },
        },
        include: {
          driver: {
            select: {
              id: true,
              userId: true,
              fleetId: true,
              fullName: true,
              availabilityStatus: true,
            },
          },
          vehicle: { select: { id: true, registrationNumber: true } },
        },
        take: 100,
      });

      for (const shift of expiredShifts) {
        try {
          await this.db.fleetShift.updateMany({
            where: { id: shift.id, status: { in: ['SCHEDULED', 'ACTIVE'] as any } },
            data: {
              status: 'COMPLETED' as any,
              actualEndedAt: now,
              endedReason: 'SHIFT_WINDOW_ENDED',
            },
          });
          completedCount += 1;

          const driver = shift.driver;
          if (!driver || driver.availabilityStatus !== DriverAvailability.AVAILABLE) {
            continue;
          }

          // Never force offline if driver has another back-to-back active shift now
          const nextState = await resolveFleetDriverShiftState(this.db, driver, now);
          if (nextState.canGoOnlineNow) {
            continue;
          }

          // Safety guard: never disrupt an active ride
          const activeTripCount = await this.db.trip.count({
            where: {
              driverId: driver.id,
              status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] as any },
            },
          });
          if (activeTripCount > 0) {
            continue;
          }

          await this.db.$transaction(async (tx) => {
            await tx.driver.updateMany({
              where: { id: driver.id, availabilityStatus: DriverAvailability.AVAILABLE },
              data: { availabilityStatus: DriverAvailability.OFFLINE },
            });
            await tx.offer.updateMany({
              where: { driverId: driver.id, status: OfferStatus.SENT },
              data: { status: OfferStatus.CANCELLED },
            });
            await tx.fleetShift.update({
              where: { id: shift.id },
              data: { autoOfflinedAt: now },
            });
          });

          await this.locations?.removeDriverFromAvailable(driver.id).catch(() => undefined);
          await recordDriverAvailabilityChange(this.db, this.logger, {
            driverId: driver.id,
            previousStatus: DriverAvailability.AVAILABLE,
            newStatus: DriverAvailability.OFFLINE,
            source: 'SHIFT_AUTO_ENDED',
          }).catch(() => undefined);

          if ((this.db as any).fleetNotification?.create) {
            await (this.db as any).fleetNotification
              .create({
                data: {
                  fleetId: shift.fleetId,
                  eventType: 'SHIFT_AUTO_COMPLETED',
                  title: 'Shift Ended — Driver Offlined',
                  message: `Shift "${shift.title}" (${shift.vehicle?.registrationNumber || 'vehicle'}) ended and ${driver.fullName} was moved OFFLINE.`,
                  entityType: 'SHIFT',
                  entityId: shift.id,
                  actionUrl: '/shifts',
                },
              })
              .catch(() => null);
          }

          if (driver.userId) {
            if ((this.notifications as any)?.emitEvent) {
              (this.notifications as any).emitEvent(`user:${driver.userId}`, 'SHIFT_ENDED', {
                shiftId: shift.id,
                reason: 'SHIFT_WINDOW_ENDED',
              });
            }
            if ((this.notifications as any)?.sendToUser) {
              await (this.notifications as any)
                .sendToUser(driver.userId, {
                  title: 'Shift Window Ended',
                  body: `Your shift "${shift.title}" has ended and your status is now Offline.`,
                  data: { type: 'SHIFT_ENDED', shiftId: shift.id },
                })
                .catch(() => undefined);
            }
          }

          offlinedDrivers += 1;
        } catch (err: any) {
          this.logger.warn(`Failed reconciling expired shift ${shift.id}: ${err?.message || err}`);
        }
      }
    } catch (err: any) {
      this.logger.warn(`Fleet shift reconciliation tick failed: ${err?.message || err}`);
    } finally {
      this.running = false;
    }

    return { completedCount, offlinedDrivers };
  }
}
