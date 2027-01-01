// A stand-in for the ORDORAGO API's public customer endpoints, for the browser tests only.
// It speaks the same JSON and Server-Sent Events as the real API, so Chromium, WebKit and
// Firefox run the real customer page against it without a database.
//   Numbers from 900 up get a stream that sends nothing (a proxy holding it back, as on
//   the founder's iPhone), so the page has to find READY by checking the status itself.
//   POST /__test/{token}/ready makes an order READY, like staff pressing the button.
// It also plays a staff tablet's API (Task 17): any `Authorization: Device <43 chars>` is a
// set-up tablet of one branch, with the live queue, the keypad and the 3-second READY window.
// A key of 43 "c" is that branch's counter screen (Task 18a): GET /v1/device/counter.
// And the owner pages (decisions 49 and 50): a cookie `e2e-owner=<review status>` is a
// signed-in owner of one restaurant with one location, not live yet. With `e2e-shop=<what
// they cook>` it is live, has two locations and orders; `e2e-shop=new` has no restaurant yet,
// `e2e-shop=first` has one without a location.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { firstRoute } from "./fake-first.ts";

const PORT = Number(process.env.FAKE_API_PORT ?? 4199);
export const BRANCH_CODE = "e2etest1";
/** Counters whose printed code finds the order itself (decision 63), by what a scan finds. */
const SCAN_COUNTERS: Record<string, { state: string; number?: string; numbers?: string[] }> = {
  scanqr22: { state: "order", number: "034" },
  /** Not sure it is theirs: skipped, or open on another phone (decision 86). */
  scanqr66: { state: "order", number: "034" },
  scanqr33: { state: "pick", numbers: ["035", "034", "033"] },
  scanqr44: { state: "early" },
  // Only inside the restaurant (decision 72): at 54.69, 25.28
  scanqr55: { state: "order", number: "034" },
};
/** Each scan: its counter, and whether that phone said "Not my number". */
const scans = new Map<string, { code: string; refused: boolean }>();
let lastScanNumber = 0;
/** What the order QR screen's code carries. */
const ORDER_QR_TICKET = "e2eticket234";

interface Order {
  number: string;
  status: "WAITING" | "READY" | "COLLECTED" | "CANCELLED";
  acknowledged: boolean;
  held: boolean;
  rating?: number;
  streams: Set<ServerResponse>;
}
const orders = new Map<string, Order>();
let subscriptions = 0;

const view = (o: Order) => ({
  number: o.number,
  status: o.status,
  acknowledged: o.acknowledged,
  recalled: false,
  queuePosition: o.status === "WAITING" ? 0 : null,
  cancelReason: null,
  rating: o.rating ?? null,
});

function send(res: ServerResponse, status: number, body?: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
  });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

function push(o: Order) {
  if (o.held) return;
  for (const res of o.streams) res.write(`event: order\ndata: ${JSON.stringify(view(o))}\n\n`);
}

