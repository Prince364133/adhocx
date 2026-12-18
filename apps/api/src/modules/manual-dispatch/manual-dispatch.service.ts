import { Injectable, BadRequestException, ConflictException, Logger, NotFoundException, Optional } from '@nestjs/common';
import {
  AuthUserDto,
  CreateOpsManualOfferDto,
  ManualQueueReason,
  NotificationType,
  OfferSource,
  OfferStatus,
  OpsDispatchConfigDto,
  OpsDriverEligibilityDto,
  OpsDriverSearchQueryDto,
  OpsManualAssignmentSummaryDto,
  OpsManualDispatchMetricsDto,
  OpsManualOfferResponseDto,
  OpsManualOfferSummaryDto,
  OpsManualRequirementDetailDto,
  OpsManualRequirementListItemDto,
  OpsManualRequirementQueryDto,
  OpsOnlineDriverDto,
  OpsOnlineDriverQueryDto,
  OpsRoutePointDto,
  RequirementDispatchPolicy,
  RequirementStatus,
  UpdateOpsDispatchConfigDto,
} from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { LocationsService } from '../locations/locations.service';
import { GoogleMapsService } from '../locations/google-maps.service';
import { OpsDispatchConfigService } from '../dispatch/ops-dispatch-config.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { PickupRadiusConfig } from '../dispatch/pickup-radius';
import { DistancePricingService } from '../pricing/distance-pricing.service';
import { calculateTierMaxSeats } from '../pricing/pricing.service';
import { RedisService } from '../../redis/redis.service';

