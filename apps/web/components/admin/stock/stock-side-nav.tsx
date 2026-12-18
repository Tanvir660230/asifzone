"use client";

import type { ReactNode } from "react";
import { moduleOf, resolveNavNode } from "@/lib/admin/navigation";
import { SectionFrame } from "@/components/admin/section-frame";

/**
 * Whether a page belongs to Stock & buying (inventory, purchasing, suppliers and their bills, production, packaging,
 * stock reports), wherever its route lives — read from the admin manifest (lib/admin/navigation.ts), the one list of
 * where every page sits. ERP v2 wave 5 removed the second, hand-kept list this file used to carry.
 */
export function isStockSectionPath(pathname: string): boolean {
  const node = resolveNavNode(pathname);
  return node ? moduleOf(node).id === "inventory" : false;
}

/** The Stock section's frame: the group's tabs above the page (components/admin/section-frame.tsx). */
export function StockFrame({ children }: { children: ReactNode }) {
  return <SectionFrame>{children}</SectionFrame>;
}
