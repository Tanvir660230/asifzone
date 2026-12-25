import { z } from "zod";
import type { OrderStatus } from "./schemas/order";
import { isBdMobileLocal, normalizeBdPhone } from "./country/bd";

/**
 * Dispatch and return scanning (Order Operations plan, phase 4). A scan records a physical fact only — the parcel was
 * handed to the courier, or it physically came back — never stock, money or the order's status. Courier booking, physical
 * handover, the courier's "returned" report, physical receipt and inspection (the only step that restocks) stay separate.
 *
 * Codes the resolver knows: our own label's barcode (Order.trackingNumber), the courier consignment id, our order number,
 * and a URL / QR payload carrying one of them. Anything else (e.g. a courier sticker code nobody has confirmed yet — M6)
 * is logged as unknown and does nothing.
 */

export const PARCEL_SCAN_KINDS = ["DISPATCH", "RETURN"] as const;
export type ParcelScanKind = (typeof PARCEL_SCAN_KINDS)[number];

export const PARCEL_SCAN_RESULTS = ["ACCEPTED", "DUPLICATE", "ALREADY_PROCESSED", "INVALID", "INELIGIBLE"] as const;
export type ParcelScanResult = (typeof PARCEL_SCAN_RESULTS)[number];

export const PARCEL_SCAN_RESULT_LABELS: Record<ParcelScanResult, string> = {
  ACCEPTED: "Added",
  DUPLICATE: "Already in this batch",
  ALREADY_PROCESSED: "Already done",
  INVALID: "Unknown code",
  INELIGIBLE: "Can't be scanned",
};

/** A scanner wedge can add stray whitespace / control characters; codes compare case-insensitively. */
export function normalizeScanCode(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
}

/**
 * Steadfast's own label and return-slip barcode: dashed digit groups ending in the zero-padded consignment id —
 * `003-0102-001-00311971298` (return slip) or `002-0356-001-00311971298` (the parcel label) both name consignment
 * 311971298. Seen on real parcels, 2026-10-31. Returns the consignment id, or null for any other code.
 */
export function steadfastSlipConsignment(raw: string): string | null {
  const m = /^\d+(?:-\d+){2,}-0*(\d{6,})$/.exec(normalizeScanCode(raw));
  return m ? m[1]! : null;
}

/**
 * The tokens a scanned code may name an order by, in the order they are tried: the code itself, then — for a URL or a
 * QR payload — its path segments and query values (e.g. https://shop/track?order=ORD-… or …/t/AZT123); for a Steadfast
 * label or return slip, the consignment id it ends in.
 */
export function scanCodeCandidates(raw: string): string[] {
  const code = normalizeScanCode(raw);
  if (!code) return [];
  const out = new Set<string>([code]);
  if (/^https?:\/\//i.test(code)) {
    // Parsed by hand (this package has no DOM / URL global): query values first, then the path from its end.
    const decode = (s: string) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, " ")).trim();
      } catch {
        return s.trim();
      }
    };
    const [beforeHash] = code.split("#");
    const [base, query = ""] = beforeHash!.split("?");
    for (const pair of query.split("&")) {
      const value = decode(pair.slice(pair.indexOf("=") + 1));
      if (pair.includes("=") && value) out.add(value);
    }
    const path = base!.replace(/^https?:\/\/[^/]+/i, "");
    for (const seg of path.split("/").map(decode).filter(Boolean).reverse()) out.add(seg);
  }
  const slip = steadfastSlipConsignment(code);
  if (slip) out.add(slip);
  return [...out].filter((c) => c.length >= 3 && c.length <= 120);
}

/** How a scanned code named its order (ParcelScanEvent.resolvedBy) — shown to the operator, so a surprising match is seen. */
export const SCAN_MATCH_KINDS = ["ORDER_NUMBER", "TRACKING", "CONSIGNMENT", "STEADFAST_LINK", "STEADFAST_SLIP", "ALIAS"] as const;
export type ScanMatchKind = (typeof SCAN_MATCH_KINDS)[number];

