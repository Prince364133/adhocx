import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DriverAvailability,
  ManualQueueReason,
  OfferSource,
  OfferStatus,
  RequirementDispatchPolicy,
  RequirementStatus,
  VerificationStatus,
} from '../enums';
import { GeoLocationDto, PaginationQueryDto } from './common.dto';

export class OpsDispatchConfigDto {
  key!: string;
  automationEnabled!: boolean;
  manualAssignmentEnabled!: boolean;
  manualOfferTtlSeconds!: number;
  effectivePolicy!: RequirementDispatchPolicy;
  updatedByUserId?: string | null;
  createdAt!: string;
  updatedAt!: string;
}

export class UpdateOpsDispatchConfigDto {
  @IsOptional()
  @IsBoolean()
  automationEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  manualAssignmentEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(30)
  @Max(900)
  manualOfferTtlSeconds?: number;

  @IsOptional()
  @IsBoolean()
  migrateOpenRequirements?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class OpsManualRequirementQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['NEEDS_MANUAL', 'ALL_ACTIVE', 'OFFERS_PENDING', 'IN_PROGRESS', 'COMPLETED'])
  queue?: 'NEEDS_MANUAL' | 'ALL_ACTIVE' | 'OFFERS_PENDING' | 'IN_PROGRESS' | 'COMPLETED';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  vehicleType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  batchId?: string;

  @IsOptional()
  @IsEnum(RequirementStatus)
  status?: RequirementStatus;

  @IsOptional()
  @IsEnum(RequirementDispatchPolicy)
  dispatchPolicy?: RequirementDispatchPolicy;

  @IsOptional()
  @IsIn(['true', 'false'])
  includeCompleted?: 'true' | 'false';
}

export type OpsRoutePointKind = 'PICKUP' | 'MEDIATOR' | 'DROPOFF';

export class OpsRoutePointDto {
  sequence!: number;
  kind!: OpsRoutePointKind;
  label?: string;
  address?: string;
  latitude!: number;
  longitude!: number;
  metadata?: Record<string, unknown>;
}

export class OpsManualOfferSummaryDto {
  id!: string;
  requirementId!: string;
  driverId!: string;
  driverName?: string;
  driverPhone?: string;
  vehicleType?: string;
  vehicleModel?: string;
  vehiclePlate?: string;
  offeredRate?: number;
  status!: OfferStatus;
  source?: OfferSource;
  waveNumber?: number;
  createdAt!: string;
  expiresAt!: string;
  respondedAt?: string;
}

export class OpsManualAssignmentSummaryDto {
  id!: string;
  requirementId!: string;
  driverId!: string;
  driverName?: string;
  driverPhone?: string;
  vehiclePlate?: string;
  tripId?: string;
  tripStatus?: string;
  status!: string;
  createdAt!: string;
}

export class OpsManualRequirementListItemDto {
  id!: string;
  vendorId!: string;
  vendorName?: string;
  vendorOrganizationName?: string;
  vendorPhone?: string;
  batchId?: string;
  groupKey?: string;
  fulfillmentMode!: string;
  vehicleType!: string;
  quantity!: number;
  assignedQuantity!: number;
  remainingQuantity!: number;
  pickupLocation!: GeoLocationDto;
  dropLocation!: GeoLocationDto;
  reportingTime!: string;
  ratePerVehicle?: number;
  suggestedBudget?: number;
  totalAmount!: number;
  status!: RequirementStatus;
  dispatchPolicy!: RequirementDispatchPolicy;
  manualQueueAt?: string | null;
  manualQueueReason?: ManualQueueReason | null;
  isScheduled?: boolean;
  scheduledTriggerTime?: string;
  hasEscort?: boolean;
  notes?: string;
  activeOfferCount!: number;
  pendingOfferCount!: number;
  createdAt!: string;
  updatedAt!: string;
}

export class OpsManualRequirementDetailDto extends OpsManualRequirementListItemDto {
  offers?: OpsManualOfferSummaryDto[];
  assignments?: OpsManualAssignmentSummaryDto[];
  routePoints?: OpsRoutePointDto[];
  encodedPolyline?: string;
  routeDistanceKm?: number;
  routeDurationMinutes?: number;
  customBookingItinerary?: Record<string, unknown>;
}

