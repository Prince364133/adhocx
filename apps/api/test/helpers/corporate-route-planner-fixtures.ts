const headers = [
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

const roster = [
  ['EMP-1001', 'Aarav Sharma', 'Aparna Sarovar Grande, Nallagandla, Gachibowli, Hyderabad', 'MALE', '+91 98765 43210', 'aarav.sharma@example.com'],
  ['EMP-1002', 'Priya Reddy', 'My Home Bhooja, Silpa Gram Craft Village, Madhapur, Hyderabad', 'FEMALE', '+91 98765 43211', 'priya.reddy@example.com'],
  ['EMP-1003', 'Rohan Verma', 'Jayabheri Silicon County, Hitec City, Hyderabad', 'MALE', '+91 98765 43212', 'rohan.verma@example.com'],
  ['EMP-1004', 'Sneha Kulkarni', 'Prestige High Fields, Financial District, Nanakramguda, Hyderabad', 'FEMALE', '+91 98765 43213', 'sneha.kulkarni@example.com'],
  ['EMP-1005', 'Vikram Malhotra', 'SMR Vinay City, Miyapur, Hyderabad', 'MALE', '+91 98765 43214', 'vikram.malhotra@example.com'],
  ['EMP-1006', 'Ananya Deshmukh', 'Lodha Bellezza, Eden Square, Phase 4, KPHB Colony, Kukatpally, Hyderabad', 'FEMALE', '+91 98765 43215', 'ananya.deshmukh@example.com'],
  ['EMP-1007', 'Karthik Raju', 'Rainbow Vistas Rock Garden, IDL Access Road, Moosapet, Hyderabad', 'MALE', '+91 98765 43216', 'karthik.raju@example.com'],
  ['EMP-1008', 'Divya Nair', 'Indis PBEL City, Peeramcheru, Hyderabad', 'FEMALE', '+91 98765 43217', 'divya.nair@example.com'],
  ['EMP-1009', 'Siddharth Joshi', 'Lanco Hills Apartments, Manikonda, Hyderabad', 'MALE', '+91 98765 43218', 'siddharth.joshi@example.com'],
  ['EMP-1010', 'Meera Iyer', 'Road No 36, Jubilee Hills, Hyderabad', 'FEMALE', '+91 98765 43219', 'meera.iyer@example.com'],
  ['EMP-1011', 'Aditya Prasad', 'Green Valley, Banjara Hills Road No 12, Hyderabad', 'MALE', '+91 98765 43220', 'aditya.prasad@example.com'],
  ['EMP-1012', 'Kavita Menon', 'Botanical Garden Road, Masjid Banda, Kondapur, Hyderabad', 'FEMALE', '+91 98765 43221', 'kavita.menon@example.com'],
];

export function createCorporateRoutePlannerCsvFixture(): string {
  const rows = roster.map(([employeeCode, name, pickupAddress, gender, phone, email]) => [
    employeeCode,
    name,
    pickupAddress,
    'Mindspace IT Park, Hitec City, Hyderabad',
    '2026-11-10',
    '08:00',
    gender,
    phone,
    email,
  ]);
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  return [
    headers.join(','),
    ...rows.map((row) => row.map(quote).join(',')),
  ].join('\n');
}
