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
      <label className="grid gap-1.5 text-sm font-semibold">
        {t("volume")}
        <select name="volume" className={field}>
          <option>{t("volumeLow")}</option>
          <option>{t("volumeMid")}</option>
          <option>{t("volumeHigh")}</option>
        </select>
      </label>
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
