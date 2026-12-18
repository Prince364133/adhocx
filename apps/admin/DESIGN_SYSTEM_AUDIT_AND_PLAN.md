# Admin Design System Audit and Implementation Plan

**Audit date:** 2026-12-18  
**Scope:** Admin portal design architecture, Verification Center, dashboard, sidebar, cards, and dialogs.

## Audit findings

### Reference design

The supplied SVGs use a consistent light UI palette and restrained surfaces:

| Purpose | Reference value |
| --- | --- |
| Page canvas | `#F7F8FA` |
| Card and dialog surface | `#FFFFFF` |
| Borders and dividers | `#E5E7EB` |
| Primary text | `#182230` |
| Secondary text | `#667085` |
| Brand/action purple | `#4E24A2` |
| Selected/light-purple surface | `#F2EDFC` |
| Success | `#15803D` on `#ECFDF3` |
| Warning | `#B45309` on `#FEF3C7` |
| Error | `#B91C1C` on `#FEF2F2` |

The intended treatment is clean, high-contrast cards with subtle borders, rounded corners, and no glass/translucent layer.

### Pre-migration baseline

- The admin app has **35 route page files** and a globally loaded stylesheet, [`src/styles/style.css`](./src/styles/style.css), at **6,612 lines**.
- Styles were not consistently centralized at the component level: the baseline audit found **2,463 React inline style props** across 24 app files and 69 component files.
- There are no CSS modules in the admin source. `layout.tsx` imports `src/styles/style.css` directly while `globals.css` also imports it; `app/style.css` is another import proxy and appears unused. The global stylesheet entry point should be consolidated.
- Shared primitives already exist: `Card`, `Button`, `PageHeader`, `KpiStrip`, `Modal`, `Drawer`, and `ConfirmDialog`. They are a good base, but some visual rules are still implemented inline inside the primitives.
- The dashboard uses centralized `.dash-*` classes and semantic surface variables, but its KPI cards are a separate styling system rather than the shared `Card` recipe.
- The Verification Center already uses shared `PageHeader`, `KpiStrip`, `Button`, `Modal`, and `Drawer` in places. However, `VerificationCard` and `VerificationFilterBar` still contain many inline visual values, and the card does not use the shared `Card` component.
- Verification dialogs are mixed: review/decline dialogs use `Modal`, the detail inspector uses `Drawer`, and `DocumentPreviewModal` is a custom fullscreen overlay with inline presentation styles. The preview should retain its image-viewing behavior while adopting shared dialog tokens and controls.
- Existing light-theme tokens differ from the SVG reference (for example, brand purple `#5728B2`, canvas `#F8FAFC`, border `#E2E8F0`, and text `#0F172A`). Theme tokens are also repeated across light, dark, and system-theme sections.

### Implementation outcome

- `src/styles/style.css` is now the sole global stylesheet import. The duplicate `globals.css` and unused `app/style.css` import proxies were removed.
- The light-theme surface, border, text, brand, and semantic status tokens now follow the supplied SVG palette. Shared cards, KPI cards, forms, filters, modals, drawers, notifications, and sidebar states use central classes and tokens.
- The Verification Center applicant cards and filters use shared primitives and semantic classes; its document preview and driver document controls use centralized component classes. Dashboard KPI cards now use the shared `Card`.
- Nested dialog keyboard dismissal was corrected: Escape now closes only the topmost review modal or document preview, keeping the underlying drawer and its scroll lock active.
- Fixed JSX style objects across the Admin source were moved into **1,405 central CSS compatibility rules** (`admin-static-*`). Common reference colors were mapped to tokens where applicable. These rules preserve specialized legacy spacing/layout values during migration; replace them with semantic shared classes when the relevant screen is next redesigned.
- A TypeScript AST audit now finds **222 remaining JSX `style` props** across 119 TSX files: 206 object expressions and 16 computed expressions, with **no wholly static object styles**. Remaining usages are dynamic values, spreads, or runtime style extensions. Do not add fixed visual styles inline; put reusable visual rules in the central stylesheet and use shared tokens/classes.
- The compatibility rules centralize stylesheet ownership, but are not all semantic token aliases. Updating a shared token propagates to token-based components; route-specific compatibility rules retain their own values until intentionally mapped to shared recipes.

| Phase | Status | Outcome |
| --- | --- | --- |
| 1 — Design contract | Complete | SVG palette recorded; dashboard and Verification Center dialog states inspected at mobile, tablet, and desktop widths. |
| 2 — Central stylesheet | Complete | One stylesheet import; reference light tokens and theme aliases established. |
| 3 — Shared primitives | Complete | Shared cards, KPI cards, forms, navigation, modal, drawer, and feedback components consume centralized styling. |
| 4 — Verification Center | Complete | Cards, filters, review/rejection dialogs, detail drawer, preview controls, and status/action treatments migrated and visually checked. |
| 5 — Dashboard | Complete | KPI cards use the shared `Card`; dashboard layouts were checked at four viewport widths; chart/layout composition remains intact. |
| 6 — Admin-wide migration | Complete | Fixed styles were centralized across Admin; the review convention is documented and remaining runtime `style` props are intentional. |

## Recommended implementation architecture

