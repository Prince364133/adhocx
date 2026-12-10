# Ops Manual Dispatch — Final Handover

Status: **Phases 0–5 complete and verified.** Remaining items are rollout
execution and optional hardening listed at the bottom.

## What was delivered (vs. original spec)

| Spec item | Status | Where |
|---|---|---|
| Phase 0: enums, DTOs, Prisma fields, `OpsDispatchConfig`, migration | Done | `packages/contracts`, `schema.prisma`, `migrations/20261209000000_ops_manual_dispatch_phase0` |
| Config GET/PATCH + audit + `DISPATCH_CONFIG_CHANGED` event | Done | `ops-dispatch-config.service.ts` |
| Requirement policy snapshot at creation (4 modes) | Done | `requirements.service.ts` |
| Dispatch guards (manual/paused skip waves) + exhaustion → manual queue (`AUTO_EXHAUSTED`, vendor `REQUIREMENT_MANUAL_QUEUE`, ops `REQUIREMENT_NEEDS_MANUAL`) | Done | `dispatch.service.ts` |
| Manual queue endpoints (list/detail/drivers/search/brief) | Done | `manual-dispatch.controller.ts` |
| Manual offer create/cancel — normal `Offer` row, `source=OPS_MANUAL`, one active per requirement, capacity guard, driver payout from snapshot/pricing | Done | `manual-dispatch.service.ts` |
| Decline/expiry of `OPS_MANUAL` → re-queue manual, no auto-redispatch; wave timers exclude manual offers | Done | `offers.service.ts`, `dispatch.service.ts` |
| Accept path unchanged + `MANUAL_OFFER_ACCEPTED` ops event | Done | `offers.service.ts` |
| Ops UI `/manual-dispatch`: 30/70 layout, queue filters + search + batch grouping, Google Maps route/mediator markers, driver cab icons + clustering + popup, driver drawers, assign modal (search/eligibility/override/reason/TTL), mode controls, resume-automation | Done | `apps/ops/src/app/manual-dispatch`, `components/manual-dispatch/` |
| Driver/mobile: heading+speedKph heartbeat → Redis meta; `OPS_MANUAL` vehicle-mismatch bypass (audited); decline→manual re-queue | Done | `driver_service.dart`, `global_dispatch_overlay_service.dart`, `home_screen.dart` |
| Phase 4: `ops:manual-dispatch` + channel auth tightening; `telemetry:ops:drivers` pub/sub → conflated SSE `drivers/live-stream`; ops page consumes both streams w/ ticket auth + backoff; idempotency keys | Done | `notifications.*`, `locations.service.ts`, `telemetry-stream-hub.ts`, `manual-dispatch.controller.ts`, ops page |
| Phase 5B: OPS-011 eligibility — duty hours (12h/24h), route overlap ±30min turnaround, seat capacity, DL/insurance expiry, doc warnings; batched prefetch | Done | `manual-dispatch.service.ts`, `test/manual-dispatch-eligibility.spec.ts` (11 tests) |
| Phase 5C: per-requirement offer lock, `LEGACY_NO_DRIVER` migration reason, runbook | Done | `manual-dispatch.service.ts`, `ops-dispatch-config.service.ts`, `docs/ops-manual-dispatch-runbook.md` |
| Phase 5D: `GET /ops/manual-dispatch/metrics` + UI stats strip | Done | controller/service, ops page |

## Verification results (final run)

- `pnpm --filter @adhocx/contracts typecheck` + `build` — pass
- `pnpm --filter @adhocx/api typecheck` — pass; targeted ESLint clean
- `pnpm --filter @adhocx/ops typecheck` + `lint` — pass (0 errors; 5 pre-existing warnings in unrelated files)
- Jest: `manual-dispatch-eligibility` (11) + `dispatch.service` + `offers.service` + `requirements.service` + `notifications.service` — **84/84 pass**
- `flutter test test/dispatch_location_test.dart` — **14/14 pass**
- `dart analyze` on changed mobile files — 0 errors (2 pre-existing deprecation infos)

## Accepted deviations from spec

- Endpoint named `resume-automation` (spec draft said `retry-automation`).
- Online-driver list uses DB + Redis `drivers:meta:` join (`getDriverLocationMeta`) instead of a dedicated `listIndexedDrivers` GEO endpoint — fresher data, same freshness semantics.
- Manual `OFFER_RECEIVED` emits on `driver:{id}` only (same as automatic offers); FCM push + offer polling are the reliable fallbacks.
- `REQUIREMENT_FULFILLMENT_UPDATED` is emitted on the vendor channel (spec listed it as an ops event; ops learns via `MANUAL_OFFER_ACCEPTED`).

## Remaining / future work

1. **Production rollout (needs your environment)** — runbook checklist at top of
   `docs/ops-manual-dispatch-runbook.md`: contracts build → API deploy →
   `npx prisma migrate deploy` → smoke test (config, queue, offer
   create/cancel, SSE `fixes` frames, metrics).
2. **Dedicated lifecycle sim spec** — `test/manual-dispatch.sim.ts` covering the
   four config modes + decline/expiry/race/quantity>1 end-to-end. Unit coverage
   exists for eligibility; dispatch/offers specs cover the guards. Medium effort.
3. **Vendor-app check** — confirm the vendor app renders `REQUIREMENT_MANUAL_QUEUE`
   (or falls back to `DISPATCHING` polling → "searching") acceptably.
4. **Real-device smoke** — driver app manual offer sheet (incl. `OPS_MANUAL`
   mismatch bypass), ops map live stream on staging data.
5. **Optional later**: bulk migration tooling for legacy `NO_DRIVER_AVAILABLE`
   beyond the config-migration path; FeatureFlag mirror for UI visibility;
   cached backend route endpoint (client DirectionsService is v1).
