"use client";

// The home page's live demo (docs/design/website-home.html): the visitor plays the kitchen.
// It runs entirely in the browser with made-up orders, and follows the real product step by
// step: READY is held 3 seconds for Undo (CLAUDE.md rule 12), the locked phone gets the alert,
// the customer answers "I'm coming", and Collected closes the order on both screens.
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { confirmClick, counterChime, unlockSound } from "@/staff/sound";

export type Stage = "waiting" | "pending" | "locked" | "ready" | "coming" | "done";

/** The real undo window (CLAUDE.md rule 12) and how long the lock screen shows the alert. */
export const UNDO_MS = 3000;
export const LOCKED_MS = 1600;

const NUMBER = "034";

export function DemoSimulator() {
  const t = useTranslations("site.home.demo");
  const [stage, setStage] = useState<Stage>("waiting");
  const [sound, setSound] = useState(true);
  const fill = useRef<HTMLSpanElement>(null);
  const phone = useRef<HTMLDivElement>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  // The held READY commits after the undo window, then the customer opens the alert
  useEffect(() => {
    if (stage === "pending") {
      const bar = fill.current;
      const anim = bar?.animate?.([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], {
        duration: UNDO_MS,
        easing: "linear",
        fill: "forwards",
      });
      const id = window.setTimeout(() => {
        setStage("locked");
        if (soundRef.current) counterChime();
        navigator.vibrate?.([300, 120, 300]);
        // Stacked layout: bring the customer's phone into view for the moment it rings
        const box = phone.current?.getBoundingClientRect();
        if (box && (box.top < 0 || box.bottom > window.innerHeight)) {
          const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
          phone.current?.scrollIntoView?.({
            behavior: reduce ? "auto" : "smooth",
            block: "center",
          });
        }
      }, UNDO_MS);
      return () => {
        window.clearTimeout(id);
        anim?.cancel();
      };
    }
    if (stage === "locked") {
      const id = window.setTimeout(() => setStage("ready"), LOCKED_MS);
      return () => window.clearTimeout(id);
    }
  }, [stage]);

  const ready = () => {
    // Inside the tap: browsers allow sound only after one
    if (sound) {
      unlockSound();
      confirmClick();
    }
    setStage("pending");
  };

  const hint = {
    waiting: [1, t("hintReady"), t("hintReadySub")],
    pending: [2, t("hintUndo"), t("hintUndoSub")],
    locked: [3, t("hintComing"), t("hintComingSub")],
    ready: [3, t("hintComing"), t("hintComingSub")],
    coming: [4, t("hintCollect"), t("hintCollectSub")],
    done: [4, t("hintDone"), ""],
  }[stage] as [number, string, string];

  const caption = {
    waiting: t("captionStart"),
    pending: t("captionStart"),
    locked: t("captionLocked"),
    ready: t("captionReady"),
    coming: t("captionReady"),
    done: t("captionDone"),
  }[stage];

  const mainOpen = stage === "waiting" || stage === "pending";

  return (
    <div className="rounded-[32px] border border-border bg-surface p-4 sm:p-7">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="rounded-md bg-pearl px-2 py-1 text-xs font-bold tracking-[0.08em] text-ink uppercase">
          {t("tag")}
        </span>
        <span className="font-display text-xl font-bold">{t("place")}</span>
        <div className="ms-auto flex gap-2">
          <button
            type="button"
            aria-pressed={sound}
            onClick={() => setSound((s) => !s)}
            className="inline-flex min-h-11 items-center gap-2 rounded-pill border-[1.5px] border-control-border px-4 text-sm font-semibold"
          >
            <SoundIcon on={sound} />
            {sound ? t("soundOn") : t("soundOff")}
          </button>
          <button
            type="button"
            onClick={() => setStage("waiting")}
            className="inline-flex min-h-11 items-center rounded-pill border-[1.5px] border-control-border px-4 text-sm font-semibold"
          >
            {t("restart")}
          </button>
        </div>
      </div>

      <div
        aria-live="polite"
        className="mb-6 flex items-center gap-3 rounded-2xl border border-border bg-ink px-4 py-3"
      >
        <span
          aria-label={t("stepLabel", { count: hint[0] })}
          role="img"
          className="grid size-8 flex-none place-items-center rounded-full bg-pearl font-display text-sm font-bold text-ink"
        >
          {hint[0]}
        </span>
        <p className="m-0 font-medium">
          {hint[1]}
          {hint[2] ? (
            <span className="block text-sm font-normal text-text-secondary">{hint[2]}</span>
          ) : null}
        </p>
      </div>

      <div className="grid items-center gap-8 lg:grid-cols-[1.4fr_1fr]">
        {/* Staff tablet */}
        <div>
          <p className="m-0 mb-2 flex justify-between gap-3 text-sm text-text-secondary">
            <span>{t("tabletLabel")}</span>
          </p>
          <div className="rounded-[26px] border-[10px] border-divider bg-ink p-4">
            <div className="mb-3 flex items-center justify-between text-sm text-text-secondary">
              <span className="font-display text-lg font-bold text-pearl">{t("orders")}</span>
              <span>{t("preparingCount", { count: mainOpen ? 2 : 1 })}</span>
            </div>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
              <OrderCard number="031" ready>
                <button type="button" disabled className={secondaryAction}>
                  {t("collected")}
                </button>
              </OrderCard>
              {stage !== "done" ? (
                <OrderCard number={NUMBER} ready={!mainOpen} atTable coming={stage === "coming"}>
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
                </OrderCard>
              ) : null}
              <OrderCard number="036">
                <button type="button" disabled className={`${primaryAction} opacity-45`}>
                  {t("ready")}
                </button>
              </OrderCard>
            </ul>
          </div>
        </div>

        {/* Customer phone */}
        <div className="flex flex-col items-center">
          <p className="m-0 mb-2 text-sm text-text-secondary">{t("phoneLabel")}</p>
          <div
            ref={phone}
            className="h-[560px] w-[272px] rounded-[44px] bg-[#000] p-[11px] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.7)]"
          >
            <div className="relative h-full overflow-hidden rounded-[34px] bg-ink">
              <PhoneScreen stage={stage} onComing={() => setStage("coming")} />
            </div>
          </div>
          <p className="m-0 mt-3 max-w-[290px] text-center text-sm text-text-secondary">
            {caption}
          </p>
        </div>
      </div>

      {stage === "done" ? (
        <div className="mt-8 flex flex-col items-center gap-4 text-center">
          <p className="m-0 font-display text-2xl font-bold">{t("replayTitle")}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <a
              href="#book"
              className="inline-flex min-h-[52px] items-center rounded-pill bg-pearl px-6 font-semibold text-ink"
            >
              {t("replayCta")}
            </a>
            <button
              type="button"
              onClick={() => setStage("waiting")}
              className="inline-flex min-h-[52px] items-center rounded-pill border-[1.5px] border-control-border px-6 font-semibold"
            >
              {t("replayAgain")}
            </button>
          </div>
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

function OrderCard({
  number,
  ready,
  atTable,
  coming,
  children,
}: {
  number: string;
  ready?: boolean;
  atTable?: boolean;
  coming?: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations("site.home.demo");
  return (
    <li
      aria-label={t("order", { number })}
      className="relative flex flex-col gap-3 rounded-[20px] border border-border bg-surface p-4"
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
        <span className="self-start rounded-pill bg-pearl px-3 py-1 text-sm font-semibold text-ink">
          {t("onTheWay")}
        </span>
      ) : null}
      {children}
    </li>
  );
}

function PhoneScreen({ stage, onComing }: { stage: Stage; onComing: () => void }) {
  const t = useTranslations("site.home.demo");
  const top = (
    <div className="flex items-center gap-2.5 font-display text-sm font-bold">
      <span
        aria-hidden="true"
        className="grid size-8 place-items-center rounded-full bg-amber text-xs text-ink"
      >
        KH
      </span>
      {t("restaurant")}
    </div>
  );

  if (stage === "waiting" || stage === "pending") {
    return (
      <div key="prep" className="site-fade absolute inset-0 flex flex-col px-5 pt-12 pb-5">
        {top}
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <span className="text-sm text-text-secondary">{t("yourOrder")}</span>
          <span className="font-display text-[76px] leading-none font-bold">{NUMBER}</span>
          <span className="mt-2 flex items-center gap-2 font-display text-lg font-bold text-amber">
            <span aria-hidden="true" className="size-3 rounded-full bg-amber" />
            {t("beingPrepared")}
          </span>
          <span className="text-sm text-text-secondary">{t("ahead", { count: 1 })}</span>
        </div>
        <p className="m-0 rounded-2xl border border-border bg-surface px-3.5 py-3 text-sm text-text-on-ink-card">
          {t("alertsOn")}
        </p>
      </div>
    );
  }
  if (stage === "locked") {
    return (
      <div key="lock" className="site-fade absolute inset-0 flex flex-col bg-[#0b0c11] px-4 pt-12">
        <span className="mt-4 text-center font-display text-6xl font-semibold">12:41</span>
        <span className="text-center text-sm text-text-secondary">{t("locked")}</span>
        <div
          role="status"
          className="my-auto flex items-start gap-2.5 rounded-2xl bg-divider px-3.5 py-3 text-sm"
        >
          <span
            aria-hidden="true"
            className="grid size-8 flex-none place-items-center rounded-lg border border-border bg-ink"
          >
            <span className="site-ready-dot size-3 rounded-full" />
          </span>
          <span>
            <b className="block">{t("restaurant")}</b>
            {t("notification", { number: NUMBER })}
          </span>
        </div>
      </div>
    );
  }
  if (stage === "ready" || stage === "coming") {
    return (
      <div
        key="ready"
        className="site-fade site-ready-screen absolute inset-0 flex flex-col px-5 pt-12 pb-5"
      >
        <div className="flex items-center gap-2.5 font-display text-sm font-bold">
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-full bg-ink text-xs text-pearl"
          >
            KH
          </span>
          {t("restaurant")}
        </div>
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-1 text-center"
        >
          <span
            aria-hidden="true"
            className="mb-2 grid size-[72px] place-items-center rounded-full bg-ink text-pearl"
          >
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
              <path
                d="M5 12.5l4.5 4.5L19 7.5"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="font-display text-2xl font-bold">{t("readyTitle")}</span>
          <span className="site-bounce font-display text-[84px] leading-none font-bold">
            {NUMBER}
          </span>
          <span className="text-sm font-semibold">{t("where")}</span>
        </div>
        {stage === "ready" ? (
          <ComingButton onClick={onComing} />
        ) : (
          <div className="rounded-2xl bg-ink px-4 py-3.5 text-center text-sm text-pearl">
            <b className="block font-display text-base">{t("onTheWayTitle")}</b>
            {t("onTheWayBody")}
          </div>
        )}
      </div>
    );
  }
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
      <span className="font-display text-[26px] leading-tight font-bold">{t("doneTitle")}</span>
      <span className="text-sm text-text-secondary">{t("doneBody", { number: NUMBER })}</span>
    </div>
  );
}

/** The customer's "I'm coming" lives in the phone; it moves the demo to "on the way". */
function ComingButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations("site.home.demo");
  return (
    <button
      type="button"
      onClick={onClick}
      className="site-ready-button min-h-14 rounded-pill text-lg font-semibold transition-transform duration-150 ease-out active:scale-[0.97]"
    >
      {t("coming")}
    </button>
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
