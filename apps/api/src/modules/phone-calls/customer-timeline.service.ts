import { dialableNumber, type CustomerTimeline, type CustomerTimelineEvent } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { customersOnNumber, phoneVariants } from "./caller-card.service";
import { agentNames, callerByLabel } from "./call-agents";

/**
 * A customer's history by phone number (2026-12-03 plan, PR 3): everything the ERP already records about this number,
 * merged into one newest-first list. One read, no writes. A number is the customer here — orders placed with it as the
 * main or other number, accounts with it (its verified owner, else guest records), its calls, checkouts and chats — so a family phone shows every order on it.
 */

const PER_SOURCE = 60;
const MAX_LIMIT = 200;
const ORDERS_SCANNED = 150;

const cut = (s: string | null | undefined, n = 160) => {
  const t = (s ?? "").trim().replace(/\s+/g, " ");
  if (!t) return null;
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function event(e: Partial<CustomerTimelineEvent> & Pick<CustomerTimelineEvent, "id" | "kind" | "at">): CustomerTimelineEvent {
  return { orderId: null, orderNumber: null, code: null, amount: null, text: null, by: null, direction: null, durationSec: null, ...e };
}

/** `readChats`: the reader may read the inbox (content.manage); otherwise chat lines say only that a message came or went. */
export async function customerTimeline(raw: string, limit = 80, readChats = false): Promise<CustomerTimeline> {
  const phone = dialableNumber(raw);
  if (!phone) throw AppError.badRequest("Not a phone number");
  const take = Math.min(Math.max(1, Math.floor(limit) || 80), MAX_LIMIT);
  const variants = phoneVariants(phone);
  const byPhone = { in: variants };

  const [orders, customers, conversations] = await Promise.all([
    prisma.order.findMany({
      where: { deletedAt: null, OR: [{ customerPhone: byPhone }, { altPhone: byPhone }] },
      orderBy: { createdAt: "desc" },
      take: ORDERS_SCANNED,
      select: { id: true, orderNumber: true, total: true, createdAt: true },
    }),
    customersOnNumber(byPhone, { id: true }),
    prisma.conversation.findMany({ where: { phone: byPhone }, select: { id: true } }),
  ]);
  const orderIds = orders.map((o) => o.id);
  const numberOf = new Map(orders.map((o) => [o.id, o.orderNumber]));
  const customerIds = customers.map((c) => c.id);
  const onOrders = { orderId: { in: orderIds } };
  const newest = { orderBy: { createdAt: "desc" as const }, take: PER_SOURCE };

  const [history, attempts, calls, credit, issues, returns, leads, messages] = await Promise.all([
    orderIds.length
      ? prisma.orderStatusHistory.findMany({ where: onOrders, ...newest, select: { id: true, orderId: true, status: true, note: true, createdAt: true, changedByAdmin: { select: { name: true } } } })
      : [],
    orderIds.length
      ? prisma.orderConfirmationAttempt.findMany({ where: onOrders, ...newest, select: { id: true, orderId: true, outcome: true, note: true, createdAt: true, admin: { select: { name: true } } } })
      : [],
    prisma.phoneCall.findMany({
      where: { phone: byPhone },
      orderBy: { startedAt: "desc" },
      take: PER_SOURCE,
      select: {
        id: true, orderId: true, direction: true, result: true, startedAt: true, durationSec: true, note: true, agentExtension: true, admin: { select: { name: true } },
        _count: { select: { pbxRecords: { where: { recordingUrl: { not: null }, durationSec: { gt: 0 }, status: "ANSWERED" } } } },
      },
    }),
    customerIds.length
      ? prisma.customerCreditEntry.findMany({
          where: { customerId: { in: customerIds } },
          ...newest,
          select: { id: true, orderId: true, type: true, amount: true, reason: true, createdAt: true, createdByAdmin: { select: { name: true } } },
        })
      : [],
    orderIds.length
      ? prisma.orderIssue.findMany({ where: onOrders, ...newest, select: { id: true, orderId: true, kind: true, note: true, createdAt: true, reportedByName: true, resolvedAt: true } })
      : [],
    orderIds.length
      ? prisma.returnRequest.findMany({ where: onOrders, ...newest, select: { id: true, orderId: true, type: true, status: true, reason: true, createdAt: true } })
      : [],
    prisma.checkoutLead.findMany({
      where: { phone: byPhone },
      ...newest,
      select: { id: true, orderId: true, status: true, outcome: true, value: true, createdAt: true, note: true },
    }),
    conversations.length
      ? prisma.conversationMessage.findMany({
          where: { conversationId: { in: conversations.map((c) => c.id) } },
          orderBy: { createdAt: "desc" },
          take: 30,
          select: { id: true, direction: true, channel: true, body: true, createdAt: true, admin: { select: { name: true } } },
        })
      : [],
  ]);

  const names = agentNames();
  const withOrder = (orderId: string | null) => ({ orderId, orderNumber: orderId ? (numberOf.get(orderId) ?? null) : null });
  const events: CustomerTimelineEvent[] = [
    ...orders.map((o) => event({ id: `o:${o.id}`, kind: "ORDER", at: o.createdAt.toISOString(), ...withOrder(o.id), amount: Number(o.total) })),
    // The first PENDING row is the order being placed, already shown as ORDER.
    ...history
      .filter((h) => h.status !== "PENDING")
      .map((h) => event({ id: `s:${h.id}`, kind: "STATUS", at: h.createdAt.toISOString(), ...withOrder(h.orderId), code: h.status, text: cut(h.note), by: h.changedByAdmin?.name ?? null })),
    ...attempts.map((a) => event({ id: `a:${a.id}`, kind: "CONFIRM", at: a.createdAt.toISOString(), ...withOrder(a.orderId), code: a.outcome, text: cut(a.note), by: a.admin?.name ?? null })),
    ...calls.map((c) =>
      event({
        id: `c:${c.id}`, kind: "CALL", at: c.startedAt.toISOString(), ...withOrder(c.orderId), code: c.result,
        direction: c.direction === "IN" ? "IN" : "OUT", durationSec: c.durationSec, text: cut(c.note), by: callerByLabel(c.admin?.name, c.agentExtension, names),
        recording: c._count.pbxRecords > 0,
      }),
    ),
    ...credit.map((e) =>
      event({ id: `r:${e.id}`, kind: "CREDIT", at: e.createdAt.toISOString(), ...withOrder(e.orderId), code: e.type, amount: Number(e.amount), text: cut(e.reason), by: e.createdByAdmin?.name ?? null }),
    ),
    ...issues.map((i) =>
      event({ id: `i:${i.id}`, kind: "ISSUE", at: i.createdAt.toISOString(), ...withOrder(i.orderId), code: i.kind, text: cut(i.note), by: i.reportedByName ?? null }),
    ),
    ...returns.map((r) => event({ id: `x:${r.id}`, kind: "RETURN", at: r.createdAt.toISOString(), ...withOrder(r.orderId), code: r.type, text: cut(r.reason) })),
    ...leads.map((l) =>
      event({ id: `l:${l.id}`, kind: "LEAD", at: l.createdAt.toISOString(), ...withOrder(l.orderId), code: l.outcome ?? l.status, amount: Number(l.value), text: cut(l.note) }),
    ),
    ...messages.map((m) =>
      event({ id: `m:${m.id}`, kind: "CHAT", at: m.createdAt.toISOString(), code: m.channel, direction: m.direction, text: readChats ? cut(m.body) : null, by: m.admin?.name ?? null }),
    ),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  return { phone, events: events.slice(0, take), more: events.length > take };
}
