"use client";

// One location's settings, under its own shop (decision 62): big cards that say what each thing is
// set to and open one at a time, with one Save. Then its tablets and screens (Sign out, no
// dialog), its managers, its staff PINs and its printable QR stand.
import type { Locale } from "@ordorago/shared/locales";
import { LINK_KINDS, normalizeLink, type LinkError, type LinkKind } from "@ordorago/shared/links";
import { UNSURE_MAX_M, type Place } from "@ordorago/shared/place";
import { COUNTER_MODES, numberFormatSchema } from "@ordorago/shared/schemas";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ErrorText, Hint } from "@/components/ui";
import { NATIVE_NAMES } from "@/i18n/locales";
import { api } from "@/lib/api";
import type { Branch } from "@/lib/server-api";
import { Choice } from "@/owner/Choice";
import { OneCode, Receipt, ScanFirst, Ticket, TwoCodes } from "@/owner/CounterPictures";
import type { Drawn } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { GoButton, ShopPage } from "@/owner/ShopPage";
import { Disc, Fold } from "./Fold";
import { Managers } from "./Managers";

type Format = Branch["settings"]["numberFormat"];
type Problem = "nameRequired" | "pickupRequired" | "range" | "prefix" | "hours" | "failed";

interface Device {
  id: string;
  name: string;
  mode: "queue" | "counter" | "order_qr";
  lastSeenAt: string | null;
}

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
  look,
}: {
  branch: Branch & { timezone: string; counterCode?: string | null };
  allowed: boolean;
  locales: readonly Locale[];
  /** The restaurant whose look may be changed from here. */
  lookOf?: string | null;
  look: Drawn;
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
  const [guard, setGuard] = useState(branch.settings.guard);
  const [place, setPlace] = useState(branch.settings.place);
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
  /** Counts the tries to save: each opens the card of the first mistake. */
  const [tries, setTries] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const ids = {
    name: useId(),
    pickup: useId(),
    pickupHint: useId(),
    nameError: useId(),
    pickupError: useId(),
    numbersError: useId(),
    hoursHint: useId(),
    hoursError: useId(),
  };

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3_000);
    return () => clearTimeout(timer);
  }, [saved]);

  useEffect(() => {
    if (!tries) return;
    const wrong = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const card = wrong?.closest("details");
    if (card) card.open = true;
    wrong?.focus();
  }, [tries]);

  /** Everything one Save sends. The button shows once something of it changed. */
  const now = JSON.stringify([
    name,
    pickup,
    languages,
    main,
    orderQr,
    counter,
    guard,
    place,
    format.kind,
    range,
    prefix,
    hours,
    // As they are saved: https:// is added by itself
    LINK_KINDS.map((k) => {
      const link = normalizeLink(k, links[k]);
      return link.ok ? (link.url ?? "") : links[k];
    }),
  ]);
  const [kept, setKept] = useState(now);

  const changed = now !== kept;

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
    if (next || LINK_KINDS.some((k) => errors[k]) || !parsedFormat.success) {
      setTries((n) => n + 1);
      return;
    }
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
            ...(guard ? { guard } : {}),
            ...(place !== undefined ? { place } : {}),
          },
          links: checked,
        },
      });
      setKept(now);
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

  const languageName = (l: string) => NATIVE_NAMES[l as Locale] ?? l;
  const hoursNow = Number(hours);
  const links30 = branch.ratings?.average ?? null;
  const ways = {
    one: <OneCode scanMe={tc("scanMe")} />,
    two: <TwoCodes />,
    tickets: <Ticket />,
    first: <ScanFirst />,
  };

  // Where they scan first there is no such screen: the same choice is about the till (decision 91)
  const numbers =
    counter === "first"
      ? ({
          title: "firstNumbers.title",
          lede: "firstNumbers.lede",
          staff: "firstNumbers.staff",
          staffHint: "firstNumbers.staffHint",
          auto: "firstNumbers.auto",
          autoHint: "firstNumbers.autoHint",
        } as const)
      : ({
          title: "orderQr",
          lede: "orderQrLede",
          staff: "orderQrStaff",
          staffHint: "orderQrStaffHint",
          auto: "orderQrAuto",
          autoHint: "orderQrAutoHint",
        } as const);

  return (
    <div className="set-page contents">
      <ShopPage
        look={look}
        name={name.trim() || branch.name}
        back={<BackButton href="/owner" label={ts("back")} />}
        stage={
          <div className="shop-stage-bar">
            <span />
            {lookOf ? (
              <a href={`/owner/look?restaurant=${lookOf}`} className="shop-pill">
                {ts("changeLook")}
              </a>
            ) : null}
          </div>
        }
      >
        <h1>{branch.name}</h1>
        {!allowed ? (
          <ErrorText alert>{t("notAllowed")}</ErrorText>
        ) : (
          <>
            <form ref={form} noValidate onSubmit={onSubmit} className="set">
              <Fold icon="shop" colours="burger" title={t("details")} now={name}>
                <Field
                  id={ids.name}
                  label={t("name")}
                  value={name}
                  maxLength={120}
                  error={problem === "nameRequired" ? t("errors.nameRequired") : null}
                  errorId={ids.nameError}
                  onChange={setName}
                />
                <Field
                  id={ids.pickup}
                  label={t("pickup")}
                  value={pickup}
                  maxLength={200}
                  error={problem === "pickupRequired" ? t("errors.pickupRequired") : null}
                  errorId={ids.pickupError}
                  hint={t("pickupHint")}
                  hintId={ids.pickupHint}
                  onChange={setPickup}
                />
              </Fold>

              <Fold
                icon="receipt"
                colours="sushi"
                title={t("numbers")}
                now={parsedFormat.success ? <bdi>{example(parsedFormat.data)}</bdi> : null}
                lede={t("numbersLede")}
              >
                <fieldset className="set-ways">
                  <legend className="sr-only">{t("numbers")}</legend>
                  <Choice
                    name="number-format"
                    checked={kind === "range"}
                    label={t("range")}
                    hint={t("rangeHint")}
                    picture={<Receipt number="034" />}
                    onChoose={() => setFormat({ kind: "range", min: 1, max: 999 })}
                  />
                  <Choice
                    name="number-format"
                    checked={kind === "prefix"}
                    label={t("prefix")}
                    hint={t("prefixHint")}
                    picture={<Receipt number="A034" />}
                    onChoose={() => setFormat({ kind: "prefix", prefix: "A", digits: 3 })}
                  />
                </fieldset>
                {kind === "range" ? (
                  <div className="set-two">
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
                ) : (
                  <div className="set-two">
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
                )}
                {problem === "range" || problem === "prefix" ? (
                  <ErrorText id={ids.numbersError}>{t(`errors.${problem}`)}</ErrorText>
                ) : null}
              </Fold>

              {counter ? (
                <Fold icon="crowd" colours="cafe" title={tc("busy")} now={tc(`${counter}.when`)}>
                  <fieldset className="set-ways">
                    <legend className="sr-only">{tc("busy")}</legend>
                    {COUNTER_MODES.map((way) => (
                      <Choice
                        key={way}
                        name="counter"
                        checked={counter === way}
                        label={tc(`${way}.when`)}
                        hint={tc(`${way}.what`)}
                        picture={ways[way]}
                        onChoose={() => setCounter(way)}
                      />
                    ))}
                  </fieldset>
                </Fold>
              ) : null}

              {guard ? (
                <Fold
                  icon="shield"
                  colours="bakery"
                  title={t("guard.title")}
                  now={t(
                    place
                      ? "guard.nowInside"
                      : guard === "added" || counter === "first"
                        ? "guard.nowAdded"
                        : "guard.nowOpen",
                  )}
                  lede={t("guard.lede")}
                >
                  <div className="set-ways">
                    {/* Numbered tickets are orders the customer opens; where they scan first, the
                        counter accepts every one */}
                    {counter !== "tickets" && counter !== "first" ? (
                      <Choice
                        many
                        name="guard"
                        checked={guard === "added"}
                        label={t("guard.added")}
                        hint={t("guard.addedHint")}
                        badge={t("recommended")}
                        picture={<OnOff on={guard === "added"} />}
                        onChoose={() => setGuard(guard === "added" ? "open" : "added")}
                      />
                    ) : null}
                    <Inside place={place ?? null} onChange={setPlace} />
                  </div>
                </Fold>
              ) : null}

              {orderQr ? (
                <Fold
                  icon="qr"
                  colours="noodles"
                  title={t(numbers.title)}
                  now={t(orderQr === "staff" ? numbers.staff : numbers.auto)}
                  lede={t(numbers.lede)}
                >
                  <fieldset className="set-ways">
                    <legend className="sr-only">{t(numbers.title)}</legend>
                    <Choice
                      name="order-qr"
                      checked={orderQr === "staff"}
                      label={t(numbers.staff)}
                      hint={t(numbers.staffHint)}
                      badge={t("recommended")}
                      onChoose={() => setOrderQr("staff")}
                    />
                    <Choice
                      name="order-qr"
                      checked={orderQr === "auto"}
                      label={t(numbers.auto)}
                      hint={t(numbers.autoHint)}
                      onChoose={() => setOrderQr("auto")}
                    />
                  </fieldset>
                  {counter === "first" ? null : <Hint>{t("orderQrDevices")}</Hint>}
                </Fold>
              ) : null}

              <Fold
                icon="globe"
                colours="ice"
                title={t("languages")}
                now={new Intl.ListFormat(locale, { type: "unit" }).format(
                  languages.map(languageName),
                )}
                lede={t("languagesLede")}
              >
                <ul className="set-list">
                  {languages.map((l) => {
                    const language = languageName(l);
                    return (
                      <li key={l} lang={l}>
                        <span>
                          <b>{language}</b>
                          {l === main ? (
                            <span
                              lang={locale}
                              className="ms-2 text-[14px] font-medium text-text-secondary"
                            >
                              {t("main")}
                            </span>
                          ) : null}
                        </span>
                        {l !== main ? (
                          <span className="flex flex-wrap gap-1.5" lang={locale}>
                            <button
                              type="button"
                              className="set-act"
                              aria-label={t("makeMain", { language })}
                              onClick={() => setMain(l as Branch["defaultLocale"])}
                            >
                              {t("makeMainShort")}
                            </button>
                            <button
                              type="button"
                              className="set-act"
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
                  <label className="shop-field">
                    <span>{t("add")}</span>
                    <select
                      value=""
                      onChange={(e) => {
                        const l = e.target.value;
                        if (l) setLanguages((list) => [...list, l]);
                      }}
                    >
                      <option value="">{t("addPlaceholder")}</option>
                      {available.map((l) => (
                        <option key={l} value={l} lang={l}>
                          {NATIVE_NAMES[l]}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <Hint>{t("allOffered")}</Hint>
                )}
              </Fold>

              <Fold
                icon="clock"
                colours="noodles"
                title={t("closing")}
                now={
                  hoursNow
                    ? new Intl.NumberFormat(locale, {
                        style: "unit",
                        unit: "hour",
                        unitDisplay: "long",
                      }).format(hoursNow)
                    : null
                }
              >
                <Field
                  id="settings-hours"
                  label={t("closeAfter")}
                  value={hours}
                  numeric
                  error={problem === "hours" ? t("errors.hours") : null}
                  errorId={ids.hoursError}
                  hint={t("closeHint")}
                  hintId={ids.hoursHint}
                  onChange={(v) => setHours(v.replace(/\D/g, "").slice(0, 2))}
                />
              </Fold>

              <Fold
                icon="star"
                colours="donut"
                title={t("links")}
                now={
                  links30 !== null
                    ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(links30)
                    : null
                }
                lede={t("linksLede")}
              >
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
              </Fold>

              <div className="set-save" data-shown={changed || saved || undefined}>
                {problem === "failed" ? <ErrorText alert>{t("errors.failed")}</ErrorText> : null}
                <p role="status" className="m-0">
                  {saved ? (
                    <span className="set-saved">
                      <svg
                        width="22"
                        height="22"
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
                {changed && !saved ? (
                  <GoButton type="submit" disabled={pending}>
                    {t("save")}
                  </GoButton>
                ) : null}
              </div>
            </form>
            <div className="set">
              <Counter branchId={branch.id} hasCode={branch.counterCode !== null} />
              <Managers branchId={branch.id} />
            </div>
          </>
        )}
      </ShopPage>
    </div>
  );
}

function OnOff({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 74 42" aria-hidden="true">
      <rect
        x="2"
        y="2"
        width="70"
        height="38"
        rx="19"
        fill={on ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="3"
      />
      <circle
        cx={on ? 53 : 21}
        cy="21"
        r="12"
        fill={on ? "var(--shop-card)" : "currentColor"}
        className="set-knob"
      />
    </svg>
  );
}

/** "Only inside my restaurant": the owner's phone, at the counter, says where that is. */
function Inside({ place, onChange }: { place: Place | null; onChange(place: Place | null): void }) {
  const t = useTranslations("settings.guard");
  const [state, setState] = useState<"finding" | "found" | "failed" | "unsure" | null>(null);

  function toggle() {
    if (place) {
      onChange(null);
      setState(null);
      return;
    }
    if (state === "finding") return;
    if (!navigator.geolocation) {
      setState("failed");
      return;
    }
    setState("finding");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // A computer often guesses a whole city: that would keep every customer out
        if (coords.accuracy > UNSURE_MAX_M) {
          setState("unsure");
          return;
        }
        onChange({ lat: coords.latitude, lng: coords.longitude });
        setState("found");
      },
      () => setState("failed"),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }

  return (
    <>
      <Choice
        many
        name="inside"
        checked={place !== null}
        label={t("inside")}
        hint={t("insideHint")}
        picture={<OnOff on={place !== null} />}
        onChoose={toggle}
      />
      <div role="status">
        {state === "failed" || state === "unsure" ? (
          <ErrorText>{t(state)}</ErrorText>
        ) : (
          <Hint>{t(state ?? (place ? "found" : "how"))}</Hint>
        )}
      </div>
    </>
  );
}

function Field(props: {
  id: string;
  label: string;
  value: string;
  maxLength?: number;
  numeric?: boolean;
  error: string | null;
  errorId: string;
  hint?: string;
  hintId?: string;
  onChange(value: string): void;
}) {
  const by = [props.error ? props.errorId : null, props.hint ? props.hintId : null];
  return (
    <div className="grid gap-2">
      <label className="shop-field">
        <span>{props.label}</span>
        <input
          id={props.id}
          value={props.value}
          maxLength={props.maxLength}
          inputMode={props.numeric ? "numeric" : undefined}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => props.onChange(e.target.value)}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={by.filter(Boolean).join(" ") || undefined}
        />
      </label>
      {props.error ? <ErrorText id={props.errorId}>{props.error}</ErrorText> : null}
      {props.hint ? <Hint id={props.hintId ?? ""}>{props.hint}</Hint> : null}
    </div>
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
    <div className="set-stars">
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
    <div className="grid gap-2">
      <label className="shop-field">
        <span>{t(LINK_LABELS[kind])}</span>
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
          enterKeyHint="done"
        />
      </label>
      {message ? <ErrorText id={errorId}>{message}</ErrorText> : null}
      {hint ? <Hint id={hintId}>{hint}</Hint> : null}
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
  return (
    <label className="shop-field">
      <span>{label}</span>
      <input
        inputMode={text ? "text" : "numeric"}
        autoCapitalize={text ? "characters" : undefined}
        autoComplete="off"
        enterKeyHint="done"
        value={value}
        onChange={(e) =>
          onChange(text ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ""))
        }
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
    </label>
  );
}

/** Frame O2: tablets and screens, staff PINs, the QR stand. */
function Counter({ branchId, hasCode }: { branchId: string; hasCode: boolean }) {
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

  const arrow = (
    <svg className="set-arrow" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m6 9 6 6 6-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
  const inUse = devices?.filter((d) => !signedOut.includes(d.id)).length;

  return (
    <>
      <Fold icon="screens" colours="tacos" title={t("devices")} now={inUse ? String(inUse) : null}>
        {error ? <ErrorText alert>{t("errors.failed")}</ErrorText> : null}
        {devices && devices.length === 0 ? <Hint>{t("noDevices")}</Hint> : null}
        {devices && devices.length > 0 ? (
          <ul className="set-list">
            {devices.map((d) => {
              const mode =
                d.mode === "counter"
                  ? t("counter")
                  : d.mode === "order_qr"
                    ? t("orderQrScreen")
                    : t("queue");
              const out = signedOut.includes(d.id);
              return (
                <li key={d.id} data-gone={out || undefined}>
                  <div className="min-w-0">
                    <p className="font-semibold">{d.name}</p>
                    <p role={out ? "status" : undefined}>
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
                      className="set-act"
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
        <Hint>{t("devicesHint")}</Hint>
      </Fold>
      <a href={`/owner/pins/${branchId}`} className="set-row">
        <Disc icon="crowd" colours="bakery" />
        <span className="set-what">
          <b>{t("pins")}</b>
          {pins !== null ? <small>{t("pinsCount", { count: pins })}</small> : null}
        </span>
        {arrow}
      </a>
      {hasCode ? (
        <a href={`/owner/locations/${branchId}/stand`} className="set-row">
          <Disc icon="qr" colours="other" />
          <span className="set-what">
            <b>{t("stand")}</b>
          </span>
          {arrow}
        </a>
      ) : null}
    </>
  );
}
