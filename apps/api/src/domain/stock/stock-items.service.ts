/**
 * The stock list (docs/STOCK_HUB.md §7, /admin/stock): every stock-tracked item from the stock hub overview, each with a
 * status that says what to do — NEEDS_FILL (sold past the shelf: bottles to fill, or goods owed), OUT (nothing to sell), LOW (lasts no longer than a delivery takes — the item's days to arrive —
 * or 10 or fewer to sell), OK, EMPTY (none left and no recent use or orders) — what it can still sell, the recipe material that limits a fill-to-order item, and for a
 * bought item (material or finished goods) how much to reorder and by when:
 *
 *   suggested = max(0, ⌈used per day × (days to arrive + days to cover)⌉ − available)
 *   order by  = today + max(0, ⌊available ÷ used per day⌋ − days to arrive)
 *
 * where a material's available stock is what owed bottles haven't already claimed. Searched and filtered here (not in the
 * browser), sorted by urgency then SKU, and paged by an opaque cursor; the status counts honour the search and group but
 * not the status, so the filter chips always show what each holds.
 */
import { addDays, sellable, stockItemsQuerySchema, type StockItemsQuery, type StockSort, type StockStatus } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { businessToday, getFinanceContext } from "../finance/finance-context";
import { financeError } from "../finance/finance-values";
import { UNLIMITED_UNITS } from "./fill-capacity.service";
import { getItemSettings, type ItemSettings } from "./item-settings.service";
import { imagesFor } from "./stock-images";
import { searchScore, searchWords } from "./stock-search";
import { stockHub, type StockHubGroupKey, type StockHubItem } from "./stock-hub.service";

/**
 * The four figures of a size (owner 2026-12-02): what is on the shelf, how much of it is kept for orders not yet sent,
 * what is free to sell, and what was sold past the shelf and is owed to customers. None is ever negative — a size sold
 * past its shelf shows an empty shelf and the rest owed, never "−3 on the shelf". `stock` is what is free (or owed when
 * below zero); `reserved` the units on orders not yet with the courier.
 */
export function stockFigures(i: { stock: number; reserved: number }) {
  return { onShelf: Math.max(0, i.stock + i.reserved), forOrders: i.reserved, freeToSell: Math.max(0, i.stock), owed: Math.max(0, -i.stock) };
}
export type StockFigures = ReturnType<typeof stockFigures>;

/**
 * Running low = what is left won't last until a new delivery would arrive (the item's days to arrive, from its settings).
 * One fixed 10-day rule called most of a buy-every-few-days shop low; each item now goes by its own supplier. A
 * fill-to-order size keeps its own rule (bottles filled + what the materials can still make).
 */
export function lowByLeadTime(i: { daysLeft: number | null; group: StockHubGroupKey; low: boolean }, s: { leadTimeDays: number }): boolean {
  if (i.group === "FILL_TO_ORDER") return i.low;
  return i.daysLeft !== null && i.daysLeft <= s.leadTimeDays;
}

/** The everyday list leaves out sizes with none in stock and no use; the "None in stock" filter shows them. */
export const shownByDefault = (status: StockStatus) => status !== "EMPTY";

export interface StockListItem extends StockHubItem {
  group: StockHubGroupKey;
  /** A short name for lists: the product, plus the size / colour only where the product name doesn't already say it. */
  label: string;
  status: StockStatus;
  /** What the shop can still sell: filled + makeable for a fill-to-order item, the shelf otherwise; null = unlimited. */
  canSell: number | null;
  limitedBy: { variantId: string; name: string } | null;
  reorder: { suggested: number; orderBy: string } | null;
  settings: ItemSettings;
  figures: StockFigures;
  /** What the pieces are worth at cost: the books' value once costing is live, else the shelf at the catalog cost price. */
  worth: number | null;
  /** The last day it was counted (a recorded count, or a count session made final); null = never. */
  lastCountedOn: string | null;
  /** In a count that isn't final yet: what was counted so far, so the page can show it beside the books. */
  counting: { sessionId: string; name: string; good: number } | null;
  /** The size's picture, else the product's first (stock-images.ts); null when it has none. */
  imageUrl: string | null;
}

