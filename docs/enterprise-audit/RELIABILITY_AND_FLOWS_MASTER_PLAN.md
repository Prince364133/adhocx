# AdhocX Reliability, Flows & Financial Integrity — Multi-Phase Implementation & Verification Plan

**Created:** 2026-12-09  
**Scope:** `apps/mobile`, `apps/employee_app`, `apps/api`, `apps/fleet`, `apps/admin`, `packages/contracts`  
**Workflow:** Execute one phase at a time; after each phase, run its dedicated test scripts and simulations before proceeding to the next phase.

---

## Executive Audit Findings Summary

| # | Reported Issue | Confirmed Root Cause(s) in Codebase |
|---|---|---|
| 1 | **Offline screen missing / not instant** (`apps/mobile`, `apps/employee_app`) | Both `pubspec.yaml` files declare `connectivity_plus: ^6.1.4`, but **neither app imports or uses it**. `EdgeCaseManager` (`apps/mobile/lib/services/edge_case_manager.dart`) only toggles `_isNetworkOnline` from a dev debug widget, and `AppScaffold` only wraps 2 screens. `apps/employee_app` has no offline UI or listener at all. |
| 2 | **Incoming trip bottom sheet delayed vs ringing; ringing continues after accept/decline/skip; timer persists** (`apps/mobile`) | `FcmService.onMessage` (`fcm_service.dart:133-141`) plays sound & returns early, forcing UI to wait for SSE. `showIncomingOffer` (`global_dispatch_overlay_service.dart:535-604`) plays sound before async overlay checks, and `IncomingRequirementBottomSheet.initState()` plays it a 2nd time. `OpportunityOfferScreen` never calls `DispatchSoundPlayer.stopAlert()`, doesn't auto-close on expiry/cancel SSE, and `DispatchSoundPlayer` lacks an async concurrency lock. Overlay isolate (`driver_bubble_overlay.dart`) runs its own `_overlayAudioPlayer`, and `dismissCurrentOffer()` exits early when `_isShowingOffer` was reset in background mode. |
| 3 | **Notification icon wrong & lat/lng shown instead of address** (`apps/mobile`, `apps/api`) | `AndroidManifest.xml:94-96` & `local_notification_service.dart` use `@drawable/adhocx_notification_mark` (a plain `X` cross) instead of official AdhocX logo (`ic_stat_adhocx` / `notification_icon`), and `largeIcon` passes `@mipmap/ic_launcher` incorrectly. `TripsService.startTrip` (`trips.service.ts:871-875`) emits raw `{ latitude, longitude }` as `pickupLocation` with no `address`; `RequirementsService.createRequirement` doesn't sanitize coordinate strings in address fields. |
| 4 | **Requirement detail shows 1 wave instead of 3** (`apps/api`, `apps/mobile`) | `RequirementsService.getRequirementDetails` (`requirements.service.ts:605-726`) does not query or return `dispatchWaves` / `waveNumber`. `DispatchService.runDispatchWave` (`dispatch.service.ts:602-607`) skips writing `DispatchWave` rows for empty radius-widening attempts. Mobile `user_requirement_details_screen.dart:380-539` renders a flat deduplicated offer list instead of per-wave history. |
| 5 | **Forgot password doesn't show password reset after OTP verification** (`apps/mobile`, `apps/api`) | `ForgotPasswordOtpScreen` calls `AuthService.verifyOtp()` (`auth_service.dart:546-552`), which logs the user in and triggers `GoRouter` redirect (`app_routes.dart:566-733`) away from `/reset-password` (public-only route) straight to Home. Backend `AuthService.resetPassword` (`auth.service.ts:1727-1823`) also fails to enforce `PASSWORD_RESET` OTP purpose, checks attempt limits after matching, swallows `NotFoundException`, and skips active-status checks. |
| 6 | **Fleet referral code auto-applied during driver onboarding** (`apps/mobile`, `apps/api`) | `OnboardingProvider.reset()` (`onboarding_provider.dart:816`) is never called on logout/account switch; `hydrateFromUser` copies `fleetCode`/`referralCode`; `onboarding_personal_screen.dart:982-1079` renders read-only banners with no clear button and still submits hidden `onboarding.fleetCode`; `sign_up_screen.dart` saves invalid `FLT` codes; backend `submitKyc` (`drivers.service.ts:1138`) auto-applies `existingKyc.draftFleetCode` (never cleared even after fleet removal). |
| 7 | **Vendor wallet cancellation logs + 50/50 split + Admin/Fleet visibility** (`apps/api`, `apps/mobile`, `apps/fleet`, `apps/admin`) | `payments.service.ts:805` marks any description containing `"cancel"` as `status: 'CANCELLED'` (even refunds); no separate `DEBIT` fine row is logged; mobile `user_payments_screen.dart:683-783` hides `+`/`-` and badges refunds as `'CANCELLED'`. Split is currently **100% driver / 0% platform** (`postOtpDriverCompensationInr = 100`). `cancelTrip` leaks compensation in push/SSE to fleet drivers (`trips.service.ts:1766-1809`). `FleetFinanceService.getEarnings()` & `FleetAdminOpsService` ignore `DRIVER_CANCEL_COMPENSATION` fleet ledger rows. `AdminService.getFinanceDashboard` & `apps/admin/src/app/finance/page.tsx` do not track cancellation fines, 50% driver share, or 50% AdhocX profit. |
| 8 | **Driver trust points (`trustScore`) bugs** (`apps/api`) | `DriversService.getTrustScoreBreakdown` (`drivers.service.ts:1584, 1780-1789`) penalizes **all** `CANCELLED` trips (including vendor/admin cancellations) in completion rate and pushes `-3.0 pts` into `scoreHistory` (mismatching `-5.0` in `trips.service.ts:1614`), while fabricating unpersisted review/cooldown/milestone entries. Missing persisted `TrustScoreHistory` ledger and real mutations for reviews, punctuality, milestones, disputes/SOS, and no-shows. |
| 9 | **Weak server-side notification validation** (`apps/api`) | `NotificationsController.streamEvents` (`notifications.controller.ts:46-76`) only authorizes `corporate:*` channels (leaving `user:*`, `driver:*`, `vendor:*`, `trip:*`, `admin:*` open to any user). `unregisterDeviceToken` lacks `userId` ownership check; `registerDeviceToken` steals tokens; `BroadcastPushDto`/`TestPushDto`/`AudienceFilterDto` lack length/array/scheme/enum bounds; `getInAppNotifications` lacks `limit` clamping; `markAsRead`/`trackInteraction` lack `ParseUUIDPipe`; quiet hours are never enforced. |
| 10 | **100m geofence validation gaps** (`apps/api`) | `startTrip` (`trips.service.ts:821-851`) has **no 100m geofence check**; `dto.accuracyM` is never validated; `resolveTripPosition` (`trips.service.ts:2401-2420`) blindly trusts client `dto.currentLocation` without freshness/jump checks and skips staleness when `lastLocationAt` is null; `0`/null trip coordinates silently bypass geofencing. |

