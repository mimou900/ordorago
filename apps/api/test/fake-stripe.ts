// A small Stripe for the tests: keeps customers, subscriptions and invoice items, answers an
// idempotency key twice with the same thing, and can be told a payment worked or failed.
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

type Params = Record<string, string>;
export interface FakeSubscription {
  id: string;
  object: "subscription";
  customer: string;
  status: string;
  schedule: string | null;
  cancel_at_period_end: boolean;
  metadata: Record<string, string>;
  trial_end: number;
  items: { data: { current_period_end: number }[] };
}

interface FakeCharge {
  id: string;
  customer: string;
  paid: boolean;
  amount_captured: number;
  amount_refunded: number;
  currency: string;
  created: number;
}

export async function fakeStripe() {
  let n = 0;
  const id = (kind: string) => `${kind}_${(n += 1)}`;
  const calls: { method: string; path: string; params: Params }[] = [];
  const subscriptions = new Map<string, FakeSubscription>();
  const items = new Map<string, Params & { id: string }>();
  const products = new Set<string>();
  const portals: { id: string; metadata: Record<string, string> }[] = [];
  const once = new Map<string, unknown>();
  const cards = new Map<string, string>();
  const paid = new Set<string>();
  /** Customers that were deleted. */
  const gone = new Set<string>();
  const charges = new Map<string, FakeCharge>();
  let down = false;
  /** Answers this many more calls; from there it does what is asked and the answer is lost. */
  let lose = Infinity;

  const subscribe = (p: Params, schedule: string | null) => {
    const at = (key: string) => p[key] ?? p[`phases[0][${key}]`] ?? "";
    const sub: FakeSubscription = {
      id: id("sub"),
      object: "subscription",
      customer: p["customer"] ?? "",
      status: "trialing",
      schedule,
      cancel_at_period_end: false,
      metadata: { org: p["metadata[org]"] ?? "", for: p["metadata[for]"] ?? "" },
      trial_end: Number(at("trial_end")),
      items: { data: [{ current_period_end: Number(at("trial_end")) }] },
    };
    subscriptions.set(sub.id, sub);
    return sub;
  };
  const none = { status: 404, body: { error: { code: "resource_missing" } } };

  function answer(method: string, path: string, p: Params): { status?: number; body: unknown } {
    const [, kind = "", one = "", act] = path.split("/");
    const sub = subscriptions.get(one);
    if (path === "/charges") {
      const data = [...charges.values()].filter((c) => c.customer === p["customer"]);
      return { body: { data } };
    }
    const charge = charges.get(kind === "charges" ? one : (p["charge"] ?? ""));
    if (kind === "charges") return charge ? { body: charge } : none;
    if (path === "/refunds") {
      if (!charge) return none;
      const left = charge.amount_captured - charge.amount_refunded;
      if (Number(p["amount"]) > left)
        return { status: 400, body: { error: { code: "charge_already_refunded" } } };
      charge.amount_refunded += Number(p["amount"]);
      return { body: { id: id("re"), status: "succeeded" } };
    }
    if (kind === "customers" && method === "DELETE") {
      gone.add(one);
      return { body: { id: one, deleted: true } };
    }
    if (kind === "customers" && gone.has(one)) return { body: { id: one, deleted: true } };
    // As Stripe does: nothing can be asked about a customer that is gone
    if (gone.has(p["customer"] ?? "")) return none;
    if (path === "/customers") return { body: { id: id("cus") } };
    if (kind === "customers") {
      const card = p["invoice_settings[default_payment_method]"];
      if (card) cards.set(one, card);
      const method = cards.get(one);
      return {
        body: {
          id: one,
          invoice_settings: {
            default_payment_method: method
              ? { id: method, type: "card", card: { brand: "visa", last4: method.slice(-4) } }
              : null,
          },
        },
      };
    }
    if (path === "/invoices") {
      return { body: { data: paid.has(p["subscription"] ?? "") ? [{ amount_paid: 3900 }] : [] } };
    }
    if (path === "/products") {
      const known = products.has(p["id"] ?? "");
      products.add(p["id"] ?? "");
      return known
        ? { status: 400, body: { error: { code: "resource_already_exists" } } }
        : { body: { id: p["id"] } };
    }
    if (path === "/checkout/sessions")
      return { body: { url: `https://checkout.stripe.com/${id("cs")}` } };
    if (kind === "setup_intents") {
      return {
        body: {
          status: "succeeded",
          customer: one.replace("seti_", ""),
          payment_method: `pm_${one}_4242`,
        },
      };
    }
    if (path === "/subscriptions" && method === "GET") {
      return {
        body: {
          data: [...subscriptions.values()].filter(
            (s) => s.customer === p["customer"] && s.status !== "canceled",
          ),
        },
      };
    }
    if (path === "/subscriptions") return { body: subscribe(p, null) };
    if (path === "/subscription_schedules") {
      const schedule = id("sub_sched");
      return { body: { id: schedule, subscription: subscribe(p, schedule).id } };
    }
    if (kind === "subscription_schedules" && act === "release") {
      for (const s of subscriptions.values()) if (s.schedule === one) s.schedule = null;
      return { body: { id: one } };
    }
    if (kind === "subscriptions") {
      if (!sub) return none;
      if (method === "DELETE") sub.status = "canceled";
      if (p["cancel_at_period_end"] === "true") {
        // Stripe refuses this while a schedule still runs the subscription
        if (sub.schedule) return { status: 400, body: { error: { code: "schedule" } } };
        sub.cancel_at_period_end = true;
      }
      return { body: sub };
    }
    if (path === "/invoiceitems" && method === "GET") {
      return {
        body: {
          data: [...items.values()]
            .filter((i) => i["customer"] === p["customer"])
            .map((i) => ({ ...i, metadata: { design: i["metadata[design]"] ?? "" } })),
        },
      };
    }
    if (path === "/invoiceitems") {
      // As in Stripe's own answers: the subscription is not at the top of an item
      const { subscription = "", ...rest } = p;
      const item = { ...rest, id: id("ii"), of: subscription };
      items.set(item.id, item);
      return { body: item };
    }
    if (kind === "invoiceitems") {
      items.delete(one);
      return { body: { id: one, deleted: true } };
    }
    if (path === "/billing_portal/configurations") {
      if (method === "GET") return { body: { data: portals } };
      const portal = { id: id("bpc"), metadata: { app: p["metadata[app]"] ?? "" } };
      portals.push(portal);
      return { body: portal };
    }
    if (path === "/billing_portal/sessions")
      return { body: { url: `https://billing.stripe.com/${id("bps")}` } };
    return none;
  }

  const read = async (req: IncomingMessage) => {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    return body;
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://stripe.test");
    const params = Object.fromEntries(
      req.method === "GET" ? url.searchParams : new URLSearchParams(await read(req)),
    );
    const path = url.pathname.replace("/v1", "");
    const send = (status: number, body: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (down) return send(500, { error: { type: "api_error" } });
    calls.push({ method: req.method ?? "", path, params });
    const key = req.headers["idempotency-key"] as string | undefined;
    if (key && once.has(key)) return send(200, once.get(key));
    const { status = 200, body } = answer(req.method ?? "", path, params);
    if (key && status === 200) once.set(key, body);
    if ((lose -= 1) < 0) return res.destroy();
    return send(status, body);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    items,
    of: (customer: string) => [...subscriptions.values()].filter((s) => s.customer === customer),
    cards,
    paid,
    gone,
    /** Money was taken from this customer's card. */
    charge: (customer: string, cents: number) => {
      const one: FakeCharge = {
        id: `ch_${(n += 1)}`,
        customer,
        paid: true,
        amount_captured: cents,
        amount_refunded: 0,
        currency: "eur",
        created: Math.floor(Date.now() / 1000),
      };
      charges.set(one.id, one);
      return one;
    },
    setDown: (value: boolean) => (down = value),
    loseAfter: (answers: number) => (lose = answers),
    close: () => new Promise((done) => server.close(done)),
  };
}
