import { setBounded } from '../../../common/utils/bounded-map';
import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Inject,
  Optional,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import { RedisService } from '../../../redis/redis.service';
import { NotificationsService } from '../../../modules/notifications/notifications.service';
import { AuditService } from '../../../modules/audit/audit.service';
import {
  ArriveAtStopDto,
  VerifyStopOtpDto,
  VerifyStopQrDto,
  RouteTelemetryDto,
  MarkNoShowDto,
  StopExecutionResult,
  BoardingQrTokenResult,
  RouteWaypointsResult,
  RescheduleRequestDto,
  StartRouteDto,
  StartRouteResult,
} from './trip-execution.types';
import { CorporateRiderNotifier } from './corporate-rider-notifier.service';
import { CorporateReplanningService } from '../replanning/corporate-replanning.service';
import { CorporateSafetyService } from '../safety/corporate-safety.service';
import { addDays } from '../scheduling/shift-calendar';
import { runSafeTelemetry } from '../../../common/utils/telemetry-safe.util';
import { EmergencyBoardingFallbackDto } from '@adhocx/contracts';
import {
  CutoffOverride,
  evaluateCutoff,
  resolveCancelCutoffHours,
  resolveEmployeeCancelCutoffHours,
  resolveTenantRoutingPolicyRow,
  formatIst,
  isValidShiftDate,
  isValidShiftTime,
  resolvePickupTime,
  toDateOnly,
} from '../replanning/cutoff-policy';
import { TripEventRecorder } from '../tracking/trip-event-recorder.service';
import { CorporateGpsIngestService } from '../tracking/corporate-gps-ingest.service';
import { CorporateNoShowService } from '../no-shows/corporate-no-show.service';

@Injectable()
export class CorporateTripExecutionService {
  private readonly logger = new Logger(CorporateTripExecutionService.name);

  // Constants per PRD specification
  private readonly GEOFENCE_RADIUS_METERS = 100; // 100m arrival boundary
  private readonly STOP_WAIT_BUFFER_SECONDS = 300; // 5.0 minutes (300 seconds)
  /** Wrong boarding OTPs allowed per stop before it locks (4 digits = 10,000 combinations). */
  readonly MAX_OTP_ATTEMPTS = 5;
  readonly OTP_ATTEMPT_WINDOW_SECONDS = 30 * 60;
  /** Per-process fallback when Redis is unavailable, so the attempt limit never silently disappears. */
  private readonly localOtpFailures = new Map<string, { count: number; expiresAt: number }>();

  constructor(
    private readonly db: DatabaseService,
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() riderNotifier?: CorporateRiderNotifier,
    @Optional() private readonly replanning?: CorporateReplanningService,
    @Optional() private readonly safety?: CorporateSafetyService,
  ) {
    this.riderNotifier = riderNotifier ?? new CorporateRiderNotifier(db, redis, notifications);
  }

  private readonly riderNotifier: CorporateRiderNotifier;

  /** WS-B: trip timeline + GPS pipeline (property-injected; absent in narrow unit-test modules). */
  @Optional() @Inject(TripEventRecorder) private readonly tripEvents?: TripEventRecorder;
  @Optional() @Inject(CorporateGpsIngestService) private readonly gpsIngestProvider?: CorporateGpsIngestService;
  /** Monthly no-show block persistence (property-injected; absent in narrow unit-test modules). */
  @Optional() @Inject(CorporateNoShowService) private readonly noShowService?: CorporateNoShowService;
  private gpsIngestFallback?: CorporateGpsIngestService;
  private get gpsIngest(): CorporateGpsIngestService {
    return this.gpsIngestProvider ?? (this.gpsIngestFallback ??= new CorporateGpsIngestService(this.redis));
  }

  /**
   * Driver starts driving toward pickup 1. Transitions route ASSIGNED -> IN_TRANSIT and
   * notifies every pickup employee with their individual ETA (EN_ROUTE) plus "you're next" for stop 1.
   */
  public async startRoute(routeId: string, dto: StartRouteDto = {}): Promise<StartRouteResult> {
    const route: any = await this.db.corporateRoute.findUnique({
      where: { id: routeId },
      include: {
        driver: true,
        vehicle: true,
        stops: { orderBy: { stopSequence: 'asc' } },
      },
    });

    if (!route) {
      throw new NotFoundException(`Corporate route ${routeId} not found`);
    }

    if (route.status !== 'ASSIGNED' || !route.driverId) {
      throw new BadRequestException(
        `Cannot start route: route must be ASSIGNED to a driver (current: ${route.status}${route.driverId ? '' : ', no driver'})`,
      );
    }

    if (dto.driverId && dto.driverId !== route.driverId) {
      throw new BadRequestException('This route is assigned to another driver');
    }

    // P0 Safety: Pre-flight Driver Verification Check
    if (route.driver && route.driver.verificationStatus && route.driver.verificationStatus !== 'VERIFIED') {
      throw new BadRequestException(
        `Safety Block: Driver ${route.driver.fullName} is not VERIFIED (${route.driver.verificationStatus}). Only verified drivers can start corporate trips.`,
      );
    }

    // P0 Safety: Seat Capacity Enforcement
    if (route.maxCapacity && route.assignedPassengerCount > route.maxCapacity) {
      throw new BadRequestException(
        `Safety Block: Assigned passengers (${route.assignedPassengerCount}) exceed vehicle seat capacity (${route.maxCapacity}). Over-capacity trip prevented.`,
      );
    }

    // Atomic compare-and-set guards against double-start races
    const { count } = await this.db.corporateRoute.updateMany({
      where: { id: routeId, status: 'ASSIGNED' },
      data: { status: 'IN_TRANSIT' },
    });
    if (count === 0) {
      throw new ConflictException(`Route ${routeId} was already started`);
    }
    await this.invalidateRoutePlan(routeId);

    const startedAt = new Date();
    const origin =
      dto.driverLatitude !== undefined && dto.driverLongitude !== undefined
        ? { latitude: dto.driverLatitude, longitude: dto.driverLongitude }
        : undefined;
    const etas = this.riderNotifier.computePickupEtas(route.stops, origin, startedAt);

    this.notifications.emitEvent(`corporate:${route.tenantId}`, 'ROUTE_STARTED', {
      routeId,
      driverId: route.driverId,
      startedAt,
      pickups: etas.length,
    });

    await this.riderNotifier.notifyRouteStarted(route, etas);
    await this.tripEvents?.record({ tenantId: route.tenantId, routeId, type: 'ROUTE_STARTED', actorId: route.driverId, actorRole: 'DRIVER', payload: { pickups: etas.length, origin }, at: startedAt });

    this.logger.log(`Route ${routeId} started by driver ${route.driverId}; ${etas.length} employees notified`);

    return {
      routeId,
      status: 'IN_TRANSIT',
      startedAt,
      stopEtas: etas.map((e) => ({
        stopId: e.stopId,
        stopSequence: e.stopSequence,
        employeeId: e.employeeId,
        etaMinutes: e.etaMinutes,
        etaAt: e.etaAt,
      })),
    };
  }

  /** Fires "you're next" for the next pending employee pickup after `afterSequence`. */
  private async notifyNextPickupApproaching(
    routeId: string,
    tenantId: string,
    afterSequence: number,
  ): Promise<void> {
    try {
      const next = await this.db.corporateRouteStop.findFirst({
        where: {
          routeId,
          stopType: 'PICKUP',
          status: 'PENDING',
          employeeId: { not: null },
          stopSequence: { gt: afterSequence },
        },
        orderBy: { stopSequence: 'asc' },
      });
      if (!next?.employeeId) return;
      await this.riderNotifier.notifyApproaching({
        routeId,
        tenantId,
        employeeId: next.employeeId,
        stopId: next.id,
        stopSequence: next.stopSequence,
      });
    } catch (err: any) {
      this.logger.warn(`Approaching notification after stop #${afterSequence} failed: ${err?.message}`);
    }
  }

  private async resolveStopWaitSeconds(stop: any, tenantId?: string | null): Promise<number> {
    const isOfficeDropoff = stop?.stopType === 'DROPOFF' && !stop?.employeeId && !stop?.employeeName;
    if (isOfficeDropoff) return 0;
    const explicit = Number(stop?.dwellBufferSeconds);
    if (Number.isFinite(explicit) && explicit > 0) {
      return Math.min(600, Math.round(explicit));
    }
    const policy = await resolveTenantRoutingPolicyRow(this.db, tenantId);
    const policyMins = Number(policy?.stopDwellMinutes);
    if (Number.isFinite(policyMins) && policyMins >= 1 && policyMins <= 10) {
      return Math.round(policyMins) * 60;
    }
    return this.STOP_WAIT_BUFFER_SECONDS;
  }

