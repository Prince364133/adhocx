# AdhocX Enterprise Schema, Backend & Admin Portal Audit — Master Index

> **Prepared For:** AdhocX Product & Engineering Leadership  
> **Codebase Audited:** `apps/api` (`prisma/schema.prisma`, `src/modules/*`, `src/domains/*`), `apps/admin`, `packages/contracts`, `DESIGN.md`, `UX.md`, `apps/docs/docs/platform/design/*`  
> **Requirement Sources Benchmarked:**
> 1. **Document 1:** *AdhocX Business Dashboard Requirements (Admin Portal — `/dashboard`, 5 pages)*
> 2. **Document 2:** *Driver Management UI/UX Requirements (Admin Portal — Design, Components & Functional Improvements, 3 pages)*
> **Status:** Complete Pre-Implementation Micro-Audit (Phase 0 Context Ready — No application code modified yet)

---

## 1. Document Directory

| # | Document | Domain / Scope | Link |
|---|---|---|---|
| **00** | Master Audit Index & Full Schema Map | 92-model Prisma map + global gap matrix | [00_MASTER_AUDIT_INDEX_AND_SCHEMA_MAP.md](./00_MASTER_AUDIT_INDEX_AND_SCHEMA_MAP.md) |
| **01** | Business Dashboard & Platform Analytics | `/dashboard`, `/analytics`, `/business-insights`, Doc 1 alignment | [01_AUDIT_BUSINESS_DASHBOARD_AND_ANALYTICS.md](./01_AUDIT_BUSINESS_DASHBOARD_AND_ANALYTICS.md) |
| **02** | Identity, Users, Auth & Governance | `User`, `AuditLog`, Digio identity logs, `/users`, `/audit` | [02_AUDIT_IDENTITY_USERS_AND_GOVERNANCE.md](./02_AUDIT_IDENTITY_USERS_AND_GOVERNANCE.md) |
| **03** | Drivers, Vehicles & KYC Verification | `Driver`, `Vehicle`, `DriverReferral`, `DigioVerification`, Doc 2 §§1–2 | [03_AUDIT_DRIVERS_VEHICLES_AND_KYC_VERIFICATION.md](./03_AUDIT_DRIVERS_VEHICLES_AND_KYC_VERIFICATION.md) |
| **04** | Fleets & Vendors Ecosystem | `Fleet*`, `Vendor`, bank accounts, incentives, shortfalls, fulfillment | [04_AUDIT_FLEETS_AND_VENDORS_ECOSYSTEM.md](./04_AUDIT_FLEETS_AND_VENDORS_ECOSYSTEM.md) |
| **05** | Trips, Requirements, Dispatch & Lifecycle | `Requirement`, `Offer`, `Assignment`, `Trip`, `TripEvent`, `Review`, `LeadCapture` | [05_AUDIT_TRIPS_REQUIREMENTS_DISPATCH_AND_LIFECYCLE.md](./05_AUDIT_TRIPS_REQUIREMENTS_DISPATCH_AND_LIFECYCLE.md) |
| **06** | Corporate ETS & Custom Bookings | `Corporate*` schema, rosters, routes, GPS telemetry, feedback | [06_AUDIT_CORPORATE_ETS_AND_CUSTOM_BOOKINGS.md](./06_AUDIT_CORPORATE_ETS_AND_CUSTOM_BOOKINGS.md) |
| **07** | Finance, Payroll, Ledger & Pricing | `Payment`, `LedgerEntry`, `Settlement`, `Pricing*`, `CorporateInvoice*`, `CorporatePayout*`, Doc 2 §§4–5 | [07_AUDIT_FINANCE_PAYROLL_LEDGER_AND_PRICING.md](./07_AUDIT_FINANCE_PAYROLL_LEDGER_AND_PRICING.md) |
| **08** | Support, Disputes, Safety SOS & Platform Ops | `Dispute`, `CorporateSupportTicket`, `FleetSupportTicket`, `CorporateSosAlert`, `Notification*`, `Coupon`, `BlogPost`, `FeatureFlag`, Doc 2 §3 | [08_AUDIT_SUPPORT_DISPUTES_SOS_AND_PLATFORM_OPS.md](./08_AUDIT_SUPPORT_DISPUTES_SOS_AND_PLATFORM_OPS.md) |
| **09** | Admin Portal Design & UI/UX Redesign Batch Plan | Full audit vs `DESIGN.md`, `UX.md`, `04_DESIGN_SYSTEM.md`, `05_UI_UX_GUIDELINES.md`, & black/grey dark mode | [09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md](./09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md) |
| **10** | Master Phased Implementation Roadmap | Phase 0 through Phase 7 execution blueprint & dependencies | [10_PHASED_IMPLEMENTATION_ROADMAP.md](./10_PHASED_IMPLEMENTATION_ROADMAP.md) |

