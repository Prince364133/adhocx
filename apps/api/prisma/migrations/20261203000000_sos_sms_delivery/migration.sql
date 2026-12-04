-- CreateEnum
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CorporateSosSmsStatus') THEN
        CREATE TYPE "CorporateSosSmsStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SIMULATED');
    END IF;
END$$;

-- CreateTable: per-recipient SMS delivery tracking for corporate SOS alerts
CREATE TABLE IF NOT EXISTS "corporate_sos_sms_deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sos_alert_id" UUID NOT NULL,
    "tenant_id" UUID,
    "contact_id" UUID,
    "recipient_name" VARCHAR(128) NOT NULL,
    "recipient_phone" VARCHAR(32) NOT NULL,
    "status" "CorporateSosSmsStatus" NOT NULL DEFAULT 'PENDING',
    "provider_message_id" VARCHAR(128),
    "error" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_sos_sms_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "corporate_sos_sms_deliveries_sos_alert_id_recipient_phone_key"
    ON "corporate_sos_sms_deliveries"("sos_alert_id", "recipient_phone");

CREATE INDEX IF NOT EXISTS "corporate_sos_sms_deliveries_sos_alert_id_idx"
    ON "corporate_sos_sms_deliveries"("sos_alert_id");

CREATE INDEX IF NOT EXISTS "corporate_sos_sms_deliveries_tenant_id_idx"
    ON "corporate_sos_sms_deliveries"("tenant_id");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_sos_sms_deliveries_sos_alert_id_fkey'
    ) THEN
        ALTER TABLE "corporate_sos_sms_deliveries"
            ADD CONSTRAINT "corporate_sos_sms_deliveries_sos_alert_id_fkey"
            FOREIGN KEY ("sos_alert_id") REFERENCES "corporate_sos_alerts"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_sos_sms_deliveries_tenant_id_fkey'
    ) THEN
        ALTER TABLE "corporate_sos_sms_deliveries"
            ADD CONSTRAINT "corporate_sos_sms_deliveries_tenant_id_fkey"
            FOREIGN KEY ("tenant_id") REFERENCES "corporate_tenants"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'corporate_sos_sms_deliveries_contact_id_fkey'
    ) THEN
        ALTER TABLE "corporate_sos_sms_deliveries"
            ADD CONSTRAINT "corporate_sos_sms_deliveries_contact_id_fkey"
            FOREIGN KEY ("contact_id") REFERENCES "corporate_employee_emergency_contacts"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END$$;
