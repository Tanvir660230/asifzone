import { z } from "zod";
import type { OwnFieldShown } from "./own-fields";
import type { OrderStatus } from "./schemas/order";

/**
 * Warehouse picking, packing and printing (docs/WAREHOUSE_OPERATIONS.md §3). A pick list groups the selected orders'
 * units by variant so one person collects each product once; the packing sheets split them back into orders. Printing is
 * recorded (who, when, first print or reprint) and never changes stock, status, handover or money.
 */

export const PRINT_KINDS = ["PICK_LIST", "PACKING_SHEET", "COURIER_LABEL", "PRODUCT_LABEL", "MANIFEST"] as const;
export type PrintKind = (typeof PRINT_KINDS)[number];

export const PRINT_KIND_LABEL: Record<PrintKind, string> = {
  PICK_LIST: "Pick list",
  PACKING_SHEET: "Packing sheets",
  COURIER_LABEL: "Courier labels",
  PRODUCT_LABEL: "Product labels",
  MANIFEST: "Handover manifest",
};

/** One pick run is capped — a bigger batch is split, so a lost sheet costs little. */
export const PICK_LIST_MAX_ORDERS = 300;

export const pickListRequestSchema = z.object({
  orderIds: z.array(z.string().min(1)).min(1, "Select at least one order").max(PICK_LIST_MAX_ORDERS, `At most ${PICK_LIST_MAX_ORDERS} orders per pick list`),
});
export type PickListRequest = z.infer<typeof pickListRequestSchema>;

export const recordPrintRunSchema = z
  .object({
    kind: z.enum(PRINT_KINDS),
    clientRunId: z.string().min(8).max(80),
    orderIds: z.array(z.string().min(1)).max(1000).default([]),
    variants: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(500) })).max(500).default([]),
    copies: z.number().int().min(1).max(50).default(1),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.orderIds.length > 0 || v.variants.length > 0, { message: "Nothing to record — no orders or products" })
  .refine((v) => (v.kind === "PRODUCT_LABEL" ? v.variants.length > 0 : v.orderIds.length > 0), { message: "Product labels list products; every other print lists orders" });
export type RecordPrintRunInput = z.infer<typeof recordPrintRunSchema>;

export const printRunListQuerySchema = z.object({
  kind: z.enum(PRINT_KINDS).optional(),
  orderId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** Stickers from stock (print & packing phase 3): "shelf" = every piece on the shelf (pieces kept for orders not yet
 * packed included); "new" = pieces restocked or received in the last `days` that have no product sticker printed yet; "returned" = pieces that came back in the last
 * `days` and are on the shelf now — their packet was torn open, so the old sticker is gone (owner 2026-12-25). */
export const STICKER_FILL_MODES = ["shelf", "new", "returned"] as const;
export type StickerFillMode = (typeof STICKER_FILL_MODES)[number];
export const stickerFillQuerySchema = z.object({
  mode: z.enum(STICKER_FILL_MODES),
  productId: z.string().min(1).optional(),
  days: z.coerce.number().int().min(1).max(60).default(14),
});
export type StickerFillQuery = z.infer<typeof stickerFillQuerySchema>;

export const productLabelQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  categoryId: z.string().optional(),
  /** Comma-separated variant ids — the pick list's "print product labels" hands its variants over this way. */
  variantIds: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 500) : undefined)),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/** Why an order was left out of a pick list — it isn't the warehouse's to pick right now. */
export type PickSkipReason = "NOT_FOUND" | "IN_TRASH" | "NOT_CONFIRMED" | "ALREADY_LEFT" | "CLOSED";

export const PICK_SKIP_LABEL: Record<PickSkipReason, string> = {
  NOT_FOUND: "Not found",
  IN_TRASH: "In Trash",
  NOT_CONFIRMED: "Not confirmed yet",
  ALREADY_LEFT: "Already handed to the courier",
  CLOSED: "Finished or cancelled",
};

/** Statuses the warehouse picks for. SHIPPED counts only while no handover is recorded (booking marks it shipped). */
export const PICKABLE_STATUSES: readonly OrderStatus[] = ["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"];

export function pickSkipReason(o: { status: OrderStatus; deletedAt: unknown; handedOverAt: unknown }): PickSkipReason | null {
  if (o.deletedAt) return "IN_TRASH";
  if (o.status === "PENDING") return "NOT_CONFIRMED";
  if (!PICKABLE_STATUSES.includes(o.status)) return "CLOSED";
  if (o.handedOverAt) return "ALREADY_LEFT";
  return null;
}

export interface PrintedSummary {
  /** How many times each kind was printed for this order (0 = never). */
  counts: Partial<Record<PrintKind, number>>;
  lastPrintedAt: string | null;
}

export interface PickListLine {
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  barcode: string | null;
  categoryName: string | null;
  quantity: number;
  /** On hand right now (the variant's stock) — a short pick is seen before walking to the shelf. */
  stockOnHand: number | null;
  orders: Array<{ orderId: string; orderNumber: string; quantity: number }>;
}

export interface PackingSheetItem {
  orderItemId: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  barcode: string | null;
  quantity: number;
}

export interface PackingSheet {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  address: string;
  district: string | null;
  paymentMethod: string;
  codAmount: number;
  courierConsignmentId: string | null;
  trackingNumber: string | null;
  courierNote: string | null;
  /** The store's own fields set to show on the packing sheet, where filled in. */
  ownFields: OwnFieldShown[];
  createdAt: string;
  totalUnits: number;
  items: PackingSheetItem[];
  printed: PrintedSummary;
}

export interface PickListResponse {
  generatedAt: string;
  lines: PickListLine[];
  sheets: PackingSheet[];
  skipped: Array<{ orderId: string; orderNumber: string | null; reason: PickSkipReason }>;
  totals: { orders: number; units: number; products: number };
}

