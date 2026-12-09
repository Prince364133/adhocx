# Module Audit 08 — Support, Disputes, Safety SOS & Platform Operations

> **Routes Audited:** `/support` (`apps/admin/src/app/support/page.tsx`), `/disputes` (`apps/admin/src/app/disputes/page.tsx`), `/safety/sos` (`apps/admin/src/app/safety/sos/page.tsx`), `/notifications` (`apps/admin/src/app/notifications/page.tsx`), `/coupons` (`apps/admin/src/app/coupons/page.tsx`), `/blogs` (`apps/admin/src/app/blogs/page.tsx`), `/feature-flags` (`apps/admin/src/app/feature-flags/page.tsx`)  
> **Backend Audited:** `disputes`, `corporate-support-ticket`, `fleet-support`, `corporate-safety`, `notifications`, `blogs`, `feature-flags`, `app-update`, `leads`  
> **Primary Benchmark:** Document 2 §3 (*Support & Helpdesk*) & Document 1 §9 (*Scope Boundaries*)

---

## 1. Document 2 Section 3 Compliance Audit — Support & Helpdesk

| Requirement (Doc 2 §3) | Current State (`support/page.tsx` & `FleetSupportDesk.tsx`) | Exact Gap / Action Needed |
|---|---|---|
| **Place Search Ticket, All Categories & Filter by Status side-by-side in one aligned filter row** | Currently renders **Status Tabs on top** and **Search below** via `FilterBar`, **with NO Category dropdown filter (`All Categories`)** in either Corporate ETS Support, On-Demand Helpdesk, or Fleet Portal Support! | Create aligned single-row filter toolbar: `[Search Ticket input]` + `[All Categories dropdown]` + `[Filter by Status dropdown]` + `[Reset]`, responsive across desktop & mobile |
| **Show Assigned Support Person / handler on every ticket** | `CorporateSupportTicket` has `assignedToUserId` & `assignedTeam`, and On-Demand Helpdesk has resolution tracking — **yet neither table shows Assigned Support Person column/owner**, and **On-Demand `Dispute` + `FleetSupportTicket` models have NO `assignedToUserId` / `assignedToName` field at all!** | 1) Add `assignedToUserId`, `assignedTeam`, `assignedAt`, `slaMinutes`, `lastUpdatedByName` to `Dispute` and `FleetSupportTicket`; 2) Render **Assigned Owner** + **Last Updated By / At** badge in all three Support Desks + allow admin assignment |
| **Ticket SLA & Activity Audit Visibility** | `CorporateSupportTicket` already has `slaMinutes`, `CorporateSupportTicketActivity`, `CorporateSupportTicketComment` (`PUBLIC`/`INTERNAL`), and attachments (`CorporateSupportTicketAttachment`), yet **attachments and full activity audit aren't surfaced inline cleanly** | Surface SLA countdown badge (*Breaching Soon / Breached*), attachments viewer, and unified activity timeline across Corporate, Fleet, and On-Demand desks |

---

## 2. Safety SOS, Disputes & Platform Ops Gaps

### A. Safety SOS (`/safety/sos` & `CorporateSosAlert`)
- **Massive Marketplace Safety Blind Spot**: `CorporateSosAlert` requires `routeId` (`CorporateRoute`). **Vendor / Marketplace `Trip` has an endpoint (`POST /trips/:id/sos`), yet NO `TripSosAlert` DB table exists for marketplace trips!** Non-corporate emergency alerts cannot be persisted or managed alongside corporate SOS in `/safety/sos`.
- **Missing Acknowledgement Actor**: `CorporateSosAlert` records `resolvedById` and `assignedToAdminId`, but **lacks `acknowledgedById`**.
- **SMS Delivery Visibility (`CorporateSosSmsDelivery`)**: Tracks `status` (`PENDING | SENT | FAILED | SIMULATED`), `providerMessageId`, `error`, `attemptCount`, `sentAt` for emergency contact SMS alerts — ensure failed SOS SMS deliveries raise instant Admin retry/alert indicators.

### B. Push Notifications & Device Telemetry (`/notifications`)
- **Rich Unused Telemetry in DB**:
  - `DeviceToken` stores `platform` (`ANDROID | IOS | WEB`), `deviceModel`, `appVersion`, `isActive`, `lastActiveAt` — **only used for FCM targeting; Admin has no Active App Versions / OS Adoption / Stale Device analytics view!**
  - `Notification` tracks `isRead`, `readAt`, `isClicked`, `clickedAt`, `priority`, `channel` — Admin views campaign dispatch success/fail counts, **not read-rate or click-through conversion rates (`isRead` / `isClicked`)**!
  - `NotificationPreference` (`quietHoursStart/End`, opt-outs per channel) — opt-out rate analytics are hidden.

### C. Coupons (`/coupons`), Blogs (`/blogs`), Feature Flags (`/feature-flags`), & App Updates (`app-update`)
- **Coupons (`Coupon`, `CouponRedemption`)**: Displays redemptions, **lacks ROI metrics** (discount granted vs incremental booking GMV generated, repeat usage by redeemed users).
- **Blogs (`BlogPost`)**: Tracks `views`, `readTime`, `seoTitle`, `seoKeywords` — missing time-series views / organic CTA conversion attribution to `LeadCapture`.
- **Feature Flags (`FeatureFlag`)**: Missing targeted rollout percentages / environment metadata audit trail viewer linked to `AuditLog`.
- **App Updates (`app-update.controller.ts`)**: `GET /app/version` has **no DB model (`AppVersionConfig`)** — cannot manage min/recommended app versions, force-update gates, or staged rollout notes from Admin Portal!

### D. Missing CRM Module (`LeadCapture`)
- `LeadCapture` captures `ENTERPRISE_DEMO` & `NEWSLETTER` leads from marketing/AI chat (`POST /leads/enterprise`, `/leads/ai-chat`, `/leads/newsletter`, `GET /leads`), **with zero Admin Portal UI page**! Management cannot view, assign, follow up, or track conversion of inbound enterprise leads into `CorporateTenant` / `Vendor` accounts.
