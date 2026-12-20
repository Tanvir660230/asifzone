import { formatMoney } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { integrationSetting } from "../../config/integration-overrides";
import { liveProvidersEnabled } from "../../lib/provider-guard";
import { logger } from "../../lib/observability/logger";
import { captureError } from "../../lib/observability/error-capture";
import { getCurrency } from "../../domain/config/commerce-settings";

/**
 * The money left on the IP number (2026-12-20). IP Call BD charges every outgoing and automatic call to it, and when it
 * runs out calls stop without a word. The balance is read from IP Call BD with the number and its own password
 * (Settings › Integrations › IP Call BD), shown on the Calls page, and a bell entry warns once a day while it is low.
 */

const BALANCE_URL = "https://ipcall.bd/k.php";
const DEFAULT_LOW_BELOW = 50;
const FRESH_MS = 10 * 60_000;
/** After a failed read the next try waits this long, so a page load never queues behind a slow IP Call BD. */
const RETRY_FAILED_MS = 2 * 60_000;
const WARN_AGAIN_MS = 24 * 3_600_000;
const CHECK_EVERY_MS = 30 * 60_000;

export type BalanceReader = (number: string, password: string) => Promise<number>;

/** IP Call BD answers with the bare amount ("141.13"). Anything else is an error, never a zero. */
export const ipcallBalanceReader: BalanceReader = async (number, password) => {
  const url = new URL(BALANCE_URL);
  url.searchParams.set("ipnumber", number);
  url.searchParams.set("password", password);
  const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
  const text = (await res.text()).trim();
  if (!res.ok || !/^-?\d+(\.\d+)?$/.test(text)) throw new Error(`IP Call BD did not give a balance (HTTP ${res.status})`);
  return Number(text);
};

export interface LineBalance {
  /** The IP number and its password are both set. */
  configured: boolean;
  number: string | null;
  /** Taka left; null when it could not be read. */
  balance: number | null;
  checkedAt: string | null;
  lowBelow: number;
  low: boolean;
}

function settings() {
  const lowRaw = Number.parseFloat(integrationSetting("IPCALL_LOW_BALANCE").trim());
  return {
    number: integrationSetting("IPCALL_NUMBER").replace(/\D/g, ""),
    password: integrationSetting("IPCALL_NUMBER_PASSWORD"),
    lowBelow: Number.isFinite(lowRaw) && lowRaw >= 0 ? lowRaw : DEFAULT_LOW_BELOW,
  };
}

let cached: { number: string; balance: number; at: number } | null = null;
let failedAt = 0;

/** For tests. */
export function forgetLineBalance(): void {
  cached = null;
  failedAt = 0;
}

/** The balance, read again when the last reading is older than ten minutes. A failed read keeps the last good one. */
export async function lineBalance(read: BalanceReader = ipcallBalanceReader, now = new Date()): Promise<LineBalance> {
  const s = settings();
  const base = { number: s.number || null, lowBelow: s.lowBelow };
  if (!s.number || !s.password) return { ...base, configured: false, balance: null, checkedAt: null, low: false };
  if (cached && cached.number !== s.number) cached = null;
  const stale = !cached || now.getTime() - cached.at >= FRESH_MS;
  if (stale && now.getTime() - failedAt >= RETRY_FAILED_MS) {
    try {
      cached = { number: s.number, balance: await read(s.number, s.password), at: now.getTime() };
      failedAt = 0;
    } catch (err) {
      failedAt = now.getTime();
      logger.warn(`[calls] line balance not read: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!cached) return { ...base, configured: true, balance: null, checkedAt: null, low: false };
  return { ...base, configured: true, balance: cached.balance, checkedAt: new Date(cached.at).toISOString(), low: cached.balance < s.lowBelow };
}

/** One bell entry a day while the balance is under the warning line. Returns true when it wrote one. */
export async function warnLowLineBalance(read: BalanceReader = ipcallBalanceReader, now = new Date()): Promise<boolean> {
  const b = await lineBalance(read, now);
  if (!b.configured || b.balance === null || !b.low) return false;
  const currency = await getCurrency();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"call-line-balance-low"}))`;
    const recent = await tx.notification.findFirst({
      where: { type: "order.call_balance_low", createdAt: { gt: new Date(now.getTime() - WARN_AGAIN_MS) } },
      select: { id: true },
    });
    if (recent) return false;
    await tx.notification.create({
      data: {
        type: "order.call_balance_low",
        title: `Call balance is low: ${formatMoney(b.balance!, currency)}`,
        body: `${b.number} has under ${formatMoney(b.lowBelow, currency)} left. Top up in the IP Call BD portal, or calls will stop.`,
        link: "/admin/orders/calls",
        createdAt: now,
      },
    });
    return true;
  });
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

export function startLineBalanceWatch(): void {
  if (env.nodeEnv === "test" || !liveProvidersEnabled() || timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    warnLowLineBalance()
      .then((warned) => {
        if (warned) logger.info("[calls] line balance is low");
      })
      .catch((err) => captureError(err, { msg: "[calls] line balance check failed:" }))
      .finally(() => {
        running = false;
      });
  }, CHECK_EVERY_MS);
  timer.unref();
}

export function stopLineBalanceWatch(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
