import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import {
  ArriveTripDto,
  TripResponseDto,
  TripDetailResponseDto,
  TripQueryDto,
  TripEventResponseDto,
  StartTripDto,
  CompleteTripDto,
  CancelTripDto,
  UpdateTripAddressesDto,
  TripAddressUpdateQuoteDto,
  TripLocationUpdateDto,
  TripStatus,
  RequirementStatus,
  AssignmentStatus,
  DriverAvailability,
  UserRole,
  NotificationType,
  validateTripTransition,
  canCancelTripForRole,
} from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { LocationsService } from '../locations/locations.service';
import { recordDriverAvailabilityChange, runSafeTelemetry } from '../../common/utils/telemetry-safe.util';
import { resolvePostTripAvailability } from '../../common/utils/fleet-shift.helper';
import { DistancePricingService } from '../pricing/distance-pricing.service';
import { ReferralsService } from '../drivers/referrals/referrals.service';
import { findPendingReviewTrip } from '../reviews/pending-review';
import { DispatchConfig } from '../dispatch/dispatch.config';
import { sanitizeRealName } from '../../common';
import { RedisPubSubService } from '../../redis/redis-pubsub.service';
import { RedisService } from '../../redis/redis.service';
import { TelemetryChannels, TripTelemetryKeys, TRIP_LATEST_TTL_SEC } from '../../domains/corporate/tracking/tracking.types';
import { LiveVehicleTelemetryPayload } from '@adhocx/contracts';
import { TripGeofenceMonitorService } from './trip-geofence-monitor.service';
import {
  TripGeofenceConfig,
  computeCancellationChargeSplit,
  computeTripGeofenceStatus,
  haversineMeters,
  isValidLatLng,
  resolveEffectiveTripCoordinates,
  resolvePerTripVendorChargeInr,
} from './trip-geofence.util';

