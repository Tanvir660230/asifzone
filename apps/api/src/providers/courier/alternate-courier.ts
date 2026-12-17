/**
 * Pathao and RedX — couriers beside Steadfast (ERP redesign 2026-12-17, docs/ERP_REDESIGN_BLUEPRINT_2026-12-17.md §2.5).
 *
 * Steadfast stays the store's main courier (payouts, returns, COD matching all read it). These two can book one parcel at
 * a time from an order, and keep its status in step. The order says which one holds the parcel in its `carrier` column
 * ("Pathao" / "RedX"; anything else is Steadfast).
 *
 * Neither courier publishes a full response reference (only community SDKs and a thin merchant sketch were found), so every
 * answer is read defensively and both start in their sandbox: the owner switches to Live after one sandbox parcel books
 * and syncs. Statuses are translated to the words the rest of the system already uses for Steadfast.
 */
import { integrationSetting } from "../../config/integration-overrides";
import { AppError } from "../../lib/app-error";
import { CourierOutcomeUnknownError } from "../errors";

export type AlternateCourierId = "pathao" | "redx";
export const ALTERNATE_COURIERS: Readonly<Record<AlternateCourierId, { name: string }>> = { pathao: { name: "Pathao" }, redx: { name: "RedX" } };

/** The order's `carrier` value → which alternate courier holds it, or null for Steadfast (or nothing). */
export function alternateCourierOf(carrier: string | null | undefined): AlternateCourierId | null {
  const c = (carrier ?? "").toLowerCase();
  return c === "pathao" ? "pathao" : c === "redx" ? "redx" : null;
}

// ── Statuses ─────────────────────────────────────────────────────────────────────────────────────

/** Steadfast's words, which order and stock logic already understands. */
export type CourierStatusWord = "pending" | "delivered" | "partial_delivered" | "cancelled" | "hold" | "unknown";

const PATHAO: Record<string, CourierStatusWord> = {
  pending: "pending",
  pickup_requested: "pending",
  assigned_for_pickup: "pending",
  picked: "pending",
  at_the_sorting_hub: "pending",
  in_transit: "pending",
  received_at_last_mile_hub: "pending",
  assigned_for_delivery: "pending",
  delivered: "delivered",
  partial_delivery: "partial_delivered",
  return: "cancelled",
  paid_return: "cancelled",
  pickup_cancelled: "cancelled",
  delivery_failed: "hold",
  pickup_failed: "hold",
  on_hold: "hold",
};

const REDX: Record<string, CourierStatusWord> = {
  "pickup-pending": "pending",
  "pickup-in-progress": "pending",
  "ready-for-delivery": "pending",
  "delivery-in-progress": "pending",
  "agent-area-change": "pending",
  delivered: "delivered",
  "partial-delivery": "partial_delivered",
  "agent-returning": "cancelled",
  returned: "cancelled",
  cancelled: "cancelled",
  "agent-hold": "hold",
};

