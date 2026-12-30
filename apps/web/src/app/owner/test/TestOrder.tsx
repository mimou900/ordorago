"use client";

// The test order (docs/design/restaurant-area.html): a real one. The owner scans with their own
// phone, accepts the number it shows and presses READY, here or on the tablet, and their phone
// rings. The drawn phone shows only what the order really is (rule 10).
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import type { Drawn } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { GoButton, ShopPage } from "@/owner/ShopPage";
import type { Arrival } from "@/staff/queue";

export const LOOK_EVERY_MS = 2_000;

interface OpenOrder {
  id: string;
  number: string;
  status: "WAITING" | "READY";
  readyPendingUntil: string | null;
}

/** The order being tried, or the newest open one. Once it rang it stays, even when collected. */
export function followed(open: OpenOrder[], now: OpenOrder | null): OpenOrder | null {
  const same = open.find((o) => o.id === now?.id);
  if (same) return same;
  return now?.status === "READY" ? now : (open.at(-1) ?? null);
}

const ICONS = {
  scan: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6",
  accept: "M9 11.5 12 14l8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9",
  press: "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 21h8M12 17v4",
  ring: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
};

const TICK = "m5 12 5 5 9-10";
const STEPS = ["scan", "accept", "press", "ring"] as const;

function Icon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export function TestOrder({
  branchId,
  counterCode,
  number,
  first,
  receipts = false,
  look,
  name,
}: {
  branchId: string;
  counterCode: string;
  /** A number this location accepts. */
  number: string;
  /** Customers scan first (decision 93): their phone shows a number, accepted here. */
  first: boolean;
  /** The till prints the numbers: staff type one while accepting, so the test does too. */
  receipts?: boolean;
  look: Drawn;
  name: string;
}) {
  const t = useTranslations("testOrder");
  const ts = useTranslations("shop");
  const [order, setOrder] = useState<OpenOrder | null>(null);
  /** The newest phone at the counter, still to be accepted. */
  const [phone, setPhone] = useState<Arrival | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  /** They opened the customer's page on this same device. */
  const [here, setHere] = useState(false);
  const rang = order?.status === "READY";

  const lookForOrder = useCallback(async () => {
    try {
      const [open, waiting] = await Promise.all([
        api<OpenOrder[]>(`/v1/branches/${branchId}/orders`),
        first ? api<Arrival[]>(`/v1/branches/${branchId}/arrivals`) : [],
      ]);
      setOrder((now) => followed(open, now));
      setPhone(waiting.at(-1) ?? null);
    } catch {
      // Keep what we know; the next look may work
    }
  }, [branchId, first]);

  useEffect(() => {
    if (rang) return;
    const ifInFront = () => {
      if (document.visibilityState === "visible") void lookForOrder();
    };
    ifInFront();
    const timer = window.setInterval(ifInFront, LOOK_EVERY_MS);
    document.addEventListener("visibilitychange", ifInFront);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ifInFront);
    };
  }, [lookForOrder, rang]);

  async function send(path: string, body = {}) {
    setBusy(true);
    setFailed(false);
    try {
      setOrder(await api<OpenOrder>(path, { method: "POST", body }));
      setPhone(null);
    } catch {
      setFailed(true);
      // Somebody may have pressed it on the tablet at the same moment
      await lookForOrder();
    }
    setBusy(false);
  }

  // A phone that has just scanned is the one being tried, whatever else is open
  const atCounter = rang ? null : phone;
  const steps = STEPS.filter((step) => first || step !== "accept");
  const now = rang ? "ring" : atCounter ? "accept" : order ? "press" : "scan";
  const title = { ring: "rings", accept: "accept", press: "now", scan: "try" } as const;
  return (
    <ShopPage
      look={look}
      name={name}
      back={<BackButton href="/owner" label={ts("back")} />}
      scene={
        <>
          {rang ? (
            <div className="try-rings" aria-hidden="true">
              <i />
              <i />
            </div>
          ) : null}
          <div className="try-phone" data-ready={rang || undefined}>
            {rang ? (
              <>
                <span className="try-tick">
                  <Icon d={TICK} />
                </span>
                <p>{t("ready")}</p>
                <b dir="ltr">{order.number}</b>
              </>
            ) : atCounter ? (
              <>
                <p>{t("atCounter")}</p>
                <b dir="ltr">{atCounter.number}</b>
              </>
            ) : order ? (
              <>
                <p>{t("order")}</p>
                <b dir="ltr">{order.number}</b>
                <p className="try-amber">{t("preparing")}</p>
              </>
            ) : (
              <>
                <p>{t("scanMe")}</p>
                <img src={`/qr/${counterCode}`} alt={t("qr")} width={200} height={200} />
              </>
            )}
          </div>
        </>
      }
    >
      <h1>{t(title[now])}</h1>
      <p role="status" className="sr-only">
        {now === "scan" ? "" : t(title[now])}
      </p>
      <p className="m-0 text-[17px] text-text-secondary">
        {rang
          ? t(here ? "rangHere" : "rang")
          : atCounter
            ? t("tapIt")
            : order
              ? t(here ? "pressHere" : "press")
              : first
                ? t("scanIt")
                : t.rich("type", {
                    number,
                    b: (chunks) => (
                      <b dir="ltr" className="text-pearl">
                        {chunks}
                      </b>
                    ),
                  })}
      </p>
      <ol className="try-steps">
        {steps.map((key, i) => {
          const done = rang || i < steps.indexOf(now);
          return (
            <li
              key={key}
              data-done={done || undefined}
              aria-current={key === now && !rang ? "step" : undefined}
            >
              <Icon d={done ? TICK : ICONS[key]} />
              <span>{t(`steps.${key}`)}</span>
              {done ? <span className="sr-only">{t("done")}</span> : null}
            </li>
          );
        })}
      </ol>
      {failed ? <ErrorText alert>{ts("failed")}</ErrorText> : null}
      <div className="shop-end">
        {rang ? (
          <a href="/owner" className="shop-go">
            {t("open")}
          </a>
        ) : atCounter ? (
          <GoButton
            type="button"
            disabled={busy}
            onClick={() =>
              void send(
                `/v1/branches/${branchId}/arrivals/${atCounter.id}/accept`,
                receipts ? { number } : {},
              )
            }
          >
            {t("take", { number: atCounter.number })}
          </GoButton>
        ) : order ? (
          <GoButton
            type="button"
            disabled={busy || order.readyPendingUntil !== null}
            onClick={() => void send(`/v1/orders/${order.id}/ready`)}
          >
            {t("steps.press")}
          </GoButton>
        ) : (
          // Setting up on the only phone there is: it can't scan itself
          <a
            href={`/r/${counterCode}`}
            target="_blank"
            className="shop-second try-here"
            onClick={() => setHere(true)}
          >
            {t("here")}
          </a>
        )}
      </div>
    </ShopPage>
  );
}
