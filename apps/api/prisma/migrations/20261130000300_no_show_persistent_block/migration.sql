-- Persistent no-show blocking: the monthly counter resets each IST month,
-- but once an employee is blocked they stay blocked until a manager approves
-- a reactivation request. These columns record that durable block state.
ALTER TABLE "corporate_employees"
    ADD COLUMN IF NOT EXISTS "no_show_access_blocked" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS "no_show_blocked_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "corporate_employees_no_show_blocked_idx"
    ON "corporate_employees"("no_show_access_blocked");
