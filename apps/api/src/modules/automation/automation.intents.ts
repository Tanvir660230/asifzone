/**
 * Rules: the outbox intent an order transaction records when a rule could apply (automation.service.ts runs it after
 * commit). Kept apart from the service so the order service can import it without a cycle.
 */
import type { AppTransactionClient } from "../../config/prisma";
import type { OutboxIntent } from "../../domain/outbox/outbox";

/** The one outbox intent for an order event, or none when no enabled rule waits for it (most stores, most events). */
export async function automationIntents(
  tx: AppTransactionClient,
  event: { orderId: string; trigger: "PLACED" } | { orderId: string; trigger: "STATUS"; statusTo: string; historyId: string },
): Promise<OutboxIntent[]> {
  const waiting = await tx.automationRule.count({
    where: { enabled: true, trigger: event.trigger, ...(event.trigger === "STATUS" ? { statusTo: event.statusTo } : {}) },
  });
  if (!waiting) return [];
  const eventKey = event.trigger === "PLACED" ? `placed:${event.orderId}` : `status:${event.historyId}`;
  return [
    {
      eventType: event.trigger === "PLACED" ? "order.placed.v1" : "order.status_changed.v1",
      consumer: "automation-rules",
      eventKey,
      aggregateType: "Order",
      aggregateId: event.orderId,
      payload: { orderId: event.orderId, trigger: event.trigger, statusTo: event.trigger === "STATUS" ? event.statusTo : null, eventKey },
    },
  ];
}
