# Phase 10 Final Handover Implementation Plan — Complete Audit Gap Closure

> **Scope:** Closes every verified remaining gap discovered during the full codebase-vs-documentation audit of `docs/enterprise-audit/00`–`10`, `PHASE_1`–`PHASE_9`, `DESIGN.md`, and `UX.md`.

---

## 1. Backend Completeness (`apps/api`)
1. **`dashboard-business.helper.ts`**:
   - Compute `activeDrivers (14d)` strictly from trips/availability in the last 14 days instead of lifetime `totalTrips > 0`.
   - Include `CorporateTenant` accounts alongside `Vendor` accounts inside `decliningParticipants`.
2. **`trip-lifecycle.helper.ts` & `assignments.service.ts`**:
   - Include Phase 2 `Trip` actuals (`arrivedAt`, `otpVerifiedAt`, `actualDistanceM`, `actualDurationSeconds`, `waitTimeSeconds`, `cancellationReason`) and `arrivalDelayMinutes` in `getTripLifecycleDetail`.
   - Include wave-by-wave `dispatchWavesList` inside `getRequirementsOverview`.
   - Return `pickupAddress`, `dropAddress`, `assignedRate`, `vehicleModel`, and `tripId` inside `AssignmentsService.listAssignments`.
3. **`admin.service.ts` & `fleet-admin-ops.service.ts`**:
   - Read and merge `KycReviewHistory` rows chronologically inside `AdminService.getDriverDetails`; write `KycReviewHistory` on `suspendDriver` & `reactivateDriver`.
   - Include `slaMinutes` on On-Demand `getSupportTickets` and Fleet `mapAdminTicketSummary`.
4. **`app-update.service.ts`, `trips.service.ts`, `payments.service.ts`, `auth.service.ts`**:
   - Filter `AppUpdateService.getVersionInfo` by `query.platform` when provided before falling back to any active record.
   - Persist `Trip.noShowMarkedAt` safely inside `TripsService.reportNoShow`.
   - Update `PaymentWebhookEvent` to `PROCESSED` / `FAILED` in `PaymentsService`.
   - Record `LoginAttempt` on `adminLogin` & `verifyOtp`, and update `lastActiveAt` on token refresh in `AuthService`.

---

## 2. Admin UI Completeness (`apps/admin`)
1. **Navigation & Operations**:
   - Add `/safety/sos` (`Safety SOS`) entry to `Sidebar.tsx`.
   - Render `dispatchWaves`, `events`, `arrivalDelayMinutes`, and Phase 2 actuals inside `TripLifecycleDrawer.tsx`.
   - Render `dispatchWavesList` timeline inside `/requirements`, real route/rate/trip link in `/assignments`, and weekly trip frequency chart in `/trips`.
2. **Verifications, Support & Payouts**:
   - Add drag-and-drop zone to `AdminDriverDocumentUploader.tsx`.
   - Align `/disputes` toolbar (`Search | All Categories | Status | Reset`), add SLA badge + attachments + activity timeline inside `/support` (Corporate & On-Demand drawers) and `FleetSupportDesk.tsx`, standardize `FleetPayoutsDesk.tsx` statuses (`PROCESSING`, `FAILED`), and add date/reset filters to `CorporatePayoutBatchesDesk.tsx`.
3. **Corporate, Fleet, Vendor, Credit Notes & SOS**:
   - Render `holidays`, `telemetryHealth.lastPingAt`, `customBookings30d` in `CorporateEtsIntelligenceSection.tsx`.
   - Render `shiftSummary.completed/cancelled` & `driverHealth` in `FleetIntelligenceTab.tsx`, and `cadence.avgWeeklyBookings/daysSinceLastBooking` in `VendorIntelligenceSection.tsx`.
   - Render `creditNotes` list inside `CorporateBillingAndSubscriptionsTab.tsx`.
   - Subscribe to `admin:safety` SSE & fix blank `MARKETPLACE_TRIP` empty state + error banner in `safety/sos/page.tsx`.
4. **Error States, Semantic Landmarks & CSS Tokens**:
   - Define missing CSS aliases (`--bg-input`, `--bg-card-nested`, `--color-primary`, `--color-error`, `--border-color`, `--bg-surface-rgb`) in `style.css` for full Light + Black/Grey Dark Mode parity.
   - Strip forbidden page `maxWidth` wrappers and use semantic `<main className="admin-page">` across `PricingMatrixWorkspace.tsx`, `companies/page.tsx`, `companies/[id]/page.tsx`, `vendors/[vendorId]/fulfillment/page.tsx`, `route-earnings/page.tsx`, and `UsersAndVendorsView.tsx`.
   - Replace hardcoded `#ffffff` active button pills and hex colors in `fleets/page.tsx`, `finance/page.tsx`, `support/page.tsx`, `safety/sos/page.tsx`, `feature-flags/page.tsx`, and add `<ErrorState />` on initial load failure across `finance`, `business-insights`, `settlements`, `audit`, `coupons`, `blogs`, and `disputes`.

---

## 3. Final Verification
- Run `apps/api`: `npx tsc --noEmit` + full targeted Jest suites (`admin.service.spec.ts`, `trips.service.spec.ts`, `notifications.service.spec.ts`, `coupons-blogs-phase9.spec.ts`, `fleet-admin-ops.spec.ts`, `payments.service.spec.ts`).
- Run `apps/admin`: `npm run typecheck`, `npx eslint src`, and `npm run build` cleanly with `0` errors.