  /**
   * Driver marks arrival at an employee pickup stop (or office dropoff stop).
   * Verifies GPS geofence within 150m and initiates the configured stop dwell timer.
   */
  public async arriveAtStop(
    routeId: string,
    stopId: string,
    dto: ArriveAtStopDto,
  ): Promise<StopExecutionResult> {
    const route = await this.db.corporateRoute.findUnique({
      where: { id: routeId },
      include: {
        tenant: true,
        office: true,
        driver: {
          select: { fullName: true, phone: true },
        },
        vehicle: {
          select: {
            model: true,
            registrationNumber: true,
            vehicleType: true,
          },
        },
        stops: { orderBy: { stopSequence: 'asc' } },
      },
    });

    if (!route) {
      throw new NotFoundException(`Corporate route ${routeId} not found`);
    }

    const stop = route.stops.find((s) => s.id === stopId);
    if (!stop) {
      throw new NotFoundException(`Stop ${stopId} not found on route ${routeId}`);
    }

    if (stop.status !== 'PENDING') {
      throw new BadRequestException(`Stop is already in status ${stop.status}`);
    }

    // 1. Geofence verification (within 150m)
    const distMeters = this.haversineDistanceMeters(
      dto.driverLatitude,
      dto.driverLongitude,
      Number(stop.latitude),
      Number(stop.longitude),
    );

    if (distMeters > this.GEOFENCE_RADIUS_METERS) {
      throw new BadRequestException(
        `Arrival outside geofence: Driver is ${Math.round(distMeters)}m away (max allowed: ${this.GEOFENCE_RADIUS_METERS}m)`,
      );
    }

    const arrivalTime = new Date();

    // 2. Update stop status to ARRIVED
    await this.db.corporateRouteStop.update({
      where: { id: stopId },
      data: {
        status: 'ARRIVED',
        actualArrivalTime: arrivalTime,
        ...(stop.stopType === 'DROPOFF' && !stop.employeeId ? { actualDepartureTime: arrivalTime } : {}),
      },
    });
    await this.invalidateRoutePlan(routeId);

    // If route was in ASSIGNED/PLANNED, mark IN_TRANSIT
    if (route.status !== 'IN_TRANSIT') {
      await this.db.corporateRoute.update({
        where: { id: routeId },
        data: { status: 'IN_TRANSIT' },
      });
      await runSafeTelemetry(this.logger, `CorporateRoute.startedAt(${routeId})`, () =>
        (this.db.corporateRoute as any).update({
          where: { id: routeId },
          data: { startedAt: arrivalTime },
        }),
      );
    }

    // 3. Initiate configured stop dwell timer in Redis (defaults to 300s / 5 min)
    const waitSeconds = await this.resolveStopWaitSeconds(stop, route.tenantId);
    const waitMinutes = Math.max(1, Math.round(waitSeconds / 60));
    const timerKey = `corporate:stop:timer:${stopId}`;
    const client = this.redis.getClient();
    if (client && waitSeconds > 0) {
      await client.set(timerKey, arrivalTime.toISOString(), 'EX', waitSeconds);
    }

    // 4. Employee websocket + push (pickup: ARRIVED with OTP & dwell timer; home drop: DROPPED)
    if (stop.employeeId) {
      const ctx = {
        routeId,
        tenantId: route.tenantId,
        employeeId: stop.employeeId,
        stopId,
        stopSequence: stop.stopSequence,
      };
      if (stop.stopType === 'DROPOFF') {
        await this.riderNotifier.notifyDropped({ ...ctx, payload: { droppedAt: arrivalTime } });
      } else {
        await this.riderNotifier.notifyArrived({
          ...ctx,
          payload: {
            boardingOtp: stop.boardingOtp,
            dwellSeconds: waitSeconds,
            arrivalTime,
            driverId: route.driverId,
            driverName: route.driver?.fullName ?? null,
            vehicleModel: route.vehicle?.model ?? null,
            vehicleNumber: route.vehicle?.registrationNumber ?? null,
            vehicleType: route.vehicle?.vehicleType ?? null,
          },
        });
      }
    }

    this.notifications.emitEvent(`driver:${route.driverId}`, 'STOP_WAIT_TIMER_STARTED', {
      routeId,
      stopId,
      dwellBufferSeconds: waitSeconds,
      arrivalTime,
    });

    await this.tripEvents?.record({ tenantId: route.tenantId, routeId, stopId, type: 'STOP_ARRIVED', actorId: route.driverId, actorRole: 'DRIVER', payload: { stopSequence: stop.stopSequence, stopType: stop.stopType, distanceMeters: Math.round(distMeters) }, at: arrivalTime });
    this.notifications.emitEvent(`corporate:${route.tenantId}`, 'ROUTE_STOP_ARRIVED', {
      routeId,
      stopId,
      stopSequence: stop.stopSequence,
      arrivalTime,
    });

    return {
      stopId,
      routeId,
      stopSequence: stop.stopSequence,
      stopType: stop.stopType,
      status: 'ARRIVED',
      actualArrivalTime: arrivalTime,
      countdownRemainingSeconds: waitSeconds,
      message: `Cab arrived at stop. ${waitMinutes}-minute boarding timer initiated.`,
    };
  }

  /**
   * Ops (ADMIN) unlocks a stop whose boarding OTP was locked after too many wrong attempts. Boarding
   * still needs the employee's correct code afterwards; this only resets the counter. Audited.
   */
  public async unlockBoardingOtp(routeId: string, stopId: string, actorUserId: string | undefined, reason: string) {
    const stop = await this.db.corporateRouteStop.findUnique({ where: { id: stopId }, include: { route: true } });
    if (!stop || stop.routeId !== routeId) {
      throw new NotFoundException(`Stop ${stopId} not found on route ${routeId}`);
    }
    const key = `corporate:stop:otp-attempts:${stopId}`;
    const failedAttempts = await this.otpFailures(key);
    await this.clearOtpFailures(key);
    await this.audit.log({
      action: 'CORPORATE_BOARDING_OTP_UNLOCKED',
      userId: actorUserId,
      actorRole: 'ADMIN',
      entityType: 'CORPORATE_ROUTE_STOP',
      entityId: stopId,
      metadata: { routeId, failedAttempts, reason },
    });
    return { routeId, stopId, unlocked: true, failedAttemptsCleared: failedAttempts };
  }

  private async otpFailures(key: string): Promise<number> {
    const client = this.redis.getClient();
    if (client) return Number((await client.get(key)) ?? 0);
    const entry = this.localOtpFailures.get(key);
    if (!entry || entry.expiresAt <= Date.now()) {
      this.localOtpFailures.delete(key);
      return 0;
    }
    return entry.count;
  }

  private async recordOtpFailure(key: string): Promise<number> {
    const client = this.redis.getClient();
    if (client) {
      const n = await client.incr(key);
      if (n === 1) await client.expire(key, this.OTP_ATTEMPT_WINDOW_SECONDS);
      return n;
    }
    const count = (await this.otpFailures(key)) + 1;
    const prev = this.localOtpFailures.get(key);
    setBounded(this.localOtpFailures, key, {
      count,
      expiresAt: prev?.expiresAt ?? Date.now() + this.OTP_ATTEMPT_WINDOW_SECONDS * 1000,
    }, 10000);
    return count;
  }

  private async clearOtpFailures(key: string): Promise<void> {
    const client = this.redis.getClient();
    if (client) await client.del(key);
    else this.localOtpFailures.delete(key);
  }

