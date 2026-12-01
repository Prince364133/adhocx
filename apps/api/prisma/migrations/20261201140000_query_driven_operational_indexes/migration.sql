-- Indexes are based on current list, cleanup, and route-group query predicates.
CREATE INDEX IF NOT EXISTS "requirements_vendor_id_created_at_idx"
  ON "requirements" ("vendor_id", "created_at");
CREATE INDEX IF NOT EXISTS "requirements_status_created_at_idx"
  ON "requirements" ("status", "created_at");

CREATE INDEX IF NOT EXISTS "assignments_requirement_id_idx"
  ON "assignments" ("requirement_id");
CREATE INDEX IF NOT EXISTS "assignments_driver_id_idx"
  ON "assignments" ("driver_id");
CREATE INDEX IF NOT EXISTS "assignments_vehicle_id_idx"
  ON "assignments" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "assignments_created_at_idx"
  ON "assignments" ("created_at");

CREATE INDEX IF NOT EXISTS "trips_requirement_id_idx"
  ON "trips" ("requirement_id");
CREATE INDEX IF NOT EXISTS "trips_vehicle_id_idx"
  ON "trips" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "trip_events_trip_id_event_type_created_at_idx"
  ON "trip_events" ("trip_id", "event_type", "created_at");

CREATE INDEX IF NOT EXISTS "reviews_driver_id_created_at_idx"
  ON "reviews" ("driver_id", "created_at");
CREATE INDEX IF NOT EXISTS "reviews_reviewer_id_idx"
  ON "reviews" ("reviewer_id");
CREATE INDEX IF NOT EXISTS "reviews_reviewee_id_idx"
  ON "reviews" ("reviewee_id");
CREATE INDEX IF NOT EXISTS "disputes_accused_id_idx"
  ON "disputes" ("accused_id");

CREATE INDEX IF NOT EXISTS "payments_requirement_id_idx"
  ON "payments" ("requirement_id");
CREATE INDEX IF NOT EXISTS "payments_vendor_id_created_at_idx"
  ON "payments" ("vendor_id", "created_at");
CREATE INDEX IF NOT EXISTS "payments_status_created_at_idx"
  ON "payments" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "payments_status_updated_at_idx"
  ON "payments" ("status", "updated_at");

CREATE INDEX IF NOT EXISTS "settlements_driver_id_created_at_idx"
  ON "settlements" ("driver_id", "created_at");
CREATE INDEX IF NOT EXISTS "settlements_status_created_at_idx"
  ON "settlements" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "settlements_status_processed_at_idx"
  ON "settlements" ("status", "processed_at");

CREATE INDEX IF NOT EXISTS "trip_quotes_plan_id_idx"
  ON "trip_quotes" ("plan_id");
CREATE INDEX IF NOT EXISTS "trip_pricing_snapshots_plan_id_idx"
  ON "trip_pricing_snapshots" ("plan_id");

CREATE INDEX IF NOT EXISTS "corporate_employees_department_id_idx"
  ON "corporate_employees" ("department_id");
CREATE INDEX IF NOT EXISTS "corporate_employees_cost_center_id_idx"
  ON "corporate_employees" ("cost_center_id");
CREATE INDEX IF NOT EXISTS "corporate_departments_tenant_id_office_id_idx"
  ON "corporate_departments" ("tenant_id", "office_id");
CREATE INDEX IF NOT EXISTS "corporate_manager_requests_employee_id_type_created_at_idx"
  ON "corporate_manager_requests" ("employee_id", "type", "created_at");
CREATE INDEX IF NOT EXISTS "corporate_transport_requests_roster_id_status_idx"
  ON "corporate_transport_requests" ("roster_id", "status");
CREATE INDEX IF NOT EXISTS "corporate_routes_office_id_tenant_id_shift_date_shift_time_direction_idx"
  ON "corporate_routes" ("office_id", "tenant_id", "shift_date", "shift_time", "direction");
CREATE INDEX IF NOT EXISTS "corporate_routes_vehicle_id_idx"
  ON "corporate_routes" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "corporate_roster_entries_employee_id_idx"
  ON "corporate_roster_entries" ("employee_id");

DROP INDEX IF EXISTS "fleet_payout_requests_fleet_id_status_idx";
CREATE INDEX IF NOT EXISTS "fleet_payout_requests_fleet_id_status_created_at_idx"
  ON "fleet_payout_requests" ("fleet_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "fleet_payout_requests_requested_by_id_idx"
  ON "fleet_payout_requests" ("requested_by_id");
