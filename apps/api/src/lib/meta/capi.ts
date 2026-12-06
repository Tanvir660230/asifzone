import crypto from "crypto";
import type { Request } from "express";
import { metaMatchKeys } from "@clothing-brand/shared";

/** Meta Conversions API payload helpers — Meta's customer-information normalization + SHA-256 hashing rules and the
 * event shapes. The config gate and the one HTTP call to the Graph API are the provider
 * (providers/events/meta-capi.ts, reached through providers/registry.ts). Knows nothing about orders; see purchase.ts
 * for the Purchase event built on top of this. */

/** Per-request signals only the shopper's own browser request carries. Captured at checkout time
 * (never at settlement — a gateway IPN or the reconciliation cron has no shopper browser behind it)
 * and threaded through to wherever the Order finally gets written. Deliberately contains nothing
 * the checkout form itself doesn't already store on the Order. */
export interface MetaRequestContext {
  clientIpAddress?: string;
  clientUserAgent?: string;
  /** `_fbp` cookie — the Pixel's browser id; what lets Meta tie this server event to the same browser. */
  fbp?: string;
  /** `_fbc` cookie — the ad click id, set by the Pixel when the shopper landed from a Meta ad (?fbclid=). */
  fbc?: string;
  /** `_ttp` cookie — the TikTok pixel's browser id (lib/tiktok/purchase.ts). */
  ttp?: string;
  /** `ttclid` cookie — TikTok's ad click id, kept by the storefront from the landing URL (?ttclid=). */
  ttclid?: string;
  /** `az_visitor` cookie — the store's own 1-year visitor id (apps/web lib/analytics.ts). Sent hashed as external_id,
   * so even an anonymous shopper has one stable match key across visits, on Meta and TikTok alike. */
  visitorId?: string;
  /** Google Ads click ids — the storefront's own `az_gclid` / `az_gbraid` / `az_wbraid` cookies (apps/web
   * lib/pixels/google.ts), else the Google tag's `_gcl_aw` / `_gcl_gb`. Used for the delivered-order conversion. */
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  /** `az_ad_consent` cookie — the shopper's ad-tracking choice as the storefront's pixels obey it (apps/web
   * lib/pixels/consent.ts). Absent for a browser that has not loaded a storefront page since it was introduced. */
  adConsent?: "granted" | "denied";
}

/** Hashed fields are arrays per Meta's spec; client_* / fbp / fbc are sent unhashed, as required. */
export interface MetaUserData {
  em?: string[];
  ph?: string[];
  fn?: string[];
  ln?: string[];
  ct?: string[];
  st?: string[];
  country?: string[];
  external_id?: string[];
  client_ip_address?: string;
  client_user_agent?: string;
  fbp?: string;
  fbc?: string;
}

export interface MetaServerEvent {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: "website";
  event_source_url: string;
  user_data: MetaUserData;
  custom_data?: Record<string, unknown>;
}



export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

// Meta's normalization rules live in @clothing-brand/shared so the browser Pixel normalizes exactly the same way —
// the same shopper must hash to the same value on both sides. Re-exported under their original names.
export {
  normalizeMetaEmail as normalizeEmail,
  normalizeMetaPhone as normalizePhone,
  normalizeMetaText as normalizeText,
  splitMetaName as splitName,
} from "@clothing-brand/shared";

function hashed(value: string | null | undefined): string[] | undefined {
  return value ? [sha256(value)] : undefined;
}

function externalIds(...ids: Array<string | null | undefined>): string[] | undefined {
  const known = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  return known.length > 0 ? known.map(sha256) : undefined;
}

// fb.<subdomainIndex>.<creationTime>.<randomOrFbclid> — a cookie that doesn't look like this was
// never written by the Pixel, so it's dropped rather than forwarded.
const FB_COOKIE_PATTERN = /^fb\.[0-2]\.\d{10,16}\.[\w.-]{1,500}$/;

function cleanFbCookie(value: unknown): string | undefined {
  return typeof value === "string" && FB_COOKIE_PATTERN.test(value) ? value : undefined;
}

/** Everything is read from the request itself — the IP/UA headers and the Pixel's own first-party
 * cookies, which reach the API because nginx serves web and API from one domain. Nothing new is
 * asked of the checkout client. */
