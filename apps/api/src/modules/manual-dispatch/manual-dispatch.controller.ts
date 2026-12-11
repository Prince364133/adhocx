import {
  Body,
  Controller,
  Get,
  MessageEvent,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Sse,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Observable } from 'rxjs';
import {
  AuthUserDto,
  CancelOpsManualOfferDto,
  CreateOpsManualOfferDto,
  OpsDispatchConfigDto,
  OpsDriverSearchQueryDto,
  OpsManualDispatchMetricsDto,
  OpsManualRequirementQueryDto,
  OpsOnlineDriverDto,
  OpsOnlineDriverQueryDto,
  UpdateOpsDispatchConfigDto,
  UserRole,
} from '@adhocx/contracts';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../../common';
import { TelemetryStreamContext, TelemetryStreamHub } from '../../domains/corporate/tracking/telemetry-stream-hub';
import { OPS_DRIVER_TELEMETRY_CHANNEL } from '../locations/locations.service';
import { ManualDispatchService } from './manual-dispatch.service';

@ApiTags('Ops Manual Dispatch')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.OPS)
@Controller('ops/manual-dispatch')
export class ManualDispatchController {
  constructor(
    private readonly manualDispatch: ManualDispatchService,
    private readonly hub: TelemetryStreamHub,
  ) {}

  @Get('config')
  @ApiOperation({ summary: 'Get ops dispatch automation/manual configuration' })
  getConfig(): Promise<OpsDispatchConfigDto> {
    return this.manualDispatch.getConfig();
  }

  @Patch('config')
  @ApiOperation({ summary: 'Update ops dispatch automation/manual configuration' })
  updateConfig(
    @Body() dto: UpdateOpsDispatchConfigDto,
    @CurrentUser() user: AuthUserDto,
  ): Promise<OpsDispatchConfigDto> {
    return this.manualDispatch.updateConfig(dto, user);
  }

  @Get('metrics')
  @ApiOperation({ summary: 'Manual-dispatch observability: queue depth, offer funnel, config, stream stats' })
  async getMetrics(): Promise<OpsManualDispatchMetricsDto & { streams: ReturnType<TelemetryStreamHub['stats']> }> {
    const metrics = await this.manualDispatch.getMetrics();
    return { ...metrics, streams: this.hub.stats() };
  }

  @Get('requirements')
  @ApiOperation({ summary: 'List vendor requirements for the ops manual dispatch queue' })
  listRequirements(@Query() query: OpsManualRequirementQueryDto) {
    return this.manualDispatch.listRequirements(query);
  }

  @Get('requirements/:id')
  @ApiOperation({ summary: 'Get manual dispatch requirement detail with route points, offers and assignments' })
  getRequirement(@Param('id', ParseUUIDPipe) id: string) {
    return this.manualDispatch.getRequirement(id);
  }

  @Get('online-drivers')
  @ApiOperation({ summary: 'List online drivers for the ops dispatch map' })
  listOnlineDrivers(@Query() query: OpsOnlineDriverQueryDto) {
    return this.manualDispatch.listOnlineDrivers(query);
  }

  @Get('drivers/search')
  @ApiOperation({ summary: 'Search drivers for manual assignment' })
  searchDrivers(@Query() query: OpsDriverSearchQueryDto) {
    return this.manualDispatch.searchDrivers(query);
  }

  @Get('drivers/:id/brief')
  @ApiOperation({ summary: 'Get driver brief for manual assignment eligibility' })
  driverBrief(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('nearRequirementId', new ParseUUIDPipe({ optional: true })) nearRequirementId?: string,
  ): Promise<OpsOnlineDriverDto> {
    return this.manualDispatch.driverBrief(id, nearRequirementId);
  }

  @Sse('drivers/live-stream')
  @ApiOperation({
    summary:
      'Live stream (SSE) of online-driver fixes for the ops dispatch map: `fixes` events carry a JSON array (newest fix per driver, flushed ~500ms); `heartbeat`; `reauth` then close on token expiry',
  })
  streamDriverTelemetry(@Req() req: any): Observable<MessageEvent> {
    return this.hub.openKeyedStream(OPS_DRIVER_TELEMETRY_CHANNEL, streamContext(req), (fix: any) => fix?.driverId);
  }

  @Post('requirements/:id/offers')
  @ApiOperation({ summary: 'Create a manual ops offer for a driver' })
  createManualOffer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateOpsManualOfferDto,
    @CurrentUser() user: AuthUserDto,
  ) {
    return this.manualDispatch.createManualOffer(id, dto, user);
  }

  @Post('offers/:offerId/cancel')
  @ApiOperation({ summary: 'Cancel a pending manual ops offer' })
  cancelManualOffer(
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @Body() dto: CancelOpsManualOfferDto,
    @CurrentUser() user: AuthUserDto,
  ) {
    return this.manualDispatch.cancelManualOffer(offerId, dto, user);
  }

  @Post('requirements/:id/resume-automation')
  @ApiOperation({ summary: 'Return a requirement to automatic dispatch (clears the manual queue)' })
  resumeAutomation(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUserDto,
  ) {
    return this.manualDispatch.resumeAutomation(id, user);
  }
}

function streamContext(req: any): TelemetryStreamContext {
  return {
    userId: req?.user?.id ?? req?.user?.sub ?? null,
    tokenExpSec: req?.user?.exp ?? null,
    res: req?.res,
    tokenHash: req?.streamTokenHash ?? null,
  };
}
