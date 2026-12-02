/**
 * What is due for a count (Stock count › Today's cycle count): each tracked item's class from the last 90 days' pieces
 * sold — A: the items making the first 80 % of them, every 7 days; B: the next 15 %, every 30; C: the rest and the
 * unsold, every 90 — plus anything that looks wrong whatever its class: stock below zero, short in 2 of its last 3
 * counts (or at the last one), a return since its last count, never counted. Repeat shortfalls first, then by class,
 * the longest-uncounted first.
 */
import { CYCLE_CLASS_DAYS, type CycleClass, type CycleSuggestion } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";

const DAY_MS = 86_400_000;
const SALES_WINDOW_DAYS = 90;
const CLASS_RANK: Record<CycleClass, number> = { A: 0, B: 1, C: 2 };
const REPEAT_SHORT = "Short in 2 of the last 3 counts";

/** Items short in at least 2 of their last 3 counts (a shelf that keeps losing stock) — only the last 3 rows per item
 * are read. */
export async function repeatShortfalls(variantIds: string[]): Promise<Set<string>> {
  if (!variantIds.length) return new Set();
  const rows = await prisma.$queryRaw<Array<{ variantId: string }>>`
    SELECT "variantId" FROM (
      SELECT "variantId", "counted" < "siteStock" AS short,
             ROW_NUMBER() OVER (PARTITION BY "variantId" ORDER BY "createdAt" DESC) AS n
      FROM "StockCount" WHERE "variantId" = ANY(${variantIds})
    ) last3
    WHERE n <= 3
    GROUP BY "variantId"
    HAVING COUNT(*) FILTER (WHERE short) >= 2`;
  return new Set(rows.map((r) => r.variantId));
}

/** A/B/C by share of pieces sold: the items selling the first 80 % are A, the next 15 % B, the rest C. */
function classify(ids: string[], sold: Map<string, number>): Map<string, CycleClass> {
  const ranked = [...ids].sort((a, b) => (sold.get(b) ?? 0) - (sold.get(a) ?? 0));
  const total = ranked.reduce((sum, id) => sum + (sold.get(id) ?? 0), 0);
  const out = new Map<string, CycleClass>();
  let before = 0;
  for (const id of ranked) {
    const n = sold.get(id) ?? 0;
    const share = total > 0 ? before / total : 1;
    out.set(id, n > 0 && share < 0.8 ? "A" : n > 0 && share < 0.95 ? "B" : "C");
    before += n;
  }
  return out;
}

export async function cycleSuggestions(now: Date = new Date()): Promise<CycleSuggestion[]> {
  const since = new Date(now.getTime() - SALES_WINDOW_DAYS * DAY_MS);
  const variants = await prisma.productVariant.findMany({
    where: { isActive: true, product: { deletedAt: null, trackInventory: true, fillToOrder: false } },
    select: { id: true, stock: true },
  });
  const ids = variants.map((v) => v.id);
  const [sales, lastCounts, returns, repeat] = await Promise.all([
    prisma.orderItem.groupBy({ by: ["variantId"], where: { variantId: { in: ids }, order: { deletedAt: null, createdAt: { gte: since }, status: { not: "CANCELLED" } } }, _sum: { quantity: true } }),
    prisma.stockCount.findMany({ where: { variantId: { in: ids } }, orderBy: { createdAt: "desc" }, distinct: ["variantId"], select: { variantId: true, createdAt: true, counted: true, siteStock: true } }),
    prisma.stockMovement.groupBy({ by: ["variantId"], where: { variantId: { in: ids }, reason: "RETURN", createdAt: { gte: since } }, _max: { createdAt: true } }),
    repeatShortfalls(ids),
  ]);
  const classes = classify(ids, new Map(sales.map((s) => [s.variantId!, Number(s._sum.quantity ?? 0)])));
  const last = new Map(lastCounts.map((c) => [c.variantId, c]));
  const lastReturn = new Map(returns.map((r) => [r.variantId, r._max.createdAt]));

  const out: CycleSuggestion[] = [];
  for (const v of variants) {
    const cls = classes.get(v.id) ?? "C";
    const lc = last.get(v.id);
    const reasons: string[] = [];
    if (!lc) reasons.push("Never counted");
    else if (now.getTime() - lc.createdAt.getTime() >= CYCLE_CLASS_DAYS[cls] * DAY_MS) reasons.push(`Due (${cls}: every ${CYCLE_CLASS_DAYS[cls]} days)`);
    if (v.stock < 0) reasons.push("Stock below zero");
    if (repeat.has(v.id)) reasons.push(REPEAT_SHORT);
    else if (lc && lc.counted < lc.siteStock) reasons.push("Short at the last count");
    const returned = lastReturn.get(v.id);
    if (returned && (!lc || returned > lc.createdAt)) reasons.push("Returned since the last count");
    if (reasons.length) out.push({ variantId: v.id, cycleClass: cls, lastCountedAt: lc?.createdAt.toISOString() ?? null, reasons });
  }
  const repeatFirst = (s: CycleSuggestion) => (s.reasons.includes(REPEAT_SHORT) ? 0 : 1);
  return out.sort((a, b) => repeatFirst(a) - repeatFirst(b) || CLASS_RANK[a.cycleClass] - CLASS_RANK[b.cycleClass] || (a.lastCountedAt ?? "").localeCompare(b.lastCountedAt ?? ""));
}
