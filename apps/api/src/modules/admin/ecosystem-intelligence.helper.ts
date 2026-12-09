import { NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

export async function getCorporateIntelligence(db: DatabaseService, tenantId: string) {
  const tenant = await db.corporateTenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, code: true, status: true },
  });
  if (!tenant) {
    throw new NotFoundException(`Corporate tenant ${tenantId} not found`);
  }

  const client = db as any;
  const now = new Date();
  const since30d = new Date(now.getTime() - 30 * 86_400_000);
  const since24h = new Date(now.getTime() - 24 * 3_600_000);

  const [
    routes,
    stopsWithArrival,
    telemetryRows,
    feedbackRows,
    pendingNoShows,
    pendingAddresses,
    pendingManagerReqs,
    customRequirements,
    invoiceLines,
    latestPolicy,
    holidays,
  ] = await Promise.all([
    client.corporateRoute?.findMany
      ? client.corporateRoute
          .findMany({
            where: { tenantId, createdAt: { gte: since30d } },
            orderBy: { shiftDate: 'desc' },
            take: 100,
            select: {
              id: true,
              shiftDate: true,
              shiftTime: true,
              direction: true,
              vehicleCategory: true,
              status: true,
              atRisk: true,
              assignedPassengerCount: true,
              driver: { select: { fullName: true, vehiclePlate: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateRouteStop?.findMany
      ? client.corporateRouteStop
          .findMany({
            where: {
              route: { tenantId },
              actualArrivalTime: { not: null },
              createdAt: { gte: since30d },
            },
            select: { plannedEta: true, actualArrivalTime: true, status: true },
            take: 300,
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateVehiclePosition?.findMany
      ? client.corporateVehiclePosition
          .findMany({
            where: { tenantId, receivedAt: { gte: since24h } },
            orderBy: { receivedAt: 'desc' },
            take: 250,
            select: { speedKph: true, batteryPct: true, accuracyM: true, receivedAt: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateTripFeedback?.findMany
      ? client.corporateTripFeedback
          .findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: {
              id: true,
              rating: true,
              feltSafe: true,
              tags: true,
              comment: true,
              createdAt: true,
              driver: { select: { fullName: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateNoShowReactivationRequest?.findMany
      ? client.corporateNoShowReactivationRequest
          .findMany({
            where: { tenantId, status: 'PENDING' },
            orderBy: { submittedAt: 'desc' },
            take: 25,
            select: {
              id: true,
              monthKey: true,
              explanation: true,
              submittedAt: true,
              employee: { select: { fullName: true, employeeCode: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateAddressRequest?.findMany
      ? client.corporateAddressRequest
          .findMany({
            where: { tenantId, status: 'PENDING' },
            orderBy: { createdAt: 'desc' },
            take: 25,
            select: {
              id: true,
              proposedAddress: true,
              createdAt: true,
              employee: { select: { fullName: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateManagerRequest?.findMany
      ? client.corporateManagerRequest
          .findMany({
            where: { tenantId, status: 'PENDING' },
            orderBy: { createdAt: 'desc' },
            take: 25,
            select: {
              id: true,
              type: true,
              reason: true,
              createdAt: true,
              employee: { select: { fullName: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    db.requirement
      .findMany({
        where: { corporateTenantId: tenantId, createdAt: { gte: since30d } },
        select: { id: true, status: true, totalAmount: true },
      })
      .catch(() => []),
    client.corporateInvoiceLine?.findMany
      ? client.corporateInvoiceLine
          .findMany({
            where: { invoice: { tenantId }, createdAt: { gte: since30d } },
            select: { amountPaise: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.corporateTenantPolicy?.findFirst
      ? client.corporateTenantPolicy
          .findFirst({
            where: { tenantId },
            orderBy: { version: 'desc' },
          })
          .catch(() => null)
      : Promise.resolve(null),
    client.corporateHoliday?.findMany
      ? client.corporateHoliday
          .findMany({
            where: { tenantId },
            orderBy: { holidayDate: 'asc' },
            take: 20,
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  let onTimeCount = 0;
  for (const s of stopsWithArrival as any[]) {
    const delayMs =
      new Date(s.actualArrivalTime).getTime() - new Date(s.plannedEta).getTime();
    if (delayMs <= 10 * 60_000) onTimeCount++;
  }
  const onTimeSlaPct =
    stopsWithArrival.length > 0
      ? Math.round((onTimeCount / stopsWithArrival.length) * 1000) / 10
      : 100;

  const validFeedback = feedbackRows as any[];
  const avgRating =
    validFeedback.length > 0
      ? Math.round(
          (validFeedback.reduce((s, f) => s + Number(f.rating || 0), 0) /
            validFeedback.length) *
            10,
        ) / 10
      : null;
  const feltSafeRows = validFeedback.filter((f) => typeof f.feltSafe === 'boolean');
  const feltSafePct =
    feltSafeRows.length > 0
      ? Math.round(
          (feltSafeRows.filter((f) => f.feltSafe).length / feltSafeRows.length) *
            100,
        )
      : null;

  const tagCounts = new Map<string, number>();
  for (const f of validFeedback) {
    for (const tag of f.tags || []) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }

  const telemetrySamples = telemetryRows as any[];
  const speedSamples = telemetrySamples.filter((p) => typeof p.speedKph === 'number');
  const avgSpeedKph =
    speedSamples.length > 0
      ? Math.round(
          speedSamples.reduce((s, p) => s + p.speedKph, 0) / speedSamples.length,
        )
      : 0;
  const overspeedAlerts = speedSamples.filter((p) => p.speedKph > 80).length;
  const lowBatteryPings = telemetrySamples.filter(
    (p) => typeof p.batteryPct === 'number' && p.batteryPct < 20,
  ).length;

  const customSpendInr = customRequirements.reduce(
    (s, r) => s + Number(r.totalAmount || 0),
    0,
  );
  const shiftSpendInr = (invoiceLines as any[]).reduce(
    (s, l) => s + Number(l.amountPaise || 0) / 100,
    0,
  );

  return {
    tenant,
    summary: {
      routes30d: routes.length,
      atRiskRoutes: (routes as any[]).filter((r) => r.atRisk).length,
      onTimeSlaPct,
      avgRating,
      feltSafePct,
      feedbackCount: validFeedback.length,
      pendingRequestsTotal:
        pendingNoShows.length + pendingAddresses.length + pendingManagerReqs.length,
      customBookings30d: customRequirements.length,
      customSpendInr: Math.round(customSpendInr),
      shiftSpendInr: Math.round(shiftSpendInr),
    },
    telemetryHealth: {
      pings24h: telemetrySamples.length,
      avgSpeedKph,
      overspeedAlerts,
      lowBatteryPings,
      lastPingAt: telemetrySamples[0]?.receivedAt || null,
    },
    routes: (routes as any[]).slice(0, 20).map((r) => ({
      id: r.id,
      shiftDate: r.shiftDate,
      shiftTime: r.shiftTime,
      direction: r.direction,
      vehicleCategory: r.vehicleCategory,
      status: r.status,
      atRisk: r.atRisk,
      passengers: r.assignedPassengerCount,
      driverName: r.driver?.fullName || null,
      vehiclePlate: r.driver?.vehiclePlate || null,
    })),
    safetyFeedback: {
      topTags: Array.from(tagCounts.entries())
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      recent: validFeedback.slice(0, 12).map((f) => ({
        id: f.id,
        rating: f.rating,
        feltSafe: f.feltSafe,
        tags: f.tags || [],
        comment: f.comment,
        driverName: f.driver?.fullName || null,
        createdAt: f.createdAt,
      })),
    },
    pendingQueues: {
      noShowReactivations: pendingNoShows,
      addressRequests: pendingAddresses,
      managerRequests: pendingManagerReqs,
    },
    policy: latestPolicy,
    holidays,
  };
}

export async function getFleetIntelligence(db: DatabaseService, fleetId: string) {
  const client = db as any;
  const fleet = await client.fleet?.findUnique({
    where: { id: fleetId },
    select: {
      id: true,
      name: true,
      code: true,
      status: true,
      drivers: {
        select: {
          id: true,
          fullName: true,
          verificationStatus: true,
          availabilityStatus: true,
          totalTrips: true,
        },
      },
      adminUsers: {
        select: {
          id: true,
          fullName: true,
          role: true,
          status: true,
          lastLoginAt: true,
        },
      },
      shifts: {
        orderBy: { shiftStart: 'desc' },
        take: 40,
        select: {
          id: true,
          title: true,
          shiftStart: true,
          shiftEnd: true,
          status: true,
          driver: { select: { id: true, fullName: true } },
        },
      },
      incentives: {
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          id: true,
          name: true,
          type: true,
          targetTrips: true,
          requiredDurationMinutes: true,
          rewardAmount: true,
          status: true,
          startsAt: true,
          endsAt: true,
          progresses: {
            select: { id: true, completedCount: true, activeMinutes: true, qualified: true },
          },
        },
      },
    },
  });

  if (!fleet) {
    throw new NotFoundException(`Fleet ${fleetId} not found`);
  }

  const shifts: any[] = fleet.shifts || [];
  const shiftSummary = {
    total: shifts.length,
    scheduled: shifts.filter((s) => s.status === 'SCHEDULED').length,
    active: shifts.filter((s) => s.status === 'ACTIVE').length,
    completed: shifts.filter((s) => s.status === 'COMPLETED').length,
    cancelled: shifts.filter((s) => s.status === 'CANCELLED').length,
  };

  const incentives = (fleet.incentives || []).map((inc: any) => {
    const progs: any[] = inc.progresses || [];
    const qualifiedCount = progs.filter((p) => p.qualified).length;
    const rewardInr = Number(inc.rewardAmount || 0);
    return {
      id: inc.id,
      name: inc.name,
      type: inc.type,
      targetTrips: inc.targetTrips,
      requiredDurationMinutes: inc.requiredDurationMinutes,
      rewardAmount: rewardInr,
      status: inc.status,
      startsAt: inc.startsAt,
      endsAt: inc.endsAt,
      enrolledDrivers: progs.length,
      qualifiedDrivers: qualifiedCount,
      estimatedPayoutInr: Math.round(qualifiedCount * rewardInr),
    };
  });

  const drivers: any[] = fleet.drivers || [];
  return {
    fleet: { id: fleet.id, name: fleet.name, code: fleet.code, status: fleet.status },
    driverHealth: {
      total: drivers.length,
      verified: drivers.filter((d) => d.verificationStatus === 'VERIFIED').length,
      availableNow: drivers.filter((d) => d.availabilityStatus === 'AVAILABLE').length,
      zeroCompletedTrips: drivers.filter((d) => (d.totalTrips || 0) === 0).length,
    },
    shiftSummary,
    shifts: shifts.slice(0, 20).map((s) => ({
      id: s.id,
      title: s.title,
      driverName: s.driver?.fullName || 'Driver',
      shiftStart: s.shiftStart,
      shiftEnd: s.shiftEnd,
      status: s.status,
    })),
    incentiveRoi: {
      totalCampaigns: incentives.length,
      totalQualifiedSlots: incentives.reduce((s: number, i: any) => s + i.qualifiedDrivers, 0),
      totalEstimatedLiabilityInr: incentives.reduce(
        (s: number, i: any) => s + i.estimatedPayoutInr,
        0,
      ),
      campaigns: incentives,
    },
    portalLogins: (fleet.adminUsers || []).map((u: any) => ({
      id: u.id,
      fullName: u.fullName,
      role: u.role,
      status: u.status,
      lastLoginAt: u.lastLoginAt,
    })),
  };
}

export async function getVendorIntelligence(db: DatabaseService, vendorId: string) {
  const vendor = await db.vendor.findUnique({
    where: { id: vendorId },
    select: {
      id: true,
      organizationName: true,
      fullName: true,
      verificationStatus: true,
      escrowBalance: true,
      corporateTenantId: true,
      createdAt: true,
    },
  });
  if (!vendor) {
    throw new NotFoundException(`Vendor ${vendorId} not found`);
  }

  const now = new Date();
  const cutoff30d = new Date(now.getTime() - 30 * 86_400_000);
  const cutoff90d = new Date(now.getTime() - 90 * 86_400_000);

  const [corpTenant, requirements, payments, ledgerEntries] = await Promise.all([
    vendor.corporateTenantId
      ? db.corporateTenant
          .findUnique({
            where: { id: vendor.corporateTenantId },
            select: { id: true, name: true, code: true, status: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
    db.requirement.findMany({
      where: { vendorId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        status: true,
        vehicleType: true,
        quantity: true,
        pickupAddress: true,
        dropAddress: true,
        totalAmount: true,
        createdAt: true,
      },
    }),
    db.payment.findMany({
      where: { vendorId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        amount: true,
        status: true,
        paymentMethod: true,
        transactionRef: true,
        createdAt: true,
      },
    }),
    db.ledgerEntry.findMany({
      where: { accountType: 'VENDOR', accountId: vendorId },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: {
        id: true,
        entryType: true,
        amount: true,
        balanceAfter: true,
        referenceType: true,
        description: true,
        createdAt: true,
      },
    }),
  ]);

  const activeDays30 = new Set<string>();
  const weeks30 = new Set<string>();
  let bookings30d = 0;
  let bookings90d = 0;
  for (const r of requirements) {
    if (r.createdAt >= cutoff90d) bookings90d++;
    if (r.createdAt >= cutoff30d) {
      bookings30d++;
      activeDays30.add(r.createdAt.toISOString().slice(0, 10));
      const d = new Date(r.createdAt);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      weeks30.add(d.toISOString().slice(0, 10));
    }
  }

  let cadence: 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY' | 'OCCASIONAL' | 'DORMANT' = 'DORMANT';
  if (bookings90d === 0) cadence = 'DORMANT';
  else if (bookings30d === 0) cadence = 'OCCASIONAL';
  else if (activeDays30.size >= 18) cadence = 'DAILY';
  else if (weeks30.size >= 3) cadence = 'WEEKLY';
  else if (weeks30.size === 2) cadence = 'BIWEEKLY';
  else cadence = 'MONTHLY';

  const lastReqAt = requirements[0]?.createdAt || null;
  const daysSinceLastBooking = lastReqAt
    ? Math.max(0, Math.floor((now.getTime() - lastReqAt.getTime()) / 86_400_000))
    : null;
  const noDriverAvailableCount = requirements.filter(
    (r) => r.status === 'NO_DRIVER_AVAILABLE',
  ).length;
  const fulfilledCount = requirements.filter((r) =>
    ['FULFILLED', 'IN_PROGRESS', 'COMPLETED'].includes(r.status),
  ).length;

  const totalSpentInr = payments
    .filter((p) => p.status === 'CAPTURED')
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  const timeline = [
    ...ledgerEntries.map((l) => ({
      id: `led-${l.id}`,
      kind: 'LEDGER' as const,
      title: `${l.entryType} · ${l.referenceType}`,
      subtitle: l.description,
      amountInr: Number(l.amount || 0),
      status: l.entryType,
      timestamp: l.createdAt.toISOString(),
    })),
    ...payments.slice(0, 20).map((p) => ({
      id: `pay-${p.id}`,
      kind: 'PAYMENT' as const,
      title: `Payment (${p.paymentMethod || 'ONLINE'})`,
      subtitle: p.transactionRef || p.id.slice(0, 8),
      amountInr: Number(p.amount || 0),
      status: p.status,
      timestamp: p.createdAt.toISOString(),
    })),
    ...requirements.slice(0, 20).map((r) => ({
      id: `req-${r.id}`,
      kind: 'REQUIREMENT' as const,
      title: `Booking Request · ${r.vehicleType} (${r.quantity}x)`,
      subtitle: `${r.pickupAddress.split(',')[0]} → ${r.dropAddress.split(',')[0]}`,
      amountInr: Number(r.totalAmount || 0),
      status: r.status,
      timestamp: r.createdAt.toISOString(),
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 40);

  return {
    vendor: {
      id: vendor.id,
      organizationName: vendor.organizationName,
      fullName: vendor.fullName,
      escrowBalanceInr: Number(vendor.escrowBalance || 0),
      corporateProxy: corpTenant,
    },
    cadence: {
      segment: cadence,
      activeDays30d: activeDays30.size,
      bookings30d,
      bookings90d,
      avgWeeklyBookings: Math.round((bookings30d / 4.28) * 10) / 10,
      daysSinceLastBooking,
      fulfilmentRatePct:
        requirements.length > 0
          ? Math.round((fulfilledCount / requirements.length) * 1000) / 10
          : 0,
      noDriverAvailableCount,
      totalSpentInr: Math.round(totalSpentInr),
    },
    timeline,
  };
}