const OPS_CHANNEL = 'ops:manual-dispatch';
/** PRD ALLOC-06 / ADM-07: max 12h of committed trip time in a rolling 24h window. */
const OPS_MAX_DUTY_HOURS = 12;
/** PRD ALLOC-01: minimum turnaround between duties. */
const OPS_TURNAROUND_MINUTES = 30;
/** Fallback trip duration when no distance/actuals are known (matches corporate eligibility). */
const DEFAULT_TRIP_SECONDS = 5400;
/** Assumed urban speed for requirement window estimates. */
const EST_SPEED_KPH = 25;
const OPEN_STATUSES: RequirementStatus[] = [
  RequirementStatus.POSTED,
  RequirementStatus.DISPATCHING,
  RequirementStatus.PARTIALLY_FULFILLED,
  RequirementStatus.NO_DRIVER_AVAILABLE,
];
const TERMINAL_STATUSES: RequirementStatus[] = [
  RequirementStatus.CANCELLED,
  RequirementStatus.COMPLETED,
  RequirementStatus.FULFILLED,
];
const normalizeVehicle = (v?: string | null) =>
  String(v ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');

/** Explicit vehicle fields used by manual dispatch (avoids selecting newer unmigrated columns). */
const MANUAL_DISPATCH_VEHICLE_SELECT = {
  id: true,
  vehicleType: true,
  model: true,
  registrationNumber: true,
  seatCapacity: true,
  insuranceExpiry: true,
  fitnessExpiry: true,
  permitExpiry: true,
  pucExpiry: true,
} as const;

interface DriverTripWindow {
  startMs: number;
  endMs: number;
  status: string;
}

/** Batched per-driver duty/overlap data for eligibility (loaded once per request). */
interface DriverDutyProfile {
  /** Committed trip seconds inside the rolling 24h window before the requirement's reporting time. */
  dutySeconds24h: number;
  /** Time windows of the driver's non-terminal trips for overlap checks. */
  activeWindows: DriverTripWindow[];
}

@Injectable()
export class ManualDispatchService {
  private readonly logger = new Logger(ManualDispatchService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly opsConfigService: OpsDispatchConfigService,
    private readonly locations: LocationsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly distancePricing: DistancePricingService,
    private readonly googleMaps: GoogleMapsService,
    private readonly dispatch: DispatchService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  getConfig(): Promise<OpsDispatchConfigDto> {
    return this.opsConfigService.getConfig();
  }

  updateConfig(dto: UpdateOpsDispatchConfigDto, user: AuthUserDto): Promise<OpsDispatchConfigDto> {
    return this.opsConfigService.updateConfig(dto, user);
  }

  /** Queue-depth, offer-funnel and config snapshot for the ops observability strip. */
  async getMetrics(): Promise<OpsManualDispatchMetricsDto> {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 3600 * 1000);
    const [queueGroups, oldest, pendingOffers, outcomeGroups, queuedLast24h, config] = await Promise.all([
      this.db.requirement.groupBy({
        by: ['manualQueueReason'],
        where: { manualQueueAt: { not: null }, status: { in: OPEN_STATUSES } },
        _count: { _all: true },
      }),
      this.db.requirement.findFirst({
        where: { manualQueueAt: { not: null }, status: { in: OPEN_STATUSES } },
        orderBy: { manualQueueAt: 'asc' },
        select: { manualQueueAt: true },
      }),
      this.db.offer.count({
        where: { source: OfferSource.OPS_MANUAL, status: OfferStatus.SENT, expiresAt: { gt: now } },
      }),
      this.db.offer.groupBy({
        by: ['status'],
        where: { source: OfferSource.OPS_MANUAL, createdAt: { gte: dayAgo } },
        _count: { _all: true },
      }),
      this.db.requirement.count({ where: { manualQueueAt: { gte: dayAgo }, status: { in: OPEN_STATUSES } } }),
      this.opsConfigService.getConfig(),
    ]);

    const queueDepthByReason: Record<string, number> = {};
    for (const g of queueGroups ?? []) {
      queueDepthByReason[String(g.manualQueueReason ?? 'UNKNOWN')] = g._count._all;
    }
    const offerOutcomes24h: Record<string, number> = {};
    for (const g of outcomeGroups ?? []) {
      offerOutcomes24h[String(g.status)] = g._count._all;
    }
    const decided =
      (offerOutcomes24h[OfferStatus.ACCEPTED] ?? 0) +
      (offerOutcomes24h[OfferStatus.DECLINED] ?? 0) +
      (offerOutcomes24h[OfferStatus.EXPIRED] ?? 0) +
      (offerOutcomes24h[OfferStatus.CANCELLED] ?? 0);
    const accepted = offerOutcomes24h[OfferStatus.ACCEPTED] ?? 0;

    return {
      queueDepthByReason,
      oldestQueuedAgeMs: oldest?.manualQueueAt ? now.getTime() - new Date(oldest.manualQueueAt).getTime() : null,
      pendingManualOffers: pendingOffers,
      offerOutcomes24h,
      offerAcceptRate24h: decided > 0 ? accepted / decided : null,
      queuedLast24h,
      automationEnabled: config.automationEnabled,
      manualAssignmentEnabled: config.manualAssignmentEnabled,
      manualOfferTtlSeconds: config.manualOfferTtlSeconds,
    };
  }

  async listRequirements(query: OpsManualRequirementQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};

    if (query.status) where.status = query.status;
    if (query.vehicleType) where.vehicleType = { equals: query.vehicleType, mode: 'insensitive' };
    if (query.batchId) where.batchId = query.batchId;
    if (query.dispatchPolicy) where.dispatchPolicy = query.dispatchPolicy;

    const queue = query.queue ?? 'NEEDS_MANUAL';
    if (queue === 'NEEDS_MANUAL') {
      where.manualQueueAt = { not: null };
      where.status = { in: OPEN_STATUSES };
    } else if (queue === 'ALL_ACTIVE') {
      where.status = { in: OPEN_STATUSES };
    } else if (queue === 'OFFERS_PENDING') {
      where.offers = { some: { status: OfferStatus.SENT } };
      where.status = { in: OPEN_STATUSES };
    } else if (queue === 'IN_PROGRESS') {
      where.status = {
        in: [RequirementStatus.PARTIALLY_FULFILLED, RequirementStatus.FULFILLED, RequirementStatus.IN_PROGRESS],
      };
      where.assignments = {
        some: { trip: { status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] } } },
      };
    } else if (queue === 'COMPLETED') {
      where.status = { in: [RequirementStatus.COMPLETED] };
    } else if (query.includeCompleted === 'true') {
      where.status = { in: [...OPEN_STATUSES, RequirementStatus.FULFILLED, RequirementStatus.IN_PROGRESS, RequirementStatus.COMPLETED] };
    } else {
      where.status = { in: OPEN_STATUSES };
    }

    if (query.search) {
      where.OR = [
        { pickupAddress: { contains: query.search, mode: 'insensitive' } },
        { dropAddress: { contains: query.search, mode: 'insensitive' } },
        { notes: { contains: query.search, mode: 'insensitive' } },
        { batchId: { contains: query.search, mode: 'insensitive' } },
        { vendor: { organizationName: { contains: query.search, mode: 'insensitive' } } },
        { vendor: { phone: { contains: query.search } } },
        { vendor: { user: { fullName: { contains: query.search, mode: 'insensitive' } } } },
        { vendor: { user: { phone: { contains: query.search } } } },
      ];
    }

    const [items, total] = await Promise.all([
      this.db.requirement.findMany({
        where,
        include: {
          vendor: { include: { user: true } },
          offers: { select: { id: true, status: true, source: true, expiresAt: true } },
          pricingSnapshot: { select: { hasEscort: true } },
        },
        orderBy: [{ manualQueueAt: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.db.requirement.count({ where }),
    ]);

    const now = Date.now();
    const mapped = items
      .filter((r: any) => r.quantity > r.assignedQuantity || query.includeCompleted === 'true' || queue === 'COMPLETED' || queue === 'IN_PROGRESS')
      .map((r: any) => this.toListItem(r, now));

    return { items: mapped, total, page, pageSize: limit };
  }

  async getRequirement(id: string): Promise<OpsManualRequirementDetailDto> {
    const requirement = await this.db.requirement.findUnique({
      where: { id },
      include: {
        vendor: { include: { user: true } },
        offers: {
          include: {
            driver: { include: { user: true, vehicles: { take: 1, select: MANUAL_DISPATCH_VEHICLE_SELECT } } },
          },
          orderBy: { createdAt: 'desc' },
        },
        assignments: {
          include: {
            driver: { include: { user: true, vehicles: { take: 1, select: MANUAL_DISPATCH_VEHICLE_SELECT } } },
            trip: { select: { id: true, status: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        pricingSnapshot: true,
      },
    });
    if (!requirement) throw new NotFoundException('Requirement not found');

    const base = this.toListItem(requirement, Date.now());
    const offers: OpsManualOfferSummaryDto[] = (requirement.offers ?? []).map((o: any) => ({
      id: o.id,
      requirementId: o.requirementId,
      driverId: o.driverId,
      driverName: o.driver?.fullName || o.driver?.user?.fullName,
      driverPhone: o.driver?.phone || o.driver?.user?.phone,
      vehicleType: o.vehicleType,
      vehicleModel: o.driver?.vehicleModel || o.driver?.vehicles?.[0]?.model,
      vehiclePlate: o.driver?.vehiclePlate || o.driver?.vehicles?.[0]?.registrationNumber,
      offeredRate: Number(o.offeredRate),
      status: o.status,
      source: o.source,
      waveNumber: o.waveNumber,
      createdAt: o.createdAt.toISOString(),
      expiresAt: o.expiresAt.toISOString(),
      respondedAt: o.respondedAt?.toISOString(),
    }));
    const assignments: OpsManualAssignmentSummaryDto[] = (requirement.assignments ?? []).map((a: any) => ({
      id: a.id,
      requirementId: a.requirementId,
      driverId: a.driverId,
      driverName: a.driver?.fullName || a.driver?.user?.fullName,
      driverPhone: a.driver?.phone || a.driver?.user?.phone,
      vehiclePlate: a.driver?.vehiclePlate || a.driver?.vehicles?.[0]?.registrationNumber,
      tripId: a.trip?.id,
      tripStatus: a.trip?.status,
      status: a.status,
      createdAt: a.createdAt.toISOString(),
    }));

    const points = this.routePoints(requirement);
    let encodedPolyline: string | undefined;
    let routeDistanceKm: number | undefined;
    let routeDurationMinutes: number | undefined;
    if (points.length >= 2 && this.googleMaps?.computeOptimizedMultiStopRoute) {
      try {
        const roadRoute = await this.googleMaps.computeOptimizedMultiStopRoute(
          points.map((p) => ({ latitude: p.latitude, longitude: p.longitude })),
        );
        if (roadRoute) {
          encodedPolyline = roadRoute.encodedPolyline;
          routeDistanceKm = roadRoute.distanceKm;
          routeDurationMinutes = roadRoute.durationMinutes;
        }
      } catch {
        // fallback to client routing if Routes API is temporarily unavailable
      }
    }

    return {
      ...base,
      offers,
      assignments,
      routePoints: points,
      encodedPolyline,
      routeDistanceKm,
      routeDurationMinutes,
      customBookingItinerary: (requirement.customBookingItinerary as Record<string, unknown> | null) ?? undefined,
    };
  }

  async listOnlineDrivers(
    query: OpsOnlineDriverQueryDto & { includeOffline?: 'true' | 'false' },
  ): Promise<{ items: OpsOnlineDriverDto[]; total: number; page: number; pageSize: number }> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 500, 1000);
    const includeOffline = query.includeOffline === 'true';
    const where: any = {};
    if (query.availabilityStatus) {
      where.availabilityStatus = query.availabilityStatus;
    } else if (!includeOffline) {
      where.availabilityStatus = 'AVAILABLE';
    }
    if (!includeOffline) {
      where.verificationStatus = query.verificationStatus ?? 'VERIFIED';
      where.user = { status: 'ACTIVE' };
      where.AND = where.AND ?? [];
      where.AND.push({
        OR: [
          { lastLocationAt: { not: null } },
          { currentLat: { not: null }, currentLng: { not: null } },
        ],
      });
    } else if (query.verificationStatus) {
      where.verificationStatus = query.verificationStatus;
    }
    if (query.vehicleType) {
      where.OR = [
        { vehicleType: { equals: query.vehicleType, mode: 'insensitive' } },
        { vehicles: { some: { vehicleType: { equals: query.vehicleType, mode: 'insensitive' } } } },
      ];
    }
    if (query.search) {
      where.AND = where.AND ?? [];
      where.AND.push({
        OR: [
          { fullName: { contains: query.search, mode: 'insensitive' } },
          { phone: { contains: query.search } },
          { vehiclePlate: { contains: query.search, mode: 'insensitive' } },
          { vehicleModel: { contains: query.search, mode: 'insensitive' } },
          { user: { fullName: { contains: query.search, mode: 'insensitive' } } },
          { user: { phone: { contains: query.search } } },
          { user: { email: { contains: query.search, mode: 'insensitive' } } },
          { vehicles: { some: { registrationNumber: { contains: query.search, mode: 'insensitive' } } } },
        ],
      });
    }
    if (query.minLat !== undefined || query.maxLat !== undefined || query.minLng !== undefined || query.maxLng !== undefined) {
      const latFilter: any = {};
      const lngFilter: any = {};
      if (query.minLat !== undefined) latFilter.gte = query.minLat;
      if (query.maxLat !== undefined) latFilter.lte = query.maxLat;
      if (query.minLng !== undefined) lngFilter.gte = query.minLng;
      if (query.maxLng !== undefined) lngFilter.lte = query.maxLng;
      if (Object.keys(latFilter).length) where.currentLat = latFilter;
      if (Object.keys(lngFilter).length) where.currentLng = lngFilter;
    }

    const [drivers, total] = await Promise.all([
      this.db.driver.findMany({
        where,
        include: {
          user: true,
          vehicles: { take: 5, orderBy: { updatedAt: 'desc' }, select: MANUAL_DISPATCH_VEHICLE_SELECT },
          trips: {
            where: { status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] } },
            select: { id: true },
            take: 1,
          },
        },
        orderBy: { lastLocationAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.db.driver.count({ where }),
    ]);

    let nearRequirement: any = null;
    if (query.nearRequirementId) {
      nearRequirement = await this.db.requirement.findUnique({ where: { id: query.nearRequirementId } });
    }

    const now = Date.now();
    const liveMeta = await this.locations.getDriverLocationMeta(drivers.map((d: any) => d.id));
    const [dutyProfiles, vehicleCapacities]: [Map<string, DriverDutyProfile>, Map<string, number> | undefined] =
      nearRequirement
        ? await Promise.all([
            this.loadDriverDutyProfiles(drivers.map((d: any) => d.id), nearRequirement),
            this.loadVehicleCapacities(),
          ])
        : [new Map<string, DriverDutyProfile>(), undefined];
    let items = drivers.map((d: any) =>
      this.toOnlineDriver(d, nearRequirement, now, liveMeta.get(d.id), dutyProfiles.get(d.id), vehicleCapacities),
    );
    if (query.freshness) items = items.filter((d) => d.locationFreshness === query.freshness);
    if (query.nearRequirementId) {
      if (!includeOffline) {
        const maxRadiusKm = PickupRadiusConfig.maxPickupRadiusKm;
        items = items.filter(
          (d) =>
            d.currentLat !== undefined &&
            d.currentLng !== undefined &&
            d.distanceToPickupKm !== undefined &&
            d.distanceToPickupKm <= maxRadiusKm,
        );
      }
      items = items.sort((a, b) => (a.distanceToPickupKm ?? Infinity) - (b.distanceToPickupKm ?? Infinity));
    }

    const filteredTotal = query.freshness || (query.nearRequirementId && !includeOffline) ? items.length : total;
    return { items, total: filteredTotal, page, pageSize: limit };
  }

  async searchDrivers(query: OpsDriverSearchQueryDto) {
    return this.listOnlineDrivers(query);
  }

  async driverBrief(driverId: string, nearRequirementId?: string): Promise<OpsOnlineDriverDto> {
    const driver = await this.db.driver.findUnique({
      where: { id: driverId },
      include: {
        user: true,
        vehicles: { take: 5, orderBy: { updatedAt: 'desc' }, select: MANUAL_DISPATCH_VEHICLE_SELECT },
        trips: {
          where: { status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] } },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (!driver) throw new NotFoundException('Driver not found');
    const requirement = nearRequirementId
      ? await this.db.requirement.findUnique({ where: { id: nearRequirementId } })
      : null;
    const liveMeta = await this.locations.getDriverLocationMeta([driver.id]);
    const [dutyProfiles, vehicleCapacities]: [Map<string, DriverDutyProfile>, Map<string, number> | undefined] =
      requirement
        ? await Promise.all([
            this.loadDriverDutyProfiles([driver.id], requirement),
            this.loadVehicleCapacities(),
          ])
        : [new Map<string, DriverDutyProfile>(), undefined];
    return this.toOnlineDriver(
      driver,
      requirement,
      Date.now(),
      liveMeta.get(driver.id),
      dutyProfiles.get(driver.id),
      vehicleCapacities,
    );
  }

  async createManualOffer(requirementId: string, dto: CreateOpsManualOfferDto, user: AuthUserDto): Promise<OpsManualOfferResponseDto> {
    const config = await this.opsConfigService.getConfig();
    if (!config.manualAssignmentEnabled) {
      throw new BadRequestException('Manual assignment is disabled in ops dispatch config');
    }

    // Idempotency: a repeated request with the same key replays the original offer instead of
    // creating a duplicate. In-flight duplicates get a 409 until the first request finishes.
    const idemKey = dto.idempotencyKey?.trim().slice(0, 128);
    const idemStoreKey = idemKey ? `idem:ops-manual-offer:${requirementId}:${user.id}:${idemKey}` : null;
    let idemLockKey: string | null = null;
    let idemCompleted = false;
    if (idemStoreKey && this.redis) {
      const prior = await this.redis.get(idemStoreKey);
      if (prior) {
        const replay = await this.replayManualOffer(prior, requirementId);
        if (replay) return replay;
      }
      idemLockKey = `idem-lock:${idemStoreKey}`;
      if (!(await this.redis.acquireLock(idemLockKey, 60))) {
        const again = await this.redis.get(idemStoreKey);
        const replay = again ? await this.replayManualOffer(again, requirementId) : null;
        if (replay) return replay;
        throw new ConflictException('A manual offer request with this idempotency key is already in progress');
      }
    }

    try {
    const requirement = await this.db.requirement.findUnique({
      where: { id: requirementId },
      include: {
        vendor: true,
        pricingSnapshot: true,
        offers: { where: { status: OfferStatus.SENT } },
      },
    });
    if (!requirement) throw new NotFoundException('Requirement not found');
    if (TERMINAL_STATUSES.includes(requirement.status as RequirementStatus)) {
      throw new BadRequestException(`Requirement is ${requirement.status}`);
    }
    const remaining = requirement.quantity - requirement.assignedQuantity;
    if (remaining <= 0) throw new BadRequestException('Requirement has no remaining capacity');

    const driver = await this.db.driver.findUnique({
      where: { id: dto.driverId },
      include: {
        user: true,
        vehicles: { take: 5, orderBy: { updatedAt: 'desc' }, select: MANUAL_DISPATCH_VEHICLE_SELECT },
        trips: {
          where: { status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] } },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (!driver) throw new NotFoundException('Driver not found');

    const [dutyProfiles, vehicleCapacities, liveMeta] = await Promise.all([
      this.loadDriverDutyProfiles([driver.id], requirement),
      this.loadVehicleCapacities(),
      this.locations.getDriverLocationMeta([driver.id]),
    ]);
    const meta = liveMeta.get(driver.id);
    const dbLocMs = driver.lastLocationAt ? new Date(driver.lastLocationAt).getTime() : 0;
    const useMeta = !!meta && (meta.updatedAt ?? 0) >= dbLocMs;
    const effLat = useMeta ? meta!.lat : driver.currentLat != null ? Number(driver.currentLat) : undefined;
    const effLng = useMeta ? meta!.lng : driver.currentLng != null ? Number(driver.currentLng) : undefined;
    const locMs = useMeta ? (meta!.updatedAt ?? 0) : dbLocMs;
    const eligibility = this.evaluateDriverEligibility(
      driver,
      requirement,
      effLat !== undefined && effLng !== undefined ? { lat: effLat, lng: effLng, locationAtMs: locMs } : undefined,
      dutyProfiles.get(driver.id),
      vehicleCapacities,
    );
    if (!eligibility.eligible) {
      throw new BadRequestException({ message: 'Driver is not eligible for manual assignment', reasons: eligibility.reasons });
    }
    if (eligibility.warnings.length && !dto.overrideVehicleMismatch) {
      const vehicleWarning = eligibility.warnings.some((w) => w.toLowerCase().includes('vehicle'));
      if (vehicleWarning) {
        throw new BadRequestException({ message: 'Vehicle mismatch requires overrideVehicleMismatch', reasons: eligibility.warnings });
      }
    }

    const offeredRate = await this.driverPayout(requirement);
    const ttlSeconds = dto.offerTtlSeconds ?? config.manualOfferTtlSeconds;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const pickupLat = Number(requirement.pickupLat);
    const pickupLng = Number(requirement.pickupLng);
    const dropLat = Number(requirement.dropLat || 0);
    const dropLng = Number(requirement.dropLng || 0);

    // Serialize offer creation per requirement: the in-transaction liveManual check alone cannot
    // stop two concurrent ops users from both creating a pending manual offer.
    const reqLockKey = `ops-manual-offer:${requirementId}`;
    const reqLockToken = this.redis ? await this.redis.acquireLockToken(reqLockKey, 30) : null;
    if (this.redis && !reqLockToken) {
      throw new ConflictException('Another manual offer is being created for this requirement');
    }

    let offer: any;
    try {
      offer = await this.db.$transaction(async (tx) => {
      const liveManual = await tx.offer.findFirst({
        where: {
          requirementId,
          status: OfferStatus.SENT,
          source: OfferSource.OPS_MANUAL,
          expiresAt: { gt: new Date() },
        },
      });
      if (liveManual) throw new ConflictException('A manual offer is already pending for this requirement');

      await tx.offer.updateMany({
        where: { requirementId, status: OfferStatus.SENT },
        data: { status: OfferStatus.CANCELLED, respondedAt: new Date(), declineReason: 'SUPERSEDED_BY_MANUAL_OFFER' },
      });

      const reqUpdate = await tx.requirement.updateMany({
        where: { id: requirementId, assignedQuantity: { lt: requirement.quantity } },
        data: {
          status: requirement.assignedQuantity > 0 ? RequirementStatus.PARTIALLY_FULFILLED : RequirementStatus.DISPATCHING,
          manualQueueAt: requirement.manualQueueAt ?? new Date(),
          manualQueueReason: (requirement.manualQueueReason as ManualQueueReason | null) ?? ManualQueueReason.MANUAL_MODE,
        },
      });
      if (reqUpdate.count === 0) throw new ConflictException('Requirement capacity changed while assigning');

      return tx.offer.create({
        data: {
          requirementId,
          driverId: driver.id,
          vehicleType: requirement.vehicleType,
          offeredRate,
          status: OfferStatus.SENT,
          source: OfferSource.OPS_MANUAL,
          waveNumber: 0,
          expiresAt,
          distanceKm: effLat !== undefined && effLng !== undefined
            ? this.locations.calculateDistanceKm(pickupLat, pickupLng, effLat, effLng)
            : null,
          etaMinutes: null,
        },
        include: { driver: { include: { user: true, vehicles: { take: 1, select: MANUAL_DISPATCH_VEHICLE_SELECT } } } },
      });
      });
    } finally {
      if (reqLockToken && this.redis) await this.redis.releaseLockToken(reqLockKey, reqLockToken);
    }

    const tripRoute = await this.googleMaps.computeRoadRoute(
      { latitude: pickupLat, longitude: pickupLng },
      { latitude: dropLat, longitude: dropLng },
    );
    const hasEscort = Boolean(
      requirement.pricingSnapshot?.hasEscort ||
        (requirement as any).zonalQuote?.hasEscort ||
        (typeof requirement.notes === 'string' && requirement.notes.includes('Security Escort: Required')),
    );
    const h3PickupCell = this.locations.latLngToH3(pickupLat, pickupLng);
    const expiresInSeconds = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));

    const isFleetCandidate = Boolean((driver as any).fleetId);
    const manualOfferPayload = {
      offerId: offer.id,
      id: offer.id,
      requirementId,
      vehicleType: requirement.vehicleType,
      ...(isFleetCandidate
        ? { isFleetDriver: true }
        : {
            offeredRate,
            offeredEarnings: `₹${offeredRate.toFixed(2)} Net Guaranteed`,
          }),
      source: OfferSource.OPS_MANUAL,
      manualOverride: Boolean(dto.overrideVehicleMismatch),
      h3PickupCell,
      pickupAddress: requirement.pickupAddress,
      dropAddress: requirement.dropAddress,
      pickupLocation: { latitude: pickupLat, longitude: pickupLng, address: requirement.pickupAddress },
      dropLocation: { latitude: dropLat, longitude: dropLng, address: requirement.dropAddress },
      pickupLat,
      pickupLng,
      dropLat,
      dropLng,
      distanceKm: tripRoute.distanceKm,
      tripDistanceKm: tripRoute.distanceKm,
      tripEtaMinutes: tripRoute.durationMinutes,
      hasEscort,
      escortRequired: hasEscort,
      reportingTime: requirement.reportingTime ? new Date(requirement.reportingTime).toISOString() : new Date().toISOString(),
      expiresAt: expiresAt.toISOString(),
      expiresInSeconds,
      pickupDistanceKm: offer.distanceKm ?? undefined,
    };
    this.notifications.emitEvent(`driver:${driver.id}`, 'OFFER_RECEIVED', manualOfferPayload);
    if (driver.userId && driver.userId !== driver.id) {
      this.notifications.emitEvent(`user:${driver.userId}`, 'OFFER_RECEIVED', manualOfferPayload);
    }

    const targetUserId = driver.userId || driver.id;
    await this.notifications.sendPushToUser(targetUserId, {
      title: 'New Trip Offer Available',
      body: `Ops-assigned ${requirement.vehicleType} pickup at ${requirement.pickupAddress} (${tripRoute.distanceKm} km). ${expiresInSeconds}s to accept!`,
      type: NotificationType.TRIP_OFFER,
      data: {
        type: 'TRIP_OFFER',
        offerId: offer.id,
        id: offer.id,
        requirementId,
        status: OfferStatus.SENT,
        vehicleType: String(requirement.vehicleType),
        isFleetDriver: String(isFleetCandidate),
        ...(isFleetCandidate ? {} : { rate: String(offeredRate) }),
        source: OfferSource.OPS_MANUAL,
        h3Cell: h3PickupCell,
        pickupAddress: requirement.pickupAddress,
        dropAddress: requirement.dropAddress,
        distanceKm: String(tripRoute.distanceKm),
        tripDistanceKm: String(tripRoute.distanceKm),
        tripEtaMinutes: String(tripRoute.durationMinutes),
        hasEscort: String(hasEscort),
        escortRequired: String(hasEscort),
        expiresAt: expiresAt.toISOString(),
        expiresInSeconds: String(expiresInSeconds),
        route: `/offers/${offer.id}`,
      },
      actionUrl: `/offers/${offer.id}`,
      saveInApp: true,
      idempotencyKey: dto.idempotencyKey ? `manual-offer:${dto.idempotencyKey}` : undefined,
    });

    await this.audit.log({
      userId: user.id,
      actorRole: user.role,
      action: 'MANUAL_OFFER_CREATED',
      entityType: 'OFFER',
      entityId: offer.id,
      metadata: {
        requirementId,
        driverId: driver.id,
        reason: dto.reason,
        overrideVehicleMismatch: Boolean(dto.overrideVehicleMismatch),
        offerTtlSeconds: ttlSeconds,
        offeredRate,
        eligibilityWarnings: eligibility.warnings,
      },
    });

    this.notifications.emitEvent(OPS_CHANNEL, 'MANUAL_OFFER_SENT', {
      offerId: offer.id,
      requirementId,
      driverId: driver.id,
      driverName: driver.fullName || driver.user?.fullName || 'Driver',
      expiresAt: expiresAt.toISOString(),
      offeredRate,
    });

    const updatedReq = await this.db.requirement.findUnique({ where: { id: requirementId } });
    if (idemStoreKey && this.redis) {
      await this.redis.set(idemStoreKey, offer.id, 86400);
      idemCompleted = true;
    }
    return {
      offerId: offer.id,
      requirementId,
      driverId: driver.id,
      status: OfferStatus.SENT,
      source: OfferSource.OPS_MANUAL,
      offeredRate,
      expiresAt: expiresAt.toISOString(),
      expiresInSeconds,
      requirementStatus: (updatedReq?.status as RequirementStatus) ?? requirement.status as RequirementStatus,
      remainingQuantity: Math.max(0, (updatedReq?.quantity ?? requirement.quantity) - (updatedReq?.assignedQuantity ?? requirement.assignedQuantity)),
    };
    } finally {
      if (idemLockKey && this.redis) {
        await this.redis.releaseLock(idemLockKey).catch(() => undefined);
      }
      void idemCompleted;
    }
  }

  /** Rebuild the offer response for an idempotent replay; null when the stored offer is gone or terminal/inactive. */
  private async replayManualOffer(stored: string, requirementId: string): Promise<OpsManualOfferResponseDto | null> {
    if (stored === 'PENDING') return null;
    const offer = await this.db.offer.findUnique({ where: { id: stored } });
    const req = await this.db.requirement.findUnique({ where: { id: requirementId } });
    if (!offer || !req) return null;
    // Never replay a declined, expired, or cancelled offer when ops reassigns the same driver.
    if (offer.status !== OfferStatus.SENT && offer.status !== OfferStatus.ACCEPTED) return null;
    if (offer.status === OfferStatus.SENT && new Date(offer.expiresAt).getTime() <= Date.now()) return null;
    const expiresAt = new Date(offer.expiresAt);
    return {
      offerId: offer.id,
      requirementId,
      driverId: offer.driverId,
      status: offer.status as unknown as OpsManualOfferResponseDto['status'],
      source: (offer.source ?? OfferSource.OPS_MANUAL) as unknown as OpsManualOfferResponseDto['source'],
      offeredRate: Number(offer.offeredRate),
      expiresAt: expiresAt.toISOString(),
      expiresInSeconds: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
      requirementStatus: req.status as RequirementStatus,
      remainingQuantity: Math.max(0, req.quantity - req.assignedQuantity),
    };
  }

  /**
   * Return a manually-queued requirement to automatic dispatch. Refuses while a manual offer is
   * still pending — ops must cancel or let it expire first.
   */
  async resumeAutomation(requirementId: string, user: AuthUserDto) {
    const requirement = await this.db.requirement.findUnique({ where: { id: requirementId } });
    if (!requirement) throw new NotFoundException('Requirement not found');
    if (TERMINAL_STATUSES.includes(requirement.status as RequirementStatus)) {
      throw new BadRequestException(`Requirement is ${requirement.status}`);
    }
    const pendingManual = await this.db.offer.findFirst({
      where: {
        requirementId,
        status: OfferStatus.SENT,
        source: OfferSource.OPS_MANUAL,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (pendingManual) {
      throw new ConflictException('Cancel the pending manual offer before resuming automatic dispatch');
    }

    const updated = await this.db.requirement.update({
      where: { id: requirementId },
      data: {
        dispatchPolicy: RequirementDispatchPolicy.AUTOMATIC,
        manualQueueAt: null,
        manualQueueReason: null,
      },
    });

    await this.audit.log({
      userId: user.id,
      actorRole: user.role,
      action: 'MANUAL_DISPATCH_RESUMED',
      entityType: 'REQUIREMENT',
      entityId: requirementId,
      metadata: {
        previousPolicy: requirement.dispatchPolicy,
        previousQueueReason: requirement.manualQueueReason,
      },
    });
    this.notifications.emitEvent(OPS_CHANNEL, 'REQUIREMENT_RESUMED_AUTOMATION', {
      requirementId,
      dispatchPolicy: updated.dispatchPolicy,
    });

    // Kick the automatic dispatcher without waiting for the next scheduler tick.
    this.dispatch.dispatchRequirement(requirementId).catch((err) => {
      // The scheduler will retry; surfacing here would fail an already-committed transition.
      this.logger.warn(`resume dispatchRequirement(${requirementId}) failed: ${err?.message ?? err}`);
    });

    return {
      requirementId,
      dispatchPolicy: updated.dispatchPolicy,
      manualQueueAt: null,
      manualQueueReason: null,
    };
  }

  async cancelManualOffer(offerId: string, dto: { reason?: string }, user: AuthUserDto) {
    const offer = await this.db.offer.findUnique({
      where: { id: offerId },
      include: { requirement: true, driver: { select: { fullName: true } } },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.source !== OfferSource.OPS_MANUAL) throw new BadRequestException('Only manual offers can be cancelled here');
    if (offer.status !== OfferStatus.SENT) throw new ConflictException(`Offer is ${offer.status}`);

    const updated = await this.db.offer.updateMany({
      where: { id: offerId, status: OfferStatus.SENT },
      data: { status: OfferStatus.CANCELLED, respondedAt: new Date(), declineReason: dto.reason?.slice(0, 160) || 'CANCELLED_BY_OPS' },
    });
    if (updated.count === 0) throw new ConflictException('Offer is no longer pending');

    await this.db.requirement.update({
      where: { id: offer.requirementId },
      data: {
        manualQueueAt: offer.requirement.manualQueueAt ?? new Date(),
        manualQueueReason: (offer.requirement.manualQueueReason as ManualQueueReason | null) ?? ManualQueueReason.MANUAL_MODE,
      },
    });

    this.notifications.emitEvent(`driver:${offer.driverId}`, 'OFFER_EXPIRED', {
      offerId: offer.id,
      requirementId: offer.requirementId,
      reason: 'Manual offer cancelled by ops',
    });
    this.notifications.emitEvent(OPS_CHANNEL, 'MANUAL_OFFER_CANCELLED', {
      offerId,
      requirementId: offer.requirementId,
      driverId: offer.driverId,
      driverName: offer.driver?.fullName || 'Driver',
      reason: dto.reason,
    });
    await this.audit.log({
      userId: user.id,
      actorRole: user.role,
      action: 'MANUAL_OFFER_CANCELLED',
      entityType: 'OFFER',
      entityId: offerId,
      metadata: { requirementId: offer.requirementId, driverId: offer.driverId, reason: dto.reason },
    });

    return { offerId, status: OfferStatus.CANCELLED };
  }

  private toListItem(r: any, nowMs: number): OpsManualRequirementListItemDto {
    const remainingQuantity = Math.max(0, r.quantity - r.assignedQuantity);
    const offers = r.offers ?? [];
    const pendingOfferCount = offers.filter((o: any) => o.status === OfferStatus.SENT && new Date(o.expiresAt).getTime() > nowMs).length;
    const activeOfferCount = offers.filter((o: any) => [OfferStatus.SENT, OfferStatus.ACCEPTED].includes(o.status)).length;
    const reportingTimeMs = new Date(r.reportingTime).getTime();
    const isScheduled = r.status === RequirementStatus.POSTED && reportingTimeMs - nowMs > 5 * 60 * 1000;
    const hasEscort = Boolean(r.pricingSnapshot?.hasEscort || (typeof r.notes === 'string' && r.notes.includes('Security Escort: Required')));
    return {
      id: r.id,
      vendorId: r.vendorId,
      vendorName: r.vendor?.user?.fullName || r.vendor?.fullName || r.vendor?.organizationName,
      vendorOrganizationName: r.vendor?.organizationName,
      vendorPhone: r.vendor?.phone || r.vendor?.user?.phone || undefined,
      batchId: r.batchId ?? undefined,
      groupKey: r.batchId ?? `${r.vendorId}:${r.vehicleType}:${r.pickupAddress}`,
      fulfillmentMode: r.fulfillmentMode,
      vehicleType: r.vehicleType,
      quantity: r.quantity,
      assignedQuantity: r.assignedQuantity,
      remainingQuantity,
      pickupLocation: { latitude: Number(r.pickupLat), longitude: Number(r.pickupLng), address: r.pickupAddress },
      dropLocation: { latitude: Number(r.dropLat), longitude: Number(r.dropLng), address: r.dropAddress },
      reportingTime: r.reportingTime.toISOString(),
      ratePerVehicle: r.ratePerVehicle != null ? Number(r.ratePerVehicle) : undefined,
      suggestedBudget: r.suggestedBudget != null ? Number(r.suggestedBudget) : undefined,
      totalAmount: Number(r.totalAmount),
      status: r.status,
      dispatchPolicy: r.dispatchPolicy ?? RequirementDispatchPolicy.AUTOMATIC,
      manualQueueAt: r.manualQueueAt?.toISOString() ?? null,
      manualQueueReason: r.manualQueueReason ?? null,
      isScheduled,
      scheduledTriggerTime: undefined,
      hasEscort,
      notes: r.notes ?? undefined,
      activeOfferCount,
      pendingOfferCount,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private routePoints(requirement: any): OpsRoutePointDto[] {
    const points: OpsRoutePointDto[] = [
      {
        sequence: 1,
        kind: 'PICKUP',
        label: 'Pickup',
        address: requirement.pickupAddress,
        latitude: Number(requirement.pickupLat),
        longitude: Number(requirement.pickupLng),
      },
    ];
    const itinerary = requirement.customBookingItinerary as any;
    const stops = Array.isArray(itinerary?.dropoffLocations) ? itinerary.dropoffLocations : [];
    const vendorWaypoints = Array.isArray(itinerary?.vendorWaypoints) ? itinerary.vendorWaypoints : [];
    stops.forEach((stop: any, idx: number) => {
      if (stop?.latitude == null || stop?.longitude == null) return;
      points.push({
        sequence: points.length + 1,
        kind: idx === stops.length - 1 ? 'DROPOFF' : 'MEDIATOR',
        label: idx === stops.length - 1 ? 'Final Drop' : `Mediator ${idx + 1}`,
        address: stop.address,
        latitude: Number(stop.latitude),
        longitude: Number(stop.longitude),
        metadata: { riderEmployeeIds: stop.riderEmployeeIds, guestCount: stop.guestCount },
      });
    });
    if (!stops.length) {
      vendorWaypoints.forEach((wp: any, idx: number) => {
        if (wp?.latitude == null || wp?.longitude == null) return;
        points.push({
          sequence: points.length + 1,
          kind: 'MEDIATOR',
          label: `Stop ${idx + 1}`,
          address: wp.address || `Stop ${idx + 1}`,
          latitude: Number(wp.latitude),
          longitude: Number(wp.longitude),
        });
      });
      points.push({
        sequence: points.length + 1,
        kind: 'DROPOFF',
        label: vendorWaypoints.length > 0 ? 'Final Drop' : 'Drop',
        address: requirement.dropAddress,
        latitude: Number(requirement.dropLat),
        longitude: Number(requirement.dropLng),
      });
    }
    return points;
  }

  private toOnlineDriver(
    driver: any,
    requirement: any,
    nowMs: number,
    liveMeta?: { lat: number; lng: number; heading?: number; speedKph?: number; accuracyM?: number; updatedAt?: number },
    profile?: DriverDutyProfile,
    vehicleCapacities?: Map<string, number>,
  ): OpsOnlineDriverDto {
    const vehicle = driver.vehicles?.[0];
    const lastLocationAt = driver.lastLocationAt ? new Date(driver.lastLocationAt) : null;
    const dbLocMs = lastLocationAt ? lastLocationAt.getTime() : 0;
    // The Redis index is written on every heartbeat/trip ping; the driver row is throttled.
    // Prefer whichever fix is newer so the ops map shows where the driver actually is.
    const useMeta = !!liveMeta && (liveMeta.updatedAt ?? 0) >= dbLocMs;
    const locMs = useMeta ? (liveMeta!.updatedAt ?? 0) : dbLocMs;
    const ageMs = locMs ? nowMs - locMs : Infinity;
    const locationFreshness = !locMs ? 'OFFLINE' : ageMs <= 45_000 ? 'LIVE' : ageMs <= 180_000 ? 'STALE' : 'OFFLINE';
    const effLat = useMeta ? liveMeta!.lat : driver.currentLat != null ? Number(driver.currentLat) : undefined;
    const effLng = useMeta ? liveMeta!.lng : driver.currentLng != null ? Number(driver.currentLng) : undefined;
    const pickupLat = requirement ? Number(requirement.pickupLat) : undefined;
    const pickupLng = requirement ? Number(requirement.pickupLng) : undefined;
    const distanceToPickupKm =
      requirement && effLat !== undefined && effLng !== undefined && pickupLat !== undefined && pickupLng !== undefined
        ? this.locations.calculateDistanceKm(pickupLat, pickupLng, effLat, effLng)
        : undefined;
    const eligibility = requirement
      ? this.evaluateDriverEligibility(
          driver,
          requirement,
          useMeta ? { lat: effLat, lng: effLng, locationAtMs: locMs } : undefined,
          profile,
          vehicleCapacities,
        )
      : undefined;
    return {
      driverId: driver.id,
      userId: driver.userId,
      name: driver.fullName || driver.user?.fullName || 'Driver',
      phone: driver.phone || driver.user?.phone,
      email: driver.user?.email,
      avatarUrl: undefined,
      vehicleType: driver.vehicleType || vehicle?.vehicleType,
      vehicleModel: driver.vehicleModel || vehicle?.model,
      vehiclePlate: driver.vehiclePlate || vehicle?.registrationNumber,
      registrationNumber: vehicle?.registrationNumber,
      seatCapacity: vehicle?.seatCapacity,
      availabilityStatus: driver.availabilityStatus,
      verificationStatus: driver.verificationStatus,
      trustScore: driver.trustScore,
      rating: driver.averageRating,
      acceptanceRate: driver.acceptanceRate,
      totalTrips: driver.totalTrips,
      currentLat: effLat,
      currentLng: effLng,
      heading: useMeta && liveMeta!.heading !== undefined ? liveMeta!.heading : driver.heading ?? undefined,
      speedKph: useMeta && liveMeta!.speedKph !== undefined ? liveMeta!.speedKph : driver.speedKph ?? undefined,
      locationAccuracyM: useMeta && liveMeta!.accuracyM !== undefined ? liveMeta!.accuracyM : driver.gpsAccuracyM ?? undefined,
      locationUpdatedAt: locMs ? new Date(locMs).toISOString() : undefined,
      locationFreshness,
      activeTripId: driver.trips?.[0]?.id,
      cooldownUntil: driver.cooldownUntil?.toISOString(),
      distanceToPickupKm,
      etaSeconds: distanceToPickupKm !== undefined ? Math.round((distanceToPickupKm / 25) * 3600) : undefined,
      eligibility,
    };
  }

  /** Estimated trip duration: actuals when known, else distance at ~25 km/h, else 90 min. */
  private estimateTripSeconds(t: any): number {
    const actual = Number(t?.actualDurationSeconds);
    if (Number.isFinite(actual) && actual > 0) return actual;
    const distM = Number(t?.selectedRouteDistanceM);
    if (Number.isFinite(distM) && distM > 0) return Math.round(((distM / 1000) / EST_SPEED_KPH) * 3600);
    return DEFAULT_TRIP_SECONDS;
  }

  /** Pickup→drop window for a requirement (start = reportingTime, end = + estimated duration). */
  private requirementWindow(requirement: any): { startMs: number; endMs: number; seconds: number } {
    const startMs = new Date(requirement?.reportingTime).getTime() || Date.now();
    const km = this.locations.calculateDistanceKm(
      Number(requirement?.pickupLat),
      Number(requirement?.pickupLng),
      Number(requirement?.dropLat ?? requirement?.pickupLat),
      Number(requirement?.dropLng ?? requirement?.pickupLng),
    );
    const seconds = km > 0 ? Math.round((km / EST_SPEED_KPH) * 3600) : 3600;
    return { startMs, endMs: startMs + seconds * 1000, seconds };
  }

  /**
   * One batched query for every listed driver's trips around the requirement window, producing
   * duty-hours totals (rolling 24h) and scheduled-trip windows for overlap checks.
   */
  async loadDriverDutyProfiles(driverIds: string[], requirement: any): Promise<Map<string, DriverDutyProfile>> {
    const profiles = new Map<string, DriverDutyProfile>();
    const ids = [...new Set(driverIds.filter(Boolean))];
    if (!ids.length || !requirement?.reportingTime) return profiles;
    const { startMs, endMs } = this.requirementWindow(requirement);
    const windowStart = startMs - 24 * 3600 * 1000;
    const horizonEnd = endMs + OPS_TURNAROUND_MINUTES * 60_000;
    const trips = await this.db.trip.findMany({
      where: {
        driverId: { in: ids },
        status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED'] },
        reportingTime: { gte: new Date(windowStart), lte: new Date(horizonEnd) },
      },
      select: {
        driverId: true,
        status: true,
        reportingTime: true,
        startedAt: true,
        actualDurationSeconds: true,
        selectedRouteDistanceM: true,
      },
    });
    for (const t of trips) {
      const profile = profiles.get(t.driverId) ?? { dutySeconds24h: 0, activeWindows: [] };
      const start = new Date(t.startedAt ?? t.reportingTime).getTime();
      const durationSec = this.estimateTripSeconds(t);
      const reportingMs = new Date(t.reportingTime).getTime();
      if (reportingMs <= startMs) profile.dutySeconds24h += durationSec;
      if (t.status !== 'COMPLETED') {
        profile.activeWindows.push({ startMs: start, endMs: start + durationSec * 1000, status: t.status });
      }
      profiles.set(t.driverId, profile);
    }
    return profiles;
  }

  /** Vehicle-type → seat capacity map from active pricing tiers (fallback SEDAN/SUV). */
  private async loadVehicleCapacities(): Promise<Map<string, number>> {
    const tiers = this.db.vehiclePricingTier
      ? await this.db.vehiclePricingTier.findMany({
          where: { isActive: true },
          select: { vehicleType: true, seatingCapacity: true },
        })
      : [];
    const map = new Map<string, number>();
    for (const t of tiers ?? []) {
      const key = normalizeVehicle(t.vehicleType);
      if (key) map.set(key, calculateTierMaxSeats(t.vehicleType, t.seatingCapacity));
    }
    if (map.size === 0) {
      map.set('SEDAN', 3);
      map.set('SUV', 6);
    }
    return map;
  }

  private vehicleCapacity(vehicle: any, capacities: Map<string, number>): number {
    const explicit = Number(vehicle?.seatCapacity);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    return capacities.get(normalizeVehicle(vehicle?.vehicleType)) ?? 0;
  }

  /** Passenger seats required by a corporate custom-booking itinerary, when known. */
  private requiredSeats(requirement: any): number | undefined {
    const it = requirement?.customBookingItinerary as any;
    if (!it || typeof it !== 'object') return undefined;
    const pax = Array.isArray(it.passengers) ? it.passengers.length : 0;
    const guestGroups = Array.isArray(it.guestGroups)
      ? it.guestGroups.reduce((s: number, g: any) => s + (Number(g) || 0), 0)
      : 0;
    const stopGuests = Array.isArray(it.dropoffLocations)
      ? it.dropoffLocations.reduce((s: number, d: any) => s + (Number(d?.guestCount) || 0), 0)
      : 0;
    const total = pax + Math.max(guestGroups, stopGuests);
    return total > 0 ? total : undefined;
  }

  private evaluateDriverEligibility(
    driver: any,
    requirement: any,
    liveLocation?: { lat?: number; lng?: number; locationAtMs?: number },
    profile?: DriverDutyProfile,
    vehicleCapacities?: Map<string, number>,
  ): OpsDriverEligibilityDto {
    const reasons: string[] = [];
    const warnings: string[] = [];
    const now = Date.now();
    const lastLocationAt = liveLocation?.locationAtMs
      ?? (driver.lastLocationAt ? new Date(driver.lastLocationAt).getTime() : 0);
    const locationAgeSec = lastLocationAt ? (now - lastLocationAt) / 1000 : Infinity;
    const hasLocation = liveLocation?.lat !== undefined && liveLocation?.lng !== undefined
      ? true
      : driver.currentLat != null && driver.currentLng != null;

    if (driver.user?.status && driver.user.status !== 'ACTIVE') reasons.push('USER_NOT_ACTIVE');
    if (driver.verificationStatus !== 'VERIFIED') reasons.push('DRIVER_NOT_VERIFIED');
    if (driver.availabilityStatus === 'OFFLINE' || driver.availabilityStatus === 'UNAVAILABLE') reasons.push('DRIVER_NOT_ONLINE');
    if (driver.availabilityStatus === 'BUSY') reasons.push('DRIVER_HAS_ACTIVE_TRIP');
    if (driver.cooldownUntil && new Date(driver.cooldownUntil).getTime() > now) warnings.push('DRIVER_IN_COOLDOWN');
    if (locationAgeSec > PickupRadiusConfig.maxLocationAgeSec) reasons.push('LOCATION_STALE');
    if (!hasLocation) reasons.push('NO_LOCATION');
    if (driver.dlExpiry && new Date(driver.dlExpiry).getTime() <= now) reasons.push('DL_EXPIRED');

    const reqVehicle = normalizeVehicle(requirement.vehicleType);
    const driverVehicle = normalizeVehicle(driver.vehicleType || driver.vehicles?.[0]?.vehicleType);
    if (reqVehicle && driverVehicle && reqVehicle !== driverVehicle) {
      warnings.push('VEHICLE_TYPE_MISMATCH');
    }

    // Capacity + vehicle document checks across all loaded vehicles.
    const vehicles: any[] = Array.isArray(driver.vehicles) ? driver.vehicles : [];
    const seats = this.requiredSeats(requirement);
    if (seats && vehicles.length && vehicleCapacities) {
      const best = Math.max(...vehicles.map((v) => this.vehicleCapacity(v, vehicleCapacities)));
      if (best < seats) reasons.push('INSUFFICIENT_SEAT_CAPACITY');
    }
    if (vehicles.length) {
      const { endMs: reqEndMs } = this.requirementWindow(requirement);
      const withInsurance = vehicles.filter((v) => v?.insuranceExpiry);
      if (withInsurance.length === vehicles.length) {
        if (!withInsurance.some((v) => new Date(v.insuranceExpiry).getTime() > reqEndMs)) {
          reasons.push('INSURANCE_EXPIRED');
        }
      } else {
        warnings.push('INSURANCE_UNVERIFIED');
      }
      const docFields = ['fitnessExpiry', 'permitExpiry', 'pucExpiry'];
      const anyDocExpired = vehicles.some((v) =>
        docFields.some((f) => v?.[f] && new Date(v[f]).getTime() <= reqEndMs),
      );
      if (anyDocExpired) warnings.push('VEHICLE_DOC_EXPIRED');
    }

    // Duty hours (rolling 24h) and scheduled-trip overlap, from the batched profile.
    if (profile) {
      const { startMs, endMs, seconds: reqSeconds } = this.requirementWindow(requirement);
      const turnaroundMs = OPS_TURNAROUND_MINUTES * 60_000;
      let liveConflict = false;
      let scheduledConflict = false;
      for (const w of profile.activeWindows) {
        const overlaps =
          startMs - turnaroundMs < w.endMs + turnaroundMs && w.startMs - turnaroundMs < endMs + turnaroundMs;
        if (!overlaps) continue;
        if (w.status === 'IN_PROGRESS' || w.status === 'ARRIVED') liveConflict = true;
        else scheduledConflict = true;
      }
      if (liveConflict) reasons.push('DRIVER_HAS_ACTIVE_TRIP');
      else if (scheduledConflict) reasons.push('ROUTE_TIME_OVERLAP');
      const dutyHours = (profile.dutySeconds24h + reqSeconds) / 3600;
      if (dutyHours > OPS_MAX_DUTY_HOURS) reasons.push('DUTY_HOURS_EXCEEDED');
    } else if (!reasons.includes('DRIVER_HAS_ACTIVE_TRIP') && (driver.trips?.length ?? 0) > 0) {
      reasons.push('DRIVER_HAS_ACTIVE_TRIP');
    }

    return { eligible: reasons.length === 0, reasons, warnings };
  }

  private async driverPayout(requirement: any): Promise<number> {
    const snap = requirement.pricingSnapshot;
    if (snap?.driverPayoutPaise > 0) return Number(snap.driverPayoutPaise) / 100;
    const priced = await this.distancePricing.driverPayoutForRoute(
      { latitude: Number(requirement.pickupLat), longitude: Number(requirement.pickupLng) },
      { latitude: Number(requirement.dropLat || 0), longitude: Number(requirement.dropLng || 0) },
      String(requirement.vehicleType || ''),
      requirement.reportingTime,
    );
    return priced.driverPayoutPaise / 100;
  }
}
