"use client";

// The counter screen (docs/design/scan-and-big-numbers.html, decisions 64 and 85): a TV or spare
// tablet facing customers, always dark. Lime tiles are ready, amber numbers are being prepared,
// all as big as the space allows: they get smaller only when there are many. A number that becomes ready pops in (the one animation) and chimes.
// Pending READYs never show as ready. Nothing can be tapped, except once to allow sound
// (browsers only play sound after a tap) and the mute button (CLAUDE.md rule 7).
import type { Look } from "@ordorago/shared/looks";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { API_URL, ApiError } from "@/lib/api";
import { draw } from "@/owner/look";
import { Dish } from "@/owner/Shop";
import { counterLayout, fitNumbers, newNumbers } from "@/staff/counter";
import {
  deviceApi,
  deviceHeaders,
  forgetKey,
  savedKey,
  screenPath,
  type DeviceInfo,
} from "@/staff/device";
import { counterChime, saveMuted, savedMuted, unlockSound } from "@/staff/sound";
import { readStream, StreamRefused, RETURN_MS } from "@/staff/sse";
import { useScreenOn } from "@/staff/useScreenOn";
import "./counter.css";

export interface CounterTexts {
  title: string;
  preparing: string;
  empty: string;
  emptyLede: string;
  scan: string;
  /** Where customers scan first: the code gives them their number. */
  first: string;
  noApp: string;
}

type CounterInfo = DeviceInfo & {
  counterCode: string;
  /** Missing from an API older than this screen. */
  restaurant?: { name: string; look: Look | null };
  branch: DeviceInfo["branch"] & { defaultLocale: string; logoUrl: string | null };
};

const STALL_MS = 60_000;

