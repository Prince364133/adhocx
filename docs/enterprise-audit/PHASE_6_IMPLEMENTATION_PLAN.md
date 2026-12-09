# Phase 6 Implementation Plan — Enterprise Finance, Payroll, Invoicing & Sync Reliability Center

> **Reference:** [10_PHASED_IMPLEMENTATION_ROADMAP.md](./10_PHASED_IMPLEMENTATION_ROADMAP.md) · [`07_AUDIT_FINANCE_PAYROLL_LEDGER_AND_PRICING.md`](./07_AUDIT_FINANCE_PAYROLL_LEDGER_AND_PRICING.md) · **Document 2 §§4–5** · [`DESIGN.md`](../../DESIGN.md) · [`UX.md`](../../UX.md)

---

## Work Packages

### WP 6.1 — Enterprise Finance Summary, Bank Ledger & Quote Funnel Backend (`apps/api`)
- **Target Files:**
  - `apps/api/src/modules/admin/finance-enterprise.helper.ts`
  - `apps/api/src/modules/admin/admin.controller.ts`
  - `apps/api/src/modules/admin/admin.service.ts`
- **Changes:**
  1. Add **`GET /admin/finance/enterprise-summary`** aggregating:
     - **Driver Subscriptions (`DriverSubscriptionPayment`)**: total collected INR, coupon discounts INR, payment count, recent transactions.
     - **Pricing Quote Conversion & Leakage (`TripQuote` → `TripPricingSnapshot`)**: total quotes, confirmed vs expired vs active quotes, conversion %, peak surcharge frequency, confirmed gross spread INR, and manual override counts.
     - **Unified Bank Verification Ledger (`BankAccount` + Fleet `DigioVerification` + Driver `Settlement` bank profiles)**: normalized verified & pending beneficiary accounts across Drivers & Fleets.

### WP 6.2 — Admin API Client & TypeScript Contracts (`apps/admin/src/lib/api/`)
- Add `FinanceEnterpriseSummary`, `CorporateInvoiceListItem` in `types.ts`.
- Add `adminApi.getFinanceEnterpriseSummary()`, `adminApi.listCorporateInvoices(params)`, and `adminApi.downloadCorporateInvoicePdf(invoiceId)` in `client.ts`.

### WP 6.3 — Unified Payouts Desk & Bank Ledger on `/settlements`
- Upgrade `apps/admin/src/app/settlements/page.tsx` with 4 unified desks:
  1. `DRIVER`: Driver Withdrawals (with Doc 2 §4 itemized Trip-wise Earnings + date filters).
  2. `FLEET`: Fleet Owner Payouts (with itemized Trip-wise Earnings + bank verification).
  3. `CORPORATE_BATCHES`: **`CorporatePayoutBatchesDesk.tsx`** displaying Corporate ETS driver payout batches (`DRAFT | SUBMITTED | APPROVED | PROCESSING | PAID | FAILED`), Gross / TDS / Net breakdown, Checker Approval + Submit actions, and payout reconciliation summary.
  4. `BANK_LEDGER`: **`BankVerificationLedgerTab.tsx`** displaying unified Driver & Fleet beneficiary bank accounts & verification statuses.

### WP 6.4 — Corporate Billing, Subscriptions & Pricing Quote Funnel (`/finance` & `/pricing`)
- Build `apps/admin/src/components/finance/CorporateBillingAndSubscriptionsTab.tsx` and wire a new `Corporate Billing & Subscriptions` tab into `apps/admin/src/app/finance/page.tsx` covering:
  - Corporate B2B Invoices list (`DRAFT | ISSUED | PAID | DISPUTED`), GST breakdown, and authenticated PDF download.
  - Invoice Disputes resolution queue (`Accept` / `Reject`) and issued Credit Notes ledger.
  - Driver Subscription Revenue KPI strip and recent subscription payments table.
- Update `apps/admin/src/app/pricing/page.tsx` with a live **Quote Conversion & Margin Leakage Funnel** card powered by `adminApi.getFinanceEnterpriseSummary()`.

---

## Verification Checklist
1. `cd apps/api && npx tsc --noEmit`
2. `cd apps/api && npx jest test/admin.service.spec.ts`
3. `cd apps/admin && npm run typecheck && npx eslint src`
