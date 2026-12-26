"use client";

// Setting up the first counter (docs/design/restaurant-area.html): how busy it is, then whether
// receipts have an order number, with that number shown where customers and staff will see it. The rest starts with what fits most restaurants of the country and
// can be changed in "My restaurant".
import type { Locale } from "@ordorago/shared/locales";
import { parseOrderNumber } from "@ordorago/shared/number-format";
import type { CounterMode } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { Fragment, useId, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { formatFromReceipt, makeSlug } from "@/lib/setup";
import type { Drawn } from "@/owner/look";
import { Choice } from "@/owner/Choice";
import { NumberStory, OneCode, Receipt, Ticket, TwoCodes } from "@/owner/CounterPictures";
import { GoButton, SETUP_STEPS, ShopPage, Steps } from "@/owner/ShopPage";

type Kind = "digits" | "letter" | "none";
/** On the pictures until the owner has typed theirs. */
const EXAMPLE = { digits: "034", letter: "A034" };
const KINDS = ["digits", "letter", "none"] as const satisfies readonly Kind[];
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
  const tt = useTranslations("testOrder");
  const ids = { number: useId(), error: useId(), question: useId() };
  const [step, setStep] = useState<"way" | "receipt">(ways ? "way" : "receipt");
  const [way, setWay] = useState<CounterMode>("one");
  const [kind, setKind] = useState<Kind>("digits");
  const [typed, setTyped] = useState({ digits: "", letter: "" });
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
                {mode === "one" ? <span className="set-badge">{t("start")}</span> : null}
              </span>
              {picture[mode]}
            </button>
          ))}
        </div>
        <p className="m-0 text-text-secondary">{t("later")}</p>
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
            // The counter adds every order: made-up numbers never reach the staff screen
            guard: "added",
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

  const written = kind === "none" ? null : typed[kind].trim();
  // As customers and staff will read it: "7" becomes 007 where numbers go up to 999
  const parsed = format && written ? parseOrderNumber(written, format) : null;
  const seen = kind === "none" ? "001" : parsed?.ok ? parsed.number : written || EXAMPLE[kind];
  const field = (
    <div key="field" className="number-field">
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
          placeholder={kind === "none" ? undefined : EXAMPLE[kind]}
          value={kind === "none" ? "" : typed[kind]}
          aria-invalid={problem === "number" || undefined}
          aria-describedby={problem === "number" ? ids.error : undefined}
          onChange={(e) => {
            const next = e.target.value.toUpperCase();
            setTyped((now) => ({ ...now, [kind]: next }));
            setProblem(null);
          }}
        />
      </label>
      {problem === "number" && kind !== "none" ? (
        <ErrorText id={ids.error}>{t(`wrong.${kind}`)}</ErrorText>
      ) : parsed?.ok ? (
        <p className="m-0 text-text-secondary">
          {t.rich("same", {
            number: parsed.number,
            b: (chunks) => (
              <b dir="ltr" className="text-pearl">
                {chunks}
              </b>
            ),
          })}
        </p>
      ) : null}
    </div>
  );
  return (
    <ShopPage
      look={look}
      name={name}
      stage={stage(4)}
      scene={
        <NumberStory
          receipt={
            written === null ? null : written || EXAMPLE[kind === "letter" ? "letter" : "digits"]
          }
          number={seen}
          name={name}
          words={{
            receipt: t("onReceipt"),
            phone: t("onPhone"),
            staff: t("onStaff"),
            preparing: tt("preparing"),
            ready: tt("steps.press"),
          }}
        />
      }
    >
      <form noValidate onSubmit={onSubmit} className="contents">
        <h1 id={ids.question}>{t("receipt")}</h1>
        <div role="radiogroup" aria-labelledby={ids.question} className="set-ways">
          {KINDS.map((k) => (
            <Fragment key={k}>
              <Choice
                name="receipt"
                checked={kind === k}
                label={t(`kinds.${k}`)}
                hint={
                  k === "none"
                    ? t(ways ? "weGive" : "weGiveScreen")
                    : t("like", { number: EXAMPLE[k] })
                }
                picture={<Receipt number={k === "none" ? null : EXAMPLE[k]} />}
                onChoose={() => {
                  setKind(k);
                  setProblem(null);
                }}
              />
              {kind === k && k !== "none" ? field : null}
            </Fragment>
          ))}
        </div>
        <p className="m-0 text-text-secondary">{t("later")}</p>
        {problem === "failed" ? <ErrorText alert>{ts("failed")}</ErrorText> : null}
        <div className="shop-end">
          <GoButton type="submit" disabled={pending}>
            {ts("next")}
          </GoButton>
          {ways ? (
            <div className="quiet-links pt-2">
              <button type="button" className="quiet-link" onClick={() => setStep("way")}>
                {t("back")}
              </button>
            </div>
          ) : null}
        </div>
      </form>
    </ShopPage>
  );
}
