/**
 * The stock hub API (docs/STOCK_HUB.md §5, /admin/stock): the overview, Bought (a purchase in one form), Counted, and the
 * purchases list, Filled (a resumable entry) and one item's trace. Money in major units; Bought, Counted and Filled carry an
 * Idempotency-Key — the same key replays, so a double tap or a retry writes once.
 */
import { ApiError, apiFetch } from "../api-client";
import { formatPrice } from "../format";

const BASE = "/api/v1/finance/stock";

export type StockGroupKey = "FINISHED" | "FILL_TO_ORDER" | "MATERIAL";

export interface StockItem {
  variantId: string;
  productId: string;
  sku: string;
  /** "Product — size / colour". */
  name: string;
  productName: string;
  size: string | null;
  color: string | null;
  unit: string;
  /** Filled bottles for a fill-to-order variant (negative: ordered, not filled yet). */
  stock: number;
  /** Units on orders not yet booked with the courier — still on the shelf. */
  reserved: number;
  expectedOnShelf: number;
  /** Fill to order only: bottles the recipe can still make from the free materials. */
  makeable: number | null;
  /** Fill-to-order only: how it sells past the filled bottles; `owed` = bottles sold, not yet filled. */
  policy: { policy: StockPolicy; overridden: boolean; backorderLimit: number | null; owed: number } | null;
  /** Materials only: RAW (oil — by volume or weight) or PACKAGING (bottles, boxes, stickers, poly — in pieces). */
  materialKind: "RAW" | "PACKAGING" | null;
  /** Materials only: how it is bought — one `label` (litre, dozen) is `factor` stock units. */
  purchaseUnits: Array<{ id: string; label: string; factor: number }>;
  avgCost: number | null;
  value: number | null;
  /** The catalog's cost price, standing in for the average until costing is live; null without costing.read or when not entered. */
  costPrice?: number | null;
  usedPerDay: number | null;
  daysLeft: number | null;
  low: boolean;
  /** Pieces on hand with no cost yet; null before costing is live. */
  unvaluedQty: number | null;
}

export interface StockRoll { id: string; materialVariantId: string; material: string; openedOn: string; parcels: number; rollCost: number | null }

export interface StockOverview {
  /** Null without costing.read. */
  totalValue: number | null;
  costingActive: boolean;
  /** The books have an opening date, so bills and payments can be recorded. */
  booksStarted: boolean;
  /** Pieces on hand with no cost yet (left out of totalValue), and on how many sizes. */
  unvalued?: { pieces: number; items: number };
  groups: Array<{ key: StockGroupKey; items: StockItem[] }>;
  lastCount: string | null;
  rolls: StockRoll[];
}

export type PurchaseStep = "supplier" | "receipt" | "invoice" | "funding" | "payment" | "extras" | "stock";

export interface StockPurchase {
  id: string;
  date: string;
  supplier: { id: string | null; name: string };
  reference: string | null;
  note: string | null;
  /** quantity = good units into stock; damaged = arrived broken (not stocked); buy = how it was bought when not in the stock unit. */
  lines: Array<{ variantId: string; name: string; unit: string; quantity: number; amount: number | null; unitCost: number | null; damaged?: number; discount?: number | null; buy?: { label: string; factor: number; qty: number } | null }>;
  extrasLines: Array<{ description: string; amount: number | null }>;
  goods: number | null;
  extras: number | null;
  total: number | null;
  /** funding: the owner's own money as capital or owed back to him (Q14 = B); absent before the choice existed (capital). */
  paidFrom: { kind: "ACCOUNT" | "OWNER"; financialAccountId: string | null; name: string; funding?: "REIMBURSE" | "CAPITAL" } | null;
  /** Of the goods: paid to the supplier when it was recorded, and settled from money given to the supplier earlier. */
  paidNow: number | null;
  fromAdvance: number | null;
  /** The supplier's bill for the goods as it stands now (later payments count). Null without costing.read. */
  bill: { total: number; paid: number; stillToPay: number } | null;
  receipt: { id: string; number: string | null } | null;
  invoice: { id: string; number: string | null } | null;
  paymentStatus: string | null;
  landedCostId: string | null;
  complete: boolean;
  pendingStep: PurchaseStep | null;
  /** BOOKED: receipt, bill and payment in the books. SIMPLE (blueprint P1.4): recorded before costing was live — stock only. */
  mode: "BOOKED" | "SIMPLE";
  /** The goods are on the supplier's account (a bill that can be paid): always when booked, when asked for in simple mode. */
  onAccount: boolean;
  /** Simple mode: what was paid is kept with the purchase, not in the books yet. */
  moneyPending: boolean;
  /** Simple mode: catalog costs the purchase set (amounts null without costing.read). */
  catalogCosts: Array<{ variantId: string; before: number | null; after: number | null }>;
  duplicateMatches: number;
  createdAt: string;
}

