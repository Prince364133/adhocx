import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse as SwaggerResponse } from '@nestjs/swagger';
import {
  UpdateAvailabilityDto,
  UpdateDriverProfileDto,
  UpdateBankDetailsDto,
  KycSubmissionDto,
  UploadDocumentDto,
  UploadDocumentResponseDto,
  AuthUserDto,
  UserRole,
  DriverLocationPingDto,
  ValidateFleetCodeDto,
  SubmitDocumentUpdateDto,
} from '@adhocx/contracts';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../../common';
import { DriversService } from './drivers.service';

@ApiTags('Drivers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('drivers')
export class DriversController {
  constructor(private readonly driversService: DriversService) {}

  @Get('profile')
  @Roles(UserRole.DRIVER, UserRole.ADMIN, UserRole.VENDOR)
  @ApiOperation({ summary: 'Get current driver profile' })
  async getProfile(@CurrentUser() user: AuthUserDto) {
    return this.driversService.getProfile(user.id);
  }

  @Patch('profile')
  @Roles(UserRole.DRIVER, UserRole.ADMIN, UserRole.VENDOR)
  @ApiOperation({ summary: 'Update driver profile details' })
  async updateProfile(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: UpdateDriverProfileDto,
  ) {
    return this.driversService.updateProfile(user.id, dto);
  }

  @Patch('bank-details')
  @Roles(UserRole.DRIVER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update driver bank payout details' })
  async updateBankDetails(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: UpdateBankDetailsDto,
  ) {
    return this.driversService.updateBankDetails(user.id, dto);
  }

  @Get('trust-score')
  @Roles(UserRole.DRIVER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get driver performance and trust score 100-point breakdown' })
  async getTrustScore(@CurrentUser() user: AuthUserDto) {
    return this.driversService.getTrustScoreBreakdown(user.id);
  }

  @Patch('availability')
  @Roles(UserRole.DRIVER)
  @ApiOperation({ summary: 'Update driver availability status and location' })
  async updateAvailability(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: UpdateAvailabilityDto,
  ) {
    return this.driversService.updateAvailability(user.id, dto);
  }

  @Post('location')
  @Roles(UserRole.DRIVER)
  @ApiOperation({
    summary:
      'Idle location heartbeat while AVAILABLE (every ~30 s). Only GPS-quality fixes make the driver dispatchable; returns { indexed, reason? }',
  })
  async reportLocation(@CurrentUser() user: AuthUserDto, @Body() dto: DriverLocationPingDto) {
    return this.driversService.reportLocation(user.id, dto);
  }

  @Post('kyc')
  @Roles(UserRole.DRIVER, UserRole.ADMIN, UserRole.VENDOR)
  @ApiOperation({ summary: 'Submit driver KYC details for verification' })
  async submitKyc(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: KycSubmissionDto,
  ) {
    return this.driversService.submitKyc(user.id, dto);
  }

  @Get('me/incentives')
  @Roles(UserRole.DRIVER)
  @ApiOperation({ summary: 'List active fleet incentives and progress for current fleet driver (no earnings exposed)' })
  async getMyIncentives(@CurrentUser() user: AuthUserDto) {
    return this.driversService.getMyFleetIncentives(user.id);
  }

  @Post('fleet-code/validate')
  @Roles(UserRole.DRIVER)
  @ApiOperation({ summary: 'Validate Fleet Code and associate current driver with the fleet (one-fleet rule)' })
  async validateFleetCode(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: ValidateFleetCodeDto,
  ) {
    return this.driversService.validateAndAssociateFleetCode(user.id, dto);
  }

  @Post('documents/upload')
  @Roles(UserRole.DRIVER, UserRole.ADMIN, UserRole.VENDOR)
  @UseInterceptors(
    FileInterceptor('document', {
      limits: {
        fileSize: 10 * 1024 * 1024, // 10MB
        files: 1,
      },
    }),
  )
  @ApiOperation({ summary: 'Upload a driver KYC document to Cloudflare R2 (supports multipart/form-data or base64 JSON)' })
  @SwaggerResponse({ status: 201, type: UploadDocumentResponseDto, description: 'Document uploaded successfully' })
  async uploadDocument(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: UploadDocumentDto,
    @UploadedFile() file?: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  ) {
    return this.driversService.uploadDocument(user.id, dto, file);
  }

  @Post('documents/submit-update')
  @Roles(UserRole.DRIVER, UserRole.ADMIN, UserRole.VENDOR)
  @ApiOperation({
    summary:
      'Submit re-uploaded documents for Document Update Verification (sets driver OFFLINE until approved)',
  })
  async submitDocumentUpdate(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: SubmitDocumentUpdateDto,
  ) {
    return this.driversService.submitDocumentUpdate(user.id, dto);
  }
}
