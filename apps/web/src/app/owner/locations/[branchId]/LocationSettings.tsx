"use client";

// Frames O1 and O2 (docs/design/owner-settings.html): one location's settings in four
// sections with one Save, then its tablets and screens (Sign out, no dialog), its staff PINs
// and its printable QR stand. Errors show under the field in words; nothing animates.
import type { Locale } from "@ordorago/shared/locales";
import { LINK_KINDS, normalizeLink, type LinkError, type LinkKind } from "@ordorago/shared/links";
import { numberFormatSchema } from "@ordorago/shared/schemas";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { ErrorText, Hint, PrimaryButton, Screen, inputClass, labelClass } from "@/components/ui";
import { NATIVE_NAMES } from "@/i18n/locales";
import { api } from "@/lib/api";
import type { Branch } from "@/lib/server-api";
import { Managers } from "./Managers";

type Format = Branch["settings"]["numberFormat"];
type Problem = "nameRequired" | "pickupRequired" | "range" | "prefix" | "hours" | "failed";

interface Device {
  id: string;
  name: string;
  mode: "queue" | "counter" | "order_qr";
  lastSeenAt: string | null;
}

const smallInput =
  "h-12 w-full rounded-input border-[1.5px] border-solid border-control-border bg-surface px-4 text-base font-medium text-pearl aria-invalid:border-coral-text";
const textButton =
  "min-h-11 cursor-pointer rounded-pill border-0 bg-transparent px-3 text-sm font-medium text-text-secondary underline underline-offset-3";
const rowButton =
  "min-h-12 flex-none cursor-pointer rounded-pill border-[1.5px] border-solid border-control-border bg-transparent px-4 text-[15px] font-semibold text-pearl";

/** "Customers type" example: 34 in this format, or its smallest number when 34 isn't in it. */
function example(format: Format): string {
  if (format.kind === "prefix") {
    const digits = Math.max(1, Math.min(6, format.digits || 1));
    return `${format.prefix.toUpperCase()}${"34".padStart(digits, "0").slice(-digits)}`;
  }
  const width = String(format.max).length;
  const n = 34 >= format.min && 34 <= format.max ? 34 : format.min;
  return String(n).padStart(width, "0");
}

