import { apiFetch } from "../api-client";

/** Stock page phases 4 + 6 (apps/api domain/stock/buy-plan.service.ts, stock-lots.service.ts, stock-insights.service.ts). */
const BASE = "/api/v1/finance/stock";

export interface BuyPlanLine {
  variantId: string;
  sku: string;
  name: string;
  productName: string;
  size: string | null;
  color: string | null;
  unit: string;
  imageUrl: string | null;
  supplier: { id: string; name: string } | null;
  leadDays: number;
  leadLearned: boolean;
  perDay: number;
  free: number;
  owed: number;
  forOrders: number;
  daysLeft: number | null;
  suggested: number;
  qty: number;
  unitCost: number | null;
  /** Where unitCost came from: the last purchase, the average cost, or the cost price set on the item. */
  priceFrom: "LAST_PURCHASE" | "AVERAGE_COST" | "COST_PRICE" | null;
  /** Pieces in bulk or free orders, left out of the daily pace. */
  oneOffPieces: number;
  /** Days with none to sell, left out of the daily pace. */
  outOfStockDays: number;
  reason: string;
  settings: { preferredSupplierId: string | null; leadTimeDays: number; coverDays: number; reorderPoint: number | null; safetyStock: number | null };
}

export interface BuyPlan {
  today: string;
  coverDays: number;
  pieces: number | null;
  ads: { factor: number; note: string | null };
  /** How the demand was read, in plain words (ads, orders that don't stick, one-off orders left out). */
  notes: string[];
  /** The shop's learned rates: share cancelled before sending, share of sent pieces that come back. */
  learned: { rates: { cancel: number; ret: number }; oneOffPieces: number };
  lines: BuyPlanLine[];
  totals: { pieces: number; value: number; unpriced: number; ordersWaiting: number; owedPieces: number };
  suppliers: Array<{ id: string | null; name: string; leadDays: number | null; receipts: number }>;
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

export interface StockLot { id: string; quantity: number; left: number; expiresOn: string; receivedOn: string; note: string | null; daysLeft: number }

export const planKeys = {
  buy: (days: number, pieces: number | null) => ["stock-hub", "buy-plan", days, pieces] as const,
  suppliers: ["stock-hub", "supplier-cards"] as const,
  lots: (variantId: string) => ["stock-hub", "lots", variantId] as const,
  sizeCurve: (productId: string, pieces: number) => ["stock-hub", "size-curve", productId, pieces] as const,
};

const qs = (o: Record<string, string | number | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const getBuyPlan = (days: number, pieces: number | null) => apiFetch<BuyPlan>(`${BASE}/buy-plan${qs({ days, pieces })}`);
export const getSupplierCards = () => apiFetch<{ suppliers: SupplierCard[] }>(`${BASE}/insights/suppliers`);
export const listLots = (variantId: string) => apiFetch<{ lots: StockLot[]; inLots: number; stock: number }>(`${BASE}/items/${variantId}/lots`);
export const addLot = (body: { variantId: string; quantity: number; expiresOn: string; receivedOn?: string; note?: string }) => apiFetch<{ id: string }>(`${BASE}/lots`, { method: "POST", body });
export const deleteLot = (id: string) => apiFetch<{ ok: true }>(`${BASE}/lots/${id}`, { method: "DELETE" });
export const getSizeCurve = (productId: string, pieces: number) =>
  apiFetch<{ family: string; sizes: Array<{ size: string; sold: number; share: number; pieces: number }> }>(`${BASE}/size-curve${qs({ productId, pieces })}`);

/**
 * The message for the supplier, grouped product → size, in Bangla (most suppliers here read it) or English. Lines owed to
 * customers are marked so the supplier sends them first.
 */
export function supplierMessage(lines: Array<Pick<BuyPlanLine, "productName" | "size" | "color" | "unit" | "owed"> & { qty: number }>, lang: "bn" | "en"): string {
  const byProduct = new Map<string, typeof lines>();
  for (const l of lines) if (l.qty > 0) byProduct.set(l.productName, [...(byProduct.get(l.productName) ?? []), l]);
  const bnNum = (n: number) => (lang === "bn" ? String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]!) : String(n));
  const unit = (u: string) => (lang === "bn" ? (u === "pcs" ? "পিস" : u) : u);
  const blank = (x: string | null) => !x || /^(-|standard|default)$/i.test(x);
  // the colour is left out when the product name already says it ("… – Black"), as a whole word; a size always stays
  const named = (name: string, word: string) => name.toLowerCase().split(/[^\p{L}\p{N}]+/u).includes(word.toLowerCase());
  const size = (l: (typeof lines)[number]) => [blank(l.size) ? null : l.size, blank(l.color) || named(l.productName, l.color!) ? null : l.color].filter(Boolean).join(" / ") || "—";
  const total = lines.reduce((s, l) => s + l.qty, 0);
  const first = lines.filter((l) => l.qty > 0 && l.owed > 0);
  const body = [...byProduct.entries()].map(([p, ls]) => [p, ...ls.map((l) => `  • ${size(l)} — ${bnNum(l.qty)} ${unit(l.unit)}${l.owed > 0 ? " ★" : ""}`)].join("\n")).join("\n\n");
  if (lang === "bn") {
    return [
      "আসসালামু আলাইকুম ভাই,",
      "নিচের মালগুলো রেডি করে দিবেন প্লিজ 🙏",
      "",
      body,
      "",
      `মোট: ${bnNum(total)} পিস`,
      first.length ? "★ চিহ্ন দেওয়াগুলো অর্ডারে আটকে আছে — এগুলো আগে দিবেন।" : null,
      "ধন্যবাদ",
    ].filter((x) => x !== null).join("\n");
  }
  return ["Hello,", "Please get these ready for us:", "", body, "", `Total: ${total} pcs`, first.length ? "★ = customers are waiting — please send these first." : null, "Thank you"].filter((x) => x !== null).join("\n");
}
