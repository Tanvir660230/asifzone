import { UnrecoverableError } from "bullmq";
import type { OrderStatus, Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { getCurrency } from "../../domain/config/commerce-settings";
import { getProviders } from "../../providers/registry";
import { GoogleDataManagerError, MetaApiError, TikTokApiError } from "../../providers/errors";
import type { GoogleConversionEvent, TikTokServerEvent } from "../../providers/capabilities";
import { buildUserData, normalizeEmail, normalizePhone, sha256, type MetaServerEvent } from "../meta/capi";
import { logger } from "../observability/logger";
import { contextFromAttribution } from "./attribution";

/**
 * "Delivered purchase": the server tells each ad platform which website orders were really delivered, and for how much,
 * when the courier (or staff) marks the parcel delivered. In a cash-on-delivery market a placed order is only a promise
 * — about a third never become full revenue — so this is the signal the ads should learn from
 * (docs/superpowers/plans/2026-12-04-ad-signal-programme.md, Phase 2).
 *
 *   - Meta Conversions API: custom event `DeliveredPurchase` (a custom conversion can be built on it and a campaign
 *     optimized for it). event_time is the delivery moment, so Meta's 7-day limit never bites.
 *   - TikTok Events API: custom event `DeliveredPurchase` (TikTok uses custom events for reporting and audiences only).
 *   - Google Ads (Data Manager API): an offline conversion on the store's "Delivered purchase" action, matched by the
 *     Google click id and hashed phone / email. Refused parcels are never sent, so they never count.
 *
 * The placed-order Purchase is untouched. Only orders with a storefront attribution (OrderAttribution) are reported —
 * phone and chat orders have no ad click behind them. Each send is an outbox intent written in the delivery transition's
 * own transaction (one per platform, keyed by order), and each outcome is logged in AdSignal.
 */

export const DELIVERED_EVENT = "DeliveredPurchase";
export type AdPlatform = "META" | "TIKTOK" | "GOOGLE";

const DELIVERED_STATES: OrderStatus[] = ["DELIVERED", "PARTIALLY_DELIVERED"];

/** The transition that makes an order "delivered" for the ads: into a delivered state from any other. A partial
 * corrected to full (or back) is not a second delivery. */
export function isDeliveredTransition(from: OrderStatus, to: OrderStatus): boolean {
  return DELIVERED_STATES.includes(to) && !DELIVERED_STATES.includes(from);
}

const orderForSignal = {
  items: { select: { variantId: true, quantity: true, returnedQuantity: true, priceSnapshot: true } },
  attribution: true,
} satisfies Prisma.OrderInclude;

type SignalOrder = Prisma.OrderGetPayload<{ include: typeof orderForSignal }>;

export interface KeptLine {
  variantId: string;
  quantity: number;
  price: number;
}

/** What the customer kept and what it was worth. A full delivery is the order total. A partial one is the cash the
 * courier collected, or — when nothing was collected (prepaid) or not yet reported — the kept lines' value. */
export function deliveredValue(order: Pick<SignalOrder, "status" | "total" | "courierCollectedAmount" | "items">): { value: number; lines: KeptLine[] } {
  const lines = order.items
    .map((i) => ({ variantId: i.variantId, quantity: order.status === "PARTIALLY_DELIVERED" ? i.quantity - i.returnedQuantity : i.quantity, price: Number(i.priceSnapshot) }))
    .filter((l) => l.quantity > 0);
  if (order.status !== "PARTIALLY_DELIVERED") return { value: Number(order.total), lines };
  const collected = Number(order.courierCollectedAmount ?? 0);
  const keptGoods = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  return { value: Math.round((collected > 0 ? collected : keptGoods) * 100) / 100, lines };
}

const eventId = (orderNumber: string) => `delivered_${orderNumber}`;
const sourceUrl = (orderNumber: string) => `${env.webOrigin}/order-confirmation/${encodeURIComponent(orderNumber)}`;

export function buildMetaDelivered(order: SignalOrder, currency: string, now: Date): MetaServerEvent | null {
  const context = contextFromAttribution(order.attribution);
  // Meta requires the browser's user agent on a website event; it is wiped 90 days after the order.
  if (!context.clientUserAgent) return null;
  const { value, lines } = deliveredValue(order);
  const contents = lines.map((l) => ({ id: l.variantId, quantity: l.quantity, item_price: l.price }));
  return {
    event_name: DELIVERED_EVENT,
    event_time: Math.floor(now.getTime() / 1000),
    event_id: eventId(order.orderNumber),
    action_source: "website",
    event_source_url: sourceUrl(order.orderNumber),
    user_data: buildUserData(
      {
        email: order.customerEmail,
        phone: order.customerPhone,
        fullName: order.customerName,
        city: order.shippingDistrict,
        state: order.shippingDivision,
        externalId: order.customerId,
      },
      context,
    ),
    custom_data: {
      currency,
      value,
      order_id: order.orderNumber,
      content_type: "product",
      content_ids: [...new Set(contents.map((c) => c.id))],
      contents,
      num_items: contents.reduce((sum, c) => sum + c.quantity, 0),
    },
  };
}

export function buildTikTokDelivered(order: SignalOrder, currency: string, now: Date): TikTokServerEvent {
  const context = contextFromAttribution(order.attribution);
  const { value, lines } = deliveredValue(order);
  const email = order.customerEmail ? normalizeEmail(order.customerEmail) : null;
  const phone = order.customerPhone ? normalizePhone(order.customerPhone) : null;
  const externalId = context.visitorId ?? order.customerId;
  return {
    event: DELIVERED_EVENT,
    event_time: Math.floor(now.getTime() / 1000),
    event_id: eventId(order.orderNumber),
    user: {
      ...(email ? { email: sha256(email) } : {}),
      ...(phone ? { phone: sha256(`+${phone}`) } : {}),
      ...(externalId ? { external_id: sha256(externalId) } : {}),
      ...(context.clientIpAddress ? { ip: context.clientIpAddress } : {}),
      ...(context.clientUserAgent ? { user_agent: context.clientUserAgent } : {}),
      ...(context.ttp ? { ttp: context.ttp } : {}),
      ...(context.ttclid ? { ttclid: context.ttclid } : {}),
    },
    page: { url: sourceUrl(order.orderNumber) },
    properties: {
      currency,
      value,
      order_id: order.orderNumber,
      content_type: "product",
      contents: lines.map((l) => ({ content_id: l.variantId, quantity: l.quantity, price: l.price })),
    },
  };
}

/** Google's normalization for email before hashing: lowercase, trimmed; for gmail.com / googlemail.com also without
 * dots and without a "+tag" in the name part (developers.google.com/data-manager/api/devguides/concepts/formatting). */
export function googleEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1) return email;
  const [name, domain] = [email.slice(0, at), email.slice(at + 1)];
  if (domain !== "gmail.com" && domain !== "googlemail.com") return email;
  return `${name.split("+")[0]!.replace(/\./g, "")}@${domain}`;
}

