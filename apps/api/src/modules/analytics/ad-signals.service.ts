import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { resolveLegacyWindow, utcInstant } from "../../domain/metrics/store-time";
import { getProviders } from "../../providers/registry";

/**
 * Analytics › Marketing › Ad signals: is the store telling its ad platforms the truth, and is it getting through?
 *   - per platform: connected or not, test or live, and the delivered-purchase reports in the period (sent / skipped /
 *     failed, value reported);
 *   - match coverage: of the website orders placed in the period, how many carried each platform's click or browser id;
 *   - the latest reports that were skipped or failed, with the reason;
 *   - the API version each connection uses, so an outdated one is visible.
 * Reads only the store's own tables (OrderAttribution, AdSignal, Order). No personal data leaves this endpoint.
 */

export type SignalPlatform = "META" | "TIKTOK" | "GOOGLE";

export interface AdSignalsReport {
  range: { from: string; to: string };
  platforms: Array<{
    platform: SignalPlatform;
    connected: boolean;
    /** live = real conversions; test = Meta/TikTok test event code set; validate = Google outside production. */
    mode: "live" | "test" | "validate" | "off";
    apiVersion: string;
    sent: number;
    skipped: number;
    failed: number;
    valueSent: number;
  }>;
  coverage: { websiteOrders: number; metaClick: number; metaBrowser: number; tiktokClick: number; googleClick: number; consent: number };
  recentIssues: Array<{ orderId: string; orderNumber: string; platform: SignalPlatform; status: "SKIPPED" | "FAILED"; reason: string; at: string }>;
}

const PLATFORMS: SignalPlatform[] = ["META", "TIKTOK", "GOOGLE"];

function platformState(platform: SignalPlatform): Pick<AdSignalsReport["platforms"][number], "connected" | "mode" | "apiVersion"> {
  const providers = getProviders();
  if (platform === "META") {
    const connected = providers.serverEvents.enabled();
    return { connected, mode: !connected ? "off" : env.meta.testEventCode ? "test" : "live", apiVersion: `Graph ${env.meta.apiVersion}` };
  }
  if (platform === "TIKTOK") {
    const connected = providers.tiktokServerEvents.enabled();
    return { connected, mode: !connected ? "off" : env.tiktok.testEventCode ? "test" : "live", apiVersion: "Events API v1.3" };
  }
  const connected = providers.googleConversions.enabled();
  return { connected, mode: !connected ? "off" : env.nodeEnv === "production" ? "live" : "validate", apiVersion: "Data Manager v1" };
}

export async function getAdSignals(days?: number, dateFrom?: Date, dateTo?: Date): Promise<AdSignalsReport> {
  const range = await resolveLegacyWindow(days, dateFrom, dateTo);
  const from = utcInstant(range.startUtc);
  const to = utcInstant(range.endUtc);

  const [byStatus, coverage, issues] = await Promise.all([
    prisma.adSignal.groupBy({
      by: ["platform", "status"],
      where: { createdAt: { gte: range.startUtc, lt: range.endUtc } },
      _count: { _all: true as const },
      _sum: { value: true },
    }),
    prisma.$queryRaw<Array<Record<keyof AdSignalsReport["coverage"], bigint>>>`
      SELECT count(*)::bigint "websiteOrders",
             count(*) FILTER (WHERE a.fbc IS NOT NULL)::bigint "metaClick",
             count(*) FILTER (WHERE a.fbp IS NOT NULL)::bigint "metaBrowser",
             count(*) FILTER (WHERE a.ttclid IS NOT NULL)::bigint "tiktokClick",
             count(*) FILTER (WHERE a.gclid IS NOT NULL OR a.gbraid IS NOT NULL OR a.wbraid IS NOT NULL)::bigint "googleClick",
             count(*) FILTER (WHERE a."adConsent")::bigint "consent"
      FROM "OrderAttribution" a JOIN "Order" o ON o.id = a."orderId"
      WHERE o."deletedAt" IS NULL AND o."createdAt" >= ${from} AND o."createdAt" < ${to}`,
    prisma.adSignal.findMany({
      where: { status: { in: ["SKIPPED", "FAILED"] }, updatedAt: { gte: range.startUtc, lt: range.endUtc }, NOT: { reason: "not a website order" } },
      orderBy: { updatedAt: "desc" },
      take: 12,
      select: { orderId: true, platform: true, status: true, reason: true, updatedAt: true },
    }),
  ]);

  const numbers = await prisma.order.findMany({ where: { id: { in: issues.map((i) => i.orderId) } }, select: { id: true, orderNumber: true } });
  const orderNumber = new Map(numbers.map((o) => [o.id, o.orderNumber]));
  const rows = byStatus as Array<{ platform: string; status: string; _count: { _all: number }; _sum: { value: unknown } }>;
  const count = (platform: string, status: string) => rows.find((r) => r.platform === platform && r.status === status);
  const c = coverage[0];

  return {
    range: { from: range.startUtc.toISOString(), to: range.endUtc.toISOString() },
    platforms: PLATFORMS.map((platform) => ({
      platform,
      ...platformState(platform),
      sent: count(platform, "SENT")?._count._all ?? 0,
      skipped: count(platform, "SKIPPED")?._count._all ?? 0,
      failed: count(platform, "FAILED")?._count._all ?? 0,
      valueSent: Number(count(platform, "SENT")?._sum.value ?? 0),
    })),
    coverage: {
      websiteOrders: Number(c?.websiteOrders ?? 0),
      metaClick: Number(c?.metaClick ?? 0),
      metaBrowser: Number(c?.metaBrowser ?? 0),
      tiktokClick: Number(c?.tiktokClick ?? 0),
      googleClick: Number(c?.googleClick ?? 0),
      consent: Number(c?.consent ?? 0),
    },
    recentIssues: issues.map((i) => ({
      orderId: i.orderId,
      orderNumber: orderNumber.get(i.orderId) ?? "—",
      platform: i.platform as SignalPlatform,
      status: i.status as "SKIPPED" | "FAILED",
      reason: i.reason ?? "",
      at: i.updatedAt.toISOString(),
    })),
  };
}
