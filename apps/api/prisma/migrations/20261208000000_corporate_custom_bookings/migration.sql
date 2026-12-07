-- Corporate custom bookings: link vendor profiles and requirements to corporate tenants
ALTER TABLE "vendors" ADD COLUMN "corporate_tenant_id" UUID;
CREATE UNIQUE INDEX "vendors_corporate_tenant_id_key" ON "vendors"("corporate_tenant_id");

ALTER TABLE "requirements"
  ADD COLUMN "corporate_tenant_id" UUID,
  ADD COLUMN "batch_id" VARCHAR(64),
  ADD COLUMN "rider_employee_id" UUID,
  ADD COLUMN "booked_by_user_id" UUID;

CREATE INDEX "requirements_corporate_tenant_id_created_at_idx" ON "requirements"("corporate_tenant_id", "created_at");
CREATE INDEX "requirements_batch_id_idx" ON "requirements"("batch_id");
