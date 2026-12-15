import { z } from "zod";
import { STOCK_COUNT_REASONS, type StockCountReason } from "./stock";
import type { GoodsInInfo } from "./goods-in";

/**
 * Stock count sessions (apps/api domain/stock/count-session.service.ts): a count done over time on a phone — +1 / −1 taps
 * or a typed number per item, kept as a DRAFT anyone may continue, then made FINAL by the owner or a manager, which books
 * the differences through the stock hub count. A CORRECTION re-counts the items of a final session.
 */

/** RECEIPT = goods in (a supplier's delivery counted in, schemas/goods-in.ts) — listed and finished on its own page. */
export const COUNT_SESSION_KINDS = ["FULL", "CYCLE", "CUSTOM", "CORRECTION", "RECEIPT"] as const;
export type CountSessionKind = (typeof COUNT_SESSION_KINDS)[number];
export type CountSessionStatus = "DRAFT" | "FINAL" | "CANCELLED";

export const COUNT_SESSION_KIND_LABELS: Readonly<Record<CountSessionKind, string>> = {
  FULL: "Full count",
  CYCLE: "Cycle count",
  CUSTOM: "Chosen items",
  CORRECTION: "Correction",
  RECEIPT: "Goods in",
};

/** Cycle count classes: A (fast or valuable) weekly, B monthly, C every three months (owner 2026-12-02). */
export const CYCLE_CLASS_DAYS = { A: 7, B: 30, C: 90 } as const;
export type CycleClass = keyof typeof CYCLE_CLASS_DAYS;

/** A cycle count takes at most this many items a day (A first), so the first weeks — when nothing was ever counted — stay a
 * short daily round instead of one huge count. */
export const CYCLE_DAILY_MAX = 40;

/** Ask "count again?" when a line is this far from what the books expect (owner 2026-12-02): 5 units or 10 %. */
export function needsRecount(counted: number, expected: number): boolean {
  const diff = Math.abs(counted - expected);
  return diff >= 5 || (expected > 0 && diff / expected >= 0.1 && diff > 0) || (expected === 0 && counted > 0 && counted >= 5);
}

const id = z.string().min(1).max(64);

export const createCountSessionSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    kind: z.enum(["FULL", "CYCLE", "CUSTOM"]),
    /** CUSTOM: the items to count (a product's id counts all its sizes). */
    variantIds: z.array(id).max(5000).optional(),
    productIds: z.array(id).max(1000).optional(),
    /** Staff count without seeing what the books expect. Default on. */
    blind: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "CUSTOM" && !v.variantIds?.length && !v.productIds?.length) ctx.addIssue({ code: "custom", path: ["variantIds"], message: "Pick the items to count" });
  });
export type CreateCountSessionInput = z.input<typeof createCountSessionSchema>;

/** Taps from a phone: each applied once by its id (a lost network resends the queue). */
export const countOpsSchema = z.object({
  ops: z
    .array(
      z
        .object({
          id: z.string().min(8).max(64),
          variantId: id,
          field: z.enum(["good", "damaged"]).default("good"),
          delta: z.number().int().min(-100_000).max(100_000).optional(),
          setTo: z.number().int().min(0).max(10_000_000).optional(),
        })
        .refine((o) => (o.delta === undefined) !== (o.setTo === undefined), "Each tap is either a change (+/−) or a typed number"),
    )
    .min(1)
    .max(200),
});
export type CountOpsInput = z.input<typeof countOpsSchema>;

export const countLineUpdateSchema = z.object({
  reason: z.enum(STOCK_COUNT_REASONS).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
  location: z.string().trim().max(60).nullable().optional(),
});
export type CountLineUpdateInput = z.input<typeof countLineUpdateSchema>;

/** Add items to a draft: single variants, whole products, or whole categories (every size on sale or in stock). */
export const countSessionAddLinesSchema = z
  .object({ variantIds: z.array(id).max(500).optional(), productIds: z.array(id).max(200).optional(), categoryIds: z.array(id).max(20).optional() })
  .refine((v) => (v.variantIds?.length ?? 0) + (v.productIds?.length ?? 0) + (v.categoryIds?.length ?? 0) > 0, "Pick something to add");
export type CountSessionAddLinesInput = z.input<typeof countSessionAddLinesSchema>;
export interface CountSessionAddLinesResult {
  /** Items newly on the count (ones already on it are not counted twice). */
  added: number;
}

