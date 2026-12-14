"use client";

// The demo request. It writes the email for the visitor and opens their email app, so the
// request reaches support@ordorago.com without a new server or service.
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { OPERATOR } from "../operator";

const field =
  "min-h-[52px] rounded-input border-[1.5px] border-control-border bg-ink px-4 text-base text-pearl";

export function BookForm() {
  const t = useTranslations("site.home.book");
  const [sent, setSent] = useState(false);

  return (
    <form
      className="grid gap-4"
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
      <label className="grid gap-1.5 text-sm font-semibold">
        {t("restaurant")}
        <input name="restaurant" required autoComplete="organization" className={field} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {t("city")}
        <input name="city" required autoComplete="address-level2" className={field} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {t("contact")}
        <input name="contact" required autoComplete="email" className={field} />
      </label>
      {/* Three answers, one tap each: quicker than opening a list */}
      <fieldset className="m-0 grid gap-1.5 border-0 p-0">
        <legend className="mb-1.5 p-0 text-sm font-semibold">{t("volume")}</legend>
        <div className="grid grid-cols-3 gap-2">
          {(["volumeLow", "volumeMid", "volumeHigh"] as const).map((key, n) => (
            <label
              key={key}
              className="relative flex min-h-[52px] cursor-pointer items-center justify-center rounded-input border-[1.5px] border-control-border px-2 text-center text-[15px] font-semibold text-text-secondary transition-colors duration-150 hover:border-text-tertiary has-[:checked]:border-pearl has-[:checked]:bg-pearl has-[:checked]:text-ink has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-pearl"
            >
              <input
                type="radio"
                name="volume"
                value={t(key)}
                defaultChecked={n === 1}
                className="absolute inset-0 m-0 cursor-pointer opacity-0"
              />
              {t(key)}
            </label>
          ))}
        </div>
      </fieldset>
      <button
        type="submit"
        className="mt-1 min-h-[58px] rounded-pill bg-pearl text-lg font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]"
      >
        {t("submit")}
      </button>
      <p role="status" className="m-0 text-sm text-pearl empty:hidden">
        {sent ? t("sent") : ""}
      </p>
      <p className="m-0 text-sm text-text-secondary">
        {t("fine")}{" "}
        <Link href="/privacy" className="underline underline-offset-4">
          {t("privacyLink")}
        </Link>
      </p>
      <p className="m-0 text-sm text-text-secondary">
        {t("orEmail")}{" "}
        <a
          href={`mailto:${OPERATOR.email}`}
          className="font-semibold text-pearl underline underline-offset-4"
        >
          {OPERATOR.email}
        </a>
      </p>
    </form>
  );
}
