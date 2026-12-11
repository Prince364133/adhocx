# Ops Manual Dispatch — Runbook (OPS-020)

How operations keeps dispatch moving during GPS/provider/API outages, and the
safeguards that prevent duplicate or ineligible assignments.

## Dispatch modes

Global config (`GET/PATCH /ops/manual-dispatch/config`, UI: `/manual-dispatch` → Dispatch Mode Controls):

| Flag | Effect |
|---|---|
| `automationEnabled` | Automatic dispatch waves run for `AUTOMATIC` / `AUTOMATIC_THEN_MANUAL` requirements. |
| `manualAssignmentEnabled` | Ops can create `OPS_MANUAL` offers from the queue/map. |
| `manualOfferTtlSeconds` | TTL applied to manual offers (30–900s). |

Per-requirement `dispatchPolicy` snapshot at creation: `AUTOMATIC`, `MANUAL`,
`AUTOMATIC_THEN_MANUAL`, `PAUSED`. `migrateOpenRequirements` on config update can
re-tag already-open requirements.

## Outage procedure (GPS / provider / API degradation)

1. **Detect**: watch the metrics strip on `/manual-dispatch` (queue depth, oldest
   queued age) and driver `locationFreshness` (`LIVE`/`STALE`/`OFFLINE`) on the map.
   Stale GPS → most drivers will show `LOCATION_STALE` ineligibility.
2. **Flip modes**: if automation is producing bad offers (e.g. surge/pricing
   provider down), set `automationEnabled=false`. If ops should take over,
   ensure `manualAssignmentEnabled=true`.
3. **Work the queue**: `NEEDS_MANUAL` queue lists requirements with
   `manualQueueAt` set (reasons: `MANUAL_MODE`, `AUTOMATION_DISABLED`,
   `AUTO_EXHAUSTED`, `LEGACY_NO_DRIVER`). Select a requirement → map shows route +
   online drivers → assign via driver popup, driver drawer, or search modal.
4. **Offer TTL**: during an outage drivers may respond slowly — raise
   `manualOfferTtlSeconds` if needed, or cancel + re-offer.
5. **Recover**: when systems are healthy, use **Resume automation** on the
   requirement detail panel (clears manual queue, restores `AUTOMATIC`, kicks the
   dispatcher immediately). Bulk recovery: update config with
   `migrateOpenRequirements`.

## Duplicate-assignment safeguards (all server-side)

- **Pending-offer uniqueness**: inside the offer-creation transaction, any
  `SENT` offer for the requirement is superseded; a live `OPS_MANUAL` offer
  blocks a second one (`409`).
- **Per-requirement lock**: `ops-manual-offer:{requirementId}` Redis lock
  serializes concurrent ops users; the second request gets `409` instead of a
  double offer.
- **Capacity guard**: `assignedQuantity < quantity` enforced via optimistic
  `updateMany` inside the same transaction.
- **Idempotency**: `idempotencyKey` replays return the original offer; the ops UI
  generates a stable key per (requirement, driver, payload).
- **No auto-redispatch**: `OPS_MANUAL` declines/expirations re-queue for manual
  handling — automation never double-dispatches behind ops.
- **Accept path**: offer acceptance re-validates inside its own transaction
  (see `offers.service.ts`); capacity is re-checked at assignment time.

## Eligibility hardening (OPS-011)

`evaluateDriverEligibility` blocks on: user inactive, unverified driver,
offline/unavailable, **active trip now** (`IN_PROGRESS`/`ARRIVED` overlapping the
window ±30 min turnaround), cooldown, stale/missing location, expired DL,
`INSUFFICIENT_SEAT_CAPACITY` (corporate itinerary passengers vs vehicle
capacity), `INSURANCE_EXPIRED` (all vehicles' insurance past trip end),
`DUTY_HOURS_EXCEEDED` (>12h committed in rolling 24h), `ROUTE_TIME_OVERLAP`
(scheduled `ASSIGNED` trip inside window ±30 min).

Warnings (require `overrideVehicleMismatch` only for vehicle-related ones):
`VEHICLE_TYPE_MISMATCH`, `VEHICLE_DOC_EXPIRED` (fitness/permit/PuC),
`INSURANCE_UNVERIFIED`.

Advance bookings are allowed: a future `ASSIGNED` trip outside the turnaround
window does not block a new offer.

## Observability

`GET /ops/manual-dispatch/metrics` returns queue depth by reason, oldest queued
age, pending manual offers, 24h offer outcomes + accept rate, queued-last-24h,
config snapshot, and live-stream stats (`TelemetryStreamHub.stats()`). The
`/manual-dispatch` page shows these in the header strip and refreshes on
`ops:manual-dispatch` SSE events.

Audit actions to alert on: `MANUAL_OFFER_CREATED`, `MANUAL_OFFER_CANCELLED`,
`MANUAL_DISPATCH_RESUMED`, plus `DISPATCH_CONFIG_CHANGED`.

## Live streams

- `GET /ops/manual-dispatch/drivers/live-stream` — conflated driver fixes
  (`fixes` events, ~500 ms flush) for the ops map. Auth: `?ticket=` single-use
  30 s ticket from `POST /corporate/trips/live-stream-tickets` (OPS/ADMIN).
- `GET /notifications/events?channel=ops:manual-dispatch` — queue/offer lifecycle
  events; channel auth tightened in Phase 4 (OPS/ADMIN only for `ops:*`).