export const SCAN_MATCH_LABELS: Record<ScanMatchKind | "PRODUCT" | "PHONE", string> = {
  ORDER_NUMBER: "Order number",
  TRACKING: "Our label barcode",
  CONSIGNMENT: "Consignment id",
  STEADFAST_LINK: "Steadfast QR",
  STEADFAST_SLIP: "Steadfast slip barcode",
  ALIAS: "Code linked by hand",
  PRODUCT: "Product barcode / SKU",
  PHONE: "Customer phone",
};

/** A phone number as scanned or typed (01XXXXXXXXX, +8801…, 8801…), or null when the code is not one. */
export function scannedPhone(raw: string): string | null {
  const code = normalizeScanCode(raw);
  // Only digits, spaces, dashes and a leading + — a barcode with letters is never read as a phone.
  if (!/^\+?[\d\s-]{10,17}$/.test(code)) return null;
  const local = normalizeBdPhone(code);
  return isBdMobileLocal(local) ? local : null;
}

// ─── The scanner page (Order Operations, "Receive and inspect") ────────────────────────────────────────────────────────

/** What a code is, for the scanner page: one parcel, several possible parcels (a product or a phone number matched more
 * than one order — the operator picks, never the first), or nothing. Resolving changes nothing. */
export type ParcelResolveKind = "ORDER" | "CANDIDATES" | "UNKNOWN";

export interface ParcelCandidate {
  orderId: string;
  orderNumber: string;
  customerName: string;
  area: string;
  status: OrderStatus;
  total: number;
  createdAt: string;
  consignmentId: string | null;
}

export interface ParcelResolveResult {
  kind: ParcelResolveKind;
  code: string;
  matchedBy: ScanMatchKind | "PRODUCT" | "PHONE" | null;
  orderId: string | null;
  candidates: ParcelCandidate[];
  /** The product the code named (a SKU or product barcode). */
  product: { sku: string; name: string; size: string; color: string } | null;
  message: string;
}

export const resolveParcelCodeSchema = z.object({ code: z.string().min(1).max(500), mode: z.enum(PARCEL_SCAN_KINDS) });

/** Pack scan (POST /api/orders/pack-scan): a label scanned at the packing table marks its order Packed. */
export const packScanSchema = z.object({
  code: z.string().trim().min(1).max(500),
  /** Two-scan pack (print & packing phase 4): the product stickers scanned for this parcel. Given, the order is packed
   * only when they are exactly its items (each a variant's barcode or SKU, one per piece). */
  items: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
});
export type PackScanInput = z.infer<typeof packScanSchema>;
export interface PackScanResponse {
  result: ParcelScanResult;
  message: string;
  orderId?: string;
  orderNumber?: string;
  customerName?: string;
  /** ACCEPTED: the status it was packed from — the Undo target. */
  previousStatus?: "CONFIRMED" | "PROCESSING";
  /** Two-scan pack: the scanned stickers were not the order's items — nothing was packed. */
  mismatch?: { missing: PackItemLine[]; extra: PackExtraLine[] };
}

/** One line of what a parcel should hold, with every code its sticker may carry. */
export interface PackItemLine {
  variantId: string;
  productName: string;
  size: string | null;
  color: string | null;
  quantity: number;
  /** The variant's barcode and SKU as stored (match them case-insensitively). */
  codes: string[];
}
/** A scanned sticker that is not in the order (variantId null when no product has the code). */
export interface PackExtraLine {
  code: string;
  variantId: string | null;
  name: string | null;
  quantity: number;
}
/** Two-scan pack, first step: the label's order and what to put in it — nothing changes. */
export interface PackCheckResponse {
  ok: boolean;
  message: string;
  orderId?: string;
  orderNumber?: string;
  customerName?: string;
  items?: PackItemLine[];
  /** The order is packed or already sent: this label was used before — a second copy of it must not go on a packet. */
  alreadyPacked?: boolean;
}

/** "Send this instead" at the packing table: one piece of the order swapped for the one in hand, at the same total. */
export const packSwapSchema = z.object({
  fromVariantId: z.string().min(1),
  /** The sticker scanned on the piece in hand (barcode or SKU). */
  toCode: z.string().trim().min(1).max(200),
  reason: z.string().trim().max(300).optional(),
});
export type PackSwapInput = z.infer<typeof packSwapSchema>;

