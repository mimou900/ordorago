import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Wordmark } from "@/components/Wordmark";
import { enabledLocales } from "@/i18n/locales";
import { linkOrigin } from "@/lib/origins";
import { serverGet, type Branch } from "@/lib/server-api";
import { ticketNumbers, TICKETS_PER_PRINT } from "@/lib/tickets";
import { PrintButton } from "./PrintButton";
import "./tickets.css";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("stand") };
}

// Frame O3 (docs/design/owner-settings.html): the counter stand, A6 portrait, black on white
// so any office printer does it well. No lime on paper: nothing is ready there. Two languages
// like the counter screen. The browser's own Print dialog also saves it as a PDF.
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
    <main
      id="main"
      className={`${tickets ? "tickets-page" : "stand-page"} flex min-h-dvh flex-col items-center gap-4 px-4 py-8`}
    >
      {tickets ? (
        <>
          <h1 className="tickets-title">{t("tickets")}</h1>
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
        </>
      ) : (
        copies.map((copy) => (
          <article
            key={copy}
            aria-hidden={copy > 1 || undefined}
            lang={mainLocale}
            className="stand flex aspect-[105/148] w-full max-w-[420px] flex-col items-center justify-between bg-paper px-9 pt-10 pb-7 text-center text-ink-fixed shadow-[0_2px_14px_rgba(0,0,0,0.18)]"
          >
            <p className="m-0 font-display text-[30px] leading-[1.1] font-bold [overflow-wrap:anywhere]">
              {branch.name}
            </p>
            <div>
              <h1 className="m-0 font-display text-[26px] leading-[1.15] font-bold">
                {main("scan")}
              </h1>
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
              className="size-[min(236px,56vw)]"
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
        ))
      )}
      <div className="stand-controls flex w-full max-w-[420px] flex-col gap-2.5">
        <div className="flex gap-2.5">
          <PrintButton label={t("print")} />
          <a
            href={`/owner/locations/${branch.id}`}
            className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-pill border-[1.5px] border-solid border-control-border text-base font-semibold text-pearl no-underline"
          >
            {t("back")}
          </a>
        </div>
        {tickets && (tickets.previous !== null || tickets.next !== null) ? (
          <nav className="flex justify-center gap-6" aria-label={t("sheets")}>
            {tickets.previous !== null ? (
              <a className="inline-flex min-h-11 items-center" href={`?from=${tickets.previous}`}>
                {t("previous", { count: TICKETS_PER_PRINT })}
              </a>
            ) : null}
            {tickets.next !== null ? (
              <a className="inline-flex min-h-11 items-center" href={`?from=${tickets.next}`}>
                {t("next", { count: TICKETS_PER_PRINT })}
              </a>
            ) : null}
          </nav>
        ) : null}
        <p className="m-0 text-center text-sm text-text-tertiary">
          {t(tickets ? "ticketsHint" : "hint")}
        </p>
      </div>
    </main>
  );
}
