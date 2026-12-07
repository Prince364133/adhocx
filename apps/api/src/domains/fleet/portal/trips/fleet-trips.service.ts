import { Injectable, NotFoundException } from '@nestjs/common';
import {
  FleetTripDetailDto,
  FleetTripListItemDto,
  FleetTripsQueryDto,
} from '@adhocx/contracts';
import { DatabaseService } from '../../../../database/database.service';

@Injectable()
export class FleetTripsService {
  constructor(private readonly db: DatabaseService) {}

  private maskPhone(phone?: string | null): string | undefined {
    if (!phone) return undefined;
    const clean = phone.trim();
    if (clean.length <= 4) return clean;
    return `${'*'.repeat(Math.max(0, clean.length - 4))}${clean.slice(-4)}`;
  }

  async listTrips(
    fleetId: string,
    query: Partial<FleetTripsQueryDto> = {},
  ): Promise<{ items: FleetTripListItemDto[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    const fleetDrivers = await this.db.driver.findMany({
      where: {
        fleetId,
        ...(query.driverId ? { id: query.driverId } : {}),
      },
      select: { id: true, fullName: true, vehiclePlate: true },
    });
    const driverIds = fleetDrivers.map((d) => d.id);
    if (driverIds.length === 0) {
      return { items: [], total: 0, page, limit };
    }
    const driverMap = new Map(fleetDrivers.map((d) => [d.id, d]));

    const dateFilter =
      query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
            },
          }
        : {};

    const includeOnDemand = !query.source || query.source === 'ALL' || query.source === 'ON_DEMAND';
    const includeCorporate = !query.source || query.source === 'ALL' || query.source === 'CORPORATE_ETS';

    const combined: FleetTripListItemDto[] = [];

