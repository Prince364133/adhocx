#!/usr/bin/env node
/**
 * Snapshot live seeded 180 Pay reconciliation records from Production PostgreSQL
 * into live_db_export_snapshot.json for Excel report generation.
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
const rootEnv = path.join(REPO_ROOT, '.env');
const apiEnv = path.join(REPO_ROOT, 'apps', 'api', '.env');
if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
else if (fs.existsSync(apiEnv)) dotenv.config({ path: apiEnv });

const { PrismaClient } = require(path.join(REPO_ROOT, 'node_modules', '@prisma', 'client'));

const OUT_PATH =
  'C:\\Users\\saavi\\.gemini\\antigravity\\brain\\0c87598c-5124-40e9-b073-3f7abf10fb44\\scratch\\live_db_export_snapshot.json';

const VENDOR_IDS = [
  '18000001-0000-4000-8000-000000000002', // VSS Mobility
  '18000002-0000-4000-8000-000000000002', // Kumar Mobility
];

async function main() {
  const prisma = new PrismaClient();
  try {
    const settlements = await prisma.settlement.findMany({
      where: { transactionRef: { startsWith: '180UTR' } },
      orderBy: [{ processedAt: 'asc' }, { id: 'asc' }],
      include: {
        driver: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            vehiclePlate: true,
            vehicleModel: true,
            vehicleType: true,
            walletBalance: true,
            totalTrips: true,
          },
        },
      },
    });

    const trips = await prisma.trip.findMany({
      where: { vendorId: { in: VENDOR_IDS } },
      orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
      include: {
        pricingSnapshot: true,
        vendor: { select: { id: true, organizationName: true, fullName: true } },
        driver: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            vehiclePlate: true,
            vehicleModel: true,
            vehicleType: true,
          },
        },
        requirement: {
          select: {
            id: true,
            batchId: true,
            quantity: true,
            assignedQuantity: true,
            status: true,
          },
        },
      },
    });

    const reqs = await prisma.requirement.findMany({
      where: { batchId: { startsWith: '180_bat_' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: {
        vendor: { select: { id: true, organizationName: true } },
        payments: { select: { amount: true, status: true } },
      },
    });

    fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
    fs.writeFileSync(OUT_PATH, JSON.stringify({ settlements, trips, reqs }, null, 2), 'utf8');
    console.log(
      JSON.stringify({
        outPath: OUT_PATH,
        settlements: settlements.length,
        trips: trips.length,
        reqs: reqs.length,
      }),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