export function buildGoogleDelivered(order: SignalOrder, currency: string, now: Date): GoogleConversionEvent {
  const context = contextFromAttribution(order.attribution);
  const { value } = deliveredValue(order);
  const phone = order.customerPhone ? normalizePhone(order.customerPhone) : null;
  const identifiers = [
    ...(order.customerEmail?.trim() ? [{ emailAddress: sha256(googleEmail(order.customerEmail)) }] : []),
    ...(phone ? [{ phoneNumber: sha256(`+${phone}`) }] : []),
  ];
  const device = {
    ...(context.clientUserAgent ? { userAgent: context.clientUserAgent } : {}),
    ...(context.clientIpAddress ? { ipAddress: context.clientIpAddress } : {}),
  };
  const adIdentifiers = {
    ...(context.gclid ? { gclid: context.gclid } : {}),
    ...(context.gbraid ? { gbraid: context.gbraid } : {}),
    ...(context.wbraid ? { wbraid: context.wbraid } : {}),
    ...(Object.keys(device).length ? { landingPageDeviceInfo: device } : {}),
  };
  return {
    transactionId: order.orderNumber,
    eventTimestamp: now.toISOString(),
    eventSource: "WEB",
    conversionValue: value,
    currency,
    ...(Object.keys(adIdentifiers).length ? { adIdentifiers } : {}),
    ...(identifiers.length ? { userData: { userIdentifiers: identifiers } } : {}),
    // Click ids exist only when the shopper allowed ad tracking; without that, consent is left unstated.
    ...(order.attribution?.adConsent ? { consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" } as const } : {}),
  };
}

// ── Sending ───────────────────────────────────────────────────────────────────────────────────

type SignalOutcome = { status: "SENT" | "SKIPPED"; reason?: string; value?: number };

async function logSignal(orderId: string, platform: AdPlatform, status: "SENT" | "SKIPPED" | "FAILED", reason: string | null, value: number | null) {
  await prisma.adSignal.upsert({
    where: { orderId_platform_kind: { orderId, platform, kind: "delivered" } },
    create: { orderId, platform, kind: "delivered", status, reason, value, attempts: 1 },
    update: { status, reason, value, attempts: { increment: 1 } },
  });
}

const PERMANENT = (err: unknown) =>
  (err instanceof MetaApiError || err instanceof TikTokApiError || err instanceof GoogleDataManagerError) && !err.retryable;

async function report(platform: AdPlatform, orderId: string, send: (order: SignalOrder, currency: string, now: Date) => Promise<SignalOutcome>) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: orderForSignal });
  if (!order || order.deletedAt) return "skipped" as const;
  if (!order.attribution) {
    await logSignal(orderId, platform, "SKIPPED", "not a website order", null);
    return "skipped" as const;
  }
  if (!DELIVERED_STATES.includes(order.status)) {
    await logSignal(orderId, platform, "SKIPPED", `order is ${order.status.toLowerCase()} now`, null);
    return "skipped" as const;
  }
  try {
    const outcome = await send(order, await getCurrency(), new Date());
    await logSignal(orderId, platform, outcome.status, outcome.reason ?? null, outcome.value ?? null);
    if (outcome.status === "SENT") logger.info(`[ad-signals] ${platform} delivered purchase sent for ${order.orderNumber}${outcome.reason ? ` (${outcome.reason})` : ""}`);
    return outcome.status === "SENT" ? ("sent" as const) : ("skipped" as const);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logSignal(orderId, platform, "FAILED", message.slice(0, 500), null);
    logger.error(`[ad-signals] ${platform} delivered purchase for ${order.orderNumber} failed: ${message}`);
    if (PERMANENT(err)) throw new UnrecoverableError(message);
    throw err;
  }
}

