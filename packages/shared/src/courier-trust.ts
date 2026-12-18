/**
 * Courier trust (2026-12-08, the Courier record card): how likely a COD parcel to this phone is delivered, from
 * Steadfast's cross-shop record and this store's own history with the phone, as one level, plain reasons and one piece
 * of advice. Pure and shared, so the order list, the order page, the customer page and the caller card say the same
 * thing — and the same arithmetic as the Tahafi chat app (its src/worker/trust/scoring.ts), so both apps agree.
 *
 *   likely delivered = (courier delivered + w × store delivered + k × typical)
 *                    ÷ (courier finished  + w × store finished  + k)
 *
 * - k (priorWeight): with little history the rate leans on the typical rate, so one returned parcel is not "0%".
 * - w (storeWeight): a parcel with THIS store says more than one with another shop.
 * - Other merchants' reports never make a number Risky on their own; they only lift Safe to Watch.
 * A signal for a person to look at, never a block.
 */

export interface FraudCategory {
  name: string;
  count: number | null;
}

const finiteOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;

/** Steadfast's fraud_categories in any shape seen or likely: strings, { name|category|type|title|label, count|total|value }
 * objects, or a { name: count } map. Unnamed entries are dropped. */
export function parseFraudCategories(raw: unknown): FraudCategory[] {
  const out: FraudCategory[] = [];
  const push = (name: unknown, count: unknown) => {
    const n = typeof name === "string" ? name.trim() : "";
    if (n) out.push({ name: n.slice(0, 80), count: finiteOrNull(count) });
  };
  if (Array.isArray(raw)) {
    for (const x of raw) {
      if (typeof x === "string") push(x, null);
      else if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        push(o.name ?? o.category ?? o.type ?? o.title ?? o.label, o.count ?? o.total ?? o.value ?? o.reports);
      }
    }
  } else if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) push(k, v);
  }
  return out.slice(0, 20);
}

export type CourierTrustLevel = "SAFE" | "WATCH" | "RISKY" | "NEW" | "UNCHECKED";
export type CourierTrustAdvice = "send" | "call" | "advance" | "check";

export const COURIER_TRUST_LEVEL_LABEL: Record<CourierTrustLevel, string> = {
  SAFE: "Safe",
  WATCH: "Watch",
  RISKY: "Risky",
  NEW: "New buyer",
  UNCHECKED: "Not checked",
};

export const COURIER_TRUST_ADVICE_TEXT: Record<CourierTrustAdvice, string> = {
  send: "Fine to send.",
  call: "Call the customer before sending.",
  advance: "Ask for the delivery charge in advance.",
  check: "Check the courier record before sending.",
};

/** The same defaults as the chat app's Courier check settings. */
export const COURIER_TRUST_DEFAULTS = { safeFrom: 80, riskyBelow: 55, typicalPct: 85, priorWeight: 4, storeWeight: 3, returnsWatch: 3 } as const;

export interface CourierTrustScore {
  successRate: number | null;
  totalParcels: number;
  /** Exact counts when Steadfast gave them; null otherwise (then they are estimated from the rate). */
  successParcels: number | null;
  cancelledParcels: number | null;
  fraudReports: number | null;
  doubtfulReports?: boolean | null;
  fraudCategories?: FraudCategory[] | null;
}

export interface CourierTrustHistory {
  delivered: number;
  partial?: number;
  refused: number;
  cancelledBeforeBooking?: number;
}

