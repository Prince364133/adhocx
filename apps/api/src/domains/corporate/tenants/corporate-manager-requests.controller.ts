import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@adhocx/contracts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CorporateAccessGuard } from '../../../common/guards/corporate-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CorporateResource } from '../../../common/decorators/corporate-resource.decorator';
import { CorporatePermission } from './corporate-permissions';
import { CorporateManagerRequestsService } from './corporate-manager-requests.service';

@ApiTags('Corporate Manager Requests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, CorporateAccessGuard)
@Controller('corporate/tenants')
export class CorporateManagerRequestsController {
  constructor(private readonly requests: CorporateManagerRequestsService) {}

  @Get(':id/manager-requests')
  @Roles(UserRole.ADMIN, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateResource('tenant', 'id')
  @CorporatePermission('employees:read')
  @ApiOperation({ summary: 'List manager-scoped employee requests for review' })
  list(
    @Param('id') tenantId: string,
    @Query('status') status: string | undefined,
    @Req() req: any,
  ) {
    return this.requests.listRequests(
      tenantId,
      req.user?.id,
      req.user?.role,
      status,
      req?.corporateOfficeScope,
    );
  }

  @Post(':id/manager-requests/:requestId/review')
  @Roles(UserRole.ADMIN, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateResource('tenant', 'id')
  @CorporatePermission('employees:write')
  @ApiOperation({ summary: 'Approve or reject an employee request' })
  review(
    @Param('id') tenantId: string,
    @Param('requestId') requestId: string,
    @Body() body: { decision: 'APPROVE' | 'REJECT'; notes?: string },
    @Req() req: any,
  ) {
    return this.requests.reviewRequest(
      tenantId,
      requestId,
      req.user?.id,
      req.user?.role,
      body?.decision,
      body?.notes,
      req?.corporateOfficeScope,
    );
  }
}
