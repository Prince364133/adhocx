---
title: CorporateManagerRequestsController Endpoint Reference
description: Source-traced route inputs, access declarations and handler delegation for CorporateManagerRequestsController.
status: partial
last_reviewed: "2026-12-01"
---

# CorporateManagerRequestsController Endpoint Reference

**Stable controller ID:** `API-CTRL-CORPORATE-MANAGER-REQUESTS`  
**Controller source:** `apps/api/src/domains/corporate/tenants/corporate-manager-requests.controller.ts:16`  
**Nest route prefix:** `corporate/tenants`  
**Swagger tags:** `Corporate Manager Requests`  
**Route methods:** 2; **decorated path variants:** 2

This page reports declarations in the controller and the directly called service methods. It is not a runtime test. The default global prefix is `/api/v1`.

Shared response and validation behavior is described in [API conventions](../api-conventions.md); error handling is summarized in the [error catalog](../error-code-catalog.md).

## GET `/corporate/tenants/:id/manager-requests`

**Handler:** `CorporateManagerRequestsController.list` — `apps/api/src/domains/corporate/tenants/corporate-manager-requests.controller.ts:24`

**Purpose:** List manager-scoped employee requests (ID unblock, address change, manual trip) for review.

**Actor/access declaration:** Declared roles: `UserRole.ADMIN, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateResource('tenant', 'id')`, `CorporatePermission('employees:read')`.

**Request inputs:**
- `@Param(id)` `tenantId: string`
- `@Query(status)` `status?: string`
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateManagerRequestsService.listRequests` at `apps/api/src/domains/corporate/tenants/corporate-manager-requests.controller.ts:29`; implementation: `apps/api/src/domains/corporate/tenants/corporate-manager-requests.service.ts:238`.

## POST `/corporate/tenants/:id/manager-requests/:requestId/review`

**Handler:** `CorporateManagerRequestsController.review` — `apps/api/src/domains/corporate/tenants/corporate-manager-requests.controller.ts:37`

**Purpose:** Approve or reject an employee manager request.

**Actor/access declaration:** Declared roles: `UserRole.ADMIN, UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateResource('tenant', 'id')`, `CorporatePermission('employees:write')`.

**Request inputs:**
- `@Param(id)` `tenantId: string`
- `@Param(requestId)` `requestId: string`
- `@Body` `{ decision: 'APPROVE' | 'REJECT'; notes?: string }`
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateManagerRequestsService.reviewRequest` at `apps/api/src/domains/corporate/tenants/corporate-manager-requests.controller.ts:43`; implementation: `apps/api/src/domains/corporate/tenants/corporate-manager-requests.service.ts:286`.

**Evidence:**
- `apps/api/src/domains/corporate/tenants/corporate-manager-requests.controller.ts:16` — controller and route declarations.
- `apps/api/src/domains/corporate/tenants/corporate-manager-requests.service.ts:238` — listing and review implementations.
