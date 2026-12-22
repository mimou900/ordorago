"use client";

// The always-visible keypad (frames S1 and S2): type 34, press READY. That is the whole
// Basic-mode workflow. The big button always does the right next thing for the number typed:
// READY, nothing while its window runs, or Collected once it is ready.
import type { NumberFormat } from "@ordorago/shared/number-format";
import { useTranslations } from "next-intl";
import { displayNumber, maxDigits, minutesSince, type KeypadAction } from "@/staff/queue";
import { outlineButton, primaryButton } from "./OrderCard";

const keyBase =
  "h-[72px] cursor-pointer rounded-[18px] border-0 bg-raised transition-transform duration-150 ease-out active:scale-[0.97]";
const key = `${keyBase} font-display text-[30px] font-bold text-pearl`;
const fnKey = `${keyBase} font-ui text-base font-semibold text-text-secondary`;

export function Keypad({
  digits,
  format,
  action,
  now,
  busy,
  qr,
  onDigits,
  onSubmit,
}: {
  digits: string;
  format: NumberFormat;
  action: KeypadAction;
  now: number;
  busy: boolean;
  /** "Show QR code" (decision 56): only when staff type numbers for an order QR screen. */
  qr?: { disabled: boolean; onShow(): void } | undefined;
  /** Takes an update, so quick taps in a row never read a stale number. */
  onDigits(update: (digits: string) => string): void;
  onSubmit(): void;
}) {
  const t = useTranslations("staff");
  const shown = displayNumber(digits, format);
  const invalid = action.kind === "invalid";
  // With both buttons, the filled one is the likely next step: the code for a new number,
  // READY for one already waiting. They never swap places
  const codeFirst = qr !== undefined && action.kind === "ready" && !action.order;
  const longest = maxDigits(format);
  const press = (d: string) =>
    onDigits((current) => (current.length < longest ? current + d : current));

  const error =
    action.kind !== "invalid"
      ? null
      : format.kind === "range"
        ? t("keypad.outOfRange", { min: format.min, max: format.max })
        : t("keypad.outOfPrefix", {
            example: `${format.prefix.toUpperCase()}${"34".padStart(format.digits, "0")}`,
          });
  const note =
    action.kind === "collect" && action.order.readyAt
      ? t("keypad.alreadyReady", {
          number: action.number,
          minutes: minutesSince(action.order.readyAt, now),
        })
      : action.kind === "pending"
        ? t("keypad.pending", { number: action.number })
        : null;

  return (
    <aside
      className="flex flex-col gap-3 card-edge rounded-[28px] bg-surface p-[18px]"
      aria-labelledby="keypad-label"
    >
      <span id="keypad-label" className="text-[15px] font-semibold text-text-secondary">
        {t("keypad.label")}
      </span>
      <output
        aria-live="polite"
        aria-labelledby="keypad-label"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? "keypad-error" : undefined}
        className={`flex h-[88px] items-center justify-center rounded-input border-2 border-solid bg-ink ${
          invalid ? "border-coral-text" : "border-control-border"
        } ${
          shown
            ? "font-display text-[64px] leading-none font-bold tracking-[0.06em]"
            : "text-2xl font-medium text-text-tertiary"
        }`}
      >
        {shown || t("keypad.empty")}
      </output>
      {error ? (
        <p
          id="keypad-error"
          role="alert"
          className="m-0 flex items-start gap-2 text-[15px] leading-[1.35] font-medium text-coral-text"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="mt-px flex-none"
          >
            <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
            <path
              d="M8 4.5v4M8 11v.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          {error}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="m-0 text-[15px] text-text-secondary">
          {note}
        </p>
      ) : null}
      <div className="grid grid-cols-3 gap-2.5">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" className={key} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button type="button" className={fnKey} onClick={() => onDigits(() => "")}>
          {t("keypad.clear")}
        </button>
        <button type="button" className={key} onClick={() => press("0")}>
          0
        </button>
        <button
          type="button"
          className={fnKey}
          aria-label={t("keypad.delete")}
          onClick={() => onDigits((current) => current.slice(0, -1))}
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="mx-auto rtl:-scale-x-100"
          >
            <path d="M9 5h11v14H9l-6-7 6-7z" />
            <path d="m12 9 5 6M17 9l-5 6" />
          </svg>
        </button>
      </div>
      {qr ? (
        <button
          type="button"
          className={`${codeFirst ? primaryButton : outlineButton} min-h-[76px] w-full text-[20px]`}
          disabled={busy || qr.disabled || action.kind === "empty" || invalid}
          onClick={qr.onShow}
        >
          {t("orderQr.show")}
        </button>
      ) : null}
      <button
        type="button"
        className={`${codeFirst ? outlineButton : primaryButton} min-h-[76px] w-full text-[22px] disabled:bg-muted-line disabled:text-text-secondary disabled:opacity-100`}
        disabled={busy || action.kind === "empty" || invalid || action.kind === "pending"}
        onClick={onSubmit}
      >
        {action.kind === "collect" ? t("actions.collected") : t("actions.ready")}
      </button>
    </aside>
  );
}
