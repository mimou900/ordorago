"use client";

// Set this tablet up for orders, in front of the restaurant's own shop (decision 62). The API returns the tablet's own key once; it is
// kept on this tablet only, and the staff queue uses it from then on. The same
// form sets up the two screens that face customers (counter and order QR).
import type { Locale } from "@ordorago/shared/locales";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import { ErrorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { Choice } from "@/owner/Choice";
import type { Drawn } from "@/owner/look";
import { ScreenPicture } from "@/owner/ScreenPictures";
import { GoButton, ShopPage } from "@/owner/ShopPage";
import { saveKey, screenPath, type DeviceMode } from "@/staff/device";

type Problem =
  "nameRequired" | "whoseMissing" | "failed" | "storage" | "notAllowed" | "stillSignedIn";

export function SetupForm({
  email,
  allowed,
  locations,
  noLook,
  locales,
  own = false,
  first,
  thenOwner = false,
}: {
  email: string;
  allowed: boolean;
  /** `orderQr`: this location can use the order QR screen (decision 56; not where they scan first). */
  locations: { id: string; name: string; look: Drawn; orderQr: boolean }[];
  /** The shop to show when there is no location to choose. */
  noLook: Drawn;
  locales: readonly Locale[];
  /** They came from their own pages, maybe on the shared tablet: ask, assume nothing. */
  own?: boolean;
  /** The location they came from. */
  first?: string | undefined;
  /** Still setting up: the next step is on their own pages. */
  thenOwner?: boolean;
}) {
  const t = useTranslations("staff.setup");
  const [branchId, setBranchId] = useState(
    (locations.find((l) => l.id === first) ?? locations[0])?.id ?? "",
  );
  const [name, setName] = useState(() => t("defaultName"));
  const [chosen, setMode] = useState<DeviceMode>("queue");
  const here = locations.find((l) => l.id === branchId);
  const orderQr = here?.orderQr ?? false;
  // Another location may not have the screen chosen a moment ago
  const mode = chosen === "order_qr" && !orderQr ? "queue" : chosen;
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  /** The owner's own device: they stay signed in. A shared tablet must not. Null: not said. */
  const [mine, setMine] = useState<boolean | null>(own ? null : false);
  /** The key is on this tablet: a second try only signs out, it adds no second tablet. */
  const keyed = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const whoseRef = useRef<HTMLFieldSetElement>(null);
  const nameError = useId();
  const whoseError = useId();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setProblem("nameRequired");
      nameRef.current?.focus();
      return;
    }
    if (mine === null) {
      setProblem("whoseMissing");
      whoseRef.current?.querySelector("input")?.focus();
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
      window.location.assign(mine && thenOwner ? "/owner" : screenPath(mode));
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
    <ShopPage
      look={here?.look ?? noLook}
      name={here?.name ?? ""}
      stage={
        <div className="shop-stage-bar">
          <span className="ms-auto">
            <LanguagePicker locales={locales} solid />
          </span>
        </div>
      }
    >
      <h1>{t("title")}</h1>
      {blocked ? (
        <ErrorText alert>{t(blocked)}</ErrorText>
      ) : (
        <form noValidate onSubmit={onSubmit} className="contents">
          <fieldset className="set-ways">
            <legend className="sr-only">{t("use")}</legend>
            {(
              [
                ["queue", t("useQueue"), t("useQueueHint")],
                ["counter", t("useCounter"), t("useCounterHint")],
                ["order_qr", t("useOrderQr"), t("useOrderQrHint")],
              ] as const
            )
              .filter(([value]) => orderQr || value !== "order_qr")
              .map(([value, label, hint]) => (
                <Choice
                  key={value}
                  name="setup-use"
                  checked={mode === value}
                  label={label}
                  hint={hint}
                  picture={<ScreenPicture of={value} />}
                  onChoose={() => setMode(value)}
                />
              ))}
          </fieldset>
          {locations.length > 1 ? (
            <label className="shop-field">
              <span>{t("location")}</span>
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="shop-field">
            <span>{t("name")}</span>
            <input
              ref={nameRef}
              value={name}
              maxLength={60}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(e) => setName(e.target.value)}
              aria-invalid={problem === "nameRequired" || undefined}
              aria-describedby={problem === "nameRequired" ? nameError : undefined}
            />
          </label>
          {problem === "nameRequired" ? (
            <ErrorText id={nameError}>{t("nameRequired")}</ErrorText>
          ) : null}
          <fieldset
            ref={whoseRef}
            className="set-ways"
            aria-describedby={problem === "whoseMissing" ? whoseError : undefined}
          >
            <legend className="mb-2.5 p-0 font-display text-[21px] font-bold">{t("whose")}</legend>
            {(
              [
                [false, t("shared"), t("sharedHint")],
                [true, t("onlyMine"), t("onlyMineHint")],
              ] as const
            ).map(([value, label, hint]) => (
              <Choice
                key={label}
                name="setup-whose"
                checked={mine === value}
                label={label}
                hint={hint}
                onChoose={() => {
                  setMine(value);
                  if (problem === "whoseMissing") setProblem(null);
                }}
              />
            ))}
          </fieldset>
          {problem === "whoseMissing" ? (
            <ErrorText id={whoseError} alert>
              {t("whoseMissing")}
            </ErrorText>
          ) : null}
          <div className="shop-end">
            {problem && problem !== "nameRequired" && problem !== "whoseMissing" ? (
              <ErrorText alert>{t(problem)}</ErrorText>
            ) : null}
            <GoButton type="submit" disabled={pending}>
              {t("start")}
            </GoButton>
          </div>
        </form>
      )}
      <p className="m-0 text-center text-[15px] text-text-secondary">
        {t("signedInAs", { email })}
      </p>
    </ShopPage>
  );
}
