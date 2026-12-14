-- Corporate ETS E2E Alignment: 6-hour cutoff, 5-minute dwell, 0-minute default office buffer, route toggle & 100m office alert tracking.

ALTER TABLE "corporate_routes"
  ADD COLUMN IF NOT EXISTS "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "disabled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "disabled_reason" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "disabled_by_user_id" UUID,
  ADD COLUMN IF NOT EXISTS "office_arrival_alert_sent_at" TIMESTAMP(3);

ALTER TABLE "corporate_tenant_policies"
  ALTER COLUMN "cancel_cutoff_hours" SET DEFAULT 6,
  ALTER COLUMN "office_arrival_buffer_minutes" SET DEFAULT 0,
  ALTER COLUMN "stop_dwell_minutes" SET DEFAULT 5,
  ALTER COLUMN "approach_lead_minutes" SET DEFAULT 20,
  ALTER COLUMN "dispatch_window_minutes" SET DEFAULT 10,
  ALTER COLUMN "dispatch_retry_interval_minutes" SET DEFAULT 2;

-- Align untouched legacy default v1 rows to the updated platform standard rules.
UPDATE "corporate_tenant_policies"
SET "cancel_cutoff_hours" = 6
WHERE "cancel_cutoff_hours" = 9;

UPDATE "corporate_tenant_policies"
SET "stop_dwell_minutes" = 5
WHERE "stop_dwell_minutes" = 10;

UPDATE "corporate_tenant_policies"
SET "office_arrival_buffer_minutes" = 0
WHERE "office_arrival_buffer_minutes" = 10;

UPDATE "corporate_tenant_policies"
SET "approach_lead_minutes" = 20,
    "dispatch_window_minutes" = 10,
    "dispatch_retry_interval_minutes" = 2
WHERE "approach_lead_minutes" = 30
  AND "dispatch_window_minutes" = 30
  AND "dispatch_retry_interval_minutes" = 5;