/** Where a parcel stands, in the words the scanner shows (one badge). */
export const PARCEL_STATES = [
  "READY_FOR_DISPATCH",
  "ALREADY_DISPATCHED",
  "NOT_BOOKED",
  "NOT_CONFIRMED",
  "CANCELLED",
  "DELIVERED",
  "PARTIALLY_DELIVERED",
  "RETURNED",
  "IN_TRASH",
] as const;
export type ParcelState = (typeof PARCEL_STATES)[number];

export const PARCEL_STATE_LABELS: Record<ParcelState, string> = {
  READY_FOR_DISPATCH: "Ready for dispatch",
  ALREADY_DISPATCHED: "Already dispatched",
  NOT_BOOKED: "Not booked with a courier",
  NOT_CONFIRMED: "Not confirmed yet",
  CANCELLED: "Cancelled",
  DELIVERED: "Delivered",
  PARTIALLY_DELIVERED: "Partly delivered",
  RETURNED: "Returned",
  IN_TRASH: "In Trash",
};

/**
 * What receiving this parcel will do (decided on the server from the order's status and lines):
 * - DECIDE_OUTCOME — the courier hasn't reported it back (still Shipped): the operator says whether the customer kept
 *   anything. Kept nothing → the order is cancelled (no customer SMS); kept some → partly delivered, and what they kept
 *   stays sold.
 * - RECONCILE — the courier said partly delivered and nobody has said what the customer kept: the operator does, here.
 * - INSPECT — a return already decided (cancelled after shipping, returned, reconciled): only the inspection is left.
 * - NOT_DELIVERED — the courier marked a cash-on-delivery parcel delivered, yet it is here: the customer never took it
 *   (refused at the door, or the rider cut the COD to nothing and marked it delivered). The owner or a manager
 *   (returns.reverse_sale) confirms it: the sale is reversed, what the rider collected becomes the return charge, and the
 *   units are inspected as for any return.
 * - NOTHING — nothing is waiting to come back (everything already received, or a prepaid order with no return recorded).
 */
export type ParcelReceiveMode = "DECIDE_OUTCOME" | "RECONCILE" | "INSPECT" | "NOT_DELIVERED" | "NOTHING";

export interface ParcelLineView {
  orderItemId: string;
  name: string;
  sku: string;
  size: string;
  color: string;
  /** Ordered = dispatched (one order is one parcel; there are no split shipments). */
  ordered: number;
  /** Known delivered to the customer: ordered − returned once the outcome is known, else 0. */
  delivered: number;
  /** Decided as coming back (OrderItem.returnedQuantity). */
  returned: number;
  /** Already back in stock or written off (OrderItem.restockedQuantity). */
  received: number;
  /** Units that may still physically come back — the ceiling for this receipt. */
  awaiting: number;
  /** The line's unit price on the order: when the courier collected at least this much, the customer likely kept one. */
  unitPrice: number;
}

export interface ParcelReceiptView {
  id: string;
  kind: "RECEIPT" | "CORRECTION";
  outcome: string | null;
  statusBefore: OrderStatus;
  statusAfter: OrderStatus;
  createdAt: string;
  by: string | null;
  code: string | null;
  lines: Array<{ orderItemId: string; kept?: number; good?: number; damaged?: number; missing?: number; wrong?: number; other?: number; note?: string | null; from?: string; to?: string; quantity?: number }>;
  actualCollected: number | null;
  courierCharge: number | null;
  reason: string | null;
  note: string | null;
  correctsReceiptId: string | null;
}

