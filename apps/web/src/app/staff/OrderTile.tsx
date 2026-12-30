"use client";

// One order on the staff screen (docs/design/staff-rush.html, decision 85). The whole tile is the
// button and always does the same thing: READY while it waits, Undo in the same place during the
// server's 3 seconds, Collected once it is ready.
import { READY_UNDO_WINDOW_MS } from "@ordorago/shared/orders";
import { useTranslations } from "next-intl";
import {
  callOut,
  minutesSince,
  readyMinutes,
  withoutPhone,
  type Arrival,
  type StaffOrder,
} from "@/staff/queue";
import type { SavedTap } from "@/staff/taps";
import { TimeLeft } from "./SayLine";

export function OrderTile({
  order,
  now,
  busy,
  late,
  saved,
  aim,
  onReady,
  onUndo,
  onCollected,
  onDropSaved,
}: {
  order: StaffOrder;
  now: number;
  busy: boolean;
  late: boolean;
  /** A tap saved while offline: the tile says so and can still take it back. */
  saved?: SavedTap | null;
  /** Practice only: the number to press now, or one to leave alone. */
  aim?: boolean;
  onReady(order: StaffOrder): void;
  onUndo(order: StaffOrder): void;
  onCollected(order: StaffOrder): void;
  onDropSaved?(tap: SavedTap): void;
}) {
  const t = useTranslations("staff");
  const { number } = order;
  const minutes = minutesSince(order.createdAt, now);
  const waiting = order.status === "WAITING";
  const base = {
    type: "button",
    "data-order-id": order.id,
    "data-aim": aim,
    disabled: busy || aim === false,
  } as const;

  if (saved) return <SavedTile tap={saved} number={number} id={order.id} onDrop={onDropSaved} />;

  if (waiting && order.readyPendingUntil !== null) {
    return (
      <button
        {...base}
        data-state="pending"
        aria-label={t("tile.pending", { number })}
        onClick={() => onUndo(order)}
      >
        {number}
        <small>{t("actions.undo")}</small>
        <TimeLeft ms={READY_UNDO_WINDOW_MS} loop={aim === true} />
      </button>
    );
  }

  if (waiting) {
    return (
      <button
        {...base}
        data-state={late ? "late" : "waiting"}
        aria-label={
          order.recalled
            ? t("tile.recalled", { number, minutes })
            : t("tile.waiting", { number, minutes })
        }
        onClick={() => onReady(order)}
      >
        {number}
        <small>{t("tile.minutes", { minutes })}</small>
      </button>
    );
  }

  const alone = !order.onTheWay && callOut(order);
  const since = order.onTheWay || alone ? null : readyMinutes(order, now);
  return (
    <button
      {...base}
      data-state="ready"
      aria-label={
        order.onTheWay
          ? t("tile.onTheWay", { number })
          : alone
            ? t(withoutPhone(order) ? "tile.readyNoPhone" : "tile.readySilent", { number })
            : since !== null
              ? t("tile.readySince", { number, minutes: since })
              : t("tile.ready", { number })
      }
      onClick={() => onCollected(order)}
    >
      {number}
      {order.onTheWay ? <small>{t("tile.coming")}</small> : null}
      {alone ? <small>{t("tile.callOut")}</small> : null}
      {since !== null ? <small>{t("tile.minutes", { minutes: since })}</small> : null}
    </button>
  );
}

/** The number on a phone at the counter: one tap takes the order. */
export function ArrivalTile({
  arrival,
  busy,
  aim,
  onAccept,
}: {
  arrival: Arrival;
  busy: boolean;
  /** Practice only: the number to press now. */
  aim?: boolean;
  onAccept(arrival: Arrival): void;
}) {
  const t = useTranslations("staff.tile");
  const { number } = arrival;
  return (
    <button
      type="button"
      data-order-id={arrival.id}
      data-state="new"
      data-aim={aim}
      disabled={busy}
      aria-label={t("new", { number })}
      onClick={() => onAccept(arrival)}
    >
      {number}
      <small>{t("accept")}</small>
    </button>
  );
}

/** A tap that waits for the internet; pressing it takes the tap back. */
export function SavedTile({
  tap,
  number,
  id,
  onDrop,
}: {
  tap: SavedTap;
  number: string;
  id?: string;
  onDrop?: ((tap: SavedTap) => void) | undefined;
}) {
  const t = useTranslations("staff");
  const action = {
    ready: t("actions.ready"),
    collected: t("actions.collected"),
    recall: t("actions.notReady"),
    undo: t("actions.undo"),
    create: t("keypad.isNew"),
  }[tap.kind];
  return (
    <button
      type="button"
      data-order-id={id}
      data-state="saved"
      aria-label={t("tile.saved", { number, action })}
      onClick={() => onDrop?.(tap)}
    >
      {number}
      <small>{t("tile.savedShort")}</small>
    </button>
  );
}

/** The place of an order that is gone: its number fades once, then the place stays empty a moment. */
export function LeftTile({ number, state }: { number: string; state: "pending" | "ready" }) {
  return (
    <li aria-hidden="true">
      <span className="staff-gone" data-state={state}>
        {number}
      </span>
    </li>
  );
}
