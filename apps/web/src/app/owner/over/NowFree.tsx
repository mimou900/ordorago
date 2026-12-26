"use client";

import { PRICES } from "@ordorago/shared/plan";
import { useFormatter, useTranslations } from "next-intl";

export function NowFree({ orgId }: { orgId: string }) {
  const t = useTranslations("plans");
  const format = useFormatter();
  // The owner home reads it: this browser was told, so it opens as usual again
  const told = () => {
    document.cookie = `free-told=${orgId}; path=/owner; max-age=31536000; samesite=lax`;
  };
  const price = format.number(PRICES.pro["two-years"], {
    style: "currency",
    currency: "EUR",
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 0,
  });
  return (
    <>
      <div>
        <h1>{t("over")}</h1>
        <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{t("overText")}</p>
      </div>
      <div className="shop-end">
        <a href={`/owner/plans?restaurant=${orgId}`} className="shop-go" onClick={told}>
          {t("overSee", { price })}
        </a>
        <a href="/owner" className="shop-second" onClick={told}>
          {t("stay")}
        </a>
      </div>
    </>
  );
}
