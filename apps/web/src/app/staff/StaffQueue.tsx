"use client";

// The staff order queue on a shared tablet or a staff phone (Task 17,
// docs/design/staff-and-counter.html S1 to S6). The device acts with its own key; the queue
// follows the branch's live stream, read through fetch so the key can travel in a header.
// Every action waits for the server: no fake progress (CLAUDE.md rule 10), and the 3-second
// READY window is the server's own. Offline taps are saved on the device and sent in order
// when the connection is back (docs/ux.md §3 rule 6).
import type { Locale } from "@ordorago/shared/locales";
import type { CancelReason } from "@ordorago/shared/orders";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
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
  displayNumber,
  isOpen,
  keypadAction,
  maxDigits,
  pendingLeft,
  type StaffOrder,
} from "@/staff/queue";
import { confirmClick, saveMuted, savedMuted } from "@/staff/sound";
import { readStream, StreamRefused } from "@/staff/sse";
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
import { Keypad } from "./Keypad";
import { OrderCard, Tick, Walker, outlineButton, primaryButton, staffButton } from "./OrderCard";

type Phase = "loading" | "notSetUp" | "signedOut" | "queue";
type Tab = "orders" | "ready" | "history";

/** What the customer's order QR screen shows (decision 56). */
interface OrderQrState {
  /** A screen is set up here; without one nothing about it shows. */
  screen: boolean;
  mode: "staff" | "auto";
  number: string | null;
}

/** Two missed heartbeats (25 s each) and a margin: the stream is stuck, open a new one. */
const STALL_MS = 60_000;
/** Below this width the queue is one column with bottom tabs (frame S6). */
const PHONE = "(max-width: 767px)";

function usePhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(PHONE);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return phone;
}