type Classifiable = Pick<StockHubItem, "stock" | "makeable" | "low" | "usedPerDay" | "reserved"> & { policy: { owed: number; policy: string } | null };

const BLANK = new Set(["", "-", "standard", "default"]);
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");
const spaced = (s: string) => s.replace(/^(\d+(?:\.\d+)?)\s*(ml|g|kg|l)$/i, "$1 $2");

/** "Premium Pakistani Cap - Black A" + 2XL / Black → "Premium Pakistani Cap - Black A — 2XL"; "Empty attar bottle 6 ml" + 6ml
 * → "Empty attar bottle 6 ml". A material is named by its product alone. */
export function itemLabel(i: { productName: string; size: string | null; color: string | null }, group?: StockHubGroupKey): string {
  if (group === "MATERIAL") return i.productName;
  const name = squash(i.productName);
  const parts = [i.size, i.color].map((p) => p?.trim() ?? "").filter((p) => !BLANK.has(p.toLowerCase()) && !name.includes(squash(p)));
  return parts.length ? `${i.productName} — ${parts.map(spaced).join(" / ")}` : i.productName;
}

export function canSellOf(i: Pick<StockHubItem, "stock" | "makeable">): number | null {
  if (i.makeable === null) return Math.max(0, i.stock);
  if (i.makeable >= UNLIMITED_UNITS) return null;
  return sellable(i.stock, i.makeable);
}

export function classify(i: Classifiable): StockStatus {
  if ((i.policy?.owed ?? 0) > 0) return "NEEDS_FILL";
  const can = canSellOf(i);
  // none left and nobody wants it: a size that isn't stocked any more is not an emergency
  if (can === 0) return (i.usedPerDay ?? 0) > 0 || i.reserved > 0 ? "OUT" : "EMPTY";
  if (i.low && can !== null) return "LOW";
  return "OK";
}

/** An item that would be OK is LOW once at or below its own reorder point (docs/MATERIALS_PURCHASING.md §1). */
export function belowReorderPoint(status: StockStatus, available: number, reorderPoint: number | null | undefined): StockStatus {
  return status === "OK" && reorderPoint != null && available <= reorderPoint ? "LOW" : status;
}

export function suggestReorder(i: { usedPerDay: number | null; available: number; leadTimeDays: number; coverDays: number; today: string; reorderPoint?: number | null; safetyStock?: number | null }): { suggested: number; orderBy: string } | null {
  const safety = i.safetyStock ?? 0;
  // docs/MATERIALS_PURCHASING.md §1: at or below the item's own reorder point it is to buy today, used lately or not
  const atPoint = i.reorderPoint != null && i.available <= i.reorderPoint;
  if (!i.usedPerDay || i.usedPerDay <= 0) {
    if (!atPoint) return null;
    return { suggested: Math.max(1, i.reorderPoint! + safety - i.available), orderBy: i.today };
  }
  // owed bottles may already claim more than is on the shelf (available < 0): that shortfall is part of what to buy
  const suggested = Math.max(0, Math.ceil(i.usedPerDay * (i.leadTimeDays + i.coverDays) + safety - 1e-9 - i.available));
  const lasts = Math.floor(Math.max(0, i.available - safety) / i.usedPerDay);
  return { suggested, orderBy: atPoint ? i.today : addDays(i.today, Math.max(0, lasts - i.leadTimeDays)) };
}

const STATUS_ORDER: Record<StockStatus, number> = { NEEDS_FILL: 0, OUT: 1, LOW: 2, OK: 3, EMPTY: 4 };
const pad = (n: number) => String(Math.max(0, Math.min(999_999, Math.round(n)))).padStart(6, "0");

/** A sort key: NEEDS_FILL most owed first, OUT, LOW fewest days first, OK by name — then SKU, so the order is total. */
export function rankOf(r: { status: StockStatus; owed: number; daysLeft: number | null; name: string; sku: string }): string {
  const second = r.status === "NEEDS_FILL" ? pad(999_999 - r.owed) : r.status === "LOW" ? pad(r.daysLeft ?? 999_998) : r.name.toLowerCase();
  return `${STATUS_ORDER[r.status]}|${second}|${r.sku}`;
}

