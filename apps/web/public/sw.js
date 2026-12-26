// ORDORAGO push service worker (Task 15, decision 36). It shows READY, the re-alerts, the
// recall correction and cancelled as notifications, even with the page closed or the phone
// locked; the phone vibrates through its notification settings, on by default. The
// notification's "I'm coming" button acknowledges the order without opening the page.
//
// The page tells it which orders this phone follows (the branch code and each order's public
// token), kept for 24 hours like the page's own copy; pushes carry only the branch code. The
// API it calls comes from the server (/sw-config.json), never from a page (security review).
"use strict";

const STORE = "ordorago-orders-v1";
const keyFor = (code) => `/__ordorago/order/${code}`;
const CODE = /^[a-z0-9]{8}$/;
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
/** How long a followed order is kept: data is minimal and kept a day at most (rule 4). */
const KEEP_MS = 24 * 60 * 60 * 1000;
/** As many as the page keeps. */
const MAX_ORDERS = 10;
/** Pager-style, like the page: buzz-buzz … buzz. Android may use its own pattern instead. */
const VIBRATION = [200, 100, 200, 400, 500];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(Promise.all([self.clients.claim(), clean()])),
);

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
  if (data.type === "order" && CODE.test(data.code) && TOKEN.test(data.token)) {
    event.waitUntil(
      change(data.code, (orders) => [known(data), ...orders.filter((o) => o.token !== data.token)]),
    );
  } else if (data.type === "forget" && CODE.test(data.code)) {
    // A page from before several orders names no order: it means the only one
    event.waitUntil(
      change(data.code, (orders) =>
        data.token ? orders.filter((o) => o.token !== data.token) : [],
      ),
    );
  }
});

/** An order from the page: since when it is kept, never later than now. */
function known({ token, at }) {
  const now = Date.now();
  return { token, at: typeof at === "number" && at <= now ? at : now };
}

/** Counters not visited again: their orders go too, a day after they were saved. */
async function clean() {
  const cache = await caches.open(STORE);
  for (const request of await cache.keys()) {
    const code = String(request.url || request)
      .split("/")
      .pop();
    if (CODE.test(code)) await change(code, (orders) => orders);
  }
}

/** One change at a time: two messages at once must not lose an order. */
let changing = Promise.resolve();
function change(code, next) {
  changing = changing
    .catch(() => undefined)
    .then(async () => {
      const orders = next(await followed(code)).slice(0, MAX_ORDERS);
      const cache = await caches.open(STORE);
      if (orders.length === 0) await cache.delete(keyFor(code));
      else await cache.put(keyFor(code), new Response(JSON.stringify({ orders })));
    });
  return changing;
}

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data ? event.data.json() : null;
  } catch {
    message = null;
  }
  if (!message || message.v !== 1 || !CODE.test(message.code)) return;
  const alerting = message.kind === "ready" || message.kind === "reminder";
  // READY makes the earlier confirmation pointless: clear it from the tray
  const clear = alerting
    ? self.registration
        .getNotifications({ tag: `ordorago-${message.code}-on` })
        .then((list) => list.forEach((n) => n.close()))
        .catch(() => undefined)
    : Promise.resolve();
  event.waitUntil(
    clear.then(() =>
      self.registration.showNotification(String(message.title).slice(0, 120), {
        body: String(message.body || "").slice(0, 240),
        // One notification per order: each re-alert replaces it and alerts again. The
        // "alerts are on" confirmation has its own tag, so it never takes READY's place
        tag:
          message.kind === "subscribed"
            ? `ordorago-${message.code}-on`
            : `ordorago-${message.code}`,
        renotify: true,
        // The "alerts are on" confirmation makes no sound: only READY may ring
        silent: message.kind === "subscribed",
        requireInteraction: alerting,
        vibrate: alerting ? VIBRATION : [],
        data: { code: message.code, kind: message.kind },
        actions:
          alerting && message.coming
            ? [{ action: "coming", title: String(message.coming).slice(0, 40) }]
            : [],
      }),
    ),
  );
});

/** The orders this phone follows at the branch, none older than a day. */
async function followed(code) {
  const cache = await caches.open(STORE);
  const saved = await cache.match(keyFor(code));
  if (!saved) return [];
  // Before several orders it was a single { token, at }
  const value = await saved.json();
  const orders = (Array.isArray(value.orders) ? value.orders : [value]).filter(
    (o) => TOKEN.test(o.token) && typeof o.at === "number" && Date.now() - o.at <= KEEP_MS,
  );
  if (orders.length === 0) await cache.delete(keyFor(code));
  return orders;
}

/** One walk to the counter: every order that is ready there. The API refuses the others. */
async function acknowledge(code) {
  const orders = await followed(code);
  if (orders.length === 0) return false;
  const config = await (await fetch("/sw-config.json")).json();
  if (!validApi(config.api)) return false;
  const answers = await Promise.all(
    orders.map(({ token }) =>
      fetch(`${config.api}/v1/public/orders/${token}/acknowledge`, { method: "POST" }).then(
        (res) => res.ok,
        () => false,
      ),
    ),
  );
  return answers.includes(true);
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
