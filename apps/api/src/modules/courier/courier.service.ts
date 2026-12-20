import { canTransitionOrder, COURIER_UNBOOKABLE_STATUSES, normalizeBdPhone, parseFraudCategories, parseOtherCourierRecords, type FraudCategory, type OrderStatus, type OtherCourierRecord } from "@clothing-brand/shared";
import { COURIER_BOOKING_LEASE_MS } from "./booking-lease";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { recordAudit } from "../../lib/audit";
import { notify } from "../../lib/notify";
import { applyOrderTransition, changeOrderStatus, getOrderById, runTransitionSideEffects, type OrderTransitionOutcome } from "../orders/order.service";
import { checkAndUpdateDeliveryScore } from "../customers/customer.service";
import { scorePhone } from "./courier-score.service";
import type { SteadfastFraudCheck } from "../../providers/capabilities";
import type { Prisma } from "@prisma/client";
import { codToCollectFor, settleCourierCollected } from "../../domain/payments/payment-ledger.service";
import { swapCourierFacts } from "../return-requests/door-swap.service";
import { buildCourierNotes, effectiveCourierNote } from "./courier-note";
import { parseSteadfastWebhook } from "./steadfast-webhook";
import { codChangeOf } from "./cod-fact";
import { recordCodChange } from "./cod-fact.service";
import { applyBridgeSignals } from "./courier-bridge.service";
import { recordCourierCharge } from "../../domain/shipments/courier-charge";
import { applyDoorCollection } from "../../domain/payments/door-collection.service";
import { getCurrency } from "../../domain/config/commerce-settings";
import { getSettings } from "../settings/settings.service";
import { logger } from "../../lib/observability/logger";
import { captureError } from "../../lib/observability/error-capture";
import { isUniqueViolation } from "../../domain/stock/hub-entry";
import { getProviders } from "../../providers/registry";
import { alternateCouriers } from "../../providers/registry";
import type { AlternateCourierId, AlternateBookingInput, CourierArea } from "../../providers/capabilities";
import { CourierOutcomeUnknownError, CourierRateLimitedError } from "../../providers/errors";
import { currentPollLevel, OPEN_PARCEL_WHERE, TERMINAL_COURIER_STATUSES } from "./courier-health.service";
import { basePollIntervalMs, pollIntervalMs } from "./courier-sync-policy";
import { syncOrderShipmentsSafely } from "../../domain/shipments/shipment-sync";
import { fillForBookedOrder, planAutoFill, type AutoFillPlan } from "../../domain/stock/auto-fill.service";

// PARTIALLY_DELIVERED is terminal from the courier's point of view (Steadfast won't report
// anything further for this consignment) even though it still needs an admin to reconcile which
// items came back — see reconcilePartialDelivery in order.service.ts.
const TERMINAL_ORDER_STATUSES: OrderStatus[] = ["DELIVERED", "PARTIALLY_DELIVERED", "CANCELLED", "REFUNDED", "RETURNED"];

// Owner decision D-OF1 (2026-11-19, replaces D-AA3 of 2026-10-25): a booking only proves Steadfast has a RECORD — the
// parcel is still here. A pending or confirmed order moves to PROCESSING at booking (moveOnBooking, below: through
// CONFIRMED when it was still pending, so the timeline keeps every step); it becomes SHIPPED when it is handed to the rider
// (the dispatch scan, parcel-scan.service confirmBatch). Orders already at PROCESSING or later are left alone — booking
// never rewinds anything an admin progressed by hand. Both steps commit in one transaction (blueprint P0.5); the sweep
// moves on a booking left behind (repairBookedNotProcessing).
const BEFORE_PROCESSING_ORDER_STATUSES: OrderStatus[] = ["PENDING", "CONFIRMED"];

// Steadfast's status_by_cid API never reports a distinct "picked up / in transit" state — it only ever returns
// in_review/pending/hold (or an *_approval_pending / unknown state) until the parcel resolves to delivered/
// partial_delivered/cancelled. Used below to word a "cancelled" report: an order still before SHIPPED was voided before
// pickup. An order SHIPPED by the handover scan really left, so for those the courier's word means "coming back" — the
// parcel is counted back only when it is received on the order (receiveReturnedParcel).
const PRE_SHIP_ORDER_STATUSES: OrderStatus[] = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED"];

// An order in one of these has already been voided, fulfilled, or restocked — booking a real
// (billable) courier consignment for one would create a live shipment/COD collection for an order
// the store no longer intends to send, and restockNeeded's CANCELLED/REFUNDED bookkeeping in
// order.service.ts assumes those statuses are final, not "shipped after the fact".
// Shared with the admin UI (packages/shared order-operations.ts) so it only offers booking where this allows it.
const NOT_BOOKABLE_STATUSES = COURIER_UNBOOKABLE_STATUSES;

// "partial_delivered" used to be folded into DELIVERED here, which silently left whatever the
// customer refused to accept stuck as "sold" forever — nothing else in the system ever restocked
// it, since a fully DELIVERED order has nothing left to reconcile. Mapping it to its own status
// forces an admin through reconcilePartialDelivery (order.service.ts) before stock is trusted again.
function mapSteadfastStatusToOrderStatus(status: string): OrderStatus | null {
  if (status === "delivered") return "DELIVERED";
  if (status === "partial_delivered") return "PARTIALLY_DELIVERED";
  if (status === "cancelled") return "CANCELLED";
  return null;
}

function buildRecipientAddress(order: {
  shippingAddressLine: string;
  shippingArea: string;
  shippingDistrict: string;
  shippingDivision: string;
  altPhone?: string | null;
}): string {
  const address = [order.shippingAddressLine, order.shippingArea, order.shippingDistrict, order.shippingDivision].filter(Boolean).join(", ");
  // The second number rides with the address: the rider sees it on the parcel and can call it when the first is off.
  if (!order.altPhone) return address;
  // Steadfast takes at most 250 characters here: the address gives way, the second number always fits.
  const tail = ` (Alt phone: ${order.altPhone})`;
  return `${address.slice(0, 250 - tail.length)}${tail}`;
}

/** Cheap defense-in-depth guard, not a replacement for UI-level validation — updateOrderDetailsSchema
 * already rejects blank shipping/customer fields going forward, but this catches rows written before
 * those columns were admin-editable/validated, so a Steadfast booking never goes out with an
 * unusable address. */
function hasUsableAddress(order: {
  customerName: string;
  customerPhone: string;
  shippingAddressLine: string;
  shippingArea: string;
  shippingDistrict: string;
  shippingDivision: string;
}): boolean {
  // Thana is optional on the storefront (2026-11-24) and Steadfast needs only the address text, so it is not required;
  // the district still is, so staff confirm it on the call before booking.
  return [
    order.customerName,
    order.customerPhone,
    order.shippingAddressLine,
    order.shippingDistrict,
    order.shippingDivision,
  ].every((f) => f.trim().length > 0);
}

/** How a courier status reached us: the Steadfast webhook, the scheduled poll, or an admin's look (opening the order,
 * Sync now, bulk sync). The webhook-health coverage check compares them (courier-health.service.ts). */
type CourierStatusSource = "WEBHOOK" | "POLL" | "ON_DEMAND";

type BookedOrder = { id: string; orderNumber: string; status: OrderStatus; courierBookedAt: Date | null; createdAt: Date };

/** When the poll should next look at a parcel just verified outside the sweep: the full-pace (level 0) interval for its age. */
function nextPollAfterCheck(order: Pick<BookedOrder, "courierBookedAt" | "createdAt">, now: Date): Date {
  return new Date(now.getTime() + basePollIntervalMs(now.getTime() - (order.courierBookedAt ?? order.createdAt).getTime()));
}

/** Records the raw Steadfast status and, if it maps onto one of our own order statuses and the
 * order isn't already in a terminal state, drives it through the normal updateOrderStatus path
 * (order.service.ts) so the status-history timeline and delivery-points award stay authoritative —
 * a courier update is just another way an order's status changes, not a side channel. Then the order's shipment leg
 * follows (docs/COURIER_COSTS.md) — never failing the courier update it follows. */
async function applyCourierStatus(order: BookedOrder, status: string, source: CourierStatusSource, nextPollAt?: Date) {
  await applyCourierStatusToOrder(order, status, source, nextPollAt ?? nextPollAfterCheck(order, new Date()));
  await syncOrderShipmentsSafely(order.id);
}