---

## 2. Executive Synthesis of Requirement PDFs

### Document 1: Business Dashboard Requirements (`/dashboard`)
Requires transforming `/dashboard` into a strict **6-section management command center** while enforcing clear **scope boundaries** (no duplicating transactional ledgers, raw KYC docs, individual trip logs, or full support threads on `/dashboard`):
1. **Business Overview — KPI Cards (14 KPIs)**: Total Registered Drivers, Active Drivers, Total Active Fleets, Total Active Vendors, Total Corporate Clients, Active Corporate Clients, Total Corporate Employees, Daily Cab Bookings, Completed Bookings, Active Requirements, Requirement Fulfilment Rate, Booking Completion Rate, Pending Driver/Fleet Payouts, Completed-Trip Margin.
2. **Marketplace Health**: Registered vs Verified Drivers, Verified vs Available, Busy & Inactive Drivers, Drivers with Zero Completed Trips, Active vs Inactive Fleets, Fleets with No Active Drivers, Active vs Inactive Vendors, Active vs Inactive Corporate Clients, Corporate Clients with No Recent Bookings.
3. **Demand and Supply**: Active Demand vs Available Drivers, Demand vs Supply by Vehicle Category, Unfulfilled Requirements, Demand by Location, Demand by Shift, Supply Coverage.
4. **Booking Performance**: Completed, Ongoing, Cancelled bookings; Completion & Cancellation rates; Avg Daily Bookings; Requirement Fulfilment Rate; Booking & Requirement Growth Trends.
5. **Business Growth and Contribution**: MoM Booking Growth, Active Participant Growth, Registration-to-Activation Conversion, Corporate-Wise Completed Bookings, Top Fleets/Vendors/Drivers, Participants with Declining or No Recent Activity.
6. **Business Alerts**: Actionable exceptions with defined thresholds, time windows, and deep links (No recent corporate activity, Driver supply shortage, Rising cancellations, Unfulfilled requirements, Inactive fleets/vendors, Drivers pending KYC past threshold, Declining bookings, Significant participation shifts).
- **Strict Data Rules (Section 10)**: Clear status distinctions (registered vs verified vs active vs available vs busy vs inactive), consistent timezone/period boundaries, no conflating payout requests with completed payments, server-side aggregation, **never masking API errors as `0`**, and zero PII/KYC leakage in dashboard summary responses.

### Document 2: Driver Management UI/UX Requirements (Admin Portal)
Requires 7 concrete functional & UX upgrades across Driver Operations, Verification, Support, Payroll, Sync Reliability, and Insights:
1. **Driver List**: Single unified status filter control (replacing multiple scattered status boxes), deduplicated single **View Details** action (opening complete Driver Details), keep Edit + Delete (with confirmation), add **Car Model filter** + Clear/Reset.
2. **KYC Documents & Verification Centre**: Admin **Manual Document Upload** (selector, drag/file picker, filename, preview, replace/remove, validation), **Document Navigation** (`Prev`/`Next` arrows, `X of Y` counter, disabled edge states, persistent driver info header), and **Approval Information** (reviewer name, timestamp, rejection reason, full **review/approval history** log).
3. **Support & Helpdesk**: Single aligned top filter row (**Search Ticket | All Categories | Filter by Status** side-by-side) + visible **Assigned Support Person** and ticket update owner metadata.
4. **Payroll — Status Filters & Trip-wise Earnings**: Full payout status filter set (**Requested, Under Review, Approved, Processing, Settled, Failed, Rejected**) combinable with date filter + reset; **Trip-wise Earnings breakdown** (`Trip 1`, `Trip 2`, `Trip 3`...) showing trip details, date, individual amount, and payment status alongside driver total.
5. **Sync Status & Failed Transactions**: Visible **Last Sync Date & Last Sync Time**, failed sync alerts & transaction failure reasons, and authorized admin **Retry** action with retained retry result/history.
6. **Business Insights & Driver Performance Tables**: Column sorting (asc/desc) with clear sort direction indicators, subtle row hover, formatted amounts/dates, tooltips, and aligned action/date bars.
7. **Common UI/UX Guidelines**: No crowded layouts, duplicate actions, or missing loading/empty/confirmation states; responsive across screen sizes.

