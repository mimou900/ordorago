"use client";

// Sign in, then "enter the code" in the same page: the address never goes into a URL
// (no personal data in links, history or logs).
import { SIGN_IN_LIMIT_WINDOW_MINUTES } from "@ordorago/shared/auth";
import type { Locale } from "@ordorago/shared/locales";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import { CodeForm, sendSignInCode, type SendProblem } from "@/components/SignInCode";
import { ErrorText, Heading, PrimaryButton, Screen, inputClass, labelClass } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

/** Where a signed-in owner lands. */
const AFTER_SIGN_IN = "/owner";

export function SignInFlow({
  locales,
  start = false,
}: {
  locales: readonly Locale[];
  /** Came from the website's "Start free": the same code, told as creating an account. */
  start?: boolean;
}) {
  const t = useTranslations("signIn");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [problem, setProblem] = useState<SendProblem | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!looksLikeEmail(email)) {
      setProblem("invalidEmail");
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    const sendProblem = await sendSignInCode(email, locale);
    setPending(false);
    if (sendProblem) setProblem(sendProblem);
    else setSentTo(email.trim());
  }

  const problemText = problem && t(`errors.${problem}`, { minutes: SIGN_IN_LIMIT_WINDOW_MINUTES });

  if (sentTo) {
    return (
      <EnterCode
        email={sentTo}
        onChange={() => {
          setSentTo(null);
          setProblem(null);
        }}
      />
    );
  }

  return (
    <Screen
      top={
        <>
          <Wordmark label={tc("logo")} />
          {locales.length > 1 ? <LanguagePicker locales={locales} /> : null}
        </>
      }
      foot={<p className="m-0 text-[13.5px] text-text-tertiary">{t("newHere")}</p>}
    >
      <Heading
        title={start ? t("startTitle") : t("title")}
        lede={start ? t("startLede") : t("lede")}
      />
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className={labelClass}>
            {t("emailLabel")}
          </label>
          <input
            ref={inputRef}
            id="email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder={t("emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={problem === "invalidEmail" || undefined}
            aria-describedby={problem ? errorId : undefined}
            className={inputClass}
          />
          {problem === "invalidEmail" ? <ErrorText id={errorId}>{problemText}</ErrorText> : null}
        </div>
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? t("sending") : t("submit")}
        </PrimaryButton>
        {problem && problem !== "invalidEmail" ? (
          <ErrorText id={errorId} alert>
            {problemText}
          </ErrorText>
        ) : null}
      </form>
    </Screen>
  );
}

function EnterCode(props: { email: string; onChange: () => void }) {
  const t = useTranslations("checkEmail");
  const titles = useTranslations("titles");
  // A different step deserves its own tab title (WCAG 2.4.2), even within one page
  useEffect(() => {
    const previous = document.title;
    document.title = `${titles("checkEmail")} · ORDORAGO`;
    return () => {
      document.title = previous;
    };
  }, [titles]);
  return (
    <Screen
      top={
        <button
          type="button"
          onClick={props.onChange}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[15px] font-medium text-text-secondary"
        >
          <span aria-hidden="true" className="rtl:-scale-x-100">
            ←
          </span>
          {t("change")}
        </button>
      }
    >
      <Heading
        title={<span aria-live="polite">{t("title")}</span>}
        lede={t.rich("lede", {
          email: props.email,
          strong: (chunks) => (
            <strong className="font-semibold text-pearl [overflow-wrap:anywhere]">{chunks}</strong>
          ),
        })}
      />
      <CodeForm
        email={props.email}
        onSignedIn={() => window.location.assign(AFTER_SIGN_IN)}
        hint={<p className="m-0 text-[13.5px] text-text-tertiary">{t("deviceHint")}</p>}
      />
    </Screen>
  );
}
