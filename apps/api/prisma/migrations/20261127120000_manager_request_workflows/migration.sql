CREATE TYPE "CorporateManagerRequestType" AS ENUM ('ID_UNBLOCK', 'ADDRESS_CHANGE', 'MANUAL_TRIP');
CREATE TYPE "CorporateManagerRequestStatus" AS ENUM ('PENDING', 'PROCESSING', 'APPROVED', 'REJECTED');

ALTER TABLE "corporate_employees"
ADD COLUMN "access_blocked_by_no_shows" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "corporate_manager_requests" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "type" "CorporateManagerRequestType" NOT NULL,
  "status" "CorporateManagerRequestStatus" NOT NULL DEFAULT 'PENDING',
  "requested_address" TEXT,
  "pickup_address" TEXT,
  "dropoff_address" TEXT,
  "scheduled_date" DATE,
  "scheduled_time" VARCHAR(5),
  "reason" TEXT,
  "submitted_by_id" UUID NOT NULL,
  "reviewed_by_id" UUID,
  "reviewed_at" TIMESTAMP(3),
  "review_notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "corporate_manager_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "corporate_manager_requests_tenant_id_status_type_created_at_idx"
ON "corporate_manager_requests"("tenant_id", "status", "type", "created_at");

CREATE INDEX "corporate_manager_requests_employee_id_type_status_idx"
ON "corporate_manager_requests"("employee_id", "type", "status");

ALTER TABLE "corporate_manager_requests"
ADD CONSTRAINT "corporate_manager_requests_tenant_id_fkey"
FOREIGN KEY ("tenant_id") REFERENCES "corporate_tenants"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "corporate_manager_requests"
ADD CONSTRAINT "corporate_manager_requests_employee_id_fkey"
FOREIGN KEY ("employee_id") REFERENCES "corporate_employees"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "corporate_manager_requests"
ADD CONSTRAINT "corporate_manager_requests_submitted_by_id_fkey"
FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "corporate_manager_requests"
ADD CONSTRAINT "corporate_manager_requests_reviewed_by_id_fkey"
FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