---

## 3. Complete Prisma Schema Inventory (`apps/api/prisma/schema.prisma`)

Total Models Mapped: **92 Prisma models** across 9 logical platform domains (2,935 lines in `schema.prisma`).

| Domain | Models in `schema.prisma` | Key Unused / Untracked Highlights |
|---|---|---|
| **1. Identity & Audit** | `User`, `AuditLog` | No `Session` / `RefreshToken` / `LoginAttempt` / `OtpVerification`; `User` lacks `lastLoginAt`, `lastActiveAt`, acquisition/UTM; `AuditLog` lacks `tenantId`, `correlationId`, before/after state split |
| **2. Drivers, Vehicles & KYC** | `Driver`, `DriverReferral`, `Vehicle`, `DigioVerification` | No `DriverAvailabilityLog` (online/idle/busy hours); no `Driver`/`Vehicle` KYC review history table or `verifiedBy`/`verifiedAt`; `Vehicle` lacks seat capacity, fuel, year, fitness/permit/PUC expiry |
| **3. Fleets & Payouts** | `Fleet`, `FleetDriverHistory`, `FleetAdminUser`, `FleetPayoutRequest`, `FleetShortfallRecord`, `FleetIncentive`, `FleetIncentiveProgress`, `FleetShift` | No `FleetBankAccount` model; `FleetPayoutRequest` lacks UTR, reviewer actor, timestamps; `FleetIncentiveProgress` lacks payout settlement link; `FleetShift` lacks actual check-in/out |
| **4. Corporate ETS & Billing** | `CorporateTenant`, `CorporateOffice`, `CorporateDepartment`, `CorporateCostCenter`, `CorporateTransportZone`, `CorporateTenantPolicy`, `CorporateHoliday`, `CorporateEmployee`, `CorporateEmployeeLocation`, `CorporateEmployeeEmergencyContact`, `CorporateSafetyContact`, `CorporateAddressRequest`, `CorporateManagerRequest`, `CorporateNoShowReactivationRequest`, `CorporateShiftTemplate`, `CorporateRoster`, `CorporateRosterEntry`, `CorporateTransportRequest`, `CorporateRateCard`, `CorporateDriverRateCard`, `CorporateInvoice`, `CorporateInvoiceLine`, `CorporateInvoiceDispute`, `CorporateCreditNote` | Rich corporate analytics, address/manager/reactivation requests invisible in Admin Portal; `CorporateInvoice` lacks `dueDate`, `paidAt`, `paymentRef`, `CorporatePayment`; employee booking cadence not materialized |
| **5. Vendors** | `Vendor` | Only 1:1 `User`; no `VendorUser` sub-accounts, `VendorRateContract`, or typed `VendorEscrowHold` model |
| **6. Marketplace Demand & Pricing** | `Requirement`, `Offer`, `CorporateDriverOffer`, `LeadCapture`, `VehiclePricingTier`, `RateCardVersion`, `RateCardRow`, `LocalityMaster`, `ZonalQuoteSnapshot`, `PricingPlan`, `PricingSlab`, `PricingAudit`, `TripQuote`, `TripPricingSnapshot` | No `DispatchWave` history table; `CorporateDriverOffer` lacks `seenAt`/`distanceKm`/`etaMinutes`; `LeadCapture` lacks CRM owner/UTM/conversion link; 3 pricing engines lack unified quote conversion funnel |
| **7. Trips & Live Telemetry** | `Assignment`, `Trip`, `TripEvent`, `Review`, `CorporateRoute`, `CorporateRouteStop`, `CorporateVehiclePosition`, `CorporateTripEvent`, `CorporateRouteAssignmentEvent`, `CorporateTripFeedback` | Admin `/requirements`, `/assignments`, `/trips` just redirect to `/ops`; `Trip` lacks `arrivedAt`, `otpVerifiedAt`, `actualDistanceM`, `actualDurationSeconds`, `waitTimeSeconds`; no GPS history table for marketplace trips |
| **8. Finance & Settlements** | `Payment`, `LedgerEntry`, `Settlement`, `DriverSubscriptionPayment`, `Coupon`, `CouponRedemption`, `SystemPolicyConfig`, `CorporateDriverEarning`, `CorporatePayoutBatch`, `CorporatePayout`, `CorporatePayoutProviderEvent` | No `Refund` model; no `PaymentWebhookEvent` / `SyncJobLog` retry tracking for vendor payments or driver settlements; `DriverSubscriptionPayment` lacks `status` |
| **9. Support, SOS & Platform** | `Dispute`, `CorporateSupportTicket`, `CorporateSupportTicketAttachment`, `CorporateSupportTicketComment`, `CorporateSupportTicketActivity`, `CorporateTicketMessage`, `FleetSupportTicket`, `FleetSupportMessage`, `CorporateSosAlert`, `CorporateSosSmsDelivery`, `DeviceToken`, `Notification`, `NotificationPreference`, `NotificationCampaign`, `NotificationCampaignRecipient`, `FleetNotification`, `BlogPost`, `FeatureFlag` | No `AppVersionConfig` model; no SOS model for marketplace `Trip`; `CorporateSosAlert` lacks `acknowledgedById`; `Dispute` lacks `assignedToUserId` & `slaMinutes` |

