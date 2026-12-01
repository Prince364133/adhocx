ALTER TABLE "corporate_shift_templates"
ADD COLUMN IF NOT EXISTS "employee_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
