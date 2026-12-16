#!/usr/bin/env node
/**
 * 180 Pay (13 Nov – 26 Nov 2026) Idempotent Database Seeder & Invariant Verifier
 *
 * Modes:
 *   --dry-run (default) : Validates every math, timestamp, FK, unique, and double-entry invariant
 *                         against seed_bundle.json without touching Postgres.
 *   --apply             : Runs all validations, then idempotently inserts into Postgres inside a
 *                         single Prisma transaction (skips if 180UTR26111381203352 already exists
 *                         unless --force is passed). Never deletes pre-existing production data.
 *   --force             : With --apply, removes only previously seeded 180Pay records (180* / 9221f9fc*)
 *                         before re-applying cleanly.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const DEFAULT_BUNDLE_PATH =
  'C:\\Users\\saavi\\.gemini\\antigravity\\brain\\0c87598c-5124-40e9-b073-3f7abf10fb44\\scratch\\seed_bundle.json';

function parseArgs(argv) {
  const args = {
    apply: false,
    dryRun: true,
    force: false,
    bundlePath: DEFAULT_BUNDLE_PATH,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') {
      args.apply = true;
      args.dryRun = false;
    } else if (a === '--dry-run') {
      args.apply = false;
      args.dryRun = true;
    } else if (a === '--force') {
      args.force = true;
    } else if (a === '--bundle' && argv[i + 1]) {
      args.bundlePath = argv[++i];
    }
  }
  return args;
}

function toIstDateKey(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function chunk(arr, size = 500) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

function validateBundle(bundle) {
  const { meta, tables } = bundle;
  const {
    users,
    vendorsCreate = [],
    driversCreate,
    driverUpdates,
    vehicles,
    requirements,
    tripQuotes,
    tripPricingSnapshots,
    dispatchWaves,
    offers,
    assignments,
    trips,
    tripEvents,
    reviews,
    payments,
    refunds,
    settlements,
    ledgerEntries,
  } = tables;

  // 1. Driver count, Vendors (VSS Mobility & Kumar Mobility) & Sai Santosh checks
  assert.equal(meta.driverMeta.length, 89, 'Expected exactly 89 unique drivers');
  assert.equal(users.length, 3, 'Expected exactly 3 new Users (2 Vendors + Sai Santosh)');
  assert.equal(vendorsCreate.length, 2, 'Expected exactly 2 Vendors (VSS Mobility & Kumar Mobility)');
  assert.equal(driversCreate.length, 1, 'Expected exactly 1 new Driver (Sai Santosh)');
  assert.equal(driverUpdates.length, 88, 'Expected exactly 88 existing driver updates');
  assert.equal(vehicles.length, 1, 'Expected exactly 1 new Vehicle (Sai Santosh TG23456)');
  assert.equal(driversCreate[0].id, '9221f9fc-0000-4000-8000-000000000001');
  assert.equal(vehicles[0].registrationNumber, 'TG23456');

  const driverMetaMap = new Map(meta.driverMeta.map((d) => [d.driverId, d]));
  for (const dm of meta.driverMeta) {
    assert.ok(
      dm.vendorKey === 'VSS_MOBILITY' || dm.vendorKey === 'KUMAR_MOBILITY',
      `Unexpected vendorKey ${dm.vendorKey} on driver ${dm.driverId}`,
    );
  }

  // 2. Settlements count, UTR uniqueness, exact total ₹764,900, and 10 daily batches
  assert.equal(settlements.length, 219, 'Expected exactly 219 settlements');
  const utrSet = new Set(settlements.map((s) => s.transactionRef));
  assert.equal(utrSet.size, 219, 'Duplicate UTRs detected');
  assert.ok(utrSet.has('180UTR26111381203352'), 'Missing anchor UTR 180UTR26111381203352');

  const totalSettlementInr = round2(settlements.reduce((s, x) => s + Number(x.amount), 0));
  assert.equal(totalSettlementInr, 764900, `Settlement sum ${totalSettlementInr} !== 764900`);

  const settByDay = new Map();
  for (const s of settlements) {
    assert.equal(s.status, 'SETTLED');
    const createdMs = new Date(s.createdAt).getTime();
    const procMs = new Date(s.processedAt).getTime();
    assert.equal(procMs - createdMs, 15 * 60 * 1000, `createdAt != processedAt - 15m for ${s.transactionRef}`);
    assert.equal(
      toIstDateKey(s.createdAt),
      toIstDateKey(s.processedAt),
      `Settlement createdAt/processedAt IST date mismatch for ${s.transactionRef}`,
    );

    const day = toIstDateKey(s.processedAt);
    const cur = settByDay.get(day) || { count: 0, totalInr: 0 };
    cur.count += 1;
    cur.totalInr = round2(cur.totalInr + Number(s.amount));
    settByDay.set(day, cur);
  }

  assert.equal(settByDay.size, 10, 'Expected settlements across exactly 10 IST dates');
  for (const b of meta.expectedBatches) {
    const got = settByDay.get(b.date);
    assert.ok(got, `Missing batch date ${b.date}`);
    assert.equal(got.count, b.count, `Batch count mismatch on ${b.date}: ${got.count} !== ${b.count}`);
    assert.equal(got.totalInr, b.totalInr, `Batch total mismatch on ${b.date}: ${got.totalInr} !== ${b.totalInr}`);
  }

  // 3. Trips, Assignments, Offers, Waves, TripEvents, Reviews
  const totalTripDriverPayInr = round2(trips.reduce((s, t) => s + Number(t.driverRate), 0));
  assert.equal(totalTripDriverPayInr, 764900, `Trip driverRate sum ${totalTripDriverPayInr} !== 764900`);

  const reqMap = new Map(requirements.map((r) => [r.id, r]));
  const offerMap = new Map(offers.map((o) => [o.id, o]));
  const assignMap = new Map(assignments.map((a) => [a.id, a]));
  const snapByTripId = new Map();
  const snapReqIds = new Set();
  const quoteReqIds = new Set();

  for (const q of tripQuotes) {
    assert.ok(reqMap.has(q.requirementId), `TripQuote references missing requirement ${q.requirementId}`);
    assert.ok(!quoteReqIds.has(q.requirementId), `Duplicate TripQuote.requirementId ${q.requirementId}`);
    quoteReqIds.add(q.requirementId);
  }
  assert.equal(quoteReqIds.size, requirements.length, 'Every Requirement must have 1 TripQuote');

  for (const sn of tripPricingSnapshots) {
    assert.ok(sn.tripId, 'TripPricingSnapshot must reference a tripId');
    assert.ok(!snapByTripId.has(sn.tripId), `Duplicate TripPricingSnapshot.tripId ${sn.tripId}`);
    snapByTripId.set(sn.tripId, sn);
    if (sn.requirementId) {
      assert.ok(!snapReqIds.has(sn.requirementId), `Duplicate TripPricingSnapshot.requirementId ${sn.requirementId}`);
      snapReqIds.add(sn.requirementId);
    }
    assert.equal(
      sn.grossSpreadPaise,
      sn.vendorPricePaise - sn.driverPayoutPaise,
      `Bad grossSpreadPaise on snapshot ${sn.id}`,
    );
  }
  assert.equal(tripPricingSnapshots.length, trips.length, 'Every Trip must have 1 TripPricingSnapshot');

  // Check Requirement homogeneity (single vendor, single vehicleType, no duplicate driver, first-trip snapshot rule)
  const tripsByReq = new Map();
  const tripsByDriver = new Map();
  for (const t of trips) {
    assert.equal(t.status, 'COMPLETED');
    const req = reqMap.get(t.requirementId);
    assert.ok(req, `Trip ${t.id} missing requirement`);
    assert.equal(t.vendorId, req.vendorId, `Trip ${t.id} vendor mismatch with Requirement`);
    assert.equal(t.vehicleType, req.vehicleType, `Trip ${t.id} vehicleType mismatch with Requirement`);
    const dm = driverMetaMap.get(t.driverId);
    assert.ok(dm, `Trip ${t.id} unknown driver ${t.driverId}`);
    assert.equal(dm.vendorId, t.vendorId, `Cross-vendor driver overlap on ${t.driverId}`);

    const a = assignMap.get(t.assignmentId);
    assert.ok(a && a.driverId === t.driverId && a.requirementId === t.requirementId);
    const o = offerMap.get(a.offerId);
    assert.ok(o && o.status === 'ACCEPTED' && o.driverId === t.driverId);

    const sn = snapByTripId.get(t.id);
    assert.ok(sn, `Missing snapshot for trip ${t.id}`);
    assert.equal(Number(t.driverRate) * 100, sn.driverPayoutPaise, `Trip ${t.id} driverRate != snapshot`);

    // Timestamp ordering
    const tsOrder = [
      new Date(req.createdAt).getTime(),
      new Date(a.assignedAt).getTime(),
      new Date(t.pickupProximityNotifiedAt).getTime(),
      new Date(t.arrivedAt).getTime(),
      new Date(t.otpVerifiedAt).getTime(),
      new Date(t.startedAt).getTime(),
      new Date(t.dropProximityNotifiedAt).getTime(),
      new Date(t.completedAt).getTime(),
    ];
    for (let i = 1; i < tsOrder.length; i++) {
      assert.ok(tsOrder[i] >= tsOrder[i - 1], `Timestamp inversion at step ${i} for trip ${t.id}`);
    }

    if (!tripsByReq.has(t.requirementId)) tripsByReq.set(t.requirementId, []);
    tripsByReq.get(t.requirementId).push(t);
    if (!tripsByDriver.has(t.driverId)) tripsByDriver.set(t.driverId, []);
    tripsByDriver.get(t.driverId).push(t);
  }

  for (const [reqId, rTrips] of tripsByReq) {
    const req = reqMap.get(reqId);
    assert.equal(rTrips.length, req.assignedQuantity, `assignedQuantity mismatch on ${reqId}`);
    const uniqueDrvs = new Set(rTrips.map((x) => x.driverId));
    assert.equal(uniqueDrvs.size, rTrips.length, `Duplicate driver in multi-cab Requirement ${reqId}`);
    const snapsWithReq = rTrips.filter((x) => snapByTripId.get(x.id).requirementId === reqId);
    assert.equal(snapsWithReq.length, 1, `Multi-cab Requirement ${reqId} must have exactly 1 snapshot with requirementId`);
  }

  // Non-overlapping driver trips + every slip has 2..7 trips summing to slip.payoutInr with completedAt <= settlement.createdAt
  const settsByDriver = new Map();
  for (const s of settlements) {
    if (!settsByDriver.has(s.driverId)) settsByDriver.set(s.driverId, []);
    settsByDriver.get(s.driverId).push(s);
  }
  for (const [driverId, dTrips] of tripsByDriver) {
    dTrips.sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
    for (let i = 1; i < dTrips.length; i++) {
      assert.ok(
        new Date(dTrips[i].startedAt) >= new Date(dTrips[i - 1].completedAt),
        `Overlapping trips for driver ${driverId}`,
      );
    }

    const dSetts = (settsByDriver.get(driverId) || []).sort(
      (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
    );
    let prevSettCreated = -Infinity;
    for (const s of dSetts) {
      const sCreated = new Date(s.createdAt).getTime();
      const windowTrips = dTrips.filter((t) => {
        const c = new Date(t.completedAt).getTime();
        return c > prevSettCreated && c <= sCreated;
      });
      assert.ok(
        windowTrips.length >= 2 && windowTrips.length <= 7,
        `Slip ${s.transactionRef} has ${windowTrips.length} trips (expected 2..7)`,
      );
      const sum = round2(windowTrips.reduce((acc, t) => acc + Number(t.driverRate), 0));
      assert.equal(sum, Number(s.amount), `Slip ${s.transactionRef} trip sum ${sum} !== ${s.amount}`);
      prevSettCreated = sCreated;
    }
    const maxTripComp = Math.max(...dTrips.map((t) => new Date(t.completedAt).getTime()));
    const lastSettCreated = new Date(dSetts[dSetts.length - 1].createdAt).getTime();
    assert.ok(maxTripComp <= lastSettCreated, `Driver ${driverId} has trip after last settlement`);
  }

  // Reviews uniqueness & TripEvents count
  assert.equal(tripEvents.length, trips.length * 3, 'Expected 3 TripEvents per Trip');
  const revPairs = new Set();
  for (const r of reviews) {
    const key = `${r.tripId}|${r.reviewerId}`;
    assert.ok(!revPairs.has(key), `Duplicate Review ${key}`);
    revPairs.add(key);
    assert.ok(r.rating >= 4 && r.rating <= 5);
  }

  // 4. Payments, Refunds, and Double-Entry Ledger Invariants
  const capturedSum = round2(
    payments.filter((p) => p.status === 'CAPTURED').reduce((s, p) => s + Number(p.amount), 0),
  );
  const refundedPaySum = round2(
    payments.filter((p) => p.status === 'REFUNDED').reduce((s, p) => s + Number(p.amount), 0),
  );
  const refundRowsSum = round2(refunds.reduce((s, r) => s + Number(r.amount), 0));
  const snapVendorSum = round2(
    tripPricingSnapshots.reduce((s, sn) => s + sn.vendorPricePaise / 100, 0),
  );
  const snapSpreadSum = round2(
    tripPricingSnapshots.reduce((s, sn) => s + sn.grossSpreadPaise / 100, 0),
  );

  assert.equal(capturedSum, snapVendorSum, `CAPTURED payments ${capturedSum} !== snapshot vendor sum ${snapVendorSum}`);
  assert.equal(snapSpreadSum, 80550, `Net profit / spread ${snapSpreadSum} !== 80550`);
  assert.equal(capturedSum, 845450, `Gross revenue ${capturedSum} !== 845450`);
  assert.equal(refundedPaySum, refundRowsSum, `REFUNDED payments ${refundedPaySum} !== Refund rows ${refundRowsSum}`);

  for (const p of payments) {
    const req = reqMap.get(p.requirementId);
    assert.ok(req, `Payment ${p.id} missing requirement`);
    assert.equal(
      toIstDateKey(p.updatedAt),
      toIstDateKey(req.createdAt),
      `Payment ${p.id} updatedAt IST date mismatch`,
    );
  }

  // Ledger checks
  const driverNet = new Map();
  const vendorNet = new Map();
  let platformSpreadSum = 0;
  let vendorRefundLedgerSum = 0;

  for (const le of ledgerEntries) {
    const amt = Number(le.amount);
    assert.ok(amt > 0, `Non-positive ledger amount ${le.id}`);
    assert.ok(Number(le.balanceAfter) >= 0, `Negative balanceAfter on ${le.id}`);

    if (le.accountType === 'DRIVER') {
      const cur = driverNet.get(le.accountId) || 0;
      driverNet.set(le.accountId, round2(cur + (le.entryType === 'CREDIT' ? amt : -amt)));
    } else if (le.accountType === 'VENDOR') {
      const cur = vendorNet.get(le.accountId) || 0;
      vendorNet.set(le.accountId, round2(cur + (le.entryType === 'CREDIT' ? amt : -amt)));
      if (le.referenceType === 'REQUIREMENT_REFUND' || le.referenceType === 'NO_DRIVER_30M_AUTO_REFUND') {
        vendorRefundLedgerSum = round2(vendorRefundLedgerSum + amt);
      }
    } else if (le.accountType === 'PLATFORM') {
      assert.equal(le.referenceType, 'DISTANCE_PLATFORM_SPREAD');
      platformSpreadSum = round2(platformSpreadSum + amt);
    } else {
      assert.fail(`Unexpected accountType ${le.accountType}`);
    }
  }

  for (const [drvId, net] of driverNet) {
    assert.equal(net, 0, `Driver ${drvId} ledger net change ${net} !== 0`);
  }
  for (const [vId, net] of vendorNet) {
    assert.equal(net, 0, `Vendor ${vId} ledger net change ${net} !== 0`);
  }
  assert.equal(platformSpreadSum, snapSpreadSum, `PLATFORM spread ${platformSpreadSum} !== ${snapSpreadSum}`);
  assert.equal(vendorRefundLedgerSum, refundedPaySum, `Vendor refund ledger ${vendorRefundLedgerSum} !== ${refundedPaySum}`);

  // 5. Print Detailed Summary Report
  const dailySummary = new Map();
  for (const b of meta.expectedBatches) {
    dailySummary.set(b.date, { payouts: 0, payoutInr: 0, trips: 0, grossRevenueInr: 0, marginInr: 0 });
  }
  for (const s of settlements) {
    const d = toIstDateKey(s.processedAt);
    const row = dailySummary.get(d);
    row.payouts++;
    row.payoutInr = round2(row.payoutInr + Number(s.amount));
  }
  for (const t of trips) {
    const d = toIstDateKey(t.completedAt);
    const sn = snapByTripId.get(t.id);
    const row = dailySummary.get(d);
    row.trips++;
    row.grossRevenueInr = round2(row.grossRevenueInr + sn.vendorPricePaise / 100);
    row.marginInr = round2(row.marginInr + sn.grossSpreadPaise / 100);
  }

  const vendorStats = {};
  for (const v of Object.values(meta.vendors)) {
    const vDrivers = meta.driverMeta.filter((d) => d.vendorId === v.vendorId);
    const vTrips = trips.filter((t) => t.vendorId === v.vendorId);
    const vGross = round2(vTrips.reduce((s, t) => s + snapByTripId.get(t.id).vendorPricePaise / 100, 0));
    const vPayout = round2(vDrivers.reduce((s, d) => s + d.totalInr, 0));
    const vMargin = round2(vGross - vPayout);
    vendorStats[v.name] = {
      drivers: vDrivers.length,
      slips: vDrivers.reduce((s, d) => s + d.slipCount, 0),
      trips: vTrips.length,
      payoutInr: vPayout,
      grossRevenueInr: vGross,
      marginInr: vMargin,
      sharePct: round2((vPayout / totalSettlementInr) * 100),
    };
  }

  const totalReqSlots = requirements.reduce((s, r) => s + r.quantity, 0);
  const totalFulfilledSlots = requirements.reduce((s, r) => s + r.assignedQuantity, 0);
  const unfulfilledSlots = totalReqSlots - totalFulfilledSlots;
  const partialReqs = requirements.filter((r) => r.assignedQuantity > 0 && r.assignedQuantity < r.quantity);
  const zeroReqs = requirements.filter((r) => r.assignedQuantity === 0);

  return {
    counts: {
      users: users.length,
      driversCreate: driversCreate.length,
      driverUpdates: driverUpdates.length,
      vehicles: vehicles.length,
      requirements: requirements.length,
      tripQuotes: tripQuotes.length,
      tripPricingSnapshots: tripPricingSnapshots.length,
      dispatchWaves: dispatchWaves.length,
      offers: offers.length,
      assignments: assignments.length,
      trips: trips.length,
      tripEvents: tripEvents.length,
      reviews: reviews.length,
      payments: payments.length,
      refunds: refunds.length,
      settlements: settlements.length,
      ledgerEntries: ledgerEntries.length,
    },
    financials: {
      totalSettlementInr,
      capturedGrossRevenueInr: capturedSum,
      platformMarginInr: snapSpreadSum,
      marginPct: round2((snapSpreadSum / capturedSum) * 100),
      refundedVolumeInr: refundedPaySum,
    },
    fulfillment: {
      totalRequirements: requirements.length,
      completedRequirements: requirements.filter((r) => r.status === 'COMPLETED').length,
      partialRequirements: partialReqs.length,
      zeroFulfilledRequirements: zeroReqs.length,
      noDriverAvailableReqs: zeroReqs.filter((r) => r.status === 'NO_DRIVER_AVAILABLE').length,
      cancelledZeroReqs: zeroReqs.filter((r) => r.status === 'CANCELLED').length,
      requestedVehicleSlots: totalReqSlots,
      fulfilledVehicleSlots: totalFulfilledSlots,
      unfulfilledVehicleSlots: unfulfilledSlots,
      unfulfilledDemandPct: round2((unfulfilledSlots / totalReqSlots) * 100),
      offerBreakdown: {
        ACCEPTED: offers.filter((o) => o.status === 'ACCEPTED').length,
        DECLINED: offers.filter((o) => o.status === 'DECLINED').length,
        EXPIRED: offers.filter((o) => o.status === 'EXPIRED').length,
        CANCELLED: offers.filter((o) => o.status === 'CANCELLED').length,
      },
    },
    vendorStats,
    dailySummary: Object.fromEntries(dailySummary),
  };
}

function loadEnv() {
  const require = createRequire(import.meta.url);
  const dotenv = require(path.join(REPO_ROOT, 'node_modules', 'dotenv'));
  const rootEnv = path.join(REPO_ROOT, '.env');
  const apiEnv = path.join(REPO_ROOT, 'apps', 'api', '.env');
  if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
  else if (fs.existsSync(apiEnv)) dotenv.config({ path: apiEnv });
}

async function applyBundle(bundle, force) {
  loadEnv();
  const require = createRequire(import.meta.url);
  const { PrismaClient } = require(path.join(REPO_ROOT, 'node_modules', '@prisma', 'client'));
  const prisma = new PrismaClient();

  try {
    const anchor = await prisma.settlement.findFirst({
      where: { transactionRef: '180UTR26111381203352' },
      select: { id: true },
    });

    if (anchor && !force) {
      console.log('180Pay reconciliation data already exists (180UTR26111381203352 found). Skipping (--force not set).');
      return;
    }

    const { tables, meta } = bundle;
    const existingDriverIds = tables.driverUpdates.map((u) => u.driverId);

    const existingDrivers = await prisma.driver.findMany({
      where: { id: { in: existingDriverIds } },
      select: { id: true, userId: true, kycDocuments: true, totalTrips: true },
    });
    assert.equal(
      existingDrivers.length,
      88,
      `Expected 88 existing drivers in DB, found ${existingDrivers.length}`,
    );
    const existingById = new Map(existingDrivers.map((d) => [d.id, d]));

    // Ensure any pre-existing target vendors don't conflict unexpectedly (new vendors created inside transaction below)
    for (const v of Object.values(meta.vendors)) {
      assert.ok(
        v.organizationName === 'VSS Mobility' || v.organizationName === 'Kumar Mobility',
        `Unexpected vendor ${v.organizationName}`,
      );
    }

    await prisma.$transaction(
      async (tx) => {
        if (anchor && force) {
          console.log('--force enabled: removing ALL previously seeded 180Pay records...');
          const vendorIds = (tables.vendorsCreate || []).map((v) => v.id);
          const prevReqs = await tx.requirement.findMany({
            where: { OR: [{ batchId: { startsWith: '180_bat_' } }, { vendorId: { in: vendorIds } }] },
            select: { id: true },
          });
          const prevReqIds = prevReqs.map((r) => r.id);
          const prevSetts = await tx.settlement.findMany({
            where: { transactionRef: { startsWith: '180UTR' } },
            select: { id: true },
          });
          const prevSettIds = prevSetts.map((s) => s.id);
          const prevTripsRows = await tx.trip.findMany({
            where: { OR: [{ vendorId: { in: vendorIds } }, { requirementId: { in: prevReqIds } }] },
            select: { id: true, driverId: true },
          });
          const prevTripIds = prevTripsRows.map((t) => t.id);

          // Decrement totalTrips by previously seeded trip count per driver
          const prevCountByDriver = new Map();
          for (const t of prevTripsRows) {
            prevCountByDriver.set(t.driverId, (prevCountByDriver.get(t.driverId) || 0) + 1);
          }
          for (const [driverId, count] of prevCountByDriver) {
            await tx.driver.update({
              where: { id: driverId },
              data: { totalTrips: { decrement: count } },
            });
          }

          await tx.ledgerEntry.deleteMany({
            where: {
              OR: [
                { referenceId: { in: [...prevReqIds, ...prevTripIds, ...prevSettIds] } },
                { referenceId: { startsWith: '180_topup_' } },
                { accountId: { in: vendorIds } },
              ],
            },
          });
          await tx.settlement.deleteMany({ where: { id: { in: prevSettIds } } });
          await tx.refund.deleteMany({ where: { requirementId: { in: prevReqIds } } });
          await tx.payment.deleteMany({ where: { requirementId: { in: prevReqIds } } });
          await tx.review.deleteMany({ where: { tripId: { in: prevTripIds } } });
          await tx.tripEvent.deleteMany({ where: { tripId: { in: prevTripIds } } });
          await tx.tripPricingSnapshot.deleteMany({ where: { tripId: { in: prevTripIds } } });
          await tx.trip.deleteMany({ where: { id: { in: prevTripIds } } });
          await tx.assignment.deleteMany({ where: { requirementId: { in: prevReqIds } } });
          await tx.offer.deleteMany({ where: { requirementId: { in: prevReqIds } } });
          await tx.dispatchWave.deleteMany({ where: { requirementId: { in: prevReqIds } } });
          await tx.tripQuote.deleteMany({ where: { requirementId: { in: prevReqIds } } });
          await tx.requirement.deleteMany({ where: { id: { in: prevReqIds } } });
        }

        // 1. Seed Vendor Users + Vendors (VSS Mobility & Kumar Mobility) + Sai Santosh User + Driver + Vehicle
        for (const u of tables.users) {
          await tx.user.upsert({
            where: { id: u.id },
            update: { fullName: u.fullName },
            create: u,
          });
        }
        for (const v of tables.vendorsCreate || []) {
          await tx.vendor.upsert({
            where: { id: v.id },
            update: {
              organizationName: v.organizationName,
              fullName: v.fullName,
              phone: v.phone,
              gstNumber: v.gstNumber,
              address: v.address,
              verificationStatus: v.verificationStatus,
            },
            create: v,
          });
        }
        const saiDriver = tables.driversCreate[0];
        await tx.driver.upsert({
          where: { id: saiDriver.id },
          update: {},
          create: saiDriver,
        });
        const saiVehicle = tables.vehicles[0];
        await tx.vehicle.upsert({
          where: { id: saiVehicle.id },
          update: {},
          create: saiVehicle,
        });

        // 2. Safely merge kycDocuments + increment totalTrips on all 89 drivers
        const saiTripsCount = tables.trips.filter((t) => t.driverId === saiDriver.id).length;
        await tx.driver.update({
          where: { id: saiDriver.id },
          data: { totalTrips: { increment: saiTripsCount } },
        });

        for (const u of tables.driverUpdates) {
          const cur = existingById.get(u.driverId);
          const mergedKyc = {
            ...(cur?.kycDocuments && typeof cur.kycDocuments === 'object' ? cur.kycDocuments : {}),
            ...u.bankPatch,
          };
          await tx.driver.update({
            where: { id: u.driverId },
            data: {
              kycDocuments: mergedKyc,
              totalTrips: { increment: u.tripCount },
            },
          });
        }

        // 3. Topological batched inserts
        for (const batch of chunk(tables.requirements)) {
          await tx.requirement.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.tripQuotes)) {
          await tx.tripQuote.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.dispatchWaves)) {
          await tx.dispatchWave.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.offers)) {
          await tx.offer.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.assignments)) {
          await tx.assignment.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.trips)) {
          await tx.trip.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.tripPricingSnapshots)) {
          await tx.tripPricingSnapshot.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.tripEvents)) {
          await tx.tripEvent.createMany({ data: batch, skipDuplicates: true });
        }

        // Populate revieweeId for existing 88 drivers from DB
        const resolvedReviews = tables.reviews.map((r) => ({
          ...r,
          revieweeId: r.revieweeId || existingById.get(r.driverId)?.userId,
        }));
        for (const r of resolvedReviews) {
          assert.ok(r.revieweeId, `Could not resolve revieweeId for driver ${r.driverId}`);
        }
        for (const batch of chunk(resolvedReviews)) {
          await tx.review.createMany({ data: batch, skipDuplicates: true });
        }

        for (const batch of chunk(tables.payments)) {
          await tx.payment.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.refunds)) {
          await tx.refund.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.settlements)) {
          await tx.settlement.createMany({ data: batch, skipDuplicates: true });
        }
        for (const batch of chunk(tables.ledgerEntries)) {
          await tx.ledgerEntry.createMany({ data: batch, skipDuplicates: true });
        }
      },
      { timeout: 120000, maxWait: 15000 },
    );

    console.log('180Pay reconciliation bundle applied successfully.');
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const args = parseArgs(process.argv);
  if (!fs.existsSync(args.bundlePath)) {
    throw new Error(`Bundle not found at ${args.bundlePath}. Run generate-plan.mjs first.`);
  }
  const bundle = JSON.parse(fs.readFileSync(args.bundlePath, 'utf8'));
  const summary = validateBundle(bundle);

  console.log('\n=== 180 PAY RECONCILIATION INVARIANT CHECK: ALL PASSED (0 ERRORS) ===');
  console.log(JSON.stringify(summary, null, 2));

  if (args.apply) {
    await applyBundle(bundle, args.force);
  } else {
    console.log('\n[DRY-RUN] No database writes performed.');
  }
}

main().catch((err) => {
  console.error('\n[FAILED]', err);
  process.exit(1);
});