interface RecipeLine { materialVariantId: string; qtyPerUnit: number; wastagePct: number }
const needOf = (l: RecipeLine) => l.qtyPerUnit * (1 + l.wastagePct / 100);

/** The recipe material that makes the fewest units from what is in stock (first such line on a tie); null without one. */
export function limitingMaterial(lines: RecipeLine[], materialStock: Map<string, number>): string | null {
  let best: { id: string; units: number } | null = null;
  for (const l of lines) {
    const need = needOf(l);
    if (need <= 0) continue;
    const units = Math.floor(Math.max(0, materialStock.get(l.materialVariantId) ?? 0) / need);
    if (!best || units < best.units) best = { id: l.materialVariantId, units };
  }
  return best?.id ?? null;
}

/** Approved recipe lines (supplied by the business) per fill-to-order variant. */
async function recipesByVariant(): Promise<Map<string, RecipeLine[]>> {
  const products = await prisma.product.findMany({
    where: { fillToOrder: true, deletedAt: null },
    select: {
      variants: { select: { id: true } },
      billsOfMaterials: { where: { status: "APPROVED" }, orderBy: { version: "desc" }, take: 1, select: { lines: { where: { suppliedBy: "BUSINESS" }, select: { finishedVariantId: true, materialVariantId: true, qtyPerUnit: true, wastagePct: true } } } },
    },
  });
  const out = new Map<string, RecipeLine[]>();
  for (const p of products) {
    for (const v of p.variants) {
      const lines = (p.billsOfMaterials[0]?.lines ?? []).filter((l) => !l.finishedVariantId || l.finishedVariantId === v.id);
      out.set(v.id, lines.map((l) => ({ materialVariantId: l.materialVariantId, qtyPerUnit: Number(l.qtyPerUnit), wastagePct: Number(l.wastagePct) })));
    }
  }
  return out;
}

const encodeCursor = (offset: number) => Buffer.from(JSON.stringify({ o: offset })).toString("base64url");
function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const o = (JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { o?: unknown }).o;
    if (typeof o === "number" && Number.isInteger(o) && o >= 0) return o;
  } catch { /* fall through */ }
  throw financeError(400, "STOCK_CURSOR_INVALID", "This page link is no longer valid — reload the list");
}

type AllStock = { items: StockListItem[]; today: string; hub: Awaited<ReturnType<typeof stockHub>>; claimed: Map<string, number> };

/** Paging, typing a search and the filter chips re-read the same list: it is kept while nothing it rests on has moved —
 * stock movements, orders, products, sizes, recipes and settings — and for at most MEMO_MS (the day rolls over). */
const MEMO_MS = 30_000;
const memo = new Map<string, { version: string; at: number; value: Promise<AllStock> }>();
async function versionOf(): Promise<string> {
  // stock and orders move the figures; products and variants (selling rule, fill to order, new sizes), recipes and
  // settings change what they mean
  const [moved, orders, settings, products, variants, recipes, countLines] = await Promise.all([
    prisma.stockMovement.aggregate({ _max: { createdAt: true }, _count: { _all: true } }),
    prisma.order.aggregate({ _max: { updatedAt: true } }),
    prisma.stockItemSetting.aggregate({ _max: { updatedAt: true } }),
    prisma.product.aggregate({ _max: { updatedAt: true } }),
    prisma.productVariant.aggregate({ _max: { updatedAt: true } }),
    prisma.billOfMaterials.aggregate({ _max: { updatedAt: true } }),
    prisma.stockCountSessionLine.aggregate({ _max: { updatedAt: true }, _count: { _all: true } }),
  ]);
  return [moved._max.createdAt, moved._count._all, orders._max.updatedAt, settings._max.updatedAt, products._max.updatedAt, variants._max.updatedAt, recipes._max.updatedAt, countLines._max.updatedAt, countLines._count._all]
    .map((x) => (x instanceof Date ? x.getTime() : x))
    .join("|");
}

