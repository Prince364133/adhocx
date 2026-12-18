import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@adhocx/contracts';
import * as XLSX from '@e965/xlsx';
import { CorporateShiftTemplateService } from './corporate-shift-template.service';
import { CorporateSchedulingController } from './corporate-scheduling.controller';

function csvBuffer(rows: unknown[][]): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Employees');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'csv' }) as Buffer;
}

describe('CorporateShiftTemplateService manager workflows', () => {
  let db: any;
  let audit: any;
  let demand: any;
  let service: CorporateShiftTemplateService;

  beforeEach(() => {
    db = {
      corporateShiftTemplate: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        delete: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      corporateTransportRequest: { deleteMany: jest.fn() },
      corporateEmployee: {
        count: jest.fn(),
        findMany: jest.fn(),
      },
      corporateOffice: { findFirst: jest.fn() },
      corporateHoliday: { create: jest.fn(), findMany: jest.fn() },
      $transaction: jest.fn(async (work: (tx: any) => Promise<unknown>) => work({
        corporateTransportRequest: { deleteMany: db.corporateTransportRequest.deleteMany },
        corporateShiftTemplate: { delete: db.corporateShiftTemplate.delete },
      })),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    demand = {
      syncTemplateById: jest.fn().mockResolvedValue({
        templateId: 'shift-1',
        alreadyCurrent: false,
        requestsInserted: 2,
        createdRequestIds: [],
        planGroups: [],
        eligibleEmployees: 1,
        assignedEmployees: 1,
        horizonThrough: '2026-11-12',
      }),
    };
    service = new CorporateShiftTemplateService(db, audit, undefined, demand);
  });

  it('scopes manager shift-template lists to shifts containing their employees', async () => {
    db.corporateEmployee.findMany.mockResolvedValue([{ id: 'employee-1' }]);
    db.corporateShiftTemplate.findMany.mockResolvedValue([
      { id: 'shift-1', employeeIds: ['employee-1', 'employee-outside-team'] },
    ]);

    const result = await service.listShiftTemplates(
      'tenant-1',
      'manager-1',
      UserRole.CORPORATE_MANAGER,
    );

    expect(db.corporateShiftTemplate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-1',
          OR: [
            { managerUserId: 'manager-1' },
            { employeeIds: { hasSome: ['employee-1'] } },
          ],
        },
      }),
    );
    expect(result).toEqual([{ id: 'shift-1', employeeIds: ['employee-1'] }]);
  });

  it('returns no schedules to a manager with no direct reports', async () => {
    db.corporateEmployee.findMany.mockResolvedValue([]);

    await expect(
      service.listShiftTemplates('tenant-1', 'manager-1', UserRole.CORPORATE_MANAGER),
    ).resolves.toEqual([]);
    expect(db.corporateShiftTemplate.findMany).not.toHaveBeenCalled();
  });

  it('requires an authenticated manager identity for schedule access', async () => {
    await expect(
      service.listShiftTemplates('tenant-1', undefined, UserRole.CORPORATE_MANAGER),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('normalizes legacy manager tokens before listing schedules', async () => {
    const shifts = { listShiftTemplates: jest.fn().mockResolvedValue([]) };
    const controller = new CorporateSchedulingController(shifts as any, {} as any);

    await controller.listShiftTemplates('tenant-1', {
      user: { id: 'manager-1', role: 'CORP_MANAGER' },
    });

    expect(shifts.listShiftTemplates).toHaveBeenCalledWith(
      'tenant-1',
      'manager-1',
      UserRole.CORPORATE_MANAGER,
      null,
    );
  });

  it('assigns newly created manager templates to their creator', async () => {
    db.corporateShiftTemplate.create.mockResolvedValue({
      id: 'shift-1',
      name: 'Morning',
    });

    await service.createShiftTemplate(
      'tenant-1',
      { name: 'Morning', loginTime: '09:00', logoutTime: '17:00' },
      'manager-1',
      UserRole.CORPORATE_MANAGER,
    );

    expect(db.corporateShiftTemplate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 'tenant-1',
          managerUserId: 'manager-1',
          employeeIds: [],
        }),
      }),
    );
  });

  it('allows creating a shift with the same working days and hours', async () => {
    db.corporateShiftTemplate.create.mockResolvedValue({ id: 'shift-2', name: 'Evening' });

    await service.createShiftTemplate(
      'tenant-1',
      { name: 'Evening', loginTime: '09:00', logoutTime: '17:00', weekdays: [1, 2, 3, 4, 5] },
    );

    expect(db.corporateShiftTemplate.create).toHaveBeenCalled();
  });

  it('allows the same shift name with a different schedule', async () => {
    db.corporateShiftTemplate.findFirst.mockResolvedValue(null);
    db.corporateShiftTemplate.create.mockResolvedValue({ id: 'shift-2', name: 'Morning' });

    await service.createShiftTemplate(
      'tenant-1',
      { name: 'Morning', loginTime: '10:00', logoutTime: '18:00', weekdays: [1, 2, 3, 4, 5] },
    );

    expect(db.corporateShiftTemplate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: 'Morning', loginTime: '10:00', logoutTime: '18:00' }),
      }),
    );
  });

  it('allows updating a shift to an existing schedule', async () => {
    const currentShift = {
      id: 'shift-1',
      name: 'Morning',
      loginTime: '09:00',
      logoutTime: '17:00',
      weekdays: [1, 2, 3, 4, 5],
      employeeIds: [],
      isActive: true,
    };
    db.corporateShiftTemplate.findFirst.mockResolvedValue(currentShift);
    db.corporateShiftTemplate.findUnique.mockResolvedValue({
      id: 'shift-1',
      employeeIds: [],
      isActive: true,
    });

    await service.updateShiftTemplate(
      'tenant-1',
      'shift-1',
      { name: 'Updated', loginTime: '09:00', logoutTime: '17:00', weekdays: [1, 2, 3, 4, 5] },
      'admin-1',
      UserRole.ADMIN,
    );

    expect(db.corporateShiftTemplate.updateMany).toHaveBeenCalled();
  });

  it('reports shift and route progress from the completed backend stages', async () => {
    db.corporateEmployee.count.mockResolvedValue(1);
    db.corporateShiftTemplate.findMany.mockResolvedValue([]);
    demand.syncTemplateById.mockResolvedValue({
      templateId: 'shift-1',
      alreadyCurrent: false,
      requestsInserted: 2,
      createdRequestIds: ['request-1'],
      planGroups: [{
        tenantId: 'tenant-1',
        officeId: 'office-1',
        shiftDate: '2026-11-12',
        shiftTime: '09:00',
        direction: 'LOGIN',
      }],
      eligibleEmployees: 1,
      assignedEmployees: 1,
      horizonThrough: '2026-11-12',
    });
    db.corporateShiftTemplate.create.mockResolvedValue({
      id: 'shift-1',
      name: 'Morning',
      employeeIds: ['employee-1'],
      isActive: true,
    });
    const planner = {
      plannerConfig: { horizonDays: 3, enabled: true },
      tick: jest.fn().mockResolvedValue({ failed: 0, routesCreated: 2, skipped: false }),
    };
    service = new CorporateShiftTemplateService(db, audit, planner as any, demand);
    const updates: Array<{ step: string; status: string; message?: string }> = [];

    await service.createShiftTemplate(
      'tenant-1',
      { name: 'Morning', loginTime: '09:00', logoutTime: '17:00', employeeIds: ['employee-1'] },
      'admin-1',
      UserRole.ADMIN,
      (update) => updates.push(update),
    );

    expect(demand.syncTemplateById).toHaveBeenCalledWith('shift-1', expect.any(Date), 3);
    expect(planner.tick).toHaveBeenCalledTimes(1);
    expect(planner.tick).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Function),
      {
        groups: [{
          tenantId: 'tenant-1',
          officeId: 'office-1',
          shiftDate: '2026-11-12',
          shiftTime: '09:00',
          direction: 'LOGIN',
        }],
      },
    );
    expect(updates.map(({ step, status }) => ({ step, status }))).toEqual([
      { step: 'shift', status: 'completed' },
      { step: 'routes', status: 'in_progress' },
      { step: 'routes', status: 'completed' },
    ]);
    expect(updates[2].message).toContain('2 route(s) created');
  });

  it('keeps the shift when route creation fails', async () => {
    db.corporateEmployee.count.mockResolvedValue(1);
    db.corporateShiftTemplate.findMany.mockResolvedValue([]);
    db.corporateShiftTemplate.create.mockResolvedValue({
      id: 'shift-1',
      name: 'Morning',
      employeeIds: ['employee-1'],
      isActive: true,
    });
    demand.syncTemplateById.mockResolvedValue({
      templateId: 'shift-1',
      alreadyCurrent: false,
      requestsInserted: 1,
      createdRequestIds: ['request-1'],
      planGroups: [{
        tenantId: 'tenant-1',
        officeId: 'office-1',
        shiftDate: '2026-11-12',
        shiftTime: '09:00',
        direction: 'LOGIN',
      }],
      eligibleEmployees: 1,
      assignedEmployees: 1,
      horizonThrough: '2026-11-12',
    });
    const planner = {
      plannerConfig: { horizonDays: 3, enabled: true },
      tick: jest.fn(async (_now: number, onFailure: (message: string) => void) => {
        onFailure('Invalid tx.corporateRouteStop.create() invocation. Unique constraint failed on transport_request_id.');
        return { failed: 1, routesCreated: 0, skipped: false };
      }),
    };
    service = new CorporateShiftTemplateService(db, audit, planner as any, demand);
    const updates: Array<{ step: string; status: string; message?: string }> = [];

    const shift = await service.createShiftTemplate(
      'tenant-1',
      { name: 'Morning', loginTime: '09:00', logoutTime: '17:00', employeeIds: ['employee-1'] },
      'admin-1',
      UserRole.ADMIN,
      (update) => updates.push(update),
    );

    expect(shift.id).toBe('shift-1');
    expect(db.corporateShiftTemplate.delete).not.toHaveBeenCalled();
    expect(updates).toContainEqual(expect.objectContaining({ step: 'routes', status: 'failed' }));
    expect(updates).toContainEqual(expect.objectContaining({ step: 'shift', status: 'completed' }));
  });

  it('keeps the shift when demand generation throws', async () => {
    db.corporateEmployee.count.mockResolvedValue(1);
    db.corporateShiftTemplate.findMany.mockResolvedValue([]);
    db.corporateShiftTemplate.create.mockResolvedValue({
      id: 'shift-1',
      name: 'Morning',
      employeeIds: ['employee-1'],
      isActive: true,
    });
    demand.syncTemplateById.mockRejectedValue(new Error('Demand service unavailable'));
    const updates: Array<{ step: string; status: string; message?: string }> = [];

    const shift = await service.createShiftTemplate(
      'tenant-1',
      { name: 'Morning', loginTime: '09:00', logoutTime: '17:00', employeeIds: ['employee-1'] },
      'admin-1',
      UserRole.ADMIN,
      (update) => updates.push(update),
    );

    expect(shift.id).toBe('shift-1');
    expect(db.corporateShiftTemplate.delete).not.toHaveBeenCalled();
    expect(updates).toContainEqual(expect.objectContaining({ step: 'routes', status: 'failed' }));
  });

  it('does not allow a manager to update a shift outside their visibility', async () => {
    db.corporateEmployee.findMany.mockResolvedValue([{ id: 'employee-1' }]);
    db.corporateShiftTemplate.findFirst.mockResolvedValue(null);

    await expect(
      service.updateShiftTemplate(
        'tenant-1',
        'shift-2',
        { name: 'Changed' },
        'manager-1',
        UserRole.CORPORATE_MANAGER,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(db.corporateShiftTemplate.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'shift-2',
        tenantId: 'tenant-1',
        OR: [
          { managerUserId: 'manager-1' },
          { employeeIds: { hasSome: ['employee-1'] } },
        ],
      },
    });
  });

  it('lets a manager update only their own employees on a shared shift', async () => {
    db.corporateEmployee.findMany.mockResolvedValue([{ id: 'emp-mine-1' }, { id: 'emp-mine-2' }]);
    db.corporateEmployee.count.mockResolvedValue(1);
    db.corporateShiftTemplate.findMany.mockResolvedValue([]);
    const sharedShift = {
      id: 'shift-shared',
      tenantId: 'tenant-1',
      managerUserId: 'manager-2',
      name: 'Morning',
      loginTime: '09:00',
      logoutTime: '17:00',
      weekdays: [1, 2, 3, 4, 5],
      employeeIds: ['emp-mine-1', 'emp-other-1', 'emp-other-2'],
      isOvernight: false,
      isActive: true,
      updatedAt: new Date('2026-01-01'),
    };
    db.corporateShiftTemplate.findFirst.mockResolvedValue(sharedShift);
    db.corporateShiftTemplate.findUnique.mockResolvedValue({
      ...sharedShift,
      employeeIds: ['emp-other-1', 'emp-other-2', 'emp-mine-2'],
    });

    const result = await service.updateShiftTemplate(
      'tenant-1',
      'shift-shared',
      { employeeIds: ['emp-mine-2'] },
      'manager-1',
      UserRole.CORPORATE_MANAGER,
    );

    expect(db.corporateShiftTemplate.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          employeeIds: expect.arrayContaining(['emp-other-1', 'emp-other-2', 'emp-mine-2']),
        }),
      }),
    );
    const written = db.corporateShiftTemplate.updateMany.mock.calls[0][0].data.employeeIds;
    expect(written).toHaveLength(3);
    expect(written).not.toContain('emp-mine-1');
    expect(result.employeeIds).toEqual(['emp-mine-2']);
  });

  it('rejects metadata changes by a manager even on their own shift', async () => {
    db.corporateEmployee.findMany.mockResolvedValue([{ id: 'emp-mine-1' }]);
    db.corporateEmployee.count.mockResolvedValue(1);
    db.corporateShiftTemplate.findFirst.mockResolvedValue({
      id: 'shift-shared',
      tenantId: 'tenant-1',
      managerUserId: 'manager-1',
      name: 'Morning',
      loginTime: '09:00',
      logoutTime: '17:00',
      weekdays: [1, 2, 3, 4, 5],
      employeeIds: ['emp-mine-1'],
      isOvernight: false,
      isActive: true,
      updatedAt: new Date('2026-01-01'),
    });

    await expect(
      service.updateShiftTemplate(
        'tenant-1',
        'shift-shared',
        { name: 'Renamed', employeeIds: ['emp-mine-1'] },
        'manager-1',
        UserRole.CORPORATE_MANAGER,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.corporateShiftTemplate.updateMany).not.toHaveBeenCalled();
  });

  it('deletes only a manager-owned shift template and audits the deletion', async () => {
    await expect(
      service.deleteShiftTemplate('tenant-1', 'shift-1', 'manager-1', UserRole.CORPORATE_MANAGER),
    ).resolves.toEqual({ id: 'shift-1', deleted: true });

    expect(db.corporateShiftTemplate.deleteMany).toHaveBeenCalledWith({
      where: { id: 'shift-1', tenantId: 'tenant-1', managerUserId: 'manager-1' },
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      action: 'CORPORATE_SHIFT_TEMPLATE_DELETED',
      entityId: 'shift-1',
    }));
  });

  it('returns not found when the requested shift template cannot be deleted', async () => {
    db.corporateShiftTemplate.deleteMany.mockResolvedValue({ count: 0 });

    await expect(
      service.deleteShiftTemplate('tenant-1', 'missing-shift', 'manager-1', UserRole.CORPORATE_MANAGER),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('imports valid existing employees and reports invalid rows', async () => {
    db.corporateShiftTemplate.findFirst.mockResolvedValue({
      id: 'shift-1',
      employeeIds: ['employee-existing'],
      isActive: true,
    });
    db.corporateEmployee.findMany
      .mockResolvedValueOnce([{ id: 'employee-existing' }])
      .mockResolvedValueOnce([
        { id: 'employee-new', employeeCode: 'EMP-2', email: 'new@example.com' },
      ]);

    const result = await service.importShiftEmployees(
      'tenant-1',
      'shift-1',
      {
        originalname: 'assignments.csv',
        buffer: csvBuffer([
          ['Employee Name', 'Employee ID', 'Phone Number', 'Email ID', 'Address'],
          ['New Employee', 'EMP-2', '+14155550123', 'new@example.com', '12 Main St'],
          ['Incomplete Employee', 'EMP-3', '', 'other@example.com', ''],
        ]),
      } as Express.Multer.File,
      'manager-1',
      UserRole.CORPORATE_MANAGER,
    );

    expect(result.addedCount).toBe(1);
    expect(result.addedEmployeeIds).toEqual(['employee-new']);
    expect(result.invalidRows).toHaveLength(1);
    expect(result.invalidRows[0].row).toBe(3);
    expect(db.corporateShiftTemplate.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'shift-1',
        tenantId: 'tenant-1',
        updatedAt: undefined,
        managerUserId: 'manager-1',
      },
      data: {
        employeeIds: ['employee-existing', 'employee-new'],
        demandGeneratedThrough: null,
      },
    });
    expect(db.corporateEmployee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          managerUserId: 'manager-1',
        }),
      }),
    );
    expect(demand.syncTemplateById).toHaveBeenCalledWith('shift-1', expect.any(Date), 3);
  });

  it('reports all repeated IDs and emails without importing ambiguous rows', async () => {
    db.corporateShiftTemplate.findFirst.mockResolvedValue({
      id: 'shift-1',
      employeeIds: [],
    });

    const result = await service.importShiftEmployees(
      'tenant-1',
      'shift-1',
      {
        originalname: 'assignments.csv',
        buffer: csvBuffer([
          ['Employee Name', 'Employee ID', 'Phone Number', 'Email ID', 'Address'],
          ['Employee One', 'EMP-1', '+14155550123', 'same@example.com', '12 Main St'],
          ['Employee Two', 'EMP-1', '+14155550124', 'same@example.com', '13 Main St'],
        ]),
      } as Express.Multer.File,
      'manager-1',
      UserRole.CORPORATE_MANAGER,
    );

    expect(result.duplicateRows).toHaveLength(2);
    expect(result.processedCount).toBe(0);
    expect(db.corporateEmployee.findMany).not.toHaveBeenCalled();
    expect(db.corporateShiftTemplate.update).not.toHaveBeenCalled();
  });

  it('rejects creating a shift with an employee already assigned to another shift', async () => {
    db.corporateEmployee.count.mockResolvedValue(1);
    db.corporateShiftTemplate.findMany.mockResolvedValue([{ employeeIds: ['employee-1'] }]);

    await expect(
      service.createShiftTemplate(
        'tenant-1',
        { name: 'Evening', loginTime: '14:00', logoutTime: '22:00', employeeIds: ['employee-1'] },
        'admin-1',
        UserRole.ADMIN,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(db.corporateShiftTemplate.create).not.toHaveBeenCalled();
  });

  it('excludes the current shift and unchanged employees when checking update conflicts', async () => {
    const currentShift = {
      id: 'shift-1',
      name: 'Morning',
      loginTime: '09:00',
      logoutTime: '17:00',
      weekdays: [1, 2, 3, 4, 5],
      employeeIds: ['employee-1'],
      isActive: true,
    };
    db.corporateShiftTemplate.findFirst.mockResolvedValue(currentShift);
    db.corporateEmployee.count.mockResolvedValue(2);
    db.corporateShiftTemplate.findMany.mockResolvedValue([]);
    db.corporateShiftTemplate.updateMany.mockResolvedValue({ count: 1 });
    db.corporateShiftTemplate.findUnique.mockResolvedValue({
      id: 'shift-1',
      employeeIds: ['employee-1', 'employee-2'],
      isActive: true,
    });

    await service.updateShiftTemplate(
      'tenant-1',
      'shift-1',
      { employeeIds: ['employee-1', 'employee-2'] },
      'admin-1',
      UserRole.ADMIN,
    );

    expect(db.corporateShiftTemplate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          id: { not: 'shift-1' },
          employeeIds: { hasSome: ['employee-2'] },
        }),
      }),
    );
    expect(db.corporateShiftTemplate.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          employeeIds: ['employee-1', 'employee-2'],
          demandGeneratedThrough: null,
        }),
      }),
    );
  });

  it('reports imported employees already assigned to another shift as invalid rows', async () => {
    db.corporateShiftTemplate.findFirst.mockResolvedValue({ id: 'shift-1', employeeIds: [] });
    db.corporateEmployee.findMany.mockResolvedValue([
      { id: 'employee-new', employeeCode: 'EMP-2', email: 'new@example.com' },
    ]);
    db.corporateShiftTemplate.findMany.mockResolvedValue([{ employeeIds: ['employee-new'] }]);

    const result = await service.importShiftEmployees(
      'tenant-1',
      'shift-1',
      {
        originalname: 'assignments.csv',
        buffer: csvBuffer([
          ['Employee Name', 'Employee ID', 'Phone Number', 'Email ID', 'Address'],
          ['New Employee', 'EMP-2', '+14155550123', 'new@example.com', '12 Main St'],
        ]),
      } as Express.Multer.File,
      'manager-1',
      UserRole.CORPORATE_MANAGER,
    );

    expect(result.addedCount).toBe(0);
    expect(result.invalidRows).toHaveLength(1);
    expect(result.invalidRows[0].errors).toContain('Employee is already assigned to another shift');
    expect(db.corporateShiftTemplate.update).not.toHaveBeenCalled();
  });
});
