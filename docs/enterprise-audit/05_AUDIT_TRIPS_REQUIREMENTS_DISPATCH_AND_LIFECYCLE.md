# Module Audit 05 — Trips, Requirements, Dispatch, Offers & Full Lifecycle Telemetry

> **Admin Routes Audited:** `/requirements` (`OpsModuleRedirect`), `/assignments` (`OpsModuleRedirect`), `/trips` (`OpsModuleRedirect`), `/drivers/route-earnings`, `/reports` (redirects to `/finance`)  
> **Backend Modules Audited:** `apps/api/src/modules/{requirements,dispatch,offers,assignments,trips,reviews,leads}/*`, `apps/api/src/modules/admin/admin.service.ts` (`getCorridorAnalytics`, `getOperationalReports`, `getTripFrequencyReport`, `getWeeklyTripFrequencyReport`)  
> **Prisma Models:** `Requirement`, `Offer`, `Assignment`, `Trip`, `TripEvent`, `Review`, `LeadCapture`, `TripPricingSnapshot`, `TripQuote`, `ZonalQuoteSnapshot`

---

## 1. Critical Finding: Admin Portal Has Zero Native Trip / Requirement / Dispatch Views

In `apps/admin/src/app/`:
- `/requirements/[[...slug]]/page.tsx` renders **only `<OpsModuleRedirect opsPath="/requirements" />`**
- `/assignments/[[...slug]]/page.tsx` renders **only `<OpsModuleRedirect opsPath="/assignments" />`**
- `/trips/[[...slug]]/page.tsx` renders **only `<OpsModuleRedirect opsPath="/trips" />`**

As a result, Admin operators cannot inspect **inside `apps/admin`** any single booking's end-to-end lifecycle, offer dispatch funnel, assignment timeline, route events, customer expense vs driver earning spread, or vendor/corporate frequency cohorts—even though **rich data already sits in PostgreSQL and backend APIs**!

---

## 2. End-to-End Trip Lifecycle Data Audit (What Exists vs Hidden vs Untracked)

Mapping every stage of a trip from customer/vendor request to final settlement:

| Lifecycle Stage | Stored in DB (`schema.prisma`) | Exposed / Computed Today? | Untracked Gaps (Must Add) |
|---|---|---|---|
| **1. Demand Created** | `Requirement`: `id`, `vendorId`, `corporateTenantId`, `bookedByUserId`, `riderEmployeeId`, `vehicleType`, `quantity`, `assignedQuantity`, `pickupAddress`, `dropAddress`, `reportingTime`, `ratePerVehicle`, `suggestedBudget`, `totalAmount`, `status`, `dispatchWaves`, `customBookingItinerary`, `createdAt` | Only basic counts on `/dashboard`; `/admin/reports/corridors` & `/admin/reports/trips` exist in backend **but are unused in UI!** | No `cancelledAt`, `cancelledById`, `cancellationReason`, `fulfilledAt`, `expiredAt`; no `sourceChannel` (`VENDOR_APP | CORPORATE_PORTAL | OPS_MANUAL | API`) |
| **2. Dispatch & Offers** | `Offer`: `waveNumber`, `offeredRate`, `status` (`CREATED | SENT | ACCEPTED | DECLINED | EXPIRED | CANCELLED`), `distanceKm`, `etaMinutes`, `seenAt`, `respondedAt`, `expiresAt`, `declineReason`, `countsForAr`, `createdAt` | Used only internally by dispatch engine & driver mobile app; **0% visible in Admin UI!** | **`dispatchWaves` is only an integer** — no `DispatchWave` history table recording `startedAt`, `endedAt`, `searchRadiusKm`, `candidatesFound`, `offersSent`, `reasonForEscalation` |
| **3. Assignment** | `Assignment`: `requirementId`, `offerId`, `driverId`, `vehicleId`, `status`, `assignedAt`, `createdAt`, `updatedAt` | Not shown in Admin | Lacks `cancelledAt`, `cancellationReason`, `reassignedFromId` (when an operator swaps a driver) |
| **4. Arrival, Boarding & Start** | `Trip`: `reportingTime`, `pickupProximityNotifiedAt`, `otp`, `startedAt`, `postOtpLeftPickupRadiusAt`, `TripEvent` (`eventType`, `latitude`, `longitude`, `metadata`, `createdAt`) | `/trips/:id/events` exists; **`/trips` Admin UI does not exist!** `Driver` GPS & `TripEvent` coordinates aren't plotted on a timeline for Admin | **`Trip` lacks `arrivedAt`, `otpVerifiedAt`, `noShowMarkedAt`**, `waitingStartedAt`, `waitTimeSeconds` (cannot compute exact driver arrival punctuality vs `reportingTime` or passenger wait duration from raw `Trip` columns without scanning `TripEvent`!) |
| **5. In-Transit & Drop** | `Trip`: `selectedRouteSummary`, `selectedRouteDistanceM`, `dropProximityNotifiedAt`, `completedAt`, `cancelledAt`, `cancelledByRole`, `cancellationFineAmount`, `cancellationRefundAmount` | Distance & summary shown minimally in Driver Route-Earnings; fines/refunds not aggregated in Admin | **No GPS trail table for marketplace `Trip` (`VehiclePosition` is Corporate-only!)**; lacks **`actualDistanceM`, `actualDurationSeconds`**, `plannedDistanceM`, `detourRatio`, `cancellationReason`, `actorId` |
| **6. Dual-Sided Economics** | `TripPricingSnapshot`: `vendorPricePaise`, `driverPayoutPaise`, `grossSpreadPaise`, `hasEscort`, `escortFarePaise`; `Trip`: `driverRate`, `tollCharges`, `parkingCharges`, `totalDriverEarnings`; `Requirement`: `totalAmount` | Only `driverRate` / `totalDriverEarnings` appear in Driver Financial Drawer; `grossSpreadPaise`, `vendorPricePaise`, `tollCharges`, `parkingCharges`, `cancellationFineAmount` are hidden from trip inspection! | No trip-level unified **Unit Economics Card** (User/Vendor Expense `₹` vs Driver Base + Toll + Parking Earning `₹` vs Platform Net Spread `₹` & `%` vs Lifecycle Duration `min`) |
| **7. Post-Trip Review** | `Review`: `tripId`, `reviewerId`, `revieweeId`, `driverId`, `rating`, `feedback`, `createdAt` | Aggregated into `Driver.averageRating` / `ratingCount`; individual trip `Review` feedback is **never displayed in Admin!** | No structured issue tags (cleanliness, AC, rash driving, late arrival) or sentiment tracking for marketplace `Review` (unlike `CorporateTripFeedback.tags` / `feltSafe`) |

