ALTER TABLE "corporate_shift_templates"
ADD COLUMN "manager_user_id" UUID;

CREATE INDEX "corporate_shift_templates_manager_user_id_idx"
ON "corporate_shift_templates"("manager_user_id");

ALTER TABLE "corporate_shift_templates"
ADD CONSTRAINT "corporate_shift_templates_manager_user_id_fkey"
FOREIGN KEY ("manager_user_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

WITH unambiguous_owners AS (
  SELECT
    template."id",
    (MIN(employee."manager_user_id"::text))::uuid AS "manager_user_id"
  FROM "corporate_shift_templates" AS template
  JOIN "corporate_employees" AS employee
    ON employee."id" = ANY(template."employee_ids")
  WHERE employee."manager_user_id" IS NOT NULL
  GROUP BY template."id"
  HAVING COUNT(DISTINCT employee."manager_user_id") = 1
)
UPDATE "corporate_shift_templates" AS template
SET "manager_user_id" = owner."manager_user_id"
FROM unambiguous_owners AS owner
WHERE template."id" = owner."id";
