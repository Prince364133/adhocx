import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ValidateFleetCodeDto } from '@adhocx/contracts';
import { DriversService } from './drivers.service';

@ApiTags('Drivers')
@Controller('drivers/fleet-code')
export class DriverFleetCodeController {
  constructor(private readonly driversService: DriversService) {}

  @Post('check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Validate a Fleet Code before or during driver onboarding without mutating association' })
  async checkFleetCode(@Body() dto: ValidateFleetCodeDto) {
    return this.driversService.checkFleetCode(dto);
  }
}