export type PaidFrom = { financialAccountId: string } | { ownerPocket: true; funding?: "REIMBURSE" | "CAPITAL" };

export interface PurchaseBody {
  date?: string;
  /** A supplier picked from the list; `supplierName` is then ignored. */
  supplierId?: string | null;
  supplierName?: string | null;
  reference?: string | null;
  note?: string | null;
  /** In the stock unit (`quantity`), or in one of the item's purchase units (`purchaseUnitId` + `purchaseQty`); `amount` is
   * what was paid for the line after `discount`; `damaged` stock units arrived broken (docs/MATERIALS_PURCHASING.md §2–3). */
  lines: Array<{ variantId: string; quantity?: number; purchaseUnitId?: string; purchaseQty?: number; amount: number; discount?: number | null; damaged?: number }>;
  /** Total quantity on the supplier's bill, in the bill's own units (10 litre counts 10) — the lines must add up to it. */
  documentTotal: number;
  extras: Array<{ description: string; amount: number }>;
  /** How the extras are spread over the items: by value (default) or by quantity. */
  extrasMethod?: "VALUE" | "QUANTITY";
  /** Who pays what is paid today; not sent when nothing is (pay later, no extras). */
  paidFrom?: PaidFrom | null;
  /** How much of the goods is paid today: omitted = all, 0 = pay later. */
  paidNow?: number | null;
  /** How much of the goods is settled from the supplier's advance (needs `supplierId`). */
  fromAdvance?: number | null;
  /** Why it is recorded anyway when it looks like a purchase already entered (blueprint P0.3). */
  duplicateReason?: string | null;
  /** Before costing is live (P1.4, Q-F): set each item's catalog cost from this purchase. Omitted = yes. */
  updateCatalogCost?: boolean;
  /** Before costing is live: also bill the goods on the picked supplier's account (needs `supplierId`). Omitted = no. */
  onSupplierAccount?: boolean;
}

/** A live receipt a new purchase looks like: same supplier, ±3 days, ≥ 70% of the items, total within 1%. */
export interface DuplicatePurchaseMatch { kind?: "RECEIPT" | "STOCK_ADDED"; receiptId: string; number: string; receiptDate: string; total: number; itemOverlap: number; totalDifference: number }

export interface PurchaseResult { receiptId: string | null; invoiceId: string | null; landedCostId: string | null; replayed: boolean; purchase: StockPurchase }

export type CountReason = "DAMAGED" | "LOST" | "SAMPLE" | "FOUND" | "COUNT_FIX";
export interface CountBody {
  date?: string;
  /** Every item on the sheet: "this is everything I have". */
  fullCount?: boolean;
  /** Products counted as a whole grid: every size must be on the sheet (0 when none). */
  products?: string[];
  lines: Array<{ variantId: string; counted: number; reason?: CountReason | null; note?: string | null }>;
}
export interface CountResult {
  id: string;
  date: string;
  replayed: boolean;
  /** pendingApprovalId: a loss over the limit, kept as a count, waiting for the owner (docs/STOCK_HUB.md §7). */
  lines: Array<{ variantId: string; expected: number; counted: number; difference: number; movementId: string | null; pendingApprovalId?: string | null }>;
}

export const stockKeys = {
  all: ["stock-hub"] as const,
  overview: () => ["stock-hub", "overview"] as const,
  purchases: () => ["stock-hub", "purchases"] as const,
  purchase: (id: string) => ["stock-hub", "purchases", "one", id] as const,
  expected: () => ["stock-hub", "expected"] as const,
  trace: (variantId: string) => ["stock-hub", "trace", variantId] as const,
  stocking: (productId: string) => ["stock-hub", "stocking", productId] as const,
  health: () => ["stock-hub", "health"] as const,
};

