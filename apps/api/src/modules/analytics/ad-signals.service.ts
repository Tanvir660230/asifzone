import type { AdPlatform, AdSignalKind, AdSignalStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { resolveLegacyWindow, utcInstant } from "../../domain/metrics/store-time";
import { getProviders } from "../../providers/registry";

/**
 * Analytics › Marketing › Ad signals: is the store telling its ad platforms the truth, and is it getting through?
 *   - per platform: connected or not, test or live, and the delivered-purchase reports in the period (sent / test /
 *     skipped / failed, value reported);
 *   - match coverage: of the website orders placed in the period, how many allowed ad tracking and carried each
 *     platform's click or browser id;
 *   - the latest reports that were skipped or failed, with the reason;
 *   - the API version each connection uses, so an outdated one is visible.
 * Reads only the store's own tables (OrderAttribution, AdSignal, Order). No personal data leaves this endpoint.
 */

export type SignalPlatform = AdPlatform;

export interface AdSignalsReport {
  range: { from: string; to: string };
  platforms: Array<{
    platform: SignalPlatform;
    connected: boolean;
    /** live = real conversions; test = Meta/TikTok test event code set; validate = Google outside production. */
    mode: "live" | "test" | "validate" | "off";
    apiVersion: string;
    /** Real sends (test sends are counted apart). */
    sent: number;
    test: number;
    skipped: number;
    failed: number;
    valueSent: number;
  }>;
  coverage: { websiteOrders: number; consent: number; metaClick: number; metaBrowser: number; tiktokClick: number; googleClick: number };
  /** Chat orders (Messenger / WhatsApp) reported to Meta as a Purchase when confirmed (lib/meta/messaging-purchase.ts). */
  chatPurchases: {
    messenger: boolean;
    whatsapp: boolean;
    sent: number;
    skipped: number;
    failed: number;
    valueSent: number;
    /** Chats an ad opened in the period (click-to-Messenger / click-to-WhatsApp). */
    adChats: number;
  };
  recentIssues: Array<{ orderId: string; orderNumber: string; platform: SignalPlatform; kind: AdSignalKind; status: Exclude<AdSignalStatus, "SENT">; reason: string; at: string }>;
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

type CoverageRow = Record<keyof AdSignalsReport["coverage"], bigint>;

export async function getAdSignals(days?: number, dateFrom?: Date, dateTo?: Date): Promise<AdSignalsReport> {
  const range = await resolveLegacyWindow(days, dateFrom, dateTo);
  const inRange = { gte: range.startUtc, lt: range.endUtc };

  const [byStatus, [coverage], issues, adChats] = await Promise.all([
    prisma.adSignal.groupBy({ by: ["platform", "kind", "status", "test"], where: { createdAt: inRange }, _count: { _all: true }, _sum: { value: true } }),
    prisma.$queryRaw<CoverageRow[]>`
      SELECT count(*)::bigint "websiteOrders",
             count(*) FILTER (WHERE a.consent = 'GRANTED')::bigint "consent",
             count(*) FILTER (WHERE a.fbc IS NOT NULL)::bigint "metaClick",
             count(*) FILTER (WHERE a.fbp IS NOT NULL)::bigint "metaBrowser",
             count(*) FILTER (WHERE a.ttclid IS NOT NULL)::bigint "tiktokClick",
             count(*) FILTER (WHERE a.gclid IS NOT NULL OR a.gbraid IS NOT NULL OR a.wbraid IS NOT NULL)::bigint "googleClick"
      FROM "OrderAttribution" a JOIN "Order" o ON o.id = a."orderId"
      WHERE o."deletedAt" IS NULL AND o."createdAt" >= ${utcInstant(range.startUtc)} AND o."createdAt" < ${utcInstant(range.endUtc)}`,
    prisma.adSignal.findMany({
      where: { status: { in: ["SKIPPED", "FAILED"] }, updatedAt: inRange },
      orderBy: { updatedAt: "desc" },
      take: 12,
      select: { orderId: true, platform: true, kind: true, status: true, reason: true, updatedAt: true, order: { select: { orderNumber: true } } },
    }),
    prisma.conversation.count({ where: { adReferredAt: inRange } }),
  ]);

  const total = (platform: SignalPlatform, match: (r: (typeof byStatus)[number]) => boolean, kind: AdSignalKind = "DELIVERED") =>
    byStatus
      .filter((r) => r.platform === platform && r.kind === kind && match(r))
      .reduce((acc, r) => ({ n: acc.n + (r._count?._all ?? 0), value: acc.value + Number(r._sum?.value ?? 0) }), { n: 0, value: 0 });
  const count = (key: keyof CoverageRow) => Number(coverage?.[key] ?? 0);

  return {
    range: { from: range.startUtc.toISOString(), to: range.endUtc.toISOString() },
    platforms: PLATFORMS.map((platform) => {
      const sent = total(platform, (r) => r.status === "SENT" && !r.test);
      return {
        platform,
        ...platformState(platform),
        sent: sent.n,
        test: total(platform, (r) => r.status === "SENT" && r.test).n,
        skipped: total(platform, (r) => r.status === "SKIPPED").n,
        failed: total(platform, (r) => r.status === "FAILED").n,
        valueSent: sent.value,
      };
    }),
    coverage: {
      websiteOrders: count("websiteOrders"),
      consent: count("consent"),
      metaClick: count("metaClick"),
      metaBrowser: count("metaBrowser"),
      tiktokClick: count("tiktokClick"),
      googleClick: count("googleClick"),
    },
    chatPurchases: (() => {
      const sent = total("META", (r) => r.status === "SENT" && !r.test, "PURCHASE");
      return {
        messenger: getProviders().messagingEvents.enabled("messenger"),
        whatsapp: getProviders().messagingEvents.enabled("whatsapp"),
        sent: sent.n,
        skipped: total("META", (r) => r.status === "SKIPPED", "PURCHASE").n,
        failed: total("META", (r) => r.status === "FAILED", "PURCHASE").n,
        valueSent: sent.value,
        adChats,
      };
    })(),
    recentIssues: issues.map((i) => ({
      orderId: i.orderId,
      orderNumber: i.order.orderNumber,
      platform: i.platform,
      kind: i.kind,
      status: i.status as Exclude<AdSignalStatus, "SENT">,
      reason: i.reason ?? "",
      at: i.updatedAt.toISOString(),
    })),
  };
}
