import type { Prisma } from "@prisma/client";
import {
  addDays,
  businessDate,
  businessDayStartUtc,
  RETURNS_HISTORY_MAX_DAYS,
  type ReturnPieces,
  type ReturnsHistory,
  type ReturnsHistoryDay,
  type ReturnsHistoryOutcome,
  type ReturnsHistoryParcel,
  type ReturnsHistoryQuery,
  type ReturnsWaitingParcel,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import type { AdminIdentity } from "../../domain/auth/authorization";
import { getTimezone } from "../../domain/config/commerce-settings";
import { parcelQueueWhere } from "../orders/parcel-queues";

/**
 * Returns history — what came back, by store day (Orders › Returns history). Read-only: it reads the receipts the scanner
 * wrote (parcel-receive.service), with their corrections applied, plus parcels that were only scanned back (quick receipt,
 * no inspection yet). Money (value of the pieces back, return charges) only for payments.read.
 */

type Viewer = Pick<AdminIdentity, "permissions">;

const DAY_MS = 86_400_000;
/** "Sent back before" looks this far back from each parcel. */
const REPEAT_WINDOW_MS = 180 * DAY_MS;
/** A search looks through the last year. */
const SEARCH_WINDOW_MS = 365 * DAY_MS;
/** One answer holds at most this many parcels; the newest are kept. */
const MAX_PARCELS = 500;

const ITEM_SELECT = { id: true, productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true, priceSnapshot: true, restockedQuantity: true } as const;
const ORDER_SELECT = {
  id: true,
  orderNumber: true,
  customerName: true,
  customerPhone: true,
  shippingArea: true,
  shippingDistrict: true,
  items: { select: ITEM_SELECT, orderBy: { id: "asc" } },
} as const satisfies Prisma.OrderSelect;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;
type ReceiptLine = { orderItemId: string; good?: number; damaged?: number; missing?: number; wrong?: number; other?: number; cameInstead?: Array<{ label: string; quantity: number }> };
type CorrectionLine = { orderItemId: string; from: "GOOD" | "DAMAGED"; to: "GOOD" | "DAMAGED" | "UNRESOLVED"; quantity: number };

const zero = (): ReturnPieces => ({ good: 0, damaged: 0, missing: 0, wrong: 0 });
const addPieces = (a: ReturnPieces, b: ReturnPieces): ReturnPieces => ({ good: a.good + b.good, damaged: a.damaged + b.damaged, missing: a.missing + b.missing, wrong: a.wrong + b.wrong });
const pieceCount = (p: ReturnPieces) => p.good + p.damaged + p.missing + p.wrong;
const CORRECTION_BUCKET = { GOOD: "good", DAMAGED: "damaged", UNRESOLVED: "missing" } as const;

/** The order filter for a search: order number, phone (any way it's written) or name. */
function searchWhere(q: string): Prisma.OrderWhereInput {
  const digits = q.replace(/\D/g, "");
  return {
    OR: [
      { orderNumber: { contains: q, mode: "insensitive" } },
      { customerName: { contains: q, mode: "insensitive" } },
      ...(digits.length >= 6 ? [{ customerPhone: { contains: digits.slice(-10) } }] : []),
    ],
  };
}

export async function returnsHistory(query: ReturnsHistoryQuery, viewer: Viewer): Promise<ReturnsHistory> {
  const tz = await getTimezone();
  const q = query.q?.trim() || null;
  const now = new Date();
  if (!q) {
    if (query.from > query.to) throw AppError.badRequest("The range ends before it starts", { code: "BAD_RANGE" });
    if (businessDayStartUtc(query.to, tz).getTime() - businessDayStartUtc(query.from, tz).getTime() >= RETURNS_HISTORY_MAX_DAYS * DAY_MS) {
      throw AppError.badRequest(`Pick at most ${RETURNS_HISTORY_MAX_DAYS} days`, { code: "RANGE_TOO_LONG" });
    }
  }
  const start = q ? new Date(now.getTime() - SEARCH_WINDOW_MS) : businessDayStartUtc(query.from, tz);
  const end = q ? now : businessDayStartUtc(addDays(query.to, 1), tz);
  const orderWhere: Prisma.OrderWhereInput = { deletedAt: null, ...(q ? searchWhere(q) : {}) };

  const [receipts, scannedOnly, booked, waiting] = await Promise.all([
    prisma.parcelReceipt.findMany({
      where: { kind: "RECEIPT", createdAt: { gte: start, lt: end }, order: orderWhere },
      orderBy: { createdAt: "desc" },
      take: MAX_PARCELS + 1,
      select: {
        id: true,
        orderId: true,
        outcome: true,
        lines: true,
        note: true,
        createdAt: true,
        admin: { select: { name: true } },
        corrections: { select: { lines: true }, orderBy: { createdAt: "asc" } },
        order: { select: ORDER_SELECT },
      },
    }),
    // Scanned back on a quick receipt and never received on the scanner: still a parcel that came back.
    prisma.order.findMany({
      where: { ...orderWhere, receivedBackAt: { gte: start, lt: end }, parcelReceipts: { none: { kind: "RECEIPT" } } },
      orderBy: { receivedBackAt: "desc" },
      take: MAX_PARCELS + 1,
      select: { ...ORDER_SELECT, receivedBackAt: true, receivedBackBy: { select: { name: true } } },
    }),
    q ? Promise.resolve(0) : prisma.order.count({ where: { deletedAt: null, courierConsignmentId: { not: null }, courierBookedAt: { gte: start, lt: end } } }),
    waitingOnCustomer(now),
  ]);

  const canSeeMoney = viewer.permissions.includes("payments.read");
  const rows: Array<Omit<ReturnsHistoryParcel, "earlierReturns" | "returnCharge"> & { atMs: number }> = [];

  for (const r of receipts) {
    const counts = new Map<string, ReturnPieces>();
    const instead = new Map<string, string[]>();
    for (const l of r.lines as unknown as ReceiptLine[]) {
      counts.set(l.orderItemId, { good: l.good ?? 0, damaged: l.damaged ?? 0, missing: l.missing ?? 0, wrong: (l.wrong ?? 0) + (l.other ?? 0) });
      if (l.cameInstead?.length) instead.set(l.orderItemId, l.cameInstead.map((c) => `${c.quantity} × ${c.label}`));
    }
    for (const c of r.corrections) {
      for (const l of c.lines as unknown as CorrectionLine[]) {
        const p = counts.get(l.orderItemId);
        if (!p) continue;
        p[CORRECTION_BUCKET[l.from]] -= l.quantity;
        p[CORRECTION_BUCKET[l.to]] += l.quantity;
      }
    }
    rows.push(parcelRow(r.order, counts, instead, { key: r.id, receiptId: r.id, at: r.createdAt, by: r.admin?.name ?? null, outcome: (r.outcome ?? "RETURN") as ReturnsHistoryOutcome, note: r.note, corrected: r.corrections.length > 0 }, tz, canSeeMoney));
  }
  for (const o of scannedOnly) {
    const counts = new Map(o.items.map((i) => [i.id, { ...zero(), good: i.restockedQuantity }]));
    rows.push(parcelRow(o, counts, new Map(), { key: `scan:${o.id}`, receiptId: null, at: o.receivedBackAt!, by: o.receivedBackBy?.name ?? null, outcome: "SCANNED", note: null, corrected: false }, tz, canSeeMoney));
  }
  rows.sort((a, b) => b.atMs - a.atMs);
  const truncated = rows.length > MAX_PARCELS;
  const listed = rows.slice(0, MAX_PARCELS);

  const [charges, repeats] = await Promise.all([canSeeMoney ? returnChargesOf(listed.map((p) => p.orderId)) : Promise.resolve(null), repeatReturns(listed)]);

  // A return charge belongs to the order: count it once, on the order's newest receipt in the list.
  const charged = new Set<string>();
  const parcels: ReturnsHistoryParcel[] = listed.map(({ atMs: _atMs, ...p }) => {
    let returnCharge: number | null = null;
    if (charges) {
      returnCharge = charged.has(p.orderId) ? 0 : (charges.get(p.orderId) ?? 0);
      charged.add(p.orderId);
    }
    return { ...p, returnCharge, earlierReturns: repeats.earlier.get(p.key) ?? 0 };
  });

  const byDay = new Map<string, ReturnsHistoryDay>();
  const dayOf = (day: string): ReturnsHistoryDay => {
    let d = byDay.get(day);
    if (!d) byDay.set(day, (d = { day, parcels: 0, pieces: zero(), value: canSeeMoney ? 0 : null, returnCharge: canSeeMoney ? 0 : null }));
    return d;
  };
  if (!q) for (let day = query.from; day <= query.to; day = addDays(day, 1)) dayOf(day);
  for (const p of parcels) {
    const d = dayOf(p.day);
    d.parcels += 1;
    d.pieces = addPieces(d.pieces, p.pieces);
    if (d.value !== null) d.value += p.value ?? 0;
    if (d.returnCharge !== null) d.returnCharge += p.returnCharge ?? 0;
  }
  const days = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));

  return {
    from: q ? businessDate(start, tz) : query.from,
    to: q ? businessDate(now, tz) : query.to,
    searched: q !== null,
    truncated,
    totals: {
      parcels: parcels.length,
      pieces: parcels.reduce((s, p) => addPieces(s, p.pieces), zero()),
      value: canSeeMoney ? round2(parcels.reduce((s, p) => s + (p.value ?? 0), 0)) : null,
      returnCharge: canSeeMoney ? round2(parcels.reduce((s, p) => s + (p.returnCharge ?? 0), 0)) : null,
      notDelivered: parcels.filter((p) => p.outcome === "NOT_DELIVERED").length,
      booked,
    },
    days,
    parcels,
    waiting,
    insights: { items: topItems(parcels), customers: repeats.customers },
  };
}

