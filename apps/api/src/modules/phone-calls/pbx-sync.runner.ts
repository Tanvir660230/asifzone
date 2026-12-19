import { env } from "../../config/env";
import { integrationSetting } from "../../config/integration-overrides";
import { liveProvidersEnabled } from "../../lib/provider-guard";
import { logger } from "../../lib/observability/logger";
import { captureError } from "../../lib/observability/error-capture";
import { pbxApiFetcher, syncPbxCalls } from "./pbx-sync.service";

/**
 * Reads IP Call BD's call log every minute while its API key is set (Settings › Integrations › IP Call BD), so every
 * call on the line shows in Calls — the first run brings in the line's whole history. One run at a time per process;
 * two processes during a deploy keep each record once (its id) and join it once (a lock per number).
 */

const EVERY_MS = 60_000;
let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
let lastError = "";

async function tick(): Promise<void> {
  const key = integrationSetting("IPCALL_API_KEY").trim();
  if (!key || running) return;
  running = true;
  try {
    const { fetched, joined } = await syncPbxCalls(pbxApiFetcher(key));
    if (fetched > 0 || joined > 0) logger.info(`[pbx-sync] ${fetched} new call records, ${joined} joined to calls`);
    lastError = "";
  } catch (err) {
    // A wrong key or IP Call BD being down repeats every minute: say it once until it changes.
    const msg = err instanceof Error ? err.message : String(err);
    if (msg !== lastError) captureError(err, { msg: "[pbx-sync] call log sync failed:" });
    lastError = msg;
  } finally {
    running = false;
  }
}

export function startPbxSync(): void {
  // Tests and the e2e server (providers off) never reach IP Call BD.
  if (env.nodeEnv === "test" || !liveProvidersEnabled() || timer) return;
  setTimeout(() => void tick(), 15_000).unref();
  timer = setInterval(() => void tick(), EVERY_MS);
  timer.unref();
}

export function stopPbxSync(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
