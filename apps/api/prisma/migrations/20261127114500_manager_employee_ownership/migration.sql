ALTER TABLE "corporate_employees"
ADD COLUMN "manager_user_id" UUID;

CREATE INDEX "corporate_employees_manager_user_id_idx"
ON "corporate_employees"("manager_user_id");

ALTER TABLE "corporate_employees"
ADD CONSTRAINT "corporate_employees_manager_user_id_fkey"
FOREIGN KEY ("manager_user_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
