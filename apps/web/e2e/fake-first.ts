// The fake API of a counter where customers scan first (decision 91), for scan-first.spec.ts.
// Each test has its own: the printed code "first" + 3 letters, and a tablet whose key is the
// same word, padded to 43. Phones and tablet see each other's changes, as with the real API.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

interface Tools {
  send(res: ServerResponse, status: number, body?: unknown): void;
  body(req: IncomingMessage): Promise<Record<string, unknown>>;
  openStream(req: IncomingMessage, res: ServerResponse, streams: Set<ServerResponse>): void;
  /** The customer's side of an order, and a way to change it. */
  customerOrder(number: string): {
    answer: object;
    set(status: "READY" | "COLLECTED" | "CANCELLED"): void;
  };
}
interface Phone {
  id: string;
  key: string;
  number: string;
  createdAt: string;
  rings: boolean;
  order: ReturnType<Tools["customerOrder"]> | null;
}
interface Counter {
  last: number;
  phones: Phone[];
  orders: Map<string, Record<string, unknown> & { id: string; status: string }>;
  streams: Set<ServerResponse>;
}

const BRANCH = "f1f57000-0000-4000-8000-000000000001";
const counters = new Map<string, Counter>();
const counterOf = (word: string) => {
  const known = counters.get(word);
  if (known) return known;
  const made: Counter = { last: 42, phones: [], orders: new Map(), streams: new Set() };
  counters.set(word, made);
  return made;
};
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const tell = (c: Counter, event: string, data: unknown) => {
  for (const stream of c.streams) stream.write(sse(event, data));
};
const waiting = (c: Counter) => ({
  receipts: false,
  waiting: c.phones
    .filter((p) => !p.order)
    .map(({ id, number, createdAt }) => ({ id, number, createdAt })),
});
const newOrder = (c: Counter, number: string, more: object) => {
  const now = new Date().toISOString();
  const order = {
    id: randomBytes(8).toString("hex"),
    number,
    status: "WAITING",
    createdAt: now,
    readyPendingUntil: null,
    readyAt: null,
    acknowledgedAt: null,
    collectedAt: null,
    onTheWay: false,
    recalled: false,
    closedAt: null,
    ...more,
  };
  c.orders.set(order.id, order);
  return order;
};

/** True when the request was for one of these counters. */
export async function firstRoute(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  { send, body, openStream, customerOrder }: Tools,
): Promise<boolean> {
  const page = /^\/v1\/public\/branches\/(first[a-z]{3})(\/scan)?$/.exec(path);
  if (page) {
    const c = counterOf(page[1] as string);
    if (!page[2]) {
      send(res, 200, {
        code: page[1],
        scan: true,
        name: "Kebab House",
        restaurant: {
          name: "Kebab House",
          look: { foodKind: "kebab", also: [], dish: null, tint: null },
        },
        logoUrl: null,
        pickupText: "Collect it at the counter",
        defaultLocale: "en",
        languages: ["en", "lt", "fr"],
        numberFormat: { kind: "range", min: 1, max: 99 },
      });
      return true;
    }
    const phone: Phone = {
      id: randomBytes(8).toString("hex"),
      key: randomBytes(16).toString("base64url").slice(0, 22),
      number: String((c.last += 1)),
      createdAt: new Date().toISOString(),
      rings: false,
      order: null,
    };
    c.phones.push(phone);
    tell(c, "arrivals", waiting(c));
    send(res, 200, { arrival: phone.key, state: "show", number: phone.number });
    return true;
  }
  const arrival = /^\/v1\/public\/arrivals\/([A-Za-z0-9_-]{22})(\/rings)?$/.exec(path);
  if (arrival) {
    const phone = [...counters.values()].flatMap((c) => c.phones).find((p) => p.key === arrival[1]);
    if (!phone) send(res, 410, { code: "scan_expired" });
    else if (arrival[2]) {
      phone.rings = true;
      send(res, 204);
    } else send(res, 200, phone.order?.answer ?? { state: "show", number: phone.number });
    return true;
  }

  const word = /^Device (first[a-z]{3})-+$/.exec(req.headers.authorization ?? "")?.[1];
  if (!word) return false;
  const c = counterOf(word);
  if (path === "/v1/device") {
    send(res, 200, {
      device: { id: "d9", name: "Till", mode: "queue" },
      counterCode: word,
      branch: {
        id: BRANCH,
        name: "Kebab House",
        pickupText: "",
        settings: {
          numberFormat: { kind: "range", min: 1, max: 99 },
          languages: ["en", "lt", "fr"],
          counter: "first",
        },
      },
    });
    return true;
  }
  if (path.endsWith("/stream")) {
    openStream(req, res, c.streams);
    res.write(sse("arrivals", waiting(c)));
    const open = [...c.orders.values()].filter((o) => ["WAITING", "READY"].includes(o.status));
    res.write(sse("queue", { orders: open }));
    return true;
  }
  await body(req);
  const accept = /\/arrivals\/([0-9a-f]{16})\/accept$/.exec(path);
  const phone = c.phones.find((p) => p.id === accept?.[1]);
  if (phone) {
    const order = newOrder(c, phone.number, {
      scan: "confirmed",
      phone: phone.id,
      ...(phone.rings ? {} : { silent: true }),
    });
    phone.order = customerOrder(phone.number);
    tell(c, "order", order);
    tell(c, "arrivals", waiting(c));
    send(res, 201, order);
    return true;
  }
  if (path.endsWith("/arrivals")) {
    const order = newOrder(c, String((c.last += 1)), { scan: "skipped" });
    tell(c, "order", order);
    send(res, 201, order);
    return true;
  }
  const act = /^\/v1\/orders\/([0-9a-f]{16})\/(ready|collected|unaccept)$/.exec(path);
  const order = c.orders.get(act?.[1] ?? "");
  if (!act || !order) {
    send(res, 404, { code: "not_found" });
    return true;
  }
  const owner = c.phones.find((p) => p.id === order.phone);
  if (act[2] === "ready") {
    order.readyPendingUntil = new Date(Date.now() + 3_000).toISOString();
    setTimeout(() => {
      Object.assign(order, {
        status: "READY",
        readyPendingUntil: null,
        readyAt: new Date().toISOString(),
      });
      owner?.order?.set("READY");
      tell(c, "order", order);
    }, 3_000);
  } else {
    const closed = act[2] === "collected" ? "COLLECTED" : "CANCELLED";
    Object.assign(order, { status: closed, closedAt: new Date().toISOString() });
    if (closed === "COLLECTED") owner?.order?.set("COLLECTED");
    else if (owner) {
      // A phone that already followed the order hears of it, as from the real server
      const taken = owner.order;
      owner.order = null;
      taken?.set("CANCELLED");
    }
  }
  tell(c, "order", order);
  tell(c, "arrivals", waiting(c));
  send(res, 200, order);
  return true;
}
