# Driver, Vendor, and Employee Requirements: Gap Audit and Implementation Plan

**Audit date:** 2026-12-10  
**Scope:** Driver mobile app, employee app, API, vendor-facing requirement/wallet views, fleet portal, and admin portal.  
**Decision:** The request is **not fully complete**. A number of server and UI building blocks already exist, and several API simulations pass, but multiple user-visible requirements are not met end to end. Implementation is proceeding phase by phase; current changes and verification are recorded below.

## 1. Findings at a glance

| Requirement | Current state | Evidence and remaining gap |
|---|---|---|
| Detect offline state and show an offline screen | **Partial** | Both apps have connectivity services, full-screen offline UI, retry, and focused tests. Both services initialize `isOnline` to `true`, however, so a cold start can present the app as online until the initial interface/reachability check finishes. The live probe can take up to 5 seconds; an interface-up event is debounced for 600 ms. Cold-start, captive-portal, and measured detection latency are not covered comprehensively. |
| Show the incoming offer immediately, with one surface per app state | **Partial / user-visible gap** | Foreground routing to the full offer page and Android overlay presentation exist in `global_dispatch_overlay_service.dart`. A backgrounded app only gets the floating sheet if the overlay is already active. Without it, the service drops its active-offer state and relies on a notification; a bottom sheet is not guaranteed. The delivery path has not been measured across foreground, background, and terminated states. |
| Stop ringing and dismiss the offer immediately after accept, decline, or expiry | **Partial** | Alert-generation invalidation, explicit dismissal events, and several stop calls exist. However, the background FCM handler starts repeating vibration independently, and there is no end-to-end proof that every terminal server/client path stops it. The offer-page UI tests currently fail because they mount the screen without a `GoRouter`; their expiry/terminal expectations need to be updated to test immediate dismissal. |
| Use the real pickup address and official notification branding | **Address: incomplete; icon: configured, device verification needed** | The API sends `pickupAddress` and uses it in the server push body. The client local-notification path instead reads `pickupLocation` and stringifies it; when that is a map, it can render map contents rather than a human-readable address. Android local and FCM notification icon resources are configured (`ic_stat_adhocx` / `notification_icon`), but an on-device notification appearance check is still needed. |
| Show all dispatch waves and offer the retry after three automatic attempts | **Partial** | API detail mapping returns every stored wave, the vendor requirement screen renders every `waveLogs` row, and an API DTO test passes. The configured default is **5 waves**, not 3; production configuration must be checked and the requirement encoded in tests. Existing UI tests do not prove three actual dispatches, a retry after wave 3, or history across manual retries. |
| Reset password after OTP verification | **Mostly implemented; client flow needs an integration test** | The OTP screen routes to a reset-password form and the API has purpose-bound OTP/reset handling. Focused API reset suites pass. No mobile end-to-end test currently verifies OTP to new password to confirmation to successful sign-in route. The form's early minimum-length check says 6 while its field validator requires 8. |
| Do not auto-apply a fleet/referral code | **Incomplete** | Signup input is user-driven, but onboarding hydration restores `profile['fleetCode']` for drivers not already attached to a fleet, and the personal-details screen pre-populates that value into the code input and submits it. This conflicts with the requested "only apply what the user enters" rule. |
| Show vendor cancellation charges/refunds and split the fee 50/50 | **Backend mostly present; user-facing visibility incomplete** | Cancellation ledger entries, refund entries, split calculation, and an admin API aggregation have focused tests. The vendor wallet routes are hidden by default behind the wallet feature flag, so the vendor cannot necessarily see those entries in the normal app. The admin frontend does not call the cancellation-charge API. Fleet earnings show aggregate cancellation earnings overall and per driver, but not a trip-by-trip cancellation-compensation ledger. The split currently applies to chargeable post-OTP vendor cancellations inside the pickup radius; pre-OTP vendor cancellation is free/refunded. |
| Apply trust-point additions/deductions only to the correct actor and events | **Policy mostly present; mutation-path coverage incomplete** | Code and focused tests cover completion, accepted offers, nearby skips, clamping, and vendor-vs-driver cancellation history. The actual trip-cancellation mutation path (`-5` only for driver cancellation) is not directly verified in the cancellation simulation. Offer accounting catches/logs DB errors after some writes, so a partial failure can leave counters/points inconsistent while returning a normal decision. |
| Make the 100 m validation robust | **Server checks exist; boundary/source hardening needed** | Arrival, completion, vendor post-OTP cancellation, fresh server-stored GPS, coordinate-range validation, and an operational simulation exist. `haversineMeters` rounds before the threshold comparison, allowing distances below 100.5 m to round to 100 m. A valid client-supplied coordinate is accepted without freshness/accuracy metadata. Exact 100 m boundaries and invalid/stale client fixes need tests. |
| Strict server-side notification validation | **Incomplete** | `sendPushToUser` has a TypeScript payload shape and trip-offer offline-driver filtering, but no runtime type-specific payload validation. If the driver-status lookup throws, the code logs a warning while `allowPush` remains true. Offer identity/status/target-role checks and malformed-address/payload rejection need explicit server-side tests. |

