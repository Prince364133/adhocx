ALTER TABLE "requirements"
  ADD COLUMN IF NOT EXISTS "dispatch_attempt" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "offers"
  ADD COLUMN IF NOT EXISTS "attempt_number" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "dispatch_waves"
  ADD COLUMN IF NOT EXISTS "attempt_number" INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS "dispatch_waves_requirement_id_attempt_number_wave_number_idx"
  ON "dispatch_waves"("requirement_id", "attempt_number", "wave_number");
