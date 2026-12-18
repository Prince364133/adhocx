import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Req,
  Optional,
  BadRequestException,
  NotFoundException,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Res,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { UserRole } from '@adhocx/contracts';
import { RouteSolverService } from './route-solver.service';
import {
  CorporateRoutePlannerService,
  CommitPlanDto,
  PlanRoutesFromFileOptions,
  PlanRoutesResult,
  PlannerVehicleCategory,
  validatePlanRouteConstraints,
} from './corporate-route-planner.service';
import { CorporateRouteDirectionsService } from './corporate-route-directions.service';
import { CorporateOperationsService } from '../operations/corporate-operations.service';
import {
  generateRosterCsvTemplate,
  generateRosterExcelTemplateBuffer,
} from './roster-template-generator';
import { DatabaseService } from '../../../database/database.service';
import { RouteOptimizationOptions } from './routing.types';
import { JwtAuthGuard } from '../../../common/guards/auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CorporateAccessGuard } from '../../../common/guards/corporate-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CorporateResource, CorporateTenantScoped } from '../../../common/decorators/corporate-resource.decorator';
import {
  corporateManagerOfficeScope,
  corporateManagerUserId,
} from '../../../common/utils/corporate-manager';

const ROUTE_STATUSES = ['PLANNED', 'DISPATCHING', 'ASSIGNED', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED'];
/** Only platform staff see boarding OTPs; drivers must get them from the employee at the door. */
const OTP_VISIBLE_ROLES = new Set<string>([UserRole.ADMIN, UserRole.OPS]);

@ApiTags('Corporate ETS - Routing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, CorporateAccessGuard)
@Controller('corporate/routes')
export class CorporateRoutingController {
  constructor(
    private readonly routeSolverService: RouteSolverService,
    private readonly db: DatabaseService,
    @Optional() private readonly routePlannerService?: CorporateRoutePlannerService,
    @Optional() private readonly directionsService?: CorporateRouteDirectionsService,
    @Optional() private readonly opsService?: CorporateOperationsService,
  ) {}

  @Post('plan-from-file')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Calculate traffic-aware routes using employee, office, and arrival details from each roster row' })
  public async planFromFile(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: any,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('A valid employee route CSV file must be uploaded');
    }

    return this.routePlannerService!.planFromFile(
      file.buffer,
      file.originalname || 'employees.xlsx',
      this.buildPlanOptions(body),
    );
  }

  @Post('plan-stream')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Stream route planning progress for an uploaded employee route CSV via Server-Sent Events (SSE)' })
  public async planStream(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: any,
    @Res() res: Response,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('A valid employee route CSV file must be uploaded');
    }
    const requestedDirection = String(body.direction ?? 'LOGIN').toUpperCase();
    if (!['LOGIN', 'LOGOUT', 'BOTH'].includes(requestedDirection)) {
      throw new BadRequestException('Roster planning direction must be LOGIN, LOGOUT, or BOTH');
    }
    const rosterLoginTime = body.loginTime || body.deadline;
    if (
      (requestedDirection === 'LOGIN' || requestedDirection === 'BOTH') &&
      !this.isRosterDeadline(rosterLoginTime)
    ) {
      throw new BadRequestException('LOGIN roster planning requires a valid loginTime date and time');
    }
    if (requestedDirection === 'LOGOUT' || requestedDirection === 'BOTH') {
      if (!this.isRosterDeadline(body.logoutTime)) {
        throw new BadRequestException('LOGOUT roster planning requires a valid logoutTime date and time');
      }
    }
    const batchDirections = requestedDirection === 'BOTH';
    const planOptions = this.buildPlanOptions({
      ...body,
      direction: batchDirections ? 'LOGIN' : requestedDirection,
    });
    validatePlanRouteConstraints(planOptions);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    let latestPercent = 2;
    let streamClosed = false;
    let heartbeat: NodeJS.Timeout | undefined;
    const sendSse = (event: string, payload: any) => {
      if (streamClosed || res.writableEnded || (res as any).destroyed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };
    const stopHeartbeat = () => {
      streamClosed = true;
      clearInterval(heartbeat);
    };
    if (typeof (res as any).once === 'function') {
      (res as any).once('close', stopHeartbeat);
    }

    try {
      sendSse('progress', { stage: 'INIT', percent: 2, message: 'Initiating solver & loading roster...' });
      heartbeat = setInterval(() => {
        sendSse('progress', {
          stage: 'heartbeat',
          percent: latestPercent,
          message: 'Route planning is still running...',
        });
      }, 15_000);

      const onProgress = (type: string, percent: number, message: string, data?: any) => {
        latestPercent = percent;
        sendSse('progress', { stage: type, percent, message, data });
      };
      if (batchDirections) {
        const { direction: _direction, ...batchOptions } = planOptions;
        const batch = await this.routePlannerService!.planBatchFromFile(
          file.buffer,
          file.originalname || 'employees.xlsx',
          {
            ...batchOptions,
            loginTime: body.loginTime,
            logoutTime: body.logoutTime,
          },
          onProgress,
        );
        sendSse('complete', {
          stage: 'COMPLETED',
          percent: 100,
          message: 'Both direction plans completed with explicit per-direction outcomes.',
          batch,
        });
      } else {
        const plan = await this.routePlannerService!.planFromFile(
          file.buffer,
          file.originalname || 'employees.xlsx',
          planOptions,
          onProgress,
        );
        sendSse('complete', { stage: 'COMPLETED', percent: 100, message: 'Route calculation completed successfully!', plan });
      }
      stopHeartbeat();
      res.end();
    } catch (err: any) {
      sendSse('error', { stage: 'FAILED', percent: 0, message: err.message || 'Route planning encountered an error' });
      stopHeartbeat();
      res.end();
    } finally {
      stopHeartbeat();
      if (typeof (res as any).removeListener === 'function') {
        (res as any).removeListener('close', stopHeartbeat);
      }
    }
  }

  @Post('plan-from-file/stream')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Alias for plan-stream via Server-Sent Events' })
  public async planFromFileStream(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: any,
    @Res() res: Response,
  ) {
    return this.planStream(file, body, res);
  }

  /** Multipart form fields -> planner options. Absent fields stay undefined so the service falls back to company policy. */
  private buildPlanOptions(body: any): PlanRoutesFromFileOptions {
    const num = (field: string, v: unknown): number | undefined => {
      if (v === undefined || v === null) return undefined;
      if (v === '') throw new BadRequestException(`${field} must be a number`);
      const n = Number(v);
      if (!Number.isFinite(n)) throw new BadRequestException(`${field} must be a number`);
      return n;
    };
    const boolOptional = (field: string, v: unknown): boolean | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      if (v === true || v === 'true') return true;
      if (v === false || v === 'false') return false;
      throw new BadRequestException(`${field} must be true or false`);
    };
    let pricingConfig = undefined;
    if (body.pricingConfig) {
      try {
        pricingConfig = typeof body.pricingConfig === 'string' ? JSON.parse(body.pricingConfig) : body.pricingConfig;
      } catch (_error) {
        throw new BadRequestException('pricingConfig must contain valid JSON');
      }
    }
    const direction = String(body.direction ?? 'LOGIN').toUpperCase();
    if (direction !== 'LOGIN' && direction !== 'LOGOUT') {
      throw new BadRequestException('Roster planning requires one direction: LOGIN or LOGOUT');
    }
    const rawVehicleCategory = body.vehicleCategory;
    let vehicleCategory: string | undefined;
    if (rawVehicleCategory !== undefined && rawVehicleCategory !== null) {
      vehicleCategory = String(rawVehicleCategory).trim().toUpperCase();
      if (!vehicleCategory) {
        throw new BadRequestException('vehicleCategory must not be empty');
      }
    }
    const routingPreference =
      body.routingPreference !== undefined && body.routingPreference !== null && body.routingPreference !== ''
        ? body.routingPreference
        : undefined;
    if (
      routingPreference !== undefined &&
      !['TRAFFIC_UNAWARE', 'TRAFFIC_AWARE', 'TRAFFIC_AWARE_OPTIMAL'].includes(routingPreference)
    ) {
      throw new BadRequestException('routingPreference is not supported');
    }
    return {
      tenantId: body.tenantId,
      officeId: body.officeId,
      office: body.office || body.officeName,
      officeLat: num('officeLat', body.officeLat),
      officeLng: num('officeLng', body.officeLng),
      direction,
      loginTime: body.loginTime || body.deadline,
      logoutTime: body.logoutTime,
      officeRadiusKm: num('officeRadiusKm', body.officeRadiusKm),
      maxTripKm: num('maxTripKm', body.maxTripKm),
      maxDetourRatio: num('maxDetourRatio', body.maxDetourRatio),
      maxRideMinutes: num('maxRideMinutes', body.maxRideMinutes),
      bufferMinutes: num('bufferMinutes', body.bufferMinutes),
      pickupWaitMinutes: num('pickupWaitMinutes', body.pickupWaitMinutes),
      cabCapacity: num('cabCapacity', body.cabCapacity),
      vehicleCategory: vehicleCategory as PlannerVehicleCategory | undefined,
      routingPreference,
      avoidTolls: boolOptional('avoidTolls', body.avoidTolls),
      avoidHighways: boolOptional('avoidHighways', body.avoidHighways),
      pricingConfig,
    };
  }

  @Post('commit-plan')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Commit calculated route plan into active corporate routes in the database' })
  public async commitPlan(@Body() body: CommitPlanDto) {
    if (!body.tenantId || !body.officeId || !body.shiftDate || !body.shiftTime || !body.plan) {
      throw new BadRequestException('tenantId, officeId, shiftDate, shiftTime, and plan are required');
    }
    return this.routePlannerService!.commitPlanToDatabase(body);
  }

  @Get('sample-template')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Download an empty Excel or CSV template for employee pickup routing' })
  public async downloadSampleTemplate(@Query('format') format: string, @Res() res: Response) {
    const isCsv = (format || '').toLowerCase() === 'csv';

    if (isCsv) {
      const csv = generateRosterCsvTemplate();
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="employee-pickups-template.csv"');
      return res.status(HttpStatus.OK).send(csv);
    }

    const buffer = await generateRosterExcelTemplateBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="employee-pickups-template.xlsx"');
    return res.status(HttpStatus.OK).send(buffer);
  }

  @Post('export-plan')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Export calculated route plan to formatted multi-sheet Excel file' })
  public async exportPlanToExcel(@Body() plan: PlanRoutesResult, @Res() res: Response) {
    if (!plan || !plan.routes) {
      throw new BadRequestException('Valid plan object is required');
    }
    const buffer = await this.routePlannerService!.exportPlanToExcel(plan);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="planned-corporate-routes.xlsx"');
    return res.status(HttpStatus.OK).send(buffer);
  }

  @Post('optimize')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Plan capacity- and ride-time-constrained corporate routes for a shift on road travel times' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        tenantId: { type: 'string' },
        officeId: { type: 'string' },
        shiftDate: { type: 'string', example: '2026-11-10' },
        direction: { type: 'string', enum: ['LOGIN', 'LOGOUT', 'BOTH'] },
        loginTime: { type: 'string', example: '08:00' },
        logoutTime: { type: 'string', example: '17:00' },
        vehicleCategory: { type: 'string', description: 'Active vehicle category code, or ALL to allow all active categories', default: 'ALL' },
        maxCapacity: { type: 'number', example: 3 },
        officeBufferMinutes: { type: 'number', default: 10 },
        maxRideTimeMinutes: { type: 'number', default: 120 },
        logoutReportingBufferMinutes: { type: 'number', default: 15 },
        stopDwellMinutes: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
        routingPreference: {
          type: 'string',
          enum: ['TRAFFIC_UNAWARE', 'TRAFFIC_AWARE', 'TRAFFIC_AWARE_OPTIMAL'],
        },
        avoidTolls: { type: 'boolean' },
        avoidHighways: { type: 'boolean' },
      },
      required: ['tenantId', 'officeId', 'shiftDate', 'direction'],
    },
  })
  public async optimizeRoutes(@Body() body: RouteOptimizationOptions) {
    if (!body.tenantId || !body.officeId || !body.shiftDate || !body.direction) {
      throw new BadRequestException('Missing required parameters: tenantId, officeId, shiftDate, direction');
    }
    if (!['LOGIN', 'LOGOUT', 'BOTH'].includes(body.direction)) {
      throw new BadRequestException('direction must be LOGIN, LOGOUT, or BOTH');
    }
    if (!this.isCalendarDate(body.shiftDate)) {
      throw new BadRequestException('shiftDate must be a valid calendar date in YYYY-MM-DD format');
    }
    if ((body.direction === 'LOGIN' || body.direction === 'BOTH') && !this.isShiftTime(body.loginTime)) {
      throw new BadRequestException('LOGIN optimization requires a valid loginTime value (HH:mm)');
    }
    if ((body.direction === 'LOGOUT' || body.direction === 'BOTH') && !this.isShiftTime(body.logoutTime)) {
      throw new BadRequestException('LOGOUT optimization requires a valid logoutTime value (HH:mm)');
    }
    for (const [field, value, min, max] of [
      ['maxCapacity', body.maxCapacity, 1, Number.MAX_SAFE_INTEGER],
      ['stopDwellMinutes', body.stopDwellMinutes, 1, 10],
    ] as const) {
      if (value !== undefined && (!Number.isInteger(value) || value < min || value > max)) {
        throw new BadRequestException(`${field} must be an integer between ${min} and ${max}`);
      }
    }
    if (body.vehicleCategory !== undefined && (typeof body.vehicleCategory !== 'string' || !body.vehicleCategory.trim())) {
      throw new BadRequestException('vehicleCategory must not be empty');
    }
    if (
      body.routingPreference !== undefined &&
      !['TRAFFIC_UNAWARE', 'TRAFFIC_AWARE', 'TRAFFIC_AWARE_OPTIMAL'].includes(body.routingPreference)
    ) {
      throw new BadRequestException('routingPreference is not supported');
    }
    return this.routeSolverService.optimizeAndCreateRoutes(body);
  }

  private isCalendarDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  private isShiftTime(value?: string): boolean {
    return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  private isRosterDeadline(value?: string | Date): boolean {
    if (value instanceof Date) return Number.isFinite(value.getTime());
    if (typeof value !== 'string') return false;
    const match = /^(\d{4}-\d{2}-\d{2})[T ]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?)(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)?$/i.exec(
      value,
    );
    return Boolean(match && this.isCalendarDate(match[1]) && Number.isFinite(new Date(value).getTime()));
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'List corporate routes with optional filters (paged: limit default 500, max 1000; offset)' })
  public async listRoutes(
    @Query('tenantId') tenantId?: string,
    @Query('officeId') officeId?: string,
    @Query('shiftDate') shiftDate?: string,
    @Query('shiftTime') shiftTime?: string,
    @Query('direction') direction?: 'LOGIN' | 'LOGOUT',
    @Query('status') status?: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('includeStops') includeStops?: string,
    @Query('includeAnalytics') includeAnalytics?: string,
    @Query('dispatchStatus') dispatchStatus?: string,
    @Query('search') search?: string,
    @Req() req?: any,
  ) {
    const role = req?.user?.role;
    const isPlatformStaff = role === UserRole.ADMIN || role === UserRole.OPS;
    if (!tenantId && !isPlatformStaff) {
      throw new BadRequestException('tenantId query parameter is required');
    }
    return this.queryRoutes({
      officeScope: corporateManagerOfficeScope(req?.user, req?.corporateOfficeScope),
      managerUserId: corporateManagerUserId(req?.user),
      tenantId: tenantId || undefined,
      officeId: officeId || undefined,
      shiftDate,
      shiftTime,
      direction,
      status,
      limit,
      offset,
      includeStops,
      includeAnalytics,
      dispatchStatus,
      search,
    });
  }

  @Get('portal')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'List tenant-isolated routes, statuses, and stops for Corporate Portal & Ops monitoring' })
  public async listPortalRoutes(
    @Query('tenantId') tenantId?: string,
    @Query('shiftDate') shiftDate?: string,
    @Query('shiftTime') shiftTime?: string,
    @Query('direction') direction?: 'LOGIN' | 'LOGOUT',
    @Query('status') status?: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('includeStops') includeStops?: string,
    @Query('includeAnalytics') includeAnalytics?: string,
    @Query('dispatchStatus') dispatchStatus?: string,
    @Query('search') search?: string,
    @Req() req?: any,
  ) {
    return this.queryRoutes({
      officeScope: corporateManagerOfficeScope(req?.user, req?.corporateOfficeScope),
      managerUserId: corporateManagerUserId(req?.user),
      tenantId: tenantId || undefined,
      shiftDate,
      shiftTime,
      direction,
      status,
      limit,
      offset,
      includeStops,
      includeAnalytics,
      dispatchStatus,
      search,
    });
  }

  @Get('summary')
  @Roles(UserRole.ADMIN, UserRole.OPS, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Tenant-wide route counts, passenger totals, and status breakdown for routes & trips header/tabs' })
  public async getRoutesSummary(
    @Query('tenantId') tenantId?: string,
    @Query('officeId') officeId?: string,
    @Query('shiftDate') shiftDate?: string,
    @Query('shiftTime') shiftTime?: string,
    @Query('direction') direction?: 'LOGIN' | 'LOGOUT',
    @Query('status') status?: string,
    @Query('dispatchStatus') dispatchStatus?: string,
    @Query('search') search?: string,
    @Req() req?: any,
  ) {
    const role = req?.user?.role;
    const isPlatformStaff = role === UserRole.ADMIN || role === UserRole.OPS;
    if (!tenantId && !isPlatformStaff) {
      throw new BadRequestException('tenantId query parameter is required');
    }

    const officeScope = req?.corporateOfficeScope ?? null;
    const managerUserId = corporateManagerUserId(req?.user);
    const tenantWhere = this.buildRouteWhere({
      officeScope,
      managerUserId,
      tenantId: tenantId || undefined,
    });

    const hasFilters = Boolean(
      officeId || shiftDate || shiftTime || direction || status || dispatchStatus || search?.trim(),
    );
    const filteredWhere = hasFilters
      ? this.buildRouteWhere({
          officeScope,
          managerUserId,
          tenantId: tenantId || undefined,
          officeId: officeId || undefined,
          shiftDate,
          shiftTime,
          direction,
          status,
          dispatchStatus,
          search,
        })
      : tenantWhere;

    const [statusGroups, driverAssigned, unfulfilled, filteredTotal] = await Promise.all([
      this.db.corporateRoute.groupBy({
        by: ['status'],
        where: tenantWhere,
        _count: { _all: true },
        _sum: { assignedPassengerCount: true },
      }),
      this.db.corporateRoute.count({
        where: {
          ...tenantWhere,
          OR: [
            { driverId: { not: null } },
            { status: { in: ['ASSIGNED', 'IN_TRANSIT', 'COMPLETED'] } },
          ],
        },
      }),
      this.db.corporateRoute.count({
        where: {
          ...tenantWhere,
          dispatchStatus: 'NO_DRIVERS_FOUND',
          driverId: null,
        },
      }),
      hasFilters ? this.db.corporateRoute.count({ where: filteredWhere }) : Promise.resolve(-1),
    ]);

    const byStatus: Record<string, number> = {
      PLANNED: 0,
      DISPATCHING: 0,
      ASSIGNED: 0,
      IN_TRANSIT: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };

    let total = 0;
    let passengers = 0;
    for (const row of statusGroups) {
      const count = row._count?._all ?? 0;
      total += count;
      passengers += row._sum?.assignedPassengerCount ?? 0;
      if (row.status) {
        byStatus[row.status] = count;
      }
    }

    return {
      total,
      passengers,
      driverAssigned,
      unfulfilled,
      byStatus,
      filteredTotal: filteredTotal >= 0 ? filteredTotal : total,
    };
  }

  private buildRouteWhere(params: {
    officeScope?: string[] | null;
    managerUserId?: string;
    tenantId?: string;
    officeId?: string;
    shiftDate?: string;
    shiftTime?: string;
    direction?: 'LOGIN' | 'LOGOUT';
    status?: any;
    dispatchStatus?: string;
    search?: string;
  }) {
    const {
      tenantId,
      officeId,
      shiftDate,
      shiftTime,
      direction,
      status,
      dispatchStatus,
      search,
      managerUserId,
    } = params;

    const where: any = {};
    if (tenantId) {
      where.tenantId = tenantId;
    }
    if (officeId) {
      where.officeId = officeId;
    }
    if (Array.isArray(params.officeScope)) {
      where.officeId = { in: params.officeScope };
    }
    if (managerUserId) {
      where.stops = {
        some: {
          employee: {
            managerUserId,
            ...(Array.isArray(params.officeScope) ? { officeId: { in: params.officeScope } } : {}),
          },
        },
      };
    }
    if (shiftDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(shiftDate) || Number.isNaN(new Date(shiftDate).getTime())) {
        throw new BadRequestException('shiftDate must be YYYY-MM-DD');
      }
      where.shiftDate = new Date(shiftDate);
    }
    if (shiftTime) {
      where.shiftTime = shiftTime;
    }
    if (direction) {
      if (direction !== 'LOGIN' && direction !== 'LOGOUT') {
        throw new BadRequestException('direction must be LOGIN or LOGOUT');
      }
      where.direction = direction;
    }
    if (status) {
      if (!ROUTE_STATUSES.includes(String(status))) {
        throw new BadRequestException(`status must be one of ${ROUTE_STATUSES.join(', ')}`);
      }
      where.status = status;
    }
    if (dispatchStatus) {
      where.dispatchStatus = dispatchStatus;
    }
    const q = search?.trim();
    if (q) {
      where.OR = [
        { tenant: { name: { contains: q, mode: 'insensitive' } } },
        { tenant: { code: { contains: q, mode: 'insensitive' } } },
        { office: { name: { contains: q, mode: 'insensitive' } } },
        { driver: { fullName: { contains: q, mode: 'insensitive' } } },
        { vehicle: { registrationNumber: { contains: q, mode: 'insensitive' } } },
        { stops: { some: { employeeName: { contains: q, mode: 'insensitive' } } } },
        { stops: { some: { employee: { fullName: { contains: q, mode: 'insensitive' } } } } },
      ];
    }
    return where;
  }

  private async queryRoutes(params: {
    /** WS-F office scope of a corporate user (null = all offices). */
    officeScope?: string[] | null;
    managerUserId?: string;
    tenantId?: string;
    officeId?: string;
    shiftDate?: string;
    shiftTime?: string;
    direction?: 'LOGIN' | 'LOGOUT';
    status?: any;
    limit?: string;
    offset?: string;
    includeStops?: string;
    includeAnalytics?: string;
    dispatchStatus?: string;
    search?: string;
  }) {
    const {
      tenantId,
      limit,
      offset,
      includeStops,
      includeAnalytics,
      managerUserId,
    } = params;

    const take = Math.min(Math.max(Number.parseInt(limit ?? '', 10) || 500, 1), 1000);
    const skip = Math.max(Number.parseInt(offset ?? '', 10) || 0, 0);
    const shouldIncludeStops = includeStops === 'true' || Boolean(managerUserId);

    const where = this.buildRouteWhere(params);

    const routes: any[] = await this.db.corporateRoute.findMany({
      where,
      include: {
        tenant: {
          select: { id: true, code: true, name: true },
        },
        office: {
          select: { id: true, code: true, name: true, addressText: true, latitude: true, longitude: true },
        },
        driver: {
          select: { id: true, fullName: true, phone: true },
        },
        vehicle: {
          select: { id: true, registrationNumber: true, model: true, vehicleType: true },
        },
        _count: {
          select: { stops: true },
        },
        ...(shouldIncludeStops
          ? {
              stops: {
                ...(managerUserId
                  ? {
                      where: {
                        employee: {
                          managerUserId,
                          ...(Array.isArray(params.officeScope)
                            ? { officeId: { in: params.officeScope } }
                            : {}),
                        },
                      },
                    }
                  : {}),
                orderBy: { stopSequence: 'asc' as const },
                select: {
                  id: true,
                  stopSequence: true,
                  stopType: true,
                  status: true,
                  addressText: true,
                  employeeName: true,
                  employeePhone: true,
                  latitude: true,
                  longitude: true,
                  plannedEta: true,
                  actualArrivalTime: true,
                  actualDepartureTime: true,
                  dwellBufferSeconds: true,
                  noShowReason: true,
                  employee: {
                    select: {
                      id: true,
                      employeeCode: true,
                      fullName: true,
                      gender: true,
                      phoneNumber: true,
                      department: true,
                      locations: {
                        where: { isDefault: true },
                        take: 1,
                        select: { addressText: true },
                      },
                    },
                  },
                },
              },
            }
          : {}),
      },
      orderBy: [{ shiftDate: 'desc' }, { shiftTime: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take,
      skip,
    });

    const routesWithStopAddresses = shouldIncludeStops
      ? routes.map((route) => ({
          ...route,
          ...(managerUserId
            ? {
                assignedPassengerCount: route.stops?.filter((stop: any) => stop.employeeId).length ?? 0,
                stopsCount: route.stops?.length ?? 0,
                _count: { ...route._count, stops: route.stops?.length ?? 0 },
              }
            : {}),
          stops: route.stops?.map((stop: {
            addressText?: string | null;
            employeeName?: string | null;
            employeePhone?: string | null;
            employee?: { fullName?: string; phoneNumber?: string; locations: Array<{ addressText: string }> } | null;
          }) => ({
            ...stop,
            employeeName: stop.employeeName ?? stop.employee?.fullName ?? null,
            employeePhone: stop.employeePhone ?? stop.employee?.phoneNumber ?? null,
            addressText: stop.addressText
              ?? stop.employee?.locations[0]?.addressText
              ?? (stop.employee ? 'Address unavailable' : route.office?.addressText ?? route.office?.name ?? 'Office destination'),
          })),
        }))
      : routes;

    if (includeAnalytics !== 'true' || routesWithStopAddresses.length === 0) return routesWithStopAddresses;
    const events = await this.db.corporateTripEvent.findMany({
      where: {
        ...(tenantId ? { tenantId } : {}),
        routeId: { in: routesWithStopAddresses.map((route) => route.id) },
        type: { in: ['ROUTE_STARTED', 'ROUTE_COMPLETED'] },
      },
      select: { routeId: true, type: true, at: true },
      orderBy: [{ at: 'asc' }, { id: 'asc' }],
    });
    const eventsByRoute = new Map<string, { startedAt?: Date; completedAt?: Date }>();
    for (const event of events) {
      const current = eventsByRoute.get(event.routeId) ?? {};
      if (event.type === 'ROUTE_STARTED' && !current.startedAt) current.startedAt = event.at;
      if (event.type === 'ROUTE_COMPLETED') current.completedAt = event.at;
      eventsByRoute.set(event.routeId, current);
    }

    return routesWithStopAddresses.map((route) => ({
      ...route,
      ...eventsByRoute.get(route.id),
    }));
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateTenantScoped()
  @ApiOperation({ summary: 'Manually create a corporate route with employee stops and auto-register employee login accounts' })
  public async createManualRoute(@Body() body: any) {
    if (!this.routePlannerService) {
      throw new BadRequestException('Route planner service unavailable');
    }
    return this.routePlannerService.createManualRoute(body);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateResource('route', 'id')
  @ApiOperation({ summary: 'Update an unstarted corporate route (shift, vehicle category, capacity, office)' })
  public async updateRoute(@Param('id') id: string, @Body() body: any) {
    if (!this.routePlannerService) {
      throw new BadRequestException('Route planner service unavailable');
    }
    return this.routePlannerService.updateRoute(id, body);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateResource('route', 'id')
  @ApiOperation({ summary: 'Delete an unstarted corporate route and its pending stops/requests' })
  public async deleteRoute(@Param('id') id: string) {
    if (!this.routePlannerService) {
      throw new BadRequestException('Route planner service unavailable');
    }
    return this.routePlannerService.deleteRoute(id);
  }

  @Post(':id/stops')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateResource('route', 'id')
  @ApiOperation({ summary: 'Add an employee stop to an existing corporate route (auto-registers employee account)' })
  public async addRouteStop(@Param('id') id: string, @Body() body: any) {
    if (!this.routePlannerService) {
      throw new BadRequestException('Route planner service unavailable');
    }
    return this.routePlannerService.addRouteStop(id, body);
  }

  @Patch(':id/toggle')
  @Roles(
    UserRole.ADMIN,
    UserRole.OPS,
    UserRole.CORPORATE_ADMIN,
    UserRole.CORPORATE_MANAGER,
  )
  @CorporateResource('route', 'id')
  @ApiOperation({
    summary:
      'Toggle a scheduled route ON or OFF respecting the platform 6-hour cutoff rule (within 6h rides continue running)',
  })
  public async toggleRouteEnabled(
    @Param('id') id: string,
    @Body() body: { enabled: boolean; reason?: string },
    @Req() req?: any,
  ) {
    if (!this.opsService) {
      throw new BadRequestException('Route operations service unavailable');
    }
    return this.opsService.toggleRouteEnabled(id, body, {
      id: req?.user?.id,
      role: req?.user?.role,
    });
  }

  @Patch(':id/stops/:stopId')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateResource('route', 'id')
  @ApiOperation({ summary: 'Edit a stop on an existing corporate route (syncs employee contact info)' })
  public async updateRouteStop(@Param('id') id: string, @Param('stopId') stopId: string, @Body() body: any) {
    if (!this.routePlannerService) {
      throw new BadRequestException('Route planner service unavailable');
    }
    return this.routePlannerService.updateRouteStop(id, stopId, body);
  }

  @Delete(':id/stops/:stopId')
  @Roles(UserRole.ADMIN, UserRole.OPS)
  @CorporateResource('route', 'id')
  @ApiOperation({ summary: 'Remove an unboarded employee stop from an existing corporate route' })
  public async deleteRouteStop(@Param('id') id: string, @Param('stopId') stopId: string) {
    if (!this.routePlannerService) {
      throw new BadRequestException('Route planner service unavailable');
    }
    return this.routePlannerService.deleteRouteStop(id, stopId);
  }

  @Get(':id/directions')
  @Roles(
    UserRole.ADMIN,
    UserRole.OPS,
    UserRole.DRIVER,
    UserRole.CORPORATE_ADMIN,
    UserRole.CORPORATE_MANAGER,
  )
  @CorporateResource('route', 'id')
  @ApiOperation({ summary: 'Get real-time Google Maps traffic directions, per-leg ETAs, and polyline for a route' })
  public async getRouteDirections(
    @Param('id') id: string,
    @Query('refresh') refresh?: string,
    @Req() req?: any,
  ) {
    if (!this.directionsService) {
      throw new BadRequestException('Route directions service unavailable');
    }
    const managerUserId = corporateManagerUserId(req?.user);
    if (managerUserId) {
      const employeeWhere = {
        managerUserId,
        ...(Array.isArray(req?.corporateOfficeScope)
          ? { officeId: { in: req.corporateOfficeScope } }
          : {}),
      };
      const routeRecord = await this.db.corporateRoute.findFirst({
        where: {
          id,
          stops: { some: { employee: employeeWhere } },
        },
        include: {
          office: true,
          stops: {
            where: { employee: employeeWhere },
            include: {
              employee: {
                select: {
                  id: true,
                  employeeCode: true,
                  fullName: true,
                  phoneNumber: true,
                  locations: {
                    where: { isDefault: true },
                    take: 1,
                    select: { addressText: true },
                  },
                },
              },
            },
            orderBy: { stopSequence: 'asc' },
          },
        },
      });
      if (!routeRecord) throw new NotFoundException(`Corporate route ${id} not found`);
      return this.directionsService.getDirectionsForRoute(id, {
        forceRefresh: refresh === 'true',
        routeRecord,
        useCache: false,
      });
    }
    return this.directionsService.getDirectionsForRoute(id, { forceRefresh: refresh === 'true' });
  }

  @Get(':id')
  @Roles(
    UserRole.ADMIN,
    UserRole.OPS,
    UserRole.DRIVER,
    UserRole.EMPLOYEE,
    UserRole.CORPORATE_ADMIN,
    UserRole.CORPORATE_MANAGER,
  )
  @CorporateResource('route', 'id')
  @ApiOperation({ summary: 'Get full itinerary and ordered stops for a specific corporate route' })
  public async getRouteById(
    @Param('id') id: string,
    @Query('includeDirections') includeDirections?: string,
    @Req() req?: any,
  ) {
    const callerRole = String(req?.user?.role ?? '').toUpperCase();
    const isEmployeeCaller = callerRole === UserRole.EMPLOYEE;
    const managerUserId = corporateManagerUserId(req?.user);
    const managerEmployeeWhere = managerUserId
      ? {
          managerUserId,
          ...(Array.isArray(req?.corporateOfficeScope)
            ? { officeId: { in: req.corporateOfficeScope } }
            : {}),
        }
      : undefined;
    const callerEmployeeId = req?.user?.corporateEmployeeId;
    const showOtp = OTP_VISIBLE_ROLES.has(callerRole);
    const routeInclude = {
        tenant: {
          select: {
            id: true,
            code: true,
            name: true,
            legalEntityName: true,
            gstin: true,
            status: true,
          },
        },
        office: true,
        driver: {
          select: { id: true, fullName: true, phone: true },
        },
        vehicle: {
          select: { id: true, registrationNumber: true, model: true, vehicleType: true },
        },
        stops: {
          ...(managerEmployeeWhere ? { where: { employee: managerEmployeeWhere } } : {}),
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                fullName: true,
                gender: true,
                phoneNumber: true,
                email: true,
                department: true,
                locations: {
                  where: { isDefault: true },
                  take: 1,
                  select: { addressText: true },
                },
              },
            },
            transportRequest: {
              select: {
                id: true,
                status: true,
                pickupLat: true,
                pickupLng: true,
                dropoffLat: true,
                dropoffLng: true,
              },
            },
          },
          orderBy: { stopSequence: 'asc' },
        },
      } as const;
    const route: any = managerUserId
      ? await this.db.corporateRoute.findFirst({
          where: { id, stops: { some: { employee: managerEmployeeWhere } } },
          include: routeInclude,
        })
      : await this.db.corporateRoute.findUnique({ where: { id }, include: routeInclude });

    if (!route) {
      throw new NotFoundException(`Corporate route ${id} not found`);
    }

    const policy: any =
      route.tenantId && typeof (this.db as any)?.corporateTenantPolicy?.findFirst === 'function'
        ? await (this.db as any).corporateTenantPolicy
            .findFirst({
              where: { tenantId: route.tenantId, effectiveFrom: { lte: new Date() } },
              orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
              select: { stopDwellMinutes: true },
            })
            .catch(() => null)
        : null;
    const rawPolicyDwell = Number(policy?.stopDwellMinutes);
    const policyStopDwellMinutes =
      Number.isFinite(rawPolicyDwell) && rawPolicyDwell >= 1 && rawPolicyDwell <= 10
        ? Math.round(rawPolicyDwell)
        : null;
    const rawStops: any[] = Array.isArray(route.stops) ? route.stops : [];
    const canApplyPolicyDwell =
      policyStopDwellMinutes !== null &&
      ['PLANNED', 'DISPATCHING', 'ASSIGNED'].includes(String(route.status ?? '').toUpperCase()) &&
      !rawStops.some((s) => s.status === 'ARRIVED' || s.status === 'BOARDED' || s.status === 'NO_SHOW');
    const policyDwellSeconds = policyStopDwellMinutes !== null ? policyStopDwellMinutes * 60 : null;
    let dwellDelta = 0;

    const enrichedStops = rawStops.map(({ boardingOtp, ...stop }: any) => {
      const isOwnStop = isEmployeeCaller && callerEmployeeId && stop.employeeId === callerEmployeeId;
      const isCoPassengerStop = isEmployeeCaller && Boolean(stop.employeeId) && !isOwnStop;
      const isEmployeeStop = Boolean(stop.employeeId || stop.employeeName || stop.employee);
      const effectiveDwellBufferSeconds =
        canApplyPolicyDwell && policyDwellSeconds !== null && isEmployeeStop && stop.status === 'PENDING'
          ? policyDwellSeconds
          : stop.dwellBufferSeconds;
      if (effectiveDwellBufferSeconds !== stop.dwellBufferSeconds) {
        dwellDelta += Number(effectiveDwellBufferSeconds ?? 0) - Number(stop.dwellBufferSeconds ?? 0);
      }
      return {
        ...stop,
        dwellBufferSeconds: effectiveDwellBufferSeconds,
        ...(showOtp || isOwnStop ? { boardingOtp } : {}),
        ...(isCoPassengerStop ? { latitude: null, longitude: null, transportRequest: null } : {}),
        isCurrentUserStop: isOwnStop || undefined,
        employee: isCoPassengerStop ? null : stop.employee,
        employeeName: isCoPassengerStop ? `Co-passenger #${stop.stopSequence}` : (stop.employeeName ?? stop.employee?.fullName ?? null),
        employeePhone: isCoPassengerStop ? null : (stop.employeePhone ?? stop.employee?.phoneNumber ?? null),
        addressText: isCoPassengerStop
          ? `Co-passenger Stop #${stop.stopSequence}`
          : (stop.addressText ??
            stop.employee?.locations?.[0]?.addressText ??
            (stop.stopType === 'DROPOFF' && !stop.employee
              ? route.office?.addressText ?? route.office?.name ?? 'Corporate Office Hub'
              : 'Pickup address unavailable')),
      };
    });

    const enrichedRoute: any = {
      ...route,
      ...(typeof route.estDurationSeconds === 'number' && route.estDurationSeconds > 0 && dwellDelta !== 0
        ? { estDurationSeconds: Math.max(0, route.estDurationSeconds + dwellDelta) }
        : {}),
      policyStopDwellMinutes,
      stops: enrichedStops,
    };

    if (includeDirections === 'true' && !isEmployeeCaller && this.directionsService) {
      // Shared 180 s cache with GET :id/directions: a page load is not a Google Routes call.
      enrichedRoute.directions = await this.directionsService
        .getDirectionsForRoute(id, { routeRecord: enrichedRoute, useCache: !managerUserId })
        .catch(() => null);
    }

    return enrichedRoute;
  }
}