/** A new order for the phone that scanned the printed code. */
function scannedOrder(number: string) {
  const token = randomBytes(16).toString("base64url").slice(0, 22);
  const order: Order = {
    number,
    status: "WAITING",
    acknowledged: false,
    held: false,
    streams: new Set(),
  };
  orders.set(token, order);
  return { state: "following", token, order: view(order) };
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  try {
    return JSON.parse(raw || "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Test-only CORS: a credentialed answer goes to a local page only, never to any origin. */
const localOrigin = (origin: string | undefined) =>
  origin && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin) ? origin : "null";

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      // The owner pages send cookies, which needs the caller's own origin, not "*"
      "access-control-allow-origin": localOrigin(req.headers.origin),
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, PATCH",
      "access-control-allow-headers": "content-type, accept-language, authorization",
    });
    res.end();
    return;
  }

  const customerOrder = (number: string) => {
    const answer = scannedOrder(number);
    const order = orders.get(answer.token) as Order;
    return {
      get answer() {
        return { ...answer, order: view(order) };
      },
      set(status: Order["status"]) {
        order.status = status;
        push(order);
      },
    };
  };
  if (await firstRoute(req, res, path, { send, body, openStream, customerOrder })) return;

  const code = /^\/v1\/public\/branches\/([a-z0-9]{8})(\/scan|\/connect)?$/.exec(path);
  const scanCounter = SCAN_COUNTERS[code?.[1] ?? ""];
  if (req.method === "POST" && scanCounter && code?.[2] === "/scan") {
    const { here } = (await body(req)) as { here?: { lat: number } };
    if (code[1] === "scanqr55") {
      if (!here || Math.abs(here.lat - 54.69) > 0.002) {
        send(res, 403, { code: here ? "too_far" : "place_needed", message: "" });
        return;
      }
    }
    // As the web page asks: nothing is opened before it knows its scan (decision 86)
    lastScanNumber += 1;
    const id = String(lastScanNumber).replace(/[01]/g, (d) => (d === "0" ? "a" : "b"));
    const scan = id.padStart(12, "z");
    scans.set(scan, { code: code[1] as string, refused: false });
    send(res, 200, { scan, state: "early" });
    return;
  }
  // An invitation to manage a location, for the signed-in owner of the owner pages
  if (path === `/v1/public/invitations/${"t".repeat(43)}`) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        email: "greta@kepykla.lt",
        branchName: "Vilnius Old Town",
        orgName: "Kepykla",
        inviterName: "Anna",
      }),
    );
    return;
  }
  const phone = scans.get(/^\/v1\/public\/scans\/(\w+)$/.exec(path)?.[1] ?? "");
  if (phone) {
    // Asking opens the only order there is; "no" offers the others, a pick or a yes follows its order
    const said = req.method === "POST" ? await body(req) : null;
    if (said?.action === "yes") send(res, 200, scannedOrder("034"));
    else if (said?.action === "pick")
      send(res, 200, { ...scannedOrder(String(said.number)), direct: true });
    else if (said || phone.refused) {
      phone.refused = true;
      send(res, 200, SCAN_COUNTERS.scanqr33);
    } else if (["scanqr22", "scanqr55"].includes(phone.code))
      send(res, 200, { ...scannedOrder("034"), direct: true });
    else send(res, 200, SCAN_COUNTERS[phone.code]);
    return;
  }
  if (req.method === "GET" && code && !code[2] && (scanCounter || code[1] === BRANCH_CODE)) {
    send(res, 200, {
      code: code[1],
      ...(scanCounter ? { scan: true } : {}),
      ...(code[1] === "scanqr55" ? { near: true } : {}),
      name: "Test counter",
      restaurant: {
        name: "Burger Bros",
        look: { foodKind: "burger", also: ["pizza"], dish: null, tint: null },
      },
      logoUrl: null,
      pickupText: "Collect it at the counter",
      defaultLocale: "en",
      languages: ["en", "lt", "fr"],
      numberFormat: { kind: "range", min: 1, max: 999 },
    });
    return;
  }

  if (req.method === "POST" && path === "/v1/public/tablet-codes/use") {
    const { code } = (await body(req)) as { code?: string };
    if (code === "724186") ownerSend(req, res, 201, { key: "e".repeat(43), mode: "queue" });
    else ownerSend(req, res, 404, { code: "code_unknown", message: "" });
    return;
  }
  if (req.method === "POST" && path === `/v1/public/branches/${BRANCH_CODE}/connect`) {
    const asked = await body(req);
    // Scanned from the order QR screen (decision 56): one known ticket, every other is old
    if (asked.ticket !== undefined && asked.ticket !== ORDER_QR_TICKET) {
      send(res, 410, { code: "ticket_expired" });
      return;
    }
    const number = asked.ticket ? "34" : String(asked.number ?? "").trim();
    const n = Number(number);
    if (!/^\d{1,3}$/.test(number) || n < 1) {
      send(res, 400, { code: "invalid_number" });
      return;
    }
    const token = randomBytes(16).toString("base64url").slice(0, 22);
    const order: Order = {
      number: String(n).padStart(3, "0"),
      status: "WAITING",
      acknowledged: false,
      held: n >= 900,
      streams: new Set(),
    };
    orders.set(token, order);
    send(res, 201, { token, order: view(order) });
    return;
  }

  const match =
    /^\/v1\/public\/orders\/([A-Za-z0-9_-]{22})(\/stream|\/acknowledge|\/share|\/rating)?$/.exec(
      path,
    );
  const order = match ? orders.get(match[1] as string) : undefined;
  if (match && !order) {
    send(res, 404, { code: "not_found" });
    return;
  }
  if (order && req.method === "POST" && match?.[2] === "/share") {
    send(res, 200, { ticket: ORDER_QR_TICKET.replace("i", "j") });
    return;
  }
  if (order && req.method === "POST" && match?.[2] === "/rating") {
    order.rating = Number((await body(req)).rating);
    send(res, 204);
    return;
  }
  if (order && req.method === "GET" && !match?.[2]) {
    send(res, 200, view(order));
    return;
  }
  if (order && req.method === "GET" && match?.[2] === "/stream") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    });
    res.write("retry: 3000\n\n");
    order.streams.add(res);
    // A held stream stays open and silent, like one a proxy holds back
    if (!order.held) res.write(`event: order\ndata: ${JSON.stringify(view(order))}\n\n`);
    req.on("close", () => order.streams.delete(res));
    return;
  }
  if (order && req.method === "POST" && match?.[2] === "/acknowledge") {
    if (order.status !== "READY") {
      send(res, 409, { code: "not_ready" });
      return;
    }
    order.acknowledged = true;
    push(order);
    send(res, 200, view(order));
    return;
  }

  // Web push (Task 15): the page hands over its subscription; the fake keeps a count
  const subscribe = /^\/v1\/public\/orders\/([A-Za-z0-9_-]{22})\/subscriptions$/.exec(path);
  if (subscribe && req.method === "POST") {
    const target = orders.get(subscribe[1] as string);
    if (!target) {
      send(res, 404);
      return;
    }
    await body(req);
    subscriptions += 1;
    send(res, 201, { status: "subscribed" });
    return;
  }

  // The address service (Photon): one street of Vilnius, and its number 8
  if (req.method === "GET" && path === "/photon/api/") {
    const typed = new URL(req.url ?? "", "http://fake").searchParams.get("q") ?? "";
    const place = { city: "Vilnius", postcode: "01403", countrycode: "LT" };
    const found = /\d/.test(typed)
      ? [{ ...place, type: "house", street: "Pilies g.", housenumber: "8" }]
      : [{ ...place, type: "street", name: "Pilies g." }];
    send(res, 200, {
      type: "FeatureCollection",
      // Paris answers for France
      features: /^riv/i.test(typed)
        ? [
            {
              properties: {
                type: "house",
                street: "Rue de Rivoli",
                housenumber: "8",
                city: "Paris",
                postcode: "75004",
                countrycode: "FR",
              },
            },
          ]
        : /^pil/i.test(typed)
          ? found.map((properties) => ({ properties }))
          : [],
    });
    return;
  }

  if (req.method === "GET" && path === "/__test/subscriptions") {
    send(res, 200, { count: subscriptions });
    return;
  }

  const control = /^\/__test\/([A-Za-z0-9_-]{22})\/(ready|collected)$/.exec(path);
  if (control && req.method === "POST") {
    const target = orders.get(control[1] as string);
    if (!target) {
      send(res, 404);
      return;
    }
    target.status = control[2] === "ready" ? "READY" : "COLLECTED";
    push(target);
    send(res, 200, view(target));
    return;
  }

  if (await ownerRoute(req, res, path)) return;
  if (await staffRoute(req, res, path)) return;

  send(res, 404, { code: "not_found" });
});

