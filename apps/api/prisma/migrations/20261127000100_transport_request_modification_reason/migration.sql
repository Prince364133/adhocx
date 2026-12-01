-- Employee-supplied reason for reschedule/cancel requests (was previously dropped by the API)
ALTER TABLE "corporate_transport_requests"
  ADD COLUMN IF NOT EXISTS "modification_reason" VARCHAR(500);
