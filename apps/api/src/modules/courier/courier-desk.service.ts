/**
 * Courier desk (docs/COURIER_BRIDGE.md §3.2) — everything Steadfast needs from a person, on one page:
 *   panel     what only the Steadfast panel can do (approvals, cancel requests, "tell the courier" changes, COD cut on the way)
 *   returns   parcels coming back, the lists Steadfast says it handed back, and the parcels of those lists nobody scanned
 *   money     balance, payouts (ready / paid), payout requests
 *   pickups   recent pickup requests and whether "Call a pickup" is set up
 * Read-only except the asks at the bottom (each one explicit, one person, one tap): a COD change for a booked parcel, a
 * pickup, a return request, and the note on a parcel that never got scanned. Nothing here moves money, stock or status.
 */
import { Prisma } from "@prisma/client";
import { formatMoney, type CourierCodChangeReason } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { recordAudit } from "../../lib/audit";
import { captureError } from "../../lib/observability/error-capture";
import { getCurrency } from "../../domain/config/commerce-settings";
import { getProviders } from "../../providers/registry";
import { ProviderNotConfiguredError } from "../../providers/errors";
import { mergeExpectation } from "./courier-bridge.service";
import { readPickupSettings, writePickupSettings } from "../settings/settings.service";
import { autoPickupSettings } from "./auto-pickup-settings";
import { steadfastTime } from "./courier-signals";

const APPROVAL_STATUSES = ["delivered_approval_pending", "partial_delivered_approval_pending", "cancelled_approval_pending", "unknown_approval_pending"];
const FINISHED_ORDER = ["DELIVERED", "CANCELLED", "RETURNED", "REFUNDED", "PARTIALLY_DELIVERED"] as const;

const orderCard = {
  id: true,
  orderNumber: true,
  status: true,
  customerName: true,
  customerPhone: true,
  total: true,
  courierConsignmentId: true,
  courierTrackingLink: true,
  courierStatus: true,
  courierCodBooked: true,
  courierCodNow: true,
  courierCodSource: true,
  courierCodAt: true,
  courierUpdateNote: true,
  courierUpdateAt: true,
  courierUpdateExpect: true,
  courierCancelNote: true,
  courierCancelVerify: true,
  courierCancelRequestAt: true,
  courierReturnStatus: true,
  courierReturnStatusAt: true,
  statusChangedAt: true,
  receivedBackAt: true,
} satisfies Prisma.OrderSelect;
type OrderCardRow = Prisma.OrderGetPayload<{ select: typeof orderCard }>;

export interface DeskOrder {
  id: string;
  orderNumber: string;
  status: string;
  customerName: string;
  customerPhone: string;
  total: number;
  consignmentId: string | null;
  trackingLink: string | null;
  courierStatus: string | null;
  codBooked: number | null;
  codNow: number | null;
  codSource: string | null;
  codAt: string | null;
  updateNote: string | null;
  updateAt: string | null;
  /** What the panel must still show for "tell the courier" to clear by itself (null: a person ticks it). */
  waitingFor: string[] | null;
  cancelNote: string | null;
  cancelApproved: boolean;
  cancelAt: string | null;
  returnStatus: string | null;
  returnStatusAt: string | null;
  since: string | null;
}

function card(o: OrderCardRow): DeskOrder {
  const e = o.courierUpdateExpect as Record<string, unknown> | null;
  const waiting = e ? (["cod", "phone", "address", "name", "note"] as const).filter((k) => e[k] !== undefined && e[k] !== null) : null;
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    total: Number(o.total),
    consignmentId: o.courierConsignmentId,
    trackingLink: o.courierTrackingLink,
    courierStatus: o.courierStatus,
    codBooked: o.courierCodBooked === null ? null : Number(o.courierCodBooked),
    codNow: o.courierCodNow === null ? null : Number(o.courierCodNow),
    codSource: o.courierCodSource,
    codAt: o.courierCodAt?.toISOString() ?? null,
    updateNote: o.courierUpdateNote,
    updateAt: o.courierUpdateAt?.toISOString() ?? null,
    waitingFor: waiting && waiting.length && !(e && e.manual === true) ? waiting : null,
    cancelNote: o.courierCancelNote,
    cancelApproved: o.courierCancelVerify === 3,
    cancelAt: o.courierCancelRequestAt?.toISOString() ?? null,
    returnStatus: o.courierReturnStatus,
    returnStatusAt: o.courierReturnStatusAt?.toISOString() ?? null,
    since: o.statusChangedAt?.toISOString() ?? null,
  };
}

