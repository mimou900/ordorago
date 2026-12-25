import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Wordmark } from "@/components/Wordmark";
import { enabledLocales } from "@/i18n/locales";
import { linkOrigin } from "@/lib/origins";
import { getOrganizations, serverGet, type Branch } from "@/lib/server-api";
import { ticketNumbers, TICKETS_PER_PRINT } from "@/lib/tickets";
import { draw } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { PrintButton } from "./PrintButton";
import "./tickets.css";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("stand") };
}

// The counter stand lying in front of the restaurant's own colour (decision 62): A6 portrait, black
// on white so any office printer does it well. No lime on paper: nothing is ready there. Two
// languages like the counter screen. On paper only the stand itself comes out (tickets.css). The browser's own Print dialog also saves it as a PDF.
export default async function StandPage({
  params,
  searchParams,
}: {
  params: Promise<{ branchId: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { branchId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(branchId)) notFound();
  const branch = await serverGet<Branch & { counterCode: string }>(`/v1/branches/${branchId}`);
  if (!branch) notFound();

  const live = enabledLocales() as readonly string[];
  const mainLocale = live.includes(branch.defaultLocale) ? branch.defaultLocale : "en";
  const secondLocale = branch.settings.languages.find((l) => l !== mainLocale && live.includes(l));
  const main = await getTranslations({ locale: mainLocale, namespace: "stand" });
  const second = secondLocale
    ? await getTranslations({ locale: secondLocale, namespace: "stand" })
    : null;
  const t = await getTranslations("stand");
  const ts = await getTranslations("shop");
  const org = (await getOrganizations()).find((o) => o.id === branch.orgId);

  const requestHost = (await headers()).get("host") ?? "";
  // Printed without https://; the same address as the QR code
  const host = linkOrigin(requestHost).replace("https://", "");
  const shortLink = `${host}/r/${branch.counterCode}`;

  const { counter } = branch.settings;
  const from = Number((await searchParams).from);
  const tickets =
    counter === "tickets"
      ? ticketNumbers(branch.settings.numberFormat, Number.isInteger(from) ? from : undefined)
      : null;
  // Two codes: one at the till, one where people wait. The same code, printed twice
  const copies = counter === "two" ? [1, 2] : [1];

  return (
    <div className={`print-page ${tickets ? "tickets-page" : "stand-page"}`}>
      <ShopPage
        look={draw(org?.look)}
        name={branch.name}
        scene={
          tickets ? (
            <ul className="tickets" lang={mainLocale}>
              {tickets.numbers.map((number) => (
                <li key={number}>
                  <b>{number}</b>
                  <img
                    src={`/qr/${branch.counterCode}?n=${number}&on=paper`}
                    alt=""
                    width={120}
                    height={120}
                  />
                  <span>{main("scan")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="stands" data-copies={copies.length}>
              {copies.map((copy) => (
                <article
                  key={copy}
                  aria-hidden={copy > 1 || undefined}
                  lang={mainLocale}
                  className="stand flex aspect-[105/148] flex-col items-center justify-between bg-paper px-9 pt-10 pb-7 text-center text-ink-fixed"
                >
                  <p className="m-0 font-display text-[30px] leading-[1.1] font-bold [overflow-wrap:anywhere]">
                    {branch.name}
                  </p>
                  <div>
                    <p className="m-0 font-display text-[26px] leading-[1.15] font-bold">
                      {main("scan")}
                    </p>
                    {second ? (
                      <p
                        lang={secondLocale}
                        className="m-0 mt-1.5 text-[17px] font-medium text-[#4a4e60]"
                      >
                        {second("scan")}
                      </p>
                    ) : null}
                  </div>
                  <img
                    src={`/qr/${branch.counterCode}?on=paper`}
                    alt={t("qr", { url: shortLink })}
                    width={236}
                    height={236}
                    className="size-[236px]"
                  />
                  <p className="m-0 text-[15px] font-semibold tracking-[0.02em]">
                    {shortLink}
                    <small className="mt-1 block text-[13px] font-medium text-[#4a4e60]">
                      {main("noApp")}
                      {second ? (
                        <>
                          {" · "}
                          <span lang={secondLocale}>{second("noApp")}</span>
                        </>
                      ) : null}
                    </small>
                  </p>
                  <span className="stand-mark text-sm text-ink-fixed">
                    <Wordmark label="ORDORAGO" os={["ring", "ring", "done"]} />
                  </span>
                </article>
              ))}
            </div>
          )
        }
      >
        <h1>{tickets ? t("tickets") : ts("qr")}</h1>
        <p className="m-0 text-text-secondary">{t(tickets ? "ticketsHint" : "hint")}</p>
        {tickets && (tickets.previous !== null || tickets.next !== null) ? (
          <nav className="flex gap-2.5" aria-label={t("sheets")}>
            {tickets.previous !== null ? (
              <a className="shop-second" href={`?from=${tickets.previous}`}>
                {t("previous", { count: TICKETS_PER_PRINT })}
              </a>
            ) : null}
            {tickets.next !== null ? (
              <a className="shop-second" href={`?from=${tickets.next}`}>
                {t("next", { count: TICKETS_PER_PRINT })}
              </a>
            ) : null}
          </nav>
        ) : null}
        <div className="shop-end">
          <PrintButton label={t("print")} />
          <div className="quiet-links pt-2">
            <a href={`/owner/locations/${branch.id}`} className="quiet-link">
              {t("back")}
            </a>
          </div>
        </div>
      </ShopPage>
    </div>
  );
}
