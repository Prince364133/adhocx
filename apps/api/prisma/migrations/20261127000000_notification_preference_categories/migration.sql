-- Employee app notification preference categories (per-event toggles)
ALTER TABLE "notification_preferences"
  ADD COLUMN "trip_updates" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "schedule_changes" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "support_complaints" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "safety_sos" BOOLEAN NOT NULL DEFAULT true;

-- Nullable tri-state for the employee app "Promotional Updates" toggle:
-- NULL means the employee never configured it (legacy OFF default preserved),
-- an explicit boolean is an opted in/out choice.
ALTER TABLE "notification_preferences"
  ADD COLUMN "promotional" BOOLEAN;