---

## Phase 1 — Instant Offline Detection & Connectivity Gate (`apps/mobile` + `apps/employee_app`)

### Implementation Scope
1. **Shared Connectivity Monitor (`apps/mobile/lib/services/connectivity_service.dart` & `apps/employee_app/lib/services/connectivity_service.dart`)**:
   - Subscribe to `Connectivity().onConnectivityChanged` (`connectivity_plus`).
   - Verify actual internet reachability via lightweight DNS/socket probe (`InternetAddress.lookup` / API `/health` ping) on state changes and retry presses so captive portals / dead Wi-Fi are detected immediately.
   - Hook HTTP client / `Dio` / `http` error handlers (`SocketException`, `TimeoutException`) to trigger an immediate reachability re-check.
2. **`apps/mobile` Offline Gate**:
   - Wire `ConnectivityService` into `EdgeCaseManager` (`apps/mobile/lib/services/edge_case_manager.dart`) so `isNetworkOnline` reflects real connectivity and `retryNetworkConnection()` performs a real probe.
   - Render `NetworkOfflineWidget` at the root `MaterialApp.builder` level (`apps/mobile/lib/main.dart`) so **every** screen (driver, vendor, onboarding, auth) immediately shows the offline screen/banner when offline and auto-recovers when back online.
3. **`apps/employee_app` Offline Gate**:
   - Create `EmployeeOfflineScreen` / banner widget (`apps/employee_app/lib/widgets/network_offline_overlay.dart`) matching `apps/employee_app` design tokens.
   - Wrap `EmployeeApp` (`apps/employee_app/lib/app.dart`) `MaterialApp.builder` so offline state immediately displays the offline screen with a working `"Turn on internet / Retry"` action.

