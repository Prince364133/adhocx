import {
  Controller,
  Get,
  Post,
  Optional,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FleetTripsQueryDto } from '@adhocx/contracts';
import { FleetAuthGuard } from '../guards/fleet-auth.guard';
import { FleetRolesGuard } from '../guards/fleet-roles.guard';
import { CurrentFleetUser, FleetRequestContext } from '../guards/fleet.decorators';
import { FleetTripsService } from './fleet-trips.service';
import { FleetTripsImportService } from './fleet-trips-import.service';
import { FleetExcelExportService } from '../export/fleet-excel-export.service';

@ApiTags('Fleet Portal Trips')
@ApiBearerAuth()
@UseGuards(FleetAuthGuard, FleetRolesGuard)
@Controller('fleet/trips')
export class FleetTripsController {
  constructor(
    private readonly tripsService: FleetTripsService,
    private readonly tripsImportService: FleetTripsImportService,
    @Optional() private readonly excelExport?: FleetExcelExportService,
  ) {}

  @Get('export.xlsx')
  @ApiOperation({ summary: 'Export fleet-wide filtered trips & earnings as a styled Excel workbook' })
  async exportTripsExcel(
    @CurrentFleetUser() user: FleetRequestContext,
    @Query() query: FleetTripsQueryDto,
    @Res() res: Response,
  ) {
    const buffer = await this.excelExport!.exportTripsWorkbook(user.fleetId, query);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="fleet-trips-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    });
    res.send(buffer);
  }

  @Get('import-template.xlsx')
  @ApiOperation({ summary: 'Download the fleet historical trip import template' })
  async downloadTripImportTemplate(@Res() res: Response) {
    const buffer = await this.tripsImportService.createImportTemplate();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="fleet-trip-import-template.xlsx"',
    });
    res.send(buffer);
  }

  @Post('import.xlsx')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  @ApiOperation({ summary: 'Import historical completed or cancelled fleet trips from Excel' })
  async importTripsExcel(
    @CurrentFleetUser() user: FleetRequestContext,
    @UploadedFile() file: { buffer: Buffer; size: number } | undefined,
  ) {
    return this.tripsImportService.importWorkbook(user.fleetId, file);
  }

  @Get()
  @ApiOperation({ summary: 'List paginated on-demand & corporate trips for the signed-in fleet' })
  async listTrips(
    @CurrentFleetUser() user: FleetRequestContext,
    @Query() query: FleetTripsQueryDto,
  ) {
    return this.tripsService.listTrips(user.fleetId, query);
  }

  @Get(':tripId')
  @ApiOperation({ summary: 'Get full fleet-scoped trip details, map coordinates, client info & financial breakdown' })
  async getTripDetail(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Query('source') source?: 'ON_DEMAND' | 'CORPORATE_ETS',
  ) {
    return this.tripsService.getTripDetail(user.fleetId, tripId, source);
  }
}
