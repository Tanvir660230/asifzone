import { BD_COUNTRY_CODE, normalizeMetaEmail, normalizeMetaPhone, splitMetaName } from "@clothing-brand/shared";
import type { PixelCustomer, PixelEvent, PixelEventContext, PixelLineItem, PixelProvider } from "./types";
import { publicRuntimeConfig } from "../runtime-config";

/** The one module that talks to the Google Ads tag (gtag.js). Like ./meta.ts and ./tiktok.ts, it only translates the
 * neutral events lib/pixels/index.ts dispatches; whether an event fires at all (consent, repeats, admin paths) is
 * decided there, once, for every platform.
 *
 * What Google Ads gets:
 *   - Purchase → the store's Purchase conversion action (`send_to: AW-…/label`) as a `purchase` event with the order
 *     number as `transaction_id` (Google counts one conversion per transaction id, so a refresh or second tab can't double
 *     it), the order total, and the line items: "conversions with cart data".
 *   - Every other commerce event (view_item, add_to_cart, begin_checkout, add_payment_info, search, sign_up) → the tag
 *     itself (`send_to: AW-…`), for remarketing audiences. Not conversions.
 *   - Enhanced conversions: once the shopper is known (pixelIdentify), their email / phone / name / district go to
 *     `gtag('set', 'user_data')`. gtag.js SHA-256 hashes them in the browser before anything is sent.
 *
 * Item ids follow ./types.ts: the variant id, which is also each row's `id` in the Merchant Center feed
 * (app/feeds/google-merchant.xml), so dynamic remarketing ads show the exact product a shopper looked at.
 *
 * Inert (nothing downloaded, every call a no-op) until this installation's GOOGLE_ADS_ID is set (Settings › Integrations
 * or the environment). Without GOOGLE_ADS_PURCHASE_LABEL the tag still builds audiences but reports no purchases. */

const tagId = () => publicRuntimeConfig().googleAdsId;
const purchaseLabel = () => publicRuntimeConfig().googleAdsPurchaseLabel;

type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
  }
}

let loaded = false;
let identifiedAs = "";

/** Google's standard snippet, run from our bundle instead of an inline script (the nonce CSP's 'strict-dynamic' trusts
 * the script element we create). The queue must receive the `arguments` object itself: gtag.js ignores plain arrays.
 * The tag only ever loads after the shopper allowed tracking (lib/pixels/consent.ts), so consent is granted outright;
 * the page view comes from <AdPixels />, not from `config`, so the first load isn't counted twice. */
function ensureLoaded(): boolean {
  if (!tagId() || typeof window === "undefined") return false;
  if (loaded) return true;
  loaded = true;

  window.dataLayer = window.dataLayer ?? [];
  if (!window.gtag) {
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tagId())}`;
    document.head.appendChild(script);
  }
  window.gtag("consent", "default", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "denied" });
  window.gtag("js", new Date());
  window.gtag("config", tagId(), { send_page_view: false, allow_enhanced_conversions: true });
  return true;
}

/** Enhanced conversions: the shopper's details in Google's `user_data` shape, normalized the same way as for Meta
 * (lowercased email, the phone in E.164). Sent again only when what we know changes. */
export function googleUserData(customer: PixelCustomer | null): Record<string, unknown> | null {
  if (!customer) return null;
  const email = customer.email?.trim() ? normalizeMetaEmail(customer.email) : null;
  const phoneDigits = customer.phone ? normalizeMetaPhone(customer.phone) : null;
  const { firstName, lastName } = customer.fullName?.trim() ? splitMetaName(customer.fullName.trim()) : { firstName: null, lastName: null };
  const address = {
    ...(firstName ? { first_name: firstName } : {}),
    ...(lastName ? { last_name: lastName } : {}),
    ...(customer.city?.trim() ? { city: customer.city.trim() } : {}),
    ...(customer.state?.trim() ? { region: customer.state.trim() } : {}),
    country: BD_COUNTRY_CODE,
  };
  if (!email && !phoneDigits) return null; // Google needs an email or a phone; a name alone matches nobody.
  return {
    ...(email ? { email } : {}),
    ...(phoneDigits ? { phone_number: `+${phoneDigits}` } : {}),
    ...(firstName || lastName ? { address } : {}),
  };
}

function identify(customer: PixelCustomer | null): void {
  const userData = googleUserData(customer);
  if (!userData) return;
  const key = JSON.stringify(userData);
  if (key === identifiedAs) return;
  identifiedAs = key;
  window.gtag!("set", "user_data", userData);
}

function items(lines: PixelLineItem[]) {
  return lines.map((i) => ({ id: i.id, item_name: i.name, quantity: i.quantity, price: i.price, google_business_vertical: "retail" }));
}

function commerce(lines: PixelLineItem[], currency: string) {
  return { value: lines.reduce((sum, i) => sum + i.price * i.quantity, 0), currency, items: items(lines) };
}

/** The gtag event for a neutral event, or null for events Google Ads has no use for (WhatsApp taps, landing funnel steps). */
export function toGoogle(event: PixelEvent, ctx: PixelEventContext): [string, Record<string, unknown>] | null {
  const to = { send_to: tagId() };
  switch (event.name) {
    case "PageView":
      return ["page_view", { ...to, page_location: window.location.href }];
    case "ViewContent": {
      const { id, name, price } = event.product;
      // The feed's rows are variants; the product page offers all of them, so remarketing may show any of them.
      const ids = event.product.variantIds?.length ? event.product.variantIds : [id];
      return [
        "view_item",
        {
          ...to,
          value: price,
          currency: ctx.currency,
          items: ids.map((variantId) => ({ id: variantId, item_name: name, item_group_id: id, price, google_business_vertical: "retail" })),
        },
      ];
    }
    case "Search":
      return ["search", { ...to, search_term: event.query }];
    case "AddToCart":
      return ["add_to_cart", { ...to, ...commerce([event.item], ctx.currency) }];
    case "InitiateCheckout":
      return ["begin_checkout", { ...to, ...commerce(event.items, ctx.currency) }];
    case "AddPaymentInfo":
      return ["add_payment_info", { ...to, ...commerce(event.items, ctx.currency), payment_type: event.paymentMethod }];
    case "Purchase": {
      const label = purchaseLabel();
      return [
        "purchase",
        {
          send_to: label ? `${tagId()}/${label}` : tagId(),
          transaction_id: event.orderId,
          ...commerce(event.items, ctx.currency),
          value: event.value,
        },
      ];
    }
    case "CompleteRegistration":
      return ["sign_up", { ...to, method: event.method }];
    case "Lead":
      // An incomplete order (phone typed, not placed): a remarketing audience, not a conversion.
      return ["generate_lead", { ...to, items: event.contentIds.map((variantId) => ({ id: variantId, google_business_vertical: "retail" })) }];
    case "Contact":
    case "Funnel":
      return null;
  }
}

export const googleAdsTag: PixelProvider = {
  name: "google",
  get enabled() {
    return Boolean(tagId());
  },
  send(event, ctx) {
    if (!ensureLoaded()) return;
    identify(ctx.customer);
    const mapped = toGoogle(event, ctx);
    if (mapped) window.gtag!("event", mapped[0], mapped[1]);
  },
};