### Additional verification blockers

- The dispatch-radius simulation currently has **7 failing tests and 12 passing tests**. The failing cases throw because their test DB fixture has no `driver.findUnique` stub, which the current dispatch path now calls. This is a simulation-fixture failure, not evidence that those seven production cases passed.
- Three `OpportunityOfferScreen` tests in `expired_offer_and_notifications_test.dart` fail with "No GoRouter found in context." The widget test fixture must use a router; the current tests do not validate production navigation/dismissal.
- `fleet-phase4.spec.ts` has two failing tests because its mocks omit `fleetShortfallRecord` and `digioVerification`. The other 61 tests in the same API run passed.

## 2. Current baseline verification

Commands were run from the repository root unless a `Set-Location` is shown.

| Command/suite | Result |
|---|---|
| API: `phase3-dispatch-waves`, `phase4-cancellation-charges`, `phase4b-trust-score`, `driver-behavior.service`, `trip-geofence-100m-simulation`, `driver-referral-flow`, `auth-security-hardening` | **7 suites / 64 tests passed** |
| Mobile: `connectivity_service_test.dart`, `dispatch_sound_and_offer_test.dart`, `driver_onboarding_strict_validation_test.dart` | **18 tests passed** |
| Employee app: `connectivity_gate_test.dart` | **2 tests passed** |
| API: `notifications.service.spec.ts`, `payments.service.spec.ts`, `fleet-phase4.spec.ts` | Notifications and payments passed; **2 fleet tests failed** due incomplete test mocks |
| API: `dispatch-radius.sim.spec.ts`, `phase4c-password-recovery.spec.ts` | Password recovery passed; dispatch simulation **7 failed / 12 passed** due missing mock method |
| Mobile: `expired_offer_and_notifications_test.dart` with related tests | Three offer-screen tests failed because their widget tree lacks `GoRouter`; other tests in the run passed |

These are targeted checks, not a full monorepo or device test. Passing unit tests do not establish push delivery timing, terminated-app behavior, or Android/iOS notification appearance.

## 2.1 Implementation progress

**Confirmed acceptance target:** the user confirmed three automatic dispatch attempts followed by a vendor retry. The local default is now three, but `DISPATCH_MAX_WAVES` can override it. The production environment override has not been inspected because this workspace does not provide authorized deployment configuration access and remains a release gate.

