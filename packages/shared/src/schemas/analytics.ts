import { z } from "zod";
import { nullableString } from "./common";

/** Body of the anonymous pageview beacon the storefront fires on every route change. `sessionId`
 * is a random id generated client-side and held for the browser session — never tied to a
 * customer account. `referrer`/`utm*` carry first-touch attribution captured once at session
 * start and re-sent unchanged on every later pageview in the same session. */
/** Whether a path is shopper traffic. Admin pages (incl. the product wizard's preview frame) and draft previews are
 * staff looking at the store, never a visit — counting them inflated sessions and visitors and so pulled the
 * orders ÷ sessions conversion rate (D25) down. The tracker skips them and the beacon refuses them. */
export function isStorefrontPath(path: string): boolean {
  const pathname = path.split(/[?#]/)[0]!;
  return !/^\/(admin|preview)(\/|$)/.test(pathname);
}

export const trackPageViewSchema = z.object({
  sessionId: z.string().min(1).max(64),
  /** Persistent (1yr cookie) visitor id, distinct from `sessionId` — lets "returning visitor"
   * metrics recognize the same person across browser sessions. Optional so older clients that
   * haven't picked up the cookie yet don't fail validation. */
  visitorId: z.string().min(1).max(64).optional(),
  path: z.string().min(1).max(500).refine(isStorefrontPath, "Not a storefront page"),
  referrer: nullableString(500),
  utmSource: nullableString(120),
  utmMedium: nullableString(120),
  utmCampaign: nullableString(120),
  utmContent: nullableString(120),
});

export type TrackPageViewInput = z.infer<typeof trackPageViewSchema>;

/** Body of the "exit" beacon fired (via navigator.sendBeacon) when a visitor leaves a page whose
 * pageview was already recorded — carries engagement data that can only be known once the visit to
 * that page is over. Bounds exist purely to stop a public, unauthenticated endpoint from being fed
 * garbage (a scripted flood, not a real browsing session, could otherwise post an hour-long
 * "duration" on every request). */
export const trackPageExitSchema = z.object({
  durationMs: z.coerce.number().int().min(0).max(3_600_000),
  scrollDepthPct: z.coerce.number().int().min(0).max(100),
  clickCount: z.coerce.number().int().min(0).max(10_000),
});

export type TrackPageExitInput = z.infer<typeof trackPageExitSchema>;

/** Body of the funnel-event beacon — the two purchase-journey steps (Section 3 BI) that have no
 * other trace anywhere: picking a product variant, and adding to cart (guest add-to-cart
 * especially, which never touches the Cart table at all). `productId`/`variantId` are optional
 * since not every future event type will carry both. */
export const trackFunnelEventSchema = z.object({
  sessionId: z.string().min(1).max(64),
  visitorId: z.string().min(1).max(64).optional(),
  // The landing page order form's stages (2026-11-24) show where ad visitors stop.
  type: z.enum(["VARIANT_SELECTED", "ADD_TO_CART", "SIZE_ASSIST_OPENED", "SIZE_ASSIST_COMPLETED", "CHECKOUT_STARTED", "SHIPPING_INFO_ADDED", "PHONE_INVALID"]),
  productId: nullableString(64),
  variantId: nullableString(64),
  path: nullableString(500),
});

export type TrackFunnelEventInput = z.infer<typeof trackFunnelEventSchema>;

/** Body of the search-session correlation beacon (Section 4 BI) — fired once the search-results
 * page has rendered, to best-effort attach a session/visitor id to the SearchLog row that
 * `listStorefrontProducts` already created for this exact query text. See attributeSearchSession
 * in analytics.service.ts for how the match (and its small false-positive tolerance) works. */
export const attributeSearchSessionSchema = z.object({
  sessionId: z.string().min(1).max(64),
  visitorId: z.string().min(1).max(64).optional(),
  query: z.string().min(1).max(200),
});

export type AttributeSearchSessionInput = z.infer<typeof attributeSearchSessionSchema>;

/** Shared by every admin analytics GET endpoint that takes a lookback window and/or a result cap
 * — bounded so an admin session (compromised or otherwise) can't force an unbounded SQL LIMIT or
 * an absurdly wide date-range aggregation. All optional since not every endpoint uses all of them,
 * and each controller applies its own default when omitted. `dateFrom`/`dateTo` (an absolute custom
 * range, mirroring order.ts's dateFrom/dateTo) take precedence over `days` (a relative lookback)
 * when both are present — see resolveDateRange() in analytics.service.ts. */
export const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  /** Business dates (YYYY-MM-DD, store timezone) — the daily pulse's day (`date`) and day table (`from`/`to`). */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  /** Comma-separated order ids (order risk lookup). */
  orders: z.string().max(3000).optional(),
});

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

/** The browser pixel events the server also sends a copy of (apps/web/lib/pixels/meta.ts → POST
 * /api/analytics/meta-event), to Meta's Conversions API and — every one but PageView — TikTok's Events API.
 * Purchase is not here: the API sends that one itself, from the stored order. Lead = an incomplete order (the shopper
 * typed a valid phone at checkout or on a landing page). */
export const META_BROWSER_EVENTS = [
  "PageView",
  "ViewContent",
  "Search",
  "AddToCart",
  "InitiateCheckout",
  "AddPaymentInfo",
  "CompleteRegistration",
  "Contact",
  "Lead",
] as const;

export type MetaBrowserEventName = (typeof META_BROWSER_EVENTS)[number];

const metaContentSchema = z.object({
  id: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(1000),
  item_price: z.number().min(0).max(10_000_000),
});

/** Exactly the parameters lib/pixels/meta.ts's toMeta builds — nothing else is forwarded to Meta. */
const metaCustomDataSchema = z
  .object({
    currency: z.string().length(3),
    value: z.number().min(0).max(100_000_000),
    content_type: z.enum(["product", "product_group"]),
    content_ids: z.array(z.string().min(1).max(64)).max(100),
    contents: z.array(metaContentSchema).max(100),
    num_items: z.number().int().min(0).max(10_000),
    content_name: z.string().max(300),
    search_string: z.string().max(200),
    payment_type: z.string().max(40),
    registration_method: z.string().max(40),
    status: z.boolean(),
    contact_channel: z.enum(["form", "whatsapp", "call"]),
  })
  .partial()
  .strict();

/** Body of the Meta server-copy beacon: one browser Pixel event, with the eventID it was tracked under so Meta
 * deduplicates the pair. `customer` is the advanced-matching identity the Pixel holds (lib/pixels/index.ts's
 * pixelIdentify) — hashed on the server, never stored. */
export const metaBrowserEventSchema = z.object({
  eventName: z.enum(META_BROWSER_EVENTS),
  eventId: z.string().min(1).max(64),
  eventSourceUrl: z.string().min(1).max(2048),
  customData: metaCustomDataSchema.default({}),
  customer: z
    .object({
      email: nullableString(254),
      phone: nullableString(32),
      fullName: nullableString(200),
      city: nullableString(100),
      state: nullableString(100),
    })
    .partial()
    .nullish(),
});

export type MetaBrowserEventInput = z.infer<typeof metaBrowserEventSchema>;