async function applyCourierStatusToOrder(order: BookedOrder, status: string, source: CourierStatusSource, nextPollAt: Date) {
  const before = await prisma.order.findUnique({ where: { id: order.id }, select: { courierStatus: true, courierConsignmentId: true } });
  // Conditional on the status read: when a webhook and a poll report the same change at once, only one records it.
  const moved =
    before && before.courierStatus !== status
      ? (await prisma.order.updateMany({ where: { id: order.id, courierStatus: before.courierStatus }, data: { courierStatus: status } })).count === 1
      : false;
  await prisma.order.update({
    where: { id: order.id },
    data: { courierStatus: status, courierStatusSyncedAt: new Date(), courierSyncError: null, courierNextPollAt: nextPollAt },
  });
  if (moved && before?.courierConsignmentId) {
    await prisma.courierStatusChange
      .create({ data: { consignmentId: before.courierConsignmentId, orderId: order.id, fromStatus: before.courierStatus, toStatus: status, source } })
      .catch((err) => captureError(err, { msg: "[courier] could not record a status change:" }));
  }

  const mapped = mapSteadfastStatusToOrderStatus(status);
  // Only moves the order state machine allows (docs/ORDER_STATE_MACHINE.md) — e.g. a late "cancelled" report for an
  // order already DELIVERED/RETURNED just updates courierStatus above; it never rewinds or reopens the order.
  if (!mapped || mapped === order.status || TERMINAL_ORDER_STATUSES.includes(order.status) || !canTransitionOrder(order.status, mapped)) return;

  // Steadfast reports both "we voided this before pickup" and "delivery failed, the parcel is coming back" as the same
  // "cancelled". Orders shipped at booking before D-OF1 may never have been picked up, so the note says only what is known:
  // the courier cancelled it, and any parcel must be received back before it counts as stock.
  const note =
    status === "cancelled" && !PRE_SHIP_ORDER_STATUSES.includes(order.status)
      ? "Steadfast cancelled this consignment — if the parcel left, receive it back on the order before its units count as stock"
      : `Steadfast delivery status: ${status}`;

  // quietNoop: a duplicate / concurrent webhook for a status already applied leaves no second timeline entry, and only
  // the call that actually changed the status notifies admins (Phase 9).
  const { changed } = await changeOrderStatus(order.id, { status: mapped, note }, undefined, { quietNoop: true });
  if (!changed) return;
  notify({
    type: "order.courier_update",
    title: `Order ${order.orderNumber} marked ${mapped.toLowerCase()} by Steadfast`,
    link: `/admin/orders/${order.id}`,
  });
}

/** Phase 9 (D-4): a booking holds this claim from just before the Steadfast call until the consignment is saved. */
export { COURIER_BOOKING_LEASE_MS };

/** Atomically claims the right to book `orderId` (no consignment yet, no live claim). Two concurrent bookings — a double
 * click, two admins, single + bulk — can't both win, so only one ever reaches Steadfast. */
export async function claimCourierBooking(orderId: string, now: Date = new Date()): Promise<boolean> {
  const claimed = await prisma.order.updateMany({
    where: {
      id: orderId,
      courierConsignmentId: null,
      // A held order is never booked (docs/ORDER_HOLD.md); a hold placed after the checks above loses this race here.
      holdUntil: null,
      OR: [{ courierBookingStartedAt: null }, { courierBookingStartedAt: { lt: new Date(now.getTime() - COURIER_BOOKING_LEASE_MS) } }],
    },
    data: { courierBookingStartedAt: now },
  });
  return claimed.count === 1;
}

async function releaseCourierBooking(orderId: string) {
  await prisma.order.updateMany({ where: { id: orderId, courierConsignmentId: null }, data: { courierBookingStartedAt: null } });
}

/** The claim is KEPT: Steadfast may have created the consignment. Re-booking waits for the lease, and the order says why. */
async function flagCourierOutcomeUnknown(orderId: string, orderNumber: string, detail: string) {
  await prisma.order.update({
    where: { id: orderId },
    data: { courierSyncError: `${COURIER_OUTCOME_UNKNOWN_PREFIX} (${detail}) — check Steadfast for invoice ${orderNumber} before booking again` },
  });
}

export const COURIER_OUTCOME_UNKNOWN_PREFIX = "Booking outcome unknown";

/** A booking was sent but its answer was lost (Steadfast 500 / timeout): the parcel may exist on Steadfast's side. */
export function isCourierOutcomeUnknown(order: { courierConsignmentId: string | null; courierSyncError: string | null }) {
  return !order.courierConsignmentId && (order.courierSyncError ?? "").startsWith(COURIER_OUTCOME_UNKNOWN_PREFIX);
}

/** 2026-11-11: a bulk booking of 16 got HTTP 500 back, yet Steadfast had created all 16. Booking such an order again
 * would send a second parcel, so first ask Steadfast whether it holds the invoice. Returns why booking must stop, or null
 * when it is safe (no lost booking, or Steadfast has no parcel for the invoice). The claim stays held when it stops. */
async function existingParcelBlocker(order: { orderNumber: string; courierConsignmentId: string | null; courierSyncError: string | null }): Promise<string | null> {
  if (!isCourierOutcomeUnknown(order)) return null;
  let status: string | null;
  try {
    status = await getProviders().courier.statusByInvoice(order.orderNumber);
  } catch (err) {
    return `Couldn't check Steadfast for invoice ${order.orderNumber} (${err instanceof Error ? err.message : String(err)}) — try again in a few minutes`;
  }
  if (status === null) return null;
  return `Steadfast already has a parcel for ${order.orderNumber} (${status}) — link it with its consignment ID and tracking code instead of booking again`;
}

export interface ExistingConsignment {
  consignmentId: string;
  trackingCode: string;
  trackingLink?: string | null;
  /** null: Steadfast couldn't be asked (the store's API key was refused) — the panel's tracking link vouched for it. */
  courierStatus: string | null;
  /** Why Steadfast couldn't confirm it, kept on the order so the key problem stays visible. */
  syncError?: string | null;
}

/** Saves a consignment Steadfast already holds onto the order and moves the order on exactly as a booking does (SHIPPED,
 * shipment leg, attar auto-fill). Used when the booking's own answer was lost — linked by staff, or healed by a webhook. */
async function attachExistingConsignment(
  order: { id: string; orderNumber: string; status: OrderStatus; courierBookingStartedAt: Date | null },
  consignment: ExistingConsignment,
  source: "staff" | "webhook",
) {
  const taken = await prisma.order.findFirst({ where: { courierConsignmentId: consignment.consignmentId }, select: { id: true, orderNumber: true } });
  if (taken && taken.id !== order.id) throw AppError.conflict(`Consignment ${consignment.consignmentId} is already on order ${taken.orderNumber}`);
  const fillPlan = await planAutoFillSafely([order.id]);
  const now = new Date();
  const saved = await prisma.order.updateMany({
    where: { id: order.id, courierConsignmentId: null },
    data: {
      carrier: "Steadfast",
      trackingNumber: consignment.trackingCode,
      courierConsignmentId: consignment.consignmentId,
      courierStatus: consignment.courierStatus,
      courierTrackingLink: consignment.trackingLink ?? null,
      // when the booking was actually sent, if we still know it
      courierBookedAt: order.courierBookingStartedAt ?? now,
      courierStatusSyncedAt: consignment.courierStatus === null ? null : now,
      courierBookingStartedAt: null,
      courierSyncError: consignment.syncError ?? null,
    },
  });
  if (saved.count !== 1) throw AppError.conflict("This order is already booked with a courier");

  await moveOnBooking(order.id, order.status);
  await syncOrderShipmentsSafely(order.id);
  await fillForBookedOrder(order.id, consignment.consignmentId, fillPlan);
  notify({
    type: "order.courier_booked",
    title: `Order ${order.orderNumber} linked to its Steadfast parcel`,
    body: `Tracking code ${consignment.trackingCode}${source === "webhook" ? " — found from Steadfast's update" : ""}`,
    link: `/admin/orders/${order.id}`,
  });
}

/** Staff link a parcel that already exists on Steadfast (its answer to our booking was lost, or it was made in the
 * Steadfast panel). The consignment must be real: Steadfast's own status for it is read first — or, when Steadfast can't be
 * asked (a refused API key), the public tracking link copied from the panel vouches for it.
 *
 * Tahafi, 2026-11-18: staff book many parcels straight in the panel, so orders carry no link. Two more cases are covered:
 * an order already linked to the same consignment gets its missing tracking link, and an order that is already closed
 * (delivered, cancelled…) records the parcel it went out in — facts only, its status and stock untouched. */