1. **One global style entry point.** Keep `src/styles/style.css` as the sole public stylesheet entry, but organize its contents into ordered shared layers (tokens/theme, base/utilities, layout, reusable components, and page composition). Import it once from the app root. Do not add screen-local CSS files for this redesign.
2. **Semantic design tokens.** Define the reference palette and shared typography, spacing, radius, border, elevation, focus, and status tokens centrally. Keep dark-theme equivalents and compatibility aliases while existing screens are migrated.
3. **Shared component recipes.** Evolve the existing `Card`, `KpiStrip`, `Sidebar`, `Modal`, and `Drawer` components and their central CSS classes. Use explicit variants for interactive, status, and dialog states. Keep inline styles only for genuinely runtime-computed values, not fixed colors or visual decoration.
4. **Composition-only pages.** Pages should choose shared components and semantic variants; visual fixes should be made in shared tokens/components so every adopting screen updates together.

## Implementation phases

### Phase 1 — Lock the design contract

- Confirm the SVG palette, card/dialog radii, spacing, typography hierarchy, selected navigation treatment, and status colors.
- Define light/dark token mappings and check text/status contrast before changing global values.
- Record representative desktop, tablet, and mobile states for the dashboard and Verification Center.

**Exit:** agreed token table and responsive interaction states; no behavior changes in this phase.

### Phase 2 — Consolidate central styling

- Select one stylesheet entry point and remove duplicate/unused imports.
- Normalize duplicated theme token definitions so explicit theme selection and system preference resolve consistently.
- Establish token aliases that allow gradual adoption without breaking existing routes.

**Exit:** one global stylesheet load and no per-page stylesheet additions for the redesign.

### Phase 3 — Refactor shared primitives

- Align `Card` variants and KPI cards to the reference surface, border, typography, and spacing tokens.
- Centralize sidebar item, selected item, submenu, and focus/hover states.
- Centralize modal/drawer surface, header, body, footer, and action-button styling; make `ConfirmDialog` inherit these rules.
- Keep the fullscreen document viewer as an intentional specialized variant, but remove duplicated fixed styling where shared dialog tokens can be used.

**Exit:** shared primitives can adopt the reference through tokens/classes without page-specific CSS overrides.

### Phase 4 — Verification Center pilot

- Migrate verification statistic cards, applicant cards, filter/search controls, empty/loading states, and status badges to shared recipes.
- Apply the shared sidebar/navigation treatment.
- Align the review modal, decline modal, detail drawer, Digio panel, and document preview chrome while preserving approval, rejection, checklist, keyboard, and document-navigation behavior.
- Remove fixed visual inline styles from the Verification Center components; retain only dynamic layout values when necessary.

**Exit:** all Verification Center states use centralized tokens and components and match the supplied reference at supported breakpoints.

### Phase 5 — Dashboard alignment

- Map `.dash-*` card and KPI styles to the same semantic tokens and shared card recipe.
- Preserve dashboard-specific layouts and data visualizations while removing duplicate surface rules.
- Validate that changing shared tokens updates both the dashboard and Verification Center consistently.

**Exit:** dashboard and Verification Center share the same visual foundation, with layout-specific composition only.

### Phase 6 — Admin-wide migration and guardrails

- Inventory and migrate the remaining routes in functional groups (finance/settlements, drivers/fleets/vendors/companies, pricing/utilities, trips/support, and remaining tools).
- Prioritize high inline-style areas identified in the scan, including pricing, fleets, finance, and safety.
- Document a lightweight review convention: use central tokens/classes for fixed visual values and reserve inline styles for runtime-computed values. A blanket inline-style ban is not needed because no wholly static style objects remain.
- Document approved tokens, component variants, and exceptions such as charts, maps, and document viewers.

**Exit:** all 35 route pages use central stylesheet rules and shared tokens/classes for common surfaces and controls; remaining runtime and route-specific compatibility styles are documented.

## Validation and acceptance criteria

- Run admin typecheck, lint, and production build after each migration batch.
- Visually validate dashboard and Verification Center at mobile, tablet, and desktop widths, including selected navigation, card states, review/rejection dialogs, detail drawer, and document preview.
- Verify Escape dismissal and scroll-lock behavior for stacked overlays, and confirm the shared modal styling in light and dark themes.
- Keep shared surfaces and controls on semantic token classes; document route-specific compatibility styles and runtime exceptions.
- Preserve existing verification action handlers, filters, refresh behavior, and document workflows.

## Centralization constraint

Central tokens update components that consume those tokens or shared classes. The fixed inline-style migration ensures styling is owned by the central stylesheet, while `admin-static-*` compatibility rules preserve screen-specific legacy values. New work should compose shared primitives and semantic tokens; when modifying a compatibility rule, prefer replacing it with a named shared class so future token updates propagate consistently. Runtime-computed styles remain allowed.

## Validation completed

- `pnpm --filter @adhocx/admin typecheck` — passed.
- `pnpm --filter @adhocx/admin lint` — passed with 14 existing React Hook dependency warnings and no errors.
- `pnpm --filter @adhocx/admin build` — passed.
- `git diff --check` — passed.
- Browser visual regression — dashboard, approval checklist, rejection checklist, detail drawer, and document preview were inspected at 390, 768, 1024, and 1440 CSS pixels in light mode. The approval dialog was also checked in dark mode at 390px. No horizontal overflow was found; modal and drawer content remained scrollable within their panels.
- Nested overlay behavior — Escape closed only the topmost modal/preview; the drawer remained open with body scrolling locked until the drawer itself closed.
- Verification data API responses intermittently returned 500, so temporary in-browser fixtures were used to render dialog states. The checks did not submit approvals/rejections or modify backend data.
