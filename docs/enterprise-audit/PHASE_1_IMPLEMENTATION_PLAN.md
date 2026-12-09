# Phase 1 Implementation Plan — Core Admin UX & Driver Management Compliance

> **Reference:** [10_PHASED_IMPLEMENTATION_ROADMAP.md](./10_PHASED_IMPLEMENTATION_ROADMAP.md) · **Document 2 (*Driver Management UI/UX Requirements*)** · [`DESIGN.md`](../../DESIGN.md) · [`UX.md`](../../UX.md)  
> **Scope Rule:** Zero breaking schema migrations; leverage Cloudflare R2 (`StorageService`), Prisma models (`Driver`, `Settlement`, `FleetPayoutRequest`, `Payment`, `CorporateSupportTicket`, `FleetSupportTicket`, `Dispute`, `AuditLog`), and existing `apps/admin/src/components/common` primitives.

---

## Work Packages

### WP 1.1 — Driver List Filter & Action Improvements (Doc 2 §1)
- **Target Files:**
  - `apps/admin/src/app/drivers/page.tsx`
- **Changes:**
  1. Replace multi-row filter clutter with a single compact aligned filter bar: `Search` input + `Status` dropdown (`ALL`, `UNDER_REVIEW`, `PENDING`, `VERIFIED`, `REJECTED`, `SUSPENDED`) + `Car Model` dropdown (distinct normalized `vehicleModel` options derived from registered drivers) + `Fleet` dropdown + `Reset Filters` button.
  2. Remove duplicate inline `View Details →` link inside the Driver Name table cell so each row exposes one clear `View Details` / `Review KYC` action alongside `Route & Earnings`, `Edit`, and `Delete` (with `ConfirmDialog`), with consistent icons, spacing, and tooltips.

### WP 1.2 — KYC Documents & Verification Centre (Doc 2 §2)
- **Target Files:**
  - Backend: `apps/api/src/modules/admin/admin.module.ts`, `admin.controller.ts`, `admin.service.ts`
  - Frontend: `apps/admin/src/lib/api/client.ts`, `types.ts`, `components/verifications/DocumentPreviewModal.tsx`, `VerificationDetailModal.tsx`, `components/drivers/DriverComplianceDocumentsDrawer.tsx`, `app/drivers/page.tsx`, `app/verifications/page.tsx`
- **Changes:**
  1. **Admin Manual Document Upload:** Add `POST /admin/drivers/:id/documents` (multipart `FileInterceptor('document', max 10MB)` using `StorageService.saveFile` to R2, updating both typed `Driver.*Url` columns & `kycDocuments` JSON, and writing `ADMIN_DRIVER_DOCUMENT_UPLOADED` to `AuditLog`) + `DELETE /admin/drivers/:id/documents/:documentType` for clean remove/replace. Build upload UI (document type selector, file picker, filename display, inline preview, replace/remove, upload progress, validation errors) inside `DriverComplianceDocumentsDrawer` and `VerificationDetailModal`.
  2. **Document Navigation (`Prev` / `Next` + `X of Y`):** Upgrade `DocumentPreviewModal` to accept `documents[]`, `currentIndex`, `onNavigate`, and persistent `driverContext` header (`name`, `phone`, `verificationStatus`, `vehiclePlate`), adding `Previous` / `Next` buttons (plus Left/Right keyboard arrows), `X of Y` counter, and boundary disabled states.
  3. **Approval Information & Full History:** Enrich `getDriverDetails` with `reviewHistory` & `latestApproval` queried from `AuditLog` (`entityName: 'DRIVER', entityId: id` joined with reviewer `User` name/role), and render reviewer name, timestamp, rejection reason, and chronological history inside `VerificationDetailModal` and Driver Details view.

### WP 1.3 — Support & Helpdesk Filter Row & Ticket Ownership (Doc 2 §3)
- **Target Files:**
  - Backend: `apps/api/src/modules/admin/admin.controller.ts`, `admin.service.ts`, `apps/api/src/domains/fleet/fleet-admin-ops.controller.ts`, `fleet-admin-ops.service.ts`, `apps/api/src/domains/corporate/safety/corporate-support-ticket.service.ts`
  - Frontend: `apps/admin/src/app/support/page.tsx`, `apps/admin/src/components/fleet/FleetSupportDesk.tsx`, `apps/admin/src/lib/api/client.ts`, `types.ts`
