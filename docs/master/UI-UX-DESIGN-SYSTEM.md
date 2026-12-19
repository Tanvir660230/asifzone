# UI/UX design system

The source of truth is [docs/DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md). It is not copied here; this page records how the ERP
programme uses it.

- Tokens: `packages/ui-tokens` (per-brand `themeDefinitions`). Recipes: `apps/web/app/globals.css` (`.ui-card`, `.ui-inset`,
  `.ui-settings-*`, status roles `-fg/-soft/-line/-solid`). Primitives: `apps/web/components/ui/*`. Motion: `lib/motion.ts`.
- Admin: Apple-style, calm, **light only**, phone-first for operations screens (the owner works mostly on a phone).
- Storefront: per-brand theming through CSS variables; `default` stays pixel-identical unless a change is meant for it.
- Every screen handles loading, empty and error states and works at 375 px. Guards: `admin-style-drift`, `colour-steps`,
  `admin-phone-clipping.spec.ts`, `storefront-phone.spec.ts`.
- New screens reuse existing recipes. For example, Settings › Change history uses `ui-settings-card`, `ui-inset`, `Badge`,
  `EmptyState` / `ErrorState` and `useConfirmDialog` with no new styles.