export function metaContextFromRequest(req: Request): MetaRequestContext {
  const cookies = (req.cookies ?? {}) as Record<string, unknown>;
  const userAgent = req.get("user-agent");
  return {
    clientIpAddress: req.ip || undefined,
    clientUserAgent: userAgent ? userAgent.slice(0, 512) : undefined,
    fbp: cleanFbCookie(cookies._fbp),
    fbc: cleanFbCookie(cookies._fbc),
    ttp: cleanTikTokCookie(cookies._ttp),
    ttclid: cleanTikTokCookie(cookies.ttclid),
    visitorId: typeof cookies.az_visitor === "string" && VISITOR_ID_PATTERN.test(cookies.az_visitor) ? cookies.az_visitor : undefined,
    ...googleClickIds(cookies),
    ...(cookies.az_ad_consent === "granted" || cookies.az_ad_consent === "denied" ? { adConsent: cookies.az_ad_consent } : {}),
  };
}

// Google click ids are opaque url-safe tokens.
const GOOGLE_CLICK_ID_PATTERN = /^[\w-]{10,200}$/;

function cleanGoogleClickId(value: unknown): string | undefined {
  return typeof value === "string" && GOOGLE_CLICK_ID_PATTERN.test(value) ? value : undefined;
}

/** The Google tag's conversion-linker cookies hold `GCL.<timestamp>.<click id>`. */
function fromGclCookie(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parts = value.split(".");
  return parts.length >= 3 && parts[0] === "GCL" ? cleanGoogleClickId(parts.slice(2).join(".")) : undefined;
}

/** Our own cookies first (written by the storefront from the landing URL after consent), the Google tag's as fallback. */
export function googleClickIds(cookies: Record<string, unknown>): Pick<MetaRequestContext, "gclid" | "gbraid" | "wbraid"> {
  const gclid = cleanGoogleClickId(cookies.az_gclid) ?? fromGclCookie(cookies._gcl_aw);
  const gbraid = cleanGoogleClickId(cookies.az_gbraid) ?? fromGclCookie(cookies._gcl_gb);
  const wbraid = cleanGoogleClickId(cookies.az_wbraid);
  return { ...(gclid ? { gclid } : {}), ...(gbraid ? { gbraid } : {}), ...(wbraid ? { wbraid } : {}) };
}

// A UUID (or the storefront's base36 fallback id) — anything else was not written by the storefront.
const VISITOR_ID_PATTERN = /^[\w-]{8,64}$/;

/** Meta's documented fbc format for a click whose _fbc cookie the Pixel hasn't written yet: fb.1.<now ms>.<fbclid>.
 * undefined when the page has no usable ?fbclid=. */
export function fbcFromUrl(url: URL, now: Date): string | undefined {
  const fbclid = url.searchParams.get("fbclid");
  return cleanFbCookie(fbclid ? `fb.1.${now.getTime()}.${fbclid}` : undefined);
}

/** TikTok's click id from ?ttclid= on the page, for an event fired before the storefront stored it in its cookie. */
export function ttclidFromUrl(url: URL): string | undefined {
  return cleanTikTokCookie(url.searchParams.get("ttclid") ?? undefined);
}

// TikTok's browser id and click id are opaque tokens; anything that isn't one is dropped rather than forwarded.
const TIKTOK_COOKIE_PATTERN = /^[\w.-]{8,500}$/;

function cleanTikTokCookie(value: unknown): string | undefined {
  return typeof value === "string" && TIKTOK_COOKIE_PATTERN.test(value) ? value : undefined;
}

export interface MetaCustomerInfo {
  email: string | null;
  phone: string | null;
  fullName: string | null;
  city: string | null;
  state: string | null;
  externalId: string | null;
}

/** Only fields the shopper typed into checkout themselves (plus their own customer id), normalized
 * and hashed per Meta's advanced-matching spec. Never payment data, never anything auth-related. */
export function buildUserData(customer: MetaCustomerInfo, context: MetaRequestContext): MetaUserData {
  const keys = metaMatchKeys(customer);
  const userData: MetaUserData = {
    em: hashed(keys.em),
    ph: hashed(keys.ph),
    fn: hashed(keys.fn),
    ln: hashed(keys.ln),
    ct: hashed(keys.ct),
    st: hashed(keys.st),
    country: hashed(keys.country),
    // Meta takes several external ids: the customer account (when signed in) and the browser's visitor id.
    external_id: externalIds(customer.externalId, context.visitorId),
    client_ip_address: context.clientIpAddress,
    client_user_agent: context.clientUserAgent,
    fbp: context.fbp,
    fbc: context.fbc,
  };
  // Meta rejects empty strings/arrays in user_data — drop anything that ended up unset.
  return Object.fromEntries(Object.entries(userData).filter(([, v]) => v !== undefined && v !== "")) as MetaUserData;
}
