/**
 * Stock insights (stock page phase 6, owner 2026-12-02) — read-only, the same on every store:
 *
 *   shrinkage   sizes short at two of their last three counts, with the units and (at average cost) money gone in the
 *               last 90 days of counts — something keeps going missing
 *   suppliers   per supplier, from purchase orders and goods receipts of the last 180 days: orders, median days from order
 *               to receipt, share delivered by the expected day, share of order lines that came short, and the items
 *               whose last price moved more than 5% against the one before
 *   size curve  for a product (or its family: the same name before " – "), each size's share of the last 8 weeks' sales,
 *               and the pieces of a new batch split by those shares
 */
import { prisma } from "../../config/prisma";
import { learnedLeadDays, sizeCurve } from "./buy-plan";
import { repeatShortfalls } from "./cycle-count";

export async function shrinkage(): Promise<Array<{ variantId: string; name: string; shortCounts: number; unitsLost: number; value: number | null }>> {
  const variants = await prisma.productVariant.findMany({ where: { product: { deletedAt: null, trackInventory: true } }, select: { id: true } });
  const repeat = await repeatShortfalls(variants.map((v) => v.id));
  if (!repeat.size) return [];
  const since = new Date(Date.now() - 90 * 86_400_000);
  const counts = await prisma.stockCount.findMany({
    where: { variantId: { in: [...repeat] }, createdAt: { gte: since } },
    select: { variantId: true, counted: true, siteStock: true, variant: { select: { size: true, color: true, product: { select: { name: true } }, costState: { select: { avgUnitCost: true } } } } },
  });
  const out = new Map<string, { variantId: string; name: string; shortCounts: number; unitsLost: number; value: number | null }>();
  for (const c of counts) {
    const short = Math.max(0, c.siteStock - c.counted);
    const e = out.get(c.variantId) ?? { variantId: c.variantId, name: [c.variant.product.name, c.variant.size, c.variant.color].filter(Boolean).join(" · "), shortCounts: 0, unitsLost: 0, value: null as number | null };
    if (short > 0) {
      e.shortCounts += 1;
      e.unitsLost += short;
      const avg = c.variant.costState?.avgUnitCost;
      if (avg != null) e.value = Math.round((e.value ?? 0) + short * Number(avg));
    }
    out.set(c.variantId, e);
  }
  return [...out.values()].filter((e) => e.unitsLost > 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.unitsLost - a.unitsLost);
}

export interface SupplierCard {
  supplierId: string;
  name: string;
  orders: number;
  medianLeadDays: number | null;
  onTimeShare: number | null;
  shortLineShare: number | null;
  priceMoves: Array<{ variantId: string; name: string; before: number; now: number; changePct: number }>;
}

