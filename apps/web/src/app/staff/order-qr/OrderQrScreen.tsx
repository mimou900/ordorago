"use client";

// The order QR screen (decision 56): a tablet at the till, facing the customer, with the QR code
// of their own order, in the restaurant's colours with its shop while it waits (decision 62). One scan opens the
// waiting page. Nothing here can be tapped. A code never outlives the connection: without it
// the screen can't know whether the code is still the right one.
import type { Look } from "@ordorago/shared/looks";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Wordmark } from "@/components/Wordmark";
import { API_URL, ApiError } from "@/lib/api";
import { qrSvg } from "@/lib/qr";
import { draw, paletteStyle } from "@/owner/look";
import { Dish, Shop } from "@/owner/Shop";
import {
  deviceApi,
  deviceHeaders,
  forgetKey,
  savedKey,
  screenPath,
  type DeviceInfo,
} from "@/staff/device";
import { readStream, StreamRefused } from "@/staff/sse";
import { useScreenOn } from "@/staff/useScreenOn";
import "./till.css";

export interface OrderQrTexts {
  yourOrder: string;
  scan: string;
  noApp: string;
  /** Holds {number}. */
  scanned: string;
  scannedNext: string;
  idle: string;
  idleNext: string;
  offline: string;
  offlineWhy: string;
}

type ScreenInfo = DeviceInfo & {
  counterCode: string;
  /** Missing from an API older than this screen. */
  restaurant?: { name: string; look: Look | null };
  branch: DeviceInfo["branch"] & { defaultLocale: string; logoUrl: string | null };
};

interface ScreenState {
  mode: "staff" | "auto";
  offer: { number: string; ticket: string } | null;
  scanned: { id: number; number: string } | null;
}

const STALL_MS = 60_000;
/** "Order 034 is on your phone" stays this long. */
export const SCANNED_MS = 4_000;
/** Streams end now and then and come straight back: only a longer gap counts as offline. */
export const OFFLINE_AFTER_MS = 3_000;

