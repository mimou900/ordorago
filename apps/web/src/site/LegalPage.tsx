// Privacy policy, terms and legal notice: each is a list of titled sections in the
// messages (site.<page>.sections.<section>.{title, p1, p2, ...}), so adding a paragraph
// is a change to the three message files only.
import { useFormatter, useTranslations } from "next-intl";
import { HOST, LEGAL_UPDATED, OPERATOR } from "./operator";
import { PageHeading, SiteFrame, linkClass } from "./SiteFrame";

export type LegalPageName = "privacy" | "terms" | "legal";

export function LegalPage({ page }: { page: LegalPageName }) {
  const t = useTranslations(`site.${page}`);
  const ts = useTranslations("site");
  const format = useFormatter();
  const sections = t.raw("sections") as Record<string, Record<string, string>>;
  const values = {
    name: OPERATOR.name,
    email: OPERATOR.email,
    host: HOST,
    address: OPERATOR.address ?? ts("addressPending", { email: OPERATOR.email }),
  };

  return (
    <SiteFrame page={page}>
      <PageHeading
        title={t("title")}
        lede={t("lede")}
        note={ts("updated", {
          date: format.dateTime(new Date(`${LEGAL_UPDATED}T12:00:00Z`), { dateStyle: "long" }),
        })}
      />
      <div className="flex flex-col gap-10">
        {Object.entries(sections).map(([key, section]) => (
          <section key={key} aria-labelledby={`s-${key}`}>
            <h2
              id={`s-${key}`}
              className="m-0 mb-3 font-display text-[24px] leading-tight font-bold"
            >
              {t(`sections.${key}.title` as never)}
            </h2>
            {Object.keys(section)
              .filter((k) => k !== "title")
              // Said only while it is true: address suggestions can be switched off
              .filter((k) => k !== "addresses" || process.env.ADDRESS_SEARCH_URL)
              .map((k) => (
                <p
                  key={k}
                  className="mt-0 mb-3 max-w-[64ch] text-[17px] leading-relaxed text-text-on-ink-card"
                >
                  {t(`sections.${key}.${k}` as never, values as never)}
                </p>
              ))}
          </section>
        ))}
        <p className="m-0 text-[17px]">
          <a href={`mailto:${OPERATOR.email}`} className={linkClass}>
            {OPERATOR.email}
          </a>
        </p>
      </div>
    </SiteFrame>
  );
}
