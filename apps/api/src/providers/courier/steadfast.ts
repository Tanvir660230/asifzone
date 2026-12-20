import { env } from "../../config/env";
import { parseFraudCategories, type FraudCategory } from "@clothing-brand/shared";
import { AppError } from "../../lib/app-error";
import { logger } from "../../lib/observability/logger";
import { CourierOutcomeUnknownError, CourierRateLimitedError } from "../errors";

export interface CreateConsignmentInput {
  invoice: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmount: number;
  note?: string;
}

export interface SteadfastConsignment {
  consignment_id: number;
  invoice: string;
  tracking_code: string;
  tracking_link: string;
  status: string;
}

interface SteadfastEnvelope<T> {
  status: number;
  message?: string;
  consignment?: T;
  delivery_status?: string;
  current_balance?: number;
}

export interface SteadfastBulkResultItem {
  invoice: string;
  status?: string | number;
  consignment_id?: number;
  tracking_code?: string;
  tracking_link?: string;
  message?: string;
}

/** The shape of one raw item in Steadfast's bulk response — kept separate from
 * SteadfastBulkResultItem because it's genuinely unconfirmed. Unlike the single-order envelope
 * (verified against a real successful booking), this bulk shape was only ever confirmed against a
 * *rejected* batch, which carries no per-item payload either way. Two things are uncertain: whether
 * `status` comes back as the string "success" or a numeric HTTP-style code like the single-order
 * envelope's `status: 200`, and whether the booking fields sit flat on the item or nested under a
 * `consignment` object the same way the single-order envelope nests them. Bulk booking silently
 * marking every order as "failed" despite Steadfast actually creating the consignments is exactly
 * the symptom either mismatch would produce, so normalizeBulkResultItem below stays defensive to
 * both possibilities instead of asserting one. */
interface RawSteadfastBulkResultItem {
  invoice: string;
  status?: string | number;
  message?: string;
  consignment_id?: number;
  tracking_code?: string;
  tracking_link?: string;
  consignment?: {
    consignment_id?: number;
    tracking_code?: string;
    tracking_link?: string;
  };
}

function normalizeBulkResultItem(item: RawSteadfastBulkResultItem): SteadfastBulkResultItem {
  return {
    invoice: item.invoice,
    status: item.status,
    message: item.message,
    consignment_id: item.consignment_id ?? item.consignment?.consignment_id,
    tracking_code: item.tracking_code ?? item.consignment?.tracking_code,
    tracking_link: item.tracking_link ?? item.consignment?.tracking_link,
  };
}

/** Every Steadfast call is bounded (Phase 9 D-5). */
export const STEADFAST_TIMEOUT_MS = 20_000;


async function steadfastFetch(url: string, init: RequestInit, opts: { booking?: boolean } = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(STEADFAST_TIMEOUT_MS) });
  } catch (err) {
    if (opts.booking) throw new CourierOutcomeUnknownError(`Steadfast booking outcome unknown (${err instanceof Error ? err.message : String(err)})`);
    throw err;
  }
  if (opts.booking && res.status >= 500) throw new CourierOutcomeUnknownError(`Steadfast booking outcome unknown (HTTP ${res.status})`);
  return res;
}

function authHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    // Without this Steadfast answers a refused request (a missing or wrong field) with a redirect to its home page —
    // an HTML page and HTTP 200 — and the reason is lost. With it the refusal comes back as JSON with its message.
    Accept: "application/json",
    "Api-Key": env.steadfast.apiKey,
    "Secret-Key": env.steadfast.secretKey,
  };
}

/** `res.json()` throws (and silently loses the body) whenever Steadfast responds with a non-JSON
 * payload — an HTML error page on a 500, for instance, which is exactly the case that was showing
 * admins a bare "Steadfast bulk booking failed: 500" with no way to tell what actually went wrong.
 * Reading the body as text first means a failure always has *something* diagnosable attached. */
async function readSteadfastResponse(res: Response): Promise<{ data: unknown; rawText: string }> {
  const rawText = await res.text();
  let data: unknown = null;
  try {
    if (rawText) data = JSON.parse(rawText);
  } catch {
    // rawText is kept for the caller to log/surface even when it isn't valid JSON.
  }
  return { data, rawText };
}

