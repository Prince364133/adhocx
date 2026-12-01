-- CreateEnum
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CorporateSafetyContactCategory') THEN
        CREATE TYPE "CorporateSafetyContactCategory" AS ENUM ('COMPANY', 'SECURITY', 'POLICE', 'MEDICAL', 'FIRE', 'OTHER');
    END IF;
END$$;

-- CreateTable: personal emergency contacts managed by employees
CREATE TABLE IF NOT EXISTS "corporate_employee_emergency_contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_employee_emergency_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable: organization-level safety contacts
CREATE TABLE IF NOT EXISTS "corporate_safety_contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "category" "CorporateSafetyContactCategory" NOT NULL DEFAULT 'OTHER',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_safety_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "corporate_employee_emergency_contacts_employee_id_idx" ON "corporate_employee_emergency_contacts"("employee_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "corporate_employee_emergency_contacts_tenant_id_idx" ON "corporate_employee_emergency_contacts"("tenant_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "corporate_safety_contacts_tenant_id_is_active_idx" ON "corporate_safety_contacts"("tenant_id", "is_active");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_employee_emergency_contacts_tenant_id_fkey'
    ) THEN
        ALTER TABLE "corporate_employee_emergency_contacts" ADD CONSTRAINT "corporate_employee_emergency_contacts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "corporate_tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_employee_emergency_contacts_employee_id_fkey'
    ) THEN
        ALTER TABLE "corporate_employee_emergency_contacts" ADD CONSTRAINT "corporate_employee_emergency_contacts_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "corporate_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_safety_contacts_tenant_id_fkey'
    ) THEN
        ALTER TABLE "corporate_safety_contacts" ADD CONSTRAINT "corporate_safety_contacts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "corporate_tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
