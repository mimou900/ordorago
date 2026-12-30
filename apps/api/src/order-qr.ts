// What the order QR screen offers the next customer (decision 56,
// docs/plans/2026-12-22-order-qr-screen.md): one number at a time per location, with a random
// ticket the QR code carries. Scanning creates or joins the order; until then nothing exists
// but a short-lived entry (short-lived.ts), so a typo or a customer who walks away leaves no
// trace in the queue. Losing it loses only the code on screen: staff type the number again,
// or the automatic count carries on from today's newest order.
import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, isNull, schema, type Database } from "@ordorago/db";
import { nextOrderNumber, parseOrderNumber } from "@ordorago/shared/number-format";
import { branchSettingsSchema, type OrderQrMode } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { Live } from "./live/index.ts";
import type { ShortLived } from "./short-lived.ts";

type Branch = typeof schema.branches.$inferSelect;

/** A code still opens its order for this long after it was shown (a slow phone). */
const TICKET_SECONDS = 15 * 60;
/** Once scanned, for this long: retries and a friend's phone, not a photo of the screen. */
const USED_TICKET_SECONDS = 3 * 60;
/** Staff mode: a code nobody scans leaves the screen after this. */
const STAFF_OFFER_MS = 3 * 60_000;
/** Automatic mode: the code waits for the next customer, with a fresh ticket this often. */
const AUTO_OFFER_MS = 10 * 60_000;
/** "Order 034 is on your phone" is news for this long, for a screen that reconnects. */
const SCANNED_MS = 10_000;
/** Longer than a service day, so the automatic count survives a quiet afternoon. */
const STATE_SECONDS = 36 * 60 * 60;