export class OpsOnlineDriverQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit: number = 500;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  vehicleType?: string;

  @IsOptional()
  @IsEnum(DriverAvailability)
  availabilityStatus?: DriverAvailability;

  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;

  @IsOptional()
  @IsIn(['LIVE', 'STALE', 'OFFLINE'])
  freshness?: 'LIVE' | 'STALE' | 'OFFLINE';

  @IsOptional()
  @IsUUID('4')
  nearRequirementId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  minLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  maxLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  minLng?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  maxLng?: number;
}

export type OpsDriverLocationFreshness = 'LIVE' | 'STALE' | 'OFFLINE';

export class OpsDriverEligibilityDto {
  eligible!: boolean;
  reasons!: string[];
  warnings!: string[];
}

export class OpsOnlineDriverDto {
  driverId!: string;
  userId!: string;
  name!: string;
  phone?: string;
  email?: string;
  avatarUrl?: string;
  vehicleType?: string;
  vehicleModel?: string;
  vehiclePlate?: string;
  registrationNumber?: string;
  seatCapacity?: number;
  availabilityStatus!: DriverAvailability;
  verificationStatus!: VerificationStatus;
  trustScore?: number;
  rating?: number;
  acceptanceRate?: number;
  totalTrips?: number;
  currentLat?: number;
  currentLng?: number;
  heading?: number;
  speedKph?: number;
  locationAccuracyM?: number;
  locationUpdatedAt?: string;
  locationFreshness!: OpsDriverLocationFreshness;
  activeTripId?: string;
  cooldownUntil?: string;
  distanceToPickupKm?: number;
  etaSeconds?: number;
  eligibility?: OpsDriverEligibilityDto;
}

export class OpsDriverSearchQueryDto extends OpsOnlineDriverQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  includeOffline?: 'true' | 'false';
}

export class CreateOpsManualOfferDto {
  @IsUUID('4', { message: 'driverId must be a valid driver ID' })
  driverId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsBoolean()
  overrideVehicleMismatch?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(30)
  @Max(900)
  offerTtlSeconds?: number;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class CancelOpsManualOfferDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class OpsManualOfferResponseDto {
  offerId!: string;
  requirementId!: string;
  driverId!: string;
  status!: OfferStatus;
  source!: OfferSource;
  offeredRate?: number;
  expiresAt!: string;
  expiresInSeconds!: number;
  requirementStatus!: RequirementStatus;
  remainingQuantity!: number;
}

export class OpsManualDispatchEventDto {
  type!: string;
  requirementId?: string;
  offerId?: string;
  driverId?: string;
  message?: string;
  occurredAt!: string;
  payload?: Record<string, unknown>;
}

/** Ops manual-dispatch observability snapshot for `GET /ops/manual-dispatch/metrics`. */
export class OpsManualDispatchMetricsDto {
  /** Open requirements sitting in the manual queue, grouped by reason. */
  queueDepthByReason!: Record<string, number>;
  /** Age in ms of the oldest manually-queued open requirement (null when queue empty). */
  oldestQueuedAgeMs!: number | null;
  /** Live OPS_MANUAL offers still pending (not expired). */
  pendingManualOffers!: number;
  /** OPS_MANUAL offer outcomes in the last 24h, keyed by OfferStatus. */
  offerOutcomes24h!: Record<string, number>;
  /** ACCEPTED / (ACCEPTED+DECLINED+EXPIRED+CANCELLED) over the last 24h; null when no outcomes. */
  offerAcceptRate24h!: number | null;
  /** Requirements that entered the manual queue in the last 24h. */
  queuedLast24h!: number;
  /** Current dispatch config snapshot. */
  automationEnabled!: boolean;
  manualAssignmentEnabled!: boolean;
  manualOfferTtlSeconds!: number;
}

/** One driver GPS fix streamed on `GET /ops/manual-dispatch/drivers/live-stream` (`fixes` events). */
export class OpsDriverTelemetryFixDto {
  driverId!: string;
  lat!: number;
  lng!: number;
  heading?: number;
  speedKph?: number;
  accuracyM?: number;
  vehicleType?: string;
  /** Server receive time, epoch ms. */
  updatedAt!: number;
}