- **Changes:**
  1. Redesign ticket filtering on all 3 Support desks (`Corporate ETS`, `On-Demand Helpdesk`, `Fleet Portal`) into one responsive aligned row: `Search Ticket` + `All Categories` dropdown + `Filter by Status` dropdown + `Reset`.
  2. Surface **Assigned Support Person / Team** and **Last Updated By / Timestamp** on every ticket row & detail drawer, adding `POST /admin/support/:desk/:id/assign` (updating `CorporateSupportTicket.assignedToUserId` or recording assignment in `AuditLog` + enriching responses cleanly).

### WP 1.4 — Payroll Status Filters & Trip-Wise Earnings (Doc 2 §4)
- **Target Files:**
  - Backend: `apps/api/src/modules/admin/admin.service.ts`, `apps/api/src/domains/fleet/fleet-admin-ops.controller.ts`, `fleet-admin-ops.service.ts`, `apps/api/src/modules/settlements/settlements.service.ts`
  - Frontend: `apps/admin/src/app/settlements/page.tsx`, `apps/admin/src/components/fleet/FleetPayoutsDesk.tsx`, `apps/admin/src/app/finance/page.tsx`, `apps/admin/src/lib/api/client.ts`, `types.ts`
- **Changes:**
  1. Unify payroll filtering with Status dropdown (`All`, `Requested`, `Under Review`, `Approved`, `Processing`, `Settled`, `Failed`, `Rejected`), Date From/To inputs, Search, and Reset Filters.
  2. Expose itemized **Trip-wise Earnings (`Trip 1`, `Trip 2`, `Trip 3`...)** endpoints/fields (`GET /admin/fleets/payouts/:id/trips` + enriched `settlements` & `getDriverFinancialHistory` trip payout statuses) and render an itemized Trip-wise Earnings table (trip index, ID/route, date, base/toll/parking/total earning, payment status) beside the driver/fleet total.

### WP 1.5 — Sync Status & Failed Transactions Retry (Doc 2 §5)
- **Target Files:**
  - Backend: `apps/api/src/modules/admin/admin.controller.ts`, `admin.service.ts`
  - Frontend: `apps/admin/src/app/finance/page.tsx`, `apps/admin/src/app/settlements/page.tsx`, `apps/admin/src/lib/api/client.ts`, `types.ts`
- **Changes:**
  1. Add `GET /admin/finance/sync-status` (authoritative server `lastSyncAt` date + time, failed `Settlement`/`Payment`/`CorporatePayout`/`CorporatePayoutProviderEvent` items, and recent `AuditLog` retry history).
  2. Add `POST /admin/finance/transactions/:type/:id/retry` (admin-only idempotent retry / reconciliation with retained `AuditLog` outcome history) and display Sync Health + Failed Transactions + Retry actions in `/finance` & `/settlements`.

### WP 1.6 — Business Insights & Performance Table Sorting (Doc 2 §6)
- **Target Files:**
  - `apps/admin/src/components/common/DataTable.tsx`
  - `apps/admin/src/app/business-insights/page.tsx`
- **Changes:**
  1. Upgrade `DataTable` with visual ascending/descending/neutral sort icons, `aria-sort`, and `sortValue?: (row) => string | number` support + subtle row hover.
  2. Enable `sortable: true` + `sortValue` on all columns in `business-insights/page.tsx`, add metric tooltips, and align date/action toolbars.

---

## Verification Checklist
1. `cd apps/api && npx tsc --noEmit` (zero TypeScript errors) and targeted Jest unit specs (`admin.service.spec.ts` etc.)
2. `cd apps/admin && npm run typecheck && npx eslint src` (zero errors)
3. Inspect light & dark mode CSS token compliance on all touched UI components (`DESIGN.md` & `UX.md`)