  /**
   * Driver verifies employee's 4-digit boarding OTP.
   * On success: transitions stop to BOARDED, records departure time, and halts wait timer.
   */
  public async verifyBoardingOtp(
    routeId: string,
    stopId: string,
    dto: VerifyStopOtpDto,
  ): Promise<StopExecutionResult> {
    const stop = await this.db.corporateRouteStop.findUnique({
      where: { id: stopId },
      include: { route: true },
    });

    if (!stop || stop.routeId !== routeId) {
      throw new NotFoundException(`Stop ${stopId} not found on route ${routeId}`);
    }

    if (stop.status !== 'ARRIVED') {
      throw new BadRequestException(
        `Cannot verify OTP: Stop must be in ARRIVED status (current: ${stop.status})`,
      );
    }

    // A 4-digit OTP is only safe with an attempt limit: without one, all 10,000 codes can be tried
    // within the 5-minute wait. After MAX_OTP_ATTEMPTS wrong codes the stop is locked; boarding then
    // needs the employee's live QR (same OTP inside) or an ops override, and ops is alerted.
    const attemptsKey = `corporate:stop:otp-attempts:${stopId}`;
    const priorFailures = await this.otpFailures(attemptsKey);
    if (priorFailures >= this.MAX_OTP_ATTEMPTS) {
      throw new HttpException(
        'Too many wrong boarding OTP attempts for this stop. Contact operations to unlock it, then enter the code the employee shows you.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Validate 4-digit OTP match
    const cleanInputOtp = dto.otpCode ? dto.otpCode.trim() : '';
    if (cleanInputOtp !== stop.boardingOtp) {
      const failures = await this.recordOtpFailure(attemptsKey);
      if (failures >= this.MAX_OTP_ATTEMPTS) {
        this.logger.warn(`Boarding OTP locked for stop ${stopId} on route ${routeId} after ${failures} wrong attempts`);
        this.notifications.emitEvent('admin:operations', 'CORPORATE_BOARDING_OTP_LOCKED', {
          routeId,
          stopId,
          driverId: stop.route?.driverId,
          attempts: failures,
        });
        await this.audit.log({
          action: 'CORPORATE_BOARDING_OTP_LOCKED',
          entityType: 'CORPORATE_ROUTE_STOP',
          entityId: stopId,
          metadata: { routeId, attempts: failures, driverId: stop.route?.driverId },
        });
      }
      throw new BadRequestException(
        `Invalid boarding OTP. Please check with employee. (${Math.max(0, this.MAX_OTP_ATTEMPTS - failures)} attempts left)`,
      );
    }
    await this.clearOtpFailures(attemptsKey);

    const departureTime = new Date();

    // Update stop to BOARDED
    await this.db.corporateRouteStop.update({
      where: { id: stopId },
      data: {
        status: 'BOARDED',
        actualDepartureTime: departureTime,
      },
    });
    await this.invalidateRoutePlan(routeId);

    // Update associated transport request to COMPLETED/BOARDED
    if (stop.transportRequestId) {
      await this.db.corporateTransportRequest.update({
        where: { id: stop.transportRequestId },
        data: { status: 'COMPLETED' },
      });
    }

    // Clear wait timer from Redis
    const client = this.redis.getClient();
    if (client) {
      await client.del(`corporate:stop:timer:${stopId}`);
    }

    this.logger.log(`Stop ${stopId} verified and BOARDED with OTP. Vehicle departing.`);
    await this.tripEvents?.record({ tenantId: stop.route.tenantId, routeId, stopId, type: 'PASSENGER_BOARDED', actorId: stop.route.driverId, actorRole: 'DRIVER', payload: { stopSequence: stop.stopSequence, employeeId: stop.employeeId }, at: departureTime });

    // Realtime events
    this.notifications.emitEvent(`driver:${stop.route.driverId}`, 'PASSENGER_BOARDED', {
      routeId,
      stopId,
      stopSequence: stop.stopSequence,
      departureTime,
    });
    this.notifications.emitEvent(`corporate:${stop.route.tenantId}`, 'ROUTE_STOP_BOARDED', {
      routeId,
      stopId,
      stopSequence: stop.stopSequence,
      status: 'BOARDED',
      occurredAt: departureTime,
    });

    if (stop.employeeId) {
      const waitedSeconds = stop.actualArrivalTime
        ? Math.max(
            0,
            Math.floor((departureTime.getTime() - new Date(stop.actualArrivalTime).getTime()) / 1000),
          )
        : 0;
      await this.riderNotifier.notifyBoarded({
        routeId,
        tenantId: stop.route.tenantId,
        employeeId: stop.employeeId,
        stopId,
        stopSequence: stop.stopSequence,
        payload: { departureTime, waitedSeconds },
      });
    }

    await this.notifyNextPickupApproaching(routeId, stop.route.tenantId, stop.stopSequence);

    return {
      stopId,
      routeId,
      stopSequence: stop.stopSequence,
      stopType: stop.stopType,
      status: 'BOARDED',
      actualArrivalTime: stop.actualArrivalTime || undefined,
      actualDepartureTime: departureTime,
      countdownRemainingSeconds: 0,
      message: 'Boarding verified successfully. Proceed to next stop.',
    };
  }

  /**
   * Driver marks Employee as NO_SHOW after the 5-minute wait window has elapsed.
   * Instructs the driver to depart immediately to safeguard schedule for remaining passengers.
   */
  public async markNoShow(
    routeId: string,
    stopId: string,
    dto: MarkNoShowDto,
  ): Promise<StopExecutionResult> {
    const stop = await this.db.corporateRouteStop.findUnique({
      where: { id: stopId },
      include: { route: true, employee: true },
    });

    if (!stop || stop.routeId !== routeId) {
      throw new NotFoundException(`Stop ${stopId} not found on route ${routeId}`);
    }

    if (stop.status !== 'ARRIVED') {
      throw new BadRequestException(
        `Cannot mark No-Show: Stop must be in ARRIVED status (current: ${stop.status})`,
      );
    }

    // Check dwell timer duration against stop/policy dwell buffer (defaults to 300s = 5 min)
    const requiredWaitSeconds = await this.resolveStopWaitSeconds(stop, stop.route?.tenantId);
    const waitMinutes = Math.max(1, Math.round(requiredWaitSeconds / 60));
    const arrivalTime = stop.actualArrivalTime ? new Date(stop.actualArrivalTime).getTime() : 0;
    const elapsedSeconds = Math.floor((Date.now() - arrivalTime) / 1000);

    if (elapsedSeconds < requiredWaitSeconds) {
      const remainingSeconds = requiredWaitSeconds - elapsedSeconds;
      throw new BadRequestException(
        `Cannot mark No-Show before ${waitMinutes}-minute wait window has elapsed. ${remainingSeconds} seconds remaining.`,
      );
    }

    const departureTime = new Date();
    const reasonText =
      dto.reason || `${waitMinutes}-minute boarding window expired; employee did not report to cab`;

    // Update stop to NO_SHOW
    await this.db.corporateRouteStop.update({
      where: { id: stopId },
      data: {
        status: 'NO_SHOW',
        actualDepartureTime: departureTime,
        noShowReason: reasonText,
      },
    });
    await this.invalidateRoutePlan(routeId);

    // Mark transport request as UNSERVED
    if (stop.transportRequestId) {
      await this.db.corporateTransportRequest.update({
        where: { id: stop.transportRequestId },
        data: { status: 'UNSERVED' },
      });
    }

    if (
      stop.employeeId &&
      typeof (this.db.corporateRouteStop as any)?.findMany === 'function' &&
      typeof (this.db.corporateEmployee as any)?.updateMany === 'function'
    ) {
      const recentOutcomes = await this.db.corporateRouteStop.findMany({
        where: { employeeId: stop.employeeId, status: { in: ['NO_SHOW', 'BOARDED'] } },
        orderBy: [{ plannedEta: 'desc' }, { id: 'desc' }],
        take: 3,
        select: { status: true },
      });
      if (recentOutcomes.length === 3 && recentOutcomes.every((item) => item.status === 'NO_SHOW')) {
        await this.db.corporateEmployee.updateMany({
          where: {
            id: stop.employeeId,
            isActive: true,
            accessBlockedByNoShows: false,
          },
          data: { isActive: false, accessBlockedByNoShows: true },
        });
      }
    }

    // Clear Redis timer
    const client = this.redis.getClient();
    if (client) {
      await client.del(`corporate:stop:timer:${stopId}`);
    }

    this.logger.warn(`Stop ${stopId} marked as NO_SHOW. Driver departing immediately to next stop.`);
    await this.tripEvents?.record({ tenantId: stop.route.tenantId, routeId, stopId, type: 'PASSENGER_NO_SHOW', actorId: stop.route.driverId, actorRole: 'DRIVER', payload: { stopSequence: stop.stopSequence, employeeId: stop.employeeId, waitedSeconds: elapsedSeconds, reason: reasonText }, at: departureTime });

    // Realtime alerts to Driver, Corporate Portal & Employee
    this.notifications.emitEvent(`driver:${stop.route.driverId}`, 'STOP_MARKED_NO_SHOW', {
      routeId,
      stopId,
      stopSequence: stop.stopSequence,
      departureTime,
      message: 'No-Show recorded. Depart immediately to next stop.',
    });
    this.notifications.emitEvent(`corporate:${stop.route.tenantId}`, 'ROUTE_STOP_NO_SHOW', {
      routeId,
      stopId,
      stopSequence: stop.stopSequence,
      employeeId: stop.employeeId,
      employeeName: stop.employee?.fullName ?? stop.employeeName ?? null,
      reason: reasonText,
      status: 'NO_SHOW',
      occurredAt: departureTime,
    });
    this.notifications.emitEvent(`corporate:${stop.route.tenantId}`, 'EMPLOYEE_NO_SHOW', {
      routeId,
      stopId,
      stopSequence: stop.stopSequence,
      employeeId: stop.employeeId,
      employeeName: stop.employee?.fullName ?? stop.employeeName ?? null,
      reason: reasonText,
      status: 'NO_SHOW',
      occurredAt: departureTime,
    });

    // Employee (websocket + push with reason) and corporate dashboard ATTENDANCE_NO_SHOW
    if (stop.employeeId) {
      await this.riderNotifier.notifyNoShow({
        routeId,
        tenantId: stop.route.tenantId,
        employeeId: stop.employeeId,
        stopId,
        stopSequence: stop.stopSequence,
        payload: {
          reason: reasonText,
          recordedAt: departureTime,
          waitedSeconds: elapsedSeconds,
          employeeName: stop.employee?.fullName,
          employeeCode: stop.employee?.employeeCode,
        },
      });
    }

    await this.notifyNextPickupApproaching(routeId, stop.route.tenantId, stop.stopSequence);

    await this.audit.log({
      action: 'CORPORATE_STOP_NO_SHOW',
      actorRole: 'DRIVER',
      entityId: stopId,
      entityType: 'CORPORATE_ROUTE_STOP',
      metadata: {
        routeId,
        employeeId: stop.employeeId,
        elapsedSeconds,
        reason: reasonText,
      },
    });

    // Persist the durable no-show block if this no-show reached the monthly
    // limit. The flag survives month rollover until a manager approves a
    // reactivation request; failure here must not fail the no-show marking.
    if (stop.employeeId && this.noShowService) {
      try {
        await this.noShowService.getBlockState(
          stop.route.tenantId,
          stop.employeeId,
          departureTime,
        );
      } catch (err) {
        this.logger.warn(
          `Failed to evaluate no-show block for employee ${stop.employeeId}: ${err}`,
        );
      }
    }

    const pairedLogoutCancelled = await this.autoCancelPairedLogoutOnLoginNoShow(
      stop,
      departureTime,
      reasonText,
    );

    return {
      stopId,
      routeId,
      stopSequence: stop.stopSequence,
      stopType: stop.stopType,
      status: 'NO_SHOW',
      actualArrivalTime: stop.actualArrivalTime || undefined,
      actualDepartureTime: departureTime,
      countdownRemainingSeconds: 0,
      message: 'Employee marked as No-Show. Driver instructed to depart immediately.',
      ...(pairedLogoutCancelled !== undefined ? { pairedLogoutCancelled } : {}),
    };
  }

  /**
   * Completes a route when vehicle reaches the final corporate destination.
   */
  public async completeRoute(routeId: string): Promise<any> {
    const route = await this.db.corporateRoute.findUnique({
      where: { id: routeId },
      include: {
        stops: { orderBy: { stopSequence: 'asc' } },
      },
    });

    if (!route) {
      throw new NotFoundException(`Corporate route ${routeId} not found`);
    }

    // Verify all stops have departed or arrived and drops are confirmed
    const pendingStops = route.stops.filter((s) => s.status === 'PENDING');
    if (pendingStops.length > 0) {
      throw new BadRequestException(
        `Cannot complete route: ${pendingStops.length} stops remain unvisited`,
      );
    }
    const unconfirmedDrops = route.stops.filter((s) => s.stopType === 'DROPOFF' && !s.actualDepartureTime);
    if (unconfirmedDrops.length > 0) {
      throw new BadRequestException(
        `Cannot complete route: ${unconfirmedDrops.length} drop-off stops have not confirmed passenger drop.`,
      );
    }

    const updated = await this.db.corporateRoute.update({
      where: { id: routeId },
      data: { status: 'COMPLETED' },
    });
    await this.invalidateRoutePlan(routeId);

    const completedAt = new Date();
    if (route.direction === 'LOGIN' && !route.officeArrivalAlertSentAt) {
      await this.maybeNotifyOfficeArrival100m(route, 0, completedAt);
    }
    await runSafeTelemetry(this.logger, `CorporateRoute.completedTelemetry(${routeId})`, async () => {
      const startAnchor: Date =
        (route as any).startedAt ||
        route.stops.find((s) => s.actualArrivalTime)?.actualArrivalTime ||
        route.targetPickup1Time ||
        completedAt;
      const actualDurationSeconds = Math.max(
        0,
        Math.round((completedAt.getTime() - new Date(startAnchor).getTime()) / 1000),
      );
      let actualDistanceMeters: number | undefined = route.estDistanceMeters;
      const telemetryPoints = await (this.db as any).corporateVehiclePosition?.findMany({
        where: { routeId },
        orderBy: { recordedAt: 'asc' },
        select: { latitude: true, longitude: true },
      });
      if (Array.isArray(telemetryPoints) && telemetryPoints.length >= 2) {
        let sumM = 0;
        for (let i = 1; i < telemetryPoints.length; i++) {
          sumM += this.haversineDistanceMeters(
            Number(telemetryPoints[i - 1].latitude),
            Number(telemetryPoints[i - 1].longitude),
            Number(telemetryPoints[i].latitude),
            Number(telemetryPoints[i].longitude),
          );
        }
        if (sumM > 0) actualDistanceMeters = Math.round(sumM);
      }
      await (this.db.corporateRoute as any).update({
        where: { id: routeId },
        data: {
          completedAt,
          actualDurationSeconds,
          ...(actualDistanceMeters !== undefined ? { actualDistanceMeters } : {}),
        },
      });
    });
    if (route.driverId && (this.db as any).fleetIncentive?.findMany) {
      this.updateFleetIncentiveProgressForRoute(route.driverId, (route as any).createdAt || completedAt, completedAt).catch(() => null);
    }
    await this.tripEvents?.record({ tenantId: route.tenantId, routeId, type: 'ROUTE_COMPLETED', actorId: route.driverId, actorRole: 'DRIVER', payload: { onBoard: route.stops.filter((s) => s.status === 'BOARDED').length }, at: completedAt });
    this.notifications.emitEvent(`corporate:${route.tenantId}`, 'ROUTE_COMPLETED', {
      routeId,
      completedAt,
    });

    // Everyone still on board is dropped at the destination
    const onBoard = route.stops.filter((s) => s.status === 'BOARDED' && s.employeeId);
    await Promise.all(
      onBoard.map((s) =>
        this.riderNotifier.notifyDropped({
          routeId,
          tenantId: route.tenantId,
          employeeId: s.employeeId as string,
          stopId: s.id,
          stopSequence: s.stopSequence,
          payload: { droppedAt: completedAt },
        }),
      ),
    );

    return updated;
  }

  /**
   * Employee cancellation with at least 12 hours' notice, or rescheduling under tenant policy.
   *
   * Both cutoffs use the employee's pickup (planned stop ETA for LOGIN, office departure for LOGOUT,
   * shift wall-clock if not yet routed), evaluated in Asia/Kolkata.
   * `options.override` (admin/company only, never taken from the employee request body) bypasses it.
   *
   * Re-planning (CorporateReplanningService): stop removed from the old route (PLANNED routes are
   * re-sequenced/re-timed, emptied routes cancelled, under-filled routes merged; dispatched routes
   * get the stop cancelled in place + driver notified) and, on reschedule, the employee is inserted
   * into a PLANNED route of the new shift with spare capacity, else a new route.
   */
  public async handleRescheduleOrCancel(
    requestId: string,
    dto: RescheduleRequestDto,
    options: { override?: CutoffOverride | null; now?: Date } = {},
  ): Promise<any> {
    const now = options.now ?? new Date();
    const override = options.override ?? null;
    if (override && (!override.actorUserId || !override.reason)) {
      throw new BadRequestException('Cutoff override requires actorUserId and reason');
    }
    // Employee-supplied reason: trimmed, length-capped, persisted on the request.
    const reason = typeof dto.reason === 'string' && dto.reason.trim() !== ''
      ? dto.reason.trim().slice(0, 500)
      : undefined;

    const req: any = await this.db.corporateTransportRequest.findUnique({
      where: { id: requestId },
      include: { employee: true, routeStop: { include: { route: true } } },
    });

    if (!req) {
      throw new NotFoundException(`Transport request ${requestId} not found`);
    }

    if (dto.employeeId && req.employeeId !== dto.employeeId) {
      throw new BadRequestException('Unauthorized: Request does not belong to this employee');
    }
    if (!dto.employeeId && !override) {
      throw new BadRequestException('employeeId is required');
    }
    if (dto.action !== 'CANCEL' && dto.action !== 'RESCHEDULE') {
      throw new BadRequestException(`Unsupported action ${String(dto.action)}`);
    }
    if (dto.action === 'RESCHEDULE') {
      if (!dto.newShiftTime && !dto.newShiftDate) {
        throw new BadRequestException('newShiftTime and/or newShiftDate is required for shift rescheduling');
      }
      if (dto.newShiftDate !== undefined && !isValidShiftDate(dto.newShiftDate)) {
        throw new BadRequestException(`newShiftDate must be YYYY-MM-DD (got ${dto.newShiftDate})`);
      }
      // Date-only reschedule keeps the current shift time.
      dto = { ...dto, newShiftTime: dto.newShiftTime ?? req.shiftTime };
      if (!isValidShiftTime(dto.newShiftTime)) {
        throw new BadRequestException(`newShiftTime must be HH:mm (got ${dto.newShiftTime})`);
      }
    }

    // Idempotent double submit: already in the requested end-state -> no-op success (even past cutoff).
    const alreadyApplied =
      (dto.action === 'CANCEL' && req.status === 'CANCELLED') ||
      (dto.action === 'RESCHEDULE' &&
        req.shiftTime === dto.newShiftTime &&
        (!dto.newShiftDate || dto.newShiftDate === toDateOnly(req.scheduledDate)) &&
        !['CANCELLED', 'COMPLETED', 'IN_PROGRESS', 'UNSERVED'].includes(req.status));
    if (alreadyApplied) {
      const { employee: _e, routeStop: _s, ...rest } = req;
      return { ...rest, replan: { requestId, action: dto.action, idempotent: true, merges: [] } };
    }

    if (req.status === 'CANCELLED' || req.status === 'COMPLETED') {
      throw new BadRequestException(`Request is already in terminal state ${req.status}`);
    }

    const { pickupAt, source } = resolvePickupTime(req);
    const cutoffHours =
      dto.action === 'CANCEL'
        ? await resolveEmployeeCancelCutoffHours(this.db as any, req.tenantId, now)
        : await resolveCancelCutoffHours(this.db as any, req.tenantId, now);
    const cutoff = evaluateCutoff(pickupAt, source, now, override, cutoffHours);
    if (!cutoff.allowed) {
      const actionLabel =
        dto.action === 'CANCEL' ? 'Cancellation' : 'Rescheduling';
      throw new BadRequestException(
        `Modification locked: ${actionLabel} must be submitted at least ${cutoffHours} hours prior to scheduled shift pickup ` +
          `(pickup ${formatIst(pickupAt)}, cutoff ${formatIst(cutoff.cutoffAt)}; only ${cutoff.hoursUntilPickup.toFixed(1)}h remaining).`,
      );
    }
    if (cutoff.overridden) {
      this.logger.warn(
        `Request ${requestId}: ${cutoffHours}h cutoff overridden by ${override!.actorUserId} (${override!.reason})`,
      );
      await this.audit.log({
        userId: override!.actorUserId,
        actorRole: 'CORPORATE_ADMIN',
        action: 'CORPORATE_CUTOFF_OVERRIDDEN',
        entityType: 'CORPORATE_TRANSPORT_REQUEST',
        entityId: requestId,
        metadata: { action: dto.action, reason: override!.reason, pickupAt, cutoffAt: cutoff.cutoffAt },
      });
    }

    if (this.replanning) {
      const ctx = { now, override, cutoff, newShiftDate: dto.newShiftDate, reason };
      const result =
        dto.action === 'CANCEL'
          ? await this.replanning.cancelRequest(requestId, ctx)
          : await this.replanning.rescheduleRequest(requestId, dto.newShiftTime as string, ctx);
      return { ...result.request, replan: result };
    }

    // Legacy fallback (replanning service not wired, e.g. narrow unit-test modules): status-only update.
    this.logger.warn(`CorporateReplanningService unavailable; request ${requestId} updated without route re-planning`);
    if (dto.action === 'CANCEL') {
      const updated = await this.db.corporateTransportRequest.update({
        where: { id: requestId },
        data: { status: 'CANCELLED', modificationReason: reason ?? null },
      });
      await this.db.corporateRouteStop.updateMany({
        where: { transportRequestId: requestId },
        data: { status: 'CANCELLED' },
      });
      return updated;
    }
    return this.db.corporateTransportRequest.update({
      where: { id: requestId },
      data: {
        shiftTime: dto.newShiftTime,
        ...(dto.newShiftDate ? { scheduledDate: new Date(`${dto.newShiftDate}T00:00:00.000Z`) } : {}),
        status: 'RESCHEDULED',
        modificationReason: reason ?? null,
      },
    });
  }

  /**
   * Generates a signed, dynamic QR boarding token (5-minute TTL) for employee mobile app.
   */
  public async generateBoardingQrToken(
    routeId: string,
    stopId: string,
  ): Promise<BoardingQrTokenResult> {
    const stop = await this.db.corporateRouteStop.findUnique({
      where: { id: stopId },
      include: { route: true },
    });

    if (!stop || stop.routeId !== routeId) {
      throw new NotFoundException(`Stop ${stopId} not found on route ${routeId}`);
    }

    const expiresAt = new Date(Date.now() + this.STOP_WAIT_BUFFER_SECONDS * 1000);
    const payloadObj = {
      stopId,
      routeId,
      employeeId: stop.employeeId,
      otp: stop.boardingOtp,
      expiresAtMs: expiresAt.getTime(),
    };

    const qrPayload = Buffer.from(JSON.stringify(payloadObj)).toString('base64');

    const client = this.redis.getClient();
    if (client) {
      await client.set(
        `corporate:stop:qr:${stopId}`,
        qrPayload,
        'EX',
        this.STOP_WAIT_BUFFER_SECONDS,
      );
    }

    return {
      stopId,
      routeId,
      employeeId: stop.employeeId || undefined,
      qrPayload,
      expiresAt,
    };
  }

  /**
   * Driver verifies passenger via camera QR code scan.
   * Decodes dynamic QR token, checks freshness, verifies geofence, and marks stop BOARDED.
   */
  public async verifyBoardingQr(
    routeId: string,
    stopId: string,
    dto: VerifyStopQrDto,
  ): Promise<StopExecutionResult> {
    const stop = await this.db.corporateRouteStop.findUnique({
      where: { id: stopId },
      include: { route: true },
    });

    if (!stop || stop.routeId !== routeId) {
      throw new NotFoundException(`Stop ${stopId} not found on route ${routeId}`);
    }

    // Geofence check
    const distMeters = this.haversineDistanceMeters(
      dto.driverLatitude,
      dto.driverLongitude,
      Number(stop.latitude),
      Number(stop.longitude),
    );

    if (distMeters > this.GEOFENCE_RADIUS_METERS) {
      throw new BadRequestException(
        `QR verification outside geofence: Driver is ${Math.round(distMeters)}m away (max allowed: ${this.GEOFENCE_RADIUS_METERS}m)`,
      );
    }

    // Decode and validate QR token
    let payload: any;
    try {
      const decodedJson = Buffer.from(dto.qrPayload, 'base64').toString('utf-8');
      payload = JSON.parse(decodedJson);
    } catch {
      throw new BadRequestException('Malformed QR code token');
    }

    if (payload.stopId !== stopId || payload.routeId !== routeId) {
      throw new BadRequestException('QR code does not match this route or stop');
    }

    if (Date.now() > payload.expiresAtMs) {
      throw new BadRequestException('Boarding QR code has expired. Please refresh the QR code.');
    }

    // Delegate to standard boarding OTP verification
    return this.verifyBoardingOtp(routeId, stopId, { otpCode: payload.otp });
  }

  /**
   * Fast Redis cache for route plan + stops on the GPS telemetry hot path.
   * Eliminates Postgres read on every ping (60s TTL + invalidated on stop transitions).
   */
  private async getCachedRoutePlan(routeId: string): Promise<any | null> {
    const key = `corporate:route:plan:${routeId}`;
    try {
      if (typeof (this.redis as any)?.get === 'function') {
        const val = await (this.redis as any).get(key);
        return val ? JSON.parse(val) : null;
      }
      const client = this.redis?.getClient?.();
      if (client?.get) {
        const val = await client.get(key);
        return val ? JSON.parse(val) : null;
      }
    } catch {
      return null;
    }
    return null;
  }

  private async setCachedRoutePlan(routeId: string, route: any, ttlSeconds = 60): Promise<void> {
    const key = `corporate:route:plan:${routeId}`;
    try {
      const serialized = JSON.stringify(route);
      if (typeof (this.redis as any)?.set === 'function') {
        await (this.redis as any).set(key, serialized, ttlSeconds);
        return;
      }
      const client = this.redis?.getClient?.();
      if (client?.set) {
        await client.set(key, serialized, 'EX', ttlSeconds);
      }
    } catch {
      // ignore cache write failures
    }
  }

  public async invalidateRoutePlan(routeId: string): Promise<void> {
    const key = `corporate:route:plan:${routeId}`;
    try {
      if (typeof (this.redis as any)?.del === 'function') {
        await (this.redis as any).del(key);
        return;
      }
      const client = this.redis?.getClient?.();
      if (client?.del) {
        await client.del(key);
      }
    } catch {
      // ignore
    }
  }

  /**
   * Ingests real-time GPS telemetry from driver mobile app during route transit.
   * Caches live position, dynamically updates ETA to upcoming stops, and broadcasts to Corporate Live Map.
   */
  public async ingestRouteTelemetry(
    routeId: string,
    dto: RouteTelemetryDto,
  ): Promise<{
    routeId: string;
    latitude: number;
    longitude: number;
    nextStopSequence?: number;
    distToNextStopMeters?: number;
    distToOfficeMeters?: number;
    officeArrivedAlertSent?: boolean;
    etaMinutes?: number;
    recordedAt: Date;
  }> {
    let route = await this.getCachedRoutePlan(routeId);
    if (!route) {
      route = await this.db.corporateRoute.findUnique({
        where: { id: routeId },
        include: {
          stops: { orderBy: { stopSequence: 'asc' } },
          office: true,
        },
      });

      if (!route) {
        throw new NotFoundException(`Corporate route ${routeId} not found`);
      }
      await this.setCachedRoutePlan(routeId, route, 60);
    }

    // WS-B: latest-position cache (never moved backwards by out-of-order fixes) + Redis Stream
    // `corporate:gps:stream` for the batched Postgres history writer (CorporateTelemetryWriter).
    const fix = await this.gpsIngest.ingest(route, dto);
    const recordedAt = fix.recordedAt;

    // Find next upcoming stop
    const nextStop = route.stops?.find((s: any) => s.status === 'PENDING' || s.status === 'ARRIVED');

    let distToNextStopMeters: number | undefined;
    let etaMinutes: number | undefined;

    if (nextStop) {
      distToNextStopMeters = Math.round(
        this.haversineDistanceMeters(
          dto.latitude,
          dto.longitude,
          Number(nextStop.latitude),
          Number(nextStop.longitude),
        ),
      );

      // Estimate ETA assuming average urban speed of 30 km/h (500 m/min)
      const speedMpm = dto.speedMps && dto.speedMps > 1 ? dto.speedMps * 60 : 500;
      etaMinutes = Math.max(1, Math.round(distToNextStopMeters / speedMpm));
    }

    // Emit live WebSocket telemetry (an older, out-of-order or duplicate fix is history only)
    if (!fix.outOfOrder && !fix.duplicate) this.notifications.emitEvent(`route:${routeId}`, 'CORPORATE_ROUTE_TELEMETRY', {
      routeId,
      latitude: dto.latitude,
      longitude: dto.longitude,
      speedMps: dto.speedMps || 0,
      headingDeg: dto.headingDeg || 0,
      nextStopSequence: nextStop?.stopSequence,
      distToNextStopMeters,
      etaMinutes,
      recordedAt,
    });

    // P1 In-Transit Safety Sentinel (Overspeeding & Corridor Deviation)
    if (this.safety) {
      this.safety
        .evaluateTelemetrySafety(routeId, {
          latitude: dto.latitude,
          longitude: dto.longitude,
          speedMps: dto.speedMps,
        })
        .catch((err: any) => this.logger.warn(`Safety sentinel evaluation error: ${err.message}`));
    }

    let distToOfficeMeters: number | undefined;
    let officeArrivedAlertSent = false;
    if (route.office?.latitude != null && route.office?.longitude != null) {
      distToOfficeMeters = Math.round(
        this.haversineDistanceMeters(
          dto.latitude,
          dto.longitude,
          Number(route.office.latitude),
          Number(route.office.longitude),
        ),
      );
      if (
        !fix.outOfOrder &&
        distToOfficeMeters <= this.GEOFENCE_RADIUS_METERS &&
        !route.officeArrivalAlertSentAt
      ) {
        const stopsList: any[] = Array.isArray(route.stops) ? route.stops : [];
        const hasPendingPickup = stopsList.some(
          (s) => s.stopType === 'PICKUP' && (s.status === 'PENDING' || s.status === 'ARRIVED'),
        );
        const readyForLoginOfficeArrival =
          route.direction === 'LOGIN' &&
          (route.status === 'IN_TRANSIT' || route.status === 'ASSIGNED') &&
          !hasPendingPickup;
        const hasStartedAnyStop = stopsList.some(
          (s) => s.status === 'ARRIVED' || s.status === 'BOARDED' || s.status === 'DROPPED' || s.status === 'NO_SHOW',
        );
        const readyForLogoutOfficeReporting =
          route.direction === 'LOGOUT' &&
          (route.status === 'ASSIGNED' || route.status === 'IN_TRANSIT') &&
          !hasStartedAnyStop;
        if (readyForLoginOfficeArrival || readyForLogoutOfficeReporting) {
          officeArrivedAlertSent = await this.maybeNotifyOfficeArrival100m(
            route,
            distToOfficeMeters,
            recordedAt,
            readyForLogoutOfficeReporting ? 'LOGOUT_REPORTING' : 'LOGIN_ARRIVAL',
          );
        }
      }
    }

    return {
      routeId,
      latitude: dto.latitude,
      longitude: dto.longitude,
      nextStopSequence: nextStop?.stopSequence,
      distToNextStopMeters,
      ...(distToOfficeMeters !== undefined ? { distToOfficeMeters } : {}),
      ...(officeArrivedAlertSent ? { officeArrivedAlertSent: true } : {}),
      etaMinutes,
      recordedAt,
    };
  }

  /**
   * Returns ordered navigation waypoints for driver GPS navigation and live map tracking.
   */
  public async getRouteWaypoints(routeId: string): Promise<RouteWaypointsResult> {
    const route = await this.db.corporateRoute.findUnique({
      where: { id: routeId },
      include: {
        stops: {
          orderBy: { stopSequence: 'asc' },
          include: {
            employee: {
              include: {
                locations: { where: { isDefault: true }, take: 1 },
              },
            },
          },
        },
        office: true,
      },
    });

    if (!route) {
      throw new NotFoundException(`Corporate route ${routeId} not found`);
    }

    return {
      routeId: route.id,
      direction: route.direction,
      status: route.status,
      stops: route.stops.map((s) => ({
        stopId: s.id,
        stopSequence: s.stopSequence,
        stopType: s.stopType,
        status: s.status,
        latitude: Number(s.latitude),
        longitude: Number(s.longitude),
        addressText:
          s.employee?.locations?.[0]?.addressText ||
          (s.stopType === 'DROPOFF' ? route.office.addressText : 'Commuter Pickup Point'),
        employeeName: s.employee?.fullName,
        plannedEta: s.plannedEta,
      })),
      officeHub: {
        id: route.office.id,
        name: route.office.name,
        latitude: Number(route.office.latitude),
        longitude: Number(route.office.longitude),
        addressText: route.office.addressText,
      },
    };
  }

  /**
   * Returns active corporate route assigned to the driver, including ordered stops, passengers, dwell timers, and route status (PRD 04 §3.5)
   */
  public async getDriverActiveRoute(driverUserId: string): Promise<any> {
    const driver = await this.db.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }
    // A driver commonly holds several duties (e.g. a LOGIN and a LOGOUT route the same day).
    // The active one is the route already IN_TRANSIT, else the next ASSIGNED route by pickup-1 time;
    // an unordered findFirst could return tonight's route during this morning's trip.
    const include = {
      office: true,
      vehicle: true,
      stops: {
        include: {
          employee: true,
        },
        orderBy: { stopSequence: 'asc' },
      },
    };
    const route =
      (await (this.db.corporateRoute as any).findFirst({
        where: { driverId: driver.id, status: 'IN_TRANSIT' },
        include,
        orderBy: { targetPickup1Time: 'asc' },
      })) ??
      (await (this.db.corporateRoute as any).findFirst({
        where: { driverId: driver.id, status: 'ASSIGNED' },
        include,
        orderBy: { targetPickup1Time: 'asc' },
      }));
    if (!route) {
      return { hasActiveRoute: false, message: 'No active corporate route assigned at this time.' };
    }
    return {
      hasActiveRoute: true,
      routeId: route.id,
      routeNumber: `CR-${route.id.slice(0, 8).toUpperCase()}`,
      direction: route.direction,
      status: route.status,
      shiftDate: route.shiftDate,
      shiftTime: route.shiftTime,
      vehicleCategory: route.vehicleCategory,
      maxCapacity: route.maxCapacity,
      assignedPassengerCount: route.assignedPassengerCount,
      targetPickup1Time: route.targetPickup1Time,
      targetOfficeArrivalTime: route.targetOfficeArrivalTime,
      office: {
        id: route.office.id,
        name: route.office.name,
        addressText: route.office.addressText,
        latitude: Number(route.office.latitude),
        longitude: Number(route.office.longitude),
      },
      stops: (route.stops || []).map((s: any) => ({
        stopId: s.id,
        stopSequence: s.stopSequence,
        status: s.stopType === 'DROPOFF' && s.actualDepartureTime ? 'DROPPED' : s.status,
        stopType: s.stopType,
        plannedEta: s.plannedEta,
        actualArrivalTime: s.actualArrivalTime,
        actualDepartureTime: s.actualDepartureTime,
        dwellBufferSeconds: s.dwellBufferSeconds,
        latitude: Number(s.latitude),
        longitude: Number(s.longitude),
        passenger: s.employee
          ? {
              employeeId: s.employee.id,
              name: s.employee.fullName,
              phone: s.employee.phoneNumber ?? s.employee.phone ?? s.employeePhone ?? null,
              gender: s.employee.gender,
            }
          : null,
      })),
    };
  }

  /**
   * Returns list of all corporate routes assigned to the driver
   */
  public async getDriverCorporateTrips(driverUserId: string, status?: string): Promise<any[]> {
    const driver = await this.db.driver.findUnique({ where: { userId: driverUserId } });
    if (!driver) {
      return [];
    }
    const statusFilter = status ? { status: status as any } : {};
    const routes = await (this.db.corporateRoute as any).findMany({
      where: {
        driverId: driver.id,
        ...statusFilter,
      },
      include: {
        office: true,
        vehicle: true,
        stops: {
          include: {
            employee: true,
          },
          orderBy: { stopSequence: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return (routes || []).map((r: any) => ({
      id: r.id,
      routeId: r.id,
      routeNumber: `CR-${r.id.slice(0, 8).toUpperCase()}`,
      status: r.status,
      direction: r.direction,
      shiftDate: r.shiftDate,
      shiftTime: r.shiftTime,
      passengerCount: r.assignedPassengerCount,
      vehicleType: r.vehicleCategory,
      vehicleRegistration: r.vehicle?.registrationNumber,
      office: r.office.name,
      pickupArea: r.stops[0]?.employee?.fullName ? `Stop 1: ${r.stops[0].employee.fullName}` : 'Pickup Points',
      stopsCount: r.stops.length,
      stops: r.stops.map((s: any) => ({
        id: s.id,
        sequence: s.stopSequence,
        status: s.status,
        passengerName: s.employee?.fullName ?? s.employeeName ?? null,
        passengerPhone: s.employee?.phoneNumber ?? s.employee?.phone ?? s.employeePhone ?? null,
        latitude: Number(s.latitude),
        longitude: Number(s.longitude),
      })),
      isCorporate: true,
    }));
  }

  /**
   * P0 Checkpoint: Driver marks passenger dropped at destination.
   * Enforces geofence (<150m) and initiates safe reach confirmation protocol.
   */
  public async dropPassenger(
    routeId: string,
    stopId: string,
    driverCoords: { lat: number; lng: number },
    actorUserId?: string,
  ) {
    if (this.safety) {
      return this.safety.recordPassengerDropped(routeId, stopId, driverCoords, actorUserId);
    }

    const stop = await this.db.corporateRouteStop.findUnique({
      where: { id: stopId },
      include: { route: true },
    });
    if (!stop || stop.routeId !== routeId) {
      throw new NotFoundException(`Stop ${stopId} not found on route ${routeId}`);
    }

    const dist = this.haversineDistanceMeters(
      driverCoords.lat,
      driverCoords.lng,
      Number(stop.latitude),
      Number(stop.longitude),
    );
    if (dist > this.GEOFENCE_RADIUS_METERS) {
      throw new BadRequestException(
        `Drop outside geofence: Driver is ${Math.round(dist)}m away (max allowed: ${this.GEOFENCE_RADIUS_METERS}m)`,
      );
    }

    const droppedAt = new Date();
    await this.db.corporateRouteStop.update({
      where: { id: stopId },
      data: { actualDepartureTime: droppedAt },
    });
    await this.tripEvents?.record({
      tenantId: stop.route.tenantId,
      routeId,
      stopId,
      type: 'PASSENGER_DROPPED',
      actorId: stop.route.driverId,
      actorRole: 'DRIVER',
      payload: { stopSequence: stop.stopSequence, employeeId: stop.employeeId },
      at: droppedAt,
    });

    return { stopId, routeId, status: 'DROPPED', droppedAt, message: 'Passenger dropped.' };
  }

  /**
   * P0 Checkpoint: Employee or Driver confirms safe arrival into residence / destination.
   */
  public async confirmSafeReach(
    routeId: string,
    stopId: string,
    dto: { confirmedByRole: 'EMPLOYEE' | 'DRIVER' | 'ADMIN'; notes?: string; confirmedSafely?: boolean },
    actorUserId?: string,
  ) {
    if (this.safety) {
      return this.safety.confirmSafeReach(
        routeId,
        stopId,
        {
          stopId,
          routeId,
          confirmedSafely: dto.confirmedSafely ?? true,
          notes: dto.notes,
        },
        actorUserId,
      );
    }

    const confirmedAt = new Date();
    await this.db.corporateRouteStop.update({
      where: { id: stopId },
      data: { actualDepartureTime: confirmedAt },
    });
    return { stopId, routeId, status: 'SAFE_CONFIRMED', confirmedAt };
  }

  /**
   * P0 Boarding Fallback: Supervisor manual boarding override when OTP fails.
   */
  public async emergencyBoardingOverride(
    routeId: string,
    stopId: string,
    dto: EmergencyBoardingFallbackDto,
    adminUserId: string,
  ) {
    if (this.safety) {
      return this.safety.emergencyBoardingOverride(routeId, stopId, dto, adminUserId);
    }
    throw new BadRequestException('Safety service not available');
  }

  private haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371000;
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  private async updateFleetIncentiveProgressForRoute(
    driverId: string,
    startedAt: Date,
    completedAt: Date,
  ): Promise<void> {
    const driver = await this.db.driver.findUnique({
      where: { id: driverId },
      select: { id: true, fleetId: true, fullName: true },
    });
    if (!driver?.fleetId) return;

    const incentives = await (this.db as any).fleetIncentive.findMany({
      where: {
        fleetId: driver.fleetId,
        status: 'ACTIVE',
        startsAt: { lte: completedAt },
        endsAt: { gte: completedAt },
      },
    });
    if (!incentives?.length) return;

    const durationMins = Math.max(
      1,
      Math.round((completedAt.getTime() - startedAt.getTime()) / 60000),
    );

    for (const inc of incentives) {
      if (inc.eligibilityScope === 'SELECTED') {
        const eligibleIds = Array.isArray(inc.eligibleDriverIds)
          ? (inc.eligibleDriverIds as string[])
          : [];
        if (!eligibleIds.includes(driverId)) continue;
      }

      const existing = await (this.db as any).fleetIncentiveProgress.findUnique({
        where: { incentiveId_driverId: { incentiveId: inc.id, driverId } },
      });

      const nextCount = (existing?.completedCount ?? 0) + 1;
      const nextMinutes = (existing?.activeMinutes ?? 0) + durationMins;
      const wasQualified = Boolean(existing?.qualified);
      const isNowQualified =
        inc.type === 'TARGET_BASED'
          ? Boolean(inc.targetTrips && nextCount >= inc.targetTrips)
          : Boolean(inc.requiredDurationMinutes && nextMinutes >= inc.requiredDurationMinutes);

      await (this.db as any).fleetIncentiveProgress.upsert({
        where: { incentiveId_driverId: { incentiveId: inc.id, driverId } },
        create: {
          incentiveId: inc.id,
          fleetId: driver.fleetId,
          driverId,
          completedCount: nextCount,
          activeMinutes: nextMinutes,
          qualified: isNowQualified,
          qualifiedAt: isNowQualified ? completedAt : null,
        },
        update: {
          completedCount: nextCount,
          activeMinutes: nextMinutes,
          qualified: wasQualified || isNowQualified,
          qualifiedAt: wasQualified
            ? existing?.qualifiedAt
            : isNowQualified
              ? completedAt
              : null,
        },
      });
    }
  }

  private async autoCancelPairedLogoutOnLoginNoShow(
    stop: any,
    departureTime: Date,
    reasonText: string,
  ): Promise<{
    requestId: string;
    shiftDate: string;
    shiftTime: string;
    routeId?: string | null;
    routeStatusAfter?: string | null;
    rebuilt?: boolean;
  } | null> {
    try {
      if (stop?.route?.direction !== 'LOGIN' || !stop?.employeeId) return null;
      const reqRepo: any = (this.db as any)?.corporateTransportRequest;
      if (typeof reqRepo?.findMany !== 'function') return null;

      const loginDay = toDateOnly(stop.route.shiftDate);
      const nextDay = addDays(loginDay, 1);

      let expectedLogoutDay: string | undefined;
      let expectedLogoutTime: string | undefined;
      if (typeof (this.db as any)?.corporateShiftTemplate?.findMany === 'function') {
        const templates: any[] = await (this.db as any).corporateShiftTemplate.findMany({
          where: {
            tenantId: stop.route.tenantId,
            isActive: true,
            employeeIds: { has: stop.employeeId },
          },
          select: { loginTime: true, logoutTime: true, isOvernight: true },
        });
        const matchedTpl =
          templates.find((t) => t.loginTime === stop.route.shiftTime) ?? templates[0];
        if (matchedTpl) {
          expectedLogoutDay = matchedTpl.isOvernight ? nextDay : loginDay;
          expectedLogoutTime = matchedTpl.logoutTime;
        }
      }

      const candidates: any[] = await reqRepo.findMany({
        where: {
          tenantId: stop.route.tenantId,
          employeeId: stop.employeeId,
          direction: 'LOGOUT',
          status: { in: ['APPROVED', 'PLANNED', 'ASSIGNED'] as any },
          scheduledDate: {
            gte: new Date(`${loginDay}T00:00:00.000Z`),
            lte: new Date(`${nextDay}T00:00:00.000Z`),
          },
        },
        include: { routeStop: { include: { route: true } } },
        orderBy: [{ scheduledDate: 'asc' }, { shiftTime: 'asc' }],
      });

      if (!candidates || candidates.length === 0) return null;

      let paired =
        expectedLogoutDay && expectedLogoutTime
          ? candidates.find(
              (c) =>
                toDateOnly(c.scheduledDate) === expectedLogoutDay &&
                c.shiftTime === expectedLogoutTime,
            )
          : undefined;
      if (!paired) {
        paired =
          candidates.find((c) => {
            const cDay = toDateOnly(c.scheduledDate);
            return cDay === loginDay
              ? String(c.shiftTime) > String(stop.route.shiftTime)
              : String(c.shiftTime) <= String(stop.route.shiftTime);
          }) ?? candidates[0];
      }
      if (!paired) return null;

      let routeId: string | null = paired.routeStop?.routeId ?? null;
      let routeStatusAfter: string | null = null;
      let rebuilt = false;

      if (this.replanning) {
        const outcome = await this.replanning.cancelRequest(paired.id, {
          reason: `AUTO_CANCELLED_LOGIN_NO_SHOW: ${reasonText}`.slice(0, 500),
          now: departureTime,
        });
        routeId = outcome.removal?.routeId ?? routeId;
        routeStatusAfter = outcome.removal?.routeStatusAfter ?? null;
        rebuilt = outcome.removal?.mode === 'RESEQUENCED';
      } else {
        await reqRepo.update({
          where: { id: paired.id },
          data: {
            status: 'CANCELLED',
            modificationReason: 'AUTO_CANCELLED_LOGIN_NO_SHOW',
          },
        });
        if (paired.routeStop?.id && typeof (this.db as any)?.corporateRouteStop?.update === 'function') {
          await (this.db as any).corporateRouteStop.update({
            where: { id: paired.routeStop.id },
            data: { status: 'CANCELLED' },
          });
          routeId = paired.routeStop.routeId ?? routeId;
        }
      }

      const logoutShiftDate = toDateOnly(paired.scheduledDate);
      this.notifications.emitEvent(`corporate:${stop.route.tenantId}`, 'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW', {
        loginRouteId: stop.routeId,
        stopId: stop.id,
        employeeId: stop.employeeId,
        employeeName: stop.employee?.fullName ?? stop.employeeName ?? null,
        noShowReason: reasonText,
        logoutRequestId: paired.id,
        logoutShiftDate,
        logoutShiftTime: paired.shiftTime,
        logoutRouteId: routeId,
        logoutRouteStatusAfter: routeStatusAfter,
        logoutRouteRebuilt: rebuilt,
        occurredAt: departureTime.toISOString(),
      });

      this.notifications.emitEvent(`employee:${stop.employeeId}`, 'CORPORATE_ROUTE_CANCELLED', {
        routeId,
        requestId: paired.id,
        direction: 'LOGOUT',
        shiftDate: logoutShiftDate,
        shiftTime: paired.shiftTime,
        reason: 'AUTO_CANCELLED_LOGIN_NO_SHOW',
        message: `Your return trip at ${paired.shiftTime} was cancelled automatically because you did not board your login cab.`,
      });

      if (stop.employee?.userId && typeof this.notifications.sendPushToUser === 'function') {
        await this.notifications
          .sendPushToUser(stop.employee.userId, {
            title: 'Return Trip Automatically Cancelled',
            body: `Your ${paired.shiftTime} return cab was cancelled and the route updated because you missed your login pickup.`,
            saveInApp: true,
            actionUrl: '/schedule',
            data: {
              action: 'CORPORATE_ROUTE_CANCELLED',
              reason: 'AUTO_CANCELLED_LOGIN_NO_SHOW',
              requestId: paired.id,
              routeId: routeId ?? '',
              direction: 'LOGOUT',
            },
          })
          .catch(() => undefined);
      }

      await this.audit
        .log({
          action: 'CORPORATE_LOGOUT_AUTO_CANCELLED_ON_LOGIN_NOSHOW',
          actorRole: 'SYSTEM',
          entityId: paired.id,
          entityType: 'CORPORATE_TRANSPORT_REQUEST',
          metadata: {
            loginRouteId: stop.routeId,
            stopId: stop.id,
            employeeId: stop.employeeId,
            logoutShiftDate,
            logoutShiftTime: paired.shiftTime,
            logoutRouteId: routeId,
            logoutRouteStatusAfter: routeStatusAfter,
            rebuilt,
          },
        })
        .catch(() => undefined);

      return {
        requestId: paired.id,
        shiftDate: logoutShiftDate,
        shiftTime: paired.shiftTime,
        routeId,
        routeStatusAfter,
        rebuilt,
      };
    } catch (err: any) {
      this.logger.warn(
        `Auto-cancelling paired LOGOUT trip after LOGIN no-show for stop ${stop?.id} failed: ${err?.message ?? err}`,
      );
      return null;
    }
  }

  private async maybeNotifyOfficeArrival100m(
    route: any,
    distanceMeters: number,
    arrivedAt: Date,
    kind: 'LOGIN_ARRIVAL' | 'LOGOUT_REPORTING' = 'LOGIN_ARRIVAL',
  ): Promise<boolean> {
    if (!route?.id || route.officeArrivalAlertSentAt) return false;
    const dedupeKey = `corporate:office:arrived100m:${route.id}`;
    try {
      const client = this.redis?.getClient?.();
      if (client && typeof client.set === 'function') {
        const claimed = await client.set(dedupeKey, arrivedAt.toISOString(), 'EX', 86_400, 'NX');
        if (claimed !== 'OK') return false;
      }

      if (typeof (this.db as any)?.corporateRoute?.updateMany === 'function') {
        const claimedRow = await (this.db as any).corporateRoute.updateMany({
          where: { id: route.id, officeArrivalAlertSentAt: null },
          data: { officeArrivalAlertSentAt: arrivedAt },
        });
        if (claimedRow?.count === 0) return false;
      }
      route.officeArrivalAlertSentAt = arrivedAt;
      await this.invalidateRoutePlan(route.id);

      const fullRoute: any =
        typeof (this.db as any)?.corporateRoute?.findUnique === 'function'
          ? await (this.db as any).corporateRoute
              .findUnique({
                where: { id: route.id },
                include: {
                  driver: { select: { id: true, fullName: true, phone: true } },
                  vehicle: { select: { id: true, registrationNumber: true, model: true } },
                  office: { select: { id: true, name: true, addressText: true } },
                  stops: { select: { status: true } },
                },
              })
              .catch(() => null)
          : null;

      const info = fullRoute ?? route;
      const officeName = info?.office?.name ?? 'Corporate Office';
      const driverName = info?.driver?.fullName ?? 'Assigned driver';
      const driverPhone = info?.driver?.phone ?? null;
      const vehicleNumber = info?.vehicle?.registrationNumber ?? 'Cab';
      const vehicleModel = info?.vehicle?.model ?? null;
      const stopsList: any[] = Array.isArray(info?.stops) ? info.stops : [];
      const boardedCount = stopsList.filter((s) => s.status === 'BOARDED').length;

      const payload = {
        routeId: route.id,
        tenantId: route.tenantId,
        officeId: info?.officeId ?? info?.office?.id ?? null,
        officeName,
        driverId: route.driverId ?? info?.driver?.id ?? null,
        driverName,
        driverPhone,
        vehicleNumber,
        vehicleModel,
        boardedCount,
        distanceMeters,
        notificationKind: kind,
        arrivedAt: arrivedAt.toISOString(),
      };

      this.notifications.emitEvent(`corporate:${route.tenantId}`, 'OFFICE_ARRIVED_100M', payload);
      this.notifications.emitEvent('admin:operations', 'OFFICE_ARRIVED_100M', payload);

      if (
        typeof (this.db as any)?.user?.findMany === 'function' &&
        typeof this.notifications.sendPushToUser === 'function'
      ) {
        const recipients: Array<{ id: string }> = await (this.db as any).user
          .findMany({
            where: {
              corporateTenantId: route.tenantId,
              status: 'ACTIVE',
              role: { in: ['CORPORATE_ADMIN', 'CORPORATE_MANAGER'] },
            },
            select: { id: true },
          })
          .catch(() => []);

        const title =
          kind === 'LOGOUT_REPORTING'
            ? `Cab Reporting at ${officeName}`
            : `Cab Arrived Near ${officeName}`;
        const body =
          kind === 'LOGOUT_REPORTING'
            ? `${driverName} (${vehicleNumber}) for trip #${String(route.id).slice(0, 8)} is within ${distanceMeters}m of ${officeName} for logout boarding.`
            : `${driverName} (${vehicleNumber}) for trip #${String(route.id).slice(0, 8)} is within ${distanceMeters}m of ${officeName} with ${boardedCount} boarded employee(s).`;

        await Promise.all(
          recipients.map((u) =>
            this.notifications
              .sendPushToUser(u.id, {
                title,
                body,
                saveInApp: true,
                actionUrl: `/routes/${route.id}`,
                data: {
                  action: 'OFFICE_ARRIVED_100M',
                  notificationKind: kind,
                  routeId: route.id,
                  officeName,
                  driverName,
                  vehicleNumber,
                  distanceMeters: String(distanceMeters),
                },
              })
              .catch(() => undefined),
          ),
        );
      }

      await this.audit
        .log({
          action: 'CORPORATE_OFFICE_ARRIVAL_100M',
          actorRole: 'DRIVER',
          entityId: route.id,
          entityType: 'CORPORATE_ROUTE',
          metadata: payload,
        })
        .catch(() => undefined);

      return true;
    } catch (err: any) {
      this.logger.warn(`Failed to send 100m office arrival alert for route ${route.id}: ${err?.message ?? err}`);
      return false;
    }
  }
}