export interface ParcelView {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  state: ParcelState;
  customerName: string;
  customerPhone: string;
  address: string;
  paymentMethod: string;
  createdAt: string;
  courier: { consignmentId: string | null; trackingNumber: string | null; trackingLink: string | null; courierStatus: string | null; bookedAt: string | null };
  handedOver: { at: string; by: string | null } | null;
  receivedBack: { at: string; by: string | null } | null;
  inspectedAt: string | null;
  lines: ParcelLineView[];
  receive: {
    mode: ParcelReceiveMode;
    awaitingUnits: number;
    message: string;
    /** NOT_DELIVERED only: what Steadfast says the rider collected (often 0), and whether this viewer may confirm it. */
    notDelivered?: { collected: number; canConfirm: boolean };
  };
  /** Present only for staff who may see money (payments.read). */
  money: {
    expectedCod: number;
    /** What Steadfast reported the rider collected (partial delivery webhook), if it did. */
    courierReported: number | null;
    /** What Steadfast's posted payouts paid for this parcel (the real collection), if a payout names it. */
    paidOut: number | null;
    /** COD and return-charge money already recorded on the order — a second recording here is refused. */
    recorded: Array<{ id: string; amount: number; purpose: "ORDER" | "RETURN_CHARGE"; provider: string; at: string }>;
    /** The viewer holds payments.record. */
    canRecord: boolean;
    /** The viewer holds courier_costs.record (the courier charge goes on the parcel's shipment record). */
    canRecordCharge: boolean;
  } | null;
  receipts: ParcelReceiptView[];
  /** Items counted on the shelf after this parcel was scanned back: their units may already be in the count, so receiving
   * them as good would add them twice. Null when nothing was counted since (or the parcel was never scanned back). */
  countedSince: { at: string; orderItemIds: string[] } | null;
  /** Problems the customer reported (torn, stain…) still open on this order — or, for a door-swap replacement's parcel,
   * on the original order whose item comes back in it. The receiver checks these units and keeps damaged ones off the shelf. */
  reportedIssues: ParcelReportedIssue[];
  scans: Array<{ id: string; kind: ParcelScanKind; result: ParcelScanResult; code: string; at: string; by: string | null }>;
  /** Echoed back on receive: the receipt is refused (409 PARCEL_CHANGED) if the parcel changed since this view. */
  version: string;
}

export interface ParcelReportedIssue {
  id: string;
  kindLabel: string;
  note: string;
  /** "Haven Sleeveless Jacket — L / Black"; null = the whole parcel. */
  itemLabel: string | null;
  channel: string;
  reportedByName: string | null;
  at: string;
  /** The order it was reported on (the original order, for a door-swap parcel). */
  orderNumber: string;
}

export const PARCEL_MONEY_REASONS = ["PARTIAL_DELIVERY", "CUSTOMER_REFUSED", "COURIER_CHARGE_ONLY", "COD_ADJUSTMENT", "OTHER"] as const;
export type ParcelMoneyReason = (typeof PARCEL_MONEY_REASONS)[number];
export const PARCEL_MONEY_REASON_LABELS: Record<ParcelMoneyReason, string> = {
  PARTIAL_DELIVERY: "Partial delivery",
  CUSTOMER_REFUSED: "Customer refused",
  COURIER_CHARGE_ONLY: "Courier charge only",
  COD_ADJUSTMENT: "COD adjustment",
  OTHER: "Other",
};

const units = z.number().int().min(0).max(10_000);
const amount = z.number().min(0).max(10_000_000);

/** One of our items that came back in place of an ordered unit (owner D2), identified on the scanner by its sticker or a
 * search. Sellable: it comes into stock (with no value of its own — held for the books like a count gain). Damaged: only
 * recorded. The ordered unit it replaced stays waiting: it is with the customer. */
export const cameInsteadSchema = z.object({
  variantId: z.string().min(1),
  quantity: z.number().int().min(1).max(10_000),
  damaged: z.boolean().default(false),
});
export type CameInsteadInput = z.infer<typeof cameInsteadSchema>;

export const receiveParcelLineSchema = z
  .object({
    orderItemId: z.string().min(1),
    /** DECIDE_OUTCOME / RECONCILE: units the customer kept (they stay sold). */
    kept: units.default(0),
    /** Back in hand and sellable — the only units that become sellable stock. */
    good: units.default(0),
    /** Back in hand but unsellable — taken in and written off at the line's cost. */
    damaged: units.default(0),
    /** Not in the parcel — stays waiting (a courier claim); written off as lost later, by hand, if ever (owner D1). */
    missing: units.default(0),
    /** Something else came back in its place — the ordered unit stays waiting; the note says what came (owner D2). */
    wrong: units.default(0),
    /** Any other finding — stays waiting, with the note. */
    other: units.default(0),
    /** What came back instead of the `wrong` units, when it is one of ours. */
    cameInstead: z.array(cameInsteadSchema).max(10).optional(),
    note: z.string().trim().max(300).nullish(),
  })
  .refine((l) => (l.cameInstead ?? []).reduce((s, c) => s + c.quantity, 0) <= l.wrong, {
    message: "More items are identified than came back wrong",
    path: ["cameInstead"],
  });
