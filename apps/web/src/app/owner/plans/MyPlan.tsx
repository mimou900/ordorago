"use client";

import type { PaidPlan, Term } from "@ordorago/shared/plan";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import type { Drawn } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { ShopPage } from "@/owner/ShopPage";

export interface Billing {
  ready: boolean;
  freeDays: boolean;
  chosen: { plan: PaidPlan; term: Term } | null;
  card: { brand: string | null; last4: string | null } | null;
  paying: boolean;
  paymentFailed: boolean;
  cancelled: boolean;
  periodEndsAt: string | null;
}

const LOOKS = 5;
/** Card names as people know them; anything else is a dot. */
const BRANDS: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  sepa_debit: "SEPA",
};

/** The plan they have, its card, and the way out of it (decision 71). */
export function MyPlan({
  orgId,
  name,
  look,
  billing,
  date,
  added,
  next,
  logo = null,
}: {
  orgId: string;
  name: string;
  look: Drawn;
  billing: Billing;
  /** periodEndsAt, written by the server in the restaurant's language. */
  date: string | null;
  /** They come straight from Stripe's card page. */
  added: boolean;
  next: string;
  /** Personalised has their own logo. */
  logo?: "add" | "change" | null;
}) {
  const t = useTranslations("plans");
  const ts = useTranslations("shop");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sure, setSure] = useState(false);
  const { chosen, card } = billing;
  // Stripe tells our server about the card a moment after it sends the owner back
  const waiting = added && !card;
  const cardName = card
    ? t("card", { brand: BRANDS[card.brand ?? ""] ?? "•", last4: card.last4 ?? "••••" })
    : null;
  const looks = useRef(0);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      looks.current += 1;
      if (looks.current >= LOOKS) clearInterval(timer);
      router.refresh();
    }, 2000);
    return () => clearInterval(timer);
  }, [waiting, router]);

  async function send(path: "portal" | "cancel") {
    setBusy(true);
    setFailed(false);
    try {
      const { url } = await api<{ url?: string }>(`/v1/organizations/${orgId}/billing/${path}`, {
        method: "POST",
      });
      if (url) return window.location.assign(url);
      setSure(false);
      router.refresh();
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <ShopPage
      look={look}
      name={name}
      back={added ? undefined : <BackButton href="/owner" label={ts("back")} />}
    >
      <div role="status" className="flex flex-col gap-2">
        <h1>{card && added ? t("cardSaved") : chosen ? t(`names.${chosen.plan}`) : t("mine")}</h1>
        <p className="m-0 text-[17px]">
          {waiting
            ? t("saving")
            : billing.paymentFailed
              ? t("failed")
              : billing.cancelled
                ? date
                  ? t("until", { date })
                  : null
                : chosen?.plan === "multi"
                  ? t("call")
                  : date
                    ? t(billing.paying ? "renews" : "nextPay", { date })
                    : billing.freeDays
                      ? t("notCharged")
                      : null}
        </p>
      </div>
      {added || billing.paymentFailed ? (
        <div className="shop-end">
          {billing.paymentFailed ? (
            <button
              type="button"
              className="shop-go"
              disabled={busy}
              onClick={() => send("portal")}
            >
              {t("changeCard")}
            </button>
          ) : (
            <a href={next} className="shop-go">
              {t("goOn")}
            </a>
          )}
        </div>
      ) : null}
      <ul className="plan-rows">
        {cardName ? (
          <li>
            {added ? (
              <p dir="auto">{cardName}</p>
            ) : (
              <button type="button" disabled={busy} onClick={() => send("portal")}>
                <span>
                  {t("changeCard")}
                  <small dir="auto">{cardName}</small>
                </span>
              </button>
            )}
          </li>
        ) : null}
        {logo ? (
          <li>
            <a href={`/owner/logo?restaurant=${orgId}`}>
              <span>{t(logo === "add" ? "addLogo" : "changeLogo")}</span>
            </a>
          </li>
        ) : null}
        {billing.paying ? null : (
          <li>
            <a href={`/owner/plans?restaurant=${orgId}&change=1`}>
              <span>{t("change")}</span>
            </a>
          </li>
        )}
        {added || billing.cancelled ? null : (
          <li>
            {sure ? (
              <div
                role="group"
                aria-label={t("cancelSure")}
                className="grid grid-cols-2 gap-2.5 p-3"
              >
                <button
                  type="button"
                  className="shop-second"
                  disabled={busy}
                  autoFocus
                  onClick={() => setSure(false)}
                >
                  {t("cancelNo")}
                </button>
                <button
                  type="button"
                  className="shop-second"
                  disabled={busy}
                  onClick={() => send("cancel")}
                >
                  {t("cancelYes")}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setSure(true)}>
                <span>{t("cancel")}</span>
              </button>
            )}
          </li>
        )}
      </ul>
      {failed ? <ErrorText alert>{t("error")}</ErrorText> : null}
    </ShopPage>
  );
}