/** Stock data health (apps/api domain/stock/data-health.service.ts). */
export interface StockDataHealth {
  checkedAt: string;
  ok: boolean;
  historyGaps: Array<{ variantId: string; sku: string; name: string; stock: number; history: number; missing: number; madeOn: string; fixable: boolean; why: string | null }>;
  costGaps: Array<{ variantId: string; sku: string; name: string; stock: number; position: number }>;
  unvalued: { pieces: number; items: number };
}

export const getStockOverview = () => apiFetch<StockOverview>(BASE);
export const listStockPurchases = (limit = 20) => apiFetch<{ purchases: StockPurchase[] }>(`${BASE}/purchases?limit=${limit}`);
/** One purchase, by its own id or by the id of the goods receipt it made. */
export const getStockPurchase = (id: string) => apiFetch<{ purchase: StockPurchase }>(`${BASE}/purchases/${id}`);
export const recordStockPurchase = (body: PurchaseBody, idempotencyKey: string) => apiFetch<PurchaseResult>(`${BASE}/purchases`, { method: "POST", body, idempotencyKey });
export const checkPurchaseDuplicates = (body: { supplierName: string | null; date?: string; lines: Array<{ variantId: string; amount: number; quantity?: number }> }) =>
  apiFetch<{ matches: DuplicatePurchaseMatch[] }>(`${BASE}/purchases/duplicate-check`, { method: "POST", body: { ...body, supplierName: body.supplierName ?? "Local market" } });
/** docs/MATERIALS_PURCHASING.md §4: an order still to arrive, per item in stock units. */
export interface ExpectedOrder {
  id: string;
  number: string;
  status: "SUBMITTED" | "APPROVED" | "PARTIALLY_RECEIVED" | string;
  supplier: { id: string; name: string };
  orderDate: string;
  expectedDate: string | null;
  note: string | null;
  total: number;
  lines: Array<{ variantId: string; name: string; unit: string; ordered: number; received: number; rejected: number; remaining: number; boughtAs: { label: string; factor: number } | null }>;
  remaining: number;
}
export type OrderBody = Omit<PurchaseBody, "paidFrom" | "extras" | "extrasMethod" | "updateCatalogCost" | "duplicateReason"> & { expectedDate?: string | null };
export interface DeliveryBody {
  date?: string;
  supplierRef?: string | null;
  lines: Array<{ variantId: string; good: number; damaged: number }>;
  bill: "NOW" | "LATER";
  paidFromAccountId?: string | null;
  extras: Array<{ description: string; amount: number }>;
  extrasMethod?: "VALUE" | "QUANTITY";
}
export const listExpectedOrders = () => apiFetch<{ orders: ExpectedOrder[] }>(`${BASE}/orders/expected`);
export const recordStockOrder = (body: OrderBody, idempotencyKey: string) => apiFetch<{ replayed: boolean; order: ExpectedOrder }>(`${BASE}/orders`, { method: "POST", body, idempotencyKey });
export const receiveStockDelivery = (orderId: string, body: DeliveryBody, idempotencyKey: string) =>
  apiFetch<{ replayed: boolean; receiptNumber: string | null; invoiceId: string | null; order: ExpectedOrder }>(`${BASE}/orders/${orderId}/deliveries`, { method: "POST", body, idempotencyKey });
export const finishStockPurchase = (id: string, body: { paidFrom?: PaidFrom }) => apiFetch<PurchaseResult>(`${BASE}/purchases/${id}/finish`, { method: "POST", body });
export const recordStockCount = (body: CountBody, idempotencyKey: string) => apiFetch<CountResult>(`${BASE}/counts`, { method: "POST", body, idempotencyKey });

export interface FillBody {
  variantId: string;
  quantity: number;
  /** Material spilt or spoilt on top of the recipe, in its stock unit; needs wasteReason. */
  wasted?: Array<{ materialVariantId: string; quantity: number }>;
  wasteReason?: string | null;
  note?: string | null;
}
export interface StockFill {
  id: string;
  complete: boolean;
  date: string | null;
  recordedAt: string;
  by: string | null;
  productionOrderId: string | null;
  number: string | null;
  variantId: string;
  sku: string | null;
  product: string | null;
  quantity: number;
  wasteReason: string | null;
  materials: Array<{ sku: string; name: string; unit: string; used: number; wasted: number; value: number | null }>;
  cost: number | null;
  perBottle: number | null;
}
export const recordFill = (body: FillBody, idempotencyKey: string) => apiFetch<{ fill: StockFill; replayed: boolean }>(`${BASE}/fills`, { method: "POST", body, idempotencyKey });

