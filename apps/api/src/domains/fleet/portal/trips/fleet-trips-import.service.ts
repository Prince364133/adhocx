import { createHash } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { FleetTripImportResultDto } from '@adhocx/contracts';
import { DatabaseService } from '../../../../database/database.service';

const MAX_IMPORT_ROWS = 500;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const HEADERS = [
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

type HistoricalTripStatus = 'COMPLETED' | 'CANCELLED';

interface ParsedTripRow {
  rowNumber: number;
  externalReference: string;
  id: string;
  driverId: string;
  vendorId: string;
  vehicleId?: string;
  vehicleType: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropAddress: string;
  dropLat: number;
  dropLng: number;
  reportingTime: Date;
  tripDate: Date;
  status: HistoricalTripStatus;
  terminalTime: Date;
  earnings: number;
  distanceMeters?: number;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && value !== null && 'text' in value) {
    return String(value.text).trim();
  }
  return String(value ?? '').trim();
}

function cellNumber(value: ExcelJS.CellValue): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = cellText(value);
  if (!text) return undefined;
  const number = Number(text);
  return Number.isFinite(number) ? number : undefined;
}

function cellDate(value: ExcelJS.CellValue): Date | undefined {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  const text = cellText(value);
  if (!text) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(text)) {
    return undefined;
  }
  const date = new Date(text);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