| Phase | Status and verification |
|---|---|
| 0 - Acceptance contracts and test harnesses | Fixture gaps in the dispatch-radius simulation and fleet finance tests are repaired. Offer expiry tests now mount under `GoRouter` and assert immediate page removal. API target suites pass (**29 tests**); the offer/notification Flutter suite passes (**8 tests**). Physical-device event-to-surface timing and production configuration remain release gates. |
| 1 - Offline detection | Both apps now start in a checking/offline state rather than assuming online, ignore stale probe completions, show a checking message during the initial probe, and use a 250 ms interface-event debounce with a 2 second reachability timeout. Focused mobile connectivity/offer suites pass (**16 tests**); employee connectivity tests pass (**7 tests**); targeted Flutter analysis reports no issues. A physical-network latency measurement remains outstanding. |
| 2 - Incoming offers and terminal cleanup | Server-side trip-offer validation now rejects malformed, mismatched, expired, unavailable, unverified, inactive, or non-driver targets and fails closed on DB errors. Foreground routes to the offer page; background attempts the overlay and falls back to an offer-scoped notification with a human-readable pickup address. Terminal FCM/SSE events stop alerts, cancel only the matching notification, and dismiss the matching surface. Focused API suites pass (**2 suites / 54 tests**), focused mobile offer/sound tests pass (**14 tests**), and targeted Flutter analysis reports no issues. Physical-device delivery timing, background/lock-screen behavior, overlay permission fallback, and branded icon rendering remain release gates. |
| 3 - Three-wave dispatch and retry history | The local default is three automatic waves. Empty-radius searches are persisted individually, each wave/offer is tagged with a retry attempt, manual retry is claimed only after exhaustion, and detail history is ordered and rendered by attempt/wave. Prisma schema validation, client generation, API typecheck, and four focused API suites pass (**66 tests**); the new wave-history Flutter widget tests pass (**2 tests**) and targeted Flutter analysis is clean. The additive Prisma migration must be applied in deployment; environment overrides must be checked before release. |
| 4 - Password reset and explicit-only onboarding codes | Reset validation now consistently requires 8 characters; OTP verification, invalid-length rejection, mismatch rejection, API failure retention, successful sign-in routing, and invalid-OTP rejection are covered in `password_recovery_flow_test.dart`. Driver profile hydration no longer imports fleet/referral codes into pending onboarding state, and clearing the code clears both provider values without falling back to stale state. The onboarding hydration test now verifies profile-provided fleet and own-referral codes remain unapplied while explicit in-session code entry is still supported. Focused mobile tests pass (**13 tests**) and targeted Flutter analysis reports no issues. |
| 5 - Cancellation ledger visibility, 50/50 split, and reporting | **Implementation complete; focused verification passing**. The vendor wallet flag-off state now keeps the base payments route accessible and exposes only a read-only cancellation ledger. Independent/fleet shares are fixed at 50/50 with odd-cent remainder retained by AdhocX. Admin and fleet cancellation reporting surfaces are implemented. API suites pass 38/38 tests, focused mobile suites pass 12/12 tests plus targeted Flutter analysis, admin typecheck passes, fleet typecheck passes, and fleet UI tests pass 2/2. Production/Razorpay and Prisma/deployment verification remain release gates. |
| 6 - Trust-point policy and atomic accounting | **Implemented and focused verification passing**. Driver/vendor cancellation history behavior is covered; offer counters, acceptance rate, trust updates, cooldown, and clamping are now accounted transactionally when Prisma transactions are available, with DB failures surfaced instead of success-shaped. |
| 7 - Exact 100 m enforcement and position validation | **Implemented and focused verification passing**. Geofence comparisons use unrounded distance. Explicit enforcement coordinates require finite, in-range, sufficiently accurate fixes; stale/fresh server positions remain age-validated. |
| 8 - Cross-surface release verification | **In progress / partial**. Automated API, mobile, admin, and fleet checks are passing; physical-device notification/offline/lifecycle and production deployment configuration remain release gates. |

For app lifecycle acceptance, "background" and normal process removal will be tested separately from force-stop. Android force-stop and iOS background-notification behavior are OS-controlled and must be recorded as platform limitations rather than promised as guaranteed immediate UI presentation.

## 3. Phased implementation and test plan

Each phase is a separate implementation/review gate. Add or repair the automated tests in the same phase as the code; do not mark a phase complete based only on the API response shape or a mocked UI.

### Phase 0 - Establish acceptance contracts and repair baseline test harnesses

**Work**
- Three automatic attempts followed by vendor retry are confirmed by the user. Document supported lifecycle/platform behavior for "app closed" (background, process removed, force-stopped, lock screen). Do not promise OS delivery where the OS prohibits it.
- Record the production `DISPATCH_MAX_WAVES` value without checking secrets into the repo.
- Repair the `dispatch-radius.sim.spec.ts` fixture to provide `driver.findUnique`; repair the fleet finance fixtures for the models now queried.
- Convert offer-screen widget tests to a `GoRouter` harness and align expiry expectations with immediate page removal.
- Capture baseline event-to-sound and event-to-visible-surface timing on a physical Android device.

