"use client";

// The counter screen (Task 18a, docs/design/staff-and-counter.html C1 to C3): a TV or spare
// tablet facing customers. It shows the location's READY numbers in lime, oldest first, each
// on its own tile. A new number pops in (the one animation) and chimes; a number that leaves
// fades out. Pending READYs never reach it. Nothing can be tapped, except once to allow sound
// (browsers only play sound after a tap) and the mute button (CLAUDE.md rule 7).
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Wordmark } from "@/components/Wordmark";
import { API_URL, ApiError } from "@/lib/api";
import { counterLayout, newNumbers } from "@/staff/counter";
import { deviceApi, deviceHeaders, forgetKey, savedKey, type DeviceInfo } from "@/staff/device";
import { counterChime, saveMuted, savedMuted, unlockSound } from "@/staff/sound";
import { readStream, StreamRefused } from "@/staff/sse";

export interface CounterTexts {
  title: string;
  empty: string;
  emptyLede: string;
  scan: string;
  noApp: string;
}

type CounterInfo = DeviceInfo & {
  counterCode: string;
  branch: DeviceInfo["branch"] & { defaultLocale: string; logoUrl: string | null };
};

const STALL_MS = 60_000;
/** How long a number that leaves takes to fade out. */
const FADE_MS = 200;

