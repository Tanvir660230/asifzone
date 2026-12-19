import type { FinanceException } from "@/lib/api/finance";

export interface ExceptionGroup {
  key: string;
  kind: string;
  /** What these have in common: the stock note ("YG 12-03 lot …", "Stock count 2026-12-05: found"). */
  label: string;
  ids: string[];
  /** Units moved, all rows together (positive in, negative out). */
  units: number;
  first: string;
  last: string;
}

/** Stock kinds that come in batches — one supplier lot or one count day makes many rows with the same note. */
const BATCHED = new Set(["UNVALUED_STOCK_RECEIPT", "UNVALUED_STOCK_WRITE_OFF"]);

/** Open stock exceptions grouped by their shared note, so a whole lot or count day can be looked at, and acknowledged,
 * together. Only groups of two or more; biggest first. Pure, so it is tested without the page. */
export function groupStockExceptions(exceptions: readonly FinanceException[]): ExceptionGroup[] {
  const groups = new Map<string, ExceptionGroup>();
  for (const e of exceptions) {
    if (e.status !== "OPEN" || !BATCHED.has(e.kind)) continue;
    const note = typeof e.details.note === "string" ? e.details.note.replace(/\s+/g, " ").trim() : "";
    if (!note) continue;
    const key = `${e.kind}|${note}`;
    const at = typeof e.details.at === "string" ? e.details.at : e.createdAt;
    const change = typeof e.details.change === "number" ? e.details.change : 0;
    const g = groups.get(key) ?? { key, kind: e.kind, label: note, ids: [], units: 0, first: at, last: at };
    g.ids.push(e.id);
    g.units += change;
    if (at < g.first) g.first = at;
    if (at > g.last) g.last = at;
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.ids.length > 1).sort((a, b) => b.ids.length - a.ids.length || a.label.localeCompare(b.label));
}
