-- CreateEnum
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CorporateAddressRequestStatus') THEN
        CREATE TYPE "CorporateAddressRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
    END IF;
END$$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "corporate_address_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "previous_address" TEXT NOT NULL,
    "proposed_address" TEXT NOT NULL,
    "landmark" TEXT,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "h3_res8_index" VARCHAR(15),
    "reason" VARCHAR(500),
    "status" "CorporateAddressRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "rejection_reason" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_address_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "corporate_address_requests_tenant_id_status_idx" ON "corporate_address_requests"("tenant_id", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "corporate_address_requests_employee_id_status_idx" ON "corporate_address_requests"("employee_id", "status");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_address_requests_tenant_id_fkey'
    ) THEN
        ALTER TABLE "corporate_address_requests" ADD CONSTRAINT "corporate_address_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "corporate_tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_address_requests_employee_id_fkey'
    ) THEN
        ALTER TABLE "corporate_address_requests" ADD CONSTRAINT "corporate_address_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "corporate_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_address_requests_decided_by_id_fkey'
    ) THEN
        ALTER TABLE "corporate_address_requests" ADD CONSTRAINT "corporate_address_requests_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
