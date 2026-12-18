import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { NotificationType, TripStatus } from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { RedisService } from '../../redis/redis.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TripTelemetryKeys } from '../../domains/corporate/tracking/tracking.types';
import {
  TripGeofenceConfig,
  TripStopGeofenceStatus,
  computeTripGeofenceStatus,
  haversineMeters,
  isValidLatLng,
  resolveEffectiveTripCoordinates,
} from './trip-geofence.util';

export interface GeofenceDriverPosition {
  latitude: number;
  longitude: number;
  accuracyM?: number;
  recordedAtMs?: number;
}

export interface GeofenceEvaluationResult {
  tripId: string;
  pickupDistanceMeters?: number;
  dropDistanceMeters?: number;
  pickupNearbyTriggered: boolean;
  dropNearbyTriggered: boolean;
  postOtpCancelLockedTriggered: boolean;
  stopReachedTriggered: Array<{
    stopIndex: number;
    address: string;
    distanceMeters: number;
    isFinalDrop: boolean;
  }>;
  stopStatuses?: TripStopGeofenceStatus[];
  canMarkArrived: boolean;
  canCompleteTrip: boolean;
  canVendorCancelPostOtp: boolean;
}

/**
 * Dedicated background job monitoring driver proximity against active trip pickup & destination
 * 100m geofences. Ensures once-per-threshold bidirectional alerts and post-OTP cancel window locking.
 */
