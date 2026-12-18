import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  ManualQueueReason,
  OfferSource,
  RequirementDispatchPolicy,
  RequirementStatus,
  FulfillmentMode,
} from '../enums';
import { GeoLocationDto } from './common.dto';

export class CreateRequirementDto {
  @IsOptional()
  @IsEnum(FulfillmentMode, { message: 'Invalid fulfillment mode' })
  fulfillmentMode?: FulfillmentMode = FulfillmentMode.DIRECT_DISPATCH;

  @IsString()
  @IsNotEmpty({ message: 'Vehicle type is required' })
  vehicleType!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Quantity must be at least 1' })
  quantity!: number;

  @ValidateNested()
  @Type(() => GeoLocationDto)
  pickupLocation!: GeoLocationDto;

  @ValidateNested()
  @Type(() => GeoLocationDto)
  dropLocation!: GeoLocationDto;

  @IsDateString({}, { message: 'reportingTime must be a valid ISO date string' })
  reportingTime!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0, { message: 'Rate per vehicle must be non-negative' })
  ratePerVehicle?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0, { message: 'Suggested budget must be non-negative' })
  suggestedBudget?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  couponCode?: string;

  /** Server-stored quote ID (distance engine or legacy zonal). Prices the trip from the quote snapshot. */
  @IsOptional()
  @IsUUID('4', { message: 'quoteId must be a valid quote ID' })
  quoteId?: string;

  /** Server-stored corporate zonal quote ID (deprecated: use quoteId). Prices the trip from the quote snapshot. */
  @IsOptional()
  @IsUUID('4', { message: 'zonalQuoteId must be a valid quote ID' })
  zonalQuoteId?: string;

  /** True if the user selected a scheduled departure for later. */
  @IsOptional()
  @IsBoolean()
  isScheduled?: boolean;

  /** True if a security guard escort was requested for this requirement. */
  @IsOptional()
  @IsBoolean()
  hasEscort?: boolean;

  /** Optional explicit ISO trigger timestamp for when driver dispatch should begin. */
  @IsOptional()
  @IsDateString({}, { message: 'scheduledTriggerTime must be a valid ISO date string' })
  scheduledTriggerTime?: string;

  /** Optional distance hint (meters) for matching a user-selected Google alternative route when auto-quoting. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  selectedRouteDistanceMeters?: number;

  /** Optional summary hint (e.g. "via Inner Ring Rd") for matching a user-selected Google alternative route when auto-quoting. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  selectedRouteSummary?: string;

  /** Ordered intermediate drop/stop waypoints for multi-drop vendor bookings (max 20). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => GeoLocationDto)
  waypoints?: GeoLocationDto[];
}

export class RequirementResponseDto {
  id!: string;
  vendorId!: string;
  fulfillmentMode!: FulfillmentMode;
  vehicleType!: string;
  categoryLabel?: string;
  passengers?: number;
  selectedRouteDistanceMeters?: number;
  selectedRouteSummary?: string;
  quantity!: number;
  assignedQuantity!: number;
  pickupLocation!: GeoLocationDto;
  dropLocation!: GeoLocationDto;
  waypoints?: GeoLocationDto[];
  reportingTime!: string;
  ratePerVehicle?: number;
  suggestedBudget?: number;
  totalAmount!: number;
  status!: RequirementStatus;
  /** Number of dispatch waves fired so far (0 before the first wave). */
  dispatchWaves?: number;
  dispatchPolicy?: RequirementDispatchPolicy;
  manualQueueAt?: string | null;
  manualQueueReason?: ManualQueueReason | null;
  notes?: string;
  isScheduled?: boolean;
  scheduledTriggerTime?: string;
  hasEscort?: boolean;
  escortFareRupees?: number;
  /** Locked distance-pricing snapshot. Present only in admin responses (vendors never receive payout or spread). */
  pricing?: {
    planVersion: string;
    distanceM: number;
    vendorPricePaise: number;
    driverPayoutPaise: number;
    hasEscort?: boolean;
    escortFarePaise?: number;
    quotedAt: string;
  };
  createdAt!: string;
  updatedAt!: string;
}

export class CancelRequirementDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class RequirementQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number = 20;

  @IsOptional()
  @IsEnum(RequirementStatus)
  status?: RequirementStatus;

  @IsOptional()
  @IsString()
  vehicleType?: string;
}

export class RequirementDetailResponseDto extends RequirementResponseDto {
  remainingQuantity!: number;
  offersCount!: number;
  dispatchAttempt?: number;
  maxWaves?: number;
  offers?: Array<{
    id: string;
    requirementId: string;
    driverId: string;
    driverName: string;
    driverPhone: string;
    driverRating: number;
    driverTrustScore: number;
    vehicleType?: string;
    vehicleModel?: string;
    vehiclePlate?: string;
    /** Omitted for vendors on corporate zonal trips (driver payout is internal). */
    offeredRate?: number;
    distanceKm?: number;
    /** Dispatch wave this offer belonged to (1-based). */
    waveNumber?: number;
    /** Manual dispatch retry number this offer belonged to (1-based). */
    attemptNumber?: number;
    status: string;
    source?: OfferSource;
    createdAt: string;
    expiresAt: string;
    respondedAt?: string;
  }>;
  searchStartedAt?: string;
  searchEndedAt?: string | null;
  searchDurationMinutes?: number;
  driversApproachedCount?: number;
  /** Per-attempt wave dispatch audit log (radius, candidates, offers sent, outcome). */
  waveLogs?: Array<{
    attemptNumber: number;
    waveNumber: number;
    radiusKm: number;
    candidatesFound: number;
    offersSent: number;
    outcome: string;
    dispatchedAt: string;
    completedAt: string | null;
  }>;
  assignedDrivers?: Array<{
    assignmentId: string;
    driverId: string;
    driverName: string;
    driverPhone: string;
    vehiclePlate?: string;
    tripStatus?: string;
    tripId?: string;
    startOtp?: string;
  }>;
}

export class RequirementSummaryDto {
  totalRequirements!: number;
  totalVehiclesRequired!: number;
  totalVehiclesFulfilled!: number;
  assignedCount!: number;
  searchingCount!: number;
  completedCount!: number;
}

