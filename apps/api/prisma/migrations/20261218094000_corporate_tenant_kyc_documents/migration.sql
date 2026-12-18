ALTER TABLE "corporate_tenants"
  ADD COLUMN IF NOT EXISTS "kyc_documents" JSONB;
