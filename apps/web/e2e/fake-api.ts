// A stand-in for the ORDORAGO API's public customer endpoints, for the browser tests only.
// It speaks the same JSON and Server-Sent Events as the real API, so Chromium, WebKit and
// Firefox run the real customer page against it without Postgres or Redis.
//   Numbers from 900 up get a stream that sends nothing (a proxy holding it back, as on
//   the founder's iPhone), so the page has to find READY by checking the status itself.
//   POST /__test/{token}/ready makes an order READY, like staff pressing the button.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const PORT = Number(process.env.FAKE_API_PORT ?? 4199);
export const BRANCH_CODE = "e2etest1";

interface Order {
  number: string;
  status: "WAITING" | "READY";
  acknowledged: boolean;
  held: boolean;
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

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  try {
    return JSON.parse(raw || "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST",
      "access-control-allow-headers": "content-type, accept-language",
    });
    res.end();
    return;
  }

  if (req.method === "GET" && path === `/v1/public/branches/${BRANCH_CODE}`) {
    send(res, 200, {
      code: BRANCH_CODE,
      name: "Test counter",
      logoUrl: null,
      pickupText: "Collect it at the counter",
      defaultLocale: "en",
      languages: ["en", "lt", "fr"],
      numberFormat: { kind: "range", min: 1, max: 999 },
    });
    return;
  }

  if (req.method === "POST" && path === `/v1/public/branches/${BRANCH_CODE}/connect`) {
    const number = String((await body(req)).number ?? "").trim();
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

  const match = /^\/v1\/public\/orders\/([A-Za-z0-9_-]{22})(\/stream|\/acknowledge)?$/.exec(path);
  const order = match ? orders.get(match[1] as string) : undefined;
  if (match && !order) {
    send(res, 404, { code: "not_found" });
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

  if (req.method === "GET" && path === "/__test/subscriptions") {
    send(res, 200, { count: subscriptions });
    return;
  }

  const control = /^\/__test\/([A-Za-z0-9_-]{22})\/ready$/.exec(path);
  if (control && req.method === "POST") {
    const target = orders.get(control[1] as string);
    if (!target) {
      send(res, 404);
      return;
    }
    target.status = "READY";
    push(target);
    send(res, 200, view(target));
    return;
  }

  send(res, 404, { code: "not_found" });
});

server.listen(PORT, "127.0.0.1", () => console.log(`fake API on ${PORT}`));