function stableTripId(fleetId: string, externalReference: string): string {
  const namespace = Buffer.from(fleetId.replace(/-/g, ''), 'hex');
  const digest = createHash('sha1')
    .update(namespace)
    .update(externalReference.toLowerCase())
    .digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

@Injectable()
export class FleetTripsImportService {
  constructor(private readonly db: DatabaseService) {}

  async createImportTemplate(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'AdhocX Fleet Portal';

    const instructions = workbook.addWorksheet('Instructions');
    instructions.addRows([
      ['Fleet trip history import'],
      ['Use the Trips sheet and keep the header names unchanged.'],
      ['Only historical COMPLETED and CANCELLED trips are accepted. Active trips cannot be imported.'],
      ['Driver ID must belong to your fleet; Vendor ID must be an existing vendor. Vehicle ID is optional and must belong to the selected driver.'],
      ['Addresses, coordinates, reporting time, trip date, status, and terminal time are required. Dates must include a timezone, for example 2026-12-17T10:30:00+05:30.'],
      ['Driver Earnings (INR) is required for completed trips and must be zero or greater. Cancelled trips import with zero earnings.'],
      ['External Reference must be unique for each source trip. Re-imports with the same fleet and reference are skipped.'],
      ['Maximum 500 data rows per workbook.'],
    ]);
    instructions.getColumn(1).width = 120;
    instructions.getRow(1).font = { bold: true, size: 14 };
    instructions.eachRow((row) => {
      row.alignment = { vertical: 'top', wrapText: true };
    });

    const trips = workbook.addWorksheet('Trips', { views: [{ state: 'frozen', ySplit: 1 }] });
    trips.addRow(HEADERS);
    trips.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    trips.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    trips.getRow(1).alignment = { vertical: 'middle', wrapText: true };
    trips.getRow(1).height = 36;
    trips.columns = HEADERS.map((header) => ({ header, width: Math.max(18, header.length + 3) }));
    for (let rowNumber = 2; rowNumber <= MAX_IMPORT_ROWS + 1; rowNumber += 1) {
      trips.getCell(rowNumber, 14).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: ['"COMPLETED,CANCELLED"'],
      };
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  async importWorkbook(
    fleetId: string,
    file: { buffer?: Buffer; size?: number } | undefined,
  ): Promise<FleetTripImportResultDto> {
    if (!file?.buffer?.length) throw new BadRequestException('Select an Excel workbook to import.');
    if ((file.size ?? file.buffer.length) > MAX_IMPORT_BYTES) {
      throw new BadRequestException('Trip import workbooks must be 5 MB or smaller.');
    }

    const workbook = new ExcelJS.Workbook();
    try {
      const excelBuffer = Buffer.from(file.buffer) as unknown as Parameters<typeof workbook.xlsx.load>[0];
      await workbook.xlsx.load(excelBuffer);
    } catch {
      throw new BadRequestException('Unable to read this workbook. Download and use the provided .xlsx template.');
    }

    const sheet = workbook.getWorksheet('Trips');
    if (!sheet) throw new BadRequestException('The workbook must contain a Trips worksheet.');

    const headerValues = sheet.getRow(1).values as ExcelJS.CellValue[];
    const columnByHeader = new Map<string, number>();
    for (let column = 1; column < headerValues.length; column += 1) {
      const header = cellText(headerValues[column]).toLowerCase();
      if (header) columnByHeader.set(header, column);
    }
    const missingHeaders = HEADERS.filter((header) => !columnByHeader.has(header.toLowerCase()));
    if (missingHeaders.length) {
      throw new BadRequestException(`The Trips worksheet is missing required columns: ${missingHeaders.join(', ')}.`);
    }

    const dataRows = Array.from({ length: Math.max(0, sheet.rowCount - 1) }, (_, index) => index + 2)
      .filter((rowNumber) => {
        const row = sheet.getRow(rowNumber);
        return row.hasValues;
      });
    if (dataRows.length > MAX_IMPORT_ROWS) {
      throw new BadRequestException(`A workbook may contain no more than ${MAX_IMPORT_ROWS} trip rows.`);
    }
    if (!dataRows.length) {
      throw new BadRequestException('The Trips worksheet does not contain any trip rows.');
    }

    const errors: FleetTripImportResultDto['errors'] = [];
    const validRows: ParsedTripRow[] = [];
    const seenReferences = new Set<string>();
    const read = (rowNumber: number, header: string) =>
      sheet.getRow(rowNumber).getCell(columnByHeader.get(header.toLowerCase())!).value;
    const error = (rowNumber: number, reason: string) => errors.push({ row: rowNumber, reason });

    for (const rowNumber of dataRows) {
      const externalReference = cellText(read(rowNumber, 'External Reference'));
      const driverId = cellText(read(rowNumber, 'Driver ID'));
      const vendorId = cellText(read(rowNumber, 'Vendor ID'));
      const vehicleId = cellText(read(rowNumber, 'Vehicle ID')) || undefined;
      const vehicleType = cellText(read(rowNumber, 'Vehicle Type'));
      const pickupAddress = cellText(read(rowNumber, 'Pickup Address'));
      const pickupLat = cellNumber(read(rowNumber, 'Pickup Latitude'));
      const pickupLng = cellNumber(read(rowNumber, 'Pickup Longitude'));
      const dropAddress = cellText(read(rowNumber, 'Drop Address'));
      const dropLat = cellNumber(read(rowNumber, 'Drop Latitude'));
      const dropLng = cellNumber(read(rowNumber, 'Drop Longitude'));
      const reportingTime = cellDate(read(rowNumber, 'Reporting Time (ISO-8601)'));
      const tripDate = cellDate(read(rowNumber, 'Trip Date (ISO-8601)'));
      const rawStatus = cellText(read(rowNumber, 'Status')).toUpperCase();
      const terminalTime = cellDate(read(rowNumber, 'Terminal Time (ISO-8601)'));
      const earnings = cellNumber(read(rowNumber, 'Driver Earnings (INR)'));
      const distanceKm = cellNumber(read(rowNumber, 'Distance (km)'));

      const requiredText = [
        ['External Reference', externalReference],
        ['Driver ID', driverId],
        ['Vendor ID', vendorId],
        ['Vehicle Type', vehicleType],
        ['Pickup Address', pickupAddress],
        ['Drop Address', dropAddress],
      ] as const;
      const missing = requiredText.find(([, value]) => !value);
      if (missing) {
        error(rowNumber, `${missing[0]} is required.`);
        continue;
      }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(driverId)) {
        error(rowNumber, 'Driver ID must be a UUID.');
        continue;
      }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(vendorId)) {
        error(rowNumber, 'Vendor ID must be a UUID.');
        continue;
      }
      if (vehicleId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(vehicleId)) {
        error(rowNumber, 'Vehicle ID must be a UUID when supplied.');
        continue;
      }
      if (
        pickupLat === undefined || pickupLat < -90 || pickupLat > 90 ||
        dropLat === undefined || dropLat < -90 || dropLat > 90 ||
        pickupLng === undefined || pickupLng < -180 || pickupLng > 180 ||
        dropLng === undefined || dropLng < -180 || dropLng > 180
      ) {
        error(rowNumber, 'Pickup and drop coordinates must be valid latitude/longitude values.');
        continue;
      }
      if (!reportingTime || !tripDate || !terminalTime) {
        error(rowNumber, 'Reporting time, trip date, and terminal time must be valid dates.');
        continue;
      }
      if (terminalTime < reportingTime || terminalTime < tripDate || terminalTime > new Date()) {
        error(rowNumber, 'Terminal time must be after reporting time and trip date, and cannot be in the future.');
        continue;
      }
      if (rawStatus !== 'COMPLETED' && rawStatus !== 'CANCELLED') {
        error(rowNumber, 'Status must be COMPLETED or CANCELLED; active trips cannot be imported.');
        continue;
      }
      if (rawStatus === 'COMPLETED' && (earnings === undefined || earnings < 0)) {
        error(rowNumber, 'Completed trips require non-negative Driver Earnings (INR).');
        continue;
      }
      if (
        earnings !== undefined &&
        (earnings > 99_999_999.99 || Math.abs(earnings * 100 - Math.round(earnings * 100)) > 1e-6)
      ) {
        error(rowNumber, 'Driver Earnings (INR) must be a non-negative amount with at most two decimal places.');
        continue;
      }
      if (rawStatus === 'CANCELLED' && earnings !== undefined && earnings !== 0) {
        error(rowNumber, 'Cancelled trips must have zero earnings.');
        continue;
      }
      if (distanceKm !== undefined && (distanceKm < 0 || distanceKm > 2_147_483.647)) {
        error(rowNumber, 'Distance (km) must fit the supported non-negative distance range.');
        continue;
      }

      const canonicalReference = externalReference.toLowerCase();
      if (seenReferences.has(canonicalReference)) {
        error(rowNumber, 'External Reference is duplicated in this workbook.');
        continue;
      }
      seenReferences.add(canonicalReference);

      const driver = await this.db.driver.findFirst({
        where: { id: driverId, fleetId },
        select: { id: true },
      });
      if (!driver) {
        error(rowNumber, 'Driver does not belong to this fleet.');
        continue;
      }
      const vendor = await this.db.vendor.findUnique({
        where: { id: vendorId },
        select: { id: true },
      });
      if (!vendor) {
        error(rowNumber, 'Vendor was not found.');
        continue;
      }
      if (vehicleId) {
        const vehicle = await this.db.vehicle.findFirst({
          where: { id: vehicleId, driverId },
          select: { id: true },
        });
        if (!vehicle) {
          error(rowNumber, 'Vehicle does not belong to the selected fleet driver.');
          continue;
        }
      }

      validRows.push({
        rowNumber,
        externalReference,
        id: stableTripId(fleetId, canonicalReference),
        driverId,
        vendorId,
        vehicleId,
        vehicleType,
        pickupAddress,
        pickupLat,
        pickupLng,
        dropAddress,
        dropLat,
        dropLng,
        reportingTime,
        tripDate,
        status: rawStatus,
        terminalTime,
        earnings: rawStatus === 'COMPLETED' ? earnings! : 0,
        distanceMeters: distanceKm === undefined ? undefined : Math.round(distanceKm * 1000),
      });
    }

    let importedCount = 0;
    if (validRows.length) {
      await this.db.$transaction(async (tx) => {
        for (const row of validRows) {
          const existing = await tx.trip.findUnique({ where: { id: row.id }, select: { id: true } });
          if (existing) {
            error(row.rowNumber, 'This External Reference has already been imported for this fleet.');
            continue;
          }
          const requirement = await tx.requirement.create({
            data: {
              vendorId: row.vendorId,
              vehicleType: row.vehicleType,
              quantity: 1,
              assignedQuantity: 1,
              pickupLat: row.pickupLat,
              pickupLng: row.pickupLng,
              pickupAddress: row.pickupAddress,
              dropLat: row.dropLat,
              dropLng: row.dropLng,
              dropAddress: row.dropAddress,
              reportingTime: row.reportingTime,
              ratePerVehicle: row.earnings,
              totalAmount: row.earnings,
              status: row.status,
              dispatchPolicy: 'PAUSED',
              notes: `Fleet history import: ${row.externalReference}`,
            },
          });
          const assignment = await tx.assignment.create({
            data: {
              requirementId: requirement.id,
              driverId: row.driverId,
              vehicleId: row.vehicleId,
              status: row.status,
              assignedAt: row.tripDate,
            },
          });
          await tx.trip.create({
            data: {
              id: row.id,
              requirementId: requirement.id,
              assignmentId: assignment.id,
              vendorId: row.vendorId,
              driverId: row.driverId,
              vehicleId: row.vehicleId,
              vehicleType: row.vehicleType,
              pickupAddress: row.pickupAddress,
              dropAddress: row.dropAddress,
              pickupLat: row.pickupLat,
              pickupLng: row.pickupLng,
              dropLat: row.dropLat,
              dropLng: row.dropLng,
              reportingTime: row.reportingTime,
              status: row.status,
              driverRate: row.earnings,
              totalDriverEarnings: row.earnings,
              actualDistanceM: row.distanceMeters,
              completedAt: row.status === 'COMPLETED' ? row.terminalTime : null,
              cancelledAt: row.status === 'CANCELLED' ? row.terminalTime : null,
              createdAt: row.tripDate,
            },
          });
          importedCount += 1;
        }
      });
    }

    return {
      importedCount,
      skippedCount: errors.length,
      errors,
      message: importedCount ? 'Historical trip import completed.' : 'No trips were imported.',
    };
  }
}
