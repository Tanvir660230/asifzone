import type { OrderStatus, Prisma } from "@prisma/client";
import type { OutboxIntent } from "../../domain/outbox/outbox";
import { getProviders } from "../../providers/registry";
import { isDeliveredTransition } from "./events";

/** The outbox intents a status change produces for the ad platforms (lib/ad-signals/delivered.ts): only on the first
 * move into a delivered state, only for a website order whose shopper allowed ad tracking, and only for the platforms
 * this store has connected. Read inside the transition's transaction, so the decision and the status commit together.
 * One intent per platform per order (eventKey); the AdSignal ledger keeps it to one report even after the outbox row
 * is deleted. */
export async function deliveredSignalIntents(
  tx: Prisma.TransactionClient,
  orderId: string,
  from: OrderStatus,
  to: OrderStatus,
  deliveredAt: Date = new Date(),
): Promise<OutboxIntent[]> {
  if (!isDeliveredTransition(from, to)) return [];
  const providers = getProviders();
  const consumers = [
    ...(providers.serverEvents.enabled() ? (["meta-capi-delivered"] as const) : []),
    ...(providers.tiktokServerEvents.enabled() ? (["tiktok-events-delivered"] as const) : []),
    ...(providers.googleConversions.enabled() ? (["google-ads-delivered"] as const) : []),
  ];
  if (!consumers.length) return [];
  const attribution = await tx.orderAttribution.findUnique({ where: { orderId }, select: { consent: true } });
  if (attribution?.consent !== "GRANTED") return [];
  return consumers.map((consumer) => ({
    eventType: "order.status_changed.v1",
    consumer,
    eventKey: `delivered:${orderId}`,
    aggregateType: "Order",
    aggregateId: orderId,
    payload: { orderId, deliveredAt: deliveredAt.toISOString() },
  }));
}
