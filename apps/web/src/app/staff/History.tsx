"use client";

// Today's closed orders. Given can be undone for 2 minutes.
import { useLocale, useTranslations } from "next-intl";
import { COLLECTED_UNDO_MS, type StaffOrder } from "@/staff/queue";
import { staffButton, Tick } from "./parts";

export function HistoryList({
  orders,
  now,
  busy,
  onUndo,
}: {
  orders: StaffOrder[] | null;
  now: number;
  busy: ReadonlySet<string>;
  onUndo(order: StaffOrder): void;
}) {
  const t = useTranslations("staff");
  const locale = useLocale();
  if (orders === null) {
    return (
      <p role="status" className="m-0 text-[15px] text-text-secondary">
        {t("loading")}
      </p>
    );
  }
  if (orders.length === 0) {
    return <p className="m-0 text-[15px] text-text-secondary">{t("phone.historyEmpty")}</p>;
  }
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {orders.map((o) => {
        const at = time.format(new Date(o.closedAt ?? o.collectedAt ?? o.createdAt));
        const line =
          o.status === "COLLECTED"
            ? t("phone.collectedAt", { time: at })
            : o.status === "CANCELLED"
              ? t("phone.cancelledAt", { time: at })
              : t(o.readyAt === null ? "phone.expiredAt" : "phone.neverCameAt", { time: at });
        const undoable =
          o.status === "COLLECTED" &&
          o.collectedAt !== null &&
          now - Date.parse(o.collectedAt) < COLLECTED_UNDO_MS;
        return (
          <li
            key={o.id}
            className="flex items-center justify-between gap-3 rounded-card bg-surface py-2.5 ps-[18px] pe-2.5"
          >
            <div>
              <span className="font-display text-[32px] leading-none font-bold">{o.number}</span>
              <span className="mt-1 flex items-center gap-1.5 text-sm text-text-secondary">
                {o.status === "COLLECTED" ? <Tick /> : null}
                {line}
              </span>
            </div>
            {undoable ? (
              <button
                type="button"
                className={`${staffButton} border-2 border-solid border-control-border bg-transparent text-pearl`}
                disabled={busy.has(o.id)}
                onClick={() => onUndo(o)}
              >
                {t("actions.undo")}
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
