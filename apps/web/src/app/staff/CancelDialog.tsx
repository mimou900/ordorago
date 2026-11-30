"use client";

// Cancel an order (frame S4): the only staff action with a confirmation dialog, and the only
// one with no undo (CLAUDE.md rule 12). On a shared tablet a staff PIN says who cancels; it
// unlocks this one action, then the tablet is anonymous again. Focus stays inside the dialog,
// Escape closes it, and focus returns to the button that opened it.
import { CANCEL_REASONS, type CancelReason } from "@ordorago/shared/orders";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ApiError } from "@/lib/api";
import type { StaffOrder } from "@/staff/queue";
import { outlineButton, staffButton } from "./OrderCard";

const key =
  "h-[72px] cursor-pointer rounded-[18px] border-0 bg-[#2b2f40] transition-transform duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50";
const digitKey = `${key} font-display text-[30px] font-bold text-pearl`;
const fnKey = `${key} font-ui text-base font-semibold text-text-secondary`;

export function CancelDialog({
  order,
  onClose,
  onCancel,
}: {
  order: StaffOrder;
  onClose(): void;
  /** Sends the cancel; throws the API's refusal (wrong PIN, locked) to show it here. */
  onCancel(pin: string, reason: CancelReason): Promise<void>;
}) {
  const t = useTranslations("staff.cancel");
  const tk = useTranslations("staff.keypad");
  const [step, setStep] = useState<"pin" | "reason">("pin");
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState<CancelReason>("out_of_stock");
  const [problem, setProblem] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Each step starts with focus on its first control: a digit, or "Keep the order"
  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>(
      step === "pin" ? "[data-first]" : "[data-keep]",
    );
    first?.focus();
  }, [step]);

  function press(d: string) {
    setProblem(null);
    setPin((current) => {
      const next = current.length < 4 ? current + d : current;
      if (next.length === 4) setStep("reason");
      return next;
    });
  }

  async function confirm() {
    setSending(true);
    try {
      await onCancel(pin, reason);
    } catch (e) {
      setPin("");
      setStep("pin");
      if (e instanceof ApiError && e.code === "pin_locked") {
        const seconds = Number(e.details.retryAfterSeconds ?? 300);
        setLocked(true);
        setProblem(t("pinLocked", { minutes: Math.max(1, Math.ceil(seconds / 60)) }));
      } else if (e instanceof ApiError && e.code === "pin_wrong") {
        const left = Number(e.details.attemptsLeft ?? 0);
        setProblem(t("pinWrong", { count: left }));
      } else {
        setProblem(null);
        onClose();
      }
    } finally {
      setSending(false);
    }
  }

  // A simple focus trap: Tab and Shift+Tab cycle inside the dialog
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !box.current) return;
    const focusable = [
      ...box.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])"),
    ];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-[rgba(10,11,16,0.72)] p-4">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-title"
        aria-describedby="cancel-lede"
        onKeyDown={onKeyDown}
        className="flex w-full max-w-[560px] flex-col gap-5 rounded-[28px] bg-surface p-7 text-pearl"
      >
        {step === "pin" ? (
          <>
            <h2 id="cancel-title" className="m-0 font-display text-[30px] leading-[1.1] font-bold">
              {t("pinTitle")}
            </h2>
            <p id="cancel-lede" className="m-0 text-[17px] text-text-secondary">
              {t("pinLede")}
            </p>
            <div
              className="my-1 flex justify-center gap-[18px]"
              role="img"
              aria-label={t("pinDots", { count: pin.length })}
            >
              {[0, 1, 2, 3].map((i) => (
                <i
                  key={i}
                  className={`block size-5 rounded-full border-2 border-solid ${
                    i < pin.length ? "border-pearl bg-pearl" : "border-control-border"
                  }`}
                />
              ))}
            </div>
            {problem ? (
              <p
                role="alert"
                className="m-0 flex items-start gap-2 text-[15px] font-medium text-coral"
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
                {problem}
              </p>
            ) : null}
            <div className="grid grid-cols-3 gap-2.5">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button
                  key={d}
                  type="button"
                  className={digitKey}
                  disabled={locked}
                  data-first={d === "1" ? "" : undefined}
                  onClick={() => press(d)}
                >
                  {d}
                </button>
              ))}
              <button type="button" className={fnKey} onClick={onClose}>
                {t("close")}
              </button>
              <button
                type="button"
                className={digitKey}
                disabled={locked}
                onClick={() => press("0")}
              >
                0
              </button>
              <button
                type="button"
                className={fnKey}
                aria-label={tk("delete")}
                disabled={locked}
                onClick={() => setPin((current) => current.slice(0, -1))}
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
          </>
        ) : (
          <>
            <h2 id="cancel-title" className="m-0 font-display text-[30px] leading-[1.1] font-bold">
              {t("title", { number: order.number })}
            </h2>
            <p id="cancel-lede" className="m-0 text-[17px] text-text-secondary">
              {t("lede")}
            </p>
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-2 text-[15px] font-semibold">{t("why")}</legend>
              {CANCEL_REASONS.map((r) => (
                <label
                  key={r}
                  className="flex min-h-16 cursor-pointer items-center gap-3.5 rounded-[18px] border-2 border-solid border-control-border px-[18px] text-[17px] font-semibold has-[:checked]:border-pearl has-[:checked]:bg-[#262a3b]"
                >
                  <input
                    type="radio"
                    name="cancel-reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => setReason(r)}
                    className="m-0 size-6 accent-pearl"
                  />
                  {t(`reasons.${r}`)}
                </label>
              ))}
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" className={outlineButton} data-keep="" onClick={onClose}>
                {t("keep")}
              </button>
              <button
                type="button"
                className={`${staffButton} bg-coral text-ink`}
                disabled={sending}
                onClick={() => void confirm()}
              >
                {t("confirm")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
