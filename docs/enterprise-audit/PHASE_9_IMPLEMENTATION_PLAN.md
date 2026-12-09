# Phase 9 Implementation Plan — Coupons ROI Metrics & Blogs CTA / SEO Conversion Attribution

> **Phase Gate Status:** Approved (`proceed next phase`)
> **Governing Audit Doc:** [`08_AUDIT_SUPPORT_NOTIFICATIONS_SAFETY_SYSTEM_PLATFORM.md`](./08_AUDIT_SUPPORT_NOTIFICATIONS_SAFETY_SYSTEM_PLATFORM.md) §2.C

---

## 1. Identified Gaps Closed in Phase 9

1. **Coupons (`/coupons`) Lacks Promo ROI & Repeat-Usage Analytics**:
   - `CouponRedemption` stores `orderAmount`, `discountAmount`, `finalAmount`, `userId`, and `referenceType` (`WALLET_TOPUP | REQUIREMENT_BOOKING`).
   - `CouponsService.getCouponMetrics()` (`GET /admin/coupons/metrics`) previously queried only `discountAmount`, hiding Gross GMV generated, Net Revenue retained, Promo ROI (`orderAmount / discountAmount`), Unique & Repeat Redeemers, context split, and top ROI coupons.
2. **Blogs (`/blogs`) Lacks SEO Health & `LeadCapture` Attribution**:
   - `BlogPost` tracks `views`, `category`, `seoTitle`, `seoDescription`, `seoKeywords`, and `LeadCapture` tracks `ENTERPRISE_DEMO` and `NEWSLETTER` conversions.
   - `AdminBlogsController.getMetrics()` (`GET /admin/blogs/metrics`) previously returned only `{ total, published, drafts, totalViews }`, hiding SEO completeness %, category performance breakdown, and organic LeadCapture attribution (`ENTERPRISE_DEMO`, `NEWSLETTER`, `CONVERTED`).
   - Additionally, inline `#ffffff` tab text colors in `apps/admin/src/app/blogs/page.tsx` bypass dark-mode button tokens.

---

## 2. File Change Plan

### Backend (`apps/api`)
- **`src/modules/coupons/coupons.service.ts`**:
  - Expand `getCouponMetrics()` to compute:
    - `totalOrderGmv`, `netRevenueCollected`, `roiMultiplier` (`totalOrderGmv / totalDiscountDisbursed`)
    - `uniqueRedeemers`, `repeatRedeemers` (`>= 2` redemptions), `repeatUsageRatePct`
    - `contextBreakdown`: `{ bookingRedemptions, bookingGmv, walletRedemptions, walletGmv }`
    - `topCouponsByRoi`: top 5 coupons ranked by generated `orderAmount`, showing `code`, `redemptions`, `orderGmv`, `discountDisbursed`, `roiMultiplier`
- **`src/modules/blogs/blogs.service.ts`**:
  - Expand `getMetrics()` (resilient to DB errors / in-memory fallback) to compute:
    - `seoCompleteCount`, `seoHealthPct` (% of posts with `seoTitle` + `seoDescription` + `seoKeywords`)
    - `categoryBreakdown`: per-category `count`, `publishedCount`, `views`, `avgViews`
    - `leadAttribution`: `{ totalLeads, enterpriseDemoLeads, newsletterSubscribers, convertedLeads, viewsPerLead }` sourced from `prisma.leadCapture`
- **Unit Tests**:
  - Extend `apps/api/test/coupons.service.spec.ts` (or create a focused spec) verifying `getCouponMetrics()` ROI, repeat rate, context split, and `BlogsService.getMetrics()` SEO & `LeadCapture` attribution.

### Frontend (`apps/admin`)
- **`src/lib/api/types.ts`**: Extend `CouponMetrics` and `BlogMetrics` with the optional Phase 9 ROI, SEO, category, and `LeadCapture` attribution fields.
- **`src/app/coupons/page.tsx`**: Render the **Promo ROI & Repeat Usage Analytics** panel (`Gross GMV`, `Net Collected`, `ROI Multiple`, `Repeat Redeemer Rate`, Context Split, and Top ROI Coupons) using canonical `Card`, `StatusBadge`, and theme CSS tokens.
- **`src/app/blogs/page.tsx`**: Render the **SEO Readiness & Organic Lead Attribution** panel (`SEO Coverage %`, `Enterprise Demo Leads`, `Newsletter Signups`, `Converted Leads`, Category Views Breakdown) and replace hardcoded `#ffffff` editor tab colors with CSS tokens (`var(--bg-surface-active)` / `var(--text-primary)` / `btn`).

---

## 3. Verification Criteria
1. `apps/api`: `npx tsc --noEmit` exits `0`; coupon & blog unit specs pass 100%.
2. `apps/admin`: `npm run typecheck` exits `0`; `npx eslint src` exits `0` errors; `npm run build` exits `0`.
