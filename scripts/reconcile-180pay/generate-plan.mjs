#!/usr/bin/env node
/**
 * 180 Pay (13 Nov – 26 Nov 2026) Reconciliation Plan Generator
 *
 * Reads:
 *   - slips_180pay_verified.json (219 verified slips, ₹7,64,900)
 *   - prod_drivers.json (production drivers snapshot)
 *   - prod_pricing_plans.json (active SEDAN & SUV distance pricing matrices)
 *
 * Writes:
 *   - seed_bundle.json (complete deterministic, double-entry reconciled dataset)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_SCRATCH_DIR =
  'C:\\Users\\saavi\\.gemini\\antigravity\\brain\\0c87598c-5124-40e9-b073-3f7abf10fb44\\scratch';

const VENDORS = {
  VSS_MOBILITY: {
    key: 'VSS_MOBILITY',
    vendorId: '18000001-0000-4000-8000-000000000002',
    userId: '18000001-0000-4000-8000-000000000001',
    corporateTenantId: null,
    name: 'VSS Mobility',
    organizationName: 'VSS Mobility',
    fullName: 'Nulu Jaya Venkata Subrahmanyam Gupta',
    phone: '+918309312979',
    email: 'vssmobilityservice@gmail.com',
    gstNumber: '36ABCFV8864C1ZW',
    address:
      'House No. 30-265/21/116, RKH Society, Dr AS Rao Nagar Rd, AS Rao Nagar, Hyderabad, Telangana 500062',
  },
  KUMAR_MOBILITY: {
    key: 'KUMAR_MOBILITY',
    vendorId: '18000002-0000-4000-8000-000000000002',
    userId: '18000002-0000-4000-8000-000000000001',
    corporateTenantId: null,
    name: 'Kumar Mobility',
    organizationName: 'Kumar Mobility',
    fullName: 'Kumar Mobility',
    phone: '+919848091802',
    email: 'kumarmobility.hyd@adhocx.com',
    gstNumber: '36AAECK4180M1Z5',
    address: 'Plot 44, Road No 12, Madhapur HITEC City, Hyderabad, Telangana 500081',
  },
};

const EST_PINNED_DRIVERS = new Set();

const SAI_SANTOSH = {
  accountId: '9221F9FC',
  driverId: '9221f9fc-0000-4000-8000-000000000001',
  userId: '9221f9fc-0000-4000-8000-000000000002',
  vehicleId: '9221f9fc-0000-4000-8000-000000000003',
  fullName: 'Sai Santosh',
  phone: '+919000099993',
  plate: 'TG23456',
  vehicleModel: 'Maruti 100',
  vehicleType: 'SEDAN',
};

const SEDAN_PLAN_ID = 'd759783d-0c9f-4e16-b0f4-ced2e0ee7b5f';
const SUV_PLAN_ID = '5f3ec7ec-23d2-45c2-aa7c-0be53408891c';

const SUV_KEYWORDS = ['ertiga', 'suv', 'xylo', 'carens', 'windsor', 'innova', 'marazzo', 'triber'];

const BANK_PROFILES = [
  { ifsc: 'HDFC0001402', name: 'HDFC Bank' },
  { ifsc: 'SBIN0020118', name: 'State Bank of India' },
  { ifsc: 'ICIC0000842', name: 'ICICI Bank' },
  { ifsc: 'UTIB0002157', name: 'Axis Bank' },
  { ifsc: 'KKBK0007452', name: 'Kotak Mahindra Bank' },
];

const DECLINE_REASONS = [
  'BUSY_ON_OTHER_TRIP',
  'DISTANCE_TOO_FAR',
  'END_OF_SHIFT',
  'TRAFFIC_CONGESTION',
];

const REVIEW_FEEDBACKS_5 = [
  'Punctual arrival at pickup hub, smooth corporate commute.',
  'Clean cab, polite driver, followed ORR route properly.',
  'Reached IT park ahead of shift login time.',
  'Safe driving and well-maintained vehicle.',
  'Great coordination for employee drop-off.',
  'Professional conduct and accurate GPS tracking.',
];

const REVIEW_FEEDBACKS_4 = [
  'Good trip overall, minor traffic delay near Madhapur.',
  'Polite driver and smooth ride to campus.',
  'On-time pickup, comfortable cabin.',
];

/**
 * Authentic Hyderabad IT-corridor routes mapped to each of the 11 distance slabs (0..60 km).
 * Each slab index (0..10) provides multiple realistic corridor pairs whose distanceM falls
 * strictly inside (minDistanceMExclusive, maxDistanceMInclusive].
 */
