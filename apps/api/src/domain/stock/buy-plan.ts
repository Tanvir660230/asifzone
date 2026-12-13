/**
 * The buy list's arithmetic (stock page phase 4, owner 2026-12-02) — pure, so every store gets the same rules:
 *
 *   demand    units out per day over the last weeks, each day weighted by recency (half-life in days), plus how much a
 *             day swings around that (the weighted standard deviation)
 *   quantity  per day × (days to arrive + days to cover) + a margin for the swing (z × sd × √(days to arrive + cover))
 *             + what is owed to customers − what is free, rounded up, never below 0
 *   pieces    a piece target ("bring 32") is spread a piece at a time: what is owed first, then whatever runs out soonest
 *   lead      a supplier's days from ordering to receiving, learned as the median of its receipts
 *   sizes     a new colour or a fresh batch: pieces split by each size's share of the product family's sales
 *
 * What counts as demand (Tahafi 2026-12-14 — a 100-piece wholesale order read as 15 a day on single sizes):
 *   - a cancellation or a return counts on the day its order was placed, so it takes back that order, not a later day
 *   - a bulk order (BULK_ORDER_PIECES or more) and a free order (samples, swaps) are one-offs, not the daily pace
 *   - an order still open counts at the share that usually ends up kept (lossRate, learned from settled orders)
 *   - a day a size that cannot sell past its shelf had none to sell is left out — no stock is not no demand
 *   - ads move demand by half their change against what the recent sales already saw, within −20% / +25%
 */
import { addDays } from "@clothing-brand/shared";

export const BULK_ORDER_PIECES = 10;
/** Orders this old have mostly settled (delivered, cancelled or back): the loss rate is learned from them. */
export const SETTLE_AFTER_DAYS = 14;
export const ADS_ELASTICITY = 0.5;
export const SAFETY_Z = 1; // ≈ 84% of days covered without running out — a shop that restocks every few days needs no more

export function demandOf(daily: number[], halfLifeDays: number): { perDay: number; sd: number } {
  if (!daily.length) return { perDay: 0, sd: 0 };
  const n = daily.length;
  let wSum = 0;
  let xSum = 0;
  const weights = daily.map((_, i) => Math.pow(0.5, (n - 1 - i) / halfLifeDays)); // newest = 1
  daily.forEach((x, i) => {
    wSum += weights[i]!;
    xSum += weights[i]! * x;
  });
  const perDay = wSum ? xSum / wSum : 0;
  let v = 0;
  daily.forEach((x, i) => {
    v += weights[i]! * (x - perDay) ** 2;
  });
  const sd = wSum ? Math.sqrt(v / wSum) : 0;
  return { perDay: Math.round(perDay * 1000) / 1000, sd: Math.round(sd * 1000) / 1000 };
}

export function planQuantity(i: { perDay: number; sd: number; leadDays: number; coverDays: number; free: number; owed: number; z?: number }): number {
  const days = Math.max(0, i.leadDays) + Math.max(0, i.coverDays);
  const margin = (i.z ?? SAFETY_Z) * i.sd * Math.sqrt(days);
  const need = i.perDay * days + margin + i.owed - Math.max(0, i.free);
  return Math.max(0, Math.ceil(need - 1e-9));
}

export interface Allocatable { id: string; suggested: number; owed: number; daysLeft: number | null }

/** Spreads a piece target over the lines: what is owed first (always, even past the target), then one piece at a time
 * to the line that would run out soonest (its days left after the pieces already given), never past its suggestion. */
export function allocatePieces(lines: Allocatable[], target: number): Map<string, number> {
  const out = new Map<string, number>(lines.map((l) => [l.id, Math.min(l.owed, Math.max(l.suggested, l.owed))]));
  let given = [...out.values()].reduce((a, b) => a + b, 0);
  const pace = new Map(lines.map((l) => [l.id, l.daysLeft === null ? null : l.suggested > 0 ? Math.max(0.1, l.suggested / Math.max(1, 3 + (l.daysLeft ?? 0))) : null]));
  while (given < target) {
    let best: Allocatable | null = null;
    let bestScore = Infinity;
    for (const l of lines) {
      const have = out.get(l.id)!;
      if (have >= l.suggested) continue;
      // days this line would last with what it has been given: fewer = more urgent
      const p = pace.get(l.id) ?? 0.1;
      const score = (l.daysLeft ?? 99) + (have - l.owed) / p;
      if (score < bestScore) {
        bestScore = score;
        best = l;
      }
    }
    if (!best) break;
    out.set(best.id, out.get(best.id)! + 1);
    given += 1;
  }
  return out;
}