### Phase 1 Test Scripts & Simulation Cases
- `apps/mobile/test/services/connectivity_service_test.dart`:
  - Simulates Wi-Fi/Mobile disconnect -> asserts `isOnline == false` and root `NetworkOfflineWidget` renders within 1 frame.
  - Simulates reconnect + retry probe success -> asserts `isOnline == true` and offline overlay dismisses.
  - Simulates `SocketException` -> asserts immediate re-probe flips offline state when unreachable.
- `apps/employee_app/test/connectivity_gate_test.dart`:
  - Same offline/online transition & widget rendering assertions for `EmployeeApp`.

---

## Phase 2 — Incoming Trip Alerting, Ringing Lifecycle, Notification Icon & Address (`apps/mobile` + `apps/api`)

### Implementation Scope
1. **Foreground vs. Background/Closed Routing (`apps/mobile`)**:
   - **App in Foreground**: In `FcmService.onMessage` (`fcm_service.dart`) and `GlobalDispatchOverlayService.showIncomingOffer` (`global_dispatch_overlay_service.dart`), when `AppLifecycleState.resumed`, navigate **directly** to `OpportunityOfferScreen` (`/offers/:id`) and trigger `DispatchSoundPlayer.playIncomingOfferAlert()` in sync (removing the early `return` delay in `FcmService` and eliminating duplicate calls in `IncomingRequirementBottomSheet.initState()`).
   - **App in Background / Closed**: Keep `DriverAssistiveBubbleOverlay` / bottom sheet + full-screen/heads-up local notification (`LocalNotificationService.showIncomingRideNotification`) synchronized with sound.
2. **Zero-Leak Ringing & Auto-Close (`apps/mobile`)**:
   - Add an async operation token / mutex in `DispatchSoundPlayer` (`dispatch_sound_player.dart`) so any `stopAlert()` call cancels in-flight `playIncomingOfferAlert()` calls before `.play()` begins looping.
   - Call `DispatchSoundPlayer.stopAlert()` + `LocalNotificationService.cancelAll()` unconditionally in `OpportunityOfferScreen`: `_acceptOffer()`, `_declineOffer()`, timer expiration (`_secondsRemaining == 0`), and `dispose()`.
   - Fix `GlobalDispatchOverlayService.dismissCurrentOffer()` (`global_dispatch_overlay_service.dart:628`) to **always** broadcast `DISMISS_OFFER` to the overlay isolate (`DriverAssistiveBubbleOverlay`) regardless of `_isShowingOffer`.
   - Subscribe `OpportunityOfferScreen` to `OFFER_EXPIRED` / `OFFER_CANCELLED` / `OFFER_TAKEN` stream events and auto-pop the screen + stop audio immediately when triggered or when countdown hits `0`.
3. **Official Notification Logo Icon (`apps/mobile`)**:
   - Replace `@drawable/adhocx_notification_mark` in `AndroidManifest.xml:94-96` and `local_notification_service.dart:43,224,277,335` with the official AdhocX monochrome notification icon (`ic_stat_adhocx` / `notification_icon`), and fix `largeIcon` resource resolution.
4. **Real Address Instead of Lat/Lng in Notifications (`apps/api`)**:
   - Update `TripsService.startTrip` (`trips.service.ts:871-875`) to emit `pickupAddress: updated.requirement?.pickupAddress || 'Pickup Location'` alongside `pickupLocation`.
   - In `RequirementsService.createRequirement` (`requirements.service.ts:259-264`), detect raw coordinate strings (e.g. `/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/`) and reject or replace with reverse-geocoded/sanitized human-readable address.

### Phase 2 Test Scripts & Simulation Cases
- `apps/mobile/test/services/dispatch_sound_and_offer_test.dart`:
  - Rapid `playIncomingOfferAlert()` followed by `stopAlert()` -> verifies player never starts looping after cancel token invalidation.
  - `OpportunityOfferScreen` widget test:
    - Accept -> stops sound, cancels notification, pops screen.
    - Decline -> stops sound, cancels notification, pops screen.
    - Countdown reaches `0` -> stops sound, auto-pops screen.
    - `OFFER_CANCELLED` / `OFFER_EXPIRED` event -> stops sound, auto-pops screen.
