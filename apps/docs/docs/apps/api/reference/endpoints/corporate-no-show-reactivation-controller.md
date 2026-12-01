---
title: CorporateNoShowReactivationController Endpoint Reference
description: Source-traced route inputs, access declarations and handler delegation for CorporateNoShowReactivationController.
status: partial
last_reviewed: "2026-12-01"
---

# CorporateNoShowReactivationController Endpoint Reference

**Stable controller ID:** `API-CTRL-CORPORATE-NO-SHOW-REACTIVATION`  
**Controller source:** `apps/api/src/domains/corporate/rider/corporate-no-show-reactivation.controller.ts:30`  
**Nest route prefix:** `corporate/no-show-reactivation-requests`  
**Swagger tags:** `Corporate No-Show Reactivation`  
**Route methods:** 2; **decorated path variants:** 2

This page reports declarations in the controller and the directly called service methods. It is not a runtime test. The default global prefix is `/api/v1`.

Shared response and validation behavior is described in [API conventions](../api-conventions.md); error handling is summarized in the [error catalog](../error-code-catalog.md).

## GET `/corporate/no-show-reactivation-requests`

**Handler:** `CorporateNoShowReactivationController.list` — `apps/api/src/domains/corporate/rider/corporate-no-show-reactivation.controller.ts:34`

**Purpose:** List company No-Show reactivation requests for manager review filtered by status (`PENDING`, `APPROVED`, or `REJECTED`).

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`.

**Request inputs:**
- `@Query(status)` `status?: string` (`PENDING` | `APPROVED` | `REJECTED`, defaults to `PENDING`)
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateRiderService.listNoShowReactivationRequests` at `apps/api/src/domains/corporate/rider/corporate-no-show-reactivation.controller.ts:51`; implementation: `apps/api/src/domains/corporate/rider/corporate-rider.service.ts:496`.

## PATCH `/corporate/no-show-reactivation-requests/:id`

**Handler:** `CorporateNoShowReactivationController.review` — `apps/api/src/domains/corporate/rider/corporate-no-show-reactivation.controller.ts:57`

**Purpose:** Approve or reject a pending No-Show reactivation request for the caller's corporate tenant.

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`.

**Request inputs:**
- `@Param(id)` `requestId: string`
- `@Body` `{ decision?: string; managerNotes?: string }` (`decision`: `APPROVED` | `REJECTED`)
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateRiderService.reviewNoShowReactivationRequest` at `apps/api/src/domains/corporate/rider/corporate-no-show-reactivation.controller.ts:84`; implementation: `apps/api/src/domains/corporate/rider/corporate-rider.service.ts:534`.

**Validation and explicit errors:**
- Exception types found in the handler: `BadRequestException`, `ForbiddenException`.

**Evidence:**
- `apps/api/src/domains/corporate/rider/corporate-no-show-reactivation.controller.ts:30` — controller and route declarations.
- `apps/api/src/domains/corporate/rider/corporate-rider.service.ts:496` — service listing and review implementations.
