import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { UserRole } from '@adhocx/contracts';
import * as XLSX from '@e965/xlsx';
import { DatabaseService } from '../../../database/database.service';
import { AuditService } from '../../../modules/audit/audit.service';
import { isValidShiftDate, isValidShiftTime } from '../replanning/cutoff-policy';
import { CorporateAutoPlannerService } from './corporate-auto-planner.service';
import { CorporateShiftDemandService } from './corporate-shift-demand.service';
import { CorporateDemandReconcilerService } from './corporate-demand-reconciler.service';
import { isOvernightShift } from './shift-calendar';

export interface CreateShiftTemplateInput {
  name: string;
  loginTime: string;
  logoutTime: string;
  /** ISO weekdays 1 (Mon) .. 7 (Sun). Defaults to Mon-Fri. */
  weekdays?: number[];
  /** Derived from the times when omitted; must agree with them when given. */
  isOvernight?: boolean;
  /** Defaults to active when omitted. */
  isActive?: boolean;
  employeeIds?: string[];
}

export interface UpdateShiftTemplateInput {
  name?: string;
  loginTime?: string;
  logoutTime?: string;
  weekdays?: number[];
  isOvernight?: boolean;
  employeeIds?: string[];
  isActive?: boolean;
}

export interface ShiftCreationProgressUpdate {
  step: 'shift' | 'routes';
  status: 'in_progress' | 'completed' | 'failed';
  message?: string;
}

interface ShiftRoutePlanningOutcome {
  routesCreated: number;
  message?: string;
  error?: string;
}

function routePlanningFailureReason(messages: string[]): string {
  const details = messages.join(' ');
  if (
    /unique constraint|P2002/i.test(details) &&
    /transport_request_id|corporateRouteStop|route stop/i.test(details)
  ) {
    return 'A trip request is already assigned to another route. The shift was saved, but routes were not created. Refresh the shift data and try again.';
  }
  if (/assigned by another route-planning operation|already planned/i.test(details)) {
    return 'Another route-planning operation claimed one or more trip requests. The shift was saved, but routes were not created. Refresh and try again.';
  }
  return 'Routes could not be created for the selected shift. Check that assigned employees have valid pickup and office locations, then try again.';
}

export interface CreateHolidayInput {
  /** Omitted => holiday for every office of the tenant. */
  officeId?: string | null;
  holidayDate: string;
  name: string;
}

export interface ShiftAssignmentImportIssue {
  row: number;
  employeeId?: string;
  email?: string;
  errors: string[];
}

export interface ShiftAssignmentImportResult {
  shiftId: string;
  totalRows: number;
  processedCount: number;
  addedCount: number;
  addedEmployeeIds: string[];
  duplicateRows: ShiftAssignmentImportIssue[];
  invalidRows: ShiftAssignmentImportIssue[];
}