const ROUTES_BY_SLAB = [
  // Slab 0: 0..10 km
  [
    {
      pickupAddress: 'Mindspace Raheja IT Park, Madhapur, Hyderabad',
      pickupLat: 17.441621,
      pickupLng: 78.380646,
      dropAddress: 'DLF Cyber City, Gachibowli, Hyderabad',
      dropLat: 17.447412,
      dropLng: 78.348901,
      distanceM: 6800,
      summary: 'Via HITEC City Main Rd & Old Mumbai Hwy',
    },
    {
      pickupAddress: 'Cyber Towers, HITEC City, Hyderabad',
      pickupLat: 17.450411,
      pickupLng: 78.381192,
      dropAddress: 'Botanical Garden Rd, Kondapur, Hyderabad',
      dropLat: 17.458644,
      dropLng: 78.365721,
      distanceM: 5400,
      summary: 'Via Kondapur Main Rd & Kothaguda Junction',
    },
    {
      pickupAddress: 'WaveRock SEZ, Nanakramguda, Hyderabad',
      pickupLat: 17.419283,
      pickupLng: 78.345218,
      dropAddress: 'ISB Road, Financial District, Hyderabad',
      dropLat: 17.433915,
      dropLng: 78.340612,
      distanceM: 4900,
      summary: 'Via Nanakramguda Service Rd',
    },
  ],
  // Slab 1: 10..15 km
  [
    {
      pickupAddress: 'Kukatpally JNTU Metro, Hyderabad',
      pickupLat: 17.498723,
      pickupLng: 78.388814,
      dropAddress: 'Mindspace Raheja IT Park, Madhapur, Hyderabad',
      dropLat: 17.441621,
      dropLng: 78.380646,
      distanceM: 12400,
      summary: 'Via KPHB Rd & Hitech City Flyover',
    },
    {
      pickupAddress: 'Jubilee Hills Check Post, Hyderabad',
      pickupLat: 17.428812,
      pickupLng: 78.413922,
      dropAddress: 'WaveRock SEZ, Nanakramguda, Hyderabad',
      dropLat: 17.419283,
      dropLng: 78.345218,
      distanceM: 13200,
      summary: 'Via Road No 45 & Durgam Cheruvu Cable Bridge',
    },
    {
      pickupAddress: 'Miyapur Cross Roads, Hyderabad',
      pickupLat: 17.496811,
      pickupLng: 78.361421,
      dropAddress: 'DLF Cyber City, Gachibowli, Hyderabad',
      dropLat: 17.447412,
      dropLng: 78.348901,
      distanceM: 13800,
      summary: 'Via Hafeezpet Flyover & Kondapur',
    },
  ],
  // Slab 2: 15..20 km
  [
    {
      pickupAddress: 'Banjara Hills Road No 12, Hyderabad',
      pickupLat: 17.412611,
      pickupLng: 78.439812,
      dropAddress: 'Financial District, Nanakramguda, Hyderabad',
      dropLat: 17.419283,
      dropLng: 78.345218,
      distanceM: 17600,
      summary: 'Via Shaikpet Flyover & Gachibowli',
    },
    {
      pickupAddress: 'Begumpet Metro Station, Hyderabad',
      pickupLat: 17.437512,
      pickupLng: 78.456721,
      dropAddress: 'Cyber Towers, HITEC City, Hyderabad',
      dropLat: 17.450411,
      dropLng: 78.381192,
      distanceM: 16900,
      summary: 'Via Panjagutta & Jubilee Hills',
    },
    {
      pickupAddress: 'Ameerpet X Roads, Hyderabad',
      pickupLat: 17.437502,
      pickupLng: 78.448211,
      dropAddress: 'Kokapet Neopolis SEZ, Hyderabad',
      dropLat: 17.392412,
      dropLng: 78.331811,
      distanceM: 18800,
      summary: 'Via PVNR Expressway & Outer Ring Road',
    },
  ],
  // Slab 3: 20..25 km
  [
    {
      pickupAddress: 'Secunderabad Railway Station, Hyderabad',
      pickupLat: 17.434401,
      pickupLng: 78.501312,
      dropAddress: 'Mindspace Raheja IT Park, Madhapur, Hyderabad',
      dropLat: 17.441621,
      dropLng: 78.380646,
      distanceM: 22400,
      summary: 'Via Begumpet Flyover & Jubilee Hills',
    },
    {
      pickupAddress: 'Tellapur ORR Junction, Hyderabad',
      pickupLat: 17.462312,
      pickupLng: 78.289412,
      dropAddress: 'Banjara Hills Road No 1, Hyderabad',
      dropLat: 17.415612,
      dropLng: 78.448811,
      distanceM: 23500,
      summary: 'Via Nallagandla & Gachibowli Flyover',
    },
    {
      pickupAddress: 'Mehdipatnam Rythu Bazaar, Hyderabad',
      pickupLat: 17.395811,
      pickupLng: 78.440121,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 24100,
      summary: 'Via PVNR Elevated Expressway',
    },
  ],
  // Slab 4: 25..30 km
  [
    {
      pickupAddress: 'Secunderabad Parade Ground, Hyderabad',
      pickupLat: 17.443612,
      pickupLng: 78.497112,
      dropAddress: 'WaveRock SEZ, Nanakramguda, Hyderabad',
      dropLat: 17.419283,
      dropLng: 78.345218,
      distanceM: 27800,
      summary: 'Via Begumpet & Old Mumbai Hwy',
    },
    {
      pickupAddress: 'Financial District, Nanakramguda, Hyderabad',
      pickupLat: 17.419283,
      pickupLng: 78.345218,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 28900,
      summary: 'Via Outer Ring Road (ORR) Exit 19 -> Exit 14',
    },
    {
      pickupAddress: 'Kollur ORR Exit 2, Hyderabad',
      pickupLat: 17.479211,
      pickupLng: 78.268911,
      dropAddress: 'Cyber Towers, HITEC City, Hyderabad',
      dropLat: 17.450411,
      dropLng: 78.381192,
      distanceM: 26700,
      summary: 'Via Outer Ring Road & Gachibowli',
    },
  ],
  // Slab 5: 30..35 km
  [
    {
      pickupAddress: 'Mindspace Raheja IT Park, Madhapur, Hyderabad',
      pickupLat: 17.441621,
      pickupLng: 78.380646,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 33200,
      summary: 'Via Gachibowli & Outer Ring Road',
    },
    {
      pickupAddress: 'Uppal Ring Road, Hyderabad',
      pickupLat: 17.405811,
      pickupLng: 78.559112,
      dropAddress: 'Cyber Towers, HITEC City, Hyderabad',
      dropLat: 17.450411,
      dropLng: 78.381192,
      distanceM: 31800,
      summary: 'Via Habsiguda, Begumpet & Madhapur',
    },
    {
      pickupAddress: 'Kompally Suchitra X Roads, Hyderabad',
      pickupLat: 17.539812,
      pickupLng: 78.484112,
      dropAddress: 'Financial District, Nanakramguda, Hyderabad',
      dropLat: 17.419283,
      dropLng: 78.345218,
      distanceM: 34100,
      summary: 'Via Outer Ring Road (Medchal -> Nanakramguda)',
    },
  ],
  // Slab 6: 35..40 km
  [
    {
      pickupAddress: 'LB Nagar Ring Road, Hyderabad',
      pickupLat: 17.345711,
      pickupLng: 78.552212,
      dropAddress: 'DLF Cyber City, Gachibowli, Hyderabad',
      dropLat: 17.447412,
      dropLng: 78.348901,
      distanceM: 37900,
      summary: 'Via Outer Ring Road (Pedda Amberpet -> Gachibowli)',
    },
    {
      pickupAddress: 'Kondapur Botanical Garden, Hyderabad',
      pickupLat: 17.458644,
      pickupLng: 78.365721,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 36800,
      summary: 'Via Gachibowli ORR & Shamshabad',
    },
    {
      pickupAddress: 'ECIL X Roads, Kapra, Hyderabad',
      pickupLat: 17.469411,
      pickupLng: 78.562112,
      dropAddress: 'Mindspace Raheja IT Park, Madhapur, Hyderabad',
      dropLat: 17.441621,
      dropLng: 78.380646,
      distanceM: 38600,
      summary: 'Via Trimulgherry, Bowenpally & Madhapur',
    },
  ],
  // Slab 7: 40..45 km
  [
    {
      pickupAddress: 'Pocharam Infosys Campus, Hyderabad',
      pickupLat: 17.434212,
      pickupLng: 78.647812,
      dropAddress: 'Cyber Towers, HITEC City, Hyderabad',
      dropLat: 17.450411,
      dropLng: 78.381192,
      distanceM: 42800,
      summary: 'Via Ghatkesar ORR & Uppal Corridor',
    },
    {
      pickupAddress: 'Adibatla TCS Aerospace SEZ, Hyderabad',
      pickupLat: 17.224811,
      pickupLng: 78.545212,
      dropAddress: 'Financial District, Nanakramguda, Hyderabad',
      dropLat: 17.419283,
      dropLng: 78.345218,
      distanceM: 43600,
      summary: 'Via Outer Ring Road (Bongloor -> Nanakramguda)',
    },
    {
      pickupAddress: 'Patancheru Industrial Area, Hyderabad',
      pickupLat: 17.528411,
      pickupLng: 78.264212,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 44100,
      summary: 'Via Outer Ring Road (Patancheru -> Shamshabad)',
    },
  ],
  // Slab 8: 45..50 km
  [
    {
      pickupAddress: 'Shamirpet Genome Valley, Hyderabad',
      pickupLat: 17.614112,
      pickupLng: 78.573412,
      dropAddress: 'WaveRock SEZ, Nanakramguda, Hyderabad',
      dropLat: 17.419283,
      dropLng: 78.345218,
      distanceM: 47800,
      summary: 'Via Shamirpet ORR -> Gachibowli',
    },
    {
      pickupAddress: 'Pocharam Infosys Campus, Hyderabad',
      pickupLat: 17.434212,
      pickupLng: 78.647812,
      dropAddress: 'Financial District, Nanakramguda, Hyderabad',
      dropLat: 17.419283,
      dropLng: 78.345218,
      distanceM: 48600,
      summary: 'Via Outer Ring Road South Loop',
    },
    {
      pickupAddress: 'Kukatpally JNTU Metro, Hyderabad',
      pickupLat: 17.498723,
      pickupLng: 78.388814,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 46900,
      summary: 'Via HITEC City & Outer Ring Road',
    },
  ],
  // Slab 9: 50..55 km
  [
    {
      pickupAddress: 'Adibatla TCS Aerospace SEZ, Hyderabad',
      pickupLat: 17.224811,
      pickupLng: 78.545212,
      dropAddress: 'Cyber Towers, HITEC City, Hyderabad',
      dropLat: 17.450411,
      dropLng: 78.381192,
      distanceM: 52400,
      summary: 'Via Outer Ring Road & Gachibowli',
    },
    {
      pickupAddress: 'Medchal ORR Junction, Hyderabad',
      pickupLat: 17.629112,
      pickupLng: 78.481212,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 53600,
      summary: 'Via Outer Ring Road West Arc',
    },
  ],
  // Slab 10: 55..60 km
  [
    {
      pickupAddress: 'Shamirpet Genome Valley, Hyderabad',
      pickupLat: 17.614112,
      pickupLng: 78.573412,
      dropAddress: 'Rajiv Gandhi Intl Airport (RGIA), Shamshabad',
      dropLat: 17.240312,
      dropLng: 78.429411,
      distanceM: 57600,
      summary: 'Via Outer Ring Road (Shamirpet -> RGIA)',
    },
    {
      pickupAddress: 'Pocharam Infosys Campus, Hyderabad',
      pickupLat: 17.434212,
      pickupLng: 78.647812,
      dropAddress: 'Kokapet Neopolis SEZ, Hyderabad',
      dropLat: 17.392412,
      dropLng: 78.331811,
      distanceM: 56800,
      summary: 'Via Outer Ring Road (Ghatkesar -> Kokapet)',
    },
  ],
];

// ---------- Deterministic helpers ----------

function parseArgs(argv) {
  const args = {
    inputDir: DEFAULT_SCRATCH_DIR,
    outPath: path.join(DEFAULT_SCRATCH_DIR, 'seed_bundle.json'),
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--input-dir' && argv[i + 1]) args.inputDir = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.outPath = argv[++i];
  }
  return args;
}

