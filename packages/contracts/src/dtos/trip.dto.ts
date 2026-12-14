import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TripStatus, UserRole } from '../enums';
import { GeoLocationDto } from './common.dto';

export class ArriveTripDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  currentLocation?: GeoLocationDto;

  @IsOptional()
  @IsNumber()
  accuracyM?: number;
}

export class StartTripDto {
  @IsNotEmpty({ message: 'OTP is required' })
  @IsString()
  @Length(4, 6, { message: 'OTP must be 4-6 digits' })
  otp!: string;

  @ValidateNested()
  @Type(() => GeoLocationDto)
  currentLocation!: GeoLocationDto;

  @IsOptional()
  @IsNumber()
  accuracyM?: number;
}

export class CompleteTripDto {
  @ValidateNested()
  @Type(() => GeoLocationDto)
  currentLocation!: GeoLocationDto;

  @IsOptional()
  @IsNumber()
  accuracyM?: number;

  @IsOptional()
  @IsNumber()
  tollCharges?: number;

  @IsOptional()
  @IsNumber()
  parkingCharges?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CancelTripDto {
  @IsNotEmpty({ message: 'Cancellation reason is required' })
  @IsString()
  reason!: string;

  /** Cancellation action. Driver/Vendor cancellations always cancel and refund (`CANCEL_AND_REFUND`); `REDISPATCH_DRIVER` is restricted to explicit Admin overrides. */
  @IsOptional()
  @IsIn(['CANCEL_AND_REFUND', 'REDISPATCH_DRIVER'])
  action?: 'CANCEL_AND_REFUND' | 'REDISPATCH_DRIVER';
}

export class UpdateTripAddressesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  pickupLocation?: GeoLocationDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  dropLocation?: GeoLocationDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  selectedRouteDistanceMeters?: number;

  @IsOptional()
  @IsString()
  selectedRouteSummary?: string;

  @IsOptional()
  @IsBoolean()
  previewOnly?: boolean;
}

export class TripLocationUpdateDto {
  @ValidateNested()
  @Type(() => GeoLocationDto)
  location!: GeoLocationDto;

  @IsOptional()
  @IsNumber()
  heading?: number;

  /** Ground speed in metres per second (as reported by the device GPS). */
  @IsOptional()
  @IsNumber()
  speed?: number;

  /** Horizontal GPS accuracy radius in metres. */
  @IsOptional()
  @IsNumber()
  accuracyM?: number;
}

export class TripResponseDto {
  id!: string;
  requirementId!: string;
  assignmentId!: string;
  vendorId!: string;
  driverId!: string;
  vehicleId?: string;
  vehicleType!: string;
  pickupLocation!: GeoLocationDto;
  dropLocation!: GeoLocationDto;
  customPassengers?: Array<{ id: string; fullName: string; employeeCode: string }>;
  customGuestCount?: number;
  customRouteStops?: Array<{
    address: string;
    latitude: number;
    longitude: number;
    passengerIds: string[];
  }>;
  reportingTime!: string;
  startedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  status!: TripStatus;
  driverRate!: number;
  fare?: number;
  driverEarnings?: number;
  tollCharges?: number;
  parkingCharges?: number;
  totalDriverEarnings!: number;
  currentLocation?: GeoLocationDto;
  driverName?: string;
  driverPhone?: string;
  vehiclePlate?: string;
  vehicleModel?: string;
  driver?: any;
  vendorName?: string;
  vendorPhone?: string;
  vendorOrganizationName?: string;
  requesterName?: string;
  vendor?: any;
  vendorCharge?: number;
  selectedRouteSummary?: string;
  selectedRouteDistanceM?: number;
  pickupDistanceMeters?: number;
  dropDistanceMeters?: number;
  geofenceRadiusMeters?: number;
  canMarkArrived?: boolean;
  canCompleteTrip?: boolean;
  canCancelPreOtp?: boolean;
  canVendorCancelPostOtp?: boolean;
  postOtpCancellationFineInr?: number;
  estimatedRefundInr?: number;
  cancellationFineAmount?: number;
  cancellationRefundAmount?: number;
  cancelledByRole?: UserRole | string;
  cancellationReason?: string;
  createdAt!: string;
  updatedAt!: string;
}

export class TripAddressUpdateQuoteDto {
  tripId!: string;
  previousVendorPriceRupees!: number;
  newVendorPriceRupees!: number;
  walletDeltaRupees!: number;
  previousDriverPayoutRupees?: number;
  newDriverPayoutRupees?: number;
  distanceMeters!: number;
  displayedKm!: number;
  routeSummary?: string;
  walletBalanceRupees!: number;
  hasSufficientBalance!: boolean;
  shortfallRupees!: number;
}

export class TripQueryDto {
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  limit?: number = 20;

  @IsOptional()
  status?: TripStatus;
}

export class TripEventResponseDto {
  id!: string;
  tripId!: string;
  eventType!: string;
  latitude?: number;
  longitude?: number;
  metadata?: any;
  createdAt!: string;
}

export class TripDetailResponseDto extends TripResponseDto {
  distanceKm?: number;
  durationMinutes?: number;
  startOtp?: string;
  events?: TripEventResponseDto[];
}

export class TripChatMessageDto {
  id!: string;
  tripId!: string;
  senderId!: string;
  senderName!: string;
  senderRole!: string;
  text!: string;
  createdAt!: string;
}

export class SendTripChatMessageDto {
  text!: string;
}


