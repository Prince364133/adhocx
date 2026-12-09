# AdhocX Enterprise Audit & Overhaul — Phased Implementation Roadmap

> **Execution Model:** Strictly phase-gated. Each phase begins with a dedicated phase-specific implementation plan upon user approval before code edits start.  
> **Anchor Documents:** [`00_MASTER_AUDIT_INDEX_AND_SCHEMA_MAP.md`](./00_MASTER_AUDIT_INDEX_AND_SCHEMA_MAP.md) · [`09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md`](./09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md) · `DESIGN.md` · `UX.md`

---

## Overview of Phases

| Phase | Title | Primary Focus | Dependencies |
|---|---|---|---|
| **Phase 0** | Context Preparation, Branch Alignment & KPI Registry *(Completed / Prep Gate)* | Schema map, module audits `00–09`, `Vaishali` vs `origin/production` sync check, KPI mathematical spec | None |
| **Phase 1** | Core Admin UX & Driver Management Immediate Upgrades | **Document 2 §§1–7** on existing schema + low-friction schema helpers (Driver filters/Car model/dedupe CTA, Manual KYC Upload, Doc Prev/Next `X of Y`, Approval History, Support aligned filter row + Assignee, Payroll filters + Trip-wise earnings, Business Insights sorting) | Phase 0 sign-off |
| **Phase 2** | Enterprise Schema & Telemetry Instrumentation | Prisma migrations + event emitters capturing currently untracked lifecycle, utilization, review, bank/refund, sync retry, SOS, login, and lead conversion telemetry | Phase 0 |
| **Phase 3** | Main Business Dashboard Overhaul (`Doc 1`) | Full 6-section `/dashboard` with all 14 KPI cards, Marketplace Health, Demand & Supply (Category/Location/Shift), Booking Performance, Growth/Contribution, Business Alerts, strict error handling (no silent zeroing) | Phases 1 & 2 |
| **Phase 4** | Native Trip Lifecycle, Requirements & Dispatch Explorer | Eliminate `/requirements`, `/assignments`, `/trips` Admin blind spots; build Trip Lifecycle Timeline (Driver Earning vs Customer Expense vs Cycle Time), Offer Wave Funnel, Vendor/Corporate Daily-Weekly Frequency Reports, CRM `/leads` | Phase 2 |
| **Phase 5** | Deep Corporate ETS, Fleet & Vendor Intelligence | Surface `CorporateVehiclePosition`, `CorporateTripFeedback` safety scores, No-Show/Address/Manager queues, Fleet shifts & incentive payout ROI, Vendor cadence/churn/escrow ledger timeline | Phase 2 |
| **Phase 6** | Finance, Payroll, Invoicing & Sync Reliability Center | Unified Payouts (Driver + Fleet + Corporate), Bank Verification Ledger, Corporate Invoices/Disputes/Credit Notes UI, Driver Subscriptions revenue, Quote Conversion Funnel, Sync Status & Failed Tx Retry Engine (`Doc 2 §5`) | Phase 2 |
| **Phase 7** | Dedicated Admin UI/UX Redesign & Customer Intelligence Batch | Full `DESIGN.md` & `UX.md` compliance sweep across every Admin page (Batches R1–R5 in `09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md`) + User 360°, Notification CTR, App Version Control (`AppVersionConfig`) | Phases 1–6 (or Batches R1–R5 interleaved) |

---

## Detailed Phase Breakdown

### Phase 0 — Preparation, Context & Pre-Flight Reconciliation
*(Baseline preparation before writing Phase 1 code)*
1. **Context Locking**: Treat `docs/enterprise-audit/00` through `09` + `DESIGN.md` + `UX.md` + both uploaded requirement PDFs as canonical scope.
2. **Branch Hygiene (`Vaishali` vs `origin/production`)**: Inspect and decide whether to fast-forward/merge `origin/production` commits (`b0f21619`, `e35a3f74`, `421dac3c`, `bc22f306`, `ccff7e6b` — Platform Users `/users`, Driver Summary KPIs `/admin/drivers/summary`, Corporate Employees tab, hard-delete controls) into `Vaishali` first so Phase 1 builds cleanly without merge conflicts.
3. **KPI Formula & Threshold Sign-Off (Doc 1 §10 & §11 Phase 1)**: Lock definitions before coding:
   - *Active Driver*: `VERIFIED` + (`>= 1` completed trip OR online session in last 14 days).
   - *Active Vendor / Corporate Client*: `ACTIVE`/`VERIFIED` + `>= 1` requirement or trip in last 30 days.
   - *Completed-Trip Margin*: Reconciled formula separating `TripPricingSnapshot.grossSpreadPaise` (on-demand) vs `CorporateInvoiceLine - CorporateDriverEarning` (corporate), excluding uncaptured payments and payout requests.
   - *Business Alert Thresholds*: Idle corporate days (`14d`), KYC pending SLA (`> 48h`), cancellation spike (`> 15%`), minimum supply coverage ratio (`< 1.2x`).

---