export async function linkSteadfastConsignment(orderId: string, input: { consignmentId: string; trackingCode: string; trackingLink?: string }) {
  const order = await getOrderById(orderId);
  if (order.deletedAt) throw AppError.badRequest("Restore this order before linking a courier parcel");
  if (order.holdUntil) throw new AppError(409, "This order is on hold — end the hold before linking a courier parcel", { code: "ON_HOLD" });
  const consignmentId = input.consignmentId.trim();
  const trackingCode = input.trackingCode.trim().toUpperCase();
  const trackingLink = input.trackingLink?.trim() || null;

  if (order.courierConsignmentId) {
    if (order.courierConsignmentId !== consignmentId || !trackingLink) throw AppError.conflict("This order is already booked with a courier");
    await prisma.order.update({ where: { id: orderId }, data: { courierTrackingLink: trackingLink, trackingNumber: order.trackingNumber ?? trackingCode } });
    return getOrderById(orderId);
  }

  let courierStatus: string | null = null;
  let syncError: string | null = null;
  try {
    courierStatus = await getProviders().courier.statusByConsignment(consignmentId);
  } catch (err) {
    syncError = `Steadfast couldn't confirm consignment ${consignmentId} (${err instanceof Error ? err.message : String(err)})`;
    if (!trackingLink) throw AppError.badRequest(`${syncError} — check the number, or paste the parcel's tracking link from the Steadfast panel`);
  }

  if (NOT_BOOKABLE_STATUSES.includes(order.status)) {
    if (!trackingLink) throw AppError.badRequest(`This order is ${order.status.toLowerCase()} — paste the parcel's tracking link from the Steadfast panel to record it`);
    const taken = await prisma.order.findFirst({ where: { courierConsignmentId: consignmentId }, select: { id: true, orderNumber: true } });
    if (taken && taken.id !== orderId) throw AppError.conflict(`Consignment ${consignmentId} is already on order ${taken.orderNumber}`);
    const saved = await prisma.order.updateMany({
      where: { id: orderId, courierConsignmentId: null },
      data: { carrier: "Steadfast", trackingNumber: trackingCode, courierConsignmentId: consignmentId, courierTrackingLink: trackingLink, courierStatus, courierBookedAt: order.createdAt },
    });
    if (saved.count !== 1) throw AppError.conflict("This order is already booked with a courier");
    await prisma.orderStatusHistory.create({ data: { orderId, status: order.status, note: `Steadfast parcel ${consignmentId} (${trackingCode}) recorded from the panel` } });
    return getOrderById(orderId);
  }

  const row = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { courierBookingStartedAt: true } });
  await attachExistingConsignment(
    { id: order.id, orderNumber: order.orderNumber, status: order.status, courierBookingStartedAt: row.courierBookingStartedAt },
    { consignmentId, trackingCode, trackingLink, courierStatus, syncError },
    "staff",
  );
  return getOrderById(orderId);
}

/** Owner, 2026-11-19 (docs/BUSINESS_DECISIONS.md D-OF1): booking puts a pending or confirmed order into PROCESSING —
 * through CONFIRMED when it was still pending — and never ships it: the order becomes SHIPPED at the handover scan.
 * Returns whether the order's status changed. */
export async function moveOnBooking(orderId: string, status: OrderStatus): Promise<boolean> {
  if (!BEFORE_PROCESSING_ORDER_STATUSES.includes(status)) return false;
  // Both steps commit in ONE transaction (blueprint P0.5). Each validates against the locked status, so a concurrent change
  // wins and the next step is skipped.
  const outcomes = await prisma.$transaction(async (tx) => {
    const done: OrderTransitionOutcome[] = [];
    let current = status;
    if (current === "PENDING") {
      const confirmed = await applyOrderTransition(tx, orderId, { status: "CONFIRMED", note: "Booked with Steadfast" }, { quietNoop: true });
      done.push(confirmed);
      current = confirmed.order.status;
    }
    if (current === "CONFIRMED") {
      done.push(await applyOrderTransition(tx, orderId, { status: "PROCESSING", note: "Booked with Steadfast — waiting to be packed and handed to the rider" }, { quietNoop: true }));
    }
    return done;
  });
  for (const outcome of outcomes) await runTransitionSideEffects(outcome);
  return outcomes.some((o) => o.changed);
}

/** A booked parcel whose order never reached PROCESSING (the process died between saving the consignment and
 * moveOnBooking, or the step failed) is moved on by the courier sweep. Never fails the sweep; returns how many orders it
 * moved. Only recent bookings, so an old booking someone left on purpose is never touched. */
export const BOOKED_NOT_PROCESSING_REPAIR_WINDOW_MS = 48 * 60 * 60_000;
async function repairBookedNotProcessing(now: Date = new Date()): Promise<number> {
  const stuck = await prisma.order.findMany({
    where: {
      courierConsignmentId: { not: null },
      courierBookedAt: { gte: new Date(now.getTime() - BOOKED_NOT_PROCESSING_REPAIR_WINDOW_MS) },
      deletedAt: null,
      status: { in: BEFORE_PROCESSING_ORDER_STATUSES },
      OR: [{ courierStatus: null }, { courierStatus: { notIn: TERMINAL_COURIER_STATUSES } }],
    },
    select: { id: true, status: true },
  });
  let repaired = 0;
  for (const order of stuck) {
    try {
      if (await moveOnBooking(order.id, order.status)) repaired++;
    } catch (err) {
      captureError(err, { msg: `[courier-status-cron] could not move booked order ${order.id} on:` });
    }
  }
  return repaired;
}

/** The auto-fill plan (docs/STOCK_HUB.md §7) must never stop a booking: if it can't be read, nothing is filled. */
async function planAutoFillSafely(orderIds: string[]): Promise<AutoFillPlan> {
  try {
    return await planAutoFill(orderIds);
  } catch (err) {
    logger.error("[stock] couldn't plan the auto-fill for a booking", { detail: String(err) });
    return new Map();
  }
}

/** A new consignment starts with the cash it was booked for; a change Steadfast reported on an earlier one is not its. */
/** A door-swap replacement (door-swap.service.ts) books its PROTECTED COD — fee + full new price — with the Bangla rider
 * note in front of the parcel note: the rider takes only the exchange total when the old item is handed over. */
async function applySwapFacts(orderIds: string[], cod: Map<string, number>, notes: Map<string, string | null>) {
  const facts = await swapCourierFacts(orderIds);
  for (const [id, f] of facts) {
    cod.set(id, f.protectedCod);
    const rest = notes.get(id);
    notes.set(id, rest ? `${f.note} | ${rest}` : f.note);
  }
}

const bookedCodFact = (codAmount: number) => ({ courierCodBooked: codAmount, courierCodNow: null, courierCodSource: null, courierCodAt: null });

/** A booked parcel's status, asked of the courier that holds it (the order's `carrier`: Pathao, RedX, else Steadfast). */
async function parcelStatus(order: { carrier?: string | null; courierConsignmentId: string | null }): Promise<string> {
  const alternate = alternateCouriers.of(order.carrier);
  return alternate ? alternateCouriers.status(alternate, order.courierConsignmentId!) : getProviders().courier.statusByConsignment(order.courierConsignmentId!);
}

export interface AlternatePlaceOptions {
  courier: AlternateCourierId;
  configured: boolean;
  /** Pathao: cities, then zones of the picked city, then areas of the picked zone. RedX: its areas. Best matches first. */
  cities: CourierArea[];
  zones: CourierArea[];
  areas: CourierArea[];
  suggested: { cityId?: number; zoneId?: number; areaId?: number };
}

/** What staff pick from to book with Pathao or RedX: the courier's own place lists, with the order's thana / district
 * matched first (lib: matchAreas). Nothing is booked here. */
export async function alternatePlaceOptions(orderId: string, courier: AlternateCourierId, pick: { cityId?: number; zoneId?: number } = {}): Promise<AlternatePlaceOptions> {
  const order = await getOrderById(orderId);
  const place = { thana: order.shippingArea || null, district: order.shippingDistrict || null };
  const empty: AlternatePlaceOptions = { courier, configured: alternateCouriers.configured(courier), cities: [], zones: [], areas: [], suggested: {} };
  if (!empty.configured) return empty;
  if (courier === "redx") {
    const all = await alternateCouriers.redxAreas();
    const best = alternateCouriers.matchAreas(all, place);
    return { ...empty, areas: [...best, ...all.filter((a) => !best.includes(a))], suggested: { areaId: best[0]?.id } };
  }
  const cities = await alternateCouriers.pathaoCities();
  const bestCities = alternateCouriers.matchAreas(cities, { thana: place.district, district: place.district });
  const cityId = pick.cityId ?? bestCities[0]?.id;
  const zones = cityId ? await alternateCouriers.pathaoZones(cityId) : [];
  const bestZones = alternateCouriers.matchAreas(zones, place);
  const zoneId = pick.zoneId ?? bestZones[0]?.id;
  const areas = zoneId ? await alternateCouriers.pathaoAreas(zoneId) : [];
  const addressWords = order.shippingAddressLine.split(/[,\n]/).map((w) => w.trim()).filter(Boolean);
  const bestAreas = addressWords.map((w) => alternateCouriers.matchAreas(areas, { thana: w })).find((hits) => hits.length > 0) ?? alternateCouriers.matchAreas(areas, { thana: place.thana });
  const first = <T extends CourierArea>(best: T[], all: T[]) => [...best, ...all.filter((a) => !best.includes(a))];
  return { ...empty, cities: first(bestCities, cities), zones: first(bestZones, zones), areas: first(bestAreas, areas), suggested: { cityId, zoneId, areaId: bestAreas[0]?.id } };
}

