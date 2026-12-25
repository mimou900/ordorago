import { getTranslations } from "next-intl/server";
import { NightPage } from "@/components/Night";
import { Wordmark } from "@/components/Wordmark";

/** Any address that leads nowhere, in the same look as the sign-in page. */
export default async function NotFound() {
  const t = await getTranslations("notFound");
  const tc = await getTranslations("common");
  return (
    <NightPage top={<Wordmark label={tc("logo")} />}>
      <title>{`${t("title")} · ORDORAGO`}</title>
      <h1>{t("title")}</h1>
      <p className="night-text">{t("lede")}</p>
      <a href="/" className="night-go">
        {t("home")}
      </a>
    </NightPage>
  );
}
