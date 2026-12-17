import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  FleetDriverAnalyticsQueryDto,
  FleetDriverDetailDto,
  FleetDriverDocumentDto,
  FleetDriverOfferRecordDto,
  FleetDriverRejectionSeriesPointDto,
  FleetDriverSummaryDto,
  FleetPortalDriverQueryDto,
  ReassignFleetVehicleDto,
} from '@adhocx/contracts';
import { StorageService } from '../../../../common/storage/storage.service';
import { DatabaseService } from '../../../../database/database.service';
import { FleetRequestContext } from '../guards/fleet.decorators';

@Injectable()
export class FleetDriversService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly storage?: StorageService,
  ) {}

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
    if ((query as any).verificationStatus && (query as any).verificationStatus !== 'ALL') {
      where.verificationStatus = String((query as any).verificationStatus).trim().toUpperCase();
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
        rejectionReason: d.rejectionReason || undefined,
        availabilityStatus: d.availabilityStatus,
        vehiclePlate: d.vehiclePlate || undefined,
        vehicleType: d.vehicleType || undefined,
        vehicleModel: d.vehicleModel || undefined,
        tripsInPeriod,
        earningsInPeriod,
      } as any;
    });

    return { items, total, page, limit };
  }

  private async signDocUrl(raw?: string | null): Promise<string | undefined> {
    if (!raw || typeof raw !== 'string' || !raw.trim()) return undefined;
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (this.storage?.getDocumentAccessUrl) {
      try {
        return await this.storage.getDocumentAccessUrl(raw);
      } catch {
        return raw;
      }
    }
    return raw;
  }

  private buildRejectionSeries(
    buckets: Map<string, { offered: number; accepted: number; rejected: number; expired: number; earnings: number }>,
    isMonthly: boolean,
  ): FleetDriverRejectionSeriesPointDto[] {
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([periodKey, v]) => ({
        periodKey,
        label: isMonthly ? periodKey : periodKey.slice(5),
        offered: v.offered,
        accepted: v.accepted,
        rejected: v.rejected,
        expired: v.expired,
        rejectionRatePct:
          v.offered > 0 ? Number(((v.rejected / v.offered) * 100).toFixed(1)) : 0,
        acceptanceRatePct:
          v.offered > 0 ? Number(((v.accepted / v.offered) * 100).toFixed(1)) : 0,
        earnings: Number(v.earnings.toFixed(2)),
      }));
  }

  async getDriverDetail(
    fleetId: string,
    driverId: string,
    query: FleetDriverAnalyticsQueryDto = {},
  ): Promise<FleetDriverDetailDto> {
    const dateRange =
      query.from || query.to
        ? {
            ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
            ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
          }
        : undefined;

    const driver = await this.db.driver.findFirst({
      where: { id: driverId, fleetId },
      include: {
        user: { select: { email: true } },
        vehicles: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        trips: {
          where: {
            ...(dateRange ? { createdAt: dateRange } : {}),
            ...(query.status && query.status !== 'ALL' ? { status: query.status as any } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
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
            pricingSnapshot: { select: { distanceM: true } },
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

    const includeOnDemand = !query.source || query.source === 'ALL' || query.source === 'ON_DEMAND';
    const includeCorporate = !query.source || query.source === 'ALL' || query.source === 'CORPORATE_ETS';

    const monthlyMap = new Map<string, { trips: number; earnings: number }>();
    const dailySeriesMap = new Map<string, { offered: number; accepted: number; rejected: number; expired: number; earnings: number }>();
    const monthlySeriesMap = new Map<string, { offered: number; accepted: number; rejected: number; expired: number; earnings: number }>();

    const ensureBucket = (
      map: Map<string, { offered: number; accepted: number; rejected: number; expired: number; earnings: number }>,
      key: string,
    ) => {
      let b = map.get(key);
      if (!b) {
        b = { offered: 0, accepted: 0, rejected: 0, expired: 0, earnings: 0 };
        map.set(key, b);
      }
      return b;
    };

    const mappedTrips: FleetDriverDetailDto['trips'] = [];
    let onDemandCompletedEarnings = 0;
    let onDemandTripCount = 0;

    if (includeOnDemand) {
      onDemandTripCount = driver.trips.length;
      for (const t of driver.trips) {
        const month = t.createdAt.toISOString().slice(0, 7);
        const day = t.createdAt.toISOString().slice(0, 10);
        const entry = monthlyMap.get(month) || { trips: 0, earnings: 0 };
        entry.trips++;
        const earned =
          t.status === 'COMPLETED'
            ? Number(t.totalDriverEarnings ?? t.driverRate ?? 0)
            : 0;
        if (t.status === 'COMPLETED') {
          entry.earnings += earned;
          onDemandCompletedEarnings += earned;
          ensureBucket(dailySeriesMap, day).earnings += earned;
          ensureBucket(monthlySeriesMap, month).earnings += earned;
        }
        monthlyMap.set(month, entry);

        mappedTrips.push({
          id: t.id,
          source: 'ON_DEMAND',
          status: t.status,
          pickupAddress: t.pickupAddress,
          dropAddress: t.dropAddress,
          distanceKm: (t as any).pricingSnapshot?.distanceM
            ? Number(((t as any).pricingSnapshot.distanceM / 1000).toFixed(1))
            : undefined,
          earnings: t.status === 'COMPLETED' ? earned : undefined,
          startedAt: t.startedAt?.toISOString(),
          completedAt: t.completedAt?.toISOString(),
        });
      }
    }

    let corpCount = 0;
    let corpCompletedEarnings = 0;
    if (includeCorporate && (this.db as any).corporateRoute?.findMany) {
      const mappedCorpStatus =
        query.status && query.status !== 'ALL'
          ? query.status === 'IN_PROGRESS'
            ? 'IN_TRANSIT'
            : ['PLANNED', 'DISPATCHING', 'ASSIGNED', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED'].includes(query.status)
              ? query.status
              : null
          : undefined;
      const corpRoutes: any[] =
        mappedCorpStatus === null
          ? []
          : await (this.db as any).corporateRoute.findMany({
              where: {
                driverId,
                ...(dateRange ? { createdAt: dateRange } : {}),
                ...(mappedCorpStatus ? { status: mappedCorpStatus } : {}),
              },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          office: { select: { name: true, addressText: true } },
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
        const createdDt = new Date(r.createdAt);
        const mKey = createdDt.toISOString().slice(0, 7);
        const dKey = createdDt.toISOString().slice(0, 10);
        if (r.status === 'COMPLETED') {
          corpCompletedEarnings += earned;
          const cur = monthlyMap.get(mKey) || { trips: 0, earnings: 0 };
          cur.trips += 1;
          cur.earnings += earned;
          monthlyMap.set(mKey, cur);
          ensureBucket(dailySeriesMap, dKey).earnings += earned;
          ensureBucket(monthlySeriesMap, mKey).earnings += earned;
        }
        mappedTrips.push({
          id: r.id,
          source: 'CORPORATE_ETS',
          status: r.status === 'IN_TRANSIT' ? 'IN_PROGRESS' : r.status,
          pickupAddress: r.stops?.[0]?.addressText || r.stops?.[0]?.address || 'Corporate Pickup',
          dropAddress: r.office?.name || r.office?.addressText || 'Corporate Office',
          distanceKm: r.estDistanceMeters
            ? Number((Number(r.estDistanceMeters) / 1000).toFixed(1))
            : undefined,
          earnings: r.status === 'COMPLETED' ? earned : undefined,
          startedAt: r.startedAt ? new Date(r.startedAt).toISOString() : undefined,
          completedAt: r.status === 'COMPLETED' ? new Date(r.updatedAt).toISOString() : undefined,
        });
      }
    }

    // Offer & Rejection Analytics (On-Demand Offer + CorporateDriverOffer)
    const offerRecords: FleetDriverOfferRecordDto[] = [];
    let totalOffered = 0;
    let accepted = 0;
    let rejected = 0;
    let expired = 0;
    let pending = 0;

    if (includeOnDemand && (this.db as any).offer?.findMany) {
      const onDemandOffers: any[] = await (this.db as any).offer.findMany({
        where: {
          driverId,
          ...(dateRange ? { createdAt: dateRange } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 250,
        include: {
          requirement: { select: { pickupAddress: true, dropAddress: true } },
          assignment: { select: { trip: { select: { id: true } } } },
        },
      });
      for (const o of onDemandOffers) {
        const dt = new Date(o.createdAt);
        const dKey = dt.toISOString().slice(0, 10);
        const mKey = dt.toISOString().slice(0, 7);
        const dB = ensureBucket(dailySeriesMap, dKey);
        const mB = ensureBucket(monthlySeriesMap, mKey);
        totalOffered++;
        dB.offered++;
        mB.offered++;
        if (o.status === 'ACCEPTED') {
          accepted++;
          dB.accepted++;
          mB.accepted++;
        } else if (o.status === 'DECLINED') {
          rejected++;
          dB.rejected++;
          mB.rejected++;
        } else if (o.status === 'EXPIRED') {
          expired++;
          dB.expired++;
          mB.expired++;
        } else if (o.status === 'SENT' || o.status === 'CREATED') {
          pending++;
        }
        offerRecords.push({
          id: o.id,
          source: 'ON_DEMAND',
          status: o.status,
          createdAt: dt.toISOString(),
          respondedAt: o.respondedAt ? new Date(o.respondedAt).toISOString() : undefined,
          reason: o.declineReason || undefined,
          pickupAddress: o.requirement?.pickupAddress || undefined,
          dropAddress: o.requirement?.dropAddress || undefined,
          distanceKm: o.distanceKm != null ? Number(o.distanceKm) : undefined,
          tripId: o.assignment?.trip?.id || undefined,
        });
      }
    }

    if (includeCorporate && (this.db as any).corporateDriverOffer?.findMany) {
      const corpOffers: any[] = await (this.db as any).corporateDriverOffer.findMany({
        where: {
          driverId,
          ...(dateRange ? { createdAt: dateRange } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 250,
        include: {
          route: {
            select: {
              id: true,
              estDistanceMeters: true,
              office: { select: { name: true, addressText: true } },
              stops: { orderBy: { stopSequence: 'asc' }, take: 1, select: { addressText: true } },
            },
          },
        },
      });
      for (const o of corpOffers) {
        const dt = new Date(o.createdAt);
        const dKey = dt.toISOString().slice(0, 10);
        const mKey = dt.toISOString().slice(0, 7);
        const dB = ensureBucket(dailySeriesMap, dKey);
        const mB = ensureBucket(monthlySeriesMap, mKey);
        totalOffered++;
        dB.offered++;
        mB.offered++;
        if (o.status === 'ACCEPTED') {
          accepted++;
          dB.accepted++;
          mB.accepted++;
        } else if (o.status === 'REJECTED') {
          rejected++;
          dB.rejected++;
          mB.rejected++;
        } else if (o.status === 'EXPIRED') {
          expired++;
          dB.expired++;
          mB.expired++;
        } else if (o.status === 'SENT') {
          pending++;
        }
        offerRecords.push({
          id: o.id,
          source: 'CORPORATE_ETS',
          status: o.status,
          createdAt: dt.toISOString(),
          respondedAt: o.respondedAt ? new Date(o.respondedAt).toISOString() : undefined,
          reason: o.rejectReason || undefined,
          pickupAddress: o.route?.stops?.[0]?.addressText || 'Corporate Pickup',
          dropAddress: o.route?.office?.name || o.route?.office?.addressText || 'Corporate Office',
          distanceKm: o.route?.estDistanceMeters
            ? Number((Number(o.route.estDistanceMeters) / 1000).toFixed(1))
            : undefined,
          tripId: o.status === 'ACCEPTED' ? o.route?.id : undefined,
        });
      }
    }

    offerRecords.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    // Sign all uploaded KYC & Vehicle documents
    const isVerified = driver.verificationStatus === 'VERIFIED';
    const kycJson = driver.kycDocuments && typeof driver.kycDocuments === 'object' ? (driver.kycDocuments as any) : {};
    const rawDocSpecs: Array<{
      key: string;
      label: string;
      category: 'IDENTITY' | 'LICENSE' | 'VEHICLE';
      raw?: string | null;
    }> = [
      { key: 'profilePhoto', label: 'Driver Selfie / Profile Photo', category: 'IDENTITY', raw: (driver as any).profilePhotoUrl || kycJson.profilePhotoUrl },
      { key: 'aadharFront', label: 'Aadhaar Card (Front)', category: 'IDENTITY', raw: driver.aadharFrontUrl },
      { key: 'aadharBack', label: 'Aadhaar Card (Back)', category: 'IDENTITY', raw: driver.aadharBackUrl },
      { key: 'panDoc', label: 'PAN Card', category: 'IDENTITY', raw: driver.panDocUrl },
      { key: 'dlFront', label: 'Driving License (Front)', category: 'LICENSE', raw: driver.dlFrontUrl },
      { key: 'dlBack', label: 'Driving License (Back)', category: 'LICENSE', raw: driver.dlBackUrl },
      { key: 'rcDoc', label: 'Vehicle RC Book', category: 'VEHICLE', raw: driver.rcDocUrl || kycJson.rcFrontUrl },
      { key: 'insuranceDoc', label: 'Vehicle Insurance', category: 'VEHICLE', raw: driver.insuranceDocUrl },
      { key: 'vehiclePhoto', label: 'Vehicle Photo', category: 'VEHICLE', raw: driver.vehiclePhotoUrl },
    ];
    const documents: FleetDriverDocumentDto[] = [];
    for (const spec of rawDocSpecs) {
      const signed = await this.signDocUrl(spec.raw);
      if (signed) {
        documents.push({
          key: spec.key,
          label: spec.label,
          category: spec.category,
          url: signed,
          verified: isVerified,
        });
      }
    }

    const activeVeh = (driver as any).vehicles?.[0];

    return {
      id: driver.id,
      fullName: driver.fullName,
      phone: driver.phone || '',
      email: driver.user?.email || undefined,
      verificationStatus: driver.verificationStatus,
      availabilityStatus: driver.availabilityStatus,
      vehiclePlate: driver.vehiclePlate || activeVeh?.registrationNumber || undefined,
      vehicleType: driver.vehicleType || activeVeh?.vehicleType || undefined,
      vehicleModel: driver.vehicleModel || activeVeh?.model || undefined,
      fleetAssignedAt: driver.fleetAssignedAt?.toISOString(),
      averageRating: driver.averageRating ?? 5.0,
      ratingCount: driver.ratingCount ?? 0,
      trustScore: driver.trustScore ?? 100.0,
      acceptanceRate: driver.acceptanceRate ?? 100.0,
      acceptedOffers: driver.acceptedOffers ?? accepted,
      declinedOffers: driver.declinedOffers ?? rejected,
      vehicleDetails: activeVeh
        ? {
            id: activeVeh.id,
            registrationNumber: activeVeh.registrationNumber,
            vehicleType: activeVeh.vehicleType,
            make: activeVeh.make || undefined,
            model: activeVeh.model || undefined,
            rcNumber: activeVeh.rcNumber || undefined,
            insuranceExpiry: activeVeh.insuranceExpiry ? new Date(activeVeh.insuranceExpiry).toISOString() : undefined,
            verificationStatus: activeVeh.verificationStatus,
          }
        : undefined,
      offerStats: {
        totalOffered,
        accepted,
        rejected,
        expired,
        pending,
        rejectionRatePct: totalOffered > 0 ? Number(((rejected / totalOffered) * 100).toFixed(1)) : 0,
        acceptanceRatePct: totalOffered > 0 ? Number(((accepted / totalOffered) * 100).toFixed(1)) : 0,
      },
      dailyRejectionSeries: this.buildRejectionSeries(dailySeriesMap, false),
      monthlyRejectionSeries: this.buildRejectionSeries(monthlySeriesMap, true),
      documents,
      offers: offerRecords,
      tripsInPeriod: onDemandTripCount + corpCount,
      earningsInPeriod: onDemandCompletedEarnings + corpCompletedEarnings,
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
        ? [this.db.vehicle.deleteMany({ where: { driverId, fleetId: null } })]
        : []),
      ...((this.db as any).fleetShift?.updateMany
        ? [
            (this.db as any).fleetShift.updateMany({
              where: {
                fleetId: ctx.fleetId,
                driverId,
                status: { in: ['SCHEDULED', 'ACTIVE'] },
              },
              data: {
                status: 'CANCELLED',
                actualEndedAt: new Date(),
                endedReason: 'DRIVER_REMOVED_FROM_FLEET',
              },
            }),
          ]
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
