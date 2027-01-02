/**
 * Rules: the outbox intent an order transaction records when a rule could apply (automation.service.ts runs it after
 * commit). Kept apart from the service so the order service and the payment ledger can import it without a cycle.
 */
import type { Prisma } from "@prisma/client";
import type { AppTransactionClient } from "../../config/prisma";
import type { OutboxIntent } from "../../domain/outbox/outbox";

/** Payments a PAID rule waits for: the customer's own money reaching the store. Not the courier's cash on delivery, not a
 * return charge, not store balance (no new money came in). */
export const CUSTOMER_PAID = { status: "SUCCEEDED", purpose: "ORDER", amount: { gt: 0 }, provider: { notIn: ["COD", "STORE_CREDIT"] } } satisfies Prisma.PaymentWhereInput;

/** Something that happened to an order and that a rule can wait for. */
export type RuleEvent =
  | { orderId: string; trigger: "PLACED" }
  | { orderId: string; trigger: "STATUS"; statusTo: string; historyId: string }
  | { orderId: string; trigger: "PAID"; paymentId: string }
  | { orderId: string; trigger: "RETURN_ASKED"; requestId: string };

/** The one outbox intent for an order event, or none when no enabled rule waits for it (most stores, most events). */
export async function automationIntents(tx: AppTransactionClient, event: RuleEvent): Promise<OutboxIntent[]> {
  const waiting = await tx.automationRule.count({
    where: { enabled: true, trigger: event.trigger, ...(event.trigger === "STATUS" ? { statusTo: event.statusTo } : {}) },
  });
  if (!waiting) return [];
  const { eventType, eventKey } = identity(event);
  return [
    {
      eventType,
      consumer: "automation-rules",
      eventKey,
      aggregateType: "Order",
      aggregateId: event.orderId,
      payload: { orderId: event.orderId, trigger: event.trigger, statusTo: event.trigger === "STATUS" ? event.statusTo : null, eventKey },
    },
  ];
}

/** The event's type, and a key that is the same however often it is delivered. */
function identity(event: RuleEvent): { eventType: string; eventKey: string } {
  switch (event.trigger) {
    case "PLACED":
      return { eventType: "order.placed.v1", eventKey: `placed:${event.orderId}` };
    case "STATUS":
      return { eventType: "order.status_changed.v1", eventKey: `status:${event.historyId}` };
    case "PAID":
      return { eventType: "payment.settled.v1", eventKey: `paid:${event.paymentId}` };
    case "RETURN_ASKED":
      return { eventType: "order.return_requested.v1", eventKey: `return:${event.requestId}` };
  }
}
