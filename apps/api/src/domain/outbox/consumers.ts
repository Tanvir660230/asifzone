/**
 * Outbox consumers (Phase 8, docs/history/PHASE_8_AUDIT.md) — each performs ONE external side effect for an intent recorded in the
 * business transaction. Delivery is at least once, so every consumer states how a repeat stays safe. Consumers read the
 * order row at send time (contact details, immutable totals — I26) and NEVER write business truth.
 */
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { deliverAdminOrderAlertSms, deliverCustomerOrderSms } from "../../lib/order-sms";
import { deliverPaymentConfirmationEmail } from "../../lib/order-mailer";
import { processMetaPurchase } from "../../lib/meta/purchase";
import { processMessagingPurchase } from "../../lib/meta/messaging-purchase";
import { contextFromAttribution } from "../../lib/ad-signals/attribution";
import { processTikTokPurchase } from "../../lib/tiktok/purchase";
import { reportGoogleDelivered, reportMetaDelivered, reportTikTokDelivered, type DeliveredJob } from "../../lib/ad-signals/delivered";
import { getProviders } from "../../providers/registry";
import { deliverPaymentLinkMessage } from "../../lib/payment-link-messages";
import { deliverConversationReply } from "../../lib/conversation-reply";
import { assistInboundMessage } from "../../modules/social-inbox/assist/assist.consumer";
import { importPastChats } from "../../modules/social-inbox/history-import";
import { learnFromReply } from "../../modules/social-inbox/answers/saved-answers.service";
import { processFinancialEvent } from "../finance/events.service";
import { runRulesForEvent } from "../../modules/automation/automation.service";
import { deliverRuleSms } from "../../modules/automation/rule-sms.service";

export type ConsumerResult = "sent" | "disabled" | "skipped";

export interface OutboxConsumer<P = unknown> {
  /** Versioned business events this consumer accepts; a payload of any other type/version is refused (not retried). */
  eventTypes: readonly string[];
  payload: z.ZodType<P>;
  /** How a repeated delivery of the same event stays safe (documented, and asserted non-empty by the guard). */
  idempotency: string;
  handle(payload: P, event: { id: string; eventKey: string }): Promise<ConsumerResult>;
  /** What to keep of the payload once delivered (drops personal data that is only needed for the send). */
  scrub?: (payload: P) => Record<string, unknown>;
}

const TOUCHPOINTS = ["PLACED", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"] as const;
const orderIdPayload = z.object({ orderId: z.string().min(1) });
/** lib/ad-signals/intents.ts: the order and its delivery moment (optional: intents written before it was added). */
const deliveredPayload = z.object({ orderId: z.string().min(1), deliveredAt: z.string().datetime().optional() });

async function orderFacts(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    select: { orderNumber: true, total: true, customerName: true, customerPhone: true, customerEmail: true, deletedAt: true, status: true, paymentMethod: true },
  });
}

