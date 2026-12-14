import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsBoolean,
  Length,
  IsEmail,
} from "class-validator";
import { UserRole } from "../enums";
import { VerificationRejectionItemDto } from "./admin.dto";

export class RequestOtpDto {
  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  countryCode?: string;

  @IsOptional()
  @IsEmail({}, { message: "Invalid email address" })
  email?: string;

  @IsOptional()
  @IsString()
  channel?: "SMS" | "EMAIL";

  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsBoolean()
  isRegister?: boolean;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  companyName?: string;

  @IsOptional()
  @IsString()
  referralCode?: string;

  /**
   * Optional flow marker. `PASSWORD_RESET` requests an OTP for account
   * recovery only: the API answers generically whether or not the identifier
   * is registered and never auto-provisions an account.
   */
  @IsOptional()
  @IsString()
  purpose?: string;
}

export class RequestOtpResponseDto {
  requestId!: string;
  expiresAt!: string;
  retryAfterSeconds!: number;
  message?: string;
}

export class VerifyOtpDto {
  @IsOptional()
  @IsString()
  requestId?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  countryCode?: string;

  @IsOptional()
  @IsEmail({}, { message: "Invalid email address" })
  email?: string;

  @IsNotEmpty({ message: "OTP is required" })
  @IsString()
  @Length(6, 6, { message: "OTP must be 6 digits" })
  otp!: string;

  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsBoolean()
  isRegister?: boolean;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  referralCode?: string;

  /**
   * Optional flow marker. `PASSWORD_RESET` verifies a recovery OTP: the code
   * must have been requested with the same purpose, and verification returns
   * a recovery-only result without issuing session tokens.
   */
  @IsOptional()
  @IsString()
  purpose?: string;
}

export class SocialAuthDto {
  @IsNotEmpty({ message: "Provider is required (GOOGLE or APPLE)" })
  @IsString()
  provider!: "GOOGLE" | "APPLE";

  @IsNotEmpty({ message: "Email address is required" })
  @IsEmail({}, { message: "Invalid email address" })
  email!: string;

  @IsOptional()
  @IsString()
  idToken?: string;

  @IsOptional()
  @IsString()
  token?: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  photoUrl?: string;

  @IsOptional()
  @IsString()
  role?: string;
}

export class LoginDto {
  @IsNotEmpty({ message: "Phone number or email is required" })
  @IsString()
  identifier!: string;

  @IsNotEmpty({ message: "Password is required" })
  @IsString()
  password!: string;

  @IsOptional()
  @IsString()
  role?: string;
}

export class ResetPasswordDto {
  @IsNotEmpty({ message: "Phone number or email is required" })
  @IsString()
  identifier!: string;

  @IsNotEmpty({ message: "OTP is required" })
  @IsString()
  @Length(6, 6, { message: "OTP must be 6 digits" })
  otp!: string;

  @IsNotEmpty({ message: "New password is required" })
  @IsString()
  @Length(6, 100, { message: "Password must be at least 6 characters" })
  password!: string;
}

export class SetPasswordDto {
  @IsOptional()
  @IsString()
  currentPassword?: string;

  @IsNotEmpty({ message: "Password is required" })
  @IsString()
  @Length(6, 100, { message: "Password must be at least 6 characters" })
  password!: string;
}

export class ChangePasswordDto {
  @IsNotEmpty({ message: "Current password is required" })
  @IsString()
  currentPassword!: string;

  @IsNotEmpty({ message: "New password is required" })
  @IsString()
  @Length(6, 100, { message: "Password must be 6-100 characters" })
  newPassword!: string;
}

export class AuthUserDto {
  id!: string;
  phone?: string;
  email?: string;
  role!: UserRole;
  fullName?: string;
  photoUrl?: string;
  isApproved!: boolean;
  hasPassword?: boolean;
  mustChangePassword?: boolean;
  isOnboarded?: boolean;
  vendorProfile?: any;
  driverProfile?: any;
  corporateTenantId?: string;
  corporateRole?: string;
  corporateOfficeIds?: string[];
  corporateEmployeeId?: string;
}

export class AuthResponseDto {
  accessToken!: string;
  refreshToken!: string;
  expiresAt!: string;
  user!: AuthUserDto;
}

export class RefreshTokenDto {
  @IsNotEmpty({ message: "Refresh token is required" })
  @IsString()
  refreshToken!: string;
}

export class LogoutDto {
  @IsNotEmpty({ message: "Refresh token is required for revocation" })
  @IsString()
  refreshToken!: string;
}

export class ReactivateAccountDto {
  @IsNotEmpty({ message: "Reactivation token is required" })
  @IsString()
  reactivationToken!: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;
}

export class RequestProfileContactOtpDto {
  @IsNotEmpty({ message: "Channel (EMAIL or PHONE) is required" })
  @IsString()
  channel!: "EMAIL" | "PHONE";

  @IsNotEmpty({ message: "New email address or phone number is required" })
  @IsString()
  value!: string;
}

export class VerifyProfileContactOtpDto {
  @IsNotEmpty({ message: "Channel (EMAIL or PHONE) is required" })
  @IsString()
  channel!: "EMAIL" | "PHONE";

  @IsNotEmpty({ message: "Email address or phone number is required" })
  @IsString()
  value!: string;

  @IsNotEmpty({ message: "Verification OTP is required" })
  @IsString()
  @Length(4, 8, { message: "OTP must be 4 to 8 characters" })
  otp!: string;
}

export class UserMeResponseDto {
  id!: string;
  phone?: string;
  email?: string;
  role!: UserRole;
  fullName?: string;
  photoUrl?: string;
  status!: string;
  hasPassword?: boolean;
  mustChangePassword?: boolean;
  isOnboarded?: boolean;
  corporateTenantId?: string;
  corporateRole?: string;
  corporateOfficeIds?: string[];
  corporateEmployeeId?: string;
  vendorProfile?: {
    id: string;
    organizationName: string;
    fullName?: string;
    phone?: string;
    address?: string | null;
    gstNumber?: string | null;
    verificationStatus: string;
    verificationType?: string;
    pendingDocumentChanges?: Record<string, any> | null;
    rejectionReason?: string;
    rejectedItems?: VerificationRejectionItemDto[];
    createdAt?: any;
    brandName?: string;
    businessType?: string;
    panNumber?: string;
    city?: string;
    state?: string;
    pincode?: string;
    billingAddress?: string;
    billingEmail?: string;
    monthlyTrips?: string;
    spocDesignation?: string;
    alternatePhone?: string;
    alternateEmail?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    dateOfBirth?: string;
    gender?: string;
    [key: string]: any;
  };
  driverProfile?: {
    id: string;
    fullName?: string;
    phone?: string;
    verificationStatus: string;
    verificationType?: string;
    pendingDocumentChanges?: Record<string, any> | null;
    availabilityStatus: string;
    vehicleType?: string;
    walletBalance?: number;
    isFleetDriver?: boolean;
    fleetId?: string;
    rejectionReason?: string;
    rejectedItems?: VerificationRejectionItemDto[];
    createdAt?: any;
    profilePhotoUrl?: string;
    dlFrontUrl?: string;
    dateOfBirth?: string;
    gender?: string;
    address?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    vehiclePlate?: string;
    vehicleModel?: string;
  };
  createdAt!: string;
}