export type ReceiveParcelLineInput = z.infer<typeof receiveParcelLineSchema>;

export const receiveParcelSchema = z
  .object({
    orderId: z.string().min(1),
    /** The view's version — the receipt is refused if the parcel changed since (another operator, the courier). */
    version: z.string().min(1).max(200),
    code: z.string().trim().max(500).nullish(),
    /** DECIDE_OUTCOME only: the customer kept nothing (FULL_RETURN) or kept some (PARTIAL). */
    outcome: z.enum(["FULL_RETURN", "PARTIAL"]).optional(),
    /** NOT_DELIVERED only (returns.reverse_sale): the customer never took the parcel. `collected` is what the rider took in —
     * kept as the return charge; the sale is reversed. */
    notDelivered: z
      .object({
        collected: amount,
        note: z.string().trim().min(3, "Say what happened, in a few words").max(300),
      })
      .optional(),
    lines: z.array(receiveParcelLineSchema).min(1).max(200),
    /** The answer to `countedSince`: true = these units were on the shelf when it was counted, so they come back on the
     * order without adding stock; false = they weren't. Needed before good units of a counted item are received. */
    alreadyCounted: z.boolean().optional(),
    /** Money the courier handed over for this parcel (payments.record). Omitted = none recorded here. */
    money: z
      .object({
        actualCollected: amount,
        courierCharge: amount.nullish(),
        reason: z.enum(PARCEL_MONEY_REASONS).nullish(),
        note: z.string().trim().max(300).nullish(),
      })
      .optional(),
    note: z.string().trim().max(500).nullish(),
  })
  .refine((v) => new Set(v.lines.map((l) => l.orderItemId)).size === v.lines.length, { message: "Each item can be listed once", path: ["lines"] });
export type ReceiveParcelInput = z.infer<typeof receiveParcelSchema>;

/** Many returned parcels at once, all in the same condition, the customer kept nothing (POST /api/parcel-scans/receive-bulk).
 * `dryRun` = the preview: which ones would be received and which are left for a person, and why. */
export const bulkReceiveParcelsSchema = z.object({
  orderIds: z.array(z.string().min(1)).min(1).max(100),
  condition: z.enum(["GOOD", "DAMAGED"]),
  /** For the parcels whose items were counted after they were scanned back (`countedOn` in the preview). */
  alreadyCounted: z.boolean().optional(),
  dryRun: z.boolean().default(true),
  note: z.string().trim().max(500).nullish(),
});
export type BulkReceiveParcelsInput = z.infer<typeof bulkReceiveParcelsSchema>;

export interface BulkReceiveRow {
  orderId: string;
  orderNumber: string | null;
  customerName: string | null;
  /** What should be in the parcel, to match it by eye. */
  items: Array<{ name: string; size: string; color: string; units: number }>;
  /** RECEIVE: would be received (preview). RECEIVED / FAILED: what happened. SKIP: left for a person (`reason`). */
  action: "RECEIVE" | "RECEIVED" | "SKIP" | "FAILED";
  units: number;
  /** What the courier paid out (or reported) for it, if anything. */
  collected: number | null;
  /** Its items were counted after it was scanned back (ISO time of that count) — see `alreadyCounted`. */
  countedOn: string | null;
  /** How many of `units` are of those counted items. */
  countedUnits: number;
  reason: string | null;
}

/** Corrections (owner decision D6): a mistaken inspection is fixed by compensating entries, never by editing it. */
export const PARCEL_CORRECTION_FROM = ["GOOD", "DAMAGED"] as const;
export const PARCEL_CORRECTION_TO = ["GOOD", "DAMAGED", "UNRESOLVED"] as const;
export const correctParcelReceiptSchema = z.object({
  lines: z
    .array(z.object({ orderItemId: z.string().min(1), from: z.enum(PARCEL_CORRECTION_FROM), to: z.enum(PARCEL_CORRECTION_TO), quantity: z.number().int().min(1).max(10_000) }))
    .min(1)
    .max(200)
    .refine((ls) => ls.every((l) => l.from !== l.to), { message: "A correction moves units from one condition to another" }),
  reason: z.string().trim().min(3, "Say what was wrong").max(500),
});
export type CorrectParcelReceiptInput = z.infer<typeof correctParcelReceiptSchema>;