@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly dispatchService: DispatchService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly locations?: LocationsService,
    @Optional() private readonly pubsub?: RedisPubSubService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly referralsService?: ReferralsService,
    @Optional() private readonly distancePricing?: DistancePricingService,
    @Optional() private readonly geofenceMonitor?: TripGeofenceMonitorService,
  ) {}

  /**
   * Get trips for a driver (driver sees only their own trips).
   */
  async getTripsForDriver(driverUserId: string, query?: TripQueryDto): Promise<TripResponseDto[]> {
    const driver = await this.db.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver) {
      return [];
    }

    const where: any = { driverId: driver.id };
    if (query?.status) {
      where.status = query.status;
    }

    const page = query?.page || 1;
    const limit = query?.limit || 20;
    const skip = (page - 1) * limit;

    const trips = await this.db.trip.findMany({
      where,
      include: {
        pricingSnapshot: true,
        requirement: {
          include: {
            pricingSnapshot: true,
            vendor: {
              include: { user: true },
            },
          },
        },
        vendor: {
          include: { user: true },
        },
        driver: { include: { user: true } },
      },
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    });

    return trips.map((t) => {
      const dto = this.mapToDto(t, undefined, UserRole.DRIVER);
      return driver.fleetId ? redactForFleetDriver(dto) : dto;
    });
  }

  /**
   * Get trips for a vendor (vendor sees trips under their requirements).
   */
  async getTripsForVendor(vendorUserId: string, query?: TripQueryDto): Promise<TripResponseDto[]> {
    const vendor = await this.db.vendor.findUnique({ where: { userId: vendorUserId } });
    if (!vendor) {
      return [];
    }

    const where: any = { vendorId: vendor.id };
    if (query?.status) {
      where.status = query.status;
    }

    const page = query?.page || 1;
    const limit = query?.limit || 20;
    const skip = (page - 1) * limit;

    const trips = await this.db.trip.findMany({
      where,
      include: {
        pricingSnapshot: true,
        requirement: {
          include: {
            pricingSnapshot: true,
            vendor: {
              include: { user: true },
            },
          },
        },
        vendor: {
          include: { user: true },
        },
        driver: { include: { user: true } },
      },
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    });

    return trips.map((t) => redactForVendor(this.mapToDto(t, undefined, UserRole.VENDOR), t));
  }

  /**
   * Increments fleet driver progress for eligible active incentives upon trip completion
   * and records INCENTIVE_APPROACHING (>=80%) or INCENTIVE_QUALIFIED notifications.
   */
  async updateFleetIncentiveProgress(
    driverId: string,
    fleetId: string,
    startedAt: Date,
    completedAt: Date,
  ): Promise<void> {
    if (!this.db.fleetIncentive || !this.db.fleetIncentiveProgress) return;

    const incentives = await this.db.fleetIncentive.findMany({
      where: {
        fleetId,
        status: 'ACTIVE',
        startsAt: { lte: completedAt },
        endsAt: { gte: completedAt },
      },
    });
    if (!incentives.length) return;

    const durationMinutes = Math.max(
      1,
      Math.round((completedAt.getTime() - startedAt.getTime()) / 60000),
    );

    const driverRecord = this.db.driver?.findUnique
      ? await this.db.driver.findUnique({
          where: { id: driverId },
          select: { userId: true, fullName: true },
        })
      : null;

    for (const incentive of incentives) {
      if (incentive.eligibilityScope === 'SELECTED') {
        const eligibleIds = Array.isArray(incentive.eligibleDriverIds)
          ? (incentive.eligibleDriverIds as string[])
          : [];
        if (!eligibleIds.includes(driverId)) continue;
      }

      const existing = await this.db.fleetIncentiveProgress.findUnique({
        where: {
          incentiveId_driverId: {
            incentiveId: incentive.id,
            driverId,
          },
        },
      });

      const nextCount = (existing?.completedCount ?? 0) + 1;
      const nextMinutes = (existing?.activeMinutes ?? 0) + durationMinutes;

      const qualifiesTarget =
        incentive.type === 'TARGET_BASED' &&
        incentive.targetTrips != null &&
        nextCount >= incentive.targetTrips;
      const qualifiesTime =
        incentive.type === 'TIME_BASED' &&
        incentive.requiredDurationMinutes != null &&
        nextMinutes >= incentive.requiredDurationMinutes;

      const wasQualified = existing?.qualified ?? false;
      const nowQualified = wasQualified || qualifiesTarget || qualifiesTime;

      await this.db.fleetIncentiveProgress.upsert({
        where: {
          incentiveId_driverId: {
            incentiveId: incentive.id,
            driverId,
          },
        },
        create: {
          incentiveId: incentive.id,
          fleetId,
          driverId,
          completedCount: nextCount,
          activeMinutes: nextMinutes,
          qualified: nowQualified,
          qualifiedAt: nowQualified ? completedAt : null,
        },
        update: {
          completedCount: nextCount,
          activeMinutes: nextMinutes,
          qualified: nowQualified,
          ...(nowQualified && !wasQualified ? { qualifiedAt: completedAt } : {}),
        },
      });

      const ratio =
        incentive.type === 'TARGET_BASED' && incentive.targetTrips
          ? nextCount / incentive.targetTrips
          : incentive.type === 'TIME_BASED' && incentive.requiredDurationMinutes
            ? nextMinutes / incentive.requiredDurationMinutes
            : 0;

      if (nowQualified && !wasQualified) {
        if (this.db.fleetNotification) {
          await this.db.fleetNotification
            .create({
              data: {
                fleetId,
                eventType: 'INCENTIVE_QUALIFIED',
                title: 'Driver Qualified for Incentive',
                message: `${driverRecord?.fullName || 'Fleet driver'} qualified for "${incentive.name}".`,
                entityType: 'INCENTIVE',
                entityId: incentive.id,
                actionUrl: '/incentives',
              },
            })
            .catch(() => null);
        }
        if (driverRecord?.userId) {
          this.notifications
            .sendPushToUser(driverRecord.userId, {
              title: 'Incentive Target Reached',
              body: `You qualified for "${incentive.name}"!`,
              type: NotificationType.SYSTEM,
              data: { incentiveId: incentive.id, route: '/incentives' },
              actionUrl: '/incentives',
              saveInApp: true,
            })
            .catch(() => null);
        }
      } else if (!nowQualified && ratio >= 0.8) {
        const prevRatio =
          incentive.type === 'TARGET_BASED' && incentive.targetTrips
            ? (existing?.completedCount ?? 0) / incentive.targetTrips
            : incentive.type === 'TIME_BASED' && incentive.requiredDurationMinutes
              ? (existing?.activeMinutes ?? 0) / incentive.requiredDurationMinutes
              : 0;
        if (prevRatio < 0.8) {
          if (this.db.fleetNotification) {
            await this.db.fleetNotification
              .create({
                data: {
                  fleetId,
                  eventType: 'INCENTIVE_APPROACHING',
                  title: 'Driver Approaching Incentive Target',
                  message: `${driverRecord?.fullName || 'Fleet driver'} reached ${Math.round(ratio * 100)}% of "${incentive.name}".`,
                  entityType: 'INCENTIVE',
                  entityId: incentive.id,
                  actionUrl: '/incentives',
                },
              })
              .catch(() => null);
          }
          if (driverRecord?.userId) {
            this.notifications
              .sendPushToUser(driverRecord.userId, {
                title: 'Almost There!',
                body: `You are ${Math.round(ratio * 100)}% towards "${incentive.name}".`,
                type: NotificationType.SYSTEM,
                data: { incentiveId: incentive.id, route: '/incentives' },
                actionUrl: '/incentives',
                saveInApp: true,
              })
              .catch(() => null);
          }
        }
      }
    }
  }

  async getTripsForOperations(query?: TripQueryDto): Promise<TripResponseDto[]> {
    const page = query?.page || 1;
    const limit = query?.limit || 20;
    const trips = await this.db.trip.findMany({
      where: query?.status ? { status: query.status } : undefined,
      include: {
        requirement: { include: { vendor: { include: { user: true } } } },
        vendor: { include: { user: true } },
        driver: { include: { user: true } },
      },
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
    });

    return trips.map((trip) => this.mapToDto(trip, undefined, UserRole.ADMIN));
  }

  /**
   * Check if current user has any completed trip with a pending review.
   * Enables the mandatory review gatekeeper across mobile and web clients.
   */
  async getPendingReview(userId: string): Promise<{ pending: boolean; pendingCount: number; trip: any | null }> {
    if (!DispatchConfig.reviewGateEnabled) {
      return { pending: false, pendingCount: 0, trip: null };
    }
    const vendor = await this.db.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      return { pending: false, pendingCount: 0, trip: null };
    }

    const { trip: pendingTrip, count } = await findPendingReviewTrip(this.db, vendor.id, userId);

    if (!pendingTrip) {
      return { pending: false, pendingCount: 0, trip: null };
    }

    return {
      pending: true,
      pendingCount: count,
      trip: {
        id: pendingTrip.id,
        status: pendingTrip.status,
        driverId: pendingTrip.driverId,
        driverName: pendingTrip.driver?.user?.fullName || pendingTrip.driver?.fullName || 'Driver',
        vehiclePlate: pendingTrip.driver?.vehiclePlate || undefined,
        vehicleType: pendingTrip.vehicleType,
        pickupAddress: pendingTrip.pickupAddress,
        dropAddress: pendingTrip.dropAddress,
        completedAt: pendingTrip.completedAt?.toISOString(),
      },
    };
  }

  /**
   * Get complete trip details with driver info, vehicle, and events.
   */
  async getTripById(id: string, userId: string, role?: UserRole): Promise<TripDetailResponseDto> {
    const trip = await this.db.trip.findUnique({
      where: { id },
      include: {
        pricingSnapshot: true,
        requirement: {
          include: {
            pricingSnapshot: true,
            vendor: { include: { user: true } },
          },
        },
        vendor: { include: { user: true } },
        driver: { include: { user: true } },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    // Access control: driver, vendor, admin, or corporate user for their tenant's trips
    if (role === UserRole.DRIVER && trip.driver.userId !== userId) {
      throw new ForbiddenException('Not authorized to access this trip');
    }
    if (role === UserRole.VENDOR && trip.requirement.vendor.userId !== userId) {
      throw new ForbiddenException('Not authorized to access this trip');
    }
    // Corporate users can access trips only for their own tenant's requirements
    if (role === UserRole.CORPORATE_ADMIN || role === UserRole.CORPORATE_MANAGER) {
      const requirement = trip.requirement;
      const caller = await this.db.user.findUnique({
        where: { id: userId },
        select: { corporateTenantId: true },
      });
      if (
        !requirement?.corporateTenantId ||
        !caller?.corporateTenantId ||
        caller.corporateTenantId !== requirement.corporateTenantId
      ) {
        throw new ForbiddenException('Not authorized to access this trip');
      }
    }

    const freshPos = await this.resolveTripPosition(trip);
    const effectiveCoords = resolveEffectiveTripCoordinates(trip);
    const baseDto = this.mapToDto(trip, freshPos, role);

    const driverFullName =
      sanitizeRealName(trip.driver?.fullName) ||
      sanitizeRealName(trip.driver?.user?.fullName) ||
      'Driver';
    const driverPhoneNumber = trip.driver?.phone || trip.driver?.user?.phone || undefined;
    const vehiclePlateNumber = trip.driver?.vehiclePlate || undefined;
    const vehicleModelName = trip.driver?.vehicleModel || trip.vehicleType || undefined;

    const vendorRecord = trip.requirement?.vendor || (trip as any).vendor;
    const vendorFullName =
      sanitizeRealName(vendorRecord?.user?.fullName) ||
      sanitizeRealName(vendorRecord?.fullName) ||
      sanitizeRealName(vendorRecord?.organizationName) ||
      'Customer';
    const vendorPhoneNumber = vendorRecord?.phone || vendorRecord?.user?.phone || undefined;
    const vendorOrgName = sanitizeRealName(vendorRecord?.organizationName) || undefined;

    const detail = {
      ...baseDto,
      driverName: driverFullName,
      driverPhone: driverPhoneNumber,
      vehiclePlate: vehiclePlateNumber,
      vehicleModel: vehicleModelName,
      vendorOrganizationName: vendorOrgName,
      vendorName: vendorFullName,
      vendorPhone: vendorPhoneNumber,
      requesterName: vendorFullName,
      vendor: {
        id: trip.vendorId,
        organizationName: vendorOrgName,
        fullName: vendorFullName,
        phone: vendorPhoneNumber,
      },
      startOtp: (role === UserRole.VENDOR || role === UserRole.ADMIN) ? trip.otp : undefined,
      driver: {
        id: trip.driver?.id,
        fullName: driverFullName,
        phone: driverPhoneNumber,
        vehiclePlate: vehiclePlateNumber,
        vehicleModel: vehicleModelName,
        vehicleType: trip.driver?.vehicleType || trip.vehicleType,
        rating: trip.driver?.averageRating ?? 5.0,
        trustScore: trip.driver?.trustScore ?? 100.0,
        user: {
          fullName: driverFullName,
          phone: driverPhoneNumber,
        },
      },
      ...(trip.requirement
        ? {
            requirement: {
              id: trip.requirement.id,
              vehicleType: trip.requirement.vehicleType,
              pickupAddress: trip.pickupAddress || trip.requirement.pickupAddress,
              dropAddress: trip.dropAddress || trip.requirement.dropAddress,
              reportingTime: trip.requirement.reportingTime?.toISOString(),
              distanceKm: trip.selectedRouteDistanceM
                ? Number((Number(trip.selectedRouteDistanceM) / 1000).toFixed(1))
                : ((trip.requirement as any)?.distanceKm ? Number((trip.requirement as any).distanceKm) : undefined),
              durationMinutes: (trip.requirement as any)?.durationMinutes ? Number((trip.requirement as any).durationMinutes) : undefined,
              pickupLat: effectiveCoords.pickupLat ?? undefined,
              pickupLng: effectiveCoords.pickupLng ?? undefined,
              dropLat: effectiveCoords.dropLat ?? undefined,
              dropLng: effectiveCoords.dropLng ?? undefined,
              // Drivers see their payout here; vendors see their own charge; never the other side's amount.
              ...(role === UserRole.VENDOR
                ? {
                    ratePerVehicle: resolvePerTripVendorChargeInr(trip),
                    totalAmount: Number(trip.requirement.totalAmount ?? resolvePerTripVendorChargeInr(trip)),
                  }
                : {
                    ratePerVehicle: Number(baseDto.driverRate || baseDto.driverEarnings),
                    budgetPerVehicle: Number(baseDto.driverRate || baseDto.driverEarnings),
                    suggestedBudget: Number(baseDto.driverRate || baseDto.driverEarnings),
                    totalAmount: Number(baseDto.driverRate || baseDto.driverEarnings),
                  }),
              notes: trip.requirement.notes,
              vendor: {
                organizationName: vendorOrgName,
                fullName: vendorFullName,
                phone: vendorPhoneNumber,
              },
            },
          }
        : {}),
      events: (trip.events || []).map((e) => ({
        id: e.id,
        tripId: e.tripId,
        eventType: e.eventType,
        latitude: e.latitude ? Number(e.latitude) : undefined,
        longitude: e.longitude ? Number(e.longitude) : undefined,
        metadata: e.metadata,
        createdAt: e.createdAt.toISOString(),
      })),
    };
    if (role === UserRole.VENDOR) {
      return redactForVendor(detail, trip) as TripDetailResponseDto;
    }
    if (role === UserRole.DRIVER && trip.driver?.fleetId) {
      return redactForFleetDriver(detail) as TripDetailResponseDto;
    }
    return detail as TripDetailResponseDto;
  }

  /**
   * Get historical breadcrumb events for live tracking / route playback.
   */
  async getTripEvents(id: string, userId: string, role?: UserRole): Promise<TripEventResponseDto[]> {
    const detail = await this.getTripById(id, userId, role);
    return detail.events || [];
  }

  /**
   * Get chat messages between driver and vendor/user for a specific trip.
   */
  async getTripMessages(tripId: string, userId: string, role?: UserRole): Promise<any[]> {
    const trip = await this.db.trip.findUnique({
      where: { id: tripId },
      include: {
        driver: true,
        requirement: { include: { vendor: true } },
      },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    if (role === UserRole.DRIVER && trip.driver.userId !== userId) {
      throw new ForbiddenException('Not authorized to access messages for this trip');
    }
    if (role === UserRole.VENDOR && trip.requirement?.vendor?.userId !== userId) {
      throw new ForbiddenException('Not authorized to access messages for this trip');
    }

    const events = await this.db.tripEvent.findMany({
      where: {
        tripId,
        eventType: 'CHAT_MESSAGE',
      },
      orderBy: { createdAt: 'asc' },
    });

    return events.map((e) => {
      const meta = (e.metadata as any) || {};
      return {
        id: e.id,
        tripId: e.tripId,
        senderId: meta.senderId || '',
        senderName: meta.senderName || (meta.senderRole === 'DRIVER' ? 'Driver' : 'User'),
        senderRole: meta.senderRole || '',
        text: meta.text || '',
        createdAt: e.createdAt.toISOString(),
      };
    });
  }

  /**
   * Send a chat message for a trip between driver and vendor/user.
   */
  async sendTripMessage(tripId: string, userId: string, role: UserRole | undefined, text: string): Promise<any> {
    const cleanText = (text || '').trim();
    if (!cleanText) {
      throw new BadRequestException('Message text cannot be empty');
    }

    const trip = await this.db.trip.findUnique({
      where: { id: tripId },
      include: {
        driver: { include: { user: true } },
        requirement: { include: { vendor: { include: { user: true } } } },
      },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    if (role === UserRole.DRIVER && trip.driver.userId !== userId) {
      throw new ForbiddenException('Not authorized to send messages for this trip');
    }
    if (role === UserRole.VENDOR && trip.requirement?.vendor?.userId !== userId) {
      throw new ForbiddenException('Not authorized to send messages for this trip');
    }

    const senderUser = await this.db.user.findUnique({ where: { id: userId } });
    const senderName = senderUser?.fullName || (role === UserRole.DRIVER ? (trip.driver?.fullName || 'Driver') : (trip.requirement?.vendor?.fullName || 'User'));

    const event = await this.db.tripEvent.create({
      data: {
        tripId,
        eventType: 'CHAT_MESSAGE',
        metadata: {
          senderId: userId,
          senderName,
          senderRole: role || 'USER',
          text: cleanText,
        },
      },
    });

    const messagePayload = {
      id: event.id,
      tripId,
      senderId: userId,
      senderName,
      senderRole: role || 'USER',
      text: cleanText,
      createdAt: event.createdAt.toISOString(),
    };

    // Emit real-time events across trip, driver/vendor, and recipient user SSE channels
    this.notifications.emitEvent(`trip:${tripId}`, 'CHAT_MESSAGE', messagePayload);
    this.notifications.emitEvent(`trip:${tripId}`, 'TRIP_CHAT_MESSAGE', messagePayload);

    const recipientUserId = role === UserRole.DRIVER
      ? trip.requirement?.vendor?.userId
      : trip.driver?.userId;

    if (role === UserRole.DRIVER) {
      this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'TRIP_CHAT_MESSAGE', messagePayload);
    } else {
      this.notifications.emitEvent(`driver:${trip.driverId}`, 'TRIP_CHAT_MESSAGE', messagePayload);
    }

    if (recipientUserId) {
      this.notifications.emitEvent(`user:${recipientUserId}`, 'TRIP_CHAT_MESSAGE', messagePayload);
      this.notifications.sendPushToUser(recipientUserId, {
        title: `New message from ${senderName}`,
        body: cleanText,
        type: NotificationType.TRIP_STATUS,
        data: {
          type: 'TRIP_CHAT_MESSAGE',
          tripId,
          messageId: event.id,
          senderId: userId,
          senderName,
          otherPartyName: senderName,
          text: cleanText,
          route: `/trips/${tripId}/chat`,
        },
        actionUrl: `/trips/${tripId}/chat`,
        saveInApp: true,
      }).catch((err) => this.logger.warn(`Chat push to ${recipientUserId} failed: ${err?.message ?? err}`));
    }

    return messagePayload;
  }

  /**
   * Mark driver ARRIVED at pickup location.
   * Enforces strict <= 100m pickup geofence when pickup coordinates exist.
   * Triggers OTP notification to the vendor.
   */
  async markArrived(id: string, driverUserId: string, dto?: ArriveTripDto): Promise<TripResponseDto> {
    const trip = await this.findAndVerifyDriverTrip(id, driverUserId);

    if (trip.status === TripStatus.COMPLETED || trip.status === TripStatus.CANCELLED) {
      throw new BadRequestException(`Trip is already ${trip.status.toLowerCase()}. Please refresh your trips.`);
    }

    if (trip.status === TripStatus.ARRIVED) {
      // Idempotent retry: driver already marked arrived
      return this.mapToDto(trip);
    }

    validateTripTransition(trip.status as TripStatus, TripStatus.ARRIVED);

    const effectiveCoords = resolveEffectiveTripCoordinates(trip);
    const livePos = await this.resolveTripPosition(trip, dto?.currentLocation, dto?.accuracyM);
    const radiusM = TripGeofenceConfig.radiusMeters;

    if (effectiveCoords.pickupLat !== null && effectiveCoords.pickupLng !== null) {
      if (!livePos) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'LOCATION_REQUIRED',
          message: `Cannot verify arrival: live GPS location within ${radiusM}m of pickup is required.`,
        });
      }
      const distMeters = haversineMeters(
        livePos.latitude,
        livePos.longitude,
        effectiveCoords.pickupLat,
        effectiveCoords.pickupLng,
      );
      if (!Number.isFinite(distMeters) || distMeters > radiusM) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'OUTSIDE_100M_GEOFENCE',
          distanceMeters: Number.isFinite(distMeters) ? distMeters : null,
          maxRadiusMeters: radiusM,
          message: `Arrival blocked: you are ${Number.isFinite(distMeters) ? distMeters : 'an unknown distance'}m away from the pickup location (must be within ${radiusM}m).`,
        });
      }
    }

    const now = new Date();
    if (livePos) {
      try {
        await this.db.driver.update({
          where: { id: trip.driverId },
          data: {
            currentLat: livePos.latitude,
            currentLng: livePos.longitude,
            lastLocationAt: now,
          },
        });
      } catch {
        // Non-fatal: driver position cache update best-effort
      }
    }

    const updated = await this.db.trip.update({
      where: { id },
      data: {
        status: TripStatus.ARRIVED,
        ...(trip.pickupProximityNotifiedAt ? {} : { pickupProximityNotifiedAt: now }),
      },
      include: {
        pricingSnapshot: true,
        requirement: { include: { pricingSnapshot: true, vendor: { include: { user: true } } } },
        driver: true,
      },
    });

    // Record arrival event
    await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'DRIVER_ARRIVED',
        latitude: livePos?.latitude ?? trip.driver.currentLat,
        longitude: livePos?.longitude ?? trip.driver.currentLng,
        ...(effectiveCoords.pickupLat !== null && effectiveCoords.pickupLng !== null && livePos
          ? {
              metadata: {
                distanceMeters: haversineMeters(
                  livePos.latitude,
                  livePos.longitude,
                  effectiveCoords.pickupLat,
                  effectiveCoords.pickupLng,
                ),
                accuracyM: dto?.accuracyM,
              },
            }
          : {}),
      },
    });

    // Notify vendor in real-time
    this.notifications.emitEvent(`vendor:${updated?.vendorId ?? trip.vendorId}`, 'TRIP_DRIVER_ARRIVED', {
      tripId: id,
      driverName: updated?.driver?.fullName ?? trip.driver?.fullName,
      vehiclePlate: updated?.driver?.vehiclePlate ?? trip.driver?.vehiclePlate,
      otp: updated?.otp ?? trip.otp,
      reportingTime: (updated?.reportingTime ?? trip.reportingTime ?? new Date()).toISOString(),
    });
    if (updated?.requirement?.vendor?.userId) {
      this.notifications.emitEvent(`user:${updated.requirement.vendor.userId}`, 'TRIP_DRIVER_ARRIVED', {
        tripId: id,
        driverName: updated?.driver?.fullName ?? trip.driver?.fullName,
        vehiclePlate: updated?.driver?.vehiclePlate ?? trip.driver?.vehiclePlate,
        otp: updated?.otp ?? trip.otp,
        reportingTime: (updated?.reportingTime ?? trip.reportingTime ?? new Date()).toISOString(),
      });
    }

    // Notify driver in real-time
    this.notifications.emitEvent(`driver:${updated?.driverId ?? trip.driverId}`, 'TRIP_ARRIVED', { tripId: id });
    this.notifications.emitEvent(`user:${driverUserId}`, 'TRIP_ARRIVED', { tripId: id });
    this.notifications.emitEvent('ops:manual-dispatch', 'TRIP_DRIVER_ARRIVED', {
      tripId: id,
      requirementId: updated?.requirementId ?? trip.requirementId,
      driverId: trip.driverId,
      status: TripStatus.ARRIVED,
    });

    // FCM Push to Vendor: Driver Arrived with OTP
    if (updated?.requirement?.vendor?.userId) {
      this.notifications.sendPushToUser(updated.requirement.vendor.userId, {
        title: 'Driver Has Arrived',
        body: `Driver ${updated?.driver?.fullName ?? trip.driver?.fullName ?? 'Driver'} has arrived at pickup. Verification OTP is ${updated?.otp ?? trip.otp}.`,
        type: NotificationType.TRIP_STATUS,
        data: { tripId: id, otp: updated?.otp ?? trip.otp, route: `/trips/${id}` },
        actionUrl: `/trips/${id}`,
        saveInApp: true,
      }).catch((err) => this.logger.warn(`Push to vendor on arrival failed: ${err.message}`));
    }

    await this.audit.log({
      userId: driverUserId,
      action: 'TRIP_DRIVER_ARRIVED',
      entityType: 'TRIP',
      entityId: id,
      metadata: { driverId: trip.driverId },
    });

    await runSafeTelemetry(this.logger, `Trip.arrivedAt(${id})`, () =>
      (this.db.trip as any).update({
        where: { id },
        data: { arrivedAt: now },
      }),
    );

    return this.mapToDto(updated ?? trip);
  }

  /**
   * Start trip via OTP validation.
   * State Transition: ARRIVED -> IN_PROGRESS per docs/12_STATE_MACHINES.md.
   */
  async startTrip(id: string, driverUserId: string, dto: StartTripDto): Promise<TripResponseDto> {
    const trip = await this.findAndVerifyDriverTrip(id, driverUserId);

    validateTripTransition(trip.status as TripStatus, TripStatus.IN_PROGRESS);

    // Strict OTP verification against stored trip OTP
    if (trip.otp && trip.otp !== dto.otp) {
      throw new BadRequestException('Invalid OTP. Trip start requires valid OTP from the vendor.');
    }

    const effectiveCoords = resolveEffectiveTripCoordinates(trip);
    const livePos = await this.resolveTripPosition(
      trip,
      dto?.currentLocation,
      (dto as any)?.accuracyM,
    );
    const radiusM = TripGeofenceConfig.radiusMeters;

    if (effectiveCoords.pickupLat !== null && effectiveCoords.pickupLng !== null) {
      if (!livePos) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'LOCATION_REQUIRED',
          message: `Cannot start trip: live GPS location within ${radiusM}m of pickup is required.`,
        });
      }
      const distMeters = haversineMeters(
        livePos.latitude,
        livePos.longitude,
        effectiveCoords.pickupLat,
        effectiveCoords.pickupLng,
      );
      if (!Number.isFinite(distMeters) || distMeters > radiusM) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'OUTSIDE_100M_GEOFENCE',
          distanceMeters: Number.isFinite(distMeters) ? distMeters : null,
          maxRadiusMeters: radiusM,
          message: `Trip start blocked: you are ${Number.isFinite(distMeters) ? Math.round(distMeters) : 'an unknown distance'}m away from pickup (must be within ${radiusM}m).`,
        });
      }
    }

    const now = new Date();
    const persistedLat = livePos?.latitude ?? dto.currentLocation.latitude;
    const persistedLng = livePos?.longitude ?? dto.currentLocation.longitude;

    // Update driver coordinates
    await this.db.driver.update({
      where: { id: trip.driverId },
      data: {
        currentLat: persistedLat,
        currentLng: persistedLng,
        lastLocationAt: now,
        ...(typeof (dto as any)?.accuracyM === 'number' && Number.isFinite((dto as any).accuracyM)
          ? { gpsAccuracyM: (dto as any).accuracyM }
          : {}),
      } as any,
    });

    // Record start event
    await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'TRIP_STARTED',
        latitude: persistedLat,
        longitude: persistedLng,
      },
    });

    const updated = await this.db.trip.update({
      where: { id },
      data: {
        status: TripStatus.IN_PROGRESS,
        startedAt: now,
      },
      include: { requirement: true },
    });

    // Transition parent requirement to IN_PROGRESS if currently FULFILLED
    if (updated.requirement.status === RequirementStatus.FULFILLED) {
      await this.db.requirement.update({
        where: { id: updated.requirementId },
        data: { status: RequirementStatus.IN_PROGRESS },
      });
    }

    // Emit real-time event to vendor and driver
    this.notifications.emitEvent(`vendor:${updated.vendorId}`, 'TRIP_STARTED', {
      tripId: id,
      startedAt: now.toISOString(),
      pickupLocation: dto.currentLocation,
      pickupAddress: updated.requirement?.pickupAddress,
      dropAddress: updated.requirement?.dropAddress,
    });
    this.notifications.emitEvent(`driver:${trip.driverId}`, 'TRIP_STARTED', { tripId: id });
    this.notifications.emitEvent(`user:${driverUserId}`, 'TRIP_STARTED', { tripId: id });
    this.notifications.emitEvent('ops:manual-dispatch', 'TRIP_STARTED', {
      tripId: id,
      requirementId: updated.requirementId,
      driverId: trip.driverId,
      status: TripStatus.IN_PROGRESS,
    });

    // FCM Push to Vendor: Trip Started
    const vendorRecord = await this.db.vendor.findUnique({
      where: { id: updated.vendorId },
      select: { userId: true },
    });
    if (vendorRecord?.userId) {
      this.notifications.sendPushToUser(vendorRecord.userId, {
        title: 'Trip in Progress',
        body: `Trip #${id.substring(0, 8)} with ${trip.driver.fullName} is now in progress.`,
        type: NotificationType.TRIP_STATUS,
        data: { tripId: id, route: `/trips/${id}` },
        actionUrl: `/trips/${id}`,
        saveInApp: true,
      }).catch((err) => this.logger.warn(`Push to vendor on start failed: ${err.message}`));
    }

    await this.audit.log({
      userId: driverUserId,
      action: 'TRIP_STARTED',
      entityType: 'TRIP',
      entityId: id,
      metadata: { startedAt: now.toISOString() },
    });

    const arrivedAnchor: Date | null =
      (trip as any).arrivedAt || trip.pickupProximityNotifiedAt || null;
    const waitTimeSeconds = arrivedAnchor
      ? Math.max(0, Math.round((now.getTime() - new Date(arrivedAnchor).getTime()) / 1000))
      : undefined;

    await runSafeTelemetry(this.logger, `Trip.startTelemetry(${id})`, () =>
      (this.db.trip as any).update({
        where: { id },
        data: {
          otpVerifiedAt: now,
          ...(waitTimeSeconds !== undefined ? { waitTimeSeconds } : {}),
        },
      }),
    );
    await recordDriverAvailabilityChange(this.db, this.logger, {
      driverId: trip.driverId,
      previousStatus: trip.driver?.availabilityStatus,
      newStatus: DriverAvailability.BUSY,
      source: 'TRIP_STARTED',
      at: now,
    });

    return this.mapToDto(updated);
  }

  /**
   * Update driver's live GPS telemetry during an active trip.
   *
   * Order matters for latency: the live-map fan-out (Pub/Sub + latest-position cache) and the
   * dispatch geo index happen on every ping; the Postgres writes (driver position, LOCATION_PING
   * breadcrumb) are throttled to one per TRIP_LOCATION_PERSIST_INTERVAL_SEC (default 10) per trip
   * by a Redis SET NX gate. Without Redis every ping is persisted (fail safe).
   */
  async updateLocation(id: string, driverUserId: string, dto: TripLocationUpdateDto): Promise<void> {
    const trip = await this.findAndVerifyDriverTrip(id, driverUserId);

    // Only allow location updates for active trips
    const activeStatuses: TripStatus[] = [TripStatus.ASSIGNED, TripStatus.ARRIVED, TripStatus.IN_PROGRESS];
    if (!activeStatuses.includes(trip.status as TripStatus)) {
      throw new BadRequestException('Cannot update location for an inactive trip');
    }

    const now = new Date();
    const { latitude, longitude } = dto.location;

    // 1. Live map: latest-position cache + Pub/Sub fan-out (fire and forget). Speed arrives in m/s.
    const hasSpeed = dto.speed !== undefined && dto.speed !== null && Number.isFinite(Number(dto.speed));
    const hasHeading = dto.heading !== undefined && dto.heading !== null && Number.isFinite(Number(dto.heading));
    const driver: any = (trip as any).driver;
    const driverName = driver?.fullName || undefined;
    const vehicleNumber = driver?.vehiclePlate || undefined;
    const telemetryPayload: LiveVehicleTelemetryPayload = {
      routeId: id,
      kind: 'TRIP',
      tripId: id,
      driverId: trip.driverId ?? '',
      ...(driverName ? { driverName } : {}),
      ...(vehicleNumber ? { vehicleNumber } : {}),
      lat: latitude,
      lng: longitude,
      speedKph: hasSpeed ? Math.round(Number(dto.speed) * 3.6) : 0,
      heading: hasHeading ? Number(dto.heading) : 0,
      // TripLocationUpdateDto carries no device timestamp yet: server receive time.
      recordedAt: now.getTime(),
      receivedAt: now.getTime(),
      gpsState: 'LIVE',
      status: trip.status,
      ...(dto.accuracyM !== undefined &&
      dto.accuracyM !== null &&
      Number.isFinite(Number(dto.accuracyM)) &&
      Number(dto.accuracyM) >= 0
        ? { accuracyM: Number(dto.accuracyM) }
        : {}),
    };
    const raw = JSON.stringify(telemetryPayload);
    const client: any = this.redis?.getClient() ?? null;
    if (client && typeof client.set === 'function') {
      Promise.resolve(client.set(TripTelemetryKeys.latest(id), raw, 'EX', TRIP_LATEST_TTL_SEC)).catch(() => undefined);
    } else if (this.redis) {
      this.redis.set(TripTelemetryKeys.latest(id), raw, TRIP_LATEST_TTL_SEC).catch(() => undefined);
    }
    if (this.pubsub) {
      this.pubsub.publishBatched(TelemetryChannels.opsFleet, raw);
      this.pubsub.publishBatched(TelemetryChannels.trip(id), raw);
    }

    // 2. Keep the dispatch spatial index fresh (dispatch re-checks availability in the DB).
    this.locations
      ?.indexDriverLocation(trip.driverId, latitude, longitude, trip.vehicleType as string, {
        ...(hasHeading ? { heading: Number(dto.heading) } : {}),
        ...(hasSpeed ? { speedKph: Math.round(Number(dto.speed) * 3.6) } : {}),
      })
      .catch(() => undefined);

    // 3. Vendor channel (unchanged contract)
    this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'TRIP_LOCATION_UPDATE', {
      tripId: id,
      driverId: trip.driverId,
      latitude,
      longitude,
      heading: dto.heading,
      speed: dto.speed,
      timestamp: now.toISOString(),
    });

    // 3b. Immediate 100m geofence proximity evaluation (so pickup/drop alerts & post-OTP lock fire without delay)
    if (this.geofenceMonitor) {
      await this.geofenceMonitor
        .evaluateTripPosition(trip, latitude, longitude, dto.accuracyM, now.getTime())
        .catch((err) => this.logger.warn(`Inline geofence check failed: ${err?.message ?? err}`));
    }

    // 4. Postgres, throttled per trip.
    if (!(await this.shouldPersistLocation(id))) return;

    const speedKphVal = hasSpeed ? Math.round(Number(dto.speed) * 3.6 * 10) / 10 : undefined;
    const headingVal = hasHeading ? Number(dto.heading) : undefined;
    const accuracyVal = typeof dto.accuracyM === 'number' ? dto.accuracyM : undefined;

    await this.db.driver.update({
      where: { id: trip.driverId },
      data: {
        currentLat: latitude,
        currentLng: longitude,
        lastLocationAt: now,
        ...(speedKphVal !== undefined ? { speedKph: speedKphVal } : {}),
        ...(headingVal !== undefined ? { heading: headingVal } : {}),
        ...(accuracyVal !== undefined ? { gpsAccuracyM: accuracyVal } : {}),
      },
    });

    // Sampled breadcrumb (one per persist interval), not one row per ping.
    await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'LOCATION_PING',
        latitude,
        longitude,
        metadata: {
          heading: dto.heading,
          speed: dto.speed,
        },
      },
    });

    await runSafeTelemetry(this.logger, `TripPosition(${id})`, async () => {
      const client = this.db as any;
      if (client.tripPosition) {
        await client.tripPosition.create({
          data: {
            tripId: id,
            driverId: trip.driverId,
            latitude,
            longitude,
            ...(speedKphVal !== undefined ? { speedKph: speedKphVal } : {}),
            ...(headingVal !== undefined ? { heading: headingVal } : {}),
            ...(accuracyVal !== undefined ? { accuracyM: accuracyVal } : {}),
            recordedAt: now,
          },
        });
      }
    });
  }

  /** True at most once per TRIP_LOCATION_PERSIST_INTERVAL_SEC per trip; always true without Redis. */
  private async shouldPersistLocation(tripId: string): Promise<boolean> {
    const env = process.env.TRIP_LOCATION_PERSIST_INTERVAL_SEC;
    const n = Number(env);
    const intervalSec = env !== undefined && env !== '' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 10;
    if (intervalSec === 0) return true;
    const client: any = this.redis?.getClient() ?? null;
    if (!client || typeof client.set !== 'function') return true;
    try {
      return (await client.set(TripTelemetryKeys.persistGate(tripId), '1', 'EX', intervalSec, 'NX')) !== null;
    } catch {
      return true;
    }
  }

  /**
   * Complete trip.
   * State Transition: IN_PROGRESS -> COMPLETED per docs/12_STATE_MACHINES.md.
   * Frees driver back to AVAILABLE, completes assignment, and checks requirement completion.
   */
  async completeTrip(id: string, driverUserId: string, dto: CompleteTripDto): Promise<TripResponseDto> {
    const trip = await this.findAndVerifyDriverTrip(id, driverUserId);

    if (trip.status === TripStatus.COMPLETED) {
      // Idempotent retry: the earning was already credited exactly once.
      return this.mapToDto(trip);
    }
    validateTripTransition(trip.status as TripStatus, TripStatus.COMPLETED);

    const effectiveCoords = resolveEffectiveTripCoordinates(trip);
    const livePos = await this.resolveTripPosition(trip, dto?.currentLocation, dto?.accuracyM);
    const radiusM = TripGeofenceConfig.radiusMeters;

    if (effectiveCoords.dropLat !== null && effectiveCoords.dropLng !== null) {
      if (!livePos) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'LOCATION_REQUIRED',
          message: `Cannot complete trip: live GPS location within ${radiusM}m of destination is required.`,
        });
      }
      const distMeters = haversineMeters(
        livePos.latitude,
        livePos.longitude,
        effectiveCoords.dropLat,
        effectiveCoords.dropLng,
      );
      if (!Number.isFinite(distMeters) || distMeters > radiusM) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'OUTSIDE_100M_GEOFENCE',
          distanceMeters: Number.isFinite(distMeters) ? distMeters : null,
          maxRadiusMeters: radiusM,
          message: `Completion blocked: you are ${Number.isFinite(distMeters) ? distMeters : 'an unknown distance'}m away from destination (must be within ${radiusM}m).`,
        });
      }
    }

    const pricingSnapshot = (trip as any)?.pricingSnapshot ?? (trip.requirement as any)?.pricingSnapshot ?? null;
    const zonalQuote = (trip.requirement as any)?.zonalQuote ?? null;
    const claimedToll = dto.tollCharges || 0;
    const claimedParking = dto.parkingCharges || 0;
    // Driver earnings come from the booking's pricing snapshot (or, for bookings made before the
    // distance engine, the legacy zonal quote snapshot they were accepted under).
    const tollCharges = (pricingSnapshot || zonalQuote) ? 0 : claimedToll;
    const parkingCharges = (pricingSnapshot || zonalQuote) ? 0 : claimedParking;
    const fareAmount = pricingSnapshot
      ? pricingSnapshot.driverPayoutPaise / 100
      : (zonalQuote ? zonalQuote.driverFarePaise / 100 : Number(trip.driverRate));

    const totalDriverEarnings = fareAmount + tollCharges + parkingCharges;
    const now = new Date();

    const completionResult = await this.db.$transaction(async (tx) => {
      // 1. Claim the completion atomically: a retried or concurrent request cannot credit twice.
      const claimed = await tx.trip.updateMany({
        where: { id, status: trip.status },
        data: {
          status: TripStatus.COMPLETED,
          completedAt: now,
          tollCharges,
          parkingCharges,
          totalDriverEarnings,
        },
      });
      if (claimed.count !== 1) {
        return null;
      }
      const updatedTrip = await tx.trip.findUnique({
        where: { id },
        include: { requirement: true },
      });
      if (!updatedTrip) {
        throw new NotFoundException('Trip not found');
      }

      // 2. Complete associated assignment
      await tx.assignment.update({
        where: { id: trip.assignmentId },
        data: { status: AssignmentStatus.COMPLETED },
      });

      // 3. Release driver availability (OFFLINE if fleet shift expired mid-trip), increment totalTrips & trustScore
      const isFleetDriver = Boolean(trip.driver?.fleetId);
      const nextAvailability = isFleetDriver
        ? await resolvePostTripAvailability(tx, { id: trip.driverId, fleetId: trip.driver?.fleetId }, now)
        : DriverAvailability.AVAILABLE;
      const updatedDriver = await tx.driver.update({
        where: { id: trip.driverId },
        data: {
          availabilityStatus: nextAvailability,
          ...(isFleetDriver ? {} : { walletBalance: { increment: totalDriverEarnings } }),
          totalTrips: { increment: 1 },
          // Atomic increment (an absolute write from the pre-transaction read would erase
          // concurrent acceptance-rate penalties/rewards); clamped below.
          trustScore: { increment: 0.5 },
          currentLat: dto?.currentLocation?.latitude ? dto.currentLocation.latitude : undefined,
          currentLng: dto?.currentLocation?.longitude ? dto.currentLocation.longitude : undefined,
          lastLocationAt: now,
        },
      });
      await tx.driver.updateMany({
        where: { id: trip.driverId, trustScore: { gt: 100 } },
        data: { trustScore: 100 },
      });

      // 4. Record immutable ledger entry (FLEET for fleet drivers, DRIVER for independent drivers)
      await tx.ledgerEntry.create({
        data: {
          accountType: isFleetDriver ? 'FLEET' : 'DRIVER',
          accountId: isFleetDriver ? trip.driver!.fleetId! : trip.driverId,
          entryType: 'CREDIT',
          amount: totalDriverEarnings,
          balanceAfter: isFleetDriver ? totalDriverEarnings : updatedDriver.walletBalance,
          referenceType: 'TRIP_EARNINGS',
          referenceId: trip.id,
          description: isFleetDriver
            ? `Fleet trip attribution for trip ${trip.id.slice(-6)} (Driver ${trip.driverId})`
            : `Driver payout for trip ${trip.id.slice(-6)} (Fare: ₹${fareAmount}${tollCharges ? `, Toll: ₹${tollCharges}` : ''}${parkingCharges ? `, Parking: ₹${parkingCharges}` : ''})`,
        },
      });

      // 7. Distance engine platform spread and escort payable
      if (pricingSnapshot && pricingSnapshot.grossSpreadPaise > 0) {
        await tx.ledgerEntry.create({
          data: {
            accountType: 'PLATFORM',
            accountId: trip.vendorId,
            entryType: 'CREDIT',
            amount: pricingSnapshot.grossSpreadPaise / 100,
            balanceAfter: pricingSnapshot.grossSpreadPaise / 100,
            referenceType: 'DISTANCE_PLATFORM_SPREAD',
            referenceId: trip.id,
            description: `Distance spread for trip ${trip.id.slice(-6)} (${(pricingSnapshot.distanceM / 1000).toFixed(1)} km, plan ${pricingSnapshot.planVersion})`,
          },
        });
      }
      if (pricingSnapshot && pricingSnapshot.hasEscort && pricingSnapshot.escortFarePaise > 0) {
        await tx.ledgerEntry.create({
          data: {
            accountType: 'ESCORT_PAYABLE',
            accountId: trip.vendorId,
            entryType: 'CREDIT',
            amount: pricingSnapshot.escortFarePaise / 100,
            balanceAfter: pricingSnapshot.escortFarePaise / 100,
            referenceType: 'DISTANCE_ESCORT_PAYABLE',
            referenceId: trip.id,
            description: `Escort service payable for trip ${trip.id.slice(-6)} (payee settled by operations)`,
          },
        });
      }

      // 7b. Legacy (pre-distance-engine) zonal booking: record its escort payable.
      if (zonalQuote) {
        if (zonalQuote.hasEscort && zonalQuote.escortFarePaise > 0) {
          await tx.ledgerEntry.create({
            data: {
              accountType: 'ESCORT_PAYABLE',
              accountId: trip.vendorId,
              entryType: 'CREDIT',
              amount: zonalQuote.escortFarePaise / 100,
              balanceAfter: zonalQuote.escortFarePaise / 100,
              referenceType: 'ZONAL_ESCORT_PAYABLE',
              referenceId: trip.id,
              description: `Escort service payable for trip ${trip.id.slice(-6)} (payee settled by operations)`,
            },
          });
        }
      }

      // 4. Check if all trips for the parent requirement are COMPLETED
      const remainingActiveTrips = await tx.trip.count({
        where: {
          requirementId: trip.requirementId,
          status: { not: TripStatus.COMPLETED },
        },
      });

      if (remainingActiveTrips === 0) {
        await tx.requirement.update({
          where: { id: trip.requirementId },
          data: { status: RequirementStatus.COMPLETED },
        });
      }

      return { updatedTrip, updatedDriver };
    }, { timeout: 30000, maxWait: 10000 });

    const updated = completionResult?.updatedTrip;
    const updatedDriver = completionResult?.updatedDriver;

    if (!updated) {
      // Duplicate completion: return the already-completed trip without a second credit.
      const current = await this.db.trip.findUnique({ where: { id }, include: { requirement: true } });
      if (current?.status === TripStatus.COMPLETED) {
        return this.mapToDto(current);
      }
      throw new ConflictException('Trip state changed during completion. Please retry.');
    }

    // Re-index at drop-off only if driver remains AVAILABLE (do not re-index if fleet shift ended mid-trip)
    const postTripStatus = updatedDriver?.availabilityStatus || DriverAvailability.AVAILABLE;
    if (postTripStatus === DriverAvailability.OFFLINE) {
      await this.locations?.removeDriverFromAvailable(trip.driverId).catch(() => undefined);
    } else if (dto?.currentLocation?.latitude && dto?.currentLocation?.longitude) {
      this.locations
        ?.indexDriverLocation(updated.driverId, dto.currentLocation.latitude, dto.currentLocation.longitude, updated.vehicleType as string)
        .catch(() => undefined);
    }

    // Record completion event
    await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'TRIP_COMPLETED',
        latitude: dto?.currentLocation?.latitude,
        longitude: dto?.currentLocation?.longitude,
        metadata: {
          totalEarnings: totalDriverEarnings,
          tollCharges,
          parkingCharges,
          ...(zonalQuote && (claimedToll || claimedParking)
            ? { pendingOpsApproval: { tollCharges: claimedToll, parkingCharges: claimedParking } }
            : {}),
        },
      },
    });

    await runSafeTelemetry(this.logger, `Trip.completeTelemetry(${id})`, async () => {
      const startedAnchor = updated.startedAt || trip.createdAt;
      const actualDurationSeconds = Math.max(
        0,
        Math.round((now.getTime() - new Date(startedAnchor).getTime()) / 1000),
      );
      let actualDistanceM: number | undefined = trip.selectedRouteDistanceM ?? undefined;
      const client = this.db as any;
      if (client.tripPosition) {
        const pts = await client.tripPosition.findMany({
          where: { tripId: id },
          orderBy: { recordedAt: 'asc' },
          select: { latitude: true, longitude: true },
        });
        if (pts.length >= 2) {
          let sumM = 0;
          for (let i = 1; i < pts.length; i++) {
            sumM += haversineMeters(
              Number(pts[i - 1].latitude),
              Number(pts[i - 1].longitude),
              Number(pts[i].latitude),
              Number(pts[i].longitude),
            );
          }
          if (sumM > 0) actualDistanceM = Math.round(sumM);
        }
      }
      await client.trip.update({
        where: { id },
        data: {
          actualDurationSeconds,
          ...(actualDistanceM !== undefined ? { actualDistanceM } : {}),
        },
      });
    });
    await recordDriverAvailabilityChange(this.db, this.logger, {
      driverId: trip.driverId,
      previousStatus: trip.driver?.availabilityStatus || DriverAvailability.BUSY,
      newStatus: postTripStatus,
      source: 'TRIP_COMPLETED',
      at: now,
    });

    // Real-time notifications
    this.notifications.emitEvent(`vendor:${updated.vendorId}`, 'TRIP_COMPLETED', {
      tripId: id,
      requirementId: updated.requirementId,
      completedAt: now.toISOString(),
      ...(zonalQuote ? {} : { totalEarnings: totalDriverEarnings }),
    });

    const isFleetDriver = Boolean((updatedDriver as any)?.fleetId);
    this.notifications.emitEvent(`driver:${updated.driverId}`, 'TRIP_COMPLETED', {
      tripId: id,
      ...(isFleetDriver ? {} : { totalEarnings: totalDriverEarnings }),
    });
    this.notifications.emitEvent(`user:${driverUserId}`, 'TRIP_COMPLETED', {
      tripId: id,
      ...(isFleetDriver ? {} : { totalEarnings: totalDriverEarnings }),
    });
    this.notifications.emitEvent('ops:manual-dispatch', 'TRIP_COMPLETED', {
      tripId: id,
      requirementId: updated.requirementId,
      driverId: updated.driverId,
      status: TripStatus.COMPLETED,
    });

    // FCM Push to Driver: hide earnings for fleet-associated drivers
    this.notifications.sendPushToUser(driverUserId, {
      title: 'Trip Completed',
      body: isFleetDriver
        ? 'Trip completed successfully!'
        : `Trip finished! ₹${totalDriverEarnings} has been credited to your wallet.`,
      type: NotificationType.WALLET_UPDATE,
      data: isFleetDriver
        ? { tripId: id, route: '/trips' }
        : { tripId: id, totalEarnings: String(totalDriverEarnings), route: '/wallet' },
      actionUrl: isFleetDriver ? '/trips' : '/wallet',
      saveInApp: true,
    }).catch((err) => this.logger.warn(`Driver trip completed push failed: ${err.message}`));

    // Update fleet incentive progress if the driver belongs to a fleet
    if (isFleetDriver && (updatedDriver as any)?.fleetId && this.db.fleetIncentive) {
      this.updateFleetIncentiveProgress(
        updated.driverId,
        (updatedDriver as any).fleetId,
        updated.startedAt || updated.createdAt,
        now,
      ).catch((err) => this.logger.warn(`Fleet incentive progress update failed: ${err.message}`));
    }

    // FCM Push to Vendor: Trip Completed
    const vendorUser = await this.db.vendor.findUnique({
      where: { id: updated.vendorId },
      select: { userId: true },
    });
    if (vendorUser?.userId) {
      this.notifications.emitEvent(`user:${vendorUser.userId}`, 'TRIP_COMPLETED', {
        tripId: id,
        requirementId: updated.requirementId,
        completedAt: now.toISOString(),
        ...(zonalQuote ? {} : { totalEarnings: totalDriverEarnings }),
      });
      this.notifications.sendPushToUser(vendorUser.userId, {
        title: 'Trip Delivered',
        body: `Trip #${id.substring(0, 8)} completed successfully. You can now submit your driver rating.`,
        type: NotificationType.TRIP_STATUS,
        data: { tripId: id, route: `/trips/${id}` },
        actionUrl: `/trips/${id}`,
        saveInApp: true,
      }).catch((err) => this.logger.warn(`Vendor trip completed push failed: ${err.message}`));
    }

    await this.audit.log({
      userId: driverUserId,
      action: 'TRIP_COMPLETED',
      entityType: 'TRIP',
      entityId: id,
      metadata: { totalDriverEarnings, tollCharges, parkingCharges },
    });

    // ── Referral Engine Gamification Hooks ─────────────────────────────────
    if (this.referralsService && updatedDriver && !isFleetDriver) {
      // 1. Dual-Sided Enhancement: Check if referee reached 10 completed trips for ₹250 welcome bonus
      if (updatedDriver.totalTrips >= 10) {
        this.referralsService.checkAndCreditRefereeWelcomeBonus(trip.driverId).then((credited) => {
          if (credited) {
            this.notifications.sendPushToUser(driverUserId, {
              title: 'Welcome Fuel Bonus Credited',
              body: 'Congratulations! You completed 10 rides. ₹250 Welcome Fuel Bonus has been added to your withdrawal wallet!',
              type: NotificationType.WALLET_UPDATE,
              data: { route: '/wallet' },
              actionUrl: '/wallet',
              saveInApp: true,
            }).catch(() => undefined);
          }
        }).catch((err) => this.logger.warn(`Referee welcome bonus hook failed: ${err.message}`));
      }

      // 2. Goal-Gradient 100-Ride Milestone Unlocked check for referee
      if (updatedDriver.totalTrips >= 100) {
        this.referralsService.onRefereeCompletedMilestone(trip.driverId).then((result) => {
          if (result?.unlocked && result?.referrerUserId) {
            this.notifications.sendPushToUser(result.referrerUserId, {
              title: '₹500 Referral Reward Unlocked',
              body: `Fantastic! Your referred driver partner ${result.refereeName} has completed 100 rides. ₹500 is now unlocked and ready to claim to your withdrawal wallet!`,
              type: NotificationType.WALLET_UPDATE,
              data: { route: '/profile/referral' },
              actionUrl: '/profile/referral',
              saveInApp: true,
            }).catch(() => undefined);
          }
        }).catch((err) => this.logger.warn(`Referee milestone check failed: ${err.message}`));
      }
    }

    return this.mapToDto(updated);
  }

  /**
   * Cancel trip with role-aware OTP & 100m geofence enforcement.
   *
   * Rules:
   * - DRIVER: allowed pre-OTP only (ASSIGNED / ARRIVED). Blocked once IN_PROGRESS (post-OTP).
   * - VENDOR pre-OTP: free (₹0 fine). Supports 'CANCEL_AND_REFUND' or 'REDISPATCH_DRIVER' (default).
   * - VENDOR post-OTP (IN_PROGRESS): allowed ONLY within <=100m of pickup. Deducts ₹100 fine,
   *   refunds remaining prepaid fare to Vendor Wallet, and credits driver/fleet compensation.
   */
  async cancelTrip(
    id: string,
    userId: string,
    role: UserRole,
    dto: CancelTripDto,
  ): Promise<TripResponseDto> {
    const trip = await this.db.trip.findUnique({
      where: { id },
      include: {
        pricingSnapshot: true,
        requirement: { include: { pricingSnapshot: true, vendor: { include: { user: true } } } },
        driver: { include: { user: true } },
      },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    if (role === UserRole.DRIVER && trip.driver?.userId !== userId) {
      throw new ForbiddenException('Not authorized to cancel this trip');
    }
    if (role === UserRole.VENDOR && trip.requirement?.vendor?.userId !== userId) {
      throw new ForbiddenException('Not authorized to cancel this trip');
    }

    if (!canCancelTripForRole(trip.status as TripStatus, role)) {
      if (role === UserRole.DRIVER && trip.status === TripStatus.IN_PROGRESS) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'DRIVER_POST_OTP_CANCEL_FORBIDDEN',
          message: 'Drivers cannot cancel a ride after OTP verification.',
        });
      }
      validateTripTransition(trip.status as TripStatus, TripStatus.CANCELLED);
    }
    validateTripTransition(trip.status as TripStatus, TripStatus.CANCELLED);

    const now = new Date();
    const wasPreStart = trip.status === TripStatus.ASSIGNED || trip.status === TripStatus.ARRIVED;
    const isPostOtp = trip.status === TripStatus.IN_PROGRESS;
    const vendorAction = dto?.action ?? 'CANCEL_AND_REFUND';
    const isCorporatePostpaid = Boolean(trip.requirement?.corporateTenantId);
    // Neither driver nor vendor cancellations auto-redispatch to another driver;
    // only an explicit Admin override with REDISPATCH_DRIVER may re-queue pre-OTP.
    const shouldRedispatch =
      wasPreStart && role === UserRole.ADMIN && dto?.action === 'REDISPATCH_DRIVER';
    const shouldRefundVendor = !isCorporatePostpaid && !shouldRedispatch;

    const radiusM = TripGeofenceConfig.radiusMeters;
    const effectiveCoords = resolveEffectiveTripCoordinates(trip);
    let pickupDistanceAtCancelM: number | undefined;

    if (isPostOtp && role === UserRole.VENDOR) {
      if ((trip as any).postOtpLeftPickupRadiusAt) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'POST_OTP_OUTSIDE_100M_RADIUS',
          maxRadiusMeters: radiusM,
          message: `Cannot cancel ride: cab has already moved outside the ${radiusM}m pickup radius. Full ride fare applies.`,
        });
      }
      if (effectiveCoords.pickupLat !== null && effectiveCoords.pickupLng !== null) {
        const livePos = await this.resolveTripPosition(trip);
        if (!livePos) {
          throw new BadRequestException({
            statusCode: 400,
            code: 'LOCATION_REQUIRED',
            message: `Cannot verify cab proximity to pickup. Live GPS within ${radiusM}m is required for post-OTP cancellation.`,
          });
        }
        pickupDistanceAtCancelM = haversineMeters(
          livePos.latitude,
          livePos.longitude,
          effectiveCoords.pickupLat,
          effectiveCoords.pickupLng,
        );
        if (!Number.isFinite(pickupDistanceAtCancelM) || pickupDistanceAtCancelM > radiusM) {
          await this.db.trip
            .updateMany({
              where: { id, postOtpLeftPickupRadiusAt: null },
              data: { postOtpLeftPickupRadiusAt: now },
            })
            .catch(() => undefined);
          throw new BadRequestException({
            statusCode: 400,
            code: 'POST_OTP_OUTSIDE_100M_RADIUS',
            distanceMeters: pickupDistanceAtCancelM,
            maxRadiusMeters: radiusM,
            message: `Cannot cancel ride: cab is ${pickupDistanceAtCancelM}m from pickup (must be within ${radiusM}m after OTP). Full ride fare applies.`,
          });
        }
      }
    }

    const perTripVendorChargeInr = resolvePerTripVendorChargeInr(trip);
    // Corporate postpaid bookings hold no prepaid escrow, so no cancellation fine can be charged.
    const isChargeableCancel = isPostOtp && role === UserRole.VENDOR && !isCorporatePostpaid;
    const fineInr = isChargeableCancel
      ? Math.min(TripGeofenceConfig.postOtpVendorCancelFineInr, perTripVendorChargeInr || TripGeofenceConfig.postOtpVendorCancelFineInr)
      : 0;
    const refundInr = shouldRefundVendor
      ? Math.max(0, Number((perTripVendorChargeInr - fineInr).toFixed(2)))
      : 0;
    // The contractual split is fixed at 50/50; platform receives any rounding remainder.
    const chargeSplit = computeCancellationChargeSplit(fineInr, TripGeofenceConfig.cancellationDriverSharePercent);
    const driverCompInr = isChargeableCancel ? chargeSplit.driverShareInr : 0;
    const platformShareInr = isChargeableCancel ? chargeSplit.platformShareInr : 0;

    const cancelResult = await this.db.$transaction(async (tx) => {
      // 1. Claim the cancellation atomically: loses cleanly to a concurrent complete/cancel
      const claimed = await tx.trip.updateMany({
        where: { id, status: trip.status },
        data: {
          status: TripStatus.CANCELLED,
          cancelledAt: now,
          ...(fineInr > 0 ? { cancellationFineAmount: fineInr } : {}),
          ...(refundInr > 0 ? { cancellationRefundAmount: refundInr } : {}),
          cancelledByRole: role,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Trip state changed. Please refresh and try again.');
      }
      const cancelledTrip = await tx.trip.findUnique({
        where: { id },
        include: {
          pricingSnapshot: true,
          requirement: { include: { pricingSnapshot: true, vendor: { include: { user: true } } } },
          driver: { include: { user: true } },
        },
      });
      if (!cancelledTrip) {
        throw new NotFoundException('Trip not found');
      }

      // 2. Cancel assignment
      await tx.assignment.update({
        where: { id: trip.assignmentId },
        data: { status: AssignmentStatus.CANCELLED },
      });

      // 3. Free driver back to AVAILABLE (or OFFLINE if fleet shift already ended)
      const isDriverCancel = role === UserRole.DRIVER;
      const isFleetDriver = Boolean(trip.driver?.fleetId);
      const nextCancelAvailability = isFleetDriver
        ? await resolvePostTripAvailability(tx, { id: trip.driverId, fleetId: trip.driver?.fleetId }, now)
        : DriverAvailability.AVAILABLE;
      const updatedDriver = await tx.driver.update({
        where: { id: trip.driverId },
        data: {
          availabilityStatus: nextCancelAvailability,
          ...(isDriverCancel ? { trustScore: { decrement: 5.0 } } : {}),
          ...(driverCompInr > 0 && !isFleetDriver ? { walletBalance: { increment: driverCompInr } } : {}),
        },
      });
      if (isDriverCancel) {
        await tx.driver.updateMany({
          where: { id: trip.driverId, trustScore: { lt: 0 } },
          data: { trustScore: 0 },
        });
      }

      // 4. Financial refund + compensation ledgers
      if (shouldRefundVendor && refundInr > 0 && trip.vendorId) {
        const updatedVendor = await tx.vendor.update({
          where: { id: trip.vendorId },
          data: { escrowBalance: { increment: refundInr } },
        });
        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: trip.vendorId,
            entryType: 'CREDIT',
            amount: refundInr,
            balanceAfter: updatedVendor.escrowBalance,
            referenceType: isPostOtp ? 'TRIP_POST_OTP_CANCEL_REFUND' : 'TRIP_PRE_OTP_CANCEL_REFUND',
            referenceId: trip.id,
            description: isPostOtp
              ? `Post-OTP cancellation refund for trip ${trip.id.slice(-6)} (Fare ₹${perTripVendorChargeInr}, Fine ₹${fineInr}, Refund ₹${refundInr})`
              : `Full pre-OTP cancellation refund for trip ${trip.id.slice(-6)} (₹${refundInr})`,
          },
        });
        if ((tx as any).refund?.create) {
          await (tx as any).refund.create({
            data: {
              requirementId: trip.requirementId,
              vendorId: trip.vendorId,
              amount: refundInr,
              reason: dto?.reason || `Trip ${id.slice(-6)} cancellation refund`,
              status: 'PROCESSED',
              processedById: userId,
              processedAt: now,
            },
          });
        }
      }

      // Cancellation fine ledger entry: the fine was retained from the prepaid hold at booking,
      // so the balance does not move again — this entry makes the charge visible on the wallet.
      if (fineInr > 0 && trip.vendorId) {
        const vendorAfter = await tx.vendor.findUnique({
          where: { id: trip.vendorId },
          select: { escrowBalance: true },
        });
        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: trip.vendorId,
            entryType: 'DEBIT',
            amount: fineInr,
            balanceAfter: vendorAfter?.escrowBalance ?? 0,
            referenceType: 'TRIP_CANCELLATION_FINE',
            referenceId: trip.id,
            description: `Cancellation charge ₹${fineInr} for trip ${trip.id.slice(-6)} (post-OTP vendor cancel). ₹${driverCompInr} shared with driver, ₹${platformShareInr} platform fee.`,
          },
        });
      }

      if (driverCompInr > 0) {
        await tx.ledgerEntry.create({
          data: {
            accountType: isFleetDriver ? 'FLEET' : 'DRIVER',
            accountId: isFleetDriver ? trip.driver!.fleetId! : trip.driverId,
            entryType: 'CREDIT',
            amount: driverCompInr,
            balanceAfter: isFleetDriver ? driverCompInr : updatedDriver.walletBalance,
            referenceType: 'DRIVER_CANCEL_COMPENSATION',
            referenceId: trip.id,
            description: `Arrival compensation from post-OTP vendor cancellation for trip ${trip.id.slice(-6)} (₹${driverCompInr})`,
          },
        });
      }

      // 5. Parent requirement capacity accounting
      if (shouldRedispatch) {
        await tx.requirement.updateMany({
          where: { id: trip.requirementId, assignedQuantity: { gt: 0 } },
          data: { assignedQuantity: { decrement: 1 } },
        });
        const reqAfter = await tx.requirement.findUnique({ where: { id: trip.requirementId } });
        const newAssigned = reqAfter?.assignedQuantity ?? 0;
        if (reqAfter && reqAfter.status !== RequirementStatus.CANCELLED) {
          await tx.requirement.update({
            where: { id: trip.requirementId },
            data: {
              status: newAssigned > 0 ? RequirementStatus.PARTIALLY_FULFILLED : RequirementStatus.DISPATCHING,
            },
          });
        }
      } else if (shouldRefundVendor || !shouldRedispatch) {
        // Cancel the underlying booking slot cleanly without auto-redispatching and
        // preserve original requested `quantity` so list/summary cards never render `0 Cabs`.
        await tx.requirement.updateMany({
          where: { id: trip.requirementId, assignedQuantity: { gt: 0 } },
          data: { assignedQuantity: { decrement: 1 } },
        });
        const reqAfter = await tx.requirement.findUnique({ where: { id: trip.requirementId } });
        if (reqAfter && reqAfter.status !== RequirementStatus.CANCELLED) {
          const remainingActive = await tx.trip.count({
            where: {
              requirementId: trip.requirementId,
              status: { in: [TripStatus.ASSIGNED, TripStatus.ARRIVED, TripStatus.IN_PROGRESS] },
            },
          });
          await tx.requirement.update({
            where: { id: trip.requirementId },
            data: {
              ...(remainingActive === 0
                ? { status: RequirementStatus.CANCELLED }
                : reqAfter.assignedQuantity >= reqAfter.quantity
                  ? { status: RequirementStatus.FULFILLED }
                  : {}),
            },
          });
        }
      }

      return { updated: cancelledTrip, driverAvailability: updatedDriver.availabilityStatus };
    }, { timeout: 30000, maxWait: 10000 });
    const updated = cancelResult.updated;

    // Record cancellation event
    await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'TRIP_CANCELLED',
        metadata: {
          cancelledByRole: role,
          cancelledByUserId: userId,
          reason: dto.reason,
          action: vendorAction,
          fineAmountInr: fineInr,
          refundAmountInr: refundInr,
          driverCompensationInr: driverCompInr,
          driverShareInr: driverCompInr,
          platformShareInr,
          vendorChargeInr: perTripVendorChargeInr,
          pickupDistanceAtCancelM,
        },
      },
    });

    await runSafeTelemetry(this.logger, `Trip.cancelTelemetry(${id})`, async () => {
      const client = this.db as any;
      await client.trip.update({
        where: { id },
        data: {
          cancellationReason: dto?.reason || vendorAction || role,
        },
      });
    });
    await recordDriverAvailabilityChange(this.db, this.logger, {
      driverId: trip.driverId,
      previousStatus: trip.driver?.availabilityStatus,
      newStatus: cancelResult.driverAvailability,
      source: 'TRIP_CANCELLED',
      at: now,
    });
    if (cancelResult.driverAvailability === DriverAvailability.OFFLINE) {
      await this.locations?.removeDriverFromAvailable(trip.driverId).catch(() => undefined);
    }

    // If pre-start redispatch, trigger supply recovery
    if (shouldRedispatch) {
      this.dispatchService.dispatchRequirement(trip.requirementId, true).catch((err) => {
        this.logger.warn(`Redispatch after trip cancellation failed: ${err.message}`);
      });
    }

    // Notifications (SSE + Push)
    const cancellerLabel =
      role === UserRole.DRIVER ? 'Driver' : role === UserRole.VENDOR ? 'Vendor' : 'Admin';
    const cancelEventPayload = {
      tripId: id,
      requirementId: updated.requirementId,
      reason: dto.reason,
      cancellationReason: dto.reason,
      cancelledByRole: role,
      fineAmountInr: fineInr,
      refundAmountInr: refundInr,
    };

    this.notifications.emitEvent(`vendor:${updated.vendorId}`, 'TRIP_CANCELLED', cancelEventPayload);
    if (trip.requirement?.vendor?.userId) {
      this.notifications.emitEvent(`user:${trip.requirement.vendor.userId}`, 'TRIP_CANCELLED', cancelEventPayload);
      const vendorCancelTitle =
        role === UserRole.DRIVER ? 'Ride Cancelled by Driver' : 'Trip Cancelled';
      const vendorCancelBody =
        role === UserRole.DRIVER
          ? `Driver cancelled ride #${id.slice(-6)} (${dto.reason}).${refundInr > 0 ? ` ₹${refundInr} refunded to your wallet.` : ''}`
          : isPostOtp && fineInr > 0
            ? `Trip cancelled after OTP within pickup radius. Fine ₹${fineInr} applied; ₹${refundInr} refunded to your wallet.`
            : refundInr > 0
              ? `Trip cancelled. ₹${refundInr} refunded to your wallet.`
              : `Trip cancelled. Reason: ${dto.reason}`;
      this.notifications
        .sendPushToUser(trip.requirement.vendor.userId, {
          title: vendorCancelTitle,
          body: vendorCancelBody,
          type: NotificationType.TRIP_STATUS,
          data: { type: 'TRIP_CANCELLED', tripId: id, cancelledByRole: role, route: `/trips/${id}` },
          actionUrl: `/trips/${id}`,
          saveInApp: true,
        })
        .catch(() => undefined);
    }

    this.notifications.emitEvent(`driver:${updated.driverId}`, 'TRIP_CANCELLED', cancelEventPayload);
    this.notifications.emitEvent('ops:manual-dispatch', 'TRIP_CANCELLED', {
      tripId: id,
      requirementId: updated.requirementId,
      driverId: updated.driverId,
      driverName: trip.driver?.fullName,
      cancelledByRole: role,
      status: TripStatus.CANCELLED,
    });
    if (trip.driver?.userId) {
      this.notifications.emitEvent(`user:${trip.driver.userId}`, 'TRIP_CANCELLED', cancelEventPayload);
      const driverCancelTitle =
        role === UserRole.DRIVER ? 'Ride Cancelled' : `Ride Cancelled by ${cancellerLabel}`;
      const driverCancelBody =
        role === UserRole.DRIVER
          ? `You cancelled ride #${id.slice(-6)} (${dto.reason}).`
          : driverCompInr > 0
            ? `Ride #${id.slice(-6)} cancelled after OTP at pickup. ₹${driverCompInr} arrival compensation credited.`
            : `Ride #${id.slice(-6)} has been cancelled by ${cancellerLabel.toLowerCase()} (${dto.reason}).`;
      this.notifications
        .sendPushToUser(trip.driver.userId, {
          title: driverCancelTitle,
          body: driverCancelBody,
          type: NotificationType.TRIP_STATUS,
          data: { type: 'TRIP_CANCELLED', tripId: id, cancelledByRole: role, route: `/trips/${id}` },
          actionUrl: `/trips/${id}`,
          saveInApp: true,
        })
        .catch(() => undefined);
    }

    await this.audit.log({
      userId,
      action: 'TRIP_CANCELLED',
      entityType: 'TRIP',
      entityId: id,
      metadata: {
        reason: dto.reason,
        cancelledByRole: role,
        action: vendorAction,
        fineInr,
        refundInr,
        driverCompInr,
      },
    });

    const result = this.mapToDto(updated, undefined, role);
    return role === UserRole.VENDOR ? redactForVendor(result, updated) : result;
  }

  /**
   * Vendor updates current (pickup, pre-OTP only) and/or destination address in Trip Details.
   * Re-calculates distance & rate-card pricing and atomically adjusts Vendor Wallet balance.
   */
  async updateTripAddresses(
    id: string,
    userId: string,
    role: UserRole | undefined,
    dto: UpdateTripAddressesDto,
  ): Promise<TripResponseDto | TripAddressUpdateQuoteDto> {
    if (!this.distancePricing) {
      throw new BadRequestException('Distance pricing service is unavailable');
    }

    const trip = await this.db.trip.findUnique({
      where: { id },
      include: {
        pricingSnapshot: true,
        requirement: {
          include: {
            pricingSnapshot: true,
            vendor: { include: { user: true } },
          },
        },
        driver: { include: { user: true } },
      },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    if (role === UserRole.VENDOR && trip.requirement?.vendor?.userId !== userId) {
      throw new ForbiddenException('Not authorized to edit addresses on this trip');
    }

    const editableStatuses: TripStatus[] = [TripStatus.ASSIGNED, TripStatus.ARRIVED, TripStatus.IN_PROGRESS];
    if (!editableStatuses.includes(trip.status as TripStatus)) {
      throw new BadRequestException(`Addresses cannot be changed when trip is ${trip.status.toLowerCase()}.`);
    }

    if (!dto.pickupLocation && !dto.dropLocation) {
      throw new BadRequestException('Provide pickupLocation and/or dropLocation to update.');
    }

    const currentCoords = resolveEffectiveTripCoordinates(trip);
    const hasPickupInput = Boolean(dto.pickupLocation);
    const hasDropInput = Boolean(dto.dropLocation);

    const pickupMovedMeters =
      hasPickupInput && currentCoords.pickupLat !== null && currentCoords.pickupLng !== null
        ? haversineMeters(
            dto.pickupLocation!.latitude,
            dto.pickupLocation!.longitude,
            currentCoords.pickupLat,
            currentCoords.pickupLng,
          )
        : 0;
    const pickupTextChanged =
      hasPickupInput &&
      Boolean(dto.pickupLocation?.address?.trim()) &&
      dto.pickupLocation!.address!.trim() !== (trip.pickupAddress || '').trim();
    const isPickupModified = hasPickupInput && (pickupMovedMeters > 15 || pickupTextChanged);

    if (isPickupModified && trip.status === TripStatus.IN_PROGRESS) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'PICKUP_LOCKED_AFTER_OTP',
        message: 'Pickup address cannot be changed after OTP verification. You can still update the destination address.',
      });
    }

    const dropMovedMeters =
      hasDropInput && currentCoords.dropLat !== null && currentCoords.dropLng !== null
        ? haversineMeters(
            dto.dropLocation!.latitude,
            dto.dropLocation!.longitude,
            currentCoords.dropLat,
            currentCoords.dropLng,
          )
        : 0;

    const nextPickup = isPickupModified && dto.pickupLocation
      ? {
          latitude: dto.pickupLocation.latitude,
          longitude: dto.pickupLocation.longitude,
          address: dto.pickupLocation.address || trip.pickupAddress,
        }
      : {
          latitude: currentCoords.pickupLat ?? dto.pickupLocation?.latitude ?? 0,
          longitude: currentCoords.pickupLng ?? dto.pickupLocation?.longitude ?? 0,
          address: trip.pickupAddress,
        };

    const nextDrop = dto.dropLocation
      ? {
          latitude: dto.dropLocation.latitude,
          longitude: dto.dropLocation.longitude,
          address: dto.dropLocation.address || trip.dropAddress,
        }
      : {
          latitude: currentCoords.dropLat ?? 0,
          longitude: currentCoords.dropLng ?? 0,
          address: trip.dropAddress,
        };

    const existingSnapshot = (trip as any).pricingSnapshot ?? (trip.requirement as any)?.pricingSnapshot ?? null;
    const hasEscort = Boolean(
      existingSnapshot?.hasEscort ||
        (typeof trip.requirement?.notes === 'string' && trip.requirement.notes.includes('Security Escort: Required')),
    );

    const existingStops = Array.isArray(trip.customRouteStops) ? trip.customRouteStops : [];
    const existingTripWaypoints = existingStops.length > 1
      ? existingStops
          .slice(0, -1)
          .filter((s: any) => s && Number.isFinite(Number(s.latitude)) && Number.isFinite(Number(s.longitude)))
          .map((s: any) => ({
            latitude: Number(s.latitude),
            longitude: Number(s.longitude),
            address: s.address ? String(s.address) : undefined,
          }))
      : (Array.isArray((trip.requirement as any)?.customBookingItinerary?.vendorWaypoints)
          ? (trip.requirement as any).customBookingItinerary.vendorWaypoints
          : []);

    const amendedQuote = await this.distancePricing.quoteTripRouteAmendment({
      pickup: nextPickup,
      drop: nextDrop,
      ...(existingTripWaypoints.length ? { waypoints: existingTripWaypoints } : {}),
      vehicleCategory: trip.vehicleType,
      hasEscort,
      pickupTime: trip.reportingTime,
      selectedRouteDistanceMeters: dto.selectedRouteDistanceMeters,
      selectedRouteSummary: dto.selectedRouteSummary,
    });

    const oldVendorPricePaise = existingSnapshot?.vendorPricePaise
      ? Number(existingSnapshot.vendorPricePaise)
      : Math.round(resolvePerTripVendorChargeInr(trip) * 100);
    const oldDriverPayoutPaise = existingSnapshot?.driverPayoutPaise
      ? Number(existingSnapshot.driverPayoutPaise)
      : Math.round(Number(trip.driverRate || 0) * 100);

    const isCorporatePostpaid = Boolean(trip.requirement?.corporateTenantId);
    const newVendorPriceRupees = Number((amendedQuote.vendorPricePaise / 100).toFixed(2));
    const prevVendorPriceRupees = Number((oldVendorPricePaise / 100).toFixed(2));
    const walletDeltaRupees = isCorporatePostpaid
      ? 0
      : Number(((amendedQuote.vendorPricePaise - oldVendorPricePaise) / 100).toFixed(2));
    const newDriverPayoutRupees = Number((amendedQuote.driverPayoutPaise / 100).toFixed(2));
    const prevDriverPayoutRupees = Number((oldDriverPayoutPaise / 100).toFixed(2));

    const vendorRecord = await this.db.vendor.findUnique({ where: { id: trip.vendorId } });
    const walletBalanceRupees = Number(vendorRecord?.escrowBalance ?? 0);
    const hasSufficientBalance = isCorporatePostpaid || walletDeltaRupees <= 0 || walletBalanceRupees >= walletDeltaRupees;
    const shortfallRupees = hasSufficientBalance
      ? 0
      : Number((walletDeltaRupees - walletBalanceRupees).toFixed(2));

    if (dto.previewOnly) {
      return {
        tripId: id,
        previousVendorPriceRupees: prevVendorPriceRupees,
        newVendorPriceRupees,
        walletDeltaRupees,
        ...(role !== UserRole.VENDOR
          ? {
              previousDriverPayoutRupees: prevDriverPayoutRupees,
              newDriverPayoutRupees,
            }
          : {}),
        distanceMeters: amendedQuote.distanceM,
        displayedKm: amendedQuote.displayedKm,
        routeSummary: amendedQuote.routeSummary,
        walletBalanceRupees,
        hasSufficientBalance,
        shortfallRupees,
      };
    }

    const updatedTrip = await this.db.$transaction(async (tx) => {
      if (walletDeltaRupees > 0) {
        const debited = await tx.vendor.updateMany({
          where: { id: trip.vendorId, escrowBalance: { gte: walletDeltaRupees } },
          data: { escrowBalance: { decrement: walletDeltaRupees } },
        });
        if (debited.count !== 1) {
          const freshVendor = await tx.vendor.findUnique({ where: { id: trip.vendorId } });
          const available = Number(freshVendor?.escrowBalance ?? 0);
          throw new BadRequestException({
            statusCode: 400,
            code: 'INSUFFICIENT_WALLET_BALANCE',
            requiredAdditionalAmount: walletDeltaRupees,
            availableBalance: available,
            shortfallRupees: Math.max(0, Number((walletDeltaRupees - available).toFixed(2))),
            message: `Insufficient AdhocX Wallet balance: extra ₹${walletDeltaRupees} required (available ₹${available}). Please top up your wallet.`,
          });
        }
        const afterVendor = await tx.vendor.findUniqueOrThrow({ where: { id: trip.vendorId } });
        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: trip.vendorId,
            entryType: 'DEBIT',
            amount: walletDeltaRupees,
            balanceAfter: afterVendor.escrowBalance,
            referenceType: 'TRIP_ROUTE_AMENDMENT_DEBIT',
            referenceId: trip.id,
            description: `Additional prepaid hold for trip ${trip.id.slice(-6)} route update (${amendedQuote.displayedKm} km, ₹${prevVendorPriceRupees} -> ₹${newVendorPriceRupees})`,
          },
        });
      } else if (walletDeltaRupees < 0) {
        const refundDelta = Math.abs(walletDeltaRupees);
        const afterVendor = await tx.vendor.update({
          where: { id: trip.vendorId },
          data: { escrowBalance: { increment: refundDelta } },
        });
        await tx.ledgerEntry.create({
          data: {
            accountType: 'VENDOR',
            accountId: trip.vendorId,
            entryType: 'CREDIT',
            amount: refundDelta,
            balanceAfter: afterVendor.escrowBalance,
            referenceType: 'TRIP_ROUTE_AMENDMENT_REFUND',
            referenceId: trip.id,
            description: `Prepaid refund for shorter trip ${trip.id.slice(-6)} route update (${amendedQuote.displayedKm} km, ₹${prevVendorPriceRupees} -> ₹${newVendorPriceRupees})`,
          },
        });
      }

      const resetArrivedToAssigned =
        isPickupModified &&
        pickupMovedMeters > TripGeofenceConfig.radiusMeters &&
        trip.status === TripStatus.ARRIVED;

      const clearPickupProximity = isPickupModified && pickupMovedMeters > 25;
      const clearDropProximity = hasDropInput && dropMovedMeters > 25;

      // Upsert per-trip snapshot cleanly (using unique tripId only so multi-cab requirements stay isolated)
      await tx.tripPricingSnapshot.upsert({
        where: { tripId: trip.id },
        create: {
          tripId: trip.id,
          planId: amendedQuote.planId,
          planVersion: amendedQuote.planVersion,
          distanceM: amendedQuote.distanceM,
          slabId: amendedQuote.slabId,
          vendorPricePaise: amendedQuote.vendorPricePaise,
          driverPayoutPaise: amendedQuote.driverPayoutPaise,
          grossSpreadPaise: amendedQuote.grossSpreadPaise,
          hasEscort: amendedQuote.hasEscort,
          escortFarePaise: amendedQuote.escortFarePaise,
          overrideReason: 'VENDOR_ADDRESS_AMENDMENT',
        },
        update: {
          planId: amendedQuote.planId,
          planVersion: amendedQuote.planVersion,
          distanceM: amendedQuote.distanceM,
          slabId: amendedQuote.slabId,
          vendorPricePaise: amendedQuote.vendorPricePaise,
          driverPayoutPaise: amendedQuote.driverPayoutPaise,
          grossSpreadPaise: amendedQuote.grossSpreadPaise,
          hasEscort: amendedQuote.hasEscort,
          escortFarePaise: amendedQuote.escortFarePaise,
          overrideReason: 'VENDOR_ADDRESS_AMENDMENT',
        },
      });

      let nextCustomRouteStops: any[] | undefined;
      if (hasDropInput && existingStops.length > 0) {
        nextCustomRouteStops = existingStops.map((s: any, idx: number) => {
          if (idx !== existingStops.length - 1 || !s || typeof s !== 'object') return s;
          const updated = {
            ...s,
            latitude: nextDrop.latitude,
            longitude: nextDrop.longitude,
            address: nextDrop.address,
          };
          if (clearDropProximity) {
            delete updated.reachedAt;
            delete updated.status;
            delete updated.reachedDistanceMeters;
          }
          return updated;
        });
      }

      const savedTrip = await tx.trip.update({
        where: { id: trip.id },
        data: {
          pickupAddress: nextPickup.address,
          dropAddress: nextDrop.address,
          pickupLat: nextPickup.latitude,
          pickupLng: nextPickup.longitude,
          dropLat: nextDrop.latitude,
          dropLng: nextDrop.longitude,
          ...(nextCustomRouteStops ? { customRouteStops: nextCustomRouteStops } : {}),
          selectedRouteDistanceM: amendedQuote.distanceM,
          selectedRouteSummary: amendedQuote.routeSummary ?? null,
          driverRate: newDriverPayoutRupees,
          ...(resetArrivedToAssigned ? { status: TripStatus.ASSIGNED } : {}),
          ...(clearPickupProximity ? { pickupProximityNotifiedAt: null } : {}),
          ...(clearDropProximity ? { dropProximityNotifiedAt: null } : {}),
        },
        include: {
          pricingSnapshot: true,
          requirement: { include: { pricingSnapshot: true, vendor: { include: { user: true } } } },
          driver: { include: { user: true } },
        },
      });

      // Keep single-vehicle requirements in sync, and keep multi-cab totalAmount balanced without warping per-slot ratePerVehicle
      if (trip.requirement && trip.requirement.quantity === 1) {
        await tx.requirement.update({
          where: { id: trip.requirementId },
          data: {
            pickupAddress: nextPickup.address,
            pickupLat: nextPickup.latitude,
            pickupLng: nextPickup.longitude,
            dropAddress: nextDrop.address,
            dropLat: nextDrop.latitude,
            dropLng: nextDrop.longitude,
            ratePerVehicle: newVendorPriceRupees,
            totalAmount: newVendorPriceRupees,
          },
        });
      } else if (trip.requirement && walletDeltaRupees !== 0) {
        await tx.requirement.update({
          where: { id: trip.requirementId },
          data: {
            totalAmount:
              walletDeltaRupees > 0
                ? { increment: walletDeltaRupees }
                : { decrement: Math.abs(walletDeltaRupees) },
          },
        });
      }

      return savedTrip;
    }, { timeout: 30000, maxWait: 10000 });

    await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'TRIP_ADDRESSES_UPDATED',
        latitude: nextDrop.latitude,
        longitude: nextDrop.longitude,
        metadata: {
          updatedByUserId: userId,
          oldPickupAddress: trip.pickupAddress,
          newPickupAddress: nextPickup.address,
          oldDropAddress: trip.dropAddress,
          newDropAddress: nextDrop.address,
          distanceM: amendedQuote.distanceM,
          previousVendorPriceRupees: prevVendorPriceRupees,
          newVendorPriceRupees,
          walletDeltaRupees,
        },
      },
    });

    const routePayload = {
      tripId: id,
      pickupLocation: { ...nextPickup },
      dropLocation: { ...nextDrop },
      distanceKm: amendedQuote.displayedKm,
      selectedRouteSummary: amendedQuote.routeSummary,
    };

    this.notifications.emitEvent(`driver:${trip.driverId}`, 'TRIP_ROUTE_UPDATED', routePayload);
    if (trip.driver?.userId) {
      this.notifications.emitEvent(`user:${trip.driver.userId}`, 'TRIP_ROUTE_UPDATED', routePayload);
      this.notifications
        .sendPushToUser(trip.driver.userId, {
          title: 'Trip Route Updated by Customer',
          body: `Updated destination: ${nextDrop.address} (${amendedQuote.displayedKm} km).`,
          type: NotificationType.TRIP_STATUS,
          data: { type: 'TRIP_ROUTE_UPDATED', tripId: id, route: `/trips/${id}` },
          actionUrl: `/trips/${id}`,
          saveInApp: true,
        })
        .catch(() => undefined);
    }

    this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'TRIP_ROUTE_UPDATED', routePayload);
    if (trip.requirement?.vendor?.userId) {
      this.notifications.emitEvent(`user:${trip.requirement.vendor.userId}`, 'TRIP_ROUTE_UPDATED', routePayload);
    }

    await this.audit.log({
      userId,
      action: 'TRIP_ADDRESSES_UPDATED',
      entityType: 'TRIP',
      entityId: id,
      metadata: {
        distanceM: amendedQuote.distanceM,
        walletDeltaRupees,
        newVendorPriceRupees,
      },
    });

    const freshPos = await this.resolveTripPosition(updatedTrip);
    const dtoOut = this.mapToDto(updatedTrip, freshPos, role);
    if (role === UserRole.VENDOR) return redactForVendor(dtoOut, updatedTrip);
    return dtoOut;
  }

  /**
   * Report passenger no-show.
   * State Transition: ARRIVED -> NO_SHOW per docs/12_STATE_MACHINES.md Section 51.
   */
  async reportNoShow(id: string, driverUserId: string): Promise<TripResponseDto> {
    const trip = await this.findAndVerifyDriverTrip(id, driverUserId);

    if (trip.status !== TripStatus.ARRIVED) {
      throw new BadRequestException('No-show can only be reported after arriving at pickup location');
    }

    const now = new Date();

    const updated = await this.db.$transaction(async (tx) => {
      const updatedTrip = await tx.trip.update({
        where: { id },
        data: {
          status: TripStatus.NO_SHOW,
          cancelledAt: now,
        },
        include: { requirement: true },
      });

      await tx.assignment.update({
        where: { id: trip.assignmentId },
        data: { status: AssignmentStatus.CANCELLED },
      });

      const nextNoShowAvailability = trip.driver?.fleetId
        ? await resolvePostTripAvailability(tx, { id: trip.driverId, fleetId: trip.driver.fleetId }, now)
        : DriverAvailability.AVAILABLE;
      await tx.driver.update({
        where: { id: trip.driverId },
        data: { availabilityStatus: nextNoShowAvailability },
      });

      return { updatedTrip, nextNoShowAvailability };
    }, { timeout: 30000, maxWait: 10000 });

    if (updated.nextNoShowAvailability === DriverAvailability.OFFLINE) {
      await this.locations?.removeDriverFromAvailable(trip.driverId).catch(() => undefined);
    }
    const updatedTrip = updated.updatedTrip;

    await runSafeTelemetry(this.logger, 'trip.noShowMarkedAt', () =>
      (this.db as any).trip.update({
        where: { id },
        data: { noShowMarkedAt: now },
      }),
    );

    await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'PASSENGER_NO_SHOW',
      },
    });

    this.notifications.emitEvent(`vendor:${updatedTrip.vendorId}`, 'TRIP_NO_SHOW', {
      tripId: id,
      requirementId: updatedTrip.requirementId,
    });
    this.notifications.emitEvent('ops:manual-dispatch', 'TRIP_NO_SHOW', {
      tripId: id,
      requirementId: updatedTrip.requirementId,
      driverId: trip.driverId,
      status: TripStatus.NO_SHOW,
    });

    await this.audit.log({
      userId: driverUserId,
      action: 'TRIP_NO_SHOW',
      entityType: 'TRIP',
      entityId: id,
      metadata: { driverId: trip.driverId },
    });

    return this.mapToDto(updatedTrip);
  }

  /**
   * Trigger emergency SOS / safety alert during an active trip.
   */
  async triggerEmergencySos(
    id: string,
    userId: string,
    role: UserRole,
    dto?: { latitude?: number; longitude?: number; note?: string },
  ): Promise<{ success: boolean; eventId: string; message: string }> {
    const trip = await this.db.trip.findUnique({
      where: { id },
      include: {
        driver: { include: { user: true } },
        requirement: { include: { vendor: { include: { user: true } } } },
      },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    const isDriver = trip.driver.userId === userId;
    const isVendor = trip.requirement.vendor.userId === userId;
    if (!isDriver && !isVendor && role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only trip participants can trigger SOS alerts');
    }

    const lat = dto?.latitude ?? (trip.driver.currentLat ? Number(trip.driver.currentLat) : undefined);
    const lng = dto?.longitude ?? (trip.driver.currentLng ? Number(trip.driver.currentLng) : undefined);

    const event = await this.db.tripEvent.create({
      data: {
        tripId: id,
        eventType: 'EMERGENCY_SOS_TRIGGERED',
        latitude: lat,
        longitude: lng,
        metadata: {
          triggeredByRole: role,
          triggeredByUserId: userId,
          note: dto?.note || 'In-app emergency SOS triggered',
          timestamp: new Date().toISOString(),
        },
      },
    });

    let createdSosAlertId: string | null = null;
    await runSafeTelemetry(this.logger, 'tripSosAlert.create', async () => {
      const created = await (this.db as any).tripSosAlert?.create({
        data: {
          tripId: id,
          triggeredByUserId: userId,
          triggeredByRole: role,
          latitude: lat,
          longitude: lng,
          status: 'NEW',
          notes: dto?.note || 'In-app emergency SOS triggered',
        },
      });
      createdSosAlertId = created?.id ?? null;
    });

    // High-priority safety broadcast to admin and both participants
    this.notifications.emitEvent('admin:safety', 'EMERGENCY_SOS_ALERT', {
      tripId: id,
      sosAlertId: createdSosAlertId,
      triggeredByRole: role,
      triggeredByUserId: userId,
      latitude: lat,
      longitude: lng,
      note: dto?.note,
      driverName: trip.driver.fullName,
      driverPhone: trip.driver.phone,
      vendorName: trip.requirement.vendor.organizationName || trip.requirement.vendor.fullName,
      vehiclePlate: trip.driver.vehiclePlate,
    });

    this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'EMERGENCY_SOS_ACTIVE', {
      tripId: id,
      status: 'EMERGENCY_DESK_DISPATCHED',
    });

    this.notifications.emitEvent(`driver:${trip.driverId}`, 'EMERGENCY_SOS_ACTIVE', {
      tripId: id,
      status: 'EMERGENCY_DESK_DISPATCHED',
    });

    await this.audit.log({
      userId,
      action: 'EMERGENCY_SOS_TRIGGERED',
      entityType: 'TRIP',
      entityId: id,
      metadata: { latitude: lat, longitude: lng, role, sosAlertId: createdSosAlertId },
    });

    return {
      success: true,
      eventId: event.id,
      ...(createdSosAlertId ? { sosAlertId: createdSosAlertId } : {}),
      message: 'Emergency SOS alert dispatched to 24/7 safety command desk and authorities.',
    };
  }

  // --- Private helpers ---

  private async findAndVerifyDriverTrip(tripId: string, driverUserId: string) {
    const trip = await this.db.trip.findUnique({
      where: { id: tripId },
      include: {
        driver: { include: { user: true } },
        pricingSnapshot: true,
        requirement: {
          include: {
            pricingSnapshot: true,
            zonalQuote: true,
            vendor: { include: { user: true } },
          },
        },
      },
    });
    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    const driver = await this.db.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver || trip.driverId !== driver.id) {
      throw new ForbiddenException('Not authorized to manage this trip');
    }

    return trip;
  }

  private async resolveTripPosition(
    trip: any,
    explicitPos?: { latitude?: number; longitude?: number },
    explicitAccuracyM?: number | null,
  ): Promise<{ latitude: number; longitude: number } | null> {
    const exLat = explicitPos?.latitude;
    const exLng = explicitPos?.longitude;
    const hasExplicitCoords =
      exLat !== undefined &&
      exLng !== undefined &&
      isValidLatLng(Number(exLat), Number(exLng)) &&
      !(Number(exLat) === 0 && Number(exLng) === 0);

    const hasExplicitAccuracy =
      explicitAccuracyM !== undefined &&
      explicitAccuracyM !== null &&
      Number.isFinite(Number(explicitAccuracyM));
    const parsedAccuracy = hasExplicitAccuracy ? Number(explicitAccuracyM) : undefined;

    if (hasExplicitCoords) {
      if (parsedAccuracy !== undefined) {
        if (parsedAccuracy >= 0 && parsedAccuracy <= TripGeofenceConfig.maxLocationAccuracyM) {
          return { latitude: Number(exLat), longitude: Number(exLng) };
        }
        // Coarse explicit accuracy (>100m) or negative -> try fresh telemetry fallback before failing
        if (this.geofenceMonitor) {
          const fresh = await this.geofenceMonitor.resolveFreshPositionForTrip(trip);
          if (
            fresh &&
            (fresh.accuracyM === undefined || fresh.accuracyM <= TripGeofenceConfig.maxLocationAccuracyM)
          ) {
            return { latitude: fresh.latitude, longitude: fresh.longitude };
          }
        }
        return null;
      }

      // Explicit coords arrived without accuracyM (null/omitted): verify via fresh Redis/DB telemetry if available
      if (this.geofenceMonitor) {
        const fresh = await this.geofenceMonitor.resolveFreshPositionForTrip(trip);
        if (fresh) {
          if (fresh.accuracyM === undefined || fresh.accuracyM <= TripGeofenceConfig.maxLocationAccuracyM) {
            return { latitude: Number(exLat), longitude: Number(exLng) };
          }
          return null;
        }
      }
      if (trip?.driver?.lastLocationAt) {
        const ageMs = Date.now() - new Date(trip.driver.lastLocationAt).getTime();
        const dbAccuracy =
          trip?.driver?.gpsAccuracyM !== undefined && trip?.driver?.gpsAccuracyM !== null
            ? Number(trip.driver.gpsAccuracyM)
            : undefined;
        if (
          ageMs <= TripGeofenceConfig.maxLocationAgeSec * 1000 &&
          (dbAccuracy === undefined ||
            !Number.isFinite(dbAccuracy) ||
            (dbAccuracy >= 0 && dbAccuracy <= TripGeofenceConfig.maxLocationAccuracyM))
        ) {
          return { latitude: Number(exLat), longitude: Number(exLng) };
        }
      } else {
        const dbAccuracy =
          trip?.driver?.gpsAccuracyM !== undefined && trip?.driver?.gpsAccuracyM !== null
            ? Number(trip.driver.gpsAccuracyM)
            : undefined;
        if (
          dbAccuracy === undefined ||
          !Number.isFinite(dbAccuracy) ||
          (dbAccuracy >= 0 && dbAccuracy <= TripGeofenceConfig.maxLocationAccuracyM)
        ) {
          return { latitude: Number(exLat), longitude: Number(exLng) };
        }
      }
    }

    if (this.geofenceMonitor) {
      const fresh = await this.geofenceMonitor.resolveFreshPositionForTrip(trip);
      if (
        fresh &&
        (fresh.accuracyM === undefined || fresh.accuracyM <= TripGeofenceConfig.maxLocationAccuracyM)
      ) {
        return { latitude: fresh.latitude, longitude: fresh.longitude };
      }
    }
    const dbLat = trip?.driver?.currentLat !== undefined && trip?.driver?.currentLat !== null ? Number(trip.driver.currentLat) : NaN;
    const dbLng = trip?.driver?.currentLng !== undefined && trip?.driver?.currentLng !== null ? Number(trip.driver.currentLng) : NaN;
    if (!isValidLatLng(dbLat, dbLng) || (dbLat === 0 && dbLng === 0)) return null;
    if (trip?.driver?.lastLocationAt) {
      const ageMs = Date.now() - new Date(trip.driver.lastLocationAt).getTime();
      if (ageMs > TripGeofenceConfig.maxLocationAgeSec * 1000) return null;
    }
    return { latitude: dbLat, longitude: dbLng };
  }

  private mapToDto(
    t: any,
    overrideDriverPos?: { latitude: number; longitude: number } | null,
    role?: UserRole,
  ): TripResponseDto {
    const driverFullName = sanitizeRealName(t.driver?.fullName) || sanitizeRealName(t.driver?.user?.fullName);
    const driverPhoneNumber = t.driver?.phone || t.driver?.user?.phone;
    const vehiclePlateNumber = t.driver?.vehiclePlate;
    const vehicleModelName = t.driver?.vehicleModel || t.vehicleType;

    const vendorRecord = t.requirement?.vendor || t.vendor;
    const vendorFullName =
      sanitizeRealName(vendorRecord?.user?.fullName) ||
      sanitizeRealName(vendorRecord?.fullName) ||
      sanitizeRealName(vendorRecord?.organizationName);
    const vendorPhoneNumber = vendorRecord?.phone || vendorRecord?.user?.phone;
    const vendorOrgName = sanitizeRealName(vendorRecord?.organizationName);
    const customRouteStops = Array.isArray(t.customRouteStops) ? t.customRouteStops : [];
    const finalCustomStop = customRouteStops[customRouteStops.length - 1];

    const coords = resolveEffectiveTripCoordinates(t);
    const driverLocAgeMs = t.driver?.lastLocationAt
      ? Date.now() - new Date(t.driver.lastLocationAt).getTime()
      : 0;
    const driverLocFresh =
      !t.driver?.lastLocationAt ||
      (driverLocAgeMs >= 0 && driverLocAgeMs <= TripGeofenceConfig.maxLocationAgeSec * 1000);
    const driverPos =
      overrideDriverPos !== undefined
        ? overrideDriverPos
        : (driverLocFresh &&
              t.driver?.currentLat != null &&
              t.driver?.currentLng != null &&
              isValidLatLng(Number(t.driver.currentLat), Number(t.driver.currentLng))
            ? { latitude: Number(t.driver.currentLat), longitude: Number(t.driver.currentLng) }
            : null);
    const geofence = computeTripGeofenceStatus(t, driverPos, role);

    return {
      id: t.id,
      requirementId: t.requirementId,
      assignmentId: t.assignmentId,
      vendorId: t.vendorId,
      driverId: t.driverId,
      driverName: driverFullName,
      driverPhone: driverPhoneNumber,
      vehiclePlate: vehiclePlateNumber,
      vehicleModel: vehicleModelName,
      vehicleId: t.vehicleId || undefined,
      vehicleType: t.vehicleType,
      pickupLocation: {
        latitude: coords.pickupLat ?? (t.requirement ? Number(t.requirement.pickupLat) : 0),
        longitude: coords.pickupLng ?? (t.requirement ? Number(t.requirement.pickupLng) : 0),
        address: t.pickupAddress,
      },
      dropLocation: {
        latitude: coords.dropLat ?? (finalCustomStop ? Number(finalCustomStop.latitude) : t.requirement ? Number(t.requirement.dropLat) : 0),
        longitude: coords.dropLng ?? (finalCustomStop ? Number(finalCustomStop.longitude) : t.requirement ? Number(t.requirement.dropLng) : 0),
        address: t.dropLat != null ? t.dropAddress : (finalCustomStop?.address ?? t.dropAddress),
      },
      ...(Array.isArray(t.customPassengerDetails) && t.customPassengerDetails.length
        ? { customPassengers: t.customPassengerDetails }
        : {}),
      ...(t.customGuestCount > 0 ? { customGuestCount: t.customGuestCount } : {}),
      ...(customRouteStops.length
        ? { customRouteStops }
        : {}),
      ...(geofence.stopStatuses?.length
        ? { stopStatuses: geofence.stopStatuses }
        : {}),
      reportingTime: t.reportingTime?.toISOString(),
      startedAt: t.startedAt?.toISOString(),
      completedAt: t.completedAt?.toISOString(),
      cancelledAt: t.cancelledAt?.toISOString(),
      status: t.status as TripStatus,
      // Driver amounts come from the trip / its pricing snapshot only, never derived from the vendor rate.
      driverRate: driverPayoutOf(t),
      fare: driverPayoutOf(t),
      driverEarnings: Number(t.totalDriverEarnings || 0) || driverPayoutOf(t),
      tollCharges: t.tollCharges ? Number(t.tollCharges) : undefined,
      parkingCharges: t.parkingCharges ? Number(t.parkingCharges) : undefined,
      totalDriverEarnings: Number(t.totalDriverEarnings || 0) || driverPayoutOf(t),
      selectedRouteSummary: t.selectedRouteSummary || undefined,
      selectedRouteDistanceM: t.selectedRouteDistanceM ?? t.pricingSnapshot?.distanceM ?? undefined,
      pickupDistanceMeters: geofence.pickupDistanceMeters,
      dropDistanceMeters: geofence.dropDistanceMeters,
      geofenceRadiusMeters: geofence.geofenceRadiusMeters,
      canMarkArrived: geofence.canMarkArrived,
      canCompleteTrip: geofence.canCompleteTrip,
      canCancelPreOtp: geofence.canCancelPreOtp,
      canVendorCancelPostOtp: geofence.canVendorCancelPostOtp,
      postOtpCancellationFineInr: geofence.postOtpCancellationFineInr,
      estimatedRefundInr: geofence.estimatedRefundInr,
      cancellationFineAmount:
        role === UserRole.VENDOR || role === UserRole.ADMIN
          ? (t.cancellationFineAmount ? Number(t.cancellationFineAmount) : undefined)
          : undefined,
      cancellationRefundAmount:
        role === UserRole.VENDOR || role === UserRole.ADMIN
          ? (t.cancellationRefundAmount ? Number(t.cancellationRefundAmount) : undefined)
          : undefined,
      cancelledByRole: t.cancelledByRole || undefined,
      cancellationReason: t.cancellationReason || undefined,
      createdAt: (t.createdAt ?? t.updatedAt ?? new Date()).toISOString(),
      updatedAt: (t.updatedAt ?? t.createdAt ?? new Date()).toISOString(),
      vendorName: vendorFullName,
      vendorPhone: vendorPhoneNumber,
      vendorOrganizationName: vendorOrgName,
      requesterName: vendorFullName,
      ...(driverPos ? { currentLocation: { latitude: driverPos.latitude, longitude: driverPos.longitude } } : {}),
      ...(vendorRecord
        ? {
            vendor: {
              id: t.vendorId,
              organizationName: vendorOrgName,
              fullName: vendorFullName,
              phone: vendorPhoneNumber,
            },
          }
        : {}),
      ...(t.driver
        ? {
            driver: {
              id: t.driver.id,
              fullName: driverFullName,
              phone: driverPhoneNumber,
              vehiclePlate: vehiclePlateNumber,
              vehicleModel: vehicleModelName,
              vehicleType: t.driver.vehicleType || t.vehicleType,
              rating: t.driver.averageRating ?? 5.0,
              trustScore: t.driver.trustScore ?? 100.0,
              user: {
                fullName: driverFullName,
                phone: driverPhoneNumber,
              },
            },
          }
        : {}),
    } as any;
  }
}