/** Same letters as the counter codes: no look-alikes. 12 of 31 is about 59 random bits. */
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const TICKET_LENGTH = 12;
export const TICKET = new RegExp(`^[${ALPHABET}]{${TICKET_LENGTH}}$`);
export const newTicket = () =>
  Array.from({ length: TICKET_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export interface Ticket {
  branchId: string;
  number: string;
  serviceDate: string;
  mode: OrderQrMode;
  /** The order the first scan opened: later scans of the same code join it, never a new one. */
  orderId: string | null;
  /** A customer's share: worth nothing once they gave the order back (its token is new then). */
  sharedToken?: string;
}

interface Offer {
  number: string;
  ticket: string;
  serviceDate: string;
  mode: OrderQrMode;
  at: number;
}

interface State {
  offer: Offer | null;
  scanned: { number: string; at: number } | null;
  /** The last number offered, for the automatic count. */
  last: { number: string; serviceDate: string } | null;
}

const EMPTY: State = { offer: null, scanned: null, last: null };

/** What staff tablets see. Never the ticket: only the screen's QR code carries it. */
export interface OrderQrStaffView {
  /** An order QR screen is set up here; without one the tablet shows nothing about it. */
  screen: boolean;
  mode: OrderQrMode;
  number: string | null;
}

/** What the order QR screen sees. */
export interface OrderQrScreenView {
  mode: OrderQrMode;
  offer: { number: string; ticket: string } | null;
  scanned: { id: number; number: string } | null;
}

export type OrderQr = ReturnType<typeof createOrderQr>;

export function createOrderQr(deps: { db: Database; live: Live; store: ShortLived }) {
  const { db, live, store } = deps;
  const stateKey = (branchId: string) => `order-qr:${branchId}`;
  const ticketKey = (ticket: string) => `order-qr-ticket:${ticket}`;

  const modeOf = (branch: Branch) => branchSettingsSchema.parse(branch.settings).orderQr;

  const readState = async (branchId: string) =>
    (await store.get<State>(stateKey(branchId)))?.value ?? EMPTY;

  /** Applies `change` to the state, again if another request got there first. */
  async function update(
    branchId: string,
    change: (state: State) => Promise<State | null> | State | null,
  ): Promise<boolean> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seen = await store.get<State>(stateKey(branchId));
      const next = await change(seen?.value ?? EMPTY);
      if (!next) return false;
      if (await store.swap(stateKey(branchId), seen, next, STATE_SECONDS)) return true;
    }
    throw new Error("the order QR state kept changing");
  }

  /** The ticket's own record, or null when unknown or too old. */
  async function readTicket(ticket: string): Promise<Ticket | null> {
    if (!TICKET.test(ticket)) return null;
    return (await store.get<Ticket>(ticketKey(ticket)))?.value ?? null;
  }

  async function makeOffer(
    branch: Branch,
    number: string,
    mode: OrderQrMode,
    now: Date,
  ): Promise<Offer> {
    const serviceDate = serviceDateFor(branch.timezone, now);
    const ticket = newTicket();
    const stored: Ticket = { branchId: branch.id, number, serviceDate, mode, orderId: null };
    await store.swap(ticketKey(ticket), null, stored, TICKET_SECONDS);
    return { number, ticket, serviceDate, mode, at: now.getTime() };
  }

  const isFresh = (offer: Offer, now: Date) =>
    now.getTime() - offer.at < (offer.mode === "staff" ? STAFF_OFFER_MS : AUTO_OFFER_MS);

  async function openNumbers(branchId: string, serviceDate: string) {
    const rows = await db
      .select({ number: schema.orders.number })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.branchId, branchId),
          eq(schema.orders.serviceDate, serviceDate),
          inArray(schema.orders.status, ["WAITING", "READY"]),
        ),
      );
    return new Set(rows.map((r) => r.number));
  }

  async function newestNumber(branchId: string, serviceDate: string) {
    const [row] = await db
      .select({ number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.branchId, branchId), eq(schema.orders.serviceDate, serviceDate)))
      .orderBy(desc(schema.orders.createdAt))
      .limit(1);
    return row?.number ?? null;
  }

  /** The automatic offer after `state`: `keep` renews the same number's code. */
  async function autoOffer(branch: Branch, state: State, now: Date, keep: boolean) {
    const { numberFormat, counter } = branchSettingsSchema.parse(branch.settings);
    // They scan the printed code and get a number there (decision 91): never two for one order
    if (counter === "first") return null;
    const serviceDate = serviceDateFor(branch.timezone, now);
    const taken = await openNumbers(branch.id, serviceDate);
    const current = state.offer?.serviceDate === serviceDate ? state.offer.number : null;
    if (keep && current && !taken.has(current) && parseOrderNumber(current, numberFormat).ok) {
      return makeOffer(branch, current, "auto", now);
    }
    const last =
      state.last?.serviceDate === serviceDate
        ? state.last.number
        : await newestNumber(branch.id, serviceDate);
    const number = nextOrderNumber(numberFormat, last, taken);
    return number ? makeOffer(branch, number, "auto", now) : null;
  }

  const withOffer = (state: State, offer: Offer | null): State => ({
    ...state,
    offer,
    last: offer ? { number: offer.number, serviceDate: offer.serviceDate } : state.last,
  });

  const hasScreen = async (branchId: string) =>
    (
      await db
        .select({ id: schema.devices.id })
        .from(schema.devices)
        .where(
          and(
            eq(schema.devices.branchId, branchId),
            eq(schema.devices.mode, "order_qr"),
            isNull(schema.devices.revokedAt),
          ),
        )
        .limit(1)
    ).length > 0;

  /**
   * Puts the state right: an old code, one from another mode or day, or (automatic) a number
   * someone opened meanwhile by typing it. Tells every screen if anything changed.
   */
  async function refresh(branch: Branch): Promise<void> {
    const mode = modeOf(branch);
    const { numberFormat, counter } = branchSettingsSchema.parse(branch.settings);
    const changed = await update(branch.id, async (state) => {
      const now = new Date();
      const { offer } = state;
      const today = serviceDateFor(branch.timezone, now);
      const good =
        offer !== null &&
        offer.mode === mode &&
        !(mode === "auto" && counter === "first") &&
        offer.serviceDate === today &&
        isFresh(offer, now) &&
        parseOrderNumber(offer.number, numberFormat).ok;
      if (mode === "staff") return offer && !good ? withOffer(state, null) : null;
      if (good && !(await openNumbers(branch.id, today)).has(offer.number)) return null;
      const next = await autoOffer(branch, state, now, offer?.mode === "auto");
      return next || offer ? withOffer(state, next) : null;
    });
    if (changed) await live.publishOrderQr(branch.id);
  }

  return {
    hasScreen,
    refresh,

    /** The owner saved new settings: fix the code, and tell staff tablets of the new mode. */
    async settingsChanged(branch: Branch) {
      if (!(await hasScreen(branch.id))) return;
      await refresh(branch);
      await live.publishOrderQr(branch.id);
    },

    /** Staff typed this number (already checked against the format): show its code. */
    async show(branch: Branch, number: string) {
      const offer = await makeOffer(branch, number, "staff", new Date());
      await update(branch.id, (state) => withOffer(state, offer));
      await live.publishOrderQr(branch.id);
    },

    /** Takes the code off the screen. If nobody used it yet, it stops working too. */
    async hide(branch: Branch) {
      let ticket: string | null = null;
      const changed = await update(branch.id, (state) => {
        ticket = state.offer?.ticket ?? null;
        return state.offer ? withOffer(state, null) : null;
      });
      if (!changed || !ticket) return;
      const seen = await store.get<Ticket>(ticketKey(ticket));
      // A scan at this very moment wins: its code stays, for a retry or a friend's phone
      if (seen && !seen.value.orderId) await store.remove(ticketKey(ticket), seen);
      await live.publishOrderQr(branch.id);
    },

    /**
     * Automatic mode: the customer didn't scan `shown`, move on. Naming the number means two
     * tablets tapping at once skip one number, not two.
     */
    async skip(branch: Branch, shown: string) {
      const changed = await update(branch.id, async (state) =>
        state.offer?.mode === "auto" && state.offer.number === shown
          ? withOffer(state, await autoOffer(branch, state, new Date(), false))
          : null,
      );
      if (changed) await live.publishOrderQr(branch.id);
    },

    ticket: readTicket,

    /**
     * A code for one order that exists: staff turn it to the customer when it is very busy, a
     * customer shows or sends it to a friend (decision 63). It never carries the order's token.
     */
    async ticketFor(
      branch: Branch,
      order: { id: string; number: string; serviceDate: string },
      sharedToken?: string,
    ) {
      const ticket = newTicket();
      const record: Ticket = {
        branchId: branch.id,
        number: order.number,
        serviceDate: order.serviceDate,
        mode: "staff",
        orderId: order.id,
        ...(sharedToken ? { sharedToken } : {}),
      };
      await store.swap(ticketKey(ticket), null, record, TICKET_SECONDS);
      return ticket;
    },

    /**
     * A phone opened this order, with the code (`scan`) or by typing its number: the number
     * leaves the screen, so nobody else joins it by mistake. A scan is confirmed even when
     * the offer has moved on already (the order itself makes `refresh` skip its number).
     */
    async opened(
      branch: Branch,
      order: { id: string; number: string; serviceDate: string },
      scan: { ticket: string; record: Ticket } | null,
    ) {
      if (scan) {
        const used: Ticket = { ...scan.record, orderId: order.id };
        await store.replace(ticketKey(scan.ticket), used, USED_TICKET_SECONDS);
      }
      const changed = await update(branch.id, async (state) => {
        const now = new Date();
        const { offer } = state;
        const shown = offer?.number === order.number && offer.serviceDate === order.serviceDate;
        if (!shown && !scan) return null;
        // Two phones scanning together are one piece of news
        const told =
          state.scanned?.number === order.number && now.getTime() - state.scanned.at < SCANNED_MS;
        if (!shown && told) return null;
        const next = !shown
          ? offer
          : modeOf(branch) === "auto"
            ? await autoOffer(branch, state, now, false)
            : null;
        return {
          ...withOffer(state, next),
          scanned: told ? state.scanned : { number: order.number, at: now.getTime() },
        };
      });
      if (changed) await live.publishOrderQr(branch.id);
    },

    async staffView(branch: Branch): Promise<OrderQrStaffView> {
      const mode = modeOf(branch);
      const { offer } = await readState(branch.id);
      const shown = offer && offer.mode === mode && isFresh(offer, new Date());
      return {
        screen: await hasScreen(branch.id),
        mode,
        number: shown ? offer.number : null,
      };
    },

    async screenView(branch: Branch): Promise<OrderQrScreenView> {
      const mode = modeOf(branch);
      const now = new Date();
      const { offer, scanned } = await readState(branch.id);
      return {
        mode,
        offer:
          offer && offer.mode === mode && isFresh(offer, now)
            ? { number: offer.number, ticket: offer.ticket }
            : null,
        scanned:
          scanned && now.getTime() - scanned.at < SCANNED_MS
            ? { id: scanned.at, number: scanned.number }
            : null,
      };
    },
  };
}
