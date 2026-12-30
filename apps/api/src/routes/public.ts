// Public customer endpoints (Blueprint §7). No account and no cookie: the order's 128-bit
// public token is the customer's only credential. Customers see their order's state, a real
// queue position and the branch's public details, never the pending READY window, staff,
// ids or other orders (the view lives in customer-view.ts, for REST and SSE alike).
import type { KeyObject } from "node:crypto";
import {
  and,
  applyOrderTransition,
  count,
  endpointHash,
  findBranchByCode,
  gt,
  inArray,
  insertOrder,
  isNull,
  ne,
  openSecret,
  schema,
  sealSecret,
  sql,
  eq,
  type Database,
} from "@ordorago/db";
import { subscribeBodySchema, type IosApp } from "@ordorago/shared/push";
import { schedulePushVerify } from "@ordorago/worker/queue";
import { parseOrderNumber } from "@ordorago/shared/number-format";
import { acknowledge, type Actor } from "@ordorago/shared/orders";
import { ratingSchema } from "@ordorago/shared/links";
import { hereSchema, isInside } from "@ordorago/shared/place";
import { branchSettingsSchema } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { logoUrlFor } from "../logo.ts";
import { loadCustomerView, type CustomerViewResult } from "../customer-view.ts";
import type { Counters } from "../counter.ts";
import { scansFirst, type Arrivals, type ArrivalState } from "../arrivals.ts";
import { ApiError, notFound } from "../errors.ts";
import { requireMayOpen, reviewStatusOfBranch } from "../review.ts";
import { linksOf } from "./branches.ts";
import { toLookDto } from "./organizations.ts";
import type { Live } from "../live/index.ts";
import type { OrderQr, Ticket } from "../order-qr.ts";
import { confirmOrder, type ScanResult, type Scans } from "../scans.ts";

const customer: Actor = { kind: "customer" };
/** A collected order can be rated for as long as the phone keeps it: a day. */
const RATING_WINDOW_MS = 24 * 60 * 60 * 1000;
/**
 * Different orders one address may rate at one branch in a day. Joining an open order only
 * needs its number, so without this someone could collect many orders' tokens and pull a
 * restaurant's average down (security review, task 31). Changing a rating doesn't count.
 */
const RATINGS_PER_ADDRESS = 3;
/** New customer-opened orders a branch accepts per minute (decision 39). */
export const NEW_ORDERS_PER_MINUTE = 20;
/** Over the cap, an address that already opened this many new numbers here is refused. */
const OPENED_BEFORE_REFUSED = 2;
/** Past this many times the cap in a minute, no new number gets in, whatever the address. */
const HARD_CAP_FACTOR = 3;

/**
 * The address a limit is counted on. IPv6 hands one connection a whole /64 network, so its
 * first four groups count as one address; IPv4 (also when mapped into IPv6) is used as is.
 */
export function addressGroup(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1] as string;
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? front
      : [
          ...front,
          ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill("0"),
          ...back,
        ];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

// Malformed codes and tokens answer 404 like unknown ones, without a query: a guesser learns
// nothing about which part was wrong. (Fastify answers 414 above 100 characters.)
const CODE = /^[A-Za-z0-9]{8}$/;
/** The token's exact shape: 22 base64url characters. */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const codeParams = z.object({ code: z.string() });
const tokenParams = z.object({ token: z.string() });
/** The number a customer typed, or the ticket from the order QR screen's code. */
const connectBody = z.union([
  z.strictObject({ number: z.string().max(64) }),
  z.strictObject({ ticket: z.string().max(64) }),
]);

const scanParams = z.object({ scan: z.string().max(64) });
const arrivalParams = z.object({ arrival: z.string().max(64) });
const scanBody = z.discriminatedUnion("action", [
  // The number they answered about, so a late answer never means another order
  z.strictObject({ action: z.literal("yes"), number: z.string().max(64) }),
  z.strictObject({ action: z.literal("no"), number: z.string().max(64) }),
  z.strictObject({ action: z.literal("pick"), number: z.string().max(64) }),
  z.strictObject({ action: z.literal("type"), number: z.string().max(64) }),
]);
/**
 * `here`: where the phone is, only when the restaurant asks for it; compared once, never kept.
 * `direct`: the web page opens an order that can only be theirs without asking (decision 86).
 * The iPhone app and the App Clip don't send it: they get the answers they know (decision 93).
 */
const startBody = z
  .strictObject({ here: hereSchema.optional(), direct: z.literal(true).optional() })
  .nullish();

/**
 * Orders one address may say yes to by scanning. A yes takes the order from the next scan, so
 * nobody can sit at home and take them all; past it, typing the number still works.
 */
