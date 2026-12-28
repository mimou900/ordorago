"use client";

// Whether receipts have an order number (docs/design/restaurant-area.html), with that number shown
// where customers and staff will see it. Asked at the restaurant, with a receipt in hand, just
// before the staff screen is connected (decision 88). It can be changed in "My restaurant".
import { parseOrderNumber, type NumberFormat } from "@ordorago/shared/number-format";
import { useTranslations } from "next-intl";
import { Fragment, useId, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/ui";
import { formatFromReceipt, NO_NUMBERS } from "@/lib/setup";
import type { Drawn } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { Choice } from "@/owner/Choice";
import { NumberStory, Receipt } from "@/owner/CounterPictures";
import { GoButton, ShopPage } from "@/owner/ShopPage";

type Kind = "digits" | "letter" | "none";
/** On the pictures until the owner has typed theirs. */
const EXAMPLE = { digits: "034", letter: "A034" };
const KINDS = ["digits", "letter", "none"] as const satisfies readonly Kind[];

export interface ReceiptAnswer {
  numberFormat: NumberFormat;
  orderQr: "auto" | "staff";
}

export function ReceiptQuestion({
  name,
  look,
  onAnswer,
}: {
  name: string;
  look: Drawn;
  /** Keeps it and goes on; when it throws, the page says so and they can try again. */
  onAnswer(answer: ReceiptAnswer): Promise<void>;
}) {
  const t = useTranslations("counterSetup");
  const ts = useTranslations("shop");
  const tt = useTranslations("testOrder");
  const ids = { number: useId(), error: useId(), question: useId() };
  const [kind, setKind] = useState<Kind>("digits");
  const [typed, setTyped] = useState({ digits: "", letter: "" });
  const [problem, setProblem] = useState<"number" | "failed" | null>(null);
  const [pending, setPending] = useState(false);

  const format = kind === "none" ? NO_NUMBERS : formatFromReceipt(typed[kind], kind);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!format) {
      setProblem("number");
      document.getElementById(ids.number)?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      await onAnswer({ numberFormat: format, orderQr: kind === "none" ? "auto" : "staff" });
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
      back={<BackButton href="/owner" label={ts("back")} />}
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
                hint={k === "none" ? t("weGive") : t("like", { number: EXAMPLE[k] })}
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
        </div>
      </form>
    </ShopPage>
  );
}
