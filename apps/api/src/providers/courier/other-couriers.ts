/**
 * Other couriers' parcels for a phone, from fraudchecker.link (2026-12-20):
 *   GET https://fraudchecker.link/api/v1/qc/?api_key=…&phone=01XXXXXXXXX
 *   → { mobile_number, total_parcels, apis: { Pathao|CarryBee|Paperfly|Steadfast: { total_parcels,
 *       total_delivered_parcels, total_cancelled_parcels, … } } }   (HTTP 403 { status: "error", message } on a bad key)
 *
 * What a trial on 50 Tahafi phones showed, and why this reads it the way it does:
 * - its Steadfast figure is the volume band's lower bound (100 for 120 parcels) — Steadfast's own answer is exact, so
 *   Steadfast is dropped here;
 * - a courier comes back 0/0 both for "no parcels" and for "not looked up this time" (Pathao went blank for 28 phones in
 *   a row while still saying success) — so an empty courier is "nothing known", never a clean record.
 * Never throws: the Courier record works without it.
 */
import { parseOtherCourierRecords, type OtherCourierRecord } from "@clothing-brand/shared";
import { integrationSetting } from "../../config/integration-overrides";
import { logger } from "../../lib/observability/logger";

const ENDPOINT = "https://fraudchecker.link/api/v1/qc/";
const TIMEOUT_MS = 6000;

/** The answer → the couriers that hold parcels, without Steadfast (pure; exported for tests). */
export function parseOtherCouriers(data: unknown): OtherCourierRecord[] {
  const apis = data && typeof data === "object" ? (data as { apis?: unknown }).apis : null;
  if (!apis || typeof apis !== "object") return [];
  return parseOtherCourierRecords(
    Object.entries(apis as Record<string, unknown>).map(([key, raw]) => {
      const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      return { name: key, delivered: c.total_delivered_parcels, returned: c.total_cancelled_parcels };
    }),
  );
}

export function otherCouriersConfigured(): boolean {
  return process.env.LIVE_PROVIDERS !== "off" && Boolean(integrationSetting("FRAUDCHECKER_API_KEY").trim());
}

/** One look-up. null = no key, or no usable answer (then nothing is stored and the next check asks again). */
export async function fetchOtherCouriers(phone: string): Promise<OtherCourierRecord[] | null> {
  if (!otherCouriersConfigured()) return null;
  const key = integrationSetting("FRAUDCHECKER_API_KEY").trim();
  try {
    const res = await fetch(`${ENDPOINT}?api_key=${encodeURIComponent(key)}&phone=${encodeURIComponent(phone)}`, {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (store-admin)" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as { apis?: unknown; message?: unknown } | null;
    if (!res.ok || !data || typeof data.apis !== "object" || data.apis === null) {
      logger.warn(`[other-couriers] no answer (HTTP ${res.status})${typeof data?.message === "string" ? `: ${data.message.slice(0, 120)}` : ""}`);
      return null;
    }
    return parseOtherCouriers(data);
  } catch (err) {
    logger.warn(`[other-couriers] look-up failed: ${err instanceof Error ? err.message.slice(0, 120) : "unknown error"}`);
    return null;
  }
}
