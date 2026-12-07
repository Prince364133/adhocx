ALTER TABLE "trip_quotes"
  ADD COLUMN "route_waypoints" JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "corporate_invoice_lines"
  ALTER COLUMN "route_id" DROP NOT NULL,
  ADD COLUMN "requirement_id" UUID;

CREATE UNIQUE INDEX "corporate_invoice_lines_requirement_id_key"
  ON "corporate_invoice_lines"("requirement_id");

ALTER TABLE "corporate_invoice_lines"
  ADD CONSTRAINT "corporate_invoice_lines_requirement_id_fkey"
  FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
