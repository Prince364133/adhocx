import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateFleetVehicleDto,
  FleetAdminRole,
  PresignFleetVehicleDocumentDto,
  UpdateFleetVehicleDto,
} from '@adhocx/contracts';
import { FleetAuthGuard } from '../guards/fleet-auth.guard';
import { FleetRolesGuard } from '../guards/fleet-roles.guard';
import { CurrentFleetUser, FleetRequestContext, FleetRoles } from '../guards/fleet.decorators';
import { FleetVehiclesService } from './fleet-vehicles.service';

@ApiTags('Fleet Portal Vehicles')
@ApiBearerAuth()
@UseGuards(FleetAuthGuard, FleetRolesGuard)
@Controller('fleet/vehicles')
export class FleetVehiclesController {
  constructor(private readonly vehiclesService: FleetVehiclesService) {}

  @Get('categories')
  @ApiOperation({ summary: 'List active vehicle pricing tiers/categories supported by AdhocX' })
  async listCategories() {
    return this.vehiclesService.listVehicleCategories();
  }

  @Post('documents/presign')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Generate R2 presigned URL or multipart fallback for a fleet vehicle document' })
  async presignDocument(
    @CurrentFleetUser() user: FleetRequestContext,
    @Body() dto: PresignFleetVehicleDocumentDto,
  ) {
    return this.vehiclesService.presignDocument(user, dto);
  }

  @Post('documents/upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Upload a fleet vehicle document via managed StorageService fallback' })
  async uploadDocumentFallback(
    @CurrentFleetUser() user: FleetRequestContext,
    @UploadedFile() file?: { buffer: Buffer; originalname?: string; mimetype?: string; size?: number },
  ) {
    return this.vehiclesService.uploadDocumentFallback(user, file);
  }

  @Get()
  @ApiOperation({ summary: 'List vehicles owned by the authenticated fleet' })
  async listVehicles(
    @CurrentFleetUser() user: FleetRequestContext,
    @Query('status') status?: string,
    @Query('vehicleType') vehicleType?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.vehiclesService.listVehicles(user.fleetId, {
      status,
      vehicleType,
      search,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get fleet vehicle detail, signed documents, and upcoming shifts' })
  async getVehicle(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.vehiclesService.getVehicle(user.fleetId, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @FleetRoles(FleetAdminRole.FLEET_OWNER, FleetAdminRole.FLEET_MANAGER)
  @ApiOperation({ summary: 'Add a vehicle to the fleet and submit it for Admin verification' })
  async createVehicle(
    @CurrentFleetUser() user: FleetRequestContext,
    @Body() dto: CreateFleetVehicleDto,
  ) {
    return this.vehiclesService.createVehicle(user, dto);
  }

  @Patch(':id')
  @FleetRoles(FleetAdminRole.FLEET_OWNER, FleetAdminRole.FLEET_MANAGER)
  @ApiOperation({ summary: 'Update fleet vehicle details/documents and optionally resubmit for Admin review' })
  async updateVehicle(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFleetVehicleDto,
  ) {
    return this.vehiclesService.updateVehicle(user, id, dto);
  }

  @Delete(':id')
  @FleetRoles(FleetAdminRole.FLEET_OWNER, FleetAdminRole.FLEET_MANAGER)
  @ApiOperation({ summary: 'Remove an idle/unscheduled fleet vehicle' })
  async deleteVehicle(
    @CurrentFleetUser() user: FleetRequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.vehiclesService.deleteVehicle(user, id);
  }
}
