import { UnrecoverableError } from "bullmq";
import type { AdSignalStatus, ConversationChannel } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { getCurrency } from "../../domain/config/commerce-settings";
import { getProviders } from "../../providers/registry";
import { MetaApiError } from "../../providers/errors";
import type { MessagingChannel, MessagingEvent } from "../../providers/events/meta-messaging";
import { metaMatchKeys } from "@clothing-brand/shared";
import { createHash } from "node:crypto";
import { logger } from "../observability/logger";

/**
 * A chat order's Purchase, sent to Meta through the Conversions API for Business Messaging when the order is confirmed
 * (./confirmed-purchase.ts). The chat is the conversation the order was made from; failing that, a WhatsApp/Messenger
 * chat with the same phone number that an ad opened in the last 28 days.
 *
 * Meta does not de-duplicate these events, so AdSignal (platform META, kind PURCHASE) is the ledger: a SENT row is
 * final and no retry, replay or second confirm reports the order again. Skips are written there too, with the reason.
 */

const AD_WINDOW_MS = 28 * 24 * 3600 * 1000;
const CHANNELS: Partial<Record<ConversationChannel, MessagingChannel>> = { MESSENGER: "messenger", WHATSAPP: "whatsapp" };

interface ChatRow {
  channel: ConversationChannel;
  externalThreadId: string | null;
  adId: string | null;
  ctwaClid: string | null;
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** The event Meta wants for one channel. Pure: the order, its chat and the store's own ids in, the event out. */
export function buildMessagingPurchase(input: {
  chat: ChatRow;
  value: number;
  currency: string;
  orderNumber: string;
  phone: string | null;
  confirmedAt: Date;
  pageId: string;
  wabaId: string;
}): MessagingEvent | { skip: string } {
  const channel = CHANNELS[input.chat.channel];
  if (!channel) return { skip: `${input.chat.channel.toLowerCase()} chats cannot be reported to Meta` };
  let user_data: Record<string, unknown>;
  if (channel === "messenger") {
    if (!input.pageId) return { skip: "Facebook Page is not connected" };
    if (!input.chat.externalThreadId) return { skip: "the chat has no Messenger id" };
    user_data = { page_id: input.pageId, page_scoped_user_id: input.chat.externalThreadId };
  } else {
    if (!input.wabaId) return { skip: "WhatsApp Business Account is not connected" };
    if (input.chat.ctwaClid) {
      user_data = { whatsapp_business_account_id: input.wabaId, ctwa_clid: input.chat.ctwaClid };
    } else {
      // No ad click id: Meta matches the person by the hashed phone (7-day window).
      const ph = metaMatchKeys({ phone: input.phone ?? input.chat.externalThreadId }).ph;
      if (!ph) return { skip: "no phone number to match" };
      user_data = { whatsapp_business_account_id: input.wabaId, ...(input.pageId ? { page_id: input.pageId } : {}), ph: [sha256(ph)] };
    }
  }
  return {
    event_name: "Purchase",
    event_time: Math.floor(input.confirmedAt.getTime() / 1000),
    action_source: "business_messaging",
    messaging_channel: channel,
    user_data,
    custom_data: { currency: input.currency, value: input.value, order_id: input.orderNumber },
  };
}

async function chatFor(order: { conversationId: string | null; customerPhone: string }, now: Date): Promise<ChatRow | null> {
  const select = { channel: true, externalThreadId: true, adId: true, ctwaClid: true } as const;
  if (order.conversationId) {
    const linked = await prisma.conversation.findUnique({ where: { id: order.conversationId }, select });
    if (linked) return linked;
  }
  // An order typed in by staff while the customer chatted: the same number, in a chat an ad opened recently.
  const digits = order.customerPhone.replace(/\D/g, "").slice(-10);
  if (digits.length < 10) return null;
  return prisma.conversation.findFirst({
    where: {
      channel: { in: ["MESSENGER", "WHATSAPP"] },
      phone: { endsWith: digits },
      adReferredAt: { gte: new Date(now.getTime() - AD_WINDOW_MS) },
    },
    orderBy: { adReferredAt: "desc" },
    select,
  });
}

async function ledger(orderId: string, status: AdSignalStatus, reason: string | null, value: number | null, occurredAt: Date) {
  const data = { status, reason, value, occurredAt, test: false };
  await prisma.adSignal.upsert({
    where: { orderId_platform_kind: { orderId, platform: "META", kind: "PURCHASE" } },
    create: { orderId, platform: "META", kind: "PURCHASE", ...data, attempts: 1 },
    update: { ...data, attempts: { increment: 1 } },
  });
}

export async function processMessagingPurchase(
  { orderId, confirmedAt }: { orderId: string; confirmedAt: Date },
  now = new Date(),
): Promise<"sent" | "skipped"> {
  const done = await prisma.adSignal.findUnique({ where: { orderId_platform_kind: { orderId, platform: "META", kind: "PURCHASE" } }, select: { status: true } });
  if (done?.status === "SENT") return "skipped";
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { orderNumber: true, total: true, customerPhone: true, conversationId: true, attribution: { select: { orderId: true } } },
  });
  if (!order || order.attribution) return "skipped";
  const chat = await chatFor(order, now);
  if (!chat) return "skipped"; // a phone or shop order with no chat behind it — nothing to report, nothing to note
  const value = Number(order.total);
  const event = buildMessagingPurchase({
    chat,
    value,
    currency: await getCurrency(),
    orderNumber: order.orderNumber,
    phone: order.customerPhone,
    confirmedAt,
    pageId: env.metaInbox.pageId,
    wabaId: env.whatsapp.wabaId,
  });
  if ("skip" in event) {
    await ledger(orderId, "SKIPPED", event.skip, value, confirmedAt);
    return "skipped";
  }
  if (!getProviders().messagingEvents.enabled(event.messaging_channel)) {
    await ledger(orderId, "SKIPPED", `${event.messaging_channel} events are off`, value, confirmedAt);
    return "skipped";
  }
  try {
    const { eventsReceived } = await getProviders().messagingEvents.send(event);
    await ledger(orderId, "SENT", null, value, confirmedAt);
    logger.info(`[meta-messaging] Purchase sent for order ${order.orderNumber} (${event.messaging_channel}${chat.adId ? `, ad ${chat.adId}` : ""}, events_received=${eventsReceived})`);
    return "sent";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await ledger(orderId, "FAILED", message.slice(0, 500), value, confirmedAt).catch(() => undefined);
    logger.error(`[meta-messaging] Purchase for order ${order.orderNumber} failed: ${message}`);
    if (err instanceof MetaApiError && !err.retryable) throw new UnrecoverableError(message);
    throw err;
  }
}
