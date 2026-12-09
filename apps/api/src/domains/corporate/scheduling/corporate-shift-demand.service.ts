import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as h3 from 'h3-js';
import { createHash } from 'crypto';
import { DatabaseService } from '../../../database/database.service';
import { IST_OFFSET_MINUTES, toDateOnly } from '../replanning/cutoff-policy';
import { addDays, isoWeekday } from './shift-calendar';

export interface ShiftDemandSyncResult {
  templateId: string;
  alreadyCurrent: boolean;
  requestsInserted: number;
  createdRequestIds: string[];
  planGroups: Array<{
    tenantId: string;
    officeId: string;
    shiftDate: string;
    shiftTime: string;
    direction: 'LOGIN' | 'LOGOUT';
  }>;
  eligibleEmployees: number;
  assignedEmployees: number;
  horizonThrough: string;
}

export interface UpcomingDemandSyncResult {
  templatesChecked: number;
  templatesSynced: number;
  requestsInserted: number;
  failed: number;
}

const DEMAND_SYNC_PAGE_SIZE = 200;

@Injectable()
export class CorporateShiftDemandService {
  private readonly logger = new Logger(CorporateShiftDemandService.name);

  constructor(private readonly db: DatabaseService) {}

  async syncTemplateById(
    templateId: string,
    now: Date = new Date(),
    horizonDays = 3,
  ): Promise<ShiftDemandSyncResult> {
    return this.db.$transaction(async (tx: any) => {
      const template = await tx.corporateShiftTemplate.findUnique({ where: { id: templateId } });
      if (!template) throw new NotFoundException(`Shift template ${templateId} not found`);
      return this.syncTemplate(tx, template, now, horizonDays);
    });
  }

  async syncUpcomingTemplates(
    now: Date,
    horizonDays: number,
  ): Promise<UpcomingDemandSyncResult> {
    const istToday = toDateOnly(new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000));
    const horizonThrough = addDays(istToday, horizonDays);
    const throughDate = new Date(`${horizonThrough}T00:00:00.000Z`);
    const result: UpcomingDemandSyncResult = {
      templatesChecked: 0,
      templatesSynced: 0,
      requestsInserted: 0,
      failed: 0,
    };
    let cursor: string | undefined;

    for (;;) {
      const templates = await this.db.corporateShiftTemplate.findMany({
        where: {
          isActive: true,
          employeeIds: { isEmpty: false },
          OR: [
            { demandGeneratedThrough: null },
            { demandGeneratedThrough: { lt: throughDate } },
          ],
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        orderBy: { id: 'asc' },
        take: DEMAND_SYNC_PAGE_SIZE,
      });

      for (const template of templates) {
        result.templatesChecked++;
        try {
          const synced = await this.db.$transaction((tx: any) =>
            this.syncTemplate(tx, template, now, horizonDays),
          );
          if (!synced.alreadyCurrent) {
            result.templatesSynced++;
            result.requestsInserted += synced.requestsInserted;
          }
        } catch (error: any) {
          result.failed++;
          this.logger.error(JSON.stringify({
            event: 'corporate_shift_demand.sync_failed',
            templateId: template.id,
            tenantId: template.tenantId,
            stage: 'demand_materialization',
            error: error?.message ?? String(error),
          }));
        }
      }

      if (templates.length < DEMAND_SYNC_PAGE_SIZE) break;
      cursor = templates[templates.length - 1].id;
    }

    if (result.templatesChecked > 0) {
      this.logger.log(JSON.stringify({ event: 'corporate_shift_demand.sync_pass', ...result, horizonThrough }));
    }
    return result;
  }

  private async syncTemplate(
    tx: any,
    template: any,
    now: Date,
    horizonDays: number,
  ): Promise<ShiftDemandSyncResult> {
    const istToday = toDateOnly(new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000));
    const horizonThrough = addDays(istToday, horizonDays);
    const currentThrough = template.demandGeneratedThrough
      ? toDateOnly(template.demandGeneratedThrough)
      : null;
    if (currentThrough && currentThrough >= horizonThrough) {
      return {
        templateId: template.id,
        alreadyCurrent: true,
        requestsInserted: 0,
        createdRequestIds: [],
        planGroups: [],
        eligibleEmployees: 0,
        assignedEmployees: template.employeeIds?.length ?? 0,
        horizonThrough,
      };
    }

    const assignedEmployeeIds: string[] = template.employeeIds ?? [];
    const employees: any[] = assignedEmployeeIds.length
      ? await tx.corporateEmployee.findMany({
          where: {
            id: { in: assignedEmployeeIds },
            tenantId: template.tenantId,
            isActive: true,
          },
          select: {
            id: true,
            tenantId: true,
            officeId: true,
            isActive: true,
            locations: {
              where: { isDefault: true },
              orderBy: { updatedAt: 'desc' },
              take: 1,
              select: { latitude: true, longitude: true, h3Res8Index: true },
            },
            office: {
              select: {
                id: true,
                tenantId: true,
                isActive: true,
                latitude: true,
                longitude: true,
                h3Res8Index: true,
              },
            },
          },
        })
      : [];

    const demandEmployees = employees.flatMap((employee) => {
      const home = employee.locations?.[0];
      const office = employee.office;
      const homeLat = Number(home?.latitude);
      const homeLng = Number(home?.longitude);
      const officeLat = Number(office?.latitude);
      const officeLng = Number(office?.longitude);
      if (
        !employee.isActive ||
        employee.tenantId !== template.tenantId ||
        !office?.isActive ||
        office.tenantId !== template.tenantId ||
        !home ||
        ![homeLat, homeLng, officeLat, officeLng].every(Number.isFinite) ||
        Math.abs(homeLat) > 90 ||
        Math.abs(officeLat) > 90 ||
        Math.abs(homeLng) > 180 ||
        Math.abs(officeLng) > 180
      ) {
        return [];
      }
      return [{
        employee,
        office,
        homeLat,
        homeLng,
        officeLat,
        officeLng,
        homeH3: home.h3Res8Index,
        officeH3: office.h3Res8Index,
      }];
    });

