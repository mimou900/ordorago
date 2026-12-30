"use client";

// Any number, on our own big keys (docs/design/staff-rush.html, decision 85): the tablet's
// keyboard would cover the orders. It says what the number is and offers what can be done with
// it; the filled button is the likely next step. A computer's keyboard works too, and Enter
// presses the filled button.
import type { NumberFormat } from "@ordorago/shared/number-format";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import {
  displayNumber,
  maxDigits,
  minutesSince,
  type KeypadAction,
  type StaffOrder,
} from "@/staff/queue";
import { outlineButton, primaryButton } from "./parts";
import { Sheet } from "./Sheet";

export function Keypad({
  digits,
  format,
  action,
  cancelling,
  accepting,
  now,
  busy,
  offline,
  error,
  qr,
  onShowCode,
  onDigits,
  onAdd,
  onReady,
  onUndo,
  onCollected,
  onNotReady,
  onCancel,
  onClose,
}: {
  digits: string;
  format: NumberFormat;
  action: KeypadAction;
  /** Opened with "Cancel an order": only that is offered. */
  cancelling: boolean;
  /** The number on a phone at the counter: the receipt's number is typed for it (decision 91). */
  accepting?: string | undefined;
  now: number;
  busy: boolean;
  offline: boolean;
  /** The last step was refused: said here, over the line that would say it. */
  error: string | null;
  /** Turns the code of an order that is there to its customer (decision 63). */
  onShowCode?: (() => void) | undefined;
  /** "Show QR code" (decision 56): only when staff type numbers for an order QR screen. */
  qr?: { disabled: boolean; onShow(): void } | undefined;
  onDigits(digits: string): void;
  onAdd(number: string): void;
  onReady(): void;
  onUndo(): void;
  onCollected(): void;
  onNotReady(order: StaffOrder): void;
  onCancel(order: StaffOrder): void;
  onClose(): void;
}) {
  const t = useTranslations("staff");
  const order = "order" in action ? action.order : null;
  const waiting = action.kind === "ready" && order !== null;

  type Step = { label: string; disabled?: boolean; danger?: boolean; run(): void };
  const show: Step | null = qr
    ? { label: t("orderQr.show"), disabled: qr.disabled, run: qr.onShow }
    : null;
  const code: Step | null = onShowCode
    ? { label: t("scan.show"), disabled: offline, run: onShowCode }
    : null;
  const ready: Step = { label: t("keypad.foodReady"), run: onReady };
  const notReady: Step | null =
    action.kind === "collect"
      ? { label: t("actions.notReady"), run: () => onNotReady(action.order) }
      : null;
  const cancel: Step | null = waiting
    ? {
        label: t("keypad.cancel"),
        danger: true,
        disabled: offline,
        run: () => onCancel(order),
      }
    : null;
  const all: (Step | null)[] =
    accepting !== undefined
      ? "number" in action && order === null
        ? [
            {
              label: t("keypad.accept", { number: action.number }),
              disabled: offline,
              run: () => onAdd(action.number),
            },
          ]
        : []
      : cancelling
        ? [cancel, notReady]
        : action.kind === "collect"
          ? [{ label: t("keypad.given"), run: onCollected }, notReady]
          : action.kind === "pending"
            ? [{ label: t("actions.undo"), run: onUndo }]
            : action.kind === "ready"
              ? order
                ? [ready, code ?? show, cancel]
                : [
                    show ?? {
                      label: t("bar.newOrderNumber", { number: action.number }),
                      run: () => onAdd(action.number),
                    },
                    ready,
                  ]
              : [];
  const steps = all.filter((s): s is Step => s !== null);

  const invalid = action.kind === "invalid";
  const words =
    action.kind === "empty"
      ? accepting !== undefined
        ? t("keypad.receipt", { number: accepting })
        : t(cancelling ? "keypad.which" : "keypad.empty")
      : invalid
        ? format.kind === "range"
          ? t("keypad.outOfRange", { min: format.min, max: format.max })
          : t("keypad.outOfPrefix", {
              example: displayNumber("34".padStart(format.digits, "0"), format),
            })
        : order === null
          ? accepting !== undefined
            ? t("keypad.receipt", { number: accepting })
            : t(cancelling ? "keypad.none" : "keypad.isNew")
          : accepting !== undefined
            ? t("keypad.taken", { number: order.number })
            : action.kind === "collect"
              ? t("lists.ready")
              : t("keypad.preparing", { minutes: minutesSince(order.createdAt, now) });

  const press = (digit: string) => {
    if (digits.length < maxDigits(format)) onDigits(digits + digit);
  };
  const erase = () => onDigits(digits.slice(0, -1));

  // A computer's own keys. The newest render's functions, without listening again each time
  const keys = useRef({ press, erase, steps, busy });
  useEffect(() => {
    keys.current = { press, erase, steps, busy };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const { press, erase, steps, busy } = keys.current;
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === "Backspace") erase();
      else if (event.key === "Enter") {
        // On a button, Enter presses that button
        if (document.activeElement instanceof HTMLButtonElement) return;
        const first = steps[0];
        if (first && !first.disabled && !busy) first.run();
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Sheet
      label={
        accepting !== undefined
          ? t("keypad.receipt", { number: accepting })
          : t(cancelling ? "bar.cancel" : "bar.other")
      }
      wide
      onClose={onClose}
    >
      <div className="staff-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <span aria-hidden="true" />
        <button type="button" onClick={() => press("0")}>
          0
        </button>
        <button type="button" aria-label={t("keypad.delete")} onClick={erase}>
          <svg
            width="30"
            height="30"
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
      <div className="staff-found">
        <output aria-label={t("keypad.empty")}>{displayNumber(digits, format)}</output>
        <p role={invalid ? "alert" : "status"} className={invalid ? "text-coral-text" : undefined}>
          {words}
          {offline && waiting ? <span>{t("keypad.needsInternet")}</span> : null}
        </p>
        {error ? (
          <p role="alert" className="text-coral-text">
            {error}
          </p>
        ) : null}
        {steps.map((step, i) => (
          <button
            key={step.label}
            type="button"
            className={step.danger ? "staff-danger" : i === 0 ? primaryButton : outlineButton}
            disabled={busy || step.disabled}
            onClick={step.run}
          >
            {step.label}
          </button>
        ))}
        <button type="button" className={`${outlineButton} staff-close`} onClick={onClose}>
          {t("cancel.close")}
        </button>
      </div>
    </Sheet>
  );
}
