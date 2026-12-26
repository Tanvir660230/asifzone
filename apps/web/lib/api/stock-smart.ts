/**
 * The smart stock page's API (docs/STOCK_HUB.md §7): Today, the stock list (status, search, paging), an item's reorder
 * settings, and count losses waiting for the owner. Keys sit under the stock hub's, so any stock write that refreshes
 * the hub refreshes these too.
 */
import { apiFetch } from "../api-client";
import { stockKeys, type StockGroupKey, type StockItem } from "./stock";

const BASE = "/api/v1/finance/stock";

/** EMPTY: none left and no recent use or orders — a size not stocked any more, not an emergency. */
export type StockStatus = "NEEDS_FILL" | "OUT" | "LOW" | "OK" | "EMPTY";
export type StockSort = "urgency" | "days_asc" | "value_desc" | "pace_desc" | "stock_asc" | "name_asc";

export interface ItemSettings {
  preferredSupplierId: string | null;
  leadTimeDays: number;
  coverDays: number;
  /** Optional, in stock units (docs/MATERIALS_PURCHASING.md §1): at or below it the item is to buy; null = not set. */
  reorderPoint?: number | null;
  safetyStock?: number | null;
}

export interface StockListItem extends StockItem {
  group: StockGroupKey;
  /** The product, plus the size / colour only where the name doesn't already say it. */
  label: string;
  status: StockStatus;
  /** What can still be sold; null = no limit (an attar on Unlimited). */
  canSell: number | null;
  /** The recipe material that runs out first (fill-to-order only). */
  limitedBy: { variantId: string; name: string } | null;
  reorder: { suggested: number; orderBy: string } | null;
  settings: ItemSettings;
  /** On the shelf = free to sell + kept for orders; owed = sold past the shelf. Never negative. */
  figures: { onShelf: number; forOrders: number; freeToSell: number; owed: number };
  /** Worth at cost: the books' value once costing is live, else the shelf at the catalog cost price. */
  worth?: number | null;
  /** The last day it was counted; null = never. */
  lastCountedOn: string | null;
  /** In a count that isn't final yet: what was counted so far. */
  counting: { sessionId: string; name: string; good: number } | null;
  /** The size's picture, else the product's first; null when it has none. */
  imageUrl: string | null;
}