export const linkParcelCodeSchema = z.object({ code: z.string().trim().min(3).max(500), orderId: z.string().min(1) });

export const createScanBatchSchema = z.object({ kind: z.enum(PARCEL_SCAN_KINDS), note: z.string().trim().max(300).optional() });

/** "The rider took these" from the orders list — a dispatch batch without a scanner (POST /api/parcel-scans/handover). */
export const handOverFromListSchema = z.object({
  orderIds: z.array(z.string().min(1)).min(1, "Select at least one order").max(200, "At most 200 parcels at once"),
  note: z.string().trim().max(200).optional(),
});

export const recordScanSchema = z.object({
  code: z.string().min(1).max(500),
  /** Generated on the device when the scan happens, so a retried (offline-queued) scan is recorded once. */
  clientScanId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Bad scan id"),
});
export type RecordScanInput = z.infer<typeof recordScanSchema>;

export interface ParcelScanEventRow {
  id: string;
  clientScanId: string;
  code: string;
  result: ParcelScanResult;
  message: string;
  orderId: string | null;
  orderNumber: string | null;
  customerName: string | null;
  /** RETURN only: the courier hasn't reported this parcel as coming back — it is held for a person to check. */
  discrepancy: boolean;
  /** How the code named the order — e.g. the Steadfast slip barcode or QR. Null for an unknown code. */
  resolvedBy: ScanMatchKind | null;
  voided: boolean;
  createdAt: string;
}

export interface ParcelScanBatchView {
  id: string;
  kind: ParcelScanKind;
  status: "OPEN" | "CONFIRMED" | "CANCELLED";
  createdAt: string;
  confirmedAt: string | null;
  createdBy: string | null;
  confirmedBy: string | null;
  accepted: number;
  events: ParcelScanEventRow[];
}

/**
 * The dispatch manifest (GET /api/parcel-scans/manifest): every parcel a dispatch scan may meet today, with each code
 * that names it and what a scan would answer now. The phone judges a scan against it at once — sound, colour and
 * vibration in a few milliseconds — and the server still records and confirms every scan; when the two disagree, the
 * server's answer wins and is shown.
 */
export interface ScanManifestParcel {
  orderId: string;
  orderNumber: string;
  customerName: string;
  area: string;
  itemCount: number;
  /** Every code that names this parcel exactly: our order number, our label, the consignment id, Steadfast's QR link. */
  codes: string[];
  /** What a dispatch scan would answer now: ACCEPTED, or why not (cancelled, on hold, not confirmed, handed over…). */
  verdict: { result: ParcelScanResult; message: string };
  /** The open batch that already holds this parcel: a scan in any other batch answers "already in …'s batch". */
  openBatch: { id: string; by: string | null } | null;
}

export interface ScanManifest {
  generatedAt: string;
  parcels: ScanManifestParcel[];
}

export type ScanIndex = ReadonlyMap<string, ScanManifestParcel>;

