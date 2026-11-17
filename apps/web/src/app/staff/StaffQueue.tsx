"use client";

// The staff order queue on a shared tablet (Task 17, docs/design/staff-and-counter.html S1).
// The tablet acts with its own device key; the queue follows the branch's live stream, read
// through fetch so the key can travel in a header. Every action waits for the server: no
// fake progress (CLAUDE.md rule 10), and the 3-second READY window is the server's own.
import type { Locale } from "@ordorago/shared/locales";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import { API_URL, ApiError } from "@/lib/api";
import { deviceApi, deviceHeaders, forgetKey, savedKey, type DeviceInfo } from "@/staff/device";
import {
  applyOrder,
  columns,
  COLLECTED_UNDO_MS,
  isOpen,
  keypadAction,
  pendingLeft,
  type StaffOrder,
} from "@/staff/queue";
import { confirmClick, saveMuted, savedMuted } from "@/staff/sound";
import { readStream, StreamRefused } from "@/staff/sse";
import { Keypad } from "./Keypad";
import { OrderCard, Walker, staffButton } from "./OrderCard";

type Phase = "loading" | "notSetUp" | "signedOut" | "queue";

/** Two missed heartbeats (25 s each) and a margin: the stream is stuck, open a new one. */
const STALL_MS = 60_000;

export function StaffQueue({ locales }: { locales: readonly Locale[] }) {
  const t = useTranslations("staff");
  const [phase, setPhase] = useState<Phase>("loading");
  const [key, setKey] = useState<string | null>(null);
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [snack, setSnack] = useState<{ order: StaffOrder; until: number } | null>(null);
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const signOut = useCallback(() => {
    forgetKey();
    setKey(null);
    setInfo(null);
    setPhase("signedOut");
  }, []);

  // Who this tablet is: its key, then its branch from the API
  useEffect(() => {
    setMuted(savedMuted());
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
          if (result.device.mode !== "queue") return signOut();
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

  // The live queue: the open queue first, then every change. Reconnects when the stream
  // ends, stalls, or the tablet wakes up (CLAUDE.md rule 9).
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
      readStream(
        `${API_URL}/v1/branches/${branchId}/stream`,
        { headers: deviceHeaders(key), signal: current.signal },
        (event) => {
          lastEvent = Date.now();
          if (event.event === "queue") {
            const queue = (JSON.parse(event.data) as { orders: StaffOrder[] }).orders;
            setOrders(queue.filter(isOpen));
            setLive(true);
            attempt = 0;
          } else if (event.event === "order") {
            const order = JSON.parse(event.data) as StaffOrder;
            setOrders((previous) => applyOrder(previous, order));
          }
        },
      )
        .catch((e: unknown) => {
          if (e instanceof StreamRefused && e.status === 401) {
            stopped = true;
            signOut();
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

  /** Sends one action; the stream brings the change to every tablet, this one included. */
  const act = useCallback(
    async (order: { id: string; number: string } | null, path: string, body?: unknown) => {
      if (!key) return null;
      const id = order?.id ?? path;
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
        if (e instanceof ApiError && e.status === 401) signOut();
        else if (e instanceof ApiError && e.code === "already_sent" && order)
          setError(t("errors.alreadySent", { number: order.number }));
        else if (e instanceof ApiError && e.status === 409 && order)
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
    [key, signOut, t],
  );

  const ready = useCallback(
    async (order: StaffOrder) => {
      if (!muted) confirmClick();
      if (await act(order, `/v1/orders/${order.id}/ready`))
        setAnnounce(t("announce.readyPending", { number: order.number }));
    },
    [act, muted, t],
  );
  const undo = useCallback(
    async (order: StaffOrder) => {
      if (await act(order, `/v1/orders/${order.id}/undo`))
        setAnnounce(t("announce.undone", { number: order.number }));
    },
    [act, t],
  );
  const collected = useCallback(
    async (order: StaffOrder) => {
      const result = await act(order, `/v1/orders/${order.id}/collected`);
      if (result) {
        setSnack({ order: result, until: Date.now() + COLLECTED_UNDO_MS });
        setAnnounce(t("announce.collected", { number: order.number }));
      }
    },
    [act, t],
  );
  const notReady = useCallback(
    async (order: StaffOrder) => {
      if (await act(order, `/v1/orders/${order.id}/recall`))
        setAnnounce(t("announce.recalled", { number: order.number }));
    },
    [act, t],
  );
  const undoCollected = useCallback(async () => {
    if (!snack) return;
    const { order } = snack;
    if (await act(order, `/v1/orders/${order.id}/undo`)) {
      setSnack(null);
      setAnnounce(t("announce.reopened", { number: order.number }));
    }
  }, [act, snack, t]);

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
          { id: "keypad", number: action.number },
          `/v1/branches/${branchId}/orders`,
          {
            number: action.number,
            ready: true,
          },
        );
        if (created) setAnnounce(t("announce.readyPending", { number: created.number }));
      }
      setDigits("");
    }
  }, [act, action, branchId, collected, muted, ready, t]);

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
  const busyKeypad = busy.has("keypad");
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
      />
    </li>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-solid border-divider ps-6 pe-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <p className="m-0 truncate font-display text-[19px] leading-[1.1] font-bold">
              {info?.branch.name}
            </p>
            <p className="m-0 truncate text-[13px] text-text-tertiary">{info?.device.name}</p>
          </div>
          <span
            role="status"
            className={`inline-flex items-center gap-2 rounded-pill bg-surface px-3 py-1.5 text-sm font-semibold ${
              live ? "text-pearl" : "text-amber"
            }`}
          >
            <i
              aria-hidden="true"
              className={`block size-2.5 rounded-full ${live ? "bg-pearl" : "bg-amber"}`}
            />
            {live ? t("live") : t("reconnecting")}
          </span>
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

      {error ? (
        <p
          role="alert"
          className="m-0 flex items-center gap-3 bg-coral px-6 py-3.5 text-base font-semibold text-ink"
        >
          {error}
        </p>
      ) : null}

      <main
        id="main"
        className="relative grid flex-1 grid-cols-1 gap-4 p-4 ps-6 lg:grid-cols-[repeat(3,minmax(0,1fr))_352px]"
      >
        <div className="lg:order-last">
          <Keypad
            digits={digits}
            format={format ?? { kind: "range", min: 1, max: 999 }}
            action={action}
            now={now}
            busy={busyKeypad}
            onDigits={setDigits}
            onSubmit={() => void submitKeypad()}
          />
        </div>
        <Column
          id="col-waiting"
          title={t("columns.waiting")}
          count={cols.waiting.length}
          icon={<i aria-hidden="true" className="block size-3 flex-none rounded-full bg-amber" />}
          tone="text-amber"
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

        {snack ? (
          <div
            role="status"
            className="sticky bottom-4 flex items-center justify-between gap-4 rounded-pill bg-pearl py-1 ps-[22px] pe-1 text-[17px] font-semibold text-ink lg:col-span-3"
          >
            <span>{t("snack.collected", { number: snack.order.number })}</span>
            <button
              type="button"
              className={`${staffButton} bg-ink text-pearl`}
              disabled={busy.has(snack.order.id)}
              onClick={() => void undoCollected()}
            >
              {t("actions.undo")}
            </button>
          </div>
        ) : null}
      </main>
      {/* Every action's result, read out once (rule 6) */}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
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
