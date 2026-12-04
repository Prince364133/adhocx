import { Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import {
  FleetDriverAnalyticsQueryDto,
  FleetTripsQueryDto,
} from '@adhocx/contracts';
import { FleetDriversService } from '../drivers/fleet-drivers.service';
import { FleetTripsService } from '../trips/fleet-trips.service';

@Injectable()
export class FleetExcelExportService {
  constructor(
    private readonly driversService: FleetDriversService,
    private readonly tripsService: FleetTripsService,
  ) {}

  private styleHeaderRow(row: ExcelJS.Row) {
    row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    row.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E3A8A' },
    };
    row.alignment = { vertical: 'middle', horizontal: 'left' };
    row.height = 24;
  }

  private autoFitColumns(sheet: ExcelJS.Worksheet) {
    sheet.columns.forEach((col) => {
      let maxLen = 12;
      col.eachCell?.({ includeEmpty: false }, (cell) => {
        const len = String(cell.value ?? '').length;
        if (len > maxLen) maxLen = len;
      });
      col.width = Math.min(48, maxLen + 4);
    });
  }

  async exportDriverWorkbook(
    fleetId: string,
    driverId: string,
    query: FleetDriverAnalyticsQueryDto = {},
  ): Promise<Buffer> {
    const detail = await this.driversService.getDriverDetail(fleetId, driverId, query);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'AdhocX Fleet Portal';
    wb.created = new Date();

    // Sheet 1: Driver Summary
    const summary = wb.addWorksheet('Driver Summary');
    summary.addRow(['Field', 'Value']);
    this.styleHeaderRow(summary.getRow(1));
    summary.addRows([
      ['Driver ID', detail.id],
      ['Full Name', detail.fullName],
      ['Phone', detail.phone],
      ['Email', detail.email || '—'],
      ['Verification Status', detail.verificationStatus],
      ['Availability Status', detail.availabilityStatus],
      ['Vehicle Plate', detail.vehiclePlate || 'Unassigned'],
      ['Vehicle Type / Model', [detail.vehicleType, detail.vehicleModel].filter(Boolean).join(' / ') || '—'],
      ['Filter Period', `${query.from || 'All'} to ${query.to || 'Present'}`],
      ['Source Filter', query.source || 'ALL'],
      ['Total Offers Received', detail.offerStats?.totalOffered ?? 0],
      ['Offers Accepted', detail.offerStats?.accepted ?? 0],
      ['Offers Rejected', detail.offerStats?.rejected ?? 0],
      ['Offers Expired', detail.offerStats?.expired ?? 0],
      ['Rejection Rate (%)', (detail.offerStats?.rejectionRatePct ?? 0) / 100],
      ['Acceptance Rate (%)', (detail.offerStats?.acceptanceRatePct ?? 0) / 100],
      ['Total Trips in Period', detail.tripsInPeriod],
      ['Total Earnings (INR)', detail.earningsInPeriod ?? 0],
    ]);
    summary.getRow(16).getCell(2).numFmt = '0.0%';
    summary.getRow(17).getCell(2).numFmt = '0.0%';
    summary.getRow(19).getCell(2).numFmt = '₹#,##0.00';
    this.autoFitColumns(summary);

    // Sheet 2: Daily Rejection Analytics
    const daily = wb.addWorksheet('Daily Analytics', { views: [{ state: 'frozen', ySplit: 1 }] });
    daily.addRow([
      'Date',
      'Offered',
      'Accepted',
      'Rejected',
      'Expired',
      'Rejection Rate (%)',
      'Acceptance Rate (%)',
      'Earnings (INR)',
    ]);
    this.styleHeaderRow(daily.getRow(1));
    for (const pt of detail.dailyRejectionSeries || []) {
      const r = daily.addRow([
        pt.periodKey,
        pt.offered,
        pt.accepted,
        pt.rejected,
        pt.expired,
        pt.rejectionRatePct / 100,
        pt.acceptanceRatePct / 100,
        pt.earnings,
      ]);
      r.getCell(6).numFmt = '0.0%';
      r.getCell(7).numFmt = '0.0%';
      r.getCell(8).numFmt = '₹#,##0.00';
    }
    this.autoFitColumns(daily);

    // Sheet 3: Monthly Rejection Analytics
    const monthly = wb.addWorksheet('Monthly Analytics', { views: [{ state: 'frozen', ySplit: 1 }] });
    monthly.addRow([
      'Month',
      'Offered',
      'Accepted',
      'Rejected',
      'Expired',
      'Rejection Rate (%)',
      'Acceptance Rate (%)',
      'Earnings (INR)',
    ]);
    this.styleHeaderRow(monthly.getRow(1));
    for (const pt of detail.monthlyRejectionSeries || []) {
      const r = monthly.addRow([
        pt.periodKey,
        pt.offered,
        pt.accepted,
        pt.rejected,
        pt.expired,
        pt.rejectionRatePct / 100,
        pt.acceptanceRatePct / 100,
        pt.earnings,
      ]);
      r.getCell(6).numFmt = '0.0%';
      r.getCell(7).numFmt = '0.0%';
      r.getCell(8).numFmt = '₹#,##0.00';
    }
    this.autoFitColumns(monthly);

    // Sheet 4: Trips & Earnings
    const trips = wb.addWorksheet('Trips & Earnings', { views: [{ state: 'frozen', ySplit: 1 }] });
    trips.addRow([
      'Trip ID',
      'Source',
      'Status',
      'Pickup Address',
      'Drop Address',
      'Distance (km)',
      'Started At',
      'Completed At',
      'Net Fleet Earnings (INR)',
    ]);
    this.styleHeaderRow(trips.getRow(1));
    for (const t of detail.trips || []) {
      const r = trips.addRow([
        t.id,
        t.source || 'ON_DEMAND',
        t.status,
        t.pickupAddress,
        t.dropAddress,
        t.distanceKm ?? '',
        t.startedAt ? new Date(t.startedAt).toLocaleString('en-IN') : '—',
        t.completedAt ? new Date(t.completedAt).toLocaleString('en-IN') : '—',
        t.earnings ?? 0,
      ]);
      r.getCell(9).numFmt = '₹#,##0.00';
    }
    this.autoFitColumns(trips);

    // Sheet 5: Offer Accept/Reject Log
    const offers = wb.addWorksheet('Offer Log', { views: [{ state: 'frozen', ySplit: 1 }] });
    offers.addRow([
      'Offer ID',
      'Source',
      'Outcome',
      'Sent At',
      'Responded At',
      'Reason',
      'Pickup',
      'Drop',
      'Distance (km)',
      'Trip ID',
    ]);
    this.styleHeaderRow(offers.getRow(1));
    for (const o of detail.offers || []) {
      offers.addRow([
        o.id,
        o.source,
        o.status,
        new Date(o.createdAt).toLocaleString('en-IN'),
        o.respondedAt ? new Date(o.respondedAt).toLocaleString('en-IN') : '—',
        o.reason || '—',
        o.pickupAddress || '—',
        o.dropAddress || '—',
        o.distanceKm ?? '',
        o.tripId || '—',
      ]);
    }
    this.autoFitColumns(offers);

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async exportTripsWorkbook(
    fleetId: string,
    query: Partial<FleetTripsQueryDto> = {},
  ): Promise<Buffer> {
    const res = await this.tripsService.listTrips(fleetId, {
      ...query,
      page: 1,
      limit: 500,
    });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'AdhocX Fleet Portal';
    wb.created = new Date();

    const sheet = wb.addWorksheet('Fleet Trips', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.addRow([
      'Trip ID',
      'Source',
      'Status',
      'Driver',
      'Vehicle Plate',
      'Client / Tenant',
      'Pickup Address',
      'Drop Address',
      'Distance (km)',
      'Duration (min)',
      'Created At',
      'Net Fleet Earnings (INR)',
    ]);
    this.styleHeaderRow(sheet.getRow(1));

    let totalEarnings = 0;
    for (const t of res.items) {
      totalEarnings += t.earnings;
      const r = sheet.addRow([
        t.id,
        t.source,
        t.status,
        t.driverName,
        t.vehiclePlate || '—',
        t.customerLabel || '—',
        t.pickupAddress,
        t.dropAddress,
        t.distanceKm ?? '',
        t.durationMinutes ?? '',
        new Date(t.createdAt).toLocaleString('en-IN'),
        t.earnings,
      ]);
      r.getCell(12).numFmt = '₹#,##0.00';
    }

    const totalRow = sheet.addRow([
      'TOTAL',
      '',
      `${res.items.length} trips`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      totalEarnings,
    ]);
    totalRow.font = { bold: true };
    totalRow.getCell(12).numFmt = '₹#,##0.00';

    this.autoFitColumns(sheet);

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }
}
