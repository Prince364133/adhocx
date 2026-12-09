# Phase 7 Implementation Plan — Design System Sweep (Batches R1–R5) & Customer / Platform Telemetry

> **Phase Gate Status:** Approved (`proceed` received after Phase 6 completion & verification)
> **Governing Docs:**
> - [`DESIGN.md`](../../DESIGN.md) & [`UX.md`](../../UX.md)
> - [`09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md`](./09_DESIGN_AND_UX_REDESIGN_BATCH_PLAN.md) (Batches R1–R5)
> - [`02_AUDIT_IDENTITY_USERS_AND_GOVERNANCE.md`](./02_AUDIT_IDENTITY_USERS_AND_GOVERNANCE.md) (User 360° & Audit Log Diffs)
> - [`08_AUDIT_SUPPORT_NOTIFICATIONS_SAFETY_SYSTEM_PLATFORM.md`](./08_AUDIT_SUPPORT_NOTIFICATIONS_SAFETY_SYSTEM_PLATFORM.md) (Notification CTR, DeviceToken OS/Version Matrix, `AppVersionConfig`)

---

## 1. Objectives & Scope

Phase 7 closes two parallel tracks:
1. **Customer, Auth, Notification & App Release Telemetry (`apps/api` + `apps/admin`)**:
   - **Notification CTR & `DeviceToken` OS/App Version Matrix**:
     - Expand `NotificationsService.getMetrics()` (`GET /notifications/admin/metrics`) to surface `inAppReadCount`, `inAppClickedCount`, `readRatePct`, `clickThroughRatePct`, `optOutUsersCount` (`NotificationPreference`), `staleDevices30dCount`, and `deviceMatrix` (grouped by `platform` + `appVersion` and top `deviceModel`s).
     - Render Read Rate, Click-Through Rate (CTR), Opt-Outs, and Device OS / App Version Distribution Matrix in `apps/admin/src/app/notifications/page.tsx`.
   - **User 360° Activity Drawer (`apps/api` + `apps/admin`)**:
     - Expand `AdminService.getUserDetails(id)` (`GET /admin/users/:id`) to safely fetch `lastLoginAt`, `lastActiveAt`, `phoneVerifiedAt`, `emailVerifiedAt`, `mustChangePassword`, `acquisitionChannel`, linked `devices` (`DeviceToken[]`), `notificationStats` (total/read/clicked), `couponsRedeemed` (`CouponRedemption[]`), `disputesSummary` (`reporterDisputes` / `accusedDisputes` counts + recent items), and `recentLoginAttempts` (`LoginAttempt[]`).
     - Render a complete **User 360° Drawer / Detail View** inside `apps/admin/src/app/users/UsersAndVendorsView.tsx` showing Registered Devices, Notification Engagement, Coupon ROI, Disputes, and Recent Auth/Login Activity.
   - **`AppVersionConfig` Release Manager (`apps/api` + `apps/admin`)**:
     - Add `GET /admin/app-version` & `PUT /admin/app-version` (plus `AppUpdateService.listAdminVersionConfigs()` & `upsertAdminVersionConfig()` backed by `prisma.appVersionConfig` with `AuditLog` `beforeState`/`afterState` recording).
     - Build **App Version & Force-Update Manager** tab in `apps/admin/src/app/feature-flags/page.tsx` (`Feature Flags` | `App Releases`) allowing Admins to inspect & configure `platform`, `latestVersionName`, `latestVersionCode`, `minSupportedVersionCode`, `forceUpdate`, `apkUrl`, `playStoreUrl`, and `releaseNotes[]`.
   - **Enterprise Audit Log Diff Viewer & Filters (`apps/api` + `apps/admin`)**:
     - Upgrade `GET /admin/audit-logs` (`AdminService.getAuditLogs`) to support `limit`, `page`, `entityName`, `actorRole`, `from`, `to`, `search` and preserve `userAgent`, `tenantId`, `correlationId`, `beforeState`, `afterState`.
     - Upgrade `apps/admin/src/app/audit/page.tsx` with server filter controls (Date From/To, Entity filter, Search, CSV export) and a side-by-side / structured **Before State vs. After State Diff Viewer** + `userAgent` & `correlationId` in the detail `Drawer`.

2. **Batches R1–R5 Full `DESIGN.md` & `UX.md` Compliance Sweep (`apps/admin`)**:
   - **Dark Mode Parity (`#121212` / `#1b1b1b` / `#222222` / `#383838` / `#f5f5f5`)** & **Light Mode Parity (`#f8fafc` / `#ffffff` / `#5728b2`)** across every route and modal/drawer.
   - Replace remaining `<div className="admin-page">` wrappers with semantic `<main className="admin-page">` across all top-level pages (`audit`, `blogs`, `coupons`, `disputes`, `drivers`, `finance`, `leads`, `notifications`, `settlements`, `support`, `users`, `verifications`).
   - Strip forbidden `maxWidth: "1280px"` / `maxWidth: "1480px"` page containers (`pricing/page.tsx`, `feature-flags/page.tsx`, `fleets/page.tsx`) so Admin uses 100% fluid viewport width (`DESIGN.md` §5, `UX.md` §3.4).
   - Eliminate hardcoded hex colors (`#10B981`, `#EF4444`, `#F59E0B`, `#9CA3AF`, `#2563EB`, `#0284C7`, `#0F172A`, `#F8FAFC`, `#E2E8F0`, `#34D399`, `#FB923C`, `#94A3B8`, `#ffffff`, `#6366F1`, `#EAB308`) in page/chart components (`feature-flags/page.tsx`, `finance/page.tsx`, `drivers/page.tsx`, `drivers/route-earnings/page.tsx`, `blogs/page.tsx`, `fleets/page.tsx`) in favor of canonical `style.css` CSS variables (`var(--color-success)`, `var(--color-danger)`, `var(--color-warning)`, `var(--color-info)`, `var(--text-brand)`, `var(--bg-card)`, `var(--bg-card-elevated)`, `var(--text-primary)`).
   - Ensure `finance/page.tsx` uses `<ErrorState />` + Retry on failures instead of silent zeroes and uses canonical tab styling rather than inline `#ffffff` button overrides.

