import { z } from "zod";
import { financeAmountSchema } from "./finance-money";

/**
 * Goods in (apps/api domain/stock/goods-in.service.ts): a supplier's delivery received by counting it, on the same screen
 * as a stock count. It is a count session of kind RECEIPT: the list of what was asked for (optional), the pieces counted
 * good and damaged, the price per piece. Everything stays editable until Done; Done adds the good pieces to stock and,
 * when asked, makes the supplier's bill (to pay later) — then the stickers for exactly what came are one tap away.
 */

const id = z.string().min(1).max(64);
const price = financeAmountSchema.refine((v) => v >= 0, "Not below zero");

export const createGoodsInSchema = z.object({
  supplierName: z.string().trim().min(2, "At least 2 characters").max(120),
  /** The supplier's memo or invoice number, when there is one. */
  reference: z.string().trim().max(100).optional().nullable().transform((v) => (v ? v : null)),
  /** What was asked for: these sizes with how many of each. */
  lines: z.array(z.object({ variantId: id, ordered: z.number().int().min(1).max(100_000) })).max(500).optional(),
  /** Whole products to count in (every size on sale), with nothing asked for. */
  productIds: z.array(id).max(200).optional(),
});
export type CreateGoodsInInput = z.input<typeof createGoodsInSchema>;

export const updateGoodsInSchema = z
  .object({
    supplierName: z.string().trim().min(2, "At least 2 characters").max(120).optional(),
    reference: z.string().trim().max(100).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");
export type UpdateGoodsInInput = z.input<typeof updateGoodsInSchema>;

/** Per size: how many were asked for (null = not on the list) and/or the price per piece (null = no price). */
export const goodsInLinesSchema = z.object({
  lines: z
    .array(z.object({ variantId: id, ordered: z.number().int().min(0).max(100_000).nullable().optional(), price: price.nullable().optional() }))
    .min(1)
    .max(500),
});
export type GoodsInLinesInput = z.input<typeof goodsInLinesSchema>;

export const finishGoodsInSchema = z.object({
  /** Make the supplier's bill now (to pay later, from Money › Payables). */
  bill: z.boolean().default(true),
});
export type FinishGoodsInInput = z.input<typeof finishGoodsInSchema>;

export interface GoodsInOutcomeLine {
  variantId: string;
  name: string;
  ordered: number | null;
  good: number;
  damaged: number;
  price: number | null;
}

/** What Done did — kept on the session. */
export interface GoodsInOutcome {
  /** SIMPLE: stock added as a restock (stock costing not live yet); BOOKED: a posted goods receipt. */
  mode: "SIMPLE" | "BOOKED";
  supplierName: string;
  pieces: number;
  damaged: number;
  /** good × price, in major units; null when nothing was priced. */
  value: number | null;
  receiptNumber: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  lines: GoodsInOutcomeLine[];
  doneAt: string;
  doneBy: string | null;
}

export interface GoodsInInfo {
  supplierName: string;
  reference: string | null;
  /** Stock costing is live: every good piece needs a price (it goes into stock at that cost). */
  costingLive: boolean;
  /** This viewer may press Done (purchasing.receive). */
  canFinish: boolean;
  /** This viewer may make the bill (ap.manage). */
  canBill: boolean;
  outcome: GoodsInOutcome | null;
}

export interface GoodsInSummary {
  id: string;
  name: string;
  supplierName: string;
  status: "DRAFT" | "FINAL" | "CANCELLED";
  lines: number;
  countedLines: number;
  ordered: number;
  pieces: number;
  updatedAt: string;
  createdBy: string | null;
  finalizedAt: string | null;
}

export interface GoodsInListResponse {
  drafts: GoodsInSummary[];
  recent: GoodsInSummary[];
  /** Suppliers used before, most recent first — offered when starting. */
  suppliers: string[];
}
