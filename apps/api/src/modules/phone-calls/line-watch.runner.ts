import WebSocket from "ws";
import type { LineWatchState } from "@clothing-brand/shared";
import { env } from "../../config/env";
import { integrationSetting } from "../../config/integration-overrides";
import { liveProvidersEnabled } from "../../lib/provider-guard";
import { logger } from "../../lib/observability/logger";
import { getPhoneLine } from "../settings/integrations.service";
import { LineWatcher, type LineConfig, type SipSocket } from "./line-watcher";
import { onLineRing, onLineRingEnd } from "./ring-alerts.service";

/**
 * Keeps one LineWatcher on the store's IP Call BD line while it is set up and "Ring phones when the admin is closed"
 * is on (Settings › Integrations › IP Call BD). Re-reads the settings every minute: a changed extension, password or
 * server, or switching it off, takes effect without a restart.
 */

const CHECK_EVERY_MS = 60_000;

let watcher: LineWatcher | null = null;
let watchingKey = "";
let timer: ReturnType<typeof setInterval> | null = null;

/** The line to watch, or null when there is none or watching is switched off. A call-log extension of its own (Settings ›
 * Integrations › IP Call BD) comes first: the server then never shares a line with the staff browsers or phone apps, which
 * matters on IP Call BD lines that keep only one device at a time. */
export function lineToWatch(): LineConfig | null {
  if (integrationSetting("IPCALL_SERVER_WATCH") === "off") return null;
  const ownExtension = integrationSetting("IPCALL_WATCH_EXTENSION").trim();
  const ownPassword = integrationSetting("IPCALL_WATCH_PASSWORD");
  const line = getPhoneLine(ownExtension && ownPassword ? { extension: ownExtension, password: ownPassword } : null);
  return line.configured ? { websocketUrl: line.websocketUrl, domain: line.domain, extension: line.extension, password: line.password } : null;
}

function connect(url: string): SipSocket {
  // The browser softphone connects from the store's own site; the same origin here.
  return new WebSocket(url, "sip", { handshakeTimeout: 10_000, origin: env.webOrigin }) as unknown as SipSocket;
}

function sync() {
  const line = lineToWatch();
  const key = line ? `${line.websocketUrl}|${line.extension}|${line.password}` : "";
  if (key === watchingKey) return;
  watcher?.stop();
  watcher = null;
  watchingKey = key;
  if (!line) return;
  watcher = new LineWatcher(line, {
    onRing: (ring) => void onLineRing(ring),
    onRingEnd: (ring, how) => void onLineRingEnd(ring, how),
    onState: (state, detail) => logger.info(`[line-watch] ${state}${detail ? `: ${detail}` : ""}`),
  }, connect);
  watcher.start();
}

export function startLineWatch(): void {
  // Tests and the e2e server (providers off) never reach IP Call BD.
  if (env.nodeEnv === "test" || !liveProvidersEnabled() || timer) return;
  sync();
  timer = setInterval(sync, CHECK_EVERY_MS);
  timer.unref();
}

export function stopLineWatch(): void {
  if (timer) clearInterval(timer);
  timer = null;
  watcher?.stop();
  watcher = null;
  watchingKey = "";
}

/** A browser declined this ring: stop ringing here too, so the caller isn't kept waiting on the server's seat. */
export function releaseRing(callId: string): boolean {
  return watcher?.release(callId) ?? false;
}

export function lineWatchStatus(): { state: LineWatchState; detail: string | null } {
  if (!watcher) {
    const reason = !getPhoneLine().configured && !integrationSetting("IPCALL_WATCH_EXTENSION").trim() ? "The store line isn't set up (Settings › Integrations › IP Call BD)." : integrationSetting("IPCALL_SERVER_WATCH") === "off" ? "Switched off in Settings › Integrations › IP Call BD." : null;
    return { state: "off", detail: reason };
  }
  return { state: watcher.state, detail: watcher.detail };
}