function parcelRow(
  o: OrderRow,
  counts: Map<string, ReturnPieces>,
  instead: Map<string, string[]>,
  meta: { key: string; receiptId: string | null; at: Date; by: string | null; outcome: ReturnsHistoryOutcome; note: string | null; corrected: boolean },
  tz: string,
  canSeeMoney: boolean,
) {
  const items = o.items
    .map((i) => ({ name: i.productNameSnapshot, size: i.sizeSnapshot, color: i.colorSnapshot, price: Number(i.priceSnapshot), cameInstead: instead.get(i.id) ?? [], ...(counts.get(i.id) ?? zero()) }))
    .filter((i) => pieceCount(i) > 0);
  const pieces = items.reduce((s, i) => addPieces(s, i), zero());
  return {
    key: meta.key,
    receiptId: meta.receiptId,
    orderId: o.id,
    orderNumber: o.orderNumber,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    area: [o.shippingArea, o.shippingDistrict].filter(Boolean).join(", "),
    at: meta.at.toISOString(),
    atMs: meta.at.getTime(),
    day: businessDate(meta.at, tz),
    by: meta.by,
    outcome: meta.outcome,
    items: items.map(({ price: _price, ...i }) => i),
    pieces,
    value: canSeeMoney ? round2(items.reduce((s, i) => s + (i.good + i.damaged) * i.price, 0)) : null,
    note: meta.note,
    corrected: meta.corrected,
  };
}

