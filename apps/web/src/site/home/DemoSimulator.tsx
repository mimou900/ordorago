"use client";

// The home page's live demo: the visitor plays the kitchen and picks where the customer's
// phone is (locked in a pocket, in another app, on the order page). It follows the real
// product step by step: READY is held 3 seconds for Undo (CLAUDE.md rule 12), then the phone
// rings on the surface iOS would use (the notification and the order card on the lock screen,
// the Dynamic Island over another app, the READY screen on the page), "I'm coming" shows on
// the tablet, and Collected closes the order. One order, one button at a time. Made-up order,
// run in the browser.
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { confirmClick, counterChime, unlockSound } from "@/staff/sound";
import {
  Banner,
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
    waiting: t("hintReady"),
    pending: t("hintUndo"),
    ready: t("hintComing"),
    coming: t("hintCollect"),
    done: t("hintDone"),
  }[stage];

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
    <div className="mt-5 flex flex-col">
      <p
        aria-live="polite"
        className="m-0 min-h-[1.6em] text-[18px] text-text-secondary sm:text-[20px]"
      >
        {hint}
      </p>

      {/* The three moves of the demo, the current one lit: who does what, at a glance */}
      <ol className="mx-auto mt-5 mb-0 grid w-full max-w-[680px] list-none grid-cols-3 gap-1 p-0 text-[12px] leading-tight font-semibold sm:mt-6 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-2 sm:text-[15px]">
        {(["guideReady", "guidePhone", "guideCollect"] as const).map((key, n) => {
          const at =
            stage === "waiting" || stage === "pending"
              ? 0
              : stage === "ready"
                ? 1
                : stage === "coming"
                  ? 2
                  : 3;
          return (
            <li
              key={key}
              aria-current={at === n ? "step" : undefined}
              className={`flex min-h-10 flex-col items-center justify-center gap-1 rounded-[18px] px-2 py-2 text-center transition-colors duration-200 sm:flex-row sm:gap-2 sm:rounded-pill sm:px-3.5 sm:py-0 ${at === n ? "bg-pearl text-ink" : at > n ? "text-pearl" : "text-text-tertiary"}`}
            >
              <span
                aria-hidden="true"
                className={`grid size-6 place-items-center rounded-full text-[12px] ${at === n ? "bg-ink text-pearl" : "border-[1.5px] border-current"}`}
              >
                {at > n ? "✓" : n + 1}
              </span>
              {t(key)}
            </li>
          );
        })}
      </ol>

      {/* Where the customer's phone is: each one shows another real surface */}
      <div
        role="group"
        aria-label={t("where")}
        className="order-3 mx-auto mt-8 grid w-full max-w-[680px] grid-cols-3 gap-1 rounded-pill bg-surface p-1.5 sm:order-none"
      >
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-pill px-2 text-[13px] leading-tight font-semibold transition-colors duration-150 sm:text-[15px] ${mode === m ? "bg-pearl text-ink" : "text-text-secondary hover:text-pearl"}`}
          >
            <ModeIcon mode={m} />
            {t(m === "locked" ? "modeLocked" : m === "app" ? "modeApp" : "modePage")}
          </button>
        ))}
      </div>

      <div className="order-2 mx-auto mt-6 grid w-full max-w-[980px] items-center gap-5 sm:order-none sm:mt-12 sm:gap-8 lg:grid-cols-2 lg:gap-16">
        {/* The staff tablet's order card */}
        <div
          role="group"
          aria-label={t("order", { number: NUMBER })}
          className="site-dark flex flex-col gap-3 rounded-[28px] bg-surface p-4 text-start text-pearl sm:gap-5 sm:p-8"
        >
          <span className="text-[15px] font-semibold text-text-secondary">{t("tabletLabel")}</span>
          <div className="flex items-end justify-between gap-4">
            <span className="font-display text-[48px] leading-[0.85] font-bold tracking-[-0.03em] sm:text-[112px]">
              {NUMBER}
            </span>
            {stage === "coming" ? (
              <span className="site-bounce mb-2 rounded-pill bg-pearl px-3.5 py-1.5 text-[15px] font-semibold text-ink">
                {t("onTheWay")}
              </span>
            ) : null}
          </div>
          <span className="flex items-center gap-2.5 text-[17px] text-text-secondary">
            <span
              aria-hidden="true"
              className={`size-3 rounded-full ${open ? "bg-amber" : stage === "done" ? "bg-text-tertiary" : "bg-pearl"}`}
            />
            {open ? t("statusPreparing") : stage === "done" ? t("collected") : t("statusReady")}
          </span>
          {stage === "waiting" ? (
            <button type="button" onClick={ready} className={primaryAction}>
              {t("ready")}
            </button>
          ) : stage === "pending" ? (
            <div className="flex min-h-[72px] items-center gap-4">
              <span className="h-2 flex-1 overflow-hidden rounded bg-divider">
                <span ref={fill} className="site-undo-fill block h-full bg-pearl" />
              </span>
              <button
                type="button"
                onClick={() => setStage("waiting")}
                className="min-h-12 rounded-pill bg-ink px-6 text-[17px] font-semibold"
              >
                {t("undo")}
              </button>
            </div>
          ) : stage === "done" ? (
            <div className="flex min-h-[72px] flex-wrap items-center gap-3">
              <a
                href="#book"
                className="inline-flex min-h-12 items-center rounded-pill bg-pearl px-6 font-semibold text-ink"
              >
                {t("replayCta")}
              </a>
              <button
                type="button"
                onClick={restart}
                className="inline-flex min-h-12 items-center rounded-pill px-4 font-semibold hover:underline"
              >
                {t("replayAgain")}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setStage("done")} className={secondaryAction}>
              {t("collected")}
            </button>
          )}
        </div>

        {/* The customer's phone */}
        <div className="relative order-first flex flex-col items-center gap-4 lg:order-last">
          <span className="relative rounded-pill bg-surface px-3.5 py-1.5 text-[14px] font-semibold text-text-secondary">
            {t("phoneLabel")}
          </span>
          <span aria-hidden="true" className="site-glow absolute -inset-6 sm:-inset-14" />
          <div
            ref={phone}
            key={stage === "ready" ? "ring" : "calm"}
            className={`relative ${stage === "ready" ? "site-buzz" : ""}`}
          >
            <Phone
              island={island}
              size="aspect-[9/12.4] w-[min(270px,72vw)] sm:aspect-[9/14.5] sm:w-[min(330px,74vw)]"
            >
              {screen}
            </Phone>
          </div>
        </div>
      </div>

      <div className="order-4 mt-6 flex items-center justify-center gap-2 sm:order-none sm:mt-10">
        <button
          type="button"
          aria-pressed={sound}
          onClick={() => setSound((s) => !s)}
          className="inline-flex min-h-11 items-center gap-2 rounded-pill px-3 text-[15px] font-semibold text-text-secondary hover:text-pearl"
        >
          <SoundIcon on={sound} />
          {sound ? t("soundOn") : t("soundOff")}
        </button>
        <button
          type="button"
          onClick={restart}
          className="inline-flex min-h-11 items-center rounded-pill px-3 text-[15px] font-semibold text-text-secondary hover:text-pearl"
        >
          {t("restart")}
        </button>
      </div>
      <p className="order-5 m-0 mt-2 text-xs text-text-tertiary sm:order-none">{t("note")}</p>
    </div>
  );
}

const primaryAction =
  "min-h-[72px] w-full rounded-pill bg-pearl text-[22px] font-bold tracking-[0.02em] text-ink transition-transform duration-150 ease-out active:scale-[0.97]";
const secondaryAction =
  "min-h-[72px] w-full rounded-pill bg-ink text-[20px] font-semibold transition-transform duration-150 ease-out active:scale-[0.97]";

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
        <p className="m-0 rounded-2xl bg-surface px-3.5 py-3 text-[13px] text-text-on-ink-card">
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
      className="hidden flex-none sm:block"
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
