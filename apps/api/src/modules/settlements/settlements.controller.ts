import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse as SwaggerResponse } from '@nestjs/swagger';
import {
  WithdrawalRequestDto,
  SettlementResponseDto,
  AdminProcessSettlementDto,
  SettlementStatus,
  AuthUserDto,
  UserRole,
} from '@adhocx/contracts';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../../common';
import { SettlementsService } from './settlements.service';

@ApiTags('Settlements & Withdrawals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('settlements')
export class SettlementsController {
  constructor(private readonly settlementsService: SettlementsService) {}

  @Post('withdraw')
  @Roles(UserRole.DRIVER)
  @ApiOperation({ summary: 'Driver requests wallet withdrawal payout to bank' })
  @SwaggerResponse({ status: 201, type: SettlementResponseDto })
  async requestWithdrawal(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: WithdrawalRequestDto,
  ) {
    return this.settlementsService.requestWithdrawal(user.id, dto);
  }

  @Get('wallet')
  @Roles(UserRole.DRIVER)
  @ApiOperation({ summary: 'Get current driver wallet balance and transaction summary' })
  async getDriverWallet(@CurrentUser() user: AuthUserDto) {
    return this.settlementsService.getDriverWalletSummary(user.id);
  }

  @Get()
  @Roles(UserRole.DRIVER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get settlements (driver sees own, admin sees all)' })
  @SwaggerResponse({ status: 200, type: [SettlementResponseDto] })
  async getSettlements(
    @CurrentUser() user: AuthUserDto,
    @Query('status') status?: SettlementStatus,
  ) {
    if (user.role === UserRole.ADMIN) {
      return this.settlementsService.listAllSettlements(status);
    }
    return this.settlementsService.getDriverSettlements(user.id);
  }

  @Get(':id/trips')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Get itemized trip-wise earnings for a driver settlement payout' })
  async getSettlementTrips(@Param('id') id: string) {
    return this.settlementsService.getSettlementTrips(id);
  }

  @Get(':id')
  @Roles(UserRole.DRIVER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get single settlement by ID' })
  @SwaggerResponse({ status: 200, type: SettlementResponseDto })
  async getSettlement(
    @Param('id') id: string,
    @CurrentUser() user: AuthUserDto,
  ) {
    return this.settlementsService.getSettlementById(id, user.id, user.role);
  }

  @Post(':id/cancel')
  @Roles(UserRole.DRIVER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Driver cancels their pending withdrawal request and refunds amount to wallet' })
  @SwaggerResponse({ status: 200, type: SettlementResponseDto })
  async cancelDriverWithdrawal(
    @Param('id') id: string,
    @CurrentUser() user: AuthUserDto,
  ) {
    return this.settlementsService.cancelDriverWithdrawal(id, user.id);
  }

  @Post(':id/process')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin processes settlement payout (mark SETTLED or FAILED with auto-refund)' })
  @SwaggerResponse({ status: 200, type: SettlementResponseDto })
  async processSettlement(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: AdminProcessSettlementDto,
  ) {
    return this.settlementsService.processSettlement(id, admin.id, dto);
  }

  @Post(':id/bank-review')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin manually approves or rejects the bank details for a pending payout' })
  async reviewBankDetails(
    @Param('id') id: string,
    @CurrentUser() admin: AuthUserDto,
    @Body() dto: { status: 'VERIFIED' | 'REJECTED'; reason?: string },
  ) {
    return this.settlementsService.reviewBankDetails(id, admin.id, dto.status, dto.reason);
  }
}
