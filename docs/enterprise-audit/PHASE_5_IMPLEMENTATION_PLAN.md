# Phase 5 Implementation Plan — Deep Corporate ETS, Fleet & Vendor Intelligence

> **Reference:** [10_PHASED_IMPLEMENTATION_ROADMAP.md](./10_PHASED_IMPLEMENTATION_ROADMAP.md) · [`06_AUDIT_CORPORATE_ETS_AND_CUSTOM_BOOKINGS.md`](./06_AUDIT_CORPORATE_ETS_AND_CUSTOM_BOOKINGS.md) · [`04_AUDIT_FLEETS_AND_VENDORS_ECOSYSTEM.md`](./04_AUDIT_FLEETS_AND_VENDORS_ECOSYSTEM.md) · [`DESIGN.md`](../../DESIGN.md) · [`UX.md`](../../UX.md)

---

## Work Packages

### WP 5.1 — Backend Corporate ETS, Fleet & Vendor Intelligence APIs (`apps/api`)
- **Target Files:**
  - `apps/api/src/modules/admin/ecosystem-intelligence.helper.ts`
  - `apps/api/src/modules/admin/admin.controller.ts`
  - `apps/api/src/modules/admin/admin.service.ts`
- **Endpoints Added:**
  1. `GET /admin/companies/:id/intelligence` — Returns live ETS Telemetry & Route Health (`CorporateVehiclePosition` speed/battery/overspeeding), `CorporateRoute`/`CorporateRouteStop` On-Time SLA & at-risk routes, `CorporateTripFeedback` female safety `feltSafe` % & top tags, Pending Request Queues (`CorporateNoShowReactivationRequest`, `CorporateAddressRequest`, `CorporateManagerRequest`), Custom Bookings vs Shift Routes spend summary, and active `CorporateTenantPolicy` + `CorporateHoliday` audit.
  2. `GET /admin/fleets/:fleetId/intelligence` — Returns `FleetShift` adherence (`SCHEDULED`, `ACTIVE`, `COMPLETED`, `CANCELLED`), `FleetIncentive` & `FleetIncentiveProgress` qualification ROI & reward liability, `FleetAdminUser` portal login recency (`lastLoginAt`), and active vs zero-trip driver split.
  3. `GET /admin/vendors/:id/intelligence` — Returns Vendor booking cadence (`DAILY | WEEKLY | BIWEEKLY | MONTHLY | OCCASIONAL | DORMANT`, active days 30d, days since last booking), `corporateTenantId` corporate proxy linkage, `NO_DRIVER_AVAILABLE` count, `totalSpent` / `cancelledSpend` / `escrowBalance`, and unified `LedgerEntry` + `Payment` + `Requirement` chronological timeline.

### WP 5.2 — Admin API Client & TypeScript Contracts (`apps/admin/src/lib/api/`)
- Add `AdminCorporateIntelligence`, `AdminFleetIntelligence`, `AdminVendorIntelligence` in `types.ts` and `getCorporateIntelligence`, `getFleetIntelligence`, `getVendorIntelligence` in `client.ts`.

### WP 5.3 — `/companies/[id]` Operations, Safety Feedback & Queues Expansion
- Build `apps/admin/src/components/corporate/CorporateEtsIntelligenceSection.tsx` and wire a dedicated `ETS & Telemetry` tab into `apps/admin/src/app/companies/[id]/page.tsx`.

### WP 5.4 — `/fleets` Shift/Incentive ROI & `/vendors` Cadence/Escrow Intelligence UI
- Build `apps/admin/src/components/fleet/FleetIntelligenceTab.tsx` and wire `Shifts & Incentives` tab into `apps/admin/src/app/fleets/page.tsx` Drawer.
- Build `apps/admin/src/components/vendors/VendorIntelligenceSection.tsx` and wire it inside `apps/admin/src/app/users/UsersAndVendorsView.tsx` Vendor Inspection Drawer.

---

## Verification Checklist
1. `cd apps/api && npx tsc --noEmit`
2. `cd apps/api && npx jest test/admin.service.spec.ts test/fleet-admin-ops.spec.ts`
3. `cd apps/admin && npm run typecheck && npx eslint src`
