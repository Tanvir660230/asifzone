import type { OrderStatus } from "@prisma/client";
import type { OutboxIntent } from "../../domain/outbox/outbox";
import { getProviders } from "../../providers/registry";
import { isDeliveredTransition } from "./delivered";

/** The outbox intents a status change produces for the ad platforms — only on the first move into a delivered state,
 * and only for the platforms this store has connected. One intent per platform per order (eventKey), so a duplicate
 * courier push or a status corrected back and forth reports the delivery once. */
export function deliveredSignalIntents(orderId: string, from: OrderStatus, to: OrderStatus): OutboxIntent[] {
  if (!isDeliveredTransition(from, to)) return [];
  const providers = getProviders();
  const base = { eventType: "order.status_changed.v1", eventKey: `delivered:${orderId}`, aggregateType: "Order", aggregateId: orderId, payload: { orderId } } as const;
  return [
    ...(providers.serverEvents.enabled() ? [{ ...base, consumer: "meta-capi-delivered" as const }] : []),
    ...(providers.tiktokServerEvents.enabled() ? [{ ...base, consumer: "tiktok-events-delivered" as const }] : []),
    ...(providers.googleConversions.enabled() ? [{ ...base, consumer: "google-ads-delivered" as const }] : []),
  ];
}
