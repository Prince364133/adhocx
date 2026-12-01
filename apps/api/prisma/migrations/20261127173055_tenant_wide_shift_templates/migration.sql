ALTER TABLE "corporate_shift_templates"
DROP CONSTRAINT IF EXISTS "corporate_shift_templates_office_id_fkey";

DROP INDEX IF EXISTS "corporate_shift_templates_tenant_id_office_id_idx";
DROP INDEX IF EXISTS "corporate_shift_templates_tenant_id_office_id_name_key";

WITH ranked AS (
  SELECT
    "id",
    "tenant_id",
    "name",
    ROW_NUMBER() OVER (
      PARTITION BY "tenant_id", "name"
      ORDER BY "created_at", "id"
    ) AS "rn"
  FROM "corporate_shift_templates"
),
merged AS (
  SELECT
    r."tenant_id",
    r."name",
    ARRAY(
      SELECT DISTINCT employee_id
      FROM "corporate_shift_templates" t
      CROSS JOIN LATERAL UNNEST(t."employee_ids") AS employee_id
      WHERE t."tenant_id" = r."tenant_id"
        AND t."name" = r."name"
    ) AS "employee_ids"
  FROM ranked r
  WHERE r."rn" = 1
)
UPDATE "corporate_shift_templates" t
SET "employee_ids" = m."employee_ids"
FROM merged m
WHERE t."tenant_id" = m."tenant_id"
  AND t."name" = m."name"
  AND t."id" = (
    SELECT r."id"
    FROM ranked r
    WHERE r."tenant_id" = t."tenant_id"
      AND r."name" = t."name"
      AND r."rn" = 1
  );

WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "tenant_id", "name" ORDER BY "created_at", "id") AS "rn"
  FROM "corporate_shift_templates"
)
DELETE FROM "corporate_shift_templates" t
USING ranked r
WHERE t."id" = r."id"
  AND r."rn" > 1;

ALTER TABLE "corporate_shift_templates"
DROP COLUMN IF EXISTS "office_id";

CREATE UNIQUE INDEX "corporate_shift_templates_tenant_id_name_key"
ON "corporate_shift_templates"("tenant_id", "name");

CREATE INDEX "corporate_shift_templates_tenant_id_idx"
ON "corporate_shift_templates"("tenant_id");
