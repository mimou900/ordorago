"use client";

// Sign in, then "enter the code" in the same page: the address never goes into a URL
// (no personal data in links, history or logs).
import { SIGN_IN_LIMIT_WINDOW_MINUTES } from "@ordorago/shared/auth";
import type { Locale } from "@ordorago/shared/locales";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import { CodeForm, sendSignInCode, type SendProblem } from "@/components/SignInCode";
import { NightButton, NightPage } from "@/components/Night";
import { ErrorText } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { PRICES } from "@ordorago/shared/plan";

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

/** Kept on this device for the one reload that changes the language, then removed. */
const KEPT = "ordorago:sign-in";
interface Kept {
  email: string;
  sentTo: string | null;
}
function takeKept(): Kept | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as Kept | null;
    sessionStorage.removeItem(KEPT);
    return kept;
  } catch {
    return null;
  }
}

export function SignInFlow({
  locales,
  start = false,
  tablet = false,
}: {
  locales: readonly Locale[];
  /** Came from the website's "Start free": the same code, told as creating an account. */
  start?: boolean;
  /** Setting up a tablet: back to its setup, which signs out again. */
  tablet?: boolean;
}) {
  const t = useTranslations("signIn");
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [problem, setProblem] = useState<SendProblem | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  // After the first paint, so the server's page and the browser's first one agree
  useEffect(() => {
    const kept = takeKept();
    if (!kept) return;
    setEmail(kept.email);
    setSentTo(kept.sentTo);
  }, []);
  const top = (
    <Top
      locales={locales}
      beforeReload={() => {
        try {
          sessionStorage.setItem(KEPT, JSON.stringify({ email, sentTo }));
        } catch {
          // Private browsing without storage: the address is typed again
        }
      }}
    />
  );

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
        next={tablet ? "/staff/setup" : "/owner"}
        top={top}
        onChange={() => {
          setSentTo(null);
          setProblem(null);
        }}
      />
    );
  }

  return (
    <NightPage top={top}>
      <h1>{t("title")}</h1>
      {/* post: pressed before the script is ready, the address still stays out of the URL */}
      <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-3.5">
        <label className="night-field">
          <span>{t("emailLabel")}</span>
          <input
            ref={inputRef}
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            dir="auto"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={problem === "invalidEmail" || undefined}
            aria-describedby={problem ? errorId : undefined}
          />
        </label>
        {problem ? (
          <ErrorText id={errorId} alert={problem !== "invalidEmail"}>
            {problemText}
          </ErrorText>
        ) : null}
        <NightButton type="submit" disabled={pending}>
          {pending ? t("sending") : start ? t("startSubmit") : t("submit")}
        </NightButton>
      </form>
      {start ? (
        // The website's own page and prices; its address moves there by itself (lib/origins.ts)
        <a href={`/${locale}#pricing`} className="quiet-link night-plans">
          {t("plans", { price: PRICES.pro["two-years"] })}
        </a>
      ) : null}
    </NightPage>
  );
}

function Top(props: { locales: readonly Locale[]; beforeReload: () => void }) {
  const t = useTranslations("common");
  return (
    <>
      <Wordmark label={t("logo")} />
      {props.locales.length > 1 ? <LanguagePicker {...props} solid /> : null}
    </>
  );
}

function EnterCode(props: { email: string; next: string; top: ReactNode; onChange: () => void }) {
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
    <NightPage top={props.top}>
      <h1 aria-live="polite">{t("title")}</h1>
      <CodeForm
        email={props.email}
        onSignedIn={() => window.location.assign(props.next)}
        sentTo={
          <div>
            <p className="night-text">
              {t.rich("lede", {
                email: props.email,
                strong: (chunks) => <bdi>{chunks}</bdi>,
              })}
            </p>
            <button type="button" className="quiet-link px-0" onClick={props.onChange}>
              {t("change")}
            </button>
          </div>
        }
      />
    </NightPage>
  );
}
