import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FleetDriverDetailDto,
  FleetDriverSummaryDto,
  FleetPortalDriverQueryDto,
  ReassignFleetVehicleDto,
} from '@adhocx/contracts';
import { DatabaseService } from '../../../../database/database.service';
import { FleetRequestContext } from '../guards/fleet.decorators';

@Injectable()
export class FleetDriversService {
  constructor(private readonly db: DatabaseService) {}

  async listDrivers(
    fleetId: string,
    query: FleetPortalDriverQueryDto,
  ): Promise<{ items: FleetDriverSummaryDto[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = { fleetId };
    if (query.status && query.status !== 'ALL') {
      where.availabilityStatus = query.status;
    }
    if (query.vehiclePlate) {
      where.vehiclePlate = { contains: query.vehiclePlate.trim(), mode: 'insensitive' };
    }
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { fullName: { contains: s, mode: 'insensitive' } },
        { phone: { contains: s, mode: 'insensitive' } },
        { vehiclePlate: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [drivers, total] = await Promise.all([
      this.db.driver.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          trips: {
            where: {
              ...(query.from || query.to
                ? {
                    createdAt: {
                      ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
                      ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
                    },
                  }
                : {}),
            },
            select: { status: true, totalDriverEarnings: true, driverRate: true },
          },
        },
      }),
      this.db.driver.count({ where }),
    ]);

    const items: FleetDriverSummaryDto[] = drivers.map((d) => {
      const tripsInPeriod = d.trips.length;
      const earningsInPeriod = d.trips
        .filter((t) => t.status === 'COMPLETED')
        .reduce((sum, t) => sum + Number(t.totalDriverEarnings ?? t.driverRate ?? 0), 0);

      return {
        id: d.id,
        fullName: d.fullName,
        phone: d.phone || '',
        verificationStatus: d.verificationStatus,
        availabilityStatus: d.availabilityStatus,
        vehiclePlate: d.vehiclePlate || undefined,
        vehicleType: d.vehicleType || undefined,
        vehicleModel: d.vehicleModel || undefined,
        tripsInPeriod,
        earningsInPeriod,
      };
    });