export function LocationSettings({
  branch,
  allowed,
  locales,
  lookOf = null,
}: {
  branch: Branch & { timezone: string };
  allowed: boolean;
  locales: readonly Locale[];
  /** The restaurant whose look may be changed from here. */
  lookOf?: string | null;
}) {
  const t = useTranslations("settings");
  const tc = useTranslations("counterSetup");
  const ts = useTranslations("shop");
  const locale = useLocale();
  const [name, setName] = useState(branch.name);
  const [pickup, setPickup] = useState(branch.pickupText);
  const [languages, setLanguages] = useState<string[]>(
    branch.settings.languages.filter((l) => (locales as readonly string[]).includes(l)),
  );
  const [main, setMain] = useState(branch.defaultLocale);
  const [orderQr, setOrderQr] = useState(branch.settings.orderQr);
  const [counter, setCounter] = useState(branch.settings.counter);
  const [format, setFormat] = useState<Format>(branch.settings.numberFormat);
  const [range, setRange] = useState(() =>
    branch.settings.numberFormat.kind === "range"
      ? {
          min: String(branch.settings.numberFormat.min),
          max: String(branch.settings.numberFormat.max),
        }
      : { min: "1", max: "999" },
  );
  const [prefix, setPrefix] = useState(() =>
    branch.settings.numberFormat.kind === "prefix"
      ? {
          letter: branch.settings.numberFormat.prefix,
          digits: String(branch.settings.numberFormat.digits),
        }
      : { letter: "A", digits: "3" },
  );
  const [hours, setHours] = useState(
    String((branch.settings as { autoCloseHours?: number }).autoCloseHours ?? 4),
  );
  const [links, setLinks] = useState<Record<LinkKind, string>>(() => ({
    review: branch.links?.review ?? "",
    instagram: branch.links?.instagram ?? "",
    facebook: branch.links?.facebook ?? "",
    tiktok: branch.links?.tiktok ?? "",
    website: branch.links?.website ?? "",
  }));
  const [linkErrors, setLinkErrors] = useState<Partial<Record<LinkKind, LinkError>>>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const ids = {
    name: useId(),
    pickup: useId(),
    pickupHint: useId(),
    numbersError: useId(),
    hoursHint: useId(),
    hoursError: useId(),
  };

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3_000);
    return () => clearTimeout(timer);
  }, [saved]);

  const kind = format.kind;
  const chosen: Format =
    kind === "range"
      ? { kind: "range", min: Number(range.min), max: Number(range.max) }
      : { kind: "prefix", prefix: prefix.letter, digits: Number(prefix.digits) };
  const parsedFormat = numberFormatSchema.safeParse(chosen);
  const available = locales.filter((l) => !languages.includes(l));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    const h = Number(hours);
    const next: Problem | null = !name.trim()
      ? "nameRequired"
      : !pickup.trim()
        ? "pickupRequired"
        : !parsedFormat.success
          ? kind === "range"
            ? "range"
            : "prefix"
          : !Number.isInteger(h) || h < 1 || h > 24
            ? "hours"
            : null;
    // The same checks the API makes, so each mistake shows under its own field
    const checked: Partial<Record<LinkKind, string | null>> = {};
    const errors: Partial<Record<LinkKind, LinkError>> = {};
    for (const k of LINK_KINDS) {
      const r = normalizeLink(k, links[k]);
      if (r.ok) checked[k] = r.url;
      else errors[k] = r.error;
    }
    setLinkErrors(errors);
    setProblem(next);
    const firstBadLink = LINK_KINDS.find((k) => errors[k]);
    if (!next && firstBadLink) document.getElementById(`link-${firstBadLink}`)?.focus();
    if (next || firstBadLink || !parsedFormat.success) return;
    setPending(true);
    try {
      await api(`/v1/branches/${branch.id}`, {
        method: "PATCH",
        body: {
          name: name.trim(),
          pickupText: pickup.trim(),
          defaultLocale: main,
          settings: {
            languages,
            numberFormat: parsedFormat.data,
            autoCloseHours: h,
            ...(orderQr ? { orderQr } : {}),
            ...(counter ? { counter } : {}),
          },
          links: checked,
        },
      });
      // Show the tidied addresses (https:// added) as they were saved
      setLinks({
        review: checked.review ?? "",
        instagram: checked.instagram ?? "",
        facebook: checked.facebook ?? "",
        tiktok: checked.tiktok ?? "",
        website: checked.website ?? "",
      });
      setSaved(true);
    } catch {
      setProblem("failed");
    } finally {
      setPending(false);
    }
  }

  const back = (
    <a
      href="/owner"
      className="-ms-2 inline-flex min-h-11 items-center gap-1.5 rounded-pill px-2 text-[15px] font-semibold text-pearl no-underline"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="rtl:-scale-x-100"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
      {t("back")}
    </a>
  );

  return (
    <Screen top={back}>
      <div>
        <h1 className="m-0 font-display text-[34px] leading-[1.08] font-bold tracking-[-0.01em] [overflow-wrap:anywhere]">
          {branch.name}
        </h1>
        {allowed ? (
          <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{t("lede")}</p>
        ) : null}
        {lookOf ? (
          <a
            href={`/owner/look?restaurant=${lookOf}`}
            className="mt-3 inline-flex min-h-11 items-center font-semibold text-pearl underline underline-offset-4"
          >
            {ts("changeLook")}
          </a>
        ) : null}
      </div>
      {!allowed ? (
        <ErrorText alert>{t("notAllowed")}</ErrorText>
      ) : (
        <>
          <form noValidate onSubmit={onSubmit} className="flex flex-col">
            <Section title={t("details")}>
              <div className="flex flex-col gap-2">
                <label htmlFor={ids.name} className={labelClass}>
                  {t("name")}
                </label>
                <input
                  id={ids.name}
                  value={name}
                  maxLength={120}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={problem === "nameRequired" || undefined}
                  className={inputClass}
                />
                {problem === "nameRequired" ? (
                  <ErrorText>{t("errors.nameRequired")}</ErrorText>
                ) : null}
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor={ids.pickup} className={labelClass}>
                  {t("pickup")}
                </label>
                <input
                  id={ids.pickup}
                  value={pickup}
                  maxLength={200}
                  onChange={(e) => setPickup(e.target.value)}
                  aria-invalid={problem === "pickupRequired" || undefined}
                  aria-describedby={ids.pickupHint}
                  className={inputClass}
                />
                {problem === "pickupRequired" ? (
                  <ErrorText>{t("errors.pickupRequired")}</ErrorText>
                ) : null}
                <Hint id={ids.pickupHint}>{t("pickupHint")}</Hint>
              </div>
            </Section>

            <Section title={t("languages")} lede={t("languagesLede")}>
              <ul className="m-0 list-none overflow-hidden rounded-card border-[1.5px] border-solid border-border p-0">
                {languages.map((l) => {
                  const language = NATIVE_NAMES[l as Locale] ?? l;
                  return (
                    <li
                      key={l}
                      lang={l}
                      className="flex min-h-14 items-center justify-between gap-3 border-t border-solid border-divider ps-[18px] pe-2 first:border-t-0"
                    >
                      <span>
                        <span className="font-semibold">{language}</span>
                        {l === main ? (
                          <span
                            lang={locale}
                            className="ms-2 text-[13px] font-medium text-text-tertiary"
                          >
                            {t("main")}
                          </span>
                        ) : null}
                      </span>
                      {l !== main ? (
                        <span className="flex" lang={locale}>
                          <button
                            type="button"
                            className={textButton}
                            aria-label={t("makeMain", { language })}
                            onClick={() => setMain(l as Branch["defaultLocale"])}
                          >
                            {t("makeMainShort")}
                          </button>
                          <button
                            type="button"
                            className={textButton}
                            aria-label={t("remove", { language })}
                            onClick={() => setLanguages((list) => list.filter((x) => x !== l))}
                          >
                            {t("removeShort")}
                          </button>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {available.length > 0 ? (
                <select
                  aria-label={t("add")}
                  value=""
                  onChange={(e) => {
                    const l = e.target.value;
                    if (l) setLanguages((list) => [...list, l]);
                  }}
                  className={smallInput}
                >
                  <option value="">{t("addPlaceholder")}</option>
                  {available.map((l) => (
                    <option key={l} value={l} lang={l}>
                      {NATIVE_NAMES[l]}
                    </option>
                  ))}
                </select>
              ) : (
                <Hint>{t("allOffered")}</Hint>
              )}
            </Section>

            <Section title={t("numbers")} lede={t("numbersLede")}>
              <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
                <legend className="sr-only">{t("numbers")}</legend>
                <Choice
                  name="number-format"
                  checked={kind === "range"}
                  label={t("range")}
                  hint={t("rangeHint")}
                  onChoose={() => setFormat({ kind: "range", min: 1, max: 999 })}
                >
                  <div className="mt-3 grid grid-cols-2 gap-2.5">
                    <NumberField
                      label={t("from")}
                      value={range.min}
                      invalid={problem === "range"}
                      describedBy={problem === "range" ? ids.numbersError : undefined}
                      onChange={(v) => setRange((r) => ({ ...r, min: v }))}
                    />
                    <NumberField
                      label={t("to")}
                      value={range.max}
                      invalid={problem === "range"}
                      describedBy={problem === "range" ? ids.numbersError : undefined}
                      onChange={(v) => setRange((r) => ({ ...r, max: v }))}
                    />
                  </div>
                </Choice>
                <Choice
                  name="number-format"
                  checked={kind === "prefix"}
                  label={t("prefix")}
                  hint={t("prefixHint")}
                  onChoose={() => setFormat({ kind: "prefix", prefix: "A", digits: 3 })}
                >
                  <div className="mt-3 grid grid-cols-2 gap-2.5">
                    <NumberField
                      label={t("letter")}
                      value={prefix.letter}
                      text
                      invalid={problem === "prefix"}
                      describedBy={problem === "prefix" ? ids.numbersError : undefined}
                      onChange={(v) => setPrefix((p) => ({ ...p, letter: v.slice(0, 3) }))}
                    />
                    <NumberField
                      label={t("digits")}
                      value={prefix.digits}
                      invalid={problem === "prefix"}
                      describedBy={problem === "prefix" ? ids.numbersError : undefined}
                      onChange={(v) => setPrefix((p) => ({ ...p, digits: v }))}
                    />
                  </div>
                </Choice>
              </fieldset>
              {problem === "range" || problem === "prefix" ? (
                <ErrorText id={ids.numbersError}>{t(`errors.${problem}`)}</ErrorText>
              ) : null}
              {parsedFormat.success ? (
                <div className="flex items-baseline justify-between gap-3 rounded-input bg-surface px-[18px] py-3.5">
                  <small className="text-[13px] text-text-tertiary">{t("preview")}</small>
                  <b className="font-display text-[32px] leading-none tracking-[0.04em]">
                    {example(parsedFormat.data)}
                  </b>
                </div>
              ) : null}
            </Section>

            {counter ? (
              <Section title={tc("busy")}>
                <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
                  <legend className="sr-only">{tc("busy")}</legend>
                  {(["one", "two", "tickets"] as const).map((way) => (
                    <Choice
                      key={way}
                      name="counter"
                      checked={counter === way}
                      label={tc(`${way}.what`)}
                      hint={tc(`${way}.when`)}
                      onChoose={() => setCounter(way)}
                    />
                  ))}
                </fieldset>
              </Section>
            ) : null}

            {orderQr ? (
              <Section title={t("orderQr")} lede={t("orderQrLede")}>
                <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
                  <legend className="sr-only">{t("orderQr")}</legend>
                  <Choice
                    name="order-qr"
                    checked={orderQr === "staff"}
                    label={t("orderQrStaff")}
                    hint={t("orderQrStaffHint")}
                    badge={t("recommended")}
                    onChoose={() => setOrderQr("staff")}
                  />
                  <Choice
                    name="order-qr"
                    checked={orderQr === "auto"}
                    label={t("orderQrAuto")}
                    hint={t("orderQrAutoHint")}
                    onChoose={() => setOrderQr("auto")}
                  />
                </fieldset>
                <Hint>{t("orderQrDevices")}</Hint>
              </Section>
            ) : null}

            <Section title={t("closing")}>
              <div className="flex flex-col gap-2">
                <label htmlFor="settings-hours" className={labelClass}>
                  {t("closeAfter")}
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    id="settings-hours"
                    inputMode="numeric"
                    value={hours}
                    onChange={(e) => setHours(e.target.value.replace(/\D/g, "").slice(0, 2))}
                    aria-invalid={problem === "hours" || undefined}
                    aria-describedby={
                      problem === "hours" ? `${ids.hoursError} ${ids.hoursHint}` : ids.hoursHint
                    }
                    className={`${smallInput.replace("w-full", "w-24")} text-center`}
                  />
                  <span className="text-text-secondary">{t("hours")}</span>
                </div>
                {problem === "hours" ? (
                  <ErrorText id={ids.hoursError}>{t("errors.hours")}</ErrorText>
                ) : null}
                <Hint id={ids.hoursHint}>{t("closeHint")}</Hint>
              </div>
            </Section>

            <Section title={t("links")} lede={t("linksLede")}>
              {branch.ratings ? <Ratings ratings={branch.ratings} /> : null}
              {LINK_KINDS.map((k) => (
                <LinkField
                  key={k}
                  kind={k}
                  value={links[k]}
                  error={linkErrors[k]}
                  onChange={(v) => setLinks((l) => ({ ...l, [k]: v }))}
                />
              ))}
            </Section>

            <div className="flex flex-col gap-3 pt-2">
              {problem === "failed" ? <ErrorText alert>{t("errors.failed")}</ErrorText> : null}
              <p role="status" className="m-0 min-h-0">
                {saved ? (
                  <span className="flex min-h-[58px] items-center justify-center gap-2 font-semibold">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m5 12 5 5 9-10" />
                    </svg>
                    {t("saved")}
                  </span>
                ) : null}
              </p>
              {!saved ? (
                <PrimaryButton type="submit" disabled={pending}>
                  {t("save")}
                </PrimaryButton>
              ) : null}
            </div>
          </form>
          <Counter branchId={branch.id} />
          <Managers branchId={branch.id} />
        </>
      )}
    </Screen>
  );
}

/** The 30-day summary of customers' private stars (never single ratings). */
function Ratings({ ratings }: { ratings: NonNullable<Branch["ratings"]> }) {
  const t = useTranslations("settings");
  const locale = useLocale();
  const average =
    ratings.average === null
      ? null
      : new Intl.NumberFormat(locale, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }).format(ratings.average);
  return (
    <div className="flex flex-col gap-1 rounded-input bg-surface px-[18px] py-3.5">
      <b className="font-semibold">{t("ratings")}</b>
      <span className="text-[15px]">
        {average !== null && ratings.count > 0
          ? t("ratingsSummary", { average, count: ratings.count, days: ratings.days })
          : t("ratingsNone", { days: ratings.days })}
      </span>
      <small className="text-[13px] text-text-secondary">{t("ratingsHow")}</small>
    </div>
  );
}

const LINK_LABELS = {
  review: "linkReview",
  instagram: "linkInstagram",
  facebook: "linkFacebook",
  tiktok: "linkTiktok",
  website: "linkWebsite",
} as const;

function LinkField({
  kind,
  value,
  error,
  onChange,
}: {
  kind: LinkKind;
  value: string;
  error: LinkError | undefined;
  onChange(value: string): void;
}) {
  const t = useTranslations("settings");
  const id = `link-${kind}`;
  const hintId = useId();
  const errorId = useId();
  const hint = kind === "review" ? t("linkReviewHint") : null;
  const message =
    error === "host"
      ? t(`errors.linkHost.${kind}`)
      : error === "https"
        ? t("errors.linkHttps")
        : error === "tooLong"
          ? t("errors.linkTooLong")
          : error
            ? t("errors.linkInvalid")
            : null;
  const describedBy = [message ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={labelClass}>
        {t(LINK_LABELS[kind])}
      </label>
      <input
        id={id}
        type="url"
        inputMode="url"
        autoComplete="url"
        spellCheck={false}
        dir="ltr"
        maxLength={1000}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={message ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={inputClass}
      />
      {message ? <ErrorText id={errorId}>{message}</ErrorText> : null}
      {hint ? <Hint id={hintId}>{hint}</Hint> : null}
    </div>
  );
}

function Section({ title, lede, children }: { title: string; lede?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 border-t border-solid border-divider py-6 first:border-t-0 first:pt-0"
    >
      <h2 id={id} className="m-0 font-display text-[22px] leading-[1.15] font-bold">
        {title}
      </h2>
      {lede ? <p className="-mt-2 mb-0 text-[15px] text-text-secondary">{lede}</p> : null}
      {children}
    </section>
  );
}

function Choice({
  name,
  checked,
  label,
  hint,
  badge,
  onChoose,
  children,
}: {
  /** The radio group's name: one per question on the page. */
  name: string;
  checked: boolean;
  label: string;
  hint: string;
  badge?: string;
  onChoose(): void;
  children?: ReactNode;
}) {
  return (
    <div
      className={`flex flex-col rounded-card border-[1.5px] border-solid p-4 ${
        checked ? "border-pearl bg-surface" : "border-border"
      }`}
    >
      <label className="flex cursor-pointer items-start gap-3.5">
        <input
          type="radio"
          name={name}
          checked={checked}
          onChange={onChoose}
          className="m-0 mt-0.5 size-[22px] flex-none accent-pearl"
        />
        <span>
          <b className="block font-semibold">{label}</b>
          <span className="block text-sm text-text-secondary">{hint}</span>
          {badge ? (
            <span className="mt-2 inline-block rounded-pill border-[1.5px] border-solid border-control-border px-2.5 py-0.5 text-[13px] font-semibold">
              {badge}
            </span>
          ) : null}
        </span>
      </label>
      {checked && children ? <div className="ps-9">{children}</div> : null}
    </div>
  );
}

function NumberField({
  label,
  value,
  text,
  invalid,
  describedBy,
  onChange,
}: {
  label: string;
  value: string;
  text?: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        inputMode={text ? "text" : "numeric"}
        autoCapitalize={text ? "characters" : undefined}
        value={value}
        onChange={(e) =>
          onChange(text ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ""))
        }
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={smallInput}
      />
    </div>
  );
}

/** Frame O2: tablets and screens, staff PINs, the QR stand. */
function Counter({ branchId }: { branchId: string }) {
  const t = useTranslations("settings");
  const locale = useLocale();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [signedOut, setSignedOut] = useState<string[]>([]);
  const [pins, setPins] = useState<number | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api<Device[]>(`/v1/branches/${branchId}/devices`).then(setDevices, () => setError(true));
    api<unknown[]>(`/v1/branches/${branchId}/staff-pins`).then(
      (list) => setPins(list.length),
      () => setPins(null),
    );
  }, [branchId]);

  const ago = (iso: string) => {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
    if (minutes < 60) return rtf.format(-Math.max(0, minutes), "minute");
    if (minutes < 48 * 60) return rtf.format(-Math.round(minutes / 60), "hour");
    return rtf.format(-Math.round(minutes / 1440), "day");
  };

  async function signOut(device: Device) {
    try {
      await api(`/v1/devices/${device.id}/revoke`, { method: "POST" });
      setSignedOut((list) => [...list, device.id]);
    } catch {
      setError(true);
    }
  }

  const chevron = (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
      className="flex-none rtl:-scale-x-100"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
  const navRow =
    "flex min-h-[60px] items-center justify-between gap-3 rounded-card bg-surface px-[18px] font-semibold text-pearl no-underline";

  return (
    <>
      <Section title={t("devices")}>
        {error ? <ErrorText alert>{t("errors.failed")}</ErrorText> : null}
        {devices && devices.length === 0 ? <Hint>{t("noDevices")}</Hint> : null}
        {devices && devices.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {devices.map((d) => {
              const mode =
                d.mode === "counter"
                  ? t("counter")
                  : d.mode === "order_qr"
                    ? t("orderQrScreen")
                    : t("queue");
              const out = signedOut.includes(d.id);
              return (
                <li
                  key={d.id}
                  className={`flex items-center justify-between gap-3 rounded-card py-3 ps-[18px] pe-2.5 ${
                    out ? "border-[1.5px] border-solid border-border" : "bg-surface"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="m-0 truncate font-semibold">{d.name}</p>
                    <p className="m-0 text-sm text-text-tertiary" role={out ? "status" : undefined}>
                      {out
                        ? t("signedOut", { name: d.name })
                        : d.lastSeenAt
                          ? t("usedAgo", { mode, when: ago(d.lastSeenAt) })
                          : t("neverUsed", { mode })}
                    </p>
                  </div>
                  {!out ? (
                    <button
                      type="button"
                      className={rowButton}
                      aria-label={t("signOutLabel", { name: d.name })}
                      onClick={() => void signOut(d)}
                    >
                      {t("signOut")}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <p className="m-0 text-[13.5px] text-text-tertiary">{t("devicesHint")}</p>
      </Section>
      <Section title={t("more")}>
        <a href={`/owner/pins/${branchId}`} className={navRow}>
          <span>
            {t("pins")}
            {pins !== null ? (
              <small className="ms-1.5 text-sm font-medium text-text-tertiary">
                {t("pinsCount", { count: pins })}
              </small>
            ) : null}
          </span>
          {chevron}
        </a>
        <a href={`/owner/locations/${branchId}/stand`} className={navRow}>
          <span>{t("stand")}</span>
          {chevron}
        </a>
      </Section>
    </>
  );
}
