# Module Audit 06 — Corporate ETS & Custom Bookings

> **Admin Routes Audited:** `/companies` (`apps/admin/src/app/companies/page.tsx`), `/companies/[id]` (`apps/admin/src/app/companies/[id]/page.tsx`), `/vendors`  
> **Backend Audited:** `apps/api/src/domains/corporate/*` (`analytics`, `billing`, `bookings`, `dispatch`, `execution`, `operations`, `rider`, `rosters`, `routing`, `safety`, `scheduling`, `tenants`, `tracking`)  
> **Prisma Models (28 models):** `CorporateTenant`, `CorporateOffice`, `CorporateDepartment`, `CorporateCostCenter`, `CorporateTransportZone`, `CorporateTenantPolicy`, `CorporateHoliday`, `CorporateEmployee`, `CorporateEmployeeLocation`, `CorporateEmployeeEmergencyContact`, `CorporateSafetyContact`, `CorporateAddressRequest`, `CorporateManagerRequest`, `CorporateNoShowReactivationRequest`, `CorporateShiftTemplate`, `CorporateRoster`, `CorporateRosterEntry`, `CorporateTransportRequest`, `CorporateRoute`, `CorporateRouteStop`, `CorporateVehiclePosition`, `CorporateTripEvent`, `CorporateRouteAssignmentEvent`, `CorporateTripFeedback`, `CorporateDriverOffer`, `CorporateRateCard`, `CorporateDriverRateCard`, `CorporateInvoice*`

---

## 1. Rich Data Stored in Corporate Domain That Admin Portal Completely Ignores

Currently `apps/admin` (`/companies/[id]`) only manages tenant profile, legal/tax, offices, departments, zones, managers (and `Employees` on `origin/production`). Meanwhile, **the backend corporate domain stores massive operational telemetry that Admin cannot see at all**:

