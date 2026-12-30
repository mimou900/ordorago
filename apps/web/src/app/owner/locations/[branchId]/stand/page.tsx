import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { enabledLocales } from "@/i18n/locales";
import { linkOrigin } from "@/lib/origins";
import { qrDots } from "@/lib/qr";
import { getOrganizations, serverGet, type Branch } from "@/lib/server-api";
import { ticketNumbers, TICKETS_PER_PRINT } from "@/lib/tickets";
import { draw } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { ShopPage } from "@/owner/ShopPage";
import { CounterWay } from "./CounterWay";
import { PrintButton } from "./PrintButton";
import { PrintStudio } from "./PrintStudio";
import "./print.css";
import "./tickets.css";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("stand") };
}

// What the owner prints (decisions 63 and 69): a design and a size of their choice, or numbered
// tickets. Two languages like the counter screen.
export default async function StandPage({
  params,
  searchParams,
}: {
  params: Promise<{ branchId: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { branchId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(branchId)) notFound();
  const branch = await serverGet<Branch & { counterCode: string | null }>(
    `/v1/branches/${branchId}`,
  );
  if (!branch) notFound();
  // Made once we have checked the restaurant (decision 79); /owner says so
  if (!branch.counterCode) redirect("/owner");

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
  const link = `${linkOrigin(requestHost)}/r/${branch.counterCode}`;
  const shortLink = link.replace("https://", "");

  const { counter } = branch.settings;
  // What the sign asks for: a number, or where the counter gives it, that number's order
  const sign = counter === "first" ? "first" : "scan";
  const from = Number((await searchParams).from);
  const tickets =
    counter === "tickets"
      ? ticketNumbers(branch.settings.numberFormat, Number.isInteger(from) ? from : undefined)
      : null;
  // Whoever may change it: the owner and the location's manager
  const way =
    counter && counter !== "first" && org && org.role !== "staff" ? (
      <CounterWay branchId={branch.id} counter={counter} />
    ) : null;
  if (!tickets) {
    return (
      <PrintStudio
        branchId={branch.id}
        way={way}
        look={draw(org?.look)}
        name={branch.name}
        qr={qrDots(link)}
        qrLabel={t("qr", { url: shortLink })}
        text={{
          name: branch.name,
          scan: main(sign),
          scan2: second ? second(sign) : null,
          rings: main("rings"),
          rings2: second ? second("rings") : null,
          noApp: main("noApp"),
          link: shortLink,
        }}
      />
    );
  }
  return (
    <div className="print-page tickets-page">
      <ShopPage
        look={draw(org?.look)}
        name={branch.name}
        back={<BackButton href="/owner" label={ts("back")} />}
        scene={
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
        }
      >
        <h1>{t("tickets")}</h1>
        <p className="m-0 text-text-secondary">{t("ticketsHint")}</p>
        {tickets.previous !== null || tickets.next !== null ? (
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
          <PrintButton label={t("print")} branchId={branch.id} />
        </div>
        {way}
      </ShopPage>
    </div>
  );
}
