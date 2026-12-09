-- Phase 2 Enterprise Schema & Telemetry Instrumentation (Strictly Additive)

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "last_login_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "last_active_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "acquisition_source" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "acquisition_medium" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "acquisition_campaign" VARCHAR(120);

ALTER TABLE "drivers"
  ADD COLUMN IF NOT EXISTS "heading" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "speed_kph" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "gps_accuracy_m" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "dl_expiry" TIMESTAMPTZ;

ALTER TABLE "vehicles"
  ADD COLUMN IF NOT EXISTS "seat_capacity" INTEGER,
  ADD COLUMN IF NOT EXISTS "fuel_type" VARCHAR(32),
  ADD COLUMN IF NOT EXISTS "model_year" INTEGER,
  ADD COLUMN IF NOT EXISTS "fitness_expiry" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "permit_expiry" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "puc_expiry" TIMESTAMPTZ;

ALTER TABLE "trips"
  ADD COLUMN IF NOT EXISTS "arrived_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "otp_verified_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "no_show_marked_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "actual_distance_m" INTEGER,
  ADD COLUMN IF NOT EXISTS "actual_duration_seconds" INTEGER,
  ADD COLUMN IF NOT EXISTS "wait_time_seconds" INTEGER,
  ADD COLUMN IF NOT EXISTS "cancellation_reason" TEXT;

ALTER TABLE "disputes"
  ADD COLUMN IF NOT EXISTS "assigned_to_user_id" UUID,
  ADD COLUMN IF NOT EXISTS "assigned_to_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "assigned_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "sla_minutes" INTEGER;

ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "tenant_id" UUID,
  ADD COLUMN IF NOT EXISTS "correlation_id" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "before_state" JSONB,
  ADD COLUMN IF NOT EXISTS "after_state" JSONB;

CREATE INDEX IF NOT EXISTS "audit_logs_tenant_id_idx" ON "audit_logs"("tenant_id");

ALTER TABLE "driver_subscription_payments"
  ADD COLUMN IF NOT EXISTS "status" VARCHAR(24) NOT NULL DEFAULT 'SUCCESS';

ALTER TABLE "corporate_routes"
  ADD COLUMN IF NOT EXISTS "started_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "actual_distance_meters" INTEGER,
  ADD COLUMN IF NOT EXISTS "actual_duration_seconds" INTEGER;

ALTER TABLE "corporate_invoices"
  ADD COLUMN IF NOT EXISTS "due_date" DATE,
  ADD COLUMN IF NOT EXISTS "paid_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "payment_ref" VARCHAR(120);

ALTER TABLE "corporate_sos_alerts"
  ADD COLUMN IF NOT EXISTS "acknowledged_by_id" UUID;

ALTER TABLE "fleet_support_tickets"
  ADD COLUMN IF NOT EXISTS "assigned_to_user_id" UUID,
  ADD COLUMN IF NOT EXISTS "assigned_to_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "assigned_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "sla_minutes" INTEGER;

CREATE TABLE IF NOT EXISTS "driver_availability_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "driver_id" UUID NOT NULL,
  "previous_status" "DriverAvailability" NOT NULL,
  "new_status" "DriverAvailability" NOT NULL,
  "duration_sec" INTEGER,
  "source" VARCHAR(40) NOT NULL DEFAULT 'APP',
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "driver_availability_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "driver_availability_logs_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "driver_availability_logs_driver_id_created_at_idx" ON "driver_availability_logs"("driver_id", "created_at");
CREATE INDEX IF NOT EXISTS "driver_availability_logs_new_status_created_at_idx" ON "driver_availability_logs"("new_status", "created_at");

CREATE TABLE IF NOT EXISTS "kyc_review_histories" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "driver_id" UUID NOT NULL,
  "reviewer_user_id" UUID,
  "reviewer_name" VARCHAR(120),
  "action" VARCHAR(60) NOT NULL,
  "previous_status" "VerificationStatus",
  "new_status" "VerificationStatus",
  "document_type" VARCHAR(60),
  "reason" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kyc_review_histories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kyc_review_histories_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "kyc_review_histories_driver_id_created_at_idx" ON "kyc_review_histories"("driver_id", "created_at");
CREATE INDEX IF NOT EXISTS "kyc_review_histories_reviewer_user_id_idx" ON "kyc_review_histories"("reviewer_user_id");

CREATE TABLE IF NOT EXISTS "trip_positions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "trip_id" UUID NOT NULL,
  "driver_id" UUID NOT NULL,
  "latitude" DECIMAL(10,7) NOT NULL,
  "longitude" DECIMAL(10,7) NOT NULL,
  "speed_kph" DOUBLE PRECISION,
  "heading" DOUBLE PRECISION,
  "accuracy_m" DOUBLE PRECISION,
  "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "trip_positions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "trip_positions_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "trip_positions_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "trip_positions_trip_id_recorded_at_idx" ON "trip_positions"("trip_id", "recorded_at");
CREATE INDEX IF NOT EXISTS "trip_positions_driver_id_recorded_at_idx" ON "trip_positions"("driver_id", "recorded_at");

CREATE TABLE IF NOT EXISTS "dispatch_waves" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requirement_id" UUID NOT NULL,
  "wave_number" INTEGER NOT NULL,
  "radius_km" DOUBLE PRECISION NOT NULL,
  "candidates_found" INTEGER NOT NULL DEFAULT 0,
  "offers_sent" INTEGER NOT NULL DEFAULT 0,
  "outcome" VARCHAR(40) NOT NULL DEFAULT 'DISPATCHED',
  "dispatched_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ,
  CONSTRAINT "dispatch_waves_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dispatch_waves_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "dispatch_waves_requirement_id_wave_number_idx" ON "dispatch_waves"("requirement_id", "wave_number");
