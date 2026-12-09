# Module Audit 07 — Finance, Payroll, Ledger & Pricing

> **Routes Audited:** `/finance` (`apps/admin/src/app/finance/page.tsx`), `/settlements` (`apps/admin/src/app/settlements/page.tsx`), `/pricing*` (`/pricing`, `/pricing/matrix`, `/pricing/detail`, `/pricing/driver`, `/pricing/vendor`), `/coupons` (`apps/admin/src/app/coupons/page.tsx`)  
> **Components Audited:** `FleetPayoutsDesk.tsx`, `FleetShortfallsTab.tsx`, `FinanceCharts.tsx`, `VehicleCategoriesDrawer.tsx`  
> **Backend Audited:** `apps/api/src/modules/{payments,ledger,settlements,pricing,subscriptions,coupons}/*`, `apps/api/src/domains/corporate/billing/*`, `apps/api/src/modules/admin/admin.service.ts` (`getFinanceDashboard`, `getFinanceTransactions`, `getDriverFinancialHistory`, `getDailyFinancialReport`, `getFinancialCompanies`)  
> **Primary Benchmark:** Document 2 §§4–5 (*Payroll Status Filters, Trip-wise Earnings, Sync Status & Failed Transactions*) & Document 1 §10

---

## 1. Document 2 Compliance Audit (Payroll, Trip-wise Earnings & Sync Reliability)

### A. Section 4 — Payroll Status Filters & Trip-Wise Earnings
| Requirement (Doc 2 §4) | Current State (`settlements/page.tsx`, `FleetPayoutsDesk.tsx`, `finance/page.tsx`) | Exact Gap / Action Needed |
|---|---|---|
| **Comprehensive Payroll Status Filters** (`Requested`, `Under Review`, `Approved`, `Processing`, `Settled`, `Failed`, `Rejected`) | **Split & incomplete:** Driver `Settlements` only has 4 tabs (`ALL`, `PENDING`, `SETTLED`, `FAILED` — omits `PROCESSING`, `CANCELLED`); `FleetPayoutsDesk` uses `FleetPayoutStatus` (`REQUESTED`, `UNDER_REVIEW`, `APPROVED`, `SETTLED`, `REJECTED` — omits `FAILED`); **Corporate Payout Batches (`DRAFT | SUBMITTED | APPROVED | PROCESSING | PAID | FAILED`) aren't even visible in `/settlements`!** | Standardize filter bar across **Payroll & Settlements** supporting status filter (`Requested`, `Under Review`, `Approved`, `Processing`, `Settled`, `Failed`, `Rejected`) + **Date Range filter (`from`/`to`)** + **Reset Filters** button |
| **Trip-wise Earnings (`Trip 1`, `Trip 2`, `Trip 3`, ...)** | `FleetPayoutsDesk` shows only a single flat `amount` per period (`periodStart`..`periodEnd`) with **zero trip breakdown!** Driver `Settlement` drawer shows only bank details and lumpsum withdrawal amount (no linked trips!). Only `finance/page.tsx` Driver Detail Drawer shows `driverDetail.trips`, and even there **payment settlement status per trip is missing!** | Upgrade `GET /admin/fleets/payouts/:id` & `GET /settlements/:id` (plus Driver Payroll view) to return an itemized **Trip-wise Earnings Table** (`Trip 1`, `Trip 2`, `Trip 3`..., route, date/time, base fare + toll + parking, individual earning `₹`, payout status badge, and reconciled period total) |

### B. Section 5 — Sync Status & Failed Transactions
| Requirement (Doc 2 §5) | Current State (`finance/page.tsx`, `CorporatePayoutProviderEvent`, `Settlement`, `Payment`) | Exact Gap / Action Needed |
|---|---|---|
| **Last Sync Date & Last Sync Time** | `finance/page.tsx` L445 displays `Ledger Synced (HH:MM)` (time only, **no Date**, client-local `new Date()` rather than authoritative server/webhook sync timestamp!) | Display explicit **Last Sync Date + Last Sync Time** (IST formatted) sourced from backend sync/webhook status + manual sync button |
| **Failed Sync Alerts & Transaction Failure Details** | `Payment` (`status = FAILED`), `Settlement` (`status = FAILED`), `CorporatePayout` (`status = FAILED`, `attemptCount`, `failureReason`), and `CorporatePayoutProviderEvent` (`outcome = ILLEGAL_TRANSITION | AMOUNT_MISMATCH | UNMATCHED`) sit disconnected; **zero unified Failed Sync Alerts panel** in `/finance` or `/settlements` | Build a **Sync Health & Failed Transactions Monitor** surfacing failed settlements, failed vendor/subscription payments, failed corporate payouts, and unmatched/mismatch provider webhooks with failure reason & attempt count |
| **Authorized Admin Retry + Result History** | **Zero Retry buttons or retry attempt logs** exist in `/finance` or `/settlements` for failed payouts/syncs! | Add `POST /admin/finance/transactions/:type/:id/retry` (permission-checked, idempotent) + `SyncRetryLog` audit history so every retry outcome (`SUCCESS`/`FAILED`, actor, timestamp, provider ref) is retained |