// ---------------------------------------------------------------- staff tablet (Task 17)

export const STAFF_BRANCH = "e2e00000-0000-4000-8000-000000000001";
const DEVICE = /^Device [A-Za-z0-9_-]{43}$/;
/** 43 "c": the branch's counter screen (Task 18a); any other key is its order queue. */
const COUNTER_KEY = `Device ${"c".repeat(43)}`;
/** 43 "o": an order QR screen, always offering 034. 43 "s": a queue tablet beside one. */
const ORDER_QR_KEY = `Device ${"o".repeat(43)}`;
const STAFF_WITH_QR_KEY = `Device ${"s".repeat(43)}`;
/** 43 "p": a tablet whose orders wait for a scan of the printed code (decision 63). */
const PRINTED_CODE_KEY = `Device ${"p".repeat(43)}`;

interface StaffOrder {
  id: string;
  number: string;
  status: "WAITING" | "READY" | "COLLECTED" | "CANCELLED" | "EXPIRED";
  createdAt: string;
  readyPendingUntil: string | null;
  readyAt: string | null;
  acknowledgedAt: string | null;
  collectedAt: string | null;
  onTheWay: boolean;
  recalled: boolean;
  closedAt: string | null;
  scan?: string;
}
const staffOrders = new Map<string, StaffOrder>();
const staffStreams = new Set<ServerResponse>();
const counterStreams = new Set<ServerResponse>();
const isOpenOrder = (o: StaffOrder) => o.status === "WAITING" || o.status === "READY";