    if (includeOnDemand) {
      const trips = await this.db.trip.findMany({
        where: {
          driverId: { in: driverIds },
          ...dateFilter,
          ...(query.status && query.status !== 'ALL' ? { status: query.status as any } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
        include: {
          vendor: { select: { organizationName: true, fullName: true } },
          pricingSnapshot: { select: { distanceM: true } },
        },
      });
      for (const t of trips) {
        const drv = driverMap.get(t.driverId);
        const durationMinutes =
          t.startedAt && t.completedAt
            ? Math.max(1, Math.round((t.completedAt.getTime() - t.startedAt.getTime()) / 60000))
            : undefined;
        combined.push({
          id: t.id,
          source: 'ON_DEMAND',
          status: t.status,
          driverId: t.driverId,
          driverName: drv?.fullName || 'Fleet Driver',
          vehiclePlate: drv?.vehiclePlate || undefined,
          pickupAddress: t.pickupAddress,
          dropAddress: t.dropAddress,
          distanceKm: (t as any).pricingSnapshot?.distanceM
            ? Number(((t as any).pricingSnapshot.distanceM / 1000).toFixed(1))
            : undefined,
          durationMinutes,
          earnings: t.status === 'COMPLETED' ? Number(t.totalDriverEarnings ?? t.driverRate ?? 0) : 0,
          customerLabel: (t as any).vendor?.organizationName || (t as any).vendor?.fullName || 'Client',
          startedAt: t.startedAt?.toISOString(),
          completedAt: t.completedAt?.toISOString(),
          createdAt: t.createdAt.toISOString(),
        });
      }
    }

    if (includeCorporate && (this.db as any).corporateRoute?.findMany) {
      const routes: any[] = await (this.db as any).corporateRoute.findMany({
        where: {
          driverId: { in: driverIds },
          ...dateFilter,
          ...(query.status && query.status !== 'ALL' ? { status: query.status as any } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
        include: {
          tenant: { select: { name: true } },
          office: { select: { name: true, addressText: true } },
          stops: { orderBy: { stopSequence: 'asc' }, take: 1, select: { addressText: true } },
          driverEarnings: {
            where: { payoutStatus: { not: 'VOIDED' } },
            select: { totalEarnedPaise: true },
          },
        },
      });
      for (const r of routes) {
        const drv = driverMap.get(r.driverId);
        const earned = (r.driverEarnings || []).reduce(
          (s: number, e: any) => s + Number(e.totalEarnedPaise || 0) / 100,
          0,
        );
        combined.push({
          id: r.id,
          source: 'CORPORATE_ETS',
          status: r.status === 'IN_TRANSIT' ? 'IN_PROGRESS' : r.status,
          driverId: r.driverId,
          driverName: drv?.fullName || 'Fleet Driver',
          vehiclePlate: drv?.vehiclePlate || undefined,
          pickupAddress: r.stops?.[0]?.addressText || 'Corporate Pickup',
          dropAddress: r.office?.name || r.office?.addressText || 'Corporate Office',
          distanceKm: r.estDistanceMeters ? Number((Number(r.estDistanceMeters) / 1000).toFixed(1)) : undefined,
          durationMinutes: r.estDurationSeconds ? Math.round(Number(r.estDurationSeconds) / 60) : undefined,
          earnings: r.status === 'COMPLETED' ? earned : 0,
          customerLabel: r.tenant?.name || 'Corporate ETS',
          startedAt: undefined,
          completedAt: r.status === 'COMPLETED' ? new Date(r.updatedAt).toISOString() : undefined,
          createdAt: new Date(r.createdAt).toISOString(),
        });
      }
    }

    const searchLower = query.search?.trim().toLowerCase();
    const filtered = searchLower
      ? combined.filter(
          (item) =>
            item.id.toLowerCase().includes(searchLower) ||
            item.driverName.toLowerCase().includes(searchLower) ||
            (item.vehiclePlate || '').toLowerCase().includes(searchLower) ||
            item.pickupAddress.toLowerCase().includes(searchLower) ||
            item.dropAddress.toLowerCase().includes(searchLower) ||
            (item.customerLabel || '').toLowerCase().includes(searchLower),
        )
      : combined;

    filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return { items, total, page, limit };
  }

  async getTripDetail(
    fleetId: string,
    tripId: string,
    source?: 'ON_DEMAND' | 'CORPORATE_ETS',
  ): Promise<FleetTripDetailDto> {
    if (source !== 'CORPORATE_ETS') {
      const trip = await this.db.trip.findFirst({
        where: { id: tripId, driver: { fleetId } },
        include: {
          driver: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              vehiclePlate: true,
              vehicleType: true,
              vehicleModel: true,
            },
          },
          vehicle: {
            select: {
              registrationNumber: true,
              vehicleType: true,
              model: true,
            },
          },
          vendor: {
            select: {
              organizationName: true,
              fullName: true,
              phone: true,
            },
          },
          requirement: {
            select: {
              pickupLat: true,
              pickupLng: true,
              dropLat: true,
              dropLng: true,
              pickupAddress: true,
              dropAddress: true,
            },
          },
          pricingSnapshot: true,
          events: {
            orderBy: { createdAt: 'asc' },
            take: 50,
          },
        },
      });

      if (trip) {
        const baseFare = Number(trip.driverRate ?? 0);
        const tollCharges = Number(trip.tollCharges ?? 0);
        const parkingCharges = Number(trip.parkingCharges ?? 0);
        const escortFee = (trip as any).pricingSnapshot?.escortFarePaise
          ? Number((trip as any).pricingSnapshot.escortFarePaise) / 100
          : 0;
        const platformSpread = (trip as any).pricingSnapshot?.grossSpreadPaise
          ? Number((trip as any).pricingSnapshot.grossSpreadPaise) / 100
          : 0;
        const netFleetEarnings = Number(
          trip.totalDriverEarnings ?? baseFare + tollCharges + parkingCharges,
        );
        const durationMinutes =
          trip.startedAt && trip.completedAt
            ? Math.max(1, Math.round((trip.completedAt.getTime() - trip.startedAt.getTime()) / 60000))
            : undefined;
        const distanceKm = (trip as any).pricingSnapshot?.distanceM
          ? Number(((trip as any).pricingSnapshot.distanceM / 1000).toFixed(1))
          : undefined;

        const pickupLat = (trip as any).requirement?.pickupLat;
        const pickupLng = (trip as any).requirement?.pickupLng;
        const dropLat = (trip as any).requirement?.dropLat;
        const dropLng = (trip as any).requirement?.dropLng;

        const otpVerified =
          trip.status === 'IN_PROGRESS' ||
          trip.status === 'COMPLETED' ||
          ((trip as any).events || []).some((e: any) =>
            String(e.eventType || '').toUpperCase().includes('OTP'),
          );

        return {
          id: trip.id,
          source: 'ON_DEMAND',
          status: trip.status,
          driver: {
            id: trip.driver.id,
            fullName: trip.driver.fullName,
            phone: trip.driver.phone || '',
            vehiclePlate: trip.vehicle?.registrationNumber || trip.driver.vehiclePlate || undefined,
            vehicleType: trip.vehicle?.vehicleType || trip.driver.vehicleType || undefined,
            vehicleModel: trip.vehicle?.model || trip.driver.vehicleModel || undefined,
          },
          customer: {
            name: (trip as any).vendor?.fullName || 'Client',
            organization: (trip as any).vendor?.organizationName || undefined,
            phoneMasked: this.maskPhone((trip as any).vendor?.phone),
            type: 'VENDOR',
          },
          route: {
            pickupAddress: trip.pickupAddress,
            dropAddress: trip.dropAddress,
            pickupLat: pickupLat != null ? Number(pickupLat) : undefined,
            pickupLng: pickupLng != null ? Number(pickupLng) : undefined,
            dropLat: dropLat != null ? Number(dropLat) : undefined,
            dropLng: dropLng != null ? Number(dropLng) : undefined,
            distanceKm,
            durationMinutes,
            stops: [
              {
                sequence: 1,
                type: 'PICKUP',
                address: trip.pickupAddress,
                latitude: pickupLat != null ? Number(pickupLat) : undefined,
                longitude: pickupLng != null ? Number(pickupLng) : undefined,
              },
              {
                sequence: 2,
                type: 'DROP',
                address: trip.dropAddress,
                latitude: dropLat != null ? Number(dropLat) : undefined,
                longitude: dropLng != null ? Number(dropLng) : undefined,
              },
            ],
          },
          financials: {
            baseFare,
            tollCharges,
            parkingCharges,
            approachBonus: 0,
            escortFee,
            platformSpread,
            netFleetEarnings,
            payoutStatus: trip.status === 'COMPLETED' ? 'FLEET_ELIGIBLE' : trip.status,
            currency: 'INR',
          },
          timestamps: {
            createdAt: trip.createdAt.toISOString(),
            reportingTime: trip.reportingTime?.toISOString(),
            startedAt: trip.startedAt?.toISOString(),
            completedAt: trip.completedAt?.toISOString(),
            cancelledAt: trip.cancelledAt?.toISOString(),
          },
          otpVerified,
          events: ((trip as any).events || []).map((e: any) => ({
            id: e.id,
            type: e.eventType || e.type || 'EVENT',
            message: e.description || e.notes || e.eventType || 'Trip updated',
            createdAt: new Date(e.createdAt).toISOString(),
          })),
        };
      }
    }

    if (source !== 'ON_DEMAND' && (this.db as any).corporateRoute?.findFirst) {
      const route: any = await (this.db as any).corporateRoute.findFirst({
        where: { id: tripId, driver: { fleetId } },
        include: {
          driver: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              vehiclePlate: true,
              vehicleType: true,
              vehicleModel: true,
            },
          },
          vehicle: {
            select: {
              registrationNumber: true,
              vehicleType: true,
              model: true,
            },
          },
          tenant: { select: { name: true, code: true } },
          office: { select: { name: true, addressText: true, latitude: true, longitude: true } },
          stops: { orderBy: { stopSequence: 'asc' } },
          driverEarnings: {
            where: { payoutStatus: { not: 'VOIDED' } },
            take: 1,
          },
        },
      });

      if (route) {
        const earning = route.driverEarnings?.[0];
        const baseFare = earning ? Number(earning.routeFarePaise || 0) / 100 : 0;
        const approachBonus = earning ? Number(earning.approachBonusPaise || 0) / 100 : 0;
        const tollCharges = earning ? Number(earning.tollReimbursementPaise || 0) / 100 : 0;
        const netFleetEarnings = earning ? Number(earning.totalEarnedPaise || 0) / 100 : 0;

        const stops = (route.stops || []).map((s: any) => ({
          sequence: s.stopSequence,
          type: s.stopType || 'STOP',
          address: s.addressText || 'Stop',
          latitude: s.latitude != null ? Number(s.latitude) : undefined,
          longitude: s.longitude != null ? Number(s.longitude) : undefined,
          passengerName: s.employeeName || undefined,
          status: s.status || undefined,
          plannedEta: s.plannedEta ? new Date(s.plannedEta).toISOString() : undefined,
          actualArrivalTime: s.actualArrivalTime ? new Date(s.actualArrivalTime).toISOString() : undefined,
        }));

        const firstStop = stops[0];
        const officeLat = route.office?.latitude != null ? Number(route.office.latitude) : undefined;
        const officeLng = route.office?.longitude != null ? Number(route.office.longitude) : undefined;

        return {
          id: route.id,
          source: 'CORPORATE_ETS',
          status: route.status === 'IN_TRANSIT' ? 'IN_PROGRESS' : route.status,
          driver: {
            id: route.driver.id,
            fullName: route.driver.fullName,
            phone: route.driver.phone || '',
            vehiclePlate: route.vehicle?.registrationNumber || route.driver.vehiclePlate || undefined,
            vehicleType: route.vehicle?.vehicleType || route.driver.vehicleType || undefined,
            vehicleModel: route.vehicle?.model || route.driver.vehicleModel || undefined,
          },
          customer: {
            name: route.tenant?.name || 'Corporate Client',
            organization: route.tenant?.code || undefined,
            type: 'CORPORATE_TENANT',
            officeName: route.office?.name || undefined,
            passengerCount: route.assignedPassengerCount ?? stops.length,
          },
          route: {
            pickupAddress: firstStop?.address || 'Corporate Pickup',
            dropAddress: route.office?.name || route.office?.addressText || 'Corporate Office',
            pickupLat: firstStop?.latitude,
            pickupLng: firstStop?.longitude,
            dropLat: officeLat ?? stops[stops.length - 1]?.latitude,
            dropLng: officeLng ?? stops[stops.length - 1]?.longitude,
            distanceKm: route.estDistanceMeters ? Number((Number(route.estDistanceMeters) / 1000).toFixed(1)) : undefined,
            durationMinutes: route.estDurationSeconds ? Math.round(Number(route.estDurationSeconds) / 60) : undefined,
            stops,
          },
          financials: {
            baseFare,
            tollCharges,
            parkingCharges: 0,
            approachBonus,
            escortFee: 0,
            platformSpread: 0,
            netFleetEarnings,
            payoutStatus: earning?.payoutStatus || 'FLEET_MANAGED',
            currency: 'INR',
          },
          timestamps: {
            createdAt: new Date(route.createdAt).toISOString(),
            completedAt: route.status === 'COMPLETED' ? new Date(route.updatedAt).toISOString() : undefined,
          },
          otpVerified: route.status === 'COMPLETED' || route.status === 'IN_TRANSIT',
          events: stops.map((s: any) => ({
            id: `${route.id}-stop-${s.sequence}`,
            type: `STOP_${s.sequence}`,
            message: `${s.type}: ${s.address}${s.passengerName ? ` (${s.passengerName})` : ''} — ${s.status || 'SCHEDULED'}`,
            createdAt: s.actualArrivalTime || s.plannedEta || new Date(route.createdAt).toISOString(),
          })),
        };
      }
    }

    throw new NotFoundException({
      errorCode: 'FLEET_TRIP_NOT_FOUND',
      message: 'Trip does not exist in your fleet.',
    });
  }
}
