import { BadRequestException, Body, Controller, Delete, Get, HttpException, Logger, Param, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@adhocx/contracts';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../../common/guards/auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CorporateAccessGuard, resolveScopedTenantId } from '../../../common/guards/corporate-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CorporateTenantScoped } from '../../../common/decorators/corporate-resource.decorator';
import {
  CorporateShiftTemplateService,
  CreateHolidayInput,
  CreateShiftTemplateInput,
  UpdateShiftTemplateInput,
} from './corporate-shift-template.service';
import { CorporateAutoPlannerService } from './corporate-auto-planner.service';
import { corporateManagerUserId, normalizeCorporateManagerRole } from '../../../common/utils/corporate-manager';

const scopeOf = (req: any): string[] | null => req?.corporateOfficeScope ?? null;
const actorUserIdOf = (req: any): string | undefined =>
  corporateManagerUserId(req?.user) ?? req?.user?.id ?? req?.user?.sub;
const actorRoleOf = (req: any): UserRole | undefined =>
  normalizeCorporateManagerRole(req?.user?.role) as UserRole | undefined;
const requireTenant = (tenantId?: string): string => {
  if (!tenantId) throw new BadRequestException('tenantId is required');
  return tenantId;
};

function progressErrorMessage(error: unknown, step: 'shift' | 'routes'): string {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    const message = typeof response === 'string'
      ? response
      : (response as { message?: string | string[] }).message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message) && message.every((item) => typeof item === 'string')) return message.join(' ');
  }
  return step === 'routes'
    ? 'Routes could not be created. Check assigned employee locations and try again.'
    : 'The shift could not be saved. Check the shift details and try again.';
}

@ApiTags('Corporate ETS - Scheduling (shift templates, holidays, auto-planner)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, CorporateAccessGuard)
@Controller('corporate/scheduling')
export class CorporateSchedulingController {
  private readonly logger = new Logger(CorporateSchedulingController.name);

  constructor(
    private readonly shifts: CorporateShiftTemplateService,
    private readonly autoPlanner: CorporateAutoPlannerService,
  ) {}

  @Get('shift-templates')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'List tenant-wide shift templates' })
  public async listShiftTemplates(@Query('tenantId') tenantId: string, @Req() req: any) {
    return this.shifts.listShiftTemplates(
      requireTenant(tenantId),
      actorUserIdOf(req),
      actorRoleOf(req),
      scopeOf(req),
    );
  }

  @Post('shift-templates')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Create a shift template (login/logout HH:mm, ISO weekdays; overnight derived from the times)' })
  public async createShiftTemplate(@Body() body: CreateShiftTemplateInput & { tenantId: string }, @Req() req: any) {
    return this.shifts.createShiftTemplate(
      requireTenant(body?.tenantId),
      body,
      actorUserIdOf(req),
      actorRoleOf(req),
      undefined,
      scopeOf(req),
    );
  }

  @Post('shift-templates/progress')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Create a shift template and stream actual shift and route-planning progress' })
  public async createShiftTemplateWithProgress(
    @Body() body: CreateShiftTemplateInput & { tenantId: string },
    @Req() req: any,
    @Res() response: any,
  ) {
    const tenantId = requireTenant(body?.tenantId);
    response.status(200);
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders?.();

    let activeStep: 'shift' | 'routes' = 'shift';
    let failureProgressSent = false;
    const send = (message: unknown) => {
      if (response.writableEnded) return;
      const event = message as { type?: string; progress?: { status?: string } };
      if (event.type === 'progress' && event.progress?.status === 'failed') failureProgressSent = true;
      response.write(`data: ${JSON.stringify(message)}\n\n`);
      response.flush?.();
    };

    send({ type: 'progress', progress: { step: 'shift', status: 'in_progress' } });
    try {
      const shift = await this.shifts.createShiftTemplate(
        tenantId,
        body,
        actorUserIdOf(req),
        actorRoleOf(req),
        (progress) => {
          activeStep = progress.step;
          send({ type: 'progress', progress });
        },
        scopeOf(req),
      );
      send({ type: 'result', result: shift });
    } catch (error) {
      this.logger.error(JSON.stringify({
        event: 'corporate_shift_template.progress_request_failed',
        step: activeStep,
        error: error instanceof Error ? error.message : String(error),
      }));
      const message = progressErrorMessage(error, activeStep);
      if (!failureProgressSent) {
        send({ type: 'progress', progress: { step: activeStep, status: 'failed', message } });
      }
      send({ type: 'error', step: activeStep, message });
    } finally {
      response.end();
    }
  }

  @Patch('shift-templates/:shiftId')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Update a recurring shift template and employee assignments' })
  public async updateShiftTemplate(
    @Param('shiftId') shiftId: string,
    @Body() body: UpdateShiftTemplateInput & { tenantId: string },
    @Req() req: any,
  ) {
    return this.shifts.updateShiftTemplate(
      requireTenant(body?.tenantId),
      shiftId,
      body,
      actorUserIdOf(req),
      actorRoleOf(req),
      scopeOf(req),
    );
  }

  @Delete('shift-templates/:shiftId')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Delete a shift template' })
  public async deleteShiftTemplate(
    @Param('shiftId') shiftId: string,
    @Query('tenantId') tenantId: string,
    @Req() req: any,
  ) {
    return this.shifts.deleteShiftTemplate(
      requireTenant(tenantId),
      shiftId,
      actorUserIdOf(req),
      actorRoleOf(req),
      scopeOf(req),
    );
  }

  @Post('shift-templates/:shiftId/import')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        tenantId: { type: 'string' },
      },
      required: ['file', 'tenantId'],
    },
  })
  @ApiOperation({ summary: 'Validate and assign existing employees from a CSV or XLSX file' })
  public async importShiftEmployees(
    @Param('shiftId') shiftId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('tenantId') tenantIdFromBody: string,
    @Query('tenantId') tenantIdFromQuery: string,
    @Req() req: any,
  ) {
    const tenantId = resolveScopedTenantId(req, tenantIdFromBody, tenantIdFromQuery);
    if (!tenantId) throw new BadRequestException('tenantId is required');
    if (!file?.buffer) {
      throw new BadRequestException('Employee file is required as multipart/form-data field "file"');
    }
    return this.shifts.importShiftEmployees(
      tenantId,
      shiftId,
      file,
      actorUserIdOf(req),
      actorRoleOf(req),
      scopeOf(req),
    );
  }

  @Get('holidays')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'List holidays (tenant-wide and per office) between from / to (YYYY-MM-DD)' })
  public async listHolidays(
    @Query('tenantId') tenantId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Req() req?: any,
  ) {
    return this.shifts.listHolidays(requireTenant(tenantId), from, to, scopeOf(req));
  }

  @Post('holidays')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Create a holiday (no demand is generated on publish for that shift day)' })
  public async createHoliday(@Body() body: CreateHolidayInput & { tenantId: string }, @Req() req: any) {
    return this.shifts.createHoliday(requireTenant(body?.tenantId), body, req.user?.id, scopeOf(req));
  }

  @Post('auto-plan/run')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Run one autonomous planning pass now (ops); normally runs on its own interval' })
  public async runAutoPlan() {
    return this.autoPlanner.tick();
  }
}