// Unlike providers/sms/bulksmsbd.ts (which no-ops silently when unconfigured, since a missed SMS is low-stakes),
// booking a courier is a real-world action — silently faking success here would leave an admin
// believing a shipment exists when it doesn't. Fail loudly instead.
function requireConfigured() {
  if (!env.steadfast.apiKey || !env.steadfast.secretKey) {
    throw AppError.badRequest("Steadfast is not configured — set STEADFAST_API_KEY/STEADFAST_SECRET_KEY");
  }
}

export async function createSteadfastConsignment(input: CreateConsignmentInput): Promise<SteadfastConsignment> {
  requireConfigured();

  const res = await steadfastFetch(`${env.steadfast.baseUrl}/create_order`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      invoice: input.invoice,
      recipient_name: input.recipientName,
      recipient_phone: input.recipientPhone,
      recipient_address: input.recipientAddress,
      cod_amount: input.codAmount,
      note: input.note,
    }),
  }, { booking: true });

  const { data: parsed, rawText } = await readSteadfastResponse(res);
  const data = parsed as SteadfastEnvelope<SteadfastConsignment> | null;

  // Steadfast responds HTTP 200 with an in-body status even on some validation errors — the
  // in-body status is the real signal, same "don't trust the transport code alone" pattern as
  // providers/sms/bulksmsbd.ts's BulkSMSBD handling.
  if (!res.ok || !data || data.status !== 200 || !data.consignment) {
    if (!data) logger.error(`[steadfast] booking failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(
      `Steadfast booking failed: ${data?.message ?? `HTTP ${res.status}`}`,
      data ?? { status: res.status, body: rawText.slice(0, 2000) },
    );
  }

  return data.consignment;
}

/** Books up to 500 consignments in a single call — Steadfast's bulk endpoint takes the order array
 * JSON-*stringified* inside the `data` field (not a raw array body), a quirk both of Steadfast's own
 * published Laravel packages encode the same way. Returns one result per input, matched back to the
 * caller's orders by `invoice` (we always send our orderNumber as the invoice). Unlike the single-order
 * path, a per-item failure doesn't throw — courier.service.ts decides what to do with mixed results. */
export async function createBulkSteadfastConsignments(
  inputs: CreateConsignmentInput[],
): Promise<SteadfastBulkResultItem[]> {
  requireConfigured();
  if (!inputs.length) return [];

  const payload = inputs.map((input) => ({
    invoice: input.invoice,
    recipient_name: input.recipientName,
    recipient_phone: input.recipientPhone,
    recipient_address: input.recipientAddress,
    cod_amount: input.codAmount,
    note: input.note,
  }));

  const res = await steadfastFetch(`${env.steadfast.baseUrl}/create_order/bulk-order`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ data: JSON.stringify(payload) }),
  }, { booking: true });

  const { data, rawText } = await readSteadfastResponse(res);
  if (!res.ok || !data) {
    logger.error(`[steadfast] bulk booking failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(
      `Steadfast bulk booking failed: ${(data as { message?: string } | null)?.message ?? `HTTP ${res.status}`}`,
      { status: res.status, body: rawText.slice(0, 2000) },
    );
  }

  // Steadfast wraps the bulk response as { status, message, data: [...] } (confirmed against the
  // live API) rather than the single-order envelope's { consignment } shape — fall back to a raw
  // top-level array too, in case that ever changes. Either way, no results means the whole batch
  // was rejected up front (e.g. malformed payload) rather than order-by-order.
  const rawResults: RawSteadfastBulkResultItem[] = Array.isArray(data)
    ? data
    : Array.isArray((data as { data?: unknown }).data)
      ? (data as { data: RawSteadfastBulkResultItem[] }).data
      : [];

  if (!rawResults.length) {
    logger.error("[steadfast] bulk booking returned no results:", { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(
      `Steadfast bulk booking failed: ${(data as { message?: string }).message ?? "no results returned"}`,
      data,
    );
  }

  return rawResults.map(normalizeBulkResultItem);
}

/** The rows of one page of a Steadfast list, whichever wrapper it came in. */
function pageRows(data: unknown): Record<string, unknown>[] {
  const o = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const inner = o.data && typeof o.data === "object" && !Array.isArray(o.data) ? (o.data as Record<string, unknown>).data : undefined;
  const rows = [data, o.payments, o.data, inner].find(Array.isArray) as unknown[] | undefined;
  return (rows ?? []).filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object");
}

/** The most pages of one list read in one go (a stop for a list that never ends). */
const LIST_PAGES_MAX = 40;

/**
 * Every row of a Steadfast list. Steadfast hands its lists out a page at a time — the payout list OLDEST first (seen live
 * 2026-12-20: two stores' books each stopped at their 10th payout) — so every page is read, until one brings no row not
 * already seen, which also covers a list that ignores the page number. A later page that fails keeps what was read: the
 * next run picks up the rest. `first` is the first page as sent, for a caller whose list came in a shape not known here.
 */
async function steadfastList(path: string, what: string): Promise<{ rows: Record<string, unknown>[]; first: unknown }> {
  requireConfigured();
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  let first: unknown = null;
  for (let page = 1; page <= LIST_PAGES_MAX; page += 1) {
    const res = await steadfastFetch(`${env.steadfast.baseUrl}${path}${page > 1 ? `?page=${page}` : ""}`, { headers: authHeaders() });
    const { data, rawText } = await readSteadfastResponse(res);
    if (!res.ok || data === null) {
      logger.error(`[steadfast] ${what} page ${page} failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
      if (page > 1) break;
      throw AppError.badRequest(`Steadfast ${what} failed: HTTP ${res.status}`, { status: res.status, body: rawText.slice(0, 2000) });
    }
    if (page === 1) first = data;
    let added = 0;
    for (const r of pageRows(data)) {
      const id = String(r.payment_id ?? r.id ?? r.payout_id ?? "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(r);
      added += 1;
    }
    if (!added) break;
  }
  return { rows: out, first };
}

/** Owner's books §3.2: Steadfast's payouts to the merchant — every page, oldest first, as { payments: [rows as sent] };
 * parsed — defensively — by the finance side (domain/finance/courier-payouts.service.ts). A first page in a shape not
 * known here goes back as sent, for the finance side to refuse in its own words. */
export async function getSteadfastPayments(): Promise<unknown> {
  const { rows, first } = await steadfastList("/payments", "payments list");
  return rows.length ? { payments: rows } : first;
}

/** One payout with the consignments it pays (SDK: payments.get(id) → consignments[{ consignment_id, amount, … }]). */
export async function getSteadfastPayment(paymentId: string): Promise<unknown> {
  requireConfigured();
  const res = await steadfastFetch(`${env.steadfast.baseUrl}/payments/${encodeURIComponent(paymentId)}`, { headers: authHeaders() });
  const { data, rawText } = await readSteadfastResponse(res);
  if (!res.ok || data === null) {
    logger.error(`[steadfast] payment ${paymentId} failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(`Steadfast payment ${paymentId} failed: HTTP ${res.status}`, { status: res.status, body: rawText.slice(0, 2000) });
  }
  return data;
}

/** Courier costs (docs/COURIER_COSTS.md): the merchant's return requests — read only. Checked live 2026-10-21:
 * { data: [{ id, consignment_id, reason, status, created_at, updated_at, consignment: { …the parcel… } }], links, meta }.
 * Every page, as { data: [rows as sent] }; domain/shipments/courier-evidence.ts reads it defensively. */
export async function getSteadfastReturnRequests(): Promise<unknown> {
  const { rows, first } = await steadfastList("/get_return_requests", "return requests");
  return rows.length ? { data: rows } : first;
}

/** Courier bridge (docs/COURIER_BRIDGE.md) — one GET whose answer is returned as sent, read by the caller. */
async function steadfastGet(path: string, what: string): Promise<unknown> {
  requireConfigured();
  const res = await steadfastFetch(`${env.steadfast.baseUrl}${path}`, { headers: authHeaders() });
  if (res.status === 429) throw new CourierRateLimitedError(retryAfterMs(res) ?? null);
  const { data, rawText } = await readSteadfastResponse(res);
  if (!res.ok || data === null) {
    logger.error(`[steadfast] ${what} failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(`Steadfast ${what} failed: HTTP ${res.status}`, { status: res.status, body: rawText.slice(0, 2000) });
  }
  return data;
}

/** A POST that asks Steadfast to do something (a pickup, a return): Steadfast's own message is shown when it refuses. */
async function steadfastPost(path: string, body: Record<string, unknown>, what: string): Promise<unknown> {
  requireConfigured();
  const res = await steadfastFetch(`${env.steadfast.baseUrl}${path}`, { method: "POST", headers: authHeaders(), body: JSON.stringify(body) });
  if (res.status === 429) throw new CourierRateLimitedError(retryAfterMs(res) ?? null);
  const { data, rawText } = await readSteadfastResponse(res);
  if (!res.ok || data === null) {
    logger.error(`[steadfast] ${what} failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    const said = refusalWords(data);
    throw AppError.badRequest(`Steadfast refused the ${what}${said ? `: ${said.slice(0, 200)}` : ` (HTTP ${res.status})`}`, { status: res.status });
  }
  return data;
}

/** Steadfast's own reason for a refusal: its message, and the first field it names as wrong ("The address field is required."). */
function refusalWords(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const d = data as { message?: unknown; error?: unknown; errors?: unknown };
  const first = d.errors && typeof d.errors === "object" ? Object.values(d.errors as Record<string, unknown>).flat()[0] : null;
  const message = typeof d.message === "string" && d.message ? d.message : typeof d.error === "string" && d.error ? d.error : null;
  if (typeof first === "string" && first && first !== message) return message ? `${message} ${first}` : first;
  return message;
}

function retryAfterMs(res: Response): number | undefined {
  const s = Number(res.headers.get("retry-after"));
  return Number.isFinite(s) && s > 0 ? s * 1000 : undefined;
}

/** Every step of a parcel (GET /trackings_by_invoice/{invoice}): { status, tracking: [{ text, tracking_type, created_at, … }] }. */
export function getSteadfastTrackings(invoice: string): Promise<unknown> {
  return steadfastGet(`/trackings_by_invoice/${encodeURIComponent(invoice)}`, "parcel history");
}

/** Districts with their police stations (GET /police_stations) — the ids a pickup request needs. */
export function getSteadfastPoliceStations(): Promise<unknown> {
  return steadfastGet(`/police_stations`, "police station list");
}

export interface PickupRequestInput {
  address: string;
  contactNumber: string;
  policeStationId: number;
  addressId?: number | null;
  estimatedQty: number;
  note?: string | null;
}

/** POST /create_pickup_request → { message, data: { id, pickup_location, … } }. */
export function createSteadfastPickupRequest(input: PickupRequestInput): Promise<unknown> {
  return steadfastPost(
    `/create_pickup_request`,
    {
      ...(input.addressId ? { address_id: input.addressId } : {}),
      police_station_id: input.policeStationId,
      address: input.address,
      contact_number: input.contactNumber,
      note: input.note ?? "",
      estim_qty: input.estimatedQty,
    },
    "pickup request",
  );
}

/** POST /create_return_request (one of consignment_id / invoice / tracking_code, plus a reason) → { id, status: "pending", … }. */
export function createSteadfastReturnRequest(input: { consignmentId: string; reason: string }): Promise<unknown> {
  return steadfastPost(`/create_return_request`, { consignment_id: Number(input.consignmentId), reason: input.reason }, "return request");
}

export async function getSteadfastBalance(): Promise<number> {
  requireConfigured();

  const res = await steadfastFetch(`${env.steadfast.baseUrl}/get_balance`, { headers: authHeaders() });
  const { data: parsed, rawText } = await readSteadfastResponse(res);
  const data = parsed as SteadfastEnvelope<never> | null;

  if (!res.ok || !data || data.status !== 200 || typeof data.current_balance !== "number") {
    if (!data) logger.error(`[steadfast] balance check failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(
      `Steadfast balance check failed: ${data?.message ?? `HTTP ${res.status}`}`,
      data ?? { status: res.status, body: rawText.slice(0, 2000) },
    );
  }

  return data.current_balance;
}

export interface SteadfastFraudCheck {
  /** Exact delivered + cancelled when Steadfast gives the counts; else the lower bound of its volume range ("25+" -> 25). 0 = no history. */
  totalParcels: number;
  /** As reported, e.g. "2" or "25+". Null when there's no history. */
  volumeRange: string | null;
  /** 0-100, or null when there's no delivery history yet — not the same as a bad score. */
  successRate: number | null;
  cancellationRate: number | null;
  /** Steadfast's return_ratio (0-100); null when not given or no history. */
  returnRate: number | null;
  /** Exact counts (delivered_count / cancelled_count, back on the score endpoint by 2026-12); null when not given. */
  deliveredCount: number | null;
  cancelledCount: number | null;
  fraudReports: number;
  /** Steadfast marks the reports as doubtful (e.g. filed by one merchant only). */
  doubtfulReports: boolean;
  fraudCategories: FraudCategory[];
}

/** Response shape (live account, checked 2026-12-08):
 * {status: 200, phone, score, level, reasons, scoring_disabled, doubtful_reports, total_reports, delivery_ratio,
 *  cancellation_ratio, return_ratio, volume_band, volume_range, delivered_count, cancelled_count, fraud_categories}.
 * It replaced GET /fraud_check/{phone}, which since 2026-09-27 answers HTTP 200 with every count set to 0 plus a
 * `notice`. Ratios are percentages. delivered_count / cancelled_count came back by 2026-12 (they were missing from
 * 2026-09-27); older answers without them still read. fraud_categories was [] on every number checked so far: read it
 * as strings, { name|category|type|title|label, count|total|value } objects or a { name: count } map. */
interface RawSteadfastFraudScore {
  status?: number;
  message?: string;
  delivery_ratio?: number | null;
  cancellation_ratio?: number | null;
  return_ratio?: number | null;
  volume_range?: string | number | null;
  total_reports?: number | null;
  doubtful_reports?: boolean | null;
  delivered_count?: number | null;
  cancelled_count?: number | null;
  fraud_categories?: unknown;
}

const finiteOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

function parseVolumeLowerBound(range: string | null): number {
  const match = range?.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

// The score endpoint rate-limits much harder than the retired count endpoint did — an admin's bulk
// "Check score" over a page of orders gets HTTP 429 after a handful of calls. Wait and retry instead
// of failing the row: honour Retry-After when Steadfast sends it, otherwise back off 2s/4s/8s.
const FRAUD_CHECK_RETRY_DELAYS_MS = [2000, 4000, 8000];
const MAX_RETRY_AFTER_MS = 15000;

async function fetchFraudScore(url: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await steadfastFetch(url, { headers: authHeaders() });
    if (res.status !== 429 || attempt >= FRAUD_CHECK_RETRY_DELAYS_MS.length) return res;
    const retryAfterSec = Number(res.headers.get("retry-after"));
    const delay = Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? Math.min(retryAfterSec * 1000, MAX_RETRY_AFTER_MS)
      : FRAUD_CHECK_RETRY_DELAYS_MS[attempt]!;
    await res.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

export async function getSteadfastFraudCheck(phone: string): Promise<SteadfastFraudCheck> {
  requireConfigured();

  const res = await fetchFraudScore(`${env.steadfast.baseUrl}/fraud_check/score/${encodeURIComponent(phone)}`);
  if (res.status === 429) {
    throw AppError.badRequest("Steadfast is limiting fraud checks right now (HTTP 429) — try again in a minute");
  }

  const { data: parsed, rawText } = await readSteadfastResponse(res);
  const data = parsed as RawSteadfastFraudScore | null;

  if (!res.ok || !data || (data.status !== undefined && data.status !== 200) || !("delivery_ratio" in data)) {
    if (!data) logger.error(`[steadfast] fraud check failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(
      `Steadfast fraud check failed: ${data?.message ?? `HTTP ${res.status}`}`,
      data ?? { status: res.status, body: rawText.slice(0, 2000) },
    );
  }

  return parseSteadfastScore(data);
}

/** The score answer → SteadfastFraudCheck (pure; exported for tests). */
export function parseSteadfastScore(data: RawSteadfastFraudScore): SteadfastFraudCheck {
  const volumeRange = data.volume_range === null || data.volume_range === undefined ? null : String(data.volume_range);
  const delivered = finiteOrNull(data.delivered_count);
  const cancelled = finiteOrNull(data.cancelled_count);
  // Exact counts only when they say something: 0 and 0 beside a volume range is a missing count, not a new buyer.
  const exact = delivered !== null && cancelled !== null && delivered + cancelled > 0;
  const totalParcels = exact ? delivered + cancelled : parseVolumeLowerBound(volumeRange);
  const hasHistory = totalParcels > 0 && typeof data.delivery_ratio === "number";

  return {
    totalParcels: hasHistory ? totalParcels : 0,
    volumeRange: hasHistory ? volumeRange : null,
    successRate: hasHistory ? Number(data.delivery_ratio) : null,
    cancellationRate: hasHistory && typeof data.cancellation_ratio === "number" ? data.cancellation_ratio : null,
    returnRate: hasHistory && typeof data.return_ratio === "number" ? data.return_ratio : null,
    deliveredCount: hasHistory && exact ? delivered : null,
    cancelledCount: hasHistory && exact ? cancelled : null,
    fraudReports: Number(data.total_reports ?? 0),
    doubtfulReports: data.doubtful_reports === true,
    fraudCategories: parseFraudCategories(data.fraud_categories),
  };
}

/** Whether Steadfast holds a parcel for `invoice` (our orderNumber): its status, or null when it has none. Used after a
 * booking whose answer was lost (a 500 or a timeout) — Steadfast often created the parcel anyway (2026-11-11: 16 of 16).
 * Steadfast answers an unknown invoice with HTTP 401 "Unauthorized Access" (checked against the live API), so 401/404
 * mean "none"; anything else that isn't a status throws — the caller must not book again on a guess. */
export async function getSteadfastStatusByInvoice(invoice: string): Promise<string | null> {
  requireConfigured();
  const res = await steadfastFetch(`${env.steadfast.baseUrl}/status_by_invoice/${encodeURIComponent(invoice)}`, { headers: authHeaders() });
  if (res.status === 401 || res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  const { data: parsed, rawText } = await readSteadfastResponse(res);
  const data = parsed as SteadfastEnvelope<never> | null;
  if (res.ok && data?.status === 200 && data.delivery_status) return data.delivery_status;
  logger.error(`[steadfast] invoice lookup failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
  throw AppError.badRequest(`Steadfast invoice lookup failed: ${data?.message ?? `HTTP ${res.status}`}`, { status: res.status });
}

export async function getSteadfastStatusByConsignmentId(consignmentId: string): Promise<string> {
  requireConfigured();

  const res = await steadfastFetch(`${env.steadfast.baseUrl}/status_by_cid/${encodeURIComponent(consignmentId)}`, {
    headers: authHeaders(),
  });
  // Rate-limited: the caller stops its sweep (no retry loop here — the next scheduled run picks the parcel up).
  if (res.status === 429) {
    const retryAfterSec = Number(res.headers.get("retry-after"));
    await res.body?.cancel();
    throw new CourierRateLimitedError(Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : null);
  }

  const { data: parsed, rawText } = await readSteadfastResponse(res);
  const data = parsed as SteadfastEnvelope<never> | null;

  if (!res.ok || !data || data.status !== 200 || !data.delivery_status) {
    if (!data) logger.error(`[steadfast] status check failed (HTTP ${res.status}):`, { detail: rawText.slice(0, 2000) });
    throw AppError.badRequest(
      `Steadfast status check failed: ${data?.message ?? `HTTP ${res.status}`}`,
      data ?? { status: res.status, body: rawText.slice(0, 2000) },
    );
  }

  return data.delivery_status;
}