- `apps/api/test/phase2-notification-address.spec.ts`:
  - Verifies `TRIP_STARTED` event and dispatch push payloads contain human-readable `pickupAddress`/`dropAddress` and never raw `lat, lng` strings.

---

## Phase 3 — 3-Wave Dispatch Visibility & Requirement Detail Page (`apps/api` + `apps/mobile`)

### Implementation Scope
1. **Backend Wave Persistence & API Response (`apps/api`)**:
   - In `DispatchService.runDispatchWave` (`dispatch.service.ts:597-902`), persist a `DispatchWave` record for **every** wave attempt executed (including empty-driver radius-widening attempts 1..N with `driversNotified: 0, status: 'NO_DRIVERS_FOUND'`), and keep `requirement.dispatchWaves` accurate.
   - Ensure vendor auto-dispatch runs up to 3 waves when drivers are not found, then exposes retry eligibility (`canRetryDispatch: true`, `autoRetryLimit: 3`).
   - Update `RequirementsService.getRequirementDetails` (`requirements.service.ts:605-726`) and `RequirementDetailResponseDto` (`packages/contracts/src/dtos/requirement.dto.ts`) to return `dispatchWavesList` (ordered by `waveNumber`), `totalWavesTriggered`, `canRetryDispatch`, and `waveNumber` on each offer.
2. **Mobile Requirement Detail Page (`apps/mobile/lib/user/requirements/user_requirement_details_screen.dart`)**:
   - Group approached drivers & status by `Wave 1`, `Wave 2`, `Wave 3` using `req['dispatchWavesList']` (with fallback to `offers[].waveNumber`).
   - Show wave count (`3 Waves Run`), per-wave radius, timestamp, and driver count, plus a clear `"Retry Dispatch"` CTA once 3 waves complete without acceptance.

### Phase 3 Test Scripts & Simulation Cases
- `apps/api/test/phase3-dispatch-waves.spec.ts`:
  - Simulates 3 consecutive dispatch waves (e.g. Wave 1: 0 drivers, Wave 2: 0 drivers, Wave 3: 2 drivers) -> asserts `DispatchWave` has 3 rows (`waveNumber` 1, 2, 3) and `GET /requirements/:id` returns `totalWavesTriggered: 3` and all 3 entries in `dispatchWavesList`.
- `apps/mobile/test/user/requirement_waves_widget_test.dart`:
  - Renders `UserRequirementDetailsScreen` with 3 waves -> asserts `Wave 1`, `Wave 2`, `Wave 3` sections and retry prompt are displayed.

---

## Phase 4 — Forgot Password Reset & Onboarding Referral/Fleet Code Fix (`apps/api` + `apps/mobile`)

### Implementation Scope
1. **Forgot Password & In-App Password Update (`apps/api` + `apps/mobile`)**:
   - **API (`auth.service.ts:1727-1823`, `auth.service.ts:1040-1100`)**:
     - When `verifyOtp` is called with `purpose: 'PASSWORD_RESET'`, issue a short-lived `resetToken` (stored in Redis under `pwd_reset_verified:<phone>`) **without** logging the user in or returning access/refresh tokens.
     - Update `resetPassword` to require `PASSWORD_RESET` verification (`otp_purpose === 'PASSWORD_RESET'` or `resetToken`), enforce `enforceAttemptLimit` **before** OTP comparison, rethrow `BadRequestException`/`NotFoundException`, and verify user account is active (`!SUSPENDED` / `!BANNED`).
   - **Mobile (`apps/mobile`)**:
     - Update `ForgotPasswordOtpScreen` (`08_forgot_password_otp_screen.dart`) to call a non-authenticating `verifyPasswordResetOtp()` method on `AuthService` and navigate to `ResetPasswordScreen` (`09_reset_password_screen.dart`) without triggering `GoRouter` home redirect.
     - Add an authenticated **Change Password** route/screen accessible from Profile/Settings in `apps/mobile` (`POST /auth/password/change` or `reset`).
