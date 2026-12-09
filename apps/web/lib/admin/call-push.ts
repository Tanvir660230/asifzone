import { getCallPushKey, removeCallPushSubscription, saveCallPushSubscription } from "@/lib/api/phone-calls";

/**
 * Call notifications for this phone or computer (2026-12-09): when a customer rings the store line and the admin is
 * closed, the server (modules/phone-calls/ring-alerts) sends a push that public/sw.js shows as "Incoming call", then
 * "Missed call". A web app can't ring like a phone call while closed; this is the closest it can get.
 */

export type CallPushSupport = "ready" | "needs-home-screen" | "blocked" | "unsupported";

const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** What this device can do: iPhone and iPad allow notifications only from the app added to the Home Screen. */
export function callPushSupport(): CallPushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (isAppleMobile() && !isInstalled()) return "needs-home-screen";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "ready";
}

function keyBytes(base64: string): Uint8Array {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  const reg = existing ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  return reg;
}

/* The browser has one push subscription per site, shared with the storefront's offer notifications. Whether this device
 * takes call notifications is kept apart (this flag), so a shopper's opt-in never turns calls on by itself and turning
 * calls off never ends the storefront's notifications. */
const CALL_PUSH_FLAG = "callPush.on";
const flagged = () => {
  try {
    return localStorage.getItem(CALL_PUSH_FLAG) === "1";
  } catch {
    return false;
  }
};
const setFlag = (on: boolean) => {
  try {
    if (on) localStorage.setItem(CALL_PUSH_FLAG, "1");
    else localStorage.removeItem(CALL_PUSH_FLAG);
  } catch {
    /* private mode: the server row still decides */
  }
};

/** This device's subscription, when it was turned on for call notifications here. */
export async function currentCallPush(): Promise<PushSubscription | null> {
  if (callPushSupport() !== "ready" || !flagged()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Asks for permission (call from a tap) and saves this device for call notifications. */
export async function enableCallPush(): Promise<void> {
  const support = callPushSupport();
  if (support === "needs-home-screen") throw new Error("Add the admin to your Home Screen first, then turn this on from the Home Screen app.");
  if (support === "blocked") throw new Error("Notifications are blocked for this site. Allow them in the browser or phone settings.");
  if (support === "unsupported") throw new Error("This browser can't show call notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications weren't allowed, so calls can't reach this device.");
  const { pushKey } = await getCallPushKey();
  if (!pushKey) throw new Error("Push isn't set up on the server yet. Try again in a minute.");
  const key = keyBytes(pushKey);
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // Made with an older key (the keys were changed): it can no longer receive, so start again.
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await saveCallPushSubscription({ endpoint: json.endpoint, keys: json.keys });
  setFlag(true);
}

/** Stops call notifications on this device. The browser subscription stays (the storefront may use it). */
export async function disableCallPush(): Promise<void> {
  const sub = await currentCallPush();
  setFlag(false);
  if (sub) await removeCallPushSubscription(sub.endpoint).catch(() => {});
}

/** On each open: a device that is set up re-sends its subscription (browsers rotate them now and then). Quiet. */
export async function refreshCallPush(): Promise<boolean> {
  try {
    const sub = await currentCallPush();
    if (!sub || Notification.permission !== "granted") return false;
    const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
    await saveCallPushSubscription({ endpoint: json.endpoint, keys: json.keys });
    return true;
  } catch {
    return false;
  }
}