/** WAITING_MAX parcels, oldest first: received on the scanner with pieces still out (the order is still "To inspect"), read
 * from the latest receipt — what was missing and what came back instead. */
const WAITING_MAX = 50;
async function waitingOnCustomer(now: Date): Promise<ReturnsWaitingParcel[]> {
  const orders = await prisma.order.findMany({
    where: { deletedAt: null, ...parcelQueueWhere("inspectionPending", now), parcelReceipts: { some: { kind: "RECEIPT" } } },
    orderBy: { receivedBackAt: "asc" },
    take: WAITING_MAX,
    select: {
      ...ORDER_SELECT,
      parcelReceipts: { where: { kind: "RECEIPT" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, lines: true } },
    },
  });
  return orders.flatMap((o) => {
    const last = o.parcelReceipts[0];
    if (!last) return [];
    const byItem = new Map((last.lines as unknown as ReceiptLine[]).map((l) => [l.orderItemId, l]));
    const items = o.items.flatMap((i) => {
      const l = byItem.get(i.id);
      const missing = l?.missing ?? 0;
      const wrong = (l?.wrong ?? 0) + (l?.other ?? 0);
      if (!missing && !wrong) return [];
      return [{ name: i.productNameSnapshot, size: i.sizeSnapshot, color: i.colorSnapshot, missing, wrong, cameInstead: (l?.cameInstead ?? []).map((c) => `${c.quantity} × ${c.label}`) }];
    });
    if (!items.length) return [];
    return [{ orderId: o.id, orderNumber: o.orderNumber, customerName: o.customerName, customerPhone: o.customerPhone, since: last.createdAt.toISOString(), items }];
  });
}

