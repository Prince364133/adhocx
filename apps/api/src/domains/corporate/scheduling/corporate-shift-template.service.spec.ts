import { ConflictException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@adhocx/contracts';
import * as XLSX from '@e965/xlsx';
import { CorporateShiftTemplateService } from './corporate-shift-template.service';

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
      },
      corporateEmployee: {
        count: jest.fn(),
        findMany: jest.fn(),
      },
      corporateOffice: { findFirst: jest.fn() },
      corporateHoliday: { create: jest.fn(), findMany: jest.fn() },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    demand = {
      syncTemplateById: jest.fn().mockResolvedValue({
        templateId: 'shift-1',
        alreadyCurrent: false,
        requestsInserted: 2,
        eligibleEmployees: 1,
        assignedEmployees: 1,
        horizonThrough: '2026-11-12',
      }),
    };
    service = new CorporateShiftTemplateService(db, audit, undefined, demand);
  });

  it('scopes manager shift-template lists to templates they own', async () => {
    db.corporateShiftTemplate.findMany.mockResolvedValue([]);

    await service.listShiftTemplates(
      'tenant-1',
      'manager-1',
      UserRole.CORPORATE_MANAGER,
    );

    expect(db.corporateShiftTemplate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: 'tenant-1', managerUserId: 'manager-1' },
      }),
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

  it('does not allow a manager to update another manager’s template', async () => {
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
        managerUserId: 'manager-1',
      },
    });
  });

  it('imports valid existing employees and reports invalid rows', async () => {
    db.corporateShiftTemplate.findFirst.mockResolvedValue({
      id: 'shift-1',
      employeeIds: ['employee-existing'],
      isActive: true,
    });
    db.corporateEmployee.findMany.mockResolvedValue([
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
    db.corporateShiftTemplate.findFirst.mockResolvedValue({
      id: 'shift-1',
      name: 'Morning',
      loginTime: '09:00',
      logoutTime: '17:00',
      weekdays: [1, 2, 3, 4, 5],
      employeeIds: ['employee-1'],
      isActive: true,
    });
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
