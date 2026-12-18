import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  BadRequestException,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UserRole } from '@adhocx/contracts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CorporateAccessGuard } from '../../../common/guards/corporate-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CorporateTenantScoped } from '../../../common/decorators/corporate-resource.decorator';
import { CorporatePermission } from '../tenants/corporate-permissions';
import { CorporateCustomBookingsService } from './corporate-custom-bookings.service';
import {
  CancelCorporateBookingDto,
  CorporateBookingQueryDto,
  CorporateCustomBookingQuoteDto,
  CreateCorporateBookingsDto,
} from './corporate-custom-bookings.types';

const BOOKING_ROLES = [
  UserRole.CORPORATE_ADMIN,
  UserRole.CORPORATE_MANAGER,
  UserRole.ADMIN,
  UserRole.OPS,
] as const;

/**
 * Corporate portal custom cab bookings — the same requirement/quote/dispatch pipeline
 * vendors use in the mobile app, scoped to the caller's tenant and billed postpaid.
 */
@ApiTags('Corporate Custom Bookings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, CorporateAccessGuard)
@Controller('corporate/custom-bookings')
export class CorporateCustomBookingsController {
  constructor(private readonly bookings: CorporateCustomBookingsService) {}

  private managerUserId(req: any): string | undefined {
    return req?.user?.role === UserRole.CORPORATE_MANAGER
      ? req?.user?.id || req?.user?.sub
      : undefined;
  }

  private tenantId(req: any, fallback?: string): string {
    const id = req?.corporateTenantScope ?? req?.user?.corporateTenantId ?? fallback;
    if (!id) throw new BadRequestException('tenantId is required');
    return String(id);
  }

  @Post('quotes')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:write')
  @ApiOperation({ summary: 'Distance-based price quote for one cab (same engine as vendor trip-quotes)' })
  async createQuote(@Body() dto: CorporateCustomBookingQuoteDto, @Req() req: any) {
    return this.bookings.createQuote(this.tenantId(req, dto?.tenantId ?? req?.body?.tenantId), dto);
  }

  @Get('rate-card')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:read')
  @ApiOperation({ summary: 'Vendor-visible distance rate card for price preview' })
  async getRateCard(@Query('vehicleCategory') vehicleCategory?: string) {
    return this.bookings.getRateCard(vehicleCategory);
  }

  @Post('geocode')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:write')
  @ApiOperation({ summary: 'Resolve an address string to coordinates for the booking wizard' })
  async geocode(@Body() body: { address?: string }) {
    if (!body?.address?.trim()) throw new BadRequestException('address is required');
    return this.bookings.geocodeAddress(body.address.trim());
  }

  @Post('bookings')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:write')
  @ApiOperation({ summary: 'Create one or many cab bookings (single, quantity, or bulk batch)' })
  async createBookings(@Body() dto: CreateCorporateBookingsDto, @Req() req: any) {
    return this.bookings.createBookings(
      this.tenantId(req, req?.body?.tenantId),
      dto,
      req?.user?.id,
      this.managerUserId(req),
      req?.corporateOfficeScope,
    );
  }

  @Get('vendor-id')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:read')
  @ApiOperation({ summary: 'Get the vendor ID for SSE event subscription' })
  async getVendorId(@Query('tenantId') tenantId: string | undefined, @Req() req: any) {
    return this.bookings.getVendorId(this.tenantId(req, tenantId));
  }

  @Get('bookings')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:read')
  @ApiOperation({ summary: 'List custom bookings for the tenant with status/search/batch filters' })
  async listBookings(
    @Query() query: CorporateBookingQueryDto,
    @Query('tenantId') tenantId: string | undefined,
    @Req() req: any,
  ) {
    return this.bookings.listBookings(
      this.tenantId(req, tenantId),
      query,
      this.managerUserId(req),
      req?.corporateOfficeScope,
    );
  }

  @Get('bookings/summary')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:read')
  @ApiOperation({ summary: 'Aggregated custom-booking metrics for the tenant' })
  async getSummary(@Query('tenantId') tenantId: string | undefined, @Req() req: any) {
    return this.bookings.getSummary(
      this.tenantId(req, tenantId),
      this.managerUserId(req),
      req?.corporateOfficeScope,
    );
  }

  @Get('bookings/billing-summary')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('invoices:read')
  @ApiOperation({ summary: 'Completed custom bookings pending postpaid invoicing' })
  async getBillingSummary(@Query('tenantId') tenantId: string | undefined, @Req() req: any) {
    return this.bookings.getBillingSummary(this.tenantId(req, tenantId));
  }

  @Get('bookings/:id')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:read')
  @ApiOperation({ summary: 'Booking detail: offers, assigned drivers, trip ids, rider info' })
  async getBooking(@Param('id') id: string, @Query('tenantId') tenantId: string | undefined, @Req() req: any) {
    return this.bookings.getBooking(
      this.tenantId(req, tenantId),
      id,
      this.managerUserId(req),
      req?.corporateOfficeScope,
    );
  }

  @Post('bookings/:id/cancel')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:write')
  @ApiOperation({ summary: 'Cancel a custom booking (postpaid: no wallet refund)' })
  async cancelBooking(
    @Param('id') id: string,
    @Body() dto: CancelCorporateBookingDto,
    @Query('tenantId') tenantId: string | undefined,
    @Req() req: any,
  ) {
    return this.bookings.cancelBooking(
      this.tenantId(req, tenantId),
      id,
      dto,
      req?.user?.role,
      this.managerUserId(req),
      req?.corporateOfficeScope,
    );
  }

  @Post('bookings/:id/retry')
  @Roles(...BOOKING_ROLES)
  @CorporateTenantScoped()
  @CorporatePermission('bookings:write')
  @ApiOperation({ summary: 'Retry driver dispatch for a booking with no driver available' })
  async retryBooking(@Param('id') id: string, @Query('tenantId') tenantId: string | undefined, @Req() req: any) {
    return this.bookings.retryBooking(
      this.tenantId(req, tenantId),
      id,
      this.managerUserId(req),
      req?.corporateOfficeScope,
    );
  }
}
