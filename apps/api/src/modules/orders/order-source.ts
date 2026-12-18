/**
 * Order source for the admin list and detail: one batched lookup per page (shared `resolveOrderSource`). Website orders
 * use the same credited channel as Analytics › Traffic (creditedChannels), so the list and the report never disagree.
 */
import { resolveOrderSource, type OrderSource } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { captureError } from "../../lib/observability/error-capture";
import { creditedChannels } from "../analytics/traffic.service";

interface OrderRef {
  id: string;
  sessionId: string | null;
  heardFrom: string | null;
  conversationId: string | null;
}

export async function orderSourcesFor(orders: OrderRef[]): Promise<Map<string, OrderSource | null>> {
  const out = new Map<string, OrderSource | null>();
  if (!orders.length) return out;
  const sessionIds = [...new Set(orders.map((o) => o.sessionId).filter((s): s is string => Boolean(s)))];
  const conversationIds = [...new Set(orders.map((o) => o.conversationId).filter((c): c is string => Boolean(c)))];
  const websiteOrderIds = orders.filter((o) => o.sessionId).map((o) => o.id);

  const [credit, conversations, attributions] = await Promise.all([
    // The credit carries the session's first pageview, so its campaign, ad and page come from the same read.
    sessionIds.length ? creditedChannels(sessionIds) : Promise.resolve(new Map<string, never>()),
    conversationIds.length ? prisma.conversation.findMany({ where: { id: { in: conversationIds } }, select: { id: true, channel: true } }) : Promise.resolve([]),
    websiteOrderIds.length
      ? prisma.orderAttribution.findMany({ where: { orderId: { in: websiteOrderIds } }, select: { orderId: true, fbc: true, ttclid: true, gclid: true, gbraid: true, wbraid: true } })
      : Promise.resolve([]),
  ]);
  const channelByConversation = new Map(conversations.map((c) => [c.id, c.channel as string]));
  const attributionByOrder = new Map(attributions.map((a) => [a.orderId, a]));

  for (const o of orders) {
    const c = o.sessionId ? credit.get(o.sessionId) : undefined;
    const a = attributionByOrder.get(o.id);
    out.set(
      o.id,
      resolveOrderSource({
        sessionId: o.sessionId,
        visit: c ? { channel: c.cls.channel, paid: c.cls.paid, reattributed: c.reattributed, utmCampaign: c.touch.utmCampaign, utmContent: c.touch.utmContent, landingPath: c.touch.path } : null,
        clickIds: a ? { fbc: Boolean(a.fbc), ttclid: Boolean(a.ttclid), gclid: Boolean(a.gclid || a.gbraid || a.wbraid) } : null,
        heardFrom: o.heardFrom,
        conversationChannel: o.conversationId ? channelByConversation.get(o.conversationId) : null,
      }),
    );
  }
  return out;
}

/**
 * The same, for a page that must still render when it fails: the source is advisory. A failure is logged and answers
 * null, so callers leave `source` out (the UI hides it) — never "not known", which would state something false.
 */
export async function orderSourcesOrNothing(orders: OrderRef[]): Promise<Map<string, OrderSource | null> | null> {
  try {
    return await orderSourcesFor(orders);
  } catch (err) {
    captureError(err, { msg: "[orders] order source lookup failed:" });
    return null;
  }
}