/** Return charges recorded on these orders (settled, not reversed). */
async function returnChargesOf(orderIds: string[]): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map();
  const rows = await prisma.payment.groupBy({
    by: ["orderId"],
    where: { orderId: { in: [...new Set(orderIds)] }, purpose: "RETURN_CHARGE", status: "SUCCEEDED" },
    _sum: { amount: true },
  });
  return new Map(rows.flatMap((r) => (r.orderId ? [[r.orderId, round2(Number(r._sum.amount ?? 0))] as const] : [])));
}

/**
 * Customers who send parcels back again and again. For each listed parcel: how many other orders of the same phone came
 * back in the 180 days before it. Plus the phones with two or more returned orders in the last 180 days.
 */
async function repeatReturns(parcels: Array<{ key: string; orderId: string; customerPhone: string; customerName: string; atMs: number }>) {
  const earlier = new Map<string, number>();
  if (parcels.length === 0) return { earlier, customers: [] };
  const phones = [...new Set(parcels.map((p) => p.customerPhone).filter(Boolean))];
  const since = new Date(Math.min(...parcels.map((p) => p.atMs)) - REPEAT_WINDOW_MS);
  const orders = await prisma.order.findMany({
    where: {
      deletedAt: null,
      customerPhone: { in: phones },
      OR: [{ receivedBackAt: { gte: since } }, { parcelReceipts: { some: { kind: "RECEIPT", createdAt: { gte: since } } } }],
    },
    select: {
      id: true,
      customerPhone: true,
      receivedBackAt: true,
      parcelReceipts: { where: { kind: "RECEIPT" }, select: { createdAt: true }, orderBy: { createdAt: "asc" }, take: 1 },
    },
  });
  const backAt = new Map<string, Array<{ orderId: string; at: number }>>();
  for (const o of orders) {
    const at = (o.parcelReceipts[0]?.createdAt ?? o.receivedBackAt)?.getTime();
    if (at === undefined) continue;
    const list = backAt.get(o.customerPhone) ?? [];
    list.push({ orderId: o.id, at });
    backAt.set(o.customerPhone, list);
  }
  for (const p of parcels) {
    const list = backAt.get(p.customerPhone) ?? [];
    earlier.set(p.key, list.filter((x) => x.orderId !== p.orderId && x.at < p.atMs && x.at >= p.atMs - REPEAT_WINDOW_MS).length);
  }
  const recent = Date.now() - REPEAT_WINDOW_MS;
  const names = new Map(parcels.map((p) => [p.customerPhone, p.customerName]));
  const customers = phones
    .map((phone) => ({ phone, name: names.get(phone) ?? "", parcels: (backAt.get(phone) ?? []).filter((x) => x.at >= recent).length }))
    .filter((c) => c.parcels >= 2)
    .sort((a, b) => b.parcels - a.parcels)
    .slice(0, 10);
  return { earlier, customers };
}

/** What comes back most: pieces per product, size and colour. */
function topItems(parcels: ReturnsHistoryParcel[]) {
  const tally = new Map<string, { name: string; size: string | null; color: string | null; pieces: number }>();
  for (const p of parcels) {
    for (const i of p.items) {
      const k = [i.name, i.size ?? "", i.color ?? ""].join("|");
      const t = tally.get(k) ?? { name: i.name, size: i.size, color: i.color, pieces: 0 };
      t.pieces += pieceCount(i);
      tally.set(k, t);
    }
  }
  return [...tally.values()].sort((a, b) => b.pieces - a.pieces || a.name.localeCompare(b.name)).slice(0, 5);
}

const round2 = (n: number) => Math.round(n * 100) / 100;
