import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateBulkFleetShiftsDto,
  CreateFleetShiftDto,
  FleetAdminRole,
  UpdateFleetShiftDto,
} from '@adhocx/contracts';
import { FleetAuthGuard } from '../guards/fleet-auth.guard';
import { FleetRolesGuard } from '../guards/fleet-roles.guard';
import { CurrentFleetUser, FleetRequestContext, FleetRoles } from '../guards/fleet.decorators';
import { FleetShiftsService } from './fleet-shifts.service';

@ApiTags('Fleet Portal Vehicles & Shifts')
@ApiBearerAuth()
@UseGuards(FleetAuthGuard, FleetRolesGuard)
@Controller('fleet/shifts')
export class FleetShiftsController {
  constructor(private readonly shiftsService: FleetShiftsService) {}

  @Get()
  @ApiOperation({ summary: 'List fleet vehicle & driver shifts with optional filters' })
  async list(
    @CurrentFleetUser() user: FleetRequestContext,
    @Query('vehicleId') vehicleId?: string,
    @Query('driverId') driverId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.shiftsService.listShifts(user.fleetId, {
      vehicleId,
      driverId,
      status,
      from,
      to,
    });
  }

  @Post()
  @FleetRoles(FleetAdminRole.FLEET_OWNER, FleetAdminRole.FLEET_MANAGER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a shift assignment on a verified fleet vehicle with overlap checks' })
  async create(
    @CurrentFleetUser() user: FleetRequestContext,
    @Body() dto: CreateFleetShiftDto,
  ) {
    return this.shiftsService.createShift(user.fleetId, dto);
  }

  @Post('bulk')
  @FleetRoles(FleetAdminRole.FLEET_OWNER, FleetAdminRole.FLEET_MANAGER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Batch create multiple non-overlapping shifts for a verified fleet vehicle' })
  async createBulk(
    @CurrentFleetUser() user: FleetRequestContext,
    @Body() dto: CreateBulkFleetShiftsDto,
  ) {
    return this.shiftsService.createBulkShifts(user.fleetId, dto);
  }

  @Patch(':id')
  @FleetRoles(FleetAdminRole.FLEET_OWNER, FleetAdminRole.FLEET_MANAGER)
  @ApiOperation({ summary: 'Update shift schedule, vehicle, driver, or status' })
  async update(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateFleetShiftDto,
  ) {
    return this.shiftsService.updateShift(user.fleetId, id, dto);
  }
}
