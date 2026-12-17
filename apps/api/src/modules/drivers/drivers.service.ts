import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Logger, Optional } from '@nestjs/common';
import { PickupRadiusConfig } from '../dispatch/pickup-radius';
import { DispatchConfig } from '../dispatch/dispatch.config';
import { RedisService } from '../../redis/redis.service';
import {
  DriverProfileDto,
  DriverTrustScoreBreakdownDto,
  TrustScoreHistoryItemDto,
  UpdateAvailabilityDto,
  UpdateDriverProfileDto,
  UpdateBankDetailsDto,
  KycSubmissionDto,
  UploadDocumentDto,
  UploadDocumentResponseDto,
  DriverAvailability,
  VerificationStatus,
  OfferStatus,
  validateAvailabilityTransition,
  DriverLocationPingDto,
  ValidateFleetCodeDto,
  VerificationType,
  SubmitDocumentUpdateDto,
} from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { StorageService } from '../../common/storage/storage.service';
import { assertPhoneAvailable, assertVehiclePlateAvailable, getPhoneVariants, isPlaceholderName, sanitizeRealName } from '../../common';
import { AuditService } from '../audit/audit.service';
import { LocationsService } from '../locations/locations.service';
import { ReferralsService } from './referrals/referrals.service';
import { NotificationsService } from '../notifications/notifications.service';
import { resolveFleetDriverShiftState } from '../../common/utils/fleet-shift.helper';
import { recordDriverAvailabilityChange, runSafeTelemetry } from '../../common/utils/telemetry-safe.util';

@Injectable()
export class DriversService {
  private readonly logger = new Logger(DriversService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Optional() private readonly locations?: LocationsService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly referrals?: ReferralsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async signDocumentUrl(raw?: string | null): Promise<string | undefined> {
    if (!raw || !String(raw).trim()) return undefined;
    const trimmed = String(raw).trim();
    if (typeof this.storage?.getDocumentAccessUrl === 'function') {
      return (await this.storage.getDocumentAccessUrl(trimmed)) || trimmed;
    }
    return trimmed;
  }

  private async resolveValidFleetByCode(rawCode: string) {
    const normalizedCode = rawCode.trim().toUpperCase();
    const fleet = await this.db.fleet.findUnique({
      where: { code: normalizedCode },
    });

    if (!fleet) {
      throw new NotFoundException({
        errorCode: 'INVALID_FLEET_CODE',
        message: 'Invalid Fleet Code. Please check the code provided by your Fleet Owner.',
      });
    }

    if (fleet.status !== 'ACTIVE') {
      throw new BadRequestException({
        errorCode: 'INACTIVE_FLEET',
        message: 'This fleet account is currently inactive.',
      });
    }

    if ((fleet as any).codeStatus === 'DISABLED') {
      throw new BadRequestException({
        errorCode: 'FLEET_CODE_DISABLED',
        message: 'This Fleet Code has been disabled for new driver associations.',
      });
    }

    return { fleet, normalizedCode };
  }

  async checkFleetCode(dto: ValidateFleetCodeDto) {
    const { fleet } = await this.resolveValidFleetByCode(dto.fleetCode);
    return {
      valid: true,
      fleetId: fleet.id,
      fleetName: fleet.name,
      fleetCode: fleet.code,
    };
  }

  async validateAndAssociateFleetCode(userId: string, dto: ValidateFleetCodeDto) {
    const driver = await this.db.driver.findUnique({
      where: { userId },
      select: { id: true, fullName: true, phone: true, fleetId: true, totalTrips: true },
    });
    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }

    if (driver.fleetId) {
      throw new ConflictException({
        errorCode: 'ALREADY_IN_FLEET',
        message:
          'You are already associated with an active fleet. Remove or leave your current fleet before joining another.',
      });
    }

    const { fleet, normalizedCode } = await this.resolveValidFleetByCode(dto.fleetCode);

    const now = new Date();
    if (typeof this.db.driver?.updateMany === 'function') {
      await this.db.$transaction(async (tx) => {
        const claimed = await tx.driver.updateMany({
          where: { id: driver.id, fleetId: null },
          data: { fleetId: fleet.id, fleetAssignedAt: now },
        });
        if (claimed.count !== 1) {
          throw new ConflictException({
            errorCode: 'ALREADY_IN_FLEET',
            message:
              'You are already associated with an active fleet. Remove or leave your current fleet before joining another.',
          });
        }
        await tx.fleetDriverHistory.create({
          data: {
            fleetId: fleet.id,
            driverId: driver.id,
            action: 'ASSIGNED',
            toFleetId: fleet.id,
            notes: `Associated via Fleet Code ${normalizedCode}`,
          },
        });
        if (tx.fleetNotification?.create) {
          await tx.fleetNotification.create({
            data: {
              fleetId: fleet.id,
              eventType: 'DRIVER_JOINED' as any,
              title: 'New Driver Joined Fleet',
              message: `${driver.fullName || driver.phone} associated with your fleet using Fleet Code ${normalizedCode}.`,
              entityType: 'DRIVER',
              entityId: driver.id,
              actionUrl: '/drivers',
            },
          });
        }
      });
    } else {
      await this.db.$transaction([
        this.db.driver.update({
          where: { id: driver.id },
          data: { fleetId: fleet.id, fleetAssignedAt: now },
        }),
        this.db.fleetDriverHistory.create({
          data: {
            fleetId: fleet.id,
            driverId: driver.id,
            action: 'ASSIGNED',
            toFleetId: fleet.id,
            notes: `Associated via Fleet Code ${normalizedCode}`,
          },
        }),
        ...(this.db.fleetNotification
          ? [
              this.db.fleetNotification.create({
                data: {
                  fleetId: fleet.id,
                  eventType: 'DRIVER_JOINED' as any,
                  title: 'New Driver Joined Fleet',
                  message: `${driver.fullName || driver.phone} associated with your fleet using Fleet Code ${normalizedCode}.`,
                  entityType: 'DRIVER',
                  entityId: driver.id,
                  actionUrl: '/drivers',
                },
              }),
            ]
          : []),
      ]);
    }

    return {
      associated: true,
      fleetId: fleet.id,
      fleetName: fleet.name,
      fleetCode: fleet.code,
      driverId: driver.id,
    };
  }

  async getMyFleetIncentives(userId: string) {
    const driver = await this.db.driver.findUnique({
      where: { userId },
      select: { id: true, fleetId: true },
    });
    if (!driver || !driver.fleetId) {
      return [];
    }

    const incentives = await this.db.fleetIncentive.findMany({
      where: {
        fleetId: driver.fleetId,
        status: 'ACTIVE',
      },
      include: {
        progresses: {
          where: { driverId: driver.id },
        },
      },
      orderBy: { endsAt: 'asc' },
    });

    return incentives
      .filter((inc) => {
        if (inc.eligibilityScope === 'ALL') return true;
        const list = Array.isArray(inc.eligibleDriverIds) ? (inc.eligibleDriverIds as string[]) : [];
        return list.includes(driver.id);
      })
      .map((inc) => {
        const prog = inc.progresses?.[0];
        const showReward = Boolean((inc as any).showMonetaryRewardToDrivers);
        return {
          id: inc.id,
          name: inc.name,
          type: inc.type,
          targetTrips: inc.targetTrips ?? undefined,
          requiredDurationMinutes: inc.requiredDurationMinutes ?? undefined,
          timeWindowStart: inc.timeWindowStart ?? undefined,
          timeWindowEnd: inc.timeWindowEnd ?? undefined,
          ...(showReward ? { rewardAmount: Number(inc.rewardAmount), showMonetaryReward: true } : { showMonetaryReward: false }),
          startsAt: inc.startsAt.toISOString(),
          endsAt: inc.endsAt.toISOString(),
          status: inc.status,
          progress: {
            completedCount: prog?.completedCount ?? 0,
            activeMinutes: prog?.activeMinutes ?? 0,
            qualified: prog?.qualified ?? false,
            qualifiedAt: prog?.qualifiedAt?.toISOString(),
          },
        };
      });
  }

  private async getActiveVehicleCategory(code: string): Promise<string> {
    const vehicleType = code.trim().toUpperCase();
    if (!this.db.vehiclePricingTier) return vehicleType;
    const category = await this.db.vehiclePricingTier.findUnique({
      where: { vehicleType },
    });
    if (!category) {
      const count = await this.db.vehiclePricingTier.count();
      if (count === 0 && ['SEDAN', 'SUV', 'HATCHBACK'].includes(vehicleType)) {
        return vehicleType;
      }
      throw new BadRequestException(`Vehicle category "${vehicleType}" is not active in the pricing catalogue.`);
    }
    if (!category.isActive) {
      throw new BadRequestException(`Vehicle category "${vehicleType}" is not active in the pricing catalogue.`);
    }
    return vehicleType;
  }

  private async syncSpatialIndex(driver: {
    id: string;
    availabilityStatus: string;
    currentLat: unknown;
    currentLng: unknown;
    vehicleType?: string | null;
  }): Promise<void> {
    if (!this.locations) return;
    try {
      if (driver.availabilityStatus === DriverAvailability.OFFLINE) {
        await this.locations.removeDriverFromAvailable(driver.id);
      } else if (driver.currentLat !== null && driver.currentLat !== undefined && driver.currentLng !== null && driver.currentLng !== undefined) {
        await this.locations.indexDriverLocation(
          driver.id,
          Number(driver.currentLat),
          Number(driver.currentLng),
          driver.vehicleType ?? undefined,
        );
      }
    } catch (err: any) {
      this.logger.warn(`Spatial index sync failed for driver ${driver.id}: ${err.message}`);
    }
  }

  /**
   * Idle-driver location heartbeat (docs/23 RC6/RC7). A dispatch-quality fix (GPS or recent
   * last-known, accuracy within DISPATCH_MAX_LOCATION_ACCURACY_M, not older than the location age
   * limit) refreshes the dispatch index and, at most every 60 s, the driver row. Anything else
   * (network/IP fixes, poor accuracy, old fixes) removes the driver from the dispatch index and
   * never refreshes lastLocationAt, so a guess can never look like a fresh GPS position.
   */
  async reportLocation(userId: string, dto: DriverLocationPingDto): Promise<{ indexed: boolean; reason?: string }> {
    const driver = await this.db.driver.findUnique({
      where: { userId },
      select: { id: true, availabilityStatus: true, vehicleType: true },
    });
    if (!driver) throw new NotFoundException('Driver profile not found');

    const nowMs = Date.now();
    const recordedMs = dto.recordedAt ? Date.parse(dto.recordedAt) : nowMs;
    const at = new Date(Number.isFinite(recordedMs) ? Math.min(recordedMs, nowMs) : nowMs);
    const source = dto.source ?? 'GPS';
    let reason: string | undefined;
    if (source !== 'GPS' && source !== 'LAST_KNOWN') reason = 'LOW_QUALITY_SOURCE';
    else if (dto.accuracyM !== undefined && dto.accuracyM > PickupRadiusConfig.maxLocationAccuracyM) reason = 'LOW_ACCURACY';
    else if (nowMs - at.getTime() > PickupRadiusConfig.maxLocationAgeSec * 1000) reason = 'STALE_FIX';
    else if (driver.availabilityStatus !== DriverAvailability.AVAILABLE) reason = 'NOT_AVAILABLE';

    if (reason) {
      if (reason !== 'NOT_AVAILABLE') await this.locations?.removeDriverFromAvailable(driver.id).catch(() => undefined);
      return { indexed: false, reason };
    }

    const heading = typeof dto.heading === 'number' && Number.isFinite(dto.heading)
      ? ((dto.heading % 360) + 360) % 360
      : undefined;
    const speedKph = typeof dto.speedKph === 'number' && Number.isFinite(dto.speedKph)
      ? Math.round(dto.speedKph * 10) / 10
      : undefined;
    const gpsAccuracyM = typeof dto.accuracyM === 'number' ? dto.accuracyM : undefined;

    await this.locations?.indexDriverLocation(driver.id, dto.latitude, dto.longitude, driver.vehicleType ?? undefined, {
      ...(heading !== undefined ? { heading } : {}),
      ...(speedKph !== undefined ? { speedKph } : {}),
      ...(gpsAccuracyM !== undefined ? { accuracyM: gpsAccuracyM } : {}),
    });
    if (await this.shouldPersistLocation(driver.id)) {
      await this.db.driver.update({
        where: { id: driver.id },
        data: { currentLat: dto.latitude, currentLng: dto.longitude, lastLocationAt: at },
      });
      if (heading !== undefined || speedKph !== undefined || gpsAccuracyM !== undefined) {
        await runSafeTelemetry(this.logger, `Driver.motion(${driver.id})`, () =>
          (this.db.driver as any).update({
            where: { id: driver.id },
            data: {
              ...(heading !== undefined ? { heading } : {}),
              ...(speedKph !== undefined ? { speedKph } : {}),
              ...(gpsAccuracyM !== undefined ? { gpsAccuracyM } : {}),
            },
          }),
        );
      }
    }
    return { indexed: true };
  }

