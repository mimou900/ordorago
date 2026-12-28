// ordorago.com/llms.txt: who we are in plain text, for AI assistants that look for it
// (llmstxt.org). Google says it needs no such file; it costs nothing and is never a second
// truth: every line comes from the website's own English texts, prices and lists. In English
// only, as the format expects, so its few headings are not in the messages.
import { FREE_PER_MONTH, PRICES, TRIAL_DAYS } from "@ordorago/shared/plan";
import { createTranslator } from "next-intl";
import en from "../../../messages/en.json";
import { HOME_FAQ } from "@/site/HomePage";
import { languageNames } from "@/site/links";
import { MARKETS, placeKey, placePath, placesOf } from "@/site/markets";
import { countryName } from "@/site/PlacePages";
import { siteOrigin } from "@/site/metadata";
import { OPERATOR } from "@/site/operator";
import { localePath, SITE_PAGES } from "@/site/paths";

export const dynamic = "force-dynamic";

export function GET() {
  const t = createTranslator({ locale: "en", messages: en, namespace: "site" });
  const link = (name: string, path: string, about: string) =>
    `- [${name}](${siteOrigin()}${localePath("en", path)}): ${about}`;
  const countries = MARKETS.map(({ code }) => countryName("en", code)).join(", ");
  const text = [
    "# ORDORAGO",
    `> ${t("home.metaDescription")}`,
    [
      "## Facts",
      `- For: restaurants, cafés and food courts anywhere in Europe, starting with ${countries}`,
      `- Free: up to ${FREE_PER_MONTH} orders a month`,
      `- Pro: €${PRICES.pro.month} a month, €${PRICES.pro.year} a month paid yearly, or €${PRICES.pro["two-years"]} a month paid for two years; without VAT`,
      `- Trial: ${TRIAL_DAYS} days of Pro, no card`,
      `- Languages: ${languageNames()}`,
      `- ${t("nav.footerHosted")}`,
      `- Contact: ${OPERATOR.email}`,
    ].join("\n"),
    [
      "## Pages",
      link("ORDORAGO", SITE_PAGES.home, t("home.lede")),
      link(t("pager.title"), SITE_PAGES.pager, t("pager.lede")),
      ...placesOf().map((place) => {
        const words = (part: "title" | "lede") =>
          t(`restaurants.${placeKey(place)}.${part}` as "restaurants.title");
        return link(words("title"), placePath(place), words("lede"));
      }),
      link(t("support.title"), SITE_PAGES.support, t("support.lede")),
    ].join("\n"),
    [
      "## Questions",
      ...HOME_FAQ.map(
        (q) =>
          `### ${t(`home.faq.${q}.q`)}\n${t(`home.faq.${q}.a`, { languages: languageNames() })}`,
      ),
    ].join("\n\n"),
  ].join("\n\n");
  return new Response(`${text}\n`, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
