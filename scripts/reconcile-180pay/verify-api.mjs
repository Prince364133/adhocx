#!/usr/bin/env node
/**
 * Live Deployed API Verification for 180 Pay Reconciliation Data
 *
 * Authenticates against https://api.adhocx.com/api/v1/auth/admin/login using
 * ADMIN_EMAIL and ADMIN_PASSWORD from .env (never logged or saved), queries all
 * reconciliation endpoints, asserts exact numerical invariants, and saves a
 * sanitized summary to api_get_verification.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const require = createRequire(import.meta.url);
const dotenv = require(path.join(REPO_ROOT, 'node_modules', 'dotenv'));
dotenv.config({ path: path.join(REPO_ROOT, '.env') });

const BASE_URL = 'https://api.adhocx.com/api/v1';
const OUTPUT_PATH =
  'C:\\Users\\saavi\\.gemini\\antigravity\\brain\\0c87598c-5124-40e9-b073-3f7abf10fb44\\scratch\\api_get_verification.json';
const BUNDLE_PATH =
  'C:\\Users\\saavi\\.gemini\\antigravity\\brain\\0c87598c-5124-40e9-b073-3f7abf10fb44\\scratch\\seed_bundle.json';

const VSS_VENDOR_ID = '18000001-0000-4000-8000-000000000002';
const KUMAR_VENDOR_ID = '18000002-0000-4000-8000-000000000002';
const SAI_DRIVER_ID = '9221f9fc-0000-4000-8000-000000000001';

const BATCH_DATES = [
  '2026-11-13',
  '2026-11-14',
  '2026-11-15',
  '2026-11-16',
  '2026-11-17',
  '2026-11-18',
  '2026-11-20',
  '2026-11-21',
  '2026-11-22',
  '2026-11-26',
];
const EXPECTED_DAILY_EXPENDITURE = [
  20000, 20000, 20000, 20000, 20000, 60000, 239850, 199850, 146000, 19200,
];

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function sanitizeValue(val) {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map(sanitizeValue);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      const lower = k.toLowerCase();
      if (
        lower.includes('token') ||
        lower.includes('password') ||
        lower.includes('secret') ||
        lower === 'authorization'
      ) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeValue(v);
      }
    }
    return out;
  }
  return val;
}

async function apiFetch(endpointPath, { method = 'GET', token = null, body = null } = {}) {
  const url = `${BASE_URL}${endpointPath}`;
  const headers = { Accept: 'application/json' };
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const t0 = Date.now();
  const res = await fetch(url, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const elapsedMs = Date.now() - t0;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { rawText: text.slice(0, 500) };
  }
  const data = json && typeof json === 'object' && 'data' in json && 'success' in json ? json.data : json;
  return {
    endpoint: endpointPath,
    status: res.status,
    ok: res.ok,
    elapsedMs,
    envelopeSuccess: json?.success ?? null,
    data,
    rawEnvelope: json,
  };
}

async function main() {
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    throw new Error('Missing ADMIN_EMAIL or ADMIN_PASSWORD in .env');
  }

  const failures = [];
  const warnings = [];
  const report = {
    verifiedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    auth: {},
    endpoints: {},
    checks: [],
    failures,
    warnings,
  };

  function recordCheck(name, passed, details) {
    report.checks.push({ name, passed, details });
    if (!passed) {
      failures.push(`${name}: ${JSON.stringify(details)}`);
    }
  }

  // 1. Authenticate
  console.log('1. Authenticating admin session against live API...');
  const loginRes = await apiFetch('/auth/admin/login', {
    method: 'POST',
    body: { identifier: adminEmail, password: adminPassword },
  });
  const token = loginRes.data?.accessToken;
  report.auth = {
    endpoint: '/auth/admin/login',
    status: loginRes.status,
    elapsedMs: loginRes.elapsedMs,
    authenticated: Boolean(token),
    userRole: loginRes.data?.user?.role || null,
  };
  recordCheck('POST /auth/admin/login HTTP 200 & token issued', loginRes.status === 200 && Boolean(token), {
    status: loginRes.status,
    hasToken: Boolean(token),
    role: loginRes.data?.user?.role || null,
  });

  if (!token) {
    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(sanitizeValue(report), null, 2));
    throw new Error(`Admin login failed with HTTP ${loginRes.status}`);
  }

  // Load seed_bundle.json metadata if present (for vendor-driver mapping & expected reference)
  let bundleDriverVendorMap = new Map();
  let bundleMeta = null;
  if (fs.existsSync(BUNDLE_PATH)) {
    try {
      const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8'));
      bundleMeta = bundle.meta;
      for (const dm of bundle.meta?.driverMeta || []) {
        bundleDriverVendorMap.set(dm.driverId, dm.vendorId);
      }
    } catch (e) {
      warnings.push(`Could not parse local seed_bundle.json: ${e.message}`);
    }
  }

  // 2. Finance Dashboard
  console.log('2. Checking GET /admin/finance/dashboard...');
  const finDash = await apiFetch('/admin/finance/dashboard?range=CUSTOM&startDate=2026-11-13&endDate=2026-11-26', {
    token,
  });
  report.endpoints.financeDashboard = {
    status: finDash.status,
    elapsedMs: finDash.elapsedMs,
    isEmpty: finDash.data?.isEmpty,
    range: finDash.data?.range,
    startDate: finDash.data?.startDate,
    endDate: finDash.data?.endDate,
    metrics: finDash.data?.metrics,
    driverSummaryTotals: finDash.data?.driverSummary
      ? {
          totalDriverEarnings: finDash.data.driverSummary.totalDriverEarnings,
          amountPaidToDrivers: finDash.data.driverSummary.amountPaidToDrivers,
          pendingDriverPayments: finDash.data.driverSummary.pendingDriverPayments,
          driverCount: finDash.data.driverSummary.drivers?.length ?? null,
        }
      : null,
    transactionsCount: finDash.data?.transactions?.length ?? null,
    settlementsCount: finDash.data?.settlements?.length ?? null,
    refundsCount: finDash.data?.refunds?.length ?? null,
    revenueBreakdown: finDash.data?.revenueBreakdown ?? null,
    revenueAnalyticsCount: finDash.data?.revenueAnalytics?.length ?? null,
  };
  recordCheck('GET /admin/finance/dashboard HTTP 200', finDash.status === 200, {
    status: finDash.status,
    metrics: finDash.data?.metrics,
  });

  // 3. Analytics Trends
  console.log('3. Checking GET /admin/reports/analytics-trends...');
  const trends = await apiFetch('/admin/reports/analytics-trends?range=CUSTOM&startDate=2026-11-13&endDate=2026-11-26', {
    token,
  });
  const trendsSummary = sanitizeValue({
    status: trends.status,
    elapsedMs: trends.elapsedMs,
    topLevelKeys: trends.data && typeof trends.data === 'object' ? Object.keys(trends.data) : [],
    summary: trends.data?.summary ?? trends.data?.kpis ?? trends.data?.metrics ?? null,
    revenue: trends.data?.revenue ?? null,
    fulfillment: trends.data?.fulfillment ?? null,
    dailyTrendsCount: Array.isArray(trends.data?.dailyTrends) ? trends.data.dailyTrends.length : null,
    dailySeriesCount: Array.isArray(trends.data?.dailySeries) ? trends.data.dailySeries.length : null,
    rawPreview: trends.data,
  });
  report.endpoints.analyticsTrends = trendsSummary;
  recordCheck('GET /admin/reports/analytics-trends HTTP 200', trends.status === 200, {
    status: trends.status,
    keys: trendsSummary.topLevelKeys,
  });

  // 4. Business Dashboard
  console.log('4. Checking GET /admin/dashboard/business...');
  const bizDash = await apiFetch('/admin/dashboard/business?range=CUSTOM&startDate=2026-11-13&endDate=2026-11-26', {
    token,
  });
  report.endpoints.businessDashboard = {
    status: bizDash.status,
    elapsedMs: bizDash.elapsedMs,
    topLevelKeys: bizDash.data && typeof bizDash.data === 'object' ? Object.keys(bizDash.data) : [],
    kpis: sanitizeValue(bizDash.data?.kpis ?? bizDash.data?.summary ?? bizDash.data?.metrics ?? null),
    financials: sanitizeValue(bizDash.data?.financials ?? null),
    operations: sanitizeValue(bizDash.data?.operations ?? null),
    rawData: sanitizeValue(bizDash.data),
  };
  recordCheck('GET /admin/dashboard/business HTTP 200', bizDash.status === 200, {
    status: bizDash.status,
    keys: report.endpoints.businessDashboard.topLevelKeys,
  });

  // 5. Financial Daily (10 dates x Global, VSS Mobility, Kumar Mobility)
  console.log('5. Checking GET /admin/reports/financial-daily across 10 dates (Global, VSS Mobility, Kumar Mobility)...');
  const dailyRows = [];
  let globalExpSum = 0;
  let globalGrossSum = 0;
  let vssExpSum = 0;
  let kumarExpSum = 0;
  let vssGrossSum = 0;
  let kumarGrossSum = 0;
  let allDailyHttp200 = true;
  let allExpExactMatch = true;
  let allVendorAdditiveMatch = true;

  for (let i = 0; i < BATCH_DATES.length; i++) {
    const d = BATCH_DATES[i];
    const expectedExp = EXPECTED_DAILY_EXPENDITURE[i];
    const [gRes, vRes, kRes] = await Promise.all([
      apiFetch(`/admin/reports/financial-daily?date=${d}`, { token }),
      apiFetch(
        `/admin/reports/financial-daily?date=${d}&companyId=VENDOR:${VSS_VENDOR_ID}&companyType=VENDOR`,
        { token },
      ),
      apiFetch(
        `/admin/reports/financial-daily?date=${d}&companyId=VENDOR:${KUMAR_VENDOR_ID}&companyType=VENDOR`,
        { token },
      ),
    ]);

    if (gRes.status !== 200 || vRes.status !== 200 || kRes.status !== 200) {
      allDailyHttp200 = false;
    }

    const gExp = Number(gRes.data?.expenditure ?? NaN);
    const vExp = Number(vRes.data?.expenditure ?? NaN);
    const kExp = Number(kRes.data?.expenditure ?? NaN);
    const gGross = Number(gRes.data?.grossBookingValue ?? NaN);
    const vGross = Number(vRes.data?.grossBookingValue ?? NaN);
    const kGross = Number(kRes.data?.grossBookingValue ?? NaN);

    const expMatchesExpected = gExp === expectedExp;
    const vendorSumEqualsGlobal = round2(vExp + kExp) === round2(gExp);
    if (!expMatchesExpected) allExpExactMatch = false;
    if (!vendorSumEqualsGlobal) allVendorAdditiveMatch = false;

    globalExpSum = round2(globalExpSum + (Number.isFinite(gExp) ? gExp : 0));
    globalGrossSum = round2(globalGrossSum + (Number.isFinite(gGross) ? gGross : 0));
    vssExpSum = round2(vssExpSum + (Number.isFinite(vExp) ? vExp : 0));
    kumarExpSum = round2(kumarExpSum + (Number.isFinite(kExp) ? kExp : 0));
    vssGrossSum = round2(vssGrossSum + (Number.isFinite(vGross) ? vGross : 0));
    kumarGrossSum = round2(kumarGrossSum + (Number.isFinite(kGross) ? kGross : 0));

    dailyRows.push({
      date: d,
      expectedExpenditure: expectedExp,
      global: { status: gRes.status, ...gRes.data },
      vssMobility: { status: vRes.status, ...vRes.data },
      kumarMobility: { status: kRes.status, ...kRes.data },
      expMatchesExpected,
      vendorExpSum: round2(vExp + kExp),
      vendorSumEqualsGlobal,
    });
  }

  const globalProfitSum = round2(globalGrossSum - globalExpSum);

  report.endpoints.financialDaily = {
    datesTested: BATCH_DATES.length,
    totalCalls: BATCH_DATES.length * 3,
    allHttp200: allDailyHttp200,
    globalExpenditureSum: globalExpSum,
    globalGrossBookingValueSum: globalGrossSum,
    globalNetProfitSum: globalProfitSum,
    vssMobilityExpenditureSum: vssExpSum,
    vssMobilityGrossBookingValueSum: vssGrossSum,
    kumarMobilityExpenditureSum: kumarExpSum,
    kumarMobilityGrossBookingValueSum: kumarGrossSum,
    allExpExactMatch,
    allVendorAdditiveMatch,
    dailyRows,
  };
  recordCheck('GET /admin/reports/financial-daily all 30 calls HTTP 200', allDailyHttp200, {
    totalCalls: 30,
  });
  recordCheck('GET /admin/reports/financial-daily global expenditure matches [20000..19200] & sums to 764900', allExpExactMatch && globalExpSum === 764900, {
    globalExpSum,
    actualSeries: dailyRows.map((r) => r.global.expenditure),
    expectedSeries: EXPECTED_DAILY_EXPENDITURE,
  });
  recordCheck('GET /admin/reports/financial-daily gross revenue === 845450 & net profit === 80550', globalGrossSum === 845450 && globalProfitSum === 80550, {
    globalGrossSum,
    globalExpSum,
    globalProfitSum,
  });
  recordCheck('GET /admin/reports/financial-daily VSS Mobility + Kumar Mobility === Global every day', allVendorAdditiveMatch, {
    mismatches: dailyRows.filter((r) => !r.vendorSumEqualsGlobal).map((r) => ({
      date: r.date,
      vss: r.vssMobility.expenditure,
      kumar: r.kumarMobility.expenditure,
      global: r.global.expenditure,
    })),
  });

  // 6. Vendors Intelligence & Fulfillment (fetched before settlement trip sampling so we know vendor driver IDs from live API)
  console.log('6. Checking VSS Mobility & Kumar Mobility intelligence & fulfillment...');
  const [vssIntel, vssFul, kumarIntel, kumarFul] = await Promise.all([
    apiFetch(`/admin/vendors/${VSS_VENDOR_ID}/intelligence`, { token }),
    apiFetch(`/admin/vendors/${VSS_VENDOR_ID}/fulfillment`, { token }),
    apiFetch(`/admin/vendors/${KUMAR_VENDOR_ID}/intelligence`, { token }),
    apiFetch(`/admin/vendors/${KUMAR_VENDOR_ID}/fulfillment`, { token }),
  ]);

  const extractVendorDriverIds = (fulData) => {
    const ids = new Set();
    for (const req of fulData?.requirements || []) {
      for (const drv of req?.drivers || []) {
        if (drv?.driverId) ids.add(drv.driverId);
      }
    }
    return ids;
  };
  const vssDriverIds = extractVendorDriverIds(vssFul.data);
  const kumarDriverIds = extractVendorDriverIds(kumarFul.data);

  report.endpoints.vendors = {
    vssMobility: {
      intelligence: {
        status: vssIntel.status,
        elapsedMs: vssIntel.elapsedMs,
        data: sanitizeValue(vssIntel.data),
      },
      fulfillment: {
        status: vssFul.status,
        elapsedMs: vssFul.elapsedMs,
        summary: sanitizeValue(vssFul.data?.summary ?? null),
        requirementsCount: Array.isArray(vssFul.data?.requirements) ? vssFul.data.requirements.length : null,
        uniqueDriverCount: vssDriverIds.size,
      },
    },
    kumarMobility: {
      intelligence: {
        status: kumarIntel.status,
        elapsedMs: kumarIntel.elapsedMs,
        data: sanitizeValue(kumarIntel.data),
      },
      fulfillment: {
        status: kumarFul.status,
        elapsedMs: kumarFul.elapsedMs,
        summary: sanitizeValue(kumarFul.data?.summary ?? null),
        requirementsCount: Array.isArray(kumarFul.data?.requirements) ? kumarFul.data.requirements.length : null,
        uniqueDriverCount: kumarDriverIds.size,
      },
    },
  };
  for (const [name, res] of [
    ['VSS Mobility intelligence', vssIntel],
    ['VSS Mobility fulfillment', vssFul],
    ['Kumar Mobility intelligence', kumarIntel],
    ['Kumar Mobility fulfillment', kumarFul],
  ]) {
    recordCheck(`GET ${name} HTTP 200`, res.status === 200, { status: res.status });
  }

  // 7. Settlements & /settlements/:id/trips
  console.log('7. Checking GET /settlements?status=SETTLED and /settlements/:id/trips...');
  const settRes = await apiFetch('/settlements?status=SETTLED', { token });
  const allSettled = Array.isArray(settRes.data) ? settRes.data : [];
  const pay180Setts = allSettled.filter((s) => String(s.transactionRef || '').startsWith('180UTR'));
  const pay180Sum = round2(pay180Setts.reduce((acc, s) => acc + Number(s.amount || 0), 0));

  // Count settlements per driver among 180UTR% so we can inspect earliest/single vs multi
  const settsByDriver = new Map();
  for (const s of pay180Setts) {
    if (!settsByDriver.has(s.driverId)) settsByDriver.set(s.driverId, []);
    settsByDriver.get(s.driverId).push(s);
  }
  for (const list of settsByDriver.values()) {
    list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  }

  // Pick 1 VSS Mobility settlement, 1 Kumar Mobility settlement, 1 Sai Santosh settlement
  // Prefer a driver with 1 settlement (or earliest settlement) so completedAt <= createdAt matches exact settlement amount
  const pickForVendor = (vendorDriverSet, vendorId) => {
    const candidates = pay180Setts.filter(
      (s) => vendorDriverSet.has(s.driverId) || bundleDriverVendorMap.get(s.driverId) === vendorId,
    );
    const singleSett = candidates.find((s) => (settsByDriver.get(s.driverId)?.length || 0) === 1);
    if (singleSett) return singleSett;
    const first = candidates[0];
    return first ? settsByDriver.get(first.driverId)[0] : null;
  };

  const vssSample = pickForVendor(vssDriverIds, VSS_VENDOR_ID);
  const kumarSample = pickForVendor(kumarDriverIds, KUMAR_VENDOR_ID);
  const saiSetts = settsByDriver.get(SAI_DRIVER_ID) || [];
  const saiSample = saiSetts[0] || null;

  const settlementTripTests = [];
  for (const [label, s] of [
    ['VSS Mobility', vssSample],
    ['Kumar Mobility', kumarSample],
    ['Sai Santosh', saiSample],
  ]) {
    if (!s) {
      settlementTripTests.push({ label, error: 'No matching settlement found' });
      recordCheck(`GET /settlements/:id/trips (${label})`, false, { reason: 'No settlement found' });
      continue;
    }
    const tRes = await apiFetch(`/settlements/${s.id}/trips`, { token });
    const tripsArr = Array.isArray(tRes.data?.trips) ? tRes.data.trips : [];
    const tripsSum = round2(tripsArr.reduce((acc, t) => acc + Number(t.totalEarning ?? t.baseFare ?? 0), 0));
    const driverSettCount = (settsByDriver.get(s.driverId) || []).length;
    const exactMatch = tRes.status === 200 && tripsArr.length > 0 && tripsSum === round2(Number(s.amount));
    settlementTripTests.push({
      label,
      settlementId: s.id,
      transactionRef: s.transactionRef,
      driverId: s.driverId,
      driverName: s.driverName || null,
      driver180PaySettlementCount: driverSettCount,
      settlementAmount: Number(s.amount),
      httpStatus: tRes.status,
      elapsedMs: tRes.elapsedMs,
      returnedTripCount: tripsArr.length,
      returnedTripsSum: tripsSum,
      exactMatch,
      sampleTrips: tripsArr.slice(0, 3).map((t) => ({
        id: t.id,
        orderId: t.orderId,
        completedAt: t.completedAt,
        baseFare: t.baseFare,
        totalEarning: t.totalEarning,
      })),
    });
    recordCheck(`GET /settlements/:id/trips (${label}: ${s.transactionRef})`, exactMatch, {
      status: tRes.status,
      tripCount: tripsArr.length,
      tripsSum,
      settlementAmount: Number(s.amount),
      driver180PaySettlementCount: driverSettCount,
    });
  }

  report.endpoints.settlements = {
    status: settRes.status,
    elapsedMs: settRes.elapsedMs,
    totalSettledReturned: allSettled.length,
    pay180Count: pay180Setts.length,
    pay180Sum,
    hasAnchorUtr180UTR26111381203352: pay180Setts.some((s) => s.transactionRef === '180UTR26111381203352'),
    saiSantoshSettlementCount: saiSetts.length,
    saiSantoshSettlements: saiSetts.map((s) => ({
      id: s.id,
      transactionRef: s.transactionRef,
      amount: s.amount,
      processedAt: s.processedAt,
    })),
    settlementTripTests,
  };
  recordCheck('GET /settlements?status=SETTLED HTTP 200 & 219 180UTR% summing to 764900', settRes.status === 200 && pay180Setts.length === 219 && pay180Sum === 764900, {
    status: settRes.status,
    pay180Count: pay180Setts.length,
    pay180Sum,
  });

  // 8. Drivers: Sai Santosh + Ramanolla Nagaraju
  console.log('8. Checking Sai Santosh & Ramanolla Nagaraju driver endpoints...');
  const [saiDet, saiAna, saiTrp, ramSearch] = await Promise.all([
    apiFetch(`/admin/drivers/${SAI_DRIVER_ID}?startDate=2026-11-13&endDate=2026-11-26`, { token }),
    apiFetch(`/admin/drivers/${SAI_DRIVER_ID}/analytics?granularity=day&startDate=2026-11-13&endDate=2026-11-26`, {
      token,
    }),
    apiFetch(`/admin/drivers/${SAI_DRIVER_ID}/trips?startDate=2026-11-13&endDate=2026-11-26`, { token }),
    apiFetch('/admin/drivers?search=Ramanolla', { token }),
  ]);

  const ramDrivers = Array.isArray(ramSearch.data?.drivers)
    ? ramSearch.data.drivers
    : Array.isArray(ramSearch.data?.items)
      ? ramSearch.data.items
      : Array.isArray(ramSearch.data)
        ? ramSearch.data
        : [];
  const ramanolla = ramDrivers.find((d) => String(d.fullName || '').toLowerCase().includes('ramanolla')) || ramDrivers[0] || null;

  let ramDet = null;
  let ramAna = null;
  let ramTrp = null;
  if (ramanolla?.id) {
    [ramDet, ramAna, ramTrp] = await Promise.all([
      apiFetch(`/admin/drivers/${ramanolla.id}?startDate=2026-11-13&endDate=2026-11-26`, { token }),
      apiFetch(`/admin/drivers/${ramanolla.id}/analytics?granularity=day&startDate=2026-11-13&endDate=2026-11-26`, {
        token,
      }),
      apiFetch(`/admin/drivers/${ramanolla.id}/trips?startDate=2026-11-13&endDate=2026-11-26`, { token }),
    ]);
  }

  report.endpoints.drivers = {
    saiSantosh: {
      details: {
        status: saiDet.status,
        elapsedMs: saiDet.elapsedMs,
        id: saiDet.data?.id,
        fullName: saiDet.data?.fullName,
        kycStatus: saiDet.data?.kycStatus,
        vehiclePlate: saiDet.data?.vehiclePlate,
        kpiSummary: saiDet.data?.kpiSummary ?? null,
        walletBalance: saiDet.data?.walletBalance ?? null,
        totalTrips: saiDet.data?.totalTrips ?? null,
        vehiclesCount: saiDet.data?.vehicles?.length ?? null,
        rawKeys: saiDet.data && typeof saiDet.data === 'object' ? Object.keys(saiDet.data) : [],
      },
      analytics: {
        status: saiAna.status,
        elapsedMs: saiAna.elapsedMs,
        data: sanitizeValue(saiAna.data),
      },
      trips: {
        status: saiTrp.status,
        elapsedMs: saiTrp.elapsedMs,
        topLevelKeys: saiTrp.data && typeof saiTrp.data === 'object' ? Object.keys(saiTrp.data) : [],
        total: saiTrp.data?.total ?? saiTrp.data?.pagination?.total ?? saiTrp.data?.summary?.total ?? null,
        summary: sanitizeValue(saiTrp.data?.summary ?? null),
        tripsCount: Array.isArray(saiTrp.data?.trips)
          ? saiTrp.data.trips.length
          : Array.isArray(saiTrp.data?.items)
            ? saiTrp.data.items.length
            : Array.isArray(saiTrp.data)
              ? saiTrp.data.length
              : null,
        rawPreview: sanitizeValue(saiTrp.data),
      },
    },
    ramanollaSearch: {
      status: ramSearch.status,
      elapsedMs: ramSearch.elapsedMs,
      matchedCount: ramDrivers.length,
      selectedId: ramanolla?.id || null,
      selectedName: ramanolla?.fullName || null,
    },
    ramanolla: ramanolla?.id
      ? {
          details: {
            status: ramDet.status,
            elapsedMs: ramDet.elapsedMs,
            id: ramDet.data?.id,
            fullName: ramDet.data?.fullName,
            kycStatus: ramDet.data?.kycStatus,
            kpiSummary: ramDet.data?.kpiSummary ?? null,
            walletBalance: ramDet.data?.walletBalance ?? null,
            totalTrips: ramDet.data?.totalTrips ?? null,
          },
          analytics: {
            status: ramAna.status,
            elapsedMs: ramAna.elapsedMs,
            data: sanitizeValue(ramAna.data),
          },
          trips: {
            status: ramTrp.status,
            elapsedMs: ramTrp.elapsedMs,
            topLevelKeys: ramTrp.data && typeof ramTrp.data === 'object' ? Object.keys(ramTrp.data) : [],
            total: ramTrp.data?.total ?? ramTrp.data?.pagination?.total ?? ramTrp.data?.summary?.total ?? null,
            summary: sanitizeValue(ramTrp.data?.summary ?? null),
            tripsCount: Array.isArray(ramTrp.data?.trips)
              ? ramTrp.data.trips.length
              : Array.isArray(ramTrp.data?.items)
                ? ramTrp.data.items.length
                : Array.isArray(ramTrp.data)
                  ? ramTrp.data.length
                  : null,
            rawPreview: sanitizeValue(ramTrp.data),
          },
        }
      : null,
  };

  for (const [label, res] of [
    ['Sai Santosh details', saiDet],
    ['Sai Santosh analytics', saiAna],
    ['Sai Santosh trips', saiTrp],
    ['Ramanolla search', ramSearch],
    ['Ramanolla details', ramDet],
    ['Ramanolla analytics', ramAna],
    ['Ramanolla trips', ramTrp],
  ]) {
    recordCheck(`GET ${label} HTTP 200`, Boolean(res && res.status === 200), { status: res?.status ?? null });
  }

  // 9. Requirements Overview
  console.log('9. Checking GET /admin/requirements/overview...');
  const [reqPartial, reqNoDrv] = await Promise.all([
    apiFetch('/admin/requirements/overview?status=PARTIALLY_FULFILLED&limit=20', { token }),
    apiFetch('/admin/requirements/overview?status=NO_DRIVER_AVAILABLE&limit=20', { token }),
  ]);

  const extractReqs = (d) =>
    Array.isArray(d?.requirements) ? d.requirements : Array.isArray(d?.items) ? d.items : Array.isArray(d) ? d : [];

  report.endpoints.requirementsOverview = {
    partiallyFulfilled: {
      status: reqPartial.status,
      elapsedMs: reqPartial.elapsedMs,
      total: reqPartial.data?.total ?? reqPartial.data?.pagination?.total ?? null,
      summary: sanitizeValue(reqPartial.data?.summary ?? reqPartial.data?.counts ?? null),
      returnedCount: extractReqs(reqPartial.data).length,
      sample: sanitizeValue(extractReqs(reqPartial.data).slice(0, 3)),
    },
    noDriverAvailable: {
      status: reqNoDrv.status,
      elapsedMs: reqNoDrv.elapsedMs,
      total: reqNoDrv.data?.total ?? reqNoDrv.data?.pagination?.total ?? null,
      summary: sanitizeValue(reqNoDrv.data?.summary ?? reqNoDrv.data?.counts ?? null),
      returnedCount: extractReqs(reqNoDrv.data).length,
      sample: sanitizeValue(extractReqs(reqNoDrv.data).slice(0, 3)),
    },
  };
  recordCheck('GET /admin/requirements/overview PARTIALLY_FULFILLED HTTP 200', reqPartial.status === 200, {
    status: reqPartial.status,
    total: report.endpoints.requirementsOverview.partiallyFulfilled.total,
  });
  recordCheck('GET /admin/requirements/overview NO_DRIVER_AVAILABLE HTTP 200', reqNoDrv.status === 200, {
    status: reqNoDrv.status,
    total: report.endpoints.requirementsOverview.noDriverAvailable.total,
  });

  // 10. Trips Lifecycle
  console.log('10. Checking GET /admin/trips/lifecycle...');
  const tripsLife = await apiFetch(
    '/admin/trips/lifecycle?status=COMPLETED&fromDate=2026-11-13&toDate=2026-11-26&limit=20',
    { token },
  );
  const lifeTrips = Array.isArray(tripsLife.data?.trips)
    ? tripsLife.data.trips
    : Array.isArray(tripsLife.data?.items)
      ? tripsLife.data.items
      : Array.isArray(tripsLife.data)
        ? tripsLife.data
        : [];
  report.endpoints.tripsLifecycle = {
    status: tripsLife.status,
    elapsedMs: tripsLife.elapsedMs,
    topLevelKeys: tripsLife.data && typeof tripsLife.data === 'object' ? Object.keys(tripsLife.data) : [],
    total: tripsLife.data?.total ?? tripsLife.data?.pagination?.total ?? null,
    summary: sanitizeValue(tripsLife.data?.summary ?? null),
    returnedCount: lifeTrips.length,
    sample: sanitizeValue(lifeTrips.slice(0, 3)),
  };
  recordCheck('GET /admin/trips/lifecycle HTTP 200', tripsLife.status === 200, {
    status: tripsLife.status,
    total: report.endpoints.tripsLifecycle.total,
  });

  // 11. Corridors & Frequency Cohorts
  console.log('11. Checking GET /admin/reports/corridors and /admin/reports/frequency-cohorts...');
  const [corridors, cohorts] = await Promise.all([
    apiFetch('/admin/reports/corridors?range=90D', { token }),
    apiFetch('/admin/reports/frequency-cohorts', { token }),
  ]);

  const corridorsArr = Array.isArray(corridors.data)
    ? corridors.data
    : Array.isArray(corridors.data?.corridors)
      ? corridors.data.corridors
      : [];
  report.endpoints.corridors = {
    status: corridors.status,
    elapsedMs: corridors.elapsedMs,
    corridorsCount: corridorsArr.length,
    topCorridors: sanitizeValue(corridorsArr.slice(0, 10)),
  };
  report.endpoints.frequencyCohorts = {
    status: cohorts.status,
    elapsedMs: cohorts.elapsedMs,
    data: sanitizeValue(cohorts.data),
  };
  recordCheck('GET /admin/reports/corridors?range=90D HTTP 200', corridors.status === 200, {
    status: corridors.status,
    corridorsCount: report.endpoints.corridors.corridorsCount,
  });
  recordCheck('GET /admin/reports/frequency-cohorts HTTP 200', cohorts.status === 200, {
    status: cohorts.status,
  });

  // Save sanitized verification JSON
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(sanitizeValue(report), null, 2), 'utf8');
  console.log(`\nSaved sanitized report to: ${OUTPUT_PATH}`);

  // Print concise sanitized summary of all observed figures
  const summarySnapshot = {
    auth: report.auth,
    financeDashboard: report.endpoints.financeDashboard,
    analyticsTrends: {
      status: report.endpoints.analyticsTrends.status,
      range: report.endpoints.analyticsTrends.rawPreview?.range,
      startDate: report.endpoints.analyticsTrends.rawPreview?.startDate,
      endDate: report.endpoints.analyticsTrends.rawPreview?.endDate,
      totals: report.endpoints.analyticsTrends.rawPreview?.totals ?? null,
      bookingStatusDistribution: report.endpoints.analyticsTrends.rawPreview?.bookingStatusDistribution ?? null,
      allRequirementsByStatus: report.endpoints.analyticsTrends.rawPreview?.allRequirementsByStatus ?? null,
    },
    businessDashboard: {
      status: report.endpoints.businessDashboard.status,
      range: report.endpoints.businessDashboard.rawData?.range,
      startDate: report.endpoints.businessDashboard.rawData?.startDate,
      endDate: report.endpoints.businessDashboard.rawData?.endDate,
      overview: report.endpoints.businessDashboard.rawData?.overview ?? null,
      marketplaceHealth: report.endpoints.businessDashboard.rawData?.marketplaceHealth ?? null,
      demandSupply: report.endpoints.businessDashboard.rawData?.demandSupply ?? null,
      bookingPerformance: report.endpoints.businessDashboard.rawData?.bookingPerformance ?? null,
      growthContribution: report.endpoints.businessDashboard.rawData?.growthContribution ?? null,
    },
    financialDailySummary: {
      globalExpenditureSum: report.endpoints.financialDaily.globalExpenditureSum,
      globalGrossBookingValueSum: report.endpoints.financialDaily.globalGrossBookingValueSum,
      globalNetProfitSum: report.endpoints.financialDaily.globalNetProfitSum,
      vssMobilityExpenditureSum: report.endpoints.financialDaily.vssMobilityExpenditureSum,
      vssMobilityGrossBookingValueSum: report.endpoints.financialDaily.vssMobilityGrossBookingValueSum,
      kumarMobilityExpenditureSum: report.endpoints.financialDaily.kumarMobilityExpenditureSum,
      kumarMobilityGrossBookingValueSum: report.endpoints.financialDaily.kumarMobilityGrossBookingValueSum,
      allExpExactMatch: report.endpoints.financialDaily.allExpExactMatch,
      allVendorAdditiveMatch: report.endpoints.financialDaily.allVendorAdditiveMatch,
      rows: report.endpoints.financialDaily.dailyRows.map((r) => ({
        date: r.date,
        globalExp: r.global.expenditure,
        globalGross: r.global.grossBookingValue,
        globalPayoutCnt: r.global.settledPayoutCount,
        vssExp: r.vssMobility.expenditure,
        vssGross: r.vssMobility.grossBookingValue,
        kumarExp: r.kumarMobility.expenditure,
        kumarGross: r.kumarMobility.grossBookingValue,
        sumMatch: r.vendorSumEqualsGlobal,
      })),
    },
    settlements: report.endpoints.settlements,
    vendors: {
      vssMobility: {
        intelStatus: report.endpoints.vendors.vssMobility.intelligence.status,
        vendor: report.endpoints.vendors.vssMobility.intelligence.data?.vendor,
        cadence: report.endpoints.vendors.vssMobility.intelligence.data?.cadence,
        fulStatus: report.endpoints.vendors.vssMobility.fulfillment.status,
        fulSummary: report.endpoints.vendors.vssMobility.fulfillment.summary,
        fulReqCount: report.endpoints.vendors.vssMobility.fulfillment.requirementsCount,
        fulDriverCount: report.endpoints.vendors.vssMobility.fulfillment.uniqueDriverCount,
      },
      kumarMobility: {
        intelStatus: report.endpoints.vendors.kumarMobility.intelligence.status,
        vendor: report.endpoints.vendors.kumarMobility.intelligence.data?.vendor,
        cadence: report.endpoints.vendors.kumarMobility.intelligence.data?.cadence,
        fulStatus: report.endpoints.vendors.kumarMobility.fulfillment.status,
        fulSummary: report.endpoints.vendors.kumarMobility.fulfillment.summary,
        fulReqCount: report.endpoints.vendors.kumarMobility.fulfillment.requirementsCount,
        fulDriverCount: report.endpoints.vendors.kumarMobility.fulfillment.uniqueDriverCount,
      },
    },
    drivers: {
      saiSantosh: {
        details: {
          status: report.endpoints.drivers.saiSantosh.details.status,
          id: report.endpoints.drivers.saiSantosh.details.id,
          fullName: report.endpoints.drivers.saiSantosh.details.fullName,
          vehiclePlate: report.endpoints.drivers.saiSantosh.details.vehiclePlate,
          walletBalance: report.endpoints.drivers.saiSantosh.details.walletBalance,
          totalTrips: report.endpoints.drivers.saiSantosh.details.totalTrips,
          kpiSummary: report.endpoints.drivers.saiSantosh.details.kpiSummary,
        },
        analyticsTotals: report.endpoints.drivers.saiSantosh.analytics.data?.totals ?? null,
        tripsKeys: report.endpoints.drivers.saiSantosh.trips.topLevelKeys,
        tripsSummary: report.endpoints.drivers.saiSantosh.trips.summary,
        tripsTotal: report.endpoints.drivers.saiSantosh.trips.total,
        tripsCount: report.endpoints.drivers.saiSantosh.trips.tripsCount,
        tripsPreview: report.endpoints.drivers.saiSantosh.trips.rawPreview,
      },
      ramanollaSearch: report.endpoints.drivers.ramanollaSearch,
      ramanolla: report.endpoints.drivers.ramanolla
        ? {
            details: report.endpoints.drivers.ramanolla.details,
            analyticsTotals: report.endpoints.drivers.ramanolla.analytics.data?.totals ?? null,
            tripsKeys: report.endpoints.drivers.ramanolla.trips.topLevelKeys,
            tripsSummary: report.endpoints.drivers.ramanolla.trips.summary,
            tripsTotal: report.endpoints.drivers.ramanolla.trips.total,
            tripsCount: report.endpoints.drivers.ramanolla.trips.tripsCount,
          }
        : null,
    },
    requirementsOverview: {
      partiallyFulfilled: {
        status: report.endpoints.requirementsOverview.partiallyFulfilled.status,
        total: report.endpoints.requirementsOverview.partiallyFulfilled.total,
        returnedCount: report.endpoints.requirementsOverview.partiallyFulfilled.returnedCount,
      },
      noDriverAvailable: {
        status: report.endpoints.requirementsOverview.noDriverAvailable.status,
        total: report.endpoints.requirementsOverview.noDriverAvailable.total,
        returnedCount: report.endpoints.requirementsOverview.noDriverAvailable.returnedCount,
      },
    },
    tripsLifecycle: {
      status: report.endpoints.tripsLifecycle.status,
      total: report.endpoints.tripsLifecycle.total,
      returnedCount: report.endpoints.tripsLifecycle.returnedCount,
    },
    corridors: {
      status: report.endpoints.corridors.status,
      corridorsCount: report.endpoints.corridors.corridorsCount,
      topCorridors: report.endpoints.corridors.topCorridors.slice(0, 5),
    },
    frequencyCohorts: {
      status: report.endpoints.frequencyCohorts.status,
      summary: report.endpoints.frequencyCohorts.data?.summary ?? null,
      accountsCount: Array.isArray(report.endpoints.frequencyCohorts.data?.accounts)
        ? report.endpoints.frequencyCohorts.data.accounts.length
        : null,
      accountsPreview: Array.isArray(report.endpoints.frequencyCohorts.data?.accounts)
        ? report.endpoints.frequencyCohorts.data.accounts.map((a) => ({
            id: a.id,
            name: a.name,
            type: a.type,
            segment: a.segment,
            bookings30d: a.bookings30d,
            bookings90d: a.bookings90d,
          }))
        : null,
    },
  };
  console.log('\n=== SANITIZED OBSERVED FIGURES ===');
  console.log(JSON.stringify(sanitizeValue(summarySnapshot), null, 2));

  console.log(`\nChecks run: ${report.checks.length}, Failures: ${failures.length}, Warnings: ${warnings.length}`);
  for (const c of report.checks) {
    console.log(`  [${c.passed ? 'PASS' : 'FAIL'}] ${c.name}`);
  }
  if (failures.length > 0) {
    console.error('\nFailure details:');
    for (const f of failures) console.error(' -', f);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal error:', err?.message || err);
  process.exit(1);
});