CREATE INDEX IF NOT EXISTS "dispatch_waves_dispatched_at_idx" ON "dispatch_waves"("dispatched_at");

CREATE TABLE IF NOT EXISTS "trip_sos_alerts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "trip_id" UUID NOT NULL,
  "triggered_by_user_id" UUID NOT NULL,
  "triggered_by_role" VARCHAR(32) NOT NULL,
  "latitude" DECIMAL(10,7),
  "longitude" DECIMAL(10,7),
  "status" VARCHAR(32) NOT NULL DEFAULT 'NEW',
  "acknowledged_at" TIMESTAMPTZ,
  "acknowledged_by_id" UUID,
  "resolved_at" TIMESTAMPTZ,
  "resolved_by_id" UUID,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "trip_sos_alerts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "trip_sos_alerts_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "trip_sos_alerts_trip_id_status_idx" ON "trip_sos_alerts"("trip_id", "status");
CREATE INDEX IF NOT EXISTS "trip_sos_alerts_status_created_at_idx" ON "trip_sos_alerts"("status", "created_at");

CREATE TABLE IF NOT EXISTS "bank_accounts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "owner_type" VARCHAR(24) NOT NULL,
  "owner_id" UUID NOT NULL,
  "account_holder_name" VARCHAR(140) NOT NULL,
  "account_number" VARCHAR(40) NOT NULL,
  "ifsc" VARCHAR(20) NOT NULL,
  "bank_name" VARCHAR(120),
  "upi_id" VARCHAR(120),
  "verification_status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  "verified_by_user_id" UUID,
  "verified_at" TIMESTAMPTZ,
  "rejection_reason" TEXT,
  "is_primary" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "bank_accounts_owner_type_owner_id_idx" ON "bank_accounts"("owner_type", "owner_id");
CREATE INDEX IF NOT EXISTS "bank_accounts_verification_status_idx" ON "bank_accounts"("verification_status");

CREATE TABLE IF NOT EXISTS "refunds" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "payment_id" UUID,
  "requirement_id" UUID,
  "vendor_id" UUID,
  "amount" DECIMAL(12,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'PROCESSED',
  "gateway_refund_id" VARCHAR(120),
  "processed_by_id" UUID,
  "processed_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "refunds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "refunds_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "refunds_payment_id_idx" ON "refunds"("payment_id");
CREATE INDEX IF NOT EXISTS "refunds_requirement_id_idx" ON "refunds"("requirement_id");
CREATE INDEX IF NOT EXISTS "refunds_vendor_id_created_at_idx" ON "refunds"("vendor_id", "created_at");

CREATE TABLE IF NOT EXISTS "payment_webhook_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" VARCHAR(32) NOT NULL DEFAULT 'RAZORPAY',
  "event_id" VARCHAR(120),
  "event_type" VARCHAR(80) NOT NULL,
  "payload" JSONB NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'RECEIVED',
  "error_message" TEXT,
  "retry_count" INTEGER NOT NULL DEFAULT 0,
  "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMPTZ,
  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_webhook_events_event_id_key" ON "payment_webhook_events"("event_id");
CREATE INDEX IF NOT EXISTS "payment_webhook_events_provider_status_received_at_idx" ON "payment_webhook_events"("provider", "status", "received_at");

CREATE TABLE IF NOT EXISTS "sync_job_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "job_type" VARCHAR(48) NOT NULL,
  "target_type" VARCHAR(48) NOT NULL,
  "target_id" VARCHAR(80) NOT NULL,
  "reference" VARCHAR(120),
  "status" VARCHAR(24) NOT NULL DEFAULT 'FAILED',
  "error_message" TEXT,
  "attempt_count" INTEGER NOT NULL DEFAULT 1,
  "retried_by_user_id" UUID,
  "retried_by_name" VARCHAR(120),
  "last_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sync_job_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "sync_job_logs_target_type_target_id_idx" ON "sync_job_logs"("target_type", "target_id");
CREATE INDEX IF NOT EXISTS "sync_job_logs_status_last_attempt_at_idx" ON "sync_job_logs"("status", "last_attempt_at");

CREATE TABLE IF NOT EXISTS "login_attempts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "identifier" VARCHAR(160) NOT NULL,
  "user_id" UUID,
  "channel" VARCHAR(32) NOT NULL DEFAULT 'PASSWORD',
  "success" BOOLEAN NOT NULL,
  "failure_reason" VARCHAR(120),
  "ip_address" VARCHAR(64),
  "user_agent" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "login_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "login_attempts_identifier_created_at_idx" ON "login_attempts"("identifier", "created_at");
CREATE INDEX IF NOT EXISTS "login_attempts_user_id_created_at_idx" ON "login_attempts"("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "app_version_configs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "platform" VARCHAR(32) NOT NULL,
  "latest_version_name" VARCHAR(32) NOT NULL,
  "latest_version_code" INTEGER NOT NULL,
  "min_supported_version_code" INTEGER NOT NULL,
  "force_update" BOOLEAN NOT NULL DEFAULT FALSE,
  "release_notes" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "apk_url" TEXT,
  "play_store_url" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "updated_by_user_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "app_version_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "app_version_configs_platform_key" ON "app_version_configs"("platform");
