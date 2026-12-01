-- Extend the existing corporate_no_show_reactivation_requests table (created by
-- 20261130150000_corporate_no_show_reactivation) with the tenant/month-scoped
-- fields required by the monthly no-show counter-reset policy.
-- Existing rows are preserved: tenant_id is backfilled from the employee's
-- tenant, month_key from the IST month of submitted_at, and
-- no_show_count_at_decision stays NULL until a manager approves.

-- Enum: add EXPIRED for month-rollover expiry of pending requests.
ALTER TYPE "CorporateNoShowReactivationStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';

ALTER TABLE "corporate_no_show_reactivation_requests"
  ADD COLUMN IF NOT EXISTS "tenant_id" UUID,
  ADD COLUMN IF NOT EXISTS "month_key" VARCHAR(7),
  ADD COLUMN IF NOT EXISTS "no_show_count_at_decision" INTEGER,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Backfill tenant_id and month_key for existing rows (derivable, not invented).
UPDATE "corporate_no_show_reactivation_requests" r
SET "tenant_id" = e."tenant_id"
FROM "corporate_employees" e
WHERE r."employee_id" = e."id" AND r."tenant_id" IS NULL;

UPDATE "corporate_no_show_reactivation_requests"
SET "month_key" = to_char("submitted_at" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')
WHERE "month_key" IS NULL;

ALTER TABLE "corporate_no_show_reactivation_requests"
  ALTER COLUMN "tenant_id" SET NOT NULL,
  ALTER COLUMN "month_key" SET NOT NULL;

-- Physical column names kept from the original table (explanation, submitted_at,
-- reviewed_by_id, reviewed_at, manager_notes); Prisma @map handles naming.

-- Constraints
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'corporate_no_show_reactivation_requests_tenant_id_fkey') THEN
    ALTER TABLE "corporate_no_show_reactivation_requests"
      ADD CONSTRAINT "corporate_no_show_reactivation_requests_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "corporate_tenants"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'corporate_no_show_reactivation_requests_reviewed_by_id_fkey') THEN
    ALTER TABLE "corporate_no_show_reactivation_requests"
      ADD CONSTRAINT "corporate_no_show_reactivation_requests_reviewed_by_id_fkey"
      FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Indexes required by the tenant/month-scoped queries
CREATE INDEX IF NOT EXISTS "corporate_no_show_reactivation_requests_tenant_id_status_idx"
  ON "corporate_no_show_reactivation_requests"("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "corporate_no_show_reactivation_requests_tenant_id_month_key_idx"
  ON "corporate_no_show_reactivation_requests"("tenant_id", "month_key");
CREATE INDEX IF NOT EXISTS "corporate_no_show_reactivation_requests_employee_id_month_key_idx"
  ON "corporate_no_show_reactivation_requests"("employee_id", "month_key");
