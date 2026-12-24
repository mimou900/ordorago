"use client";

// A new tablet types the 6 digits its owner sees, and becomes one of the restaurant's screens.
// Scanning the owner's QR code brings them after "#", which never reaches a server's logs.
// Someone still presses Next: a link alone must never join a device to a restaurant.
import type { Locale } from "@ordorago/shared/locales";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CODE_LENGTH, Digits } from "@/components/Digits";
import { LanguagePicker } from "@/components/LanguagePicker";
import { NightButton, NightPage } from "@/components/Night";
import { ErrorText } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { api, ApiError } from "@/lib/api";
import { saveKey, screenPath, type DeviceMode } from "@/staff/device";

type Problem = "unknown" | "tooMany" | "storage" | "failed";

export function TabletCode({ locales }: { locales: readonly Locale[] }) {
  const t = useTranslations("tablet");
  const tc = useTranslations("common");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [checking, setChecking] = useState(false);
  /** What the QR code brought: the digits, and a secret that belongs to them. */
  const scanned = useRef<{ code: string; secret: string } | null>(null);
  const busy = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const errorId = useId();

  const connect = useCallback(async (digits: string) => {
    if (busy.current) return;
    busy.current = true;
    setChecking(true);
    setProblem(null);
    try {
      const { key, mode } = await api<{ key: string; mode: DeviceMode }>(
        "/v1/public/tablet-codes/use",
        {
          method: "POST",
          body: scanned.current?.code === digits ? scanned.current : { code: digits },
        },
      );
      if (saveKey(key)) {
        // A full load: the screen starts fresh with the device's key
        window.location.assign(screenPath(mode));
        return;
      }
      setProblem("storage");
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      setProblem(status === 404 ? "unknown" : status === 429 ? "tooMany" : "failed");
      if (status === 404) setCode("");
      field.current?.focus();
    }
    busy.current = false;
    setChecking(false);
  }, []);

  useEffect(() => {
    const [, digits, secret] = /^#(\d{6})\.([\w-]{16})$/.exec(window.location.hash) ?? [];
    if (!digits || !secret) return;
    window.history.replaceState(null, "", window.location.pathname);
    scanned.current = { code: digits, secret };
    setCode(digits);
  }, []);

  return (
    <NightPage
      wide
      top={
        <>
          <Wordmark label={tc("logo")} />
          <LanguagePicker locales={locales} solid />
        </>
      }
    >
      <h1>{t("title")}</h1>
      <form
        method="post"
        noValidate
        className="tablet-code"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.length === CODE_LENGTH) void connect(code);
          else field.current?.focus();
        }}
      >
        <Digits
          inputRef={field}
          value={code}
          aria-label={t("title")}
          autoComplete="off"
          autoFocus
          aria-invalid={problem === "unknown" || undefined}
          aria-describedby={problem ? errorId : undefined}
          onDigits={(digits) => {
            setCode(digits);
            if (digits) setProblem(null);
            if (digits.length === CODE_LENGTH && digits !== code) void connect(digits);
          }}
        />
        {problem ? (
          <ErrorText id={errorId} alert>
            {t(problem)}
          </ErrorText>
        ) : null}
        {/* Typed digits connect by themselves; this is for a scanned code, and to try again */}
        {code.length === CODE_LENGTH ? (
          <NightButton type="submit" aria-disabled={checking || undefined}>
            {checking ? t("checking") : t("next")}
          </NightButton>
        ) : null}
      </form>
      <div className="quiet-links pt-2">
        <a href="/staff/setup" className="quiet-link">
          {t("signIn")}
        </a>
      </div>
    </NightPage>
  );
}