/**
 * Book one order with Pathao or RedX (ERP redesign 2026-12-17). The same guards as a Steadfast booking — never on a held,
 * trashed or unbookable order, one booking claim, a lost answer keeps the claim — and the same after-booking steps
 * (Processing/Shipped, shipment leg, attar auto-fill). Staff choose the courier and its place; nothing books by itself.
 */
export async function bookOrderWithAlternate(orderId: string, courier: AlternateCourierId, place: AlternateBookingInput["place"]) {
  const name = alternateCouriers.names[courier].name;
  if (!alternateCouriers.configured(courier)) throw AppError.badRequest(`${name} is not set up — add its keys in Settings › Integrations`);
  const order = await getOrderById(orderId);
  if (order.deletedAt) throw AppError.badRequest("Restore this order before booking a courier");
  if (order.courierConsignmentId) throw AppError.conflict("This order is already booked with a courier");
  if (NOT_BOOKABLE_STATUSES.includes(order.status)) {
    throw AppError.badRequest(`Cannot book a courier for an order that is ${order.status.toLowerCase()}`);
  }
  if (order.holdUntil) throw new AppError(409, "This order is on hold — end the hold before booking a courier", { code: "ON_HOLD" });
  if (!hasUsableAddress(order)) {
    throw AppError.badRequest("This order is missing customer/address details — edit the order before booking a courier");
  }
  // A lost earlier answer (from any courier) stops a second booking until someone checks the courier's panel.
  if (isCourierOutcomeUnknown(order)) {
    throw AppError.conflict(`An earlier booking of ${order.orderNumber} got no answer — check the courier's panel, then link or clear it before booking again`);
  }

  const cods = new Map([[orderId, order.payment.codToCollect]]);
  const notes = new Map<string, string | null>([[orderId, effectiveCourierNote(order.courierNote, (await buildCourierNotes([orderId])).get(orderId))]]);
  await applySwapFacts([orderId], cods, notes);
  const codAmount = cods.get(orderId)!;
  const courierNote = notes.get(orderId) ?? null;
  if (!(await claimCourierBooking(orderId))) {
    throw AppError.conflict("This order is already booked with a courier, or a booking for it is in progress");
  }
  const fillPlan = await planAutoFillSafely([orderId]);

  let booking;
  try {
    booking = await alternateCouriers.book(courier, {
      invoice: order.orderNumber,
      recipientName: order.customerName,
      recipientPhone: normalizeBdPhone(order.customerPhone),
      recipientAddress: buildRecipientAddress(order),
      codAmount,
      note: courierNote ?? undefined,
      place,
    });
  } catch (err) {
    if (err instanceof CourierOutcomeUnknownError) await flagCourierOutcomeUnknown(orderId, order.orderNumber, err.message);
    else await releaseCourierBooking(orderId);
    throw err;
  }

  await prisma.order.update({
    where: { id: orderId },
    data: {
      carrier: name,
      trackingNumber: booking.trackingCode,
      courierConsignmentId: booking.consignmentId,
      courierStatus: booking.status,
      courierTrackingLink: booking.trackingLink,
      courierBookedAt: new Date(),
      courierBookingStartedAt: null,
      courierSyncError: null,
      courierNoteSent: courierNote,
      ...bookedCodFact(codAmount),
    },
  });

  await moveOnBooking(orderId, order.status);
  await syncOrderShipmentsSafely(orderId);
  await fillForBookedOrder(orderId, booking.consignmentId, fillPlan);

  notify({
    type: "order.courier_booked",
    title: `Order ${order.orderNumber} booked with ${name}`,
    body: `Tracking code ${booking.trackingCode}`,
    link: `/admin/orders/${orderId}`,
  });

  return getOrderById(orderId);
}

export async function bookOrderWithSteadfast(orderId: string) {
  const order = await getOrderById(orderId);
  if (order.deletedAt) throw AppError.badRequest("Restore this order before booking a courier");
  if (order.courierConsignmentId) throw AppError.conflict("This order is already booked with a courier");
  if (NOT_BOOKABLE_STATUSES.includes(order.status)) {
    throw AppError.badRequest(`Cannot book a courier for an order that is ${order.status.toLowerCase()}`);
  }
  if (order.holdUntil) throw new AppError(409, "This order is on hold — end the hold before booking a courier", { code: "ON_HOLD" });
  if (!hasUsableAddress(order)) {
    throw AppError.badRequest("This order is missing customer/address details — edit the order before booking a courier");
  }

  // The payment ledger's cash-to-collect (PL-6): the balance due of an open COD order — 0 when it was prepaid.
  const cods = new Map([[orderId, order.payment.codToCollect]]);

  // The parcel note (store rules + customer note, or staff's own wording) — built before the claim so a failure here
  // can't leave the order stuck behind a booking lease.
  const notes = new Map<string, string | null>([[orderId, effectiveCourierNote(order.courierNote, (await buildCourierNotes([orderId])).get(orderId))]]);
  await applySwapFacts([orderId], cods, notes);
  const codAmount = cods.get(orderId)!;
  const courierNote = notes.get(orderId) ?? null;
  if (!(await claimCourierBooking(orderId))) {
    throw AppError.conflict("This order is already booked with a courier, or a booking for it is in progress");
  }
  // A lost earlier answer: Steadfast may already hold this parcel. The claim stays held when booking stops here.
  const existing = await existingParcelBlocker(order);
  if (existing) throw AppError.conflict(existing);
  // attar bottles still owed for this parcel — read while it is still on the shelf (docs/STOCK_HUB.md §7)
  const fillPlan = await planAutoFillSafely([orderId]);

  let consignment;
  try {
    consignment = await getProviders().courier.createShipment({
      invoice: order.orderNumber,
      recipientName: order.customerName,
      // Steadfast requires exactly 11 digits — checkout normalizes new orders' customerPhone to that
      // form already, but this defends against rows written before that validation existed (same
      // reasoning as providers/sms/bulksmsbd.ts's own re-normalization before dialing out).
      recipientPhone: normalizeBdPhone(order.customerPhone),
      recipientAddress: buildRecipientAddress(order),
      codAmount,
      note: courierNote ?? undefined,
    });
  } catch (err) {
    if (err instanceof CourierOutcomeUnknownError) await flagCourierOutcomeUnknown(orderId, order.orderNumber, err.message);
    else await releaseCourierBooking(orderId);
    throw err;
  }

  await prisma.order.update({
    where: { id: orderId },
    data: {
      carrier: "Steadfast",
      trackingNumber: consignment.tracking_code,
      courierConsignmentId: String(consignment.consignment_id),
      courierStatus: consignment.status,
      courierTrackingLink: consignment.tracking_link,
      courierBookedAt: new Date(),
      courierBookingStartedAt: null,
      courierSyncError: null,
      courierNoteSent: courierNote,
      ...bookedCodFact(codAmount),
    },
  });

  await moveOnBooking(orderId, order.status);
  await syncOrderShipmentsSafely(orderId);
  await fillForBookedOrder(orderId, String(consignment.consignment_id), fillPlan);

  notify({
    type: "order.courier_booked",
    title: `Order ${order.orderNumber} booked with Steadfast`,
    body: `Tracking code ${consignment.tracking_code}`,
    link: `/admin/orders/${orderId}`,
  });

  return getOrderById(orderId);
}

export interface BulkCourierBookResult {
  booked: Array<{ orderId: string; orderNumber: string; trackingNumber: string }>;
  failed: Array<{ orderId: string; orderNumber: string; reason: string }>;
}

/** Books every eligible order in `orderIds` with Steadfast in one API round-trip (up to Steadfast's
 * own 500-per-request cap). Orders that are trashed or already booked are reported as failures up
 * front rather than sent to Steadfast — everything else goes through createBulkSteadfastConsignments
 * and is matched back to its order by invoice (= orderNumber, which we always send as the invoice). */