export function pathaoStatusToCourierStatus(status: string | null | undefined): CourierStatusWord {
  return PATHAO[(status ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_")] ?? "unknown";
}

export function redxStatusToCourierStatus(status: string | null | undefined): CourierStatusWord {
  return REDX[(status ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-")] ?? "unknown";
}

// ── Areas ────────────────────────────────────────────────────────────────────────────────────────

export interface CourierArea {
  id: number;
  name: string;
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9ঀ-৿]+/g, "");

/** The courier's areas that fit the order's thana (exact name first, then names containing it), else its district. */
export function matchAreas<T extends CourierArea>(areas: readonly T[], place: { thana?: string | null; district?: string | null }): T[] {
  for (const want of [norm(place.thana), norm(place.district)]) {
    if (!want) continue;
    const exact = areas.filter((a) => norm(a.name) === want);
    const contains = areas.filter((a) => norm(a.name) !== want && (norm(a.name).includes(want) || (norm(a.name).length > 3 && want.includes(norm(a.name)))));
    const hits = [...exact, ...contains.sort((a, b) => a.name.length - b.name.length)];
    if (hits.length) return hits;
  }
  return [];
}

// ── HTTP ─────────────────────────────────────────────────────────────────────────────────────────

const TIMEOUT_MS = 15_000;

async function call<T>(courier: string, url: string, init: RequestInit & { creating?: boolean }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { Accept: "application/json", "Content-Type": "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    // No answer to a booking: the parcel may exist. The booking claim stays held until someone checks the courier's panel.
    if (init.creating) throw new CourierOutcomeUnknownError(`${courier} did not answer — check its panel before booking again`);
    throw AppError.badRequest(`${courier} could not be reached: ${(err as Error).message}`);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    if (init.creating && res.status >= 500) throw new CourierOutcomeUnknownError(`${courier} answered ${res.status} — check its panel before booking again`);
    const b = body as { message?: string; errors?: unknown } | null;
    const detail = b?.errors ? ` (${JSON.stringify(b.errors).slice(0, 200)})` : "";
    throw AppError.badRequest(`${courier}: ${b?.message ?? `HTTP ${res.status}`}${detail}`);
  }
  return body as T;
}

// ── Pathao ───────────────────────────────────────────────────────────────────────────────────────

export const pathaoConfig = {
  get clientId() { return integrationSetting("PATHAO_CLIENT_ID"); },
  get clientSecret() { return integrationSetting("PATHAO_CLIENT_SECRET"); },
  get username() { return integrationSetting("PATHAO_USERNAME"); },
  get password() { return integrationSetting("PATHAO_PASSWORD"); },
  get storeId() { return integrationSetting("PATHAO_STORE_ID"); },
  get live() { return integrationSetting("PATHAO_LIVE") === "true"; },
  get baseUrl() { return this.live ? "https://api-hermes.pathao.com" : "https://courier-api-sandbox.pathao.com"; },
  get configured() { return Boolean(this.clientId && this.clientSecret && this.username && this.password && this.storeId); },
};

let pathaoToken: { value: string; refresh: string | null; expiresAt: number; key: string } | null = null;

async function pathaoAuth(): Promise<string> {
  if (!pathaoConfig.configured) throw AppError.badRequest("Pathao is not set up — add its keys in Settings › Integrations");
  const key = `${pathaoConfig.baseUrl}|${pathaoConfig.clientId}|${pathaoConfig.username}`;
  if (pathaoToken && pathaoToken.key === key && pathaoToken.expiresAt > Date.now() + 60_000) return pathaoToken.value;
  const base = { client_id: pathaoConfig.clientId, client_secret: pathaoConfig.clientSecret };
  const body =
    pathaoToken?.key === key && pathaoToken.refresh
      ? { ...base, grant_type: "refresh_token", refresh_token: pathaoToken.refresh }
      : { ...base, grant_type: "password", username: pathaoConfig.username, password: pathaoConfig.password };
  const r = await call<{ access_token?: string; refresh_token?: string; expires_in?: number }>("Pathao", `${pathaoConfig.baseUrl}/aladdin/api/v1/issue-token`, { method: "POST", body: JSON.stringify(body) }).catch(async (err) => {
    // A refused refresh: start again with the password once.
    if (body.grant_type !== "refresh_token") throw err;
    pathaoToken = null;
    return call<{ access_token?: string; refresh_token?: string; expires_in?: number }>("Pathao", `${pathaoConfig.baseUrl}/aladdin/api/v1/issue-token`, {
      method: "POST",
      body: JSON.stringify({ ...base, grant_type: "password", username: pathaoConfig.username, password: pathaoConfig.password }),
    });
  });
  if (!r?.access_token) throw AppError.badRequest("Pathao did not give an access token — check the keys in Settings › Integrations");
  pathaoToken = { value: r.access_token, refresh: r.refresh_token ?? null, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000, key };
  return r.access_token;
}

async function pathao<T>(path: string, init: RequestInit & { creating?: boolean } = {}): Promise<T> {
  const token = await pathaoAuth();
  return call<T>("Pathao", `${pathaoConfig.baseUrl}/aladdin/api/v1${path}`, { ...init, headers: { Authorization: `Bearer ${token}` } });
}

/** Pathao answers lists as `data.data` (sometimes `data`); ids and names under `<kind>_id` / `<kind>_name`. */
function pathaoList(body: unknown, kind: "city" | "zone" | "area"): CourierArea[] {
  const d = (body as { data?: unknown })?.data as { data?: unknown } | unknown[] | undefined;
  const rows = (Array.isArray(d) ? d : Array.isArray((d as { data?: unknown })?.data) ? (d as { data: unknown[] }).data : []) as Array<Record<string, unknown>>;
  return rows
    .map((r) => ({ id: Number(r[`${kind}_id`] ?? r.id), name: String(r[`${kind}_name`] ?? r.name ?? "") }))
    .filter((a) => Number.isFinite(a.id) && a.name);
}

export const pathaoAreas = {
  cities: async () => pathaoList(await pathao("/countries/1/city-list"), "city"),
  zones: async (cityId: number) => pathaoList(await pathao(`/cities/${cityId}/zone-list`), "zone"),
  areas: async (zoneId: number) => pathaoList(await pathao(`/zones/${zoneId}/area-list`), "area"),
};

// ── RedX ─────────────────────────────────────────────────────────────────────────────────────────

export const redxConfig = {
  get token() { return integrationSetting("REDX_API_TOKEN"); },
  get pickupStoreId() { return integrationSetting("REDX_PICKUP_STORE_ID"); },
  get live() { return integrationSetting("REDX_LIVE") === "true"; },
  get baseUrl() { return this.live ? "https://openapi.redx.com.bd/v1.0.0-beta" : "https://sandbox.redx.com.bd/v1.0.0-beta"; },
  get configured() { return Boolean(this.token); },
};

async function redx<T>(path: string, init: RequestInit & { creating?: boolean } = {}): Promise<T> {
  if (!redxConfig.configured) throw AppError.badRequest("RedX is not set up — add its key in Settings › Integrations");
  return call<T>("RedX", `${redxConfig.baseUrl}${path}`, { ...init, headers: { "API-ACCESS-TOKEN": `Bearer ${redxConfig.token}` } });
}

export async function redxAreas(): Promise<CourierArea[]> {
  const body = await redx<{ areas?: Array<Record<string, unknown>> }>("/areas");
  return (body?.areas ?? []).map((a) => ({ id: Number(a.id), name: String(a.name ?? "") })).filter((a) => Number.isFinite(a.id) && a.name);
}

// ── Booking and status, one shape for both ───────────────────────────────────────────────────────

export interface AlternateBookingInput {
  invoice: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmount: number;
  note?: string;
  /** Pathao: city + zone (+ area); RedX: area (+ its name). Picked by staff from the courier's own lists. */
  place: { cityId?: number; zoneId?: number; areaId?: number; areaName?: string };
}

export interface AlternateBooking {
  consignmentId: string;
  trackingCode: string;
  trackingLink: string;
  status: CourierStatusWord;
}

export async function bookAlternate(courier: AlternateCourierId, input: AlternateBookingInput): Promise<AlternateBooking> {
  if (courier === "pathao") {
    if (!input.place.cityId || !input.place.zoneId) throw AppError.badRequest("Pick the Pathao city and zone for this address");
    const r = await pathao<{ data?: Record<string, unknown> }>("/orders", {
      method: "POST",
      creating: true,
      body: JSON.stringify({
        store_id: Number(pathaoConfig.storeId),
        merchant_order_id: input.invoice,
        recipient_name: input.recipientName,
        recipient_phone: input.recipientPhone,
        recipient_address: input.recipientAddress,
        recipient_city: input.place.cityId,
        recipient_zone: input.place.zoneId,
        ...(input.place.areaId ? { recipient_area: input.place.areaId } : {}),
        delivery_type: 48, // normal delivery
        item_type: 2, // parcel
        item_quantity: 1,
        item_weight: 0.5,
        amount_to_collect: Math.round(input.codAmount),
        ...(input.note ? { special_instruction: input.note.slice(0, 250) } : {}),
      }),
    });
    const id = r?.data?.consignment_id;
    if (!id) throw new CourierOutcomeUnknownError("Pathao answered without a consignment id — check its panel before booking again");
    return { consignmentId: String(id), trackingCode: String(id), trackingLink: `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(String(id))}`, status: pathaoStatusToCourierStatus(String(r.data?.order_status ?? "Pending")) };
  }
  if (!input.place.areaId) throw AppError.badRequest("Pick the RedX delivery area for this address");
  const r = await redx<{ tracking_id?: string }>("/parcel", {
    method: "POST",
    creating: true,
    body: JSON.stringify({
      customer_name: input.recipientName,
      customer_phone: input.recipientPhone,
      delivery_area: input.place.areaName ?? "",
      delivery_area_id: input.place.areaId,
      customer_address: input.recipientAddress,
      merchant_invoice_id: input.invoice,
      cash_collection_amount: String(Math.round(input.codAmount)),
      parcel_weight: 500,
      value: Math.round(input.codAmount),
      ...(redxConfig.pickupStoreId ? { pickup_store_id: Number(redxConfig.pickupStoreId) } : {}),
      ...(input.note ? { instruction: input.note.slice(0, 250) } : {}),
    }),
  });
  if (!r?.tracking_id) throw new CourierOutcomeUnknownError("RedX answered without a tracking id — check its panel before booking again");
  return { consignmentId: r.tracking_id, trackingCode: r.tracking_id, trackingLink: `https://redx.com.bd/track-parcel/?trackingId=${encodeURIComponent(r.tracking_id)}`, status: "pending" };
}

/** The parcel's status in Steadfast's words. */
export async function alternateStatus(courier: AlternateCourierId, consignmentId: string): Promise<CourierStatusWord> {
  if (courier === "pathao") {
    const r = await pathao<{ data?: { order_status?: string } }>(`/orders/${encodeURIComponent(consignmentId)}/info`);
    return pathaoStatusToCourierStatus(r?.data?.order_status);
  }
  const r = await redx<{ parcel?: { status?: string } }>(`/parcel/info/${encodeURIComponent(consignmentId)}`);
  return redxStatusToCourierStatus(r?.parcel?.status);
}

export function alternateConfigured(courier: AlternateCourierId): boolean {
  return courier === "pathao" ? pathaoConfig.configured : redxConfig.configured;
}