---

## 3. Booking Frequency & Customer Behavior Intelligence Gaps

To understand vendors, corporate clients, and repeat commuters ("do they book daily, weekly, monthly?"):
1. **Unused Existing Backend Reports**:
   - `GET /admin/reports/trips?year=&month=&day=` (`getTripFrequencyReport`) & `GET /admin/reports/trips/weekly?weekStart=` (`getWeeklyTripFrequencyReport`) — **already implemented in `admin.service.ts` L2530–2767**, complete in `adminApi` (`client.ts` L1210–1225), **and never called by any Admin page!**
   - `GET /admin/reports/corridors` (`getCorridorAnalytics`) — computes corridor demand, fulfilled count, avg fare, fulfillment rate — **never rendered anywhere in Admin!**
2. **Untracked Customer Frequency Signals**:
   - No materialized **Account Cadence Segment** (`DAILY | WEEKLY | BIWEEKLY | MONTHLY | OCCASIONAL | CHURNED`) per `Vendor` and `CorporateTenant`.
   - No **Lead-to-Customer Funnel Tracking** on `LeadCapture` (L901): `LeadCapture` stores `type`, `companyName`, `city`, `fleetRequirements`, `monthlyTripsEstimate`, `status` (`NEW | CONTACTED | RESOLVED`), **has no Admin page at all**, and lacks `assignedToUserId`, `utmSource`/`utmCampaign`, `convertedTenantId`, and `contactedAt`/`resolvedAt`!

---

## 4. Enterprise Modules & Views Needed (Fed Into Roadmap Phases)

1. **Native Admin Trip & Lifecycle Explorer (`/trips` & `/trips/[id]` drawer/view — Scope Boundary respected: separate from `/dashboard`)**:
   - Lists every marketplace + custom trip with filterable Status, Vendor/Corporate, Driver, Vehicle Category, Date Range, and Search.
   - Displays per-trip row/drawer: **Who booked** (User/Vendor/Corporate), **Who drove** (Driver + Fleet + Vehicle), **User Expense vs Driver Earning vs Gross Margin**, **Total Lifecycle Duration** (Booking → Dispatch → Arrival → Start → Drop), **Offer Accept/Decline Wave Timeline**, **`TripEvent` Audit Trail**, and **`Review` Feedback**.
2. **Native Admin Requirements & Sourcing Desk (`/requirements`)**:
   - Shows `Requirement` queue, `assignedQuantity / quantity`, `DispatchWave` timeline, `NO_DRIVER_AVAILABLE` failure hotspots, and **Vendor/Corporate Cadence Cohorts (Daily / Weekly / Monthly)**.
3. **CRM Leads Page (`/leads`)**:
   - Surfaces `LeadCapture` (`ENTERPRISE_DEMO`, `NEWSLETTER`) submissions currently trapped in DB with zero Admin UI!