/** Codes compare case-insensitively except Steadfast's QR link, whose token is case-sensitive (as on the server). */
const indexKey = (code: string) => (/^https?:\/\//i.test(code) ? code : code.toUpperCase());

export function buildScanIndex(parcels: readonly ScanManifestParcel[]): ScanIndex {
  const index = new Map<string, ScanManifestParcel>();
  for (const parcel of parcels) {
    for (const code of parcel.codes) {
      const normalized = normalizeScanCode(code);
      if (normalized) index.set(indexKey(normalized), parcel);
    }
  }
  return index;
}

/** The parcel a scanned code names in the manifest, tried like the server's resolver (scanCodeCandidates), or null. */
export function lookupScanCode(index: ScanIndex, raw: string): ScanManifestParcel | null {
  for (const candidate of scanCodeCandidates(raw)) {
    const hit = index.get(indexKey(candidate));
    if (hit) return hit;
  }
  return null;
}

/** The parcel-operations queues (Order list filters), counted with the same predicates the list uses. */
export const PARCEL_QUEUES = ["handoverPending", "comingBack", "inspectionPending", "scanDiscrepancy", "stuckInTransit", "returnOverdue", "deliveredUnpaid"] as const;
export type ParcelQueue = (typeof PARCEL_QUEUES)[number];

/** A shop item found by its sticker code or a search (GET /api/parcel-scans/variants) — what came back instead. */
export interface ShopVariantMatch {
  variantId: string;
  sku: string;
  name: string;
  size: string;
  color: string;
}

// ─── Returns history (GET /api/parcel-scans/returns-history) ───

/** The longest range one history request covers: a quarter. */
export const RETURNS_HISTORY_MAX_DAYS = 93;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
/** A store-day range (both ends included), or a search across the last year when `q` is given. */
export const returnsHistoryQuerySchema = z.object({ from: isoDay, to: isoDay, q: z.string().trim().max(100).optional() });
export type ReturnsHistoryQuery = z.infer<typeof returnsHistoryQuerySchema>;

/** How a parcel came back: the receipt's outcome, or SCANNED when it was only scanned back (quick receipt, no inspection). */
export type ReturnsHistoryOutcome = "FULL_RETURN" | "PARTIAL" | "RETURN" | "NOT_DELIVERED" | "SCANNED";

/** Pieces by the condition they came back in. `wrong` holds wrong and other items (something not ours, or unknown). */
export interface ReturnPieces {
  good: number;
  damaged: number;
  missing: number;
  wrong: number;
}

export interface ReturnsHistoryParcel {
  /** The receipt id, or `scan:<orderId>` for a parcel only scanned back. */
  key: string;
  receiptId: string | null;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  area: string;
  at: string;
  /** Store-local YYYY-MM-DD. */
  day: string;
  by: string | null;
  outcome: ReturnsHistoryOutcome;
  /** Per item, with what came back instead of its wrong pieces ("1 × Haven Jacket · XL · Black (HJ-XL)"). */
  items: Array<ReturnPieces & { name: string; size: string | null; color: string | null; cameInstead: string[] }>;
  pieces: ReturnPieces;
  /** What the pieces back are worth at the order's prices — payments.read only. */
  value: number | null;
  /** Return charges recorded on the order — payments.read only. */
  returnCharge: number | null;
  note: string | null;
  /** A later correction moved pieces between conditions; the counts above already include it. */
  corrected: boolean;
  /** Other parcels this phone sent back in the 180 days before this one. */
  earlierReturns: number;
}

export interface ReturnsHistoryDay {
  day: string;
  parcels: number;
  pieces: ReturnPieces;
  value: number | null;
  returnCharge: number | null;
}

/** A parcel received with pieces still out — a different item came back, or something was missing — so our piece is
 * with the customer (or lost on the way) until it is settled. Oldest first. */
export interface ReturnsWaitingParcel {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  /** When the parcel was received with pieces short. */
  since: string;
  items: Array<{ name: string; size: string | null; color: string | null; missing: number; wrong: number; cameInstead: string[] }>;
}

export interface ReturnsHistory {
  from: string;
  to: string;
  /** Searched by `q` across the last year instead of the range. */
  searched: boolean;
  /** More parcels matched than one answer holds; the newest are listed. */
  truncated: boolean;
  totals: {
    parcels: number;
    pieces: ReturnPieces;
    value: number | null;
    returnCharge: number | null;
    notDelivered: number;
    /** Parcels booked with the courier on the same days — the return rate's denominator (every parcel is booked; not
     * every store scans its handovers). */
    booked: number;
  };
  /** Every day of the range, oldest first — zero days included, so a strip of days reads at a glance. */
  days: ReturnsHistoryDay[];
  /** Newest first. */
  parcels: ReturnsHistoryParcel[];
  /** Whatever the range: received parcels whose pieces are still out — follow up with the customer. */
  waiting: ReturnsWaitingParcel[];
  insights: {
    /** What comes back most in the range (good + damaged + missing + wrong pieces). */
    items: Array<{ name: string; size: string | null; color: string | null; pieces: number }>;
    /** Phones that sent back more than one parcel in the last 180 days, with a parcel in this range. */
    customers: Array<{ phone: string; name: string; parcels: number }>;
  };
}
