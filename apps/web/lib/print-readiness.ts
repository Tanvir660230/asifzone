import type { OrderPrintReadiness } from "@clothing-brand/shared";

/** Print in-stock orders first (docs/WAREHOUSE_OPERATIONS.md §3.5): the print page's groups and its first selection. */

export type ReadinessMap = Record<string, OrderPrintReadiness>;

export interface ReadinessGroups {
  /** Every piece on the shelf, confirmed, not on hold — print these. */
  ready: string[];
  /** Confirmed, but a piece is not on the shelf yet. */
  waiting: string[];
  /** Not confirmed, on hold, or not checked — look before printing. */
  check: string[];
}

export function groupByReadiness(orderIds: string[], map: ReadinessMap): ReadinessGroups {
  const out: ReadinessGroups = { ready: [], waiting: [], check: [] };
  for (const id of orderIds) {
    const state = map[id]?.state;
    if (state === "READY") out.ready.push(id);
    else if (state === "SHORT") out.waiting.push(id);
    else out.check.push(id);
  }
  return out;
}

export type ReadinessCheck = { status: "pending" } | { status: "error" } | { status: "success"; orders: ReadinessMap };

/** The selection the page opens with: the ready orders; every order if the check failed; null while it is loading. */
export function firstSelection(orderIds: string[], check: ReadinessCheck): string[] | null {
  if (check.status === "pending") return null;
  if (check.status === "error") return orderIds;
  return groupByReadiness(orderIds, check.orders).ready;
}

/** The selected orders that are not ready to print (empty when the check is not known). */
export function notReadyIn(orderIds: string[], selected: Set<string>, map: ReadinessMap | undefined): string[] {
  if (!map) return [];
  return orderIds.filter((id) => selected.has(id) && map[id]?.state !== "READY");
}

export const READINESS_WORD: Record<OrderPrintReadiness["state"], string> = {
  READY: "Ready",
  SHORT: "Waiting for stock",
  UNCONFIRMED: "Not confirmed",
  HELD: "On hold",
};

/** "Black · L" — the piece a line needs, for a short list. */
export function pieceName(m: { color: string; size: string }): string {
  return [m.color, m.size].filter((s) => s && s.trim()).join(" · ");
}
