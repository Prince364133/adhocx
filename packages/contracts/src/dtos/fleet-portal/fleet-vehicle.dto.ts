import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { VerificationStatus } from '../../enums';

export class CreateFleetVehicleDto {
  @IsNotEmpty()
  @IsString()
  vehicleType!: string;

  @IsOptional()
  @IsString()
  make?: string;

  @IsNotEmpty()
  @IsString()
  model!: string;

  @IsNotEmpty()
  @IsString()
  registrationNumber!: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsInt()
  @Min(1995)
  @Max(2035)
  modelYear?: number;

  @IsOptional()
  @IsString()
  fuelType?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  seatCapacity?: number;

  @IsOptional()
  @IsString()
  rcNumber?: string;

  @IsOptional()
  @IsString()
  insuranceExpiry?: string;

  @IsOptional()
  @IsString()
  permitExpiry?: string;

  @IsOptional()
  @IsString()
  fitnessExpiry?: string;

  @IsOptional()
  @IsString()
  pucExpiry?: string;

  @IsOptional()
  @IsString()
  rcFrontUrl?: string;

  @IsOptional()
  @IsString()
  rcBackUrl?: string;

  @IsOptional()
  @IsString()
  insuranceUrl?: string;

  @IsOptional()
  @IsString()
  commercialPermitUrl?: string;

  @IsOptional()
  @IsString()
  fitnessCertUrl?: string;

  @IsOptional()
  @IsString()
  pucUrl?: string;

  @IsOptional()
  @IsString()
  vehiclePhotoUrl?: string;

  @IsOptional()
  @IsBoolean()
  submitForVerification?: boolean;
}

export class UpdateFleetVehicleDto {
  @IsOptional()
  @IsString()
  vehicleType?: string;

  @IsOptional()
  @IsString()
  make?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsString()
  registrationNumber?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsInt()
  @Min(1995)
  @Max(2035)
  modelYear?: number;

  @IsOptional()
  @IsString()
  fuelType?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  seatCapacity?: number;

  @IsOptional()
  @IsString()
  rcNumber?: string;

  @IsOptional()
  @IsString()
  insuranceExpiry?: string;

  @IsOptional()
  @IsString()
  permitExpiry?: string;

  @IsOptional()
  @IsString()
  fitnessExpiry?: string;

  @IsOptional()
  @IsString()
  pucExpiry?: string;

  @IsOptional()
  @IsString()
  rcFrontUrl?: string;

  @IsOptional()
  @IsString()
  rcBackUrl?: string;

  @IsOptional()
  @IsString()
  insuranceUrl?: string;

  @IsOptional()
  @IsString()
  commercialPermitUrl?: string;

  @IsOptional()
  @IsString()
  fitnessCertUrl?: string;

  @IsOptional()
  @IsString()
  pucUrl?: string;

  @IsOptional()
  @IsString()
  vehiclePhotoUrl?: string;

  @IsOptional()
  @IsBoolean()
  resubmitForVerification?: boolean;
}

export class PresignFleetVehicleDocumentDto {
  @IsNotEmpty()
  @IsString()
  documentType!: string;

  @IsNotEmpty()
  @IsString()
  fileName!: string;

  @IsNotEmpty()
  @IsString()
  contentType!: string;
}

export interface FleetVehicleDto {
  id: string;
  fleetId: string;
  vehicleType: string;
  make?: string | null;
  model: string;
  color?: string | null;
  registrationNumber: string;
  verificationStatus: VerificationStatus;
  rejectionReason?: string | null;
  rejectedItems?: Array<{ key: string; label: string; category: string; note?: string }>;
  submittedAt?: string | null;
  verifiedAt?: string | null;
  rcNumber?: string | null;
  insuranceExpiry?: string | null;
  permitExpiry?: string | null;
  fitnessExpiry?: string | null;
  pucExpiry?: string | null;
  seatCapacity?: number | null;
  fuelType?: string | null;
  modelYear?: number | null;
  documents?: Record<string, string>;
  activeShiftCount?: number;
  upcomingShiftCount?: number;
  createdAt: string;
  updatedAt: string;
}
