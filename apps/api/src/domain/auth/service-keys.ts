import { randomBytes } from "node:crypto";
import type { Request } from "express";
import type { Permission } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { hashToken } from "../../lib/token-hash";
import { resolveAdminIdentity, type AdminIdentity } from "./authorization";

/**
 * Service keys (the Tahafi chat app, 2026-11-15). A trusted desktop program sends the chat orders the owner confirmed
 * and reads their status back. It cannot hold a staff session (15-minute cookies + CSRF), so an OWNER creates a long
 * random key in Settings → Integrations and pastes it into the program once.
 *
 * - A key is only accepted as `Authorization: Bearer azk_…` on a request WITHOUT a session cookie (a browser
 *   request always goes the cookie + CSRF way). Bearer requests carry no ambient credentials, so CSRF does not apply.
 * - It opens only the routes below, and cancelling an order the courier does not have yet (keyMayCancel); every other
 *   route answers 403 before anything runs.
 * - It acts as the admin who created it, never with more than orders.read / orders.manage / orders.adjust_price (a chat
 *   order is often at the price agreed in the chat: free delivery or a lower total) / orders.cancel (only the cancel
 *   above), and stops working when that admin is deactivated or the key is revoked.
 * - Only sha256(key) is stored; the key is shown once.
 */
export const SERVICE_KEY_PREFIX = "azk_";

/** "METHOD /full/path" a key may call. Nothing else. */
export const SERVICE_KEY_ROUTES = new Set(["POST /api/orders/admin", "POST /api/orders/bulk/get", "POST /api/orders/bulk/by-phone", "POST /api/orders/bulk/courier-score"]);
/**
 * Cancel, and nothing else, of an order the courier does not have yet (the Tahafi chat app, 2026-12-14: the owner cancelled
 * a chat order in the app and it stayed CONFIRMED on the website, where a courier could still take it). Only
 * `PATCH /api/orders/:id/status` with `status: "CANCELLED"`, for an order that is PENDING / CONFIRMED / PROCESSING and has
 * no courier consignment; the route's own rules (a cancellation reason, the status flow, stock) still apply.
 *
 * And only when the request says on purpose that the customer cancelled (header `X-Cancel-Intent: customer-cancelled`).
 * Owner, 2026-12-18: a cancel in the app does not always mean the customer backed out. The owner also cancels a chat
 * order there once it is on the website, to clear the app's list. 3 of the 49 orders cancelled in the app after being
 * sent were in fact DELIVERED (ORD-20261214-8UGHF1). An app that cancels by itself on every cancel therefore gets a
 * 403, as before; only the app's own "customer cancelled, cancel on the website too" press sends the header.
 */
export const CANCEL_INTENT_HEADER = "x-cancel-intent";
export const CUSTOMER_CANCELLED = "customer-cancelled";
const KEY_CANCEL_ROUTE = /^PATCH \/api\/orders\/([A-Za-z0-9_-]{8,40})\/status$/;
const KEY_CANCELLABLE = new Set(["PENDING", "CONFIRMED", "PROCESSING"]);

async function keyMayCancel(req: Request, route: string): Promise<boolean> {
  const m = KEY_CANCEL_ROUTE.exec(route);
  if (!m || (req.body as { status?: unknown } | null)?.status !== "CANCELLED") return false;
  if (req.get(CANCEL_INTENT_HEADER) !== CUSTOMER_CANCELLED) return false;
  const order = await prisma.order.findUnique({ where: { id: m[1]! }, select: { status: true, courierConsignmentId: true } });
  return !!order && KEY_CANCELLABLE.has(order.status) && !order.courierConsignmentId;
}

// orders.cancel only ever reaches the one cancel above (every other route is closed to a key).
const KEY_PERMISSIONS: readonly Permission[] = ["orders.read", "orders.manage", "orders.adjust_price", "orders.cancel"];

/** At most this many requests per key per minute (a chat shop sends a handful; a leaked key cannot flood). */
const PER_MINUTE = 60;
const usage = new Map<string, { minute: number; count: number }>();

export function generateServiceKey(): { key: string; prefix: string; keyHash: string } {
  const key = `${SERVICE_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, 12), keyHash: hashToken(key) };
}

export function bearerServiceKey(req: Request): string | null {
  const header = req.get("authorization");
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m ? m[1]! : null;
}

/**
 * The identity behind a bearer key, for requireAdmin. Throws 401 for an unknown / revoked key or an inactive admin,
 * 403 for a route the key may not use, 429 when the key is over its rate.
 */
export async function authenticateServiceKey(req: Request, key: string): Promise<AdminIdentity & { viaKey: string }> {
  if (!key.startsWith(SERVICE_KEY_PREFIX) || key.length < 40) throw AppError.unauthorized("Login required");
  const row = await prisma.serviceKey.findUnique({ where: { keyHash: hashToken(key) }, select: { id: true, prefix: true, adminId: true, revokedAt: true, lastUsedAt: true } });
  if (!row || row.revokedAt) throw AppError.unauthorized("Login required");
  const identity = await resolveAdminIdentity(row.adminId);
  if (!identity) throw AppError.unauthorized("Login required");

  // The route check comes after the key check, so an unknown key learns nothing about which routes exist.
  const route = `${req.method} ${req.baseUrl}${req.path}`.replace(/\/+$/, "");
  if (!SERVICE_KEY_ROUTES.has(route) && !(await keyMayCancel(req, route))) throw AppError.forbidden();

  const minute = Math.floor(Date.now() / 60_000);
  const u = usage.get(row.id);
  if (u && u.minute === minute && u.count >= PER_MINUTE) throw new AppError(429, "Too many requests for this key, try again in a minute");
  usage.set(row.id, { minute, count: u && u.minute === minute ? u.count + 1 : 1 });

  // Last use, at most once a minute per key (no write on every request).
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    void prisma.serviceKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return { ...identity, permissions: identity.permissions.filter((p) => KEY_PERMISSIONS.includes(p)), viaKey: row.prefix };
}

export async function createServiceKey(name: string, adminId: string) {
  const { key, prefix, keyHash } = generateServiceKey();
  const serviceKey = await prisma.serviceKey.create({ data: { name, keyHash, prefix, adminId }, select: { id: true, name: true, prefix: true, createdAt: true } });
  return { key, serviceKey };
}

export function listServiceKeys() {
  return prisma.serviceKey.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, prefix: true, createdAt: true, lastUsedAt: true, revokedAt: true, admin: { select: { name: true } } },
  });
}

export async function revokeServiceKey(id: string) {
  const row = await prisma.serviceKey.findUnique({ where: { id }, select: { id: true, revokedAt: true } });
  if (!row) throw AppError.notFound("Key not found");
  if (row.revokedAt) return row;
  return prisma.serviceKey.update({ where: { id }, data: { revokedAt: new Date() }, select: { id: true, revokedAt: true } });
}
