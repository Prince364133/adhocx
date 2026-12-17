import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../common.dto';

export class FleetPortalDriverQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  verificationStatus?: string;

  @IsOptional()
  @IsString()
  vehiclePlate?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;
}

export class ValidateFleetCodeDto {
  @IsNotEmpty({ message: 'Fleet Code is required' })
  @IsString()
  fleetCode!: string;
}

export class ReassignFleetVehicleDto {
  @IsNotEmpty({ message: 'Vehicle registration plate is required' })
  @IsString()
  vehiclePlate!: string;

  @IsOptional()
  @IsString()
  vehicleType?: string;

  @IsOptional()
  @IsString()
  vehicleModel?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class RemoveFleetDriverDto {
  @IsOptional()
  @IsString()
  notes?: string;
}

export class FleetDriverSummaryDto {
  id!: string;
  fullName!: string;
  phone!: string;
  verificationStatus!: string;
  availabilityStatus!: string;
  vehiclePlate?: string;
  vehicleType?: string;
  vehicleModel?: string;
  tripsInPeriod!: number;
  earningsInPeriod?: number;
}

export class FleetDriverAnalyticsQueryDto {
  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  granularity?: 'DAILY' | 'MONTHLY';

  @IsOptional()
  @IsString()
  source?: 'ALL' | 'ON_DEMAND' | 'CORPORATE_ETS';

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  verificationStatus?: string;
}

export class FleetDriverRejectionSeriesPointDto {
  periodKey!: string;
  label!: string;
  offered!: number;
  accepted!: number;
  rejected!: number;
  expired!: number;
  rejectionRatePct!: number;
  acceptanceRatePct!: number;
  earnings!: number;
}

export class FleetDriverDocumentDto {
  key!: string;
  label!: string;
  category!: 'IDENTITY' | 'LICENSE' | 'VEHICLE';
  url!: string;
  verified!: boolean;
}

export class FleetDriverOfferRecordDto {
  id!: string;
  source!: 'ON_DEMAND' | 'CORPORATE_ETS';
  status!: string;
  createdAt!: string;
  respondedAt?: string;
  reason?: string;
  pickupAddress?: string;
  dropAddress?: string;
  distanceKm?: number;
  tripId?: string;
}

export class FleetDriverOfferStatsDto {
  totalOffered!: number;
  accepted!: number;
  rejected!: number;
  expired!: number;
  pending!: number;
  rejectionRatePct!: number;
  acceptanceRatePct!: number;
}

export class FleetDriverDetailDto extends FleetDriverSummaryDto {
  email?: string;
  fleetAssignedAt?: string;
  averageRating?: number;
  ratingCount?: number;
  trustScore?: number;
  acceptanceRate?: number;
  acceptedOffers?: number;
  declinedOffers?: number;
  vehicleDetails?: {
    id?: string;
    registrationNumber?: string;
    vehicleType?: string;
    make?: string;
    model?: string;
    rcNumber?: string;
    insuranceExpiry?: string;
    verificationStatus?: string;
  };
  offerStats?: FleetDriverOfferStatsDto;
  dailyRejectionSeries?: FleetDriverRejectionSeriesPointDto[];
  monthlyRejectionSeries?: FleetDriverRejectionSeriesPointDto[];
  documents?: FleetDriverDocumentDto[];
  offers?: FleetDriverOfferRecordDto[];
  trips!: Array<{
    id: string;
    source?: 'ON_DEMAND' | 'CORPORATE_ETS';
    status: string;
    pickupAddress: string;
    dropAddress: string;
    distanceKm?: number;
    earnings?: number;
    startedAt?: string;
    completedAt?: string;
  }>;
  monthlyActivity!: Array<{
    month: string;
    trips: number;
    earnings?: number;
  }>;
  payouts!: Array<{
    id: string;
    amount: number;
    status: string;
    createdAt: string;
  }>;
}
