import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  ArrayUnique,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { VendorTripQuoteRequestDto } from '@adhocx/contracts';

export class CorporateCustomBookingQuoteDto extends VendorTripQuoteRequestDto {
  @IsOptional()
  @IsString()
  tenantId?: string;
}

export class CorporateBookingGeoPointDto {
  @IsNumber()
  latitude!: number;

  @IsNumber()
  longitude!: number;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsBoolean()
  isOffice?: boolean;
}

export class CorporateBookingDropoffDto extends CorporateBookingGeoPointDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  riderEmployeeIds!: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  guestCount?: number;
}

/**
 * One cab booking inside a corporate custom-booking request. Mirrors the vendor
 * app's per-cab manifest item; `quantity` covers identical cabs on one requirement.
 */
export class CorporateBookingItemDto {
  @IsString()
  @IsNotEmpty({ message: 'vehicleType is required' })
  vehicleType!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  quantity?: number;

  @ValidateNested()
  @Type(() => CorporateBookingGeoPointDto)
  pickupLocation!: CorporateBookingGeoPointDto;

  @ValidateNested()
  @Type(() => CorporateBookingGeoPointDto)
  dropLocation!: CorporateBookingGeoPointDto;

  @IsDateString({}, { message: 'reportingTime must be a valid ISO date string' })
  reportingTime!: string;

  @IsOptional()
  @IsBoolean()
  isScheduled?: boolean;

  @IsOptional()
  @IsDateString({}, { message: 'scheduledTriggerTime must be a valid ISO date string' })
  scheduledTriggerTime?: string;

  @IsOptional()
  @IsBoolean()
  hasEscort?: boolean;

  /** Server-stored distance quote; when present the booked price is the quoted price. */
  @IsOptional()
  @IsUUID('4', { message: 'quoteId must be a valid quote ID' })
  quoteId?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  passengers?: number;

  @IsOptional()
  @IsString()
  pickupInstructions?: string;

  @IsOptional()
  @IsString()
  dropInstructions?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  additionalStops?: string[];

  @IsOptional()
  @IsString()
  additionalInfo?: string;

  /** Optional corporate employee riding this cab. */
  @IsOptional()
  @IsUUID('4', { message: 'riderEmployeeId must be a valid employee ID' })
  riderEmployeeId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  riderEmployeeIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CorporateBookingDropoffDto)
  dropoffLocations?: CorporateBookingDropoffDto[];
}

export type CorporateBookingPassenger = {
  id: string;
  fullName: string;
  employeeCode: string;
};

export type CorporateBookingItinerary = {
  passengers: CorporateBookingPassenger[];
  passengerGroups: string[][];
  guestGroups: number[];
  dropoffLocations: Array<{
    address: string;
    latitude: number;
    longitude: number;
    riderEmployeeIds: string[];
    guestCount: number;
  }>;
};

export class CreateCorporateBookingsDto {
  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsArray()
  @ArrayMaxSize(50, { message: 'A batch can contain at most 50 bookings' })
  @ValidateNested({ each: true })
  @Type(() => CorporateBookingItemDto)
  bookings!: CorporateBookingItemDto[];

  /** Display name for the batch (e.g. "Board offsite cabs"). Stored on each booking's notes. */
  @IsOptional()
  @IsString()
  batchName?: string;
}

export class CancelCorporateBookingDto {
  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CorporateBookingQueryDto {
  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  batchId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
