/**
 * Stock data health (owner 2026-12-02, stock page phase 2): every store checks its own stock against its records, the
 * same way on every installation — nothing here is forced to balance.
 *
 *   history   stock = the sum of the size's stock movements (docs/INVENTORY_INVARIANTS.md, INV-1). A size whose opening
 *             stock was set on the product before every change went through the history (one store had 66 sizes made on
 *             7 Aug 2026 — stock 0, history −8 after selling all 8) shows the missing units.
 *   costing   stock = the costing position (valued + unvalued − issued short), once costing is live.
 *   unvalued  pieces on hand without a cost — not an error, but the stock value leaves them out.
 *
 * "Fix history" (owner only) writes the missing opening line on the day the size was made: an IMPORT movement of the
 * missing units, with no change to stock or the books. Only units MISSING from the history, and only on a size made before
 * costing started (so the line sits before any valuation): more in the history than on the shelf means stock went
 * missing — a count decides that, not a history line.
 */
import { prisma } from "../../config/prisma";
import { getFinanceContext } from "../finance/finance-context";
import { recordMissingOpening } from "../../modules/inventory/inventory.service";

export interface HistoryGap {
  variantId: string;
  sku: string;
  name: string;
  stock: number;
  history: number;
  /** stock − history: positive = units never written to the history; negative = more in the history than in stock. */
  missing: number;
  madeOn: string;
  fixable: boolean;
  /** Why it can't be fixed by a history line (null when it can). */
  why: string | null;
}
export interface CostGap { variantId: string; sku: string; name: string; stock: number; position: number }

export interface StockDataHealth {
  checkedAt: string;
  ok: boolean;
  historyGaps: HistoryGap[];
  costGaps: CostGap[];
  unvalued: { pieces: number; items: number };
}

const FIX_NOTE = "Opening stock that was never written to the history (stock data health) — stock and the books unchanged";

export async function stockDataHealth(): Promise<StockDataHealth> {
  const { business } = await getFinanceContext();
  const [variants, sums, biz] = await Promise.all([
    prisma.productVariant.findMany({
      where: { product: { deletedAt: null, trackInventory: true } },
      select: { id: true, sku: true, size: true, color: true, stock: true, createdAt: true, product: { select: { name: true } }, costState: { select: { valuedQty: true, unvaluedQty: true, deficitQty: true } } },
    }),
    prisma.stockMovement.groupBy({ by: ["variantId"], _sum: { change: true } }),
    prisma.financeBusiness.findUnique({ where: { id: business.id }, select: { inventoryCostingActivatedAt: true } }),
  ]);
  const historyOf = new Map(sums.map((s) => [s.variantId, s._sum.change ?? 0]));
  const costingFrom = biz?.inventoryCostingActivatedAt ?? null;
  const nameOf = (v: (typeof variants)[number]) => [v.product.name, v.size, v.color].filter((x) => x && !/^(-|standard|default)$/i.test(x)).join(" · ");

  const historyGaps: HistoryGap[] = [];
  const costGaps: CostGap[] = [];
  let pieces = 0;
  let items = 0;
  for (const v of variants) {
    const history = historyOf.get(v.id) ?? 0;
    if (history !== v.stock) {
      const missing = v.stock - history;
      const why = missing < 0 ? "More in the history than in stock — count it" : costingFrom && v.createdAt >= costingFrom ? "Made after costing started — count it" : null;
      historyGaps.push({ variantId: v.id, sku: v.sku, name: nameOf(v), stock: v.stock, history, missing, madeOn: v.createdAt.toISOString().slice(0, 10), fixable: why === null, why });
    }
    if (costingFrom && v.costState) {
      const position = Math.round(Number(v.costState.valuedQty) + Number(v.costState.unvaluedQty) - Number(v.costState.deficitQty));
      if (position !== v.stock) costGaps.push({ variantId: v.id, sku: v.sku, name: nameOf(v), stock: v.stock, position });
      const unvalued = Math.max(0, Math.round(Number(v.costState.unvaluedQty)));
      if (unvalued > 0) {
        pieces += unvalued;
        items += 1;
      }
    }
  }
  historyGaps.sort((a, b) => Math.abs(b.missing) - Math.abs(a.missing) || a.name.localeCompare(b.name));
  return { checkedAt: new Date().toISOString(), ok: historyGaps.length === 0 && costGaps.length === 0, historyGaps, costGaps, unvalued: { pieces, items } };
}

/** Writes the missing opening line for each fixable size (owner only, see the header). Re-checked under a row lock, so a
 * second click or a sale in between can't write it twice. Returns how many sizes were fixed. */
export async function fixHistoryGaps(variantIds: string[], actor: { adminId: string }): Promise<{ fixed: number }> {
  const { business } = await getFinanceContext();
  const biz = await prisma.financeBusiness.findUnique({ where: { id: business.id }, select: { inventoryCostingActivatedAt: true } });
  const costingFrom = biz?.inventoryCostingActivatedAt ?? null;
  let fixed = 0;
  for (const id of [...new Set(variantIds)]) {
    const done = await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ stock: number; createdAt: Date }>>`SELECT stock, "createdAt" FROM "ProductVariant" WHERE id = ${id} FOR UPDATE`;
      if (!row) return false;
      const sum = await tx.stockMovement.aggregate({ where: { variantId: id }, _sum: { change: true } });
      const missing = row.stock - (sum._sum.change ?? 0);
      if (missing <= 0 || (costingFrom && row.createdAt >= costingFrom)) return false;
      await recordMissingOpening(tx, id, missing, { adminId: actor.adminId, note: FIX_NOTE, at: row.createdAt });
      return true;
    });
    if (done) fixed += 1;
  }
  return { fixed };
}