    const shiftDays = Array.from({ length: horizonDays + 1 }, (_, index) => addDays(istToday, index))
      .filter((day) => template.weekdays.includes(isoWeekday(day)));
    const holidays: any[] = shiftDays.length
      ? await tx.corporateHoliday.findMany({
          where: {
            tenantId: template.tenantId,
            holidayDate: {
              gte: new Date(`${shiftDays[0]}T00:00:00.000Z`),
              lte: new Date(
                `${addDays(shiftDays[shiftDays.length - 1], template.isOvernight ? 1 : 0)}T00:00:00.000Z`,
              ),
            },
          },
          select: { officeId: true, holidayDate: true },
        })
      : [];
    const holidayKeys = new Set(holidays.map((holiday) => `${holiday.officeId ?? '*'}:${toDateOnly(holiday.holidayDate)}`));
    const requests: any[] = [];
    const planGroups = new Map<string, ShiftDemandSyncResult['planGroups'][number]>();
    const addPlanGroup = (officeId: string, shiftDate: string, shiftTime: string, direction: 'LOGIN' | 'LOGOUT') => {
      const key = `${officeId}|${shiftDate}|${shiftTime}|${direction}`;
      planGroups.set(key, { tenantId: template.tenantId, officeId, shiftDate, shiftTime, direction });
    };

    if (template.isActive) {
      for (const shiftDay of shiftDays) {
        for (const { employee, office, homeLat, homeLng, officeLat, officeLng, homeH3, officeH3 } of demandEmployees) {
          const logoutDay = template.isOvernight ? addDays(shiftDay, 1) : shiftDay;
          const isHoliday = (day: string) =>
            holidayKeys.has(`*:${day}`) || holidayKeys.has(`${office.id}:${day}`);
          const loginHash = createHash('sha256')
            .update(`${template.tenantId}_${employee.id}_${shiftDay}_${template.loginTime}_LOGIN`)
            .digest('hex');
          const logoutHash = createHash('sha256')
            .update(`${template.tenantId}_${employee.id}_${logoutDay}_${template.logoutTime}_LOGOUT`)
            .digest('hex');
          if (!isHoliday(shiftDay)) {
            addPlanGroup(office.id, shiftDay, template.loginTime, 'LOGIN');
            requests.push({
              tenantId: template.tenantId,
              employeeId: employee.id,
              scheduledDate: new Date(`${shiftDay}T00:00:00.000Z`),
              shiftTime: template.loginTime,
              direction: 'LOGIN',
              pickupLat: homeLat,
              pickupLng: homeLng,
              dropoffLat: officeLat,
              dropoffLng: officeLng,
              h3PickupIndex: homeH3 || h3.latLngToCell(homeLat, homeLng, 8),
              status: 'APPROVED',
              idempotencyHash: loginHash,
            });
          }
          if (!isHoliday(logoutDay)) {
            addPlanGroup(office.id, logoutDay, template.logoutTime, 'LOGOUT');
            requests.push({
              tenantId: template.tenantId,
              employeeId: employee.id,
              scheduledDate: new Date(`${logoutDay}T00:00:00.000Z`),
              shiftTime: template.logoutTime,
              direction: 'LOGOUT',
              pickupLat: officeLat,
              pickupLng: officeLng,
              dropoffLat: homeLat,
              dropoffLng: homeLng,
              h3PickupIndex: officeH3 || h3.latLngToCell(officeLat, officeLng, 8),
              status: 'APPROVED',
              idempotencyHash: logoutHash,
            });
          }
        }
      }
    }

    let requestsInserted = 0;
    const createdRequestIds: string[] = [];
    for (let offset = 0; offset < requests.length; offset += 1000) {
      const inserted = await tx.corporateTransportRequest.createManyAndReturn({
        data: requests.slice(offset, offset + 1000),
        skipDuplicates: true,
        select: { id: true },
      });
      requestsInserted += inserted.length;
      createdRequestIds.push(...inserted.map((request: { id: string }) => request.id));
    }

    const marker = await tx.corporateShiftTemplate.updateMany({
      where: {
        id: template.id,
        updatedAt: template.updatedAt,
      },
      data: {
        demandGeneratedThrough: demandEmployees.length === assignedEmployeeIds.length
          ? throughDate(horizonThrough)
          : null,
      },
    });
    if (marker.count !== 1) {
      throw new ConflictException(`Shift template ${template.id} changed during demand generation; retrying`);
    }

    if (demandEmployees.length < assignedEmployeeIds.length) {
      this.logger.warn(JSON.stringify({
        event: 'corporate_shift_demand.employees_ineligible',
        templateId: template.id,
        tenantId: template.tenantId,
        assignedEmployees: assignedEmployeeIds.length,
        eligibleEmployees: demandEmployees.length,
      }));
    }

    this.logger.log(JSON.stringify({
      event: 'corporate_shift_demand.materialized',
      templateId: template.id,
      tenantId: template.tenantId,
      requestsConsidered: requests.length,
      requestsInserted,
      eligibleEmployees: demandEmployees.length,
      horizonThrough,
    }));

    return {
      templateId: template.id,
      alreadyCurrent: false,
      requestsInserted,
      createdRequestIds,
      planGroups: [...planGroups.values()],
      eligibleEmployees: demandEmployees.length,
      assignedEmployees: assignedEmployeeIds.length,
      horizonThrough,
    };
  }
}

function throughDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}
