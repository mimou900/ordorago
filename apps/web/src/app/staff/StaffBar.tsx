"use client";

// The three buttons under the orders: the next order, any other number, and cancelling.
import { useTranslations } from "next-intl";
import { useRef } from "react";

/** A nervous second tap is not a second order. */
const DOUBLE_TAP_MS = 700;

export function StaffBar({
  next,
  adds = true,
  busy,
  offline,
  practice,
  onAdd,
  onOther,
  onCancel,
}: {
  /** The number after the last one; null when there is none yet, then staff type it. */
  next: string | null;
  /** ORDORAGO gives the numbers itself at some tills (decision 56): nothing to add. */
  adds?: boolean;
  busy?: boolean;
  offline?: boolean;
  /** Practice: only the first button works, and only when it is its turn. */
  practice?: { add: boolean };
  onAdd(number: string): void;
  onOther(): void;
  onCancel(): void;
}) {
  const t = useTranslations("staff.bar");
  const last = useRef(0);
  return (
    <div className="staff-bar" data-alone={adds ? undefined : true}>
      {adds ? (
        <button
          type="button"
          className="staff-add"
          data-aim={practice?.add}
          disabled={busy || practice?.add === false}
          onClick={() => {
            if (Date.now() - last.current < DOUBLE_TAP_MS) return;
            last.current = Date.now();
            if (next === null) onOther();
            else onAdd(next);
          }}
        >
          {next === null ? t("newOrder") : t("newOrderNumber", { number: next })}
        </button>
      ) : null}
      <button
        type="button"
        data-aim={practice ? false : undefined}
        disabled={practice !== undefined}
        onClick={onOther}
      >
        {t("other")}
      </button>
      <button
        type="button"
        className="staff-cancel"
        data-aim={practice ? false : undefined}
        disabled={offline || practice !== undefined}
        onClick={onCancel}
      >
        {t("cancel")}
      </button>
    </div>
  );
}