---

## 2. File Change Plan

### Backend (`apps/api`)
- `src/modules/notifications/notifications.service.ts`: Enrich `getMetrics()` with in-app read/click CTR, opt-out count, stale devices, and `deviceMatrix` (OS x App Version + top models).
- `src/modules/app-update/app-update.service.ts`: Add `listVersionConfigs()` and `upsertVersionConfig(dto, adminId)` with Prisma `appVersionConfig` persistence and `AuditLog` diff capture.
- `src/modules/admin/admin.controller.ts` & `admin.service.ts`:
  - Expand `GET /admin/users/:id` (`getUserDetails`) with User 360° telemetry (`devices`, `notificationStats`, `couponsRedeemed`, `disputesSummary`, `recentLoginAttempts`, `lastLoginAt`, `lastActiveAt`).
  - Expand `GET /admin/audit-logs` (`getAuditLogs`) with `entityName`, `actorRole`, `from`, `to`, `search`, `limit`, preserving `userAgent`, `tenantId`, `correlationId`, `beforeState`, `afterState` (backwards-compatible array response with optional filter params).
  - Add `GET /admin/app-version` and `PUT /admin/app-version` delegating to `AppUpdateService` (or direct resilient `db.appVersionConfig` + `audit.log` inside `AdminModule`).
- `test/admin.service.spec.ts`: Add unit tests verifying User 360° `getUserDetails`, enriched `getAuditLogs` diff/filter fields, and `upsertAppVersionConfig`.

### Frontend (`apps/admin`)
- `src/lib/api/types.ts` & `src/lib/api/client.ts`: Update `NotificationMetrics`, `UserProfileDetail`, `AuditLogItem`, add `AppVersionConfigItem` + `adminApi.getAppVersions()`, `adminApi.saveAppVersion()`, and expanded `adminApi.getAuditLogs(params)`.
- `src/app/notifications/page.tsx`: Surface Read/Click CTR cards, Opt-Out KPI, Device OS & App Version Matrix table, and `<main className="admin-page">`.
- `src/app/users/UsersAndVendorsView.tsx`: Surface User 360° telemetry sections (Last Login/Active, Linked Devices table, Notification Read/Click Funnel, Redeemed Coupons & Disputes) + `<main className="admin-page">`.
- `src/app/feature-flags/page.tsx`: Strip `maxWidth: "1280px"`, replace all hardcoded `#10B981`/`#EF4444`/`#F59E0B`/`#9CA3AF` with semantic tokens/classes, add `<main className="admin-page">`, and add `App Releases (AppVersionConfig)` tab.
- `src/app/audit/page.tsx`: `<main className="admin-page">`, entity/date filters, CSV export, and Before/After JSON Diff Viewer + `userAgent` & `correlationId` in Drawer.
- **Batches R1–R5 Sweep Files**:
  - `src/styles/style.css` (verify dark-mode surface tokens & `.tabular-nums` helper, fix `.toggle-slider:before` hardcoded `white` if needed).
  - `src/app/pricing/page.tsx` & `src/app/pricing/matrix/PricingMatrixWorkspace.tsx`: Strip `maxWidth: "1280px"`, normalize `<main className="admin-page">`.
  - `src/app/drivers/page.tsx` & `src/app/drivers/route-earnings/page.tsx`: Replace hardcoded SVG tooltip/rating hex colors with CSS tokens + `<main className="admin-page">`.
  - `src/app/finance/page.tsx`, `src/app/blogs/page.tsx`, `src/app/coupons/page.tsx`, `src/app/disputes/page.tsx`, `src/app/settlements/page.tsx`, `src/app/support/page.tsx`, `src/app/verifications/page.tsx`, `src/app/fleets/page.tsx`: Semantic `<main className="admin-page">`, strip `maxWidth: "1480px"` in `fleets/page.tsx`, replace inline hex overrides (`#2563EB`, `#0284C7`, `#6366F1`, `#ffffff` active button overrides) with theme tokens & `<ErrorState />` in `finance/page.tsx`.

---

## 3. Verification Criteria
1. `apps/api`: `npx tsc --noEmit` exits `0`; `npx jest test/admin.service.spec.ts test/notifications` (and related specs) pass 100%.
2. `apps/admin`: `npm run typecheck` exits `0`; `npx eslint src` exits `0` errors; `npm run build` exits `0` cleanly (no missing imports, CSS/TSX bundle passes).