/** Every item, classified and sorted — the list's source and what Today summarises. */
export async function allStockItems(viewer: { canSeeCost: boolean }): Promise<AllStock> {
  const key = viewer.canSeeCost ? "cost" : "plain";
  const version = await versionOf();
  const hit = memo.get(key);
  if (hit && hit.version === version && Date.now() - hit.at < MEMO_MS) return hit.value;
  const value = computeStockItems(viewer);
  memo.set(key, { version, at: Date.now(), value });
  value.catch(() => memo.delete(key));
  return value;
}

async function computeStockItems(viewer: { canSeeCost: boolean }): Promise<AllStock> {
  const [hub, recipes, { business }] = await Promise.all([stockHub(viewer), recipesByVariant(), getFinanceContext()]);
  const today = businessToday(business);
  const flat = hub.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.key })));
  const ids = flat.map((i) => i.variantId);
  const [settings, images, counts, open] = await Promise.all([
    getItemSettings(ids),
    imagesFor(ids),
    prisma.stockCount.groupBy({ by: ["variantId"], where: { variantId: { in: ids } }, _max: { countDate: true } }),
    // a count still open (draft): what has been counted so far, so the page shows it beside the books
    prisma.stockCountSessionLine.findMany({
      where: { variantId: { in: ids }, counted: true, session: { status: { in: ["DRAFT", "FINALIZING"] }, kind: { not: "RECEIPT" } } },
      select: { variantId: true, good: true, session: { select: { id: true, name: true } } },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  const lastCounted = new Map(counts.map((c) => [c.variantId, c._max.countDate ? c._max.countDate.toISOString().slice(0, 10) : null]));
  const counting = new Map<string, { sessionId: string; name: string; good: number }>();
  for (const l of open) if (!counting.has(l.variantId)) counting.set(l.variantId, { sessionId: l.session.id, name: l.session.name, good: l.good });
  const byId = new Map(flat.map((i) => [i.variantId, i]));
  const materialStock = new Map(flat.filter((i) => i.group === "MATERIAL").map((i) => [i.variantId, i.stock]));
  // what owed bottles will take from each material when they are filled
  const claimed = new Map<string, number>();
  for (const i of flat) {
    const owed = i.policy?.owed ?? 0;
    if (!owed) continue;
    for (const l of recipes.get(i.variantId) ?? []) claimed.set(l.materialVariantId, (claimed.get(l.materialVariantId) ?? 0) + owed * needOf(l));
  }
  const items = flat.map((i): StockListItem => {
    const s = settings.get(i.variantId)!;
    const own = { ...i, low: lowByLeadTime(i, s) };
    const limit = i.group === "FILL_TO_ORDER" ? limitingMaterial(recipes.get(i.variantId) ?? [], materialStock) : null;
    const available = i.group === "MATERIAL" ? Math.floor(i.stock - (claimed.get(i.variantId) ?? 0)) : i.stock;
    return {
      ...own,
      label: itemLabel(i, i.group),
      status: belowReorderPoint(classify(own), available, s.reorderPoint),
      figures: stockFigures(i),
      worth: hub.costingActive ? i.value : i.costPrice !== null ? Math.round(stockFigures(i).onShelf * i.costPrice * 100) / 100 : null,
      lastCountedOn: lastCounted.get(i.variantId) ?? null,
      counting: counting.get(i.variantId) ?? null,
      canSell: canSellOf(i),
      limitedBy: limit ? { variantId: limit, name: byId.get(limit)?.productName ?? "" } : null,
      // owed to customers with no recent use to go by: at least what is owed, today
      reorder: i.group === "FILL_TO_ORDER" ? null : suggestReorder({ usedPerDay: i.usedPerDay, available, leadTimeDays: s.leadTimeDays, coverDays: s.coverDays, today, reorderPoint: s.reorderPoint, safetyStock: s.safetyStock }) ?? (i.stock < 0 ? { suggested: -i.stock, orderBy: today } : null),
      settings: s,
      imageUrl: images.get(i.variantId) ?? null,
    };
  });
  items.sort((a, b) => {
    const x = rankOf({ ...a, owed: a.policy?.owed ?? 0 });
    const y = rankOf({ ...b, owed: b.policy?.owed ?? 0 });
    return x < y ? -1 : x > y ? 1 : 0;
  });
  return { items, today, hub, claimed };
}

/** Bought/finished stock sitting on the shelf with zero usage in the last 30 days and no unshipped order demand. */
export function isIdleStock(i: Pick<StockListItem, "group" | "stock" | "usedPerDay" | "reserved">): boolean {
  return i.group !== "FILL_TO_ORDER" && i.stock > 0 && (i.usedPerDay ?? 0) <= 0 && i.reserved === 0;
}

/** Deterministic comparator for server-side sorting across cursor pages. */
export function compareStockItems(
  a: Pick<StockListItem, "status" | "policy" | "daysLeft" | "name" | "label" | "sku" | "worth" | "usedPerDay" | "stock">,
  b: Pick<StockListItem, "status" | "policy" | "daysLeft" | "name" | "label" | "sku" | "worth" | "usedPerDay" | "stock">,
  sort: StockSort,
  canSeeCost: boolean,
): number {
  const tie = () => {
    const x = rankOf({ status: a.status, owed: a.policy?.owed ?? 0, daysLeft: a.daysLeft, name: a.name, sku: a.sku });
    const y = rankOf({ status: b.status, owed: b.policy?.owed ?? 0, daysLeft: b.daysLeft, name: b.name, sku: b.sku });
    return x < y ? -1 : x > y ? 1 : 0;
  };
  if (sort === "urgency") return tie();
  if (sort === "days_asc") {
    const da = a.daysLeft ?? Number.POSITIVE_INFINITY;
    const db = b.daysLeft ?? Number.POSITIVE_INFINITY;
    return da !== db ? da - db : tie();
  }
  if (sort === "value_desc") {
    if (!canSeeCost) return tie();
    const va = a.worth ?? -1;
    const vb = b.worth ?? -1;
    return vb !== va ? vb - va : tie();
  }
  if (sort === "pace_desc") {
    const pa = a.usedPerDay ?? -1;
    const pb = b.usedPerDay ?? -1;
    return pb !== pa ? pb - pa : tie();
  }
  if (sort === "stock_asc") {
    const sa = Math.max(0, a.stock);
    const sb = Math.max(0, b.stock);
    return sa !== sb ? sa - sb : tie();
  }
  if (sort === "name_asc") {
    const cmp = a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
    return cmp !== 0 ? cmp : tie();
  }
  return tie();
}

export async function listStockItems(raw: StockItemsQuery, viewer: { canSeeCost: boolean }) {
  const query = stockItemsQuerySchema.parse(raw);
  const offset = decodeCursor(query.cursor);
  const { items } = await allStockItems(viewer);
  // forgiving search (stock-search.ts): every word must match, typos allowed; the closest matches come first, ties keep
  // the urgency order
  const inGroup = items.filter((i) => !query.group || i.group === query.group);
  const scoped = query.q
    ? inGroup
        .map((i, at) => ({ i, at, score: searchScore(query.q!, searchWords(i)) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.at - b.at)
        .map((x) => x.i)
    : inGroup;
  const counts: Record<StockStatus | "ALL", number> = { ALL: 0, NEEDS_FILL: 0, OUT: 0, LOW: 0, OK: 0, EMPTY: 0 };
  let idleCount = 0;
  for (const i of scoped) {
    counts[i.status]++;
    if (shownByDefault(i.status)) counts.ALL++;
    if (isIdleStock(i)) idleCount++;
  }
  // "All" is the everyday list; a search still finds an empty size, and its own filter lists them all
  let filtered = query.status ? scoped.filter((i) => i.status === query.status) : query.q ? scoped : scoped.filter((i) => shownByDefault(i.status));
  if (query.idle) filtered = filtered.filter(isIdleStock);
  if (query.sort && query.sort !== "urgency") {
    filtered = [...filtered].sort((a, b) => compareStockItems(a, b, query.sort!, viewer.canSeeCost));
  }
  const page = filtered.slice(offset, offset + query.limit);
  const next = offset + page.length;
  return { items: page, counts, idleCount, nextCursor: next < filtered.length ? encodeCursor(next) : null };
}
