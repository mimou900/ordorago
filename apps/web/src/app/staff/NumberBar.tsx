"use client";

// The bar at the bottom (docs/design/counter-and-team.html): type a number to find it, or to
// add it when it is new. The filled button is the likely next step for that number, and Enter
// presses it. With nothing typed it adds the next number.
import type { NumberFormat } from "@ordorago/shared/number-format";
import { useTranslations } from "next-intl";
import { displayNumber, maxDigits, type KeypadAction } from "@/staff/queue";
import { outlineButton, primaryButton } from "./parts";

export function NumberBar({
  digits,
  format,
  action,
  next,
  skips,
  busy,
  offline,
  cancelMode,
  qr,
  onShowCode,
  onDigits,
  onAdd,
  onReady,
  onUndo,
  onCollected,
  onCancelMode,
}: {
  digits: string;
  format: NumberFormat;
  action: KeypadAction;
  /** The number "Add" opens when nothing is typed; null when there is none to suggest. */
  next: string | null;
  /** The order this adds after, when nobody scanned it yet: "Skip 34, add 35". */
  skips: string | null;
  busy: boolean;
  offline: boolean;
  cancelMode: boolean;
  /** Turns the code of an order that is there to its customer (decision 63). */
  onShowCode?: (() => void) | undefined;
  /** "Show QR code" (decision 56): only when staff type numbers for an order QR screen. */
  qr?: { disabled: boolean; onShow(): void } | undefined;
  onDigits(digits: string): void;
  onAdd(number: string): void;
  onReady(): void;
  onUndo(): void;
  onCollected(): void;
  onCancelMode(on: boolean): void;
}) {
  const t = useTranslations("staff");
  const invalid = action.kind === "invalid";
  const isNew = action.kind === "ready" && action.order === null;
  const error = !invalid
    ? null
    : format.kind === "range"
      ? t("keypad.outOfRange", { min: format.min, max: format.max })
      : t("keypad.outOfPrefix", {
          example: displayNumber("34".padStart(format.digits, "0"), format),
        });

  type Step = { label: string; disabled: boolean; run(): void };
  const ready: Step = { label: t("actions.ready"), disabled: busy, run: onReady };
  const show: Step | null = qr
    ? { label: t("orderQr.show"), disabled: busy || qr.disabled, run: qr.onShow }
    : null;
  const code: Step | null = onShowCode
    ? { label: t("scan.show"), disabled: busy || offline, run: onShowCode }
    : null;
  const addLabel = (number: string) =>
    skips === null ? t("bar.add", { number }) : t("scan.skipAdd", { skipped: skips, number });
  const steps: (Step | null)[] =
    action.kind === "collect"
      ? [{ label: t("actions.collected"), disabled: busy, run: onCollected }]
      : action.kind === "pending"
        ? [{ label: t("actions.undo"), disabled: busy, run: onUndo }]
        : action.kind === "ready"
          ? isNew
            ? [
                show ?? {
                  label: addLabel(action.number),
                  disabled: busy,
                  run: () => onAdd(action.number),
                },
                ready,
              ]
            : [ready, code ?? show]
          : [
              next === null || invalid
                ? { label: t("keypad.empty"), disabled: true, run: () => undefined }
                : {
                    label: addLabel(next),
                    disabled: busy,
                    run: () => onAdd(next),
                  },
            ];
  const shown = steps.filter((s): s is Step => s !== null);

  return (
    <form
      className="staff-bar"
      onSubmit={(event) => {
        event.preventDefault();
        const first = shown[0];
        if (digits && first && !first.disabled) first.run();
      }}
    >
      {error ? (
        <p id="number-error" role="alert" className="staff-bar-error text-coral-text">
          {error}
        </p>
      ) : null}
      <input
        type="text"
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        aria-label={t("bar.find")}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? "number-error" : undefined}
        placeholder={t("bar.find")}
        value={digits}
        maxLength={maxDigits(format)}
        onChange={(event) => onDigits(event.target.value.replace(/\D/g, ""))}
      />
      <div className="staff-bar-steps">
        {shown.map((step, i) => (
          <button
            key={i}
            type="button"
            className={i === 0 ? primaryButton : outlineButton}
            disabled={step.disabled}
            onClick={step.run}
          >
            {step.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="staff-cancel-mode"
        aria-label={t("bar.cancelMode")}
        aria-pressed={cancelMode}
        disabled={offline && !cancelMode}
        onClick={() => onCancelMode(!cancelMode)}
      >
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </form>
  );
}