export function reportMetaDelivered(orderId: string) {
  return report("META", orderId, async (order, currency, now) => {
    const event = buildMetaDelivered(order, currency, now);
    if (!event) return { status: "SKIPPED", reason: "browser details already wiped (over 90 days)" };
    await getProviders().serverEvents.send(event);
    return { status: "SENT", value: Number(event.custom_data?.value), ...(env.meta.testEventCode ? { reason: "test event" } : {}) };
  });
}

export function reportTikTokDelivered(orderId: string) {
  return report("TIKTOK", orderId, async (order, currency, now) => {
    const event = buildTikTokDelivered(order, currency, now);
    await getProviders().tiktokServerEvents.send(event);
    return { status: "SENT", value: event.properties.value, ...(env.tiktok.testEventCode ? { reason: "test event" } : {}) };
  });
}

export function reportGoogleDelivered(orderId: string) {
  return report("GOOGLE", orderId, async (order, currency, now) => {
    const event = buildGoogleDelivered(order, currency, now);
    if (!event.adIdentifiers && !event.userData) return { status: "SKIPPED", reason: "nothing Google can match on" };
    const { validateOnly } = await getProviders().googleConversions.send(event);
    return { status: "SENT", value: event.conversionValue, ...(validateOnly ? { reason: "validate only (not production)" } : {}) };
  });
}