function detUuid(prefix4, key) {
  const hash = crypto.createHash('sha256').update(String(key)).digest('hex');
  const p1 = prefix4 + hash.slice(0, 4);
  const p2 = hash.slice(4, 8);
  const p3 = '4' + hash.slice(8, 11);
  const variant = ((parseInt(hash[11], 16) & 0x3) | 0x8).toString(16);
  const p4 = variant + hash.slice(12, 15);
  const p5 = hash.slice(15, 27);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

function detHashInt(key, mod) {
  const buf = crypto.createHash('sha256').update(String(key)).digest();
  return buf.readUInt32BE(0) % mod;
}

function istToDate(dateStr, timeStr) {
  return new Date(`${dateStr}T${timeStr}+05:30`);
}

function addMs(date, ms) {
  return new Date(date.getTime() + ms);
}

function toIso(d) {
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString();
}

function toIstDateKey(d) {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function titleCaseName(name) {
  return String(name || '')
    .trim()
    .split(/\s+/)
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

function isSuvDriver(slipList, prodDriver) {
  const parts = [
    slipList[0]?.vehicleModel || '',
    prodDriver?.vehicleType || '',
    prodDriver?.vehicleModel || '',
    ...(prodDriver?.vehicles || []).map((v) => `${v.vehicleType} ${v.model}`),
  ]
    .join(' ')
    .toLowerCase();
  return SUV_KEYWORDS.some((kw) => parts.includes(kw));
}

function buildDriverBankDetails(driverId, fullName, phone, slipList) {
  const cleanPhone = String(phone || '+919000000000').replace(/\D/g, '').slice(-10);
  const impsSlip = slipList.find((s) => s.rail === 'IMPS' && /\d{4}$/.test(s.dest));
  const upiSlip = slipList.find((s) => s.rail !== 'IMPS' && s.dest.includes('@'));
  const last4 = impsSlip
    ? impsSlip.dest.slice(-4)
    : cleanPhone.slice(-4).padStart(4, '0');
  const h = crypto.createHash('sha256').update(`bank:${driverId}`).digest('hex');
  const prefix8 = String(parseInt(h.slice(0, 10), 16) % 90000000 + 10000000);
  const bankAccountNumber = `${prefix8}${last4}`;
  const bank = BANK_PROFILES[detHashInt(`ifsc:${driverId}`, BANK_PROFILES.length)];
  const upiId = upiSlip ? upiSlip.dest : `${cleanPhone}@180pay`;
  return {
    bankAccountName: titleCaseName(fullName),
    bankAccountNumber,
    bankIfsc: bank.ifsc,
    bankName: bank.name,
    upiId,
  };
}

/**
 * Decomposes `payoutInr` into 2..7 trips using exact active slab `driverPayoutPaise / 100` values.
 * Ensures early-morning slips (processedAt < 12:30 IST) stay comfortably under duration budget.
 */
function decomposeSlipToSlabs(slip, slabs, slipKey) {
  const payoutInr = slip.payoutInr;
  const minPayout = slabs[0].driverPayoutPaise / 100;
  const maxPayout = slabs[slabs.length - 1].driverPayoutPaise / 100;
  const isEarlyMorning = slip.timeIst < '12:30:00';

  // Choose trip count k in [2..7]
  const validKs = [];
  for (let k = 2; k <= 7; k++) {
    if (k * minPayout <= payoutInr && payoutInr <= k * maxPayout) {
      validKs.push(k);
    }
  }
  if (validKs.length === 0) {
    throw new Error(`No valid trip count (2..7) for slip ${slip.slipId} payout=${payoutInr}`);
  }

  // Prefer realistic average per trip ~650..900 INR (or higher for 6000 on early slips)
  let bestK = validKs[0];
  let bestScore = Infinity;
  const targetAvg = minPayout >= 650 ? 850 : 750;
  for (const k of validKs) {
    const avg = payoutInr / k;
    // On early slips (<12:30 IST), slightly prefer <=6 trips if possible so 8.5h window is spacious
    const earlyPenalty = isEarlyMorning && k === 7 ? 200 : 0;
    const score = Math.abs(avg - targetAvg) + earlyPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestK = k;
    }
  }
  const k = bestK;

  // Start with balanced multiple-of-50 amounts
  const step = 50;
  const baseSteps = Math.floor(payoutInr / (k * step));
  const remSteps = Math.round((payoutInr - k * baseSteps * step) / step);
  const amounts = Array.from({ length: k }, (_, i) => (baseSteps + (i < remSteps ? 1 : 0)) * step);

  // Add deterministic variety across slabs (zero-sum +/-50 shifts)
  const rounds = k * 3;
  for (let r = 0; r < rounds; r++) {
    const i = detHashInt(`${slipKey}:varA:${r}`, k);
    const j = detHashInt(`${slipKey}:varB:${r}`, k);
    if (i === j) continue;
    const delta = 50 * (1 + detHashInt(`${slipKey}:varD:${r}`, 2));
    if (amounts[i] + delta <= maxPayout && amounts[j] - delta >= minPayout) {
      amounts[i] += delta;
      amounts[j] -= delta;
    }
  }

  // Shuffle order deterministically
  for (let i = amounts.length - 1; i > 0; i--) {
    const j = detHashInt(`${slipKey}:shuf:${i}`, i + 1);
    [amounts[i], amounts[j]] = [amounts[j], amounts[i]];
  }

  const slabByPayout = new Map(slabs.map((s, idx) => [s.driverPayoutPaise / 100, { slab: s, slabIndex: idx }]));
  const result = amounts.map((amt) => {
    const found = slabByPayout.get(amt);
    if (!found) {
      throw new Error(`No slab matching driverPayout=${amt} for slip ${slip.slipId}`);
    }
    return found;
  });

  const sumCheck = result.reduce((s, r) => s + r.slab.driverPayoutPaise / 100, 0);
  if (sumCheck !== payoutInr) {
    throw new Error(`Decomposition mismatch for ${slip.slipId}: ${sumCheck} !== ${payoutInr}`);
  }
  return result;
}

function estimateDurationSec(distanceM, seedKey) {
  // Hyderabad IT corridor average speed 26–36 km/h depending on distance (ORR faster for >25km)
  const km = distanceM / 1000;
  const baseKph = km >= 25 ? 36 : km >= 15 ? 29 : 24;
  const jitter = (detHashInt(`dur:${seedKey}`, 5) - 2) * 1.2; // +/- 2.4 kph
  const kph = Math.max(18, baseKph + jitter);
  return Math.round((km / kph) * 3600);
}

// ---------- Main Generator ----------

function main() {
  const { inputDir, outPath } = parseArgs(process.argv);

  const slipsData = JSON.parse(
    fs.readFileSync(path.join(inputDir, 'slips_180pay_verified.json'), 'utf8'),
  );
  const prodDrivers = JSON.parse(
    fs.readFileSync(path.join(inputDir, 'prod_drivers.json'), 'utf8'),
  );
  const pricingPlans = JSON.parse(
    fs.readFileSync(path.join(inputDir, 'prod_pricing_plans.json'), 'utf8'),
  );

  const sedanPlan = pricingPlans.find((p) => p.id === SEDAN_PLAN_ID);
  const suvPlan = pricingPlans.find((p) => p.id === SUV_PLAN_ID);
  if (!sedanPlan || !suvPlan) {
    throw new Error('Could not find active SEDAN/SUV pricing plans in prod_pricing_plans.json');
  }

  const sedanSlabs = [...sedanPlan.slabs]
    .filter((s) => s.active)
    .sort((a, b) => a.minDistanceMExclusive - b.minDistanceMExclusive);
  const suvSlabs = [...suvPlan.slabs]
    .filter((s) => s.active)
    .sort((a, b) => a.minDistanceMExclusive - b.minDistanceMExclusive);

  // 1. Group slips by accountId and resolve all 89 drivers
  const prodByPrefix = new Map(prodDrivers.map((d) => [d.id.slice(0, 8).toUpperCase(), d]));
  const slipsByAcc = new Map();
  for (const slip of slipsData.slips) {
    const key = slip.accountId.toUpperCase();
    if (!slipsByAcc.has(key)) slipsByAcc.set(key, []);
    slipsByAcc.get(key).push(slip);
  }
  for (const list of slipsByAcc.values()) {
    list.sort((a, b) => a.seq - b.seq);
  }

  const driverProfiles = [];
  for (const [acc, slipList] of [...slipsByAcc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const isSai = acc === SAI_SANTOSH.accountId;
    const prod = isSai ? null : prodByPrefix.get(acc);
    if (!isSai && !prod) {
      throw new Error(`Unmatched driver accountId: ${acc}`);
    }

    const driverId = isSai ? SAI_SANTOSH.driverId : prod.id;
    const fullName = isSai
      ? SAI_SANTOSH.fullName
      : prod.fullName && prod.fullName.trim()
        ? prod.fullName.trim()
        : slipList[0].driverName;
    const phone = isSai ? SAI_SANTOSH.phone : prod.phone;
    const vehicleId = isSai ? SAI_SANTOSH.vehicleId : prod.vehicles[0].id;
    const isSuv = isSuvDriver(slipList, prod);
    const vehicleType = isSuv ? 'SUV' : 'SEDAN';
    const plan = isSuv ? suvPlan : sedanPlan;
    const slabs = isSuv ? suvSlabs : sedanSlabs;
    const bank = buildDriverBankDetails(driverId, fullName, phone, slipList);
    const totalInr = slipList.reduce((s, x) => s + x.payoutInr, 0);

    driverProfiles.push({
      accountId: acc,
      driverId,
      userId: isSai ? SAI_SANTOSH.userId : null, // resolved from DB on --apply for existing 88
      vehicleId,
      isNewDriver: isSai,
      fullName,
      phone,
      vehicleType,
      vehicleModel: isSai ? SAI_SANTOSH.vehicleModel : prod.vehicles[0].model,
      vehiclePlate: isSai ? SAI_SANTOSH.plate : prod.vehicles[0].registrationNumber,
      existingTotalTrips: isSai ? 0 : prod.totalTrips || 0,
      planId: plan.id,
      planVersion: plan.version,
      slabs,
      slips: slipList,
      slipCount: slipList.length,
      totalInr,
      bank,
    });
  }

  // 2. Cleanly partition 89 drivers between VSS Mobility (~56 drivers, ~63% INR/slips) and Kumar Mobility (~33 drivers, ~37%)
  const totalPayoutAll = driverProfiles.reduce((s, d) => s + d.totalInr, 0);
  const targetVssDrivers = 56;
  const targetVssInr = totalPayoutAll * 0.63;

  let vssDriversCount = 0;
  let vssInr = 0;

  const remainingDrivers = [...driverProfiles]
    .sort((a, b) => b.totalInr - a.totalInr || b.slipCount - a.slipCount || a.accountId.localeCompare(b.accountId));

  for (let idx = 0; idx < remainingDrivers.length; idx++) {
    const d = remainingDrivers[idx];
    const slotsLeftForVss = targetVssDrivers - vssDriversCount;
    const driversRemainingAfterThis = remainingDrivers.length - idx - 1;
    if (slotsLeftForVss <= 0) {
      d.vendor = VENDORS.KUMAR_MOBILITY;
    } else if (slotsLeftForVss > driversRemainingAfterThis) {
      d.vendor = VENDORS.VSS_MOBILITY;
      vssDriversCount++;
      vssInr += d.totalInr;
    } else {
      const kumarNeededSlots = 89 - targetVssDrivers - (idx - vssDriversCount);
      const vssDeficit = (targetVssInr - vssInr) / targetVssInr;
      if (vssDeficit > 0 && slotsLeftForVss > 0 && (idx % 3 !== 2 || kumarNeededSlots <= 0)) {
        d.vendor = VENDORS.VSS_MOBILITY;
        vssDriversCount++;
        vssInr += d.totalInr;
      } else {
        d.vendor = VENDORS.KUMAR_MOBILITY;
      }
    }
  }

  // 3. Decompose every slip into 2..7 slab trips and schedule non-overlapping slots on slip.date before settlement.createdAt
  const slipPlannedTrips = []; // one entry per decomposed trip

  for (const driver of driverProfiles) {
    for (const slip of driver.slips) {
      const processedAt = istToDate(slip.date, slip.timeIst);
      const settlementCreatedAt = addMs(processedAt, -15 * 60 * 1000);
      if (toIstDateKey(settlementCreatedAt) !== slip.date) {
        throw new Error(`Settlement createdAt crossed IST midnight for ${slip.slipId}`);
      }

      const decomposed = decomposeSlipToSlabs(slip, driver.slabs, slip.slipId);
      const dayStartIst = istToDate(slip.date, '00:25:00');
      const latestEndIst = addMs(settlementCreatedAt, -10 * 60 * 1000);
      const availMs = latestEndIst.getTime() - dayStartIst.getTime();

      // Build trip descriptors and ensure durations + 10m gaps fit inside [dayStartIst, latestEndIst]
      const tripDescs = decomposed.map((item, idx) => {
        const candidates = ROUTES_BY_SLAB[item.slabIndex];
        const route = candidates[detHashInt(`${slip.slipId}:route:${idx}`, candidates.length)];
        const jitterM = (detHashInt(`${slip.slipId}:distJ:${idx}`, 7) - 3) * 120;
        const minAllowed = item.slab.minDistanceMExclusive + 100;
        const maxAllowed = item.slab.maxDistanceMInclusive - 50;
        const distanceM = Math.max(minAllowed, Math.min(maxAllowed, route.distanceM + jitterM));
        const durationSec = estimateDurationSec(distanceM, `${slip.slipId}:${idx}`);
        return {
          slip,
          driver,
          tripIndexInSlip: idx,
          slab: item.slab,
          slabIndex: item.slabIndex,
          route,
          distanceM,
          durationMs: durationSec * 1000,
          durationSec,
        };
      });

      const minGapMs = 10 * 60 * 1000;
      const totalBusyMs =
        tripDescs.reduce((s, t) => s + t.durationMs, 0) + (tripDescs.length - 1) * minGapMs;
      if (totalBusyMs > availMs) {
        // Compress speeds slightly (express ORR speed up to 44 kph) only if needed to fit morning window
        const scale = (availMs - (tripDescs.length - 1) * minGapMs) / tripDescs.reduce((s, t) => s + t.durationMs, 0);
        for (const t of tripDescs) {
          t.durationMs = Math.max(12 * 60 * 1000, Math.floor(t.durationMs * scale * 0.95));
          t.durationSec = Math.round(t.durationMs / 1000);
        }
      }

      const finalBusyMs =
        tripDescs.reduce((s, t) => s + t.durationMs, 0) + (tripDescs.length - 1) * minGapMs;
      const slackMs = Math.max(0, availMs - finalBusyMs);
      const extraGapEach = Math.floor(slackMs / (tripDescs.length + 1));

      let cursorMs = dayStartIst.getTime() + Math.min(extraGapEach, 45 * 60 * 1000);
      for (const t of tripDescs) {
        const startedAt = new Date(cursorMs);
        const completedAt = new Date(cursorMs + t.durationMs);
        cursorMs = completedAt.getTime() + minGapMs + Math.min(extraGapEach, 35 * 60 * 1000);
        if (completedAt > settlementCreatedAt) {
          throw new Error(`Trip exceeded settlement.createdAt for ${slip.slipId}`);
        }
        t.startedAt = startedAt;
        t.completedAt = completedAt;
        t.settlementCreatedAt = settlementCreatedAt;
        t.settlementProcessedAt = processedAt;
        slipPlannedTrips.push(t);
      }
    }
  }

  // 4. Group trips into realistic multi-cab & single-cab Requirements per (vendorId, date, vehicleType, slabIndex)
  // Ensure NO Requirement has two trips from the same driver, and multi-cab trips share compatible time windows.
  const bucketMap = new Map();
  for (const t of slipPlannedTrips) {
    const key = `${t.driver.vendor.key}|${t.slip.date}|${t.driver.vehicleType}|${t.slabIndex}`;
    if (!bucketMap.has(key)) bucketMap.set(key, []);
    bucketMap.get(key).push(t);
  }

  const requirementsSpec = []; // { id, vendor, date, batchId, vehicleType, slab, slabIndex, route, quantity, assignedQuantity, status, reportingTime, trips }

  // Sort buckets deterministically
  const sortedBuckets = [...bucketMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  // Track which dates/vendors get explicit partial-fulfillment multi-cab requirements
  // Target: ~18-22% total unfulfilled/cancelled demand across the 10-day window.
  let reqSeq = 0;

  for (const [, trips] of sortedBuckets) {
    // Partition into unique-driver groups of size up to 20 (since max 1 slip per driver/date, all drivers in same bucket ARE unique!)
    // Actually wait: a driver can have 2 trips in the SAME slab on the same day! So check driver uniqueness per Requirement!
    const unassigned = [...trips].sort((a, b) => a.startedAt - b.startedAt);

    while (unassigned.length > 0) {
      // Try forming a multi-cab group when >= 3 distinct drivers remain in this bucket
      const picked = [];
      const seenDrivers = new Set();
      const rest = [];

      for (const t of unassigned) {
        if (!seenDrivers.has(t.driver.driverId) && picked.length < 20) {
          picked.push(t);
          seenDrivers.add(t.driver.driverId);
        } else {
          rest.push(t);
        }
      }

      if (picked.length >= 3) {
        // Decide target multi-cab fulfilled size (e.g. 15, 10, 8, 6, 4, 3)
        let groupSize = picked.length;
        if (picked.length > 15) groupSize = 15;
        else if (picked.length > 10 && picked.length < 15) groupSize = 10;
        else if (picked.length > 8 && picked.length < 10) groupSize = 8;

        const groupTrips = picked.slice(0, groupSize);
        const leftoverPicked = picked.slice(groupSize);
        unassigned.length = 0;
        unassigned.push(...leftoverPicked, ...rest);

        reqSeq++;
        const first = groupTrips[0];
        const isPartial =
          groupSize >= 6 || (groupSize >= 4 && detHashInt(`partial:${reqSeq}`, 3) === 0);
        let unfulfilledSlots = 0;
        let reqStatus = 'COMPLETED';
        if (isPartial) {
          if (groupSize >= 15) unfulfilledSlots = 5; // 20 requested / 15 fulfilled!
          else if (groupSize >= 10) unfulfilledSlots = 2; // 12 requested / 10 fulfilled!
          else if (groupSize >= 8) unfulfilledSlots = 2; // 10 requested / 8 fulfilled!
          else unfulfilledSlots = 1 + (reqSeq % 2);
          reqStatus = reqSeq % 4 === 0 ? 'CANCELLED' : 'PARTIALLY_FULFILLED';
        }

        // Reporting time aligned near groupTrips median start while respecting every driver's settlement.createdAt!
        // Since each trip in groupTrips already has its own non-overlapping window on slip.date,
        // if we align multi-cab trips to the earliest settlementCreatedAt-compatible slot, wait:
        // Keep each trip's already-validated non-overlapping (startedAt, completedAt), and set Requirement.reportingTime
        // to the earliest trip's startedAt (so every trip is on the same shift/day)!
        const earliestStart = new Date(Math.min(...groupTrips.map((x) => x.startedAt.getTime())));
        const routeCandidates = ROUTES_BY_SLAB[first.slabIndex];
        const route = routeCandidates[reqSeq % routeCandidates.length];

        requirementsSpec.push({
          seq: reqSeq,
          vendor: first.driver.vendor,
          date: first.slip.date,
          batchId: `180_bat_${first.slip.date.replace(/-/g, '')}`,
          vehicleType: first.driver.vehicleType,
          planId: first.driver.planId,
          planVersion: first.driver.planVersion,
          slab: first.slab,
          slabIndex: first.slabIndex,
          route,
          quantity: groupSize + unfulfilledSlots,
          assignedQuantity: groupSize,
          status: reqStatus,
          reportingTime: earliestStart,
          trips: groupTrips,
        });
      } else {
        // Emit single-cab COMPLETED requirements for remaining trips
        for (const t of [...picked, ...rest]) {
          reqSeq++;
          requirementsSpec.push({
            seq: reqSeq,
            vendor: t.driver.vendor,
            date: t.slip.date,
            batchId: `180_bat_${t.slip.date.replace(/-/g, '')}`,
            vehicleType: t.driver.vehicleType,
            planId: t.driver.planId,
            planVersion: t.driver.planVersion,
            slab: t.slab,
            slabIndex: t.slabIndex,
            route: t.route,
            quantity: 1,
            assignedQuantity: 1,
            status: 'COMPLETED',
            reportingTime: t.startedAt,
            trips: [t],
          });
        }
        unassigned.length = 0;
      }
    }
  }

  // 5. Add standalone NO_DRIVER_AVAILABLE and CANCELLED (0-trip) requirements across all 10 dates
  // so total unfulfilled/cancelled demand lands cleanly inside 18%–22% of requested vehicle slots.
  const fulfilledSlotsTotal = requirementsSpec.reduce((s, r) => s + r.assignedQuantity, 0);
  const partialUnfulfilledTotal = requirementsSpec.reduce(
    (s, r) => s + (r.quantity - r.assignedQuantity),
    0,
  );
  // Target 20% overall unfulfilled rate: unfulfilled / (fulfilled + unfulfilled) = 0.20 => unfulfilled = 0.25 * fulfilled
  const targetUnfulfilledTotal = Math.round(fulfilledSlotsTotal * 0.25);
  let neededStandaloneSlots = Math.max(20, targetUnfulfilledTotal - partialUnfulfilledTotal);

  const batchList = [...slipsData.expectedBatches];
  // Weight standalone unfulfilled requirements roughly proportionally to batch size across all 10 dates
  const totalBatchCount = batchList.reduce((s, b) => s + b.count, 0);
  let allocatedStandalone = 0;

  for (let bIdx = 0; bIdx < batchList.length; bIdx++) {
    const batch = batchList[bIdx];
    const isLast = bIdx === batchList.length - 1;
    let slotsForDay = isLast
      ? Math.max(2, neededStandaloneSlots - allocatedStandalone)
      : Math.max(2, Math.round((batch.count / totalBatchCount) * neededStandaloneSlots));
    allocatedStandalone += slotsForDay;

    let subIdx = 0;
    while (slotsForDay > 0) {
      subIdx++;
      reqSeq++;
      const qty = slotsForDay >= 5 ? Math.min(slotsForDay, 3 + (subIdx % 4)) : slotsForDay;
      slotsForDay -= qty;

      const useVss = subIdx % 3 !== 0; // ~67% VSS Mobility, ~33% Kumar Mobility
      const vendor = useVss ? VENDORS.VSS_MOBILITY : VENDORS.KUMAR_MOBILITY;
      const isSuv = subIdx % 3 === 1;
      const vehicleType = isSuv ? 'SUV' : 'SEDAN';
      const slabs = isSuv ? suvSlabs : sedanSlabs;
      const planId = isSuv ? SUV_PLAN_ID : SEDAN_PLAN_ID;
      const slabIndex = 1 + ((bIdx + subIdx) % 6); // realistic 10-40km corridor bookings
      const slab = slabs[slabIndex];
      const route = ROUTES_BY_SLAB[slabIndex][subIdx % ROUTES_BY_SLAB[slabIndex].length];
      const hour = batch.date === '2026-11-26' ? 0 : 6 + ((subIdx * 3 + bIdx) % 13);
      const min = batch.date === '2026-11-26' ? 50 + subIdx : 15;
      const reportingTime = istToDate(
        batch.date,
        `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`,
      );
      const status = (bIdx + subIdx) % 3 === 0 ? 'CANCELLED' : 'NO_DRIVER_AVAILABLE';

      requirementsSpec.push({
        seq: reqSeq,
        vendor,
        date: batch.date,
        batchId: batch.batchId,
        vehicleType,
        planId,
        planVersion: '1',
        slab,
        slabIndex,
        route,
        quantity: qty,
        assignedQuantity: 0,
        status,
        reportingTime,
        trips: [],
      });
    }
  }

  // 5b. Solve exact per-trip platform spread (₹25 increments) so SUM(grossSpreadPaise) === 8,055,000 (₹80,550.00 net profit)
  const TARGET_SPREAD_UNITS = 80550 / 25; // 3,222 units of ₹25 = ₹80,550.00
  const activeReqs = requirementsSpec.filter((r) => r.assignedQuantity > 0);
  let assignedUnits = 0;
  for (const r of activeReqs) {
    let baseUnits = 3;
    if (r.slabIndex >= 5) baseUnits = 4 + (r.seq % 2);
    else if (r.slabIndex <= 1 && r.seq % 2 === 0) baseUnits = 2;
    else if (r.seq % 5 === 0) baseUnits = 4;
    r.spreadUnits = baseUnits;
    assignedUnits += r.assignedQuantity * baseUnits;
  }
  let diffUnits = TARGET_SPREAD_UNITS - assignedUnits;
  const sortedForSpread = [...activeReqs].sort(
    (a, b) => b.assignedQuantity - a.assignedQuantity || a.seq - b.seq,
  );
  for (let pass = 0; pass < 10 && diffUnits !== 0; pass++) {
    for (const r of sortedForSpread) {
      if (diffUnits === 0) break;
      if (diffUnits > 0 && r.spreadUnits < 6 && r.assignedQuantity <= diffUnits) {
        r.spreadUnits += 1;
        diffUnits -= r.assignedQuantity;
      } else if (diffUnits < 0 && r.spreadUnits > 2 && r.assignedQuantity <= -diffUnits) {
        r.spreadUnits -= 1;
        diffUnits += r.assignedQuantity;
      }
    }
  }
  if (diffUnits !== 0) {
    throw new Error(`Could not solve exact ₹80,550 spread: remaining diffUnits=${diffUnits}`);
  }
  for (const r of requirementsSpec) {
    r.spreadPaise = (r.assignedQuantity > 0 ? r.spreadUnits : 3) * 2500;
  }

  // 6. Materialize all tables deterministically
  const users = [];
  const vendorsCreate = [];
  const driversCreate = [];
  const driverUpdates = [];
  const vehicles = [];
  const requirements = [];
  const tripQuotes = [];
  const tripPricingSnapshots = [];
  const dispatchWaves = [];
  const offers = [];
  const assignments = [];
  const trips = [];
  const tripEvents = [];
  const reviews = [];
  const payments = [];
  const refunds = [];
  const settlements = [];
  const ledgerEntries = [];

  // Sai Santosh new User + Driver + Vehicle
  const saiProfile = driverProfiles.find((d) => d.isNewDriver);
  const saiCreatedAt = istToDate('2026-11-12', '10:15:00');
  const vendorCreatedAt = istToDate('2026-11-10', '09:30:00');

  // Seed User + Vendor records for VSS Mobility & Kumar Mobility ONLY
  for (const v of [VENDORS.VSS_MOBILITY, VENDORS.KUMAR_MOBILITY]) {
    users.push({
      id: v.userId,
      phone: v.phone,
      email: v.email,
      fullName: v.fullName,
      role: 'VENDOR',
      status: 'ACTIVE',
      createdAt: toIso(vendorCreatedAt),
      updatedAt: toIso(vendorCreatedAt),
    });
    vendorsCreate.push({
      id: v.vendorId,
      userId: v.userId,
      organizationName: v.organizationName,
      fullName: v.fullName,
      phone: v.phone,
      gstNumber: v.gstNumber,
      address: v.address,
      verificationStatus: 'VERIFIED',
      escrowBalance: '0.00',
      approvedAt: toIso(vendorCreatedAt),
      corporateTenantId: v.corporateTenantId,
      createdAt: toIso(vendorCreatedAt),
      updatedAt: toIso(vendorCreatedAt),
    });
  }

  users.push({
    id: SAI_SANTOSH.userId,
    phone: SAI_SANTOSH.phone,
    fullName: SAI_SANTOSH.fullName,
    role: 'DRIVER',
    status: 'ACTIVE',
    createdAt: toIso(saiCreatedAt),
    updatedAt: toIso(saiCreatedAt),
  });
  driversCreate.push({
    id: SAI_SANTOSH.driverId,
    userId: SAI_SANTOSH.userId,
    fullName: SAI_SANTOSH.fullName,
    phone: SAI_SANTOSH.phone,
    verificationStatus: 'VERIFIED',
    availabilityStatus: 'OFFLINE',
    vehicleType: 'SEDAN',
    vehicleModel: SAI_SANTOSH.vehicleModel,
    vehiclePlate: SAI_SANTOSH.plate,
    walletBalance: '0.00',
    trustScore: 100.0,
    averageRating: 4.9,
    ratingCount: 0,
    totalTrips: 0,
    kycDocuments: {
      bankVerificationStatus: 'VERIFIED',
      bankAccountName: saiProfile.bank.bankAccountName,
      bankAccountNumber: saiProfile.bank.bankAccountNumber,
      bankIfsc: saiProfile.bank.bankIfsc,
      bankName: saiProfile.bank.bankName,
      upiId: saiProfile.bank.upiId,
      bankVerifiedAt: toIso(saiCreatedAt),
      source: '180PAY_RECONCILIATION',
    },
    createdAt: toIso(saiCreatedAt),
    updatedAt: toIso(saiCreatedAt),
  });
  vehicles.push({
    id: SAI_SANTOSH.vehicleId,
    driverId: SAI_SANTOSH.driverId,
    vehicleType: 'SEDAN',
    make: 'Maruti Suzuki',
    model: SAI_SANTOSH.vehicleModel,
    registrationNumber: SAI_SANTOSH.plate,
    verificationStatus: 'VERIFIED',
    seatCapacity: 4,
    fuelType: 'PETROL',
    modelYear: 2023,
    createdAt: toIso(saiCreatedAt),
    updatedAt: toIso(saiCreatedAt),
  });

  // Safe kycDocuments updates + trip counts for all 89 drivers
  for (const d of driverProfiles) {
    const tripCount = d.slips.reduce((s, sl) => s + slipPlannedTrips.filter((t) => t.slip.slipId === sl.slipId).length, 0);
    if (!d.isNewDriver) {
      driverUpdates.push({
        driverId: d.driverId,
        tripCount,
        bankPatch: {
          bankVerificationStatus: 'VERIFIED',
          bankAccountName: d.bank.bankAccountName,
          bankAccountNumber: d.bank.bankAccountNumber,
          bankIfsc: d.bank.bankIfsc,
          bankName: d.bank.bankName,
          upiId: d.bank.upiId,
          bankVerifiedAt: toIso(saiCreatedAt),
        },
      });
    }
  }

  // Group drivers by vendor for synthetic DECLINED/EXPIRED offers
  const driversByVendor = {
    VSS_MOBILITY: driverProfiles.filter((d) => d.vendor.key === 'VSS_MOBILITY'),
    KUMAR_MOBILITY: driverProfiles.filter((d) => d.vendor.key === 'KUMAR_MOBILITY'),
  };

  // Track vendor daily ledger events so we can emit matching daily WALLET_TOPUP before holds
  const vendorLedgerRaw = {
    VSS_MOBILITY: [],
    KUMAR_MOBILITY: [],
  };

  let reviewCounter = 0;

  for (const reqSpec of requirementsSpec) {
    const reqId = detUuid('1801', `req:${reqSpec.seq}:${reqSpec.batchId}`);
    const vendor = reqSpec.vendor;
    const reqVendorPricePaise = reqSpec.slab.driverPayoutPaise + reqSpec.spreadPaise;
    const ratePerVehicleInr = reqVendorPricePaise / 100;
    const totalAmountInr = round2(reqSpec.quantity * ratePerVehicleInr);

    // Requirement created 45m before reportingTime (clamped to 00:05 IST on reqSpec.date)
    const dayFloor = istToDate(reqSpec.date, '00:05:00');
    const rawReqCreated = addMs(reqSpec.reportingTime, -45 * 60 * 1000);
    const reqCreatedAt = rawReqCreated < dayFloor ? dayFloor : rawReqCreated;
    const quoteCreatedAt = addMs(reqCreatedAt, -60 * 1000);
    const quoteExpiresAt = addMs(reqCreatedAt, 15 * 60 * 1000);

    // Build waves & offers
    const wavesForReq = [];
    const offersForReq = [];

    if (reqSpec.assignedQuantity > 0) {
      const waveCount = reqSpec.quantity > 1 ? (reqSpec.assignedQuantity < reqSpec.quantity ? 3 : 2) : 1;
      for (let w = 1; w <= waveCount; w++) {
        const wDispatched = addMs(reqCreatedAt, (w - 1) * 4 * 60 * 1000 + 30 * 1000);
        const wCompleted = addMs(wDispatched, 3 * 60 * 1000);
        const outcome =
          w === waveCount
            ? reqSpec.assignedQuantity === reqSpec.quantity
              ? 'FULFILLED'
              : 'PARTIAL'
            : 'PARTIAL';
        wavesForReq.push({
          id: detUuid('1803', `wave:${reqId}:${w}`),
          requirementId: reqId,
          attemptNumber: 1,
          waveNumber: w,
          radiusKm: w * 5,
          candidatesFound: Math.max(reqSpec.quantity * 2, 4),
          offersSent: Math.max(Math.ceil(reqSpec.quantity / waveCount), 1),
          outcome,
          dispatchedAt: toIso(wDispatched),
          completedAt: toIso(wCompleted),
        });
      }

      // Add ACCEPTED offers + Assignments + Trips + TripEvents + TripPricingSnapshots + Reviews
      reqSpec.trips.forEach((tSpec, tIdx) => {
        const waveNum = Math.min(wavesForReq.length, 1 + (tIdx % wavesForReq.length));
        const offerId = detUuid('1804', `offer:acc:${reqId}:${tIdx}`);
        const assignmentId = detUuid('1805', `assign:${reqId}:${tIdx}`);
        const tripId = detUuid('1806', `trip:${reqId}:${tIdx}`);

        const offerSentAt = addMs(reqCreatedAt, (waveNum - 1) * 4 * 60 * 1000 + 45 * 1000);
        const offerSeenAt = addMs(offerSentAt, 8 * 1000);
        const offerRespondedAt = addMs(offerSentAt, (22 + (tIdx % 25)) * 1000);
        const offerExpiresAt = addMs(offerSentAt, 90 * 1000);

        // Clamp assignedAt <= startedAt - 5m (or reqCreatedAt)
        const maxAssigned = addMs(tSpec.startedAt, -4 * 60 * 1000);
        const assignedAt = offerRespondedAt <= maxAssigned ? offerRespondedAt : maxAssigned;

        offersForReq.push({
          id: offerId,
          requirementId: reqId,
          driverId: tSpec.driver.driverId,
          vehicleType: reqSpec.vehicleType,
          offeredRate: round2(tSpec.slab.driverPayoutPaise / 100).toFixed(2),
          status: 'ACCEPTED',
          source: 'AUTOMATIC',
          expiresAt: toIso(offerExpiresAt),
          respondedAt: toIso(assignedAt),
          declineReason: null,
          waveNumber: waveNum,
          attemptNumber: 1,
          distanceKm: round2(2.1 + (detHashInt(`offd:${tripId}`, 45) / 10)),
          etaMinutes: 6 + detHashInt(`offe:${tripId}`, 12),
          seenAt: toIso(offerSeenAt <= assignedAt ? offerSeenAt : assignedAt),
          countsForAr: true,
          createdAt: toIso(offerSentAt <= assignedAt ? offerSentAt : assignedAt),
          updatedAt: toIso(assignedAt),
        });

        assignments.push({
          id: assignmentId,
          requirementId: reqId,
          offerId,
          driverId: tSpec.driver.driverId,
          vehicleId: tSpec.driver.vehicleId,
          status: 'COMPLETED',
          assignedAt: toIso(assignedAt),
          createdAt: toIso(assignedAt),
          updatedAt: toIso(tSpec.completedAt),
        });

        // Wait / arrival / OTP timestamps strictly ordered:
        // assignedAt <= pickupProximityNotifiedAt <= arrivedAt <= otpVerifiedAt <= startedAt <= dropProximityNotifiedAt <= completedAt
        const spanBeforeStart = tSpec.startedAt.getTime() - assignedAt.getTime();
        const arrivedOffset = Math.min(3 * 60 * 1000, Math.floor(spanBeforeStart * 0.45));
        const otpOffset = Math.min(30 * 1000, Math.floor(spanBeforeStart * 0.1));
        const arrivedAt = addMs(tSpec.startedAt, -arrivedOffset);
        const pickupProxAt = addMs(arrivedAt, -Math.min(60 * 1000, Math.floor((arrivedAt - assignedAt) * 0.5)));
        const otpVerifiedAt = addMs(tSpec.startedAt, -otpOffset);
        const dropProxAt = addMs(tSpec.completedAt, -2 * 60 * 1000);
        const waitSec = Math.max(60, Math.round((otpVerifiedAt.getTime() - arrivedAt.getTime()) / 1000));
        const driverRateInr = round2(tSpec.slab.driverPayoutPaise / 100);
        const otp = String(1000 + detHashInt(`otp:${tripId}`, 9000));

        // Use requirement route for multi-cab (or trip's route for single-cab)
        const tripRoute = reqSpec.quantity > 1 ? reqSpec.route : tSpec.route;

        trips.push({
          id: tripId,
          requirementId: reqId,
          assignmentId,
          vendorId: vendor.vendorId,
          driverId: tSpec.driver.driverId,
          vehicleId: tSpec.driver.vehicleId,
          vehicleType: reqSpec.vehicleType,
          pickupAddress: tripRoute.pickupAddress,
          dropAddress: tripRoute.dropAddress,
          pickupLat: tripRoute.pickupLat.toFixed(7),
          pickupLng: tripRoute.pickupLng.toFixed(7),
          dropLat: tripRoute.dropLat.toFixed(7),
          dropLng: tripRoute.dropLng.toFixed(7),
          selectedRouteSummary: tripRoute.summary,
          selectedRouteDistanceM: tSpec.distanceM,
          pickupProximityNotifiedAt: toIso(pickupProxAt),
          dropProximityNotifiedAt: toIso(dropProxAt),
          reportingTime: toIso(tSpec.startedAt),
          arrivedAt: toIso(arrivedAt),
          otpVerifiedAt: toIso(otpVerifiedAt),
          startedAt: toIso(tSpec.startedAt),
          completedAt: toIso(tSpec.completedAt),
          actualDistanceM: tSpec.distanceM,
          actualDurationSeconds: tSpec.durationSec,
          waitTimeSeconds: waitSec,
          status: 'COMPLETED',
          otp,
          driverRate: driverRateInr.toFixed(2),
          tollCharges: '0.00',
          parkingCharges: '0.00',
          totalDriverEarnings: driverRateInr.toFixed(2),
          createdAt: toIso(assignedAt),
          updatedAt: toIso(tSpec.completedAt),
          _slipId: tSpec.slip.slipId,
        });

        // 3 TripEvents per trip
        tripEvents.push(
          {
            id: detUuid('1807', `evt:arr:${tripId}`),
            tripId,
            eventType: 'DRIVER_ARRIVED',
            latitude: tripRoute.pickupLat.toFixed(7),
            longitude: tripRoute.pickupLng.toFixed(7),
            metadata: { distanceMeters: 42, accuracyM: 12 },
            createdAt: toIso(arrivedAt),
          },
          {
            id: detUuid('1807', `evt:str:${tripId}`),
            tripId,
            eventType: 'TRIP_STARTED',
            latitude: tripRoute.pickupLat.toFixed(7),
            longitude: tripRoute.pickupLng.toFixed(7),
            metadata: { otpVerified: true },
            createdAt: toIso(tSpec.startedAt),
          },
          {
            id: detUuid('1807', `evt:cmp:${tripId}`),
            tripId,
            eventType: 'TRIP_COMPLETED',
            latitude: tripRoute.dropLat.toFixed(7),
            longitude: tripRoute.dropLng.toFixed(7),
            metadata: { totalEarnings: driverRateInr, tollCharges: 0, parkingCharges: 0 },
            createdAt: toIso(tSpec.completedAt),
          },
        );

        // TripPricingSnapshot: ONLY first trip of Requirement sets requirementId = reqId!
        const grossSpreadPaise = reqSpec.spreadPaise;
        tripPricingSnapshots.push({
          id: detUuid('1808', `snap:${tripId}`),
          tripId,
          requirementId: tIdx === 0 ? reqId : null,
          quoteId: detUuid('1802', `quote:${reqId}`),
          planId: reqSpec.planId,
          planVersion: reqSpec.planVersion,
          distanceM: tSpec.distanceM,
          slabId: tSpec.slab.id,
          vendorPricePaise: reqVendorPricePaise,
          driverPayoutPaise: tSpec.slab.driverPayoutPaise,
          grossSpreadPaise,
          hasEscort: false,
          escortFarePaise: 0,
          quotedAt: toIso(quoteCreatedAt),
          overrideReason: null,
          createdAt: toIso(reqCreatedAt),
        });

        // PLATFORM spread ledger entry
        if (grossSpreadPaise > 0) {
          const spreadInr = round2(grossSpreadPaise / 100);
          ledgerEntries.push({
            id: detUuid('180e', `led:plat:${tripId}`),
            accountType: 'PLATFORM',
            accountId: vendor.vendorId,
            entryType: 'CREDIT',
            amount: spreadInr.toFixed(2),
            balanceAfter: spreadInr.toFixed(2),
            referenceType: 'DISTANCE_PLATFORM_SPREAD',
            referenceId: tripId,
            description: `Distance spread for trip ${tripId.slice(-6)} (${(tSpec.distanceM / 1000).toFixed(1)} km, plan ${reqSpec.planVersion})`,
            createdAt: toIso(tSpec.completedAt),
          });
        }

        // Review on ~35% of completed trips
        reviewCounter++;
        if (reviewCounter % 20 < 7) {
          const isFive = reviewCounter % 5 !== 0;
          const rating = isFive ? 5 : 4;
          const fbPool = isFive ? REVIEW_FEEDBACKS_5 : REVIEW_FEEDBACKS_4;
          const feedback = fbPool[detHashInt(`fb:${tripId}`, fbPool.length)];
          const revCreatedAt = addMs(tSpec.completedAt, (15 + (reviewCounter % 45)) * 60 * 1000);
          reviews.push({
            id: detUuid('1809', `rev:${tripId}`),
            tripId,
            reviewerId: vendor.userId,
            revieweeId: tSpec.driver.isNewDriver ? SAI_SANTOSH.userId : null,
            driverId: tSpec.driver.driverId,
            rating,
            feedback,
            createdAt: toIso(revCreatedAt),
          });
        }
      });

      // Add ~18% DECLINED/EXPIRED offers on fulfilled/partial requirements
      const vendorPool = driversByVendor[vendor.key];
      const usedDriverIds = new Set(reqSpec.trips.map((t) => t.driver.driverId));
      const extraOffersCount =
        reqSpec.assignedQuantity < reqSpec.quantity
          ? Math.max(2, reqSpec.quantity - reqSpec.assignedQuantity)
          : reqSpec.seq % 4 === 0
            ? 1
            : 0;
      for (let eo = 0; eo < extraOffersCount; eo++) {
        const candIdx = detHashInt(`eo:${reqId}:${eo}`, vendorPool.length);
        let cand = vendorPool[candIdx];
        if (usedDriverIds.has(cand.driverId)) {
          cand = vendorPool[(candIdx + 1) % vendorPool.length];
        }
        if (usedDriverIds.has(cand.driverId)) continue;
        usedDriverIds.add(cand.driverId);

        const isDeclined = (eo + reqSpec.seq) % 2 === 0;
        const wNum = Math.min(wavesForReq.length, 1 + (eo % wavesForReq.length));
        const sentAt = addMs(reqCreatedAt, (wNum - 1) * 4 * 60 * 1000 + 25 * 1000);
        const expAt = addMs(sentAt, 90 * 1000);
        const respAt = isDeclined ? addMs(sentAt, 35 * 1000) : null;
        offersForReq.push({
          id: detUuid('1804', `offer:extra:${reqId}:${eo}`),
          requirementId: reqId,
          driverId: cand.driverId,
          vehicleType: reqSpec.vehicleType,
          offeredRate: round2(reqSpec.slab.driverPayoutPaise / 100).toFixed(2),
          status: isDeclined ? 'DECLINED' : 'EXPIRED',
          source: 'AUTOMATIC',
          expiresAt: toIso(expAt),
          respondedAt: respAt ? toIso(respAt) : null,
          declineReason: isDeclined
            ? DECLINE_REASONS[detHashInt(`decr:${reqId}:${eo}`, DECLINE_REASONS.length)]
            : null,
          waveNumber: wNum,
          attemptNumber: 1,
          distanceKm: round2(4.5 + (detHashInt(`eod:${reqId}:${eo}`, 70) / 10)),
          etaMinutes: 12 + detHashInt(`eoe:${reqId}:${eo}`, 18),
          seenAt: isDeclined ? toIso(addMs(sentAt, 10 * 1000)) : null,
          countsForAr: isDeclined,
          createdAt: toIso(sentAt),
          updatedAt: toIso(respAt || expAt),
        });
      }
    } else {
      // Standalone NO_DRIVER_AVAILABLE / CANCELLED (0 trips)
      const waveCount = reqSpec.status === 'NO_DRIVER_AVAILABLE' ? 3 : 1;
      const vendorPool = driversByVendor[vendor.key];
      const usedDriverIds = new Set();
      for (let w = 1; w <= waveCount; w++) {
        const wDispatched = addMs(reqCreatedAt, (w - 1) * 5 * 60 * 1000 + 30 * 1000);
        const wCompleted = addMs(wDispatched, 4 * 60 * 1000);
        wavesForReq.push({
          id: detUuid('1803', `wave:${reqId}:${w}`),
          requirementId: reqId,
          attemptNumber: 1,
          waveNumber: w,
          radiusKm: w * 5,
          candidatesFound: 2 + (w % 2),
          offersSent: 2,
          outcome: 'EXHAUSTED',
          dispatchedAt: toIso(wDispatched),
          completedAt: toIso(wCompleted),
        });
        for (let eo = 0; eo < 2; eo++) {
          const candIdx = detHashInt(`nd:${reqId}:${w}:${eo}`, vendorPool.length);
          const cand = vendorPool[candIdx];
          if (usedDriverIds.has(cand.driverId)) continue;
          usedDriverIds.add(cand.driverId);
          const isDeclined = (w + eo) % 2 === 0;
          const sentAt = addMs(wDispatched, 15 * 1000);
          const expAt = addMs(sentAt, 90 * 1000);
          const respAt = isDeclined ? addMs(sentAt, 28 * 1000) : null;
          offersForReq.push({
            id: detUuid('1804', `offer:nd:${reqId}:${w}:${eo}`),
            requirementId: reqId,
            driverId: cand.driverId,
            vehicleType: reqSpec.vehicleType,
            offeredRate: round2(reqSpec.slab.driverPayoutPaise / 100).toFixed(2),
            status: reqSpec.status === 'CANCELLED' && !isDeclined ? 'CANCELLED' : isDeclined ? 'DECLINED' : 'EXPIRED',
            source: 'AUTOMATIC',
            expiresAt: toIso(expAt),
            respondedAt: respAt ? toIso(respAt) : null,
            declineReason: isDeclined ? DECLINE_REASONS[(w + eo) % DECLINE_REASONS.length] : null,
            waveNumber: w,
            attemptNumber: 1,
            distanceKm: round2(6.0 + w * 2.1),
            etaMinutes: 14 + w * 4,
            seenAt: isDeclined ? toIso(addMs(sentAt, 9 * 1000)) : null,
            countsForAr: isDeclined,
            createdAt: toIso(sentAt),
            updatedAt: toIso(respAt || expAt),
          });
        }
      }
    }

    dispatchWaves.push(...wavesForReq);
    offers.push(...offersForReq);

    // Requirement row
    const maxTripCompleted =
      reqSpec.trips.length > 0
        ? new Date(Math.max(...reqSpec.trips.map((t) => t.completedAt.getTime())))
        : addMs(reqCreatedAt, 32 * 60 * 1000);

    requirements.push({
      id: reqId,
      vendorId: vendor.vendorId,
      fulfillmentMode: 'DIRECT_DISPATCH',
      vehicleType: reqSpec.vehicleType,
      quantity: reqSpec.quantity,
      assignedQuantity: reqSpec.assignedQuantity,
      pickupLat: reqSpec.route.pickupLat.toFixed(7),
      pickupLng: reqSpec.route.pickupLng.toFixed(7),
      pickupAddress: reqSpec.route.pickupAddress,
      dropLat: reqSpec.route.dropLat.toFixed(7),
      dropLng: reqSpec.route.dropLng.toFixed(7),
      dropAddress: reqSpec.route.dropAddress,
      reportingTime: toIso(reqSpec.reportingTime),
      ratePerVehicle: round2(ratePerVehicleInr).toFixed(2),
      suggestedBudget: round2(ratePerVehicleInr).toFixed(2),
      totalAmount: totalAmountInr.toFixed(2),
      status: reqSpec.status,
      dispatchWaves: wavesForReq.length,
      dispatchAttempt: 1,
      dispatchPolicy: 'AUTOMATIC',
      notes: `180Pay Nov reconciliation (${reqSpec.batchId})`,
      corporateTenantId: vendor.corporateTenantId,
      batchId: reqSpec.batchId,
      bookedByUserId: vendor.userId,
      createdAt: toIso(reqCreatedAt),
      updatedAt: toIso(maxTripCompleted),
    });

    // TripQuote (1 per Requirement)
    tripQuotes.push({
      id: detUuid('1802', `quote:${reqId}`),
      vendorId: vendor.vendorId,
      pickupAddress: reqSpec.route.pickupAddress,
      pickupLat: reqSpec.route.pickupLat.toFixed(7),
      pickupLng: reqSpec.route.pickupLng.toFixed(7),
      dropAddress: reqSpec.route.dropAddress,
      dropLat: reqSpec.route.dropLat.toFixed(7),
      dropLng: reqSpec.route.dropLng.toFixed(7),
      vehicleCategory: reqSpec.vehicleType,
      routeDistanceM: reqSpec.route.distanceM,
      planId: reqSpec.planId,
      planVersion: reqSpec.planVersion,
      slabId: reqSpec.slab.id,
      vendorPricePaise: reqVendorPricePaise,
      driverPayoutPaise: reqSpec.slab.driverPayoutPaise,
      hasEscort: false,
      escortFarePaise: 0,
      pricedForTime: toIso(reqSpec.reportingTime),
      isPeak: false,
      expiresAt: toIso(quoteExpiresAt),
      status: reqSpec.assignedQuantity > 0 ? 'CONFIRMED' : 'EXPIRED',
      routeSummary: reqSpec.route.summary,
      routeWaypoints: [],
      routeSource: 'GOOGLE_ROUTES',
      routingPreference: 'TRAFFIC_UNAWARE',
      requirementId: reqId,
      consumedAt: toIso(reqCreatedAt),
      createdAt: toIso(quoteCreatedAt),
    });

    // Vendor Ledger: REQUIREMENT_HOLD for totalAmount at reqCreatedAt
    vendorLedgerRaw[vendor.key].push({
      id: detUuid('180e', `led:hold:${reqId}`),
      date: reqSpec.date,
      accountType: 'VENDOR',
      accountId: vendor.vendorId,
      entryType: 'DEBIT',
      amount: totalAmountInr,
      referenceType: 'REQUIREMENT_HOLD',
      referenceId: reqId,
      description: `Escrow hold for ${reqSpec.quantity}x ${reqSpec.vehicleType} requirement (${reqId.slice(-6)})`,
      createdAt: reqCreatedAt,
    });

    // Payments & Refunds (zero double-counting: CAPTURED strictly covers fulfilled slots, REFUNDED + Refund covers unfulfilled slots)
    const fulfilledAmountInr = round2(reqSpec.assignedQuantity * ratePerVehicleInr);
    const unfulfilledSlots = reqSpec.quantity - reqSpec.assignedQuantity;
    const unfulfilledAmountInr = round2(unfulfilledSlots * ratePerVehicleInr);

    if (fulfilledAmountInr > 0) {
      // Ensure payment.updatedAt stays on reqSpec.date IST
      const payUpdatedAt =
        toIstDateKey(maxTripCompleted) === reqSpec.date
          ? maxTripCompleted
          : addMs(reqCreatedAt, 5 * 60 * 1000);
      payments.push({
        id: detUuid('180a', `pay:cap:${reqId}`),
        requirementId: reqId,
        vendorId: vendor.vendorId,
        amount: fulfilledAmountInr.toFixed(2),
        status: 'CAPTURED',
        paymentMethod: 'WALLET',
        transactionRef: `pay_180_${reqId.slice(-8)}`,
        createdAt: toIso(reqCreatedAt),
        updatedAt: toIso(payUpdatedAt),
      });
    }

    if (unfulfilledAmountInr > 0) {
      // Keep refund timestamp on reqSpec.date IST
      const dayCeiling = istToDate(reqSpec.date, '23:50:00');
      const rawRefundAt = addMs(reqCreatedAt, 31 * 60 * 1000);
      const refundAt = rawRefundAt <= dayCeiling ? rawRefundAt : dayCeiling;
      const refundPayId = detUuid('180a', `pay:ref:${reqId}`);
      const refundReason =
        reqSpec.assignedQuantity === 0
          ? reqSpec.status === 'NO_DRIVER_AVAILABLE'
            ? 'NO_DRIVER_FOUND_AUTO_CANCEL_30M'
            : 'VENDOR_CANCELLED_BEFORE_DISPATCH'
          : 'PARTIAL_FULFILLMENT_AUTO_REFUND';
      const ledgerRefType =
        reqSpec.assignedQuantity === 0 && reqSpec.status === 'NO_DRIVER_AVAILABLE'
          ? 'NO_DRIVER_30M_AUTO_REFUND'
          : 'REQUIREMENT_REFUND';

      payments.push({
        id: refundPayId,
        requirementId: reqId,
        vendorId: vendor.vendorId,
        amount: unfulfilledAmountInr.toFixed(2),
        status: 'REFUNDED',
        paymentMethod: 'WALLET',
        transactionRef: `pay_180_ref_${reqId.slice(-8)}`,
        createdAt: toIso(reqCreatedAt),
        updatedAt: toIso(refundAt),
      });

      refunds.push({
        id: detUuid('180b', `refund:${reqId}`),
        paymentId: refundPayId,
        requirementId: reqId,
        vendorId: vendor.vendorId,
        amount: unfulfilledAmountInr.toFixed(2),
        reason: refundReason,
        status: 'PROCESSED',
        gatewayRefundId: `rfnd_180_${reqId.slice(-8)}`,
        processedById: vendor.userId,
        processedAt: toIso(refundAt),
        createdAt: toIso(refundAt),
      });

      vendorLedgerRaw[vendor.key].push({
        id: detUuid('180e', `led:ref:${reqId}`),
        date: reqSpec.date,
        accountType: 'VENDOR',
        accountId: vendor.vendorId,
        entryType: 'CREDIT',
        amount: unfulfilledAmountInr,
        referenceType: ledgerRefType,
        referenceId: reqId,
        description: `Refund for ${reqSpec.status.toLowerCase()} requirement ${reqId.slice(-6)} (${unfulfilledSlots} unfulfilled vehicles)`,
        createdAt: refundAt,
      });
    }
  }

  // 7. Build 219 Settlements & Driver Double-Entry Ledger (TRIP_EARNINGS CREDIT + WITHDRAWAL_HOLD DEBIT = net 0)
  const tripsBySlipId = new Map();
  for (const t of trips) {
    if (!tripsBySlipId.has(t._slipId)) tripsBySlipId.set(t._slipId, []);
    tripsBySlipId.get(t._slipId).push(t);
  }

  for (const driver of driverProfiles) {
    const driverLedgerRaw = [];

    for (const slip of driver.slips) {
      const processedAt = istToDate(slip.date, slip.timeIst);
      const createdAt = addMs(processedAt, -15 * 60 * 1000);
      const settlementId = detUuid('180c', `sett:${slip.slipId}`);
      const slipTrips = tripsBySlipId.get(slip.slipId) || [];

      const slipTripSum = slipTrips.reduce((s, t) => s + Number(t.totalDriverEarnings), 0);
      if (Math.abs(slipTripSum - slip.payoutInr) > 0.001) {
        throw new Error(`Slip ${slip.slipId} sum mismatch: ${slipTripSum} !== ${slip.payoutInr}`);
      }

      settlements.push({
        id: settlementId,
        driverId: driver.driverId,
        amount: Number(slip.payoutInr).toFixed(2),
        status: 'SETTLED',
        bankAccountName: driver.bank.bankAccountName,
        bankAccountNumber: driver.bank.bankAccountNumber,
        bankIfsc: driver.bank.bankIfsc,
        bankName: driver.bank.bankName,
        transactionRef: slip.utr,
        processedAt: toIso(processedAt),
        createdAt: toIso(createdAt),
        updatedAt: toIso(processedAt),
      });

      for (const t of slipTrips) {
        driverLedgerRaw.push({
          id: detUuid('180e', `led:drv:earn:${t.id}`),
          accountType: 'DRIVER',
          accountId: driver.driverId,
          entryType: 'CREDIT',
          amount: Number(t.totalDriverEarnings),
          referenceType: 'TRIP_EARNINGS',
          referenceId: t.id,
          description: `Driver payout for trip ${t.id.slice(-6)} (Fare: ₹${Number(t.driverRate)})`,
          createdAt: new Date(t.completedAt),
        });
      }

      driverLedgerRaw.push({
        id: detUuid('180e', `led:drv:wdr:${settlementId}`),
        accountType: 'DRIVER',
        accountId: driver.driverId,
        entryType: 'DEBIT',
        amount: Number(slip.payoutInr),
        referenceType: 'WITHDRAWAL_HOLD',
        referenceId: settlementId,
        description: `180Pay payout ${slip.slipId} (UTR: ${slip.utr}, ${slip.rail})`,
        createdAt,
      });
    }

    // Sort chronologically (CREDIT before DEBIT if exact timestamp tie) and compute running balanceAfter
    driverLedgerRaw.sort(
      (a, b) => a.createdAt - b.createdAt || (a.entryType === 'CREDIT' ? -1 : 1),
    );
    let bal = 0;
    for (const row of driverLedgerRaw) {
      bal = round2(row.entryType === 'CREDIT' ? bal + row.amount : bal - row.amount);
      if (bal < -0.001) {
        throw new Error(`Negative running balance for driver ${driver.driverId}: ${bal}`);
      }
      ledgerEntries.push({
        id: row.id,
        accountType: row.accountType,
        accountId: row.accountId,
        entryType: row.entryType,
        amount: row.amount.toFixed(2),
        balanceAfter: Math.max(0, bal).toFixed(2),
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        description: row.description,
        createdAt: toIso(row.createdAt),
      });
    }
    if (Math.abs(bal) > 0.001) {
      throw new Error(`Driver ${driver.driverId} ledger did not close to 0: ${bal}`);
    }
  }

  // 8. Build daily Vendor WALLET_TOPUP entries matching exact total net spend so net vendor balance change === 0
  // and running balanceAfter stays >= 0 at every single timestamp (pulling forward from future days if intraday holds precede refunds).
  for (const vendorKey of ['VSS_MOBILITY', 'KUMAR_MOBILITY']) {
    const vendor = VENDORS[vendorKey];
    const raw = vendorLedgerRaw[vendorKey];
    const netByDate = new Map();
    const eventsByDate = new Map();
    for (const e of raw) {
      netByDate.set(e.date, round2((netByDate.get(e.date) || 0) + (e.entryType === 'DEBIT' ? e.amount : -e.amount)));
      if (!eventsByDate.has(e.date)) eventsByDate.set(e.date, []);
      eventsByDate.get(e.date).push(e);
    }

    const dates = [...netByDate.keys()].sort();
    const topupByDate = new Map(dates.map((d) => [d, netByDate.get(d)]));

    let simBal = 0;
    for (let i = 0; i < dates.length; i++) {
      const d = dates[i];
      const dayEvents = [...(eventsByDate.get(d) || [])].sort(
        (a, b) => a.createdAt - b.createdAt || (a.entryType === 'CREDIT' ? -1 : 1),
      );
      let trialBal = round2(simBal + topupByDate.get(d));
      let minTrial = trialBal;
      for (const ev of dayEvents) {
        trialBal = round2(ev.entryType === 'CREDIT' ? trialBal + ev.amount : trialBal - ev.amount);
        if (trialBal < minTrial) minTrial = trialBal;
      }
      if (minTrial < -0.001) {
        let deficit = round2(-minTrial);
        topupByDate.set(d, round2(topupByDate.get(d) + deficit));
        for (let j = i + 1; j < dates.length && deficit > 0.001; j++) {
          const dj = dates[j];
          const avail = Math.max(0, topupByDate.get(dj));
          const take = Math.min(avail, deficit);
          topupByDate.set(dj, round2(avail - take));
          deficit = round2(deficit - take);
        }
      }
      // Re-compute end-of-day balance after top-up adjustment
      simBal = round2(simBal + topupByDate.get(d));
      for (const ev of dayEvents) {
        simBal = round2(ev.entryType === 'CREDIT' ? simBal + ev.amount : simBal - ev.amount);
      }
    }

    for (const dateStr of dates) {
      const amt = topupByDate.get(dateStr);
      if (amt > 0.001) {
        raw.push({
          id: detUuid('180e', `led:topup:${vendorKey}:${dateStr}`),
          date: dateStr,
          accountType: 'VENDOR',
          accountId: vendor.vendorId,
          entryType: 'CREDIT',
          amount: amt,
          referenceType: 'WALLET_TOPUP',
          referenceId: `180_topup_${dateStr.replace(/-/g, '')}_${vendorKey.slice(0, 3).toLowerCase()}`,
          description: `Wallet top-up for 180Pay batch ${dateStr} (${vendor.name})`,
          createdAt: istToDate(dateStr, '00:01:00'),
        });
      }
    }

    raw.sort((a, b) => a.createdAt - b.createdAt || (a.entryType === 'CREDIT' ? -1 : 1));
    let vBal = 0;
    for (const row of raw) {
      vBal = round2(row.entryType === 'CREDIT' ? vBal + row.amount : vBal - row.amount);
      if (vBal < -0.001) {
        throw new Error(`Negative running balance for vendor ${vendorKey} on ${row.date}: ${vBal}`);
      }
      ledgerEntries.push({
        id: row.id,
        accountType: row.accountType,
        accountId: row.accountId,
        entryType: row.entryType,
        amount: row.amount.toFixed(2),
        balanceAfter: Math.max(0, vBal).toFixed(2),
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        description: row.description,
        createdAt: toIso(row.createdAt),
      });
    }
    if (Math.abs(vBal) > 0.001) {
      throw new Error(`Vendor ${vendorKey} ledger did not close to 0: ${vBal}`);
    }
  }

  // Strip internal _slipId helper field from trips
  const cleanTrips = trips.map(({ _slipId, ...rest }) => rest);

  // Build driver meta map for dry-run validation
  const driverMeta = driverProfiles.map((d) => ({
    accountId: d.accountId,
    driverId: d.driverId,
    vendorKey: d.vendor.key,
    vendorId: d.vendor.vendorId,
    vehicleType: d.vehicleType,
    isNewDriver: d.isNewDriver,
    slipCount: d.slipCount,
    totalInr: d.totalInr,
    tripCount: d.slips.reduce((s, sl) => s + (tripsBySlipId.get(sl.slipId)?.length || 0), 0),
  }));

  const bundle = {
    meta: {
      statementId: slipsData.statementId,
      periodStart: slipsData.periodStart,
      periodEnd: slipsData.periodEnd,
      generatedAt: new Date().toISOString(),
      expectedBatches: slipsData.expectedBatches,
      vendors: VENDORS,
      estPinnedDrivers: [...EST_PINNED_DRIVERS],
      saiSantosh: SAI_SANTOSH,
      driverMeta,
    },
    tables: {
      users,
      vendorsCreate,
      driversCreate,
      driverUpdates,
      vehicles,
      requirements,
      tripQuotes,
      tripPricingSnapshots,
      dispatchWaves,
      offers,
      assignments,
      trips: cleanTrips,
      tripEvents,
      reviews,
      payments,
      refunds,
      settlements,
      ledgerEntries,
    },
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), 'utf8');

  console.log(`Generated ${outPath}`);
  console.log(
    `Drivers: ${driverMeta.length} (VSS: ${driverMeta.filter((d) => d.vendorKey === 'VSS_MOBILITY').length}, Kumar: ${driverMeta.filter((d) => d.vendorKey === 'KUMAR_MOBILITY').length})`,
  );
  console.log(
    `Slips: ${settlements.length} | Trips: ${cleanTrips.length} | Requirements: ${requirements.length}`,
  );
}

main();
