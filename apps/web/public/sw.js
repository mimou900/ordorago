// ORDORAGO push service worker (Task 15, decision 36). It shows READY, the re-alerts, the
// recall correction and cancelled as notifications, even with the page closed or the phone
// locked; the phone vibrates through its notification settings, on by default. The
// notification's "I'm coming" button acknowledges the order without opening the page.
//
// The page tells it which order this phone follows (the branch code, the order's public
// token and the API's address); pushes carry only the branch code, never the token.
"use strict";

const STORE = "ordorago-orders-v1";
const keyFor = (code) => `/__ordorago/order/${code}`;
const CODE = /^[a-z0-9]{8}$/;
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
/** Pager-style, like the page: buzz-buzz … buzz. Android may use its own pattern instead. */
const VIBRATION = [200, 100, 200, 400, 500];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function validApi(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

// Only pages of this site can talk to their service worker
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (
    data.type === "order" &&
    CODE.test(data.code) &&
    TOKEN.test(data.token) &&
    validApi(data.api)
  ) {
    event.waitUntil(
      caches
        .open(STORE)
        .then((cache) =>
          cache.put(
            keyFor(data.code),
            new Response(JSON.stringify({ token: data.token, api: data.api })),
          ),
        ),
    );
  } else if (data.type === "forget" && CODE.test(data.code)) {
    event.waitUntil(caches.open(STORE).then((cache) => cache.delete(keyFor(data.code))));
  }
});

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data ? event.data.json() : null;
  } catch {
    message = null;
  }
  if (!message || message.v !== 1 || !CODE.test(message.code)) return;
  const alerting = message.kind === "ready" || message.kind === "reminder";
  event.waitUntil(
    self.registration.showNotification(String(message.title).slice(0, 120), {
      body: String(message.body || "").slice(0, 240),
      // One notification per order: each re-alert replaces it and alerts again
      tag: `ordorago-${message.code}`,
      renotify: true,
      requireInteraction: alerting,
      vibrate: alerting ? VIBRATION : [],
      data: { code: message.code, kind: message.kind },
      actions:
        alerting && message.coming
          ? [{ action: "coming", title: String(message.coming).slice(0, 40) }]
          : [],
    }),
  );
});

async function acknowledge(code) {
  const cache = await caches.open(STORE);
  const saved = await cache.match(keyFor(code));
  if (!saved) return false;
  const { token, api } = await saved.json();
  if (!TOKEN.test(token) || !validApi(api)) return false;
  const res = await fetch(`${api.replace(/\/$/, "")}/v1/public/orders/${token}/acknowledge`, {
    method: "POST",
  });
  return res.ok;
}

async function openPage(code) {
  const url = new URL(`/r/${code}`, self.location.origin).href;
  const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const page = open.find((client) => client.url.startsWith(url));
  if (page) return page.focus();
  return self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  const { code } = event.notification.data || {};
  event.notification.close();
  if (!CODE.test(code || "")) return;
  if (event.action === "coming") {
    // If the API can't be reached, open the page so the customer can tap there
    event.waitUntil(
      acknowledge(code).then(
        (ok) => (ok ? undefined : openPage(code)),
        () => openPage(code),
      ),
    );
  } else {
    event.waitUntil(openPage(code));
  }
});