| Backend Capability / Table | Data & Metrics Available | Visible in `apps/admin`? | Audit Gap |
|---|---|---|---|
| `corporate-analytics.controller.ts` (`GET /corporate/analytics/dashboard`, `exceptions`, `attendance`, `metric-definitions`, `reports/:type`) | Full ETS KPIs, exception rates, employee attendance/boarding rates, standardized metric definitions | **No** (`apps/admin` calls `0` of these endpoints!) | Executive Corporate metrics & exception trends stay siloed inside `apps/corporate` instead of rolling into Admin Company Profiles & Business Dashboard |
| `CorporateTripFeedback` (L2018) | `rating`, `feltSafe` (bool!), `tags` (`String[]`), `comment`, paired directly to `CorporateEmployee`, `CorporateRouteStop`, `Driver`, `CorporateTenant` | **No** | **`feltSafe` female-safety & commuter comfort score** per driver/route/company is stored in DB and invisible in Admin! |
| `CorporateRoute` + `CorporateRouteStop` (L1664, L1711) | `targetPickup1Time`, `targetOfficeArrivalTime`, `plannedEta`, `actualArrivalTime`, `actualDepartureTime`, `dwellBufferSeconds`, `atRisk` (bool), `dispatchAttempts`, `dispatchFailureReason`, `noShowReason` | **No** (`getCorporateRoutes` exists in `client.ts` but isn't surfaced cleanly across company intelligence!) | Admin cannot see **On-Time Arrival SLA %**, **No-Show hotspots by shift/department**, **At-Risk routes**, or **Dispatch failure bottlenecks** |
| `CorporateVehiclePosition` (L2283 — daily partitioned!) | High-frequency telemetry: `lat`, `lng`, `speedKph`, `heading`, `accuracyM`, `batteryPct`, `recordedAt`, `receivedAt` | **No** (not in Admin) | Device battery health, GPS accuracy drops, overspeeding alerts, and route breadcrumbs sit unused for fleet/safety auditing |
| `CorporateTripEvent` & `CorporateRouteAssignmentEvent` (L2304, L2321) | Immutable timeline of stop arrivals, OTP/QR boarding verification, emergency boarding overrides, and driver reassignments (`fromDriverId` -> `toDriverId`, `reason`, `actorId`) | **No** | Admin cannot audit emergency OTP overrides or frequent driver swaps inside a company's profile |
| `CorporateRoster` & `CorporateShiftTemplate` (L1602, L2484) | `loginTime`, `logoutTime`, `weekdays`, `isOvernight`, `demandGeneratedThrough`, `passengerCount`, `approvedAt`, `publishedAt` | **No** | Shift demand distribution (required by Document 1 §3 *"Demand by Shift"*) is already structured in `CorporateRoster` / `CorporateShiftTemplate`! |
| `CorporateNoShowReactivationRequest`, `CorporateAddressRequest`, `CorporateManagerRequest` | Pending employee unblock appeals (`noShowCountAtDecision`), address change approvals, manual trip requests (`submittedById`, `reviewedById`, `reviewedAt`) | **No** (Admin company detail skips request queues) | Admin has no SLA visibility into unresolved employee transport/address/no-show bottlenecks per client |
| `CorporateCustomBookings` (`corporate-custom-bookings.controller.ts`) | `GET bookings`, `bookings/summary`, `bookings/billing-summary` storing custom passenger lists, stops, quotes, postpaid corporate attribution (`bookedByUserId`, `batchId`) | Partial on `/vendors` (`corporateTenantId` link) | Admin cannot separate **Shift/ETS Route Revenue** vs **Corporate Custom Ad-Hoc Bookings** inside `/companies/[id]` or `/finance` |
| `CorporateTenantPolicy` (L2450) & `CorporateHoliday` (L2512) | Versioned policy thresholds (`cancelCutoffHours`, `maxDetourRatio`, `nightShiftStart/End`, `dispatchWindowMinutes`, `searchRadiusKm`) & holiday calendar | **No** | Policy versions and escort/night-shift rules aren't inspectable in Admin Company Profile |

---

## 2. Schema & Customer-Behavior Gaps Inside Corporate Models

1. **Exact Route Actuals Missing on `CorporateRoute`**:
   - Stores `estDistanceMeters` & `estDurationSeconds`, **lacks `startedAt`, `completedAt`, `cancelledAt`, `actualDistanceMeters`, `actualDurationSeconds`, `escortAssigned`, `escortName`**. Without these, Admin cannot compare estimated vs actual route duration/distance!
2. **Duplicate No-Show Flag & Missing Frequency Materialization on `CorporateEmployee`**:
   - Has both `noShowAccessBlocked` and `accessBlockedByNoShows`; lacks a quick `totalRidesCompleted`, `totalNoShows`, `lastRideAt`, `preferredShiftId` rollup (or materialized commute frequency: 5 days/week vs occasional).
3. **`CorporateTransportRequest` Cancellation Actor**:
   - Lacks `cancelledAt`, `cancelledById`, and `officeId` directly on the row.
4. **Commercial & Renewal Telemetry on `CorporateTenant`**:
   - Lacks `contractStartDate`, `contractEndDate`, `billingCycle`, `creditLimitPaise`, `paymentTermsDays`, `accountManagerId` — key signals for identifying churning or growing enterprise accounts!
5. **`CorporateDriverOffer` Telemetry Parity**:
   - Marketplace `Offer` tracks `seenAt`, `distanceKm`, `etaMinutes`, `countsForAr`; `CorporateDriverOffer` omits all four, blindfolding corporate dispatch efficiency analysis.

---

## 3. Recommended Admin Portal Enhancements

1. Add **Operations, Shifts & Live Telemetry**, **Custom Bookings & Spend**, and **Safety Feedback & SLA** tabs inside `/companies/[id]` leveraging existing `corporate/analytics/*`, `corporate/custom-bookings/*`, and `CorporateTripFeedback` data.
2. Expose Shift & Zone Demand breakdowns (`CorporateRoster` + `CorporateShiftTemplate` + `CorporateTransportZone`) directly to **Document 1 §3 Demand and Supply** (*Demand by Location*, *Demand by Shift*).
3. Reconcile `Vaishali` vs `origin/production` for the **Employees tab** + permanent deletion safeguards on `/companies` & `/companies/[id]`.
