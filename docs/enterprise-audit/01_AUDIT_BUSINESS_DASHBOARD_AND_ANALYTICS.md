# Module Audit 01 — Business Dashboard & Platform Analytics

> **Routes Audited:** `/dashboard` (`apps/admin/src/app/dashboard/page.tsx`), `/analytics` (`apps/admin/src/app/analytics/page.tsx`), `/business-insights` (`apps/admin/src/app/business-insights/page.tsx`)  
> **Components Audited:** `apps/admin/src/components/dashboard/AnalyticsTrendsSection.tsx`, `apps/admin/src/components/common/{KpiStrip,MetricCard,DataTable}.tsx`  
> **Backend Audited:** `apps/api/src/modules/admin/admin.service.ts` (`getOperationalMetrics`, `getAnalyticsTrends`, `getOperationalReports`, `getCorridorAnalytics`, `getTripFrequencyReport`, `getWeeklyTripFrequencyReport`, `getDailyFinancialReport`), `apps/api/src/domains/corporate/analytics/corporate-analytics.controller.ts`  
> **Primary Benchmark:** Document 1 (*AdhocX Business Dashboard Requirements*) & Document 2 §6 (*Business Insights & Driver Performance Tables*)

---

## 1. Document 1 Compliance Audit (Section-by-Section Gap Analysis)

Document 1 requires the Main Business Dashboard (`/dashboard`) to organize management visibility into **6 strict sections**.

### Current State on `/dashboard`
Currently renders:
- 4 top KPIs (*Driver payouts requested*, *Completed-trip margin*, *Active requirements*, *Daily cab bookings*)
- 4 account count cards (*Total Drivers*, *Total Vendors*, *Total Corporate Clients*, *Total Employees*)
- Embedded `AnalyticsTrendsSection` (Date toolbar `7D/30D/This Month/Custom`, 4 strip cards: *Period Bookings*, *Gross Revenue*, *Driver Payouts*, *Net Platform Margin*, and 6 charts: *Cab booking trends*, *Revenue vs. driver payouts*, *Platform profit & margin trends*, *Booking status distribution*, *Active requirements by status*, *User growth rate*)
- Two shortcut buttons (*Finance Ledgers*, *Business Insights*).

### Section-by-Section Gap Matrix

| Doc 1 Section | Required Items | Currently Present | Missing / Misaligned |
|---|---|---|---|
| **1. Business Overview — KPI Cards (14 KPIs)** | Total Registered Drivers, **Active Drivers**, **Total Active Fleets**, **Total Active Vendors**, Total Corporate Clients, **Active Corporate Clients**, Total Corporate Employees, Daily Cab Bookings, **Completed Bookings**, Active Requirements, **Requirement Fulfilment Rate**, **Booking Completion Rate**, Pending Driver/Fleet Payouts, Completed-Trip Margin | 8 of 14 partially or fully present | Missing **6 top-row KPIs**: `Active Drivers`, `Total Active Fleets`, `Total Active Vendors`, `Active Corporate Clients`, `Completed Bookings`, `Requirement Fulfilment Rate`, `Booking Completion Rate`. Also **Pending Driver/Fleet Payouts** currently sums `Settlement` (driver withdrawals) only—**excludes pending `FleetPayoutRequest` and `CorporatePayout` obligations!** |
| **2. Marketplace Health (9 checks)** | Registered vs Verified Drivers; Verified vs Available Drivers; Busy & Inactive Drivers; Drivers with Zero Completed Trips; Active vs Inactive Fleets; Fleets with No Active Drivers; Active vs Inactive Vendors; Active vs Inactive Corporate Clients; Corporate Clients with No Recent Bookings | Only total registered counts shown | **Almost 100% missing.** No Verified vs Available vs Busy vs Inactive driver funnel, no Zero-Trip driver counter, no Fleets without active drivers, no Inactive Vendor/Corporate counts, no dormant corporate client indicator |
| **3. Demand & Supply (6 checks)** | Active Demand vs Available Drivers; Demand vs Supply by Vehicle Category; Unfulfilled Requirements; Demand by Location; Demand by Shift; Supply Coverage | Only `Active requirements by status` chart exists | **5 of 6 missing.** No Available Drivers supply comparison, no Vehicle Category supply-vs-demand balance, no Corridor/Location demand density (even though `getCorridorAnalytics` exists on backend!), no Shift/Hour-of-day demand curve, no Supply Coverage ratio |
| **4. Booking Performance (9 checks)** | Completed Bookings; Ongoing Bookings; Cancelled Bookings; Completion Rate; Cancellation Rate; Average Daily Bookings; Requirement Fulfilment Rate; Booking Growth Trend; Requirement Growth Trend | Partial (Total Bookings, Completed %, Booking Trends chart, Status Donut) | Missing **Ongoing & Cancelled explicit KPIs**, **Cancellation Rate**, **Average Daily Bookings**, **Requirement Fulfilment Rate** hero card, and **Requirement Growth Trend** time series |
| **5. Business Growth & Contribution (9 checks)** | MoM Booking Growth; Active Participant Growth; Registration-to-Activation Conversion; Corporate-Wise Completed Bookings; Top Fleets by Completed Trips; Top Vendors by Fulfilled Requirements; Top Drivers by Completed Trips; Participants with Declining Activity; Participants with No Recent Activity | Only `User growth rate` monthly registrations chart exists | **8 of 9 missing.** No MoM Booking Growth delta, no Active Participant Growth, no Registration→KYC→First-Trip activation funnel, no Corporate/Fleet/Vendor/Driver contribution leaderboards, no Declining / Zero-recent-activity lists |
| **6. Business Alerts (9 alert classes)** | Corporate Clients with No Recent Activity; Driver Supply Shortage; Increasing Booking Cancellations; Unfulfilled Requirements; Inactive Fleets; Inactive Vendors; Drivers Pending KYC Beyond Threshold; Declining Booking Activity; Significant Changes in Marketplace Participation | **None (`0/9`)** | **Completely missing.** No threshold-based Business Alerts panel with deep-link navigation to `/drivers`, `/verifications`, `/fleets`, `/vendors`, `/companies`, or `/requirements` |

