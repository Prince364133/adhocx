import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@adhocx/contracts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  CorporateAccessGuard,
  resolveScopedTenantId,
} from '../../../common/guards/corporate-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CorporateTenantScoped } from '../../../common/decorators/corporate-resource.decorator';
import { CorporatePermission } from '../tenants/corporate-permissions';
import { CorporateRiderService } from './corporate-rider.service';
import { corporateManagerOfficeScope } from '../../../common/utils/corporate-manager';

const REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;

@ApiTags('Corporate No-Show Reactivation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, CorporateAccessGuard)
@Controller('corporate/no-show-reactivation-requests')
export class CorporateNoShowReactivationController {
  constructor(private readonly riderService: CorporateRiderService) {}

  @Get()
  @Roles(UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @CorporatePermission('employees:read')
  @ApiOperation({ summary: 'List company No-Show reactivation requests for manager review' })
  async list(@Req() req: any, @Query('status') status?: string) {
    const tenantId = resolveScopedTenantId(
      req,
      req.user?.corporateTenantId,
    );
    if (!tenantId) {
      throw new ForbiddenException('No corporate tenant is linked to this account');
    }

    const normalizedStatus = (status ?? 'PENDING').toUpperCase();
    if (!REQUEST_STATUSES.includes(normalizedStatus as (typeof REQUEST_STATUSES)[number])) {
      throw new BadRequestException('Invalid reactivation request status');
    }
    return this.riderService.listNoShowReactivationRequests(
      tenantId,
      normalizedStatus as (typeof REQUEST_STATUSES)[number],
      req.user?.role === UserRole.CORPORATE_MANAGER ? req.user?.id || req.user?.sub : undefined,
      corporateManagerOfficeScope(req?.user, req?.corporateOfficeScope),
    );
  }

  @Patch(':id')
  @Roles(UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @CorporatePermission('employees:write')
  @ApiOperation({ summary: 'Approve or reject a pending No-Show reactivation request' })
  async review(
    @Req() req: any,
    @Param('id') requestId: string,
    @Body() body: { decision?: string; managerNotes?: string },
  ) {
    const tenantId = resolveScopedTenantId(
      req,
      req.user?.corporateTenantId,
    );
    if (!tenantId) {
      throw new ForbiddenException('No corporate tenant is linked to this account');
    }
    if (body?.decision !== 'APPROVED' && body?.decision !== 'REJECTED') {
      throw new BadRequestException('Decision must be APPROVED or REJECTED');
    }
    if (
      body.managerNotes !== undefined &&
      typeof body.managerNotes !== 'string'
    ) {
      throw new BadRequestException('Manager notes must be text');
    }

    const reviewerId = req.user?.id || req.user?.sub;
    return this.riderService.reviewNoShowReactivationRequest(
      tenantId,
      requestId,
      reviewerId,
      body.decision,
      body.managerNotes,
      req.user?.role === UserRole.CORPORATE_MANAGER ? reviewerId : undefined,
    );
  }
}
