// The devices drawn on the home page: an iPhone with its Dynamic Island, the lock screen, the
// order card (Live Activity, docs/design/live-activity.html), the notification banner, the
// counter screen and the staff tablet's order card. They copy the real product's screens, so
// the page shows what customers and staff actually see. Lime only on READY (CLAUDE.md rule 8).
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

export const NUMBER = "034";

/** An iPhone. `island` replaces the idle Dynamic Island; `size` sets its width. */
export function Phone({
  children,
  island,
  className = "",
  size = "w-[min(290px,74vw)]",
}: {
  children: ReactNode;
  island?: ReactNode;
  className?: string;
  size?: string;
}) {
  return (
    <div
      className={`site-dark relative aspect-[9/19.3] text-pearl ${size} rounded-[44px] bg-[#07080b] p-[9px] shadow-[0_0_0_1.5px_#3a3e50,0_40px_80px_-30px_rgb(0_0_0/0.9)] ${className}`}
    >
      <div className="relative h-full overflow-hidden rounded-[35px] bg-ink">
        {children}
        <div className="pointer-events-none absolute inset-x-0 top-[1.6%] z-20 flex justify-center px-2 [&>*]:pointer-events-auto">
          {island ?? <span className="h-[27px] w-[34%] rounded-full bg-[#000]" />}
        </div>
      </div>
    </div>
  );
}

export function LockScreen({ date, children }: { date: string; children: ReactNode }) {
  return (
    <div className="site-wallpaper absolute inset-0 flex flex-col px-[5%] pt-[13%] pb-[5%] text-pearl">
      <span className="text-center text-[13px] font-semibold opacity-80">{date}</span>
      <span className="text-center font-display text-[clamp(44px,15vw,64px)] leading-none font-semibold tracking-[-0.02em]">
        12:48
      </span>
      <div className="mt-auto flex flex-col gap-2.5">{children}</div>
    </div>
  );
}

