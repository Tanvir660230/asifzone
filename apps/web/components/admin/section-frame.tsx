import type { ReactNode } from "react";

/**
 * The frame of a group of pages (Catalog setup, Stock's purchasing and production pages, the money groups). One rule
 * for the whole console: the sidebar lists modules, the bar under the toolbar lists the module's pages, and a group's
 * own pages are one row of capsule tabs drawn by the page itself (`<ModuleTabs />`, which ListPage and FormPage place)
 * right under its title. Nothing sits above the title, so the title is at the same height on every page (owner,
 * 2026-12-04: alignment). The frame stays as the one place a group could add shared chrome later.
 */
export function SectionFrame({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