export async function bookOrdersWithSteadfastBulk(orderIds: string[]): Promise<BulkCourierBookResult> {
  const orders = await prisma.order.findMany({ where: { id: { in: orderIds } } });

  const eligible: typeof orders = [];
  const failed: BulkCourierBookResult["failed"] = [];
  for (const order of orders) {
    if (order.deletedAt) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Order is in Trash" });
    } else if (order.courierConsignmentId) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Already booked with a courier" });
    } else if (NOT_BOOKABLE_STATUSES.includes(order.status)) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: `Order is ${order.status.toLowerCase()}` });
    } else if (order.holdUntil) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Order is on hold" });
    } else if (!hasUsableAddress(order)) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Missing address details" });
    } else {
      eligible.push(order);
    }
  }

  const builtNotes = await buildCourierNotes(eligible.map((order) => order.id));
  const courierNotes = new Map<string, string | null>(eligible.map((order) => [order.id, effectiveCourierNote(order.courierNote, builtNotes.get(order.id))]));

  // Claim each order first (Phase 9 D-4): one another booking already holds is skipped, never sent twice.
  const claimed: typeof eligible = [];
  for (const order of eligible) {
    if (!(await claimCourierBooking(order.id))) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "A booking for this order is already in progress" });
      continue;
    }
    // A lost earlier answer: Steadfast may already hold this parcel — never send it twice (claim stays held).
    const existing = await existingParcelBlocker(order);
    if (existing) failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: existing });
    else claimed.push(order);
  }
  if (!claimed.length) return { booked: [], failed };
  const codAmounts = await codToCollectFor(claimed.map((order) => order.id));
  await applySwapFacts(claimed.map((order) => order.id), codAmounts, courierNotes);
  const fillPlan = await planAutoFillSafely(claimed.map((order) => order.id));

  let results;
  try {
    results = await getProviders().courier.createShipments(
      claimed.map((order) => ({
        invoice: order.orderNumber,
        recipientName: order.customerName,
        recipientPhone: normalizeBdPhone(order.customerPhone),
        recipientAddress: buildRecipientAddress(order),
        codAmount: codAmounts.get(order.id) ?? 0,
        note: courierNotes.get(order.id) ?? undefined,
      })),
    );
  } catch (err) {
    if (err instanceof CourierOutcomeUnknownError) {
      for (const order of claimed) {
        await flagCourierOutcomeUnknown(order.id, order.orderNumber, err.message);
        failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Booking outcome unknown — check Steadfast before booking again" });
      }
      return { booked: [], failed };
    }
    for (const order of claimed) await releaseCourierBooking(order.id);
    throw err;
  }
  const byInvoice = new Map(results.map((r) => [r.invoice, r]));

  const booked: BulkCourierBookResult["booked"] = [];
  for (const order of claimed) {
    const result = byInvoice.get(order.orderNumber);
    // Success is judged by "did Steadfast actually give us a consignment_id + tracking_code", not
    // by matching a specific `status` value — Steadfast's own bulk response format for a *successful*
    // item was never confirmed (see steadfast.ts's RawSteadfastBulkResultItem comment), so gating on
    // an assumed status string/code risked marking real bookings as failed if that assumption was
    // wrong. This was the actual bug behind bulk booking silently failing entirely.
    if (!result || !result.consignment_id || !result.tracking_code) {
      const reason = result?.message ?? "No result returned by Steadfast";
      if (!result?.message) {
        logger.error(`[steadfast] bulk item for ${order.orderNumber} had no usable result:`, { detail: JSON.stringify(result) });
      }
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason });
      await releaseCourierBooking(order.id);
      continue;
    }

    await prisma.order.update({
      where: { id: order.id },
      data: {
        carrier: "Steadfast",
        trackingNumber: result.tracking_code,
        courierConsignmentId: String(result.consignment_id),
        courierStatus: "in_review",
        courierTrackingLink: result.tracking_link ?? null,
        courierBookedAt: new Date(),
        courierBookingStartedAt: null,
        courierSyncError: null,
        courierNoteSent: courierNotes.get(order.id) ?? null,
        ...bookedCodFact(codAmounts.get(order.id) ?? 0),
      },
    });
    await moveOnBooking(order.id, order.status);
    await syncOrderShipmentsSafely(order.id);
    await fillForBookedOrder(order.id, String(result.consignment_id), fillPlan);
    booked.push({ orderId: order.id, orderNumber: order.orderNumber, trackingNumber: result.tracking_code });
  }

  if (booked.length) {
    notify({
      type: "order.courier_booked",
      title: `${booked.length} order(s) booked with Steadfast`,
      body: failed.length ? `${failed.length} order(s) could not be booked` : undefined,
      link: `/admin/orders`,
    });
  }

  return { booked, failed };
}

/** Extracts a message worth showing an admin from whatever getSteadfastStatusByConsignmentId threw
 * — AppError.message is already human-readable; anything else falls back to a generic string
 * rather than leaking a raw axios/network error shape into the UI. */
function syncErrorMessage(err: unknown): string {
  return err instanceof AppError || err instanceof Error ? err.message : "Could not reach Steadfast";
}

/**
 * A finished order whose parcel Steadfast no longer answers for (HTTP 401 or 404): it was deleted there before pickup
 * (an order cancelled minutes after booking), or it sits on another account. Nothing more can come of it, so the sweep
 * says so on the order and looks again only once a week, instead of failing every round for good (Tahafi G2JDFE,
 * 2026-12-15 to 12-20). A live order is never treated this way: its failure still shows and still counts.
 */
export const PARCEL_GONE_REASON = "Steadfast no longer shows this parcel — it was deleted there or is on another account";
const PARCEL_GONE_RECHECK_MS = 7 * 86_400_000;
const parcelGone = (err: unknown) => /\bHTTP 40[14]\b/.test(syncErrorMessage(err));

/** Why a parcel booked on a courier account this store can't read (Order.courierExternal) is never checked. */
export const EXTERNAL_COURIER_REASON = "Booked on another courier account — its status can't be checked from here; update it by hand";

export interface CourierExternalResult {
  updated: string[];
  skipped: Array<{ orderId: string; orderNumber: string | null; reason: string }>;
}

/** Marks booked parcels as being on another courier account (or back on ours). On another account: never polled,
 * auto-synced or marked "sync failed" again, and its old sync error goes — it was the 401 of a key that can't see it.
 * Back on ours: due for a status check straight away. Orders that aren't booked are skipped and said so. */
export async function setCourierExternal(orderIds: string[], external: boolean, adminId: string, ip?: string): Promise<CourierExternalResult> {
  const found = await prisma.order.findMany({ where: { id: { in: orderIds }, deletedAt: null }, select: { id: true, orderNumber: true, courierConsignmentId: true } });
  const byId = new Map(found.map((o) => [o.id, o]));
  const updated: string[] = [];
  const skipped: CourierExternalResult["skipped"] = [];
  for (const id of new Set(orderIds)) {
    const order = byId.get(id);
    if (!order) skipped.push({ orderId: id, orderNumber: null, reason: "Order not found" });
    else if (!order.courierConsignmentId) skipped.push({ orderId: id, orderNumber: order.orderNumber, reason: "Not booked with a courier" });
    else updated.push(id);
  }
  if (updated.length) {
    await prisma.order.updateMany({
      where: { id: { in: updated } },
      data: external ? { courierExternal: true, courierSyncError: null } : { courierExternal: false, courierNextPollAt: null },
    });
    recordAudit({
      adminId,
      action: external ? "order.courier_external_set" : "order.courier_external_cleared",
      entityType: "orders",
      entityId: updated.length === 1 ? updated[0]! : null,
      ipAddress: ip ?? null,
      metadata: { orderIds: updated },
    });
  }
  return { updated, skipped };
}

async function recordCourierSyncError(orderId: string, message: string) {
  await prisma.order.update({ where: { id: orderId }, data: { courierSyncError: message } });
}

export async function refreshSteadfastStatus(orderId: string) {
  const order = await getOrderById(orderId);
  if (!order.courierConsignmentId) throw AppError.badRequest("This order has not been booked with a courier yet");
  if (order.courierExternal) throw AppError.badRequest(EXTERNAL_COURIER_REASON);

  try {
    const status = await parcelStatus(order);
    await applyCourierStatus(order, status, "ON_DEMAND");
  } catch (err) {
    // A rate limit says nothing about this parcel: no sync error is pinned on it.
    if (!(err instanceof CourierRateLimitedError)) await recordCourierSyncError(orderId, syncErrorMessage(err));
    throw err;
  }
  return getOrderById(orderId);
}

export interface BulkCourierSyncResult {
  synced: Array<{ orderId: string; orderNumber: string; courierStatus: string }>;
  failed: Array<{ orderId: string; orderNumber: string; reason: string }>;
}

/** Bulk Sync and Check score stop this long into a request — well inside nginx's 60 s proxy timeout — and report the rest
 * as not checked, instead of the whole request turning into a 504 with nothing saved to show for it. */
const BULK_COURIER_BUDGET_MS = 40_000;

/** Admin-triggered bulk "Sync courier status" for a set of already-booked orders — the selection-
 * based counterpart to bookOrdersWithSteadfastBulk. Unlike syncPendingCourierStatuses (the cron
 * sweep), this always re-checks every order passed in, including terminal ones, since an admin who
 * explicitly selected them wants a fresh answer right now — within the request budget; a 429 from Steadfast stops it. */
