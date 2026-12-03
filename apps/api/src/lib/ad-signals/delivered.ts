import { UnrecoverableError } from "bullmq";
import type { AdPlatform, AdSignal } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { getCurrency } from "../../domain/config/commerce-settings";
import { getProviders } from "../../providers/registry";
import { GoogleDataManagerError, MetaApiError, TikTokApiError } from "../../providers/errors";
import { logger } from "../observability/logger";
import {
  buildGoogleDelivered,
  buildMetaDelivered,
  buildTikTokDelivered,
  DELIVERED_STATES,
  META_MAX_EVENT_AGE_MS,
  signalOrderInclude,
  type DeliveredEventInput,
} from "./events";

/**
 * "Delivered purchase": tells each connected ad platform which website orders were really delivered, and for how much
 * (docs/superpowers/plans/2026-12-04-ad-signal-programme.md, Phase 2; the events themselves: ./events.ts). In a
 * cash-on-delivery market a placed order is only a promise, so this is the signal the ads should learn from. The
 * placed-order Purchase is untouched.
 *
 * Run by the outbox consumers (meta-capi-delivered, tiktok-events-delivered, google-ads-delivered), one per platform,
 * from an intent written in the delivery transition's own transaction (./intents.ts). AdSignal is the ledger: one row
 * per order and platform, and a real (non-test) SENT row is final — a later re-delivery, a duplicate courier push or a
 * replayed intent never reports the order twice, even after the outbox row is gone.
 *
 * Sent only for a website order whose shopper allowed ad tracking (OrderAttribution.consent GRANTED), and only while the
 * order is still delivered when the worker gets to it.
 */

/** The outbox payload: the order, and when it was delivered (absent in intents written before it was added). */
export interface DeliveredJob {
  orderId: string;
  deliveredAt?: string;
}

export type ReportResult = "sent" | "skipped";

type Attempt = { status: "SENT"; value: number; test: boolean; providerRef?: string } | { status: "SKIPPED"; reason: string };

type Sender = (input: DeliveredEventInput, now: Date) => Promise<Attempt>;

interface LedgerEntry {
  status: AdSignal["status"];
  reason?: string | null;
  value?: number | null;
  test?: boolean;
  occurredAt?: Date | null;
  providerRef?: string | null;
}

async function writeLedger(orderId: string, platform: AdPlatform, entry: LedgerEntry): Promise<void> {
  const data = {
    status: entry.status,
    reason: entry.reason ?? null,
    value: entry.value ?? null,
    test: entry.test ?? false,
    occurredAt: entry.occurredAt ?? null,
    providerRef: entry.providerRef ?? null,
  };
  await prisma.adSignal.upsert({
    where: { orderId_platform_kind: { orderId, platform, kind: "DELIVERED" } },
    create: { orderId, platform, kind: "DELIVERED", ...data, attempts: 1 },
    update: { ...data, attempts: { increment: 1 } },
  });
}

const isPermanent = (err: unknown) => (err instanceof MetaApiError || err instanceof TikTokApiError || err instanceof GoogleDataManagerError) && !err.retryable;

/** The delivery moment: from the intent, else the first delivered entry in the order's history, else now. */
async function deliveredAtOf(job: DeliveredJob, now: Date): Promise<Date> {
  const fromJob = job.deliveredAt ? new Date(job.deliveredAt) : null;
  if (fromJob && !Number.isNaN(fromJob.getTime())) return fromJob;
  const first = await prisma.orderStatusHistory.findFirst({
    where: { orderId: job.orderId, status: { in: [...DELIVERED_STATES] } },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  return first?.createdAt ?? now;
}

async function report(platform: AdPlatform, job: DeliveredJob, send: Sender): Promise<ReportResult> {
  const now = new Date();
  const [order, ledger] = await Promise.all([
    prisma.order.findUnique({ where: { id: job.orderId }, include: signalOrderInclude }),
    prisma.adSignal.findUnique({ where: { orderId_platform_kind: { orderId: job.orderId, platform, kind: "DELIVERED" } } }),
  ]);
  if (!order || order.deletedAt || !order.attribution) return "skipped";
  if (ledger?.status === "SENT" && !ledger.test) return "skipped";

  const skip = async (reason: string): Promise<ReportResult> => {
    await writeLedger(order.id, platform, { status: "SKIPPED", reason });
    return "skipped";
  };
  if (order.attribution.consent !== "GRANTED") return skip("shopper did not allow ad tracking");
  if (!DELIVERED_STATES.includes(order.status)) return skip(`order is ${order.status.toLowerCase().replace(/_/g, " ")} now`);

  const deliveredAt = await deliveredAtOf(job, now);
  try {
    const attempt = await send({ order, currency: await getCurrency(), deliveredAt, webOrigin: env.webOrigin }, now);
    if (attempt.status === "SKIPPED") return skip(attempt.reason);
    await writeLedger(order.id, platform, {
      status: "SENT",
      value: attempt.value,
      test: attempt.test,
      occurredAt: deliveredAt,
      providerRef: attempt.providerRef,
      reason: attempt.test ? "test send" : null,
    });
    logger.info(`[ad-signals] ${platform} delivered purchase sent for ${order.orderNumber}${attempt.test ? " (test)" : ""}`);
    return "sent";
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    logger.error(`[ad-signals] ${platform} delivered purchase for ${order.orderNumber} failed: ${message}`);
    // The ledger is bookkeeping: failing to write it must not hide the send's own error from the retry logic.
    await writeLedger(order.id, platform, { status: "FAILED", reason: message, occurredAt: deliveredAt }).catch((ledgerErr) =>
      logger.error(`[ad-signals] could not record the failure for ${order.orderNumber}: ${ledgerErr instanceof Error ? ledgerErr.message : String(ledgerErr)}`),
    );
    if (isPermanent(err)) throw new UnrecoverableError(message);
    throw err;
  }
}

export function reportMetaDelivered(job: DeliveredJob): Promise<ReportResult> {
  return report("META", job, async (input, now) => {
    if (now.getTime() - input.deliveredAt.getTime() > META_MAX_EVENT_AGE_MS) return { status: "SKIPPED", reason: "delivered more than 7 days ago (Meta's limit)" };
    const event = buildMetaDelivered(input);
    if (!event) return { status: "SKIPPED", reason: "browser details already wiped (over 90 days)" };
    await getProviders().serverEvents.send(event);
    return { status: "SENT", value: Number(event.custom_data?.value ?? 0), test: Boolean(env.meta.testEventCode) };
  });
}

export function reportTikTokDelivered(job: DeliveredJob): Promise<ReportResult> {
  return report("TIKTOK", job, async (input) => {
    const event = buildTikTokDelivered(input);
    await getProviders().tiktokServerEvents.send(event);
    return { status: "SENT", value: event.properties.value ?? 0, test: Boolean(env.tiktok.testEventCode) };
  });
}

export function reportGoogleDelivered(job: DeliveredJob): Promise<ReportResult> {
  return report("GOOGLE", job, async (input) => {
    const event = buildGoogleDelivered(input);
    if (!event) return { status: "SKIPPED", reason: "nothing Google can match on" };
    const { requestId, validateOnly } = await getProviders().googleConversions.send(event);
    return { status: "SENT", value: event.conversionValue, test: validateOnly, providerRef: requestId || undefined };
  });
}
