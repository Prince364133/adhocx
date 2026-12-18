ALTER TABLE "vehicles"
  ADD COLUMN IF NOT EXISTS "fleet_id" UUID,
  ADD COLUMN IF NOT EXISTS "submitted_by_fleet_admin_id" UUID,
  ADD COLUMN IF NOT EXISTS "color" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "rejected_items" JSONB,
  ADD COLUMN IF NOT EXISTS "submitted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verified_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verified_by_admin_id" UUID,
  ADD COLUMN IF NOT EXISTS "kyc_documents" JSONB;
