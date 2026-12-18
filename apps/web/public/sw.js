// The storefront's service worker: push notifications, and an offline page for when a page can't be reached.
// Deliberately caches nothing else: every page, price and stock level always comes from the network.

const OFFLINE_CACHE = "offline-v1";
const OFFLINE_URL = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== OFFLINE_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Page loads only: straight to the network; the offline page only when the network itself fails (not on an error page).
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE });
      return cached || Response.error();
    }),
  );
});

// Store Console call notifications (modules/phone-calls/ring-alerts): one per ring, tagged, so "Incoming call" turns into
// "Missed call" or "Answered" in place. A ring buzzes long and stays until tapped; the answered update is silent.
const CALL_VIBRATE = [400, 200, 400, 200, 400, 200, 400];

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "New notification";
  const options = { body: payload.body || "", data: { url: payload.url || "/" } };
  const kind = typeof payload.kind === "string" ? payload.kind : "";
  if (kind.startsWith("call-")) {
    options.tag = payload.tag || "call";
    options.icon = "/icon.png";
    options.badge = "/icon.png";
    options.renotify = !payload.silent;
    options.silent = Boolean(payload.silent);
    if (kind === "call-ringing") {
      options.requireInteraction = true;
      options.vibrate = CALL_VIBRATE;
    } else if (!payload.silent) {
      options.vibrate = [200, 100, 200];
    }
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

// Storefront notifications open their link in a new window, as before. Call notifications bring the admin forward when
// it is open and ask it to show the link (it does so unless a call is going: a navigation would end the call); with no
// admin window, the link opens in a new one (on a phone: the installed app).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  if (!url.pathname.startsWith("/admin")) {
    event.waitUntil(self.clients.openWindow(url.href));
    return;
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const admin = windows.find((w) => new URL(w.url).pathname.startsWith("/admin"));
      if (!admin) return self.clients.openWindow(url.href);
      admin.postMessage({ type: "open-from-notification", path: url.pathname + url.search });
      return admin.focus().catch(() => undefined);
    }),
  );
});
