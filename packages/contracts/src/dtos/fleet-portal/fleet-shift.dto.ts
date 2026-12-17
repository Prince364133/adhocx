import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { FleetShiftStatus, VerificationStatus } from '../../enums';

export class CreateFleetShiftDto {
  @IsNotEmpty()
  @IsString()
  driverId!: string;

  @IsOptional()
  @IsString()
  vehicleId?: string;

  @IsNotEmpty()
  @IsString()
  title!: string;

  @IsNotEmpty()
  @IsString()
  shiftStart!: string;

  @IsNotEmpty()
  @IsString()
  shiftEnd!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  earlyCheckInMinutes?: number;

  @IsOptional()
  @IsString()
  recurrenceGroupId?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class BulkFleetShiftSlotDto {
  @IsNotEmpty()
  @IsString()
  driverId!: string;

  @IsNotEmpty()
  @IsString()
  title!: string;

  @IsNotEmpty()
  @IsString()
  shiftStart!: string;

  @IsNotEmpty()
  @IsString()
  shiftEnd!: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateBulkFleetShiftsDto {
  @IsNotEmpty()
  @IsString()
  vehicleId!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  earlyCheckInMinutes?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BulkFleetShiftSlotDto)
  shifts!: BulkFleetShiftSlotDto[];
}

export class UpdateFleetShiftDto {
  @IsOptional()
  @IsString()
  driverId?: string;

  @IsOptional()
  @IsString()
  vehicleId?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  shiftStart?: string;

  @IsOptional()
  @IsString()
  shiftEnd?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  earlyCheckInMinutes?: number;

  @IsOptional()
  @IsEnum(FleetShiftStatus)
  status?: FleetShiftStatus;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class FleetShiftDto {
  id!: string;
  fleetId!: string;
  driverId!: string;
  driverName?: string;
  driverPhone?: string;
  driverVerificationStatus?: VerificationStatus;
  vehicleId?: string;
  vehiclePlate?: string;
  vehicleType?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleVerificationStatus?: VerificationStatus;
  title!: string;
  shiftStart!: string;
  shiftEnd!: string;
  earlyCheckInMinutes?: number;
  recurrenceGroupId?: string;
  actualStartedAt?: string;
  actualEndedAt?: string;
  status!: FleetShiftStatus;
  notes?: string;
  createdAt!: string;
}