2. **Stop Auto-Applying Fleet Referral Code (`apps/mobile` + `apps/api`)**:
   - **Mobile**:
     - Call `OnboardingProvider.reset()` on logout and before starting a new user session; stop auto-hydrating `fleetCode`/`referralCode` unless explicitly active on server.
     - In `onboarding_personal_screen.dart:982-1079`, allow the user to edit/clear any `fleetCode` or `referralCode` (never lock into hidden read-only submission).
     - In `sign_up_screen.dart:131-150`, only store `fleetCode` if `checkFleetCode` succeeds with `valid: true`.
   - **Backend (`drivers.service.ts`)**:
     - In `submitKyc` (`drivers.service.ts:1138`), **only** apply `dto.fleetCode` explicitly passed in the request (do not silently fall back to stale `existingKyc.draftFleetCode`), and clear `draftFleetCode` from `kycDocuments` once assigned or removed by fleet.
     - Guard `updateProfile` (`drivers.service.ts:694-701`) so `referralCode` and `fleetCode` are mutually exclusive.

### Phase 4 Test Scripts & Simulation Cases
- `apps/api/test/phase4-auth-and-onboarding.spec.ts`:
  - `LOGIN` OTP submitted to `/auth/reset-password` -> rejected (`400`).
  - `PASSWORD_RESET` OTP verified -> returns reset authorization without issuing login session -> `resetPassword` updates password hash.
  - `submitKyc` after fleet removal without `dto.fleetCode` -> driver stays independent (`fleetId === null`).
- `apps/mobile/test/auth/forgot_password_and_onboarding_test.dart`:
  - Verifies `OnboardingProvider.reset()` clears `fleetCode` & `referralCode` and `verifyPasswordResetOtp` does not authenticate user prematurely.

---

## Phase 5 — Cancellation 50/50 Split, Vendor Wallet Logs, Fleet Portal Earnings & Admin Dashboard (`apps/api`, `apps/mobile`, `apps/fleet`, `apps/admin`)

### Implementation Scope
1. **50/50 Cancellation Fee Split (`apps/api/src/modules/trips/trips.service.ts`, `trip-geofence.util.ts`)**:
   - Split `fineInr` into:
     - **50% Driver/Fleet Share** (`driverCompInr = Number((fineInr * 0.5).toFixed(2))`):
       - Independent driver: credit `driver.walletBalance` + `LedgerEntry` (`accountType: 'DRIVER'`, `referenceType: 'DRIVER_CANCEL_COMPENSATION'`).
       - Fleet driver (`isFleetDriver`): do **not** credit driver wallet; write `LedgerEntry` (`accountType: 'FLEET'`, `accountId: trip.driver.fleetId`, `referenceType: 'DRIVER_CANCEL_COMPENSATION'`, `metadata: { driverId, driverName, tripId, fineInr, sharePct: 50 }`).
     - **50% AdhocX Platform Profit** (`platformCompInr = Number((fineInr - driverCompInr).toFixed(2))`):
       - Write `LedgerEntry` (`accountType: 'PLATFORM'`, `accountId: 'PLATFORM'`, `entryType: 'CREDIT'`, `amount: platformCompInr`, `referenceType: 'CANCELLATION_PLATFORM_SHARE'`, `referenceId: trip.id`).
2. **Vendor Wallet Cancellation Charge & Refund Logs (`apps/api` + `apps/mobile`)**:
   - In `trips.service.ts`, write clear vendor ledger entries:
     - `DEBIT` (`TRIP_CANCELLATION_FINE`, `amount: fineInr`): `"Cancellation charge deducted for trip #XXX (₹{fineInr} fine from ₹{fare} fare)"`
     - `CREDIT` (`TRIP_POST_OTP_CANCEL_REFUND`, `amount: refundInr`): `"Cancellation refund credited for trip #XXX (Fare ₹{fare} − Charge ₹{fineInr} = Refund ₹{refundInr})"`
   - Fix `payments.service.ts:805` so `TRIP_*_CANCEL_REFUND` and `TRIP_CANCELLATION_FINE` return `status: 'COMPLETED'` (not `'CANCELLED'`), with explicit `transactionCategory` (`CANCELLATION_CHARGE` / `CANCELLATION_REFUND`).
   - Update `apps/mobile/lib/user/payments/user_payments_screen.dart` & `user_payment_history_screen.dart` to show `- ₹{fine}` (red Debit) and `+ ₹{refund}` (green Credit) with clear cancellation labels and filter option.
