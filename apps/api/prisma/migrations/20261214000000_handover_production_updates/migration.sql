-- Handover production schema updates (soft delete DISABLED, document update verification, ticket closing & ratings)

ALTER TYPE "UserStatus" ADD VALUE IF NOT EXISTS 'DISABLED';

DO $$
BEGIN
  CREATE TYPE "VerificationType" AS ENUM ('ONBOARDING_VERIFICATION', 'DOCUMENT_UPDATE_VERIFICATION');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TYPE "DisputeStatus" ADD VALUE IF NOT EXISTS 'CLOSED';

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "disabled_at" TIMESTAMP(3);

ALTER TABLE "vendors"
  ADD COLUMN IF NOT EXISTS "verification_type" "VerificationType" NOT NULL DEFAULT 'ONBOARDING_VERIFICATION',
  ADD COLUMN IF NOT EXISTS "pending_document_changes" JSONB;

ALTER TABLE "drivers"
  ADD COLUMN IF NOT EXISTS "verification_type" "VerificationType" NOT NULL DEFAULT 'ONBOARDING_VERIFICATION',
  ADD COLUMN IF NOT EXISTS "pending_document_changes" JSONB;

ALTER TABLE "disputes"
  ADD COLUMN IF NOT EXISTS "rating" INTEGER;

ALTER TABLE "lead_captures"
  ADD COLUMN IF NOT EXISTS "rating" INTEGER;