export interface DeskHandover {
  id: string;
  acceptedAt: string;
  itemCount: number;
  scanned: number;
  resolved: number;
  missing: Array<{ id: string; consignmentId: string; invoice: string | null; orderId: string | null; orderNumber: string | null; customerName: string | null; status: string | null }>;
}

export interface DeskPayout {
  id: string;
  amount: number | null;
  net: number | null;
  status: string | null;
  createdAt: string | null;
  paidAt: string | null;
}

export interface CourierDesk {
  connected: boolean;
  /** Steadfast pushes something within the last 3 days (else the webhook is likely not set up on this store). */
  webhookAlive: boolean;
  panel: {
    approvals: DeskOrder[];
    cancelRequests: DeskOrder[];
    tellCourier: DeskOrder[];
    codCutOnTheWay: DeskOrder[];
  };
  returns: {
    coming: DeskOrder[];
    handovers: DeskHandover[];
    missingCount: number;
  };
  money: {
    balance: number | null;
    payouts: DeskPayout[];
    lastPayoutRequestAt: string | null;
    error: string | null;
  };
  pickups: {
    configured: boolean;
    address: string | null;
    stationName: string | null;
    phone: string | null;
    /** The id of the pickup address in the Steadfast panel: Steadfast refuses a pickup without it. */
    addressId: number | null;
    recent: Array<{ at: string; location: string | null; quantity: number | null }>;
    /** The daily automatic pickup (Settings › Integrations › Steadfast); time is minutes after midnight, days 0 = Sunday. */
    auto: { on: boolean; time: number; days: number[]; minParcels: number };
  };
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

/** Steadfast's payout list as the desk shows it ({ payments: [{ payment_id, amount, total, status_label, created_at, paid_at }] }),
 * newest first — Steadfast lists them oldest first. */
export function deskPayoutsOf(data: unknown, limit = 6): DeskPayout[] {
  const o = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const rows = Array.isArray(data) ? data : Array.isArray(o.payments) ? o.payments : Array.isArray(o.data) ? o.data : [];
  const out: DeskPayout[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = text(r.payment_id ?? r.id);
    if (!id) continue;
    out.push({
      id,
      amount: num(r.amount),
      net: num(r.total),
      status: text(r.status_label ?? r.status)?.toLowerCase() ?? null,
      createdAt: text(r.created_at),
      paidAt: text(r.paid_at),
    });
  }
  const when = (p: DeskPayout) => p.createdAt ?? p.paidAt ?? "";
  return out.sort((x, y) => when(y).localeCompare(when(x))).slice(0, limit);
}

async function moneySection(withMoney: boolean): Promise<CourierDesk["money"] & { connected: boolean }> {
  const lastRequest = await prisma.courierWebhookEvent.findFirst({ where: { notificationType: "payment_request" }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true, payload: true } });
  const lastPayoutRequestAt = lastRequest ? (steadfastTime((lastRequest.payload as Record<string, unknown> | null)?.updated_at) ?? lastRequest.receivedAt).toISOString() : null;
  if (!withMoney) return { connected: true, balance: null, payouts: [], lastPayoutRequestAt, error: null };
  const courier = getProviders().courier;
  try {
    const [balance, payouts] = await Promise.all([courier.balance(), courier.payouts()]);
    return { connected: true, balance, payouts: deskPayoutsOf(payouts), lastPayoutRequestAt, error: null };
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError || (err instanceof AppError && /not configured/i.test(err.message))) {
      return { connected: false, balance: null, payouts: [], lastPayoutRequestAt, error: null };
    }
    captureError(err, { msg: "[courier-desk] balance / payouts failed:" });
    return { connected: true, balance: null, payouts: [], lastPayoutRequestAt, error: "Couldn't reach Steadfast for the balance and payouts — try again in a minute." };
  }
}