**Tests / exit criteria**
- Re-run the failing baseline suites above; no fixture-induced failures remain.
- Confirm each acceptance scenario has an automated test or an explicitly recorded device-only test.
- Keep secrets, live customer data, and production credentials out of fixtures and output.

### Phase 1 - Offline detection at cold start and during use

**Likely files:** `apps/mobile/lib/services/connectivity_service.dart`, `apps/mobile/lib/main.dart`, `apps/mobile/lib/presentation/edge_cases/network_offline_widget.dart`, corresponding `apps/employee_app/lib/services/connectivity_service.dart`, `app.dart`, and existing connectivity tests.

**Work**
- Represent connectivity as unknown/checking until an initial interface and reachability result is available; prevent a false-online first frame.
- Make interface-down transitions immediate, constrain reachability/debounce latency, and ensure newer network events cannot be overwritten by a stale in-flight probe.
- Keep the full-screen offline UI and retry behavior consistent in both applications.

**Automated cases**
1. Cold start with no interface shows the offline gate without first rendering a usable online state.
2. Wi-Fi/mobile interface with no internet or captive portal resolves offline within the defined latency budget.
3. Network loss while foregrounded and while returning from background updates the gate.
4. A slow old "online" probe cannot overwrite a newer offline event; reconnect probe restores the app.
5. Retry shows checking state, ignores duplicate taps, and dismisses the gate only after a reachable response.
6. API transport failure flips offline; any valid HTTP response restores reachable state.

**Commands:**  
`Set-Location apps\mobile; flutter test test\services\connectivity_service_test.dart`  
`Set-Location apps\employee_app; flutter test test\connectivity_gate_test.dart`

### Phase 2 - One reliable incoming-offer surface and terminal cleanup

**Likely files:** `apps/mobile/lib/services/global_dispatch_overlay_service.dart`, `fcm_service.dart`, `local_notification_service.dart`, `utils/dispatch_sound_player.dart`, `presentation/opportunities_screen/opportunity_offer_screen.dart`, `presentation/dispatch_overlay/incoming_requirement_bottom_sheet.dart`, API dispatch/offer/notification paths, and Android notification resources/manifest.

**Work**
- Keep the foreground behavior as one full New Trip Offer page; background Android behavior should present the configured overlay sheet, with a clear OS-supported notification fallback where overlay is unavailable.
- Remove unnecessary waits/network fetches from the first-render path. Start the audio alert and first visible surface from the same accepted offer event; load extra detail after the first frame.
- Normalize address extraction (`pickupAddress`, nested `pickupLocation.address`, legacy string) before composing local notifications. Reject coordinates/map serialization as user-facing address text.
- Validate the server offer notification contract before storing or sending it: recognized type, required offer/requirement identifiers, status, target driver, expiry, and bounded/sanitized text/address.
- Use a notification identifier scoped to the offer so dismissing it does not cancel unrelated notifications. Ensure foreground and background vibration/audio have a shared terminal-stop path.
- On accept, decline/pass, expiry/auto-skip, remote cancellation, or replacement by another offer: stop audio/vibration, cancel only that offer notification, remove the page/sheet immediately, and ignore late FCM/SSE duplicates.
- Verify the configured notification icon on supported Android versions and retain the correct platform-specific behavior elsewhere.

**Automated cases**
1. Foreground FCM and SSE for the same offer produce exactly one page and one alert.
2. Foreground opens the offer page (not a bottom sheet); background with an active overlay opens one sheet.
3. Background without overlay uses the supported fallback, does not leave an orphaned looping alert, and allows notification tap navigation.
4. Measure event-received to first surface and event-received to sound start; target a single-frame/same-alert response and set a numeric budget during Phase 0.
5. Accept, decline, auto-expire, server-cancel, and dismiss each immediately stop sound/vibration, close the offer surface, and clear the matching notification.
6. Late duplicate or terminal-status payload cannot reopen an offer or restart ringing.
7. Address is rendered from valid address fields for both API push and SSE payloads; malformed/coordinate-only payloads do not stringify a map.
8. Server notification tests reject malformed/unauthorized trip offers and fail closed if the target driver status cannot be verified.
9. Device matrix: Android foreground/background/lock/normal process removal, notification permission denied, overlay permission denied; iOS notification behavior separately. Record force-stop limitations.