export interface CourierTrust {
  level: CourierTrustLevel;
  /** Likely delivered, 0-100; null with nothing to go on. */
  pct: number | null;
  /** Fewer than 3 finished parcels anywhere: the rate leans on the typical one. */
  lowData: boolean;
  /** Steadfast parcels across all shops; `exact` false when only the rate was known (counts estimated from it). */
  courier: { delivered: number; returned: number; parcels: number; exact: boolean } | null;
  /** This store's finished orders with the phone. */
  store: { delivered: number; refused: number };
  reports: { count: number; doubtful: boolean; categories: FraudCategory[] };
  reasons: string[];
  advice: CourierTrustAdvice;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function courierTrust(input: { score: CourierTrustScore | null | undefined; history?: CourierTrustHistory | null }, t = COURIER_TRUST_DEFAULTS): CourierTrust {
  const s = input.score ?? null;
  const h = input.history ?? null;
  const storeDelivered = (h?.delivered ?? 0) + (h?.partial ?? 0);
  const storeRefused = h?.refused ?? 0;

  let courier: CourierTrust["courier"] = null;
  if (s && s.successRate !== null && s.totalParcels > 0) {
    if (s.successParcels !== null && s.cancelledParcels !== null) {
      courier = { delivered: s.successParcels, returned: s.cancelledParcels, parcels: s.successParcels + s.cancelledParcels, exact: true };
    } else {
      const delivered = Math.round((s.totalParcels * s.successRate) / 100);
      courier = { delivered, returned: s.totalParcels - delivered, parcels: s.totalParcels, exact: false };
    }
  }
  const reports = { count: s?.fraudReports ?? 0, doubtful: s?.doubtfulReports === true, categories: s?.fraudCategories ?? [] };

  const cDelivered = courier?.delivered ?? 0;
  const cReturned = courier?.returned ?? 0;
  const storeFinished = storeDelivered + storeRefused;
  const finished = cDelivered + cReturned + storeFinished;
  const lowData = finished < 3;
  const k = t.priorWeight;
  const w = t.storeWeight;
  const pct = finished === 0 ? null : Math.round(((cDelivered + w * storeDelivered + k * (t.typicalPct / 100)) / (cDelivered + cReturned + w * storeFinished + k)) * 100);

  const reasons: string[] = [];
  if (courier) reasons.push(`${courier.exact ? "" : "About "}${courier.delivered} of ${plural(courier.parcels, "Steadfast parcel")} delivered, across all shops`);
  else if (s) reasons.push("No parcels with Steadfast yet");
  if (storeFinished) reasons.push(`Here: ${storeDelivered} delivered${storeRefused ? `, ${storeRefused} refused` : ""}`);
  if (reports.count) reasons.push(`${plural(reports.count, "fraud report")} by other merchants${reports.doubtful ? " (Steadfast marks them doubtful)" : ""}`);
  if (finished > 0 && lowData) reasons.push(`Little history: the rate leans on the usual ${t.typicalPct}%`);

  let level: CourierTrustLevel;
  if (finished === 0) level = s ? "NEW" : "UNCHECKED";
  else {
    level = pct! >= t.safeFrom ? "SAFE" : pct! < t.riskyBelow ? "RISKY" : "WATCH";
    const atLeast = (min: "WATCH" | "RISKY") => {
      if (level === "SAFE" || (level === "WATCH" && min === "RISKY")) level = min;
    };
    if (cReturned >= t.returnsWatch) atLeast("WATCH");
    if (storeRefused >= 2) atLeast("RISKY");
    else if (storeRefused === 1) atLeast("WATCH");
    // Delivered here before and never refused here: this store's own record wins over a middling cross-shop rate.
    if (storeDelivered >= 1 && storeRefused === 0 && level === "WATCH" && pct! >= t.riskyBelow && cReturned < t.returnsWatch) level = "SAFE";
  }
  if (reports.count > 0 && !reports.doubtful && level === "SAFE") level = "WATCH";
  if (reports.count > 0 && level === "NEW") level = "WATCH";

  const advice: CourierTrustAdvice = level === "SAFE" ? "send" : level === "RISKY" ? "advance" : level === "UNCHECKED" ? "check" : "call";
  return { level, pct, lowData, courier, store: { delivered: storeDelivered, refused: storeRefused }, reports, reasons, advice };
}
