"use client";

// The staff screen on a shared tablet, a computer or a staff phone
// (docs/design/staff-rush.html, decisions 64 and 85). The device acts with its own key; the queue
// follows the branch's live stream, read through fetch so the key can travel in a header.
// One tap on a number is the whole job, numbers never move under a finger, and one line always
// says what just happened or what to do.
// Every action waits for the server: no fake progress (CLAUDE.md rule 10), and the 3-second
// READY window is the server's own. Offline taps are saved on the device and sent in order
// when the connection is back (docs/ux.md §3 rule 6).
import type { Locale } from "@ordorago/shared/locales";
import { READY_UNDO_WINDOW_MS, type CancelReason } from "@ordorago/shared/orders";
import { ACCEPT_UNDO_MS } from "@ordorago/shared/arrivals";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import { NightPage } from "@/components/Night";
import { Wordmark } from "@/components/Wordmark";
import { API_URL, ApiError } from "@/lib/api";
import {
  deviceApi,
  deviceHeaders,
  forgetKey,
  savedKey,
  screenPath,
  type DeviceInfo,
} from "@/staff/device";
import {
  applyOrder,
  columns,
  isOpen,
  keepPlaces,
  keypadAction,
  lateOrders,
  numberToAdd,
  QUIET_MS,
  waitingForScan,
  withoutPhone,
  type StaffOrder,
  callOut,
  type Arrival,
  type Arrivals,
} from "@/staff/queue";
import { confirmClick, saveMuted, savedMuted } from "@/staff/sound";
import { readStream, StreamRefused, RETURN_MS } from "@/staff/sse";
import {
  isNetworkError,
  loadTaps,
  saveTaps,
  savedFor,
  sendTaps,
  type SavedTap,
  type TapKind,
} from "@/staff/taps";
import { CancelDialog } from "./CancelDialog";
import { CodeDialog } from "./CodeDialog";
import { HistoryList } from "./History";
import { Keypad } from "./Keypad";
import { ArrivalTile, LeftTile, OrderTile, SavedTile } from "./OrderTile";
import { ProblemSheet, type Problem } from "./ProblemSheet";
import { Practice, PracticeIntro, practiceSeen, rememberPractice } from "./Practice";
import { SayLine, type Say } from "./SayLine";
import { StaffBar } from "./StaffBar";
import { Connection, StaffTools, TopBar } from "./StaffHeader";
import { StaffLists } from "./StaffLists";
import "./staff.css";

/** What the last tap did, said in the line for a moment, with its Undo while there is one. */
interface Notice {
  key: string;
  what:
    | "calling"
    | "callOut"
    | "given"
    | "added"
    | "back"
    | "early"
    | "never"
    | "reopened"
    | "gone"
    | "saved"
    | "sent"
    | "quiet"
    | "accepted"
    | "noPhone"
    | "unaccepted";
  number: string;
  undo?: StaffOrder;
  ms: number;
}
const NOTICE_MS = 5_000;
/** Given can be undone for 2 minutes in History; the line needs its place back sooner. */
const GIVEN_MS = 10_000;
/** Shown shorter than the server allows, so a tap at the last moment still counts. */
const ACCEPTED_MS = ACCEPT_UNDO_MS - 5_000;

type Phase = "loading" | "notSetUp" | "signedOut" | "queue";

/** What the customer's order QR screen shows (decision 56). */
interface OrderQrState {
  /** A screen is set up here; without one nothing about it shows. */
  screen: boolean;
  mode: "staff" | "auto";
  number: string | null;
}

/** Two missed heartbeats (25 s each) and a margin: the stream is stuck, open a new one. */
const STALL_MS = 60_000;
/**
 * The places of a list's tiles. They close up only once nobody has touched the screen, and
 * nothing has changed, for QUIET_MS.
 */
function usePlaces(ids: readonly string[], lastTouch: React.RefObject<number>): string[] {
  const [places, setPlaces] = useState<string[]>([]);
  const kept = keepPlaces(places, ids);
  const now = ids.join();
  const shown = kept.join();
  useEffect(() => {
    if (shown === now) {
      setPlaces((current) => (current.join() === now ? current : now ? now.split(",") : []));
      return;
    }
    setPlaces(shown.split(","));
    const changed = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - Math.max(changed, lastTouch.current) < QUIET_MS) return;
      setPlaces(now ? now.split(",") : []);
    }, 250);
    return () => clearInterval(timer);
  }, [lastTouch, now, shown]);
  return kept;
}

