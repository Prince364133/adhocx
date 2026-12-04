import * as ExcelJS from 'exceljs';

const ROSTER_HEADERS = [
  'employee_code',
  'employee_name',
  'pickup_address',
  'office_address',
  'required_arrival_date',
  'required_arrival_time',
  'gender',
  'phone_number',
  'email',
];

export function generateRosterCsvTemplate(): string {
  return ROSTER_HEADERS.join(',');
}

export async function generateRosterExcelTemplateBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AdhocX Corporate ETS';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Employee Pickups', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  worksheet.columns = [
    { header: 'Employee Code', key: 'employee_code', width: 18 },
    { header: 'Employee Name *', key: 'employee_name', width: 24 },
    { header: 'Pickup Address *', key: 'pickup_address', width: 55 },
    { header: 'Office Address *', key: 'office_address', width: 55 },
    { header: 'Required Arrival Date * (YYYY-MM-DD)', key: 'required_arrival_date', width: 32 },
    { header: 'Required Arrival Time * (24h, IST)', key: 'required_arrival_time', width: 30 },
    { header: 'Gender * (MALE/FEMALE/OTHER)', key: 'gender', width: 30 },
    { header: 'Phone Number', key: 'phone_number', width: 20 },
    { header: 'Email', key: 'email', width: 28 },
  ];

  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF5728B2' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 28;

  const uint8 = await workbook.xlsx.writeBuffer();
  return Buffer.from(uint8);
}

