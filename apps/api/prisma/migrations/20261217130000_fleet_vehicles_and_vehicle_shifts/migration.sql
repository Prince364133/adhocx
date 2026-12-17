-- Fleet Vehicle Management, Admin Vehicle Verification & Multi-Shift Scheduling

-- 1. Extend FleetNotificationEventType enum
ALTER TYPE "FleetNotificationEventType" ADD VALUE IF NOT EXISTS 'VEHICLE_SUBMITTED';
ALTER TYPE "FleetNotificationEventType" ADD VALUE IF NOT EXISTS 'VEHICLE_VERIFICATION_CHANGED';
ALTER TYPE "FleetNotificationEventType" ADD VALUE IF NOT EXISTS 'SHIFT_AUTO_COMPLETED';

-- 2. Decouple Vehicle ownership to support both independent drivers and Fleets
ALTER TABLE "vehicles"
  ALTER COLUMN "driver_id" DROP NOT NULL;

ALTER TABLE "vehicles"
  ADD COLUMN IF NOT EXISTS "fleet_id" UUID,
  ADD COLUMN IF NOT EXISTS "submitted_by_fleet_admin_id" UUID,
  ADD COLUMN IF NOT EXISTS "color" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "rejected_items" JSONB,
  ADD COLUMN IF NOT EXISTS "submitted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verified_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verified_by_admin_id" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'vehicles_fleet_id_fkey'
  ) THEN
    ALTER TABLE "vehicles"
      ADD CONSTRAINT "vehicles_fleet_id_fkey"
      FOREIGN KEY ("fleet_id") REFERENCES "fleets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "vehicles_fleet_id_verification_status_idx"
  ON "vehicles" ("fleet_id", "verification_status");
CREATE INDEX IF NOT EXISTS "vehicles_verification_status_submitted_at_idx"
  ON "vehicles" ("verification_status", "submitted_at");

-- Partial unique guard: an active fleet cannot register the same plate twice
CREATE UNIQUE INDEX IF NOT EXISTS "vehicles_fleet_reg_unique_idx"
  ON "vehicles" ("fleet_id", UPPER(REGEXP_REPLACE("registration_number", '\s+', '', 'g')))
  WHERE "fleet_id" IS NOT NULL;

-- 3. Upgrade FleetShift for Vehicle assignment, templates & lifecycle tracking
ALTER TABLE "fleet_shifts"
  ADD COLUMN IF NOT EXISTS "vehicle_id" UUID,
  ADD COLUMN IF NOT EXISTS "early_check_in_minutes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "recurrence_group_id" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "actual_started_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "actual_ended_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "auto_offlined_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "ended_reason" VARCHAR(64);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fleet_shifts_vehicle_id_fkey'
  ) THEN
    ALTER TABLE "fleet_shifts"
      ADD CONSTRAINT "fleet_shifts_vehicle_id_fkey"
      FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DROP INDEX IF EXISTS "fleet_shifts_driver_id_shift_start_idx";
CREATE INDEX IF NOT EXISTS "fleet_shifts_driver_id_status_shift_start_shift_end_idx"
  ON "fleet_shifts" ("driver_id", "status", "shift_start", "shift_end");
CREATE INDEX IF NOT EXISTS "fleet_shifts_vehicle_id_status_shift_start_shift_end_idx"
  ON "fleet_shifts" ("vehicle_id", "status", "shift_start", "shift_end");
