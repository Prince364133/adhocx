---
title: CorporateCustomBookingsController Endpoint Reference
description: Source-traced route inputs, access declarations and handler delegation for CorporateCustomBookingsController.
status: partial
last_reviewed: "2026-12-07"
---

# CorporateCustomBookingsController Endpoint Reference

**Stable controller ID:** `API-CTRL-CORPORATE-CUSTOM-BOOKINGS`  
**Controller source:** `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:42`  
**Nest route prefix:** `corporate/custom-bookings`  
**Swagger tags:** `Corporate Custom Bookings`  
**Route methods:** 10; **decorated path variants:** 10

This page reports declarations in the controller and the first directly called service method. It is not a runtime test. The default global prefix is `/api/v1`; `apps/api/src/main.ts` excludes selected paths. Shared response and validation behavior is described in [API conventions](../api-conventions.md); error handling is summarized in the [error catalog](../error-code-catalog.md).

## POST `/corporate/custom-bookings/quotes`

**Handler:** `CorporateCustomBookingsController.createQuote` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:56`

**Purpose:** Distance-based price quote for one cab (same engine as vendor trip-quotes)

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:write')`.

**Request inputs:**
- `@Body` `dto: CorporateCustomBookingQuoteDto` (extends [`VendorTripQuoteRequestDto`](../request-response-dto-catalog.md#vendor-trip-quote-request-dto) with optional `tenantId`)
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateCustomBookingsService.createQuote` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:98`), delegating to `DistancePricingService.createVendorQuote`.

**Evidence:**
- `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:51` — route decorator and handler.
- `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:98` — service implementation.

## GET `/corporate/custom-bookings/rate-card`

**Handler:** `CorporateCustomBookingsController.getRateCard` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:64`

**Purpose:** Vendor-visible distance rate card for price preview

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:read')`.

**Request inputs:**
- `@Query(vehicleCategory)` `vehicleCategory?: string` — `string`

**Controller → service:**
- Calls `CorporateCustomBookingsService.getRateCard` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:104`), delegating to `DistancePricingService.getActiveVendorRateCard`.

## POST `/corporate/custom-bookings/geocode`

**Handler:** `CorporateCustomBookingsController.geocode` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:72`

**Purpose:** Resolve an address string to coordinates for the booking wizard

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:write')`.

**Request inputs:**
- `@Body` `body: { address?: string }`

**Controller → service:**
- Calls `CorporateCustomBookingsService.geocodeAddress` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:109`).

**Validation and explicit errors:**
- Throws `BadRequestException` if `body.address` is blank.

## POST `/corporate/custom-bookings/bookings`

**Handler:** `CorporateCustomBookingsController.createBookings` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:82`

**Purpose:** Create one or many cab bookings (single, quantity, or bulk batch), billed postpaid against locked `TripPricingSnapshot` records without wallet escrow.

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:write')`.

**Request inputs:**
- `@Body` `dto: CreateCorporateBookingsDto` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.types.ts`)
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateCustomBookingsService.createBookings` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:132`), delegating requirement creation to `RequirementsService.createRequirement`.

**Direct persistence evidence:**
- Prisma delegates in service: `vendor.findUnique`, `corporateTenant.findUnique`, `corporateEmployee.findMany`, `user.create`, `vendor.create`.

## GET `/corporate/custom-bookings/bookings`

**Handler:** `CorporateCustomBookingsController.listBookings` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:95`

**Purpose:** List custom bookings for the tenant with status/search/batch filters

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:read')`.

**Request inputs:**
- `@Query` `query: CorporateBookingQueryDto` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.types.ts`)
- `@Query(tenantId)` `tenantId?: string`
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateCustomBookingsService.listBookings` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:271`).

## GET `/corporate/custom-bookings/bookings/summary`

**Handler:** `CorporateCustomBookingsController.getSummary` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:107`

**Purpose:** Aggregated custom-booking metrics for the tenant

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:read')`.

**Controller → service:**
- Calls `CorporateCustomBookingsService.getSummary` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:435`).

## GET `/corporate/custom-bookings/bookings/billing-summary`

**Handler:** `CorporateCustomBookingsController.getBillingSummary` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:116`

**Purpose:** Completed custom bookings pending postpaid invoicing

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('invoices:read')`.

**Controller → service:**
- Calls `CorporateCustomBookingsService.getBillingSummary` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:460`).

## GET `/corporate/custom-bookings/bookings/:id`

**Handler:** `CorporateCustomBookingsController.getBooking` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:124`

**Purpose:** Booking detail: offers, assigned drivers, trip ids, rider info

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:read')`.

**Controller → service:**
- Calls `CorporateCustomBookingsService.getBooking` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:369`).

## POST `/corporate/custom-bookings/bookings/:id/cancel`

**Handler:** `CorporateCustomBookingsController.cancelBooking` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:132`

**Purpose:** Cancel a custom booking (postpaid: no wallet refund)

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:write')`.

**Request inputs:**
- `@Param(id)` `id: string`
- `@Body` `dto: CancelCorporateBookingDto`
- `@Query(tenantId)` `tenantId?: string`
- `@Req` `req: any`

**Controller → service:**
- Calls `CorporateCustomBookingsService.cancelBooking` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:413`), delegating to `RequirementsService.cancelRequirement`.

## POST `/corporate/custom-bookings/bookings/:id/retry`

**Handler:** `CorporateCustomBookingsController.retryBooking` — `apps/api/src/domains/corporate/bookings/corporate-custom-bookings.controller.ts:145`

**Purpose:** Retry driver dispatch for a booking with no driver available

**Actor/access declaration:** Declared roles: `UserRole.CORPORATE_ADMIN, UserRole.CORPORATE_MANAGER, UserRole.ADMIN, UserRole.OPS`

**Guards:** `JwtAuthGuard, RolesGuard, CorporateAccessGuard`.

**Corporate/resource scope declarations:** `CorporateTenantScoped()`, `CorporatePermission('bookings:write')`.

**Controller → service:**
- Calls `CorporateCustomBookingsService.retryBooking` (`apps/api/src/domains/corporate/bookings/corporate-custom-bookings.service.ts:419`), delegating to `RequirementsService.retryRequirement`.
