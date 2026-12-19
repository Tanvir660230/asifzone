/**
 * Courier bridge (docs/COURIER_BRIDGE.md): the Steadfast pushes that were logged but never used — read defensively, pure.
 * Bodies seen live on one of our stores (December 2026):
 *   return_list_accepted  { event_id, item_count, status: 3, updated_at, consignments: [{ consignment_id, invoice, tracking_id }] }
 *   return_status         { consignment_id, return_status: processing | assigned | …, tracking_message, updated_at }
 *   cancel_request        { consignment_id, cancel_request_id, reason_id, verify_status (3 = approved), note, updated_at }
 *   consignment_update    { consignment_id, changed: [cod_amount | cus_address | cus_phone | cus_name | note | …], values }
 * Anything unreadable is null, never a guess.
 */

const type = (b: Record<string, unknown>) => (typeof b.notification_type === "string" ? b.notification_type.toLowerCase() : "");
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function str(v: unknown, max = 500): string | null {
  if (typeof v === "string") return v.trim().slice(0, max) || null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}
function int(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isInteger(n) ? n : null;
}
function consignment(v: unknown): string | null {
  const s = str(v, 64);
  return s && /^\d+$/.test(s) ? s : null;
}

/** Steadfast writes "YYYY-MM-DD HH:MM:SS" in Dhaka time (UTC+6, no daylight saving) without saying so. */
export function steadfastTime(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v.trim())) return null;
  const d = new Date(`${v.trim().replace(" ", "T")}+06:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface ReturnList {
  eventKey: string | null;
  acceptedAt: Date | null;
  itemCount: number;
  parcels: Array<{ consignmentId: string; invoice: string | null; trackingCode: string | null }>;
}

export function returnListOf(payload: unknown): ReturnList | null {
  const b = obj(payload);
  if (!b || type(b) !== "return_list_accepted" || !Array.isArray(b.consignments)) return null;
  const parcels: ReturnList["parcels"] = [];
  for (const raw of b.consignments) {
    const c = obj(raw);
    const id = c && consignment(c.consignment_id);
    if (!c || !id || parcels.some((p) => p.consignmentId === id)) continue;
    parcels.push({ consignmentId: id, invoice: str(c.invoice, 120), trackingCode: str(c.tracking_id ?? c.tracking_code, 64) });
  }
  return { eventKey: str(b.event_id, 120), acceptedAt: steadfastTime(b.updated_at), itemCount: int(b.item_count) ?? parcels.length, parcels };
}

export function returnStatusOf(payload: unknown): { status: string; at: Date | null } | null {
  const b = obj(payload);
  if (!b || type(b) !== "return_status") return null;
  const status = str(b.return_status, 64)?.toLowerCase().replace(/[\s-]+/g, "_");
  return status ? { status, at: steadfastTime(b.updated_at) } : null;
}

export interface CancelRequest {
  id: string | null;
  reasonId: number | null;
  /** The rider's / hub's words, without the stray quotes Steadfast leaves around them. */
  note: string | null;
  /** Steadfast's verify_status: 3 = approved (every such parcel became cancelled); anything else = not yet. */
  verify: number | null;
  at: Date | null;
}

export function cancelRequestOf(payload: unknown): CancelRequest | null {
  const b = obj(payload);
  if (!b || type(b) !== "cancel_request") return null;
  const note = str(b.note, 1000)?.replace(/^["'\s]+|["'\s]+$/g, "") || null;
  return { id: str(b.cancel_request_id, 64), reasonId: int(b.reason_id), note, verify: int(b.verify_status), at: steadfastTime(b.updated_at) };
}

export interface ConsignmentUpdate {
  changed: string[];
  values: Record<string, unknown>;
  at: Date | null;
}

export function consignmentUpdateOf(payload: unknown): ConsignmentUpdate | null {
  const b = obj(payload);
  if (!b || type(b) !== "consignment_update" || !Array.isArray(b.changed)) return null;
  const changed = b.changed.filter((c): c is string => typeof c === "string");
  if (changed.length === 0) return null;
  return { changed, values: obj(b.values) ?? {}, at: steadfastTime(b.updated_at) };
}

/** What the panel must show after a "tell the courier" change (Order.courierUpdateExpect). */
export interface CourierExpectation {
  cod?: number;
  phone?: string;
  address?: true;
  name?: true;
  note?: true;
  /** Part of the change can't be seen in a push (alternative phone, what is in the parcel): never cleared by itself. */
  manual?: true;
  /** When it was asked for (ISO): an edit stamped earlier is not the answer. */
  at: string;
}
export type ExpectationPart = "cod" | "phone" | "address" | "name" | "note";

const digits11 = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\D/g, "").slice(-11) : "");
const amount = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN);

/** Which parts of the expectation a panel edit satisfies, and what is still to be done (null = all done). Pure. */
export function expectationAfter(expectation: CourierExpectation, update: ConsignmentUpdate): { met: ExpectationPart[]; remaining: CourierExpectation | null } {
  const asked = Date.parse(expectation.at);
  if (update.at && Number.isFinite(asked) && update.at.getTime() < asked) return { met: [], remaining: expectation };
  const has = (k: string) => update.changed.includes(k);
  const met: ExpectationPart[] = [];
  if (expectation.cod !== undefined && has("cod_amount") && Math.abs(amount(update.values.cod_amount) - expectation.cod) < 0.005) met.push("cod");
  if (expectation.phone !== undefined && has("cus_phone") && digits11(update.values.cus_phone) === digits11(expectation.phone)) met.push("phone");
  if (expectation.address && has("cus_address")) met.push("address");
  if (expectation.name && has("cus_name")) met.push("name");
  if (expectation.note && has("note")) met.push("note");
  const remaining: CourierExpectation = { ...expectation };
  for (const m of met) delete remaining[m];
  const left = (["cod", "phone", "address", "name", "note"] as const).some((k) => remaining[k] !== undefined);
  return { met, remaining: left || remaining.manual ? remaining : null };
}
