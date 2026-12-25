"use client";

// One order on the staff screen (docs/design/counter-and-team.html, decision 64). The whole
// tile is the button: READY while it waits, Undo in the same place during the server's 3
// seconds, Collected once it is ready. In cancel mode a waiting tile asks for a PIN and a ready
// one goes back to being prepared.
import { useTranslations } from "next-intl";
import { minutesSince, withoutPhone, type StaffOrder } from "@/staff/queue";
import type { SavedTap } from "@/staff/taps";
import { Phone, Walker } from "./parts";

export function OrderTile({
  order,
  now,
  busy,
  offline,
  cancelMode,
  late,
  found,
  saved,
  onReady,
  onUndo,
  onCollected,
  onNotReady,
  onCancel,
  onDropSaved,
}: {
  order: StaffOrder;
  now: number;
  busy: boolean;
  offline: boolean;
  cancelMode: boolean;
  late: boolean;
  /** The number typed in the bar below. */
  found: boolean;
  /** A tap saved while offline: the tile says so and can still take it back. */
  saved: SavedTap | null;
  onReady(order: StaffOrder): void;
  onUndo(order: StaffOrder): void;
  onCollected(order: StaffOrder): void;
  onNotReady(order: StaffOrder): void;
  onCancel(order: StaffOrder, opener: HTMLElement): void;
  onDropSaved(tap: SavedTap): void;
}) {
  const t = useTranslations("staff");
  const { number } = order;
  const minutes = minutesSince(order.createdAt, now);
  const waiting = order.status === "WAITING";
  const base = {
    type: "button",
    "data-order-id": order.id,
    "data-found": found || undefined,
  } as const;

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
      <button
        {...base}
        data-state="saved"
        aria-label={t("tile.saved", { number, action })}
        onClick={() => onDropSaved(saved)}
      >
        {number}
        <small>{t("actions.undo")}</small>
      </button>
    );
  }

  if (waiting && order.readyPendingUntil !== null) {
    return (
      <button
        {...base}
        data-state="pending"
        aria-label={t("tile.pending", { number })}
        disabled={busy}
        onClick={() => onUndo(order)}
      >
        {number}
        <small>{t("actions.undo")}</small>
      </button>
    );
  }

  if (waiting) {
    return (
      <button
        {...base}
        data-state={cancelMode ? "cancel" : late ? "late" : "waiting"}
        aria-label={
          cancelMode
            ? t("tile.cancel", { number })
            : order.recalled
              ? t("tile.recalled", { number, minutes })
              : t("tile.waiting", { number, minutes })
        }
        disabled={busy || (cancelMode && offline)}
        onClick={(event) => (cancelMode ? onCancel(order, event.currentTarget) : onReady(order))}
      >
        {number}
        <small>
          {order.recalled ? <TakenBack /> : null}
          {t("tile.minutes", { minutes })}
          {order.scan === "confirmed" ? <Phone /> : null}
        </small>
      </button>
    );
  }

  return (
    <button
      {...base}
      data-state="ready"
      aria-label={
        cancelMode
          ? t("tile.notReady", { number })
          : order.onTheWay
            ? t("tile.onTheWay", { number })
            : withoutPhone(order)
              ? t("tile.readyNoPhone", { number })
              : t("tile.ready", { number })
      }
      disabled={busy}
      onClick={() => (cancelMode ? onNotReady(order) : onCollected(order))}
    >
      {number}
      {cancelMode ? (
        <small>
          <TakenBack />
        </small>
      ) : order.onTheWay ? (
        <small>
          <Walker />
        </small>
      ) : withoutPhone(order) ? (
        <small>
          <Phone off />
        </small>
      ) : null}
    </button>
  );
}

function TakenBack() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="rtl:-scale-x-100"
    >
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
    </svg>
  );
}