export type FillReadiness = "READY" | "PARTLY_FILLED" | "AWAITING_FILL";
export interface StockTrace {
  variantId: string;
  sku: string;
  name: string;
  productId: string;
  productName: string;
  unit: string;
  kind: StockGroupKey;
  stock: number;
  waiting: number;
  onShelf: number;
  owed: number;
  makeable: number | null;
  policy: { policy: StockPolicy; backorderLimit: number | null } | null;
  recipe: {
    version: number;
    lines: Array<{
      materialVariantId: string; sku: string; name: string; unit: string; materialKind: "RAW" | "PACKAGING"; perBottle: number; wastagePct: number; suppliedBy: string; inStock: number; avgCost: number | null;
      recentPurchases: Array<{ date: string; quantity: number; note: string | null; unitCost: number | null }>;
    }>;
  } | null;
  recipeMissing: boolean;
  waitingOrders: Array<{ orderId: string; orderNumber: string; placedAt: string; units: number; filled: number; toFill: number; status: FillReadiness }>;
  fills: Array<{
    productionOrderId: string; number: string; status: string; date: string; by: string | null; bottles: number; wasteReason: string | null;
    materials: Array<{ sku: string; name: string; unit: string; used: number; wasted: number; value: number | null }>;
    cost: number | null; perBottle: number | null;
  }>;
  last90Days: { sold: number; cancelled: number; returned: number; filled: number; bought: number; counted: number; materialUse: number };
  valuation: { valuedQty: number; unvaluedQty: number; deficitQty: number; value: number | null; avgCost: number | null } | null;
  unresolvedCosts: Array<{ id: string; title: string; amount: number | null; at: string }>;
}
export const getStockTrace = (variantId: string) => apiFetch<StockTrace>(`${BASE}/items/${variantId}/trace`);

export type StockPolicy = "TRACKED" | "UNLIMITED" | "BACKORDER";
export interface StockPolicyBody { policy: StockPolicy; backorderLimit?: number | null; variants?: Array<{ variantId: string; policy: StockPolicy | null }>; reason: string }
export const setStockPolicy = (productId: string, body: StockPolicyBody) => apiFetch<{ productId: string; policy: StockPolicy; backorderLimit: number | null }>(`${BASE}/products/${productId}/policy`, { method: "PUT", body });

/** How a product is stocked (docs/STOCK_HUB.md §8) and what stands in the way of each other mode (null = allowed). */
export type StockingMode = "READY" | "FILLED_TO_ORDER" | "MATERIAL";
export interface Stocking { productId: string; mode: StockingMode; stockUnit: string | null; hasApprovedRecipe: boolean; owed: number; blocked: Record<StockingMode, string | null> }
export const getStocking = (productId: string) => apiFetch<Stocking>(`${BASE}/products/${productId}/stocking`);
export const setStocking = (productId: string, body: { mode: StockingMode; stockUnit?: string; reason: string }) =>
  apiFetch<Stocking & { changed: boolean; warning: string | null }>(`${BASE}/products/${productId}/stocking`, { method: "PUT", body });

// ── errors ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface StockProblem {
  code: string | null;
  title: string;
  detail: string;
  /** Only INSUFFICIENT_FUNDS. */
  funds?: { balance: number; needed: number };
}

const TITLES: Record<string, string> = {
  COSTING_NOT_ACTIVE: "Stock costing starts at go-live",
  COSTING_NOW_ACTIVE: "Stock costing has just started",
  INSUFFICIENT_FUNDS: "Not enough money in that account",
  SUPPLIER_ON_HOLD: "This supplier is on hold",
  BEFORE_OPENING_DATE: "That date is before the books start",
  PERIOD_CLOSED: "That month is closed",
  PERIOD_SOFT_CLOSED: "That month is soft-closed",
  OPENING_DATE_NOT_SET: "The books haven't started yet",
  STOCK_ENTRY_IN_PROGRESS: "Still saving",
  STOCK_ENTRY_LEASE_LOST: "Another try took over",
  IDEMPOTENCY_KEY_REUSED: "This form was already sent with different details",
  PAID_FROM_LOCKED: "Part of it is already paid",
  STOCK_PURCHASE_PERMISSION: "You can't record this",
  OWNER_POCKET_UNUSABLE: "The owner's own-money account can't be used",
  FUNDING_NEEDS_APPROVAL: "The owner's money is waiting for approval",
  PAYMENT_SOURCE_KIND: "That account can't pay",
  FINANCIAL_ACCOUNT_NOT_FOUND: "That money account is gone",
  PURCHASE_IN_FUTURE: "The date is in the future",
  PURCHASE_LINE_AMOUNT: "A line total is too small",
  PURCHASE_UNTRACKED: "An item isn't stock-tracked",
  VARIANT_NOT_FOUND: "An item no longer exists",
  COUNT_REASON: "Say why the count differs",
  COUNT_BELOW_ORDERS: "Fewer on the shelf than orders are waiting for",
  COUNT_UNTRACKED: "An item isn't stock-tracked",
  STOCK_COUNT_FUTURE: "The date is in the future",
  NO_RECIPE: "No approved recipe",
  REFILL_STOPPED: "The fill stopped part-way",
  FILL_STOPPED: "The fill stopped part-way",
  FILL_SHORT: "Not enough in stock for this fill",
  FILL_MATERIAL_NOT_IN_RECIPE: "That material isn't in the recipe",
  RECIPE_EMPTY: "The recipe has nothing to take from stock",
};