export function StaffQueue({ locales }: { locales: readonly Locale[] }) {
  const t = useTranslations("staff");
  const locale = useLocale();
  const phone = usePhone();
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
  const [tab, setTab] = useState<Tab>("orders");
  const [history, setHistory] = useState<StaffOrder[] | null>(null);
  const snackUndo = useRef<HTMLButtonElement>(null);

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
      readStream(
        `${API_URL}/v1/branches/${branchId}/stream`,
        { headers: deviceHeaders(key), signal: current.signal },
        (event) => {
          lastEvent = Date.now();
          if (event.event === "queue") {
            const queue = (JSON.parse(event.data) as { orders: StaffOrder[] }).orders;
            setOrders(queue.filter(isOpen));
            // A new stream tells of the order QR screen again, if there still is one
            if (first) setOrderQr(null);
            first = false;
            setLive(true);
            setOffline(false);
            attempt = 0;
          } else if (event.event === "order") {
            const order = JSON.parse(event.data) as StaffOrder;
            setOrders((previous) => applyOrder(previous, order));
          } else if (event.event === "order-qr") {
            setOrderQr(JSON.parse(event.data) as OrderQrState);
          }
        },
      )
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

  // A clock for the real times on cards: every 250 ms while a READY window runs
  const anyPending = orders.some((o) => pendingLeft(o, now) !== null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), anyPending ? 250 : 15_000);
    return () => clearInterval(timer);
  }, [anyPending]);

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
      const id = order.id ?? "keypad";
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
        else setError(t("errors.generic"));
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
  const submitKeypad = useCallback(async () => {
    if (!branchId) return;
    if (action.kind === "collect") {
      await collected(action.order);
      setDigits("");
    } else if (action.kind === "ready") {
      if (action.order) {
        await ready(action.order);
      } else {
        if (!muted) confirmClick();
        const created = await act(
          "create",
          { id: null, number: action.number },
          `/v1/branches/${branchId}/orders`,
          { number: action.number, ready: true },
        );
        if (created && created !== "saved")
          setAnnounce(t("announce.readyPending", { number: created.number }));
      }
      setDigits("");
    }
  }, [act, action, branchId, collected, muted, ready, t]);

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
        setError(t("errors.generic"));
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

  // History (phone, frame S6): today's closed orders, fetched when the tab opens
  useEffect(() => {
    if (!key || !branchId || tab !== "history") return;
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
  }, [key, branchId, tab, snack, t]);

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
      <Centered>
        <h1 className="m-0 font-display text-[40px] leading-[1.08] font-bold">
          {t(`${which}.title`)}
        </h1>
        <p className="m-0 max-w-[48ch] text-lg text-text-secondary">{t(`${which}.lede`)}</p>
        <a href="/staff/setup" className={`${staffButton} bg-pearl text-ink no-underline`}>
          {t("notSetUp.action")}
        </a>
      </Centered>
    );
  }

  const cols = columns(orders);
  const card = (order: StaffOrder) => (
    <li key={order.id}>
      <OrderCard
        order={order}
        now={now}
        busy={busy.has(order.id)}
        onReady={ready}
        onUndo={undo}
        onCollected={collected}
        onNotReady={notReady}
        onMore={offline ? undefined : (o, opener) => setCancelFor({ order: o, opener })}
        saved={savedFor(taps, order.id)}
        onDropSaved={dropSaved}
        showState={phone}
      />
    </li>
  );

  const header = (
    <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-solid border-divider ps-5 pe-2 sm:ps-6 sm:pe-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <p className="m-0 truncate font-display text-[19px] leading-[1.1] font-bold">
            {info?.branch.name}
          </p>
          <p className="m-0 truncate text-[13px] text-text-tertiary">{info?.device.name}</p>
        </div>
        <ConnectionPill live={live} offline={offline} />
      </div>
      <div className="flex items-center gap-1">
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
        className="flex items-center gap-4 rounded-card border-2 border-solid border-pearl bg-selected py-3.5 ps-5 pe-3.5 max-sm:flex-wrap lg:col-span-3 lg:col-start-1 lg:row-start-1"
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

  const snackBar = snack ? (
    <div
      role="status"
      className="sticky bottom-4 flex items-center justify-between gap-4 self-end rounded-pill bg-pearl py-1 ps-[22px] pe-1 text-[17px] font-semibold text-ink lg:col-span-3"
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

  if (phone) {
    const shown =
      tab === "ready"
        ? [...cols.ready, ...cols.onTheWay]
        : [...cols.waiting, ...cols.ready, ...cols.onTheWay];
    const typed = displayNumber(digits, format ?? { kind: "range", min: 1, max: 999 });
    const filtered = digits
      ? shown.filter((o) => o.number.replace(/^[A-Z]*0*/, "").startsWith(digits.replace(/^0+/, "")))
      : shown;
    return (
      <div className="flex min-h-dvh flex-col">
        {header}
        {banners}
        <main id="main" className="flex flex-1 flex-col gap-3 px-4 pt-3 pb-4">
          {tab !== "history" ? (
            <>
              {qrStrip}
              <label className="flex h-16 items-center gap-2.5 rounded-input border-2 border-solid border-control-border bg-surface px-[18px] text-text-tertiary focus-within:outline-3 focus-within:outline-offset-3 focus-within:outline-pearl">
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <span className="sr-only">{t("phone.search")}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={t("phone.search")}
                  value={digits}
                  maxLength={format ? maxDigits(format) : 3}
                  onChange={(e) => setDigits(e.target.value.replace(/\D/g, ""))}
                  className="h-full min-w-0 flex-1 border-0 bg-transparent font-display text-xl font-bold text-pearl outline-none placeholder:font-ui placeholder:text-lg placeholder:font-medium placeholder:text-text-tertiary"
                />
              </label>
              {action.kind === "ready" && !action.order ? (
                <div className="flex flex-col gap-3 rounded-card border-2 border-dashed border-control-border bg-surface py-3.5 ps-[18px] pe-4">
                  <span className="font-display text-[48px] leading-none font-bold">{typed}</span>
                  <span className="text-[15px] text-text-secondary">
                    {showQr
                      ? t("orderQr.newNumber", { number: action.number })
                      : t("phone.newNumber", { number: action.number })}
                  </span>
                  {showQr ? (
                    <button
                      type="button"
                      className={primaryButton}
                      disabled={showQr.disabled}
                      onClick={showQr.onShow}
                    >
                      {t("orderQr.show")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={showQr ? outlineButton : primaryButton}
                    disabled={busy.has("keypad")}
                    onClick={() => void submitKeypad()}
                  >
                    {t("actions.ready")}
                  </button>
                </div>
              ) : null}
              {action.kind === "invalid" ? (
                <p role="alert" className="m-0 text-[15px] font-medium text-coral-text">
                  {format?.kind === "range"
                    ? t("keypad.outOfRange", { min: format.min, max: format.max })
                    : format
                      ? t("keypad.outOfPrefix", { example: displayNumber("034", format) })
                      : null}
                </p>
              ) : null}
              {filtered.length === 0 && action.kind !== "ready" ? (
                <p className="m-0 text-[15px] text-text-secondary">{t("phone.empty")}</p>
              ) : null}
              <ul className="m-0 flex list-none flex-col gap-3 p-0">{filtered.map(card)}</ul>
            </>
          ) : (
            <HistoryList
              orders={history}
              now={now}
              locale={locale}
              busy={busy}
              onUndo={(o) => void undoCollected(o)}
            />
          )}
          {snackBar}
        </main>
        <nav
          aria-label={t("phone.nav")}
          className="sticky bottom-0 grid grid-cols-3 border-t border-solid border-divider bg-ink pb-[max(env(safe-area-inset-bottom),8px)]"
        >
          {(
            [
              ["orders", t("phone.orders"), orders.length],
              ["ready", t("phone.ready"), cols.ready.length + cols.onTheWay.length],
              ["history", t("phone.history"), null],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={`flex min-h-[72px] cursor-pointer flex-col items-center justify-center gap-1 border-0 bg-transparent text-[13px] font-semibold ${
                tab === id ? "text-pearl" : "text-text-secondary"
              }`}
            >
              <TabIcon id={id} />
              {label}
              {count !== null ? (
                <span className="text-xs font-semibold text-text-tertiary">{count}</span>
              ) : null}
            </button>
          ))}
        </nav>
        {dialog}
        {announcer}
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {header}
      {banners}
      <main
        id="main"
        tabIndex={-1}
        className={`relative grid flex-1 grid-cols-1 gap-4 p-4 ps-6 outline-none lg:grid-cols-[repeat(3,minmax(0,1fr))_352px] ${
          qrStrip ? "lg:grid-rows-[auto_1fr_auto]" : ""
        }`}
      >
        <div
          className={`lg:col-start-4 lg:row-start-1 ${qrStrip ? "lg:row-span-3" : "lg:row-span-2"}`}
        >
          <Keypad
            digits={digits}
            format={format ?? { kind: "range", min: 1, max: 999 }}
            action={action}
            now={now}
            busy={busy.has("keypad")}
            qr={showQr}
            onDigits={setDigits}
            onSubmit={() => void submitKeypad()}
          />
        </div>
        {qrStrip}
        <Column
          id="col-waiting"
          title={t("columns.waiting")}
          count={cols.waiting.length}
          icon={
            <i
              aria-hidden="true"
              className="block size-3 flex-none amber-dot rounded-full bg-amber"
            />
          }
          tone="text-amber-text"
        >
          {cols.waiting.map(card)}
        </Column>
        <Column
          id="col-ready"
          title={t("columns.ready")}
          count={cols.ready.length}
          icon={<i aria-hidden="true" className="ready-dot block size-3 flex-none rounded-full" />}
        >
          {cols.ready.map(card)}
        </Column>
        <Column
          id="col-coming"
          title={t("columns.onTheWay")}
          count={cols.onTheWay.length}
          icon={<Walker size={18} className="ready-mark flex-none" />}
        >
          {cols.onTheWay.map(card)}
        </Column>
        {snackBar}
      </main>
      {dialog}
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
        className="inline-flex items-center gap-2 rounded-pill bg-surface px-3 py-1.5 text-sm font-semibold text-coral-text"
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
      className={`inline-flex items-center gap-2 rounded-pill bg-surface px-3 py-1.5 text-sm font-semibold ${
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

function TabIcon({ id }: { id: Tab }) {
  const common = {
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (id === "orders")
    return (
      <svg {...common}>
        <path d="M4 6h16M4 12h16M4 18h10" />
      </svg>
    );
  if (id === "ready")
    return (
      <svg {...common}>
        <path d="m5 12 5 5 9-10" />
      </svg>
    );
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function Column({
  id,
  title,
  count,
  icon,
  tone = "text-pearl",
  children,
}: {
  id: string;
  title: string;
  count: number;
  icon: React.ReactNode;
  tone?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby={id}>
      <h2
        id={id}
        className={`m-0 flex h-9 items-center gap-2.5 font-display text-[17px] font-bold ${tone}`}
      >
        {icon}
        {title}
        <span className="font-ui text-sm font-semibold text-text-tertiary">{count}</span>
      </h2>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">{children}</ul>
    </section>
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