/** Shift templates are tenant- and manager-scoped; holidays retain office-scoped access. */
@Injectable()
export class CorporateShiftTemplateService {
  private readonly logger = new Logger(CorporateShiftTemplateService.name);
  private readonly demand: CorporateShiftDemandService;

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Optional() private readonly autoPlanner?: CorporateAutoPlannerService,
    @Optional() demand?: CorporateShiftDemandService,
    @Optional() private readonly demandReconciler?: CorporateDemandReconcilerService,
  ) {
    this.demand = demand ?? new CorporateShiftDemandService(db);
  }

  async createShiftTemplate(
    tenantId: string,
    input: CreateShiftTemplateInput,
    actorUserId?: string,
    actorRole?: UserRole,
    onProgress?: (update: ShiftCreationProgressUpdate) => void,
    officeScope?: string[] | null,
  ) {
    const name = String(input?.name ?? '').trim();
    if (name.length < 1 || name.length > 64) throw new BadRequestException('name must be 1-64 characters');
    if (!isValidShiftTime(input?.loginTime) || !isValidShiftTime(input?.logoutTime)) {
      throw new BadRequestException('loginTime and logoutTime must be HH:mm');
    }
    if (input.loginTime === input.logoutTime) throw new BadRequestException('loginTime and logoutTime must differ');
    const weekdays = [...new Set(input.weekdays ?? [1, 2, 3, 4, 5])].sort();
    if (weekdays.length === 0 || weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
      throw new BadRequestException('weekdays must be ISO weekdays 1 (Mon) .. 7 (Sun)');
    }
    const overnight = isOvernightShift(input.loginTime, input.logoutTime);
    if (input.isOvernight !== undefined && input.isOvernight !== overnight) {
      throw new BadRequestException(
        `isOvernight=${input.isOvernight} contradicts ${input.loginTime} -> ${input.logoutTime} (overnight iff logout <= login)`,
      );
    }
    const employeeIds = [...new Set(input.employeeIds ?? [])];
    await this.validateEmployees(tenantId, employeeIds, actorUserId, actorRole, officeScope);
    await this.assertNoShiftAssignmentConflicts(tenantId, employeeIds);
    if (actorRole === UserRole.CORPORATE_MANAGER && !actorUserId) {
      throw new ForbiddenException('Manager identity is required to create a shift template');
    }

    const template = await this.db.corporateShiftTemplate.create({
      data: {
        tenantId,
        managerUserId: actorRole === UserRole.CORPORATE_MANAGER ? actorUserId : null,
        name,
        loginTime: input.loginTime,
        logoutTime: input.logoutTime,
        weekdays,
        employeeIds,
        isOvernight: overnight,
        isActive: input.isActive ?? true,
      },
    });
    onProgress?.({ step: 'shift', status: 'completed', message: 'Shift template saved.' });
    if (!onProgress) {
      await this.audit.log({
        action: 'CORPORATE_SHIFT_TEMPLATE_CREATED',
        userId: actorUserId,
        entityId: template.id,
        entityType: 'CORPORATE_SHIFT_TEMPLATE',
        metadata: { tenantId, name, loginTime: input.loginTime, logoutTime: input.logoutTime, weekdays, overnight },
      });
    }
    if (template.employeeIds?.length && (!onProgress || template.isActive)) {
      onProgress?.({ step: 'routes', status: 'in_progress', message: 'Generating demand and planning routes.' });
      try {
        const routeOutcome = await this.generateDemandAndPlan(template.id, Boolean(onProgress));
        if (routeOutcome.error || routeOutcome.routesCreated === 0) {
          onProgress?.({
            step: 'routes',
            status: 'failed',
            message: routeOutcome.error ?? routeOutcome.message
              ?? 'No routes were created for the selected shift. Check employee locations and try again.',
          });
        } else {
          onProgress?.({ step: 'routes', status: 'completed', message: routeOutcome.message });
        }
      } catch (error: any) {
        this.logger.error(JSON.stringify({
          event: 'corporate_shift_template.route_generation_failed',
          templateId: template.id,
          error: error?.message ?? String(error),
        }));
        onProgress?.({
          step: 'routes',
          status: 'failed',
          message: routePlanningFailureReason([error?.message ?? String(error)]),
        });
      }
    }
    if (onProgress) {
      await this.audit.log({
        action: 'CORPORATE_SHIFT_TEMPLATE_CREATED',
        userId: actorUserId,
        entityId: template.id,
        entityType: 'CORPORATE_SHIFT_TEMPLATE',
        metadata: { tenantId, name, loginTime: input.loginTime, logoutTime: input.logoutTime, weekdays, overnight },
      });
    }
    return template;
  }

  async listShiftTemplates(
    tenantId: string,
    actorUserId?: string,
    actorRole?: UserRole,
    officeScope?: string[] | null,
  ) {
    if (actorRole === UserRole.CORPORATE_MANAGER && !actorUserId) {
      throw new ForbiddenException('Manager identity is required to list shift templates');
    }
    const employeeIds = actorRole === UserRole.CORPORATE_MANAGER
      ? await this.managerEmployeeIds(tenantId, actorUserId!, officeScope)
      : undefined;
    if (employeeIds && employeeIds.length === 0) return [];

    const templates = await this.db.corporateShiftTemplate.findMany({
      where: {
        tenantId,
        ...(actorRole === UserRole.CORPORATE_MANAGER
          ? {
              OR: [
                { managerUserId: actorUserId },
                { employeeIds: { hasSome: employeeIds ?? [] } },
              ],
            }
          : {}),
      },
      orderBy: [{ loginTime: 'asc' }],
    });
    if (!employeeIds) return templates;

    const assignedToManager = new Set(employeeIds);
    return templates.map((template: { employeeIds?: string[] }) => ({
      ...template,
      employeeIds: (template.employeeIds ?? []).filter((id) => assignedToManager.has(id)),
    }));
  }

  async updateShiftTemplate(
    tenantId: string,
    shiftId: string,
    input: UpdateShiftTemplateInput,
    actorUserId?: string,
    actorRole?: UserRole,
    officeScope?: string[] | null,
  ) {
    if (actorRole === UserRole.CORPORATE_MANAGER && !actorUserId) {
      throw new ForbiddenException('Manager identity is required to update a shift template');
    }
    const isManager = actorRole === UserRole.CORPORATE_MANAGER;
    const managerEmployeeIds = isManager
      ? await this.managerEmployeeIds(tenantId, actorUserId!, officeScope)
      : undefined;
    const managerEmployeeIdSet = new Set(managerEmployeeIds ?? []);
    const current = await this.db.corporateShiftTemplate.findFirst({
      where: {
        id: shiftId,
        tenantId,
        ...(isManager
          ? {
              OR: [
                { managerUserId: actorUserId },
                { employeeIds: { hasSome: managerEmployeeIds ?? [] } },
              ],
            }
          : {}),
      },
    });
    if (!current) throw new NotFoundException('Shift template not found');

    const name = input.name === undefined ? current.name : String(input.name).trim();
    if (name.length < 1 || name.length > 64) throw new BadRequestException('name must be 1-64 characters');

    const loginTime = input.loginTime ?? current.loginTime;
    const logoutTime = input.logoutTime ?? current.logoutTime;
    if (!isValidShiftTime(loginTime) || !isValidShiftTime(logoutTime)) {
      throw new BadRequestException('loginTime and logoutTime must be HH:mm');
    }
    if (loginTime === logoutTime) throw new BadRequestException('loginTime and logoutTime must differ');

    const weekdays = input.weekdays
      ? [...new Set(input.weekdays)].sort()
      : [...current.weekdays];
    if (weekdays.length === 0 || weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
      throw new BadRequestException('weekdays must be ISO weekdays 1 (Mon) .. 7 (Sun)');
    }
    const isOvernight = isOvernightShift(loginTime, logoutTime);
    if (input.isOvernight !== undefined && input.isOvernight !== isOvernight) {
      throw new BadRequestException('isOvernight contradicts the configured login/logout times');
    }

    const currentEmployeeIds = new Set(current.employeeIds ?? []);
    const submittedEmployeeIds = input.employeeIds ? [...new Set(input.employeeIds)] : undefined;
    // A manager may only change their own employees' slots; employees belonging
    // to other managers (or to no manager) keep their existing assignments.
    const employeeIds = isManager && submittedEmployeeIds !== undefined
      ? [
          ...new Set([
            ...(current.employeeIds ?? []).filter((id) => !managerEmployeeIdSet.has(id)),
            ...submittedEmployeeIds,
          ]),
        ]
      : submittedEmployeeIds ?? [...currentEmployeeIds];
    await this.validateEmployees(
      tenantId,
      isManager ? (submittedEmployeeIds ?? []) : employeeIds,
      actorUserId,
      actorRole,
      officeScope,
    );
    const newlyAssignedEmployeeIds = (submittedEmployeeIds ?? []).filter((id) => !currentEmployeeIds.has(id));
    await this.assertNoShiftAssignmentConflicts(tenantId, newlyAssignedEmployeeIds, shiftId);

    if (isManager) {
      const metadataChanged =
        name !== current.name ||
        loginTime !== current.loginTime ||
        logoutTime !== current.logoutTime ||
        weekdays.join(',') !== [...(current.weekdays ?? [])].sort((a, b) => a - b).join(',') ||
        isOvernight !== current.isOvernight ||
        (input.isActive !== undefined && input.isActive !== current.isActive);
      if (metadataChanged) {
        throw new ForbiddenException(
          'Managers can only update employee assignments on a shift',
        );
      }
    }

    const updated = await this.db.corporateShiftTemplate.updateMany({
      where: {
        id: shiftId,
        tenantId,
        updatedAt: current.updatedAt,
      },
      data: {
        name,
        loginTime,
        logoutTime,
        weekdays,
        employeeIds,
        isOvernight,
        demandGeneratedThrough: null,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    if (updated.count !== 1) {
      throw new ConflictException('Shift template changed concurrently; reload it and retry');
    }
    const template = await this.db.corporateShiftTemplate.findUnique({ where: { id: shiftId } });
    if (!template) throw new NotFoundException('Shift template not found');
    await this.audit.log({
      action: 'CORPORATE_SHIFT_TEMPLATE_UPDATED',
      userId: actorUserId,
      entityId: template.id,
      entityType: 'CORPORATE_SHIFT_TEMPLATE',
      metadata: { tenantId, name, loginTime, logoutTime, weekdays, employeeIds, isOvernight },
    });
    if (this.demandReconciler) {
      await this.demandReconciler
        .reconcileShiftTemplateChange(tenantId, template.id, {
          action: 'UPDATED',
          previous: current,
          current: template,
          actorUserId,
        })
        .catch((err) =>
          this.logger.warn(`Auto-route reconciliation after shift update failed: ${err?.message ?? err}`),
        );
    } else if (template.isActive && template.employeeIds?.length) {
      await this.generateDemandAndPlan(template.id);
    }
    if (isManager) {
      return {
        ...template,
        employeeIds: (template.employeeIds ?? []).filter((id) => managerEmployeeIdSet.has(id)),
      };
    }
    return template;
  }

  async deleteShiftTemplate(
    tenantId: string,
    shiftId: string,
    actorUserId?: string,
    actorRole?: UserRole,
    officeScope?: string[] | null,
  ) {
    if (actorRole === UserRole.CORPORATE_MANAGER && !actorUserId) {
      throw new ForbiddenException('Manager identity is required to delete a shift template');
    }

    const existingBeforeDelete =
      typeof (this.db as any).corporateShiftTemplate?.findFirst === 'function'
        ? await this.db.corporateShiftTemplate.findFirst({
            where: {
              id: shiftId,
              tenantId,
              ...(actorRole === UserRole.CORPORATE_MANAGER ? { managerUserId: actorUserId } : {}),
            },
          })
        : null;

    if (actorRole === UserRole.CORPORATE_MANAGER && existingBeforeDelete) {
      const visibleEmployeeIds = new Set(
        await this.managerEmployeeIds(tenantId, actorUserId!, officeScope),
      );
      if ((existingBeforeDelete.employeeIds ?? []).some((id: string) => !visibleEmployeeIds.has(id))) {
        throw new ForbiddenException('Shift template contains employees outside your assigned offices');
      }
    }

    const deleted = await this.db.corporateShiftTemplate.deleteMany({
      where: {
        id: shiftId,
        tenantId,
        ...(actorRole === UserRole.CORPORATE_MANAGER ? { managerUserId: actorUserId } : {}),
      },
    });
    if (deleted.count !== 1) throw new NotFoundException('Shift template not found');

    if (this.demandReconciler && existingBeforeDelete) {
      await this.demandReconciler
        .reconcileShiftTemplateChange(tenantId, shiftId, {
          action: 'DELETED',
          previous: existingBeforeDelete,
          actorUserId,
        })
        .catch((err) =>
          this.logger.warn(`Auto-route reconciliation after shift delete failed: ${err?.message ?? err}`),
        );
    }

    await this.audit.log({
      action: 'CORPORATE_SHIFT_TEMPLATE_DELETED',
      userId: actorUserId,
      entityId: shiftId,
      entityType: 'CORPORATE_SHIFT_TEMPLATE',
      metadata: { tenantId },
    });

    return { id: shiftId, deleted: true };
  }

  async importShiftEmployees(
    tenantId: string,
    shiftId: string,
    file: Express.Multer.File,
    actorUserId?: string,
    actorRole?: UserRole,
    officeScope?: string[] | null,
  ): Promise<ShiftAssignmentImportResult> {
    if (!file?.buffer) throw new BadRequestException('An employee file is required');
    const extension = file.originalname.split('.').pop()?.toLowerCase();
    if (extension !== 'csv' && extension !== 'xlsx') {
      throw new BadRequestException('Only .csv and .xlsx files are supported');
    }
    if (actorRole === UserRole.CORPORATE_MANAGER && !actorUserId) {
      throw new ForbiddenException('Manager identity is required to import employees');
    }

    const template = await this.db.corporateShiftTemplate.findFirst({
      where: {
        id: shiftId,
        tenantId,
        ...(actorRole === UserRole.CORPORATE_MANAGER ? { managerUserId: actorUserId } : {}),
      },
    });
    if (!template) throw new NotFoundException('Shift template not found');
    const existingEmployeeIds: string[] = Array.isArray(template.employeeIds)
      ? template.employeeIds
      : [];
    const managerEmployeeIds =
      actorRole === UserRole.CORPORATE_MANAGER && existingEmployeeIds.length > 0
        ? new Set(await this.managerEmployeeIds(tenantId, actorUserId!, officeScope))
        : null;
    if (
      managerEmployeeIds &&
      existingEmployeeIds.some((id: string) => !managerEmployeeIds.has(id))
    ) {
      throw new ForbiddenException('Shift template contains employees outside your assigned offices');
    }

    let rows: unknown[][];
    try {
      const workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: true });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) throw new BadRequestException('The uploaded file contains no worksheets');
      rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
        header: 1,
        raw: false,
        defval: '',
        blankrows: true,
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Could not read the uploaded CSV or Excel file');
    }
    if (rows.length === 0) throw new BadRequestException('The uploaded file is empty');

    const headers = rows[0].map((value) => this.normalizeImportHeader(value));
    const requiredHeaders = ['employeename', 'employeeid', 'phonenumber', 'emailid', 'address'];
    const columnIndexes = new Map(headers.map((header, index) => [header, index]));
    const missingHeaders = requiredHeaders.filter((header) => !columnIndexes.has(header));
    if (missingHeaders.length > 0) {
      const headerLabels: Record<string, string> = {
        employeename: 'Employee Name',
        employeeid: 'Employee ID',
        phonenumber: 'Phone Number',
        emailid: 'Email ID',
        address: 'Address',
      };
      throw new BadRequestException(
        `Missing required columns: ${missingHeaders.map((header) => headerLabels[header]).join(', ')}`,
      );
    }

    const sourceRows = rows
      .slice(1)
      .map((cells, index) => {
        const value = (header: string) => String(cells[columnIndexes.get(header)!] ?? '').trim();
        return {
          row: index + 2,
          name: value('employeename'),
          employeeId: value('employeeid'),
          phone: value('phonenumber'),
          email: value('emailid').toLowerCase(),
          address: value('address'),
        };
      })
      .filter((row) => row.name || row.employeeId || row.phone || row.email || row.address);

    const duplicateEmployeeIds = this.duplicateValues(sourceRows.map((row) => row.employeeId.toUpperCase()));
    const duplicateEmails = this.duplicateValues(sourceRows.map((row) => row.email));
    const duplicateRows: ShiftAssignmentImportIssue[] = [];
    const invalidRows: ShiftAssignmentImportIssue[] = [];
    const rowsToMatch: typeof sourceRows = [];

    for (const row of sourceRows) {
      const duplicateErrors: string[] = [];
      if (row.employeeId && duplicateEmployeeIds.has(row.employeeId.toUpperCase())) {
        duplicateErrors.push('Employee ID appears more than once in the file');
      }
      if (row.email && duplicateEmails.has(row.email)) {
        duplicateErrors.push('Email ID appears more than once in the file');
      }
      if (duplicateErrors.length > 0) {
        duplicateRows.push({
          row: row.row,
          employeeId: row.employeeId,
          email: row.email,
          errors: duplicateErrors,
        });
        continue;
      }

      const errors: string[] = [];
      if (!row.name) errors.push('Employee Name is required');
      if (!row.employeeId) errors.push('Employee ID is required');
      if (!row.phone) errors.push('Phone Number is required');
      else if (!/^\+?[0-9][0-9\s()-]{8,17}$/.test(row.phone) || row.phone.replace(/\D/g, '').length < 10) {
        errors.push('Phone Number is invalid');
      }
      if (!row.email) errors.push('Email ID is required');
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) errors.push('Email ID is invalid');
      if (!row.address) errors.push('Address is required');
      if (errors.length > 0) {
        invalidRows.push({ row: row.row, employeeId: row.employeeId, email: row.email, errors });
        continue;
      }
      rowsToMatch.push(row);
    }

    const employees =
      rowsToMatch.length > 0
        ? await this.db.corporateEmployee.findMany({
            where: {
              tenantId,
              ...(actorRole === UserRole.CORPORATE_MANAGER
                ? {
                    managerUserId: actorUserId,
                    ...(Array.isArray(officeScope) ? { officeId: { in: officeScope } } : {}),
                  }
                : {}),
              OR: [
                { employeeCode: { in: rowsToMatch.map((row) => row.employeeId), mode: 'insensitive' } },
                { email: { in: rowsToMatch.map((row) => row.email), mode: 'insensitive' } },
              ],
            },
            select: { id: true, employeeCode: true, email: true },
          })
        : [];
    const byEmployeeId = new Map(employees.map((employee) => [employee.employeeCode.toUpperCase(), employee]));
    const byEmail = new Map<string, typeof employees>();
    for (const employee of employees) {
      if (!employee.email) continue;
      const key = employee.email.toLowerCase();
      byEmail.set(key, [...(byEmail.get(key) ?? []), employee]);
    }

    const matchedRows: Array<{ row: (typeof rowsToMatch)[number]; employeeId: string }> = [];
    for (const row of rowsToMatch) {
      const employee = byEmployeeId.get(row.employeeId.toUpperCase());
      const emailMatches = byEmail.get(row.email) ?? [];
      const errors: string[] = [];
      if (emailMatches.length > 1) errors.push('Email ID matches more than one employee');
      if (!employee || emailMatches.length !== 1 || emailMatches[0].id !== employee.id) {
        errors.push('Employee ID and Email ID must match the same existing employee');
      }
      if (!employee || errors.length > 0) {
        invalidRows.push({ row: row.row, employeeId: row.employeeId, email: row.email, errors });
        continue;
      }
      matchedRows.push({ row, employeeId: employee.id });
    }

    const templateEmployeeIds = template.employeeIds ?? [];
    const alreadyAssigned = new Set(templateEmployeeIds);
    const newCandidateIds = [...new Set(matchedRows.map((item) => item.employeeId).filter((id) => !alreadyAssigned.has(id)))];
    const conflictingEmployeeIds = await this.findEmployeesAssignedToOtherShifts(tenantId, newCandidateIds, template.id);

    const validEmployeeIds: string[] = [];
    for (const item of matchedRows) {
      if (!alreadyAssigned.has(item.employeeId) && conflictingEmployeeIds.has(item.employeeId)) {
        invalidRows.push({
          row: item.row.row,
          employeeId: item.row.employeeId,
          email: item.row.email,
          errors: ['Employee is already assigned to another shift'],
        });
        continue;
      }
      validEmployeeIds.push(item.employeeId);
    }

    const uniqueValidIds = [...new Set(validEmployeeIds)];
    const addedEmployeeIds = uniqueValidIds.filter((id) => !alreadyAssigned.has(id));
    if (addedEmployeeIds.length > 0) {
      const employeeIds = [...templateEmployeeIds, ...addedEmployeeIds];
      const updated = await this.db.corporateShiftTemplate.updateMany({
        where: {
          id: template.id,
          tenantId,
          updatedAt: template.updatedAt,
          ...(actorRole === UserRole.CORPORATE_MANAGER ? { managerUserId: actorUserId } : {}),
        },
        data: { employeeIds, demandGeneratedThrough: null },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Shift assignments changed concurrently; reload the template and retry');
      }
      await this.audit.log({
        action: 'CORPORATE_SHIFT_TEMPLATE_EMPLOYEES_IMPORTED',
        userId: actorUserId,
        entityId: template.id,
        entityType: 'CORPORATE_SHIFT_TEMPLATE',
        metadata: { tenantId, addedEmployeeIds },
      });
      if (this.demandReconciler && template.isActive) {
        const refreshed = await this.db.corporateShiftTemplate.findUnique({ where: { id: template.id } });
        if (refreshed) {
          await this.demandReconciler
            .reconcileShiftTemplateChange(tenantId, template.id, {
              action: 'UPDATED',
              previous: template,
              current: refreshed,
              actorUserId,
            })
            .catch((err) =>
              this.logger.warn(`Auto-route reconciliation after shift import failed: ${err?.message ?? err}`),
            );
        }
      } else if (template.isActive) {
        await this.generateDemandAndPlan(template.id);
      }
    }

    return {
      shiftId: template.id,
      totalRows: sourceRows.length,
      processedCount: validEmployeeIds.length,
      addedCount: addedEmployeeIds.length,
      addedEmployeeIds,
      duplicateRows,
      invalidRows,
    };
  }

  async createHoliday(tenantId: string, input: CreateHolidayInput, actorUserId?: string, officeScope?: string[] | null) {
    if (!isValidShiftDate(input?.holidayDate)) throw new BadRequestException('holidayDate must be YYYY-MM-DD');
    const name = String(input?.name ?? '').trim();
    if (name.length < 2) throw new BadRequestException('name must be at least 2 characters');
    const officeId = input.officeId || null;
    if (officeId) {
      await this.assertOffice(tenantId, officeId, officeScope);
    } else if (officeScope) {
      throw new ForbiddenException('Office-scoped users can only create holidays for their own offices');
    }
    try {
      const holiday = await this.db.corporateHoliday.create({
        data: { tenantId, officeId, holidayDate: new Date(`${input.holidayDate}T00:00:00.000Z`), name },
      });
      await this.audit.log({
        action: 'CORPORATE_HOLIDAY_CREATED',
        userId: actorUserId,
        entityId: holiday.id,
        entityType: 'CORPORATE_HOLIDAY',
        metadata: { tenantId, officeId, holidayDate: input.holidayDate, name },
      });
      return holiday;
    } catch (err: any) {
      if (err?.code === 'P2002') throw new ConflictException(`A holiday already exists on ${input.holidayDate}`);
      throw err;
    }
  }

  async listHolidays(tenantId: string, from?: string, to?: string, officeScope?: string[] | null) {
    if ((from && !isValidShiftDate(from)) || (to && !isValidShiftDate(to))) {
      throw new BadRequestException('from / to must be YYYY-MM-DD');
    }
    return this.db.corporateHoliday.findMany({
      where: {
        tenantId,
        ...(officeScope ? { OR: [{ officeId: null }, { officeId: { in: officeScope } }] } : {}),
        ...(from || to
          ? {
              holidayDate: {
                ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
                ...(to ? { lte: new Date(`${to}T00:00:00.000Z`) } : {}),
              },
            }
          : {}),
      },
      orderBy: { holidayDate: 'asc' },
    });
  }


  private async assertOffice(tenantId: string, officeId: string, officeScope?: string[] | null): Promise<void> {
    if (!officeId) throw new BadRequestException('officeId is required');
    if (officeScope && !officeScope.includes(officeId)) {
      throw new ForbiddenException('Office is outside your corporate office scope');
    }
    const office = await this.db.corporateOffice.findFirst({
      where: { id: officeId, tenantId, isActive: true },
      select: { id: true },
    });
    if (!office) throw new NotFoundException(`Office ${officeId} not found for tenant ${tenantId}`);
  }

  private async findEmployeesAssignedToOtherShifts(
    tenantId: string,
    employeeIds: string[],
    excludeShiftId?: string,
  ): Promise<Set<string>> {
    const uniqueIds = [...new Set(employeeIds)];
    if (uniqueIds.length === 0) return new Set();
    const conflicts = await this.db.corporateShiftTemplate.findMany({
      where: {
        tenantId,
        ...(excludeShiftId ? { id: { not: excludeShiftId } } : {}),
        employeeIds: { hasSome: uniqueIds },
      },
      select: { employeeIds: true },
    });
    const assigned = new Set<string>();
    for (const template of conflicts ?? []) {
      for (const employeeId of template.employeeIds ?? []) {
        if (uniqueIds.includes(employeeId)) assigned.add(employeeId);
      }
    }
    return assigned;
  }

  private async assertNoShiftAssignmentConflicts(
    tenantId: string,
    employeeIds: string[],
    excludeShiftId?: string,
  ): Promise<void> {
    const conflicts = await this.findEmployeesAssignedToOtherShifts(tenantId, employeeIds, excludeShiftId);
    if (conflicts.size > 0) {
      throw new ConflictException('One or more employees are already assigned to another shift');
    }
  }

  private async generateDemandAndPlan(
    templateId: string,
    reportPlannerFailure = false,
    onDemandCreated?: (requestIds: string[]) => void,
  ): Promise<ShiftRoutePlanningOutcome> {
    const horizonDays = this.autoPlanner?.plannerConfig.horizonDays ?? 3;
    const demand = await this.demand.syncTemplateById(templateId, new Date(), horizonDays);
    onDemandCreated?.(demand.createdRequestIds);
    if (demand.eligibleEmployees === 0) {
      this.logger.warn(JSON.stringify({
        event: 'corporate_shift_template.no_eligible_employees',
        templateId,
        assignedEmployees: demand.assignedEmployees,
      }));
      return {
        routesCreated: 0,
        message: 'No routes could be created because the selected employees do not have valid pickup and office locations.',
      };
    }

    if (!this.autoPlanner?.plannerConfig.enabled) {
      return {
        routesCreated: 0,
        message: 'No routes could be created because automatic route planning is disabled.',
      };
    }

    if (reportPlannerFailure && demand.planGroups.length === 0) {
      return {
        routesCreated: 0,
        message: 'No route demand was generated for the selected weekdays in the current planning window.',
      };
    }
    try {
      const plannerErrors: string[] = [];
      const result = await this.autoPlanner.tick(
        Date.now(),
        (message) => plannerErrors.push(message),
        reportPlannerFailure ? { groups: demand.planGroups } : undefined,
      );
      this.logger.log(JSON.stringify({
        event: 'corporate_shift_template.auto_plan_triggered',
        templateId,
        requestsInserted: demand.requestsInserted,
        routesCreated: result.routesCreated,
        failedGroups: result.failed,
        skipped: result.skipped,
      }));
      if (reportPlannerFailure && result.failed > 0) {
        return {
          routesCreated: result.routesCreated,
          error: routePlanningFailureReason(plannerErrors),
        };
      }
      if (reportPlannerFailure && result.skipped) {
        return {
          routesCreated: 0,
          error: 'Route planning is already running. Please wait a moment and try again.',
        };
      }
      if (reportPlannerFailure && result.routesCreated === 0) {
        return {
          routesCreated: 0,
          message: result.noRoutesReason
            ?? 'No routes were created for the generated trip requests. Check employee locations and office settings, then try again.',
        };
      }
      return {
        routesCreated: result.routesCreated,
        message: result.skipped
          ? 'Route planning was already in progress; this planning pass was skipped.'
          : `Route planning completed. ${result.routesCreated} route(s) created.`,
      };
    } catch (error: any) {
      this.logger.error(JSON.stringify({
        event: 'corporate_shift_template.auto_plan_trigger_failed',
        templateId,
        error: error?.message ?? String(error),
      }));
      return reportPlannerFailure
        ? { routesCreated: 0, error: routePlanningFailureReason([error?.message ?? String(error)]) }
        : { routesCreated: 0 };
    }
  }

  private async managerEmployeeIds(
    tenantId: string,
    managerUserId: string,
    officeScope?: string[] | null,
  ): Promise<string[]> {
    const rows = await this.db.corporateEmployee.findMany({
      where: {
        tenantId,
        managerUserId,
        ...(Array.isArray(officeScope) ? { officeId: { in: officeScope } } : {}),
      },
      select: { id: true },
    });
    return (rows ?? []).map((employee: { id: string }) => employee.id);
  }

  private async validateEmployees(
    tenantId: string,
    employeeIds: string[],
    actorUserId?: string,
    actorRole?: UserRole,
    officeScope?: string[] | null,
  ): Promise<void> {
    if (employeeIds.length === 0) return;
    const ownedEmployees = await this.db.corporateEmployee.count({
      where: {
        tenantId,
        id: { in: employeeIds },
        ...(actorRole === UserRole.CORPORATE_MANAGER
          ? {
              managerUserId: actorUserId,
              ...(Array.isArray(officeScope) ? { officeId: { in: officeScope } } : {}),
            }
          : {}),
      },
    });
    if (ownedEmployees !== employeeIds.length) {
      if (actorRole === UserRole.CORPORATE_MANAGER) {
        throw new ForbiddenException('One or more employees are not assigned to this manager');
      }
      throw new BadRequestException('One or more employees are not in the selected tenant');
    }
  }

  private normalizeImportHeader(value: unknown): string {
    return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  private duplicateValues(values: string[]): Set<string> {
    const counts = new Map<string, number>();
    for (const value of values) {
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return new Set([...counts].filter(([, count]) => count > 1).map(([value]) => value));
  }
}