export async function bulkSyncCourierStatuses(orderIds: string[], opts: { budgetMs?: number } = {}): Promise<BulkCourierSyncResult> {
  const orders = await prisma.order.findMany({ where: { id: { in: orderIds } } });
  const budgetMs = opts.budgetMs ?? BULK_COURIER_BUDGET_MS;
  const startedAt = Date.now();

  const synced: BulkCourierSyncResult["synced"] = [];
  const failed: BulkCourierSyncResult["failed"] = [];
  let rateLimited = false;
  for (const order of orders) {
    if (!order.courierConsignmentId) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Not booked with a courier" });
      continue;
    }
    if (order.courierExternal) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: EXTERNAL_COURIER_REASON });
      continue;
    }
    if (rateLimited) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Not checked — Steadfast is limiting requests; try again in a minute" });
      continue;
    }
    if (Date.now() - startedAt > budgetMs) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Not checked yet — run Sync again for these" });
      continue;
    }
    try {
      const status = await parcelStatus(order);
      await applyCourierStatus(order, status, "ON_DEMAND");
      synced.push({ orderId: order.id, orderNumber: order.orderNumber, courierStatus: status });
    } catch (err) {
      if (err instanceof CourierRateLimitedError) {
        rateLimited = true;
        failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Not checked — Steadfast is limiting requests; try again in a minute" });
        continue;
      }
      const reason = syncErrorMessage(err);
      await recordCourierSyncError(order.id, reason);
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason });
    }
  }

  return { synced, failed };
}

export interface BulkDeliveryScoreResult {
  checked: Array<{ orderId: string; orderNumber: string; successRate: number | null; totalParcels: number; volumeRange: string | null }>;
  failed: Array<{ orderId: string; orderNumber: string; reason: string }>;
}

/** Admin-triggered bulk "Check delivery score" for a set of orders on the admin order list —
 * fraud_check is keyed by phone, not order, so this groups the selection by customerId first and
 * makes one Steadfast call per distinct customer, then fans the cached result back out to every
 * order in that group instead of burning one API call per row. Orders with no linked Customer
 * (shouldn't happen post-checkout — see findOrCreateGuestCustomer — but possible for old rows) are
 * reported as failed up front. Uses the order's own customerPhone snapshot rather than Customer.phone
 * to look up the score, since that's the exact value findOrCreateGuestCustomer wrote to the Customer
 * row at checkout time; the cached result is still stored on the Customer row so it's shared across
 * every one of that customer's orders, not just the ones selected here. */
const BULK_FRAUD_CHECK_SPACING_MS = 1000;
const BULK_FRAUD_CHECK_BUDGET_MS = BULK_COURIER_BUDGET_MS;

export async function checkDeliveryScoresBulk(orderIds: string[]): Promise<BulkDeliveryScoreResult> {
  const orders = await prisma.order.findMany({ where: { id: { in: orderIds } } });

  const checked: BulkDeliveryScoreResult["checked"] = [];
  const failed: BulkDeliveryScoreResult["failed"] = [];

  const groupsByCustomerId = new Map<string, typeof orders>();
  for (const order of orders) {
    if (!order.customerId) {
      failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "No customer record linked to this order" });
      continue;
    }
    const group = groupsByCustomerId.get(order.customerId);
    if (group) group.push(order);
    else groupsByCustomerId.set(order.customerId, [order]);
  }

  const startedAt = Date.now();
  let first = true;
  for (const [customerId, group] of groupsByCustomerId) {
    // Pacing (and 429 retries inside getSteadfastFraudCheck) make a big selection slow; stop well before
    // nginx's 60s proxy timeout turns the whole request into a 504 and report the rest as not checked.
    if (Date.now() - startedAt > BULK_FRAUD_CHECK_BUDGET_MS) {
      for (const order of group) {
        failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason: "Not checked yet — run Check score again for these" });
      }
      continue;
    }
    // Pace the calls: Steadfast's score endpoint answers a burst with HTTP 429.
    if (!first) await new Promise((resolve) => setTimeout(resolve, BULK_FRAUD_CHECK_SPACING_MS));
    first = false;
    try {
      const result = await checkAndUpdateDeliveryScore(customerId, group[0]!.customerPhone);
      for (const order of group) {
        checked.push({
          orderId: order.id,
          orderNumber: order.orderNumber,
          successRate: result.successRate,
          totalParcels: result.totalParcels,
          volumeRange: result.volumeRange,
        });
      }
    } catch (err) {
      const reason = syncErrorMessage(err);
      for (const order of group) failed.push({ orderId: order.id, orderNumber: order.orderNumber, reason });
    }
  }

  return { checked, failed };
}

/** A phone's Steadfast delivery score as the Tahafi chat app gets it. */
export interface PhoneCourierScore {
  phone: string;
  status: "OK" | "ERROR";
  /** 0-100, or null when Steadfast has no history for the phone (not a bad score). */
  successRate: number | null;
  cancellationRate: number | null;
  returnRate: number | null;
  /** Exact delivered + cancelled when Steadfast gave the counts, else the lower bound of its range ("25+" -> 25); 0 = no history. */
  totalParcels: number;
  /** Exact counts, or null on an answer without them. */
  deliveredCount: number | null;
  cancelledCount: number | null;
  volumeRange: string | null;
  fraudReports: number;
  doubtfulReports: boolean;
  fraudCategories: FraudCategory[];
  /** Parcels with other couriers (Pathao, Paperfly…), when the cross-courier look-up is connected; empty = nothing known. */
  otherCouriers: OtherCourierRecord[];
  checkedAt: string | null;
  /** True when this is a score already stored on the website (no Steadfast call was made). */
  cached: boolean;
  error: string | null;
}

/**
 * The Tahafi chat app's courier check (service key, 2026-12-08: the owner wanted the chat app to show the same Steadfast
 * check the website shows). A phone checked within `maxAgeDays` (any source: checkout, admin, lead, the app) gets that
 * stored answer; otherwise one Steadfast call, paced like the bulk check, kept by phone and on that phone's customer (so
 * the order list shows it too). Only the score goes back: no order, name or address. One phone failing (429, Steadfast
 * down) does not fail the others.
 */
export async function courierScoresByPhones(phones: string[], maxAgeDays: number): Promise<PhoneCourierScore[]> {
  const unique = [...new Set(phones)];
  const cutoff = new Date(Date.now() - maxAgeDays * 86_400_000);
  const [stored, linked] = await Promise.all([
    maxAgeDays > 0
      ? prisma.courierScoreCheck.findMany({ where: { phone: { in: unique }, checkedAt: { gte: cutoff } }, orderBy: { checkedAt: "desc" }, distinct: ["phone"] })
      : Promise.resolve([]),
    prisma.order.findMany({
      where: { customerPhone: { in: unique }, customerId: { not: null } },
      distinct: ["customerPhone"],
      orderBy: { createdAt: "desc" },
      select: { customerPhone: true, customerId: true },
    }),
  ]);
  const storedByPhone = new Map(stored.map((c) => [c.phone, c]));
  const customerByPhone = new Map(linked.map((o) => [o.customerPhone, o.customerId]));

  const out: PhoneCourierScore[] = [];
  let calls = 0;
  for (const phone of unique) {
    const c = storedByPhone.get(phone);
    if (c) {
      out.push({
        phone,
        status: "OK",
        successRate: c.successRate,
        cancellationRate: c.cancellationRate,
        returnRate: c.returnRate,
        totalParcels: c.totalParcels,
        deliveredCount: c.deliveredCount,
        cancelledCount: c.cancelledCount,
        volumeRange: c.volumeRange,
        fraudReports: c.fraudReports,
        doubtfulReports: c.doubtfulReports,
        fraudCategories: parseFraudCategories(c.fraudCategories),
        otherCouriers: parseOtherCourierRecords(c.otherCouriers),
        checkedAt: c.checkedAt.toISOString(),
        cached: true,
        error: null,
      });
      continue;
    }
    // Pace the calls: Steadfast's score endpoint answers a burst with HTTP 429.
    if (calls++ > 0) await new Promise((resolve) => setTimeout(resolve, BULK_FRAUD_CHECK_SPACING_MS));
    try {
      const r = await scorePhone(phone, { source: "chat_app", customerId: customerByPhone.get(phone) ?? null });
      out.push({ phone, status: "OK", ...pickScore(r), otherCouriers: r.otherCouriers, checkedAt: r.checkedAt.toISOString(), cached: false, error: null });
    } catch (err) {
      out.push({ phone, status: "ERROR", successRate: null, cancellationRate: null, returnRate: null, totalParcels: 0, deliveredCount: null, cancelledCount: null, volumeRange: null, fraudReports: 0, doubtfulReports: false, fraudCategories: [], otherCouriers: [], checkedAt: null, cached: false, error: syncErrorMessage(err) });
    }
  }
  return out;
}

