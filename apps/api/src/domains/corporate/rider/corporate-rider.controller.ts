import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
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
    private readonly managerRequests: CorporateManagerRequestsService,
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

  @Get('requests')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Get the employee no-show status and manager request history' })
  async getManagerRequestSummary(@Req() req: any) {
    return this.managerRequests.getEmployeeRequestSummary(req.user?.id || req.user?.sub);
  }

  @Post('requests/id-unblock')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Request employee ID unblock after three consecutive no-shows' })
  async requestIdUnblock(@Req() req: any) {
    return this.managerRequests.submitIdUnblockRequest(req.user?.id || req.user?.sub);
  }

  @Post('requests/address-change')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Submit an address change request for manager review' })
  async requestAddressChange(
    @Req() req: any,
    @Body() body: { requestedAddress: string; reason?: string },
  ) {
    return this.managerRequests.submitAddressChangeRequest(
      req.user?.id || req.user?.sub,
      body?.requestedAddress,
      body?.reason,
    );
  }

  @Post('requests/manual-trip')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Submit a manual trip request for manager review' })
  async requestManualTrip(@Req() req: any, @Body() body: ManualTripRequestInput) {
    return this.managerRequests.submitManualTripRequest(req.user?.id || req.user?.sub, body);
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
  @ApiOperation({ summary: 'Get the authenticated commuter’s persisted no-show count, history, and reactivation status' })
  async getNoShows(
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const userId = req.user?.id || req.user?.sub;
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

  @Get('notifications')
  @Roles(UserRole.EMPLOYEE, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List commuter notification events' })
  async getNotifications(@Req() req: any) {
    const userId = req.user?.id || req.user?.sub;
    return this.riderService.getRiderNotifications(userId);
  }
}
