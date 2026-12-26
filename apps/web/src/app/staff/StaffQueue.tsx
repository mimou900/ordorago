"use client";

// The staff screen on a shared tablet, a computer or a staff phone
// (docs/design/counter-and-team.html, decision 64). The device acts with its own key; the queue
// follows the branch's live stream, read through fetch so the key can travel in a header.
// One tap on a number is the whole job, and numbers never move under a finger.
// Every action waits for the server: no fake progress (CLAUDE.md rule 10), and the 3-second
// READY window is the server's own. Offline taps are saved on the device and sent in order
// when the connection is back (docs/ux.md §3 rule 6).
import type { Locale } from "@ordorago/shared/locales";
import type { CancelReason } from "@ordorago/shared/orders";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  COLLECTED_UNDO_MS,
  isOpen,
  keepPlaces,
  keypadAction,
  lateOrders,
  numberToAdd,
  QUIET_MS,
  waitingForScan,
  withoutPhone,
  type StaffOrder,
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
import { NumberBar } from "./NumberBar";
import { OrderTile } from "./OrderTile";
import { outlineButton, QrIcon, staffButton, Tick } from "./parts";
import "./staff.css";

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
  const locale = useLocale();
  const [phase, setPhase] = useState<Phase>("loading");
  const [key, setKey] = useState<string | null>(null);
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [orderQr, setOrderQr] = useState<OrderQrState | null>(null);
  const [live, setLive] = useState(false);
  const [offline, setOffline] = useState(false);
  const [taps, setTapsState] = useState<SavedTap[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [snack, setSnack] = useState<{ order: StaffOrder; until: number } | null>(null);
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [cancelFor, setCancelFor] = useState<{ order: StaffOrder; opener: HTMLElement } | null>(
    null,
  );
  const [showHistory, setShowHistory] = useState(false);
  const [cancelMode, setCancelMode] = useState(false);
  const [lastNumber, setLastNumber] = useState<string | null>(null);
  /** Orders this screen added: another till's customers are never skipped from here. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [code, setCode] = useState<{ order: StaffOrder; ticket: string } | null>(null);
  const [history, setHistory] = useState<StaffOrder[] | null>(null);
  const snackUndo = useRef<HTMLButtonElement>(null);
  const lastTouch = useRef(0);

  const setTaps = useCallback((update: (taps: SavedTap[]) => SavedTap[]) => {
    setTapsState((current) => {
      const next = update(current);
      saveTaps(next);
      return next;
    });
  }, []);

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
        setError(t("offline.dropped", { number: tap.number }));
        setTaps((current) => current.filter((x) => x.id !== tap.id));
      },
    )
      .then((left) => {
        if (left.length > 0) setOffline(true);
      })
      .finally(() => {
        sending.current = false;
      });
  }, [key, live, offline, taps, setTaps, signOut, t]);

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

  // The Collected undo bar leaves after its 2 minutes
  useEffect(() => {
    if (!snack) return;
    const timer = setTimeout(() => setSnack(null), Math.max(0, snack.until - Date.now()));
    return () => clearTimeout(timer);
  }, [snack]);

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
   * Offline, a tap of `kind` is saved and sent later ("saved"); a refusal shows in words.
   */
  const act = useCallback(
    async (
      kind: TapKind,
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
          setAnnounce(t("offline.savedAnnounce", { number: order.number }));
          return "saved";
        }
        if (e instanceof ApiError && e.status === 401) signOut();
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
    [key, setTaps, signOut, t],
  );

  const ready = useCallback(
    async (order: StaffOrder) => {
      if (!muted) confirmClick();
      const result = await act("ready", order, `/v1/orders/${order.id}/ready`);
      if (result && result !== "saved")
        setAnnounce(t("announce.readyPending", { number: order.number }));
      keepFocus(order.id);
    },
    [act, keepFocus, muted, t],
  );
  const undo = useCallback(
    async (order: StaffOrder) => {
      const result = await act("undo", order, `/v1/orders/${order.id}/undo`);
      if (result && result !== "saved") setAnnounce(t("announce.undone", { number: order.number }));
      keepFocus(order.id);
    },
    [act, keepFocus, t],
  );
  const collected = useCallback(
    async (order: StaffOrder) => {
      const result = await act("collected", order, `/v1/orders/${order.id}/collected`);
      if (result && result !== "saved") {
        setSnack({ order: result, until: Date.now() + COLLECTED_UNDO_MS });
        setAnnounce(t("announce.collected", { number: order.number }));
      }
      keepFocus(order.id, () => snackUndo.current);
    },
    [act, keepFocus, t],
  );
  const notReady = useCallback(
    async (order: StaffOrder) => {
      const result = await act("recall", order, `/v1/orders/${order.id}/recall`);
      if (result && result !== "saved")
        setAnnounce(t("announce.recalled", { number: order.number }));
      if (result) setCancelMode(false);
      keepFocus(order.id);
    },
    [act, keepFocus, t],
  );
  const undoCollected = useCallback(
    async (order: StaffOrder) => {
      const result = await act("undo", order, `/v1/orders/${order.id}/undo`);
      if (result) {
        setSnack(null);
        if (result !== "saved") setAnnounce(t("announce.reopened", { number: order.number }));
        setHistory((h) => h?.filter((o) => o.id !== order.id) ?? null);
        keepFocus(order.id);
      }
    },
    [act, keepFocus, t],
  );
  const dropSaved = useCallback(
    (tap: SavedTap) => {
      setTaps((current) => current.filter((x) => x.id !== tap.id));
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
        setCancelMode(false);
        setAnnounce(t("cancel.cancelled", { number: order.number }));
        keepFocus(order.id, () => document.getElementById("main"));
      } catch (e) {
        if (e instanceof ApiError && (e.code === "pin_wrong" || e.code === "pin_locked")) throw e;
        if (e instanceof ApiError && e.status === 401) signOut();
        else if (isNetworkError(e)) setOffline(true);
        setError(t("errors.generic"));
        throw e;
      }
    },
    [keepFocus, key, signOut, t],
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
        setDigits("");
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
      if (created) setDigits("");
      if (created && created !== "saved") setAdded((ids) => new Set(ids).add(created.id));
      if (created && created !== "saved")
        setAnnounce(t(ready ? "announce.readyPending" : "announce.added", { number }));
    },
    [act, branchId, muted, skipIds, t],
  );
  /** The bar's action on the order that was typed; the bar is then free for the next one. */
  const onTyped = (act: (order: StaffOrder) => Promise<void>) => {
    if (!("order" in action) || !action.order) return;
    setDigits("");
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
              setDigits("");
              setAnnounce(t("orderQr.shown", { number: typedNumber }));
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
  }, [key, branchId, showHistory, snack, t]);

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
  const foundId = "order" in action ? (action.order?.id ?? null) : null;
  // The number typed may be below the fold in a rush
  useEffect(() => {
    if (foundId)
      document
        .querySelector(`[data-order-id="${foundId}"]`)
        ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [foundId]);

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

  const late = lateOrders(waiting, now);
  /** A list's tiles in their kept places; an order that left leaves its place empty. */
  const tiles = (list: readonly StaffOrder[], places: readonly string[]) =>
    places.map((id) => {
      const order = list.find((o) => o.id === id);
      if (!order) return <li key={id} aria-hidden="true" />;
      return (
        <li key={id}>
          <OrderTile
            order={order}
            now={now}
            busy={busy.has(id)}
            offline={offline}
            cancelMode={cancelMode}
            late={late.has(id)}
            found={id === foundId}
            saved={savedFor(taps, id)}
            onReady={(o) => void ready(o)}
            onUndo={(o) => void undo(o)}
            onCollected={(o) => void collected(o)}
            onNotReady={(o) => void notReady(o)}
            onCancel={(o, opener) => setCancelFor({ order: o, opener })}
            onDropSaved={dropSaved}
          />
        </li>
      );
    });

  const header = (
    <header className="flex min-h-16 flex-none items-center justify-between gap-x-3 border-b border-solid border-divider ps-4 pe-1 sm:pe-3">
      <div className="flex min-w-0 items-center gap-3 max-sm:flex-col max-sm:items-start max-sm:gap-0.5">
        <div className="min-w-0 max-sm:w-full">
          <p className="m-0 truncate font-display text-[19px] leading-[1.1] font-bold">
            {info?.branch.name}
          </p>
          <p className="m-0 truncate text-[13px] text-text-tertiary max-sm:hidden">
            {info?.device.name}
          </p>
        </div>
        <ConnectionPill live={live} offline={offline} />
      </div>
      <div className="flex flex-none items-center">
        <button
          type="button"
          className={`grid size-16 cursor-pointer place-items-center rounded-pill border-0 text-pearl hover:bg-surface ${
            showHistory ? "bg-selected" : "bg-transparent"
          }`}
          aria-label={t("phone.history")}
          aria-pressed={showHistory}
          onClick={() => setShowHistory(!showHistory)}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </button>
        <button
          type="button"
          className="grid size-16 cursor-pointer place-items-center rounded-pill border-0 bg-transparent text-pearl hover:bg-surface"
          aria-label={muted ? t("sound.off") : t("sound.on")}
          onClick={() => {
            setMuted(!muted);
            saveMuted(!muted);
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
            className="rtl:-scale-x-100"
          >
            <path d="M4 9v6h4l5 4V5L8 9H4z" />
            {muted ? <path d="m16 9 5 6M21 9l-5 6" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7" />}
          </svg>
        </button>
        <LanguagePicker locales={locales} tall />
      </div>
    </header>
  );

  const banners = (
    <>
      {offline ? (
        <p
          role="status"
          className="m-0 flex items-center gap-3 bg-amber px-6 py-3.5 text-base font-semibold text-ink-fixed"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
            className="flex-none"
          >
            <path d="M12 9v4M12 17h.01" />
            <path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          </svg>
          {t("offline.banner", { count: taps.length })}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="m-0 flex items-center gap-3 bg-coral px-6 py-3.5 text-base font-semibold text-ink-fixed"
        >
          {error}
        </p>
      ) : null}
    </>
  );

  const qrStrip =
    orderQr?.screen && orderQr.number !== null ? (
      <section
        aria-labelledby="order-qr-label"
        className="flex items-center gap-4 rounded-card border-2 border-solid border-pearl bg-selected py-2 ps-5 pe-2 max-sm:flex-wrap"
      >
        <span className="font-display text-[48px] leading-none font-bold">{orderQr.number}</span>
        <p
          id="order-qr-label"
          className="m-0 min-w-0 flex-1 text-[17px] leading-[1.3] font-semibold"
        >
          {t("orderQr.onScreen")}
          <span className="block text-[15px] font-normal text-text-secondary">
            {orderQr.mode === "staff" ? t("orderQr.notScanned") : t("orderQr.byItself")}
          </span>
        </p>
        <button
          type="button"
          className={`${outlineButton} max-sm:w-full`}
          disabled={offline || busy.has("order-qr")}
          onClick={() =>
            void (orderQr.mode === "staff"
              ? changeOrderQr("/hide")
              : changeOrderQr("/next", orderQr.number ?? undefined))
          }
        >
          {orderQr.mode === "staff" ? t("orderQr.hide") : t("orderQr.next")}
        </button>
      </section>
    ) : null;

  const scanStrip =
    pointedAt && !cancelMode ? (
      <section
        aria-labelledby="scan-label"
        className="staff-scan flex items-center gap-4 rounded-card bg-amber py-2 ps-5 pe-2 text-ink-fixed"
      >
        <span className="font-display text-[44px] leading-none font-bold">{pointedAt.number}</span>
        <p id="scan-label" className="m-0 min-w-0 flex-1 text-[17px] leading-[1.25] font-semibold">
          {t("scan.waiting")}
        </p>
        <button
          type="button"
          className={`${staffButton} bg-ink-fixed text-paper`}
          disabled={offline}
          onClick={() => void showCode(pointedAt)}
        >
          <QrIcon />
          <span>{t("scan.show")}</span>
        </button>
      </section>
    ) : null;

  const snackBar = snack ? (
    <div
      role="status"
      className="flex items-center justify-between gap-4 rounded-pill bg-pearl py-1 ps-[22px] pe-1 text-[17px] font-semibold text-ink"
    >
      <span>{t("snack.collected", { number: snack.order.number })}</span>
      <button
        ref={snackUndo}
        type="button"
        className={`${staffButton} bg-ink text-pearl`}
        disabled={busy.has(snack.order.id)}
        onClick={() => void undoCollected(snack.order)}
      >
        {t("actions.undo")}
      </button>
    </div>
  ) : null;

  const dialog = cancelFor ? (
    <CancelDialog
      order={cancelFor.order}
      onClose={() => {
        const opener = cancelFor.opener;
        setCancelFor(null);
        requestAnimationFrame(() => opener.isConnected && opener.focus());
      }}
      onCancel={(pin, reason) => cancel(cancelFor.order, pin, reason)}
    />
  ) : null;

  const announcer = (
    // Every action's result, read out once (rule 6)
    <p className="sr-only" aria-live="polite">
      {announce}
    </p>
  );

  return (
    <div className="staff-screen">
      {header}
      {banners}
      <main id="main" tabIndex={-1} className="staff-main">
        {showHistory ? (
          <div className="staff-history">
            <h1 className="m-0 mb-3 font-display text-[21px] font-bold">{t("phone.history")}</h1>
            <HistoryList
              orders={history}
              now={now}
              locale={locale}
              busy={busy}
              onUndo={(o) => void undoCollected(o)}
            />
          </div>
        ) : (
          <>
            {qrStrip}
            {scanStrip}
            <div className="staff-lists">
              <section aria-labelledby="col-waiting">
                <h2 id="col-waiting">
                  {t("lists.preparing")} <span>{waiting.length}</span>
                </h2>
                <p>{cancelMode ? t("lists.cancelHint") : t("lists.preparingHint")}</p>
                {waiting.length + readyOrders.length === 0 ? <p>{t("phone.empty")}</p> : null}
                <ul data-dense={waitingPlaces.length > 24 || undefined}>
                  {tiles(waiting, waitingPlaces)}
                </ul>
              </section>
              <section aria-labelledby="col-ready">
                <h2 id="col-ready">
                  {t("lists.ready")} <span>{readyOrders.length}</span>
                </h2>
                <p>{cancelMode ? t("lists.notReadyHint") : t("lists.readyHint")}</p>
                <ul>{tiles(readyOrders, readyPlaces)}</ul>
              </section>
            </div>
          </>
        )}
        {snackBar}
        {showHistory ? null : (
          <NumberBar
            digits={digits}
            format={format ?? { kind: "range", min: 1, max: 999 }}
            action={action}
            next={
              format && orderQr?.mode !== "auto" ? numberToAdd(format, lastNumber, orders) : null
            }
            skips={skipping.map((o) => o.number).join(", ") || null}
            busy={busy.has("bar")}
            offline={offline}
            cancelMode={cancelMode}
            qr={showQr}
            onShowCode={
              action.kind === "ready" && action.order && withoutPhone(action.order)
                ? () => void showCode(action.order as StaffOrder)
                : undefined
            }
            onDigits={setDigits}
            onAdd={(number) => void add(number, false)}
            onReady={() => {
              if (action.kind === "ready" && !action.order) void add(action.number, true);
              else onTyped(ready);
            }}
            onUndo={() => onTyped(undo)}
            onCollected={() => onTyped(collected)}
            onCancelMode={setCancelMode}
          />
        )}
      </main>
      {dialog}
      {code ? (
        <CodeDialog
          number={code.order.number}
          src={`/qr/${info?.counterCode ?? ""}?s=${code.ticket}`}
          onClose={() => setCode(null)}
        />
      ) : null}
      {announcer}
    </div>
  );
}

function ConnectionPill({ live, offline }: { live: boolean; offline: boolean }) {
  const t = useTranslations("staff");
  if (offline) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-2 rounded-pill bg-surface px-3 py-1.5 text-sm font-semibold whitespace-nowrap max-sm:bg-transparent max-sm:p-0 text-coral-text"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18" />
        </svg>
        {t("offline.pill")}
      </span>
    );
  }
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 rounded-pill bg-surface px-3 py-1.5 text-sm font-semibold whitespace-nowrap max-sm:bg-transparent max-sm:p-0 ${
        live ? "text-pearl" : "text-amber-text"
      }`}
    >
      <i
        aria-hidden="true"
        className={`block size-2.5 rounded-full ${live ? "bg-pearl" : "amber-dot bg-amber"}`}
      />
      {live ? t("live") : t("reconnecting")}
    </span>
  );
}

function HistoryList({
  orders,
  now,
  locale,
  busy,
  onUndo,
}: {
  orders: StaffOrder[] | null;
  now: number;
  locale: string;
  busy: ReadonlySet<string>;
  onUndo(order: StaffOrder): void;
}) {
  const t = useTranslations("staff");
  if (orders === null) {
    return (
      <p role="status" className="m-0 text-[15px] text-text-secondary">
        {t("loading")}
      </p>
    );
  }
  if (orders.length === 0) {
    return <p className="m-0 text-[15px] text-text-secondary">{t("phone.historyEmpty")}</p>;
  }
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {orders.map((o) => {
        const at = time.format(new Date(o.closedAt ?? o.collectedAt ?? o.createdAt));
        const line =
          o.status === "COLLECTED"
            ? t("phone.collectedAt", { time: at })
            : o.status === "CANCELLED"
              ? t("phone.cancelledAt", { time: at })
              : t("phone.expiredAt", { time: at });
        const undoable =
          o.status === "COLLECTED" &&
          o.collectedAt !== null &&
          now - Date.parse(o.collectedAt) < COLLECTED_UNDO_MS;
        return (
          <li
            key={o.id}
            className="flex items-center justify-between gap-3 rounded-card bg-surface py-2.5 ps-[18px] pe-2.5"
          >
            <div>
              <span className="font-display text-[32px] leading-none font-bold">{o.number}</span>
              <span className="mt-1 flex items-center gap-1.5 text-sm text-text-secondary">
                {o.status === "COLLECTED" ? <Tick /> : null}
                {line}
              </span>
            </div>
            {undoable ? (
              <button
                type="button"
                className={`${staffButton} border-2 border-solid border-control-border bg-transparent text-pearl`}
                disabled={busy.has(o.id)}
                onClick={() => onUndo(o)}
              >
                {t("actions.undo")}
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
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
