"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { resolveNavNode } from "@/lib/admin/navigation";
import { recordAdminPageView } from "@/lib/api/admin-usage";

/**
 * Counts which admin page is open (audit 2026-12-19), so the owner can see what is used before switching a module off.
 * One count per page change — the same page again (a filter or tab in its URL) is not counted twice.
 */
export function PageViewBeacon() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  useEffect(() => {
    const nodeId = pathname ? resolveNavNode(pathname)?.id : undefined;
    if (!nodeId || nodeId === last.current) return;
    last.current = nodeId;
    void recordAdminPageView(nodeId);
  }, [pathname]);
  return null;
}
