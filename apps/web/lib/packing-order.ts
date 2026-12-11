/**
 * Packing order for shipping labels (docs/superpowers/plans/2026-12-11-print-packing-programme.md, phase 2): orders of a
 * single item go together by product → colour → size, the way they are taken off the shelf; orders with several
 * different items come last. A separator label can be printed in front of each group.
 */

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL", "5XL"];
const SIZE_ALIAS: Record<string, string> = { "2XL": "XXL", "3XL": "XXXL", XXXXL: "4XL" };

/** Letter sizes in shelf order; numbers after them; anything else last. */
export function sizeRank(size: string | null | undefined): number {
  const s = (size ?? "").trim().toUpperCase();
  const i = SIZE_ORDER.indexOf(SIZE_ALIAS[s] ?? s);
  if (i >= 0) return i;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? 100 + n : 1000;
}

export interface PackableItem {
  productNameSnapshot: string;
  colorSnapshot: string | null;
  sizeSnapshot: string | null;
  quantity: number;
}
export interface PackableOrder {
  id: string;
  items: PackableItem[];
}

export interface PackGroup {
  key: string;
  /** "Sleeveless · Black · L", or "Mixed orders". */
  title: string;
  productName: string | null;
  color: string | null;
  size: string | null;
  orderIds: string[];
  units: number;
  mixed: boolean;
}

export const MIXED_GROUP_KEY = "mixed";
const keyOf = (i: PackableItem) => `${i.productNameSnapshot}\u0000${i.colorSnapshot ?? ""}\u0000${i.sizeSnapshot ?? ""}`;

export function groupForPacking(orders: PackableOrder[]): PackGroup[] {
  const groups = new Map<string, PackGroup>();
  const mixed: PackGroup = { key: MIXED_GROUP_KEY, title: "Mixed orders", productName: null, color: null, size: null, orderIds: [], units: 0, mixed: true };
  for (const o of orders) {
    const units = o.items.reduce((n, i) => n + i.quantity, 0);
    const keys = new Set(o.items.map(keyOf));
    const first = o.items[0];
    if (keys.size !== 1 || !first) {
      mixed.orderIds.push(o.id);
      mixed.units += units;
      continue;
    }
    const key = keyOf(first);
    const g = groups.get(key) ?? {
      key,
      title: [first.productNameSnapshot, first.colorSnapshot, first.sizeSnapshot].filter(Boolean).join(" · "),
      productName: first.productNameSnapshot,
      color: first.colorSnapshot,
      size: first.sizeSnapshot,
      orderIds: [],
      units: 0,
      mixed: false,
    };
    g.orderIds.push(o.id);
    g.units += units;
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort(
    (a, b) =>
      (a.productName ?? "").localeCompare(b.productName ?? "") ||
      (a.color ?? "").localeCompare(b.color ?? "") ||
      sizeRank(a.size) - sizeRank(b.size) ||
      (a.size ?? "").localeCompare(b.size ?? ""),
  );
  return mixed.orderIds.length ? [...sorted, mixed] : sorted;
}

const SEPARATOR_PREFIX = "sep:";
export const separatorId = (groupKey: string) => `${SEPARATOR_PREFIX}${groupKey}`;
export const isSeparatorId = (id: string) => id.startsWith(SEPARATOR_PREFIX);
export const groupKeyOfSeparator = (id: string) => id.slice(SEPARATOR_PREFIX.length);

/** The label slots in print order: [separator,] each order × copies, group after group. */
export function packingSequence(groups: PackGroup[], opts: { copies: number; separators: boolean }): string[] {
  const out: string[] = [];
  for (const g of groups) {
    if (opts.separators) out.push(separatorId(g.key));
    for (const id of g.orderIds) for (let c = 0; c < opts.copies; c++) out.push(id);
  }
  return out;
}
