"use client";

// Frame S5: set this tablet up for orders. The API returns the tablet's own key once; it is
// kept on this tablet only, and the staff queue uses it from then on. The same
// form sets up the two screens that face customers (counter and order QR).
import type { Locale } from "@ordorago/shared/locales";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent } from "react";
import { ErrorText, Hint } from "@/components/ui";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Wordmark } from "@/components/Wordmark";
import { api, ApiError } from "@/lib/api";
import { saveKey, screenPath, type DeviceMode } from "@/staff/device";
import { primaryButton } from "../parts";

const field =
  "h-16 w-full rounded-input border-2 border-solid border-control-border bg-surface px-[18px] text-lg font-medium text-pearl aria-invalid:border-coral-text";

type Problem = "nameRequired" | "failed" | "storage" | "notAllowed" | "stillSignedIn";

export function SetupForm({
  email,
  allowed,
  locations,
  locales,
  orderQr,
}: {
  email: string;
  allowed: boolean;
  locations: { id: string; name: string }[];
  locales: readonly Locale[];
  /** Whether the server knows the order QR screen (decision 56). */
  orderQr: boolean;
}) {
  const t = useTranslations("staff.setup");
  const tc = useTranslations("common");
  const [branchId, setBranchId] = useState(locations[0]?.id ?? "");
  const [name, setName] = useState(() => t("defaultName"));
  const [mode, setMode] = useState<DeviceMode>("queue");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  /** The owner's own device: they stay signed in. A shared tablet must not. */
  const [mine, setMine] = useState(false);
  /** The key is on this tablet: a second try only signs out, it adds no second tablet. */
  const keyed = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const ids = { nameHint: useId(), nameError: useId(), formError: useId() };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setProblem("nameRequired");
      nameRef.current?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      if (!keyed.current) {
        const { key } = await api<{ key: string }>("/v1/devices", {
          method: "POST",
          body: { branchId, name: name.trim(), mode },
        });
        if (!saveKey(key)) {
          setProblem("storage");
          setPending(false);
          return;
        }
        keyed.current = true;
      }
      // Whoever stands at the counter must not find the owner's account open
      if (!mine) await api("/v1/auth/sign-out", { method: "POST", body: {} });
      // A full load: the screen starts fresh with the device's key
      window.location.assign(screenPath(mode));
    } catch (e) {
      setProblem(
        keyed.current
          ? "stillSignedIn"
          : e instanceof ApiError && e.status === 403
            ? "notAllowed"
            : "failed",
      );
      setPending(false);
    }
  }

  const blocked = !allowed ? "notAllowed" : locations.length === 0 ? "noLocations" : null;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-solid border-divider ps-6 pe-3">
        <Wordmark label={tc("logo")} />
        <div className="flex items-center gap-2">
          <span className="text-[15px] text-text-secondary">{t("signedInAs", { email })}</span>
          <LanguagePicker locales={locales} tall />
        </div>
      </header>
      <main
        id="main"
        className="mx-auto grid w-full max-w-[1180px] gap-12 px-6 py-12 md:grid-cols-2 md:px-16"
      >
        <div>
          <h1 className="m-0 mb-3 font-display text-[40px] leading-[1.08] font-bold">
            {t("title")}
          </h1>
          <p className="m-0 text-lg text-text-secondary">{t("lede")}</p>
          <ul className="mt-6 mb-0 flex flex-col gap-1 ps-5 text-[15px] text-text-secondary">
            <li>{t("pointActions")}</li>
            <li>{t("pointCancel")}</li>
          </ul>
        </div>
        {blocked ? (
          <ErrorText alert>{t(blocked)}</ErrorText>
        ) : (
          <form noValidate onSubmit={onSubmit} className="flex flex-col gap-[22px]">
            <div className="flex flex-col gap-2">
              <label htmlFor="setup-location" className="text-base font-semibold">
                {t("location")}
              </label>
              <select
                id="setup-location"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className={field}
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
              <legend className="mb-2 text-base font-semibold">{t("use")}</legend>
              {(
                [
                  ["queue", t("useQueue"), t("useQueueHint")],
                  ["counter", t("useCounter"), t("useCounterHint")],
                  ["order_qr", t("useOrderQr"), t("useOrderQrHint")],
                ] as const
              )
                .filter(([value]) => orderQr || value !== "order_qr")
                .map(([value, label, hint]) => (
                  <label
                    key={value}
                    className="flex cursor-pointer items-start gap-3.5 rounded-card border-2 border-solid border-control-border p-[18px] has-[:checked]:border-pearl has-[:checked]:bg-surface"
                  >
                    <input
                      type="radio"
                      name="setup-use"
                      value={value}
                      checked={mode === value}
                      onChange={() => setMode(value)}
                      className="m-0 mt-0.5 size-6 accent-pearl"
                    />
                    <span>
                      <b className="block text-lg font-semibold">{label}</b>
                      <span className="text-[15px] text-text-secondary">{hint}</span>
                    </span>
                  </label>
                ))}
            </fieldset>
            <div className="flex flex-col gap-2">
              <label htmlFor="setup-name" className="text-base font-semibold">
                {t("name")}
              </label>
              <input
                ref={nameRef}
                id="setup-name"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={problem === "nameRequired" || undefined}
                aria-describedby={
                  problem === "nameRequired" ? `${ids.nameError} ${ids.nameHint}` : ids.nameHint
                }
                className={field}
              />
              {problem === "nameRequired" ? (
                <ErrorText id={ids.nameError}>{t("nameRequired")}</ErrorText>
              ) : null}
              <Hint id={ids.nameHint}>{t("nameHint")}</Hint>
            </div>
            <label className="flex min-h-16 cursor-pointer items-center gap-3.5 text-[17px] font-medium">
              <input
                type="checkbox"
                checked={mine}
                onChange={(e) => setMine(e.target.checked)}
                className="m-0 size-6 shrink-0 accent-pearl"
              />
              {t("mine")}
            </label>
            {problem && problem !== "nameRequired" ? (
              <ErrorText id={ids.formError} alert>
                {t(problem)}
              </ErrorText>
            ) : null}
            <button type="submit" className={`${primaryButton} w-full`} disabled={pending}>
              {t("start")}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
