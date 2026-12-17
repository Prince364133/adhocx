# Corporate Portal Design System & Redesign Plan

## Audit summary

Source-level audit of `apps/corporate/src` found a corporate portal with 110 TSX source files across dashboard, employees, bookings/custom bookings, routes/live operations, support, safety, billing, reports, offices, rosters, manager workflows, settings, notifications, and shared layout/components.

The app already loads a centralized theme stylesheet at `apps/corporate/src/app/globals.css`, including light/dark theme tokens and responsive utilities. The presentation system is not consistently using it:

- The Employees overview cards use local styles in `EmployeeDirectory.module.css`.
- Dashboard overview KPIs use `ActionCard` and a separate `.cu-action-card` style family.
- Most other operational summary cards use `MetricCard`, whose inline styles create a third implementation and hardcode some status colors.
- Summary grid spacing and breakpoints vary by global class, CSS module, and page-local inline styles. For example, support and custom bookings each define their own summary-card grid.
- Several routes already use semantic status tokens, but some chart/summary areas still use inline colors and need review during their respective redesign phase.
- The dashboard is the visual reference for the corporate overview; the Employees “Total employees” card is the reference for summary-card shape, spacing, hierarchy, and responsive layout.

This is a code audit, not a claim that every route has had manual visual QA. The staged rollout below includes a route-by-route visual review and preserves existing data, actions, permissions, and loading/error behavior.

## Design-system principles

1. Keep `apps/corporate/src/app/globals.css` as the sole corporate design-token and shared-component stylesheet. Do not add a competing corporate-wide CSS theme.
2. Use the existing light and dark token sets; do not introduce page-specific hex colors for shared surfaces, text, borders, or semantic states.
3. Use a single shared summary-card component style and responsive grid for KPI/summary cards. Pages provide their content and actions, not their own card presentation.
4. Preserve established workflows and data behavior: card filters, links, status counts, permissions, date ranges, loading skeletons, and retry/error states.
5. Keep page-specific CSS modules for genuinely unique layouts or visuals, while moving reusable design decisions into the central stylesheet.
6. Validate visual hierarchy, keyboard accessibility, focus states, reduced-width layouts, and both themes in each phase.

## Phased implementation roadmap

### Phase 1 — Shared foundation and summary cards
- Extend the existing central stylesheet with unified summary-card, badge, loading, focus, active, and responsive-grid rules based on the Employees overview card.
- Migrate the Employees `StatCard`, shared `MetricCard`, and dashboard `ActionCard` to the same global card styles.
- Normalize summary-grid usage on high-traffic pages (dashboard, routes, bookings/custom bookings, support) and remove local card presentation rules when safe.
- Check semantic status colors and ensure active/clickable cards retain their existing interactions.

### Phase 2 — Dashboard and navigation shell
- Use the corporate dashboard as the page-level reference for page title/subtitle hierarchy, content spacing, section headings, chart surfaces, date controls, and empty/loading/error states.
- Audit the sidebar, header, navigation groups, responsive shell, and page gutters for consistent alignment.
- Keep operational live indicators and chart-specific visualizations distinct where their semantics require it.

### Phase 3 — Routes, live trips, bookings, and custom bookings
- Review `/routes`, `/routes/active`, `/routes/allocation`, `/routes/[id]`, `/live`, `/live/trips`, `/live/employees`, `/live/exceptions`, `/bookings`, `/bookings/overview`, `/bookings/approvals`, and `/custom-bookings`.
- Apply common summary cards, filters, tables, details, status badges, drawers, and action hierarchies while preserving route dispatch and booking workflows.
- Standardize empty states and responsive table/card layouts; validate all card-to-filter and card-to-detail interactions.

### Phase 4 — Employees and manager/workforce workflows
- Review `/employees`, `/manager/overview`, `/manager/employees`, `/manager/routes`, `/manager/schedule-management`, `/manager/updates-approvals`, `/manager/cancellations-no-show`, and `/manager/employee-support`.
- Keep Employees as the summary-card reference while aligning workforce panels, area/shift cards, search/filter bars, and drawers to global tokens.
- Verify employee-specific card customization, filters, and manager permissions remain unchanged.

### Phase 5 — Support, safety, and incident management
- Review `/support`, `/support/tickets`, `/support/tickets/details`, `/support/sla`, `/employee-support`, `/safety`, `/safety/reports`, and incident detail/resolve routes.
- Align ticket/incident counts, priority/status indicators, message timelines, forms, and review/resolve actions with the shared component language.
- Ensure urgent states remain prominent and accessible in both themes.

### Phase 6 — Billing, reporting, and analytics
- Review `/billing`, `/billing/invoices`, `/billing/disputes`, `/reports`, `/reports/costs`, `/reports/fleet`, `/reports/performance`, and `/reports/usage`.
- Standardize financial KPI cards, tables, date/filter bars, chart containers, number alignment, exports, and loading/empty/error states.
- Preserve currency formatting, totals, billing status semantics, and report filters.

### Phase 7 — Offices, rosters, settings, and remaining portal pages
- Review `/offices`, `/offices/cost-centers`, `/offices/geofences`, `/rosters`, `/rosters/calendar`, `/rosters/shifts`, `/rosters/import`, `/rosters/approve`, `/settings`, `/settings/health`, `/settings/hrms`, `/settings/mapping`, `/settings/routing`, `/company-profile`, `/notifications`, `/help`, and location/optimization pages.
- Apply central controls, cards, form states, section spacing, and responsive patterns; retain specialized maps and scheduling interactions.

### Phase 8 — Acceptance and cleanup
- Run corporate typecheck, lint, and focused tests, then production build.
- Perform route-by-route light/dark and desktop/tablet/mobile checks, including keyboard navigation and focus visibility.
- Confirm no route-local summary-card styles remain where the shared component applies; record intentional exceptions.
- Resolve regressions before declaring the redesign complete.

## Current implementation boundary

This first implementation starts Phase 1: the shared card presentation is centralized and applied to Employees, the corporate dashboard, live operations, routes, bookings/custom bookings, support, and every page already using the shared `MetricCard`. The remaining phases are the execution plan for the complete portal redesign; they are not represented as completed by this change.