export async function handoverSummaries(opts: { days?: number; limit?: number } = {}): Promise<DeskHandover[]> {
  const since = new Date(Date.now() - (opts.days ?? 30) * 86_400_000);
  const lists = await prisma.courierReturnHandover.findMany({
    where: { acceptedAt: { gte: since } },
    orderBy: { acceptedAt: "desc" },
    take: opts.limit ?? 20,
    include: { parcels: true },
  });
  const orderIds = [...new Set(lists.flatMap((l) => l.parcels.map((p) => p.orderId).filter((x): x is string => Boolean(x))))];
  const consignments = [...new Set(lists.flatMap((l) => l.parcels.filter((p) => !p.orderId).map((p) => p.consignmentId)))];
  const orders = await prisma.order.findMany({
    where: { OR: [{ id: { in: orderIds } }, { courierConsignmentId: { in: consignments } }] },
    select: { id: true, orderNumber: true, customerName: true, status: true, receivedBackAt: true, courierConsignmentId: true },
  });
  const byId = new Map(orders.map((o) => [o.id, o]));
  const byConsignment = new Map(orders.map((o) => [o.courierConsignmentId, o]));
  return lists.map((l) => {
    let scanned = 0;
    let resolved = 0;
    const missing: DeskHandover["missing"] = [];
    for (const p of l.parcels) {
      const o = (p.orderId ? byId.get(p.orderId) : undefined) ?? byConsignment.get(p.consignmentId);
      if (o?.receivedBackAt) scanned++;
      else if (p.resolvedAt) resolved++;
      else missing.push({ id: p.id, consignmentId: p.consignmentId, invoice: p.invoice, orderId: o?.id ?? null, orderNumber: o?.orderNumber ?? null, customerName: o?.customerName ?? null, status: o?.status ?? null });
    }
    return { id: l.id, acceptedAt: l.acceptedAt.toISOString(), itemCount: l.itemCount, scanned, resolved, missing };
  });
}

