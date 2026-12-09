# Dedicated Admin Portal Design & UI/UX Redesign Batch Plan

> **Governing Specs:** [`DESIGN.md`](../../DESIGN.md) · [`UX.md`](../../UX.md) · [`04_DESIGN_SYSTEM.md`](../../apps/docs/docs/platform/design/04_DESIGN_SYSTEM.md) · [`05_UI_UX_GUIDELINES.md`](../../apps/docs/docs/platform/design/05_UI_UX_GUIDELINES.md) · **Document 2 §7** (*Common UI/UX Guidelines*)  
> **Company Dark Mode Standard:** Pure **Black & Greyish** palette (`#121212` base, `#1b1b1b` surface/card, `#222222` elevated, `#292929` hover, `#383838` active/border, `#4a4a4a` strong border, `#f5f5f5` primary text, `#bdbdbd` secondary, `#a0a0a0` muted) — zero purple glows or white backgrounds bleeding through in dark mode; preserve AdhocX **White & Purple** theme (`#5728b2` primary, `#f8fafc` canvas, `#ffffff` cards) in light mode.

---

## 1. Exact Design & UI/UX Non-Compliance Inventory Found in `apps/admin`

Audit of all `apps/admin/src/app/**/*.tsx` and `apps/admin/src/styles/style.css` against `DESIGN.md` and `UX.md`:

| Category | Specific Violations Found | Affected Files |
|---|---|---|
| **Full-Width Layout Violation (`DESIGN.md` §5, `UX.md` §3.4)** | Artificially boxed `maxWidth: '1280px'` wrappers center content and waste horizontal viewport | `apps/admin/src/app/pricing/page.tsx` (L66), `apps/admin/src/app/feature-flags/page.tsx` (L218) |
| **Semantic Root Tag Inconsistency (`DESIGN.md` §5, `UX.md` §1)** | Many pages use `<div className="admin-page">` instead of `<main className="admin-page">` (breaking landmark accessibility & consistent spacing) | `drivers/page.tsx`, `finance/page.tsx`, `disputes/page.tsx`, `audit/page.tsx`, `blogs/page.tsx`, `coupons/page.tsx`, `verifications/page.tsx` |
| **Hardcoded Hex Colors Bypassing CSS Tokens (`DESIGN.md` §1 & §3)** | Direct `#10B981`, `#EF4444`, `#F59E0B`, `#9CA3AF`, `#2563EB`, `#0284C7`, `#0F172A`, `#F8FAFC`, `#E2E8F0`, `#34D399`, `#FB923C`, `#94A3B8`, `#ffffff` inline styles fail in dark mode or violate the 60–30–10 palette | `feature-flags/page.tsx`, `finance/page.tsx`, `drivers/page.tsx`, `drivers/route-earnings/page.tsx`, `blogs/page.tsx`, `DocumentPreviewModal.tsx` |
| **Tailwind Classes Absent in `style.css`** | Custom views occasionally use Tailwind utility strings (`bg-emerald-*`, `text-slate-*`, `dark:*`) that have no rules in `style.css` | Remaining modals/badges across `safety/sos/page.tsx`, `disputes/page.tsx`, `pricing/matrix/PricingMatrixWorkspace.tsx` |
| **5-Band Blueprint & Filter Bar Gaps (`UX.md` §2 & Doc 2)** | Inconsistent filter controls across `/drivers`, `/support`, `/settlements`; non-sortable tables in `/business-insights`; duplicate `View Details` triggers in `/drivers` (L959 vs L1074); `finance/page.tsx` error state silently writes zeroed metrics instead of `<ErrorState onRetry={...} />` (`UX.md` §5) | `drivers/page.tsx`, `support/page.tsx`, `settlements/page.tsx`, `business-insights/page.tsx`, `finance/page.tsx` |
| **Inline Ad-hoc Buttons / Tabs Instead of `components/common`** | Custom `<button style={{ color: isActive ? "#ffffff" : ... }}>` pills used instead of canonical `<SegmentedTabs>` / `<Button>` | `finance/page.tsx`, `drivers/route-earnings/page.tsx`, `notifications/page.tsx` |
| **Missing Tooltips, Interactive States & Dark-Mode Parity** | Icon-only buttons missing tooltips (`title` / `aria-label`), missing loading skeletons on chart cards, `tabular-nums` omitted on some KPI/table currency figures | Multiple admin subpages & drawers |

---

## 2. Dedicated Batch Execution Plan (5 Batches — R1 through R5)

> This batch plan can execute right alongside functional phases or as a focused **Dedicated Admin Redesign Batch** after Phase 1/3 schema-API work stabilizes. Zero functional regressions permitted; all changes strictly follow `DESIGN.md` + `UX.md` + `style.css` tokens.

