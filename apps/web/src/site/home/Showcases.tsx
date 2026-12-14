"use client";

// Two sections you can play with instead of read: the staff tablet's six features, each one
// working in a small tablet (tap READY, undo, recall, go offline, call the next number), and
// the privacy promise as one real order record you can jump 24 hours ahead to see the alert
// address deleted. Made-up orders, real behaviour (CLAUDE.md rules 10 and 12).
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { CounterScreen, NUMBER } from "./Devices";

const STAFF = ["ready", "undo", "recall", "offline", "counter", "setup"] as const;
type Feature = (typeof STAFF)[number];

const big =
  "min-h-[64px] w-full rounded-pill text-[19px] font-bold transition-transform duration-150 ease-out active:scale-[0.97]";

export function StaffShowcase() {
  const t = useTranslations("site.home.staff");
  const [feature, setFeature] = useState<Feature>("ready");

  return (
    <div className="mt-12 grid items-center gap-8 text-start lg:grid-cols-[1fr_1.1fr] lg:gap-14">
      <div
        role="group"
        aria-label={t("pick")}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-1"
      >
        {STAFF.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={feature === f}
            onClick={() => setFeature(f)}
            className={`flex min-h-[60px] flex-col items-start justify-center rounded-[20px] px-4 py-3 text-start transition-colors duration-150 ${feature === f ? "bg-pearl text-ink" : "bg-surface text-pearl hover:bg-divider"}`}
          >
            <span className="font-display text-[16px] font-bold sm:text-[18px]">
              {t(`${f}.title`)}
            </span>
            <span
              className={`mt-0.5 hidden text-[14px] lg:block ${feature === f ? "text-ink/75" : "text-text-secondary"}`}
            >
              {t(`${f}.body`)}
            </span>
          </button>
        ))}
      </div>

      {/* The tablet: each feature, working */}
      <div className="site-dark relative flex min-h-[380px] flex-col rounded-[36px] bg-surface p-3 text-pearl shadow-[0_40px_80px_-40px_rgb(0_0_0/0.6)] sm:p-4">
        <div className="flex flex-1 flex-col rounded-[26px] bg-ink p-5 sm:p-7">
          <p aria-live="polite" className="m-0 mb-5 text-[15px] text-text-secondary">
            {t(`demo.${feature}Hint`)}
          </p>
          <div key={feature} className="site-fade flex flex-1 flex-col justify-center">
            <Scene feature={feature} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Scene({ feature }: { feature: Feature }) {
  const t = useTranslations("site.home.staff.demo");
  const td = useTranslations("site.home.demo");
  const [step, setStep] = useState(0);
  const [queue, setQueue] = useState(["036", "037", "039"]);
  const [ready, setReady] = useState(["031", NUMBER]);

  // Undo: the 3-second window runs out by itself
  useEffect(() => {
    if (feature !== "undo" || step !== 1) return;
    const id = window.setTimeout(() => setStep(3), 3000);
    return () => window.clearTimeout(id);
  }, [feature, step]);

  const card = (status: "preparing" | "ready", extra?: ReactNode) => (
    <div className="flex items-center justify-between gap-4 rounded-[22px] bg-surface p-5">
      <span className="font-display text-[56px] leading-none font-bold">{NUMBER}</span>
      <span className="flex items-center gap-2 text-[16px] text-text-secondary">
        <span
          aria-hidden="true"
          className={`size-3 rounded-full ${status === "preparing" ? "bg-amber" : "bg-pearl"}`}
        />
        {status === "preparing" ? td("statusPreparing") : td("statusReady")}
      </span>
      {extra}
    </div>
  );
  const note = (text: string) => <p className="m-0 mt-4 text-[16px] font-semibold">{text}</p>;

  switch (feature) {
    case "ready":
      return (
        <div className="flex flex-col gap-4">
          {card(step ? "ready" : "preparing")}
          {step ? (
            <>
              {note(t("readyDone"))}
              <button
                type="button"
                onClick={() => setStep(0)}
                className="self-start text-[15px] font-semibold underline underline-offset-4"
              >
                {t("again")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setStep(1)} className={`${big} bg-pearl text-ink`}>
              {td("ready")}
            </button>
          )}
        </div>
      );
    case "undo":
      return (
        <div className="flex flex-col gap-4">
          {card("preparing")}
          {step === 0 ? (
            <button type="button" onClick={() => setStep(1)} className={`${big} bg-pearl text-ink`}>
              {td("ready")}
            </button>
          ) : step === 1 ? (
            <div className="flex min-h-[64px] items-center gap-4">
              <span className="h-2 flex-1 overflow-hidden rounded bg-divider">
                <span className="site-undo-fill block h-full bg-pearl" />
              </span>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="min-h-12 rounded-pill bg-pearl px-6 text-[17px] font-semibold text-ink"
              >
                {td("undo")}
              </button>
            </div>
          ) : (
            <>
              {note(step === 2 ? t("undoDone") : t("readyDone"))}
              <button
                type="button"
                onClick={() => setStep(0)}
                className="self-start text-[15px] font-semibold underline underline-offset-4"
              >
                {t("again")}
              </button>
            </>
          )}
        </div>
      );
    case "recall":
      return (
        <div className="flex flex-col gap-4">
          {card(step ? "preparing" : "ready")}
          <button
            type="button"
            onClick={() => setStep(step ? 0 : 1)}
            className={`${big} bg-ink text-pearl ring-[1.5px] ring-control-border`}
          >
            {step ? t("recallAgain") : t("recallButton")}
          </button>
          {step ? note(t("recallDone")) : null}
        </div>
      );
    case "offline":
      return (
        <div className="flex flex-col gap-4">
          <span
            className={`self-start rounded-pill px-3 py-1 text-[14px] font-semibold ${step === 2 ? "bg-pearl text-ink" : "bg-coral/15 text-coral"}`}
          >
            {step === 2 ? t("online") : t("offline")}
          </span>
          {card("ready")}
          {step === 0 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              className={`${big} bg-ink text-pearl ring-[1.5px] ring-control-border`}
            >
              {td("collected")}
            </button>
          ) : step === 1 ? (
            <>
              {note(t("queued"))}
              <button
                type="button"
                onClick={() => setStep(2)}
                className={`${big} bg-pearl text-ink`}
              >
                {t("wifiBack")}
              </button>
            </>
          ) : (
            <>
              {note(t("sent"))}
              <button
                type="button"
                onClick={() => setStep(0)}
                className="self-start text-[15px] font-semibold underline underline-offset-4"
              >
                {t("again")}
              </button>
            </>
          )}
        </div>
      );
    case "counter":
      return (
        <div className="flex flex-col gap-4">
          <CounterScreen preparing={queue} ready={ready} />
          <button
            type="button"
            disabled={queue.length === 0}
            onClick={() => {
              const [next, ...rest] = queue;
              if (!next) return;
              setQueue(rest);
              setReady([...ready.slice(-1), next]);
            }}
            className={`${big} bg-pearl text-ink disabled:opacity-40`}
          >
            {t("callNext")}
          </button>
          {queue.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                setQueue(["036", "037", "039"]);
                setReady(["031", NUMBER]);
              }}
              className="self-start text-[15px] font-semibold underline underline-offset-4"
            >
              {t("again")}
            </button>
          ) : null}
        </div>
      );
    case "setup":
      return (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {(["setupPrint", "setupStick", "setupTablet"] as const).map((key, n) => (
            <li key={key}>
              <button
                type="button"
                aria-pressed={step > n}
                onClick={() => setStep(step > n ? n : n + 1)}
                className={`flex min-h-[60px] w-full items-center gap-4 rounded-[20px] px-4 text-start text-[17px] font-semibold transition-colors duration-150 ${step > n ? "bg-pearl text-ink" : "bg-surface"}`}
              >
                <span
                  aria-hidden="true"
                  className={`grid size-8 flex-none place-items-center rounded-full text-[14px] ${step > n ? "bg-ink text-pearl" : "border-[1.5px] border-control-border"}`}
                >
                  {step > n ? "✓" : n + 1}
                </span>
                {t(key)}
              </button>
            </li>
          ))}
          {step === 3 ? note(t("setupDone")) : null}
        </ol>
      );
  }
}

