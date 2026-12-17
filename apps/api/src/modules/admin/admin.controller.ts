import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse as SwaggerResponse } from '@nestjs/swagger';
import {
  AdminDriverQueryDto,
  AdminDriverDateRangeQueryDto,
  AdminDriverAnalyticsQueryDto,
  AdminDriverTripsQueryDto,
  AdminVendorQueryDto,
  VerifyDriverKycDto,
  RejectDriverKycDto,
  ReviewDriverBankDto,
  SuspendDriverDto,
  ReactivateDriverDto,
  VerifyVendorDto,
  RejectVendorDto,
  CreateVendorDto,
  AuthUserDto,
  UserRole,
} from '@adhocx/contracts';
import { UserStatus as PrismaUserStatus } from '@prisma/client';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../../common';
import { AdminService } from './admin.service';

@ApiTags('Admin Operations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  // --- Driver Verification Workflows ---

  @Get('drivers/summary')
  @ApiOperation({ summary: 'Get authoritative driver counts by KYC status and fleet role' })
  @SwaggerResponse({ status: 200, description: 'Driver summary statistics retrieved' })
  async getDriverSummary() {
    return this.adminService.getDriverSummary();
  }

  @Get('drivers')
  @ApiOperation({ summary: 'List drivers for verification and operational review' })
  @SwaggerResponse({ status: 200, description: 'Paginated list of drivers' })
  async listDrivers(@Query() query: AdminDriverQueryDto) {
    return this.adminService.listDrivers(query);
  }

  @Get('drivers/:id')
  @ApiOperation({ summary: 'Get full driver details including vehicles, KYC documents, KPIs, and reviews' })
  @SwaggerResponse({ status: 200, description: 'Driver details retrieved' })
  async getDriverDetails(
    @Param('id') id: string,
    @CurrentUser() user: AuthUserDto,
    @Query() query: AdminDriverDateRangeQueryDto,
  ) {
    return this.adminService.getDriverDetails(id, user.role, query);
  }

  @Get('drivers/:id/analytics')
  @ApiOperation({ summary: 'Get driver-scoped route performance and trip frequency analytics' })
  @SwaggerResponse({ status: 200, description: 'Driver analytics retrieved' })
  async getDriverAnalytics(
    @Param('id') id: string,
    @Query() query: AdminDriverAnalyticsQueryDto,
  ) {
    return this.adminService.getDriverAnalytics(id, query);
  }

  @Get('drivers/:id/availability-logs')
  @ApiOperation({ summary: 'Get driver availability logs and active hours breakdown' })
  @SwaggerResponse({ status: 200, description: 'Driver availability logs retrieved' })
  async getDriverAvailabilityLogs(
    @Param('id') id: string,
    @Query() query: AdminDriverDateRangeQueryDto,
  ) {
    return this.adminService.getDriverAvailabilityLogs(id, query);
  }

  @Get('drivers/:id/trips')
  @ApiOperation({ summary: 'Get unified driver trips (on-demand + corporate) with customer details' })
  @SwaggerResponse({ status: 200, description: 'Driver unified trips retrieved' })
  async getDriverUnifiedTrips(
    @Param('id') id: string,
    @Query() query: AdminDriverTripsQueryDto,
  ) {
    return this.adminService.getDriverUnifiedTrips(id, query);
  }

  @Get('trips/:id/route-geometry')
  @ApiOperation({ summary: 'Get trip pickup/drop coordinates, recorded GPS breadcrumbs, and road polyline' })
  @SwaggerResponse({ status: 200, description: 'Trip route geometry retrieved' })
  async getTripRouteGeometry(@Param('id') id: string) {
    return this.adminService.getTripRouteGeometry(id);
  }

  @Patch('drivers/:id')
  @ApiOperation({ summary: 'Update driver profile details (admin override)' })
  @SwaggerResponse({ status: 200, description: 'Driver details updated' })
  async updateDriver(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { fullName?: string; phone?: string; vehiclePlate?: string; vehicleModel?: string; vehicleType?: string },
  ) {
    return this.adminService.updateDriver(id, admin.id, dto);
  }

  @Patch('drivers/:id/availability')
  @ApiOperation({ summary: 'Toggle driver availability status (AVAILABLE / OFFLINE)' })
  @SwaggerResponse({ status: 200, description: 'Driver availability updated' })
  async updateDriverAvailability(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { availabilityStatus: 'AVAILABLE' | 'OFFLINE' },
  ) {
    return this.adminService.updateDriverAvailability(id, admin.id, dto.availabilityStatus);
  }

  @Post('drivers/:id/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve driver KYC (UNDER_REVIEW -> VERIFIED)' })
  @SwaggerResponse({ status: 200, description: 'Driver verified successfully' })
  async verifyDriver(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: VerifyDriverKycDto,
  ) {
    return this.adminService.verifyDriver(id, admin.id, dto);
  }

  @Post('drivers/:id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject driver KYC with mandatory reason (UNDER_REVIEW -> REJECTED)' })
  @SwaggerResponse({ status: 200, description: 'Driver rejected' })
  async rejectDriver(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: RejectDriverKycDto,
  ) {
    return this.adminService.rejectDriver(id, admin.id, dto);
  }

  @Post('drivers/:id/bank-review')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve or reject submitted driver bank account details' })
  @SwaggerResponse({ status: 200, description: 'Driver bank details verification status updated' })
  async reviewDriverBank(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: ReviewDriverBankDto,
  ) {
    return this.adminService.reviewDriverBank(id, admin.id, dto);
  }

  @Post('drivers/:id/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Suspend verified driver (VERIFIED -> SUSPENDED)' })
  @SwaggerResponse({ status: 200, description: 'Driver suspended' })
  async suspendDriver(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: SuspendDriverDto,
  ) {
    return this.adminService.suspendDriver(id, admin.id, dto);
  }

  @Post('drivers/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reactivate suspended driver (SUSPENDED -> VERIFIED)' })
  @SwaggerResponse({ status: 200, description: 'Driver reactivated' })
  async reactivateDriver(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: ReactivateDriverDto,
  ) {
    return this.adminService.reactivateDriver(id, admin.id, dto);
  }

  @Post('drivers/:id/clear-cooldown')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Lift an active dispatch cooldown and reset the decline streak' })
  @SwaggerResponse({ status: 200, description: 'Cooldown cleared' })
  async clearDriverCooldown(@Param('id') id: string, @CurrentUser() admin: AuthUserDto) {
    return this.adminService.clearDriverCooldown(id, admin.id);
  }

  @Post('drivers/:id/documents')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('document', {
      limits: {
        fileSize: 10 * 1024 * 1024, // 10MB
        files: 1,
      },
    }),
  )
  @ApiOperation({ summary: 'Admin manually uploads or replaces a driver KYC document to R2' })
  @SwaggerResponse({ status: 200, description: 'Driver document uploaded successfully' })
  async uploadDriverDocument(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    @Body() dto: { documentType?: string; notes?: string },
  ) {
    return this.adminService.uploadDriverDocument(id, admin.id, dto?.documentType || '', file, dto?.notes);
  }

  @Delete('drivers/:id/documents/:documentType')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin removes a manually uploaded driver KYC document slot' })
  @SwaggerResponse({ status: 200, description: 'Driver document slot cleared' })
  async removeDriverDocument(
    @Param('id') id: string,
    @Param('documentType') documentType: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.removeDriverDocument(id, admin.id, documentType);
  }

  // --- Vendor Verification Workflows ---

  @Post('vendors')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Manually onboard and create a new vendor account' })
  @SwaggerResponse({ status: 201, description: 'Vendor created successfully' })
  async createVendor(
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: CreateVendorDto,
  ) {
    return this.adminService.createVendor(admin.id, dto);
  }

  @Get('vendors')
  @ApiOperation({ summary: 'List vendors for onboarding review' })
  @SwaggerResponse({ status: 200, description: 'Paginated list of vendors' })
  async listVendors(@Query() query: AdminVendorQueryDto) {
    return this.adminService.listVendors(query);
  }

  @Get('vendors/:id')
  @ApiOperation({ summary: 'Get full vendor details including requirements' })
  @SwaggerResponse({ status: 200, description: 'Vendor details retrieved' })
  async getVendorDetails(@Param('id') id: string) {
    return this.adminService.getVendorDetails(id);
  }

  @Get('vendors/:id/fulfillment')
  @ApiOperation({ summary: 'Get trip fulfillment and arrived driver details for a vendor' })
  @SwaggerResponse({ status: 200, description: 'Vendor fulfillment details retrieved' })
  async getVendorFulfillment(@Param('id') id: string) {
    return this.adminService.getVendorFulfillment(id);
  }

  @Get('vendors/:id/intelligence')
  @ApiOperation({ summary: 'Get vendor booking cadence, escrow timeline & corporate proxy linkage' })
  @SwaggerResponse({ status: 200, description: 'Vendor intelligence retrieved' })
  async getVendorIntelligence(@Param('id') id: string) {
    return this.adminService.getVendorIntelligence(id);
  }

  @Get('companies/:id/intelligence')
  @ApiOperation({ summary: 'Get corporate ETS route telemetry, safety feedback, request queues & policy audit' })
  @SwaggerResponse({ status: 200, description: 'Corporate ETS intelligence retrieved' })
  async getCorporateIntelligence(@Param('id') id: string) {
    return this.adminService.getCorporateIntelligence(id);
  }

  @Patch('vendors/:id')
  @ApiOperation({ summary: 'Update vendor profile details (admin override)' })
  @SwaggerResponse({ status: 200, description: 'Vendor details updated' })
  async updateVendor(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { organizationName?: string; fullName?: string; phone?: string; gstNumber?: string; address?: string },
  ) {
    return this.adminService.updateVendor(id, admin.id, dto);
  }

  @Post('vendors/:id/wallet-adjustment')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin manual credit or debit adjustment on a vendor wallet with ledger & audit trail' })
  async adjustVendorWallet(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { amount: number; entryType: 'CREDIT' | 'DEBIT'; referenceRef?: string; notes: string },
  ) {
    return this.adminService.adjustVendorWallet(id, admin.id, dto);
  }

  @Get('vendors/:id/documents')
  @ApiOperation({ summary: 'List signed KYC documents for a vendor' })
  async getVendorDocuments(@Param('id') id: string) {
    return this.adminService.getEntityDocuments('VENDOR', id);
  }

  @Post('vendors/:id/documents')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('document', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiOperation({ summary: 'Admin manually uploads or replaces a vendor KYC document or logo' })
  async uploadVendorDocument(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    @Body() dto: { documentType?: string; notes?: string },
  ) {
    return this.adminService.uploadEntityDocument('VENDOR', id, admin.id, dto?.documentType || '', file, dto?.notes);
  }

  @Delete('vendors/:id/documents/:documentType')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin removes a manually uploaded vendor KYC document slot' })
  async removeVendorDocument(
    @Param('id') id: string,
    @Param('documentType') documentType: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.removeEntityDocument('VENDOR', id, admin.id, documentType);
  }

  @Get('fleets/:id/documents')
  @ApiOperation({ summary: 'List signed partner documents for a fleet' })
  async getFleetDocuments(@Param('id') id: string) {
    return this.adminService.getEntityDocuments('FLEET', id);
  }

  @Post('fleets/:id/documents')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('document', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiOperation({ summary: 'Admin manually uploads or replaces a fleet partner document' })
  async uploadFleetDocument(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    @Body() dto: { documentType?: string; notes?: string },
  ) {
    return this.adminService.uploadEntityDocument('FLEET', id, admin.id, dto?.documentType || '', file, dto?.notes);
  }

  @Delete('fleets/:id/documents/:documentType')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin removes a fleet partner document slot' })
  async removeFleetDocument(
    @Param('id') id: string,
    @Param('documentType') documentType: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.removeEntityDocument('FLEET', id, admin.id, documentType);
  }

  @Get('corporates/:id/documents')
  @ApiOperation({ summary: 'List signed legal & KYC documents for a corporate tenant' })
  async getCorporateDocuments(@Param('id') id: string) {
    return this.adminService.getEntityDocuments('CORPORATE', id);
  }

  @Post('corporates/:id/documents')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('document', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiOperation({ summary: 'Admin manually uploads or replaces a corporate tenant KYC/legal document' })
  async uploadCorporateDocument(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    @Body() dto: { documentType?: string; notes?: string },
  ) {
    return this.adminService.uploadEntityDocument('CORPORATE', id, admin.id, dto?.documentType || '', file, dto?.notes);
  }

  @Delete('corporates/:id/documents/:documentType')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin removes a corporate tenant KYC/legal document slot' })
  async removeCorporateDocument(
    @Param('id') id: string,
    @Param('documentType') documentType: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.removeEntityDocument('CORPORATE', id, admin.id, documentType);
  }

  @Get('vehicles')
  @ApiOperation({ summary: 'List vehicles for Admin Verification Center and fleet oversight' })
  async listVehicles(
    @Query('status') status?: string,
    @Query('fleetId') fleetId?: string,
    @Query('scope') scope?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.listVehicles({
      status,
      fleetId,
      scope,
      search,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Get('vehicles/:id')
  @ApiOperation({ summary: 'Get detailed vehicle metadata, owning fleet, and signed compliance docs' })
  async getVehicleDetails(@Param('id') id: string) {
    return this.adminService.getVehicleDetails(id);
  }

  @Post('vehicles/:id/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve a fleet/driver vehicle for active shifts and dispatch' })
  async verifyVehicle(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto?: { notes?: string; verifiedChecklist?: string[] },
  ) {
    return this.adminService.verifyVehicle(id, admin.id, dto);
  }

  @Post('vehicles/:id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline a vehicle application with reasons and flagged document items' })
  async rejectVehicle(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { reason: string; rejectedItems?: Array<{ key: string; label: string; category: string; note?: string }> },
  ) {
    return this.adminService.rejectVehicle(id, admin.id, dto);
  }

  @Get('vehicles/:id/documents')
  @ApiOperation({ summary: 'List signed compliance documents for a specific vehicle' })
  async getVehicleDocuments(@Param('id') id: string) {
    return this.adminService.getEntityDocuments('VEHICLE', id);
  }

  @Post('vehicles/:id/documents')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('document', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiOperation({ summary: 'Admin manually uploads or replaces a vehicle compliance document' })
  async uploadVehicleDocument(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    @Body() dto: { documentType?: string; notes?: string },
  ) {
    return this.adminService.uploadEntityDocument('VEHICLE', id, admin.id, dto?.documentType || '', file, dto?.notes);
  }

  @Delete('vehicles/:id/documents/:documentType')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin removes a vehicle compliance document slot' })
  async removeVehicleDocument(
    @Param('id') id: string,
    @Param('documentType') documentType: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.removeEntityDocument('VEHICLE', id, admin.id, documentType);
  }

  @Post('media/upload')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiOperation({ summary: 'General Admin file upload for blogs, banners, and support ticket attachments' })
  async uploadAdminMedia(
    @CurrentUser() admin: AuthUserDto,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    @Body() dto: { purpose?: string },
  ) {
    return this.adminService.uploadGeneralMedia(admin.id, file, dto?.purpose);
  }

  @Post('vendors/:id/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify vendor organization' })
  @SwaggerResponse({ status: 200, description: 'Vendor verified successfully' })
  async verifyVendor(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: VerifyVendorDto,
  ) {
    return this.adminService.verifyVendor(id, admin.id, dto);
  }

  @Post('vendors/:id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject vendor organization with mandatory reason' })
  @SwaggerResponse({ status: 200, description: 'Vendor rejected' })
  async rejectVendor(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: RejectVendorDto,
  ) {
    return this.adminService.rejectVendor(id, admin.id, dto);
  }

  @Delete('vendors/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Permanently delete vendor account and cascade records' })
  @SwaggerResponse({ status: 200, description: 'Vendor deleted permanently' })
  async deleteVendor(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.deleteVendor(id, admin.id);
  }

  // --- Platform User Management Workflows ---

  @Get('users')
  @ApiOperation({ summary: 'List platform users with filtering, role, status, and search' })
  @SwaggerResponse({ status: 200, description: 'Paginated list of platform users' })
  async listUsers(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('status') status?: string,
    @Query('role') role?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.listUsers({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
      status,
      role,
      search,
    });
  }

  @Get('users/:id')
  @ApiOperation({ summary: 'Get full user details including orders, location, and activity history' })
  @SwaggerResponse({ status: 200, description: 'User profile details retrieved' })
  async getUserDetails(@Param('id') id: string) {
    return this.adminService.getUserDetails(id);
  }

  @Patch('users/:id')
  @ApiOperation({ summary: 'Update user profile details' })
  @SwaggerResponse({ status: 200, description: 'User profile updated' })
  async updateUser(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { fullName?: string; phone?: string; email?: string; status?: any; address?: string },
  ) {
    return this.adminService.updateUser(id, admin.id, dto);
  }

  @Post('users/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update user account status (ACTIVE, SUSPENDED, DEACTIVATED)' })
  @SwaggerResponse({ status: 200, description: 'User status updated' })
  async updateUserStatus(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { status: PrismaUserStatus; reason?: string },
  ) {
    return this.adminService.updateUserStatus(id, admin.id, dto.status, dto.reason);
  }

  @Post('vendors/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update vendor account status (ACTIVE, SUSPENDED, DEACTIVATED, VERIFIED)' })
  @SwaggerResponse({ status: 200, description: 'Vendor status updated' })
  async updateVendorStatus(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { status: string; reason?: string },
  ) {
    return this.adminService.updateVendorStatus(id, admin.id, dto.status, dto.reason);
  }

  @Delete('users/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Permanently delete user account and cascade records' })
  @SwaggerResponse({ status: 200, description: 'User deleted permanently' })
  async deleteUser(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.deleteUser(id, admin.id);
  }

  @Post('drivers/bulk-delete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Permanently delete multiple drivers and associated user accounts' })
  @SwaggerResponse({ status: 200, description: 'Bulk driver deletion completed' })
  async bulkDeleteDrivers(
    @Body() body: { driverIds?: string[] },
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.bulkDeleteDrivers(body?.driverIds || [], admin.id);
  }

  @Delete('drivers/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Permanently delete driver and associated user account from database' })
  @SwaggerResponse({ status: 200, description: 'Driver deleted permanently' })
  async deleteDriver(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.deleteDriver(id, admin.id);
  }

  // --- Platform Analytics & Audit Logs ---

  @Get('metrics')
  @ApiOperation({ summary: 'Get operational KPI metrics across the platform' })
  @SwaggerResponse({ status: 200, description: 'KPI metrics retrieved' })
  async getMetrics() {
    return this.adminService.getOperationalMetrics();
  }

  @Get('dashboard/business')
  @ApiOperation({ summary: 'Get comprehensive 6-section Document 1 Business Dashboard metrics & alerts' })
  @SwaggerResponse({ status: 200, description: '6-section business dashboard retrieved' })
  async getBusinessDashboard(
    @Query('range') range?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.adminService.getBusinessDashboard(range, startDate, endDate);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Get platform audit logs with optional filters and before/after diffs' })
  @SwaggerResponse({ status: 200, description: 'Audit logs retrieved' })
  async getAuditLogs(
    @Query('limit') limit?: number,
    @Query('entityName') entityName?: string,
    @Query('actorRole') actorRole?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.getAuditLogs({
      limit: limit ? Number(limit) : 50,
      entityName,
      actorRole,
      from,
      to,
      search,
    });
  }

  @Get('app-version')
  @ApiOperation({ summary: 'List mobile app version and force-update configurations' })
  async listAppVersionConfigs() {
    return this.adminService.listAppVersionConfigs();
  }

  @Put('app-version')
  @ApiOperation({ summary: 'Create or update mobile app version and force-update release gate' })
  async upsertAppVersionConfig(
    @CurrentUser() admin: AuthUserDto,
    @Body()
    dto: {
      platform: string;
      latestVersionName: string;
      latestVersionCode: number;
      minSupportedVersionCode: number;
      forceUpdate?: boolean;
      releaseNotes?: string[];
      apkUrl?: string;
      playStoreUrl?: string;
      isActive?: boolean;
    },
  ) {
    return this.adminService.upsertAppVersionConfig(admin.id, dto);
  }

  @Get('safety/trip-sos')
  @ApiOperation({ summary: 'List marketplace TripSosAlert emergencies for Admin SOS Command Centre' })
  async listTripSosAlerts(
    @Query('status') status?: string,
    @Query('limit') limit?: number,
  ) {
    return this.adminService.listTripSosAlerts(status, limit ? Number(limit) : 100);
  }

  @Post('safety/trip-sos/:id/acknowledge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Acknowledge a marketplace TripSosAlert incident' })
  async acknowledgeTripSosAlert(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto?: { notes?: string },
  ) {
    return this.adminService.acknowledgeTripSosAlert(id, admin.id, dto?.notes);
  }

  @Post('safety/trip-sos/:id/resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Resolve or mark false alarm for a marketplace TripSosAlert incident' })
  async resolveTripSosAlert(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto?: { notes?: string; outcome?: 'RESOLVED' | 'FALSE_ALARM' },
  ) {
    return this.adminService.resolveTripSosAlert(id, admin.id, dto?.notes, dto?.outcome);
  }

  // --- Platform Finance & Accounting Workflows ---

  @Get('finance/dashboard')
  @ApiOperation({ summary: 'Get aggregated financial dashboard metrics, revenue trends, and driver payouts' })
  async getFinanceDashboard(
    @Query('range') range?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.adminService.getFinanceDashboard(range, startDate, endDate);
  }

  @Get('finance/transactions')
  @ApiOperation({ summary: 'Get unified financial transactions with pagination and search' })
  async getFinanceTransactions(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('range') range?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.adminService.getFinanceTransactions({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
      status,
      search,
      range,
      startDate,
      endDate,
    });
  }

  @Get('finance/driver/:id')
  @ApiOperation({ summary: 'Get individual driver earnings, payout history, and ledger breakdown' })
  async getDriverFinancialHistory(@Param('id') id: string) {
    return this.adminService.getDriverFinancialHistory(id);
  }

  @Get('finance/sync-status')
  @ApiOperation({ summary: 'Get authoritative last sync timestamp, failed transactions, and retry history' })
  async getFinanceSyncStatus() {
    return this.adminService.getFinanceSyncStatus();
  }

  @Get('finance/cancellation-charges')
  @ApiOperation({ summary: 'Get cancellation charge analytics: amounts charged to vendors, driver shares, and platform profit per trip' })
  async getCancellationCharges(
    @Query('range') range?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.adminService.getCancellationCharges(range, startDate, endDate);
  }

  @Get('finance/enterprise-summary')
  @ApiOperation({ summary: 'Get Driver Subscription revenue, Quote-to-Trip conversion funnel & unified Bank Verification Ledger' })
  async getFinanceEnterpriseSummary() {
    return this.adminService.getFinanceEnterpriseSummary();
  }

  @Post('finance/transactions/:type/:id/retry')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retry or re-reconcile a failed settlement, payout, payment, or provider sync event' })
  async retryFailedTransaction(
    @Param('type') type: string,
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
  ) {
    return this.adminService.retryFailedTransaction(type, id, admin.id);
  }

  // --- Reports & Operational SLA Telemetry ---

  @Get('reports/corridors')
  @Get('corridors')
  @ApiOperation({ summary: 'Get corridor demand density and route fulfillment analytics' })
  async getCorridors(@Query('range') range?: string) {
    return this.adminService.getCorridorAnalytics(range);
  }

  @Get('reports/trips')
  @ApiOperation({ summary: 'Get monthly trip frequency and an optional selected-day trip report' })
  async getTripFrequencyReport(
    @Query('year') year?: string,
    @Query('month') month?: string,
    @Query('day') day?: string,
  ) {
    return this.adminService.getTripFrequencyReport(year, month, day);
  }

  @Get('reports/trips/weekly')
  @ApiOperation({ summary: 'Get a Monday-to-Sunday trip report and an optional selected-day report' })
  async getWeeklyTripFrequencyReport(
    @Query('weekStart') weekStart: string,
    @Query('day') day?: string,
  ) {
    return this.adminService.getWeeklyTripFrequencyReport(weekStart, day);
  }

  @Get('reports/frequency-cohorts')
  @ApiOperation({ summary: 'Get customer & vendor booking frequency cohorts (Daily, Weekly, Monthly, Dormant)' })
  async getFrequencyCohorts() {
    return this.adminService.getFrequencyCohorts();
  }

  @Get('trips/lifecycle')
  @ApiOperation({ summary: 'List trips with end-to-end lifecycle duration & unit economics' })
  async getTripsLifecycle(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.listTripsLifecycle({
      status,
      search,
      fromDate,
      toDate,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Get('trips/:id/lifecycle')
  @ApiOperation({ summary: 'Get complete end-to-end lifecycle timeline, waves, offers & economics for a trip' })
  async getTripLifecycleDetail(@Param('id') id: string) {
    return this.adminService.getTripLifecycleDetail(id);
  }

  @Get('requirements/overview')
  @ApiOperation({ summary: 'List requirements with sourcing status, dispatch waves & linked trips' })
  async getRequirementsOverview(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getRequirementsOverview({
      status,
      search,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Get('reports/financial-companies')
  @ApiOperation({ summary: 'List all available companies (vendors and corporate tenants) sorted A-Z for financial metrics' })
  async getFinancialCompanies() {
    return this.adminService.getFinancialCompanies();
  }

  @Get('reports/financial-daily')
  @ApiOperation({ summary: 'Get date-filtered booking volume, settled payouts, and active escrow holds' })
  async getDailyFinancialReport(
    @Query('date') date: string,
    @Query('companyId') companyId?: string,
    @Query('companyType') companyType?: string,
  ) {
    return this.adminService.getDailyFinancialReport(date, companyId, companyType);
  }

  @Get('reports/analytics-trends')
  @Get('analytics/trends')
  @ApiOperation({ summary: 'Get comprehensive real-time business analytics and trends with date filters' })
  async getAnalyticsTrends(
    @Query('range') range?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.adminService.getAnalyticsTrends(range, startDate, endDate);
  }

  @Get('reports/analytics')
  @Get('reports')
  @ApiOperation({ summary: 'Get operational SLA performance and driver payout metrics' })
  async getOperationalReports() {
    return this.adminService.getOperationalReports();
  }

  // --- Operational Helpdesk & Support Interventions ---

  @Get('support/tickets')
  @ApiOperation({ summary: 'List support helpdesk and conflict tickets' })
  async getSupportTickets(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
  ) {
    return this.adminService.getSupportTickets(status, search, category);
  }

  @Post('support/tickets/:id/assign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Assign a support ticket across On-Demand, Corporate, or Fleet desks to a handler' })
  async assignSupportTicket(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { desk?: 'ondemand' | 'corporate' | 'fleet'; assigneeId?: string; assigneeName?: string },
  ) {
    return this.adminService.assignSupportTicket(id, admin.id, dto);
  }

  @Post('support/tickets/:id/resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Resolve support helpdesk ticket' })
  async resolveSupportTicket(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { status: 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED'; notes?: string },
  ) {
    return this.adminService.resolveSupportTicket(id, admin.id, dto);
  }
}