/** What the counter screen shows: READY numbers, oldest first by READY time, then the others. */
const counterLists = () => {
  const open = [...staffOrders.values()];
  return {
    numbers: open
      .filter((o) => o.status === "READY")
      .sort((a, b) => (a.readyAt ?? "").localeCompare(b.readyAt ?? ""))
      .map((o) => o.number),
    preparing: open.filter((o) => o.status === "WAITING").map((o) => o.number),
  };
};

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

function publish(o: StaffOrder) {
  for (const stream of staffStreams) stream.write(sse("order", o));
  const numbers = counterLists();
  for (const stream of counterStreams) stream.write(sse("numbers", numbers));
}

/** READY tapped: the window runs 3 s on the "server", then commits, as the worker does. */
function startReady(o: StaffOrder) {
  const until = new Date(Date.now() + 3_000).toISOString();
  o.readyPendingUntil = until;
  o.recalled = false;
  setTimeout(() => {
    if (o.readyPendingUntil !== until) return;
    o.readyPendingUntil = null;
    o.status = "READY";
    o.readyAt = new Date().toISOString();
    publish(o);
  }, 3_000);
}

function openStream(req: IncomingMessage, res: ServerResponse, streams: Set<ServerResponse>) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  });
  res.write("retry: 3000\n\n");
  streams.add(res);
  req.on("close", () => streams.delete(res));
}