export async function courierDesk(opts: { money?: boolean } = {}): Promise<CourierDesk> {
  const live = { deletedAt: null, courierConsignmentId: { not: null } } satisfies Prisma.OrderWhereInput;
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [approvals, cancelRequests, tellCourier, cutCandidates, coming, handovers, money, settings, pickups, lastPush] = await Promise.all([
    prisma.order.findMany({ where: { ...live, courierStatus: { in: APPROVAL_STATUSES } }, select: orderCard, orderBy: { courierStatusSyncedAt: "asc" }, take: 100 }),
    prisma.order.findMany({
      where: { ...live, courierCancelRequestAt: { gte: new Date(Date.now() - 14 * 86_400_000) }, status: { notIn: [...FINISHED_ORDER] }, NOT: { courierCancelVerify: 3 } },
      select: orderCard,
      orderBy: { courierCancelRequestAt: "desc" },
      take: 100,
    }),
    prisma.order.findMany({ where: { deletedAt: null, courierUpdateNeeded: true }, select: orderCard, orderBy: { courierUpdateAt: "asc" }, take: 100 }),
    prisma.order.findMany({
      where: { ...live, status: "SHIPPED", paymentMethod: "COD", courierCodNow: { not: null }, courierCodAt: { gte: weekAgo }, courierUpdateNeeded: false },
      select: orderCard,
      orderBy: { courierCodAt: "desc" },
      take: 100,
    }),
    prisma.order.findMany({
      where: { ...live, receivedBackAt: null, courierReturnStatus: { not: null }, courierReturnStatusAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
      select: orderCard,
      orderBy: { courierReturnStatusAt: "desc" },
      take: 150,
    }),
    handoverSummaries(),
    moneySection(opts.money !== false),
    readPickupSettings(),
    prisma.courierWebhookEvent.findMany({ where: { notificationType: "pickup_request" }, orderBy: { receivedAt: "desc" }, take: 5, select: { receivedAt: true, payload: true } }),
    prisma.courierWebhookEvent.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
  ]);
  // A cut on the way: Steadfast's figure is below what the parcel was booked for (the rider / hub / panel lowered it) —
  // usually a refusal or a bargain at the door, worth a call before the parcel comes back.
  const codCutOnTheWay = cutCandidates.filter((o) => o.courierCodNow !== null && o.courierCodBooked !== null && o.courierCodNow.lt(o.courierCodBooked));
  const auto = autoPickupSettings();
  return {
    connected: money.connected,
    webhookAlive: Boolean(lastPush && lastPush.receivedAt.getTime() > Date.now() - 3 * 86_400_000),
    panel: {
      approvals: approvals.map(card),
      cancelRequests: cancelRequests.map(card),
      tellCourier: tellCourier.map(card),
      codCutOnTheWay: codCutOnTheWay.map(card),
    },
    returns: { coming: coming.map(card), handovers, missingCount: handovers.reduce((n, h) => n + h.missing.length, 0) },
    money: { balance: money.balance, payouts: money.payouts, lastPayoutRequestAt: money.lastPayoutRequestAt, error: money.error },
    pickups: {
      configured: Boolean(settings?.steadfastPickupAddress && settings.steadfastPickupPhone && settings.steadfastPickupStationId),
      address: settings?.steadfastPickupAddress ?? null,
      stationName: settings?.steadfastPickupStationName ?? null,
      phone: settings?.steadfastPickupPhone ?? null,
      addressId: settings?.steadfastPickupAddressId ?? null,
      auto: { on: auto.on, time: auto.time, days: auto.days, minParcels: auto.minParcels },
      recent: pickups.map((p) => {
        const b = (p.payload ?? {}) as Record<string, unknown>;
        return { at: (steadfastTime(b.updated_at) ?? p.receivedAt).toISOString(), location: text(b.pickup_location), quantity: num(b.estimated_qty) };
      }),
    },
  };
}

// ── Parcel history (GET /trackings_by_invoice) ────────────────────────────────────────────────────────────────────────

export interface TrackingStep {
  at: string | null;
  text: string;
  /** Who wrote it, as Steadfast says (merchant / admin / deliveryman …), when it says. */
  by: string | null;
}

/** Steadfast's tracking list, oldest first, HTML entities and tags stripped. Pure. */
export function trackingStepsOf(data: unknown): TrackingStep[] {
  const o = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const rows = Array.isArray(o.tracking) ? o.tracking : Array.isArray(o.trackings) ? o.trackings : Array.isArray(o.data) ? o.data : Array.isArray(data) ? data : [];
  const steps: TrackingStep[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const t = text(r.text ?? r.message ?? r.tracking_message);
    if (!t) continue;
    const clean = t
      .replace(/<[^>]*>/g, " ")
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
    const at = text(r.created_at ?? r.updated_at);
    const parsed = at ? (steadfastTime(at.slice(0, 19).replace("T", " ")) ?? (Number.isNaN(Date.parse(at)) ? null : new Date(at))) : null;
    steps.push({ at: parsed?.toISOString() ?? null, text: clean.slice(0, 500), by: text(r.user_type)?.toLowerCase() ?? null });
  }
  return steps.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
}

const TRACKING_TTL_MS = 5 * 60_000;
const trackingCache = new Map<string, { at: number; steps: TrackingStep[] }>();

export async function parcelHistory(orderId: string, opts: { fresh?: boolean } = {}): Promise<{ steps: TrackingStep[]; fetchedAt: string }> {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { orderNumber: true, courierConsignmentId: true, carrier: true } });
  if (!order) throw AppError.notFound("Order not found");
  if (!order.courierConsignmentId) throw AppError.badRequest("This order has no Steadfast parcel");
  if (order.carrier && order.carrier.toUpperCase() !== "STEADFAST") throw AppError.badRequest("Parcel history is only available for Steadfast parcels");
  const hit = trackingCache.get(order.orderNumber);
  if (hit && !opts.fresh && Date.now() - hit.at < TRACKING_TTL_MS) return { steps: hit.steps, fetchedAt: new Date(hit.at).toISOString() };
  const steps = trackingStepsOf(await getProviders().courier.trackings(order.orderNumber));
  const now = Date.now();
  trackingCache.set(order.orderNumber, { at: now, steps });
  if (trackingCache.size > 500) trackingCache.delete(trackingCache.keys().next().value!);
  return { steps, fetchedAt: new Date(now).toISOString() };
}

// ── Asks ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

type CodChangeReason = CourierCodChangeReason;
const REASON_LABEL: Record<CodChangeReason, string> = {
  PRICE_AGREED: "price agreed with the customer",
  KEEPS_PART: "customer keeps only part of the parcel",
  DELIVERY_CHARGE_ONLY: "customer refuses — collect the delivery charge only",
  PAID_IN_ADVANCE: "customer paid part in advance",
  BOOKING_MISTAKE: "booked with the wrong amount",
  OTHER: "other",
};

/** A booked parcel's COD must change (a bargain on the phone, a refusal, an advance): Steadfast has no API for it, so the
 * order carries "tell the courier — COD now X" with what the panel must show; the panel's edit push then clears it
 * (courier-bridge.service.ts). The order's total is not touched: what is collected is booked on delivery (door collection). */