---

## 4. Enterprise Cross-Module Finding: The Biggest Blind Spots Right Now

1. **Trip End-to-End Economics & Lifecycle Blind Spot**: Admin Portal has **no native pages** for `/requirements`, `/assignments`, or `/trips` (all redirect via `OpsModuleRedirect`). Meanwhile, `Trip` + `TripPricingSnapshot` + `Offer` + `Assignment` already store `offeredRate`, `driverRate`, `totalDriverEarnings`, `tollCharges`, `parkingCharges`, `vendorPricePaise`, `driverPayoutPaise`, `grossSpreadPaise`, `TripEvent` timeline, `cancellationFineAmount`, and `cancellationRefundAmount`—yet management cannot inspect a single trip's full timeline (Request → Dispatch Waves → Offer Seen/Accepted → Arrived → Started → Completed → Driver Earned vs Customer Charged vs Platform Margin) or total lifecycle duration inside Admin!
2. **Customer & Vendor Booking Frequency (Daily / Weekly / Monthly)**: Backend already has `/admin/reports/trips`, `/admin/reports/trips/weekly`, `/admin/reports/financial-companies`, `/admin/reports/financial-daily`, and `/admin/reports/corridors` in `admin.service.ts` + `client.ts`, **none of which are rendered on any Admin page**! And cohort metrics (vendor/corporate reorder frequency, churn alerts, LTV, corridor fill rate) are uncomputed.
3. **Corporate & Fleet Rich Telemetry Left Unused in Admin**: All 5 `corporate/analytics/*` endpoints, `CorporateTripFeedback` safety scores, `CorporateVehiclePosition` speed/battery/GPS breadcrumbs, `CorporatePayoutProviderEvent` webhook logs, and `FleetShortfallRecord` / `FleetIncentiveProgress` details sit unlinked or hidden from Admin executive visibility.
4. **Silent Fallback-to-Zero Bugs**: Both `admin.service.ts` (`getOperationalMetrics`, `getAuditLogs`) and `apps/admin/src/app/finance/page.tsx` swallow API errors and return `0`—explicitly violating Document 1 §10.
5. **Localhost `Vaishali` vs `origin/production` Sync Gap**: As audited separately, `origin/production` (`bcadeec7`) includes Platform Users `/users`, Driver Summary KPIs (`/admin/drivers/summary`), Corporate Employees tab & entity hard-deletes—which Phase 0 recommends reconciling into `Vaishali` before Phase 1 begins.