export async function supplierScorecards(): Promise<SupplierCard[]> {
  const since = new Date(Date.now() - 180 * 86_400_000);
  const [orders, receiptLines] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { orderDate: { gte: since }, status: { notIn: ["DRAFT", "CANCELLED"] } },
      select: { id: true, supplierId: true, orderDate: true, expectedDate: true, supplier: { select: { displayName: true } }, lines: { select: { qtyOrdered: true, qtyReceived: true } }, receipts: { where: { status: "POSTED" }, select: { receiptDate: true }, orderBy: { receiptDate: "asc" }, take: 1 } },
    }),
    prisma.goodsReceiptLine.findMany({
      where: { qtyAccepted: { gt: 0 }, goodsReceipt: { status: "POSTED", receiptDate: { gte: since } } },
      select: { variantId: true, unitCost: true, goodsReceipt: { select: { supplierId: true, receiptDate: true } }, variant: { select: { size: true, color: true, product: { select: { name: true } } } } },
      orderBy: { goodsReceipt: { receiptDate: "desc" } },
    }),
  ]);
  const cards = new Map<string, SupplierCard & { leads: number[]; onTime: number; dated: number; lines: number; short: number }>();
  for (const o of orders) {
    const c = cards.get(o.supplierId) ?? { supplierId: o.supplierId, name: o.supplier.displayName, orders: 0, medianLeadDays: null, onTimeShare: null, shortLineShare: null, priceMoves: [], leads: [], onTime: 0, dated: 0, lines: 0, short: 0 };
    c.orders += 1;
    const first = o.receipts[0]?.receiptDate;
    if (first) {
      c.leads.push(Math.max(0, Math.round((first.getTime() - o.orderDate.getTime()) / 86_400_000)));
      if (o.expectedDate) {
        c.dated += 1;
        if (first.getTime() <= o.expectedDate.getTime()) c.onTime += 1;
      }
      for (const l of o.lines) {
        c.lines += 1;
        if (l.qtyReceived < l.qtyOrdered) c.short += 1;
      }
    }
    cards.set(o.supplierId, c);
  }
  // the last two prices of each item from each supplier
  const seen = new Map<string, number[]>();
  const names = new Map<string, string>();
  for (const l of receiptLines) {
    const key = `${l.goodsReceipt.supplierId}|${l.variantId}`;
    const prices = seen.get(key) ?? [];
    if (prices.length < 2) prices.push(Number(l.unitCost));
    seen.set(key, prices);
    names.set(l.variantId, [l.variant.product.name, l.variant.size, l.variant.color].filter(Boolean).join(" · "));
  }
  for (const [key, [now, before]] of seen) {
    if (before === undefined || before <= 0) continue;
    const changePct = Math.round(((now! - before) / before) * 1000) / 10;
    if (Math.abs(changePct) < 5) continue;
    const [supplierId, variantId] = key.split("|") as [string, string];
    const c = cards.get(supplierId);
    if (c) c.priceMoves.push({ variantId, name: names.get(variantId) ?? "", before, now: now!, changePct });
  }
  return [...cards.values()].map(({ leads, onTime, dated, lines, short, ...c }) => ({
    ...c,
    medianLeadDays: learnedLeadDays(leads),
    onTimeShare: dated ? Math.round((onTime / dated) * 100) / 100 : null,
    shortLineShare: lines ? Math.round((short / lines) * 100) / 100 : null,
    priceMoves: c.priceMoves.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 10),
  })).sort((a, b) => b.orders - a.orders);
}

/** "Haven Sleeveless Jacket – Black" → "Haven Sleeveless Jacket": products that are one colour each share a family. */
export const familyOf = (name: string) => name.split(/\s+[–—-]\s+/)[0]!.trim();

export async function sizeCurveFor(productId: string, pieces: number): Promise<{ family: string; sizes: Array<{ size: string; sold: number; share: number; pieces: number }> }> {
  const product = await prisma.product.findUniqueOrThrow({ where: { id: productId }, select: { name: true, variants: { select: { size: true } } } });
  const family = familyOf(product.name);
  const since = new Date(Date.now() - 56 * 86_400_000);
  const rows = await prisma.$queryRaw<Array<{ size: string; sold: number }>>`
    SELECT v.size, (-SUM(m.change))::int AS sold
    FROM "StockMovement" m JOIN "ProductVariant" v ON v.id = m."variantId" JOIN "Product" p ON p.id = v."productId"
    WHERE p."deletedAt" IS NULL AND (p.name = ${product.name} OR p.name LIKE ${`${family} %`}) AND m."createdAt" >= ${since}
      AND m.reason::text IN ('ORDER', 'CANCELLATION', 'RETURN')
    GROUP BY v.size`;
  const sizes = [...new Set(product.variants.map((v) => v.size))];
  const sold = Object.fromEntries(sizes.map((s) => [s, Math.max(0, Number(rows.find((r) => r.size === s)?.sold ?? 0))]));
  const total = Object.values(sold).reduce((a, b) => a + b, 0);
  const split = sizeCurve(sold, pieces);
  return { family, sizes: sizes.map((s) => ({ size: s, sold: sold[s]!, share: total ? Math.round((sold[s]! / total) * 100) / 100 : 0, pieces: split[s] ?? 0 })) };
}