export async function requestCodChange(orderId: string, input: { amount: number; reason: CodChangeReason; note?: string | null }, adminId: string) {
  const currency = await getCurrency();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const o = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true, deletedAt: true, paymentMethod: true, courierConsignmentId: true, courierCodNow: true, courierCodBooked: true, total: true, courierUpdateNeeded: true, courierUpdateNote: true, courierUpdateExpect: true },
    });
    if (!o) throw AppError.notFound("Order not found");
    if (o.deletedAt) throw AppError.badRequest("Restore this order before making changes");
    if (!o.courierConsignmentId) throw AppError.badRequest("This order isn't booked with Steadfast — change the price on the order instead");
    if (o.paymentMethod !== "COD") throw AppError.badRequest("This order isn't cash on delivery");
    if ((FINISHED_ORDER as readonly string[]).includes(o.status)) throw AppError.badRequest(`This parcel is already ${o.status.toLowerCase().replace(/_/g, " ")} — the COD can't change now`);
    const current = Number(o.courierCodNow ?? o.courierCodBooked ?? o.total);
    if (Math.abs(current - input.amount) < 0.005) throw AppError.badRequest(`Steadfast already shows ${formatMoney(current, currency)}`);
    const ask = `COD now ${formatMoney(input.amount, currency)} (was ${formatMoney(current, currency)}) — ${REASON_LABEL[input.reason]}${input.note ? `: ${input.note.trim()}` : ""}`;
    const earlier = o.courierUpdateNeeded ? (o.courierUpdateNote ?? "").replace(/(^|; )COD now [^;]*/g, "").replace(/^; |; $/g, "") : "";
    const note = [earlier, ask].filter(Boolean).join("; ").slice(0, 1000);
    const expect = mergeExpectation(o.courierUpdateNeeded ? o.courierUpdateExpect : null, { cod: Math.round(input.amount * 100) / 100 });
    await tx.order.update({
      where: { id: orderId },
      data: {
        courierUpdateNeeded: true,
        courierUpdateNote: note,
        courierUpdateAt: new Date(),
        courierUpdateExpect: expect as unknown as Prisma.InputJsonValue,
        statusHistory: { create: { status: o.status as never, note: `Change the COD in Steadfast: ${ask}`, changedByAdminId: adminId } },
      },
    });
    recordAudit({ adminId, action: "courier.cod_change_requested", entityType: "Order", entityId: orderId, metadata: { amount: input.amount, reason: input.reason } });
    return { orderId, amount: input.amount, waitingFor: ["cod"] };
  });
}