const DETAIL: Record<string, string> = {
  STOCK_ENTRY_IN_PROGRESS: "The first tap is still being saved. Wait a moment and try again; it won't be recorded twice.",
  STOCK_ENTRY_LEASE_LOST: "A newer try of this entry took over. Reload the page to see where it stands.",
  IDEMPOTENCY_KEY_REUSED: "Close this form and open it again to record it as a new entry.",
};

/** The error code and extras the API sends in `details` (financeError). */
export function stockErrorCode(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = err.details as { code?: unknown } | undefined;
  return typeof d?.code === "string" ? d.code : null;
}

/** A clear title + what to do, for any error from the stock hub's endpoints (and the quick refill). */
export function describeStockError(err: unknown, fallbackTitle: string): StockProblem {
  if (!(err instanceof ApiError)) return { code: null, title: fallbackTitle, detail: "Check your connection and try again." };
  const code = stockErrorCode(err);
  const d = err.details as { balance?: unknown; needed?: unknown; fieldErrors?: Record<string, string[] | undefined>; formErrors?: string[] } | undefined;
  if (code === "INSUFFICIENT_FUNDS" && typeof d?.balance === "number" && typeof d?.needed === "number") {
    return {
      code,
      title: TITLES[code]!,
      detail: `It holds ${formatPrice(d.balance)} but this needs ${formatPrice(d.needed)}. Top it up, or pay from another account.`,
      funds: { balance: d.balance, needed: d.needed },
    };
  }
  if (err.status === 403 && !code) return { code: null, title: "You can't do this", detail: "Your role doesn't allow it. Ask the owner." };
  if (err.status === 400 && !code) {
    const fields = [...(d?.formErrors ?? []), ...Object.values(d?.fieldErrors ?? {}).flat()].filter((m): m is string => Boolean(m));
    return { code: null, title: "Check the form", detail: fields.length ? fields.slice(0, 3).join("; ") : err.message };
  }
  return { code, title: (code && TITLES[code]) ?? fallbackTitle, detail: (code && DETAIL[code]) ?? err.message };
}

/** Errors that mean nothing was written: the same form can be fixed and sent again. */
export const CHECKED_BEFORE_WRITING = new Set([
  "COSTING_NOT_ACTIVE", "COSTING_NOW_ACTIVE", "INSUFFICIENT_FUNDS", "SUPPLIER_ON_HOLD", "BEFORE_OPENING_DATE", "PERIOD_CLOSED", "PERIOD_SOFT_CLOSED", "OPENING_DATE_NOT_SET",
  "STOCK_PURCHASE_PERMISSION", "PAYMENT_SOURCE_KIND", "FINANCIAL_ACCOUNT_NOT_FOUND", "PURCHASE_IN_FUTURE", "PURCHASE_LINE_AMOUNT", "PURCHASE_UNTRACKED",
  "VARIANT_NOT_FOUND", "PURCHASE_UNIT_NOT_FOUND", "PURCHASE_UNIT_NOT_WHOLE", "PURCHASE_ALL_DAMAGED", "PURCHASE_LINE_QUANTITY", "OWNER_POCKET_UNUSABLE", "IDEMPOTENCY_KEY_REUSED", "STOCK_ENTRY_IN_PROGRESS", "FILL_SHORT", "NO_RECIPE", "FILL_MATERIAL_NOT_IN_RECIPE",
]);

