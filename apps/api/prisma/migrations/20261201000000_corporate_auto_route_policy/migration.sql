-- Persist optimizer inputs as part of the versioned corporate tenant policy.
ALTER TABLE "corporate_tenant_policies"
  ALTER COLUMN "default_vehicle_category" SET DEFAULT 'ALL',
  ALTER COLUMN "default_capacity" SET DEFAULT 6,
  ADD COLUMN "office_radius_km" INTEGER NOT NULL DEFAULT 50,
  ADD COLUMN "max_route_distance_km" INTEGER NOT NULL DEFAULT 50,
  ADD COLUMN "max_detour_ratio" DOUBLE PRECISION NOT NULL DEFAULT 1.45,
  ADD COLUMN "routing_preference" VARCHAR(32) NOT NULL DEFAULT 'TRAFFIC_UNAWARE',
  ADD COLUMN "avoid_tolls" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "avoid_highways" BOOLEAN NOT NULL DEFAULT false;
