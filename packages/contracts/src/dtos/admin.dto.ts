import { IsArray, IsEnum, IsNotEmpty, IsOptional, IsString, IsNumber, MaxLength, IsEmail, Length, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { VerificationStatus, DriverAvailability } from '../enums';
import { PaginationQueryDto } from './common.dto';

export class VerificationRejectionItemDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  key!: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(160)
  label!: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(60)
  category!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AdminDriverQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;

  @IsOptional()
  @IsEnum(DriverAvailability)
  availabilityStatus?: DriverAvailability;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  fleetId?: string;
}

export class AdminVendorQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;

  @IsOptional()
  @IsString()
  search?: string;
}

export class CreateVendorDto {
  @IsNotEmpty({ message: 'Organization name is required' })
  @IsString()
  organizationName!: string;

  @IsNotEmpty({ message: 'Contact / SPOC full name is required' })
  @IsString()
  fullName!: string;

  @IsNotEmpty({ message: 'Phone number is required' })
  @IsString()
  phone!: string;

  @IsOptional()
  @IsEmail({}, { message: 'Invalid email address' })
  email?: string;

  @IsOptional()
  @IsString()
  gstNumber?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;

  @IsOptional()
  @IsString()
  @Length(6, 100, { message: 'Password must be at least 6 characters' })
  password?: string;
}

export class VerifyDriverKycDto {
  @IsOptional()
  @IsString()
  notes?: string;

  /**
   * Required (>= 10 chars) when the driver has Digio compliance BLOCKERS (invalid/expired DL, RC
   * blacklisted or expired, failed face match or liveness). Audited with the blocker list.
   */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  overrideReason?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  verifiedChecklist?: string[];
}

export class RejectDriverKycDto {
  @IsNotEmpty({ message: 'Rejection reason is mandatory' })
  @IsString()
  reason!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VerificationRejectionItemDto)
  rejectedItems?: VerificationRejectionItemDto[];
}

export class SuspendDriverDto {
  @IsNotEmpty({ message: 'Suspension reason is mandatory' })
  @IsString()
  reason!: string;
}

export class ReactivateDriverDto {
  @IsOptional()
  @IsString()
  notes?: string;
}

export class VerifyVendorDto {
  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  verifiedChecklist?: string[];
}

export class RejectVendorDto {
  @IsNotEmpty({ message: 'Rejection reason is mandatory' })
  @IsString()
  reason!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VerificationRejectionItemDto)
  rejectedItems?: VerificationRejectionItemDto[];
}

export class AdminDriverDetailDto {
  id!: string;
  userId!: string;
  fullName!: string;
  phone!: string;
  verificationStatus!: VerificationStatus;
  availabilityStatus!: DriverAvailability;
  vehicleType?: string;
  vehicleModel?: string;
  vehiclePlate?: string;
  walletBalance!: number;
  documents?: {
    idNumber?: string;
    dlNumber?: string;
    panNumber?: string;
    rcNumber?: string;
    profilePhotoUrl?: string;
    dlFrontUrl?: string;
    dlBackUrl?: string;
    rcDocUrl?: string;
    insuranceDocUrl?: string;
  };
  rejectionReason?: string;
  rejectedItems?: VerificationRejectionItemDto[];
  createdAt!: string;
  updatedAt!: string;
}

export class AdminVendorDetailDto {
  id!: string;
  userId!: string;
  organizationName!: string;
  fullName!: string;
  phone!: string;
  gstNumber?: string;
  address?: string;
  verificationStatus!: VerificationStatus;
  rejectionReason?: string;
  approvedAt?: string;
  createdAt!: string;
  updatedAt!: string;
}

export class AdminAssignmentQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  search?: string;
}

export class AdminAssignmentListItemDto {
  id!: string;
  requirementId!: string;
  driverId!: string;
  driverName!: string;
  driverPhone!: string;
  vehiclePlate!: string;
  vehicleType!: string;
  status!: string;
  assignedAt!: string;
}

export class AdminPaymentQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  search?: string;
}

export class AdminPaymentListItemDto {
  id!: string;
  vendorId!: string;
  vendorName!: string;
  requirementId!: string;
  amount!: number;
  status!: string;
  paymentMethod!: string;
  transactionRef!: string;
  gatewayFee!: number;
  netSettlement!: number;
  createdAt!: string;
}

export class AdminPaymentMetricsDto {
  totalVolume!: number;
  captured!: number;
  escrow!: number;
  refunded!: number;
}

export class PricingTierDto {
  id!: string;
  vehicleType!: string;
  categoryLabel!: string;
  seatingCapacity!: string;
  maxSeats?: number;
  description!: string;
  baseFare!: number;
  baseKm!: number;
  perKmRate!: number;
  surgeMultiplier!: number;
  status!: 'ACTIVE' | 'INACTIVE';
  updatedAt!: string;
}

export class CreatePricingTierDto {
  @IsNotEmpty()
  @IsString()
  vehicleType!: string;

  @IsNotEmpty()
  @IsString()
  categoryLabel!: string;

  @IsNotEmpty()
  @IsString()
  seatingCapacity!: string;

  @IsNotEmpty()
  @IsString()
  description!: string;

  @IsOptional()
  @IsString()
  iconKey?: string;

  @IsNotEmpty()
  @IsNumber()
  baseFare!: number;

  @IsNotEmpty()
  @IsNumber()
  baseKm!: number;

  @IsNotEmpty()
  @IsNumber()
  perKmRate!: number;