export interface StockListQuery {
  status?: StockStatus;
  group?: StockGroupKey;
  sort?: StockSort;
  idle?: boolean;
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface StockListPage {
  items: StockListItem[];
  counts: Record<StockStatus | "ALL", number>;
  idleCount?: number;
  nextCursor: string | null;
}

export interface StockToday {
  today: string;
  /** Bought items (goods, materials) sold past the shelf: pieces owed to customers, and the orders waiting for them. */
  waiting: { pieces: number; orders: number; lines: Array<{ variantId: string; sku: string; name: string; productName: string; owed: number }> } | null;
  fill: {
    bottles: number;
    orders: number;
    lines: Array<{ variantId: string; sku: string; name: string; productName: string; owed: number }>;
    short: Array<{ variantId: string; sku: string; name: string; unit: string; need: number; have: number }>;
  } | null;
  /** partial: it stopped after writing — only Try again (the same fill) closes it. */
  fillProblems: Array<{ id: string; orderNumber: string; variantId: string; name: string; units: number; reason: string; partial: boolean }>;
  reorder: {
    items: Array<{ variantId: string; sku: string; name: string; productName: string; unit: string; status: StockStatus; daysLeft: number | null; suggested: number; orderBy: string; supplier: { id: string; name: string } | null; lastUnitCost: number | null }>;
    suppliers: number;
  } | null;
  count: { due: Array<{ variantId: string; sku: string; name: string; unit: string }>; minutes: number } | null;
  approvals: Array<{ id: string; variantId: string; name: string; difference: number; reason: string; value: number | null; requestedBy: string | null; countedOn: string }>;
  /** Counts still open (not final). */
  openCounts: Array<{ id: string; name: string; lines: number; counted: number; updatedAt: string }>;
  /** Pieces on the shelf whose lot expires within 30 days (or already has). */
  expiring: Array<{ variantId: string; name: string; expiresOn: string; left: number; daysLeft: number }>;
  /** Sizes short at two of their last three counts. */
  shrinkage: Array<{ variantId: string; name: string; shortCounts: number; unitsLost: number; value: number | null }>;
  /** The last count marked "this is everything I have". */
  lastFullCount: { date: string; items: number; by: string | null } | null;
}

export interface StockApproval {
  id: string;
  variantId: string;
  sku: string;
  name: string;
  difference: number;
  counted: number;
  expected: number;
  reason: string;
  note: string | null;
  value: number | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  countedOn: string;
  requestedBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export interface StockPlace { pieces: number; orders: number; cost: number | null }
export interface StockGlanceDay { date: string; cameIn: number; sold: number; back: number; other: number; sent: number; left: number }
export interface StockGlanceSize { variantId: string; sku: string; size: string | null; color: string | null; onShelf: number; freeToSell: number; owed: number; daysLeft: number | null; status: StockStatus }
export interface StockGlanceProduct { productId: string; name: string; imageUrl: string | null; onShelf: number; owed: number; perDay: number; cost: number | null; sizes: StockGlanceSize[] }
/** The whole shop's stock in one read (finished goods; materials don't add up to pieces). */
export interface StockGlance {
  today: string;
  pieces: { onShelf: number; forOrders: number; freeToSell: number; owed: number; sizes: number; products: number };
  /** Null without costing.read. COST_PRICE: costing isn't live, so the catalog's cost prices are used. */
  worth: { basis: "BOOKS" | "COST_PRICE"; cost: number; sells: number; margin: number; piecesWithoutCost: number } | null;
  places: { shelf: StockPlace; packed: StockPlace; courier: StockPlace; comingBack: StockPlace & { late: StockPlace & { days: number } } };
  owned: { pieces: number; cost: number | null };
  /** Sizes and materials to act on, by the list's own status. */
  attention: { owed: number; out: number; low: number };
  pace: { perDay: number; daysLeft: number | null };
  /** Newest first. */
  days: StockGlanceDay[];
  products: StockGlanceProduct[];
}

export const smartKeys = {
  glance: (days: number) => [...stockKeys.all, "glance", days] as const,
  today: () => [...stockKeys.all, "today"] as const,
  list: (q: Omit<StockListQuery, "cursor">) => [...stockKeys.all, "list", q] as const,
  approvals: () => [...stockKeys.all, "approvals"] as const,
  activity: (limit: number) => [...stockKeys.all, "activity", limit] as const,
};

const qs = (q: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const getStockGlance = (days = 14) => apiFetch<StockGlance>(`${BASE}/glance${qs({ days })}`);
export const getStockToday = () => apiFetch<StockToday>(`${BASE}/today`);
export const listStockItems = (q: StockListQuery) =>
  apiFetch<StockListPage>(
    `${BASE}/items${qs({
      status: q.status,
      group: q.group,
      sort: q.sort && q.sort !== "urgency" ? q.sort : undefined,
      idle: q.idle ? "1" : undefined,
      q: q.q,
      cursor: q.cursor,
      limit: q.limit,
    })}`,
  );
export const setItemSettings = (variantId: string, body: ItemSettings) => apiFetch<ItemSettings>(`${BASE}/items/${variantId}/settings`, { method: "PUT", body });
export const listStockApprovals = (status: StockApproval["status"] = "PENDING") => apiFetch<{ approvals: StockApproval[] }>(`${BASE}/approvals${qs({ status })}`);
export const decideStockApproval = (id: string, body: { decision: "APPROVE" | "REJECT"; note?: string | null }) =>
  apiFetch<{ id: string; status: StockApproval["status"]; replayed: boolean }>(`${BASE}/approvals/${id}/decision`, { method: "POST", body });
/** Try again on a booked parcel's fill that couldn't be recorded: the same fill is sent once more. */
export const retryAutoFill = (id: string) => apiFetch<{ id: string; resolved: boolean; replayed: boolean }>(`${BASE}/auto-fill-failures/${id}/retry`, { method: "POST", body: {} });

export type StockEventKind = "BOUGHT" | "FILLED" | "AUTO_FILLED" | "COUNTED" | "APPROVED" | "REJECTED" | "FILL_PROBLEM";
export interface StockEvent {
  id: string;
  kind: StockEventKind;
  at: string;
  by: string | null;
  items: Array<{ variantId: string; name: string; imageUrl: string | null; change: number | null; unit: string }>;
  /** BOUGHT: supplier · COUNTED: items counted · FILL_PROBLEM: order number. */
  context: string | null;
  value: number | null;
  pending: boolean;
  note: string | null;
}
export interface StockActivity {
  events: StockEvent[];
  today: { date: string; purchases: number; bottlesFilled: number; counts: number; decisions: number };
}
/** What happened to the stock, newest first, and what was done today. */
export const getStockActivity = (limit = 30) => apiFetch<StockActivity>(`${BASE}/activity?limit=${limit}`);
