# Module Audit 03 — Drivers, Vehicles & KYC Verification

> **Routes Audited:** `/drivers` (`apps/admin/src/app/drivers/page.tsx`), `/verifications` (`apps/admin/src/app/verifications/page.tsx`)  
> **Components Audited:** `DriverComplianceDocumentsDrawer.tsx`, `VerificationDetailModal.tsx`, `DocumentPreviewModal.tsx`, `DigioVerificationPanel.tsx`, `VerificationFilterBar.tsx`, `VerificationStatsHeader.tsx`, `useVerificationCenter.ts`  
> **Backend Audited:** `apps/api/src/modules/drivers/*`, `apps/api/src/modules/vehicles/*`, `apps/api/src/modules/digio/*`, `apps/api/src/modules/admin/admin.service.ts` (`listDrivers`, `getDriverDetails`, `verifyDriver`, `rejectDriver`, `suspendDriver`, `reactivateDriver`, `clearDriverCooldown`, `updateDriver`)  
> **Primary Benchmark:** Document 2 (*Driver Management UI/UX Requirements*, §§1, 2, 7)

---

## 1. Document 2 Compliance Audit (Driver List & Verification Centre)

### A. Section 1 — Driver List Filter & Action Improvements
| Requirement (Doc 2 §1) | Current Codebase State (`drivers/page.tsx`) | Exact Gap / Action Needed |
|---|---|---|
| **Single compact status filter control** (All Drivers, Under Review, Approved/Verified, Rejected, etc.) aligned with Search | Uses horizontal pill tabs (`FilterBar` `STATUS_TABS`: `ALL`, `UNDER_REVIEW`, `PENDING`, `VERIFIED`, `REJECTED`, `SUSPENDED`) + separate Fleet `<select>` below on a second row | Consolidate Status filter into a clean compact filter row inline with Search, Car Model filter, Fleet filter, and Reset so filters occupy minimal vertical space and update cleanly with empty states |
| **Deduplicate "View Details" options** | **Bug confirmed at L959 & L1074:** Row renders BOTH an underlined `View Details →` link inside the Name cell AND a `View Details` / `Review KYC` button inside the `Actions` column! | Remove the duplicate inline `View Details →` text link (or row action duplication), leaving one clear **View Details** action (and clear View Details / Edit / Delete actions) opening the complete Driver Details view |
| **Keep Edit & Delete with confirmation** | `Edit` drawer + `Delete` `ConfirmDialog` exist (L1091–1117, L1124+) | Preserve cleanly with consistent icon spacing & tooltips |
| **Add Car Model filter** | `vehicleModel` is displayed (`Maruti Dzire`) and editable in Edit Drawer, **but NO filter exists** for vehicle/car model (`make`/`model`)! | Add dynamic Car Model `<select>` (populated from registered drivers' distinct normalized `vehicleModel` values or backend distinct facet) combinable with Status, Fleet, and Search + **Clear / Reset Filters** button |
| **50-row truncation & Summary KPIs (vs `production`)** | `Vaishali` lacks `GET /admin/drivers/summary`, paginated `getDrivers`, and `UNDER_REVIEW` `updatedAt desc` sorting present in `origin/production` | Reconcile pagination & `/admin/drivers/summary` cleanly with the compact Document 2 filter design |

### B. Section 2 — KYC Documents & Verification Centre
| Requirement (Doc 2 §2) | Current Codebase State (`VerificationDetailModal.tsx`, `DocumentPreviewModal.tsx`, `DriverComplianceDocumentsDrawer.tsx`, `DigioVerificationPanel.tsx`) | Exact Gap / Action Needed |
|---|---|---|
| **Admin Manual Document Upload** | Admins can only *view* documents (`DriverComplianceDocumentsDrawer`, `VerificationDetailModal`) or run Digio checks — **no admin UI or endpoint exists to upload/replace a KYC document on behalf of a driver!** (`drivers.controller.ts` `POST drivers/documents/upload` is driver-scoped!) | Build `POST /admin/drivers/:id/documents` (using R2 storage) + Admin Manual Document Upload UI (document type selector: DL Front/Back, RC Front/Back, Insurance, Vehicle Photo, Aadhaar Front/Back, PAN, Selfie; drag/file upload zone, filename display, preview, replace/remove, upload progress, format & file-size validation) |
| **Document Navigation (`Prev`/`Next` + `2 of 5` counter + persistent driver info)** | `DocumentPreviewModal.tsx` only accepts a single `document` and renders **Zoom / Rotate / Close** — zero `Prev`/`Next` arrows, zero `2 of 5` counter, zero persistent driver bar! `DriverComplianceDocumentsDrawer.tsx` has prev/next between slots in drawer, not in Verification Centre modal! | Pass full `documents[]` + `currentIndex` + persistent `driverSummary` header into `DocumentPreviewModal` with `← Previous` / `Next →` buttons (and Left/Right keyboard arrows), `X of Y` counter, disabled boundary buttons, and always-visible driver identity/KYC bar |
| **Approval Information & Full History** | `Driver` & `Vehicle` models have **no `verifiedAt`, `verifiedBy`, and no `KycReviewHistory` table!** `VerificationDetailModal` only shows current `verificationStatus` and `rejectionReason` — admins cannot see **who reviewed/approved/rejected**, **exact date & time**, or **prior verification attempts**! | Add `KycReviewLog` (or typed `Driver.verifiedBy`/`verifiedAt` + `kycReviewHistory` table) recording every `VERIFIED`, `REJECTED`, `SUSPENDED`, `REACTIVATED`, `REOPENED`, and `ADMIN_DOC_UPLOADED` action with `reviewerUserId`, `reviewerName`, `action`, `reason`, `notes`, and `createdAt`; display in both `VerificationDetailModal` and Driver Details page |

---

## 2. Unused Stored Data Already in Schema (`Driver`, `Vehicle`, `DigioVerification`, `DriverReferral`)

- **`Driver` behavioral & penalty signals**: `acceptedOffers`, `declinedOffers`, `consecutiveDeclines`, `cooldownUntil`, `cooldownLevel`, `lastCooldownAt` — cooldown trigger/clear button exists, but **`consecutiveDeclines`, `cooldownLevel`, `lastCooldownAt`, `acceptedOffers` vs `declinedOffers` ratio, and `referralCode` / `referredBy` tree** are invisible or under-emphasized in `/drivers`.
- **`Driver` GPS & freshness**: `currentLat`, `currentLng`, `lastLocationAt` — Admin sees no staleness indicator (e.g., *"Location updated 4h ago"*) or map preview in Driver Details!
- **`Vehicle` relational table (`vehicles`)**: `rcNumber`, `insuranceExpiry`, `make`, `model`, `verificationStatus` exist on `Vehicle`, separate from `Driver`'s denormalized `vehicleType/Model/Plate`. Admin UI barely surfaces multi-vehicle history, `insuranceExpiry` countdown alerts, or `Vehicle` verification status!
- **`DigioVerification`**: `summary`, `matchScore`, `complianceOk`, `complianceNotes`, `errorMessage`, `expiresAt` are only partially surfaced inside `DigioVerificationPanel`; DigiLocker failed/expired reattempts lack batch monitoring.
- **`DriverReferral`**: `rewardPaise`, `status` (`PENDING_VERIFICATION | UNLOCKED_READY_TO_CLAIM | CLAIMED | REVOKED`), `refereeVerifiedAt`, `claimedAt` are completely invisible in `/drivers` (Admin cannot see who referred whom or audit fraudulent referral rings!).

---

## 3. Data Not Tracked Yet (Customer/Supply Intelligence Gaps)

1. **`DriverAvailabilityLog` (Session & Utilization Telemetry)**: Tracks exact online/offline/busy transitions (`OFFLINE` ↔ `AVAILABLE` ↔ `BUSY`) to compute true **online hours/day**, **idle vs on-trip utilization %**, **shift adherence**, and **supply coverage by hour & zone** (required for Doc 1 §2 Marketplace Health & §3 Demand vs Supply!).
2. **`KycReviewHistory` Audit Table**: Dedicated history of every manual & automated (Digio) KYC state transition (`actorId`, `actorName`, `fromStatus`, `toStatus`, `reason`, `documentSlot`, `createdAt`).
3. **Compliance Document Expiries**: `dlExpiry`, `fitnessExpiry`, `permitExpiry`, `pucExpiry`, `policeVerificationStatus`/`Expiry` on `Driver`/`Vehicle` for automated pre-expiry alerts.
4. **Driver Earnings vs Utilization Rollup**: Connecting driver trips (`totalTrips`), online hours, offer acceptance/decline behavior, and lifetime earnings per vehicle category.
5. **GPS Motion Context on `Driver`**: Adding `heading`, `speedKph`, `gpsAccuracyM` (already present on `CorporateVehiclePosition`!) to `Driver` live location updates.