/** The three dots of the ORDORAGO app icon; the last one is the logo's lime O. */
export function AppIcon({ className = "size-8" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid flex-none place-items-center rounded-[26%] border border-border bg-ink ${className}`}
    >
      <span className="flex gap-[2px]">
        <span className="size-[5px] rounded-full border border-pearl" />
        <span className="size-[5px] rounded-full border border-pearl" />
        <span className="site-ready-dot size-[5px] rounded-full" />
      </span>
    </span>
  );
}

export function Banner({ now, animate }: { now: string; animate?: boolean }) {
  const t = useTranslations("site.home.demo");
  return (
    <div
      className={`flex items-start gap-2.5 rounded-[20px] bg-[#2b2d38]/95 p-3 text-[13px] leading-snug text-pearl shadow-[0_10px_30px_-10px_rgb(0_0_0/0.8)] ${animate ? "site-drop" : ""}`}
    >
      <AppIcon className="size-9" />
      <span className="min-w-0 flex-1">
        <span className="flex justify-between gap-2">
          <b>{t("restaurant")}</b>
          <span className="text-text-secondary">{now}</span>
        </span>
        {t("notification", { number: NUMBER })}
      </span>
    </div>
  );
}

export type CardState = "preparing" | "ready" | "coming" | "collected";

/** The order card (Live Activity) on the lock screen. */
export function OrderCard({
  state,
  waiting,
  action,
}: {
  state: CardState;
  waiting?: string;
  /** The "I'm coming" control: a button in the demo, a picture elsewhere. */
  action?: ReactNode;
}) {
  const t = useTranslations("site.home.demo");
  const lime = state === "ready" || state === "coming";
  const who = (
    <span className="flex items-center gap-2 font-semibold">
      <span
        aria-hidden="true"
        className={`grid size-[22px] place-items-center rounded-full font-display text-[10px] font-bold ${lime ? "bg-ink/15" : "bg-surface"}`}
      >
        KH
      </span>
      {t("restaurant")}
    </span>
  );
  if (state === "collected") {
    return (
      <div className="site-fade rounded-[22px] bg-ink p-3.5 text-pearl">
        <p className="m-0 font-display text-[17px] font-bold">{t("doneTitle")}</p>
        <p className="m-0 mt-1 text-[12px] text-text-secondary">
          {t("restaurant")} · #{NUMBER}
        </p>
      </div>
    );
  }
  if (!lime) {
    return (
      <div className="flex flex-col gap-2.5 rounded-[22px] bg-ink p-3.5 text-[12px] text-pearl">
        <div className="flex items-center justify-between gap-2">
          {who}
          {waiting ? (
            <span className="text-text-secondary tabular-nums">
              {t("waiting", { time: waiting })}
            </span>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-[34px] leading-none font-bold">#{NUMBER}</span>
          <span className="flex items-center gap-1.5 font-display text-[15px] font-semibold text-amber">
            <span aria-hidden="true" className="size-2.5 rounded-full bg-amber" />
            {t("beingPrepared")}
          </span>
        </div>
        <ol aria-hidden="true" className="m-0 grid list-none grid-cols-3 gap-1.5 p-0 text-[10px]">
          <li className="before:mb-1 before:block before:h-1 before:rounded before:bg-pearl">
            {t("stepReceived")}
          </li>
          <li className="font-semibold text-amber before:mb-1 before:block before:h-1 before:rounded before:bg-amber">
            {t("stepPreparing")}
          </li>
          <li className="text-text-tertiary before:mb-1 before:block before:h-1 before:rounded before:bg-divider">
            {t("stepReady")}
          </li>
        </ol>
      </div>
    );
  }
  return (
    <div className="site-fade site-ready-screen flex flex-col gap-2.5 rounded-[22px] p-3.5 text-[12px]">
      {who}
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-[34px] leading-none font-bold">#{NUMBER}</span>
        <span className="text-end">
          <b className="block font-display text-[15px] leading-tight">
            {state === "ready" ? t("readyTitle") : t("onTheWayTitle")}
          </b>
          <span className="text-[11px]">{state === "ready" ? t("where2") : t("onTheWayBody")}</span>
        </span>
      </div>
      {state === "ready" ? action : null}
    </div>
  );
}

/** The Dynamic Island while the order is followed: number on one side, state on the other. */
export function IslandPill({ ready, waiting }: { ready?: boolean; waiting?: string }) {
  const t = useTranslations("site.home.demo");
  return (
    <span className="flex h-[27px] w-[62%] items-center justify-between rounded-full bg-[#000] px-3 font-display text-[12px] font-semibold text-pearl">
      <span className={ready ? "site-ready-text" : ""}>#{NUMBER}</span>
      <span className="flex items-center gap-1.5 tabular-nums">
        <span
          aria-hidden="true"
          className={`size-2 rounded-full ${ready ? "site-ready-dot" : "bg-amber"}`}
        />
        <span className={ready ? "site-ready-text" : ""}>{ready ? t("islandReady") : waiting}</span>
      </span>
    </span>
  );
}

/** The Dynamic Island opened at READY, as iOS shows it when the order is called. */
export function IslandOpen({
  state,
  action,
  animate,
}: {
  state: "ready" | "coming";
  action?: ReactNode;
  animate?: boolean;
}) {
  const t = useTranslations("site.home.demo");
  return (
    <div
      className={`flex w-full flex-col gap-2.5 rounded-[28px] bg-[#000] p-3.5 text-pearl ${animate ? "site-island" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="site-ready-text font-display text-[32px] leading-none font-bold">
          #{NUMBER}
        </span>
        <span className="text-end">
          <b className="block font-display text-[14px] leading-tight">
            {state === "ready" ? t("readyTitle") : t("onTheWayTitle")}
          </b>
          <span className="text-[11px] text-text-secondary">
            {state === "ready" ? t("where2") : t("onTheWayBody")}
          </span>
        </span>
      </div>
      {state === "ready" ? action : null}
    </div>
  );
}

/** A busy app the customer is using while they wait (shapes only). */
export function OtherApp({ label }: { label: string }) {
  return (
    <div className="absolute inset-0 flex flex-col gap-3 bg-[#f3f2ee] px-[6%] pt-[19%]">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="h-5 w-2/5 rounded-md bg-[#d9d6cd]" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span aria-hidden="true" key={i} className="flex items-center gap-3">
          <span
            className={`size-10 flex-none rounded-full ${["bg-[#e8b9a0]", "bg-[#a9c4d9]", "bg-[#c9b8de]"][i % 3]}`}
          />
          <span className="flex flex-1 flex-col gap-1.5">
            <span className="h-2.5 w-1/2 rounded bg-[#cfccc3]" />
            <span className="h-2 w-4/5 rounded bg-[#e2dfd7]" />
          </span>
        </span>
      ))}
    </div>
  );
}

/** The "I'm coming" button as a picture (outside the demo). */
export function ComingPicture({ label, onInk }: { label: string; onInk?: boolean }) {
  return (
    <span
      className={`flex min-h-10 items-center justify-center rounded-pill text-[14px] font-semibold ${onInk ? "site-ready-screen" : "site-ready-button"}`}
    >
      {label}
    </span>
  );
}

/** The counter screen (a TV above the counter): numbers in preparation, and the ready ones. */
export function CounterScreen({
  preparing,
  ready,
  label,
  large,
}: {
  preparing: string[];
  ready: string[];
  label?: string;
  /** Bigger numbers, for a TV shown on its own. */
  large?: boolean;
}) {
  const t = useTranslations("site.home.demo");
  return (
    <figure className="site-dark m-0 text-pearl">
      {label ? <figcaption className="mb-2 text-sm text-text-secondary">{label}</figcaption> : null}
      <div
        className={`grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border-[7px] border-[#07080b] bg-divider shadow-[0_0_0_1.5px_#3a3e50,0_40px_80px_-30px_rgb(0_0_0/0.9)] ${large ? "aspect-[16/9]" : "min-h-[130px]"}`}
      >
        <div className={`bg-[#000] ${large ? "p-5" : "p-3"}`}>
          <p className="m-0 mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-amber uppercase">
            <span aria-hidden="true" className="size-2 rounded-full bg-amber" />
            {t("counterPreparing")}
          </p>
          <ul
            className={`m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 font-display font-bold text-text-secondary ${large ? "text-[clamp(22px,5vw,34px)]" : "text-[22px]"}`}
          >
            {preparing.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
        <div className={`bg-[#000] ${large ? "p-5" : "p-3"}`}>
          <p className="m-0 mb-2 text-[11px] font-semibold tracking-[0.06em] text-pearl uppercase">
            {t("counterReady")}
          </p>
          <ul
            className={`m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 font-display leading-tight font-bold ${large ? "text-[clamp(32px,8vw,56px)]" : "text-[30px]"}`}
          >
            {ready.map((n) => (
              <li key={n} className="site-ready-text site-bounce">
                {n}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </figure>
  );
}
