import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../common.dto';

export class FleetTripsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  driverId?: string;

  @IsOptional()
  @IsString()
  source?: 'ALL' | 'ON_DEMAND' | 'CORPORATE_ETS';

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  search?: string;
}

export class FleetTripListItemDto {
  id!: string;
  source!: 'ON_DEMAND' | 'CORPORATE_ETS';
  status!: string;
  driverId!: string;
  driverName!: string;
  vehiclePlate?: string;
  pickupAddress!: string;
  dropAddress!: string;
  distanceKm?: number;
  durationMinutes?: number;
  earnings!: number;
  customerLabel?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt!: string;
}

export class FleetTripDetailDto {
  id!: string;
  source!: 'ON_DEMAND' | 'CORPORATE_ETS';
  status!: string;
  driver!: {
    id: string;
    fullName: string;
    phone: string;
    vehiclePlate?: string;
    vehicleType?: string;
    vehicleModel?: string;
  };
  customer!: {
    name: string;
    organization?: string;
    phoneMasked?: string;
    type: 'VENDOR' | 'CORPORATE_TENANT';
    officeName?: string;
    passengerCount?: number;
  };
  route!: {
    pickupAddress: string;
    dropAddress: string;
    pickupLat?: number;
    pickupLng?: number;
    dropLat?: number;
    dropLng?: number;
    distanceKm?: number;
    durationMinutes?: number;
    stops: Array<{
      sequence: number;
      type: string;
      address: string;
      latitude?: number;
      longitude?: number;
      passengerName?: string;
      status?: string;
      plannedEta?: string;
      actualArrivalTime?: string;
    }>;
  };
  financials!: {
    baseFare: number;
    tollCharges: number;
    parkingCharges: number;
    approachBonus: number;
    escortFee: number;
    platformSpread: number;
    netFleetEarnings: number;
    payoutStatus?: string;
    currency: 'INR';
  };
  timestamps!: {
    createdAt: string;
    reportingTime?: string;
    startedAt?: string;
    completedAt?: string;
    cancelledAt?: string;
  };
  otpVerified!: boolean;
  events!: Array<{
    id: string;
    type: string;
    message: string;
    createdAt: string;
  }>;
}

export class FleetTripImportResultDto {
  importedCount!: number;
  skippedCount!: number;
  errors!: Array<{ row: number; reason: string }>;
  message!: string;
}