export const OUTBOX_CONSUMERS = {
  "customer-order-sms": {
    eventTypes: ["order.placed.v1", "order.status_changed.v1"],
    payload: orderIdPayload.extend({ touchpoint: z.enum(TOUCHPOINTS) }),
    idempotency:
      "Outbox row claim (skip once PROCESSED; a PROCESSING lease blocks a concurrent duplicate). BulkSMSBD has no idempotency key, so a crash after the provider accepted and before the row is marked processed can resend once the lease expires (at-least-once).",
    async handle({ orderId, touchpoint }) {
      const order = await orderFacts(orderId);
      if (!order || order.deletedAt) return "skipped";
      return deliverCustomerOrderSms(order, touchpoint);
    },
  } satisfies OutboxConsumer<{ orderId: string; touchpoint: (typeof TOUCHPOINTS)[number] }>,

  "admin-order-alert-sms": {
    eventTypes: ["order.placed.v1"],
    payload: orderIdPayload,
    idempotency: "Outbox row claim (as customer-order-sms); retried only when every admin phone failed, so a partial success is never re-sent.",
    async handle({ orderId }) {
      const order = await orderFacts(orderId);
      if (!order || order.deletedAt) return "skipped";
      return deliverAdminOrderAlertSms(order);
    },
  } satisfies OutboxConsumer<{ orderId: string }>,

  "payment-receipt-email": {
    eventTypes: ["payment.settled.v1"],
    payload: orderIdPayload,
    idempotency: "Outbox row claim + Resend idempotencyKey = outbox event id (the provider drops a repeat within 24 h).",
    async handle({ orderId }, event) {
      const order = await orderFacts(orderId);
      if (!order || order.deletedAt) return "skipped";
      return deliverPaymentConfirmationEmail(order, event.id);
    },
  } satisfies OutboxConsumer<{ orderId: string }>,

  "customer-payment-link": {
    eventTypes: ["payment_link.send_requested.v1"],
    payload: z.object({ paymentLinkId: z.string().min(1), channel: z.enum(["SMS", "EMAIL"]) }),
    idempotency:
      "Outbox row claim (one row per link × channel × send request); EMAIL also passes the outbox event id as the Resend idempotencyKey. A link that is no longer ACTIVE when the row is processed is skipped, so a stale link is never sent.",
    async handle({ paymentLinkId, channel }, event) {
      return deliverPaymentLinkMessage(paymentLinkId, channel, event.id);
    },
  } satisfies OutboxConsumer<{ paymentLinkId: string; channel: "SMS" | "EMAIL" }>,

  "conversation-reply": {
    eventTypes: ["conversation.reply_requested.v1"],
    payload: z.object({ messageId: z.string().min(1) }),
    idempotency:
      "Outbox row claim (one row per reply message — eventKey is the message id); EMAIL also passes the outbox event id as the Resend idempotencyKey. Meta channels record Meta's message id on the message after sending and skip a message that already has one. SMS has no provider key, and a crash between Meta accepting and the id being saved can resend, once the lease expires (at-least-once).",
    async handle({ messageId }, event) {
      return deliverConversationReply(messageId, event.id);
    },
  } satisfies OutboxConsumer<{ messageId: string }>,

  // Social Inbox: the AI reads a new customer message and either answers a factual question itself (as a
  // `conversation-reply` intent) or leaves a draft for staff.
  "conversation-assist": {
    eventTypes: ["conversation.inbound_received.v1"],
    payload: z.object({ messageId: z.string().min(1) }),
    idempotency:
      "Outbox row claim (one row per inbound message — eventKey is the message id). A repeat run re-checks the thread first: it skips once a newer customer message or any reply exists, and a draft is an upsert (one per conversation).",
    async handle({ messageId }) {
      return assistInboundMessage(messageId);
    },
  } satisfies OutboxConsumer<{ messageId: string }>,

  // Social Inbox: Settings › Integrations › Import past chats — copies recent Messenger / Instagram conversations in.
  "meta-history-import": {
    eventTypes: ["meta.history_import_requested.v1"],
    payload: z.object({ days: z.number().int().min(1).max(90) }),
    idempotency: "Every imported message is stored once by Meta's message id (createMany skipDuplicates), so a repeated run only adds what is new.",
    async handle({ days }) {
      await importPastChats(days);
      return "sent";
    },
  } satisfies OutboxConsumer<{ days: number }>,

  // Social Inbox answer library: each chat reply teaches it which answer a question gets (Messages › Saved answers).
  "answer-learning": {
    eventTypes: ["conversation.reply_recorded.v1"],
    payload: z.object({ messageId: z.string().min(1) }),
    idempotency: "One example per reply message (AnswerExample.messageId is unique, written with an upsert); a repeat only re-checks the grouping.",
    async handle({ messageId }) {
      return (await learnFromReply(messageId)) === "skipped" ? "skipped" : "sent";
    },
  } satisfies OutboxConsumer<{ messageId: string }>,

  // Website Purchase. Since 2026-12-17 recorded when the order is confirmed (lib/meta/confirmed-purchase.ts), with the
  // click ids read back from OrderAttribution; intents recorded at placement before then still carry their context.
  "meta-capi-purchase": {
    eventTypes: ["order.placed.v1", "order.status_changed.v1"],
    payload: orderIdPayload.extend({ context: z.record(z.string(), z.unknown()).optional(), confirmedAt: z.coerce.date().optional() }),
    idempotency: "One outbox key per order (order:<id>, the same at placement and at confirm) + Meta event_id purchase_<orderNumber> (Meta keeps one event per id for 48 h).",
    async handle({ orderId, context, confirmedAt }) {
      if (!getProviders().serverEvents.enabled()) return "disabled";
      const ctx = context ?? contextFromAttribution(await prisma.orderAttribution.findUnique({ where: { orderId } }));
      await processMetaPurchase({ orderId, context: ctx, confirmedAt });
      return "sent";
    },
    // The shopper's IP / user agent / click ids are only needed for the send.
    scrub: ({ orderId, confirmedAt }) => ({ orderId, ...(confirmedAt ? { confirmedAt } : {}) }),
  } satisfies OutboxConsumer<{ orderId: string; context?: Record<string, unknown>; confirmedAt?: Date }>,

  // Chat order Purchase (Messenger / WhatsApp), on confirm, via Conversions API for Business Messaging.
  "meta-messaging-purchase": {
    eventTypes: ["order.status_changed.v1"],
    payload: orderIdPayload.extend({ confirmedAt: z.coerce.date() }),
    idempotency: "One outbox key per order + the AdSignal ledger (META/PURCHASE): a SENT row is final, Meta does not de-duplicate these.",
    async handle({ orderId, confirmedAt }) {
      return processMessagingPurchase({ orderId, confirmedAt });
    },
  } satisfies OutboxConsumer<{ orderId: string; confirmedAt: Date }>,

  // Website Purchase on TikTok. Since 2026-12-19 recorded when the order is confirmed, like Meta's, with the click ids
  // read back from OrderAttribution; intents recorded at placement before then still carry their context.
  "tiktok-events-purchase": {
    eventTypes: ["order.placed.v1", "order.status_changed.v1"],
    payload: orderIdPayload.extend({ context: z.record(z.string(), z.unknown()).optional(), confirmedAt: z.coerce.date().optional() }),
    idempotency: "One outbox key per order (order:<id>, the same at placement and at confirm) + TikTok event_id purchase_<orderNumber> (TikTok keeps one event per pixel + event + id for 48 h).",
    async handle({ orderId, context, confirmedAt }) {
      if (!getProviders().tiktokServerEvents.enabled()) return "disabled";
      const ctx = context ?? contextFromAttribution(await prisma.orderAttribution.findUnique({ where: { orderId } }));
      await processTikTokPurchase({ orderId, context: ctx, confirmedAt });
      return "sent";
    },
    scrub: ({ orderId, confirmedAt }) => ({ orderId, ...(confirmedAt ? { confirmedAt } : {}) }),
  } satisfies OutboxConsumer<{ orderId: string; context?: Record<string, unknown>; confirmedAt?: Date }>,

  // Ad signal programme Phase 2 (lib/ad-signals/delivered.ts): the real outcome of a website order, once delivered.
  "meta-capi-delivered": {
    eventTypes: ["order.status_changed.v1"],
    payload: deliveredPayload,
    idempotency: "One intent per order (eventKey delivered:<orderId>); the AdSignal ledger skips an order already reported for real; Meta event_id delivered_<orderNumber> dedups a retry.",
    async handle(job) {
      if (!getProviders().serverEvents.enabled()) return "disabled";
      return reportMetaDelivered(job);
    },
  } satisfies OutboxConsumer<DeliveredJob>,

  "tiktok-events-delivered": {
    eventTypes: ["order.status_changed.v1"],
    payload: deliveredPayload,
    idempotency: "One intent per order (eventKey delivered:<orderId>); the AdSignal ledger skips an order already reported for real; TikTok event_id delivered_<orderNumber> dedups a retry.",
    async handle(job) {
      if (!getProviders().tiktokServerEvents.enabled()) return "disabled";
      return reportTikTokDelivered(job);
    },
  } satisfies OutboxConsumer<DeliveredJob>,

  "google-ads-delivered": {
    eventTypes: ["order.status_changed.v1"],
    payload: deliveredPayload,
    idempotency:
      "One intent per order (eventKey delivered:<orderId>) + Google transactionId = order number: a repeat for the same conversion action is treated as an adjustment of the same conversion, never a second one.",
    async handle(job) {
      if (!getProviders().googleConversions.enabled()) return "disabled";
      return reportGoogleDelivered(job);
    },
  } satisfies OutboxConsumer<DeliveredJob>,

  // Financial Core (docs/FINANCE_PHASE_1.md §5): posts a recorded FinancialEvent to the ledger. Not an external side effect,
  // but the same durable, retried, FAILED-surfacing delivery is exactly what event posting needs.
  "finance-event-post": {
    eventTypes: ["finance.event_recorded.v1"],
    payload: z.object({ financialEventId: z.string().min(1) }),
    idempotency:
      "The event row is locked while it posts, a POSTED event is final (database trigger), and the journal's idempotency key is the event identity — a repeat delivery finds the journal and posts nothing.",
    async handle({ financialEventId }) {
      const outcome = await processFinancialEvent(financialEventId);
      return outcome === "posted" ? "sent" : "skipped";
    },
  } satisfies OutboxConsumer<{ financialEventId: string }>,

  // Rules (ERP redesign 2026-12-17, modules/automation): the owner's "when / if / then" for an order, after it commits.
  // Not an external send — its actions go through the same services a person uses — but it needs the same durable,
  // retried delivery after the order transaction, which is what the outbox gives.
  "automation-rules": {
    eventTypes: ["order.placed.v1", "order.status_changed.v1", "payment.settled.v1", "order.return_requested.v1"],
    payload: z.object({ orderId: z.string().min(1), trigger: z.enum(["PLACED", "STATUS", "PAID", "RETURN_ASKED"]), statusTo: z.string().nullable(), eventKey: z.string().min(1) }),
    idempotency: "Each matching rule first claims an AutomationRun row unique on (rule, eventKey); a repeated delivery finds the row and does nothing again.",
    async handle(job) {
      return runRulesForEvent(job);
    },
  } satisfies OutboxConsumer<{ orderId: string; trigger: "PLACED" | "STATUS" | "PAID" | "RETURN_ASKED"; statusTo: string | null; eventKey: string }>,

  // An SMS an owner's rule sends to the order's phone (modules/automation/rule-sms.service.ts).
  "rule-sms": {
    eventTypes: ["automation.sms_requested.v1"],
    payload: z.object({ orderId: z.string().min(1), text: z.string().min(1), statusThen: z.string().min(1) }),
    idempotency: "One intent per rule and event (eventKey), then the outbox row claim, as customer-order-sms.",
    async handle(job) {
      return deliverRuleSms(job);
    },
  } satisfies OutboxConsumer<{ orderId: string; text: string; statusThen: string }>,
} as const;

export type OutboxConsumerName = keyof typeof OUTBOX_CONSUMERS;

export function outboxConsumer(name: string): OutboxConsumer | undefined {
  return (OUTBOX_CONSUMERS as Record<string, OutboxConsumer>)[name];
}