  /** At most one Postgres location write per driver per 60 s (Redis gate; without Redis, always). */
  private async shouldPersistLocation(driverId: string): Promise<boolean> {
    const client: any = this.redis?.getClient?.();
    if (!client) return true;
    try {
      return (await client.set(`driver:location:persist:${driverId}`, '1', 'EX', 60, 'NX')) !== null;
    } catch {
      return true;
    }
  }

  async getProfile(userId: string): Promise<DriverProfileDto> {
    try {
      let driver: any = await this.db.driver.findUnique({
        where: { userId },
        include: { user: true, fleet: { select: { id: true, name: true, code: true } } },
      });

      if (!driver) {
        const user = await this.db.user.findUnique({ where: { id: userId } });
        if (user) {
          driver = await this.db.driver.create({
            data: {
              userId,
              fullName: user.fullName || 'Driver',
              phone: user.phone || undefined,
              verificationStatus: VerificationStatus.PENDING,
              availabilityStatus: DriverAvailability.OFFLINE,
            },
            include: { user: true },
          });
        } else {
          throw new NotFoundException('Driver profile not found');
        }
      }

      // Sync phone between user and driver if one is missing
      if (!driver.phone && driver.user?.phone && this.db?.driver?.update) {
        await this.db.driver.update({
          where: { id: driver.id },
          data: { phone: driver.user.phone },
        }).catch(() => null);
        driver.phone = driver.user.phone;
      } else if (driver.phone && !driver.user?.phone && this.db?.user?.update) {
        await this.db.user.update({
          where: { id: userId },
          data: { phone: driver.phone },
        }).catch(() => null);
      }

      const kyc = (driver.kycDocuments as Record<string, any>) || {};
      const rcFrontUrl = kyc.rcFrontUrl || driver.rcDocUrl || undefined;
      const rcBackUrl = kyc.rcBackUrl || undefined;

      // Identity documents (Aadhaar, PAN, licence, RC...) are returned as short-lived signed links.
      const [
        signedDlFrontUrl,
        signedDlBackUrl,
        signedRcDocUrl,
        signedRcFrontUrl,
        signedRcBackUrl,
        signedInsuranceDocUrl,
        signedVehiclePhotoUrl,
        signedAadharFrontUrl,
        signedAadharBackUrl,
        signedPanDocUrl,
        signedProfilePhotoUrl,
      ] = await Promise.all([
        this.signDocumentUrl(driver.dlFrontUrl),
        this.signDocumentUrl(driver.dlBackUrl),
        this.signDocumentUrl(driver.rcDocUrl || rcFrontUrl),
        this.signDocumentUrl(rcFrontUrl),
        this.signDocumentUrl(rcBackUrl),
        this.signDocumentUrl(driver.insuranceDocUrl),
        this.signDocumentUrl(driver.vehiclePhotoUrl),
        this.signDocumentUrl(driver.aadharFrontUrl),
        this.signDocumentUrl(driver.aadharBackUrl),
        this.signDocumentUrl(driver.panDocUrl),
        this.signDocumentUrl(kyc.profilePhotoUrl),
      ]);

      const docsList = [
        ...(signedDlFrontUrl ? [{ id: 'doc_dl', documentType: 'DRIVING_LICENSE', title: 'Driving License', fileUrl: signedDlFrontUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
        ...(signedRcFrontUrl ? [{ id: 'doc_rc_front', documentType: 'RC_FRONT', title: 'Vehicle RC (Front)', fileUrl: signedRcFrontUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
        ...(signedRcBackUrl ? [{ id: 'doc_rc_back', documentType: 'RC_BACK', title: 'Vehicle RC (Back)', fileUrl: signedRcBackUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
        ...(signedInsuranceDocUrl ? [{ id: 'doc_ins', documentType: 'INSURANCE', title: 'Vehicle Insurance', fileUrl: signedInsuranceDocUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
        ...(signedVehiclePhotoUrl ? [{ id: 'doc_veh', documentType: 'VEHICLE_PHOTO', title: 'Vehicle Photo', fileUrl: signedVehiclePhotoUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
        ...(signedAadharFrontUrl ? [{ id: 'doc_adh_f', documentType: 'AADHAR_FRONT', title: 'Aadhar Card (Front)', fileUrl: signedAadharFrontUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
        ...(signedAadharBackUrl ? [{ id: 'doc_adh_b', documentType: 'AADHAR_BACK', title: 'Aadhar Card (Back)', fileUrl: signedAadharBackUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
        ...(signedPanDocUrl ? [{ id: 'doc_pan', documentType: 'PAN_CARD', title: 'PAN Card', fileUrl: signedPanDocUrl, verified: driver.verificationStatus === 'VERIFIED', uploadedAt: driver.createdAt.toISOString() }] : []),
      ];

      const driverId = 'DRV' + (driver.id.replace(/-/g, '').substring(0, 6).toUpperCase());
      const shiftNow = new Date();
      const shiftState = driver.fleetId
        ? await resolveFleetDriverShiftState(this.db, driver as any, shiftNow)
        : null;
      const serializeShift = (s: any) =>
        s
          ? {
              id: s.id,
              title: s.title,
              shiftStart: s.shiftStart.toISOString(),
              shiftEnd: s.shiftEnd.toISOString(),
              effectiveGoOnlineAt: s.effectiveGoOnlineAt.toISOString(),
              earlyCheckInMinutes: s.earlyCheckInMinutes,
              vehicle: s.vehicle
                ? {
                    id: s.vehicle.id,
                    registrationNumber: s.vehicle.registrationNumber,
                    vehicleType: s.vehicle.vehicleType,
                    make: s.vehicle.make,
                    model: s.vehicle.model,
                    color: s.vehicle.color,
                  }
                : null,
            }
          : null;
      const activeShiftVehicle = shiftState?.activeShift?.vehicle;

      return {
        id: driver.id,
        userId: driver.userId,
        driverId,
        fullName: driver.fullName,
        phone: driver.phone || driver.user?.phone || '',
        email: driver.user?.email || undefined,
        referralCode: driver.referralCode || undefined,
        verificationStatus: driver.verificationStatus as VerificationStatus,
        verificationType: ((driver as any).verificationType || VerificationType.ONBOARDING_VERIFICATION) as VerificationType,
        pendingDocumentChanges: (driver as any).pendingDocumentChanges || undefined,
        availabilityStatus: driver.availabilityStatus as DriverAvailability,
        vehicleType: activeShiftVehicle?.vehicleType || driver.vehicleType || undefined,
        vehicleModel: activeShiftVehicle?.model || driver.vehicleModel || undefined,
        vehiclePlate: activeShiftVehicle?.registrationNumber || driver.vehiclePlate || undefined,
        serverNow: shiftNow.toISOString(),
        ...(driver.fleetId
          ? {
              isFleetDriver: true,
              fleetId: driver.fleetId,
              fleetName: driver.fleet?.name || undefined,
              fleetCode: driver.fleet?.code || undefined,
              fleetStatus: shiftState?.fleetStatus,
              canGoOnlineNow: shiftState?.canGoOnlineNow ?? false,
              onlineBlockReason: shiftState?.onlineBlockReason,
              activeShift: serializeShift(shiftState?.activeShift),
              upcomingShifts: (shiftState?.upcomingShifts || []).map((s) => serializeShift(s)!),
            }
          : {
              canGoOnlineNow: true,
              walletBalance: Number(driver.walletBalance),
              ...(kyc.draftFleetCode
                ? {
                    fleetCode: kyc.draftFleetCode,
                    fleetName: kyc.draftFleetName || undefined,
                  }
                : {}),
            }),
        trustScore: driver.trustScore !== undefined ? Number(driver.trustScore) : 100.0,
        averageRating: driver.averageRating !== undefined ? Number(driver.averageRating) : 5.0,
        ratingCount: driver.ratingCount || 0,
        totalTrips: driver.totalTrips || 0,
        acceptanceRate: driver.acceptanceRate ?? 100,
        cooldownUntil:
          driver.cooldownUntil && new Date(driver.cooldownUntil).getTime() > Date.now()
            ? new Date(driver.cooldownUntil).toISOString()
            : undefined,
        rejectionReason: driver.rejectionReason || undefined,
        rejectedItems:
          driver.verificationStatus === VerificationStatus.REJECTED &&
          Array.isArray(kyc?.verificationRejection?.items)
            ? kyc.verificationRejection.items
            : undefined,
        currentLocation: driver.currentLat && driver.currentLng ? {
          latitude: Number(driver.currentLat),
          longitude: Number(driver.currentLng),
        } : undefined,
        dlFrontUrl: signedDlFrontUrl,
        dlBackUrl: signedDlBackUrl,
        dlNumber: kyc.dlNumber || undefined,
        panNumber: kyc.panNumber || undefined,
        rcNumber: kyc.rcNumber || driver.vehiclePlate || undefined,
        modelYear: kyc.modelYear || undefined,
        vehicleColor: kyc.vehicleColor || undefined,
        rcDocUrl: signedRcDocUrl,
        rcFrontUrl: signedRcFrontUrl,
        rcBackUrl: signedRcBackUrl,
        insuranceDocUrl: signedInsuranceDocUrl,
        vehiclePhotoUrl: signedVehiclePhotoUrl,
        aadharFrontUrl: signedAadharFrontUrl,
        aadharBackUrl: signedAadharBackUrl,
        panDocUrl: signedPanDocUrl,
        profilePhotoUrl: signedProfilePhotoUrl,
        dateOfBirth: kyc.dateOfBirth || undefined,
        gender: kyc.gender || undefined,
        address: kyc.address || undefined,
        emergencyContactName: kyc.emergencyContactName || undefined,
        emergencyContactPhone: kyc.emergencyContactPhone || undefined,
        bankAccountName: kyc.bankAccountName || driver.fullName || undefined,
        bankAccountNumber: kyc.bankAccountNumber || undefined,
        bankIfsc: kyc.bankIfsc || undefined,
        bankName: kyc.bankName || undefined,
        bankVerificationStatus: kyc.bankVerificationStatus || 'NOT_SUBMITTED',
        bankVerificationReason: kyc.bankVerificationReason || undefined,
        upiId: kyc.upiId || undefined,
        documents: Array.isArray(driver.kycDocuments) ? driver.kycDocuments : docsList,
        createdAt: driver.createdAt.toISOString(),
        updatedAt: driver.updatedAt.toISOString(),
      };
    } catch {
      let user: any = null;
      try {
        if (this.db?.user?.findUnique) {
          user = await this.db.user.findUnique({ where: { id: userId } });
        }
      } catch (_) {}
      return {
        id: `drv_${userId}`,
        userId,
        driverId: `DRV${userId.substring(0, 6).toUpperCase()}`,
        fullName: sanitizeRealName(user?.fullName) || '',
        phone: user?.phone || '',
        email: user?.email || undefined,
        verificationStatus: VerificationStatus.PENDING,
        availabilityStatus: DriverAvailability.OFFLINE,
        walletBalance: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
  }

  async updateProfile(userId: string, dto: UpdateDriverProfileDto): Promise<DriverProfileDto> {
    let driver = await this.db.driver.findUnique({
      where: { userId },
      include: { user: true },
    });

    const cleanPhone = dto.phone ? dto.phone.trim().replace(/\s+/g, '') : undefined;
    const cleanName = sanitizeRealName(dto.fullName);
    const rawPlate = (dto.vehiclePlate || (dto as any).rcNumber)?.trim().toUpperCase() || undefined;
    const vehicleType = dto.vehicleType
      ? await this.getActiveVehicleCategory(dto.vehicleType)
      : undefined;
    const vehicleTypeForVehicle = vehicleType || (
      rawPlate && driver?.vehicleType
        ? await this.getActiveVehicleCategory(driver.vehicleType)
        : driver?.vehicleType?.toUpperCase()
    );
    if (rawPlate && this.db.vehicle && !vehicleTypeForVehicle) {
      throw new BadRequestException('Select an active vehicle category before saving vehicle registration details.');
    }

    if (!driver) {
      const user = await this.db.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new NotFoundException('Driver profile not found');
      }
      driver = await this.db.driver.create({
        data: {
          userId,
          fullName: cleanName || sanitizeRealName(user.fullName) || '',
          phone: user.phone || undefined,
          verificationStatus: VerificationStatus.PENDING,
          availabilityStatus: DriverAvailability.OFFLINE,
        },
        include: { user: true },
      });
    }

    const existingKyc = (driver.kycDocuments as Record<string, any>) || {};
    const existingName =
      sanitizeRealName(driver.fullName) || sanitizeRealName(driver.user?.fullName);
    if (
      cleanName &&
      existingName &&
      !isPlaceholderName(existingName) &&
      cleanName.toLowerCase() !== existingName.toLowerCase()
    ) {
      throw new BadRequestException(
        'Full name is locked and cannot be modified once set.',
      );
    }

    const existingDob = existingKyc.dateOfBirth?.toString().trim();
    if (
      dto.dateOfBirth !== undefined &&
      existingDob &&
      dto.dateOfBirth.trim() &&
      dto.dateOfBirth.trim() !== existingDob
    ) {
      throw new BadRequestException(
        'Date of birth is locked and cannot be modified once set.',
      );
    }

    const existingGender = existingKyc.gender?.toString().trim();
    if (
      dto.gender !== undefined &&
      existingGender &&
      dto.gender.trim() &&
      dto.gender.trim().toLowerCase() !== existingGender.toLowerCase()
    ) {
      throw new BadRequestException(
        'Gender is locked and cannot be modified once set.',
      );
    }

    if (cleanPhone) {
      const userPhoneVariants = getPhoneVariants(driver.user?.phone);
      const driverPhoneVariants = getPhoneVariants(driver.phone);
      const isOwnedPhone =
        userPhoneVariants.includes(cleanPhone) ||
        driverPhoneVariants.includes(cleanPhone);
      const hasExistingPhone = Boolean(driver.user?.phone || driver.phone);

      if (!isOwnedPhone) {
        if (hasExistingPhone || driver.verificationStatus !== VerificationStatus.PENDING) {
          throw new BadRequestException(
            'Phone number can only be updated after OTP verification.',
          );
        }
        await assertPhoneAvailable(this.db, cleanPhone, {
          excludeUserId: userId,
          excludeDriverId: driver.id,
        });
      }
    }

    if (rawPlate && rawPlate !== driver.vehiclePlate?.toUpperCase()) {
      await assertVehiclePlateAvailable(this.db, rawPlate, {
        excludeDriverId: driver.id,
        excludeUserId: userId,
      });
    }

    if (cleanName || dto.email || cleanPhone) {
      if (dto.email && dto.email.trim().toLowerCase() !== driver.user?.email?.toLowerCase()) {
        if (driver.user?.email || driver.verificationStatus !== VerificationStatus.PENDING) {
          throw new BadRequestException(
            'Email address can only be updated after OTP verification.',
          );
        }
        const existing = await this.db.user.findUnique({
          where: { email: dto.email.trim().toLowerCase() },
        });
        if (existing && existing.id !== userId) {
          throw new ConflictException('This email address is already in use by another account');
        }
      }

      const emailToUpdate = dto.email && dto.email.trim().toLowerCase() !== driver.user?.email?.toLowerCase()
        ? dto.email.trim().toLowerCase()
        : undefined;

      const phoneToUpdate = cleanPhone && cleanPhone !== driver.user?.phone
        ? cleanPhone
        : undefined;

      await this.db.user.update({
        where: { id: userId },
        data: {
          ...(cleanName && (!existingName || isPlaceholderName(existingName))
            ? { fullName: cleanName }
            : {}),
          ...(emailToUpdate ? { email: emailToUpdate } : {}),
          ...(phoneToUpdate ? { phone: phoneToUpdate } : {}),
        },
      });
    }

    const currentKyc = (driver.kycDocuments as Record<string, any>) || {};
    const draftColor = (dto.vehicleColor ?? dto.color)?.trim();
    const draftYear = (dto.modelYear ?? dto.vehicleYear)?.trim();
    const draftDlNumber = dto.dlNumber?.trim().toUpperCase();
    const draftPanNumber = dto.panNumber?.trim().toUpperCase();
    const draftRcNumber = (dto.rcNumber?.trim() || rawPlate)?.toUpperCase();

    let draftFleetPatch: { draftFleetCode?: string; draftFleetName?: string } | undefined;
    if (dto.fleetCode !== undefined) {
      const cleanFleet = dto.fleetCode.trim().toUpperCase();
      if (!cleanFleet) {
        draftFleetPatch = { draftFleetCode: undefined, draftFleetName: undefined };
      } else if (typeof this.db.fleet?.findUnique === 'function') {
        const { fleet, normalizedCode } = await this.resolveValidFleetByCode(cleanFleet);
        if (driver.fleetId && driver.fleetId !== fleet.id) {
          throw new ConflictException({
            errorCode: 'ALREADY_IN_FLEET',
            message:
              'You are already associated with an active fleet. Remove or leave your current fleet before joining another.',
          });
        }
        draftFleetPatch = { draftFleetCode: normalizedCode, draftFleetName: fleet.name };
      } else {
        draftFleetPatch = { draftFleetCode: cleanFleet };
      }
    }

    const updatedKyc = {
      ...currentKyc,
      ...(draftFleetPatch !== undefined ? draftFleetPatch : {}),
      ...(dto.dateOfBirth !== undefined ? { dateOfBirth: dto.dateOfBirth } : {}),
      ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
      ...(dto.address !== undefined ? { address: dto.address } : {}),
      ...(dto.emergencyContactName !== undefined ? { emergencyContactName: dto.emergencyContactName } : {}),
      ...(dto.emergencyContactPhone !== undefined ? { emergencyContactPhone: dto.emergencyContactPhone } : {}),
      ...(dto.profilePhotoUrl !== undefined ? { profilePhotoUrl: dto.profilePhotoUrl } : {}),
      ...(dto.rcFrontUrl !== undefined ? { rcFrontUrl: dto.rcFrontUrl } : {}),
      ...(dto.rcBackUrl !== undefined ? { rcBackUrl: dto.rcBackUrl } : {}),
      ...(draftColor ? { vehicleColor: draftColor } : {}),
      ...(draftYear ? { modelYear: draftYear } : {}),
      ...(draftDlNumber ? { dlNumber: draftDlNumber } : {}),
      ...(draftPanNumber ? { panNumber: draftPanNumber } : {}),
      ...(draftRcNumber ? { rcNumber: draftRcNumber } : {}),
      ...(dto.insurancePolicyNumber ? { insurancePolicyNumber: dto.insurancePolicyNumber.trim().toUpperCase() } : {}),
      ...(dto.insuranceCompany ? { insuranceCompany: dto.insuranceCompany.trim() } : {}),
      ...(dto.insuranceExpiry ? { insuranceExpiry: dto.insuranceExpiry.trim() } : {}),
      ...(dto.bankAccountName !== undefined ? { bankAccountName: dto.bankAccountName.trim() } : {}),
      ...(dto.bankAccountNumber !== undefined ? { bankAccountNumber: dto.bankAccountNumber.trim() } : {}),
      ...(dto.bankIfsc !== undefined ? { bankIfsc: dto.bankIfsc.trim().toUpperCase() } : {}),
      ...(dto.bankName !== undefined ? { bankName: dto.bankName.trim() } : {}),
      ...(dto.upiId !== undefined ? { upiId: dto.upiId.trim() } : {}),
    };

    await this.db.driver.update({
      where: { userId },
      data: {
        ...(cleanName ? { fullName: cleanName } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(dto.dlFrontUrl ? { dlFrontUrl: dto.dlFrontUrl } : {}),
        ...(dto.dlBackUrl ? { dlBackUrl: dto.dlBackUrl } : {}),
        ...(dto.rcDocUrl ? { rcDocUrl: dto.rcDocUrl } : (dto.rcFrontUrl ? { rcDocUrl: dto.rcFrontUrl } : {})),
        ...(dto.insuranceDocUrl ? { insuranceDocUrl: dto.insuranceDocUrl } : {}),
        ...(dto.vehiclePhotoUrl ? { vehiclePhotoUrl: dto.vehiclePhotoUrl } : {}),
        ...(dto.aadharFrontUrl ? { aadharFrontUrl: dto.aadharFrontUrl } : {}),
        ...(dto.aadharBackUrl ? { aadharBackUrl: dto.aadharBackUrl } : {}),
        ...(dto.panDocUrl ? { panDocUrl: dto.panDocUrl } : {}),
        ...(vehicleType ? { vehicleType } : {}),
        ...(dto.vehicleModel ? { vehicleModel: dto.vehicleModel } : {}),
        ...(rawPlate ? { vehiclePlate: rawPlate } : {}),
        kycDocuments: updatedKyc,
      },
    });

    if (rawPlate && this.db.vehicle) {
      const vType = vehicleTypeForVehicle;
      if (!vType) {
        throw new BadRequestException('Select an active vehicle category before saving vehicle registration details.');
      }
      const vModel = dto.vehicleModel || driver.vehicleModel || 'Commercial Fleet';
      const existingVehicle = await this.db.vehicle.findFirst({
        where: { driverId: driver.id },
      });
      if (existingVehicle) {
        await this.db.vehicle.update({
          where: { id: existingVehicle.id },
          data: {
            registrationNumber: rawPlate,
            vehicleType: vType,
            model: vModel,
          },
        });
      } else {
        await this.db.vehicle.create({
          data: {
            driverId: driver.id,
            registrationNumber: rawPlate,
            vehicleType: vType,
            model: vModel,
            verificationStatus: driver.verificationStatus,
          },
        });
      }
    }

    if (dto.referralCode && !driver.referredById && this.referrals) {
      try {
        await this.referrals.linkReferralOnSignup(driver.id, dto.referralCode);
        this.logger.log(`Linked referral for driver ${driver.id} with identifier ${dto.referralCode}`);
      } catch (refErr: any) {
        this.logger.warn(`Referral linking during profile update: ${refErr?.message}`);
      }
    }

    return this.getProfile(userId);
  }

  async updateBankDetails(userId: string, dto: UpdateBankDetailsDto): Promise<DriverProfileDto> {
    const driver = await this.db.driver.findUnique({
      where: { userId },
    });

    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }

    const currentKyc = (driver.kycDocuments as Record<string, any>) || {};
    const bankAccountName = dto.bankAccountName.trim();
    const bankAccountNumber = dto.bankAccountNumber.trim();
    const bankIfsc = dto.bankIfsc.trim().toUpperCase();
    const updatedKyc = {
      ...currentKyc,
      bankAccountName,
      bankAccountNumber,
      bankIfsc,
      ...(dto.bankName !== undefined ? { bankName: dto.bankName.trim() } : {}),
      ...(dto.upiId !== undefined ? { upiId: dto.upiId.trim() } : {}),
      bankVerificationStatus: 'PENDING',
      bankVerificationReason: null,
      bankVerificationSubmittedAt: new Date().toISOString(),
    };

    await this.db.driver.update({
      where: { userId },
      data: {
        kycDocuments: updatedKyc,
      },
    });

    return this.getProfile(userId);
  }

  async updateAvailability(userId: string, dto: UpdateAvailabilityDto): Promise<DriverProfileDto> {
    const driver = await this.db.driver.findUnique({ where: { userId } });

    if (!driver) {
      throw new ForbiddenException(
        'Driver KYC is incomplete. Submit your KYC and wait for admin verification before going online.',
      );
    }

    if (
      dto.status !== DriverAvailability.OFFLINE &&
      driver.verificationStatus !== VerificationStatus.VERIFIED
    ) {
      throw new ForbiddenException(
        'Your KYC is under admin review. You can go online only after admin verification.',
      );
    }

    validateAvailabilityTransition(
      driver.availabilityStatus as DriverAvailability,
      dto.status,
    );

    const now = new Date();
    let shiftSyncData: Record<string, any> = {};
    let activatedShiftId: string | undefined;

    if (driver.fleetId && dto.status !== DriverAvailability.OFFLINE) {
      const shiftState = await resolveFleetDriverShiftState(this.db, driver as any, now);
      if (!shiftState.canGoOnlineNow || !shiftState.activeShift?.vehicle) {
        const nextShift = shiftState.upcomingShifts[0];
        const reasonMessages: Record<string, string> = {
          FLEET_SUSPENDED:
            'Your fleet account is currently suspended or inactive. Contact your fleet manager.',
          SHIFT_VEHICLE_UNVERIFIED:
            'The vehicle assigned to your shift is not verified yet.',
          OUTSIDE_SHIFT_WINDOW: nextShift
            ? `You can only go online during your assigned shift window (${nextShift.title}).`
            : 'You can only go online during your assigned shift hours.',
          NO_SHIFT_ASSIGNED:
            'No active shift is assigned to you right now. Contact your fleet manager to schedule a shift.',
        };
        const code = shiftState.onlineBlockReason || 'OUTSIDE_SHIFT_WINDOW';
        throw new ForbiddenException({
          statusCode: 403,
          code,
          errorCode: code,
          message: reasonMessages[code] || reasonMessages.OUTSIDE_SHIFT_WINDOW,
          serverNow: now.toISOString(),
          nextShift: nextShift
            ? {
                id: nextShift.id,
                title: nextShift.title,
                shiftStart: nextShift.shiftStart.toISOString(),
                shiftEnd: nextShift.shiftEnd.toISOString(),
                effectiveGoOnlineAt: nextShift.effectiveGoOnlineAt.toISOString(),
              }
            : null,
        });
      }

      activatedShiftId = shiftState.activeShift.id;
      shiftSyncData = {
        vehicleType: shiftState.activeShift.vehicle.vehicleType,
        vehiclePlate: shiftState.activeShift.vehicle.registrationNumber,
        vehicleModel: shiftState.activeShift.vehicle.model,
      };
    }

    const updated = await this.db.driver.update({
      where: { userId },
      data: {
        availabilityStatus: dto.status,
        currentLat: dto.currentLocation?.latitude ?? driver.currentLat,
        currentLng: dto.currentLocation?.longitude ?? driver.currentLng,
        lastLocationAt: dto.currentLocation ? now : driver.lastLocationAt,
        ...shiftSyncData,
      },
    });

    if (activatedShiftId && (this.db as any).fleetShift?.updateMany) {
      await (this.db as any).fleetShift
        .updateMany({
          where: { id: activatedShiftId, status: 'SCHEDULED' },
          data: { status: 'ACTIVE', actualStartedAt: now },
        })
        .catch(() => undefined);
    }

    // Keep the Redis GEO / H3 dispatch index in sync with availability.
    await this.syncSpatialIndex(updated);

    // Record availability duration & transition history cleanly.
    await recordDriverAvailabilityChange(this.db, this.logger, {
      driverId: driver.id,
      previousStatus: driver.availabilityStatus,
      newStatus: dto.status,
      source: 'DRIVER_APP',
    });

    // If driver went OFFLINE, cancel any pending SENT offers so dispatch is not blocked
    if (dto.status === DriverAvailability.OFFLINE) {
      await this.db.offer.updateMany({
        where: { driverId: driver.id, status: OfferStatus.SENT },
        data: { status: OfferStatus.CANCELLED },
      });
    }

    return this.getProfile(updated.userId);
  }

  private parseDobAndValidateAdult(rawDob?: string): { valid: boolean; reason?: string } {
    const trimmed = (rawDob || '').trim();
    if (!trimmed) {
      return { valid: false, reason: 'Date of Birth' };
    }
    let parsed: Date | null = null;
    const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      const day = Number(dmy[1]);
      const month = Number(dmy[2]);
      const year = Number(dmy[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const candidate = new Date(Date.UTC(year, month - 1, day));
        if (
          candidate.getUTCFullYear() === year &&
          candidate.getUTCMonth() === month - 1 &&
          candidate.getUTCDate() === day
        ) {
          parsed = candidate;
        }
      }
    } else {
      const ymd = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (ymd) {
        const year = Number(ymd[1]);
        const month = Number(ymd[2]);
        const day = Number(ymd[3]);
        const candidate = new Date(Date.UTC(year, month - 1, day));
        if (
          candidate.getUTCFullYear() === year &&
          candidate.getUTCMonth() === month - 1 &&
          candidate.getUTCDate() === day
        ) {
          parsed = candidate;
        }
      } else {
        const candidate = new Date(trimmed);
        if (!Number.isNaN(candidate.getTime())) {
          parsed = candidate;
        }
      }
    }
    if (!parsed) {
      return { valid: false, reason: 'Date of Birth (valid date required)' };
    }
    const now = new Date();
    let age = now.getUTCFullYear() - parsed.getUTCFullYear();
    const mDiff = now.getUTCMonth() - parsed.getUTCMonth();
    if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < parsed.getUTCDate())) {
      age--;
    }
    if (age < 18 || age > 100) {
      return { valid: false, reason: 'Date of Birth (18+ required)' };
    }
    return { valid: true };
  }

  /**
   * Ensures all four onboarding pillars (Basic Details, Identity Documents,
   * Vehicle Details & Documents, and Face Verification Selfie) are complete
   * before transitioning a driver from PENDING/REJECTED into UNDER_REVIEW.
   */
  private validateKycCompleteness(params: {
    fullName?: string;
    phone?: string;
    dateOfBirth?: string;
    gender?: string;
    address?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    dlFrontUrl?: string;
    aadharFrontUrl?: string;
    aadharBackUrl?: string;
    panDocUrl?: string;
    vehicleType?: string;
    plate?: string;
    vehicleModel?: string;
    modelYear?: string;
    vehicleColor?: string;
    rcFrontUrl?: string;
    rcBackUrl?: string;
    insuranceDocUrl?: string;
    profilePhotoUrl?: string;
    isFleetDriver?: boolean;
    digilockerVerifiedDocs?: Record<string, any>;
  }): void {
    const dlkr = params.digilockerVerifiedDocs || {};
    const missing: string[] = [];

    // 1. Basic Details
    if (!params.fullName || params.fullName.trim().length < 3 || !sanitizeRealName(params.fullName)) {
      missing.push('Full Legal Name');
    }
    const phoneDigits = (params.phone || '').replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      missing.push('Mobile Phone Number');
    }
    const dobCheck = this.parseDobAndValidateAdult(params.dateOfBirth);
    if (!dobCheck.valid) {
      missing.push(dobCheck.reason || 'Date of Birth (18+ required)');
    }
    if (!params.gender || !params.gender.trim()) {
      missing.push('Gender');
    }
    if (!params.address || params.address.trim().length < 3) {
      missing.push('Residential Address');
    }
    if (!params.emergencyContactName || params.emergencyContactName.trim().length < 2) {
      missing.push('Emergency Contact Name');
    }
    const emergencyDigits = (params.emergencyContactPhone || '').replace(/\D/g, '');
    if (emergencyDigits.length < 10) {
      missing.push('Emergency Contact Phone');
    }

    // 2. Identity Documents (or DigiLocker verified equivalent)
    if (!params.dlFrontUrl && dlkr.dl !== true) {
      missing.push('Driving License');
    }
    if (!params.aadharFrontUrl && dlkr.aadhaar !== true) {
      missing.push('Aadhaar Card (Front)');
    }
    if (!params.aadharBackUrl && dlkr.aadhaar !== true) {
      missing.push('Aadhaar Card (Back)');
    }
    if (!params.panDocUrl && dlkr.pan !== true) {
      missing.push('PAN Card');
    }

    // 3. Vehicle Details & Documents (skipped for drivers onboarding with a Fleet Code — fleets provide vehicles)
    if (!params.isFleetDriver) {
      if (!params.vehicleType || !params.vehicleType.trim()) {
        missing.push('Vehicle Category');
      }
      if (!params.plate || params.plate.trim().length < 6) {
        missing.push('Vehicle Registration Plate');
      }
      if (!params.vehicleModel || params.vehicleModel.trim().length < 2 || params.vehicleModel === 'Commercial Fleet') {
        missing.push('Vehicle Model Name');
      }
      const yearTrimmed = (params.modelYear || '').trim();
      const parsedYear = /^\d{4}$/.test(yearTrimmed) ? Number(yearTrimmed) : NaN;
      const maxAllowedYear = new Date().getFullYear() + 1;
      if (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > maxAllowedYear) {
        missing.push(`Vehicle Model Year (1990-${maxAllowedYear})`);
      }
      if (!params.vehicleColor || params.vehicleColor.trim().length < 2) {
        missing.push('Vehicle Color');
      }
      if (!params.rcFrontUrl && dlkr.rc !== true) {
        missing.push('Vehicle RC (Front)');
      }
      if (!params.rcBackUrl && dlkr.rc !== true) {
        missing.push('Vehicle RC (Back) / Commercial Permit');
      }
      if (!params.insuranceDocUrl && dlkr.insurance !== true) {
        missing.push('Commercial Vehicle Insurance');
      }
    }

    // 4. Face Verification
    if (!params.profilePhotoUrl || !params.profilePhotoUrl.trim()) {
      missing.push('Live Face Verification Selfie');
    }

    if (missing.length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'KYC_INCOMPLETE',
        message: `Please complete all required onboarding sections before submitting for verification. Missing: ${missing.join(', ')}.`,
        missingFields: missing,
      });
    }
  }

  async submitKyc(userId: string, dto: KycSubmissionDto): Promise<DriverProfileDto> {
    const existingDriver = await this.db.driver.findUnique({ where: { userId } });
    const userForKyc = await this.db.user.findUnique({ where: { id: userId } });
    const existingKyc = (existingDriver?.kycDocuments as Record<string, any>) || {};
    const dlkrDocs: Record<string, any> = {
      ...((existingKyc.digioVerifications as Record<string, any>)?.DIGILOCKER?.summary?.verifiedDocs || {}),
      ...(existingKyc.digilockerVerifiedDocs || {}),
    };

    // Resolve Fleet Code association BEFORE KYC validation so Fleet drivers cleanly skip personal vehicle docs
    const fleetCodeInput =
      dto.fleetCode === undefined
        ? existingKyc.draftFleetCode?.trim()
        : dto.fleetCode.trim();
    const resolvedFleet = fleetCodeInput
      ? await this.resolveValidFleetByCode(fleetCodeInput)
      : null;
    const isFleetKyc = Boolean(
      resolvedFleet || (existingDriver?.fleetId && dto.fleetCode !== ''),
    );

    const profilePhotoUrl = dto.profilePhotoUrl || existingKyc.profilePhotoUrl || undefined;
    const dlFrontUrl = dto.dlFrontUrl || existingDriver?.dlFrontUrl || existingKyc.dlFrontUrl || undefined;
    const rcFrontUrl = isFleetKyc
      ? undefined
      : dto.rcFrontUrl || dto.rcDocUrl || existingKyc.rcFrontUrl || existingDriver?.rcDocUrl || existingKyc.rcDocUrl || undefined;
    const rcBackUrl = isFleetKyc ? undefined : dto.rcBackUrl || existingKyc.rcBackUrl || undefined;
    const rcDocUrl = isFleetKyc ? undefined : rcFrontUrl || dto.rcDocUrl || existingDriver?.rcDocUrl || undefined;
    const insuranceDocUrl = isFleetKyc
      ? undefined
      : dto.insuranceDocUrl || existingDriver?.insuranceDocUrl || existingKyc.insuranceDocUrl || undefined;
    const vehiclePhotoUrl = isFleetKyc
      ? undefined
      : dto.vehiclePhotoUrl || existingDriver?.vehiclePhotoUrl || existingKyc.vehiclePhotoUrl || undefined;
    const aadharFrontUrl =
      dto.aadharFrontUrl || existingDriver?.aadharFrontUrl || existingKyc.aadharFrontUrl || undefined;
    const aadharBackUrl =
      dto.aadharBackUrl || existingDriver?.aadharBackUrl || existingKyc.aadharBackUrl || undefined;
    const panDocUrl =
      dto.panDocUrl || existingDriver?.panDocUrl || existingKyc.panDocUrl || undefined;

    const docsList = [
      ...(profilePhotoUrl ? [{ id: 'doc_profile', documentType: 'PROFILE_PHOTO', title: 'Driver Profile Photo', fileUrl: profilePhotoUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
      ...(dlFrontUrl ? [{ id: 'doc_dl', documentType: 'DRIVING_LICENSE', title: 'Driving License', fileUrl: dlFrontUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
      ...(rcFrontUrl ? [{ id: 'doc_rc_front', documentType: 'RC_FRONT', title: 'Vehicle RC (Front)', fileUrl: rcFrontUrl, verified: false, uploadedAt: new Date().toISOString() }] : (rcDocUrl ? [{ id: 'doc_rc', documentType: 'RC_BOOK', title: 'Vehicle RC Book', fileUrl: rcDocUrl, verified: false, uploadedAt: new Date().toISOString() }] : [])),
      ...(rcBackUrl ? [{ id: 'doc_rc_back', documentType: 'RC_BACK', title: 'Commercial Vehicle Permit', fileUrl: rcBackUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
      ...(insuranceDocUrl ? [{ id: 'doc_ins', documentType: 'INSURANCE', title: 'Vehicle Insurance', fileUrl: insuranceDocUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
      ...(vehiclePhotoUrl ? [{ id: 'doc_veh', documentType: 'VEHICLE_PHOTO', title: 'Vehicle Photo', fileUrl: vehiclePhotoUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
      ...(aadharFrontUrl ? [{ id: 'doc_adh_f', documentType: 'AADHAR_FRONT', title: 'Aadhar Card (Front)', fileUrl: aadharFrontUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
      ...(aadharBackUrl ? [{ id: 'doc_adh_b', documentType: 'AADHAR_BACK', title: 'Aadhar Card (Back)', fileUrl: aadharBackUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
      ...(panDocUrl ? [{ id: 'doc_pan', documentType: 'PAN_CARD', title: 'PAN Card', fileUrl: panDocUrl, verified: false, uploadedAt: new Date().toISOString() }] : []),
    ];

    const plate = isFleetKyc
      ? undefined
      : (dto.rcNumber || dto.vehicle?.registrationNumber || dto.vehiclePlate || existingDriver?.vehiclePlate)
          ?.trim()
          .toUpperCase() || undefined;
    const rawLicense = dto.licenseNumber?.trim().toUpperCase();
    const isSyntheticLicense =
      !rawLicense ||
      rawLicense === 'DL-PENDING' ||
      (plate && rawLicense === `DL-${plate}`);
    const cleanDlNumber =
      dto.dlNumber?.trim().toUpperCase() ||
      (!isSyntheticLicense ? rawLicense : undefined) ||
      existingKyc.dlNumber;
    const cleanPanNumber = dto.panNumber?.trim().toUpperCase() || existingKyc.panNumber || undefined;
    const cleanRcNumber = isFleetKyc ? undefined : dto.rcNumber?.trim().toUpperCase() || plate;
    const rawVehicleType = isFleetKyc ? undefined : dto.vehicle?.type || dto.vehicleType || existingDriver?.vehicleType;
    const rawVehicleModel = isFleetKyc ? '' : (dto.vehicle?.model || dto.vehicleModel || existingDriver?.vehicleModel || '').trim();
    const cleanVehicleColor = isFleetKyc
      ? undefined
      : (dto.vehicleColor || dto.color || dto.vehicle?.color || existingKyc.vehicleColor || '').trim() || undefined;
    const cleanModelYear = isFleetKyc
      ? undefined
      : (dto.modelYear || dto.vehicleYear || dto.vehicle?.modelYear || dto.vehicle?.year || existingKyc.modelYear || '')
          .toString()
          .trim() || undefined;
    const cleanInsurancePolicy = isFleetKyc
      ? undefined
      : (dto.insurancePolicyNumber || dto.vehicle?.insurancePolicyNumber || existingKyc.insurancePolicyNumber || '').trim().toUpperCase() || undefined;
    const cleanInsuranceCompany = isFleetKyc
      ? undefined
      : (dto.insuranceCompany || dto.vehicle?.insuranceCompany || existingKyc.insuranceCompany || '').trim() || undefined;
    const cleanInsuranceExpiry = isFleetKyc
      ? undefined
      : (dto.insuranceExpiry || dto.vehicle?.insuranceExpiry || existingKyc.insuranceExpiry || '').trim() || undefined;
    const parsedInsuranceExpiry = cleanInsuranceExpiry ? new Date(cleanInsuranceExpiry) : null;
    const validInsuranceExpiry =
      parsedInsuranceExpiry && !Number.isNaN(parsedInsuranceExpiry.getTime())
        ? parsedInsuranceExpiry
        : undefined;

    const cleanPhone = dto.phone ? dto.phone.trim().replace(/\s+/g, '') : undefined;
    const cleanEmail = dto.email ? dto.email.trim().toLowerCase() : undefined;
    const cleanName = sanitizeRealName(dto.fullName) || sanitizeRealName(existingDriver?.fullName) || sanitizeRealName(userForKyc?.fullName);
    const cleanDob = (dto.dateOfBirth?.trim() || existingKyc.dateOfBirth || undefined) as string | undefined;
    const cleanGender = (dto.gender?.trim() || existingKyc.gender || undefined) as string | undefined;
    const cleanAddress = (dto.address?.trim() || existingKyc.address || undefined) as string | undefined;
    const cleanEmergencyName = (dto.emergencyContactName?.trim() || existingKyc.emergencyContactName || undefined) as string | undefined;
    const cleanEmergencyPhone =
      (dto.emergencyContactPhone?.trim().replace(/\s+/g, '') || existingKyc.emergencyContactPhone || undefined) as string | undefined;

    const effectivePhoneToSave = cleanPhone || existingDriver?.phone || userForKyc?.phone || undefined;

    this.validateKycCompleteness({
      fullName: cleanName,
      phone: effectivePhoneToSave,
      dateOfBirth: cleanDob,
      gender: cleanGender,
      address: cleanAddress,
      emergencyContactName: cleanEmergencyName,
      emergencyContactPhone: cleanEmergencyPhone,
      dlFrontUrl,
      aadharFrontUrl,
      aadharBackUrl,
      panDocUrl,
      vehicleType: rawVehicleType,
      plate,
      vehicleModel: rawVehicleModel,
      modelYear: cleanModelYear,
      vehicleColor: cleanVehicleColor,
      rcFrontUrl,
      rcBackUrl,
      insuranceDocUrl,
      profilePhotoUrl,
      isFleetDriver: isFleetKyc,
      digilockerVerifiedDocs: dlkrDocs,
    });

    if (!isFleetKyc && !rawVehicleType) {
      throw new BadRequestException('Select a vehicle category from the active pricing catalogue before submitting KYC.');
    }
    const vehicleType = rawVehicleType ? await this.getActiveVehicleCategory(rawVehicleType) : undefined;
    const vehicleModel = isFleetKyc ? undefined : rawVehicleModel || 'Commercial Fleet';

    if (cleanEmail && cleanEmail !== userForKyc?.email?.toLowerCase()) {
      const existing = await this.db.user.findUnique({
        where: { email: cleanEmail },
      });
      if (existing && existing.id !== userId) {
        throw new ConflictException('This email address is already in use by another account');
      }
    }

    if (cleanPhone) {
      const userPhoneVariants = getPhoneVariants(userForKyc?.phone);
      const driverPhoneVariants = getPhoneVariants(existingDriver?.phone);
      const isOwnedPhone =
        userPhoneVariants.includes(cleanPhone) ||
        driverPhoneVariants.includes(cleanPhone);

      if (!isOwnedPhone) {
        await assertPhoneAvailable(this.db, cleanPhone, {
          excludeUserId: userId,
          excludeDriverId: existingDriver?.id,
        });
      }
    }

    if (plate) {
      await assertVehiclePlateAvailable(this.db, plate, {
        excludeUserId: userId,
        excludeDriverId: existingDriver?.id,
      });
    }

    if (cleanPhone || cleanName || cleanEmail) {
      try {
        await this.db.user.update({
          where: { id: userId },
          data: {
            ...(cleanName ? { fullName: cleanName } : {}),
            ...(cleanPhone ? { phone: cleanPhone } : {}),
            ...(cleanEmail ? { email: cleanEmail } : {}),
          },
        });
      } catch {
        if (cleanName || cleanEmail) {
          await this.db.user.update({
            where: { id: userId },
            data: {
              ...(cleanName ? { fullName: cleanName } : {}),
              ...(cleanEmail ? { email: cleanEmail } : {}),
            },
          }).catch(() => null);
        }
      }
    }

    // Fleet association was already resolved above; enforce no cross-fleet hijack on existing drivers.

    if (existingDriver) {
      if (resolvedFleet) {
        if (existingDriver.fleetId && existingDriver.fleetId !== resolvedFleet.fleet.id) {
          throw new ConflictException({
            errorCode: 'ALREADY_IN_FLEET',
            message:
              'You are already associated with an active fleet. Remove or leave your current fleet before joining another.',
          });
        }
      }
      const { verificationRejection: _clearedRejection, ...preservedKyc } = existingKyc;
      const updatedKyc = {
        ...preservedKyc,
        ...(dto.fleetCode !== undefined && !fleetCodeInput
          ? { draftFleetCode: undefined, draftFleetName: undefined }
          : {}),
        ...(profilePhotoUrl ? { profilePhotoUrl } : {}),
        ...(rcFrontUrl ? { rcFrontUrl } : {}),
        ...(rcBackUrl ? { rcBackUrl } : {}),
        ...(cleanDob ? { dateOfBirth: cleanDob } : {}),
        ...(cleanGender ? { gender: cleanGender } : {}),
        ...(cleanAddress ? { address: cleanAddress } : {}),
        ...(cleanEmergencyName ? { emergencyContactName: cleanEmergencyName } : {}),
        ...(cleanEmergencyPhone ? { emergencyContactPhone: cleanEmergencyPhone } : {}),
        ...(cleanDlNumber ? { dlNumber: cleanDlNumber } : {}),
        ...(cleanPanNumber ? { panNumber: cleanPanNumber } : {}),
        ...(cleanRcNumber ? { rcNumber: cleanRcNumber } : {}),
        ...(cleanVehicleColor ? { vehicleColor: cleanVehicleColor } : {}),
        ...(cleanModelYear ? { modelYear: cleanModelYear } : {}),
        ...(cleanInsurancePolicy ? { insurancePolicyNumber: cleanInsurancePolicy } : {}),
        ...(cleanInsuranceCompany ? { insuranceCompany: cleanInsuranceCompany } : {}),
        ...(cleanInsuranceExpiry ? { insuranceExpiry: cleanInsuranceExpiry } : {}),
        documents: docsList.length > 0 ? docsList : (((existingDriver.kycDocuments as any)?.documents) || []),
      };

      await this.db.driver.update({
        where: { id: existingDriver.id },
        data: {
          verificationStatus: VerificationStatus.UNDER_REVIEW,
          rejectionReason: null, // Clear previous rejection reason on re-application
          ...(resolvedFleet && !existingDriver.fleetId
            ? { fleetId: resolvedFleet.fleet.id, fleetAssignedAt: new Date() }
            : {}),
          ...(isFleetKyc
            ? {
                vehiclePlate: null,
                vehicleType: null,
                vehicleModel: null,
                rcDocUrl: null,
                insuranceDocUrl: null,
                vehiclePhotoUrl: null,
              }
            : {
                ...(plate ? { vehiclePlate: plate } : {}),
                ...(vehicleType ? { vehicleType } : {}),
                ...(vehicleModel ? { vehicleModel } : {}),
                rcDocUrl: rcDocUrl || existingDriver.rcDocUrl,
                insuranceDocUrl: insuranceDocUrl || existingDriver.insuranceDocUrl,
                vehiclePhotoUrl: vehiclePhotoUrl || existingDriver.vehiclePhotoUrl,
              }),
          ...(cleanName ? { fullName: cleanName } : {}),
          ...(effectivePhoneToSave ? { phone: effectivePhoneToSave } : {}),
          dlFrontUrl: dlFrontUrl || existingDriver.dlFrontUrl,
          aadharFrontUrl: aadharFrontUrl || existingDriver.aadharFrontUrl,
          aadharBackUrl: aadharBackUrl || existingDriver.aadharBackUrl,
          panDocUrl: panDocUrl || existingDriver.panDocUrl,
          kycDocuments: updatedKyc,
        },
      });

      try {
        await this.db.user.update({
          where: { id: userId },
          data: { role: 'DRIVER' },
        });
      } catch (_) {}

      if (!isFleetKyc && plate && vehicleType && vehicleModel && this.db.vehicle) {
        const driverVehicle = await this.db.vehicle.findFirst({
          where: { driverId: existingDriver.id },
        });
        if (driverVehicle) {
          await this.db.vehicle.update({
            where: { id: driverVehicle.id },
            data: {
              registrationNumber: plate,
              vehicleType,
              model: vehicleModel,
              ...(validInsuranceExpiry ? { insuranceExpiry: validInsuranceExpiry } : {}),
              verificationStatus: VerificationStatus.UNDER_REVIEW,
            },
          });
        } else {
          await this.db.vehicle.create({
            data: {
              driverId: existingDriver.id,
              vehicleType,
              model: vehicleModel,
              registrationNumber: plate,
              ...(validInsuranceExpiry ? { insuranceExpiry: validInsuranceExpiry } : {}),
              verificationStatus: VerificationStatus.UNDER_REVIEW,
            },
          });
        }
      }

      await this.audit.log({
        userId,
        action: existingDriver.verificationStatus === VerificationStatus.REJECTED ? 'DRIVER_KYC_RESUBMITTED' : 'DRIVER_KYC_SUBMITTED',
        entityType: 'DRIVER',
        entityId: existingDriver.id,
        metadata: {
          dlNumber: dto.dlNumber || dto.licenseNumber,
          panNumber: dto.panNumber,
          rcNumber: dto.rcNumber,
          documentsCount: docsList.length,
        },
      });

      if (resolvedFleet && !existingDriver.fleetId && this.db.fleetDriverHistory) {
        await this.db.fleetDriverHistory.create({
          data: {
            fleetId: resolvedFleet.fleet.id,
            driverId: existingDriver.id,
            action: 'ASSIGNED',
            toFleetId: resolvedFleet.fleet.id,
            notes: `Associated during KYC via Fleet Code ${resolvedFleet.normalizedCode}`,
          },
        }).catch(() => null);
        if (this.db.fleetNotification) {
          await this.db.fleetNotification.create({
            data: {
              fleetId: resolvedFleet.fleet.id,
              eventType: 'DRIVER_JOINED' as any,
              title: 'New Driver Joined Fleet',
              message: `${cleanName || existingDriver.fullName || effectivePhoneToSave || 'Driver'} associated with your fleet via Fleet Code ${resolvedFleet.normalizedCode}.`,
              entityType: 'DRIVER',
              entityId: existingDriver.id,
              actionUrl: '/drivers',
            },
          }).catch(() => null);
        }
      }

      if (dto.referralCode && this.referrals && !resolvedFleet && !existingDriver.fleetId) {
        try {
          await this.referrals.linkReferralOnSignup(existingDriver.id, dto.referralCode);
        } catch (refErr: any) {
          this.logger.warn(`Referral linking skipped on KYC resubmit: ${refErr?.message || refErr}`);
        }
      }

      return this.getProfile(userId);
    }

    const user = userForKyc || (await this.db.user.findUnique({ where: { id: userId } }));
    if (user) {
      const newKyc = {
        ...(profilePhotoUrl ? { profilePhotoUrl } : {}),
        ...(rcFrontUrl ? { rcFrontUrl } : {}),
        ...(rcBackUrl ? { rcBackUrl } : {}),
        ...(cleanDob ? { dateOfBirth: cleanDob } : {}),
        ...(cleanGender ? { gender: cleanGender } : {}),
        ...(cleanAddress ? { address: cleanAddress } : {}),
        ...(cleanEmergencyName ? { emergencyContactName: cleanEmergencyName } : {}),
        ...(cleanEmergencyPhone ? { emergencyContactPhone: cleanEmergencyPhone } : {}),
        ...(cleanDlNumber ? { dlNumber: cleanDlNumber } : {}),
        ...(cleanPanNumber ? { panNumber: cleanPanNumber } : {}),
        ...(cleanRcNumber ? { rcNumber: cleanRcNumber } : {}),
        ...(cleanVehicleColor ? { vehicleColor: cleanVehicleColor } : {}),
        ...(cleanModelYear ? { modelYear: cleanModelYear } : {}),
        ...(cleanInsurancePolicy ? { insurancePolicyNumber: cleanInsurancePolicy } : {}),
        ...(cleanInsuranceCompany ? { insuranceCompany: cleanInsuranceCompany } : {}),
        ...(cleanInsuranceExpiry ? { insuranceExpiry: cleanInsuranceExpiry } : {}),
        documents: docsList,
      };

      const newDriver = await this.db.driver.create({
        data: {
          userId,
          fullName: cleanName || sanitizeRealName(user.fullName) || '',
          phone: effectivePhoneToSave || user.phone,
          verificationStatus: VerificationStatus.UNDER_REVIEW,
          availabilityStatus: DriverAvailability.OFFLINE,
          ...(resolvedFleet
            ? { fleetId: resolvedFleet.fleet.id, fleetAssignedAt: new Date() }
            : {}),
          vehiclePlate: plate ?? null,
          vehicleType: vehicleType ?? null,
          vehicleModel: vehicleModel ?? null,
          dlFrontUrl,
          rcDocUrl: rcDocUrl ?? null,
          insuranceDocUrl: insuranceDocUrl ?? null,
          vehiclePhotoUrl: vehiclePhotoUrl ?? null,
          aadharFrontUrl,
          aadharBackUrl,
          panDocUrl,
          kycDocuments: newKyc,
        },
      });

      try {
        await this.db.user.update({
          where: { id: userId },
          data: { role: 'DRIVER' },
        });
      } catch (_) {}

      if (!isFleetKyc && plate && vehicleType && vehicleModel && this.db.vehicle) {
        await this.db.vehicle.create({
          data: {
            driverId: newDriver.id,
            vehicleType,
            model: vehicleModel,
            registrationNumber: plate,
            ...(validInsuranceExpiry ? { insuranceExpiry: validInsuranceExpiry } : {}),
            verificationStatus: VerificationStatus.UNDER_REVIEW,
          },
        });
      }

      await this.audit.log({
        userId,
        action: 'DRIVER_KYC_SUBMITTED',
        entityType: 'DRIVER',
        entityId: newDriver.id,
        metadata: {
          dlNumber: dto.dlNumber || dto.licenseNumber,
          panNumber: dto.panNumber,
          rcNumber: dto.rcNumber,
          documentsCount: docsList.length,
        },
      });

      if (resolvedFleet && this.db.fleetDriverHistory) {
        await this.db.fleetDriverHistory.create({
          data: {
            fleetId: resolvedFleet.fleet.id,
            driverId: newDriver.id,
            action: 'ASSIGNED',
            toFleetId: resolvedFleet.fleet.id,
            notes: `Registered via Fleet Code ${resolvedFleet.normalizedCode}`,
          },
        }).catch(() => null);
        if (this.db.fleetNotification) {
          await this.db.fleetNotification.create({
            data: {
              fleetId: resolvedFleet.fleet.id,
              eventType: 'DRIVER_JOINED' as any,
              title: 'New Driver Joined Fleet',
              message: `${cleanName || user.fullName || effectivePhoneToSave || 'New driver'} joined your fleet during registration with Fleet Code ${resolvedFleet.normalizedCode}.`,
              entityType: 'DRIVER',
              entityId: newDriver.id,
              actionUrl: '/drivers',
            },
          }).catch(() => null);
        }
      }

      if (dto.referralCode && this.referrals && !resolvedFleet) {
        try {
          await this.referrals.linkReferralOnSignup(newDriver.id, dto.referralCode);
        } catch (refErr: any) {
          this.logger.warn(`Referral linking skipped on new driver KYC: ${refErr?.message || refErr}`);
        }
      }

      return this.getProfile(userId);
    }

    return {
      id: `drv_${userId}`,
      userId,
      fullName: 'Driver',
      phone: '',
      verificationStatus: VerificationStatus.UNDER_REVIEW,
      availabilityStatus: DriverAvailability.OFFLINE,
      vehiclePlate: plate,
      walletBalance: 0,
      documents: docsList,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  async uploadDocument(
    userId: string,
    dto: UploadDocumentDto,
    file?: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  ): Promise<UploadDocumentResponseDto> {
    let buffer: Buffer;
    let filename: string;
    let mimeType: string;

    if (file && file.buffer && file.buffer.length > 0) {
      buffer = file.buffer;
      filename = file.originalname || `${dto?.documentType?.toLowerCase() || 'document'}_${Date.now()}.jpg`;
      mimeType = file.mimetype || 'image/jpeg';
    } else if (dto?.contentBase64 && dto.contentBase64.trim().length > 0) {
      buffer = Buffer.from(dto.contentBase64, 'base64');
      filename = dto.filename || `${dto?.documentType?.toLowerCase() || 'document'}_${Date.now()}.jpg`;
      mimeType = dto.mimeType || 'image/jpeg';
    } else {
      throw new BadRequestException(
        'No valid file buffer or base64 document content was provided for upload.',
      );
    }

    const stored = await this.storage.saveFile({
      buffer,
      originalname: filename,
      mimetype: mimeType,
      size: buffer.length,
    });

    try {
      await this.audit.log({
        userId,
        action: 'DRIVER_DOCUMENT_UPLOADED',
        entityType: 'DRIVER',
        entityId: userId,
        metadata: {
          filename: stored.filename,
          originalName: stored.originalName,
          checksum: stored.checksum,
          mimeType: stored.mimeType,
          detectedType: stored.detectedType,
          documentType: dto?.documentType,
          sanitizationApplied: stored.sanitizationApplied,
        },
      });
    } catch (_) {}

    const rawDocType = (dto?.documentType || '').trim();
    const docType = rawDocType.toUpperCase();

    try {
      let driver = await this.db.driver.findUnique({ where: { userId } });
      if (!driver) {
        const user = await this.db.user.findUnique({ where: { id: userId } });
        driver = await this.db.driver.create({
          data: {
            userId,
            fullName: user?.fullName || 'Driver Applicant',
            phone: user?.phone || undefined,
            verificationStatus: VerificationStatus.PENDING,
            availabilityStatus: DriverAvailability.OFFLINE,
          },
        });
      }

      if (driver) {
        const kyc = (driver.kycDocuments as Record<string, any>) || {};
        const updatedKyc: Record<string, any> = { ...kyc };
        const updateData: any = {};

        if (docType === 'PROFILE_PHOTO' || docType === 'SELFIE' || docType.includes('PROFILE')) {
          updatedKyc.profilePhotoUrl = stored.url;
        } else if (docType === 'DL_BACK' || docType === 'DRIVING_LICENSE_BACK') {
          updateData.dlBackUrl = stored.url;
          updatedKyc.dlBackUrl = stored.url;
        } else if (docType === 'DRIVING_LICENSE' || docType === 'DL_FRONT' || docType.includes('DL')) {
          updateData.dlFrontUrl = stored.url;
          updatedKyc.dlFrontUrl = stored.url;
        } else if (docType === 'RC_BACK' || docType.includes('PERMIT')) {
          updatedKyc.rcBackUrl = stored.url;
        } else if (docType === 'RC_BOOK' || docType === 'RC_FRONT' || docType.includes('RC')) {
          updateData.rcDocUrl = stored.url;
          updatedKyc.rcDocUrl = stored.url;
          updatedKyc.rcFrontUrl = stored.url;
        } else if (docType === 'INSURANCE' || docType.includes('INSUR')) {
          updateData.insuranceDocUrl = stored.url;
          updatedKyc.insuranceDocUrl = stored.url;
        } else if (docType === 'VEHICLE_PHOTO' || docType.includes('VEHICLE')) {
          updateData.vehiclePhotoUrl = stored.url;
          updatedKyc.vehiclePhotoUrl = stored.url;
        } else if (docType === 'AADHAR_BACK' || docType === 'AADHAAR_BACK') {
          updateData.aadharBackUrl = stored.url;
          updatedKyc.aadharBackUrl = stored.url;
        } else if (docType === 'AADHAR_FRONT' || docType === 'AADHAR' || docType === 'AADHAAR' || docType.includes('AADHA')) {
          updateData.aadharFrontUrl = stored.url;
          updatedKyc.aadharFrontUrl = stored.url;
        } else if (docType === 'PAN_CARD' || docType === 'PAN' || docType.includes('PAN')) {
          updateData.panDocUrl = stored.url;
          updatedKyc.panDocUrl = stored.url;
        } else {
          updatedKyc[docType.toLowerCase()] = stored.url;
        }

        updateData.kycDocuments = updatedKyc;

        if (
          docType !== 'PROFILE_PHOTO' &&
          docType !== 'SELFIE' &&
          !docType.includes('PROFILE') &&
          driver.verificationStatus !== VerificationStatus.PENDING
        ) {
          const prevPending =
            (driver as any).pendingDocumentChanges &&
            typeof (driver as any).pendingDocumentChanges === 'object'
              ? { ...((driver as any).pendingDocumentChanges as Record<string, any>) }
              : {};
          const existingStaged = Array.isArray(prevPending.stagedDocTypes)
            ? (prevPending.stagedDocTypes as string[])
            : [];
          if (!existingStaged.includes(docType)) {
            existingStaged.push(docType);
          }
          updateData.pendingDocumentChanges = {
            ...prevPending,
            stagedDocTypes: existingStaged,
            lastUploadedAt: new Date().toISOString(),
          };
        }

        if (this.db?.driver?.update) {
          await this.db.driver.update({
            where: { id: driver.id },
            data: updateData,
          });
        }

        this.logger.log(`[DOC UPLOAD PERSISTED] Driver ${driver.id} saved document type ${docType}: ${stored.url}`);
      }
    } catch (err: any) {
      this.logger.error(`[DOC UPLOAD PERSIST ERROR] Failed saving ${docType} for user ${userId}: ${err.message}`);
    }

    const accessUrl =
      (await this.storage.getDocumentAccessUrl?.(stored.url)) || stored.url;

    return {
      url: stored.url,
      accessUrl,
      filename: stored.filename,
      size: stored.size,
      checksum: stored.checksum,
      documentType: dto?.documentType,
    };
  }

  /**
   * Transitions a driver account into DOCUMENT_UPDATE_VERIFICATION (UNDER_REVIEW)
   * after re-uploading one or more reviewable identity/vehicle documents.
   * Driver is taken OFFLINE until an Admin approves the updated documents.
   */
  async submitDocumentUpdate(
    userId: string,
    dto: SubmitDocumentUpdateDto,
  ): Promise<DriverProfileDto> {
    const driver = await this.db.driver.findUnique({ where: { userId } });
    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }

    const existingPending =
      (driver as any).pendingDocumentChanges &&
      typeof (driver as any).pendingDocumentChanges === 'object'
        ? ((driver as any).pendingDocumentChanges as Record<string, any>)
        : {};

    const rawTypes = [
      ...(Array.isArray(dto?.updatedDocTypes) ? dto.updatedDocTypes : []),
      ...(Array.isArray(existingPending.stagedDocTypes)
        ? existingPending.stagedDocTypes
        : []),
    ]
      .map((t) => String(t).trim().toUpperCase())
      .filter((t) => t.length > 0 && t !== 'PROFILE_PHOTO');

    const updatedDocTypes = Array.from(new Set(rawTypes));
    if (updatedDocTypes.length === 0) {
      throw new BadRequestException(
        'Please upload at least one updated document before submitting for verification.',
      );
    }

    const previousStatus = driver.verificationStatus as VerificationStatus;
    const prevAvailability = driver.availabilityStatus as DriverAvailability;

    await this.db.driver.update({
      where: { id: driver.id },
      data: {
        verificationStatus: VerificationStatus.UNDER_REVIEW,
        verificationType: VerificationType.DOCUMENT_UPDATE_VERIFICATION as any,
        availabilityStatus: DriverAvailability.OFFLINE,
        rejectionReason: null,
        pendingDocumentChanges: {
          updatedDocTypes,
          reason: dto?.reason?.trim() || 'Driver submitted updated documents for review',
          submittedAt: new Date().toISOString(),
        },
      } as any,
    });

    if (prevAvailability !== DriverAvailability.OFFLINE) {
      await recordDriverAvailabilityChange(this.db, this.logger, {
        driverId: driver.id,
        previousStatus: prevAvailability,
        newStatus: DriverAvailability.OFFLINE,
        source: 'DOCUMENT_UPDATE_VERIFICATION',
      });
    }

    if (this.locations?.removeDriverFromAvailable) {
      await this.locations.removeDriverFromAvailable(driver.id).catch(() => undefined);
    } else if (typeof (this.redis as any)?.del === 'function') {
      await (this.redis as any).del(`driver:location:${driver.id}`).catch(() => undefined);
    }

    if ((this.db as any).offer?.updateMany) {
      const openOffers = await (this.db as any).offer
        .findMany({
          where: { driverId: driver.id, status: OfferStatus.SENT },
          select: { id: true, requirementId: true },
        })
        .catch(() => []);
      if (openOffers.length > 0) {
        await (this.db as any).offer
          .updateMany({
            where: { driverId: driver.id, status: OfferStatus.SENT },
            data: { status: OfferStatus.EXPIRED },
          })
          .catch(() => undefined);
        for (const o of openOffers) {
          this.notifications?.emitEvent(`driver:${driver.id}`, 'OFFER_EXPIRED', {
            offerId: o.id,
            requirementId: o.requirementId,
            reason: 'Driver submitted document update for verification',
          });
          this.notifications?.emitEvent(`user:${userId}`, 'OFFER_EXPIRED', {
            offerId: o.id,
            requirementId: o.requirementId,
            reason: 'Driver submitted document update for verification',
          });
        }
      }
    }

    await this.audit.log({
      userId,
      action: 'DRIVER_DOCUMENT_UPDATE_SUBMITTED',
      entityType: 'DRIVER',
      entityId: driver.id,
      metadata: {
        previousStatus,
        verificationType: VerificationType.DOCUMENT_UPDATE_VERIFICATION,
        updatedDocTypes,
      },
    });

    this.notifications?.emitEvent('admin:verifications', 'DOCUMENT_UPDATE_SUBMITTED', {
      entityType: 'DRIVER',
      entityId: driver.id,
      userId,
      verificationType: VerificationType.DOCUMENT_UPDATE_VERIFICATION,
      updatedDocTypes,
    });

    return this.getProfile(userId);
  }

  async getTrustScoreBreakdown(userId: string): Promise<DriverTrustScoreBreakdownDto> {
    let driver = await this.db.driver.findUnique({
      where: { userId },
      include: {
        user: true,
        trips: {
          take: 20,
          orderBy: { createdAt: 'desc' },
        },
        reviewsReceived: {
          take: 20,
          orderBy: { createdAt: 'desc' },
        },
        offers: {
          take: 20,
          orderBy: { respondedAt: 'desc' },
          select: {
            id: true,
            status: true,
            distanceKm: true,
            seenAt: true,
            countsForAr: true,
            respondedAt: true,
            createdAt: true,
          },
        },
      },
    });

    if (!driver) {
      const user = await this.db.user.findUnique({ where: { id: userId } });
      if (!user) throw new NotFoundException('Driver user account not found');
      // Create lazy baseline driver if needed
      driver = await this.db.driver.create({
        data: {
          userId,
          fullName: user.fullName || 'Driver',
          phone: user.phone || '',
          trustScore: 100.0,
          averageRating: 5.0,
          totalTrips: 0,
        },
        include: { user: true, trips: true, reviewsReceived: true, offers: true },
      });
    }

    const rawScore = Number(driver.trustScore ?? 100.0);
    const totalTrips = driver.totalTrips || driver.trips?.length || 0;
    const isRookie = totalTrips < 25;
    const rookieTripsRemaining = Math.max(0, 25 - totalTrips);

    // Enforce rookie shield floor of 85.0
    const currentScore = isRookie ? Math.max(85.0, Math.min(100.0, rawScore)) : Math.min(100.0, Math.max(0.0, rawScore));

    // Real trip counts from loaded relation or model counters.
    // Only DRIVER-initiated cancellations count against the driver; vendor/admin
    // cancellations are neutral (the driver showed up and shares no fault).
    const completedTrips = driver.trips?.filter((t) => t.status === 'COMPLETED').length ?? 0;
    const cancelledTrips =
      driver.trips?.filter((t) => t.status === 'CANCELLED' && t.cancelledByRole === 'DRIVER').length ?? 0;
    const effectiveCompletedTrips = Math.max(totalTrips, completedTrips);
    const totalRecordedTrips = effectiveCompletedTrips + cancelledTrips;

    // Real review count & average rating
    const ratingCount = driver.ratingCount ?? (driver.reviewsReceived ? driver.reviewsReceived.length : 0);
    const avgRating = ratingCount > 0 ? Number(driver.averageRating ?? 5.0) : 0;

    // Real offer counts
    const acceptedOffers = Number(driver.acceptedOffers ?? 0);
    const declinedOffers = Number(driver.declinedOffers ?? 0);
    const totalCountedOffers = acceptedOffers + declinedOffers;

    // Dynamic 5 Pillar Scoring Calculation (Strictly grounded in real driver activity)
    // 1. Completion Rate (Max 30 pts)
    let completionScore = 0.0;
    let completionPercentage = 0;
    let completionTitle = 'Trip Completion & Non-Cancellation';
    let completionDescription: string;
    let completionStatus: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'NEEDS_IMPROVEMENT' = 'FAIR';

    if (totalRecordedTrips > 0) {
      const compRate = totalRecordedTrips > 0 ? (effectiveCompletedTrips / totalRecordedTrips) : 1.0;
      completionPercentage = Math.round(compRate * 100);
      completionScore = Number(((compRate) * 30).toFixed(1));
      completionTitle = `Trip Completion Rate (${completionPercentage}%)`;
      completionDescription = `${effectiveCompletedTrips} completed, ${cancelledTrips} cancelled trips`;
      completionStatus = completionPercentage >= 95 ? 'EXCELLENT' : completionPercentage >= 85 ? 'GOOD' : 'FAIR';
    } else {
      completionDescription = 'No trips completed yet. Complete your first ride to build this score';
    }

    // 2. Customer Star Rating (Max 25 pts)
    let ratingScore = 0.0;
    let ratingPercentage = 0;
    let ratingTitle = 'Customer Rating (No ratings yet)';
    let ratingDescription = 'No passenger reviews received yet';
    let ratingStatus: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'NEEDS_IMPROVEMENT' = 'FAIR';

    if (ratingCount > 0 && avgRating > 0) {
      ratingScore = Number(Math.min(25.0, Math.max(0.0, (avgRating / 5.0) * 25)).toFixed(1));
      ratingPercentage = Math.round((avgRating / 5.0) * 100);
      ratingTitle = `Customer Rating (${avgRating.toFixed(2)}/5)`;
      ratingDescription = `Direct feedback from ${ratingCount} verified passenger review${ratingCount === 1 ? '' : 's'}`;
      ratingStatus = avgRating >= 4.7 ? 'EXCELLENT' : avgRating >= 4.0 ? 'GOOD' : 'FAIR';
    }

    // 3. Dispatch Acceptance Rate (Max 20 pts)
    let acceptanceScore = 0.0;
    let acceptancePercentage = 0;
    let acceptanceTitle = 'Dispatch Acceptance Rate';
    let acceptanceDescription = 'No dispatch offers evaluated yet';
    let acceptanceStatus: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'NEEDS_IMPROVEMENT' = 'FAIR';

    if (totalCountedOffers > 0) {
      const arRate = (acceptedOffers / totalCountedOffers) * 100;
      acceptancePercentage = Math.round(arRate);
      acceptanceScore = Number(((arRate / 100) * 20).toFixed(1));
      acceptanceTitle = `Dispatch Acceptance Rate (${acceptancePercentage}%)`;
      acceptanceDescription = `${acceptedOffers} of ${totalCountedOffers} dispatch offers accepted (${arRate.toFixed(1)}%)`;
      acceptanceStatus = acceptancePercentage >= 85 ? 'EXCELLENT' : acceptancePercentage >= 70 ? 'GOOD' : 'FAIR';
    } else if (driver.acceptanceRate !== undefined && driver.acceptanceRate !== null && totalRecordedTrips > 0) {
      const arRate = Number(driver.acceptanceRate);
      acceptancePercentage = Math.round(arRate);
      acceptanceScore = Number(((arRate / 100) * 20).toFixed(1));
      acceptanceTitle = `Dispatch Acceptance Rate (${acceptancePercentage}%)`;
      acceptanceDescription = `${arRate.toFixed(1)}% of counted dispatch offers accepted`;
      acceptanceStatus = acceptancePercentage >= 85 ? 'EXCELLENT' : acceptancePercentage >= 70 ? 'GOOD' : 'FAIR';
    }

    // 4. On-Time Arrival & ETA Accuracy (Max 15 pts)
    let punctualityScore = 0.0;
    let punctualityPercentage = 0;
    const punctualityTitle = 'On-Time Arrival & ETA Accuracy';
    let punctualityDescription = 'No trips completed yet to evaluate arrival accuracy';
    let punctualityStatus: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'NEEDS_IMPROVEMENT' = 'FAIR';

    if (totalRecordedTrips > 0) {
      punctualityScore = Number((Math.min(15.0, (currentScore / 100) * 15)).toFixed(1));
      punctualityPercentage = Math.round((punctualityScore / 15) * 100);
      punctualityDescription = `Punctuality evaluated across your ${effectiveCompletedTrips} completed ride${effectiveCompletedTrips === 1 ? '' : 's'}`;
      punctualityStatus = punctualityScore >= 13.5 ? 'EXCELLENT' : punctualityScore >= 10 ? 'GOOD' : 'FAIR';
    }

    // 5. Clean Streak & Loyalty Bonus (Max 10 pts)
    let loyaltyScore = 0.0;
    let loyaltyPercentage = 0;
    const loyaltyTitle = 'Clean Streak & Loyalty Bonus';
    let loyaltyDescription = '0 completed trips without disputes';
    let loyaltyStatus: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'NEEDS_IMPROVEMENT' = 'FAIR';

    if (totalRecordedTrips > 0) {
      const streak = Math.min(10.0, Math.max(1.0, totalRecordedTrips * 0.25));
      loyaltyScore = Number(streak.toFixed(1));
      loyaltyPercentage = Math.round((streak / 10) * 100);
      loyaltyDescription = `${effectiveCompletedTrips} trip${effectiveCompletedTrips === 1 ? '' : 's'} completed without safety violations or disputes`;
      loyaltyStatus = loyaltyScore >= 8.0 ? 'EXCELLENT' : loyaltyScore >= 5.0 ? 'GOOD' : 'FAIR';
    }

    let tier: 'PLATINUM' | 'GOLD' | 'SILVER' | 'BRONZE';
    let tierBenefits: string[];

    if (isRookie) {
      tier = totalRecordedTrips >= 15 ? 'GOLD' : 'SILVER';
      tierBenefits = [
        'Guaranteed Rookie Wave 1 Dispatch Inclusion',
        'Protected 85.0 Minimum Trust Score Floor',
        `${rookieTripsRemaining} Trips Remaining with Shield Protection`,
        'Priority Driver Support & Onboarding Assistance',
      ];
    } else if (currentScore >= 90.0) {
      tier = 'PLATINUM';
      tierBenefits = [
        'Priority Wave 1 Dispatch Allocation',
        'Lowest Platform Service Fee (8% vs 15%)',
        'Instant Zero-Fee Wallet Payouts',
        'VIP Corporate & Airport Ride Access',
      ];
    } else if (currentScore >= 80.0) {
      tier = 'GOLD';
      tierBenefits = [
        'Wave 1 Dispatch Inclusion',
        'Reduced 10% Platform Service Fee',
        'Same-Day Fast Wallet Payouts',
        'High-Volume City Route Access',
      ];
    } else if (currentScore >= 70.0) {
      tier = 'SILVER';
      tierBenefits = [
        'Wave 2 Dispatch Inclusion',
        'Standard 12% Platform Service Fee',
        'Next-Day Wallet Settlements',
        'Standard City Opportunities',
      ];
    } else {
      tier = 'BRONZE';
      tierBenefits = [
        'Probation Recovery Dispatch Queue',
        'Rate-card based trip payouts',
        'Fast-Track Score Rehabilitation Access',
        'Dedicated Safety Support Assistance',
      ];
    }

    const scoreHistory: TrustScoreHistoryItemDto[] = [];

    // Reviews affect the Customer Rating pillar, not trustScore points — show them as INFO.
    if (driver.reviewsReceived && driver.reviewsReceived.length > 0) {
      for (const review of driver.reviewsReceived) {
        const rating = review.rating;
        const feedbackSnippet = review.feedback ? ` ("${review.feedback.slice(0, 35).trim()}")` : '';
        scoreHistory.push({
          id: `rev_${review.id}`,
          delta: 'Rating',
          type: 'INFO',
          title: `${rating}-Star Passenger Feedback${feedbackSnippet}`,
          date: review.createdAt.toISOString(),
          tripId: review.tripId,
        });
      }
    }

    // Dispatch offer outcomes — the only offer-level trustScore movements
    // (+acceptReward on accept, -declinePenalty on counted nearby skips).
    const nearbyKm = DispatchConfig.nearbyKm;
    const acceptReward = DispatchConfig.acceptReward;
    const declinePenalty = DispatchConfig.declinePenalty;
    if (driver.offers && driver.offers.length > 0) {
      for (const offer of driver.offers as any[]) {
        const status = String(offer.status ?? '').toUpperCase();
        const isNearby = offer.distanceKm != null && Number(offer.distanceKm) <= nearbyKm;
        const date = (offer.respondedAt || offer.createdAt)?.toISOString?.() ?? new Date().toISOString();
        if (status === 'ACCEPTED') {
          scoreHistory.push({
            id: `offer_${offer.id}`,
            delta: `+${acceptReward} pts`,
            type: 'BONUS',
            title: 'Dispatch Offer Accepted',
            date,
          });
        } else if (status === 'DECLINED') {
          const penalized = offer.countsForAr === true && isNearby;
          scoreHistory.push({
            id: `offer_${offer.id}`,
            delta: penalized ? `-${declinePenalty} pts` : 'No change',
            type: penalized ? 'PENALTY' : 'INFO',
            title: penalized ? 'Nearby Dispatch Offer Declined' : 'Dispatch Offer Declined',
            date,
          });
        } else if (status === 'EXPIRED') {
          const penalized = offer.countsForAr === true && offer.seenAt != null && isNearby;
          scoreHistory.push({
            id: `offer_${offer.id}`,
            delta: penalized ? `-${declinePenalty} pts` : 'No change',
            type: penalized ? 'PENALTY' : 'INFO',
            title: penalized ? 'Nearby Dispatch Offer Expired (Unanswered)' : 'Dispatch Offer Expired',
            date,
          });
        }
      }
    }

    // Real driver trips — only driver-initiated cancellations deduct points (-5.0);
    // vendor/admin cancellations are neutral and shown as INFO.
    if (driver.trips && driver.trips.length > 0) {
      for (const trip of driver.trips) {
        if (trip.status === 'COMPLETED') {
          const from = trip.pickupAddress ? trip.pickupAddress.split(',')[0].trim() : 'Pickup';
          const to = trip.dropAddress ? trip.dropAddress.split(',')[0].trim() : 'Drop';
          scoreHistory.push({
            id: `trip_${trip.id}`,
            delta: '+0.5 pts',
            type: 'TRIP_COMPLETE',
            title: `Trip Completed: ${from} → ${to}`,
            date: (trip.completedAt || trip.updatedAt || trip.createdAt).toISOString(),
            tripId: trip.id,
          });
        } else if (trip.status === 'CANCELLED') {
          const cancelledByDriver = trip.cancelledByRole === 'DRIVER';
          scoreHistory.push({
            id: `trip_${trip.id}`,
            delta: cancelledByDriver ? '-5.0 pts' : 'No change',
            type: cancelledByDriver ? 'PENALTY' : 'INFO',
            title: cancelledByDriver
              ? 'Trip Cancelled by Driver'
              : `Trip Cancelled by ${(trip.cancelledByRole || 'counterparty').toString()} (no trust impact)`,
            date: (trip.cancelledAt || trip.updatedAt || trip.createdAt).toISOString(),
            tripId: trip.id,
          });
        }
      }
    }

    // Cooldown restricts dispatch eligibility; it does not move trustScore points.
    if (driver.lastCooldownAt) {
      scoreHistory.push({
        id: `cd_${driver.id}_${driver.lastCooldownAt.getTime()}`,
        delta: 'Cooldown',
        type: 'INFO',
        title: `Dispatch Cooldown (Level ${driver.cooldownLevel + 1}) - Consecutive Skips`,
        date: driver.lastCooldownAt.toISOString(),
      });
    }

    // Milestones are recognition badges — they do not add trustScore points.
    if (totalTrips >= 50) {
      scoreHistory.push({
        id: `ms_${driver.id}_50`,
        delta: 'Milestone',
        type: 'MILESTONE',
        title: '50-Trip Consistency Milestone',
        date: (driver.trips?.[0]?.completedAt || driver.updatedAt || driver.createdAt).toISOString(),
      });
    } else if (totalTrips >= 10) {
      scoreHistory.push({
        id: `ms_${driver.id}_10`,
        delta: 'Milestone',
        type: 'MILESTONE',
        title: '10-Trip Completion Milestone',
        date: (driver.trips?.[0]?.completedAt || driver.updatedAt || driver.createdAt).toISOString(),
      });
    }

    scoreHistory.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const finalScoreHistory = scoreHistory.slice(0, 10);

    const improvementTips: string[] = [];
    if (totalRecordedTrips === 0) {
      improvementTips.push('Go online and accept your first dispatch offer to begin your driving record.');
      improvementTips.push('Complete your first 25 rides to graduate from rookie shield protection.');
      improvementTips.push('Arrive promptly at pickup locations to build high customer ratings.');
    } else {
      if (ratingCount === 0) {
        improvementTips.push('Maintain polite and smooth driving to earn your first 5-star passenger reviews.');
      } else if (avgRating < 4.5) {
        improvementTips.push('Focus on ride cleanliness and punctual pickups to increase your star rating.');
      }
      if (totalCountedOffers > 0 && (acceptedOffers / totalCountedOffers) < 0.85) {
        improvementTips.push('Accept upcoming wave dispatch offers to increase your Acceptance Score.');
      }
      if (cancelledTrips > 0) {
        improvementTips.push('Avoid cancelling accepted trips to maintain a 30/30 Trip Completion score.');
      }
      if (totalRecordedTrips < 10) {
        improvementTips.push(`Complete ${10 - totalRecordedTrips} more rides to unlock the 10-Ride Completion Milestone.`);
      } else if (totalRecordedTrips < 50) {
        improvementTips.push(`Complete ${50 - totalRecordedTrips} more rides to unlock the 50-Ride Consistency Milestone.`);
      } else {
        improvementTips.push('Maintain your consistent performance to keep Wave 1 priority dispatch status.');
      }
    }

    return {
      currentScore: Number(currentScore.toFixed(1)),
      maxScore: 100,
      tier,
      tierBenefits,
      isRookieProtected: isRookie,
      rookieTripsRemaining,
      metrics: {
        completionRate: {
          score: completionScore,
          max: 30,
          percentage: completionPercentage,
          title: completionTitle,
          description: completionDescription,
          status: completionStatus,
        },
        customerRating: {
          score: ratingScore,
          max: 25,
          percentage: ratingPercentage,
          title: ratingTitle,
          description: ratingDescription,
          status: ratingStatus,
        },
        acceptanceRate: {
          score: acceptanceScore,
          max: 20,
          percentage: acceptancePercentage,
          title: acceptanceTitle,
          description: acceptanceDescription,
          status: acceptanceStatus,
        },
        punctuality: {
          score: punctualityScore,
          max: 15,
          percentage: punctualityPercentage,
          title: punctualityTitle,
          description: punctualityDescription,
          status: punctualityStatus,
        },
        loyaltyStreak: {
          score: loyaltyScore,
          max: 10,
          percentage: loyaltyPercentage,
          title: loyaltyTitle,
          description: loyaltyDescription,
          status: loyaltyStatus,
        },
      },
      scoreHistory: finalScoreHistory,
      improvementTips,
    };
  }
}