---

## 2. Unused Stored Financial & Pricing Data Across Modules

1. **`CorporateInvoice`, `CorporateInvoiceDispute`, `CorporateCreditNote` (`corporate/billing/*`)**:
   - Complete invoicing, GST calculation, PDF generation (`GET /corporate/billing/invoices/:id/pdf`), invoice dispute escalation, and credit-note issuance exist in backend — **zero Admin Portal UI page exists to inspect corporate invoices, disputes, credit notes, or AR aging!**
2. **`CorporatePayoutBatch`, `CorporatePayout`, `CorporateDriverEarning`, `CorporatePayoutProviderEvent`**:
   - Enterprise corporate driver payout batches with TDS deduction (`grossPaise`, `tdsPaise`, `netPaise`), payout reversals, and provider webhook logs exist in DB — **completely invisible in `/finance` & `/settlements`!**
3. **Unused Financial Reports in `admin.service.ts`**:
   - `GET /admin/reports/financial-companies` & `GET /admin/reports/financial-daily` exist in `admin.service.ts` L2768–3074 & `client.ts` L1232–1305 — **unused in UI!**
4. **`DriverSubscriptionPayment` (`driver_subscription_payments`)**:
   - Stores trial/subscription payments (`amount`, `discountAmount`, `finalAmount`, `paymentMethod`, `couponCode`, `periodStart/End`). **Not shown in `/finance` revenue breakdown** (currently subscription revenue is invisible beside trip revenue!).
5. **`PricingAudit` (`pricing_audit`) & Quote Conversion Funnel (`TripQuote` -> `TripPricingSnapshot`)**:
   - `TripQuote` stores `status` (`ACTIVE | CONFIRMED | EXPIRED`), `isPeak`, `routeSource`, `routingPreference`, `vendorPricePaise`, `driverPayoutPaise`; `TripPricingSnapshot` stores `grossSpreadPaise` & `overrideReason`. Admin Pricing Studio (`/pricing`) shows plans/slabs, **but does not surface Quote Conversion %, Expired Quotes %, Peak Surcharge Hit Rate, or Override Margin Leakage!**
6. **Finance Error-Masking Bug (`finance/page.tsx` L108–125)**:
   - On API failure, `catch` silently overwrites `data` with all-zero `metrics: { totalRevenue: 0, ... }`, violating Document 1 §10.

---

## 3. Schema Gaps in Financial Models

- **No `Refund` Model**: Refunds lack dedicated tracking (`refundAmount`, `reason`, `gatewayRefundId`, `status`, `requestedBy`, `processedAt`).
- **No `BankAccount` Model** (`DriverBankAccount` / `FleetBankAccount`): `Settlement` snapshots bank text on each withdrawal row; verified accounts aren't reusable entities.
- **`Payment` Gateway & Failure Columns Missing**: Lacks `gatewayOrderId`, `gatewayPaymentId`, `failureCode`, `failureReason`, `capturedAt`, `refundedAt`, and webhook audit (`PaymentWebhookEvent`).
- **`Settlement` Execution Metadata Missing**: Lacks `failureReason`, `attemptCount`, `processedByUserId`, `idempotencyKey`.
- **`CorporateInvoice` Collection Fields Missing**: Lacks `issuedAt`, `dueDate`, `paidAt`, `paymentRef`, `CorporatePayment`.
- **`DriverSubscriptionPayment.status` Missing**: Cannot track failed/pending auto-debit renewals.
- **`LedgerEntry` Provenance Gaps**: Lacks `idempotencyKey`, `actorId`, `currency`, `metadata`.
