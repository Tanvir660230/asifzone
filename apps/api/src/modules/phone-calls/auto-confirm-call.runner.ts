import { env } from "../../config/env";
import { integrationSetting } from "../../config/integration-overrides";
import { liveProvidersEnabled } from "../../lib/provider-guard";
import { logger } from "../../lib/observability/logger";
import { captureError } from "../../lib/observability/error-capture";
import { autoConfirmSettings, ipcallVoiceCaller, placeAutoConfirmCalls } from "./auto-confirm-call.service";

/**
 * Places the automatic confirmation calls every minute while they are on (Settings › Integrations › IP Call BD).
 * One run at a time per process; two processes during a deploy never call one order twice (the call row is unique per
 * order and written first).
 */

const EVERY_MS = 60_000;
let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
let lastError = "";

async function tick(): Promise<void> {
  const key = integrationSetting("IPCALL_API_KEY").trim();
  if (!key || running || !autoConfirmSettings().on) return;
  running = true;
  try {
    const { placed, failed } = await placeAutoConfirmCalls(ipcallVoiceCaller(key));
    if (placed > 0 || failed > 0) logger.info(`[auto-call] ${placed} confirmation calls placed, ${failed} failed`);
    lastError = "";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg !== lastError) captureError(err, { msg: "[auto-call] placing confirmation calls failed:" });
    lastError = msg;
  } finally {
    running = false;
  }
}

export function startAutoConfirmCalls(): void {
  // Tests and the e2e server (providers off) never ring a customer.
  if (env.nodeEnv === "test" || !liveProvidersEnabled() || timer) return;
  timer = setInterval(() => void tick(), EVERY_MS);
  timer.unref();
}

export function stopAutoConfirmCalls(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