**Commands:**  
`Set-Location apps\mobile; flutter test test\services\dispatch_sound_and_offer_test.dart test\expired_offer_and_notifications_test.dart`  
`pnpm --filter @adhocx/api test -- --runInBand test/notifications.service.spec.ts test/offers.service.spec.ts`

### Phase 3 - Dispatch attempt count, history, and requirement detail

**Likely files:** `apps/api/src/modules/dispatch/dispatch.config.ts`, `dispatch.service.ts`, `requirements.service.ts`, `prisma/schema.prisma`, `apps/mobile/lib/user/requirements/user_requirement_details_screen.dart`, and API/UI wave tests.

**Work**
- Set and validate the automatic wave maximum to the confirmed three-attempt requirement; preserve a manual vendor retry after the third attempt.
- Persist every actual dispatch attempt, including no-supply outcomes. Add an attempt/retry identifier if repeated manual retries would otherwise create ambiguous duplicate `W1`/`W2` entries.
- Ensure detail responses return historical rows in stable attempt/time order, and present all waves grouped by attempt with outcome, radius, candidate count, offers sent, and timestamps.
- Keep retry controls available only after exhaustion and verify that a retry creates a new attempt without erasing prior history.

**Automated cases**
1. Three automatic waves persist and render as three rows, including a no-supply middle wave.
2. Automatic dispatch stops after wave 3 and sets the no-driver state; vendor retry is enabled.
3. Vendor retry begins a new attempt, preserves the first attempt's history, and gives the UI an unambiguous attempt/wave key.
4. Offer `waveNumber` agrees with its persisted wave and UI group.
5. Empty history returns an empty list; partial or duplicate input does not hide rows.
6. Dispatch simulations pass after repairing their mocks and cover no supply, widening radius, retry, and exhaustion.

**Planned test target (add in this phase):**  
`pnpm --filter @adhocx/api test --runInBand test/notifications.service.spec.ts test/phase3-dispatch-waves.spec.ts test/dispatch-radius.sim.spec.ts test/sequential-waterfall-dispatch.spec.ts`  
`Set-Location apps\mobile; flutter test --no-pub test\user_requirement_dispatch_waves_test.dart`

### Phase 4 - Password reset and explicit-only onboarding codes

**Likely files:** mobile forgot-password/OTP/reset screens, `services/onboarding_provider.dart`, `presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart`, signup/review submission, and existing auth/referral tests.

**Work**
- Add a client integration test for the full OTP to reset form to successful reset route. Align the password-length message and validator with the API policy.
- Do not pre-populate or submit referral/fleet codes from a profile or persisted onboarding draft unless the user explicitly opts in and confirms it. Keep fleet membership already established on the account distinct from a new fleet-code entry.
- Preserve manual code validation and prevent an empty/cleared field from being silently repopulated during profile hydration or back navigation.

**Automated cases**
1. Correct recovery-purpose OTP opens the new-password form; invalid/expired OTP does not.
2. Password mismatch, invalid length, empty OTP, and API error remain visible and do not navigate to sign-in as success.
3. Successful reset sends the verified OTP and new password, then returns to sign-in.
4. Profile contains an old/pending fleet code but an empty input remains empty and no code is submitted.
5. User-entered fleet/referral code validates and is submitted once; clearing it prevents submission.
6. Existing fleet driver's active fleet membership is not treated as a code to join another fleet.

**Planned test targets (add in this phase):**  
`pnpm --filter @adhocx/api test -- --runInBand test/phase4c-password-recovery.spec.ts test/auth-security-hardening.spec.ts test/driver-referral-flow.spec.ts`  
`Set-Location apps\mobile; flutter test test\password_recovery_flow_test.dart test\driver_onboarding_strict_validation_test.dart`

