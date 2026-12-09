# Module Audit 04 — Fleets & Vendors Ecosystem

> **Routes Audited:** `/fleets` (`apps/admin/src/app/fleets/page.tsx`), `/vendors` & `/users` (`apps/admin/src/app/vendors/page.tsx`, `apps/admin/src/app/users/UsersAndVendorsView.tsx`), `/vendors/[vendorId]/fulfillment`  
> **Components Audited:** `FleetPortalAccessTab.tsx`, `FleetShortfallsTab.tsx`, `FleetPayoutsDesk.tsx`, `FleetSupportDesk.tsx`  
> **Backend Audited:** `apps/api/src/domains/fleet/*`, `apps/api/src/modules/vendors/*`, `apps/api/src/modules/admin/admin.service.ts` (`listVendors`, `createVendor`, `getVendorDetails`, `getVendorFulfillment`, `verifyVendor`, `rejectVendor`, `updateVendorStatus`, `deleteVendor`)

---

## 1. Fleet Domain Audit (`Fleet*` Models)

### Data Stored in DB vs Admin UI Visibility

| Schema Model | Fields Stored in DB | Current Admin Exposure | Missing in Admin UI / Untapped Telemetry |
|---|---|---|---|
| `Fleet` | `code`, `codeStatus`, `codeRotatedAt`, `ownerName`, `phone`, `email`, `status`, `city`, `address`, `gstin`, `notes` | Shown in `/fleets` list & detail drawer | Missing **Fleet Active Drivers count vs Zero-Completed-Trip Drivers**, **Declining Activity indicator**, and **Fleet Code Rotation History** in detail view. (`Vaishali` also lacks `Delete Fleet` action present on `origin/production`.) |
| `FleetDriverHistory` | `action` (`ASSIGNED | TRANSFERRED | REMOVED`), `fromFleetId`, `toFleetId`, `performedByAdminId`, `notes`, `createdAt` | Partially shown in Fleet Drivers tab | Not surfaced on the **Driver Details** timeline inside `/drivers` (cannot see driver's historical fleet transfers from Driver view) nor aggregated for churn/poaching analytics |
| `FleetAdminUser` | `fullName`, `email`, `phone`, `role` (`FLEET_OWNER | FLEET_MANAGER`), `permissions` (Json), `status`, `lastLoginAt` | Managed in `FleetPortalAccessTab` | **`lastLoginAt`** and **`permissions`** granularity are barely surfaced for identifying dormant Fleet Owners (Doc 1: *Inactive Fleets*); `Vaishali` lacks per-user `Delete` (`deleteFleetPortalUser`) |
| `FleetPayoutRequest` | `referenceCode`, `amount`, `periodStart`, `periodEnd`, `status`, `rejectionReason`, `notes`, `settledAt` | Managed in `/settlements?context=fleet` (`FleetPayoutsDesk`) | Does **not** break down completed trips inside `[periodStart..periodEnd]` per driver (Doc 2 §4 Trip-wise earnings!), nor show linked Bank Account / UTR reference |
| `FleetShortfallRecord` | `periodStart`, `periodEnd`, `minimumTripsRequired`, `actualTripsOffered`, `shortfallTrips`, `compensationAmount`, `status`, `approvedByAdminId`, `settledAt` | Managed in `FleetShortfallsTab` | No executive summary rollup on Business Insights / Finance showing total shortfall liability & dispute status |
| `FleetIncentive` & `FleetIncentiveProgress` | `type` (`TARGET_BASED | TIME_BASED`), `targetTrips`, `requiredDurationMinutes`, `timeWindowStart/End`, `rewardAmount`, `completedCount`, `activeMinutes`, `qualified`, `qualifiedAt` | Visible in Fleet Portal; limited Admin visibility | Admin cannot inspect **Fleet Incentive ROI**, driver qualification rates, or whether qualified incentives were actually paid out (`FleetIncentiveProgress` lacks `rewardPaid`/`payoutId`) |
| `FleetShift` | `title`, `shiftStart`, `shiftEnd`, `status` (`SCHEDULED | ACTIVE | COMPLETED | CANCELLED`) | Fleet Portal only | **Completely invisible in Admin `/fleets`!** Admin cannot track fleet shift adherence or why a fleet has zero active drivers during peak hours |

### Untracked Data Needed in Fleet Schema
- **`FleetBankAccount` table** (dedicated verified bank entity with `accountHolder`, masked `accountNumber`, `ifsc`, `bankName`, `verificationStatus`, `digioRef`, `verifiedByAdminId`, `verifiedAt`).
- **`FleetPayoutRequest` settlement audit fields**: `utrNumber`, `bankAccountId`, `reviewedByAdminId`, `reviewedAt`, `approvedAt`, `attemptCount`, `failureReason`, `lastRetryAt` (required by Doc 2 §5!).
- **`FleetShift` actual attendance**: `actualCheckInAt`, `actualCheckOutAt`, `createdById`.

---

## 2. Vendor Domain Audit (`Vendor` Model)

### Data Stored in DB vs Admin UI Visibility
- **`Vendor`** (`vendors`): `id`, `userId`, `organizationName`, `fullName`, `phone`, `gstNumber`, `address`, `verificationStatus`, `escrowBalance`, `rejectionReason`, `kycDocuments`, `approvedAt`, `corporateTenantId`, `createdAt`, `updatedAt`.
- **What Admin sees today**: Status list (`/vendors`), Onboard Vendor drawer (now with optional password), detail drawer (`getVendorDetails`), and Fulfillment tracker (`/vendors/[vendorId]/fulfillment`).
- **What is hidden / under-utilized**:
  1. **`getVendorFulfillment` (`admin.service.ts` L1108)**: Calculates requirement + trip + driver assignments + payment summary for a vendor, **but lacks longitudinal booking cadence analytics**: daily booking frequency, weekly average bookings, day-of-week booking heatmap, repeat-corridor concentration, fulfillment rate %, and `NO_DRIVER_AVAILABLE` failure count per vendor!
  2. **`escrowBalance` & Ledger History**: `Vendor.escrowBalance` is shown as a snapshot balance, yet Admin cannot inspect the vendor's full `LedgerEntry` + `Payment` + `Requirement` cost history together in a single timeline (`totalSpent`, `pendingRefunds`, `cancelledSpend`, average trip expense per booking).
  3. **`corporateTenantId` linkage**: Auto-provisioned vendors linked to `CorporateTenant` (from PR #66 Custom Bookings) need clear badge & link to `/companies/[id]` so Admin distinguishes organic B2B marketplace vendors from auto-created corporate booking proxies!
  4. **Verification / Activation KPIs (Doc 1 §§2, 5, 6)**: Admin has no automated metrics on `Active vs Inactive Vendors` (e.g., last requirement posted date, days since last booking, declining vendor volume alerts).

### Untracked Data Needed in Vendor Schema
- **`VendorUser` / Team Sub-Accounts**: Currently `Vendor` is strictly 1:1 with `User`, preventing enterprise vendors from having dispatchers + finance managers with scoped permissions.
- **`VendorEscrowHold` / Wallet Topup table**: Structured escrow hold/release ledger tied cleanly to `Requirement` IDs and `Payment` IDs.
- **Approved/Rejected Actor on `Vendor`**: `Vendor` stores `approvedAt`, but lacks `approvedBy`, `rejectedAt`, `rejectedBy`.
- **Vendor Commercial Profile**: `city`, `industry`, `billingCycle`, `creditLimit`, `accountManagerId` (for tracking B2B vendor health & retention).