export function CounterScreen({ texts }: { texts: Record<string, CounterTexts> }) {
  const t = useTranslations("counter");
  const [info, setInfo] = useState<CounterInfo | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [numbers, setNumbers] = useState<string[] | null>(null);
  const [preparing, setPreparing] = useState<string[]>([]);
  const [live, setLive] = useState(false);
  const [soundAsked, setSoundAsked] = useState(false);
  const [muted, setMuted] = useState(false);
  const previous = useRef<string[] | null>(null);
  const readyList = useRef<HTMLUListElement>(null);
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
          if (result.device.mode !== "counter")
            window.location.replace(screenPath(result.device.mode));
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
    let gap: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let lastEvent = Date.now();
    const connect = () => {
      if (stopped) return;
      clearTimeout(retry);
      controller?.abort();
      const current = new AbortController();
      controller = current;
      lastEvent = Date.now();
      let liveSince = Infinity;
      let routine = false;
      readStream(
        `${API_URL}/v1/device/counter`,
        { headers: deviceHeaders(key), signal: current.signal },
        (event) => {
          lastEvent = Date.now();
          if (event.event !== "numbers") return;
          // An API from before this screen sends no "preparing"
          const lists = JSON.parse(event.data) as { numbers: string[]; preparing?: string[] };
          setNumbers(lists.numbers);
          setPreparing(lists.preparing ?? []);
          liveSince = Math.min(liveSince, Date.now());
          clearTimeout(gap);
          setLive(true);
          attempt = 0;
        },
      )
        .then(() => {
          routine = Date.now() - liveSince > RETURN_MS;
        })
        .catch((e: unknown) => {
          if (e instanceof StreamRefused && e.status === 401) {
            stopped = true;
            forgetKey();
            window.location.replace("/staff");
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
      clearInterval(watchdog);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [key, info]);

  useScreenOn(info !== null);

  // A number that becomes ready chimes and pops in
  useEffect(() => {
    if (numbers === null) return;
    const before = previous.current;
    previous.current = numbers;
    if (before === null) return; // the first list is what was already there
    const added = newNumbers(before, numbers);
    if (added.length === 0) return;
    if (soundOn.current && !muted) counterChime();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    for (const tile of readyList.current?.querySelectorAll<HTMLElement>("[data-number]") ?? []) {
      if (!added.includes(tile.dataset.number ?? "")) continue;
      tile.animate?.(
        reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: "scale(0.7)" },
              { opacity: 1, transform: "scale(1)" },
            ],
        { duration: 350, easing: "cubic-bezier(0.34, 1.4, 0.64, 1)" },
      );
    }
  }, [numbers, muted]);

  if (!info || numbers === null) {
    return (
      <main id="main" className="always-dark grid min-h-dvh place-items-center bg-ink">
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
  const layout = counterLayout(numbers, preparing);
  const alsoIn = (word: keyof CounterTexts) =>
    second ? <small lang={secondLocale}>{second[word]}</small> : null;
  const code = (
    <img
      src={`/qr/${info.counterCode}`}
      alt={t("qr")}
      width={88}
      height={88}
      className="counter-qr"
    />
  );
  const place = info.restaurant?.name ?? branch.name;
  const dish = info.restaurant?.look ? draw(info.restaurant.look) : null;
  const logo = branch.logoUrl ? (
    <img src={branch.logoUrl} alt="" className="counter-logo" />
  ) : dish ? (
    <span
      aria-hidden="true"
      className="counter-logo counter-dish"
      style={{ background: dish.plate }}
    >
      <Dish art={dish.art} />
    </span>
  ) : (
    <span aria-hidden="true" className="counter-logo">
      {place.slice(0, 1).toUpperCase()}
    </span>
  );
  const sign = branch.settings.counter === "first" ? "first" : "scan";
  const idle = numbers.length === 0 && preparing.length === 0;

  return (
    <div lang={branch.defaultLocale} className="always-dark counter text-pearl">
      <main id="main" className="counter-main">
        {/* The ready list, read by screen readers when it changes; the tiles are visual */}
        <p className="sr-only" aria-live="polite">
          {numbers.length > 0 ? t("readyList", { numbers: numbers.join(", ") }) : null}
        </p>
        {idle ? (
          <div className="counter-idle">
            <h1 className="sr-only">{main.title}</h1>
            <div>
              {logo}
              <h2>{main.empty}</h2>
              {second ? <p lang={secondLocale}>{second.empty}</p> : null}
            </div>
            <div>
              {code}
              <h2>{main[sign]}</h2>
              {second ? <p lang={secondLocale}>{second[sign]}</p> : null}
            </div>
          </div>
        ) : (
          <>
            <section className="counter-ready">
              <h1 className="ready-title">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m4 13 5 5L20 6" />
                </svg>
                {main.title}
                {alsoIn("title")}
              </h1>
              {layout.ready.length === 0 ? (
                <p className="counter-next">{main.empty}</p>
              ) : (
                <Numbers
                  list={readyList}
                  count={layout.ready.length + (layout.readyMore > 0 ? 1 : 0)}
                  characters={layout.characters}
                >
                  {layout.ready.map((n) => (
                    <li key={n} data-number={n} className="counter-number">
                      {n}
                    </li>
                  ))}
                  {layout.readyMore > 0 ? (
                    <li className="counter-more" dir="ltr">
                      {t("more", { count: layout.readyMore })}
                    </li>
                  ) : null}
                </Numbers>
              )}
            </section>
            <section className="counter-preparing">
              <h2>
                <i aria-hidden="true" />
                {main.preparing}
                {alsoIn("preparing")}
              </h2>
              <p className="sr-only">
                {preparing.length > 0
                  ? t("preparingList", { numbers: preparing.join(", ") })
                  : null}
              </p>
              <Numbers
                count={layout.preparing.length + (layout.preparingMore > 0 ? 1 : 0)}
                characters={layout.characters}
                biggest={0.26}
              >
                {layout.preparing.map((n) => (
                  <li key={n}>{n}</li>
                ))}
                {layout.preparingMore > 0 ? (
                  <li dir="ltr">{t("more", { count: layout.preparingMore })}</li>
                ) : null}
              </Numbers>
            </section>
          </>
        )}
      </main>

      <footer className="counter-foot">
        {idle ? null : code}
        <p>
          {idle ? null : main[sign]}
          {live ? (
            <small>
              {main.noApp}
              {second && !idle ? (
                <>
                  {" · "}
                  <span lang={secondLocale}>{second[sign]}</span>
                </>
              ) : null}
            </small>
          ) : (
            <small role="status">{t("reconnecting")}</small>
          )}
        </p>
        <div className="counter-place">
          {idle ? null : logo}
          <span className="truncate">{place}</span>
        </div>
        <button
          type="button"
          className="counter-sound grid size-16 flex-none cursor-pointer place-items-center rounded-pill border-0 bg-transparent text-text-secondary hover:bg-surface"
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
      </footer>

      {!soundAsked ? (
        <button
          type="button"
          onClick={() => {
            unlockSound();
            soundOn.current = true;
            setSoundAsked(true);
          }}
          className="fixed inset-0 z-10 flex cursor-pointer flex-col items-center justify-center gap-4 border-0 bg-scrim p-8 text-center text-pearl"
        >
          <span className="font-display text-[clamp(28px,3.6vw,44px)] font-bold">{t("sound")}</span>
          <span className="max-w-[40ch] text-lg text-text-secondary">{t("soundLede")}</span>
        </button>
      ) : null}
    </div>
  );
}

/** A list of numbers that fills its space with the biggest letters that fit. */
function Numbers({
  list,
  count,
  characters,
  biggest,
  children,
}: {
  list?: React.RefObject<HTMLUListElement | null>;
  count: number;
  characters: number;
  /** The biggest letters, as a share of the list's width. */
  biggest?: number;
  children: ReactNode;
}) {
  const own = useRef<HTMLUListElement>(null);
  const element = list ?? own;
  const [space, setSpace] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const ul = element.current;
    if (!ul || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      setSpace({ width: ul.clientWidth, height: ul.clientHeight }),
    );
    observer.observe(ul);
    return () => observer.disconnect();
  }, [element]);
  const { width, height } = space;
  const fit = fitNumbers(
    width,
    height,
    count,
    characters,
    biggest === undefined ? undefined : biggest * width,
  );
  return (
    <ul
      ref={element}
      aria-hidden="true"
      className="counter-numbers"
      style={
        fit
          ? {
              gridTemplateColumns: `repeat(${fit.columns}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${fit.rows}, minmax(0, 1fr))`,
              gap: fit.gap,
              fontSize: fit.size,
            }
          : undefined
      }
    >
      {children}
    </ul>
  );
}
