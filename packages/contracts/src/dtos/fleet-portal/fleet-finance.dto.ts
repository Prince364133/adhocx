import { IsIn, IsNumber, IsOptional, IsString, Matches, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import { FleetPayoutStatus } from '../../enums';
import { PaginationQueryDto } from '../common.dto';

export class FleetEarningsQueryDto {
  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  source?: 'ON_DEMAND' | 'CORPORATE_ETS';
}

export type FleetBankVerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED';

export class FleetBankAccountDto {
  status!: FleetBankVerificationStatus;
  accountNumber?: string;
  maskedAccountNumber?: string;
  ifsc?: string;
  accountHolderName?: string;
  bankName?: string;
  branchName?: string;
  upiId?: string;
  rejectionReason?: string;
  submittedAt?: string;
  verifiedAt?: string;
}

export class SubmitFleetBankAccountDto {
  @IsString()
  @Matches(/^\d{9,18}$/, { message: 'Account number must be 9 to 18 digits' })
  accountNumber!: string;

  @IsString()
  @Matches(/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/, { message: 'Invalid IFSC code format (e.g. HDFC0001234)' })
  ifsc!: string;

  @IsString()
  @MinLength(2, { message: 'Account holder name is required' })
  accountHolderName!: string;

  @IsOptional()
  @IsString()
  bankName?: string;

  @IsOptional()
  @IsString()
  branchName?: string;

  @IsOptional()
  @IsString()
  upiId?: string;
}

export class AdminVerifyFleetBankDto {
  @IsIn(['APPROVE', 'REJECT', 'DIGIO_VERIFY'])
  action!: 'APPROVE' | 'REJECT' | 'DIGIO_VERIFY';

  @IsOptional()
  @IsString()
  rejectionReason?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class FleetEarningsResponseDto {
  totalEarnings!: number;
  deductions?: number;
  netAmount!: number;
  pendingAmount?: number;
  settledAmount?: number;
  availableBalance?: number;
  completedTrips?: number;
  activeDrivers?: number;
  averageEarningPerTrip?: number;
  shortfallCompensationTotal?: number;
  /** Total cancellation-charge compensation credited to this fleet's drivers (fleet-visible only). */
  totalCancellationEarnings?: number;
  bankAccount?: FleetBankAccountDto;
  sourceBreakdown?: {
    onDemand: number;
    corporateEts: number;
  };
  monthlySummary!: Array<{
    month: string;
    grossEarnings: number;
    trips: number;
  }>;
  driverBreakdown!: Array<{
    driverId: string;
    driverName: string;
    phone?: string;
    vehiclePlate?: string;
    vehicleType?: string;
    trips: number;
    cancelledTrips?: number;
    grossFare?: number;
    earnings: number;
    avgPerTrip?: number;
    lastTripAt?: string;
    onDemandEarnings?: number;
    corporateEtsEarnings?: number;
    /** Driver's share of cancellation charges earned on this fleet's trips. */
    cancellationEarnings?: number;
  }>;
  cancellationCompensations?: Array<{
    tripId: string;
    driverId: string;
    driverName: string;
    amount: number;
    receivedAt: string;
  }>;
  recentTrips?: Array<{
    tripId: string;
    driverId: string;
    driverName: string;
    vehiclePlate?: string;
    pickupAddress: string;
    dropAddress: string;
    distanceKm?: number;
    fare: number;
    driverEarnings: number;
    completedAt: string;
  }>;
}

export class FleetPayoutQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  status?: string;
}

export class RequestFleetPayoutDto {
  @Type(() => Number)
  @IsNumber()
  @Min(1, { message: 'Payout amount must be greater than zero' })
  amount!: number;

  @IsOptional()
  @IsString()
  periodStart?: string;

  @IsOptional()
  @IsString()
  periodEnd?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class FleetPayoutRecordDto {
  id!: string;
  referenceCode!: string;
  amount!: number;
  currency!: string;
  status!: FleetPayoutStatus;
  rejectionReason?: string;
  notes?: string;
  periodStart?: string;
  periodEnd?: string;
  settledAt?: string;
  createdAt!: string;
}

export class FleetShortfallRecordDto {
  id!: string;
  periodStart!: string;
  periodEnd!: string;
  minimumTripsRequired!: number;
  actualTripsOffered!: number;
  shortfallTrips!: number;
  compensationAmount?: number;
  status!: string;
  notes?: string;
  createdAt!: string;
}
