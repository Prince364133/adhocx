-- Per-trip address overrides, 100m geofence proximity state, and post-OTP cancellation ledger tracking
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "pickup_lat" DECIMAL(10,7);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "pickup_lng" DECIMAL(10,7);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "drop_lat" DECIMAL(10,7);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "drop_lng" DECIMAL(10,7);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "selected_route_summary" TEXT;
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "selected_route_distance_m" INTEGER;
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "pickup_proximity_notified_at" TIMESTAMP(3);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "drop_proximity_notified_at" TIMESTAMP(3);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "post_otp_left_pickup_radius_at" TIMESTAMP(3);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "cancellation_fine_amount" DECIMAL(10,2);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "cancellation_refund_amount" DECIMAL(10,2);
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "cancelled_by_role" VARCHAR(30);
