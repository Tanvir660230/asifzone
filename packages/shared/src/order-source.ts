/**
 * Where an order came from, one answer per order for the admin list and detail (2026-12-08). Built from what the store
 * already records; nothing new is collected:
 * - a website order: its visit's credited channel (traffic.service `creditedChannels`: first touch, or the visitor's last
 *   non-direct visit), with the ad's utm_campaign / utm_content; with no pageview, the ad click ids saved at checkout;
 * - a staff-entered order: what the customer said (`heardFrom`), else the chat app it was typed from.
 * Null when nothing is known — never a guess. Pure.
 */
import { heardFromChannel, ORDER_HEARD_FROM_LABELS, isOrderHeardFrom } from "./order-heard-from";
import { TRAFFIC_CHANNEL_LABELS, type TrafficChannel } from "./traffic-channel";

export type OrderSourceChannel = TrafficChannel | "friend" | "repeat" | "other";

export interface OrderSource {
  /** How we know: the website visit, the chat it was ordered in, or the customer told staff. */
  via: "website" | "chat" | "told";
  channel: OrderSourceChannel;
  /** An ad click (paid UTM medium or an ad click id). */
  paid: boolean;
  /** Website only: the ordering visit's utm_campaign / utm_content (which campaign and which ad / video). */
  campaign?: string | null;
  content?: string | null;
  /** Website only: the first page of the visit, without its query string. */
  landingPath?: string | null;
  /** Website only: the ordering visit was direct, so the visitor's earlier visit got the credit. */
  reattributed?: boolean;
}

export interface OrderSourceInput {
  sessionId?: string | null;
  /** The credited channel of the ordering session, when it has pageviews. */
  visit?: {
    channel: TrafficChannel;
    paid: boolean;
    reattributed: boolean;
    utmCampaign?: string | null;
    utmContent?: string | null;
    landingPath?: string | null;
  } | null;
  /** Which ad click ids the checkout saved (OrderAttribution) — only whether each is present. */
  clickIds?: { fbc?: boolean; ttclid?: boolean; gclid?: boolean } | null;
  heardFrom?: string | null;
  /** ConversationChannel of the chat the order was made from. */
  conversationChannel?: string | null;
}

const CHAT_CHANNEL: Record<string, TrafficChannel> = {
  WHATSAPP: "whatsapp",
  MESSENGER: "messenger",
  INSTAGRAM: "instagram",
  FB_COMMENT: "facebook",
  SMS: "sms",
  EMAIL: "email",
  // WEB_FORM (the website's contact form) is neither a chat app nor direct traffic: left out, so it reads as not known.
};

const pathOnly = (p: string | null | undefined) => (p ? p.split(/[?#]/)[0] || "/" : null);
const clean = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export function resolveOrderSource(input: OrderSourceInput): OrderSource | null {
  const { visit } = input;
  if (visit) {
    return {
      via: "website",
      channel: visit.channel,
      paid: visit.paid,
      campaign: visit.reattributed ? null : clean(visit.utmCampaign),
      content: visit.reattributed ? null : clean(visit.utmContent),
      // The campaign, ad and page all belong to the ordering visit; once an earlier visit takes the credit, none of them
      // describe it.
      landingPath: visit.reattributed ? null : pathOnly(visit.landingPath),
      reattributed: visit.reattributed,
    };
  }
  if (input.sessionId) {
    // No pageview (ad blocker, analytics declined): only an ad click id saved at checkout says anything. Without one the
    // order is not known — as Analytics › Traffic files it under "No website visit" — never a guessed "Direct".
    const ids = input.clickIds ?? {};
    const click: [TrafficChannel, boolean] | null = ids.ttclid ? ["tiktok", true] : ids.gclid ? ["google", true] : ids.fbc ? ["facebook", false] : null;
    if (click) return { via: "website", channel: click[0], paid: click[1], campaign: null, content: null, landingPath: null, reattributed: false };
  }
  if (isOrderHeardFrom(input.heardFrom)) {
    const ch = heardFromChannel(input.heardFrom);
    const channel: OrderSourceChannel = ch ?? (input.heardFrom === "FRIEND" ? "friend" : input.heardFrom === "REPEAT" ? "repeat" : "other");
    return { via: "told", channel, paid: false };
  }
  const chat = input.conversationChannel ? CHAT_CHANNEL[input.conversationChannel] : undefined;
  if (chat) return { via: "chat", channel: chat, paid: false };
  return null;
}

export const ORDER_SOURCE_CHANNEL_LABELS: Record<OrderSourceChannel, string> = {
  ...TRAFFIC_CHANNEL_LABELS,
  friend: ORDER_HEARD_FROM_LABELS.FRIEND,
  repeat: ORDER_HEARD_FROM_LABELS.REPEAT,
  other: ORDER_HEARD_FROM_LABELS.OTHER,
};

/** "Facebook ad", "Google", "WhatsApp chat", "TikTok (customer said)". */
export function orderSourceLabel(s: Pick<OrderSource, "via" | "channel" | "paid">): string {
  const name = ORDER_SOURCE_CHANNEL_LABELS[s.channel];
  if (s.via === "told") return `${name} (customer said)`;
  if (s.via === "chat") return `${name} chat`;
  return s.paid ? `${name} ad` : name;
}
