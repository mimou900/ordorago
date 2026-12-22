"use client";

// What one order leaves behind, now and 24 hours later (CLAUDE.md rule 4).
import { useTranslations } from "next-intl";
import { useState } from "react";

const PRIVACY_ROWS = ["name", "email", "phone", "number", "alert"] as const;

export function PrivacyShowcase() {
  const t = useTranslations("site.home.privacy.demo");
  const [later, setLater] = useState(false);

  return (
    <div className="mx-auto mt-12 max-w-[620px] text-start">
      <div className="site-dark rounded-[32px] bg-surface p-5 text-pearl sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 font-display text-[20px] font-bold">{t("title")}</p>
          <span className="rounded-pill bg-ink px-3 py-1 text-[14px] font-semibold text-text-secondary">
            {later ? t("timeLater") : t("timeNow")}
          </span>
        </div>
        <dl className="m-0 mt-5 flex flex-col gap-2">
          {PRIVACY_ROWS.map((row) => {
            const never = row === "name" || row === "email" || row === "phone";
            const gone = row === "alert" && later;
            return (
              <div
                key={row}
                className="flex min-h-[56px] items-center justify-between gap-4 rounded-[18px] bg-ink px-4"
              >
                <dt
                  className={`text-[16px] font-semibold ${never || gone ? "text-text-tertiary line-through" : ""}`}
                >
                  {t(row)}
                </dt>
                <dd
                  className={`m-0 text-end text-[14px] ${never || gone ? "text-text-tertiary" : "text-text-secondary"}`}
                >
                  {never
                    ? t("never")
                    : row === "number"
                      ? t("kept")
                      : gone
                        ? t("deleted")
                        : t("encrypted")}
                </dd>
              </div>
            );
          })}
        </dl>
        <button
          type="button"
          aria-pressed={later}
          onClick={() => setLater((l) => !l)}
          className="mt-5 min-h-[56px] w-full rounded-pill bg-pearl text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]"
        >
          {later ? t("back") : t("skip")}
        </button>
      </div>
      <p className="m-0 mt-5 text-center text-[16px] text-text-secondary">{t("eu")}</p>
    </div>
  );
}
