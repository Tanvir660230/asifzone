import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import type { MetaRequestContext } from "../meta/capi";

/** How long the shopper's IP address and user agent are kept with an order. Long enough for any delivery (and Google's
 * 90-day click window); the click ids themselves stay for reporting. */
export const ATTRIBUTION_IDENTITY_DAYS = 90;

export type AttributionRow = Omit<Prisma.OrderAttributionUncheckedCreateInput, "orderId" | "createdAt" | "identityScrubbedAt">;

/** What of the checkout request is worth keeping with the order, or null when the request carried nothing at all. */
export function attributionFromContext(context: MetaRequestContext): AttributionRow | null {
  const clicks = {
    fbp: context.fbp ?? null,
    fbc: context.fbc ?? null,
    ttp: context.ttp ?? null,
    ttclid: context.ttclid ?? null,
    gclid: context.gclid ?? null,
    gbraid: context.gbraid ?? null,
    wbraid: context.wbraid ?? null,
  };
  const row: AttributionRow = {
    ...clicks,
    visitorId: context.visitorId ?? null,
    clientIp: context.clientIpAddress ?? null,
    userAgent: context.clientUserAgent ?? null,
    // The storefront writes every one of these only after the shopper allowed ad tracking (apps/web lib/pixels/).
    adConsent: Object.values(clicks).some(Boolean),
  };
  return Object.values(row).some((v) => v !== null && v !== false) ? row : null;
}

/** Inside the order's own transaction, so a storefront order and its attribution commit together. */
export async function recordAttribution(tx: Prisma.TransactionClient, orderId: string, context: MetaRequestContext): Promise<void> {
  const row = attributionFromContext(context);
  if (row) await tx.orderAttribution.create({ data: { orderId, ...row } });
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
