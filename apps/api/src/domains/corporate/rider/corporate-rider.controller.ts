import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Optional,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UserRole } from '@adhocx/contracts';
import { CorporateRiderService } from './corporate-rider.service';
import { CorporateAddressRequestService, SubmitAddressRequestDto } from '../address-requests/corporate-address-request.service';
import { CorporateEmergencyContactService } from '../emergency-contacts/corporate-emergency-contact.service';
import { CorporateNoShowService } from '../no-shows/corporate-no-show.service';
import {
  CorporateManagerRequestsService,
  ManualTripRequestInput,
} from '../tenants/corporate-manager-requests.service';
import {
  CreateSupportTicketDto,
  SubmitSafeReachDto,
  SubmitTripFeedbackDto,
} from './corporate-rider.types';

@ApiTags('Corporate Rider Self-Service')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('corporate/me')
export class CorporateRiderController {
  constructor(
    private readonly riderService: CorporateRiderService,
    @Optional() private readonly managerRequests?: CorporateManagerRequestsService,
    @Optional() private readonly addressRequestService?: CorporateAddressRequestService,
    @Optional() private readonly emergencyContactService?: CorporateEmergencyContactService,
    @Optional() private readonly noShowService?: CorporateNoShowService,
  ) {}

  @Get()
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get current commuter profile, tenant and office details' })
  async getProfile(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderProfile(userId);
  }

  @Patch()
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update current commuter profile details and default pickup location' })
  async updateProfile(
    @Req() req: any,
    @Body()
    body: {
      fullName?: string;
      email?: string;
      homeAddress?: string;
      landmark?: string;
      latitude?: number;
      longitude?: number;
    },
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.updateRiderProfile(userId, body);
  }

  @Get('locations')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get all registered pickup/drop locations for the authenticated employee' })
  async getLocations(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderLocations(userId);
  }

  @Get('requests')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Get the employee no-show status and manager request history' })
  async getManagerRequestSummary(@Req() req: any) {
    return this.managerRequests!.getEmployeeRequestSummary(req.user?.id || req.user?.sub);
  }

  @Post('requests/id-unblock')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Request employee ID unblock after three consecutive no-shows' })
  async requestIdUnblock(@Req() req: any) {
    return this.managerRequests!.submitIdUnblockRequest(req.user?.id || req.user?.sub);
  }

  @Post('requests/address-change')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Submit an address change request for manager review' })
  async requestAddressChange(
    @Req() req: any,
    @Body() body: { requestedAddress: string; reason?: string },
  ) {
    return this.managerRequests!.submitAddressChangeRequest(
      req.user?.id || req.user?.sub,
      body?.requestedAddress,
      body?.reason,
    );
  }

  @Post('requests/address-reverse-geocode')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Look up address details for a selected map coordinate' })
  async reverseGeocodeAddress(
    @Body() body: { latitude: number; longitude: number },
  ) {
    return this.addressRequestService!.reverseGeocodeAddress(
      body?.latitude,
      body?.longitude,
    );
  }

  @Post('requests/address-geocode')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Find map coordinates for an address being edited' })
  async geocodeAddress(@Body() body: { address: string }) {
    return this.addressRequestService!.geocodeAddress(body?.address);
  }

  @Post('requests/address-autocomplete')
  @Roles(UserRole.EMPLOYEE)
  async autocompleteAddress(@Body() body: { input: string }) {
    return this.addressRequestService!.autocompleteAddress(body?.input);
  }

  @Post('requests/address-place-details')
  @Roles(UserRole.EMPLOYEE)
  async addressPlaceDetails(@Body() body: { placeId: string }) {
    return this.addressRequestService!.placeDetails(body?.placeId);
  }

  @Post('requests/manual-trip')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Submit a manual trip request for manager review' })
  async requestManualTrip(@Req() req: any, @Body() body: ManualTripRequestInput) {
    return this.managerRequests!.submitManualTripRequest(req.user?.id || req.user?.sub, body);
  }

  @Get('schedule')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get upcoming 7-day shift rides schedule and modification cutoff status' })
  async getSchedule(
    @Req() req: any,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderSchedule(userId, startDate, endDate);
  }

  @Get('no-shows')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get the authenticated commuter’s monthly no-show count, history, block status, and reactivation status' })
  async getNoShows(
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const userId = req.user?.id || req.user?.sub;
    if (this.noShowService && limit === undefined && offset === undefined) {
      const monthly = await this.noShowService.listMyNoShows(userId);
      return {
        ...monthly,
        count: monthly.monthlyCount,
        accessBlockedByNoShows: monthly.blocked,
        reactivationRequest: monthly.reactivation,
      };
    }
    return this.riderService.getRiderNoShows(
      userId,
      limit ? Number.parseInt(limit, 10) : 100,
      offset ? Number.parseInt(offset, 10) : 0,
    );
  }