/** ORDORAGO paused this restaurant (decision 65): no new orders, open ones can be finished. */
const isPaused = (e: unknown) => e instanceof ApiError && e.code === "restaurant_paused";

export function StaffQueue({ locales }: { locales: readonly Locale[] }) {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const [phase, setPhase] = useState<Phase>("loading");
  const [key, setKey] = useState<string | null>(null);
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [orderQr, setOrderQr] = useState<OrderQrState | null>(null);
  /** The phones to accept, where customers scan first; null elsewhere, undefined until known. */
  const [arrivals, setArrivals] = useState<Arrivals | null | undefined>();
  const [live, setLive] = useState(false);
  const [offline, setOffline] = useState(false);
  const [taps, setTapsState] = useState<SavedTap[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [cancelFor, setCancelFor] = useState<StaffOrder | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  /** The keypad, opened for any number or to cancel one. */
  const [pad, setPad] = useState<"any" | "cancel" | Arrival | null>(null);
  const [problems, setProblems] = useState(false);
  const [practice, setPractice] = useState<"intro" | "on" | null>(null);
  const [lastNumber, setLastNumber] = useState<string | null>(null);
  /** Orders this screen added: another till's customers are never skipped from here. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [code, setCode] = useState<{ order: StaffOrder; ticket: string } | null>(null);
  const [history, setHistory] = useState<StaffOrder[] | null>(null);
  const lineButton = useRef<HTMLButtonElement>(null);
  const padOpener = useRef<HTMLElement | null>(null);
  const lastTouch = useRef(0);

  const setTaps = useCallback((update: (taps: SavedTap[]) => SavedTap[]) => {
    setTapsState((current) => {
      const next = update(current);
      saveTaps(next);
      return next;
    });
  }, []);

  /** Says what a tap did: in the line, and once to a screen reader (rule 6). */
  const tell = useCallback(
    (what: Notice["what"], number: string, undo?: StaffOrder, ms = NOTICE_MS) => {
      setNotice({
        key: `${what}-${number}-${Date.now()}`,
        what,
        number,
        ms,
        ...(undo ? { undo } : {}),
      });
      setAnnounce(t.markup(`line.${what}`, { number, b: (chunks) => chunks }));
    },
    [t],
  );
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.ms);
    return () => clearTimeout(timer);
  }, [notice]);

  const signOut = useCallback(() => {
    forgetKey();
    setKey(null);
    setInfo(null);
    setPhase("signedOut");
  }, []);

  // Who this device is: its key, then its branch from the API
  useEffect(() => {
    setMuted(savedMuted());
    setTapsState(loadTaps());
    const saved = savedKey();
    if (!saved) {
      setPhase("notSetUp");
      return;
    }
    setKey(saved);
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      deviceApi<DeviceInfo>(saved, "/v1/device").then(
        (result) => {
          if (stopped) return;
          // A customer screen's key belongs on its own page
          if (result.device.mode !== "queue")
            return window.location.replace(screenPath(result.device.mode));
          setInfo(result);
          setPhase("queue");
          if (!practiceSeen()) setPractice("intro");
        },
        (e: unknown) => {
          if (stopped) return;
          if (e instanceof ApiError && e.status === 401) return signOut();
          // Offline or the API restarting: try again, the screen says it is loading
          retry = setTimeout(load, 3_000);
        },
      );
    void load();
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, [signOut]);

  // The browser's own idea of the network: the banner shows at once when it drops
  useEffect(() => {
    const down = () => setOffline(true);
    window.addEventListener("offline", down);
    if (navigator.onLine === false) setOffline(true);
    return () => window.removeEventListener("offline", down);
  }, []);

  // The live queue: the open queue first, then every change. Reconnects when the stream
  // ends, stalls, or the device wakes up or comes back online (CLAUDE.md rule 9).
  const branchId = info?.branch.id;
  useEffect(() => {
    if (!key || !branchId) return;
    let stopped = false;
    let controller: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let gap: ReturnType<typeof setTimeout> | undefined;
    let noQr: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let lastEvent = Date.now();

    const connect = () => {
      if (stopped) return;
      clearTimeout(retry);
      controller?.abort();
      const current = new AbortController();
      controller = current;
      lastEvent = Date.now();
      let first = true;
      let liveSince = Infinity;
      let routine = false;
      readStream(
        `${API_URL}/v1/branches/${branchId}/stream`,
        { headers: deviceHeaders(key), signal: current.signal },
        (event) => {
          lastEvent = Date.now();
          if (event.event === "queue") {
            const queue = (JSON.parse(event.data) as { orders: StaffOrder[] }).orders;
            setOrders(queue.filter(isOpen));
            // A new stream tells of the order QR screen again at once, if there still is one
            if (first) {
              liveSince = Date.now();
              clearTimeout(noQr);
              noQr = setTimeout(() => setOrderQr(null), 1_000);
            }
            first = false;
            clearTimeout(gap);
            setLive(true);
            setOffline(false);
            attempt = 0;
          } else if (event.event === "order") {
            const order = JSON.parse(event.data) as StaffOrder;
            setOrders((previous) => applyOrder(previous, order));
          } else if (event.event === "arrivals") {
            setArrivals(JSON.parse(event.data) as Arrivals | null);
          } else if (event.event === "order-qr") {
            clearTimeout(noQr);
            setOrderQr(JSON.parse(event.data) as OrderQrState);
          }
        },
      )
        .then(() => {
          routine = Date.now() - liveSince > RETURN_MS;
        })
        .catch((e: unknown) => {
          if (e instanceof StreamRefused && e.status === 401) {
            stopped = true;
            signOut();
          } else if (isNetworkError(e)) {
            setOffline(true);
          }
        })
        .finally(() => {
          if (stopped || current !== controller) return;
          clearTimeout(gap);
          if (routine) {
            gap = setTimeout(() => setLive(false), RETURN_MS);
            connect();
            return;
          }
          setLive(false);
          attempt += 1;
          retry = setTimeout(connect, Math.min(10_000, 1_000 * attempt));
        });
    };

    const wake = () => {
      if (document.visibilityState === "visible") {
        attempt = 0;
        connect();
      }
    };
    const watchdog = setInterval(() => {
      if (Date.now() - lastEvent > STALL_MS) connect();
    }, 10_000);
    connect();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      controller?.abort();
      clearTimeout(retry);
      clearTimeout(gap);
      clearTimeout(noQr);
      clearInterval(watchdog);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [key, branchId, signOut]);

  // Saved taps go out, in order, as soon as the stream is live again
  const sending = useRef(false);
  useEffect(() => {
    if (!key || !live || offline || taps.length === 0 || sending.current) return;
    sending.current = true;
    let dropped = false;
    void sendTaps(
      taps,
      async (tap) => {
        const result = await deviceApi<StaffOrder>(key, tap.path, {
          method: "POST",
          ...(tap.body === undefined ? {} : { body: tap.body }),
        });
        setOrders((previous) => applyOrder(previous, result));
        // Sent: off the device at once, so a reload never sends it twice
        setTaps((current) => current.filter((x) => x.id !== tap.id));
      },
      (tap, e) => {
        if (e instanceof ApiError && e.status === 401) signOut();
        dropped = true;
        setError(t("offline.dropped", { number: tap.number }));
        setTaps((current) => current.filter((x) => x.id !== tap.id));
      },
    )
      .then((left) => {
        if (left.length > 0) setOffline(true);
        else if (!dropped) tell("sent", "");
      })
      .finally(() => {
        sending.current = false;
      });
  }, [key, live, offline, taps, setTaps, signOut, t, tell]);

  // A clock for the real minutes on the tiles
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  // The newest order's number, also after it is closed: "Add" goes on from there
  const newest = orders.at(-1)?.number;
  useEffect(() => {
    if (newest !== undefined) setLastNumber(newest);
  }, [newest]);

  // Any touch, anywhere: tiles wait for a quiet moment before they close up
  useEffect(() => {
    const touched = () => {
      lastTouch.current = Date.now();
    };
    window.addEventListener("pointerdown", touched);
    return () => window.removeEventListener("pointerdown", touched);
  }, []);

  /**
   * After a tap, the card may have moved to another column or left the queue. If focus was
   * on it, it would be lost: move it to the card's new place, else to `fallback`.
   */
  const keepFocus = useCallback((orderId: string, fallback?: () => HTMLElement | null) => {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      const card = document.querySelector<HTMLElement>(`[data-order-id="${orderId}"]`);
      (card ?? fallback?.())?.focus();
    });
  }, []);

  /**
   * Sends one action. The stream brings the change to every device, this one included.
   * Offline, a tap of `kind` is saved and sent later ("saved"), one without a kind is not; a
   * refusal shows in words.
   */
  const act = useCallback(
    async (
      kind: TapKind | null,
      order: { id: string | null; number: string },
      path: string,
      body?: unknown,
    ): Promise<StaffOrder | "saved" | null> => {
      if (!key) return null;
      const id = order.id ?? "bar";
      setBusy((b) => new Set(b).add(id));
      setError(null);
      try {
        const result = await deviceApi<StaffOrder>(key, path, {
          method: "POST",
          ...(body === undefined ? {} : { body }),
        });
        setOrders((previous) => applyOrder(previous, result));
        return result;
      } catch (e) {
        if (isNetworkError(e)) {
          setOffline(true);
          if (kind === null) {
            setError(t("errors.generic"));
            return null;
          }
          const tap: SavedTap = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            kind,
            orderId: order.id,
            number: order.number,
            path,
            ...(body === undefined ? {} : { body }),
            at: Date.now(),
          };
          setTaps((current) => [...current, tap]);
          tell("saved", order.number);
          return "saved";
        }
        if (e instanceof ApiError && e.status === 401) signOut();
        else if (e instanceof ApiError && e.code === "arrival_gone")
          setError(t("errors.arrivalGone", { number: order.number }));
        else if (e instanceof ApiError && e.code === "number_taken")
          setError(t("errors.numberTaken"));
        else if (e instanceof ApiError && e.code === "undo_window_over")
          setError(t("errors.tooLate", { number: order.number }));
        else if (e instanceof ApiError && e.code === "already_sent")
          setError(t("errors.alreadySent", { number: order.number }));
        else if (e instanceof ApiError && e.status === 409)
          setError(t("errors.changed", { number: order.number }));
        else setError(t(isPaused(e) ? "errors.paused" : "errors.generic"));
        return null;
      } finally {
        setBusy((b) => {
          const next = new Set(b);
          next.delete(id);
          return next;
        });
      }
    },
    [key, setTaps, signOut, t, tell],
  );

  const ready = useCallback(
    async (order: StaffOrder) => {
      if (!muted) confirmClick();
      const result = await act("ready", order, `/v1/orders/${order.id}/ready`);
      if (result && result !== "saved")
        tell(
          withoutPhone(result) ? "callOut" : callOut(result) ? "quiet" : "calling",
          order.number,
          result,
          READY_UNDO_WINDOW_MS,
        );
      keepFocus(order.id);
    },
    [act, keepFocus, muted, tell],
  );
  const undo = useCallback(
    async (order: StaffOrder) => {
      const result = await act("undo", order, `/v1/orders/${order.id}/undo`);
      if (result && result !== "saved") tell("back", order.number);
      keepFocus(order.id);
    },
    [act, keepFocus, tell],
  );
  const collected = useCallback(
    async (order: StaffOrder) => {
      const result = await act("collected", order, `/v1/orders/${order.id}/collected`);
      if (result && result !== "saved") tell("given", order.number, result, GIVEN_MS);
      keepFocus(order.id, () => lineButton.current);
    },
    [act, keepFocus, tell],
  );
  const notReady = useCallback(
    async (order: StaffOrder) => {
      const result = await act("recall", order, `/v1/orders/${order.id}/recall`);
      // Only a phone can say sorry
      if (result && result !== "saved") tell(withoutPhone(result) ? "back" : "early", order.number);
      keepFocus(order.id);
    },
    [act, keepFocus, tell],
  );
  const neverCame = useCallback(
    async (order: StaffOrder) => {
      // Never saved for later: sent late, it could close an order that is ready again, and this
      // has no undo
      const result = await act(null, order, `/v1/orders/${order.id}/not-collected`);
      if (result) tell("never", order.number);
      keepFocus(order.id, () => document.getElementById("main"));
    },
    [act, keepFocus, tell],
  );
  const undoCollected = useCallback(
    async (order: StaffOrder) => {
      const result = await act("undo", order, `/v1/orders/${order.id}/undo`);
      if (result) {
        if (result !== "saved") tell("reopened", order.number);
        setHistory((h) => h?.filter((o) => o.id !== order.id) ?? null);
        keepFocus(order.id);
      }
    },
    [act, keepFocus, tell],
  );
  const dropSaved = useCallback(
    (tap: SavedTap) => {
      setTaps((current) => current.filter((x) => x.id !== tap.id));
      setNotice(null);
      if (tap.orderId) keepFocus(tap.orderId);
    },
    [keepFocus, setTaps],
  );

  /** Cancelling (frame S4): only online, with a staff PIN; the API says who it was. */
  const cancel = useCallback(
    async (order: StaffOrder, pin: string, reason: CancelReason) => {
      if (!key) return;
      try {
        const result = await deviceApi<StaffOrder>(key, `/v1/orders/${order.id}/cancel`, {
          method: "POST",
          body: { confirmed: true, reason, pin },
        });
        setOrders((previous) => applyOrder(previous, result));
        setCancelFor(null);
        tell("gone", order.number);
        keepFocus(order.id, () => document.getElementById("main"));
      } catch (e) {
        if (e instanceof ApiError && (e.code === "pin_wrong" || e.code === "pin_locked")) throw e;
        if (e instanceof ApiError && e.status === 401) signOut();
        else if (isNetworkError(e)) setOffline(true);
        setError(t("errors.generic"));
        throw e;
      }
    },
    [keepFocus, key, signOut, t, tell],
  );

  const format = info?.branch.settings.numberFormat;
  const action = useMemo(
    () => (format ? keypadAction(digits, format, orders) : ({ kind: "empty" } as const)),
    [digits, format, orders],
  );
  /** Added here and not scanned yet: the next order added here takes their place. */
  const unscanned = waitingForScan(orders, now);
  const skipping = unscanned.filter((o) => added.has(o.id));
  const skipIds = skipping.map((o) => o.id).join();
  const pointedAt = skipping.at(-1) ?? unscanned.at(-1) ?? null;
  const showCode = useCallback(
    async (order: StaffOrder) => {
      if (!key) return;
      setError(null);
      try {
        const { ticket } = await deviceApi<{ ticket: string }>(key, `/v1/orders/${order.id}/code`, {
          method: "POST",
        });
        setCode({ order, ticket });
        setPad(null);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) signOut();
        else if (isNetworkError(e)) setOffline(true);
        setError(t("errors.generic"));
      }
    },
    [key, signOut, t],
  );
  // Scanned: the code has done its job
  const codeOrder = code && orders.find((o) => o.id === code.order.id);
  const codeDone = code !== null && (!codeOrder || codeOrder.scan === "confirmed");
  useEffect(() => {
    if (codeDone) setCode(null);
  }, [codeDone]);

  const openPad = (kind: "any" | "cancel" | Arrival) => {
    padOpener.current = document.activeElement as HTMLElement | null;
    setDigits("");
    setError(null);
    setPad(kind);
  };

  /** Opens a number: being prepared, or READY at once for one nobody had opened. */
  const add = useCallback(
    async (number: string, ready: boolean) => {
      if (!branchId) return;
      if (ready && !muted) confirmClick();
      const body = {
        number,
        ...(ready ? { ready } : {}),
        // Named only when there are some, so an older API never sees the word
        ...(skipIds ? { skip: skipIds.split(",") } : {}),
      };
      const path = `/v1/branches/${branchId}/orders`;
      const created = await act("create", { id: null, number }, path, body);
      if (created) setPad(null);
      if (!created || created === "saved") return;
      setAdded((ids) => new Set(ids).add(created.id));
      if (ready) tell("callOut", number, created, READY_UNDO_WINDOW_MS);
      else tell("added", number, undefined, 1_500);
    },
    [act, branchId, muted, skipIds, tell],
  );
  /** One tap on a phone's number takes the order; `receipt`: the number the till printed. */
  const accept = async (arrival: Arrival, receipt?: string) => {
    if (!branchId) return;
    const order = await act(
      null,
      arrival,
      `/v1/branches/${branchId}/arrivals/${arrival.id}/accept`,
      receipt === undefined ? {} : { number: receipt },
    );
    if (!order || order === "saved") return;
    setPad(null);
    // The stream says so too, a moment later
    setArrivals((a) => a && { ...a, waiting: a.waiting.filter((x) => x.id !== arrival.id) });
    tell("accepted", order.number, order, ACCEPTED_MS);
    keepFocus(order.id, () => lineButton.current);
  };
  /** Somebody without a phone: the next number at once, for staff to say and to call. */
  const addWithoutPhone = async () => {
    if (!branchId) return;
    const order = await act(null, { id: null, number: "" }, `/v1/branches/${branchId}/arrivals`);
    if (order && order !== "saved") tell("noPhone", order.number, order, ACCEPTED_MS);
  };
  const unaccept = async (order: StaffOrder) => {
    const result = await act(null, order, `/v1/orders/${order.id}/unaccept`);
    if (result) tell("unaccepted", order.number);
    keepFocus(order.id, () => document.getElementById("main"));
  };

  /** The keypad's action on the order that was typed. */
  const onTyped = (act: (order: StaffOrder) => Promise<void>) => {
    if (!("order" in action) || !action.order) return;
    setPad(null);
    void act(action.order);
  };

  /**
   * Changes the customer's order QR screen. Never saved for later like a tap on an order:
   * by the time the connection is back, that customer is gone.
   */
  const changeOrderQr = useCallback(
    async (path: "" | "/hide" | "/next", number?: string) => {
      if (!key || !branchId) return false;
      setBusy((b) => new Set(b).add("order-qr"));
      setError(null);
      try {
        const body = number === undefined ? {} : { body: { number } };
        setOrderQr(
          await deviceApi<OrderQrState>(key, `/v1/branches/${branchId}/order-qr${path}`, {
            method: "POST",
            ...body,
          }),
        );
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) signOut();
        else if (isNetworkError(e)) setOffline(true);
        // The screen was signed out, or the owner changed how numbers arrive
        else if (e instanceof ApiError && e.code === "order_qr_unavailable") setOrderQr(null);
        setError(t(isPaused(e) ? "errors.paused" : "errors.generic"));
        return false;
      } finally {
        setBusy((b) => {
          const next = new Set(b);
          next.delete("order-qr");
          return next;
        });
      }
    },
    [branchId, key, signOut, t],
  );
  const typedNumber = action.kind === "empty" || action.kind === "invalid" ? null : action.number;
  const showQr =
    orderQr?.screen && orderQr.mode === "staff"
      ? {
          disabled: offline || busy.has("order-qr"),
          onShow: () => {
            if (typedNumber === null) return;
            void changeOrderQr("", typedNumber).then((shown) => {
              if (!shown) return;
              setPad(null);
              setNotice(null);
              setAnnounce(
                t.markup("line.onScreen", { number: typedNumber, b: (chunks) => chunks }),
              );
            });
          },
        }
      : undefined;

  // Today's closed orders, fetched when History opens
  useEffect(() => {
    if (!key || !branchId || !showHistory) return;
    let stopped = false;
    deviceApi<StaffOrder[]>(key, `/v1/branches/${branchId}/orders/closed`).then(
      (list) => !stopped && setHistory(list),
      (e: unknown) => {
        if (stopped) return;
        if (isNetworkError(e)) setOffline(true);
        else setError(t("errors.generic"));
      },
    );
    return () => {
      stopped = true;
    };
  }, [key, branchId, showHistory, t]);

  const { waiting, ready: readyOnly, onTheWay } = columns(orders);
  const readyOrders = [...readyOnly, ...onTheWay].sort((a, b) =>
    (a.readyAt ?? "").localeCompare(b.readyAt ?? ""),
  );
  const waitingPlaces = usePlaces(
    waiting.map((o) => o.id),
    lastTouch,
  );
  const readyPlaces = usePlaces(
    readyOrders.map((o) => o.id),
    lastTouch,
  );
  const atCounter = arrivals?.waiting ?? [];
  const arrivalPlaces = usePlaces(
    atCounter.map((a) => a.id),
    lastTouch,
  );
  /** What each number last looked like, for the moment it leaves its list. */
  const lastSeen = useRef(new Map<string, string>());
  useEffect(() => {
    for (const o of [...orders, ...(arrivals?.waiting ?? [])]) lastSeen.current.set(o.id, o.number);
  }, [arrivals, orders]);

  if (phase === "loading") {
    return (
      <Centered>
        <p role="status" className="m-0 text-lg text-text-secondary">
          {t("loading")}
        </p>
      </Centered>
    );
  }
  if (phase === "notSetUp" || phase === "signedOut") {
    const which = phase === "notSetUp" ? "notSetUp" : "signedOut";
    return (
      <NightPage
        wide
        top={
          <>
            <Wordmark label={tc("logo")} />
            <LanguagePicker locales={locales} solid />
          </>
        }
      >
        <h1>{t(`${which}.title`)}</h1>
        <p className="night-text">{t(`${which}.lede`)}</p>
        <a href="/tablet" className="night-go">
          {t("notSetUp.action")}
        </a>
      </NightPage>
    );
  }

  // Known from the settings before the live updates say who waits
  const first =
    arrivals === undefined ? info?.branch.settings.counter === "first" : arrivals !== null;

  if (practice === "on") {
    return (
      <Practice
        first={first}
        waiting={waiting.length + atCounter.length}
        onStop={() => setPractice(null)}
      />
    );
  }

  const late = lateOrders(waiting, now);
  /** A list's tiles in their kept places; an order that left fades and leaves its place empty. */
  const tiles = (
    list: readonly StaffOrder[],
    places: readonly string[],
    was: "pending" | "ready",
  ) =>
    places.map((id) => {
      const order = list.find((o) => o.id === id);
      if (!order) return <LeftTile key={id} number={lastSeen.current.get(id) ?? ""} state={was} />;
      return (
        <li key={id}>
          <OrderTile
            order={order}
            now={now}
            busy={busy.has(id)}
            late={late.has(id)}
            saved={savedFor(taps, id)}
            onReady={(o) => void ready(o)}
            onUndo={(o) => void undo(o)}
            onCollected={(o) => void collected(o)}
            onDropSaved={dropSaved}
          />
        </li>
      );
    });
  // New orders that wait for the internet have no place in the queue yet
  const savedNew = taps.filter((tap) => tap.kind === "create");
  const nothing = waitingPlaces.length + readyPlaces.length + savedNew.length === 0;
  const adds = first || orderQr?.mode !== "auto";
  const next =
    format && adds && !first
      ? numberToAdd(format, savedNew.at(-1)?.number ?? lastNumber, orders)
      : null;

  const b = (chunks: ReactNode) => <b>{chunks}</b>;
  const aboutOrder = (what: "notScanned" | "onScreen", number: string) => ({
    tone: "waits" as const,
    key: `${what}-${number}`,
    label: t.markup(`line.${what}`, { number, b: (chunks) => chunks }),
    text: t.rich(`line.${what}`, { number, b }),
  });
  // The line: an answer to the last tap first, then what waits for staff, then what to do
  let say: Say;
  if (error && !pad) {
    say = {
      key: "error",
      tone: "error",
      text: error,
      action: { label: t("line.ok"), run: () => setError(null) },
    };
  } else if (notice) {
    const order = notice.undo;
    say = {
      key: notice.key,
      tone: "done",
      text: t.rich(`line.${notice.what}`, { number: notice.number, b }),
      ...(order
        ? {
            action: {
              label: t("actions.undo"),
              disabled: busy.has(order.id),
              ms: notice.ms,
              run: () =>
                void (notice.what === "given"
                  ? undoCollected(order)
                  : notice.what === "accepted" || notice.what === "noPhone"
                    ? unaccept(order)
                    : undo(order)),
            },
          }
        : {}),
    };
  } else if (first) {
    say = atCounter.length
      ? { key: "ask", text: t("line.ask") }
      : { key: "scanFirst", text: t("line.scanFirst") };
  } else if (orderQr?.screen && orderQr.number !== null) {
    const { mode, number } = orderQr;
    say = {
      ...aboutOrder("onScreen", number),
      action: {
        label: t(mode === "staff" ? "orderQr.hide" : "orderQr.next"),
        disabled: offline || busy.has("order-qr"),
        run: () =>
          void (mode === "staff" ? changeOrderQr("/hide") : changeOrderQr("/next", number)),
      },
    };
  } else if (pointedAt) {
    say = {
      ...aboutOrder("notScanned", pointedAt.number),
      action: {
        label: t("scan.show"),
        disabled: offline,
        run: () => void showCode(pointedAt),
      },
    };
  } else say = { key: "what", text: t("line.what") };

  const cancelIt = (order: StaffOrder) => {
    setPad(null);
    setCancelFor(order);
  };

  return (
    <div className="staff-screen">
      <TopBar
        name={info?.branch.name}
        status={<Connection live={live} offline={offline} savedTaps={taps.length} />}
      >
        {showHistory ? (
          <button type="button" className="staff-back" onClick={() => setShowHistory(false)}>
            {t("header.back")}
          </button>
        ) : (
          <StaffTools
            muted={muted}
            locales={locales}
            onHow={() => setPractice("intro")}
            onHistory={() => setShowHistory(true)}
            onSound={() => {
              setMuted(!muted);
              saveMuted(!muted);
            }}
          />
        )}
      </TopBar>
      <main id="main" tabIndex={-1} className="staff-main">
        {showHistory ? (
          <div className="staff-history">
            <h1>{t("phone.history")}</h1>
            <HistoryList
              orders={history}
              now={now}
              busy={busy}
              onUndo={(o) => void undoCollected(o)}
            />
            {error ? <SayLine say={say} /> : null}
          </div>
        ) : (
          <>
            <StaffLists
              characters={Math.max(3, ...[...orders, ...atCounter].map((o) => o.number.length))}
              arrivals={
                first
                  ? {
                      count: atCounter.length,
                      places: arrivalPlaces.length,
                      tiles: arrivalPlaces.map((id) => {
                        const arrival = atCounter.find((a) => a.id === id);
                        const gone = lastSeen.current.get(id) ?? "";
                        if (!arrival) return <LeftTile key={id} number={gone} state="pending" />;
                        return (
                          <li key={id}>
                            <ArrivalTile
                              arrival={arrival}
                              busy={busy.has(id)}
                              onAccept={(a) => (arrivals?.receipts ? openPad(a) : void accept(a))}
                            />
                          </li>
                        );
                      }),
                    }
                  : undefined
              }
              waiting={{
                count: waiting.length + savedNew.length,
                places: waitingPlaces.length + savedNew.length,
                tiles: [
                  ...tiles(waiting, waitingPlaces, "pending"),
                  ...savedNew.map((tap) => (
                    <li key={tap.id}>
                      <SavedTile tap={tap} number={tap.number} onDrop={dropSaved} />
                    </li>
                  )),
                ],
              }}
              ready={{
                count: readyOrders.length,
                places: readyPlaces.length,
                tiles: tiles(readyOrders, readyPlaces, "ready"),
              }}
              empty={
                nothing && !first ? (
                  <div className="staff-none">
                    <b>{t("lists.none")}</b>
                    {adds ? t("lists.noneHint") : null}
                  </div>
                ) : undefined
              }
            />
            <SayLine say={say} actionRef={lineButton} />
            <StaffBar
              next={next}
              adds={adds}
              first={first}
              busy={busy.has("bar")}
              onAdd={(number) => void add(number, false)}
              onOther={() => {
                if (first && arrivals?.receipts === false) void addWithoutPhone();
                else openPad("any");
              }}
              onProblem={() => {
                setError(null);
                setProblems(true);
              }}
            />
          </>
        )}
      </main>
      {problems ? (
        <ProblemSheet
          ready={readyOrders}
          now={now}
          offline={offline}
          onSolve={(problem: Problem, order) => {
            setProblems(false);
            void (problem === "early" ? notReady(order) : neverCame(order));
          }}
          onCancel={() => {
            setProblems(false);
            openPad("cancel");
            // What was pressed is gone with its window: go back to the button in the bar
            padOpener.current = document.querySelector<HTMLElement>(".staff-problem");
          }}
          onClose={() => setProblems(false)}
        />
      ) : null}
      {pad ? (
        <Keypad
          digits={digits}
          format={format ?? { kind: "range", min: 1, max: 999 }}
          action={action}
          cancelling={pad === "cancel"}
          accepting={typeof pad === "object" ? pad.number : undefined}
          now={now}
          busy={busy.has("bar") || (typeof pad === "object" && busy.has(pad.id))}
          offline={offline}
          error={error}
          qr={first ? undefined : showQr}
          onShowCode={
            action.kind === "ready" && action.order && withoutPhone(action.order)
              ? () => void showCode(action.order as StaffOrder)
              : undefined
          }
          onDigits={(typed) => {
            setError(null);
            setDigits(typed);
          }}
          onAdd={(number) =>
            void (typeof pad === "object" ? accept(pad, number) : add(number, false))
          }
          onReady={() => {
            if (action.kind === "ready" && !action.order) void add(action.number, true);
            else onTyped(ready);
          }}
          onUndo={() => onTyped(undo)}
          onCollected={() => onTyped(collected)}
          onNotReady={() => onTyped(notReady)}
          onCancel={cancelIt}
          onClose={() => {
            setPad(null);
            setError(null);
          }}
        />
      ) : null}
      {cancelFor ? (
        <CancelDialog
          order={cancelFor}
          onClose={() => {
            setCancelFor(null);
            requestAnimationFrame(() => {
              const opener = padOpener.current;
              const back = opener?.isConnected && opener !== document.body ? opener : null;
              (back ?? document.querySelector<HTMLElement>(".staff-problem"))?.focus();
            });
          }}
          onCancel={(pin, reason) => cancel(cancelFor, pin, reason)}
        />
      ) : null}
      {practice === "intro" ? (
        <PracticeIntro
          onStart={() => {
            rememberPractice();
            setPractice("on");
          }}
          onSkip={() => {
            rememberPractice();
            setPractice(null);
          }}
        />
      ) : null}
      {code ? (
        <CodeDialog
          number={code.order.number}
          src={`/qr/${info?.counterCode ?? ""}?s=${code.ticket}`}
          onClose={() => setCode(null)}
        />
      ) : null}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh max-w-[720px] flex-col items-start justify-center gap-5 px-6"
    >
      {children}
    </main>
  );
}
