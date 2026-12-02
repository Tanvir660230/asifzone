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
 */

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