3. **Fleet Portal Visibility vs Fleet-Role Driver Restriction (`apps/api`, `apps/mobile`, `apps/fleet`)**:
   - In `trips.service.ts:1766-1809`, suppress `driverCompInr`, `fineAmountInr`, and `refundAmountInr` from push notifications and SSE payloads sent to `isFleetDriver` drivers.
   - In `FleetFinanceService.getEarnings()` (`apps/api/src/domains/fleet/portal/earnings-payouts/fleet-finance.service.ts`) and `FleetAdminOpsService` (`fleet-admin-ops.service.ts`), include `LedgerEntry` rows with `accountType: 'FLEET'` and `referenceType: 'DRIVER_CANCEL_COMPENSATION'` in `totalEarnings`, `availableBalance`, and itemized driver earnings breakdown.
   - Update `apps/fleet/src/app/earnings/page.tsx` to display driver-wise 50% cancellation compensation earned for the fleet.
4. **Admin Dashboard & Finance Tracking (`apps/api` + `apps/admin`)**:
   - Update `AdminService.getFinanceDashboard`, `dashboard-business.helper.ts`, and `finance-enterprise.helper.ts` to aggregate:
     - `totalCancellationFinesDeducted` (from Vendors)
     - `totalDriverCancellationShare` (50% shared to Drivers/Fleets)
     - `totalAdhocxCancellationProfit` (50% preserved in AdhocX profit)
     - Trip-level cancellation split list (`tripId`, `vendorName`, `driverName`, `fleetName`, `fineInr`, `driverShareInr`, `platformProfitInr`, `vendorRefundInr`).
   - Display these KPIs and table in `apps/admin/src/app/finance/page.tsx` (and `BusinessOverviewSection.tsx`).

### Phase 5 Test Scripts & Simulation Cases
- `apps/api/test/phase5-cancellation-50-50.spec.ts`:
  - **Scenario A (Independent Driver, Post-OTP Vendor Cancel, ₹500 fare, ₹100 fine)**:
    - Vendor ledger logs `-₹100` charge + `+₹400` refund (`status: 'COMPLETED'`).
    - Driver receives `+₹50` (`50%`); Platform ledger receives `+₹50` (`50%`).
  - **Scenario B (Fleet Driver, Post-OTP Vendor Cancel, ₹500 fare, ₹100 fine)**:
    - Fleet driver push/SSE omits ₹50 amount; driver `walletBalance` unchanged.
    - Fleet ledger receives `+₹50` with `driverId` metadata; `FleetFinanceService.getEarnings()` reflects `+₹50`; Platform ledger receives `+₹50`.
  - **Admin Finance aggregation**: Verifies `totalCancellationFinesDeducted === 200`, `totalDriverCancellationShare === 100`, `totalAdhocxCancellationProfit === 100`.

---

## Phase 6 — Driver Trust Points Overhaul, Strict Notification Validation, & Robust 100m Geofence (`apps/api`)

### Implementation Scope
1. **Driver Trust Points System (`apps/api`)**:
   - **Prisma Model (`TrustScoreHistory`)**: Add `TrustScoreHistory` (`driverId`, `delta`, `scoreBefore`, `scoreAfter`, `reasonCode`, `title`, `description`, `tripId`, `actorRole`, `createdAt`) + additive migration.
   - **Central `TrustScoreService` (`apps/api/src/modules/drivers/trust-score.service.ts`)**:
     - All mutations go through `TrustScoreService.adjustScore(...)` inside transactions (clamped `0..100`, recording `TrustScoreHistory`).
     - **Rules Matrix**:
       - `TRIP_COMPLETED`: `+0.5`
       - `ON_TIME_ARRIVAL` (`arrivedAt <= scheduledReportingTime`): `+0.25`
       - `LATE_ARRIVAL` (`> 15 min` late): `-1.0`
       - `OFFER_ACCEPTED`: `+0.25`
       - `OFFER_DECLINED_NEARBY` / `OFFER_EXPIRED_SEEN`: `-1.5`
       - `DRIVER_CANCEL_PRE_OTP`: `-5.0`
       - **`VENDOR_CANCEL` / `ADMIN_CANCEL`**: **`0.0` (NEVER deduct driver trust points!)**
       - `REVIEW_5_STAR`: `+1.0`, `REVIEW_4_STAR`: `+0.5`, `REVIEW_LOW_STAR (<=2)`: `-2.0` (wired into `ReviewsService.createReview`)
       - `TRIP_MILESTONE` (every 10/50 completed trips): `+2.0` / `+5.0`
       - `DISPUTE_UPHELD_AGAINST_DRIVER` / `DRIVER_NO_SHOW`: `-5.0`
   - Fix `DriversService.getTrustScoreBreakdown` (`drivers.service.ts:1541-1904`) to read real `TrustScoreHistory`, filter completion-rate penalties strictly by `cancelledByRole === 'DRIVER'`, and standardize default fallback to `100.0`.