    return { items, total, page, limit };
  }

  async getDriverDetail(fleetId: string, driverId: string): Promise<FleetDriverDetailDto> {
    const driver = await this.db.driver.findFirst({
      where: { id: driverId, fleetId },
      include: {
        user: { select: { email: true } },
        trips: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            status: true,
            pickupAddress: true,
            dropAddress: true,
            totalDriverEarnings: true,
            driverRate: true,
            startedAt: true,
            completedAt: true,
            createdAt: true,
          },
        },
        settlements: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          select: {
            id: true,
            amount: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });

    if (!driver) {
      throw new NotFoundException({
        errorCode: 'FLEET_DRIVER_NOT_FOUND',
        message: 'Driver does not exist in your fleet.',
      });
    }

    const monthlyMap = new Map<string, { trips: number; earnings: number }>();
    for (const t of driver.trips) {
      const month = t.createdAt.toISOString().slice(0, 7);
      const entry = monthlyMap.get(month) || { trips: 0, earnings: 0 };
      entry.trips++;
      if (t.status === 'COMPLETED') {
        entry.earnings += Number(t.totalDriverEarnings ?? t.driverRate ?? 0);
      }
      monthlyMap.set(month, entry);
    }

    const completedEarnings = driver.trips
      .filter((t) => t.status === 'COMPLETED')
      .reduce((sum, t) => sum + Number(t.totalDriverEarnings ?? t.driverRate ?? 0), 0);

    const mappedTrips = driver.trips.map((t) => ({
      id: t.id,
      source: 'ON_DEMAND' as const,
      status: t.status,
      pickupAddress: t.pickupAddress,
      dropAddress: t.dropAddress,
      earnings: t.status === 'COMPLETED' ? Number(t.totalDriverEarnings ?? t.driverRate ?? 0) : undefined,
      startedAt: t.startedAt?.toISOString(),
      completedAt: t.completedAt?.toISOString(),
    }));

    let corpCount = 0;
    let corpCompletedEarnings = 0;
    if ((this.db as any).corporateRoute?.findMany) {
      const corpRoutes: any[] = await (this.db as any).corporateRoute.findMany({
        where: { driverId },
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: {
          office: { select: { name: true, address: true } },
          stops: { orderBy: { stopSequence: 'asc' }, take: 1 },
          driverEarnings: {
            where: { driverId, payoutStatus: { not: 'VOIDED' } },
            select: { totalEarnedPaise: true },
          },
        },
      });
      corpCount = corpRoutes.length;
      for (const r of corpRoutes) {
        const earned = (r.driverEarnings || []).reduce(
          (s: number, e: any) => s + Number(e.totalEarnedPaise || 0) / 100,
          0,
        );
        if (r.status === 'COMPLETED') {
          corpCompletedEarnings += earned;
          const mKey = new Date(r.createdAt).toISOString().slice(0, 7);
          const cur = monthlyMap.get(mKey) || { trips: 0, earnings: 0 };
          cur.trips += 1;
          cur.earnings += earned;
          monthlyMap.set(mKey, cur);
        }
        mappedTrips.push({
          id: r.id,
          source: 'CORPORATE_ETS' as any,
          status: r.status === 'IN_TRANSIT' ? 'IN_PROGRESS' : r.status,
          pickupAddress: r.stops?.[0]?.address || 'Corporate Pickup',
          dropAddress: r.office?.name || r.office?.address || 'Corporate Office',
          earnings: r.status === 'COMPLETED' ? earned : undefined,
          startedAt: r.startedAt ? new Date(r.startedAt).toISOString() : undefined,
          completedAt: r.status === 'COMPLETED' ? new Date(r.updatedAt).toISOString() : undefined,
        });
      }
    }

    return {
      id: driver.id,
      fullName: driver.fullName,
      phone: driver.phone || '',
      email: driver.user?.email || undefined,
      verificationStatus: driver.verificationStatus,
      availabilityStatus: driver.availabilityStatus,
      vehiclePlate: driver.vehiclePlate || undefined,
      vehicleType: driver.vehicleType || undefined,
      vehicleModel: driver.vehicleModel || undefined,
      fleetAssignedAt: driver.fleetAssignedAt?.toISOString(),
      tripsInPeriod: driver.trips.length + corpCount,
      earningsInPeriod: completedEarnings + corpCompletedEarnings,
      trips: mappedTrips,
      monthlyActivity: Array.from(monthlyMap.entries())
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([month, v]) => ({ month, ...v })),
      payouts: driver.settlements.map((s) => ({
        id: s.id,
        amount: Number(s.amount),
        status: s.status,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  }

  async reassignVehicle(
    ctx: FleetRequestContext,
    driverId: string,
    dto: ReassignFleetVehicleDto,
  ) {
    const driver = await this.db.driver.findFirst({
      where: { id: driverId, fleetId: ctx.fleetId },
    });
    if (!driver) {
      throw new NotFoundException({
        errorCode: 'FLEET_DRIVER_NOT_FOUND',
        message: 'Driver does not exist in your fleet.',
      });
    }

    const normalizedPlate = dto.vehiclePlate.trim().toUpperCase();
    const conflict = await this.db.driver.findFirst({
      where: {
        id: { not: driverId },
        vehiclePlate: { equals: normalizedPlate, mode: 'insensitive' },
      },
      select: { id: true, fullName: true, fleetId: true },
    });

    if (conflict) {
      throw new ConflictException({
        errorCode: 'VEHICLE_ALREADY_ASSIGNED',
        message:
          conflict.fleetId === ctx.fleetId
            ? `Vehicle ${normalizedPlate} is already assigned to ${conflict.fullName}. Each vehicle can only be assigned to one driver.`
            : `Vehicle ${normalizedPlate} is already registered to another driver on AdhocX.`,
      });
    }

    if (this.db.vehicle?.findFirst) {
      const vehicleConflict = await this.db.vehicle.findFirst({
        where: {
          registrationNumber: { equals: normalizedPlate, mode: 'insensitive' },
          driverId: { not: driverId },
        },
        select: { id: true, driverId: true },
      });
      if (vehicleConflict) {
        throw new ConflictException({
          errorCode: 'VEHICLE_ALREADY_ASSIGNED',
          message: `Vehicle ${normalizedPlate} is already assigned to another driver.`,
        });
      }
    }

    const nextVehicleType = dto.vehicleType
      ? dto.vehicleType.trim().toUpperCase()
      : driver.vehicleType || undefined;
    const nextVehicleModel = dto.vehicleModel
      ? dto.vehicleModel.trim()
      : driver.vehicleModel || undefined;

    if (typeof this.db.$transaction === 'function' && typeof (this.db as any).vehicle?.findFirst === 'function') {
      return this.db.$transaction(async (tx) => {
        const updatedDriver = await tx.driver.update({
          where: { id: driverId },
          data: {
            vehiclePlate: normalizedPlate,
            ...(dto.vehicleType ? { vehicleType: nextVehicleType } : {}),
            ...(dto.vehicleModel ? { vehicleModel: nextVehicleModel } : {}),
          },
          select: {
            id: true,
            fullName: true,
            vehiclePlate: true,
            vehicleType: true,
            vehicleModel: true,
          },
        });

        const existingVehicle = await tx.vehicle.findFirst({
          where: { driverId },
          select: { id: true },
        });
        if (existingVehicle) {
          await tx.vehicle.update({
            where: { id: existingVehicle.id },
            data: {
              registrationNumber: normalizedPlate,
              ...(nextVehicleType ? { vehicleType: nextVehicleType } : {}),
              ...(nextVehicleModel ? { model: nextVehicleModel } : {}),
            },
          });
        } else if (nextVehicleType && nextVehicleModel) {
          await tx.vehicle.create({
            data: {
              driverId,
              registrationNumber: normalizedPlate,
              vehicleType: nextVehicleType,
              model: nextVehicleModel,
              verificationStatus:
                driver.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'UNDER_REVIEW',
            },
          });
        }
        return updatedDriver;
      });
    }

    return this.db.driver.update({
      where: { id: driverId },
      data: {
        vehiclePlate: normalizedPlate,
        ...(dto.vehicleType ? { vehicleType: nextVehicleType } : {}),
        ...(dto.vehicleModel ? { vehicleModel: nextVehicleModel } : {}),
      },
      select: {
        id: true,
        fullName: true,
        vehiclePlate: true,
        vehicleType: true,
        vehicleModel: true,
      },
    });
  }

  async removeDriver(ctx: FleetRequestContext, driverId: string, notes?: string) {
    const driver = await this.db.driver.findFirst({
      where: { id: driverId, fleetId: ctx.fleetId },
    });
    if (!driver) {
      throw new NotFoundException({
        errorCode: 'FLEET_DRIVER_NOT_FOUND',
        message: 'Driver does not exist in your fleet.',
      });
    }

    await this.db.$transaction([
      this.db.driver.update({
        where: { id: driverId },
        data: {
          fleetId: null,
          fleetAssignedAt: null,
          vehiclePlate: null,
          vehicleModel: null,
          availabilityStatus: 'OFFLINE',
        },
      }),
      ...(this.db.vehicle?.deleteMany
        ? [this.db.vehicle.deleteMany({ where: { driverId } })]
        : []),
      ...(driver.userId && (this.db.user as any)?.update
        ? [
            (this.db.user as any).update({
              where: { id: driver.userId },
              data: { tokenVersion: { increment: 1 } },
            }),
          ]
        : []),
      this.db.fleetDriverHistory.create({
        data: {
          fleetId: ctx.fleetId,
          driverId,
          action: 'REMOVED',
          fromFleetId: ctx.fleetId,
          performedByAdminId: ctx.userId,
          notes: notes || `Removed from fleet by ${ctx.fullName}`,
        },
      }),
    ]);

    return { removed: true, driverId };
  }
}
