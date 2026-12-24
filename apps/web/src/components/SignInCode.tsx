"use client";

// Sign-in by a 6-digit code sent by email, shared by /sign-in and the invitation page.
// Six boxes over one real field, so the phone's keyboard can offer the code from the email (autocomplete
// "one-time-code") and a pasted "123 456" or "123-456" still works. It submits by itself at
// six digits: nothing to look for, nothing to press.
import {
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_RESEND_SECONDS,
  SIGN_IN_LIMIT_WINDOW_MINUTES,
} from "@ordorago/shared/auth";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { NightButton } from "@/components/Night";
import { ErrorText } from "@/components/ui";
import { ApiError, api } from "@/lib/api";

export type SendProblem = "invalidEmail" | "rateLimited" | "generic";

/** Asks the API to email a code. Returns null when it was sent. */
export async function sendSignInCode(email: string, locale: string): Promise<SendProblem | null> {
  try {
    await api("/v1/auth/sign-in/send-code", {
      method: "POST",
      locale,
      body: { email: email.trim() },
    });
    return null;
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 0;
    return status === 429 ? "rateLimited" : status === 400 ? "invalidEmail" : "generic";
  }
}

type CodeProblem = "invalid" | "expired" | "attempts" | "rateLimited" | "sendLimited" | "generic";

const problemFor = (error: unknown): CodeProblem => {
  if (!(error instanceof ApiError)) return "generic";
  if (error.status === 429) return "rateLimited";
  if (error.code === "code_expired") return "expired";
  if (error.code === "code_attempts") return "attempts";
  if (error.code === "code_invalid") return "invalid";
  return "generic";
};

/** Keeps the digits of what was typed or pasted, up to the code's length. */
export const codeDigits = (value: string) => value.replace(/\D/g, "").slice(0, SIGN_IN_CODE_LENGTH);

/** Seconds left before another code may be asked for, counted down once a second. */
function useCountdown(from: number, restartKey: number) {
  const [left, setLeft] = useState(from);
  useEffect(() => {
    setLeft(from);
    const timer = window.setInterval(() => {
      setLeft((s) => {
        if (s <= 1) window.clearInterval(timer);
        return Math.max(0, s - 1);
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [from, restartKey]);
  return left;
}

/**
 * The code field, its errors and "Send a new code". Calls onSignedIn once the API accepted
 * the code and set the session cookie.
 */
export function CodeForm(props: {
  email: string;
  onSignedIn: () => void;
  /** Under the boxes: where the code went. */
  sentTo?: ReactNode;
  /** Said once a new code may be asked for: where else to look. */
  hint?: ReactNode;
  /** Next to "Send a new code": the way back. */
  back?: ReactNode;
}) {
  const t = useTranslations("checkEmail");
  const locale = useLocale();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<CodeProblem | null>(null);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [resent, setResent] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const waitLeft = useCountdown(SIGN_IN_CODE_RESEND_SECONDS, sentCount);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastTried = useRef<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  // A used-up code cannot be fixed by typing: the field waits for a new one
  const needsNewCode = problem === "expired" || problem === "attempts";

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function check(value: string) {
    if (lastTried.current === value) return;
    lastTried.current = value;
    setChecking(true);
    setProblem(null);
    setResent(false);
    try {
      await api("/v1/auth/sign-in/verify-code", {
        method: "POST",
        locale,
        body: { email: props.email, code: value },
      });
      props.onSignedIn();
    } catch (error) {
      const next = problemFor(error);
      setProblem(next);
      setChecking(false);
      if (next === "invalid") {
        // Start again on a clean field
        setCode("");
        lastTried.current = null;
        inputRef.current?.focus();
      } else if (next === "generic" || next === "rateLimited") {
        // The same code may be tried again
        lastTried.current = null;
      }
    }
  }

  function onChange(value: string) {
    const digits = codeDigits(value);
    setCode(digits);
    if (problem === "invalid" || problem === "generic") setProblem(null);
    if (digits.length === SIGN_IN_CODE_LENGTH && !needsNewCode) void check(digits);
  }

  async function resend() {
    setSending(true);
    setResent(false);
    const sendProblem = await sendSignInCode(props.email, locale);
    setSending(false);
    if (sendProblem) {
      // The address was accepted a moment ago, so a 400 here is not about its spelling
      setProblem(sendProblem === "rateLimited" ? "sendLimited" : "generic");
      return;
    }
    setProblem(null);
    setCode("");
    lastTried.current = null;
    setResent(true);
    setSentCount((n) => n + 1);
    inputRef.current?.focus();
  }

  const problemText = problem && t(`errors.${problem}`, { minutes: SIGN_IN_LIMIT_WINDOW_MINUTES });
  const canResend = (waitLeft === 0 || needsNewCode) && !sending && !checking;

  return (
    <form
      noValidate
      className="flex flex-col gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (checking || needsNewCode) return;
        if (code.length === SIGN_IN_CODE_LENGTH) {
          lastTried.current = null;
          void check(code);
        } else inputRef.current?.focus();
      }}
    >
      <label htmlFor={inputId} className="sr-only">
        {t("codeLabel")}
      </label>
      <div className="digits" dir="ltr">
        <input
          ref={inputRef}
          id={inputId}
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          value={code}
          disabled={needsNewCode}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={problem === "invalid" || needsNewCode || undefined}
          aria-describedby={problem ? errorId : undefined}
        />
        {Array.from({ length: SIGN_IN_CODE_LENGTH }, (_, i) => (
          <b
            key={i}
            aria-hidden="true"
            data-filled={code[i] ? "" : undefined}
            data-now={i === Math.min(code.length, SIGN_IN_CODE_LENGTH - 1) ? "" : undefined}
          >
            {code[i]}
          </b>
        ))}
      </div>
      {props.sentTo}
      {problemText ? (
        <ErrorText id={errorId} alert>
          {problemText}
        </ErrorText>
      ) : null}
      <NightButton type="submit" aria-disabled={checking || needsNewCode || undefined}>
        {checking ? t("checking") : t("next")}
      </NightButton>
      <div className="quiet-links">
        <button
          type="button"
          className="quiet-link"
          onClick={() => void resend()}
          disabled={!canResend}
        >
          {canResend || needsNewCode ? t("resend") : t("resendIn", { seconds: waitLeft })}
        </button>
        {props.back}
      </div>
      <p role="status" className="m-0 text-[15px] text-text-secondary empty:hidden">
        {resent ? t("resent") : waitLeft === 0 && !problem ? props.hint : ""}
      </p>
    </form>
  );
}
