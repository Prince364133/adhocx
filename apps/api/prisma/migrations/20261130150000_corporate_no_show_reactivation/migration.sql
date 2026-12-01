DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CorporateNoShowReactivationStatus') THEN
    CREATE TYPE "CorporateNoShowReactivationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "corporate_no_show_reactivation_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "pending_employee_id" UUID,
  "explanation" VARCHAR(1000) NOT NULL,
  "status" "CorporateNoShowReactivationStatus" NOT NULL DEFAULT 'PENDING',
  "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewed_at" TIMESTAMP(3),
  "reviewed_by_id" UUID,
  "manager_notes" VARCHAR(1000),

  CONSTRAINT "corporate_no_show_reactivation_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "corporate_no_show_reactivation_requests_employee_id_fkey"
    FOREIGN KEY ("employee_id") REFERENCES "corporate_employees"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "corporate_no_show_reactivation_requests_pending_employee_id_key"
  ON "corporate_no_show_reactivation_requests"("pending_employee_id");
CREATE INDEX IF NOT EXISTS "corporate_no_show_reactivation_requests_employee_id_status_submitted_at_idx"
  ON "corporate_no_show_reactivation_requests"("employee_id", "status", "submitted_at");
