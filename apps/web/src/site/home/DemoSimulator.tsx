"use client";

// The home page's live demo: the visitor plays the kitchen and picks where the customer's
// phone is (locked in a pocket, in another app, on the order page). It follows the real
// product step by step: READY is held 3 seconds for Undo (CLAUDE.md rule 12), then the phone
// rings on the surface iOS would use (the notification and the order card on the lock screen,
// the Dynamic Island over another app, the READY screen on the page), "I'm coming" shows on
// the tablet, and Collected closes the order everywhere. Made-up orders, run in the browser.
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { confirmClick, counterChime, unlockSound } from "@/staff/sound";
import {
  Banner,
  CounterScreen,
  IslandOpen,
  IslandPill,
  LockScreen,
  NUMBER,
  OrderCard,
  OtherApp,
  Phone,
} from "./Devices";

export type Stage = "waiting" | "pending" | "ready" | "coming" | "done";
export type Mode = "locked" | "app" | "page";

/** The real undo window (CLAUDE.md rule 12). */
export const UNDO_MS = 3000;

const MODES: Mode[] = ["locked", "app", "page"];

export function DemoSimulator() {
  const t = useTranslations("site.home.demo");
  const th = useTranslations("site.home.hero");
  const [stage, setStage] = useState<Stage>("waiting");
  const [mode, setMode] = useState<Mode>("locked");
  const [sound, setSound] = useState(true);
  const [secs, setSecs] = useState(0);
  const fill = useRef<HTMLSpanElement>(null);
  const phone = useRef<HTMLDivElement>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  const open = stage === "waiting" || stage === "pending";

  // The order card counts the real time since the order was placed (rule 10)
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setSecs((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  // The held READY commits after the undo window, and the customer's phone rings
  useEffect(() => {
    if (stage !== "pending") return;
    const anim = fill.current?.animate?.([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], {
      duration: UNDO_MS,
      easing: "linear",
      fill: "forwards",
    });
    const id = window.setTimeout(() => {
      setStage("ready");
      if (soundRef.current) counterChime();
      navigator.vibrate?.([300, 120, 300]);
      // Stacked layout: bring the phone into view for the moment it rings
      const box = phone.current?.getBoundingClientRect();
      if (box && (box.top < 0 || box.bottom > window.innerHeight)) {
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        phone.current?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "center" });
      }
    }, UNDO_MS);
    return () => {
      window.clearTimeout(id);
      anim?.cancel();
    };
  }, [stage]);

  const restart = () => {
    setStage("waiting");
    setSecs(0);
  };
  const ready = () => {
    // Inside the tap: browsers allow sound only after one
    if (sound) {
      unlockSound();
      confirmClick();
    }
    setStage("pending");
  };
  const coming = () => setStage("coming");

  const hint = {
    waiting: [1, t("hintReady")],
    pending: [2, t("hintUndo")],
    ready: [3, t("hintComing")],
    coming: [4, t("hintCollect")],
    done: [4, t("hintDone")],
  }[stage] as [number, string];

  const waiting = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const comingButton = (onLime: boolean) => (
    <button
      type="button"
      onClick={coming}
      className={`min-h-11 rounded-pill text-[15px] font-semibold transition-transform duration-150 ease-out active:scale-[0.97] ${onLime ? "site-ready-button" : "site-ready-screen"}`}
    >
      {t("coming")}
    </button>
  );

  // What the phone shows, on the surface the visitor picked
  let screen: ReactNode;
  let island: ReactNode;
  if (mode === "locked") {
    screen = (
      <LockScreen date={th("date")}>
        {stage === "ready" || stage === "coming" ? (
          <div role="alert" className="flex flex-col gap-2.5">
            {stage === "ready" ? <Banner now={t("now")} animate /> : null}
            <OrderCard state={stage} action={comingButton(true)} />
          </div>
        ) : (
          <OrderCard state={stage === "done" ? "collected" : "preparing"} waiting={waiting} />
        )}
      </LockScreen>
    );
  } else if (mode === "app") {
    screen = <OtherApp label={t("otherApp")} />;
    island =
      stage === "ready" || stage === "coming" ? (
        <div role="alert" className="w-full">
          <IslandOpen state={stage} action={comingButton(false)} animate={stage === "ready"} />
        </div>
      ) : stage === "done" ? undefined : (
        <IslandPill waiting={waiting} />
      );
  } else {
    screen = <OrderPage stage={stage} onComing={comingButton(true)} />;
  }

  return (
    <div className="rounded-[32px] border border-border bg-surface p-4 sm:p-7">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="rounded-md bg-pearl px-2 py-1 text-xs font-bold tracking-[0.08em] text-ink uppercase">
          {t("tag")}
        </span>
        <span className="font-display text-lg font-bold sm:text-xl">{t("place")}</span>
        <div className="ms-auto flex gap-2">
          <button
            type="button"
            aria-pressed={sound}
            onClick={() => setSound((s) => !s)}
            className="inline-flex min-h-11 items-center gap-2 rounded-pill border-[1.5px] border-control-border px-3.5 text-sm font-semibold"
          >
            <SoundIcon on={sound} />
            {sound ? t("soundOn") : t("soundOff")}
          </button>
          <button
            type="button"
            onClick={restart}
            className="inline-flex min-h-11 items-center rounded-pill border-[1.5px] border-control-border px-3.5 text-sm font-semibold"
          >
            {t("restart")}
          </button>
        </div>
      </div>

      {/* Where the customer's phone is: each one shows another real surface */}
      <div role="group" aria-labelledby="demo-where" className="mb-4">
        <p id="demo-where" className="m-0 mb-2 text-sm font-semibold text-text-secondary">
          {t("where")}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border-[1.5px] px-2 py-2 text-center text-[13px] leading-tight font-semibold sm:flex-row sm:gap-2 sm:text-[15px] ${mode === m ? "border-pearl bg-pearl text-ink" : "border-control-border"}`}
            >
              <ModeIcon mode={m} />
              {t(m === "locked" ? "modeLocked" : m === "app" ? "modeApp" : "modePage")}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-live="polite"
        className="mb-6 flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-ink px-4 py-3"
      >
        <span
          aria-label={t("stepLabel", { count: hint[0] })}
          role="img"
          className="grid size-8 flex-none place-items-center rounded-full bg-pearl font-display text-sm font-bold text-ink"
        >
          {hint[0]}
        </span>
        <p className="m-0 font-medium">{hint[1]}</p>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[1.25fr_1fr]">
        {/* Staff tablet */}
        <div className="lg:col-start-1 lg:row-start-1">
          <p className="m-0 mb-2 text-sm text-text-secondary">{t("tabletLabel")}</p>
          <div className="rounded-[26px] border-[8px] border-[#07080b] bg-ink p-3 shadow-[0_0_0_1.5px_#3a3e50] sm:p-4">
            <div className="mb-3 flex items-center justify-between text-sm text-text-secondary">
              <span className="font-display text-lg font-bold text-pearl">{t("orders")}</span>
              <span>{t("preparingCount", { count: open ? 2 : 1 })}</span>
            </div>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
              <TabletOrder number="031" ready className="hidden sm:flex">
                <button type="button" disabled className={secondaryAction}>
                  {t("collected")}
                </button>
              </TabletOrder>
              {stage !== "done" ? (
                <TabletOrder number={NUMBER} ready={!open} atTable coming={stage === "coming"}>
                  {stage === "waiting" ? (
                    <button type="button" onClick={ready} className={primaryAction}>
                      {t("ready")}
                    </button>
                  ) : stage === "pending" ? (
                    <div className="flex min-h-16 items-center gap-3">
                      <span className="h-1.5 flex-1 overflow-hidden rounded bg-divider">
                        <span ref={fill} className="site-undo-fill block h-full bg-pearl" />
                      </span>
                      <button
                        type="button"
                        onClick={() => setStage("waiting")}
                        className="min-h-11 rounded-pill border-[1.5px] border-control-border px-4 font-semibold"
                      >
                        {t("undo")}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setStage("done")}
                      className={secondaryAction}
                    >
                      {t("collected")}
                    </button>
                  )}
                </TabletOrder>
              ) : null}
              <TabletOrder number="036" className="hidden sm:flex">
                <button type="button" disabled className={`${primaryAction} opacity-45`}>
                  {t("ready")}
                </button>
              </TabletOrder>
            </ul>
          </div>
        </div>

        {/* Customer's phone */}
        <div className="flex flex-col items-center lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <p className="m-0 mb-3 text-sm text-text-secondary">{t("phoneLabel")}</p>
          <div className="relative">
            <span aria-hidden="true" className="site-glow absolute -inset-8 sm:-inset-16" />
            <div
              ref={phone}
              key={stage === "ready" ? "ring" : "calm"}
              className={stage === "ready" ? "site-buzz" : ""}
            >
              <Phone island={island}>{screen}</Phone>
            </div>
          </div>
        </div>

        {/* Counter screen */}
        <div className="lg:col-start-1 lg:row-start-2">
          <CounterScreen
            label={t("counterLabel")}
            preparing={open ? ["034", "036"] : ["036"]}
            ready={open || stage === "done" ? ["031"] : ["031", "034"]}
          />
        </div>
      </div>

      {stage === "done" ? (
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a
            href="#book"
            className="inline-flex min-h-[52px] items-center rounded-pill bg-pearl px-6 font-semibold text-ink"
          >
            {t("replayCta")}
          </a>
          <button
            type="button"
            onClick={restart}
            className="inline-flex min-h-[52px] items-center rounded-pill border-[1.5px] border-control-border px-6 font-semibold"
          >
            {t("replayAgain")}
          </button>
        </div>
      ) : null}
      <p className="m-0 mt-6 text-center text-xs text-text-tertiary">{t("note")}</p>
    </div>
  );
}

const primaryAction =
  "min-h-16 w-full rounded-pill bg-pearl text-[19px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed";
const secondaryAction =
  "min-h-16 w-full rounded-pill border-[1.5px] border-control-border text-[19px] font-semibold transition-transform duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45";

function TabletOrder({
  number,
  ready,
  atTable,
  coming,
  className = "flex",
  children,
}: {
  number: string;
  ready?: boolean;
  atTable?: boolean;
  coming?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations("site.home.demo");
  return (
    <li
      aria-label={t("order", { number })}
      className={`relative flex-col gap-3 rounded-[20px] border border-border bg-surface p-4 ${className}`}
    >
      {atTable ? (
        <span className="absolute end-3 top-3 rounded-pill border border-border px-2 py-0.5 text-xs font-semibold text-text-secondary">
          {t("atTable")}
        </span>
      ) : null}
      <span className="font-display text-[44px] leading-none font-bold">{number}</span>
      <span className="flex items-center gap-2 text-sm text-text-secondary">
        <span
          aria-hidden="true"
          className={`size-2.5 rounded-full ${ready ? "bg-pearl" : "bg-amber"}`}
        />
        {ready ? t("statusReady") : t("statusPreparing")}
      </span>
      {coming ? (
        <span className="site-bounce self-start rounded-pill bg-pearl px-3 py-1 text-sm font-semibold text-ink">
          {t("onTheWay")}
        </span>
      ) : null}
      {children}
    </li>
  );
}

/** The customer's order page (browser or App Clip). */
export function OrderPage({ stage, onComing }: { stage: Stage; onComing?: ReactNode }) {
  const t = useTranslations("site.home.demo");
  const top = (dark: boolean) => (
    <div className="flex items-center gap-2.5 font-display text-sm font-bold">
      <span
        aria-hidden="true"
        className={`grid size-8 place-items-center rounded-full text-xs ${dark ? "bg-ink text-pearl" : "bg-amber text-ink"}`}
      >
        KH
      </span>
      {t("restaurant")}
    </div>
  );
  if (stage === "waiting" || stage === "pending") {
    return (
      <div key="prep" className="site-fade absolute inset-0 flex flex-col px-5 pt-14 pb-5">
        {top(false)}
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <span className="text-sm text-text-secondary">{t("yourOrder")}</span>
          <span className="font-display text-[72px] leading-none font-bold">{NUMBER}</span>
          <span className="mt-2 flex items-center gap-2 font-display text-lg font-bold text-amber">
            <span aria-hidden="true" className="size-3 rounded-full bg-amber" />
            {t("beingPrepared")}
          </span>
          <span className="text-sm text-text-secondary">{t("ahead", { count: 1 })}</span>
        </div>
        <p className="m-0 rounded-2xl border border-border bg-surface px-3.5 py-3 text-[13px] text-text-on-ink-card">
          {t("alertsOn")}
        </p>
      </div>
    );
  }
  if (stage === "done") {
    return (
      <div
        key="done"
        className="site-fade absolute inset-0 flex flex-col items-center justify-center gap-2 px-5 text-center"
      >
        <span aria-hidden="true" className="mb-3 flex gap-2">
          <span className="size-4 rounded-full bg-pearl" />
          <span className="size-4 rounded-full bg-pearl" />
          <span className="site-ready-dot size-4 rounded-full" />
        </span>
        <span className="font-display text-[24px] leading-tight font-bold">{t("doneTitle")}</span>
      </div>
    );
  }
  return (
    <div
      key="ready"
      role={onComing ? "alert" : undefined}
      className="site-fade site-ready-screen absolute inset-0 flex flex-col px-5 pt-14 pb-5"
    >
      {top(true)}
      <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center">
        <span
          aria-hidden="true"
          className="mb-2 grid size-[64px] place-items-center rounded-full bg-ink text-pearl"
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
            <path
              d="M5 12.5l4.5 4.5L19 7.5"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="font-display text-[22px] leading-tight font-bold">
          {stage === "ready" ? t("readyTitle") : t("onTheWayTitle")}
        </span>
        <span className="site-bounce font-display text-[76px] leading-none font-bold">
          {NUMBER}
        </span>
        <span className="text-sm font-semibold">
          {stage === "ready" ? t("where2") : t("onTheWayBody")}
        </span>
      </div>
      {stage === "ready" ? onComing : null}
    </div>
  );
}

function ModeIcon({ mode }: { mode: Mode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      {mode === "locked" ? (
        <>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 018 0v3" />
        </>
      ) : mode === "app" ? (
        <>
          <rect x="4" y="4" width="7" height="7" rx="2" />
          <rect x="13" y="4" width="7" height="7" rx="2" />
          <rect x="4" y="13" width="7" height="7" rx="2" />
          <rect x="13" y="13" width="7" height="7" rx="2" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
        </>
      )}
    </svg>
  );
}

function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 9h4l5-4v14l-5-4H4z" />
      {on ? (
        <path d="M17 9a4 4 0 010 6M19.5 6.5a7.5 7.5 0 010 11" />
      ) : (
        <path d="M17 9l5 6M22 9l-5 6" />
      )}
    </svg>
  );
}