### Phase 1 — Core Admin UX & Driver Management Upgrades (Document 2 Delivery)
**Goal:** Ship all user-visible improvements from *Driver Management UI/UX Requirements (Doc 2 §§1–7)* plus core KYC/Support/Payroll APIs.
1. **Driver List (`apps/admin/src/app/drivers/page.tsx`, `admin.service.ts`)**:
   - Replace duplicate `View Details →` link (L959) so there is a single clear `View Details` action + `Edit` + `Delete` (`ConfirmDialog`) with tooltips.
   - Unify status filtering into one compact inline bar alongside Search, **Car Model dropdown filter** (`vehicleModel` facet from backend/list), Fleet dropdown, and **Clear / Reset**.
2. **Verification Centre & Manual KYC Upload (`verifications/*`, `DocumentPreviewModal.tsx`, `DriverComplianceDocumentsDrawer.tsx`, `drivers`/`admin` API)**:
   - Add `POST /admin/drivers/:id/documents` R2 upload endpoint + UI uploader (document type selector, preview, replace/remove, format/size validation, progress).
   - Upgrade `DocumentPreviewModal` with **`Prev` / `Next` navigation arrows**, **`2 of 5` counter**, keyboard arrows, disabled boundaries, and **persistent driver info banner**.
   - Add `KycReviewLog` table (or JSON/relational history on driver review actions) so `VerificationDetailModal` & Driver Details display **Reviewer Name, Date/Time, Status, Rejection Reason, and Historical Actions**.
3. **Support & Helpdesk (`support/page.tsx`, `disputes`, `fleet-support`, `corporate-support-ticket`)**:
   - Redesign filter bar into one aligned row: **Search Ticket | All Categories | Filter by Status | Reset**.
   - Add assignee support to `Dispute` & `FleetSupportTicket` and display **Assigned Support Person** + **Last Updated By/At** across all 3 support desks.
4. **Payroll Status Filters & Trip-Wise Earnings (`settlements/page.tsx`, `FleetPayoutsDesk.tsx`, `admin.service.ts`, `fleet-finance`)**:
   - Standardize status filter values (`Requested`, `Under Review`, `Approved`, `Processing`, `Settled`, `Failed`, `Rejected`) + date range filter + Reset.
   - Add **Trip-wise Earnings breakdown** (`Trip 1`, `Trip 2`, `Trip 3`... with route, date, earning, status) inside Settlement & Fleet Payout detail drawers alongside driver total.
5. **Business Insights Sorting (`business-insights/page.tsx`, `DataTable.tsx`)**:
   - Enable ascending/descending column sorting on all columns with clear sort indicator icons, formatted amounts/dates, and column tooltips.

---

### Phase 2 — Enterprise Schema & Telemetry Instrumentation (`apps/api/prisma/schema.prisma`)
**Goal:** Close every schema/tracking gap identified in `00`–`08` before computing Phase 3–6 dashboards.
1. **Driver & Vehicle Telemetry**: `DriverAvailabilityLog` (online/idle/busy duration & utilization), `KycReviewHistory`, `Driver` motion fields (`heading`, `speedKph`, `gpsAccuracyM`), `Driver`/`Vehicle` compliance expiries (`dlExpiry`, `fitnessExpiry`, `permitExpiry`, `pucExpiry`), `Vehicle` capacity/fuel/year.
2. **Trip & Dispatch Lifecycle Telemetry**: `Trip` stage timestamps (`arrivedAt`, `otpVerifiedAt`, `noShowMarkedAt`, `actualDistanceM`, `actualDurationSeconds`, `waitTimeSeconds`, `cancellationReason`), marketplace `TripPosition` (or unified vehicle breadcrumb tracking), `DispatchWave` history table, `TripSosAlert` (for non-corporate trips), `CorporateRoute` actuals (`startedAt`, `completedAt`, `actualDistanceMeters`, `actualDurationSeconds`).
3. **Financial & Sync Telemetry**: `BankAccount` (verified reusable bank entity for Drivers & Fleets), `Refund` model, `PaymentWebhookEvent` & `SyncJobLog` (failed sync/payment/payout retry tracking for Doc 2 §5), `DriverSubscriptionPayment.status`, `CorporateInvoice` collection fields (`dueDate`, `paidAt`, `paymentRef`).
4. **Identity, Support & CRM**: `User` (`lastLoginAt`, `lastActiveAt`, acquisition/UTM, `AuthSession`/`LoginAttempt`), `AuditLog` (`tenantId`, `correlationId`, `beforeState`, `afterState`), `Dispute` & `FleetSupportTicket` (`assignedToUserId`, `slaMinutes`), `CorporateSosAlert.acknowledgedById`, `AppVersionConfig`.

---

