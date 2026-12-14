"use client";

// The hero's phone plays the customer's whole journey on its own, one real screen at a time:
// the App Clip card after the scan, the receipt number, the order card on the lock screen,
// READY on the lock screen, the Dynamic Island over another app, and "I'm coming" on the staff
// tablet. Pause button and step dots (WCAG 2.2.2); with reduced motion it starts paused.
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  AppIcon,
  Banner,
  ComingPicture,
  IslandOpen,
  LockScreen,
  NUMBER,
  OrderCard,
  OtherApp,
  Phone,
} from "./Devices";

const SCENES = ["scan", "number", "wait", "ready", "island", "coming"] as const;
type Scene = (typeof SCENES)[number];
export const SCENE_MS = 3200;

export function HeroPhone() {
  const t = useTranslations("site.home.hero");
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setPlaying(false);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setI((n) => (n + 1) % SCENES.length), SCENE_MS);
    return () => window.clearInterval(id);
  }, [playing]);

  const scene = SCENES[i] as Scene;

  return (
    <div className="flex flex-col items-center">
      <div className="relative">
        <span aria-hidden="true" className="site-glow absolute -inset-8 sm:-inset-20" />
        <div aria-hidden="true" key={scene} className={scene === "ready" ? "site-buzz" : ""}>
          <SceneScreen scene={scene} />
        </div>
        {scene === "coming" ? (
          <span
            aria-hidden="true"
            className="site-drop absolute -start-2 bottom-[18%] flex items-center gap-2.5 rounded-2xl border border-border bg-surface py-2.5 ps-2.5 pe-4 text-[13px] leading-tight shadow-[0_14px_30px_-14px_rgb(0_0_0/0.8)] sm:-start-16"
          >
            <span className="grid size-9 place-items-center rounded-[10px] bg-pearl font-display text-[13px] font-bold text-ink">
              {NUMBER}
            </span>
            <span>
              <b className="block">{t("tabletChip")}</b>
              <span className="text-text-secondary">{t("tabletChipSub")}</span>
            </span>
          </span>
        ) : null}
      </div>

      <p className="m-0 mt-6 min-h-[3em] max-w-[300px] text-center font-display text-[19px] leading-snug font-bold">
        {t(`scenes.${scene}`)}
      </p>
      <div className="mt-2 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? t("pause") : t("play")}
          className="grid size-11 place-items-center rounded-full text-text-secondary hover:text-pearl"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            {playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4l13 8-13 8z" />}
          </svg>
        </button>
        <ol aria-label={t("stepsLabel")} className="m-0 flex list-none p-0">
          {SCENES.map((s, n) => (
            <li key={s}>
              <button
                type="button"
                aria-label={t("goTo", { count: n + 1 })}
                aria-current={n === i ? "step" : undefined}
                onClick={() => {
                  setI(n);
                  setPlaying(false);
                }}
                className="grid size-11 place-items-center"
              >
                <span
                  className={`block h-2 rounded-full transition-transform duration-150 ${n === i ? "w-6 bg-pearl" : "w-2 bg-control-border"}`}
                />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function SceneScreen({ scene }: { scene: Scene }) {
  const t = useTranslations("site.home.hero");
  const td = useTranslations("site.home.demo");
  const ts = useTranslations("site.home.steps");
  const size = "w-[min(296px,72vw)]";

  if (scene === "scan") {
    return (
      <Phone size={size}>
        <div className="site-fade absolute inset-0 bg-[#1b1c22]">
          {/* The camera aimed at the QR stand on the counter */}
          <div className="absolute inset-x-[18%] top-[18%] aspect-square rounded-[18px] border-2 border-pearl/80 p-[12%]">
            <QrMark />
          </div>
          <div className="site-drop absolute inset-x-[4%] bottom-[3%] rounded-[24px] bg-pearl p-3.5 text-ink">
            <div className="mb-3 aspect-[16/7] rounded-[14px] bg-ink" />
            <div className="flex items-center gap-2.5">
              <AppIcon className="size-9" />
              <span className="min-w-0 flex-1 leading-tight">
                <b className="block font-display text-[15px]">{td("restaurant")}</b>
                <span className="text-[12px] text-[#55534e]">{ts("clipTitle")}</span>
              </span>
              <span className="rounded-pill bg-ink px-4 py-1.5 text-[13px] font-semibold text-pearl">
                {ts("clipOpen")}
              </span>
            </div>
          </div>
        </div>
      </Phone>
    );
  }
  if (scene === "number") {
    return (
      <Phone size={size}>
        <div className="site-fade absolute inset-0 flex flex-col px-[7%] pt-[20%] pb-[6%]">
          <span className="font-display text-sm font-bold">{td("restaurant")}</span>
          <span className="mt-6 text-[12px] text-text-secondary">{ts("numberLabel")}</span>
          <span className="mt-1 rounded-[14px] border-[1.5px] border-pearl px-3 py-2 font-display text-[34px] font-bold tracking-[0.1em]">
            {NUMBER}
          </span>
          <span className="mt-3 rounded-pill bg-pearl py-2.5 text-center text-[14px] font-semibold text-ink">
            {ts("numberGo")}
          </span>
          <span className="mt-auto grid grid-cols-3 gap-1.5 font-display text-[17px] font-semibold">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", ""].map((k, n) => (
              <span
                key={n}
                className={`grid h-9 place-items-center rounded-[10px] ${k ? "bg-surface" : ""}`}
              >
                {k}
              </span>
            ))}
          </span>
        </div>
      </Phone>
    );
  }
  if (scene === "wait") {
    return (
      <Phone size={size}>
        <LockScreen date={t("date")}>
          <div className="site-fade">
            <OrderCard state="preparing" waiting="4:12" />
          </div>
        </LockScreen>
      </Phone>
    );
  }
  if (scene === "ready") {
    return (
      <Phone size={size}>
        <LockScreen date={t("date")}>
          <Banner now={t("now")} animate />
          <OrderCard state="ready" action={<ComingPicture label={td("coming")} />} />
        </LockScreen>
      </Phone>
    );
  }
  if (scene === "island") {
    return (
      <Phone
        size={size}
        island={
          <IslandOpen state="ready" animate action={<ComingPicture label={td("coming")} onInk />} />
        }
      >
        <OtherApp label={td("otherApp")} />
      </Phone>
    );
  }
  return (
    <Phone size={size}>
      <LockScreen date={t("date")}>
        <OrderCard state="coming" />
      </LockScreen>
    </Phone>
  );
}

/** A QR-like pattern (decoration, not a working code). */
function QrMark() {
  const cells = "1110111100101110111000010110100100111101011011001010111011100110100101110110111";
  return (
    <span className="grid size-full grid-cols-9 gap-[3px]">
      {cells.split("").map((c, n) => (
        <span key={n} className={c === "1" ? "rounded-[2px] bg-pearl" : ""} />
      ))}
    </span>
  );
}