async function staffRoute(req: IncomingMessage, res: ServerResponse, path: string) {
  const staffPath =
    path.startsWith("/v1/device") ||
    path.startsWith(`/v1/branches/${STAFF_BRANCH}`) ||
    path.startsWith("/v1/orders/");
  if (!staffPath) return false;
  if (!DEVICE.test(req.headers.authorization ?? "")) {
    send(res, 401, { code: "unauthorized" });
    return true;
  }
  const counter = req.headers.authorization === COUNTER_KEY;
  const orderQr = req.headers.authorization === ORDER_QR_KEY;
  const staffQr = (number: string | null) => ({ screen: true, mode: "staff", number });
  if (req.method === "GET" && path === "/v1/device") {
    send(res, 200, {
      device: counter
        ? { id: "d2", name: "Counter TV", mode: "counter" }
        : orderQr
          ? { id: "d3", name: "Till", mode: "order_qr" }
          : { id: "d1", name: "Front counter", mode: "queue" },
      counterCode: "e2ecdunt",
      restaurant: {
        name: "Kebabinė Užupis",
        look: { foodKind: "kebab", also: [], dish: null, tint: null },
      },
      branch: {
        id: STAFF_BRANCH,
        name: "Test counter",
        pickupText: "Collect it at the counter",
        defaultLocale: "en",
        logoUrl: null,
        settings: { numberFormat: { kind: "range", min: 1, max: 999 }, languages: ["en", "lt"] },
      },
    });
    return true;
  }
  if (req.method === "GET" && path === "/v1/device/counter") {
    if (!counter) {
      send(res, 403, { code: "forbidden" });
      return true;
    }
    openStream(req, res, counterStreams);
    res.write(sse("numbers", counterLists()));
    return true;
  }
  if (req.method === "GET" && path === "/v1/device/order-qr" && orderQr) {
    openStream(req, res, new Set());
    const offer = { number: "034", ticket: ORDER_QR_TICKET };
    res.write(sse("state", { mode: "staff", offer, scanned: null }));
    return true;
  }
  if (req.method === "POST" && path === `/v1/branches/${STAFF_BRANCH}/order-qr`) {
    send(res, 200, staffQr(String((await body(req)).number)));
    return true;
  }
  if (req.method === "POST" && path === `/v1/branches/${STAFF_BRANCH}/order-qr/hide`) {
    send(res, 200, staffQr(null));
    return true;
  }
  // Screens facing customers can't act on orders
  if (counter || orderQr) {
    send(res, 403, { code: "forbidden" });
    return true;
  }
  if (req.method === "GET" && path === `/v1/branches/${STAFF_BRANCH}/stream`) {
    openStream(req, res, staffStreams);
    res.write(sse("queue", { orders: [...staffOrders.values()].filter(isOpenOrder) }));
    if (req.headers.authorization === STAFF_WITH_QR_KEY) res.write(sse("order-qr", staffQr(null)));
    return true;
  }
  if (req.method === "GET" && path === `/v1/branches/${STAFF_BRANCH}/orders/closed`) {
    send(
      res,
      200,
      [...staffOrders.values()].filter((o) => !isOpenOrder(o)),
    );
    return true;
  }
  if (req.method === "POST" && path === `/v1/branches/${STAFF_BRANCH}/orders`) {
    const input = await body(req);
    const number = String(input.number ?? "");
    let o = [...staffOrders.values()].find((x) => x.number === number && isOpenOrder(x));
    const created = !o;
    if (!o) {
      o = {
        id: randomBytes(8).toString("hex"),
        number,
        status: "WAITING",
        createdAt: new Date().toISOString(),
        readyPendingUntil: null,
        readyAt: null,
        acknowledgedAt: null,
        collectedAt: null,
        onTheWay: false,
        recalled: false,
        closedAt: null,
        ...(req.headers.authorization === PRINTED_CODE_KEY ? { scan: "waiting" } : {}),
      };
      staffOrders.set(o.id, o);
    }
    for (const id of Array.isArray(input.skip) ? (input.skip as string[]) : []) {
      const skipped = staffOrders.get(id);
      if (skipped?.scan === "waiting") {
        skipped.scan = "skipped";
        publish(skipped);
      }
    }
    if (input.ready === true && o.status === "WAITING" && !o.readyPendingUntil) startReady(o);
    publish(o);
    send(res, created ? 201 : 200, o);
    return true;
  }
  if (req.method === "POST" && /^\/v1\/orders\/[0-9a-f]{16}\/code$/.test(path)) {
    send(res, 200, { ticket: "abcdefghjkmn" });
    return true;
  }
  const action =
    /^\/v1\/orders\/([0-9a-f]{16})\/(ready|undo|collected|recall|not-collected|cancel)$/.exec(path);
  const o = action ? staffOrders.get(action[1] as string) : undefined;
  if (!action || !o || req.method !== "POST") {
    send(res, 404, { code: "not_found" });
    return true;
  }
  await body(req);
  const now = new Date().toISOString();
  switch (action[2]) {
    case "ready":
      if (o.status !== "WAITING" || o.readyPendingUntil) return refuse(res);
      startReady(o);
      break;
    case "undo":
      if (o.readyPendingUntil) o.readyPendingUntil = null;
      else if (o.status === "COLLECTED") {
        o.status = "READY";
        o.collectedAt = null;
        o.closedAt = null;
      } else return refuse(res);
      break;
    case "collected":
      if (o.status !== "READY") return refuse(res);
      o.status = "COLLECTED";
      o.collectedAt = now;
      o.closedAt = now;
      break;
    case "recall":
      if (o.status !== "READY") return refuse(res);
      o.status = "WAITING";
      o.recalled = true;
      break;
    case "not-collected":
      if (o.status !== "READY") return refuse(res);
      o.status = "EXPIRED";
      o.closedAt = now;
      break;
    case "cancel":
      o.status = "CANCELLED";
      o.closedAt = now;
      break;
  }
  publish(o);
  send(res, action[2] === "ready" ? 202 : 200, o);
  return true;
}

function refuse(res: ServerResponse) {
  send(res, 409, { code: "order_closed" });
  return true;
}

server.listen(PORT, "127.0.0.1", () => console.log(`fake API on ${PORT}`));

