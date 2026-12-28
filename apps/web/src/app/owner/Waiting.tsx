// While ORDORAGO checks a restaurant (decision 88, docs/design/owner-easy-start.html): what
// happens next, one order from start to finish on film, and what they sent us. The dashboard is
// closed until we accept them, so there is nothing here to try.
import { TRIAL_DAYS } from "@ordorago/shared/plan";
import { useLocale, useTranslations } from "next-intl";
import type { Organization } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { AccountMenu } from "./AccountMenu";

/** The film's words are part of the picture, so it exists once per language. */
const FILMS: readonly string[] = ["en", "fr", "lt"];
const STEPS = ["add", "scan", "ready", "collect", "early", "never"] as const;

export function Waiting({ org }: { org: Organization }) {
  const t = useTranslations("waiting");
  const locale = useLocale();
  const film = `/site/film/how-${FILMS.includes(locale) ? locale : "en"}`;
  const { name, details } = org;
  return (
    <ShopPage look={draw(org.look)} name={name} corner={<AccountMenu name={name} />}>
      <div>
        <h1>{t("title")}</h1>
        <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">
          {t("lede")} {details?.freeDays ? t("free", { count: TRIAL_DAYS }) : null}
        </p>
      </div>
      <section className="wait-part" aria-labelledby="wait-film">
        <h2 id="wait-film">{t("film")}</h2>
        <video
          className="wait-film"
          controls
          playsInline
          preload="none"
          width={1080}
          height={1350}
          poster={`${film}.webp`}
          src={`${film}.mp4`}
          aria-label={t("filmLabel")}
        />
        <p className="m-0 text-[15px] text-text-secondary">{t("filmHint")}</p>
        <details className="wait-read">
          <summary>{t("read")}</summary>
          <ol>
            {STEPS.map((step) => (
              <li key={step}>{t(`steps.${step}`)}</li>
            ))}
          </ol>
        </details>
      </section>
      {details ? (
        <section className="wait-part" aria-labelledby="wait-sent">
          <h2 id="wait-sent">{t("sent")}</h2>
          <a href="/owner/fix" className="first-row">
            <span className="first-what">
              <b>{name}</b>
              <small>{details.address}</small>
            </span>
            <span className="first-more">{t("change")}</span>
          </a>
        </section>
      ) : null}
    </ShopPage>
  );
}
