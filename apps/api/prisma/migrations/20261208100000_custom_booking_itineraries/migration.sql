ALTER TABLE "requirements"
  ADD COLUMN "custom_booking_itinerary" JSONB;

ALTER TABLE "trips"
  ADD COLUMN "custom_passenger_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "custom_guest_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "custom_passenger_details" JSONB,
  ADD COLUMN "custom_route_stops" JSONB;