  @Post('no-shows/reactivation-request')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Submit a No-Show transportation reactivation request for manager review' })
  async submitNoShowReactivationRequest(
    @Req() req: any,
    @Body() body: { explanation?: string },
  ) {
    if (typeof body?.explanation !== 'string') {
      throw new BadRequestException('An explanation is required');
    }
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.submitNoShowReactivationRequest(
      userId,
      body.explanation,
    );
  }

  @Get('trips')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get completed, cancelled and no-show commuter trips with driver, vehicle and OTP details' })
  async getTrips(
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderTrips(
      userId,
      limit ? parseInt(limit, 10) : 20,
      offset ? parseInt(offset, 10) : 0,
      { historyOnly: true },
    );
  }

  @Get('trips/next')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Next active or upcoming trip card with driver, vehicle and boarding OTP (EMP-02-01)' })
  async getNextTrip(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderNextTrip(userId);
  }

  @Get('trips/:id/tracking')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Live real-time trip tracking with GPS, ETA, dwell timer and dynamic QR token' })
  async getTripTracking(@Req() req: any, @Param('id') id: string) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderTripTracking(userId, id);
  }

  @Post('trips/:id/cancel')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Cancel or opt-out of an upcoming commuter route stop' })
  async cancelTripStop(
    @Req() req: any,
    @Param('id') stopId: string,
    @Body() body: { reason?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.cancelRiderStop(userId, stopId, body?.reason);
  }

  @Post('trips/:id/safe-reach')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Confirm safe residence entry for late-night female commuters' })
  async submitSafeReach(
    @Req() req: any,
    @Param('id') stopId: string,
    @Body() dto: SubmitSafeReachDto,
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.submitSafeReach(userId, stopId, dto);
  }

  @Post('trips/:id/feedback')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Submit safety feedback and 1-5 star rating for completed ride' })
  async submitFeedback(
    @Req() req: any,
    @Param('id') stopId: string,
    @Body() dto: SubmitTripFeedbackDto,
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.submitTripFeedback(userId, stopId, dto);
  }

  @Post('tickets')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Submit commuter support ticket with auto-calculated SLA' })
  async createTicket(@Req() req: any, @Body() dto: CreateSupportTicketDto) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.createSupportTicket(userId, dto);
  }

  @Get('tickets')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List commuter support tickets' })
  async getTickets(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderSupportTickets(userId);
  }

  @Post('address-requests')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Submit an address-change request for manager approval (does not update the registered address)' })
  async submitAddressRequest(@Req() req: any, @Body() dto: SubmitAddressRequestDto) {
    const userId = req.user?.id || req.user?.sub;
    return this.addressRequestService!.submitAddressRequest(userId, dto);
  }

  @Get('address-requests')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List the authenticated employee\'s address-change request history' })
  async getAddressRequests(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.addressRequestService!.listMyAddressRequests(userId);
  }

  @Get('notifications')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List commuter notification events' })
  async getNotifications(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderNotifications(userId);
  }

  // ---------------------------------------------------------------------------
  // Employee emergency contacts (personal) + organization safety contacts (read)
  // ---------------------------------------------------------------------------

  @Get('emergency-contacts')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List the authenticated employee\'s personal emergency contacts' })
  async getEmergencyContacts(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService!.listMyContacts(userId);
  }

  @Post('emergency-contacts')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Add a personal emergency contact' })
  async createEmergencyContact(
    @Req() req: any,
    @Body() body: { name?: string; phone?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService!.createContact(userId, body ?? {});
  }

  @Patch('emergency-contacts/:contactId')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update one of the authenticated employee\'s emergency contacts' })
  async updateEmergencyContact(
    @Req() req: any,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() body: { name?: string; phone?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService!.updateContact(userId, contactId, body ?? {});
  }

  @Delete('emergency-contacts/:contactId')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Delete one of the authenticated employee\'s emergency contacts' })
  async deleteEmergencyContact(
    @Req() req: any,
    @Param('contactId', ParseUUIDPipe) contactId: string,
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService!.deleteContact(userId, contactId);
  }

  @Get('safety-contacts')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List active organization safety contacts for the caller\'s tenant' })
  async getSafetyContacts(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService!.listMySafetyContacts(userId);
  }

  // ---------------------------------------------------------------------------
  // Monthly no-show reactivation submission (alias used by Employee App policy UI)
  // ---------------------------------------------------------------------------

  @Post('no-show-reactivation')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Submit a reactivation request while blocked by the monthly no-show limit' })
  async submitNoShowReactivation(
    @Req() req: any,
    @Body() body: { reason?: string; explanation?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    const text = body?.reason ?? body?.explanation ?? '';
    if (this.noShowService) {
      return this.noShowService.submitReactivation(userId, text);
    }
    return this.riderService.submitNoShowReactivationRequest(userId, text);
  }
}
