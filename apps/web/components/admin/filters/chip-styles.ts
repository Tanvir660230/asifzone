/**
 * The console's one filter chip (owner, 2026-12-04: one look for one job). Status pills on Orders, quick filters on
 * Products and Customers, Order history: a 32px capsule, the chosen one filled, the rest quiet text. Every group starts
 * with "All", so a list always shows what it is filtered by.
 */
export const chipBase =
  "ui-hit flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors duration-fast ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";
export const chipOn = "bg-ink-900/[0.08] text-fg";
export const chipOff = "text-fg-muted hover:bg-ink-900/[0.04] hover:text-fg";