// ---------------------------------------------------------------- owner pages
const OWNER_BRANCH = "b0000000-0000-4000-8000-0000000000e2";
const ownerBranch = {
  id: OWNER_BRANCH,
  orgId: "o0000000-0000-4000-8000-0000000000e2",
  name: "Pilies gatvė, Vilnius senamiestis",
  slug: "pilies",
  timezone: "Europe/Vilnius",
  defaultLocale: "en",
  pickupText: "Collect it at the counter by the window",
  logoUrl: null,
  standPrintedAt: null,
  liveAt: null,
  settings: {
    guard: "added",
    place: null,
    counter: "one",
    numberFormat: { kind: "range", min: 1, max: 999 },
    languages: ["en", "lt"],
    autoCloseHours: 4,
  },
};

const PLAN_STATES = {
  pilot: { daysLeft: null, trialOver: false, limit: null },
  new: { daysLeft: null, trialOver: false, limit: null },
  trial: { daysLeft: 24, trialOver: false, limit: { orders: 100, per: "day" } },
  over: { daysLeft: null, trialOver: true, limit: { orders: 300, per: "month" } },
  free: { daysLeft: null, trialOver: false, limit: { orders: 300, per: "month" } },
  pro: { daysLeft: null, trialOver: false, limit: { orders: 100, per: "day" } },
};

/** Our admin (decision 65), with made-up restaurants: cookie `e2e-admin`. */
const ADMIN_ANSWERS = () => {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const look = (foodKind: string) => ({ foodKind, dish: null, tint: null });
  const waiting = {
    country: "LT",
    address: "Laisvės al. 40, Kaunas",
    websiteUrl: "https://bella.example",
    phone: "+370 600 11111",
    companyNumber: "LT 123456789",
    submittedAt: ago(120),
    owners: ["owner@bella.example"],
    earlier: null,
    similar: null,
    newOwner: false,
    fix: [],
  };
  const open = {
    country: "LT",
    phone: "+370 600 22222",
    owners: ["owner@kebab.example"],
    daysLeft: null,
    paused: false,
    branches: 1,
    scanned: 50,
    fewScans: false,
    tablets: 1,
  };
  return {
    "/v1/admin/to-check": [
      { ...waiting, id: "a1", name: "Bella Napoli", look: look("pizza") },
      {
        ...waiting,
        id: "a2",
        name: "Mori Sushi",
        country: "FR",
        look: look("sushi"),
        address: "12 rue Mercière, Lyon",
        companyNumber: "732 829 320",
        websiteUrl: "https://maps.app.goo.gl/abc",
        phone: "+33 6 12 34 56 78",
      },
      {
        ...waiting,
        id: "a3",
        name: "Smash Brothers",
        look: look("burger"),
        earlier: "Smash Bros",
        newOwner: true,
      },
    ],
    "/v1/admin/restaurants": [
      { ...open, id: "b1", name: "Kebabinė Užupis", look: look("kebab"), plan: "pro", orders: 62 },
      {
        ...open,
        id: "b2",
        name: "Café Lune",
        country: "FR",
        look: look("cafe"),
        plan: "trial",
        daysLeft: 12,
        orders: 34,
        scanned: 30,
      },
      {
        ...open,
        id: "b3",
        name: "Noodle Box",
        look: look("noodles"),
        plan: "pro",
        orders: 140,
        scanned: 6,
        fewScans: true,
      },
      {
        ...open,
        id: "b4",
        name: "Kepykla Rugelis",
        look: look("bakery"),
        plan: "free",
        orders: 18,
        scanned: 12,
      },
      {
        ...open,
        id: "b5",
        name: "Donut Club",
        look: look("donut"),
        plan: "free",
        orders: 0,
        scanned: 0,
        tablets: 0,
        paused: true,
      },
    ],
    "/v1/admin/health": {
      databaseMs: 4,
      lastOrderAt: ago(0.5),
      lastAlertAt: ago(1),
      alertsOnTime: true,
    },
  };
};

function ownerSend(req: IncomingMessage, res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": localOrigin(req.headers.origin),
    "access-control-allow-credentials": "true",
  });
  res.end(JSON.stringify(data));
}

