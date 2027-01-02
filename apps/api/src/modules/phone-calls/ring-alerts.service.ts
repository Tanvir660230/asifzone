import { dialableNumber, permissionsForAdmin } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { PERMISSION_FIELDS } from "../../domain/auth/authorization";
import { captureError } from "../../lib/observability/error-capture";
import { pushToAdmins } from "./call-presence.service";
import { lookupCaller, recordServerRing } from "./phone-calls.service";
import type { Ring, RingEnd } from "./line-watcher";

/**
 * What happens when the server hears the store line ring (line-watcher.ts): staff who take calls get a notification on
 * every phone and computer they set up — unless the admin is on their screen right now, where it rings in the page —
 * and once the ring is over it is logged when no browser logged it, and the notification turns into "Missed call" or
 * "Answered".
 */

/** On screen this recently: the page rings; no notification for that admin. */
const ON_SCREEN_FRESH_MS = 90_000;
/** Browsers log their end of the ring a moment after it stops; wait for them before deciding who heard it. */
const SETTLE_MS = 4_000;
const NAME_LOOKUP_MS = 1_500;

const callsUrl = (phone: string | null) => (phone ? `/admin/orders/calls?number=${encodeURIComponent(phone)}` : "/admin/orders/calls");
const tagOf = (ring: Ring) => `call-${ring.id.slice(0, 60)}`;

/** Who gets a notification: active staff who take calls, with calls on, not looking at the admin right now. */
export async function ringRecipients(now: Date = new Date()): Promise<string[]> {
  const [admins, presence] = await Promise.all([
    prisma.adminUser.findMany({ where: { isActive: true, callPushSubscriptions: { some: {} } }, select: { id: true, ...PERMISSION_FIELDS } }),
    prisma.phoneCallPresence.findMany({ select: { adminId: true, available: true, onScreenAt: true } }),
  ]);
  const byAdmin = new Map(presence.map((p) => [p.adminId, p]));
  return admins
    .filter((a) => permissionsForAdmin(a).includes("orders.read"))
    .filter((a) => {
      const p = byAdmin.get(a.id);
      if (p && !p.available) return false;
      return !(p?.onScreenAt && now.getTime() - p.onScreenAt.getTime() < ON_SCREEN_FRESH_MS);
    })
    .map((a) => a.id);
}

async function callerName(phone: string): Promise<string | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), NAME_LOOKUP_MS));
  const lookup = lookupCaller(phone).then((c) => c.customerName, () => null);
  return Promise.race([lookup, timeout]);
}

/** Who got the ringing notification, so the end updates the same people. */
const notified = new Map<string, string[]>();

export async function onLineRing(ring: Ring): Promise<void> {
  try {
    const phone = dialableNumber(ring.from);
    const recipients = await ringRecipients();
    notified.set(ring.id, recipients);
    if (recipients.length === 0) return;
    const name = phone ? await callerName(phone) : null;
    await pushToAdmins(recipients, {
      title: `Incoming call · ${name ?? phone ?? "Unknown number"}`,
      body: name && phone ? `${phone} is calling the store. Open to see who it is and call back if you miss it.` : "Open the admin to see who it is and call back if you miss it.",
      url: callsUrl(phone),
      tag: tagOf(ring),
      kind: "call-ringing",
    });
  } catch (err) {
    captureError(err, { msg: "[ring-alerts] ring failed:" });
  }
}

export async function onLineRingEnd(ring: Ring, how: RingEnd): Promise<void> {
  // The server lost the line mid-ring: it cannot know how the ring ended, so it says nothing.
  if (how === "lost") {
    notified.delete(ring.id);
    return;
  }
  const endedAt = new Date();
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  try {
    // Two API processes overlap for a moment during a deploy and both hear the ring: the log is kept once
    // (recordServerRing), and a second notification carries the same tag, so it replaces the first on the phone.
    const result = await recordServerRing({ from: ring.from, startedAt: ring.startedAt, endedAt, answeredElsewhere: how === "answered-elsewhere" });
    const recipients = notified.get(ring.id) ?? [];
    notified.delete(ring.id);
    if (recipients.length === 0) return;
    const who = result.phone ? ((await callerName(result.phone)) ?? result.phone) : "Unknown number";
    if (result.answered) {
      await pushToAdmins(recipients, { title: `Call from ${who} was answered`, body: "Someone on the team picked it up.", url: callsUrl(result.phone), tag: tagOf(ring), kind: "call-answered", silent: true });
    } else {
      await pushToAdmins(recipients, {
        title: `Missed call · ${who}`,
        body: "Nobody picked up. Tap to see who it was and call back.",
        url: callsUrl(result.phone),
        tag: tagOf(ring),
        kind: "call-missed",
      });
    }
  } catch (err) {
    captureError(err, { msg: "[ring-alerts] ring end failed:" });
  }
}