export function learnedLeadDays(days: number[]): number | null {
  if (!days.length) return null;
  const s = [...days].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

/** Pieces per size by each size's share of sales (largest remainder), at least one each when there are enough pieces. */
export function sizeCurve(sold: Record<string, number>, pieces: number): Record<string, number> {
  const sizes = Object.keys(sold);
  if (!sizes.length || pieces <= 0) return Object.fromEntries(sizes.map((s) => [s, 0]));
  const total = sizes.reduce((a, s) => a + Math.max(0, sold[s]!), 0);
  const floorOne = pieces >= sizes.length;
  const base = floorOne ? 1 : 0;
  const left = pieces - base * sizes.length;
  const raw = sizes.map((s) => ({ s, exact: total > 0 ? (Math.max(0, sold[s]!) / total) * left : left / sizes.length }));
  const out: Record<string, number> = Object.fromEntries(raw.map((r) => [r.s, base + Math.floor(r.exact)]));
  let rest = pieces - Object.values(out).reduce((a, b) => a + b, 0);
  for (const r of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1))) {
    if (rest <= 0) break;
    out[r.s]! += 1;
    rest -= 1;
  }
  return out;
}

/** Share of ordered pieces that ended cancelled or returned, from settled orders; null when there are too few to tell. */
export function lossRate(s: { ordered: number; lost: number }, minSample = 30): number | null {
  if (s.ordered < minSample) return null;
  return Math.round(Math.min(0.7, Math.max(0, s.lost / s.ordered)) * 1000) / 1000;
}

/** A day's demand: what its settled orders really took, plus what its open orders will likely keep. */
export function expectedOut(d: { settled: number; open: number }, loss: number | null): number {
  return Math.max(0, d.settled) + Math.max(0, d.open) * (1 - (loss ?? 0));
}

/**
 * Days (oldest → newest, the last is today) on which the size had nothing to sell and sold nothing: its stock at the start
 * of each day is rebuilt backwards from today's, the day's own net change taken off. Such a day says nothing about demand.
 */
export function outOfStockDays(days: string[], netByDay: Map<string, number>, stockNow: number, outByDay: Map<string, number>): Set<string> {
  const out = new Set<string>();
  let closing = stockNow;
  for (let k = days.length - 1; k >= 0; k--) {
    const day = days[k]!;
    const opening = closing - (netByDay.get(day) ?? 0);
    if (opening <= 0 && (outByDay.get(day) ?? 0) <= 0) out.add(day);
    closing = opening;
  }
  return out;
}

/**
 * How ads move demand: the last 3 days' spend against the spend the recent sales already reflect (weighted the same way
 * as demand), at half the change — sales don't double when spend does — between −20% and +25%. Recent days not synced
 * yet leave demand alone.
 */
export function adsFactorOf(spend: Map<string, number>, today: string, halfLifeDays: number): { factor: number; note: string | null } {
  const none = { factor: 1, note: null };
  const days = [...spend.keys()].filter((d) => d < today).sort();
  if (days.length < 7) return none;
  const recentDays = [1, 2, 3].map((k) => addDays(today, -k));
  if (recentDays.filter((d) => spend.has(d)).length < 2) return none;
  const recent = recentDays.reduce((a, d) => a + (spend.get(d) ?? 0), 0) / 3;
  const first = days[0]!;
  let w = 0;
  let x = 0;
  for (let k = 1; k <= 56; k++) {
    const d = addDays(today, -k);
    if (d < first) break;
    const weight = Math.pow(0.5, (k - 1) / halfLifeDays);
    w += weight;
    x += weight * (spend.get(d) ?? 0);
  }
  const base = w ? x / w : 0;
  if (base <= 0) return none;
  const raw = recent / base;
  const factor = Math.round(Math.min(1.25, Math.max(0.8, 1 + ADS_ELASTICITY * (raw - 1))) * 100) / 100;
  if (Math.abs(factor - 1) < 0.05) return none;
  const spendPct = Math.round((raw - 1) * 100);
  const pct = Math.round((factor - 1) * 100);
  return { factor, note: `Ads ${spendPct > 0 ? "up" : "down"} ${Math.abs(spendPct)}% these 3 days against recent weeks — demand ${pct > 0 ? "raised" : "lowered"} ${Math.abs(pct)}% to match` };
}
