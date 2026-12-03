import type { AdConsent, Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import type { MetaRequestContext } from "../meta/capi";

/** How long the shopper's IP address and user agent are kept with an order. Long enough for any delivery (and Google's
 * 90-day click window); the click ids themselves stay for reporting. */
export const ATTRIBUTION_IDENTITY_DAYS = 90;

export type AttributionRow = Omit<Prisma.OrderAttributionUncheckedCreateInput, "orderId" | "createdAt" | "identityScrubbedAt">;

const AD_IDS = ["fbp", "fbc", "ttp", "ttclid", "gclid", "gbraid", "wbraid"] as const;

/** The shopper's choice at checkout. The storefront's `az_ad_consent` cookie says it outright. Without it (a browser
 * from before the cookie existed) an ad cookie or click id is evidence of consent — the storefront writes them only
 * after Allow — and none at all is UNKNOWN, which every sender treats like a decline. */
export function consentFromContext(context: MetaRequestContext): AdConsent {
  if (context.adConsent === "granted") return "GRANTED";
  if (context.adConsent === "denied") return "DENIED";
  return AD_IDS.some((key) => context[key]) ? "GRANTED" : "UNKNOWN";
}

/** What of the checkout request is kept with the order. Without consent only the decision and the store's own visitor
 * id are kept — no ad ids, no IP, no user agent — so the order is still known to be a website order, and nothing about
 * the shopper can reach an ad platform later. */
export function attributionFromContext(context: MetaRequestContext): AttributionRow {
  const consent = consentFromContext(context);
  const visitorId = context.visitorId ?? null;
  if (consent !== "GRANTED") return { consent, visitorId };
  return {
    consent,
    fbp: context.fbp ?? null,
    fbc: context.fbc ?? null,
    ttp: context.ttp ?? null,
    ttclid: context.ttclid ?? null,
    gclid: context.gclid ?? null,
    gbraid: context.gbraid ?? null,
    wbraid: context.wbraid ?? null,
    visitorId,
    clientIp: context.clientIpAddress ?? null,
    userAgent: context.clientUserAgent ?? null,
  };
}

/** Inside the order's own transaction, so a storefront order and its attribution commit together. */
export async function recordAttribution(tx: Prisma.TransactionClient, orderId: string, context: MetaRequestContext): Promise<void> {
  await tx.orderAttribution.create({ data: { orderId, ...attributionFromContext(context) } });
}

/** The request context again, as the server events want it, from what was kept. */
export function contextFromAttribution(row: AttributionRow | null | undefined): MetaRequestContext {
  if (!row) return {};
  const pick = (v: string | null | undefined) => v ?? undefined;
  return {
    fbp: pick(row.fbp),
    fbc: pick(row.fbc),
    ttp: pick(row.ttp),
    ttclid: pick(row.ttclid),
    gclid: pick(row.gclid),
    gbraid: pick(row.gbraid),
    wbraid: pick(row.wbraid),
    visitorId: pick(row.visitorId),
    clientIpAddress: pick(row.clientIp),
    clientUserAgent: pick(row.userAgent),
  };
}

/** Wipes IP address and user agent from attributions older than ATTRIBUTION_IDENTITY_DAYS. Returns how many. */
export async function scrubOldAttribution(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ATTRIBUTION_IDENTITY_DAYS * 24 * 60 * 60 * 1000);
  const res = await prisma.orderAttribution.updateMany({
    where: { createdAt: { lt: cutoff }, identityScrubbedAt: null },
    data: { clientIp: null, userAgent: null, identityScrubbedAt: now },
  });
  return res.count;
}
