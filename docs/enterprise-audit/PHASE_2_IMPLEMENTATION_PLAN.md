# Phase 2 Implementation Plan — Enterprise Schema & Telemetry Instrumentation

> **Reference:** [10_PHASED_IMPLEMENTATION_ROADMAP.md](./10_PHASED_IMPLEMENTATION_ROADMAP.md) · [`00_MASTER_AUDIT_INDEX_AND_SCHEMA_MAP.md`](./00_MASTER_AUDIT_INDEX_AND_SCHEMA_MAP.md) · Modules [`01`](./01_AUDIT_DRIVER_AND_KYC_MANAGEMENT.md)–[`08`](./08_AUDIT_SUPPORT_DISPUTES_SAFETY_AND_NOTIFICATIONS.md)  
> **Scope Rule:** Strictly additive schema changes (`ALTER TABLE ... ADD COLUMN` / `CREATE TABLE`) + graceful non-blocking telemetry emitters so live request paths never fail on unmigrated/replica DB delays. UI overhaul for Phases 3–7 waits for their respective phase gates.

---

## Work Packages

### WP 2.1 — Additive Prisma Schema & Migration (`apps/api/prisma`)
- **Target Files:**
  - `apps/api/prisma/schema.prisma`
  - `apps/api/prisma/migrations/20261208160000_phase2_enterprise_telemetry/migration.sql`
- **Schema Additions:**
  1. **Driver & Vehicle Telemetry:**
     - `Driver`: add `heading Float?`, `speedKph Float?`, `gpsAccuracyM Float?`, `dlExpiry DateTime?`
     - `Vehicle`: add `seatCapacity Int?`, `fuelType String?`, `modelYear Int?`, `fitnessExpiry DateTime?`, `permitExpiry DateTime?`, `pucExpiry DateTime?`
     - New model **`DriverAvailabilityLog`** (`driverId`, `previousStatus`, `newStatus`, `durationSec`, `source`, `startedAt`, `endedAt`) for accurate Online / Idle / Busy / Offline utilization histograms.
     - New model **`KycReviewHistory`** (`driverId`, `reviewerUserId`, `reviewerName`, `action`, `previousStatus`, `newStatus`, `reason`, `documentType`, `createdAt`) for fast relational KYC audit & SLA reporting.
  2. **Trip, Dispatch & Corporate Route Lifecycle Telemetry:**
     - `Trip`: add `arrivedAt DateTime?`, `otpVerifiedAt DateTime?`, `noShowMarkedAt DateTime?`, `actualDistanceM Int?`, `actualDurationSeconds Int?`, `waitTimeSeconds Int?`, `cancellationReason String?`
     - `CorporateRoute`: add `startedAt DateTime?`, `completedAt DateTime?`, `actualDistanceMeters Int?`, `actualDurationSeconds Int?`
     - New model **`TripPosition`** (`tripId`, `driverId`, `latitude`, `longitude`, `speedKph`, `heading`, `accuracyM`, `recordedAt`) for marketplace GPS replay & post-trip route variance audit.
     - New model **`DispatchWave`** (`requirementId`, `waveNumber`, `radiusKm`, `candidatesFound`, `offersSent`, `outcome`, `dispatchedAt`, `completedAt`) for dispatch wave funnel diagnostics.
     - New model **`TripSosAlert`** (`tripId`, `triggeredByUserId`, `triggeredByRole`, `latitude`, `longitude`, `status`, `acknowledgedAt`, `acknowledgedById`, `resolvedAt`, `resolvedById`, `notes`) covering on-demand trips symmetrically with `CorporateSosAlert`.
  3. **Financial, Invoicing & Sync Reliability:**
     - `DriverSubscriptionPayment`: add `status String @default("SUCCESS")` (`PENDING | SUCCESS | FAILED | REFUNDED`)
     - `CorporateInvoice`: add `dueDate DateTime?`, `paidAt DateTime?`, `paymentRef String?`
     - New model **`BankAccount`** (`ownerType` [`DRIVER | FLEET`], `ownerId`, `accountHolderName`, `accountNumber`, `ifsc`, `bankName`, `upiId`, `verificationStatus`, `verifiedByUserId`, `verifiedAt`, `rejectionReason`, `isPrimary`) unifying Driver/Fleet banking & verification trails.
     - New model **`Refund`** (`paymentId`, `requirementId`, `vendorId`, `amount`, `reason`, `status`, `gatewayRefundId`, `processedById`, `processedAt`)
     - New model **`PaymentWebhookEvent`** (`provider`, `eventId` unique, `eventType`, `payload`, `status`, `errorMessage`, `retryCount`, `receivedAt`, `processedAt`)
     - New model **`SyncJobLog`** (`jobType`, `targetType`, `targetId`, `reference`, `status`, `errorMessage`, `attemptCount`, `retriedByUserId`, `retriedByName`, `lastAttemptAt`, `resolvedAt`) backing `Doc 2 §5`.
  4. **Identity, Support, Safety & App Releases:**
     - `User`: add `lastLoginAt DateTime?`, `lastActiveAt DateTime?`, `acquisitionSource String?`, `acquisitionMedium String?`, `acquisitionCampaign String?`
     - `AuditLog`: add `tenantId String?`, `correlationId String?`, `beforeState Json?`, `afterState Json?`
     - `Dispute`: add `assignedToUserId String?`, `assignedToName String?`, `assignedAt DateTime?`, `slaMinutes Int?`
     - `FleetSupportTicket`: add `assignedToUserId String?`, `assignedToName String?`, `assignedAt DateTime?`, `slaMinutes Int?`
     - `CorporateSosAlert`: add `acknowledgedById String?`
     - New model **`LoginAttempt`** (`identifier`, `userId`, `channel`, `success`, `failureReason`, `ipAddress`, `userAgent`, `createdAt`)
     - New model **`AppVersionConfig`** (`platform`, `latestVersionName`, `latestVersionCode`, `minSupportedVersionCode`, `forceUpdate`, `releaseNotes`, `apkUrl`, `playStoreUrl`, `isActive`)

