"use client";

// One order on the staff queue (frame S1): its number at 56 px, its state as a colour plus a
// word plus an icon, and one main action. A pending READY shows the server's window on the
// card itself, with Undo as the main action.
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { minutesSince, pendingLeft, READY_WINDOW_MS, type StaffOrder } from "@/staff/queue";
import type { SavedTap } from "@/staff/taps";

export const staffButton =
  "inline-flex min-h-16 cursor-pointer items-center justify-center gap-2.5 rounded-pill border-0 px-[22px] text-[19px] font-semibold leading-none transition-transform duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60";
export const primaryButton = `${staffButton} bg-pearl text-ink`;
export const outlineButton = `${staffButton} border-2 border-solid border-control-border bg-transparent text-[17px] text-pearl`;

export function Tick({ className }: { className?: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}

export function Walker({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="13" cy="4" r="2" />
      <path d="m9 21 2-6 3 3v3M7 12l3-4 4 1 3 3" />
    </svg>
  );
}

/** The server's countdown as a bar that shrinks to the start side; still under reduced motion. */
function PendingBar({ leftMs }: { leftMs: number }) {
  const bar = useRef<HTMLSpanElement>(null);
  // Started once per pending window, from what is left of it
  const startLeft = useRef(leftMs);
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof el.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const from = startLeft.current / READY_WINDOW_MS;
    const animation = el.animate([{ transform: `scaleX(${from})` }, { transform: "scaleX(0)" }], {
      duration: startLeft.current,
      easing: "linear",
      fill: "forwards",
    });
    return () => animation.cancel();
  }, []);
  return (
    <div className="me-2.5 h-1.5 overflow-hidden rounded-[3px] bg-muted-line" aria-hidden="true">
      <span
        ref={bar}
        className="block h-full w-full origin-left bg-pearl rtl:origin-right"
        style={{ transform: `scaleX(${leftMs / READY_WINDOW_MS})` }}
      />
    </div>
  );
}

