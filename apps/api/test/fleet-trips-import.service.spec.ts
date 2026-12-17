import * as ExcelJS from 'exceljs';
import { DatabaseService } from '../src/database/database.service';
import { FleetTripsImportService } from '../src/domains/fleet/portal/trips/fleet-trips-import.service';

const headers = [
  'External Reference',
  'Driver ID',
  'Vendor ID',
  'Vehicle ID',
  'Vehicle Type',
  'Pickup Address',
  'Pickup Latitude',
  'Pickup Longitude',
  'Drop Address',
  'Drop Latitude',
  'Drop Longitude',
  'Reporting Time (ISO-8601)',
  'Trip Date (ISO-8601)',
  'Status',
  'Terminal Time (ISO-8601)',
  'Driver Earnings (INR)',
  'Distance (km)',
];

async function createWorkbook(status = 'COMPLETED') {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Trips');
  sheet.addRow(headers);
  sheet.addRow([
    'legacy-0001',
    '7eac32f2-7f72-47eb-9c4a-95f870f377f4',
    'f15662c4-6953-41c5-806a-182a51fa4d11',
    '',
    'SEDAN',
    'Pickup',
    12.9716,
    77.5946,
    'Drop',
    12.9352,
    77.6245,
    '2026-12-01T10:00:00+05:30',
    '2026-12-01T09:00:00+05:30',
    status,
    '2026-12-01T11:00:00+05:30',
    500,
    10,
  ]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('FleetTripsImportService', () => {
  it('creates only terminal trips for drivers scoped to the current fleet', async () => {
    const tx = {
      trip: {
        findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'existing-trip' }),
        create: jest.fn().mockResolvedValue({}),
      },
      requirement: { create: jest.fn().mockResolvedValue({ id: 'requirement-id' }) },
      assignment: { create: jest.fn().mockResolvedValue({ id: 'assignment-id' }) },
    };
    const db = {
      driver: { findFirst: jest.fn().mockResolvedValue({ id: 'driver-id' }) },
      vendor: { findUnique: jest.fn().mockResolvedValue({ id: 'vendor-id' }) },
      vehicle: { findFirst: jest.fn() },
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<void>) => callback(tx)),
    };
    const service = new FleetTripsImportService(db as unknown as DatabaseService);
    const buffer = await createWorkbook();

    const result = await service.importWorkbook('fleet-id', { buffer, size: 1024 });
    const duplicateResult = await service.importWorkbook('fleet-id', { buffer, size: 1024 });

    expect(db.driver.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: '7eac32f2-7f72-47eb-9c4a-95f870f377f4', fleetId: 'fleet-id' } }),
    );
    expect(result).toMatchObject({ importedCount: 1, skippedCount: 0 });
    expect(tx.trip.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'COMPLETED',
        driverRate: 500,
        totalDriverEarnings: 500,
      }),
    }));
    expect(duplicateResult).toMatchObject({ importedCount: 0, skippedCount: 1 });
    expect(tx.trip.create).toHaveBeenCalledTimes(1);
  });

  it('creates a template with the required columns and terminal-status choices', async () => {
    const service = new FleetTripsImportService({} as DatabaseService);
    const buffer = await service.createImportTemplate();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet = workbook.getWorksheet('Trips');
    const rowValues = sheet?.getRow(1).values;

    expect(Array.isArray(rowValues) ? rowValues.slice(1) : []).toEqual(headers);
    expect(sheet?.getCell(2, 14).dataValidation.formulae).toEqual(['"COMPLETED,CANCELLED"']);
  });

  it('skips operational statuses without creating trip records', async () => {
    const db = {
      driver: { findFirst: jest.fn() },
      vendor: { findUnique: jest.fn() },
      vehicle: { findFirst: jest.fn() },
      $transaction: jest.fn(),
    };
    const service = new FleetTripsImportService(db as unknown as DatabaseService);

    const result = await service.importWorkbook('fleet-id', {
      buffer: await createWorkbook('IN_PROGRESS'),
      size: 1024,
    });

    expect(result.importedCount).toBe(0);
    expect(result.skippedCount).toBe(1);
    expect(result.errors[0].reason).toContain('active trips cannot be imported');
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