export const SCANNED_PER_ADDRESS = 10;
const SCANNED_WINDOW_MS = 10 * 60_000;
/**
 * Numbers one address may type at one counter that nobody added there (decision 72): enough
 * for a full room on one Wi-Fi, far too few to try them all. Scanning still works past it.
 */
export const MISSES_PER_ADDRESS = 40;
const MISSES_WINDOW_MS = 10 * 60_000;
/** How long a ticket still opens its order after the order closed. */
const TICKET_AFTER_MS = 2 * 60_000;
const byGroup = (request: { ip: string }) => addressGroup(request.ip);

const ticketExpired = () =>
  new ApiError(410, "ticket_expired", "This code is no longer valid. Ask for a new one.");

const notFoundOrder = () => notFound("Order not found.");

/** Phones following one order that may each get web push (a shared order, rule 11). */
const MAX_PUSH_SUBSCRIPTIONS = 10;
/** How long a new subscription's verification may take before it counts as failed. */
const VERIFY_GRACE_MS = 60_000;
/** Open orders one phone (one push endpoint) may follow at once (security review). */
const MAX_OPEN_ORDERS_PER_ENDPOINT = 2;

export function publicRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    live: Live;
    orderQr: OrderQr;
    scans: Scans;
    arrivals: Arrivals;
    pushKey: KeyObject | null;
    /** Defaults to NEW_ORDERS_PER_MINUTE. */
    newOrdersPerMinute?: number;
    /** New orders (the cap's soft part) and ratings per client address and branch. */
    counters: Counters;
  },
) {
  const { db, live, orderQr, scans, arrivals, pushKey, counters } = deps;
  const newOrdersPerMinute = deps.newOrdersPerMinute ?? NEW_ORDERS_PER_MINUTE;
  const r = app.withTypeProvider<ZodTypeProvider>();

  async function branchByCode(code: string) {
    if (!CODE.test(code)) throw notFound("Branch not found.");
    const branch = await findBranchByCode(db, code);
    // A restaurant ORDORAGO hasn't approved yet has no customer page (decision 49).
    // One we paused keeps it: people with an open order still follow it (decision 65)
    if (!branch || (await reviewStatusOfBranch(db, branch.id)) !== "approved") {
      throw notFound("Branch not found.");
    }
    return { branch, code: code.toLowerCase() };
  }

  async function orderByToken(token: string) {
    if (!TOKEN.test(token)) throw notFoundOrder();
    const [order] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.publicToken, token));
    if (!order) throw notFoundOrder();
    return order;
  }

  /** The customer view of an order that was just read or written. */
  async function viewOf(orderId: string) {
    const result = await loadCustomerView(db, orderId);
    if (!result) throw notFoundOrder();
    return result.view;
  }

  r.get("/v1/public/branches/:code", { schema: { params: codeParams } }, async (request) => {
    const { branch, code } = await branchByCode(request.params.code);
    const settings = branchSettingsSchema.parse(branch.settings);
    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, branch.orgId));
    return {
      code,
      name: branch.name,
      // The page draws their own shop: the name on its sign, and what they cook (decision 92)
      restaurant: { name: org?.name ?? branch.name, look: org ? toLookDto(org) : null },
      logoUrl: await logoUrlFor(db, branch.id),
      pickupText: branch.pickupText,
      // Shown after collecting; checked when the owner saved them (packages/shared/links)
      links: linksOf(branch),
      defaultLocale: branch.defaultLocale,
      languages: settings.languages,
      numberFormat: settings.numberFormat,
      // The printed code finds the order itself (decision 63)
      scan: true,
      // Only phones inside the restaurant (decision 72)
      ...(settings.place ? { near: true } : {}),
    };
  });

  /**
   * Decision 39 (2026-11-17): at most newOrdersPerMinute new orders a minute
   * from customers per branch, so nobody can flood the staff queue with made-up numbers.
   * Over that, only addresses that already opened numbers here this minute are refused, so
   * one person flooding can't lock everyone else out; past HARD_CAP_FACTOR times the cap,
   * every new number waits. Joining an open order is never limited, nor is the staff keypad.
   */
  const openedBy = (branchId: string, ip: string) => `new-orders:${branchId}:${addressGroup(ip)}`;

  /**
   * Counts this address's new number before anything is checked, so requests sent at the
   * same moment can't all read "none yet". Returns the count and a way to give it back.
   */
  async function reserveNewOrder(branchId: string, ip: string) {
    const key = openedBy(branchId, ip);
    const count = await counters.up(key, 60_000);
    const release = () => counters.down(key, count);
    return { mine: count.hits, release };
  }

  const openOrderOf = async (branchId: string, number: string, serviceDate: string) =>
    (
      await db
        .select()
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.branchId, branchId),
            eq(schema.orders.number, number),
            eq(schema.orders.serviceDate, serviceDate),
            inArray(schema.orders.status, ["WAITING", "READY"]),
          ),
        )
    )[0];

  async function capNewOrders(
    branchId: string,
    number: string,
    serviceDate: string,
    now: Date,
    mine: number,
  ) {
    const [recent] = await db
      .select({ n: count() })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.branchId, branchId),
          eq(schema.orders.source, "customer"),
          gt(schema.orders.createdAt, new Date(now.getTime() - 60_000)),
        ),
      );
    const n = recent?.n ?? 0;
    if (n < newOrdersPerMinute) return;
    if (await openOrderOf(branchId, number, serviceDate)) return;
    // `mine` includes this request: refuse once it already opened OPENED_BEFORE_REFUSED here
    if (n < newOrdersPerMinute * HARD_CAP_FACTOR && mine <= OPENED_BEFORE_REFUSED) return;
    throw new ApiError(429, "branch_busy", "Lots of orders right now. Try again in a moment.");
  }

  type Settings = z.infer<typeof branchSettingsSchema>;

  function numberOf(settings: Settings, typed: string): string {
    const parsed = parseOrderNumber(typed, settings.numberFormat);
    if (parsed.ok) return parsed.number;
    throw new ApiError(
      400,
      "number_out_of_format",
      "This number does not match the restaurant's order numbers.",
      { reason: parsed.error },
    );
  }

  /**
   * Decision 72: where the counter adds every order, a typed number nobody added opens
   * nothing. Numbered tickets are orders the customer opens, so they stay as they are. Where
   * customers scan first, only the counter makes orders (decision 91).
   */
  const onlyAdded = (settings: Settings) =>
    settings.counter === "first" || (settings.guard === "added" && settings.counter !== "tickets");

  /**
   * Its answer says whether a number is in use, so misses are counted before anything is
   * looked up, and an address with too many hears nothing more.
   */
  async function findAdded(
    request: FastifyRequest,
    branch: typeof schema.branches.$inferSelect,
    number: string,
  ) {
    const key = `missed:${branch.id}:${addressGroup(request.ip)}`;
    const missed = await counters.up(key, MISSES_WINDOW_MS);
    if (missed.hits > MISSES_PER_ADDRESS) {
      throw new ApiError(429, "rate_limited", "Too many numbers. Try again later.");
    }
    const serviceDate = serviceDateFor(branch.timezone, new Date());
    const order = await openOrderOf(branch.id, number, serviceDate);
    if (order) await counters.down(key, missed);
    return order;
  }

  /**
   * Connect: open (or join) today's order for this number. Limited per address, since each
   * new order appears on the staff queue: 30 a minute still lets a whole room on one Wi-Fi
   * connect at once. A ticket (decision 56) names a number staff or ORDORAGO put on the
   * order QR screen: the scan opens that order, and scanning the same code again joins it.
   */
  r.post(
    "/v1/public/branches/:code/connect",
    {
      schema: { params: codeParams, body: connectBody },
      config: { rateLimit: { max: 30, timeWindow: "1 minute", keyGenerator: byGroup } },
    },
    async (request, reply) => {
      const { branch } = await branchByCode(request.params.code);
      const settings = branchSettingsSchema.parse(branch.settings);
      const now = new Date();
      const serviceDate = serviceDateFor(branch.timezone, now);
      let scan: { ticket: string; record: Ticket } | null = null;
      if ("ticket" in request.body) {
        const { ticket } = request.body;
        const record = await orderQr.ticket(ticket);
        if (!record || record.branchId !== branch.id || record.serviceDate !== serviceDate) {
          throw ticketExpired();
        }
        if (record.orderId) {
          const [order] = await db
            .select()
            .from(schema.orders)
            .where(eq(schema.orders.id, record.orderId));
          // A forwarded link is worth nothing once the order is over; a moment for the undo
          const over =
            order?.closedAt && now.getTime() - order.closedAt.getTime() > TICKET_AFTER_MS;
          const givenBack = record.sharedToken && record.sharedToken !== order?.publicToken;
          if (!order || over || givenBack) throw ticketExpired();
          const shared = order.status === "WAITING" ? await confirmOrder(db, live, order) : order;
          return reply.send({ token: shared.publicToken, order: await viewOf(order.id) });
        }
        scan = { ticket, record };
      }
      // A typed number says nothing about where the phone is: a scan does (decision 72)
      if (!scan && settings.place) {
        throw new ApiError(403, "place_needed", "Only inside the restaurant.");
      }
      const typed = "number" in request.body ? request.body.number : (scan?.record.number ?? "");
      // The number format may have changed under a code that was already on the screen
      if (scan && !parseOrderNumber(typed, settings.numberFormat).ok) throw ticketExpired();
      const number = numberOf(settings, typed);
      if (!scan && onlyAdded(settings)) {
        const added = await findAdded(request, branch, number);
        if (!added) throw new ApiError(409, "not_added", "The counter has not added it yet.");
        const order = await joined(request, branch, added, false, null);
        return reply.send({ token: order.publicToken, order: await viewOf(order.id) });
      }
      const { order, created } = await openNumber(request, branch, number, scan);
      return reply
        .status(created ? 201 : 200)
        .send({ token: order.publicToken, order: await viewOf(order.id) });
    },
  );

  /** Opens or joins the order of this number. The number's format is checked before. */
  async function openNumber(
    request: FastifyRequest,
    branch: typeof schema.branches.$inferSelect,
    number: string,
    scan: { ticket: string; record: Ticket } | null,
  ) {
    const now = new Date();
    const serviceDate = serviceDateFor(branch.timezone, now);
    // A paused restaurant takes no new orders; joining one that is open still works
    await requireMayOpen(db, branch.id, number, serviceDate);
    const { mine, release } = await reserveNewOrder(branch.id, request.ip);
    let result: Awaited<ReturnType<typeof insertOrder>>;
    try {
      // Staff put this number on the screen themselves: a flood of made-up numbers must
      // not keep their customer out
      if (scan?.record.mode !== "staff") {
        await capNewOrders(branch.id, number, serviceDate, now, mine);
      }
      result = await insertOrder(db, {
        branchId: branch.id,
        number,
        serviceDate,
        source: "customer",
        actor: customer,
        now,
      });
    } catch (error) {
      await release();
      throw error;
    }
    const { order, created } = result;
    // Joining an open order doesn't count as opening one
    if (!created) await release();
    return { order: await joined(request, branch, order, created, scan), created };
  }

  /** The order is this customer's: the code leaves the screen and staff see it, once. */
  async function joined(
    request: FastifyRequest,
    branch: typeof schema.branches.$inferSelect,
    order: typeof schema.orders.$inferSelect,
    created: boolean,
    scan: { ticket: string; record: Ticket } | null,
  ) {
    // A new order appears on the staff queue at once (customers never see this change)
    // Before the queue hears of the order, so the order QR screen confirms the scan first
    try {
      await orderQr.opened(branch, order, scan);
    } catch (error) {
      // The customer has their order; the code leaves the screen by itself later
      request.log.error({ err: error }, "could not take an opened code off the screen");
    }
    // They typed it or scanned its own code: it is theirs. A new order appears on the staff
    // queue with this, once
    return confirmOrder(db, live, order, created ? "created" : "confirmed");
  }

  const reserveScanned = (ip: string) => async () => {
    const key = `scanned:${addressGroup(ip)}`;
    const count = await counters.up(key, SCANNED_WINDOW_MS);
    const giveBack = () => counters.down(key, count);
    if (count.hits <= SCANNED_PER_ADDRESS) return giveBack;
    await giveBack();
    return null;
  };

  const scanExpired = () => new ApiError(410, "scan_expired", "Scan the code again.");

  /** The phone sees a number and a choice; only a confirmed order comes with its token. */
  async function scanAnswer(result: ScanResult | null) {
    if (!result) throw scanExpired();
    if ("view" in result) return result.view;
    const { order } = result;
    return {
      state: "following",
      token: order.publicToken,
      order: await viewOf(order.id),
      // Opened without a question: the page keeps a way to say "Not my number"
      ...(result.auto ? { direct: true } : {}),
    };
  }

  /** The one printed code (decision 63): opens the order that waits for its scan. */
  r.post(
    "/v1/public/branches/:code/scan",
    {
      schema: { params: codeParams, body: startBody },
      config: { rateLimit: { max: 30, timeWindow: "1 minute", keyGenerator: byGroup } },
    },
    async (request) => {
      const { branch } = await branchByCode(request.params.code);
      const { place } = branchSettingsSchema.parse(branch.settings);
      if (place) {
        const here = request.body?.here;
        if (!here) throw new ApiError(403, "place_needed", "Only inside the restaurant.");
        if (!isInside(place, here)) throw new ApiError(403, "too_far", "Not in the restaurant.");
      }
      if (scansFirst(branch.settings)) {
        return request.body?.direct ? arrive(request, branch) : arriveInApp(request, branch);
      }
      const { scan, result } = await scans.start(branch, reserveScanned(request.ip), {
        inside: !!place,
        direct: request.body?.direct === true,
      });
      return { scan, ...(await scanAnswer(result)) };
    },
  );

  /** A phone scanned first: its number, at once (decision 91). */
  async function arrive(request: FastifyRequest, branch: typeof schema.branches.$inferSelect) {
    const { key, number } = await arrivals.start(branch, arrivedFrom(request, branch.id));
    return { arrival: key, state: "show", number };
  }

  /** Counts the places it holds now, not everyone it brought today: one Wi-Fi is one address. */
  const arrivedFrom = (request: FastifyRequest, branchId: string) =>
    counters.hashed(`arrived:${branchId}:${addressGroup(request.ip)}`);

  /**
   * The iPhone app and the App Clip of 2026-12 don't know this way (decision 93). Their screen
   * "Is 43 yours?" shows the number big and asks again every 3 seconds, so they get their new
   * number there, and the order opens by itself once the counter accepts it.
   */
  async function arriveInApp(request: FastifyRequest, branch: typeof schema.branches.$inferSelect) {
    const { key, number } = await arrivals.start(branch, arrivedFrom(request, branch.id), true);
    return { scan: key, state: "order", number };
  }

  /** What that screen shows next. Null: this scan is no phone at a scan-first counter. */
  async function appAnswer(scan: string) {
    const answer = await arrivals.look(scan).then((state) => state && arrivalAnswer(state));
    return answer && "number" in answer ? { state: "order", number: answer.number } : answer;
  }

  /** The number to show at the counter; once accepted, the order and its token. */
  async function arrivalAnswer(state: ArrivalState | null) {
    if (!state) throw scanExpired();
    if (!("order" in state)) return { state: "show", number: state.number };
    const { order } = state;
    return { state: "following", token: order.publicToken, order: await viewOf(order.id) };
  }

  r.get(
    "/v1/public/arrivals/:arrival",
    {
      schema: { params: arrivalParams },
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
    },
    async (request) => arrivalAnswer(await arrivals.look(request.params.arrival)),
  );

  /** Somebody touched the page, so it will ring: staff need not call this number out. */
  r.post(
    "/v1/public/arrivals/:arrival/rings",
    {
      schema: { params: arrivalParams },
      config: { rateLimit: { max: 60, timeWindow: "1 minute", keyGenerator: byGroup } },
    },
    async (request, reply) => {
      if (!(await arrivals.rings(request.params.arrival))) throw scanExpired();
      return reply.status(204).send();
    },
  );

  /** Asked again every few seconds until confirmed: the order opens by itself when added. */
  r.get(
    "/v1/public/scans/:scan",
    {
      schema: { params: scanParams },
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
    },
    async (request) => {
      const { scan } = request.params;
      return (
        (await appAnswer(scan)) ?? scanAnswer(await scans.look(scan, reserveScanned(request.ip)))
      );
    },
  );

  r.post(
    "/v1/public/scans/:scan",
    {
      schema: { params: scanParams, body: scanBody },
      config: { rateLimit: { max: 60, timeWindow: "1 minute", keyGenerator: byGroup } },
    },
    async (request) => {
      const { scan } = request.params;
      const { action, number } = request.body;
      const atCounter = await appAnswer(scan);
      if (atCounter) {
        // Whatever they tap, only the counter can take the order. A tap says nothing about the
        // app's alerts, so staff still call the number.
        return atCounter;
      }
      if (action === "type") return typeInto(request, scan, number);
      if (action !== "no") mustBeInside(await scans.typing(scan));
      const answer = { yes: scans.confirm, no: scans.refuse, pick: scans.pick }[action];
      return scanAnswer(await answer(scan, number, reserveScanned(request.ip)));
    },
  );

  /** Scanned before the owner turned "only inside" on: that phone is asked now. */
  function mustBeInside(from: Awaited<ReturnType<typeof scans.typing>>) {
    if (typeof from === "string" || from.inside) return;
    if (branchSettingsSchema.parse(from.branch.settings).place) {
      throw new ApiError(403, "place_needed", "Only inside the restaurant.");
    }
  }

  /**
   * A number typed on a phone that scanned here: it was inside, if the restaurant asks for
   * that. A number the counter has not added yet opens by itself once it is.
   */
  async function typeInto(request: FastifyRequest, scan: string, typed: string) {
    const reserve = reserveScanned(request.ip);
    const from = await scans.typing(scan);
    if (from === "over") throw scanExpired();
    if (from === "done") return scanAnswer(await scans.look(scan, reserve));
    const { branch } = from;
    if ((await reviewStatusOfBranch(db, branch.id)) !== "approved") throw scanExpired();
    const settings = branchSettingsSchema.parse(branch.settings);
    const number = numberOf(settings, typed);
    mustBeInside(from);
    const open = async () => (await openNumber(request, branch, number, null)).order;
    if (!onlyAdded(settings)) return scanAnswer(await scans.open(scan, open, reserve));
    // Only counts a miss: the scan itself takes the order, so it takes one and no more
    await findAdded(request, branch, number);
    return scanAnswer(await scans.want(scan, number, reserve));
  }

  /** "Share with a friend": a code or link to the same order, never its private token. */
  r.post(
    "/v1/public/orders/:token/share",
    {
      schema: { params: tokenParams },
      config: { rateLimit: { max: 30, timeWindow: "1 minute", keyGenerator: byGroup } },
    },
    async (request) => {
      const order = await orderByToken(request.params.token);
      if (order.status !== "WAITING" && order.status !== "READY") {
        throw new ApiError(409, "order_closed", "This order is closed.");
      }
      const [branch] = await db
        .select()
        .from(schema.branches)
        .where(eq(schema.branches.id, order.branchId));
      if (!branch) throw notFoundOrder();
      return { ticket: await orderQr.ticketFor(branch, order, order.publicToken) };
    },
  );

  // Status and "I'm coming" are limited per client address, not per token: the token in
  // the path is chosen by the caller, so keying on it would let someone cycling made-up
  // tokens go unthrottled. The limits leave room for a dining room sharing one Wi-Fi.

  /** Status, read by the page on load and after the phone wakes up. */
  r.get(
    "/v1/public/orders/:token",
    {
      schema: { params: tokenParams },
      config: { rateLimit: { max: 300, timeWindow: "1 minute" } },
    },
    async (request) => viewOf((await orderByToken(request.params.token)).id),
  );

  /**
   * Web push (Task 15): a phone hands over its subscription so READY reaches it with the
   * page closed or the phone locked. Stored encrypted (rule 4); only real push services are
   * accepted (the server will send requests to that address). Same phone again: nothing new.
   * The App Clip (Task 20a) hands over its APNs device token the same way, as channel
   * "appclip", and its order card (Task 20b) its own token as "liveactivity": same
   * sealing, limits and verification push. The full iPhone app (Task 21a) uses the same two
   * channels with app "full", sealed with the token so the worker sends to the right app.
   */
  /** The full app's tokens say so; the App Clip's are stored as before. */
  const appOf = (app: IosApp | undefined) => (app === "full" ? { app } : {});

  r.post(
    "/v1/public/orders/:token/subscriptions",
    {
      schema: { params: tokenParams, body: subscribeBodySchema },
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      if (!pushKey) throw new ApiError(503, "push_unavailable", "Alerts are not available.");
      const order = await orderByToken(request.params.token);
      if (order.status !== "WAITING" && order.status !== "READY") {
        throw new ApiError(409, "order_closed", "This order is no longer followed.");
      }
      const body = request.body;
      const { locale } = body;
      // A browser's web push subscription, or the App Clip's APNs token (Task 20a). Both are
      // sealed (rule 4) and found again by a keyed hash; the limits below hold per channel.
      // The order card (Task 20b) has its own token and channel, hashed apart from the App
      // Clip's so one can never be taken for the other.
      const reach =
        "pushToken" in body
          ? {
              channel: "liveactivity" as const,
              address: `apns-liveactivity:${body.pushToken}`,
              sealed: sealSecret(
                pushKey,
                JSON.stringify({ pushToken: body.pushToken, ...appOf(body.app) }),
              ),
            }
          : "deviceToken" in body
            ? {
                channel: "appclip" as const,
                address: `apns:${body.deviceToken}`,
                sealed: sealSecret(
                  pushKey,
                  JSON.stringify({ deviceToken: body.deviceToken, ...appOf(body.app) }),
                ),
              }
            : {
                channel: "webpush" as const,
                address: body.subscription.endpoint,
                sealed: sealSecret(
                  pushKey,
                  JSON.stringify({
                    endpoint: body.subscription.endpoint,
                    keys: body.subscription.keys,
                  }),
                ),
              };
      const sealed = reach.sealed;
      const hash = endpointHash(pushKey, reach.address);
      const outcome = await db.transaction(async (tx) => {
        // One at a time per phone (endpoint), then per order, so parallel requests count right
        // (security review: the limits are checked and written under the same locks)
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${hash}))`);
        // Still by its token: "Not my number" may have given the order back meanwhile
        const [held] = await tx
          .select({ id: schema.orders.id })
          .from(schema.orders)
          .where(
            and(eq(schema.orders.id, order.id), eq(schema.orders.publicToken, order.publicToken)),
          )
          .for("update");
        if (!held) throw notFoundOrder();
        // A real phone follows one order at a time: an endpoint already on other open orders
        // is refused, so subscriptions made once can't be reused against every order
        const elsewhere = await tx
          .selectDistinct({ orderId: schema.subscriptions.orderId })
          .from(schema.subscriptions)
          .innerJoin(schema.orders, eq(schema.orders.id, schema.subscriptions.orderId))
          .where(
            and(
              eq(schema.subscriptions.endpointHash, hash),
              isNull(schema.subscriptions.revokedAt),
              ne(schema.subscriptions.orderId, order.id),
              inArray(schema.orders.status, ["WAITING", "READY"]),
            ),
          );
        if (elsewhere.length >= MAX_OPEN_ORDERS_PER_ENDPOINT) {
          throw new ApiError(409, "too_many_orders", "This phone already follows other orders.");
        }

        const existing = await tx
          .select()
          .from(schema.subscriptions)
          .where(
            and(
              eq(schema.subscriptions.orderId, order.id),
              eq(schema.subscriptions.channel, reach.channel),
              isNull(schema.subscriptions.revokedAt),
            ),
          );
        const same = existing.find((row) => {
          if (row.endpointHash) return row.endpointHash === hash;
          // Every App Clip row has its hash; only old web push rows lack one
          if (reach.channel !== "webpush") return false;
          // Rows from before the hash existed: compare by decrypting
          try {
            const stored = JSON.parse(openSecret(pushKey, row.endpointEncrypted ?? "")) as {
              endpoint?: string;
            };
            return stored.endpoint === reach.address;
          } catch {
            return false;
          }
        });
        if (same) {
          if (same.locale !== locale) {
            await tx
              .update(schema.subscriptions)
              .set({ locale })
              .where(eq(schema.subscriptions.id, same.id));
          }
          // Still unverified (its verification failed earlier): give it another try
          return same.verifiedAt === null ? { retry: same.id } : null;
        }
        // Full: make room rather than refuse (refusing would let anyone with the QR code
        // switch alerts off for others). Unverified subscriptions go first, oldest first:
        // made-up ones never pass verification, so they can only push each other out. A
        // verified phone goes only when all 10 are verified, which takes real browsers.
        if (existing.length >= MAX_PUSH_SUBSCRIPTIONS) {
          // Who makes room, in order (security reviews):
          // 1. unverified for more than a minute, oldest first: a real phone verifies in a
          //    second or two, so these failed or were made up;
          // 2. unverified within their first minute, newest first: a fresh flood only pushes
          //    its own entries out while a real phone's verification runs;
          // 3. verified, oldest first, as a last resort (one endpoint can follow only a few
          //    open orders, so real subscriptions can't be reused against every order).
          const now = Date.now();
          const rank = (row: (typeof existing)[number]) =>
            row.verifiedAt !== null ? 2 : now - row.createdAt.getTime() > VERIFY_GRACE_MS ? 0 : 1;
          const oldest = [...existing]
            .sort((a, b) => {
              const ra = rank(a);
              const rb = rank(b);
              if (ra !== rb) return ra - rb;
              const age = a.createdAt.getTime() - b.createdAt.getTime();
              return ra === 1 ? -age : age;
            })
            .slice(0, existing.length - MAX_PUSH_SUBSCRIPTIONS + 1);
          await tx.delete(schema.subscriptions).where(
            inArray(
              schema.subscriptions.id,
              oldest.map((row) => row.id),
            ),
          );
        }
        const [created] = await tx
          .insert(schema.subscriptions)
          .values({
            orderId: order.id,
            channel: reach.channel,
            endpointEncrypted: sealed,
            endpointHash: hash,
            locale,
          })
          .returning({ id: schema.subscriptions.id });
        return created ? { id: created.id } : null;
      });
      // The worker sends the first, quiet push that proves the subscription is real (rule 2:
      // only the worker sends). Queued after the commit, so the job always finds the row.
      if (outcome && "id" in outcome) {
        await schedulePushVerify(db, { subscriptionId: outcome.id });
      } else if (outcome && "retry" in outcome) {
        await schedulePushVerify(db, { subscriptionId: outcome.retry }, { again: true });
      }
      return reply.status(201).send({ status: "subscribed" });
    },
  );

  /** "I'm coming". Any phone following the order may tap it; the first time counts. */
  r.post(
    "/v1/public/orders/:token/acknowledge",
    {
      schema: { params: tokenParams },
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request) => {
      const order = await orderByToken(request.params.token);
      const result = await applyOrderTransition(db, order.id, (s) =>
        acknowledge(s, new Date(), customer),
      );
      if (!result.ok && result.error.code !== "already_acknowledged") {
        if (result.error.code === "order_not_found") throw notFoundOrder();
        throw new ApiError(409, result.error.code, `This order cannot do that now.`);
      }
      return viewOf(order.id);
    },
  );

  /**
   * The customer's private 1-5 star rating (docs/design/review-links.html), for the owner
   * only. Allowed once the order is collected, for as long as the phone keeps the order
   * (a day); a new rating replaces the last one. Never shown back to other phones.
   */
  r.post(
    "/v1/public/orders/:token/rating",
    {
      schema: { params: tokenParams, body: ratingSchema },
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const order = await orderByToken(request.params.token);
      const now = new Date();
      const collectedAt = order.collectedAt?.getTime() ?? 0;
      if (order.status !== "COLLECTED" || now.getTime() - collectedAt > RATING_WINDOW_MS) {
        throw new ApiError(409, "not_ratable", "This order cannot be rated now.");
      }
      const key = `rated:${order.branchId}:${addressGroup(request.ip)}`;
      // Orders are counted, not taps: rating the same order again is always fine
      const thisOrder = `${key}:${order.id}`;
      if ((await counters.read(thisOrder)).hits === 0) {
        const count = await counters.up(key, RATING_WINDOW_MS);
        if (count.hits > RATINGS_PER_ADDRESS) {
          await counters.down(key, count);
          throw new ApiError(429, "rate_limited", "Too many ratings from here today.");
        }
        // Marked only once it is allowed, so a refused order is never let through later. Two
        // taps at once both get here: the second gives its count back
        if ((await counters.up(thisOrder, RATING_WINDOW_MS)).hits > 1) {
          await counters.down(key, count);
        }
      }
      await db
        .update(schema.orders)
        .set({ rating: request.body.rating, ratedAt: now })
        .where(
          sql`${schema.orders.id} = ${order.id} and ${schema.orders.status} = 'COLLECTED'
            and ${schema.orders.collectedAt} > now() - make_interval(secs => ${RATING_WINDOW_MS / 1000})`,
        );
      return reply.status(204).send();
    },
  );

  /**
   * Live updates for one order: the current view first, then each change. Pages refetch the
   * status before trusting the stream after a wake-up (CLAUDE.md rule 9); the first event
   * also covers a change between that refetch and the connection. A finished order answers
   * 204, which tells the browser to stop reconnecting.
   */
  r.get(
    "/v1/public/orders/:token/stream",
    {
      schema: { params: tokenParams },
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const order = await orderByToken(request.params.token);
      const now = Date.now();
      const first = await loadCustomerView(db, order.id);
      if (!first || isOver(first, now)) return reply.status(204).send();

      const stream = live.openStream(reply);
      let last = "";
      let endTimer: NodeJS.Timeout | undefined;
      const show = (result: CustomerViewResult | undefined) => {
        if (!result || stream.closed) return;
        // "Not my number" gave the order back: this phone follows it no longer
        if (result.token !== order.publicToken) {
          stream.close();
          return;
        }
        const json = JSON.stringify(result.view);
        // At least once from the outbox, and queue changes reach everyone: send only news
        if (json !== last) {
          last = json;
          stream.send("order", result.view);
        }
        clearTimeout(endTimer);
        endTimer = undefined;
        if (result.endsAt) {
          // Closed for good (or once the undo after COLLECTED runs out): the page stops here
          const wait = Math.max(0, result.endsAt.getTime() - Date.now());
          endTimer = setTimeout(() => stream.finish("end"), wait);
        }
      };

      let stop: (() => Promise<void>) | undefined;
      stream.onClose(() => {
        clearTimeout(endTimer);
        void stop?.();
      });
      try {
        const stopWatching = await live.customers.watch(order, show);
        if (stream.closed) await stopWatching();
        else stop = stopWatching;
      } catch (error) {
        request.log.error({ err: error }, "could not start a customer stream");
        stream.close();
      }
      return reply;
    },
  );
}

/** Nothing can change for the customer any more (cancelled, expired, or collected > 2 min ago). */
const isOver = (result: CustomerViewResult, now: number) =>
  result.endsAt !== null && result.endsAt.getTime() <= now;