### Phase 5 - Cancellation ledger visibility, 50/50 split, and reporting

**Status:** Implemented and verified by the focused checks listed below. The vendor route stays read-only while `FeatureFlags.isVendorWalletEnabled` is false: top-up, balance summaries, payment history, and wallet operations remain hidden/blocked. The 50/50 split is fixed rather than environment-overridden.

**Likely files:** `apps/api/src/modules/trips/trips.service.ts`, `payments/payments.service.ts`, `admin/admin.service.ts` and controller, fleet finance service, `apps/mobile/lib/user/payments`, `apps/admin/src/app/finance`, `apps/fleet/src/app/earnings`, and corresponding tests.

**Work**
- Keep vendor debit/refund rows linked to the cancelled trip and clearly label total vendor charge, retained fee, driver/fleet share, platform share, and vendor refund.
- Decide how cancellation ledger access should work while the vendor wallet feature flag is disabled; do not bypass the payment-gateway safety gate by enabling top-up/payment behavior unintentionally.
- Wire the cancellation-charge endpoint into the admin dashboard and show the vendor, driver/fleet, trip, charged amount, refund, driver share, and AdhocX share with date filters.
- Add fleet-portal per-trip compensation details. Continue to keep fleet-driver compensation out of the individual fleet driver wallet; independent drivers may receive the driver ledger credit.
- Preserve exact 50/50 allocation (currency rounding included) and ensure the vendor is not debited twice when the fine was retained from the original prepaid hold.

**Automated cases**
1. Chargeable vendor post-OTP cancel produces one vendor charge, correct refund, and shares that sum exactly to the fee.
2. Pre-OTP free cancellation and non-chargeable roles produce no cancellation fine or compensation.
3. Independent driver receives only their share in the driver ledger; fleet driver gets a FLEET ledger entry and no personal-wallet credit.
4. Vendor wallet API and UI show charge/refund as completed, linked to the same trip, with the amount breakdown.
5. Admin aggregation and dashboard show per-trip rows and period totals; totals reconcile with ledger entries.
6. Fleet portal shows the driver, trip, and amount; driver app does not expose a fleet-owned compensation entry.
7. Fee values of zero, odd-cent values, and fees capped by the per-trip vendor charge reconcile with no duplicate posting.

**Planned test target (add in this phase):**  
`pnpm --filter @adhocx/api test -- --runInBand test/phase4-cancellation-charges.spec.ts test/payments.service.spec.ts test/fleet-phase4.spec.ts test/admin.service.spec.ts`  
`Set-Location apps\mobile; flutter test test\vendor_cancellation_ledger_test.dart`

**Verified test target:**
- API: 3 suites / 38 tests passed.
- Mobile: vendor cancellation ledger and vendor wallet-hidden suites passed 12/12 tests; targeted Flutter analysis for the Phase 5 files found no issues.
- Admin: `tsc --noEmit` passed.
- Fleet: shared contracts rebuilt; `tsc --noEmit` passed; earnings/incentives UI tests passed 2/2.

### Phase 6 - Trust-point policy and atomic accounting

**Status:** Implemented and passing focused trust/behavior tests. Point mutations are clamp-safe, cancellation actor separation is preserved, and offer outcome accounting uses one Prisma transaction where available. Database/accounting failures now throw rather than being logged as success-shaped decisions.

**Likely files:** `apps/api/src/modules/trips/trips.service.ts`, `dispatch/driver-behavior.service.ts`, `drivers/drivers.service.ts`, `dispatch/dispatch.config.ts`, and their specs.

**Work**
- Define one documented table of point-affecting actions/configuration and make score history match persisted deltas.
- Verify only driver-initiated cancellation deducts points; vendor/admin cancellation is neutral. Keep current configured completion, acceptance, nearby-decline, seen-expiry, and clamp behavior unless product confirms different values.
- Make offer outcome/point/counter writes transactionally consistent or safely idempotent; surface failures rather than returning a success-shaped decision after a partial DB failure.
- Clarify that rookie score display floors do not silently rewrite the persisted score.

