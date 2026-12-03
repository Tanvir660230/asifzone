import { JWT } from "google-auth-library";
import { env } from "../../config/env";
import { liveProvidersEnabled } from "../../lib/provider-guard";
import { GoogleDataManagerError } from "../errors";

/** Google Data Manager API — the provider half: the config gate, the service-account sign-in and the one HTTP call to
 * `events:ingest`. Google moved offline conversion uploads from the Google Ads API to this API in 2026; new integrations
 * can only use this one. Reached only through providers/registry.ts.
 *
 * Request shape (developers.google.com/data-manager/api/reference/rest/v1/events/ingest): destinations name the Google
 * Ads account and the conversion action (productDestinationId); user identifiers are SHA-256 hex (encoding HEX). The
 * whole request fails fast on any invalid field, so one event per request keeps one bad order from blocking the rest. */

const ENDPOINT = "https://datamanager.googleapis.com/v1/events:ingest";
const SCOPE = "https://www.googleapis.com/auth/datamanager";
const REQUEST_TIMEOUT_MS = 10_000;
const TRANSIENT = new Set(["UNAVAILABLE", "DEADLINE_EXCEEDED", "INTERNAL", "UNKNOWN", "ABORTED", "RESOURCE_EXHAUSTED"]);

export interface GoogleConversionEvent {
  transactionId: string;
  /** RFC 3339. */
  eventTimestamp: string;
  eventSource: "WEB";
  conversionValue: number;
  currency: string;
  adIdentifiers?: {
    gclid?: string;
    gbraid?: string;
    wbraid?: string;
    landingPageDeviceInfo?: { userAgent?: string; ipAddress?: string };
  };
  userData?: { userIdentifiers: Array<{ emailAddress: string } | { phoneNumber: string }> };
  consent?: { adUserData: "CONSENT_GRANTED"; adPersonalization: "CONSENT_GRANTED" };
}

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
}

function parseKey(raw: string): ServiceAccountKey | null {
  try {
    const key = JSON.parse(raw) as Partial<ServiceAccountKey>;
    return key.client_email && key.private_key ? { client_email: key.client_email, private_key: key.private_key } : null;
  } catch {
    return null;
  }
}

export function isGoogleConversionsConfigured(): boolean {
  const g = env.googleAds;
  return /^\d{10}$/.test(g.customerId) && /^\d+$/.test(g.deliveredConversionActionId) && parseKey(g.serviceAccountKey) !== null;
}

/** Configured AND allowed to reach Google from this process (never under tests or LIVE_PROVIDERS=off). */
export function isGoogleConversionsEnabled(): boolean {
  return isGoogleConversionsConfigured() && liveProvidersEnabled();
}

let client: { key: string; jwt: JWT } | null = null;

async function accessToken(): Promise<string> {
  const raw = env.googleAds.serviceAccountKey;
  const key = parseKey(raw);
  if (!key) throw new GoogleDataManagerError("the service-account key is not valid JSON with client_email and private_key", false);
  if (!client || client.key !== raw) client = { key: raw, jwt: new JWT({ email: key.client_email, key: key.private_key, scopes: [SCOPE] }) };
  try {
    const { token } = await client.jwt.getAccessToken();
    if (!token) throw new Error("no token");
    return token;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // invalid_grant / invalid key = a credentials problem no retry fixes; anything else (network) may pass next time.
    throw new GoogleDataManagerError(`sign-in failed: ${message}`, !/invalid_grant|invalid_client|PEM|key/i.test(message));
  }
}

interface GoogleErrorBody {
  error?: { code?: number; status?: string; message?: string; details?: Array<{ reason?: string; fieldViolations?: Array<{ field?: string; reason?: string }> }> };
  requestId?: string;
}

/** Sends one conversion to the delivered-purchase conversion action. Outside production the request is validate-only:
 * Google checks every field and records nothing. Errors carry Google's status / reason / field names, never the payload. */
export async function sendGoogleConversion(event: GoogleConversionEvent): Promise<{ requestId: string; validateOnly: boolean }> {
  const g = env.googleAds;
  const validateOnly = env.nodeEnv !== "production";
  const account = (id: string) => ({ accountType: "GOOGLE_ADS", accountId: id });
  const body = {
    destinations: [
      {
        operatingAccount: account(g.customerId),
        ...(g.loginCustomerId ? { loginAccount: account(g.loginCustomerId) } : {}),
        productDestinationId: g.deliveredConversionActionId,
      },
    ],
    encoding: "HEX",
    events: [event],
    validateOnly,
  };

  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await accessToken()}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof GoogleDataManagerError) throw err;
    throw new GoogleDataManagerError(`request failed: ${err instanceof Error ? err.message : String(err)}`, true);
  }

  const reply = (await res.json().catch(() => ({}))) as GoogleErrorBody;
  if (!res.ok) {
    const e = reply.error ?? {};
    const reasons = (e.details ?? [])
      .flatMap((d) => [d.reason, ...(d.fieldViolations ?? []).map((v) => `${v.field}:${v.reason}`)])
      .filter(Boolean)
      .join(", ");
    const retryable = res.status >= 500 || TRANSIENT.has(e.status ?? "");
    throw new GoogleDataManagerError(`HTTP ${res.status} ${e.status ?? ""} "${e.message ?? "unknown error"}"${reasons ? ` (${reasons})` : ""}`, retryable);
  }
  return { requestId: reply.requestId ?? "", validateOnly };
}