const PRIVACY_ROWS = ["name", "email", "phone", "number", "alert"] as const;

export function PrivacyShowcase() {
  const t = useTranslations("site.home.privacy.demo");
  const [later, setLater] = useState(false);

  return (
    <div className="mx-auto mt-12 max-w-[620px] text-start">
      <div className="site-dark rounded-[32px] bg-surface p-5 text-pearl sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 font-display text-[20px] font-bold">{t("title")}</p>
          <span className="rounded-pill bg-ink px-3 py-1 text-[14px] font-semibold text-text-secondary">
            {later ? t("timeLater") : t("timeNow")}
          </span>
        </div>
        <dl className="m-0 mt-5 flex flex-col gap-2">
          {PRIVACY_ROWS.map((row) => {
            const never = row === "name" || row === "email" || row === "phone";
            const gone = row === "alert" && later;
            return (
              <div
                key={row}
                className="flex min-h-[56px] items-center justify-between gap-4 rounded-[18px] bg-ink px-4"
              >
                <dt
                  className={`text-[16px] font-semibold ${never || gone ? "text-text-tertiary line-through" : ""}`}
                >
                  {t(row)}
                </dt>
                <dd
                  className={`m-0 text-end text-[14px] ${never || gone ? "text-text-tertiary" : "text-text-secondary"}`}
                >
                  {never
                    ? t("never")
                    : row === "number"
                      ? t("kept")
                      : gone
                        ? t("deleted")
                        : t("encrypted")}
                </dd>
              </div>
            );
          })}
        </dl>
        <button
          type="button"
          aria-pressed={later}
          onClick={() => setLater((l) => !l)}
          className="mt-5 min-h-[56px] w-full rounded-pill bg-pearl text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]"
        >
          {later ? t("back") : t("skip")}
        </button>
      </div>
      <p className="m-0 mt-5 text-center text-[16px] text-text-secondary">{t("eu")}</p>
    </div>
  );
}
