import { env } from "../../config/env";
import { liveProvidersEnabled } from "../../lib/provider-guard";
import { MetaApiError } from "../errors";

/**
 * Meta Conversions API for Business Messaging — the provider half. A Purchase made in a Messenger or WhatsApp chat is
 * sent to the dataset Meta links to the Page (Messenger) or the WhatsApp Business Account (WhatsApp), so ads that click
 * to a chat can optimise on purchases, not just on conversations started.
 * https://developers.facebook.com/docs/marketing-api/conversions-api/business-messaging
 *
 * The dataset id is asked for once per process: POST /{page or WABA id}/dataset returns the one already linked (or links
 * a new one). The Page token needs page_events; the WhatsApp token needs whatsapp_business_manage_events — without them
 * Meta answers 403, which is reported as a permanent failure with Meta's own message.
 */

export type MessagingChannel = "messenger" | "whatsapp";

export interface MessagingEvent {
  event_name: "Purchase";
  event_time: number;
  action_source: "business_messaging";
  messaging_channel: MessagingChannel;
  user_data: Record<string, unknown>;
  custom_data: { currency: string; value: number; order_id?: string };
}

const REQUEST_TIMEOUT_MS = 8000;
const datasets = new Map<string, string>();

function credentials(channel: MessagingChannel): { owner: string; token: string } | null {
  if (channel === "messenger") {
    const { pageId, pageAccessToken } = env.metaInbox;
    return pageId && pageAccessToken ? { owner: pageId, token: pageAccessToken } : null;
  }
  const { wabaId, accessToken } = env.whatsapp;
  return wabaId && accessToken ? { owner: wabaId, token: accessToken } : null;
}

/** Configured for this channel AND allowed to send from this environment (production, live providers on). */
export function isMessagingEventsEnabled(channel: MessagingChannel): boolean {
  return Boolean(credentials(channel)) && liveProvidersEnabled() && env.nodeEnv === "production";
}

async function graph(path: string, token: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`https://graph.facebook.com/${env.meta.apiVersion}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The token in the body, never the URL, so it stays out of proxy logs.
      body: JSON.stringify({ ...body, access_token: token }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new MetaApiError(`request failed: ${err instanceof Error ? err.message : String(err)}`, true);
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string; code?: number; error_subcode?: number; is_transient?: boolean; fbtrace_id?: string } };
  if (!res.ok) {
    const e = json.error ?? {};
    const retryable = res.status >= 500 || res.status === 429 || e.is_transient === true;
    throw new MetaApiError(`HTTP ${res.status} code=${e.code ?? "?"}/${e.error_subcode ?? "-"} "${e.message ?? "unknown error"}" fbtrace_id=${e.fbtrace_id ?? "-"}`, retryable);
  }
  return json;
}

async function datasetFor(channel: MessagingChannel, owner: string, token: string): Promise<string> {
  const key = `${channel}:${owner}`;
  const known = datasets.get(key);
  if (known) return known;
  const res = await graph(`${owner}/dataset`, token, {});
  const id = typeof res.id === "string" ? res.id : typeof res.dataset_id === "string" ? res.dataset_id : null;
  if (!id) throw new MetaApiError("Meta returned no dataset id for this Page / WhatsApp account", false);
  datasets.set(key, id);
  return id;
}

export async function sendMessagingEvent(event: MessagingEvent): Promise<{ eventsReceived: number }> {
  const creds = credentials(event.messaging_channel);
  if (!creds) throw new MetaApiError(`${event.messaging_channel} is not connected`, false);
  const dataset = await datasetFor(event.messaging_channel, creds.owner, creds.token);
  const res = await graph(`${dataset}/events`, creds.token, { data: [event] });
  return { eventsReceived: typeof res.events_received === "number" ? res.events_received : 0 };
}
