import { z } from "zod";

/**
 * Calls > Parcels: parcels out with the courier for days without a result, to call or message the customer before the
 * parcel comes back. The longer it stays out, the more often it is
 * refused. The answer is written down; the order itself never changes here.
 */
export const PARCEL_CHECK_RESULTS = ["WILL_TAKE", "MESSAGED", "NO_ANSWER", "WONT_TAKE"] as const;
export type ParcelCheckResult = (typeof PARCEL_CHECK_RESULTS)[number];

export const PARCEL_CHECK_LABELS: Record<ParcelCheckResult, string> = {
  WILL_TAKE: "Will take it",
  MESSAGED: "Message sent",
  NO_ANSWER: "No answer",
  WONT_TAKE: "Doesn't want it",
};

/** Hours until the parcel is asked about again if it is still out. Null: not again. */
export const PARCEL_CHECK_AGAIN_HOURS: Record<ParcelCheckResult, number | null> = { WILL_TAKE: 48, MESSAGED: 24, NO_ANSWER: 4, WONT_TAKE: null };

export const parcelCheckSchema = z.object({ result: z.enum(PARCEL_CHECK_RESULTS) });
export type ParcelCheckInput = z.infer<typeof parcelCheckSchema>;

export interface ParcelToCheck {
  orderId: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  /** Thana/area and district. */
  place: string;
  items: Array<{ name: string; size: string; color: string; quantity: number }>;
  /** What the rider collects at the door. */
  toCollect: number;
  /** When it left (the handover scan, else the booking) and the whole days since. */
  outSince: string;
  daysOut: number;
  /** Steadfast paused it: usually a wrong address or an unreachable phone. */
  onHold: boolean;
  trackingLink: string | null;
  last: { at: string; result: ParcelCheckResult } | null;
}

export interface ParcelsToCheck {
  /** The store's setting: days out before a parcel is listed. */
  afterDays: number;
  items: ParcelToCheck[];
}

/** The WhatsApp message (Bangla, like every message to a customer): the rider is coming, keep the phone on, tell us if not.
 * `amount` is what to pay at the door, written in the store's currency. */
export function parcelCheckMessage(p: Pick<ParcelToCheck, "customerName" | "items" | "toCollect" | "trackingLink">, storeName: string, amount: string): string {
  const product = p.items[0]?.name;
  const more = p.items.length > 1 ? " সহ" : "";
  return [
    `আসসালামু আলাইকুম ${p.customerName}, ${storeName} থেকে বলছি।`,
    `আপনার ${product ? `অর্ডারটি (${product}${more})` : "অর্ডারটি"} কুরিয়ারে আছে। রাইডার ফোন করলে দয়া করে ধরবেন${p.toCollect > 0 ? `, পার্সেল নেওয়ার সময় ${amount} দেবেন` : ""}।`,
    "কবে নিতে পারবেন, বা কোনো সমস্যা থাকলে, এখানে জানালে আমরা কুরিয়ারকে বলে দেব।",
    ...(p.trackingLink ? [`পার্সেল কোথায় আছে দেখুন: ${p.trackingLink}`] : []),
  ].join("\n");
}