### Phase 3 — Main Business Dashboard Overhaul (`/dashboard` — Document 1 Full Delivery)
**Goal:** Complete all 6 sections & 14 KPI cards defined in *Document 1* with authoritative backend aggregations (`GET /admin/dashboard/overview`, `/health`, `/demand-supply`, `/performance`, `/growth`, `/alerts`).
1. **Section 1**: All 14 approved KPI cards cleanly separating Registered Totals vs Active Participants vs Period Bookings vs Payout Obligations vs Validated Margin.
2. **Section 2**: Marketplace Health panel (Driver verification/availability/zero-trip funnel, Active vs Inactive Fleets/Vendors/Corporates, Fleets with no active drivers, Dormant corporates).
3. **Section 3**: Demand vs Supply panel (by Vehicle Category, Location/Corridor using `LocalityMaster`/H3, Shift/Time-of-day using `CorporateRoster`/`reportingTime`, Unfulfilled Requirements, Supply Coverage ratio).
4. **Section 4**: Booking Performance (Completed/Ongoing/Cancelled counts & rates, Avg Daily Bookings, Requirement Fulfilment Rate, Booking & Requirement Growth trends).
5. **Section 5**: Business Growth & Contribution (MoM growth, Active Participant growth, Registration-to-Activation funnel, Corporate-wise completed bookings, Top Fleets/Vendors/Drivers, Declining/Zero-Recent-Activity lists).
6. **Section 6**: Actionable Business Alerts with configurable thresholds and direct deep links + strict non-zero error states (`ErrorState` with Retry).

---

### Phase 4 — Native Trip Lifecycle, Requirements, Dispatch & Leads Center
1. Replace `OpsModuleRedirect` wrappers on `/trips`, `/requirements`, `/assignments` with native Admin inspection views respecting Doc 1 §9 scope boundaries (detailed records live here, not on `/dashboard`).
2. Build **End-to-End Trip Lifecycle Drawer**: Customer/Vendor/Corporate identity, Assigned Driver/Fleet, Dispatch Wave & Offer Accept/Decline log, exact timeline (`Created → Offer → Assigned → Arrived → OTP/Started → Completed`), Total Lifecycle Minutes, User Expense vs Driver Base + Toll + Parking vs Net Platform Spread.
3. Surface existing unused backend report APIs (`getTripFrequencyReport`, `getWeeklyTripFrequencyReport`, `getCorridorAnalytics`) with **Daily / Weekly / Monthly Customer & Vendor Booking Frequency Cohorts**.
4. Build Admin **CRM Leads (`/leads`)** page for `LeadCapture` tracking & tenant conversion.

---

### Phase 5 — Corporate ETS, Fleet & Vendor Deep Intelligence
1. **Company Profile (`/companies/[id]`)** expansion: ETS Operations & Live Telemetry (`CorporateVehiclePosition` health/speed/battery), Safety & Feedback (`CorporateTripFeedback.feltSafe` & tags), Request Queues (Address, Manager, No-Show Reactivation), Custom Bookings vs Shift Routes breakdown, Policy & Holiday audit.
2. **Fleets (`/fleets`)**: Shift adherence (`FleetShift` scheduled vs actual check-in), Incentive ROI & payout linkage (`FleetIncentiveProgress`), Shortfall liability tracker.
3. **Vendors (`/vendors`)**: Escrow Ledger + Payment + Requirement unified timeline, Repeat Booking Cadence score, Auto-provisioned Corporate Proxy tagging.

---

### Phase 6 — Enterprise Finance, Payroll, Invoicing & Sync Monitor
1. **Unified Payouts & Bank Ledger (`/settlements` + `/finance`)**: Combine Driver Settlements, Fleet Payouts, and Corporate Payout Batches (`CorporatePayoutBatch`/`CorporatePayout`), backed by `BankAccount` verification & UTR tracking.
2. **Corporate Billing & AR (`/finance` Invoices Tab / `/corporate-billing`)**: Surface `CorporateInvoice`, `CorporateInvoiceDispute`, `CorporateCreditNote`, GST summaries, and PDF downloads.
3. **Pricing Funnel & Subscriptions**: Show Driver Subscription revenue (`DriverSubscriptionPayment`) in Finance + `TripQuote → TripPricingSnapshot` conversion/peak/override leakage inside Pricing Studio.
4. **Sync Status & Failed Transactions Engine (Doc 2 §5)**: Authoritative Last Sync Date + Time banner, failed webhook/payout/payment queue, and audited admin **Retry** workflow with retained attempt logs.

---

### Phase 7 — Dedicated Admin Redesign Batch & Customer/Platform Telemetry
1. Execute **`09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md` (Batches R1–R5)** across every Admin page for 100% `DESIGN.md`, `UX.md`, Light White/Purple, and Dark Black/Greyish compliance.
2. Surface **Notification Read/Click Conversion**, **DeviceToken OS/App Version Matrix**, **User 360° Activity Drawer**, **`AppVersionConfig` Release Manager**, and enhanced **Audit Log Diff Viewer**.

---

## How We Proceed Next
1. **Current State**: Phase 0 documentation (`00`–`10`) is complete. **No unrequested code changes have been made.**
2. **Next Step When Ready**: Tell me **"Proceed with Phase 1"** (or specify if you want to merge `origin/production` into `Vaishali` first in Phase 0, or start with a specific Batch from `09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md`). I will create a **dedicated Phase 1 implementation plan** for your review before editing code.
