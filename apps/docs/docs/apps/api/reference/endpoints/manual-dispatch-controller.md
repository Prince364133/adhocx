---
title: ManualDispatchController Endpoint Reference
description: Source-traced route inputs, access declarations and handler delegation for ManualDispatchController.
status: source-mapped
last_reviewed: "2026-12-14"
---

# ManualDispatchController Endpoint Reference

**Controller source:** `apps/api/src/modules/manual-dispatch/manual-dispatch.controller.ts`  
**Nest route prefix:** `ops/manual-dispatch`  
**Swagger tags:** `Ops Manual Dispatch`  
**Access declaration:** `@UseGuards(JwtAuthGuard, RolesGuard)`, `@Roles(UserRole.ADMIN, UserRole.OPS)`

| Method | Path | Handler | Purpose |
|---|---|---|---|
| `GET` | `/ops/manual-dispatch/config` | `getConfig` | Get ops dispatch automation/manual configuration |
| `PATCH` | `/ops/manual-dispatch/config` | `updateConfig` | Update ops dispatch automation/manual configuration |
| `GET` | `/ops/manual-dispatch/metrics` | `getMetrics` | Manual-dispatch observability metrics and telemetry stream stats |
| `GET` | `/ops/manual-dispatch/requirements` | `listRequirements` | List vendor requirements for the ops manual dispatch queue |
| `GET` | `/ops/manual-dispatch/requirements/:id` | `getRequirement` | Get manual dispatch requirement detail with route points, offers and assignments |
| `GET` | `/ops/manual-dispatch/online-drivers` | `listOnlineDrivers` | List online drivers for the ops dispatch map |
| `GET` | `/ops/manual-dispatch/drivers/search` | `searchDrivers` | Search drivers for manual assignment |
| `GET` | `/ops/manual-dispatch/drivers/:id/brief` | `driverBrief` | Get driver brief for manual assignment eligibility |
| `SSE` | `/ops/manual-dispatch/drivers/live-stream` | `streamDriverTelemetry` | Live SSE stream of online-driver telemetry fixes |
| `POST` | `/ops/manual-dispatch/requirements/:id/offers` | `createManualOffer` | Create a manual ops offer for a driver |
| `POST` | `/ops/manual-dispatch/offers/:offerId/cancel` | `cancelManualOffer` | Cancel a pending manual ops offer |
| `POST` | `/ops/manual-dispatch/requirements/:id/resume-automation` | `resumeAutomation` | Return a requirement to automatic dispatch |