### WP 2.2 — Driver & KYC Telemetry Emitters
- **`apps/api/src/modules/drivers/drivers.service.ts`**:
  - On `updateAvailability`: append `DriverAvailabilityLog` transitions with computed `durationSec` from previous log interval; safely persist `heading`, `speedKph`, `gpsAccuracyM` in `reportLocation`.
- **`apps/api/src/modules/admin/admin.service.ts`**:
  - On `verifyDriver`, `uploadDriverDocument`, `removeDriverDocument`, `updateDriverStatus`: emit relational `KycReviewHistory` rows alongside `AuditLog`, and read/merge `KycReviewHistory` + `AuditLog` in `getDriverDetails`.

### WP 2.3 — Trip, Dispatch & Corporate Route Emitters
- **`apps/api/src/modules/trips/trips.service.ts`**:
  - On `arrive`: stamp `arrivedAt`.
  - On `startTrip`: stamp `otpVerifiedAt` and compute `waitTimeSeconds` (`startedAt - arrivedAt`).
  - On `updateLocation`: persist `heading`/`speedKph`/`gpsAccuracyM` on `Driver` + throttled `TripPosition` rows alongside `TripEvent`.
  - On `completeTrip`: compute `actualDurationSeconds` (`completedAt - startedAt`) and `actualDistanceM` from persisted breadcrumbs / `selectedRouteDistanceM`.
  - On `cancelTrip` / `markNoShow`: persist `cancellationReason` and `noShowMarkedAt`; transition `DriverAvailabilityLog` cleanly on completion/cancellation.
- **`apps/api/src/modules/dispatch/dispatch.service.ts`**:
  - Log `DispatchWave` rows per progressive wave (`waveNumber`, `radiusKm`, `candidatesFound`, `offersSent`, `outcome`).
- **`apps/api/src/domains/corporate/execution/corporate-trip-execution.service.ts`**:
  - Populate `CorporateRoute.startedAt`, `completedAt`, `actualDurationSeconds`, and `actualDistanceMeters` across route start/completion transitions.

### WP 2.4 — Financial, Sync, Auth, Support & App Config Instrumentation
- **`apps/api/src/modules/audit/audit.service.ts`**: Support `tenantId`, `correlationId`, `beforeState`, `afterState` cleanly.
- **`apps/api/src/modules/auth/auth.service.ts`**: Update `User.lastLoginAt` / `lastActiveAt` and emit non-blocking `LoginAttempt` records across `login`, `verifyOtp`, `socialAuth`.
- **`apps/api/src/modules/payments/payments.service.ts` & `subscriptions.service.ts`**: Record `PaymentWebhookEvent`, `Refund`, and explicit `DriverSubscriptionPayment.status` (`SUCCESS` / `FAILED`).
- **`apps/api/src/modules/admin/admin.service.ts` & `apps/api/src/domains/fleet/fleet-admin-ops.service.ts`**: Read/write `SyncJobLog`, persist `Dispute.assignedToUserId` / `FleetSupportTicket.assignedToUserId` with `assignedAt`, and stamp `CorporateSosAlert.acknowledgedById` inside `apps/api/src/domains/corporate/safety/corporate-safety.service.ts`.
- **`apps/api/src/modules/app-update/app-update.service.ts`**: Query active `AppVersionConfig` row (env fallback preserved).

---

## Verification Checklist
1. `cd apps/api && npx prisma validate && npx prisma generate`
2. `cd apps/api && npx tsc --noEmit` (zero TypeScript errors)
3. `cd apps/api && npm test -- test/admin.service.spec.ts` + targeted unit specs for touched services
4. Confirm all new telemetry writers safely degrade (`catch` + warning log) if optional telemetry tables/columns have not yet been migrated in a downstream DB environment.