export const PENDING_STEP_LABEL: Record<PurchaseStep, string> = {
  supplier: "adding the supplier",
  receipt: "receiving the goods",
  invoice: "the supplier bill",
  funding: "putting in the owner's money",
  payment: "the payment",
  extras: "the extra costs",
  stock: "putting the goods into stock",
};

// ── production home (docs/STOCK_HUB.md §9) ─────────────────────────────────────────────────────────────────────────────
export interface ProductionHome {
  costingActive: boolean;
  fillsToOrder: boolean;
  owed: Array<{ variantId: string; productId: string; name: string; owed: number }>;
  noRecipe: Array<{ productId: string; name: string }>;
  lowMaterials: Array<{ variantId: string; name: string; stock: number; unit: string; daysLeft: number | null }>;
  /** Sizes below their target margin (null without costing access). */
  belowTarget: Array<{ productId: string; name: string; marginPct: number | null; loss: boolean }> | null;
  canMake: Array<{ productId: string; productName: string; variantId: string; sku: string; label: string; canMake: number; limiting: { variantId: string; name: string; stock: number; unit: string } | null }>;
  recentFills: Array<{ id: string; date: string; number: string | null; name: string; quantity: number | null }>;
}
export const getProductionHome = () => apiFetch<ProductionHome>(`${BASE}/production-home`);

// ── a product's kit (docs/STOCK_HUB.md §11) ────────────────────────────────────────────────────────────────────────────
export interface KitComponent {
  variantId: string; name: string; unit: string; perSale: number | null; source: "RECIPE" | "ITEM" | "PACKING" | "ROLL";
  stock: number; enoughFor: number | null; daysLeft: number | null; avgCost: number | null; costPerSale: number | null;
  lastPurchase: { date: string; unitCost: number | null; qty: number } | null; low: boolean;
}
export interface ProductKit {
  productId: string; name: string; fillToOrder: boolean; costingActive: boolean;
  sizes: Array<{ variantId: string; sku: string; label: string; stock: number; soldPerDay: number | null; recipe: { bomId: string; version: number } | null; components: KitComponent[]; canSell: number | null; runsOutFirst: { variantId: string; name: string } | null; kitCost: number | null }>;
}
export const getProductKit = (productId: string) => apiFetch<ProductKit>(`${BASE}/products/${productId}/kit`);
/** docs/MATERIALS_PURCHASING.md §5: the packing rules a product's parcels take. */
export interface ProductPackagingRule {
  id: string;
  scope: "EVERY_PARCEL" | "CATEGORY" | "PRODUCT" | "VARIANT";
  isActive: boolean;
  quantity: number;
  per: "UNIT" | "PARCEL";
  notes: string | null;
  appliesTo: string;
  material: { variantId: string; sku: string; name: string; unit: string };
}
export const getProductPackaging = (productId: string) => apiFetch<{ rules: ProductPackagingRule[] }>(`${BASE}/products/${productId}/packaging`);
/** docs/MATERIALS_PURCHASING.md §6: where each material went in a month. */
export type UsageFlag = "OVER_RECIPE" | "COUNT_LOSS" | "COUNT_GAIN" | "WASTE";
export interface MaterialUsageRow { variantId: string; name: string; unit: string; materialType: string | null; opening: number; received: number; returned: number; usedInFills: number; recipeSays: number; packaging: number; wasted: number; counted: number; other: number; closing: number; flags: UsageFlag[] }
export const getMaterialUsage = (month: string) => apiFetch<{ month: string; from: string; to: string; rows: MaterialUsageRow[] }>(`${BASE}/reports/material-usage?month=${encodeURIComponent(month)}`);
/** docs/MATERIALS_PURCHASING.md §5: material broken outside a fill. */
export const recordStockWaste = (body: { variantId: string; quantity: number; note: string }, idempotencyKey: string) =>
  apiFetch<{ replayed: boolean; movementId: string; value: number | null }>(`${BASE}/waste`, { method: "POST", body, idempotencyKey });
export const getStockHealth = () => apiFetch<StockDataHealth>(`${BASE}/health`);
/** Owner only: writes the missing opening lines into the history (stock and the books unchanged). */
export const fixStockHistory = (variantIds: string[]) => apiFetch<{ fixed: number }>(`${BASE}/health/fix-history`, { method: "POST", body: { variantIds } });
