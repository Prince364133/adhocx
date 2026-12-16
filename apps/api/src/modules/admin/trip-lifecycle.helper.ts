import { NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

export interface AdminTripLifecycleItem {
  id: string;
  requirementId: string;
  status: string;
  vehicleType: string;
  pickupAddress: string;
  dropAddress: string;
  reportingTime: string;
  createdAt: string;
  assignedAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  totalLifecycleMinutes: number | null;
  inTransitMinutes: number | null;
  customerExpenseInr: number;
  driverBaseInr: number;
  driverTollInr: number;
  driverParkingInr: number;
  driverTotalEarningInr: number;
  netPlatformSpreadInr: number;
  marginPct: number;
  bookedBy: {
    kind: 'CORPORATE' | 'VENDOR';
    id: string;
    name: string;
    phone?: string | null;
    corporateTenantId?: string | null;
  };
  driver: {
    id: string;
    fullName: string;
    phone?: string | null;
    vehiclePlate?: string | null;
    fleetName?: string | null;
  };
  rating: number | null;
}

function diffMinutes(start?: Date | null, end?: Date | null): number | null {
  if (!start || !end) return null;
  const ms = end.getTime() - start.getTime();
  return ms >= 0 ? Math.round((ms / 60_000) * 10) / 10 : null;
}

function computeTripEconomics(trip: any) {
  const snap = trip.pricingSnapshot ?? trip.requirement?.pricingSnapshot ?? null;
  const driverBaseInr = snap
    ? Math.round(Number(snap.driverPayoutPaise || 0)) / 100
    : Number(trip.driverRate || 0);
  const driverTollInr = Number(trip.tollCharges || 0);
  const driverParkingInr = Number(trip.parkingCharges || 0);
  const driverTotalEarningInr =
    Number(trip.totalDriverEarnings || 0) > 0
      ? Number(trip.totalDriverEarnings)
      : driverBaseInr + driverTollInr + driverParkingInr;

  let customerExpenseInr = 0;
  if (snap?.vendorPricePaise != null) {
    customerExpenseInr = Number(snap.vendorPricePaise) / 100;
  } else if (trip.requirement?.totalAmount != null) {
    const qty = Math.max(1, Number(trip.requirement.quantity || 1));
    customerExpenseInr = Math.round((Number(trip.requirement.totalAmount) / qty) * 100) / 100;
  }

  const netPlatformSpreadInr =
    snap?.grossSpreadPaise != null
      ? Number(snap.grossSpreadPaise) / 100
      : Math.round((customerExpenseInr - driverTotalEarningInr) * 100) / 100;

  const marginPct =
    customerExpenseInr > 0
      ? Math.round((netPlatformSpreadInr / customerExpenseInr) * 1000) / 10
      : 0;

  return {
    customerExpenseInr,
    driverBaseInr,
    driverTollInr,
    driverParkingInr,
    driverTotalEarningInr,
    netPlatformSpreadInr,
    marginPct,
  };
}

export async function listTripsWithLifecycle(
  db: DatabaseService,
  query?: {
    status?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  },
) {
  const where: any = {};
  if (query?.status && query.status !== 'ALL') {
    where.status = query.status;
  }
  if (query?.fromDate || query?.toDate) {
    const indiaOffsetMs = 5.5 * 60 * 60 * 1000;
    where.createdAt = {};
    if (query.fromDate) {
      const [y, m, d] = query.fromDate.slice(0, 10).split('-').map(Number);
      where.createdAt.gte = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0, 0) - indiaOffsetMs);
    }
    if (query.toDate) {
      const [y, m, d] = query.toDate.slice(0, 10).split('-').map(Number);
      where.createdAt.lte = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 23, 59, 59, 999) - indiaOffsetMs);
    }
  }
  if (query?.search?.trim()) {
    const q = query.search.trim();
    where.OR = [
      { id: { contains: q, mode: 'insensitive' } },
      { pickupAddress: { contains: q, mode: 'insensitive' } },
      { dropAddress: { contains: q, mode: 'insensitive' } },
      { driver: { fullName: { contains: q, mode: 'insensitive' } } },
      { driver: { phone: { contains: q } } },
      { vendor: { organizationName: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const page = Math.max(1, Number(query?.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query?.limit || 50)));
  const skip = (page - 1) * limit;

  const [trips, total, corporates] = await Promise.all([
    db.trip.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        requirementId: true,
        status: true,
        vehicleType: true,
        pickupAddress: true,
        dropAddress: true,
        reportingTime: true,
        createdAt: true,
        startedAt: true,
        completedAt: true,
        cancelledAt: true,
        pickupProximityNotifiedAt: true,
        driverRate: true,
        tollCharges: true,
        parkingCharges: true,
        totalDriverEarnings: true,
        vendor: {
          select: {
            id: true,
            organizationName: true,
            fullName: true,
            phone: true,
            corporateTenantId: true,
          },
        },
        driver: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            vehiclePlate: true,
            fleet: { select: { name: true } },
          },
        },
        assignment: { select: { assignedAt: true } },
        requirement: {
          select: {
            createdAt: true,
            totalAmount: true,
            quantity: true,
            corporateTenantId: true,
            pricingSnapshot: {
              select: { vendorPricePaise: true, driverPayoutPaise: true, grossSpreadPaise: true },
            },
          },
        },
        pricingSnapshot: {
          select: { vendorPricePaise: true, driverPayoutPaise: true, grossSpreadPaise: true },
        },
        reviews: { select: { rating: true }, take: 1 },
      },
    }),
    db.trip.count({ where }),
    db.corporateTenant.findMany({ select: { id: true, name: true } }).catch(() => []),
  ]);

  const corpMap = new Map<string, string>(corporates.map((c: any) => [c.id, c.name]));

  const items: AdminTripLifecycleItem[] = trips.map((t: any) => {
    const corpId = t.requirement?.corporateTenantId || t.vendor?.corporateTenantId || null;
    const isCorp = Boolean(corpId);
    const econ = computeTripEconomics(t);
    const endAnchor = t.completedAt || t.cancelledAt || null;
    const reqStart = t.requirement?.createdAt || t.createdAt;
    const arrivedAt = t.pickupProximityNotifiedAt || null;

    return {
      id: t.id,
      requirementId: t.requirementId,
      status: t.status,
      vehicleType: t.vehicleType,
      pickupAddress: t.pickupAddress,
      dropAddress: t.dropAddress,
      reportingTime: t.reportingTime.toISOString(),
      createdAt: t.createdAt.toISOString(),
      assignedAt: t.assignment?.assignedAt ? t.assignment.assignedAt.toISOString() : null,
      arrivedAt: arrivedAt ? arrivedAt.toISOString() : null,
      startedAt: t.startedAt ? t.startedAt.toISOString() : null,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      cancelledAt: t.cancelledAt ? t.cancelledAt.toISOString() : null,
      totalLifecycleMinutes: diffMinutes(reqStart, endAnchor),
      inTransitMinutes: diffMinutes(t.startedAt, t.completedAt),
      ...econ,
      bookedBy: {
        kind: isCorp ? 'CORPORATE' : 'VENDOR',
        id: isCorp ? corpId! : t.vendor.id,
        name:
          (isCorp ? corpMap.get(corpId!) : null) ||
          t.vendor.organizationName ||
          t.vendor.fullName,
        phone: t.vendor.phone,
        corporateTenantId: corpId,
      },
      driver: {
        id: t.driver.id,
        fullName: t.driver.fullName,
        phone: t.driver.phone,
        vehiclePlate: t.driver.vehiclePlate,
        fleetName: t.driver.fleet?.name || null,
      },
      rating: t.reviews?.[0]?.rating ?? null,
    };
  });

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getTripLifecycleDetail(db: DatabaseService, tripId: string) {
  const trip = await db.trip.findUnique({
    where: { id: tripId },
    select: {
      id: true,
      requirementId: true,
      assignmentId: true,
      status: true,
      vehicleType: true,
      pickupAddress: true,
      dropAddress: true,
      selectedRouteSummary: true,
      selectedRouteDistanceM: true,
      reportingTime: true,
      pickupProximityNotifiedAt: true,
      dropProximityNotifiedAt: true,
      arrivedAt: true,
      otpVerifiedAt: true,
      actualDistanceM: true,
      actualDurationSeconds: true,
      waitTimeSeconds: true,
      cancellationReason: true,
      startedAt: true,
      completedAt: true,
      cancelledAt: true,
      cancelledByRole: true,
      cancellationFineAmount: true,
      cancellationRefundAmount: true,
      driverRate: true,
      tollCharges: true,
      parkingCharges: true,
      totalDriverEarnings: true,
      createdAt: true,
      vendor: {
        select: {
          id: true,
          organizationName: true,
          fullName: true,
          phone: true,
          corporateTenantId: true,
        },
      },
      driver: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          vehicleType: true,
          vehicleModel: true,
          vehiclePlate: true,
          averageRating: true,
          fleet: { select: { id: true, name: true, code: true } },
        },
      },
      vehicle: {
        select: { id: true, registrationNumber: true, make: true, model: true },
      },
      assignment: {
        select: { id: true, status: true, assignedAt: true },
      },
      requirement: {
        select: {
          id: true,
          createdAt: true,
          reportingTime: true,
          status: true,
          quantity: true,
          assignedQuantity: true,
          dispatchWaves: true,
          totalAmount: true,
          corporateTenantId: true,
          pricingSnapshot: {
            select: { vendorPricePaise: true, driverPayoutPaise: true, grossSpreadPaise: true, hasEscort: true, escortFarePaise: true },
          },
          offers: {
            orderBy: [{ waveNumber: 'asc' }, { createdAt: 'asc' }],
            select: {
              id: true,
              waveNumber: true,
              offeredRate: true,
              status: true,
              distanceKm: true,
              etaMinutes: true,
              seenAt: true,
              respondedAt: true,
              expiresAt: true,
              declineReason: true,
              createdAt: true,
              driver: { select: { id: true, fullName: true, phone: true } },
            },
          },
        },
      },
      pricingSnapshot: {
        select: { vendorPricePaise: true, driverPayoutPaise: true, grossSpreadPaise: true, hasEscort: true, escortFarePaise: true },
      },
      events: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          eventType: true,
          latitude: true,
          longitude: true,
          metadata: true,
          createdAt: true,
        },
      },
      reviews: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          rating: true,
          feedback: true,
          createdAt: true,
          reviewer: { select: { fullName: true, role: true } },
        },
      },
    },
  });

  if (!trip) {
    throw new NotFoundException(`Trip ${tripId} not found`);
  }

  const client = db as any;
  const [corpTenant, dispatchWaves, positionCount] = await Promise.all([
    trip.requirement?.corporateTenantId
      ? db.corporateTenant
          .findUnique({
            where: { id: trip.requirement.corporateTenantId },
            select: { id: true, name: true, code: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
    client.dispatchWave?.findMany
      ? client.dispatchWave
          .findMany({
            where: { requirementId: trip.requirementId },
            orderBy: { waveNumber: 'asc' },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.tripPosition?.count
      ? client.tripPosition.count({ where: { tripId } }).catch(() => 0)
      : Promise.resolve(0),
  ]);

  const arrivedEvent = trip.events.find((e) => e.eventType === 'DRIVER_ARRIVED');
  const startedEvent = trip.events.find((e) => e.eventType === 'TRIP_STARTED');
  const completedEvent = trip.events.find((e) => e.eventType === 'TRIP_COMPLETED');
  const firstOfferAt = trip.requirement?.offers?.[0]?.createdAt || null;
  const arrivedAt = arrivedEvent?.createdAt || (trip as any).arrivedAt || trip.pickupProximityNotifiedAt || null;
  const startedAt = trip.startedAt || startedEvent?.createdAt || null;
  const completedAt = trip.completedAt || completedEvent?.createdAt || null;
  const reqCreatedAt = trip.requirement?.createdAt || trip.createdAt;
  const econ = computeTripEconomics(trip);

  const timeline = [
    {
      stage: 'REQUIREMENT_CREATED',
      label: 'Demand / Requirement Created',
      timestamp: reqCreatedAt.toISOString(),
      detail: `${trip.requirement?.quantity || 1} cab requested · ${trip.vehicleType}`,
    },
    ...(firstOfferAt
      ? [
          {
            stage: 'DISPATCH_STARTED',
            label: `Dispatch Offers Sent (${trip.requirement?.offers?.length || 0} offers)`,
            timestamp: firstOfferAt.toISOString(),
            detail: `${trip.requirement?.dispatchWaves || 1} wave(s) triggered`,
          },
        ]
      : []),
    ...(trip.assignment?.assignedAt
      ? [
          {
            stage: 'ASSIGNED',
            label: 'Driver Accepted & Assigned',
            timestamp: trip.assignment.assignedAt.toISOString(),
            detail: `${trip.driver.fullName} (${trip.driver.vehiclePlate || 'No plate'})`,
          },
        ]
      : []),
    ...(arrivedAt
      ? [
          {
            stage: 'ARRIVED',
            label: 'Driver Arrived at Pickup',
            timestamp: arrivedAt.toISOString(),
            detail: arrivedEvent ? 'Confirmed at pickup geofence' : 'Pickup proximity alert',
          },
        ]
      : []),
    ...(startedAt
      ? [
          {
            stage: 'STARTED',
            label: 'OTP Verified & Trip Started',
            timestamp: startedAt.toISOString(),
            detail: 'Trip active on route',
          },
        ]
      : []),
    ...(completedAt
      ? [
          {
            stage: 'COMPLETED',
            label: 'Trip Completed & Ledger Settled',
            timestamp: completedAt.toISOString(),
            detail: `Driver earned ₹${econ.driverTotalEarningInr}`,
          },
        ]
      : []),
    ...(trip.cancelledAt
      ? [
          {
            stage: 'CANCELLED',
            label: `Cancelled by ${trip.cancelledByRole || 'User'}`,
            timestamp: trip.cancelledAt.toISOString(),
            detail: `Refund ₹${Number(trip.cancellationRefundAmount || 0)} · Fine ₹${Number(trip.cancellationFineAmount || 0)}`,
          },
        ]
      : []),
  ];

  return {
    id: trip.id,
    status: trip.status,
    vehicleType: trip.vehicleType,
    pickupAddress: trip.pickupAddress,
    dropAddress: trip.dropAddress,
    selectedRouteSummary: trip.selectedRouteSummary,
    selectedRouteDistanceM: trip.selectedRouteDistanceM,
    telemetryPointCount: positionCount,
    reportingTime: trip.reportingTime.toISOString(),
    bookedBy: {
      kind: corpTenant ? 'CORPORATE' : 'VENDOR',
      id: corpTenant ? corpTenant.id : trip.vendor.id,
      name:
        corpTenant?.name || trip.vendor.organizationName || trip.vendor.fullName,
      phone: trip.vendor.phone,
      corporateCode: corpTenant?.code || null,
    },
    driver: {
      id: trip.driver.id,
      fullName: trip.driver.fullName,
      phone: trip.driver.phone,
      vehicleType: trip.driver.vehicleType,
      vehicleModel: trip.driver.vehicleModel,
      vehiclePlate:
        trip.vehicle?.registrationNumber || trip.driver.vehiclePlate,
      averageRating: trip.driver.averageRating,
      fleetName: trip.driver.fleet?.name || null,
      fleetCode: trip.driver.fleet?.code || null,
    },
    durations: {
      dispatchWaitMinutes: diffMinutes(reqCreatedAt, trip.assignment?.assignedAt),
      arrivalDelayMinutes:
        trip.reportingTime && arrivedAt
          ? Math.round((arrivedAt.getTime() - trip.reportingTime.getTime()) / 60000)
          : null,
      pickupWaitMinutes: diffMinutes(arrivedAt, startedAt),
      inTransitMinutes: diffMinutes(startedAt, completedAt),
      totalLifecycleMinutes: diffMinutes(reqCreatedAt, completedAt || trip.cancelledAt),
    },
    actuals: {
      otpVerifiedAt: (trip as any).otpVerifiedAt
        ? new Date((trip as any).otpVerifiedAt).toISOString()
        : null,
      actualDistanceM: (trip as any).actualDistanceM ?? null,
      actualDurationSeconds: (trip as any).actualDurationSeconds ?? null,
      waitTimeSeconds: (trip as any).waitTimeSeconds ?? null,
      cancellationReason: (trip as any).cancellationReason || null,
    },
    economics: {
      ...econ,
      hasEscort: Boolean((trip.pricingSnapshot ?? trip.requirement?.pricingSnapshot)?.hasEscort),
      escortFareInr:
        Number((trip.pricingSnapshot ?? trip.requirement?.pricingSnapshot)?.escortFarePaise || 0) /
        100,
      cancellationFineInr: Number(trip.cancellationFineAmount || 0),
      cancellationRefundInr: Number(trip.cancellationRefundAmount || 0),
    },
    timeline,
    dispatchWaves,
    offers: (trip.requirement?.offers || []).map((o: any) => ({
      id: o.id,
      waveNumber: o.waveNumber,
      driverId: o.driver.id,
      driverName: o.driver.fullName,
      driverPhone: o.driver.phone,
      offeredRate: Number(o.offeredRate),
      status: o.status,
      distanceKm: o.distanceKm,
      etaMinutes: o.etaMinutes,
      declineReason: o.declineReason,
      seenAt: o.seenAt ? o.seenAt.toISOString() : null,
      respondedAt: o.respondedAt ? o.respondedAt.toISOString() : null,
      createdAt: o.createdAt.toISOString(),
    })),
    events: trip.events
      .filter((e) => e.eventType !== 'LOCATION_PING')
      .map((e) => ({
        id: e.id,
        eventType: e.eventType,
        latitude: e.latitude != null ? Number(e.latitude) : null,
        longitude: e.longitude != null ? Number(e.longitude) : null,
        metadata: e.metadata,
        createdAt: e.createdAt.toISOString(),
      })),
    reviews: trip.reviews.map((r) => ({
      id: r.id,
      rating: r.rating,
      feedback: r.feedback,
      reviewerName: r.reviewer.fullName || r.reviewer.role,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function getRequirementsOverview(
  db: DatabaseService,
  query?: { status?: string; search?: string; page?: number; limit?: number },
) {
  const where: any = {};
  if (query?.status && query.status !== 'ALL') where.status = query.status;
  if (query?.search?.trim()) {
    const q = query.search.trim();
    where.OR = [
      { id: { contains: q, mode: 'insensitive' } },
      { pickupAddress: { contains: q, mode: 'insensitive' } },
      { dropAddress: { contains: q, mode: 'insensitive' } },
      { vendor: { organizationName: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const page = Math.max(1, Number(query?.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query?.limit || 50)));
  const skip = (page - 1) * limit;

  const [reqs, total, corporates] = await Promise.all([
    db.requirement.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        vendorId: true,
        corporateTenantId: true,
        vehicleType: true,
        quantity: true,
        assignedQuantity: true,
        pickupAddress: true,
        dropAddress: true,
        reportingTime: true,
        totalAmount: true,
        status: true,
        dispatchWaves: true,
        createdAt: true,
        vendor: { select: { organizationName: true, fullName: true, phone: true } },
        offers: { select: { status: true } },
        trips: {
          select: {
            id: true,
            status: true,
            driver: { select: { fullName: true, vehiclePlate: true } },
          },
        },
      },
    }),
    db.requirement.count({ where }),
    db.corporateTenant.findMany({ select: { id: true, name: true } }).catch(() => []),
  ]);

  const corpMap = new Map<string, string>(corporates.map((c: any) => [c.id, c.name]));

  const reqIds = reqs.map((r: any) => r.id);
  const client = db as any;
  const waveRows =
    reqIds.length > 0 && client.dispatchWave?.findMany
      ? await client.dispatchWave
          .findMany({
            where: { requirementId: { in: reqIds } },
            orderBy: { waveNumber: 'asc' },
          })
          .catch(() => [])
      : [];
  const waveMap = new Map<string, any[]>();
  for (const w of waveRows as any[]) {
    const arr = waveMap.get(w.requirementId) || [];
    arr.push({
      id: w.id,
      waveNumber: w.waveNumber,
      radiusKm: w.radiusKm != null ? Number(w.radiusKm) : null,
      candidatesFound: w.candidatesFound ?? 0,
      offersSent: w.offersSent ?? 0,
      outcome: w.outcome || 'COMPLETED',
      startedAt: w.startedAt ? new Date(w.startedAt).toISOString() : null,
    });
    waveMap.set(w.requirementId, arr);
  }

  const items = reqs.map((r: any) => {
    const offerCounts = { sent: 0, accepted: 0, declined: 0, expired: 0 };
    for (const o of r.offers || []) {
      if (o.status === 'ACCEPTED') offerCounts.accepted++;
      else if (o.status === 'DECLINED') offerCounts.declined++;
      else if (o.status === 'EXPIRED') offerCounts.expired++;
      else offerCounts.sent++;
    }
    return {
      id: r.id,
      status: r.status,
      vehicleType: r.vehicleType,
      quantity: r.quantity,
      assignedQuantity: r.assignedQuantity,
      pickupAddress: r.pickupAddress,
      dropAddress: r.dropAddress,
      reportingTime: r.reportingTime.toISOString(),
      totalAmount: Number(r.totalAmount || 0),
      dispatchWaves: r.dispatchWaves,
      dispatchWavesList: waveMap.get(r.id) || [],
      createdAt: r.createdAt.toISOString(),
      clientKind: r.corporateTenantId ? ('CORPORATE' as const) : ('VENDOR' as const),
      clientName:
        (r.corporateTenantId ? corpMap.get(r.corporateTenantId) : null) ||
        r.vendor?.organizationName ||
        r.vendor?.fullName ||
        'Client',
      offerSummary: offerCounts,
      trips: (r.trips || []).map((t: any) => ({
        id: t.id,
        status: t.status,
        driverName: t.driver?.fullName,
        vehiclePlate: t.driver?.vehiclePlate,
      })),
    };
  });

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getFrequencyCohortReport(db: DatabaseService) {
  const now = new Date();
  const cutoff90d = new Date(now.getTime() - 90 * 86_400_000);
  const cutoff30d = new Date(now.getTime() - 30 * 86_400_000);

  const [vendors, corporates, requirements, routes] = await Promise.all([
    db.vendor.findMany({
      where: { corporateTenantId: null },
      select: { id: true, organizationName: true, fullName: true, phone: true },
    }),
    db.corporateTenant.findMany({
      select: { id: true, name: true, code: true, status: true },
    }),
    db.requirement.findMany({
      where: { createdAt: { gte: cutoff90d } },
      select: {
        id: true,
        vendorId: true,
        corporateTenantId: true,
        totalAmount: true,
        createdAt: true,
      },
    }),
    (db as any).corporateRoute?.findMany
      ? (db as any).corporateRoute.findMany({
          where: { createdAt: { gte: cutoff90d } },
          select: { id: true, tenantId: true, createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  type ActivityAgg = {
    days30: Set<string>;
    weeks30: Set<string>;
    count30: number;
    count90: number;
    spendInr90: number;
    lastBookingAt: Date | null;
  };

  const toDayKey = (d: Date) => d.toISOString().slice(0, 10);
  const toWeekKey = (d: Date) => {
    const start = new Date(d);
    start.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return start.toISOString().slice(0, 10);
  };

  const classifyCadence = (agg: ActivityAgg) => {
    if (agg.count90 === 0) return 'DORMANT';
    if (agg.count30 === 0) return 'OCCASIONAL';
    if (agg.days30.size >= 18) return 'DAILY';
    if (agg.weeks30.size >= 3) return 'WEEKLY';
    if (agg.weeks30.size === 2) return 'BIWEEKLY';
    return 'MONTHLY';
  };

  const vendorMap = new Map<string, ActivityAgg>();
  const corpMap = new Map<string, ActivityAgg>();

  const touch = (map: Map<string, ActivityAgg>, key: string, dt: Date, amountInr = 0) => {
    let cur = map.get(key);
    if (!cur) {
      cur = {
        days30: new Set(),
        weeks30: new Set(),
        count30: 0,
        count90: 0,
        spendInr90: 0,
        lastBookingAt: null,
      };
      map.set(key, cur);
    }
    cur.count90 += 1;
    cur.spendInr90 += amountInr;
    if (!cur.lastBookingAt || dt > cur.lastBookingAt) cur.lastBookingAt = dt;
    if (dt >= cutoff30d) {
      cur.count30 += 1;
      cur.days30.add(toDayKey(dt));
      cur.weeks30.add(toWeekKey(dt));
    }
  };

  for (const r of requirements) {
    if (r.corporateTenantId) {
      touch(corpMap, r.corporateTenantId, r.createdAt, Number(r.totalAmount || 0));
    } else {
      touch(vendorMap, r.vendorId, r.createdAt, Number(r.totalAmount || 0));
    }
  }
  for (const rt of routes as any[]) {
    touch(corpMap, rt.tenantId, rt.createdAt, 0);
  }

  const vendorCohorts = vendors.map((v) => {
    const agg = vendorMap.get(v.id) || {
      days30: new Set(),
      weeks30: new Set(),
      count30: 0,
      count90: 0,
      spendInr90: 0,
      lastBookingAt: null,
    };
    return {
      entityType: 'VENDOR' as const,
      id: v.id,
      name: v.organizationName || v.fullName,
      phone: v.phone,
      cadence: classifyCadence(agg),
      activeDays30d: agg.days30.size,
      bookings30d: agg.count30,
      bookings90d: agg.count90,
      avgWeeklyBookings: Math.round((agg.count30 / 4.28) * 10) / 10,
      totalValueInr90d: Math.round(agg.spendInr90),
      lastBookingAt: agg.lastBookingAt ? agg.lastBookingAt.toISOString() : null,
    };
  });

  const corporateCohorts = corporates.map((c) => {
    const agg = corpMap.get(c.id) || {
      days30: new Set(),
      weeks30: new Set(),
      count30: 0,
      count90: 0,
      spendInr90: 0,
      lastBookingAt: null,
    };
    return {
      entityType: 'CORPORATE' as const,
      id: c.id,
      name: c.name,
      phone: null,
      cadence: classifyCadence(agg),
      activeDays30d: agg.days30.size,
      bookings30d: agg.count30,
      bookings90d: agg.count90,
      avgWeeklyBookings: Math.round((agg.count30 / 4.28) * 10) / 10,
      totalValueInr90d: Math.round(agg.spendInr90),
      lastBookingAt: agg.lastBookingAt ? agg.lastBookingAt.toISOString() : null,
    };
  });

  const allCohorts = [...corporateCohorts, ...vendorCohorts].sort(
    (a, b) => b.bookings30d - a.bookings30d || b.bookings90d - a.bookings90d,
  );

  const summary = {
    DAILY: allCohorts.filter((c) => c.cadence === 'DAILY').length,
    WEEKLY: allCohorts.filter((c) => c.cadence === 'WEEKLY').length,
    BIWEEKLY: allCohorts.filter((c) => c.cadence === 'BIWEEKLY').length,
    MONTHLY: allCohorts.filter((c) => c.cadence === 'MONTHLY').length,
    OCCASIONAL: allCohorts.filter((c) => c.cadence === 'OCCASIONAL').length,
    DORMANT: allCohorts.filter((c) => c.cadence === 'DORMANT').length,
  };

  return { summary, accounts: allCohorts };
}
