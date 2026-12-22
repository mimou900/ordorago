"use client";

// The demo request. It writes the email for the visitor and opens their email app, so the
// request reaches support@ordorago.com without a new server or service.
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useSiteLinks } from "../links";
import { OPERATOR } from "../operator";

const field =
  "min-h-[60px] w-full rounded-[18px] border-2 border-transparent bg-surface px-5 text-[18px] font-medium text-pearl transition-colors duration-150 hover:border-control-border focus:border-pearl";
const label = "grid gap-2 text-[15px] font-semibold";
const VOLUMES = [
  { key: "volumeLow", bars: 1 },
  { key: "volumeMid", bars: 2 },
  { key: "volumeHigh", bars: 3 },
] as const;

const noChanges = () => () => {};

export function BookForm() {
  const t = useTranslations("site.home.book");
  const links = useSiteLinks();
  const [sent, setSent] = useState(false);
  // Before the page's script runs, the browser would send the form itself and put the
  // contact details in the address. The email link below works without it.
  const scriptRuns = useSyncExternalStore(
    noChanges,
    () => true,
    () => false,
  );

  return (
    <form
      className="site-light overflow-hidden rounded-[36px] site-white text-pearl shadow-[0_50px_90px_-40px_rgb(0_0_0/0.8)]"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const value = (name: string) => String(data.get(name) ?? "").trim();
        const restaurant = value("restaurant");
        const subject = t("mailSubject", { restaurant });
        const body = t("mailBody", {
          restaurant,
          city: value("city"),
          contact: value("contact"),
          volume: value("volume"),
        });
        window.location.href = `mailto:${OPERATOR.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        setSent(true);
      }}
    >
      <div className="grid gap-5 px-6 pt-8 pb-8 sm:px-10 sm:pt-10">
        <div className="grid gap-5 sm:grid-cols-[1.4fr_1fr] sm:gap-4">
          <label className={label}>
            {t("restaurant")}
            <input name="restaurant" required autoComplete="organization" className={field} />
          </label>
          <label className={label}>
            {t("city")}
            <input name="city" required autoComplete="address-level2" className={field} />
          </label>
        </div>
        <label className={label}>
          {t("contact")}
          <input name="contact" required autoComplete="email" className={field} />
        </label>
        {/* Three answers, one tap each: quicker than opening a list */}
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-2 p-0 text-[15px] font-semibold">{t("volume")}</legend>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {VOLUMES.map(({ key, bars }, n) => (
              <label
                key={key}
                className="relative flex min-h-[104px] cursor-pointer flex-col justify-between gap-3 rounded-[20px] bg-surface p-3.5 text-[15px] leading-tight font-semibold transition-colors duration-150 has-[:checked]:bg-pearl has-[:checked]:text-ink has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-pearl sm:p-4 sm:text-[16px]"
              >
                <input
                  type="radio"
                  name="volume"
                  value={t(key)}
                  defaultChecked={n === 1}
                  className="absolute inset-0 m-0 cursor-pointer opacity-0"
                />
                <span aria-hidden="true" className="flex h-7 items-end gap-1">
                  {[10, 18, 28].map((height, bar) => (
                    <span
                      key={height}
                      style={{ height }}
                      className={`w-[7px] rounded-full bg-current ${bar < bars ? "" : "opacity-20"}`}
                    />
                  ))}
                </span>
                {t(key)}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {/* The tear line of an order ticket */}
      <div aria-hidden="true" className="relative h-6">
        <span className="site-dark absolute start-0 top-0 size-6 -translate-x-1/2 rounded-full bg-ink rtl:translate-x-1/2" />
        <span className="site-dark absolute end-0 top-0 size-6 translate-x-1/2 rounded-full bg-ink rtl:-translate-x-1/2" />
        <span className="absolute inset-x-7 top-1/2 border-t-2 border-dashed border-border" />
      </div>

      <div className="grid gap-4 px-6 pt-6 pb-8 sm:px-10 sm:pb-10">
        <button
          type="submit"
          disabled={!scriptRuns}
          className="min-h-[66px] rounded-pill bg-pearl px-6 font-display text-[18px] font-bold text-ink sm:text-[21px] transition-transform duration-150 ease-out active:scale-[0.97]"
        >
          {t("submit")}
        </button>
        <p role="status" className="m-0 text-center text-[15px] font-semibold empty:hidden">
          {sent ? t("sent") : ""}
        </p>
        <p className="m-0 text-center text-sm text-text-secondary">
          {t("fine")}{" "}
          <Link href={links.page("privacy")} className="underline underline-offset-4">
            {t("privacyLink")}
          </Link>
        </p>
        <p className="m-0 text-center text-sm text-text-secondary">
          {t("orEmail")}{" "}
          <a
            href={`mailto:${OPERATOR.email}`}
            className="font-semibold text-pearl underline underline-offset-4"
          >
            {OPERATOR.email}
          </a>
        </p>
      </div>
    </form>
  );
}