/** Driver payout of a trip: agreed rate, else the booking's pricing snapshot. Never the vendor rate. */
function driverPayoutOf(t: any): number {
  const rate = Number(t?.driverRate || 0);
  if (rate > 0) return rate;
  const snapshot = t?.pricingSnapshot ?? t?.requirement?.pricingSnapshot;
  if (snapshot?.driverPayoutPaise) return snapshot.driverPayoutPaise / 100;
  const earned = Number(t?.totalDriverEarnings || 0);
  return earned > 0 ? earned : 0;
}

/**
 * Vendor view of a trip: the driver payout (and anything derived from it) is removed, and the
 * vendor's own charge is shown instead (pricing PRD 3 / 11).
 */
function redactForVendor<T extends Record<string, any>>(dto: T, trip: any): T {
  const out: Record<string, any> = { ...dto };
  for (const key of ['driverRate', 'fare', 'driverEarnings', 'totalDriverEarnings', 'netEarnings']) {
    delete out[key];
  }
  const tripSnapPaise = Number(trip?.pricingSnapshot?.vendorPricePaise ?? 0);
  const reqRate = Number(trip?.requirement?.ratePerVehicle ?? 0);
  const reqSnapPaise = Number(trip?.requirement?.pricingSnapshot?.vendorPricePaise ?? 0);
  const vendorRate =
    tripSnapPaise > 0
      ? Number((tripSnapPaise / 100).toFixed(2))
      : reqRate > 0
        ? Number(reqRate.toFixed(2))
        : reqSnapPaise > 0
          ? Number((reqSnapPaise / 100).toFixed(2))
          : 0;
  if (vendorRate > 0) out.vendorCharge = vendorRate;
  return out as T;
}

/**
 * Fleet-driver trip view: drivers associated with a fleet must never see trip earnings.
 */
function redactForFleetDriver<T extends Record<string, any>>(dto: T): T {
  const out: Record<string, any> = { ...dto };
  for (const key of ['driverRate', 'fare', 'driverEarnings', 'totalDriverEarnings', 'netEarnings']) {
    delete out[key];
  }
  return out as T;
}
