/**
 * Purchase on confirm (2026-12-17, owner: "chat order Meta te pathano ar confirm e Purchase").
 *
 * In a cash-on-delivery shop a placed order is only a promise: a quarter are cancelled on the call. So Meta's Purchase
 * is sent when the order is CONFIRMED (leaves Pending for any status but Cancelled), not when it is placed — the ads
 * learn from orders that were really taken. The storefront's browser pixel now sends a custom "OrderPlaced" instead.
 *
 * - A website order (it has an OrderAttribution row) → the pixel's Conversions API ("meta-capi-purchase", the same
 *   event_id purchase_<orderNumber>, the click ids kept with the order), event_time = the confirm.
 * - The same website order → TikTok's Events API too ("tiktok-events-purchase", ../tiktok/purchase.ts; 2026-12-19,
 *   owner: TikTok Purchase on confirm as well). The browser TikTok pixel now sends PlaceAnOrder instead of Purchase.
 * - A chat order (made from, or matched to, a Messenger / WhatsApp conversation) → Conversions API for Business
 *   Messaging ("meta-messaging-purchase", ./messaging-purchase.ts), so click-to-chat ads optimise on purchases.
 *
 * Both outbox keys are one per order, so a confirm → pending → confirm again (or an order whose placement-time
 * Purchase was recorded before this change, key order:<id>) never sends twice.
 */
import type { OrderStatus } from "@prisma/client";
import type { AppTransactionClient } from "../../config/prisma";
import type { OutboxIntent } from "../../domain/outbox/outbox";
import { getProviders } from "../../providers/registry";
import { integrationSetting } from "../../config/integration-overrides";

/**
 * When an order counts as a Purchase for the ad platforms (Settings › Integrations › Meta Pixel › "Count an order as a
 * purchase"; owner 2026-12-22: a switch in the admin, not a code edit). "confirmed" (the default) waits for the confirm;
 * "placed" sends it the moment a website order is placed — more and faster signals for the ads, cancelled orders included.
 */
export type PurchaseTiming = "confirmed" | "placed";

export function purchaseTiming(): PurchaseTiming {
  return integrationSetting("AD_PURCHASE_TIMING").trim().toLowerCase() === "placed" ? "placed" : "confirmed";
}

/** Whether a just-placed website order sends its Purchase now: always when the setting says "placed", otherwise only
 * when it was confirmed in the same transaction. A cancelled order never does. */
export function sendsPurchaseWhenPlaced(status: OrderStatus): boolean {
  if (status === "CANCELLED") return false;
  return purchaseTiming() === "placed" || status !== "PENDING";
}

/** The moment an order counts as taken: it leaves Pending for anything but a cancellation. */
export function isConfirmation(from: OrderStatus, to: OrderStatus): boolean {
  return from === "PENDING" && to !== "PENDING" && to !== "CANCELLED";
}

export async function confirmedPurchaseIntents(tx: AppTransactionClient, orderId: string, confirmedAt: Date): Promise<OutboxIntent[]> {
  const providers = getProviders();
  const website = await tx.orderAttribution.findUnique({ where: { orderId }, select: { orderId: true } });
  const base = { aggregateType: "Order", aggregateId: orderId, eventType: "order.status_changed.v1" } as const;
  if (website) {
    const payload = { orderId, confirmedAt: confirmedAt.toISOString() };
    const intents: OutboxIntent[] = [];
    if (providers.serverEvents.enabled()) intents.push({ ...base, consumer: "meta-capi-purchase", eventKey: `order:${orderId}`, payload });
    if (providers.tiktokServerEvents.enabled()) intents.push({ ...base, consumer: "tiktok-events-purchase", eventKey: `order:${orderId}`, payload });
    return intents;
  }
  if (!providers.messagingEvents.enabled("messenger") && !providers.messagingEvents.enabled("whatsapp")) return [];
  return [{ ...base, consumer: "meta-messaging-purchase", eventKey: `order:${orderId}`, payload: { orderId, confirmedAt: confirmedAt.toISOString() } }];
}
