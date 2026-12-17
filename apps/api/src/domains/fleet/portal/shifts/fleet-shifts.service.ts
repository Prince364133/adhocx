import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  CreateBulkFleetShiftsDto,
  CreateFleetShiftDto,
  DriverAvailability,
  FleetShiftDto,
  FleetShiftStatus,
  OfferStatus,
  UpdateFleetShiftDto,
  VerificationStatus,
} from '@adhocx/contracts';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service';
import { recordDriverAvailabilityChange } from '../../../../common/utils/telemetry-safe.util';
import { LocationsService } from '../../../../modules/locations/locations.service';
import { NotificationsService } from '../../../../modules/notifications/notifications.service';

const MAX_SHIFT_DURATION_MS = 18 * 60 * 60 * 1000;

@Injectable()
export class FleetShiftsService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly locations?: LocationsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private assertEnabled() {
    if (process.env.ENABLE_FLEET_SHIFTS === 'false') {
      throw new ForbiddenException({
        errorCode: 'SHIFTS_DISABLED',
        message: 'Shift & Vehicle Management is disabled in this environment.',
      });
    }
  }

  private parseWindow(shiftStart: string, shiftEnd: string) {
    const start = new Date(shiftStart);
    const end = new Date(shiftEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
      throw new BadRequestException({
        errorCode: 'INVALID_SHIFT_WINDOW',
        message: 'Shift start must be before shift end.',
      });
    }
    if (end.getTime() - start.getTime() > MAX_SHIFT_DURATION_MS) {
      throw new BadRequestException({
        errorCode: 'SHIFT_DURATION_TOO_LONG',
        message: 'A single shift cannot exceed 18 hours. Split into multiple shifts instead.',
      });
    }
    return { start, end };
  }

  async listShifts(
    fleetId: string,
    query?: { vehicleId?: string; driverId?: string; status?: string; from?: string; to?: string },
  ): Promise<FleetShiftDto[]> {
    this.assertEnabled();
    const where: any = { fleetId };
    if (query?.vehicleId?.trim()) {
      where.vehicleId = query.vehicleId.trim();
    }
    if (query?.driverId?.trim()) {
      where.driverId = query.driverId.trim();
    }
    if (query?.status && query.status !== 'ALL') {
      where.status = query.status.trim().toUpperCase();
    }
    if (query?.from || query?.to) {
      where.AND = [
        ...(query.from ? [{ shiftEnd: { gt: new Date(query.from) } }] : []),
        ...(query.to ? [{ shiftStart: { lt: new Date(query.to) } }] : []),
      ];
    }

    const shifts = await this.db.fleetShift.findMany({
      where,
      include: {
        driver: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            vehiclePlate: true,
            verificationStatus: true,
          },
        },
        vehicle: {
          select: {
            id: true,
            registrationNumber: true,
            vehicleType: true,
            make: true,
            model: true,
            verificationStatus: true,
          },
        },
      },
      orderBy: { shiftStart: 'asc' },
      take: 300,
    });
    return shifts.map((s) => this.mapToDto(s));
  }

  private async validateVerifiedDriverAndVehicle(
    tx: any,
    fleetId: string,
    driverId: string,
    vehicleId: string | undefined,
    shiftStart: Date,
  ) {
    if (!vehicleId?.trim()) {
      throw new BadRequestException({
        errorCode: 'VEHICLE_REQUIRED',
        message: 'Select a verified fleet vehicle for this shift.',
      });
    }

    const [driver, vehicle] = await Promise.all([
      tx.driver.findFirst({
        where: { id: driverId, fleetId },
        select: {
          id: true,
          userId: true,
          fullName: true,
          phone: true,
          vehiclePlate: true,
          verificationStatus: true,
        },
      }),
      tx.vehicle.findFirst({
        where: { id: vehicleId.trim(), fleetId },
        select: {
          id: true,
          registrationNumber: true,
          vehicleType: true,
          make: true,
          model: true,
          verificationStatus: true,
          insuranceExpiry: true,
          permitExpiry: true,
        },
      }),
    ]);

    if (!driver) {
      throw new NotFoundException({
        errorCode: 'FLEET_DRIVER_NOT_FOUND',
        message: 'Driver does not belong to your fleet.',
      });
    }
    if (driver.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new BadRequestException({
        errorCode: 'DRIVER_NOT_VERIFIED',
        message: `${driver.fullName} cannot be assigned to a shift until Admin verifies their identity (${driver.verificationStatus}).`,
      });
    }

    if (!vehicle) {
      throw new NotFoundException({
        errorCode: 'FLEET_VEHICLE_NOT_FOUND',
        message: 'Selected vehicle does not belong to your fleet.',
      });
    }
    if (vehicle.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new BadRequestException({
        errorCode: 'VEHICLE_NOT_VERIFIED',
        message: `Vehicle ${vehicle.registrationNumber} cannot be scheduled until Admin verifies its documents (${vehicle.verificationStatus}).`,
      });
    }
    if (vehicle.insuranceExpiry && new Date(vehicle.insuranceExpiry).getTime() <= shiftStart.getTime()) {
      throw new BadRequestException({
        errorCode: 'VEHICLE_INSURANCE_EXPIRED',
        message: `Insurance for ${vehicle.registrationNumber} expires before the shift starts. Renew & resubmit vehicle docs first.`,
      });
    }
    if (vehicle.permitExpiry && new Date(vehicle.permitExpiry).getTime() <= shiftStart.getTime()) {
      throw new BadRequestException({
        errorCode: 'VEHICLE_PERMIT_EXPIRED',
        message: `Commercial Permit for ${vehicle.registrationNumber} expires before the shift starts. Renew & resubmit vehicle docs first.`,
      });
    }

    return { driver, vehicle };
  }

  private async checkOverlapInTx(
    tx: any,
    params: {
      driverId: string;
      driverName: string;
      vehicleId: string;
      vehiclePlate: string;
      start: Date;
      end: Date;
      excludeShiftId?: string;
    },
  ) {
    const driverConflict = await tx.fleetShift.findFirst({
      where: {
        ...(params.excludeShiftId ? { id: { not: params.excludeShiftId } } : {}),
        driverId: params.driverId,
        status: { in: ['SCHEDULED', 'ACTIVE'] },
        shiftStart: { lt: params.end },
        shiftEnd: { gt: params.start },
      },
      select: { id: true, title: true, shiftStart: true, shiftEnd: true },
    });

    if (driverConflict) {
      throw new ConflictException({
        errorCode: 'DRIVER_SHIFT_OVERLAP',
        message: `${params.driverName} already has an overlapping shift ("${driverConflict.title}").`,
      });
    }

    const vehicleConflict = await tx.fleetShift.findFirst({
      where: {
        ...(params.excludeShiftId ? { id: { not: params.excludeShiftId } } : {}),
        vehicleId: params.vehicleId,
        status: { in: ['SCHEDULED', 'ACTIVE'] },
        shiftStart: { lt: params.end },
        shiftEnd: { gt: params.start },
      },
      include: { driver: { select: { fullName: true } } },
    });

    if (vehicleConflict) {
      throw new ConflictException({
        errorCode: 'VEHICLE_SHIFT_OVERLAP',
        message: `Vehicle ${params.vehiclePlate} already has "${vehicleConflict.title}" (${vehicleConflict.driver?.fullName || 'another driver'}) overlapping this time window.`,
      });
    }
  }

  async createShift(fleetId: string, dto: CreateFleetShiftDto): Promise<FleetShiftDto> {
    this.assertEnabled();
    const { start, end } = this.parseWindow(dto.shiftStart, dto.shiftEnd);

    const { created, driver, vehicle } = await this.db.$transaction(
      async (tx) => {
        const validated = await this.validateVerifiedDriverAndVehicle(
          tx,
          fleetId,
          dto.driverId,
          dto.vehicleId,
          start,
        );
        await this.checkOverlapInTx(tx, {
          driverId: dto.driverId,
          driverName: validated.driver.fullName,
          vehicleId: validated.vehicle.id,
          vehiclePlate: validated.vehicle.registrationNumber,
          start,
          end,
        });

        const row = await tx.fleetShift.create({
          data: {
            fleetId,
            driverId: dto.driverId,
            vehicleId: validated.vehicle.id,
            title: dto.title.trim(),
            shiftStart: start,
            shiftEnd: end,
            earlyCheckInMinutes: dto.earlyCheckInMinutes ?? 0,
            recurrenceGroupId: dto.recurrenceGroupId?.trim() || null,
            notes: dto.notes || null,
            status: 'SCHEDULED',
          },
          include: {
            driver: {
              select: {
                id: true,
                fullName: true,
                phone: true,
                vehiclePlate: true,
                verificationStatus: true,
              },
            },
            vehicle: {
              select: {
                id: true,
                registrationNumber: true,
                vehicleType: true,
                make: true,
                model: true,
                verificationStatus: true,
              },
            },
          },
        });

        return { created: row, driver: validated.driver, vehicle: validated.vehicle };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await this.emitShiftNotification(
      fleetId,
      created,
      'Shift Assigned',
      `${driver.fullName} assigned to ${vehicle.registrationNumber} for "${created.title}".`,
      driver.userId,
    );

    return this.mapToDto(created);
  }

  async createBulkShifts(
    fleetId: string,
    dto: CreateBulkFleetShiftsDto,
  ): Promise<{ created: FleetShiftDto[]; count: number }> {
    this.assertEnabled();
    if (!Array.isArray(dto.shifts) || dto.shifts.length === 0) {
      throw new BadRequestException({
        errorCode: 'SHIFTS_REQUIRED',
        message: 'Provide at least one shift slot to schedule.',
      });
    }
    if (dto.shifts.length > 50) {
      throw new BadRequestException({
        errorCode: 'TOO_MANY_BULK_SHIFTS',
        message: 'Schedule at most 50 shifts in a single batch.',
      });
    }

    const parsedSlots = dto.shifts.map((slot) => ({
      ...slot,
      ...this.parseWindow(slot.shiftStart, slot.shiftEnd),
    }));

    // Verify intra-batch non-overlap on this vehicle and per driver
    for (let i = 0; i < parsedSlots.length; i++) {
      for (let j = i + 1; j < parsedSlots.length; j++) {
        const a = parsedSlots[i];
        const b = parsedSlots[j];
        if (a.start < b.end && a.end > b.start) {
          throw new ConflictException({
            errorCode: 'BULK_SHIFT_SELF_OVERLAP',
            message: `Shifts "${a.title}" and "${b.title}" overlap on the same vehicle.`,
          });
        }
      }
    }

    const recurrenceGroupId = `grp_${Date.now().toString(36)}`;
    const createdRows = await this.db.$transaction(
      async (tx) => {
        const rows: any[] = [];
        for (const slot of parsedSlots) {
          const validated = await this.validateVerifiedDriverAndVehicle(
            tx,
            fleetId,
            slot.driverId,
            dto.vehicleId,
            slot.start,
          );
          await this.checkOverlapInTx(tx, {
            driverId: slot.driverId,
            driverName: validated.driver.fullName,
            vehicleId: validated.vehicle.id,
            vehiclePlate: validated.vehicle.registrationNumber,
            start: slot.start,
            end: slot.end,
          });
          const created = await tx.fleetShift.create({
            data: {
              fleetId,
              driverId: slot.driverId,
              vehicleId: validated.vehicle.id,
              title: slot.title.trim(),
              shiftStart: slot.start,
              shiftEnd: slot.end,
              earlyCheckInMinutes: dto.earlyCheckInMinutes ?? 0,
              recurrenceGroupId,
              notes: slot.notes || null,
              status: 'SCHEDULED',
            },
            include: {
              driver: {
                select: {
                  id: true,
                  userId: true,
                  fullName: true,
                  phone: true,
                  vehiclePlate: true,
                  verificationStatus: true,
                },
              },
              vehicle: {
                select: {
                  id: true,
                  registrationNumber: true,
                  vehicleType: true,
                  make: true,
                  model: true,
                  verificationStatus: true,
                },
              },
            },
          });
          rows.push(created);
        }
        return rows;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    for (const row of createdRows) {
      await this.emitShiftNotification(
        fleetId,
        row,
        'Shift Assigned',
        `${row.driver?.fullName || 'Driver'} assigned to ${row.vehicle?.registrationNumber || 'vehicle'} for "${row.title}".`,
        row.driver?.userId,
      );
    }

    return {
      created: createdRows.map((r) => this.mapToDto(r)),
      count: createdRows.length,
    };
  }

  async updateShift(
    fleetId: string,
    id: string,
    dto: UpdateFleetShiftDto,
  ): Promise<FleetShiftDto> {
    this.assertEnabled();
    const existing = await this.db.fleetShift.findFirst({
      where: { id, fleetId },
      include: {
        driver: { select: { id: true, userId: true, fullName: true, availabilityStatus: true } },
        vehicle: { select: { id: true, registrationNumber: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException({
        errorCode: 'SHIFT_NOT_FOUND',
        message: 'Shift record not found in your fleet.',
      });
    }

    const nextDriverId = dto.driverId?.trim() || existing.driverId;
    const nextVehicleId = dto.vehicleId?.trim() || existing.vehicleId || undefined;
    const hasCustomTimes = Boolean(dto.shiftStart || dto.shiftEnd);
    const nextStart = dto.shiftStart ? new Date(dto.shiftStart) : existing.shiftStart;
    const nextEnd = dto.shiftEnd ? new Date(dto.shiftEnd) : existing.shiftEnd;

    if (
      hasCustomTimes &&
      (!nextStart ||
        !nextEnd ||
        Number.isNaN(nextStart.getTime()) ||
        Number.isNaN(nextEnd.getTime()) ||
        nextStart >= nextEnd)
    ) {
      throw new BadRequestException({
        errorCode: 'INVALID_SHIFT_WINDOW',
        message: 'Shift start must be before shift end.',
      });
    }

    const nextStatus = dto.status ?? (existing.status as FleetShiftStatus);
    const isCancellingOrCompleting =
      nextStatus === FleetShiftStatus.CANCELLED || nextStatus === FleetShiftStatus.COMPLETED;

    const updated = await this.db.$transaction(
      async (tx) => {
        if (!isCancellingOrCompleting && nextVehicleId) {
          const validated = await this.validateVerifiedDriverAndVehicle(
            tx,
            fleetId,
            nextDriverId,
            nextVehicleId,
            nextStart,
          );
          await this.checkOverlapInTx(tx, {
            driverId: nextDriverId,
            driverName: validated.driver.fullName,
            vehicleId: validated.vehicle.id,
            vehiclePlate: validated.vehicle.registrationNumber,
            start: nextStart,
            end: nextEnd,
            excludeShiftId: id,
          });
        }

        const saved = await tx.fleetShift.update({
          where: { id },
          data: {
            ...(dto.driverId ? { driverId: nextDriverId } : {}),
            ...(dto.vehicleId ? { vehicleId: nextVehicleId } : {}),
            ...(dto.title ? { title: dto.title.trim() } : {}),
            ...(dto.shiftStart ? { shiftStart: nextStart } : {}),
            ...(dto.shiftEnd ? { shiftEnd: nextEnd } : {}),
            ...(dto.earlyCheckInMinutes !== undefined
              ? { earlyCheckInMinutes: dto.earlyCheckInMinutes }
              : {}),
            ...(dto.status ? { status: dto.status } : {}),
            ...(isCancellingOrCompleting && !existing.actualEndedAt
              ? {
                  actualEndedAt: new Date(),
                  endedReason:
                    nextStatus === FleetShiftStatus.CANCELLED
                      ? 'CANCELLED_BY_FLEET'
                      : 'COMPLETED_BY_FLEET',
                }
              : {}),
            ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          },
          include: {
            driver: {
              select: {
                id: true,
                userId: true,
                fullName: true,
                phone: true,
                vehiclePlate: true,
                verificationStatus: true,
              },
            },
            vehicle: {
              select: {
                id: true,
                registrationNumber: true,
                vehicleType: true,
                make: true,
                model: true,
                verificationStatus: true,
              },
            },
          },
        });

        // If an ACTIVE shift is cancelled while the driver is idle AVAILABLE, force them OFFLINE.
        if (
          nextStatus === FleetShiftStatus.CANCELLED &&
          existing.status === 'ACTIVE' &&
          existing.driver?.availabilityStatus === DriverAvailability.AVAILABLE
        ) {
          const activeTrip = await tx.trip.count({
            where: {
              driverId: existing.driverId,
              status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] as any },
            },
          });
          if (activeTrip === 0) {
            await tx.driver.update({
              where: { id: existing.driverId },
              data: { availabilityStatus: DriverAvailability.OFFLINE },
            });
            await tx.offer.updateMany({
              where: { driverId: existing.driverId, status: OfferStatus.SENT },
              data: { status: OfferStatus.CANCELLED },
            });
          }
        }

        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (
      nextStatus === FleetShiftStatus.CANCELLED &&
      existing.status === 'ACTIVE' &&
      existing.driver?.availabilityStatus === DriverAvailability.AVAILABLE
    ) {
      await this.locations?.removeDriverFromAvailable(existing.driverId).catch(() => undefined);
      await recordDriverAvailabilityChange(this.db, undefined as any, {
        driverId: existing.driverId,
        previousStatus: DriverAvailability.AVAILABLE,
        newStatus: DriverAvailability.OFFLINE,
        source: 'SHIFT_CANCELLED',
      }).catch(() => undefined);
    }

    await this.emitShiftNotification(
      fleetId,
      updated,
      'Shift Updated',
      `Shift "${updated.title}" (${updated.vehicle?.registrationNumber || 'vehicle'}) for ${updated.driver?.fullName || 'driver'} updated (${updated.status}).`,
      updated.driver?.userId,
    );

    return this.mapToDto(updated);
  }

  private async emitShiftNotification(
    fleetId: string,
    shift: any,
    title: string,
    message: string,
    driverUserId?: string,
  ) {
    if (this.db.fleetNotification?.create) {
      await this.db.fleetNotification
        .create({
          data: {
            fleetId,
            eventType: 'SHIFT_ASSIGNMENT_EVENT',
            title,
            message,
            entityType: 'SHIFT',
            entityId: shift.id,
            actionUrl: '/shifts',
          },
        })
        .catch(() => null);
    }

    if (driverUserId) {
      if ((this.notifications as any)?.emitEvent) {
        (this.notifications as any).emitEvent(`user:${driverUserId}`, 'SHIFT_UPDATED', {
          shiftId: shift.id,
          status: shift.status,
          vehicleId: shift.vehicleId,
        });
      }
      if ((this.notifications as any)?.sendToUser) {
        await (this.notifications as any)
          .sendToUser(driverUserId, {
            title,
            body: message,
            data: { type: 'SHIFT_UPDATED', shiftId: shift.id },
          })
          .catch(() => undefined);
      }
    }
  }

  private mapToDto(s: any): FleetShiftDto {
    return {
      id: s.id,
      fleetId: s.fleetId,
      driverId: s.driverId,
      driverName: s.driver?.fullName || undefined,
      driverPhone: s.driver?.phone || undefined,
      driverVerificationStatus: s.driver?.verificationStatus || undefined,
      vehicleId: s.vehicleId || s.vehicle?.id || undefined,
      vehiclePlate: s.vehicle?.registrationNumber || s.driver?.vehiclePlate || undefined,
      vehicleType: s.vehicle?.vehicleType || undefined,
      vehicleMake: s.vehicle?.make || undefined,
      vehicleModel: s.vehicle?.model || undefined,
      vehicleVerificationStatus: s.vehicle?.verificationStatus || undefined,
      title: s.title,
      shiftStart: s.shiftStart.toISOString(),
      shiftEnd: s.shiftEnd.toISOString(),
      earlyCheckInMinutes: Number(s.earlyCheckInMinutes ?? 0),
      recurrenceGroupId: s.recurrenceGroupId || undefined,
      actualStartedAt: s.actualStartedAt ? s.actualStartedAt.toISOString() : undefined,
      actualEndedAt: s.actualEndedAt ? s.actualEndedAt.toISOString() : undefined,
      status: s.status as FleetShiftStatus,
      notes: s.notes || undefined,
      createdAt: s.createdAt.toISOString(),
    };
  }
}