/** Ask Steadfast to bring a delivered parcel back (an exchange, a wrong item). One request per parcel. */
export async function requestCourierReturn(orderId: string, reason: string, adminId: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true, orderNumber: true, courierConsignmentId: true, deletedAt: true } });
  if (!o) throw AppError.notFound("Order not found");
  if (o.deletedAt) throw AppError.badRequest("Restore this order first");
  if (!o.courierConsignmentId) throw AppError.badRequest("This order has no Steadfast parcel");
  if (!["DELIVERED", "PARTIALLY_DELIVERED"].includes(o.status)) throw AppError.badRequest("Steadfast takes return requests for delivered parcels only");
  const already = await prisma.orderStatusHistory.findFirst({ where: { orderId, note: { startsWith: "Steadfast return request sent" } }, select: { id: true } });
  if (already) throw AppError.conflict("A return request was already sent for this parcel — check it in the Steadfast panel");
  const answer = await getProviders().courier.requestReturn({ consignmentId: o.courierConsignmentId, reason: reason.trim().slice(0, 300) });
  const id = text((answer as Record<string, unknown> | null)?.id ?? ((answer as Record<string, unknown> | null)?.data as Record<string, unknown> | undefined)?.id);
  await prisma.order.update({
    where: { id: orderId },
    data: { statusHistory: { create: { status: o.status, note: `Steadfast return request sent${id ? ` (#${id})` : ""} — ${reason.trim().slice(0, 300)}`, changedByAdminId: adminId } } },
  });
  return { requestId: id };
}

export interface PickupSettings {
  address: string;
  phone: string;
  stationId: number;
  stationName: string;
  addressId?: number | null;
}

export async function savePickupSettings(input: PickupSettings) {
  const data = {
    steadfastPickupAddress: input.address.trim(),
    steadfastPickupPhone: input.phone.trim(),
    steadfastPickupStationId: input.stationId,
    steadfastPickupStationName: input.stationName.trim(),
    steadfastPickupAddressId: input.addressId ?? null,
  };
  await writePickupSettings(data);
  return data;
}

const PICKUP_GAP_MS = 30 * 60_000;
let lastPickupAt = 0;

/** "Call a pickup": one request to Steadfast with the saved pickup place. A second one within 30 minutes is refused (two
 * riders for one pile). */
export async function requestPickup(input: { quantity: number; note?: string | null }, adminId: string | null) {
  const s = await readPickupSettings();
  if (!s?.steadfastPickupAddress || !s.steadfastPickupPhone || !s.steadfastPickupStationId) throw AppError.badRequest("Set the pickup address, phone and police station first");
  // Steadfast answers 422 "The address id field is required" without it (live, 2026-12-21): say what to do instead of asking.
  // For an account with one pickup place the id that works is the account's numeric user id (Tahafi, same day).
  if (!s.steadfastPickupAddressId) throw AppError.badRequest("Steadfast needs your pickup address ID — add it in Courier desk › Pickup › Change pickup place");
  const recent = await prisma.courierWebhookEvent.findFirst({ where: { notificationType: "pickup_request", receivedAt: { gte: new Date(Date.now() - PICKUP_GAP_MS) } }, select: { id: true } });
  if (recent || Date.now() - lastPickupAt < PICKUP_GAP_MS) throw AppError.conflict("A pickup was already requested in the last 30 minutes");
  lastPickupAt = Date.now();
  try {
    const answer = await getProviders().courier.requestPickup({
      address: s.steadfastPickupAddress,
      contactNumber: s.steadfastPickupPhone,
      policeStationId: s.steadfastPickupStationId,
      addressId: s.steadfastPickupAddressId,
      estimatedQty: input.quantity,
      note: input.note ?? null,
    });
    recordAudit({ adminId, action: "courier.pickup_requested", entityType: "StoreSetting", entityId: "singleton", metadata: { quantity: input.quantity } });
    const data = ((answer as Record<string, unknown> | null)?.data ?? {}) as Record<string, unknown>;
    return { requestId: text(data.id), location: text(data.pickup_location) ?? s.steadfastPickupAddress };
  } catch (err) {
    lastPickupAt = 0;
    throw err;
  }
}

/** Districts → police stations for the pickup setting, cached for a day. */
let stationsCache: { at: number; list: Array<{ district: string; stations: Array<{ id: number; name: string }> }> } | null = null;
export async function policeStations() {
  if (stationsCache && Date.now() - stationsCache.at < 86_400_000) return stationsCache.list;
  let data: unknown;
  try {
    data = await getProviders().courier.policeStations();
  } catch (err) {
    if (err instanceof AppError) throw err;
    captureError(err, { msg: "[courier-desk] police stations failed:" });
    throw new AppError(502, "Steadfast didn't send its police station list — try again in a minute");
  }
  const rows = ((data as Record<string, unknown> | null)?.data ?? []) as unknown[];
  const list = (Array.isArray(rows) ? rows : [])
    .map((d) => {
      const r = (d ?? {}) as Record<string, unknown>;
      const stations = (Array.isArray(r.policestations) ? r.policestations : [])
        .map((p) => ({ id: num((p as Record<string, unknown>).id), name: text((p as Record<string, unknown>).name) }))
        .filter((p): p is { id: number; name: string } => p.id !== null && p.name !== null);
      return { district: text(r.name) ?? "", stations };
    })
    .filter((d) => d.district && d.stations.length);
  stationsCache = { at: Date.now(), list };
  return list;
}

/** A parcel Steadfast says it handed back that nobody scanned: a person says what they found. */
export async function resolveHandoverParcel(parcelId: string, note: string, adminId: string) {
  const p = await prisma.courierReturnHandoverParcel.findUnique({ where: { id: parcelId }, select: { id: true, resolvedAt: true } });
  if (!p) throw AppError.notFound("Parcel not found on any return list");
  return prisma.courierReturnHandoverParcel.update({
    where: { id: parcelId },
    data: { resolvedAt: new Date(), resolvedNote: note.trim().slice(0, 500), resolvedByAdminId: adminId },
    select: { id: true, resolvedAt: true, resolvedNote: true },
  });
}
