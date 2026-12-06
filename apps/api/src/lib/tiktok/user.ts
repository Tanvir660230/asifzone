import type { TikTokServerEvent } from "../../providers/capabilities";
import { normalizeEmail, normalizePhone, sha256, type MetaRequestContext } from "../meta/capi";

/** TikTok Events API `user` block, built one way for every server event (browser copy, Purchase, DeliveredPurchase).
 * TikTok's spec: SHA-256 of the trimmed lowercase email and of the E.164 phone (`+880…`); `external_id` is the store's
 * visitor id when there is one (the key the browser pixel's identify uses), else the customer id; IP, user agent,
 * `_ttp` and `ttclid` are sent as they are. */
export function tiktokUser(customer: { email?: string | null; phone?: string | null; externalId?: string | null }, context: MetaRequestContext): TikTokServerEvent["user"] {
  const email = customer.email?.trim() ? normalizeEmail(customer.email) : null;
  const phone = customer.phone ? normalizePhone(customer.phone) : null;
  const externalId = context.visitorId ?? customer.externalId;
  return {
    ...(email ? { email: sha256(email) } : {}),
    ...(phone ? { phone: sha256(`+${phone}`) } : {}),
    ...(externalId ? { external_id: sha256(externalId) } : {}),
    ...(context.clientIpAddress ? { ip: context.clientIpAddress } : {}),
    ...(context.clientUserAgent ? { user_agent: context.clientUserAgent } : {}),
    ...(context.ttp ? { ttp: context.ttp } : {}),
    ...(context.ttclid ? { ttclid: context.ttclid } : {}),
  };
}