  @IsOptional()
  @IsNumber()
  perMinuteRate?: number;

  @IsOptional()
  @IsNumber()
  surgeMultiplier?: number;
}

export class UpdatePricingTierDto {
  @IsOptional()
  baseFare?: number;

  @IsOptional()
  baseKm?: number;

  @IsOptional()
  perKmRate?: number;

  @IsOptional()
  perMinuteRate?: number;

  @IsOptional()
  minimumFare?: number;

  @IsOptional()
  deadheadThresholdKm?: number;

  @IsOptional()
  deadheadPerKmRate?: number;

  @IsOptional()
  nightChargeMultiplier?: number;

  @IsOptional()
  surgeMultiplier?: number;

  @IsOptional()
  status?: 'ACTIVE' | 'INACTIVE';
}

export class CorridorAnalyticsDto {
  route!: string;
  vehicleClass!: string;
  demands!: number;
  fulfilled!: number;
  avgFare!: number;
  fulfillmentRate!: number;
}

export class OperationalSlaItemDto {
  metric!: string;
  value!: string;
  sla!: string;
  status!: string;
  desc!: string;
}

export class OperationalReportDto {
  fulfillmentRate!: string;
  avgDriverResponse!: string;
  platformGmv!: string;
  tripCancellationRate!: string;
  categoryBreakdown!: Array<{
    category: string;
    rate: number;
    demands: number;
  }>;
  slaHealth!: OperationalSlaItemDto[];
  corridors!: CorridorAnalyticsDto[];
}

export class SupportTicketDto {
  id!: string;
  reporterName!: string;
  reporterRole!: 'DRIVER' | 'VENDOR' | 'USER';
  reporterPhone!: string;
  relatedTripId?: string;
  issueType!: string;
  description!: string;
  status!: 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED';
  operatorNotes?: string;
  createdAt!: string;
}

export class ResolveSupportTicketDto {
  @IsNotEmpty()
  @IsString()
  status!: 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED';

  @IsOptional()
  @IsString()
  notes?: string;
}

export class AdminDriverDateRangeQueryDto {
  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;
}

export class AdminDriverAnalyticsQueryDto extends AdminDriverDateRangeQueryDto {
  @IsOptional()
  @IsString()
  granularity?: 'day' | 'month' | 'year';
}

export class AdminDriverTripsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export interface DriverKpiSummary {
  range: {
    isCustom: boolean;
    startDate: string | null;
    endDate: string | null;
  };
  totalTrips: number;
  completedTrips: number;
  cancelledTrips: number;
  inProgressTrips: number;
  onDemandTrips: number;
  corporateRoutes: number;
  totalDistanceKm: number;
  totalEarnings: number;
  totalActiveHours: number;
  totalTripHours: number;
  activeDaysCount: number;
  dailyAvgTrips: number;
  dailyAvgDistanceKm: number;
  dailyAvgEarnings: number;
  dailyAvgActiveHours: number;
}

export interface DriverAnalyticsBucket {
  dateKey: string;
  label: string;
  tripsCount: number;
  completedCount: number;
  distanceKm: number;
  durationMinutes: number;
  earnings: number;
}

export interface DriverAnalyticsResponse {
  driverId: string;
  granularity: 'day' | 'month' | 'year';
  range: {
    isCustom: boolean;
    startDate: string | null;
    endDate: string | null;
  };
  buckets: DriverAnalyticsBucket[];
  totals: {
    tripsCount: number;
    completedCount: number;
    distanceKm: number;
    durationMinutes: number;
    earnings: number;
  };
}

export interface DriverAvailabilityLogItem {
  id: string;
  previousStatus: string | null;
  newStatus: string;
  durationSec: number;
  source: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface DriverTripPassengerItem {
  name: string;
  phone: string | null;
  stopAddress: string | null;
  status: string | null;
  stopSequence?: number;
}

export interface DriverUnifiedTripItem {
  id: string;
  sourceType: 'ON_DEMAND' | 'CORPORATE';
  tripCode: string;
  status: string;
  tripDate: string;
  startedAt: string | null;
  completedAt: string | null;
  pickupAddress: string;
  dropAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  dropLat: number | null;
  dropLng: number | null;
  distanceKm: number;
  durationMinutes: number;
  earnings: number;
  customer: {
    type: 'CORPORATE' | 'VENDOR' | 'PASSENGER';
    name: string;
    officeName?: string | null;
    phone?: string | null;
    email?: string | null;
    passengerCount: number;
    passengers: DriverTripPassengerItem[];
  };
}

export interface DriverClientSummaryItem {
  clientKey: string;
  type: 'CORPORATE' | 'VENDOR';
  name: string;
  tripsCount: number;
  completedCount: number;
  totalEarnings: number;
  lastTripAt: string | null;
}

export interface DriverReviewItem {
  id: string;
  source: 'ON_DEMAND' | 'CORPORATE';
  rating: number;
  comment: string | null;
  feltSafe?: boolean | null;
  tags?: string[];
  reviewerName: string | null;
  tripOrRouteId: string;
  createdAt: string;
}

export interface DriverTripRouteGeometry {
  tripId: string;
  pickup: { lat: number; lng: number; address: string } | null;
  drop: { lat: number; lng: number; address: string } | null;
  encodedPolyline: string | null;
  decodedPath: Array<[number, number]>;
  recordedPath: Array<{
    lat: number;
    lng: number;
    speedKph: number | null;
    recordedAt: string;
  }>;
  isRealRoad: boolean;
  distanceMeters: number;
  durationSeconds: number;
}