export function OrderQrScreen({
  texts,
  linkOrigin,
}: {
  texts: Record<string, OrderQrTexts>;
  linkOrigin: string;
}) {
  const t = useTranslations("orderQr");
  const [info, setInfo] = useState<ScreenInfo | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<ScreenState | null>(null);
  const [offline, setOffline] = useState(false);
  const [scanned, setScanned] = useState<string | null>(null);
  const lastScan = useRef(0);
  const stage = useRef<HTMLDivElement>(null);

  // Who this screen is; another kind of screen or a missing key goes to the right place
  useEffect(() => {
    const saved = savedKey();
    if (!saved) {
      window.location.replace("/staff");
      return;
    }
    setKey(saved);
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      deviceApi<ScreenInfo>(saved, "/v1/device").then(
        (result) => {
          if (stopped) return;
          if (result.device.mode !== "order_qr")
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

  // The live state, reconnecting when it ends, stalls, or the screen wakes (rule 9)
  useEffect(() => {
    if (!key || !info) return;
    let stopped = false;
    let controller: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let gap: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let lastEvent = Date.now();
    const lost = () => {
      gap ??= setTimeout(() => setOffline(true), OFFLINE_AFTER_MS);
    };
    const connect = () => {
      if (stopped) return;
      clearTimeout(retry);
      controller?.abort();
      const current = new AbortController();
      controller = current;
      lastEvent = Date.now();
      readStream(
        `${API_URL}/v1/device/order-qr`,
        { headers: deviceHeaders(key), signal: current.signal },
        (event) => {
          lastEvent = Date.now();
          if (event.event !== "state") return;
          setState(JSON.parse(event.data) as ScreenState);
          clearTimeout(gap);
          gap = undefined;
          setOffline(false);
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
          lost();
          attempt += 1;
          retry = setTimeout(connect, Math.min(10_000, 1_000 * attempt));
        });
    };
    const wake = () => {
      if (document.visibilityState === "visible") {
        attempt = 0;
        lost();
        connect();
      }
    };
    const down = () => setOffline(true);
    const watchdog = setInterval(() => {
      if (Date.now() - lastEvent <= STALL_MS) return;
      lost();
      connect();
    }, 10_000);
    lost();
    connect();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("offline", down);
    return () => {
      stopped = true;
      controller?.abort();
      clearTimeout(retry);
      clearTimeout(gap);
      clearInterval(watchdog);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", down);
    };
  }, [key, info]);

  useScreenOn(info !== null);

  // A scan shows for a few seconds. When staff already typed the next customer's number,
  // that code comes first: someone is standing there waiting to scan it
  const scan = state?.scanned ?? null;
  const nextIsWaiting = state?.mode === "staff" && state.offer !== null;
  useEffect(() => {
    if (nextIsWaiting) setScanned(null);
    if (!scan || scan.id <= lastScan.current) return;
    lastScan.current = scan.id;
    if (!nextIsWaiting) setScanned(scan.number);
  }, [scan, nextIsWaiting]);
  useEffect(() => {
    if (scanned === null) return;
    const timer = setTimeout(() => setScanned(null), SCANNED_MS);
    return () => clearTimeout(timer);
  }, [scanned]);

  const offer = state?.offer ?? null;
  const code = info?.counterCode;
  const qr = useMemo(() => {
    if (!offer || !code) return null;
    const url = new URL(`/r/${code}`, linkOrigin || window.location.origin);
    url.searchParams.set("s", offer.ticket);
    return `data:image/svg+xml,${encodeURIComponent(qrSvg(url.toString()))}`;
  }, [offer, code, linkOrigin]);

  const view = offline ? "offline" : scanned !== null ? "scanned" : offer ? "code" : "idle";
  // One animation: what the screen says arrives. A renewed code of the same order does not
  const moment = `${view}:${view === "code" ? offer?.number : (scanned ?? "")}`;
  useEffect(() => {
    const node = stage.current;
    if (!node || typeof node.animate !== "function") return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    node.animate(
      reduce
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "scale(0.96)" },
            { opacity: 1, transform: "scale(1)" },
          ],
      { duration: 250, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }, [moment]);

  if (!info || (state === null && !offline)) {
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
  /** The same words in the second language, smaller. */
  const also = (text: (words: OrderQrTexts) => string) =>
    second ? (
      <p
        lang={secondLocale}
        className="m-0 mt-2.5 text-[clamp(17px,2.3vmax,26px)] leading-[1.3] font-medium till-soft"
      >
        {text(second)}
      </p>
    ) : null;
  const inline = (text: (words: OrderQrTexts) => string) => (
    <>
      {text(main)}
      {second ? (
        <>
          {" · "}
          <span lang={secondLocale}>{text(second)}</span>
        </>
      ) : null}
    </>
  );
  const place = info.restaurant?.name ?? branch.name;
  const look = info.restaurant?.look ? draw(info.restaurant.look) : null;
  const shop = look ? <Shop look={look} name={place} /> : null;
  const headline =
    "m-0 font-display text-[clamp(30px,5vmax,56px)] leading-[1.1] font-bold [overflow-wrap:anywhere]";
  const line = "m-0 mt-3 text-[clamp(18px,2.5vmax,28px)] leading-[1.3] font-medium till-soft";

  return (
    <div
      lang={branch.defaultLocale}
      style={look ? paletteStyle(look) : undefined}
      className="till always-dark flex min-h-dvh flex-col px-[clamp(20px,4.6vw,56px)] pt-[clamp(18px,4vh,32px)] pb-[clamp(14px,3.4vh,26px)]"
    >
      <header className="flex min-w-0 items-center gap-3">
        {branch.logoUrl ? (
          <img src={branch.logoUrl} alt="" className="size-12 rounded-full object-cover" />
        ) : look ? (
          <span aria-hidden="true" className="till-dish">
            <Dish art={look.art} />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="grid size-12 flex-none place-items-center rounded-full bg-raised font-display text-lg font-bold"
          >
            {place.slice(0, 1).toUpperCase()}
          </span>
        )}
        <p className="m-0 truncate font-display text-2xl font-bold">{place}</p>
      </header>

      <main id="main" aria-live="polite" className="grid flex-1 items-center py-5">
        <div ref={stage}>
          {view === "code" && offer && qr ? (
            <div className="grid items-center gap-[clamp(20px,4.6vw,48px)] landscape:grid-cols-[minmax(0,1fr)_auto] portrait:justify-items-center portrait:text-center">
              <div className="min-w-0">
                <p className="m-0 text-[clamp(17px,2.3vmax,26px)] leading-[1.2] font-medium till-soft">
                  {inline((w) => w.yourOrder)}
                </p>
                <h1 className="m-0 mt-1.5 mb-[clamp(12px,2.4vmax,24px)] font-display text-[clamp(72px,14vmax,168px)] leading-[0.95] font-bold tracking-[0.01em]">
                  {offer.number}
                </h1>
                <p className="m-0 font-display text-[clamp(24px,3.7vmax,42px)] leading-[1.12] font-bold">
                  {main.scan}
                </p>
                {also((w) => w.scan)}
              </div>
              <img
                src={qr}
                alt={t("qr", { number: offer.number })}
                className="aspect-square rounded-[28px] portrait:order-first portrait:w-[min(72vw,48dvh)] landscape:w-[min(44vw,66dvh)]"
              />
            </div>
          ) : (
            <div className="flex flex-col items-center text-center">
              {view === "scanned" ? (
                <>
                  <span
                    aria-hidden="true"
                    className="till-tick mb-7 grid size-32 place-items-center rounded-full"
                  >
                    <svg
                      width="64"
                      height="64"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m5 12.5 4.5 4.5L19 7.5" />
                    </svg>
                  </span>
                  <h1 className={headline}>{main.scanned.replace("{number}", scanned ?? "")}</h1>
                  <p className={line}>{main.scannedNext}</p>
                  {also((w) => w.scannedNext)}
                </>
              ) : view === "offline" ? (
                <>
                  <h1 className={headline}>{main.offline}</h1>
                  <p className={line}>{main.offlineWhy}</p>
                  {also((w) => w.offline)}
                  {shop}
                </>
              ) : (
                <>
                  <h1 className={headline}>{main.idle}</h1>
                  <p className={line}>{main.idleNext}</p>
                  {also((w) => w.idleNext)}
                  {shop}
                </>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="flex items-center justify-between gap-6 text-base till-soft">
        {view === "offline" ? (
          <span role="status" className="till-pill font-semibold text-amber-text">
            {t("reconnecting")}
          </span>
        ) : (
          <span>{view === "code" ? inline((w) => w.noApp) : null}</span>
        )}
        <span className="till-pill">
          <Wordmark label="ORDORAGO" />
        </span>
      </footer>
    </div>
  );
}