export function CounterScreen({ texts }: { texts: Record<string, CounterTexts> }) {
  const t = useTranslations("counter");
  const [info, setInfo] = useState<CounterInfo | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [numbers, setNumbers] = useState<string[] | null>(null);
  const [leaving, setLeaving] = useState<string[]>([]);
  const [live, setLive] = useState(false);
  const [soundAsked, setSoundAsked] = useState(false);
  const [muted, setMuted] = useState(false);
  const previous = useRef<string[] | null>(null);
  const grid = useRef<HTMLUListElement>(null);
  const soundOn = useRef(false);

  // Who this screen is; a queue tablet or a missing key goes to the right place
  useEffect(() => {
    setMuted(savedMuted());
    const saved = savedKey();
    if (!saved) {
      window.location.replace("/staff");
      return;
    }
    setKey(saved);
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      deviceApi<CounterInfo>(saved, "/v1/device").then(
        (result) => {
          if (stopped) return;
          if (result.device.mode !== "counter") window.location.replace("/staff");
          else setInfo(result);
        },
        (e: unknown) => {
          if (stopped) return;
          if (e instanceof ApiError && e.status === 401) {
            forgetKey();
            window.location.replace("/staff");
          } else retry = setTimeout(load, 3_000);
        },
      );
    void load();
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, []);

  // The live list, reconnecting when it ends, stalls, or the screen wakes (rule 9)
  useEffect(() => {
    if (!key || !info) return;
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
        `${API_URL}/v1/device/counter`,
        { headers: deviceHeaders(key), signal: current.signal },
        (event) => {
          lastEvent = Date.now();
          if (event.event !== "numbers") return;
          setNumbers((JSON.parse(event.data) as { numbers: string[] }).numbers);
          setLive(true);
          attempt = 0;
        },
      )
        .catch((e: unknown) => {
          if (e instanceof StreamRefused && e.status === 401) {
            stopped = true;
            forgetKey();
            window.location.replace("/staff");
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
  }, [key, info]);

  // A screen facing customers stays on (Wake Lock), taken again when the page returns
  useEffect(() => {
    if (!info) return;
    const nav = navigator as Navigator & {
      wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> };
    };
    let lock: { release(): Promise<void> } | null = null;
    const hold = () => {
      if (document.visibilityState !== "visible" || !nav.wakeLock) return;
      nav.wakeLock.request("screen").then(
        (l) => {
          lock = l;
        },
        () => undefined,
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      document.removeEventListener("visibilitychange", hold);
      void lock?.release().catch(() => undefined);
    };
  }, [info]);

  // New numbers pop in and chime; numbers that leave fade out first
  useEffect(() => {
    if (numbers === null) return;
    const before = previous.current;
    previous.current = numbers;
    if (before === null) return; // the first list is what was already there
    const added = newNumbers(before, numbers);
    const gone = before.filter((n) => !numbers.includes(n));
    if (gone.length > 0) {
      setLeaving((l) => [...l, ...gone]);
      setTimeout(() => setLeaving((l) => l.filter((n) => !gone.includes(n))), FADE_MS);
    }
    if (added.length === 0) return;
    if (soundOn.current && !muted) counterChime();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    for (const n of added) {
      const tile = grid.current?.querySelector<HTMLElement>(`[data-number="${CSS.escape(n)}"]`);
      if (!tile || typeof tile.animate !== "function") continue;
      tile.animate(
        reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: "scale(0.9)" },
              { opacity: 1, transform: "scale(1)" },
            ],
        { duration: 250, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      );
    }
  }, [numbers, muted]);

  if (!info || numbers === null) {
    return (
      <main id="main" className="grid min-h-dvh place-items-center bg-ink">
        <span className="sr-only" role="status">
          {t("reconnecting")}
        </span>
      </main>
    );
  }

  const branch = info.branch;
  const main = texts[branch.defaultLocale] ?? texts.en ?? Object.values(texts)[0];
  const secondLocale = branch.settings.languages.find(
    (l) => l !== branch.defaultLocale && texts[l],
  );
  const second = secondLocale ? texts[secondLocale] : undefined;
  if (!main) return null;
  const shownNumbers = [...numbers, ...leaving.filter((n) => !numbers.includes(n))];
  const { shown, more, busy } = counterLayout(shownNumbers);

  return (
    <div
      lang={branch.defaultLocale}
      className="flex min-h-dvh flex-col bg-ink px-[clamp(20px,4.4vw,56px)] pt-[clamp(20px,5vh,36px)] pb-[clamp(16px,4vh,28px)]"
    >
      <header className="flex items-center justify-between gap-6">
        <div className="flex min-w-0 items-center gap-3">
          {branch.logoUrl ? (
            <img src={branch.logoUrl} alt="" className="size-14 rounded-full object-cover" />
          ) : (
            <span
              aria-hidden="true"
              className="grid size-14 flex-none place-items-center rounded-full bg-[#2b2f40] font-display text-xl font-bold"
            >
              {branch.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <p className="m-0 truncate font-display text-[26px] font-bold">{branch.name}</p>
        </div>
        <div className="text-end">
          <h1 className="m-0 font-display text-[clamp(28px,3.4vw,44px)] leading-none font-bold">
            {main.title}
          </h1>
          {second ? (
            <p
              lang={secondLocale}
              className="m-0 mt-1.5 text-[clamp(16px,1.7vw,22px)] font-medium text-text-secondary"
            >
              {second.title}
            </p>
          ) : null}
        </div>
      </header>

      <main id="main" className="flex flex-1 flex-col justify-center py-6">
        {shown.length === 0 ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <h2 className="m-0 font-display text-[clamp(32px,3.8vw,48px)] leading-[1.1] font-bold">
              {main.empty}
            </h2>
            <p className="m-0 text-[clamp(18px,1.9vw,24px)] text-text-secondary">
              {main.emptyLede}
            </p>
          </div>
        ) : (
          <>
            {/* The list, read once by screen readers; the tiles themselves are visual */}
            <p className="sr-only" aria-live="polite">
              {t("readyList", { numbers: numbers.join(", ") })}
            </p>
            <ul
              ref={grid}
              aria-hidden="true"
              className={`m-0 grid list-none content-center p-0 ${
                busy ? "grid-cols-6 gap-3.5" : "grid-cols-4 gap-5"
              }`}
            >
              {shown.map((n) => (
                <li
                  key={n}
                  data-number={n}
                  className={`counter-number rounded-[28px] bg-surface text-center font-display leading-none font-bold tracking-[0.01em] transition-opacity duration-200 ease-out ${
                    busy
                      ? "py-[18px] text-[clamp(44px,6.5vw,84px)]"
                      : "py-7 text-[clamp(64px,10vw,128px)]"
                  } ${leaving.includes(n) && !numbers.includes(n) ? "opacity-0" : "opacity-100"}`}
                >
                  {n}
                </li>
              ))}
            </ul>
            {more > 0 ? (
              <p className="m-0 mt-4 text-center text-xl text-text-secondary">
                {t("more", { count: more })}
              </p>
            ) : null}
          </>
        )}
      </main>

      <footer className="flex items-center justify-between gap-6 border-t border-solid border-divider pt-5">
        <div className="flex items-center gap-[18px]">
          <img
            src={`/qr/${info.counterCode}`}
            alt={t("qr")}
            width={88}
            height={88}
            className="rounded-[10px]"
          />
          <div>
            <p className="m-0 text-xl font-semibold">{main.scan}</p>
            <p className="m-0 text-[17px] font-medium text-text-secondary">
              {main.noApp}
              {second ? (
                <>
                  {" · "}
                  <span lang={secondLocale}>{second.noApp}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {!live ? (
            <span role="status" className="text-sm font-semibold text-amber">
              {t("reconnecting")}
            </span>
          ) : null}
          <button
            type="button"
            className="grid size-16 cursor-pointer place-items-center rounded-pill border-0 bg-transparent text-text-secondary hover:bg-surface"
            aria-label={muted ? t("muted") : t("unmuted")}
            onClick={() => {
              unlockSound();
              soundOn.current = true;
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
          <span className="text-text-secondary">
            <Wordmark label="ORDORAGO" />
          </span>
        </div>
      </footer>

      {!soundAsked ? (
        <button
          type="button"
          onClick={() => {
            unlockSound();
            soundOn.current = true;
            setSoundAsked(true);
          }}
          className="fixed inset-0 z-10 flex cursor-pointer flex-col items-center justify-center gap-4 border-0 bg-[rgba(10,11,16,0.86)] p-8 text-center text-pearl"
        >
          <span className="font-display text-[clamp(28px,3.6vw,44px)] font-bold">{t("sound")}</span>
          <span className="max-w-[40ch] text-lg text-text-secondary">{t("soundLede")}</span>
        </button>
      ) : null}
    </div>
  );
}
