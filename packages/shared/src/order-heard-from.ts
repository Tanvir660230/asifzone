/**
 * Where a phone / chat customer says they saw the shop ("কোথায় দেখেছেন?"), asked by staff when they enter an order by
 * hand. Orders placed on the website carry their own visit (Order.sessionId → first-touch channel); staff-entered orders
 * have none, so without this the analytics "channel" report files them all under "No website visit". Pure.
 */
import type { TrafficChannel } from "./traffic-channel";

export const ORDER_HEARD_FROM = [
  "FACEBOOK",
  "TIKTOK",
  "YOUTUBE",
  "INSTAGRAM",
  "WHATSAPP",
  "GOOGLE",
  "FRIEND",
  "REPEAT",
  "OTHER",
] as const;
export type OrderHeardFrom = (typeof ORDER_HEARD_FROM)[number];

export const ORDER_HEARD_FROM_LABELS: Record<OrderHeardFrom, string> = {
  FACEBOOK: "Facebook",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  GOOGLE: "Google",
  FRIEND: "Friend or family",
  REPEAT: "Bought before",
  OTHER: "Other",
};

/** The traffic channel a stated source maps to, or null when it is not a channel (friend, repeat buyer, other). */
export function heardFromChannel(v: string | null | undefined): TrafficChannel | null {
  switch (v) {
    case "FACEBOOK":
      return "facebook";
    case "TIKTOK":
      return "tiktok";
    case "YOUTUBE":
      return "youtube";
    case "INSTAGRAM":
      return "instagram";
    case "WHATSAPP":
      return "whatsapp";
    case "GOOGLE":
      return "google";
    default:
      return null;
  }
}

export function isOrderHeardFrom(v: unknown): v is OrderHeardFrom {
  return typeof v === "string" && (ORDER_HEARD_FROM as readonly string[]).includes(v);
}
