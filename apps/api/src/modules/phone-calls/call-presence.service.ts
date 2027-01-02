import type { CallPushSubscriptionInput, PhoneCallHeartbeatInput, PhoneCallPresenceView } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { permissionsForAdmin } from "@clothing-brand/shared";
import { PERMISSION_FIELDS } from "../../domain/auth/authorization";
import { AppError } from "../../lib/app-error";
import { captureError } from "../../lib/observability/error-capture";
import { getProviders, pushPublicKey } from "../../providers/registry";
import { generateWebPushKeys } from "../settings/integrations.service";
import { lineWatchStatus } from "./line-watch.runner";

/**
 * Taking calls (2026-12-09): calls on/off per admin, which browsers have the line right now (a heartbeat while the line
 * is registered), and the phones and computers rung by notification when the admin is closed (ring-alerts.service.ts).
 */

/** A browser that hasn't sent its heartbeat (every minute) for this long no longer has the line. */
export const PRESENCE_FRESH_MS = 2.5 * 60_000;

export async function isAvailable(adminId: string): Promise<boolean> {
  const row = await prisma.phoneCallPresence.findUnique({ where: { adminId }, select: { available: true } });
  return row?.available ?? true;
}

export async function setAvailability(adminId: string, available: boolean): Promise<void> {
  await prisma.phoneCallPresence.upsert({ where: { adminId }, create: { adminId, available }, update: { available } });
}

export async function recordHeartbeat(adminId: string, input: PhoneCallHeartbeatInput, now: Date = new Date()): Promise<void> {
  // A hidden or locked page can't ring: from that beat on, this admin's phones get the notification again.
  if (!input.registered) {
    await prisma.phoneCallPresence.updateMany({ where: { adminId }, data: { onScreenAt: null } });
    return;
  }
  const data = { seenAt: now, onScreenAt: input.onScreen ? now : null };
  await prisma.phoneCallPresence.upsert({ where: { adminId }, create: { adminId, ...data }, update: data });
}

/** Admins who may take calls (orders.read), active. */
async function callTakers() {
  const admins = await prisma.adminUser.findMany({ where: { isActive: true }, select: { id: true, name: true, ...PERMISSION_FIELDS }, orderBy: { name: "asc" } });
  return admins.filter((a) => permissionsForAdmin(a).includes("orders.read"));
}

export async function presenceView(adminId: string, now: Date = new Date()): Promise<PhoneCallPresenceView> {
  const [takers, rows, devices] = await Promise.all([
    callTakers(),
    prisma.phoneCallPresence.findMany(),
    prisma.adminPushSubscription.groupBy({ by: ["adminId"], _count: { _all: true } }),
  ]);
  const byAdmin = new Map(rows.map((r) => [r.adminId, r]));
  const deviceCount = new Map(devices.map((d) => [d.adminId, d._count._all]));
  const fresh = (d: Date | null | undefined) => Boolean(d && now.getTime() - d.getTime() < PRESENCE_FRESH_MS);
  const line = lineWatchStatus();
  return {
    me: { available: byAdmin.get(adminId)?.available ?? true },
    line,
    pushKey: pushPublicKey(),
    team: takers.map((a) => ({
      adminId: a.id,
      name: a.name,
      available: byAdmin.get(a.id)?.available ?? true,
      online: fresh(byAdmin.get(a.id)?.seenAt),
      devices: deviceCount.get(a.id) ?? 0,
    })),
  };
}

/** The store's push keys, made once on first use. Two first-time callers at once share one generation: a second pair
 * would replace the first and every device subscribed with it would stop getting pushes. */
let generatingKeys: Promise<unknown> | null = null;
async function ensurePushKeys(adminId: string): Promise<string> {
  if (!pushPublicKey()) {
    generatingKeys ??= generateWebPushKeys(adminId).finally(() => {
      generatingKeys = null;
    });
    await generatingKeys;
  }
  return pushPublicKey();
}

/** This device rings for this admin's calls. The first device ever sets up the store's push keys. */
export async function subscribeCallPush(adminId: string, input: CallPushSubscriptionInput, userAgent: string | undefined): Promise<{ pushKey: string }> {
  await ensurePushKeys(adminId);
  const data = { adminId, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null };
  await prisma.adminPushSubscription.upsert({ where: { endpoint: input.endpoint }, create: { endpoint: input.endpoint, ...data }, update: data });
  return { pushKey: pushPublicKey() };
}

export async function unsubscribeCallPush(adminId: string, endpoint: string): Promise<void> {
  await prisma.adminPushSubscription.deleteMany({ where: { adminId, endpoint } });
}

/** The VAPID public key for a browser about to subscribe, made on first use. */
export function callPushKey(adminId: string): Promise<string> {
  return ensurePushKeys(adminId);
}

/** A push service says the subscription is gone (the app was removed, permission withdrawn: 404/410) or was made with
 * other keys (403: it can never be reached with these): forget it — the device subscribes again on its next visit. */
function isGone(err: unknown): boolean {
  const code = (err as { statusCode?: number } | null)?.statusCode;
  return code === 403 || code === 404 || code === 410;
}

export interface CallPushMessage {
  title: string;
  body: string;
  url: string;
  /** One notification per ring: a later message with the same tag replaces it (ringing → missed). */
  tag: string;
  kind: "call-ringing" | "call-missed" | "call-answered" | "call-test" | "report";
  /** Replace without sound or vibration (the ring was answered). */
  silent?: boolean;
}

/** Sends to each device of these admins; dead subscriptions are removed. Returns how many devices it reached. */
export async function pushToAdmins(adminIds: string[], message: CallPushMessage): Promise<number> {
  if (adminIds.length === 0) return 0;
  const subs = await prisma.adminPushSubscription.findMany({ where: { adminId: { in: adminIds } } });
  let reached = 0;
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await getProviders().push.send({
          subscription: sub,
          title: message.title,
          body: message.body,
          url: message.url,
          data: { kind: message.kind, tag: message.tag, silent: Boolean(message.silent) },
          ttlSeconds: message.kind === "call-ringing" ? 45 : 6 * 3600,
          urgency: message.kind === "call-answered" || message.kind === "report" ? "normal" : "high",
        });
        reached += 1;
        await prisma.adminPushSubscription.update({ where: { id: sub.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
      } catch (err) {
        if (isGone(err)) await prisma.adminPushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
        else captureError(err, { msg: "[call-push] send failed:" });
      }
    }),
  );
  return reached;
}

/** "Test" from the phone menu: rings every device of this admin. */
export async function sendTestCallPush(adminId: string): Promise<{ devices: number }> {
  const count = await prisma.adminPushSubscription.count({ where: { adminId } });
  if (count === 0) throw AppError.badRequest("This account has no phone or computer set up for call notifications yet.");
  const devices = await pushToAdmins([adminId], {
    title: "Call notifications work",
    body: "A customer ringing the store line will show like this, even with the admin closed.",
    url: "/admin/orders/calls",
    tag: "call-test",
    kind: "call-test",
  });
  return { devices };
}
