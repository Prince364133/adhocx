# Phase 3 Implementation Plan — Main Business Dashboard Overhaul (`Doc 1`)

> **Reference:** [10_PHASED_IMPLEMENTATION_ROADMAP.md](./10_PHASED_IMPLEMENTATION_ROADMAP.md) · [`01_AUDIT_BUSINESS_DASHBOARD_AND_ANALYTICS.md`](./01_AUDIT_BUSINESS_DASHBOARD_AND_ANALYTICS.md) · **Document 1 (*AdhocX Business Dashboard Requirements*)** · [`DESIGN.md`](../../DESIGN.md) · [`UX.md`](../../UX.md)  
> **Scope Rule:** Zero silent zeroing on API errors (`Doc 1 §10`), India Standard Time (`Asia/Kolkata`) boundary alignment across all KPIs, unified payout obligations (`Settlement` + `FleetPayoutRequest` + `CorporatePayout`), and full light white/purple + dark pure black/greyish token parity.

---

## Work Packages

### WP 3.1 — Dedicated 6-Section Backend Business Dashboard Engine (`apps/api`)
- **Target Files:**
  - `apps/api/src/modules/admin/admin.controller.ts`
  - `apps/api/src/modules/admin/admin.service.ts` (and modular helper `apps/api/src/modules/admin/dashboard-business.helper.ts` for clean separation & testability)
- **Changes:**
  1. Add **`GET /admin/dashboard/business`** (`?range=7D|30D|THIS_MONTH|CUSTOM&startDate=...&endDate=...`) returning a single cohesive, explicitly typed payload spanning all **6 sections of Document 1**:
     - **Section 1 (`overview` — 14 KPIs):**
       1. `totalDrivers`
       2. `activeDrivers` (`VERIFIED` + `>= 1` completed trip OR location/availability heartbeat in last 14 days)
       3. `activeFleets` / `totalFleets`
       4. `activeVendors` / `totalVendors`
       5. `totalCorporateClients`
       6. `activeCorporateClients` (`ACTIVE` + `>= 1` corporate route or custom requirement in window)
       7. `totalEmployees`
       8. `dailyCabBookings` (IST today Trips + CorporateRoutes)
       9. `completedBookings` (period completed Trips + CorporateRoutes)
       10. `activeRequirements`
       11. `requirementFulfilmentRatePct`
       12. `bookingCompletionRatePct`
       13. `pendingDriverFleetPayoutsInr` (unified sum of pending Driver `Settlement` + pending `FleetPayoutRequest` + pending `CorporatePayout`)
       14. `completedTripMarginInr` (reconciled spread from `TripPricingSnapshot.grossSpreadPaise` / completed trip fare spread + corporate billing spread; never treats uncaptured payments as margin)
     - **Section 2 (`marketplaceHealth`):** Driver KYC/Availability/Zero-Trip breakdown, Fleet Active/Inactive/No-Active-Driver breakdown, Vendor Active/Inactive, Corporate Active/Inactive/No-Recent-Bookings.
     - **Section 3 (`demandSupply`):** Open demand vs Available drivers, Supply Coverage Ratio, Vehicle Category demand-vs-supply breakdown, Location/Corridor demand & fulfilment breakdown, and IST Shift-wise demand (`Morning 06-12`, `Afternoon 12-17`, `Evening 17-22`, `Night 22-06`).
     - **Section 4 (`bookingPerformance`):** Completed/Ongoing/Cancelled/No-Show counts & rates, Avg Daily Bookings, Requirement Fulfilment Rate, and paired **Booking Growth Trend** + **Requirement Growth Trend** time series.
     - **Section 5 (`growthContribution`):** MoM Booking Growth %, Active Participant Growth %, Registration → KYC Submitted → Verified → First Trip funnel, Corporate-wise completed bookings, Top Fleets/Vendors/Drivers, Declining Activity & No-Recent-Activity watchlists.
     - **Section 6 (`businessAlerts`):** Threshold-driven operational alerts across all 9 Document 1 alert classes (`DORMANT_CORPORATES`, `DRIVER_SUPPLY_SHORTAGE`, `CANCELLATION_SPIKE`, `UNFULFILLED_REQUIREMENTS`, `INACTIVE_FLEETS`, `INACTIVE_VENDORS`, `KYC_BACKLOG_SLA`, `DECLINING_ACTIVITY`, `PARTICIPATION_SHIFT`) with severity, counts, thresholds, and direct deep-link routes.
  2. Fix `getOperationalMetrics` & `getBusinessDashboard` so database errors propagate cleanly to the controller instead of returning fake zeroes (`Doc 1 §10`).

### WP 3.2 — Admin API Client & TypeScript Contracts
- **Target Files:**
  - `apps/admin/src/lib/api/types.ts`
  - `apps/admin/src/lib/api/client.ts`
- **Changes:**
  1. Add `BusinessDashboardData` types matching all 6 backend sections cleanly.
  2. Add `adminApi.getBusinessDashboard({ range, startDate, endDate })`.

### WP 3.3 — Modular 6-Section Dashboard UI Components (`apps/admin/src/components/dashboard/`)
- **Target Files:**
  - `apps/admin/src/components/dashboard/BusinessOverviewSection.tsx` (All 14 KPI Cards across 3 semantic rows)
  - `apps/admin/src/components/dashboard/MarketplaceHealthAndSupplySection.tsx` (Section 2 Health Funnel + Section 3 Category / Location / Shift Demand-Supply Matrix)
  - `apps/admin/src/components/dashboard/BookingPerformanceAndGrowthSection.tsx` (Section 4 Performance + Requirement Growth Trend SVG Chart + Section 5 Activation Funnel & Leaderboards / Declining Cohorts)
  - `apps/admin/src/components/dashboard/BusinessAlertsPanel.tsx` (Section 6 Severity-filtered Actionable Alerts with Deep-Link Navigation)
  - `apps/admin/src/components/dashboard/AnalyticsTrendsSection.tsx` (Surface explicit error banner + Retry on failure instead of `console.error`)

### WP 3.4 — `/dashboard` Page Overhaul & Theme Parity
- **Target Files:**
  - `apps/admin/src/app/dashboard/page.tsx`
- **Changes:**
  1. Replace the 7-request client-side aggregation waterfall with a single authoritative `adminApi.getBusinessDashboard(...)` fetch + date range controls (`7D | 30D | THIS_MONTH | CUSTOM`) + manual Refresh & auto-refresh cleanly respecting `document.hidden`.
  2. Render all 6 Document 1 sections (`BusinessOverviewSection`, `MarketplaceHealthAndSupplySection`, `BookingPerformanceAndGrowthSection`, `AnalyticsTrendsSection`, `BusinessAlertsPanel`) plus explicit `FeedbackBanner` error state + Retry (`Doc 1 §10`) and crisp `DESIGN.md` / `UX.md` light white/purple + dark `#121212`/`#1b1b1b` token compliance.

---

## Verification Checklist
1. `cd apps/api && npx tsc --noEmit`
2. `cd apps/api && npx jest test/admin.service.spec.ts` (including new unit tests for `getBusinessDashboard` & non-zero error propagation)
3. `cd apps/admin && npm run typecheck && npx eslint src`
4. Verify zero hardcoded white/slate/indigo colors violating AdhocX dark `#121212`/`#1b1b1b` or light white/purple CSS variables.