2. **Strict Server-Side Notification Validation (`apps/api/src/modules/notifications/`)**:
   - `streamEvents`: Enforce channel ACL (`user:<id>` must match `req.user.id`; `driver:<id>` must own driver; `vendor:<id>` must own vendor; `trip:<id>` must be participant or ADMIN/OPS; `admin:*` requires ADMIN/OPS).
   - `unregisterDeviceToken`: Scope `where: { token, userId: user.id }`. `registerDeviceToken`: Validate token format/length and reject cross-user hijacking unless explicitly rotated.
   - DTOs (`notification.dto.ts`): Enforce `@MaxLength(120)` title / `@MaxLength(500)` body, `@ArrayMaxSize(500)` + `@IsUUID('4', { each: true })`, `@IsIn(['normal', 'high'])`, safe `https://` or `/`-relative URL validation, `HH:mm` regex on quiet hours + quiet-hours enforcement in `sendPushToUserSync`, `ParseUUIDPipe` on `:id` endpoints, `limit` clamped `1..100`, and `NotFoundException` when `updateMany.count === 0`.
3. **Robust 100m Geofence Validation (`apps/api/src/modules/trips/`)**:
   - Add 100m pickup geofence check to `TripsService.startTrip` (`trips.service.ts:821-851`).
   - In `resolveTripPosition` & `trip-geofence.util.ts`:
     - Enforce `accuracyM <= maxAccuracyMeters` (e.g. `120m`); reject noisy/spoofed `accuracyM`.
     - Require non-null `lastLocationAt` freshness (`<= maxLocationAgeSec`, default `90s`); never treat `null` `lastLocationAt` as fresh.
     - Add speed/teleportation sanity check against last recorded `TripPosition` / driver location (e.g. reject > 200 km/h jump over < 10s).
     - Do not silently skip geofence checks if coordinates are `0` or invalid; return clear `400` `INVALID_TRIP_COORDINATES` / `LOCATION_REQUIRED` / `OUTSIDE_100M_GEOFENCE` errors.

### Phase 6 Test Scripts & Simulation Cases
- `apps/api/test/phase6-trust-points.spec.ts`:
  - Simulates Vendor cancellation -> `driver.trustScore` unchanged (`0` deduction) and breakdown completion rate unaffected.
  - Simulates Driver cancellation (`-5.0`), Trip completion (`+0.5`), On-time arrival (`+0.25`), Late arrival (`-1.0`), 5-star review (`+1.0`), Low-star review (`-2.0`), Milestone (`+2.0`), and verifies `TrustScoreHistory` matches `driver.trustScore` 1:1.
- `apps/api/test/phase6-notification-validation.spec.ts`:
  - Unauthorized SSE channel (`driver:other`) -> `403`.
  - Unregistering another user's token -> no effect / `404`.
  - Invalid UUID, oversized payload (`> 500` chars), `limit=99999` clamping, invalid `HH:mm` quiet hours -> `400`.
- `apps/api/test/phase6-geofence-100m.spec.ts`:
  - Boundary simulations: `95m` passes `markArrived` & `startTrip` & `completeTrip`; `105m` fails with `OUTSIDE_100M_GEOFENCE`; stale location (`> 90s`) or `lastLocationAt: null` fails; `accuracyM: 250` fails; teleportation jump fails.
