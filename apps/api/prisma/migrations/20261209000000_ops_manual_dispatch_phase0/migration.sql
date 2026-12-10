CREATE TYPE "RequirementDispatchPolicy" AS ENUM ('AUTOMATIC', 'MANUAL', 'AUTOMATIC_THEN_MANUAL', 'PAUSED');
CREATE TYPE "ManualQueueReason" AS ENUM ('MANUAL_MODE', 'AUTOMATION_DISABLED', 'AUTO_EXHAUSTED', 'LEGACY_NO_DRIVER');
CREATE TYPE "OfferSource" AS ENUM ('AUTOMATIC', 'OPS_MANUAL');

ALTER TABLE "requirements"
  ADD COLUMN "dispatch_policy" "RequirementDispatchPolicy" NOT NULL DEFAULT 'AUTOMATIC',
  ADD COLUMN "manual_queue_at" TIMESTAMP(3),
  ADD COLUMN "manual_queue_reason" "ManualQueueReason";

ALTER TABLE "offers"
  ADD COLUMN "source" "OfferSource" NOT NULL DEFAULT 'AUTOMATIC';

CREATE TABLE "ops_dispatch_config" (
  "key" TEXT NOT NULL,
  "automation_enabled" BOOLEAN NOT NULL DEFAULT true,
  "manual_assignment_enabled" BOOLEAN NOT NULL DEFAULT false,
  "manual_offer_ttl_seconds" INTEGER NOT NULL DEFAULT 120,
  "updated_by_user_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ops_dispatch_config_pkey" PRIMARY KEY ("key")
);

INSERT INTO "ops_dispatch_config" (
  "key",
  "automation_enabled",
  "manual_assignment_enabled",
  "manual_offer_ttl_seconds",
  "created_at",
  "updated_at"
) VALUES (
  'global',
  true,
  false,
  120,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;

CREATE INDEX "requirements_status_manual_queue_at_created_at_idx"
  ON "requirements"("status", "manual_queue_at", "created_at");

CREATE INDEX "requirements_dispatch_policy_manual_queue_at_idx"
  ON "requirements"("dispatch_policy", "manual_queue_at");

CREATE INDEX "offers_requirement_id_status_source_idx"
  ON "offers"("requirement_id", "status", "source");
