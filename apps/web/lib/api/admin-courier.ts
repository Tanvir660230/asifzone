import type { CourierCodChangeInput } from "@clothing-brand/shared";
import { apiFetch } from "../api-client";

/** Courier bridge (docs/COURIER_BRIDGE.md) — the Courier desk and its asks. Shapes mirror apps/api courier-desk.service.ts. */

export interface DeskOrder {
  id: string;
  orderNumber: string;
  status: string;
  customerName: string;
  customerPhone: string;
  total: number;
  consignmentId: string | null;
  trackingLink: string | null;
  courierStatus: string | null;
  codBooked: number | null;
  codNow: number | null;
  codSource: string | null;
  codAt: string | null;
  updateNote: string | null;
  updateAt: string | null;
  waitingFor: Array<"cod" | "phone" | "address" | "name" | "note"> | null;
  cancelNote: string | null;
  cancelApproved: boolean;
  cancelAt: string | null;
  returnStatus: string | null;
  returnStatusAt: string | null;
  since: string | null;
}

export interface DeskHandover {
  id: string;
  acceptedAt: string;
  itemCount: number;
  scanned: number;
  resolved: number;
  missing: Array<{ id: string; consignmentId: string; invoice: string | null; orderId: string | null; orderNumber: string | null; customerName: string | null; status: string | null }>;
}

export interface CourierDesk {
  connected: boolean;
  webhookAlive: boolean;
  panel: { approvals: DeskOrder[]; cancelRequests: DeskOrder[]; tellCourier: DeskOrder[]; codCutOnTheWay: DeskOrder[] };
  returns: { coming: DeskOrder[]; handovers: DeskHandover[]; missingCount: number };
  money: {
    balance: number | null;
    payouts: Array<{ id: string; amount: number | null; net: number | null; status: string | null; createdAt: string | null; paidAt: string | null }>;
    lastPayoutRequestAt: string | null;
    error: string | null;
  };
  pickups: { configured: boolean; address: string | null; stationName: string | null; phone: string | null; addressId: number | null; recent: Array<{ at: string; location: string | null; quantity: number | null }>; auto: { on: boolean; time: number; days: number[]; minParcels: number } };
}

export interface TrackingStep {
  at: string | null;
  text: string;
  by: string | null;
}

export const getCourierDesk = ({ signal }: { signal?: AbortSignal } = {}) => apiFetch<CourierDesk>("/api/courier/desk", { signal });

export const getParcelHistory = (orderId: string, opts: { fresh?: boolean; signal?: AbortSignal } = {}) =>
  apiFetch<{ steps: TrackingStep[]; fetchedAt: string }>(`/api/courier/orders/${orderId}/history${opts.fresh ? "?fresh=1" : ""}`, { signal: opts.signal });

export const requestCodChange = (orderId: string, body: CourierCodChangeInput) =>
  apiFetch<{ orderId: string; amount: number }>(`/api/courier/orders/${orderId}/cod-change`, { method: "POST", body });

export const requestCourierReturn = (orderId: string, reason: string) =>
  apiFetch<{ requestId: string | null }>(`/api/courier/orders/${orderId}/return-request`, { method: "POST", body: { reason } });

export const requestPickup = (body: { quantity: number; note?: string | null }) =>
  apiFetch<{ requestId: string | null; location: string }>("/api/courier/pickup", { method: "POST", body });

export const savePickupSettings = (body: { address: string; phone: string; stationId: number; stationName: string; addressId?: number | null }) =>
  apiFetch<unknown>("/api/courier/pickup-settings", { method: "PUT", body });

export const getPoliceStations = ({ signal }: { signal?: AbortSignal } = {}) =>
  apiFetch<{ districts: Array<{ district: string; stations: Array<{ id: number; name: string }> }> }>("/api/courier/police-stations", { signal });

export const resolveHandoverParcel = (parcelId: string, note: string) =>
  apiFetch<unknown>(`/api/courier/handover-parcels/${parcelId}/resolve`, { method: "POST", body: { note } });

/** The Steadfast merchant panel's page for one parcel (checked live 2026-11-18: /business/consignment/<id>). */
export const steadfastPanelUrl = (consignmentId: string | null | undefined) =>
  consignmentId ? `https://steadfast.com.bd/business/consignment/${encodeURIComponent(consignmentId)}` : "https://steadfast.com.bd/business";

/** The panel's payments page, where a payout is requested (Steadfast's terms: payouts are requested in the panel only). */
export const STEADFAST_PANEL_PAYMENTS_URL = "https://steadfast.com.bd/business/payments";

/** Steadfast's return progress words, said plainly. */
export function returnStatusLabel(s: string | null | undefined): string | null {
  if (!s) return null;
  const map: Record<string, string> = {
    processing: "Return started at the hub",
    assigned: "With a rider, on its way back",
    rider_assigned: "With a rider, on its way back",
    received: "Steadfast says it was handed back",
    returned: "Steadfast says it was handed back",
    delivered: "Steadfast says it was handed back",
  };
  return map[s] ?? s.replace(/_/g, " ");
}

/** "Tell the courier" (Order.courierUpdateExpect): the parts the panel must still show, in words — null when a person ticks it. */
export function courierWaitingFor(order: { courierUpdateExpect?: { cod?: number; phone?: string; address?: true; name?: true; note?: true; manual?: true } | null }): string | null {
  const e = order.courierUpdateExpect;
  if (!e || e.manual) return null;
  const parts = [
    e.cod !== undefined ? `COD (${e.cod})` : null,
    e.phone !== undefined ? `phone (${e.phone})` : null,
    e.address ? "address" : null,
    e.name ? "name" : null,
    e.note ? "note" : null,
  ].filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(", ") : null;
}
