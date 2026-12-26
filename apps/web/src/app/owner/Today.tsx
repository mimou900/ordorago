"use client";

// Live orders and today's count on the owner's home (docs/design/restaurant-area.html). Asks
// again while the page is in front, and at once when it comes back. Real numbers only (rule 10).
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, api } from "@/lib/api";

export interface TodayState {
  waiting: string[];
  ready: string[];
  /** How many are open in all; the lists above hold the newest ones only. */
  open?: { waiting: number; ready: number };
  orders: number;
  hours: { hour: number; orders: number }[];
}

export const TODAY_MS = 15_000;
const ON_SCREEN = 3;

/** Every hour from the first order to the last one, quiet hours included. */
export function hourBars(hours: TodayState["hours"]) {
  const first = hours[0]?.hour;
  const last = hours.at(-1)?.hour;
  if (first === undefined || last === undefined || first === last) return [];
  const most = Math.max(...hours.map((h) => h.orders));
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const orders = hours.find((h) => h.hour === first + i)?.orders ?? 0;
    return { hour: first + i, share: orders / most, busiest: orders === most };
  });
}

/** Three orders at most, with room for one that is ready. */
export function onScreen({ waiting, ready }: TodayState) {
  const readyCount = Math.min(ready.length, Math.max(1, ON_SCREEN - waiting.length));
  return [
    ...waiting.slice(0, ON_SCREEN - readyCount).map((number) => ({ number, ready: false })),
    ...ready.slice(0, readyCount).map((number) => ({ number, ready: true })),
  ];
}

export function Today({ branchId, initial }: { branchId: string; initial: TodayState }) {
  const t = useTranslations("shop");
  const router = useRouter();
  const [today, setToday] = useState(initial);
  const refresh = useCallback(async () => {
    try {
      setToday(await api<TodayState>(`/v1/branches/${branchId}/today`));
    } catch (error) {
      // Signed out, or no longer theirs: the page itself decides where to go. Anything else is
      // a bad moment: keep what we know; the next try may work
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) router.refresh();
    }
  }, [branchId, router]);

  useEffect(() => {
    const ifInFront = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(ifInFront, TODAY_MS);
    document.addEventListener("visibilitychange", ifInFront);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ifInFront);
    };
  }, [refresh]);

  const orders = onScreen(today);
  const { open } = today;
  const many = open !== undefined && open.waiting + open.ready > ON_SCREEN;
  const big = { b: (c: ReactNode) => <b>{c}</b> };
  const bars = hourBars(today.hours);
  return (
    <>
      {many ? (
        <ul className="shop-live shop-many" aria-label={t("liveLabel")}>
          <li>{t.rich("manyWaiting", { count: open.waiting, ...big })}</li>
          <li className={open.ready > 0 ? "shop-ready" : undefined}>
            {t.rich("manyReady", { count: open.ready, ...big })}
          </li>
        </ul>
      ) : orders.length > 0 ? (
        <ul className="shop-live" aria-label={t("liveLabel")}>
          {orders.map((o) => (
            <li key={o.number} className={o.ready ? "shop-ready" : undefined}>
              <b dir="ltr">{o.number}</b>
              {t(o.ready ? "ready" : "waiting")}
            </li>
          ))}
        </ul>
      ) : (
        <p className="shop-none">{t("noneOpen")}</p>
      )}
      <div className="shop-today">
        <p>
          {t.rich("today", {
            count: today.orders,
            b: (c) => <b>{c}</b>,
            small: (c) => <span>{c}</span>,
          })}
        </p>
        <div className="shop-hours" aria-hidden="true">
          {bars.map((b) => (
            <i
              key={b.hour}
              data-busiest={b.busiest || undefined}
              style={{ height: `${Math.round(b.share * 100)}%` }}
            />
          ))}
        </div>
      </div>
    </>
  );
}