function pickScore(r: SteadfastFraudCheck) {
  return {
    successRate: r.successRate,
    cancellationRate: r.cancellationRate,
    returnRate: r.returnRate,
    totalParcels: r.totalParcels,
    deliveredCount: r.deliveredCount,
    cancelledCount: r.cancelledCount,
    volumeRange: r.volumeRange,
    fraudReports: r.fraudReports,
    doubtfulReports: r.doubtfulReports,
    fraudCategories: r.fraudCategories,
  };
}

// Never block viewing an order on Steadfast being reachable, and never re-check on every single
// request — a 2-minute floor is short enough to feel "live" to an admin flipping between orders,
// long enough that repeatedly opening/re-rendering the same order in a session doesn't hammer
// Steadfast's API.
const AUTO_SYNC_STALE_MS = 2 * 60 * 1000;

/** Used by GET /api/orders/:id so opening an order's detail page always shows a current courier
 * status without the admin having to click "Sync Now" first. Only fires for orders that are booked,
 * not yet in a terminal delivery state, and stale — otherwise just returns the order as stored. */
export async function getOrderByIdWithAutoSync(orderId: string) {
  const order = await getOrderById(orderId);
  const isStale = !order.courierStatusSyncedAt || Date.now() - new Date(order.courierStatusSyncedAt).getTime() > AUTO_SYNC_STALE_MS;
  const isTerminal = order.courierStatus ? TERMINAL_COURIER_STATUSES.includes(order.courierStatus) : false;

  if (!order.courierConsignmentId || order.courierExternal || isTerminal || !isStale) return order;

  try {
    return await refreshSteadfastStatus(orderId);
  } catch {
    // Error already persisted inside refreshSteadfastStatus; re-fetch so the caller still sees it.
    return getOrderById(orderId);
  }
}

/** Clears a stuck courier booking so the order can be re-booked. Exists for the case where the
 * consignment was voided/deleted from the Steadfast merchant panel directly — status_by_cid then
 * has nothing to report for that consignment_id, refreshSteadfastStatus just keeps failing, and
 * without this there was no way back into a bookable state (bookOrderWithSteadfast refuses to
 * re-book while courierConsignmentId is still set). Deliberately leaves the order's own `status`
 * untouched — unlinking is about the courier record, not a claim about fulfillment state, and an
 * admin who already manually marked it Shipped/Packed shouldn't have that silently reverted. */
export async function unlinkCourierBooking(orderId: string) {
  const order = await getOrderById(orderId);
  if (!order.courierConsignmentId) throw AppError.badRequest("This order has no courier booking to unlink");

  await prisma.order.update({
    where: { id: orderId },
    data: {
      carrier: null,
      trackingNumber: null,
      courierConsignmentId: null,
      courierStatus: null,
      courierTrackingLink: null,
      courierBookedAt: null,
      courierBookingStartedAt: null,
      courierStatusSyncedAt: null,
      courierSyncError: null,
      // The facts belong to that consignment, not to the next one.
      courierCodBooked: null,
      courierCodNow: null,
      courierCodSource: null,
      courierCodAt: null,
      doorShortfallAt: null,
    },
  });
  // The unlinked consignment's leg is kept as history, no longer tracked (docs/COURIER_COSTS.md).
  await syncOrderShipmentsSafely(orderId);

  notify({
    type: "order.courier_update",
    title: `Order ${order.orderNumber}'s courier booking was unlinked`,
    body: "It can be booked with Steadfast again.",
    link: `/admin/orders/${orderId}`,
  });

  return getOrderById(orderId);
}

/** Above this many refused calls in an hour, more are not stored (a flood can't fill the table); the report still shows it. */
const MAX_REJECTIONS_PER_HOUR = 500;

/** A webhook call refused at the token check — when and why, nothing else. Never throws (the 401 is answered regardless). */
export async function recordWebhookRejection(reason: "not_configured" | "missing_token" | "bad_token") {
  try {
    const recent = await prisma.courierWebhookRejection.count({ where: { receivedAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (recent < MAX_REJECTIONS_PER_HOUR) await prisma.courierWebhookRejection.create({ data: { reason } });
  } catch (err) {
    captureError(err, { msg: "[steadfast-webhook] could not record a refused call:" });
  }
}

/** Webhook payloads from Steadfast carry no signature — rather than trusting the posted status
 * directly, this re-fetches the status from Steadfast's own API using only the consignment_id out
 * of the payload, mirroring the SSLCommerz IPN handler's "verify server-to-server, never trust the
 * callback body" pattern (providers/payment/sslcommerz.ts). Silently no-ops on an unrecognized
 * consignment_id or malformed payload — Steadfast doesn't require (or check) a response body, and
 * there is nothing useful to do with a webhook we can't tie back to one of our orders. */
export async function handleSteadfastWebhook(payload: unknown, meta: { idempotencyKey?: string | null } = {}) {
  const event = parseSteadfastWebhook(payload);
  const idempotencyKey = meta.idempotencyKey?.trim().slice(0, 200) || null;
  // Steadfast sends the same Idempotency-Key on every retry of one event: the first one is the one that counts. The log
  // row is written first and claims the key, so two retries arriving together can't both be processed (the second hits
  // the unique key and is a duplicate) — before, both passed a read check and the second failed to log.
  const logData = {
    idempotencyKey,
    notificationType: event.notificationType,
    consignmentId: event.consignmentId,
    status: event.status,
    codAmount: event.codAmount,
    deliveryCharge: event.deliveryCharge,
    trackingMessage: event.trackingMessage,
    payload: (payload && typeof payload === "object" ? payload : { body: String(payload) }) as Prisma.InputJsonValue,
  };
  let logId: string | null = null;
  try {
    logId = (await prisma.courierWebhookEvent.create({ data: { ...logData, outcome: "RECEIVED" }, select: { id: true } })).id;
  } catch (err) {
    if (idempotencyKey && isUniqueViolation(err)) return "DUPLICATE";
    captureError(err, { msg: "[steadfast-webhook] could not log the event:" });
  }

  let orderId: string | null = null;
  let verifiedStatus: string | null = null;
  let outcome = "NO_CONSIGNMENT";
  try {
    // A return list names many parcels and none at the top (courier-bridge.service.ts).
    if (event.notificationType === "return_list_accepted") {
      await applyBridgeSignals(event.notificationType, payload, { orderId: null, logKey: idempotencyKey ?? logId ?? `${Date.now()}` });
      outcome = "APPLIED";
      return outcome;
    }
    if (!event.consignmentId) return outcome;
    const orderSelect = { id: true, orderNumber: true, status: true, total: true, courierCollectedAmount: true, courierBookedAt: true, createdAt: true } as const;
    let order = await prisma.order.findFirst({ where: { courierConsignmentId: event.consignmentId }, select: orderSelect });
    // A booking whose answer was lost: Steadfast's update names our invoice and the consignment it made — attach it
    // (only to an order still holding that lost booking, and only once Steadfast's own API confirms the consignment).
    if (!order && event.invoice && event.trackingCode) {
      const lost = await prisma.order.findFirst({
        where: { orderNumber: event.invoice, courierConsignmentId: null, courierBookingStartedAt: { not: null }, deletedAt: null, status: { notIn: [...NOT_BOOKABLE_STATUSES] } },
        select: { id: true, orderNumber: true, status: true, courierConsignmentId: true, courierSyncError: true, courierBookingStartedAt: true },
      });
      if (lost && isCourierOutcomeUnknown(lost)) {
        const courierStatus = await getProviders().courier.statusByConsignment(event.consignmentId);
        await attachExistingConsignment(lost, { consignmentId: event.consignmentId, trackingCode: event.trackingCode, courierStatus }, "webhook");
        order = await prisma.order.findFirst({ where: { courierConsignmentId: event.consignmentId }, select: orderSelect });
      }
    }
    outcome = "NO_ORDER";
    if (!order) return outcome;
    orderId = order.id;

    // A changed cash-on-delivery amount (cod-fact.ts): kept first, so it is not lost when the status can't be asked below.
    const codChange = codChangeOf(payload);
    if (codChange) await recordCodChange(order.id, codChange);
    // Return progress, cancel requests, panel edits (courier-bridge.service.ts) — also before the status call, never throws.
    await applyBridgeSignals(event.notificationType, payload, { orderId: order.id, logKey: idempotencyKey ?? logId ?? `${Date.now()}` });

    const status = await getProviders().courier.statusByConsignment(event.consignmentId);
    // Kept beside the body's own claim (event.status): the health report counts how often the two disagree.
    verifiedStatus = status;
    // A delivery push whose amount is below the booked COD is the changed COD, told late (7 of 7 posted payouts agreed);
    // one equal to it proves nothing and is not kept. Before the status is applied, so delivery books what was collected.
    if (!codChange && event.notificationType === "delivery_status" && event.status === "delivered" && event.codAmount !== null && DELIVERED_COURIER_STATUSES.includes(status)) {
      const { courierCodNow } = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { courierCodNow: true } });
      if (courierCodNow === null && event.codAmount < (await bookedCod(order))) await recordCodChange(order.id, { from: null, to: event.codAmount, source: "COURIER", at: null });
    }
    await applyCourierStatus(order, status, "WEBHOOK");
    // The status check may have delivered it, booked in full, before the amount was told (§5d).
    await applyDoorCollection(order.id);
    // The delivery charge Steadfast states with a delivery status (domain/shipments/courier-charge.ts).
    if (event.notificationType === "delivery_status" && event.deliveryCharge !== null) {
      await recordCourierCharge(event.consignmentId, event.deliveryCharge).catch((err) => captureError(err, { msg: "[steadfast-webhook] could not keep the delivery charge:" }));
    }
    // What the rider collected on a partial delivery (PAYMENT_LEDGER §5b) — accepted only when Steadfast's own status API
    // also says partly delivered (its approval may still be pending), so a mistyped or replayed body can't put money on an
    // order. A changed cash-on-delivery amount (§5c) says it best; else the push's cod_amount, when it is below the booked
    // COD: Steadfast often leaves it at the booked amount (2026-11-06: 999 pushed, 100 collected), which is never money.
    if (PARTIAL_COURIER_STATUSES.includes(status)) {
      const fact = (await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { courierCodNow: true } })).courierCodNow;
      const said = fact !== null ? Number(fact) : event.status === "partial_delivered" ? event.codAmount : null;
      if (said !== null && said < (await bookedCod(order))) await recordCourierCollected(order, said);
    }
    outcome = "APPLIED";
    return outcome;
  } catch (err) {
    outcome = "FAILED";
    throw err;
  } finally {
    if (logId) {
      await prisma.courierWebhookEvent
        .update({ where: { id: logId }, data: { orderId, verifiedStatus, outcome } })
        .catch((err) => captureError(err, { msg: "[steadfast-webhook] could not record the outcome:" }));
    }
  }
}

