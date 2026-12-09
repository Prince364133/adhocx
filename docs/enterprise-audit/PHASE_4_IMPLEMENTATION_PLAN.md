# Phase 4 Implementation Plan — Native Trip Lifecycle, Requirements, Dispatch & Leads Center

> **Reference:** [10_PHASED_IMPLEMENTATION_ROADMAP.md](./10_PHASED_IMPLEMENTATION_ROADMAP.md) · [`05_AUDIT_TRIPS_REQUIREMENTS_DISPATCH_AND_LIFECYCLE.md`](./05_AUDIT_TRIPS_REQUIREMENTS_DISPATCH_AND_LIFECYCLE.md) · [`DESIGN.md`](../../DESIGN.md) · [`UX.md`](../../UX.md)  
> **Scope Rule:** Replace `OpsModuleRedirect` stubs on `/trips`, `/requirements`, `/assignments` cleanly inside `apps/admin`, surface unused frequency/corridor APIs (`getTripFrequencyReport`, `getWeeklyTripFrequencyReport`, `getCorridorAnalytics`), and build `/leads` for `LeadCapture` CRM conversion without cluttering `/dashboard` (`Doc 1 §9`).

---

## Work Packages

### WP 4.1 — Trip Lifecycle, Frequency Cohorts & CRM Leads Backend APIs (`apps/api`)
- **Target Files:**
  - `apps/api/src/modules/trips/trips.controller.ts` (allow `UserRole.ADMIN` in `GET /trips`)
  - `apps/api/src/modules/admin/trip-lifecycle.helper.ts`
  - `apps/api/src/modules/admin/admin.controller.ts`
  - `apps/api/src/modules/admin/admin.service.ts`
  - `apps/api/src/modules/leads/leads.controller.ts`
  - `apps/api/src/modules/leads/leads.service.ts`
- **Endpoints Added / Upgraded:**
  1. `GET /admin/trips/lifecycle` — Filterable trip list (`status`, `search`, `vendorId`, `driverId`, `fromDate`, `toDate`, `page`, `limit`) enriched with customer/vendor/corporate identity, driver & fleet info, customer expense vs driver earning vs platform spread, and total lifecycle minutes.
  2. `GET /admin/trips/:id/lifecycle` — Full trip timeline (`Requirement Created -> Offers Sent -> Assigned -> Arrived -> OTP Started -> Completed/Cancelled`), stage durations (`dispatchWaitMinutes`, `arrivalDelayMinutes`, `pickupWaitMinutes`, `inTransitMinutes`, `totalLifecycleMinutes`), dispatch wave & offer accept/decline log, `TripEvent` trail, and `Review` feedback.
  3. `GET /admin/requirements/overview` — Admin sourcing view listing `Requirement` rows, fulfillment progress, dispatch waves (`DispatchWave`), and linked assignments/trips.
  4. `GET /admin/reports/frequency-cohorts` — Vendor & Corporate cadence cohorts (`DAILY`, `WEEKLY`, `BIWEEKLY`, `MONTHLY`, `OCCASIONAL`, `DORMANT`) across active days & bookings per week.
  5. `PATCH /leads/:id` & `POST /leads/:id/convert` — Update CRM lead workflow state (`NEW | CONTACTED | RESOLVED`) and convert Enterprise Demo inquiries into `CorporateTenant` records with audit trail.

### WP 4.2 — Admin API Client & TypeScript Contracts (`apps/admin/src/lib/api/`)
- Add `AdminTripLifecycleItem`, `AdminTripLifecycleDetail`, `AdminRequirementOverviewItem`, `FrequencyCohortReport`, `LeadCaptureItem` in `types.ts` and corresponding `adminApi` methods in `client.ts`.

### WP 4.3 — Native `/trips` + End-to-End Trip Lifecycle Drawer & Frequency Cohorts UI
- Replace `OpsModuleRedirect` on `apps/admin/src/app/trips/[[...slug]]/page.tsx`.
- Build `apps/admin/src/components/trips/TripLifecycleDrawer.tsx` showing:
  - Booking Identity (`Booked By Vendor / Corporate`, `Assigned Driver + Fleet + Vehicle`)
  - Chronological Stage Timeline + Durations breakdown
  - Unit Economics Card (`User/Vendor Expense ₹` vs `Driver Base + Toll + Parking ₹` vs `Net Platform Spread ₹ & %`)
  - Dispatch Waves & Offer Accept/Decline table + Post-Trip Review card + `TripEvent` audit feed.
- Add tabbed **Frequency Cohorts & Corridor Density** section inside `/trips` wiring `getTripFrequencyReport`, `getWeeklyTripFrequencyReport`, `getCorridorAnalytics`, and `getFrequencyCohorts`.

### WP 4.4 — Native `/requirements`, `/assignments`, `/leads` & Sidebar Navigation
- Replace `OpsModuleRedirect` on `apps/admin/src/app/requirements/[[...slug]]/page.tsx` with native Sourcing & Dispatch Waves inspection view.
- Replace `OpsModuleRedirect` on `apps/admin/src/app/assignments/[[...slug]]/page.tsx` with native Assignments & Reassignment tracking view.
- Create `apps/admin/src/app/leads/page.tsx` CRM Leads workbench with status workflow (`NEW | CONTACTED | RESOLVED`), notes editing, and one-click Corporate Tenant conversion.
- Update `apps/admin/src/components/Sidebar.tsx` to add an `Operations` navigation group (`/trips`, `/requirements`, `/assignments`, `/leads`) matching existing shell styling tokens.

---

## Verification Checklist
1. `cd apps/api && npx tsc --noEmit`
2. `cd apps/api && npx jest test/admin.service.spec.ts test/trips.service.spec.ts`
3. `cd apps/admin && npm run typecheck && npx eslint src`