@Injectable()
export class TripGeofenceMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TripGeofenceMonitorService.name);
  private poller?: NodeJS.Timeout;
  private ticking = false;
  private readonly tripEvalLocks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.poller = setInterval(() => {
      this.tick().catch((err) => this.logger.warn(`Geofence monitor tick failed: ${err?.message ?? err}`));
    }, TripGeofenceConfig.pollIntervalMs);
    this.poller.unref?.();
  }

  onModuleDestroy() {
    if (this.poller) {
      clearInterval(this.poller);
      this.poller = undefined;
    }
  }

  /**
   * Periodic sweep of all active trips. Safe across horizontally scaled instances because
   * per-trip notification columns are claimed atomically via `updateMany({ where: { ... null } })`.
   */
  async tick(nowMs: number = Date.now()): Promise<GeofenceEvaluationResult[]> {
    if (this.ticking) return [];
    this.ticking = true;
    const results: GeofenceEvaluationResult[] = [];
    try {
      const activeTrips = await this.db.trip.findMany({
        where: {
          status: { in: [TripStatus.ASSIGNED, TripStatus.ARRIVED, TripStatus.IN_PROGRESS] },
        },
        include: {
          driver: { include: { user: true } },
          pricingSnapshot: true,
          requirement: {
            include: {
              pricingSnapshot: true,
              vendor: { include: { user: true } },
            },
          },
        },
      });

      for (const trip of activeTrips) {
        const pos = await this.resolveFreshPositionForTrip(trip, nowMs);
        if (!pos) continue;
        const evalResult = await this.evaluateTripPosition(
          trip,
          pos.latitude,
          pos.longitude,
          pos.accuracyM,
          nowMs,
        );
        results.push(evalResult);
      }
      return results;
    } finally {
      this.ticking = false;
    }
  }

  /**
   * Reads freshest driver GPS fix for a trip from Redis latest telemetry or driver Postgres row.
   */
  async resolveFreshPositionForTrip(
    trip: any,
    nowMs: number = Date.now(),
  ): Promise<GeofenceDriverPosition | null> {
    const maxAgeMs = TripGeofenceConfig.maxLocationAgeSec * 1000;
    let redisPos: GeofenceDriverPosition | null = null;

    if (this.redis) {
      try {
        const raw = await this.redis.get(TripTelemetryKeys.latest(trip.id));
        if (raw) {
          const parsed = JSON.parse(raw);
          const lat = Number(parsed?.lat);
          const lng = Number(parsed?.lng);
          const recAt = Number(parsed?.recordedAt ?? parsed?.receivedAt ?? 0);
          if (Number.isFinite(lat) && Number.isFinite(lng) && recAt > 0 && nowMs - recAt <= maxAgeMs) {
            redisPos = {
              latitude: lat,
              longitude: lng,
              accuracyM: parsed?.accuracyM !== undefined ? Number(parsed.accuracyM) : undefined,
              recordedAtMs: recAt,
            };
          }
        }
      } catch {
        // Fallback to DB location cleanly
      }
    }

    const dbLat = trip?.driver?.currentLat !== null && trip?.driver?.currentLat !== undefined
      ? Number(trip.driver.currentLat)
      : NaN;
    const dbLng = trip?.driver?.currentLng !== null && trip?.driver?.currentLng !== undefined
      ? Number(trip.driver.currentLng)
      : NaN;
    const dbAt = trip?.driver?.lastLocationAt ? new Date(trip.driver.lastLocationAt).getTime() : NaN;
    const dbAccuracy =
      trip?.driver?.gpsAccuracyM !== null && trip?.driver?.gpsAccuracyM !== undefined
        ? Number(trip.driver.gpsAccuracyM)
        : undefined;
    const dbPos: GeofenceDriverPosition | null =
      Number.isFinite(dbLat) &&
      Number.isFinite(dbLng) &&
      Number.isFinite(dbAt) &&
      nowMs - dbAt <= maxAgeMs
        ? {
            latitude: dbLat,
            longitude: dbLng,
            recordedAtMs: dbAt,
            ...(dbAccuracy !== undefined && Number.isFinite(dbAccuracy)
              ? { accuracyM: dbAccuracy }
              : {}),
          }
        : null;

    if (redisPos && dbPos) {
      return (redisPos.recordedAtMs ?? 0) >= (dbPos.recordedAtMs ?? 0) ? redisPos : dbPos;
    }
    return redisPos ?? dbPos;
  }

  /**
   * Core synchronous evaluator invoked both by background tick() and immediate PATCH /trips/:id/location pings.
   * Serialized per tripId so overlapping ticks and GPS pings cannot double-fire 100m threshold alerts.
   */
  async evaluateTripPosition(
    trip: any,
    latitude: number,
    longitude: number,
    accuracyM?: number,
    nowMs: number = Date.now(),
  ): Promise<GeofenceEvaluationResult> {
    const tripKey = String(trip?.id ?? 'unknown');
    const prevLock = this.tripEvalLocks.get(tripKey) ?? Promise.resolve();
    const run = prevLock
      .catch(() => undefined)
      .then(() => this._evaluateTripPositionInternal(trip, latitude, longitude, accuracyM, nowMs));
    this.tripEvalLocks.set(tripKey, run);
    try {
      return await run;
    } finally {
      if (this.tripEvalLocks.get(tripKey) === run) {
        this.tripEvalLocks.delete(tripKey);
      }
    }
  }

  private async _evaluateTripPositionInternal(
    trip: any,
    latitude: number,
    longitude: number,
    accuracyM?: number,
    nowMs: number = Date.now(),
  ): Promise<GeofenceEvaluationResult> {
    const radiusM = TripGeofenceConfig.radiusMeters;
    const coords = resolveEffectiveTripCoordinates(trip);
    const pickupDistanceMeters =
      coords.pickupLat !== null && coords.pickupLng !== null
        ? haversineMeters(latitude, longitude, coords.pickupLat, coords.pickupLng)
        : undefined;
    const dropDistanceMeters =
      coords.dropLat !== null && coords.dropLng !== null
        ? haversineMeters(latitude, longitude, coords.dropLat, coords.dropLng)
        : undefined;

    let pickupNearbyTriggered = false;
    let dropNearbyTriggered = false;
    let postOtpCancelLockedTriggered = false;
    const stopReachedTriggered: Array<{
      stopIndex: number;
      address: string;
      distanceMeters: number;
      isFinalDrop: boolean;
    }> = [];

    const vendorUserId = trip?.requirement?.vendor?.userId ?? trip?.vendor?.userId;
    const driverUserId = trip?.driver?.userId;
    const now = new Date(nowMs);

    const hasAcceptableAccuracy =
      accuracyM === undefined ||
      (Number.isFinite(accuracyM) && accuracyM >= 0 && accuracyM <= TripGeofenceConfig.maxLocationAccuracyM);

    // 1. Entering 100m pickup radius while ASSIGNED -> notify both vendor and driver once
    if (
      hasAcceptableAccuracy &&
      trip.status === TripStatus.ASSIGNED &&
      pickupDistanceMeters !== undefined &&
      pickupDistanceMeters <= radiusM &&
      !trip.pickupProximityNotifiedAt
    ) {
      const claimed = await this.db.trip.updateMany({
        where: { id: trip.id, pickupProximityNotifiedAt: null },
        data: { pickupProximityNotifiedAt: now },
      });
      if (claimed.count === 1) {
        pickupNearbyTriggered = true;
        trip.pickupProximityNotifiedAt = now;

        await this.db.tripEvent.create({
          data: {
            tripId: trip.id,
            eventType: 'PICKUP_PROXIMITY_100M',
            latitude,
            longitude,
            metadata: { distanceMeters: pickupDistanceMeters, radiusMeters: radiusM, accuracyM },
          },
        }).catch(() => undefined);

        const driverName = trip.driver?.fullName || 'Your driver';

        if (vendorUserId) {
          this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'PICKUP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: pickupDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications.emitEvent(`user:${vendorUserId}`, 'PICKUP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: pickupDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications
            .sendPushToUser(vendorUserId, {
              title: 'Cab is Nearby (Within 100m)',
              body: `${driverName} is within ${radiusM}m of your pickup location.`,
              type: NotificationType.TRIP_STATUS,
              data: {
                type: 'PICKUP_NEARBY_100M',
                tripId: trip.id,
                distanceMeters: String(pickupDistanceMeters),
                route: `/trips/${trip.id}`,
              },
              actionUrl: `/trips/${trip.id}`,
              saveInApp: true,
            })
            .catch((err) => this.logger.warn(`Vendor 100m pickup alert failed: ${err?.message}`));
        }

        if (driverUserId) {
          this.notifications.emitEvent(`driver:${trip.driverId}`, 'PICKUP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: pickupDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications.emitEvent(`user:${driverUserId}`, 'PICKUP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: pickupDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications
            .sendPushToUser(driverUserId, {
              title: 'Within 100m of Pickup',
              body: `You are within ${radiusM}m of the pickup location. Tap "Arrived at Pickup" once parked.`,
              type: NotificationType.TRIP_STATUS,
              data: {
                type: 'PICKUP_NEARBY_100M',
                tripId: trip.id,
                distanceMeters: String(pickupDistanceMeters),
                route: `/trips/${trip.id}`,
              },
              actionUrl: `/trips/${trip.id}`,
              saveInApp: true,
            })
            .catch((err) => this.logger.warn(`Driver 100m pickup alert failed: ${err?.message}`));
        }
      }
    }

    // 2. Exiting 100m pickup radius after OTP verification -> permanently lock vendor post-OTP cancellation
    if (
      hasAcceptableAccuracy &&
      trip.status === TripStatus.IN_PROGRESS &&
      pickupDistanceMeters !== undefined &&
      pickupDistanceMeters > radiusM &&
      !trip.postOtpLeftPickupRadiusAt
    ) {
      const claimed = await this.db.trip.updateMany({
        where: { id: trip.id, postOtpLeftPickupRadiusAt: null },
        data: { postOtpLeftPickupRadiusAt: now },
      });
      if (claimed.count === 1) {
        postOtpCancelLockedTriggered = true;
        trip.postOtpLeftPickupRadiusAt = now;

        await this.db.tripEvent.create({
          data: {
            tripId: trip.id,
            eventType: 'POST_OTP_LEFT_PICKUP_100M',
            latitude,
            longitude,
            metadata: { distanceMeters: pickupDistanceMeters, radiusMeters: radiusM, accuracyM },
          },
        }).catch(() => undefined);

        const lockPayload = {
          tripId: trip.id,
          pickupDistanceMeters,
          canVendorCancelPostOtp: false,
        };
        this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'POST_OTP_CANCEL_LOCKED', lockPayload);
        if (vendorUserId) {
          this.notifications.emitEvent(`user:${vendorUserId}`, 'POST_OTP_CANCEL_LOCKED', lockPayload);
        }
      }
    }

    // 2b. Entering 100m radius of ordered multi-drop stops while IN_PROGRESS -> mark reached & notify vendor + driver
    if (
      hasAcceptableAccuracy &&
      trip.status === TripStatus.IN_PROGRESS &&
      Array.isArray(trip.customRouteStops) &&
      trip.customRouteStops.length > 0
    ) {
      const latestTrip = await this.db.trip
        .findUnique({
          where: { id: trip.id },
          select: { customRouteStops: true },
        })
        .catch(() => null);
      const sourceStops = Array.isArray(latestTrip?.customRouteStops) && latestTrip!.customRouteStops.length > 0
        ? latestTrip!.customRouteStops
        : trip.customRouteStops;
      const nextStops = sourceStops.map((s: any) =>
        s && typeof s === 'object' ? { ...s } : s,
      );
      if (latestTrip?.customRouteStops) {
        trip.customRouteStops = nextStops;
      }
      const newlyReached: Array<{
        stopIndex: number;
        address: string;
        distanceMeters: number;
        isFinalDrop: boolean;
      }> = [];

      for (let idx = 0; idx < nextStops.length; idx++) {
        const stop = nextStops[idx];
        if (!stop || typeof stop !== 'object' || stop.reachedAt) continue;
        const sLat = Number(stop.latitude);
        const sLng = Number(stop.longitude);
        if (!Number.isFinite(sLat) || !Number.isFinite(sLng) || !isValidLatLng(sLat, sLng) || (sLat === 0 && sLng === 0)) {
          continue;
        }
        const stopDistM = haversineMeters(latitude, longitude, sLat, sLng);
        if (stopDistM <= radiusM) {
          const isFinalDrop = idx === nextStops.length - 1;
          stop.reachedAt = now.toISOString();
          stop.status = 'REACHED';
          stop.reachedDistanceMeters = stopDistM;
          newlyReached.push({
            stopIndex: idx,
            address: String(stop.address || (isFinalDrop ? trip.dropAddress || 'Final Drop' : `Stop ${idx + 1}`)),
            distanceMeters: stopDistM,
            isFinalDrop,
          });
        }
      }

      if (newlyReached.length > 0) {
        trip.customRouteStops = nextStops;
        await this.db.trip
          .update({
            where: { id: trip.id },
            data: { customRouteStops: nextStops },
          })
          .catch(() => undefined);

        const updatedStopStatuses = computeTripGeofenceStatus(trip, { latitude, longitude }).stopStatuses?.map((s) => ({
          ...s,
          withinRadius: Boolean(s.reachedAt) || (hasAcceptableAccuracy && s.withinRadius),
        }));

        const driverName = trip.driver?.fullName || 'Your driver';
        for (const reached of newlyReached) {
          stopReachedTriggered.push(reached);
          const stopNumber = reached.stopIndex + 1;

          await this.db.tripEvent
            .create({
              data: {
                tripId: trip.id,
                eventType: 'DROP_STOP_REACHED_100M',
                latitude,
                longitude,
                metadata: {
                  stopIndex: reached.stopIndex,
                  stopNumber,
                  totalStops: nextStops.length,
                  address: reached.address,
                  isFinalDrop: reached.isFinalDrop,
                  distanceMeters: reached.distanceMeters,
                  radiusMeters: radiusM,
                  accuracyM,
                },
              },
            })
            .catch(() => undefined);

          if (!reached.isFinalDrop) {
            const stopPayload = {
              tripId: trip.id,
              stopIndex: reached.stopIndex,
              stopNumber,
              totalStops: nextStops.length,
              address: reached.address,
              distanceMeters: reached.distanceMeters,
              radiusMeters: radiusM,
              reachedAt: now.toISOString(),
              customRouteStops: nextStops,
              ...(updatedStopStatuses?.length ? { stopStatuses: updatedStopStatuses } : {}),
            };

            const nextStop = nextStops[reached.stopIndex + 1];
            const nextStopLabel = nextStop?.address
              ? ` Next stop: ${String(nextStop.address)}.`
              : '';

            if (trip.vendorId) {
              this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'STOP_REACHED_100M', stopPayload);
            }
            if (vendorUserId) {
              this.notifications.emitEvent(`user:${vendorUserId}`, 'STOP_REACHED_100M', stopPayload);
              this.notifications
                .sendPushToUser(vendorUserId, {
                  title: `Stop ${stopNumber} Reached (Within 100m)`,
                  body: `${driverName} reached Stop ${stopNumber}: ${reached.address}`,
                  type: NotificationType.TRIP_STATUS,
                  data: {
                    type: 'STOP_REACHED_100M',
                    tripId: trip.id,
                    stopIndex: String(reached.stopIndex),
                    distanceMeters: String(reached.distanceMeters),
                    route: `/trips/${trip.id}`,
                  },
                  actionUrl: `/trips/${trip.id}`,
                  saveInApp: true,
                })
                .catch((err) => this.logger.warn(`Vendor 100m stop alert failed: ${err?.message}`));
            }

            if (trip.driverId) {
              this.notifications.emitEvent(`driver:${trip.driverId}`, 'STOP_REACHED_100M', stopPayload);
            }
            if (driverUserId) {
              this.notifications.emitEvent(`user:${driverUserId}`, 'STOP_REACHED_100M', stopPayload);
              this.notifications
                .sendPushToUser(driverUserId, {
                  title: `Reached Stop ${stopNumber} (Within 100m)`,
                  body: `You arrived within ${radiusM}m of Stop ${stopNumber}: ${reached.address}.${nextStopLabel}`,
                  type: NotificationType.TRIP_STATUS,
                  data: {
                    type: 'STOP_REACHED_100M',
                    tripId: trip.id,
                    stopIndex: String(reached.stopIndex),
                    distanceMeters: String(reached.distanceMeters),
                    route: `/trips/${trip.id}`,
                  },
                  actionUrl: `/trips/${trip.id}`,
                  saveInApp: true,
                })
                .catch((err) => this.logger.warn(`Driver 100m stop alert failed: ${err?.message}`));
            }
          }
        }
      }
    }

    // 3. Entering 100m destination radius while IN_PROGRESS -> notify both driver and vendor once
    if (
      hasAcceptableAccuracy &&
      trip.status === TripStatus.IN_PROGRESS &&
      dropDistanceMeters !== undefined &&
      dropDistanceMeters <= radiusM &&
      !trip.dropProximityNotifiedAt
    ) {
      const claimed = await this.db.trip.updateMany({
        where: { id: trip.id, dropProximityNotifiedAt: null },
        data: { dropProximityNotifiedAt: now },
      });
      if (claimed.count === 1) {
        dropNearbyTriggered = true;
        trip.dropProximityNotifiedAt = now;

        await this.db.tripEvent.create({
          data: {
            tripId: trip.id,
            eventType: 'DROP_PROXIMITY_100M',
            latitude,
            longitude,
            metadata: { distanceMeters: dropDistanceMeters, radiusMeters: radiusM, accuracyM },
          },
        }).catch(() => undefined);

        if (driverUserId) {
          this.notifications.emitEvent(`driver:${trip.driverId}`, 'DROP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: dropDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications.emitEvent(`user:${driverUserId}`, 'DROP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: dropDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications
            .sendPushToUser(driverUserId, {
              title: 'Within 100m of Destination',
              body: `You are within ${radiusM}m of the drop point. You can now tap "Complete Trip".`,
              type: NotificationType.TRIP_STATUS,
              data: {
                type: 'DROP_NEARBY_100M',
                tripId: trip.id,
                distanceMeters: String(dropDistanceMeters),
                route: `/trips/${trip.id}`,
              },
              actionUrl: `/trips/${trip.id}`,
              saveInApp: true,
            })
            .catch((err) => this.logger.warn(`Driver 100m drop alert failed: ${err?.message}`));
        }

        if (vendorUserId) {
          this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'DROP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: dropDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications.emitEvent(`user:${vendorUserId}`, 'DROP_NEARBY_100M', {
            tripId: trip.id,
            distanceMeters: dropDistanceMeters,
            radiusMeters: radiusM,
          });
          this.notifications
            .sendPushToUser(vendorUserId, {
              title: 'Cab Approaching Destination',
              body: `Your cab is within ${radiusM}m of the destination.`,
              type: NotificationType.TRIP_STATUS,
              data: {
                type: 'DROP_NEARBY_100M',
                tripId: trip.id,
                distanceMeters: String(dropDistanceMeters),
                route: `/trips/${trip.id}`,
              },
              actionUrl: `/trips/${trip.id}`,
              saveInApp: true,
            })
            .catch((err) => this.logger.warn(`Vendor 100m drop alert failed: ${err?.message}`));
        }
      }
    }

    const geofence = computeTripGeofenceStatus(trip, { latitude, longitude });
    const canMarkArrived = hasAcceptableAccuracy && geofence.canMarkArrived;
    const canCompleteTrip = hasAcceptableAccuracy && geofence.canCompleteTrip;
    const stopStatuses = geofence.stopStatuses?.map((s) => ({
      ...s,
      withinRadius: Boolean(s.reachedAt) || (hasAcceptableAccuracy && s.withinRadius),
    }));
    const updatePayload = {
      tripId: trip.id,
      pickupDistanceMeters,
      dropDistanceMeters,
      geofenceRadiusMeters: radiusM,
      accuracyAcceptable: hasAcceptableAccuracy,
      ...(accuracyM !== undefined ? { accuracyM } : {}),
      canMarkArrived,
      canCompleteTrip,
      canVendorCancelPostOtp: geofence.canVendorCancelPostOtp,
      ...(stopStatuses?.length
        ? {
            stopStatuses,
            customRouteStops: trip.customRouteStops,
          }
        : {}),
    };

    this.notifications.emitEvent(`driver:${trip.driverId}`, 'TRIP_GEOFENCE_UPDATE', updatePayload);
    if (driverUserId) this.notifications.emitEvent(`user:${driverUserId}`, 'TRIP_GEOFENCE_UPDATE', updatePayload);
    this.notifications.emitEvent(`vendor:${trip.vendorId}`, 'TRIP_GEOFENCE_UPDATE', updatePayload);
    if (vendorUserId) this.notifications.emitEvent(`user:${vendorUserId}`, 'TRIP_GEOFENCE_UPDATE', updatePayload);

    return {
      tripId: trip.id,
      pickupDistanceMeters,
      dropDistanceMeters,
      pickupNearbyTriggered,
      dropNearbyTriggered,
      postOtpCancelLockedTriggered,
      stopReachedTriggered,
      ...(stopStatuses?.length ? { stopStatuses } : {}),
      canMarkArrived,
      canCompleteTrip,
      canVendorCancelPostOtp: geofence.canVendorCancelPostOtp,
    };
  }
}