const DELIVERED_COURIER_STATUSES = ["delivered", "delivered_approval_pending"];
/** Steadfast's words for a partly delivered parcel: agreed, or waiting for its own approval. */
const PARTIAL_COURIER_STATUSES = ["partial_delivered", "partial_delivered_approval_pending"];

/** The COD Steadfast was booked for: the order total less what was prepaid other than through the courier. */
async function bookedCod(order: { id: string; total: Prisma.Decimal }) {
  const prepaid = await prisma.payment.aggregate({ where: { orderId: order.id, status: "SUCCEEDED", purpose: "ORDER", provider: { not: "COD" } }, _sum: { amount: true } });
  return Math.max(0, Number(order.total) - Number(prepaid._sum.amount ?? 0));
}

/** Keeps Steadfast's reported collection on the order (with a timeline line when it changes), then settles it as the
 * return charge if the customer kept nothing (settleCourierCollected decides; it waits for the reconciliation otherwise). */
async function recordCourierCollected(order: { id: string; courierCollectedAmount: Prisma.Decimal | null }, collected: number) {
  if (order.courierCollectedAmount === null || !order.courierCollectedAmount.equals(collected)) {
    const [current, currency] = await Promise.all([prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } }), getCurrency()]);
    await prisma.order.update({
      where: { id: order.id },
      data: {
        courierCollectedAmount: collected,
        courierCollectedAt: new Date(),
        statusHistory: { create: { status: current.status, note: `Steadfast: the rider collected ${currency} ${collected.toFixed(2)} on this partial delivery` } },
      },
    });
  }
  await settleCourierCollected(order.id);
}

/** One sweep's limits: at most this many parcels, for at most this long (the cron fires every 15 minutes). */
export const COURIER_SWEEP_MAX_PER_RUN = 150;
export const COURIER_SWEEP_BUDGET_MS = 8 * 60_000;

export interface CourierSweepResult {
  /** Parcels whose status was asked for this run. */
  checked: number;
  /** …of which the courier status changed. */
  changed: number;
  /** Parcels due when the run started (more than `checked` = the rest wait for the next run, oldest-due first). */
  due: number;
  /** Steadfast answered 429: the run stopped there. */
  rateLimited: boolean;
  /** Steadfast failed several checks in a row (down / 5xx / timeouts): the run stopped there. */
  courierDown: boolean;
  /** The poll level used (courier-sync-policy.ts): 0 = full pace. */
  level: number;
  /** Booked orders moved on to SHIPPED that a booking had left behind (blueprint P0.5). */
  repaired: number;
}

/** Called every 15 minutes by jobs/courier-status-cron.ts — the backstop behind the webhook: re-checks every booked parcel
 * that is due (courierNextPollAt NULL or past), oldest-due first, at most COURIER_SWEEP_MAX_PER_RUN per run and within
 * COURIER_SWEEP_BUDGET_MS. Each check schedules the parcel's next one from its age and the poll level, so old, quiet
 * parcels stop crowding out fresh ones; a check that fails is rescheduled too, so a broken consignment can't block the
 * head of the queue. A 429 stops the run and leaves the rest due. `orderIds` limits the sweep (tests, targeted re-runs). */
/** Consecutive failed status checks after which a sweep run treats Steadfast as down and stops. */
export const COURIER_DOWN_AFTER_FAILURES = 3;

export async function syncPendingCourierStatuses(
  opts: { now?: Date; maxPerRun?: number; budgetMs?: number; orderIds?: string[] } = {},
): Promise<CourierSweepResult> {
  const now = opts.now ?? new Date();
  // Blueprint P0.5: a booking left before PROCESSING by a failure moves on before the status checks.
  const repaired = opts.orderIds ? 0 : await repairBookedNotProcessing(now);
  const level = await currentPollLevel(now);
  const where = {
    ...OPEN_PARCEL_WHERE,
    ...(opts.orderIds ? { id: { in: opts.orderIds } } : {}),
    AND: [{ OR: [{ courierNextPollAt: null }, { courierNextPollAt: { lte: now } }] }],
  };
  const [due, batch] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      select: { id: true, orderNumber: true, status: true, carrier: true, courierConsignmentId: true, courierStatus: true, courierBookedAt: true, createdAt: true },
      orderBy: [{ courierNextPollAt: { sort: "asc", nulls: "first" } }, { courierBookedAt: "asc" }],
      take: opts.maxPerRun ?? COURIER_SWEEP_MAX_PER_RUN,
    }),
  ]);

  const budgetMs = opts.budgetMs ?? COURIER_SWEEP_BUDGET_MS;
  const startedAt = Date.now();
  let checked = 0;
  let changed = 0;
  let rateLimited = false;
  // Steadfast down (502s, timeouts): a few failures in a row end the run instead of one error per parcel (4,896 on
  // 2026-11-05/06). The parcels not reached stay due and are checked on the next run.
  let failedInARow = 0;
  let courierDown = false;
  for (const order of batch) {
    if (Date.now() - startedAt > budgetMs) break;
    const nextPollAt = new Date(Date.now() + pollIntervalMs(now.getTime() - (order.courierBookedAt ?? order.createdAt).getTime(), level));
    try {
      const status = await parcelStatus(order);
      checked++;
      failedInARow = 0;
      if (status !== order.courierStatus) {
        await applyCourierStatus(order, status, "POLL", nextPollAt);
        changed++;
      } else {
        // Unchanged (or recovered from an earlier failed check): a fresh sync time, no error, and the next check scheduled.
        await prisma.order.update({ where: { id: order.id }, data: { courierStatusSyncedAt: new Date(), courierSyncError: null, courierNextPollAt: nextPollAt } });
      }
    } catch (err) {
      if (err instanceof CourierRateLimitedError) {
        rateLimited = true;
        logger.warn("[courier-status-cron] Steadfast is rate-limiting — stopping this run; the rest stay due", { detail: String(err.retryAfterMs ?? "") });
        break;
      }
      checked++;
      if (TERMINAL_ORDER_STATUSES.includes(order.status) && parcelGone(err)) {
        await prisma.order.update({ where: { id: order.id }, data: { courierSyncError: PARCEL_GONE_REASON, courierNextPollAt: new Date(Date.now() + PARCEL_GONE_RECHECK_MS) } });
        continue;
      }
      failedInARow++;
      await prisma.order.update({ where: { id: order.id }, data: { courierSyncError: syncErrorMessage(err), courierNextPollAt: nextPollAt } });
      if (failedInARow >= COURIER_DOWN_AFTER_FAILURES) {
        courierDown = true;
        captureError(err, { msg: `[courier-status-cron] Steadfast failed ${failedInARow} checks in a row — stopping this run; the rest stay due:` });
        break;
      }
      if (failedInARow === 1) captureError(err, { msg: `[courier-status-cron] failed to refresh order ${order.id}:` });
    }
  }
  return { checked, changed, due, rateLimited, courierDown, level, repaired };
}
