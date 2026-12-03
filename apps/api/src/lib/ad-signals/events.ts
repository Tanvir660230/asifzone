import type { OrderStatus, Prisma } from "@prisma/client";
import type { GoogleConversionEvent, TikTokServerEvent } from "../../providers/capabilities";
import { buildUserData, normalizePhone, sha256, type MetaServerEvent } from "../meta/capi";
import { tiktokUser } from "../tiktok/user";
import { contextFromAttribution } from "./attribution";

/**
 * The delivered-purchase events, as each ad platform wants them — pure functions of the order, so every field is unit
 * tested without a database or network (sending and the ledger: ./delivered.ts).
 *
 *   - Meta Conversions API: custom event `DeliveredPurchase` (a custom conversion can be built on it and a campaign
 *     optimized for it), action_source website, event time = the delivery moment.
 *   - TikTok Events API: custom event `DeliveredPurchase` (TikTok uses custom events for reporting and audiences).
 *   - Google Ads (Data Manager API): a conversion on the store's separate "Delivered purchase" action, matched by the
 *     Google click id and hashed email / phone. Refused parcels are never sent, so they never count.
 *
 * Every event carries the same id per order (`delivered_<orderNumber>`, Google: transactionId = order number), so a
 * platform that sees it twice counts it once.
 */

export const DELIVERED_EVENT = "DeliveredPurchase";

export const DELIVERED_STATES: readonly OrderStatus[] = ["DELIVERED", "PARTIALLY_DELIVERED"];

/** Meta rejects a website event whose event_time is more than 7 days before the send. */
export const META_MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** The move that makes an order "delivered" for the ads: into a delivered state from any other. A partial corrected to
 * full (or back) is not a second delivery. */
export function isDeliveredTransition(from: OrderStatus, to: OrderStatus): boolean {
  return DELIVERED_STATES.includes(to) && !DELIVERED_STATES.includes(from);
}

export const signalOrderInclude = {
  items: { select: { variantId: true, quantity: true, returnedQuantity: true, priceSnapshot: true } },
  attribution: true,
} satisfies Prisma.OrderInclude;

export type SignalOrder = Prisma.OrderGetPayload<{ include: typeof signalOrderInclude }>;

export interface KeptLine {
  variantId: string;
  quantity: number;
  price: number;
}

/** The money the order really brought in, and the lines the customer kept.
 *   1. The amount the courier reports it collected, when it reported one — the cash truth for COD, delivery charge
 *      and any discount at the door included.
 *   2. Otherwise (prepaid, or not reported yet): a full delivery is the order total; a partial one the kept lines. */
export function deliveredValue(order: Pick<SignalOrder, "status" | "total" | "courierCollectedAmount" | "items">): { value: number; lines: KeptLine[] } {
  const partial = order.status === "PARTIALLY_DELIVERED";
  const lines = order.items
    .map((i) => ({ variantId: i.variantId, quantity: partial ? i.quantity - i.returnedQuantity : i.quantity, price: Number(i.priceSnapshot) }))
    .filter((l) => l.quantity > 0);
  const collected = Number(order.courierCollectedAmount ?? 0);
  const fallback = partial ? lines.reduce((sum, l) => sum + l.price * l.quantity, 0) : Number(order.total);
  return { value: Math.round((collected > 0 ? collected : fallback) * 100) / 100, lines };
}

export const deliveredEventId = (orderNumber: string) => `delivered_${orderNumber}`;

const sourceUrl = (webOrigin: string, orderNumber: string) => `${webOrigin}/order-confirmation/${encodeURIComponent(orderNumber)}`;

const unixSeconds = (at: Date) => Math.floor(at.getTime() / 1000);

export interface DeliveredEventInput {
  order: SignalOrder;
  currency: string;
  /** When the order was delivered — the event time on every platform. */
  deliveredAt: Date;
  webOrigin: string;
}

/** null: Meta needs the browser's user agent on a website event, and it is wiped 90 days after the order. */
export function buildMetaDelivered({ order, currency, deliveredAt, webOrigin }: DeliveredEventInput): MetaServerEvent | null {
  const context = contextFromAttribution(order.attribution);
  if (!context.clientUserAgent) return null;
  const { value, lines } = deliveredValue(order);
  const contents = lines.map((l) => ({ id: l.variantId, quantity: l.quantity, item_price: l.price }));
  return {
    event_name: DELIVERED_EVENT,
    event_time: unixSeconds(deliveredAt),
    event_id: deliveredEventId(order.orderNumber),
    action_source: "website",
    event_source_url: sourceUrl(webOrigin, order.orderNumber),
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

export function buildTikTokDelivered({ order, currency, deliveredAt, webOrigin }: DeliveredEventInput): TikTokServerEvent {
  const { value, lines } = deliveredValue(order);
  return {
    event: DELIVERED_EVENT,
    event_time: unixSeconds(deliveredAt),
    event_id: deliveredEventId(order.orderNumber),
    user: tiktokUser({ email: order.customerEmail, phone: order.customerPhone, externalId: order.customerId }, contextFromAttribution(order.attribution)),
    page: { url: sourceUrl(webOrigin, order.orderNumber) },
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

/** null: nothing Google could match the conversion on (no click id, no email, no phone). Built only for a shopper who
 * allowed ad tracking, so consent is stated as granted. */
export function buildGoogleDelivered({ order, currency, deliveredAt }: Omit<DeliveredEventInput, "webOrigin">): GoogleConversionEvent | null {
  const context = contextFromAttribution(order.attribution);
  const phone = order.customerPhone ? normalizePhone(order.customerPhone) : null;
  const identifiers = [
    ...(order.customerEmail?.trim() ? [{ emailAddress: sha256(googleEmail(order.customerEmail)) }] : []),
    ...(phone ? [{ phoneNumber: sha256(`+${phone}`) }] : []),
  ];
  const clickIds = {
    ...(context.gclid ? { gclid: context.gclid } : {}),
    ...(context.gbraid ? { gbraid: context.gbraid } : {}),
    ...(context.wbraid ? { wbraid: context.wbraid } : {}),
  };
  if (!identifiers.length && !Object.keys(clickIds).length) return null;
  const device = {
    ...(context.clientUserAgent ? { userAgent: context.clientUserAgent } : {}),
    ...(context.clientIpAddress ? { ipAddress: context.clientIpAddress } : {}),
  };
  const adIdentifiers = { ...clickIds, ...(Object.keys(device).length ? { landingPageDeviceInfo: device } : {}) };
  return {
    transactionId: order.orderNumber,
    eventTimestamp: deliveredAt.toISOString(),
    eventSource: "WEB",
    conversionValue: deliveredValue(order).value,
    currency,
    ...(Object.keys(adIdentifiers).length ? { adIdentifiers } : {}),
    ...(identifiers.length ? { userData: { userIdentifiers: identifiers } } : {}),
    consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
  };
}