---

## 2. Document 1 Section 10 — Data Integrity & Calculation Violations Found

1. **Silent `0` on API Failures (Critical Violation)**:
   - `apps/api/src/modules/admin/admin.service.ts` (`getOperationalMetrics`, L2027–2041) catches errors and returns `totalDrivers: 0`, `verifiedDrivers: 0`, etc., hiding outages as zeroes.
   - `apps/admin/src/app/dashboard/page.tsx` only shows `…` while loading, falling back partially when sources fail via `sourceErrors`, while `AnalyticsTrendsSection.tsx` swallows `fetchAnalytics` errors in `console.error` without surfacing an explicit `ErrorState` banner + Retry button!
2. **N+1 / Unbounded Client-Side Aggregation Risk**:
   - `/dashboard/page.tsx` makes 7+ separate frontend fetches (`/admin/metrics`, paginated `/admin/drivers`, `/admin/vendors`, `/corporate/tenants`, `/admin/users`, `/requirements`, `/admin/finance/dashboard`, `/admin/reports/trips`) just to assemble top KPIs.
   - `/business-insights/page.tsx` fetches full entity lists client-side (`limit=100+`) and computes time series & financial sums in React `useMemo` instead of server-side SQL/Prisma `groupBy` aggregations.
3. **Inconsistent Completed-Trip Margin Calculation**:
   - `Completed-trip margin` on `/dashboard` should reconcile across `TripPricingSnapshot` (`vendorPricePaise - driverPayoutPaise`), `Requirement.totalAmount` (`vendorPrice - driverEarnings - toll - parking`), and `CorporateInvoiceLine` vs `CorporateDriverEarning`—without ever treating uncaptured vendor orders or payout requests as profit.
4. **Timezone & Period Alignment**:
   - `/dashboard/page.tsx` computes `"Daily cab bookings"` using Asia/Kolkata date parts on the frontend, whereas `getAnalyticsTrends` and `getOperationalReports` must share exact `Asia/Kolkata` (`IST`, `+05:30`) day boundaries on the server.
5. **Payout Obligations Scope**:
   - Card 1 currently counts Driver `Settlement` (`PENDING`/`PROCESSING`) while ignoring `FleetPayoutRequest` (`REQUESTED`/`UNDER_REVIEW`/`APPROVED`) and `CorporatePayout` (`PENDING`/`PROCESSING`).

---

## 3. Document 2 Section 6 — Business Insights & Performance Table Audit

File: `apps/admin/src/app/business-insights/page.tsx`

- **Missing Column Sorting**: `DataTable` supports `sortable?: boolean`, yet lines 727–758 of `business-insights/page.tsx` define columns (`name`, `status`, `metricLabel`, `amountValue`) **without `sortable: true`**, and numeric strings inside `metricLabel` cannot be numerically sorted cleanly.
- **Missing Table Row Hover & Tooltips**: Column headers lack metric formula tooltips (e.g., explaining how `Operational Volume` and `Financial Value` are computed per entity slice).
- **Incomplete Analytics Reuse**: Unused backend endpoints already built in `admin.service.ts`:
  - `GET /admin/reports/corridors` (`getCorridorAnalytics`) — route demand vs fulfillment rate & avg fare per corridor.
  - `GET /admin/reports/analytics` (`getOperationalReports`) — SLA response time, category breakdown, trip cancellation rate.
  - `GET /admin/reports/trips` & `GET /admin/reports/trips/weekly` — daily/weekly booking frequency by year/month/week.
  - `GET /admin/reports/financial-companies` & `GET /admin/reports/financial-daily` — company-wise daily financial rollups.
  - `GET /corporate/analytics/*` (`dashboard`, `exceptions`, `attendance`, `metric-definitions`, `reports/:type`) — rich documented corporate KPIs never surfaced in Admin!

---

## 4. Untracked Data Needed for Management & Customer Understanding

1. **Defined Active-Participant Qualification Materialized Rules**: Explicit configurable windows (e.g., *Active Driver = >= 1 completed trip OR >= X online minutes in last 14 days*; *Active Vendor/Corporate = >= 1 requirement/trip in last 30 days*) stored cleanly in KPI definitions.
2. **Shift & Hourly Demand Heatmap**: `Requirement.reportingTime` & `Trip.createdAt` bucketed into Morning / Afternoon / Evening / Night IST shifts + Day-of-Week matrix vs Available Driver count per hour.
3. **Registration-to-Activation Funnel Tracking**: Cohort metrics tracking Signup -> KYC Submitted -> KYC Verified -> First Trip Completed + median days at each stage (`User.createdAt` → `Driver.updatedAt` → KYC approved → first `Trip.completedAt`).
4. **Booking Cadence & Retention Cohorts**: Automatic classification of Vendors & Corporates into Daily, Weekly, Ad-hoc, Dormant (15+ days idle), and Declining (>30% MoM drop).
5. **Threshold Config for Business Alerts**: Configurable alert thresholds (KYC backlog SLA > 24h/48h, cancellation spike %, idle days threshold, minimum supply coverage ratio) persisted in `SystemPolicyConfig` or dedicated `DashboardAlertConfig`.
