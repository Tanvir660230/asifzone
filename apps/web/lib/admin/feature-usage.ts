import type { FeatureFlag } from "@clothing-brand/shared";
import { NAV_NODES } from "./navigation";
import type { AdminPageUsage } from "@/lib/api/admin-usage";

/** Opens of a switchable module's pages (every navigation node tagged with its flag), for Settings › Admin features. */
export function usageForFlag(flag: FeatureFlag, pages: readonly AdminPageUsage[]): { opens: number; people: number } {
  const ids = new Set(NAV_NODES.filter((n) => n.featureFlag === flag).map((n) => n.id));
  let opens = 0;
  let people = 0;
  for (const p of pages) {
    if (!ids.has(p.nodeId)) continue;
    opens += p.opens;
    people = Math.max(people, p.people);
  }
  return { opens, people };
}

/** One short line: how much a module was opened lately. */
export function usageLine(opens: number, days: number): string {
  if (opens === 0) return `Not opened in the last ${days} days`;
  return `Opened ${opens} ${opens === 1 ? "time" : "times"} in the last ${days} days`;
}