export interface ProductLabelVariant {
  variantId: string;
  productId: string;
  productName: string;
  categoryName: string | null;
  sku: string;
  barcode: string | null;
  size: string;
  color: string;
  price: number | null;
  /** What a scanner reads off this label: the variant's own barcode, else its SKU. */
  code: string;
  /** The product's sticker name and tag (Product › Sticker); null = not set. */
  labelName: string | null;
  labelTag: string | null;
  colorHex: string | null;
  /** The variant's place among its product's sizes, so a supplier list sorts M, L, XL… */
  sortOrder: number;
}

/** Supplier lists for product stickers (docs/WAREHOUSE_OPERATIONS.md §3). Labels only: no stock or money effect. */
export const labelBatchLineSchema = z.object({
  variantId: z.string().min(1),
  qtyOrdered: z.number().int().min(0).max(5000),
  /** Null: not counted in yet — stickers use the ordered quantity. */
  qtyReceived: z.number().int().min(0).max(5000).nullable(),
});
export const labelBatchSchema = z.object({
  name: z.string().trim().min(1, "Give the list a name").max(80),
  supplier: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(80).nullable().optional()),
  notes: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(500).nullable().optional()),
  lines: z
    .array(labelBatchLineSchema)
    .max(1000)
    .refine((ls) => new Set(ls.map((l) => l.variantId)).size === ls.length, "A product size appears twice"),
});
export type LabelBatchInput = z.infer<typeof labelBatchSchema>;

export interface LabelBatchLineView {
  variantId: string;
  qtyOrdered: number;
  qtyReceived: number | null;
  variant: ProductLabelVariant;
}
export interface LabelBatchSummary {
  id: string;
  name: string;
  supplier: string | null;
  createdAt: string;
  updatedAt: string;
  /** Pieces ordered, and pieces that will print (received where counted, else ordered). */
  ordered: number;
  toPrint: number;
  received: boolean;
}
export interface LabelBatchView extends LabelBatchSummary {
  notes: string | null;
  lines: LabelBatchLineView[];
}

/** Stickers a supplier-list line prints: what arrived once it is counted, else what was ordered. */
export function labelBatchPrintQty(line: { qtyOrdered: number; qtyReceived: number | null }): number {
  return line.qtyReceived ?? line.qtyOrdered;
}

export interface PrintRunView {
  id: string;
  kind: PrintKind;
  adminName: string | null;
  orderCount: number;
  unitCount: number;
  copies: number;
  reprint: boolean;
  reason: string | null;
  createdAt: string;
  /** Order ids (or variant ids for product labels) this run covered, and which of them were reprints. */
  items: Array<{ orderId: string | null; variantId: string | null; quantity: number; reprint: boolean }>;
}

export interface StickerFillLine {
  variant: ProductLabelVariant;
  quantity: number;
}

/**
 * Print readiness (docs/WAREHOUSE_OPERATIONS.md §3.5): before labels are printed, whether each order's pieces are on the
 * shelf. Derived on read, never stored, never a sold-out mark — stock 0 only means "not here yet" (the supplier may still
 * bring it). READY prints now; SHORT waits for stock; UNCONFIRMED (still PENDING) and HELD (hold not over) are checked first.
 */
export const PRINT_READINESS = ["READY", "SHORT", "UNCONFIRMED", "HELD"] as const;
export type PrintReadinessState = (typeof PRINT_READINESS)[number];

export interface PrintMissingLine {
  orderItemId: string;
  variantId: string;
  product: string;
  color: string;
  size: string;
  /** Units this order still needs of the line. */
  want: number;
  /** Of those, how many the shelf covers after the orders ahead of this one. */
  have: number;
}

export interface OrderPrintReadiness {
  state: PrintReadinessState;
  /** Lines the shelf does not fully cover (empty when every piece is there). Filled for HELD and UNCONFIRMED too. */
  missing: PrintMissingLine[];
}

export interface PrintShortage {
  variantId: string;
  product: string;
  color: string;
  size: string;
  /** Pieces short across the asked orders. */
  short: number;
  orders: number;
}

export interface PrintReadinessResponse {
  orders: Record<string, OrderPrintReadiness>;
  shortages: PrintShortage[];
}

/**
 * Tonight (docs/WAREHOUSE_OPERATIONS.md §3.6): the evening's packing on one screen — goods in, print, pack, hand over. A
 * work night starts at noon (store time) so packing past midnight is still "tonight". Read-only.
 */
export interface TonightOrderItem {
  product: string;
  color: string;
  size: string;
  quantity: number;
}

export interface TonightOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  status: OrderStatus;
  /** When its courier label was first printed (null = never). */
  printedAt: string | null;
  /** Booked with the courier (a parcel number on the label). */
  booked: boolean;
  items: TonightOrderItem[];
  /** Pieces not on the shelf (empty when every piece is there). */
  missing: PrintMissingLine[];
}

export interface TonightResponse {
  generatedAt: string;
  /** Start of this work night (noon, store time). */
  since: string;
  /** The last goods taken into stock (bought / received / imported), and how many pieces came in that delivery. */
  lastStockIn: { at: string; pieces: number } | null;
  /** Every piece here, label not printed yet — print these. */
  toPrint: TonightOrder[];
  /** Label printed before, every piece here, not packed yet — find the label and pack. */
  printedToPack: TonightOrder[];
  /** A piece isn't on the shelf (label printed or not). */
  waiting: TonightOrder[];
  shortages: PrintShortage[];
  packedTonight: number;
  /** Packed, not given to the courier yet. */
  toHandOver: number;
  handedOverTonight: number;
}