### Batch R1 — Global Token Hygiene, Dark-Mode Parity & Shell Standardization
- **Scope:** `apps/admin/src/styles/style.css`, `apps/admin/src/components/common/*`
- **Deliverables:**
  1. Audit and eliminate every undefined token reference (`--surface`, `--surface-subtle`, etc.) and ensure every interactive surface (`FilterBar`, `SegmentedTabs`, `DataTable`, `Drawer`, `Modal`, `ConfirmDialog`, `Input`, `Select`, chart tooltips, calendar pickers) uses strict light (`#ffffff` / `#f8fafc` / `#5728b2`) and dark (`#121212` / `#1b1b1b` / `#222222` / `#292929` / `#383838` / `#f5f5f5`) tokens.
  2. Enhance `DataTable` in `components/common/DataTable.tsx` with explicit sort-direction indicators (`ArrowUp` / `ArrowDown` / `ArrowUpDown`), `tabular-nums` alignment helpers, and subtle accessible row hover styling.
  3. Normalize all page root containers (`<main className="admin-page">`) and strip any forbidden `maxWidth: 1280px` page wrappers (`pricing/page.tsx`, `feature-flags/page.tsx`).

### Batch R2 — Executive & Analytics Views Redesign (`/dashboard`, `/business-insights`, `/pricing*`)
- **Scope:** `dashboard/page.tsx`, `AnalyticsTrendsSection.tsx`, `business-insights/page.tsx`, `pricing/*.tsx`
- **Deliverables:**
  1. Structure `/dashboard` into Document 1's strict **6-band/6-section executive layout** using `PageHeader`, `KpiStrip`, `Card`, semantic accent strips, and explicit `ErrorState` + `LoadingSkeleton` (never rendering `0` on failure).
  2. Make every performance table in `/business-insights` sortable with clear header tooltips, aligned date/action controls, and CSV/Share actions.
  3. Refactor `/pricing` and `/pricing/matrix` from inline `#hex` styles + `maxWidth: 1280px` into full-width `DESIGN.md` layout using `Card`, `KpiStrip`, and `SegmentedTabs`.

### Batch R3 — Supply, KYC & Partner Portals Redesign (`/drivers`, `/verifications`, `/fleets`, `/vendors`, `/companies`, `/users`)
- **Scope:** `drivers/page.tsx`, `drivers/route-earnings/page.tsx`, `verifications/*`, `fleets/page.tsx`, `vendors/*`, `companies/*`, `users/*`
- **Deliverables:**
  1. Apply 5-Band Blueprint & Document 2 §§1–2 to `/drivers` & `/verifications` (compact inline filter bar with Status + Car Model + Fleet + Search + Clear, single View Details CTA, unified action icons/tooltips, Prev/Next document previewer, Approval History card).
  2. Replace all hardcoded SVG/tooltip `#0F172A` / `#F8FAFC` / `#34D399` inline styles in `drivers/page.tsx` and `drivers/route-earnings/page.tsx` with `style.css` theme tokens so Light and Dark modes match cleanly.

### Batch R4 — Finance, Payroll & Operations Support Redesign (`/finance`, `/settlements`, `/support`, `/disputes`, `/safety/sos`)
- **Scope:** `finance/page.tsx`, `settlements/page.tsx`, `support/page.tsx`, `disputes/page.tsx`, `safety/sos/page.tsx`, `FleetPayoutsDesk.tsx`, `FleetSupportDesk.tsx`
- **Deliverables:**
  1. Replace custom pill buttons in `finance/page.tsx` with `SegmentedTabs`, remove hardcoded `#2563EB`/`#0284C7`, and fix silent catch-to-zero with `ErrorState` + Retry.
  2. Implement Document 2 §§3–5 layouts: aligned 3-control Support filter row + Assignee badge; unified Payroll Status/Date/Reset filters + Trip-wise Earnings subtable + Sync Health & Failed Transaction Retry bar.

### Batch R5 — Platform Utilities & CRM Polish (`/notifications`, `/coupons`, `/blogs`, `/feature-flags`, `/audit`, `/leads`)
- **Scope:** `notifications/page.tsx`, `coupons/page.tsx`, `blogs/page.tsx`, `feature-flags/page.tsx`, `audit/page.tsx`
- **Deliverables:**
  1. Replace all hardcoded green/red/amber hex values in `feature-flags/page.tsx` and `blogs/page.tsx` with `var(--color-success)`, `var(--color-danger)`, `var(--color-warning)`, and `StatusBadge`.
  2. Full Light Mode + Black/Grey Dark Mode + Mobile (`<= 768px`) visual QA sweep across all 20+ Admin routes + `npm run typecheck` + `npm run build` + `eslint`.
