import { nextCallingMoment, renderOrderSms } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { getTimezone } from "../../domain/config/commerce-settings";
import { recordOutboxEvents } from "../../domain/outbox/outbox";
import { AppError } from "../../lib/app-error";
import { capabilities, getProviders } from "../../providers/registry";
import { getSettings } from "../settings/settings.service";
import { SMS_HOURS, SMS_PER_PHONE_PER_DAY } from "./automation.rules";

/**
 * A rule's SMS to the order's phone (docs/RULES.md). Asked for here, sent by the outbox ("rule-sms"), so a slow or failing
 * provider never holds a rule up and a failed send is retried. Kept polite: daytime only, a daily limit per phone, and
 * nothing to a blocked customer.
 */
export async function requestRuleSms(input: { order: { id: string; status: string; customerPhone: string }; text: string; key: string }, now = new Date()): Promise<string> {
  const { order } = input;
  if (!capabilities().sms) throw AppError.badRequest("SMS isn't set up for this store");
  const timeZone = await getTimezone();
  const availableAt = nextCallingMoment(now, timeZone, SMS_HOURS);
  await prisma.$transaction(async (tx) => {
    // One at a time per phone, so two rules on one order can't both read "one left".
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rule-sms:${order.customerPhone}`}))`;
    if (await tx.customer.count({ where: { phone: order.customerPhone, isBlocked: true } })) throw AppError.badRequest("the customer is blocked");
    const samePhone = await tx.order.findMany({ where: { customerPhone: order.customerPhone }, select: { id: true } });
    const sent = await tx.outboxEvent.count({
      where: { consumer: "rule-sms", aggregateId: { in: samePhone.map((o) => o.id) }, createdAt: { gte: new Date(now.getTime() - 86_400_000) } },
    });
    if (sent >= SMS_PER_PHONE_PER_DAY) throw AppError.badRequest(`rules already sent this phone ${SMS_PER_PHONE_PER_DAY} SMS in 24 hours`);
    await recordOutboxEvents(tx, [
      {
        eventType: "automation.sms_requested.v1",
        consumer: "rule-sms",
        eventKey: input.key,
        aggregateType: "Order",
        aggregateId: order.id,
        payload: { orderId: order.id, text: input.text, statusThen: order.status },
        availableAt,
      },
    ]);
  });
  return availableAt > now ? `SMS to the customer, waiting for ${SMS_HOURS[0]} in the morning` : "SMS to the customer";
}

/** Sends it. The order is read again: one deleted or cancelled while the SMS waited gets none. */
export async function deliverRuleSms(job: { orderId: string; text: string; statusThen: string }): Promise<"sent" | "skipped"> {
  const order = await prisma.order.findUnique({
    where: { id: job.orderId },
    select: { orderNumber: true, total: true, customerName: true, customerPhone: true, status: true, deletedAt: true },
  });
  if (!order || order.deletedAt || (order.status === "CANCELLED" && job.statusThen !== "CANCELLED")) return "skipped";
  const { storeName } = await getSettings();
  await getProviders().sms.send({ to: order.customerPhone, body: renderOrderSms(job.text, { orderNumber: order.orderNumber, total: Number(order.total), storeName, customerName: order.customerName }) });
  return "sent";
}
