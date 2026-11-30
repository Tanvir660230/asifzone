import type { MetaBrowserEventInput, MetaBrowserEventName } from "@clothing-brand/shared";
import { env } from "../../config/env";
import type { TikTokContentItem, TikTokServerEvent } from "../../providers/capabilities";
import { getProviders } from "../../providers/registry";
import { logger } from "../observability/logger";
import { normalizeEmail, normalizePhone, sha256, ttclidFromUrl, type MetaRequestContext } from "../meta/capi";
import { storefrontPageUrl } from "../meta/browser-event";

/** The TikTok Events API twin of a browser pixel event — what lib/meta/browser-event.ts is for Meta, from the very same
 * beacon (POST /api/analytics/meta-event): the storefront tracks each event on both pixels under ONE event id, so this
 * copy pairs with the TikTok pixel's and TikTok keeps one. It lands when the browser's doesn't (ad blocker, iOS, the
 * TikTok in-app browser closing early) and adds what the browser pixel can't send: IP, user agent, the _ttp / ttclid
 * ids and the shopper's hashed phone/email.
 *
 * PageView is not sent: the pixel's page() carries no event id, so a server copy could never be paired with it and
 * would count every page twice. Purchase has its own sender (purchase.ts), from the stored order. */

const TIKTOK_EVENTS: Partial<Record<MetaBrowserEventName, string>> = {
  ViewContent: "ViewContent",
  Search: "Search",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  AddPaymentInfo: "AddPaymentInfo",
  CompleteRegistration: "CompleteRegistration",
  Contact: "Contact",
  Lead: "Lead",
};

interface TikTokBrowserEventOptions {
  context: MetaRequestContext;
  /** The signed-in customer's id, when a session cookie rode along — never taken from the request body. */
  externalId: string | null;
  webOrigin: string;
  now?: Date;
}

/** The browser beacon carries Meta's parameter names (lib/pixels/meta.ts); TikTok's are `contents[].content_id/price`. */
function tiktokProperties(input: MetaBrowserEventInput): TikTokServerEvent["properties"] {
  const d = input.customData ?? {};
  if (d.search_string !== undefined) return { search_string: d.search_string };
  const type = d.content_type;
  let contents: TikTokContentItem[] | undefined;
  if (d.contents?.length) {
    contents = d.contents.map((c) => ({
      content_id: c.id,
      content_type: type ?? "product",
      ...(d.content_name ? { content_name: d.content_name } : {}),
      quantity: c.quantity,
      price: c.item_price,
    }));
  } else if (d.content_ids?.length) {
    // ViewContent (one product, priced) and Lead (the items being ordered, no prices).
    const single = d.content_ids.length === 1 && d.value !== undefined;
    contents = d.content_ids.map((id) => ({
      content_id: id,
      content_type: type ?? "product",
      ...(single && d.content_name ? { content_name: d.content_name } : {}),
      ...(single ? { quantity: 1, price: d.value } : {}),
    }));
  }
  return {
    ...(d.currency ? { currency: d.currency } : {}),
    ...(d.value !== undefined ? { value: d.value } : {}),
    ...(type ? { content_type: type } : {}),
    ...(contents ? { contents } : {}),
  };
}

/** null = not sent to TikTok: PageView, or not a storefront page of this store. */
export function buildTikTokBrowserEvent(input: MetaBrowserEventInput, options: TikTokBrowserEventOptions): TikTokServerEvent | null {
  const event = TIKTOK_EVENTS[input.eventName];
  if (!event) return null;
  const url = storefrontPageUrl(input.eventSourceUrl, options.webOrigin);
  if (!url) return null;

  const { context } = options;
  const customer = input.customer ?? {};
  const email = customer.email?.trim() ? normalizeEmail(customer.email) : null;
  const phone = customer.phone ? normalizePhone(customer.phone) : null;
  const externalId = context.visitorId ?? options.externalId;
  const ttclid = context.ttclid ?? ttclidFromUrl(url);

  return {
    event,
    event_time: Math.floor((options.now ?? new Date()).getTime() / 1000),
    event_id: input.eventId,
    user: {
      ...(email ? { email: sha256(email) } : {}),
      ...(phone ? { phone: sha256(`+${phone}`) } : {}),
      ...(externalId ? { external_id: sha256(externalId) } : {}),
      ...(context.clientIpAddress ? { ip: context.clientIpAddress } : {}),
      ...(context.clientUserAgent ? { user_agent: context.clientUserAgent } : {}),
      ...(context.ttp ? { ttp: context.ttp } : {}),
      ...(ttclid ? { ttclid } : {}),
    },
    page: { url: input.eventSourceUrl },
    properties: tiktokProperties(input),
  };
}

/** Fire-and-forget, like the Meta copy: the shopper never waits, and a failed send is only logged. */
export function relayTikTokBrowserEvent(input: MetaBrowserEventInput, options: Omit<TikTokBrowserEventOptions, "webOrigin" | "now">): void {
  const sink = getProviders().tiktokServerEvents;
  if (!sink.enabled()) return;
  const event = buildTikTokBrowserEvent(input, { ...options, webOrigin: env.webOrigin });
  if (!event) return;
  sink.send(event).catch((err: unknown) => {
    logger.warn(`[tiktok-events] ${input.eventName} server copy not sent: ${err instanceof Error ? err.message : String(err)}`);
  });
}