**Automated cases**
1. Driver cancellation deducts the configured amount once; vendor/admin cancellation changes no driver points.
2. Trip completion awards the configured amount once despite retries/duplicate lifecycle events.
3. Offer accept, nearby decline, far decline, seen/unseen expiry, closed requirement, duplicate event, and concurrent event outcomes match the documented table.
4. Trust remains clamped to [0, 100]; event history and stored score reconcile.
5. Injected DB failure cannot mark an offer counted while omitting its corresponding point/counter mutation.

**Commands:**  
`pnpm --filter @adhocx/api test -- --runInBand test/phase4b-trust-score.spec.ts test/driver-behavior.service.spec.ts test/trips.service.spec.ts`

### Phase 7 - Exact 100 m enforcement and trustworthy positions

**Status:** Implemented and passing the 100 m operational simulation. Distance enforcement compares unrounded metres. Explicit arrival/completion coordinates require an accuracy value within the configured maximum; stale or missing server fixes fail closed.

**Likely files:** `apps/api/src/modules/trips/trip-geofence.util.ts`, `trips.service.ts`, `trip-geofence-monitor.service.ts`, DTO validation, and `trip-geofence-100m-simulation.spec.ts`.

**Work**
- Compare unrounded distance against the configured radius; round only for display/logging.
- Require valid, sufficiently fresh and sufficiently accurate coordinates for enforcement. Treat client coordinates as untrusted input unless accompanied by validated freshness/accuracy data; use the authoritative fresh server position where available.
- Keep missing, stale, malformed, non-finite, and out-of-range coordinates fail-closed for arrival, completion, and chargeable post-OTP cancellation.

**Automated cases**
1. Distances at 99.99 m and exactly 100.00 m are allowed; 100.01 m is blocked.
2. A value that rounds to 100 m but is actually over the threshold is blocked.
3. Missing, stale, inaccurate, NaN/infinite, out-of-range, and mismatched coordinate pairs fail closed.
4. GPS jitter does not duplicate proximity alerts or incorrectly unlock/lock cancellation.
5. Re-run the full lifecycle simulation for arrival, OTP, vendor cancellation, completion, and driver/fleet ledgers.

**Commands:**  
`pnpm --filter @adhocx/api test -- --runInBand test/trip-geofence-100m-simulation.spec.ts test/trips.service.spec.ts`

### Phase 8 - Cross-surface release verification

**Latest targeted verification (commit `8e0d9fc2`):** cancellation/report API suites passed **38 tests**; the corrected 100 m lifecycle simulation passed **4 tests**; vendor cancellation Flutter suites passed **12 tests** and targeted Flutter analysis reported no issues; admin and fleet typechecks passed; fleet earnings UI passed **2 tests**. The production mobile release workflow completed successfully and generated APK/AAB/iOS outputs. Production API/EC2, fleet, and marketing deployment workflows also completed successfully.

**Remaining verification blockers:**
- The full API CI job still fails: **14 suites / 35 tests failed**, with **135 suites / 1,749 tests passing** and 1 skipped suite. Failures include corporate lifecycle/billing/dispatch simulations, fleet endpoint matrix, Digio contract, and telemetry ingestion. The focused suites above pass, but these full-suite failures remain unclassified and must not be treated as passing.
- Apply the dispatch-attempt Prisma migration in each deployment environment.
- Verify and lock the production `DISPATCH_MAX_WAVES` value to 3.
- Physical Android/iOS lifecycle testing for foreground page, background sheet/notification fallback, sound stop, notification branding/address, and offline screens.
- Controlled multi-device timing and race simulations where OS behavior cannot be proven by unit/widget tests.
- Do not release until all targeted tests pass and each test failure is classified as a code defect or a corrected fixture, not waived.

## 4. Recommended order

Implement phases **0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8**. Phases 1 and 2 are the highest priority because they affect availability and live trip acceptance. Phase 5 depends on agreeing how the hidden vendor wallet should expose cancellation records. The test cases above are the planned automated scripts/specs; add each test to the relevant existing runner in its implementation phase rather than committing a large set of knowingly failing tests before the corresponding behavior is changed.
