import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  FleetAdminRole,
  FleetDriverAnalyticsQueryDto,
  FleetPortalDriverQueryDto,
  ReassignFleetVehicleDto,
  RemoveFleetDriverDto,
} from '@adhocx/contracts';
import { FleetAuthGuard } from '../guards/fleet-auth.guard';
import { FleetRolesGuard } from '../guards/fleet-roles.guard';
import { CurrentFleetUser, FleetRequestContext, FleetRoles } from '../guards/fleet.decorators';
import { FleetDriversService } from './fleet-drivers.service';
import { FleetExcelExportService } from '../export/fleet-excel-export.service';

@ApiTags('Fleet Portal Drivers')
@ApiBearerAuth()
@UseGuards(FleetAuthGuard, FleetRolesGuard)
@Controller('fleet/drivers')
export class FleetDriversController {
  constructor(
    private readonly driversService: FleetDriversService,
    @Optional() private readonly excelExport?: FleetExcelExportService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List paginated drivers belonging to the signed-in fleet' })
  async listDrivers(
    @CurrentFleetUser() user: FleetRequestContext,
    @Query() query: FleetPortalDriverQueryDto,
  ) {
    return this.driversService.listDrivers(user.fleetId, query);
  }

  @Get(':driverId/export.xlsx')
  @ApiOperation({ summary: 'Export driver rejection analytics, trips, earnings, and offers as a styled Excel workbook' })
  async exportDriverExcel(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('driverId', new ParseUUIDPipe()) driverId: string,
    @Query() query: FleetDriverAnalyticsQueryDto,
    @Res() res: Response,
  ) {
    const buffer = await this.excelExport!.exportDriverWorkbook(user.fleetId, driverId, query);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="fleet-driver-${driverId.slice(0, 8)}.xlsx"`,
    });
    res.send(buffer);
  }

  @Get(':driverId')
  @ApiOperation({ summary: 'Get fleet-scoped driver profile, rejection analytics, documents, 1:1 vehicle, trip history, earnings, and payouts' })
  async getDriverDetail(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('driverId', new ParseUUIDPipe()) driverId: string,
    @Query() query: FleetDriverAnalyticsQueryDto,
  ) {
    return this.driversService.getDriverDetail(user.fleetId, driverId, query);
  }

  @Patch(':driverId/vehicle')
  @FleetRoles(FleetAdminRole.FLEET_OWNER)
  @ApiOperation({ summary: 'Update or reassign 1:1 assigned vehicle for a fleet driver' })
  async reassignVehicle(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('driverId', new ParseUUIDPipe()) driverId: string,
    @Body() dto: ReassignFleetVehicleDto,
  ) {
    return this.driversService.reassignVehicle(user, driverId, dto);
  }

  @Post(':driverId/remove')
  @FleetRoles(FleetAdminRole.FLEET_OWNER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove driver from fleet and free vehicle assignment' })
  async removeDriver(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('driverId', new ParseUUIDPipe()) driverId: string,
    @Body() body: RemoveFleetDriverDto,
  ) {
    return this.driversService.removeDriver(user, driverId, body?.notes);
  }
}
