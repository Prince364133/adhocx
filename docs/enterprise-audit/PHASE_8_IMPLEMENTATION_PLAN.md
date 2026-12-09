# Phase 8 Implementation Plan — Unified Marketplace Trip SOS, Corporate Safety & SMS Delivery Retry

> **Phase Gate Status:** Approved (`Option A` selected by user)
> **Governing Audit Docs:**
> - [`08_AUDIT_SUPPORT_NOTIFICATIONS_SAFETY_SYSTEM_PLATFORM.md`](./08_AUDIT_SUPPORT_NOTIFICATIONS_SAFETY_SYSTEM_PLATFORM.md) §2.A (*Safety SOS*)
> - [`09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md`](./09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md) (`DESIGN.md` & `UX.md` dark/light tokens)

---

## 1. Identified Safety Blind Spots Closed in Phase 8

1. **`TripsService.triggerEmergencySos` (`POST /trips/:id/sos`) was not persisting to `TripSosAlert`**:
   - Phase 2 introduced the `TripSosAlert` table (`trip_sos_alerts`), yet `TripsService.triggerEmergencySos` still wrote only to `TripEvent` + emitted SSE events, leaving marketplace trip emergencies invisible in `/safety/sos`.
2. **No Admin Command Endpoints for Marketplace `TripSosAlert`s**:
   - Admin had `/corporate/safety/alerts` (`CorporateSosAlert`) only. There was no `GET /admin/safety/trip-sos`, `POST /admin/safety/trip-sos/:id/acknowledge`, or `POST /admin/safety/trip-sos/:id/resolve`.
3. **Hidden Emergency SMS Delivery & No Failed-SMS Retry (`CorporateSosSmsDelivery`)**:
   - `GET /corporate/safety/alerts/:id/sms` exists on the API (`CorporateSafetyService.listSosSmsDeliveries`), but `apps/admin` never fetched or displayed emergency-contact SMS statuses (`SENT | SIMULATED | FAILED | PENDING`), and there was no retry endpoint for `FAILED` deliveries (`POST /corporate/safety/alerts/:id/sms/retry`).
4. **Hardcoded Hex Colors & Non-Semantic Root Wrapper in `/safety/sos`**:
   - `apps/admin/src/app/safety/sos/page.tsx` used `#DC2626`, `#2563EB`, `#D97706`, `#16A34A`, `#5728b2` inline overrides instead of canonical CSS theme variables (`var(--color-danger)`, `var(--color-info)`, `var(--color-warning)`, `var(--color-success)`, `var(--text-brand)`).

---

## 2. Architecture & File Change Plan

### Backend (`apps/api`)
- **`src/modules/trips/trips.service.ts`**:
  - Inside `triggerEmergencySos`, safely persist a `TripSosAlert` record via `runSafeTelemetry` (`tripId`, `triggeredByUserId`, `triggeredByRole`, `latitude`, `longitude`, `status: 'NEW'`, `notes`), returning both `eventId` and `sosAlertId`.
- **`src/domains/corporate/safety/corporate-safety.service.ts` & `corporate-safety.controller.ts`**:
  - Add `retryFailedSosSms(alertId, adminUserId)` and `POST /corporate/safety/alerts/:id/sms/retry` to re-attempt `FAILED`/`PENDING` `CorporateSosSmsDelivery` recipients via `Msg91Service`, increment `attemptCount`, update status/timestamps, and emit `AuditLog` (`CORPORATE_SOS_SMS_RETRIED`).
- **`src/modules/admin/platform-telemetry.helper.ts`, `admin.service.ts`, `admin.controller.ts`**:
  - Add `listTripSosAlerts(db, filter)` (fetching `TripSosAlert` with `Trip` -> `Driver` & `Requirement.Vendor` context, plus `runSafeTelemetry`-resilient fallback for `P2021`/`P2022`).
  - Add `acknowledgeTripSosAlert(db, audit, id, adminId, notes)` and `resolveTripSosAlert(db, audit, id, adminId, notes, outcome)` writing `AuditLog` diffs (`TRIP_SOS_ACKNOWLEDGED` / `TRIP_SOS_RESOLVED`).
  - Expose `GET /admin/safety/trip-sos`, `POST /admin/safety/trip-sos/:id/acknowledge`, and `POST /admin/safety/trip-sos/:id/resolve`.
- **`test/admin.service.spec.ts`**:
  - Add Phase 8 unit tests covering `listTripSosAlerts`, `acknowledgeTripSosAlert`, and `resolveTripSosAlert`.

### Frontend (`apps/admin`)
- **`src/lib/api/types.ts` & `src/lib/api/client.ts`**:
  - Add `TripSosAlertItem` & `CorporateSosSmsDeliveryItem` types plus `adminApi.listTripSosAlerts`, `adminApi.acknowledgeTripSosAlert`, `adminApi.resolveTripSosAlert`, `adminApi.listCorporateSosSmsDeliveries`, and `adminApi.retryCorporateSosSms`.
- **`src/app/safety/sos/page.tsx` & `src/components/safety/SosSmsDeliveryPanel.tsx`**:
  - Add Source Scope Switcher (`ALL | CORPORATE | MARKETPLACE_TRIP`) uniting `CorporateSosAlert` and `TripSosAlert` feeds under shared KPI counts and SSE listeners (`admin:command-center:sos` & `admin:safety`).
  - Support Acknowledge & Resolve workflow directly on Marketplace `TripSosAlert` incidents alongside the existing 5-stage Corporate FSM controls.
  - Embed `SosSmsDeliveryPanel` inside the Corporate SOS details drawer showing each emergency contact's SMS delivery status (`SENT`, `SIMULATED`, `FAILED`, `PENDING`), attempt count, provider message ID / error, and an audited **Retry Failed SMS** action.
  - Convert inline hex overrides and root container to semantic `<main className="admin-page">` and `style.css` theme tokens.

---

## 3. Verification Criteria
1. `apps/api`: `npx tsc --noEmit` exits `0`; `npx jest test/admin.service.spec.ts test/trips.service.spec.ts` passes all specs.
2. `apps/admin`: `npm run typecheck` exits `0`; `npx eslint src` exits `0` errors; `npm run build` exits `0`.
