import {
  Body,
  Controller,
  Delete,
  Get,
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
    private readonly addressRequestService: CorporateAddressRequestService,
    private readonly emergencyContactService: CorporateEmergencyContactService,
    private readonly noShowService: CorporateNoShowService,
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
  @ApiOperation({ summary: 'Update current commuter profile details and default pickup address' })
  async updateProfile(@Req() req: any, @Body() body: { fullName?: string; email?: string; homeAddress?: string }) {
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

  @Get('trips')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get commuter trip history with driver, vehicle and OTP details' })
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
    return this.addressRequestService.submitAddressRequest(userId, dto);
  }

  @Get('address-requests')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List the authenticated employee\'s address-change request history' })
  async getAddressRequests(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.addressRequestService.listMyAddressRequests(userId);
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
    return this.emergencyContactService.listMyContacts(userId);
  }

  @Post('emergency-contacts')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Add a personal emergency contact' })
  async createEmergencyContact(
    @Req() req: any,
    @Body() body: { name?: string; phone?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService.createContact(userId, body ?? {});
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
    return this.emergencyContactService.updateContact(userId, contactId, body ?? {});
  }

  @Delete('emergency-contacts/:contactId')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Delete one of the authenticated employee\'s emergency contacts' })
  async deleteEmergencyContact(
    @Req() req: any,
    @Param('contactId', ParseUUIDPipe) contactId: string,
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService.deleteContact(userId, contactId);
  }

  @Get('safety-contacts')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List active organization safety contacts for the caller\'s tenant' })
  async getSafetyContacts(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.emergencyContactService.listMySafetyContacts(userId);
  }

  // ---------------------------------------------------------------------------
  // Monthly no-show status & reactivation requests
  // ---------------------------------------------------------------------------

  @Get('no-shows')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get the authenticated employee\'s monthly no-show count, history and block status' })
  async getMyNoShows(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.noShowService.listMyNoShows(userId);
  }

  @Post('no-show-reactivation')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Submit a reactivation request while blocked by the monthly no-show limit' })
  async submitNoShowReactivation(
    @Req() req: any,
    @Body() body: { reason?: string },
  ) {
    const userId = req.user?.id || req.user?.sub;
    return this.noShowService.submitReactivation(userId, body?.reason ?? '');
  }
}
