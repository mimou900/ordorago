"use client";

// Sign in, then "check your email" in the same page: the address never goes into a URL
// (no personal data in links, history or logs).
import { MAGIC_LINK_TTL_MINUTES } from "@ordorago/shared/auth";
import type { Locale } from "@ordorago/shared/locales";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import {
  ErrorText,
  Heading,
  PrimaryButton,
  Screen,
  SecondaryButton,
  inputClass,
  labelClass,
} from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { ApiError, api } from "@/lib/api";

type Problem = "invalidEmail" | "rateLimited" | "generic" | null;

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

export function SignInFlow({
  locales,
  start = false,
}: {
  locales: readonly Locale[];
  /** Came from the website's "Start free": the same magic link, told as creating an account. */
  start?: boolean;
}) {
  const t = useTranslations("signIn");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [pending, setPending] = useState(false);
  const [resent, setResent] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  async function send(address: string): Promise<boolean> {
    setPending(true);
    setProblem(null);
    try {
      await api("/v1/auth/sign-in/magic-link", {
        method: "POST",
        locale,
        body: { email: address.trim(), callbackURL: `${window.location.origin}/owner` },
      });
      return true;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setProblem(status === 429 ? "rateLimited" : status === 400 ? "invalidEmail" : "generic");
      return false;
    } finally {
      setPending(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!looksLikeEmail(email)) {
      setProblem("invalidEmail");
      inputRef.current?.focus();
      return;
    }
    if (await send(email)) setSentTo(email.trim());
  }

  const problemText = problem && t(`errors.${problem}`, { minutes: MAGIC_LINK_TTL_MINUTES });

  if (sentTo) {
    return (
      <CheckEmail
        email={sentTo}
        pending={pending}
        resent={resent}
        problem={problemText}
        onChange={() => {
          setSentTo(null);
          setResent(false);
          setProblem(null);
        }}
        onResend={async () => setResent(await send(sentTo))}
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

function CheckEmail(props: {
  email: string;
  pending: boolean;
  resent: boolean;
  problem: string | null;
  onChange: () => void;
  onResend: () => void;
}) {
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
      foot={
        <>
          <p role="status" className="m-0 min-h-5 text-center text-sm text-text-secondary">
            {props.resent ? t("resent") : ""}
          </p>
          {props.problem ? <ErrorText alert>{props.problem}</ErrorText> : null}
          <SecondaryButton type="button" onClick={props.onResend} disabled={props.pending}>
            {t("resend")}
          </SecondaryButton>
        </>
      }
    >
      <div
        aria-hidden="true"
        className="grid size-[72px] place-items-center rounded-full bg-surface"
      >
        <svg
          width="34"
          height="34"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="m4 7 8 6 8-6" />
        </svg>
      </div>
      <Heading
        title={<span aria-live="polite">{t("title")}</span>}
        lede={t.rich("lede", {
          email: props.email,
          minutes: MAGIC_LINK_TTL_MINUTES,
          strong: (chunks) => (
            <strong className="font-semibold text-pearl [overflow-wrap:anywhere]">{chunks}</strong>
          ),
        })}
      />
      <p className="m-0 text-[13.5px] text-text-tertiary">{t("deviceHint")}</p>
    </Screen>
  );
}