/** "Add to this count": the whole shop searched while counting (GET …/count-sessions/:id/catalog?q=). */
export interface CountCatalogVariant {
  variantId: string;
  size: string;
  color: string;
  sku: string;
  /** Off sale (a hidden size) — it can still be on the shelf and be counted. */
  active: boolean;
  onCount: boolean;
  /** Every searched word is in this size's own words too ("black full xl" → the XL). */
  matches: boolean;
  /** What the books say is on the shelf; null on a blind count. */
  books: number | null;
}
export interface CountCatalogProduct {
  productId: string;
  name: string;
  categoryName: string | null;
  imageUrl: string | null;
  status: string;
  /** Stock-tracked: only these can be counted. */
  tracked: boolean;
  fillToOrder: boolean;
  variants: CountCatalogVariant[];
}
export interface CountCatalogCategory {
  categoryId: string;
  name: string;
  products: number;
  /** Sizes of the category not on this count yet. */
  notOnCount: number;
}
export interface CountCatalogResult {
  products: CountCatalogProduct[];
  categories: CountCatalogCategory[];
}
export const countSessionUnknownItemSchema = z.object({ note: z.string().trim().min(3).max(300) });
export const countSessionRenameSchema = z.object({ name: z.string().trim().min(1).max(80) });

export interface CountSessionLineView {
  variantId: string;
  productId: string;
  productName: string;
  /** The product's category, for the filter chips. */
  categoryName: string | null;
  size: string | null;
  color: string | null;
  sku: string;
  unit: string;
  /** +/− step: 1 for pieces; 10 for ml / g. */
  step: number;
  imageUrl: string | null;
  good: number;
  damaged: number;
  counted: boolean;
  countedAt: string | null;
  countedBy: string[];
  reason: StockCountReason | null;
  note: string | null;
  location: string | null;
  /** Hidden (null) for a blind counter. What should be on the shelf now (stock + parcels still on the shelf). */
  expected: number | null;
  /** good − expected at the time it was counted; null when blind or not counted yet. */
  difference: number | null;
  /** Parcels packed or waiting that are still on the shelf (count them too); null when blind. */
  onOrders: number | null;
  /** A correction: what the final it corrects booked for this item. */
  previous: number | null;
  /** Average cost a piece (or unit) — only for viewers who see costs; prices a difference in the review. */
  unitCost: number | null;
  /** Goods in: how many were asked for (null = not on the list; always null on a stock count). There `expected` is this
   * figure and `difference` is good − asked for. */
  ordered: number | null;
  /** Goods in: the price per piece (null = not priced yet; always null on a stock count). */
  price: number | null;
  /** Short in at least 2 of its last 3 counts — worth a careful look. */
  repeatShort: boolean;
  /** Changes with every tap on the line; the phone keeps whichever figure is newer. */
  version: number;
}

export interface CountSessionSummary {
  id: string;
  name: string;
  kind: CountSessionKind;
  status: CountSessionStatus;
  blind: boolean;
  lines: number;
  countedLines: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  finalizedAt: string | null;
  finalizedBy: string | null;
  correctsId: string | null;
}

export interface CountSessionResultLine {
  variantId: string;
  name: string;
  expected: number;
  counted: number;
  difference: number;
  /** BOOKED (stock changed), NONE (matched), WAITING (a loss waits for the owner's approval). */
  outcome: "BOOKED" | "NONE" | "WAITING";
}

export interface CountSessionView extends CountSessionSummary {
  /** The owner or a manager is making it final right now: taps wait. */
  finalizing: boolean;
  /** This viewer sees costs (costing.read): the review prices the differences. */
  seesCost: boolean;
  /** This viewer sees what the books expect (not blind, or allowed to finalize). */
  seesExpected: boolean;
  canFinalize: boolean;
  unknownItems: Array<{ note: string; at: string; by: string | null }>;
  linesView: CountSessionLineView[];
  /** Per product on the count: how many of its active sizes / colours are not on it yet (only products missing some). */
  otherSizes: Record<string, number>;
  result: CountSessionResultLine[] | null;
  /** Goods in only (kind RECEIPT): the supplier, who may finish it, and what Done did. */
  goodsIn: GoodsInInfo | null;
}

export interface CycleSuggestion {
  variantId: string;
  cycleClass: CycleClass;
  lastCountedAt: string | null;
  reasons: string[];
}
