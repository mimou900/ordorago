"use client";

// Setting up the first counter (docs/design/restaurant-area.html): how busy it is, then which
// receipt looks like theirs. The rest starts with what fits most restaurants of the country and
// can be changed in "My restaurant".
import type { Locale } from "@ordorago/shared/locales";
import type { CounterMode } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { formatFromReceipt, makeSlug } from "@/lib/setup";
import type { Drawn } from "@/owner/look";
import { OneCode, Receipt, Ticket, TwoCodes } from "@/owner/CounterPictures";
import { GoButton, SETUP_STEPS, ShopPage, Steps } from "@/owner/ShopPage";

type Kind = "digits" | "letter" | "none";
const MODES = ["one", "two", "tickets"] as const satisfies readonly CounterMode[];

export function CounterSetup({
  orgId,
  name,
  look,
  languages,
  timezone,
  pickup,
  ways = true,
}: {
  orgId: string;
  /** The restaurant's name; its first location carries it too. */
  name: string;
  look: Drawn;
  languages: Locale[];
  timezone: string;
  pickup: string;
  /** Whether the server can keep how busy it is; without it, only the receipt is asked. */
  ways?: boolean;
}) {
  const t = useTranslations("counterSetup");
  const ts = useTranslations("shop");
  const ids = { number: useId(), error: useId() };
  const [step, setStep] = useState<"way" | "receipt">(ways ? "way" : "receipt");
  const [way, setWay] = useState<CounterMode>("one");
  const [kind, setKind] = useState<Kind>("digits");
  const [typed, setTyped] = useState({ digits: "034", letter: "A034" });
  const [problem, setProblem] = useState<"number" | "failed" | null>(null);
  const [pending, setPending] = useState(false);

  const format =
    kind === "none" ? formatFromReceipt("1", "digits") : formatFromReceipt(typed[kind], kind);
  const stage = (now: number) => (
    <Steps now={now} total={SETUP_STEPS} label={ts("step", { now, total: SETUP_STEPS })} />
  );

  if (step === "way") {
    const picture = {
      one: <OneCode scanMe={t("scanMe")} />,
      two: <TwoCodes />,
      tickets: <Ticket />,
    };
    return (
      <ShopPage look={look} name={name} stage={stage(3)}>
        <h1>{t("busy")}</h1>
        <div className="counter-ways">
          {MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              className="counter-way"
              aria-pressed={way === mode}
              onClick={() => setWay(mode)}
            >
              <span>
                <b>{t(`${mode}.when`)}</b>
                <small>{t(`${mode}.what`)}</small>
              </span>
              {picture[mode]}
            </button>
          ))}
        </div>
        <div className="shop-end">
          <GoButton type="button" onClick={() => setStep("receipt")}>
            {ts("next")}
          </GoButton>
        </div>
      </ShopPage>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!format) {
      setProblem("number");
      document.getElementById(ids.number)?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    const create = () =>
      api(`/v1/organizations/${orgId}/branches`, {
        method: "POST",
        body: {
          name,
          slug: makeSlug(name),
          timezone,
          defaultLocale: languages[0],
          pickupText: pickup,
          settings: {
            numberFormat: format,
            languages,
            orderQr: kind === "none" ? "auto" : "staff",
            counter: way,
          },
        },
      });
    try {
      // The slug is random and hidden; on the rare clash, try once with a fresh one
      await create().catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "slug_taken") return create();
        throw error;
      });
      window.location.assign("/owner");
    } catch {
      setProblem("failed");
      setPending(false);
    }
  }

  const receipts = [
    { kind: "digits", number: typed.digits || "034" },
    { kind: "letter", number: typed.letter || "A034" },
    { kind: "none", number: null },
  ] as const;
  return (
    <ShopPage
      look={look}
      name={name}
      stage={stage(4)}
      scene={
        <div className="receipts" role="group" aria-label={t("receipt")} dir="ltr">
          {receipts.map((r) => (
            <button
              key={r.kind}
              type="button"
              aria-pressed={kind === r.kind}
              aria-label={t(`kinds.${r.kind}`)}
              onClick={() => {
                setKind(r.kind);
                setProblem(null);
              }}
            >
              <Receipt number={r.number} />
            </button>
          ))}
        </div>
      }
    >
      <form noValidate onSubmit={onSubmit} className="contents">
        <h1>{t("receipt")}</h1>
        <p className="receipt-kind" aria-live="polite">
          {t(`kinds.${kind}`)}
        </p>
        {kind === "none" ? (
          <p className="m-0 text-text-secondary">{t("weGive")}</p>
        ) : (
          <>
            <label className="shop-field">
              <span>{t("yours")}</span>
              <input
                id={ids.number}
                dir="ltr"
                inputMode={kind === "digits" ? "numeric" : "text"}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                maxLength={9}
                value={typed[kind]}
                aria-invalid={problem === "number" || undefined}
                aria-describedby={problem === "number" ? ids.error : undefined}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setTyped((now) => ({ ...now, [kind]: next }));
                  setProblem(null);
                }}
              />
            </label>
            {problem === "number" ? (
              <ErrorText id={ids.error}>{t(`wrong.${kind}`)}</ErrorText>
            ) : (
              <p className="m-0 text-text-secondary">{t("same")}</p>
            )}
          </>
        )}
        {problem === "failed" ? <ErrorText alert>{ts("failed")}</ErrorText> : null}
        <div className="shop-end">
          <GoButton type="submit" disabled={pending}>
            {ts("next")}
          </GoButton>
          <div className="quiet-links pt-2">
            {ways ? (
              <button type="button" className="quiet-link" onClick={() => setStep("way")}>
                {t("back")}
              </button>
            ) : null}
          </div>
        </div>
      </form>
    </ShopPage>
  );
}