export function OrderCard({
  order,
  now,
  busy,
  onReady,
  onUndo,
  onCollected,
  onNotReady,
  onMore,
  saved,
  onDropSaved,
  showState,
}: {
  order: StaffOrder;
  now: number;
  busy: boolean;
  onReady(order: StaffOrder): void;
  onUndo(order: StaffOrder): void;
  onCollected(order: StaffOrder): void;
  onNotReady(order: StaffOrder): void;
  /** "More" (⋯): cancelling, behind a PIN (frame S4). */
  onMore?: ((order: StaffOrder, opener: HTMLElement) => void) | undefined;
  /** A tap saved while offline (frame S3): the card says so and can still undo it. */
  saved?: SavedTap | null | undefined;
  onDropSaved?(tap: SavedTap): void;
  /** One column (phone, frame S6): the state line carries colour, word and icon. */
  showState?: boolean;
}) {
  const t = useTranslations("staff");
  // Focus can be moved here after the card changes column (tabIndex -1: not a tab stop)
  const anchor = { "data-order-id": order.id, tabIndex: -1 } as const;
  const left = pendingLeft(order, now);
  const number = order.number;

  if (saved) {
    const action =
      saved.kind === "ready"
        ? t("actions.ready")
        : saved.kind === "collected"
          ? t("actions.collected")
          : saved.kind === "recall"
            ? t("actions.notReady")
            : t("actions.undo");
    return (
      <article
        {...anchor}
        className="flex flex-col gap-3 rounded-card border-2 border-dashed border-control-border bg-surface py-3.5 ps-[18px] pe-2"
        aria-label={`${t("card.label", { number })}. ${t("offline.saved", { action })}`}
      >
        <span className="font-display text-[56px] leading-none font-bold tracking-[0.01em]">
          {number}
        </span>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          {t("offline.saved", { action })}
        </span>
        <div className="grid pe-2.5">
          <button type="button" className={outlineButton} onClick={() => onDropSaved?.(saved)}>
            {t("actions.undo")}
          </button>
        </div>
      </article>
    );
  }

  if (left !== null) {
    const seconds = Math.ceil(left / 1000);
    return (
      <article
        {...anchor}
        className="flex flex-col gap-3 rounded-card border-2 border-solid border-pearl bg-selected py-3.5 ps-[18px] pe-2"
        aria-label={t("card.labelPending", { number, seconds })}
      >
        <span className="font-display text-[56px] leading-none font-bold tracking-[0.01em]">
          {number}
        </span>
        <div className="flex items-baseline justify-between gap-2 pe-2.5 text-[17px] font-semibold">
          <span>{t("card.readyIn")}</span>
          <b className="font-display text-[22px]">{t("card.seconds", { seconds })}</b>
        </div>
        <PendingBar key={order.readyPendingUntil} leftMs={left} />
        <div className="grid pe-2.5">
          <button
            type="button"
            className={primaryButton}
            disabled={busy}
            onClick={() => onUndo(order)}
          >
            {t("actions.undo")}
          </button>
        </div>
      </article>
    );
  }

  const waiting = order.status === "WAITING";
  const label = waiting
    ? t("card.label", { number })
    : order.onTheWay
      ? t("card.labelOnTheWay", { number })
      : t("card.labelReady", { number });
  const readyMinutes = order.readyAt ? minutesSince(order.readyAt, now) : 0;

  return (
    <article
      {...anchor}
      className="flex flex-col gap-3 rounded-card border-2 border-solid border-card-edge bg-surface py-3.5 ps-[18px] pe-2"
      aria-label={label}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="font-display text-[56px] leading-none font-bold tracking-[0.01em]">
            {number}
          </span>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {waiting && order.recalled ? (
              <span className="inline-flex items-center gap-1.5 self-start rounded-pill border-[1.5px] border-solid border-control-border px-2.5 py-1 text-[13px] font-semibold">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="rtl:-scale-x-100"
                >
                  <path d="M9 14 4 9l5-5" />
                  <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
                </svg>
                {t("card.recalled")}
              </span>
            ) : null}
            {waiting && showState ? (
              <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-amber-text">
                <i
                  aria-hidden="true"
                  className="block size-3 flex-none amber-dot rounded-full bg-amber"
                />
                {t("phone.waitingState", { minutes: minutesSince(order.createdAt, now) })}
              </span>
            ) : waiting ? (
              <span className="text-[15px] text-text-secondary">
                {t("card.waitingFor", { minutes: minutesSince(order.createdAt, now) })}
              </span>
            ) : order.onTheWay ? (
              <>
                <span className="inline-flex items-center gap-2 text-[15px] font-semibold">
                  <Walker className="ready-mark" />
                  {t("card.coming")}
                </span>
                <span className="text-[15px] text-text-secondary">
                  {t("card.readySince", { minutes: readyMinutes })}
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-2 text-[15px] font-semibold">
                <Tick className="ready-mark" />
                {t("card.readyFor", { minutes: readyMinutes })}
              </span>
            )}
          </div>
        </div>
        {onMore ? (
          <button
            type="button"
            className="grid size-16 flex-none cursor-pointer place-items-center rounded-pill border-0 bg-transparent text-pearl hover:bg-raised"
            aria-label={t("more", { number })}
            onClick={(event) => onMore(order, event.currentTarget)}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
        ) : null}
      </div>
      <div className="grid gap-2 pe-2.5">
        {waiting ? (
          <button
            type="button"
            className={primaryButton}
            disabled={busy}
            onClick={() => onReady(order)}
          >
            {t("actions.ready")}
          </button>
        ) : (
          <>
            <button
              type="button"
              className={primaryButton}
              disabled={busy}
              onClick={() => onCollected(order)}
            >
              {t("actions.collected")}
            </button>
            <button
              type="button"
              className={outlineButton}
              disabled={busy}
              onClick={() => onNotReady(order)}
            >
              {t("actions.notReady")}
            </button>
          </>
        )}
      </div>
    </article>
  );
}