async function ownerRoute(req: IncomingMessage, res: ServerResponse, path: string) {
  const status = /(?:^|;\s*)e2e-owner=(pending|approved|rejected)/.exec(
    req.headers.cookie ?? "",
  )?.[1];
  const ownerPath =
    path === "/v1/auth/get-session" ||
    path.startsWith("/v1/admin/") ||
    path.startsWith("/v1/organizations") ||
    path === "/v1/branches" ||
    path.startsWith(`/v1/branches/${OWNER_BRANCH}`);
  if (!ownerPath) return false;
  if (!status) {
    ownerSend(req, res, 401, { code: "unauthorized" });
    return true;
  }
  const shop = /(?:^|;\s*)e2e-shop=([a-z]+)/.exec(req.headers.cookie ?? "")?.[1];
  const counter = /(?:^|;\s*)e2e-counter=([a-z]+)/.exec(req.headers.cookie ?? "")?.[1];
  if (
    req.method === "PATCH" &&
    [`/v1/organizations/${ownerBranch.orgId}`, `/v1/branches/${OWNER_BRANCH}`].includes(path)
  ) {
    ownerSend(req, res, 200, {});
    return true;
  }
  // What we asked the owner to correct (decision 65): cookie `e2e-fix`
  const fix = /(?:^|;\s*)e2e-fix=1/.test(req.headers.cookie ?? "") ? ["address", "phone"] : [];
  if (req.method === "POST" && path === `/v1/organizations/${ownerBranch.orgId}/fix`) {
    ownerSend(req, res, 200, {});
    return true;
  }
  // The plan (decision 64): cookie `e2e-plan`; "new" is a restaurant that came back
  // A restaurant still setting up its first counter is always on its free days
  const plan = (/(?:^|;\s*)e2e-plan=(pilot|new|trial|free|pro|over)/.exec(
    req.headers.cookie ?? "",
  )?.[1] ?? (shop === "first" ? "trial" : undefined)) as keyof typeof PLAN_STATES | undefined;
  if (req.method === "POST" && path === `/v1/organizations/${ownerBranch.orgId}/start`) {
    ownerSend(req, res, 200, {});
    return true;
  }
  // The own logo (decision 73): cookie `e2e-logo`. The answer is the picture itself
  const logo = /^\/v1\/organizations\/[^/]+\/logo$/.test(path);
  if (logo && (req.headers.cookie ?? "").includes("e2e-logo=")) {
    const { png = null } =
      req.method === "POST" ? ((await body(req)) as { png: string | null }) : {};
    ownerSend(req, res, 200, { url: png && `data:image/png;base64,${png}`, allowed: true });
    return true;
  }
  const pays = /(?:^|;\s*)e2e-billing=([a-z]+)/.exec(req.headers.cookie ?? "")?.[1];
  const liveAt = shop ? "2026-12-15T08:00:00Z" : null;
  const answers: Record<string, unknown> = {
    "/v1/auth/get-session": { user: { id: "u1", email: "anna@kepykla.lt" } },
    "/v1/organizations": [
      {
        id: ownerBranch.orgId,
        name: "Kepykla Nr. 1 – Senamiesčio duonos namai",
        country: "LT",
        role: "owner",
        reviewStatus: status,
        submittedAt: "2026-12-14T10:42:00Z",
        reviewedAt: null,
        look: shop
          ? {
              foodKind: shop === "first" ? "cafe" : shop,
              also: [],
              dish: shop === "other" ? "Falafel" : null,
              tint: shop === "other" ? "noodles" : null,
            }
          : null,
        fix,
        // Only while we check them: what they sent can still be corrected (decision 88)
        details:
          status === "approved" && fix.length === 0
            ? null
            : {
                address: "Pilies g. 8, 01403 Vilnius",
                websiteUrl: "https://kepykla.lt",
                phone: "+37061234567",
                freeDays: true,
              },
        ...(plan
          ? {
              plan: { ...PLAN_STATES[plan], plan: plan === "over" ? "free" : plan },
              returning: plan === "new",
            }
          : {}),
      },
    ],
    ...(/(?:^|;\s*)e2e-admin=1/.test(req.headers.cookie ?? "") ? ADMIN_ANSWERS() : {}),
    // Paying (decision 71): cookie `e2e-billing=choose|saved|paying|failed`
    ...(pays
      ? {
          [/^\/v1\/organizations\/[^/]+\/billing$/.test(path) ? path : ""]: {
            ready: true,
            freeDays: pays !== "paying" && pays !== "failed",
            chosen: pays === "choose" ? null : { plan: "pro", term: "year" },
            card: pays === "choose" ? null : { brand: "visa", last4: "4242" },
            paying: pays === "paying" || pays === "failed",
            paymentFailed: pays === "failed",
            cancelled: false,
            periodEndsAt: pays === "choose" ? null : "2027-01-23T08:00:00Z",
          },
        }
      : {}),
    [`/v1/branches/${OWNER_BRANCH}/count`]: {
      orders: 62,
      ...PLAN_STATES[plan ?? "trial"],
      plan: plan ?? "trial",
    },
    "/v1/branches": shop
      ? [
          { ...ownerBranch, liveAt },
          { ...ownerBranch, id: ownerBranch.id.replace(/e2$/, "e3"), name: "Žvėrynas", liveAt },
        ]
      : [ownerBranch],
    // Cookie `e2e-busy=1`: a day with 900 orders
    [`/v1/branches/${OWNER_BRANCH}/today`]: /(?:^|;\s*)e2e-busy=1/.test(req.headers.cookie ?? "")
      ? {
          waiting: ["900", "899", "898"],
          ready: ["891", "890", "889"],
          open: { waiting: 138, ready: 26 },
          orders: 900,
          hours: [12, 30, 88, 160, 140, 60, 40, 55, 110, 125, 60, 15, 5].map((orders, i) => ({
            hour: 9 + i,
            orders,
          })),
        }
      : !shop
        ? // Nothing yet on their first day
          { waiting: [], ready: [], open: { waiting: 0, ready: 0 }, orders: 0, hours: [] }
        : {
            waiting: ["036", "035"],
            ready: ["034"],
            open: { waiting: 2, ready: 1 },
            orders: 42,
            hours: [3, 5, 9, 12, 7, 2, 4].map((orders, i) => ({ hour: 9 + i, orders })),
          },
    [`/v1/branches/${OWNER_BRANCH}`]: {
      ...ownerBranch,
      // Made once the restaurant is approved (decision 79)
      counterCode: status === "approved" ? "e2eqwner" : null,
      // How customers join (decision 63): cookie `e2e-counter=two|tickets`
      settings: {
        ...ownerBranch.settings,
        ...(counter ? { counter } : {}),
      },
    },
    [`/v1/branches/${OWNER_BRANCH}/setup`]: {
      // Cookie `e2e-printed=1`: the code is taken, the screen and the test order are left
      standPrintedAt: /(?:^|;\s*)e2e-printed=1/.test(req.headers.cookie ?? "")
        ? "2026-12-26T10:00:00Z"
        : null,
      tablets: 0,
      testOrderReady: false,
      liveAt: null,
    },
    [`/v1/branches/${OWNER_BRANCH}/devices`]: [
      { id: "d1", name: "Front counter tablet", mode: "queue", lastSeenAt: null },
    ],
    [`/v1/branches/${OWNER_BRANCH}/staff-pins`]: [
      { id: "p1", name: "Ona", createdAt: "2026-12-14T10:42:00Z" },
    ],
    [`/v1/branches/${OWNER_BRANCH}/team`]: {
      people: [
        { id: "u1", name: "Ona", role: "owner" },
        { id: "u2", name: "Tomas", role: "manager" },
      ],
      staff: [
        { id: "p1", displayName: "Ieva" },
        { id: "p2", displayName: "Lukas" },
      ],
      lastCancelled: { name: "Ieva", number: "31", at: "2026-12-24T10:42:00Z" },
    },
    [`/v1/branches/${OWNER_BRANCH}/managers`]: { canInvite: true, managers: [], invitations: [] },
  };
  if (shop) {
    // A second restaurant of the same owner, listed first: "Change the look" must not pick it
    (answers["/v1/organizations"] as object[]).unshift({
      ...(answers["/v1/organizations"] as object[])[0],
      id: "o0000000-0000-4000-8000-0000000000e9",
      name: "Second restaurant",
    });
  }
  if (shop === "new") answers["/v1/organizations"] = [];
  if (shop === "first") answers["/v1/branches"] = [];
  if (req.method === "POST" && path === `/v1/branches/${OWNER_BRANCH}/tablet-codes`) {
    ownerSend(req, res, 201, {
      code: "724186",
      secret: "s".repeat(16),
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    return true;
  }
  if (req.method === "GET" && path in answers) {
    ownerSend(req, res, 200, answers[path]);
    return true;
  }
  ownerSend(req, res, 404, { code: "not_found" });
  return true;
}
