# Module Audit 02 — Identity, Users, Auth & Compliance Governance

> **Models Audited:** `User` (`users`, L136), `AuditLog` (`audit_logs`, L615)  
> **Backend Modules Audited:** `apps/api/src/modules/auth/*`, `apps/api/src/modules/users/*`, `apps/api/src/modules/audit/*`, `apps/api/src/domains/identity/*`, `apps/api/src/modules/admin/admin.service.ts` (`listUsers`, `getUserDetails`, `updateUser`, `updateUserStatus`, `deleteUser`, `getAuditLogs`)  
> **Frontend Audited:** `apps/admin/src/app/users/*`, `apps/admin/src/app/audit/page.tsx`, `apps/admin/src/app/login/page.tsx`

---

## 1. Stored Data Already in DB / Backend vs Missing in Admin Portal UI

| Model / Source | Data Stored & Available | Exposed in API? | Shown in Admin UI? | Audit Gap |
|---|---|---|---|---|
| `User` | `role`, `status`, `corporateTenantId`, `corporateRole`, `corporateOfficeIds`, `mustChangePassword` | Yes (`listUsers`, `getUserDetails`) | **Hidden on Localhost `Vaishali`** (`/users` redirects to Corporate Vendors; Platform Users exists on `origin/production`) | Localhost Admin cannot view or manage platform-wide `User` accounts (`EMPLOYEE`, `CUSTOMER`, `DRIVER`, `ADMIN`, `OPS`, `CORPORATE_ADMIN`, `CORPORATE_MANAGER`) or see `mustChangePassword` / `corporateOfficeIds` scope |
| `User` (Activity) | Linked counts (`ReviewsWritten`, `ReviewsReceived`, `ReporterDisputes`, `AccusedDisputes`, `CouponRedemption`, `DeviceToken`, `Notification`) | Partially in `getUserDetails` | **Not rendered** in `/users` list/drawer | No User 360° Activity Drawer showing a user's linked roles, notifications read/clicked, devices (`DeviceToken`), coupons redeemed, or disputes filed |
| `AuditLog` | `id`, `actorId`, `actorRole`, `action`, `entityName`, `entityId`, `payload` (Json), `ipAddress`, `userAgent`, `createdAt` | Partial (`GET /admin/audit-logs?limit=50`, drops `userAgent`!) | Shows table of latest 100 (`getAuditLogs(100)`), strips `userAgent` | Hardcoded limit of 50/100 with no date range filter, no entity filter (`DRIVER`, `SETTLEMENT`, `CORPORATE_TENANT`, `PRICING`), no server pagination, and **`userAgent` dropped by `getAuditLogs` mapper** (L2057–2068) |

---

## 2. Backend & Schema Gaps (Data Not Tracked Today)

### Missing User Telemetry (`User` Model)
- **`lastLoginAt` & `lastActiveAt`**: Currently only `FleetAdminUser` has `lastLoginAt`; platform `User` (Drivers, Vendors, Corporate Managers, Employees, Admins, Ops) has zero login/session timestamps! We cannot answer *"When did this vendor/manager/driver last open the app?"*
- **Login & OTP Failure Tracking**: No `LoginAttempt`, `OtpVerification`, or `Session` / `RefreshToken` table exists. Cannot audit OTP delivery latency, failed OTP rates, token revocation history, or concurrent multi-device logins.
- **Verification Timestamps**: `User` lacks `phoneVerifiedAt`, `emailVerifiedAt`, `deactivatedAt`, `deactivationReason`, and `statusUpdatedBy`.
- **Customer Acquisition & Attribution**: No `acquisitionChannel` (`ORGANIC | REFERRAL | ENTERPRISE_SALES | CAMPAIGN`), `utmSource`, `utmMedium`, `utmCampaign`, `referralCodeUsed`, or `firstBookingAt`.

### Missing Governance & Audit Diff Telemetry (`AuditLog` Model)
- **No `beforeState` / `afterState` diff structure**: `AuditLog.payload` is an unstructured JSON blob without uniform before/after snapshot diffs for financial or KYC mutations.
- **No `tenantId` or `correlationId`**: Cannot filter audit history for a specific corporate client (`tenantId`) or correlate an API request across multiple side effects (`LedgerEntry` + `Settlement` + `AuditLog`).
- **No `outcome` (`SUCCESS | DENIED | ERROR`)**: Denied authorization checks or failed high-privilege actions (payout approvals, delete attempts) are not systematically written to `AuditLog`.

---

## 3. Recommended Backend & UI Enhancements

1. **Reconcile `/users` Platform Users Directory + User 360° Drawer**:
   - Ensure `/users` Platform Users route, role tabs, search, `mustChangePassword` badge, `corporateTenantId` link, linked `DeviceToken` summary (OS, app version, last active), and safe delete rules match across branches.
2. **Enterprise Audit Logs Console (`/audit`)**:
   - Upgrade `GET /admin/audit-logs` to support server-side pagination, `from`/`to` date range, `entityName` filter, `actorId`/`entityId` filter, CSV export, and return `userAgent` + structured `beforeState`/`afterState` diff viewer in the Audit Drawer.
3. **Track `User.lastLoginAt`, `lastActiveAt`, and `Session` / `AuthEvent` Log**:
   - Capture last-login/activity timestamps in `AuthService` and log high-risk security events (failed admin logins, password resets, status suspensions, MFA events) to power churn, security, and operational activity metrics.
