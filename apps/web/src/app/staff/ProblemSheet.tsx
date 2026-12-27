"use client";

// "Problem?" (decision 87): what can go wrong at the counter, in the words of whoever stands
// there. First what happened, then which number, and that is all. Cancelling has its own steps.
import { useTranslations } from "next-intl";
import { useState } from "react";
import { minutesSince, type StaffOrder } from "@/staff/queue";
import { outlineButton } from "./parts";
import { Sheet } from "./Sheet";

export type Problem = "early" | "never";

export function ProblemSheet({
  ready,
  now,
  offline,
  onSolve,
  onCancel,
  onClose,
}: {
  /** The ready orders, the longest waiting first. */
  ready: readonly StaffOrder[];
  now: number;
  offline: boolean;
  onSolve(problem: Problem, order: StaffOrder): void;
  onCancel(): void;
  onClose(): void;
}) {
  const t = useTranslations("staff");
  const [problem, setProblem] = useState<Problem | null>(null);

  if (problem) {
    return (
      <Sheet key={problem} label={t(`problem.which.${problem}`)} onClose={onClose}>
        <h2>{t(`problem.which.${problem}`)}</h2>
        {ready.length === 0 ? <p role="status">{t("problem.none")}</p> : null}
        <div className="staff-pick">
          {ready.map((order, i) => {
            const minutes = minutesSince(order.readyAt ?? order.createdAt, now);
            return (
              <button
                key={order.id}
                type="button"
                data-first={i === 0 ? "" : undefined}
                aria-label={t("problem.number", { number: order.number, minutes })}
                onClick={() => onSolve(problem, order)}
              >
                {order.number}
                <small>{t("tile.minutes", { minutes })}</small>
              </button>
            );
          })}
        </div>
        <button type="button" className={outlineButton} onClick={() => setProblem(null)}>
          {t("problem.back")}
        </button>
      </Sheet>
    );
  }

  const noneReady = ready.length === 0;
  return (
    <Sheet key="what" label={t("problem.title")} onClose={onClose}>
      <h2>{t("problem.title")}</h2>
      <div className="staff-problems">
        {(["early", "never"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={noneReady || (offline && kind === "never")}
            onClick={() => setProblem(kind)}
          >
            <b>{t(`problem.${kind}`)}</b>
            {t(
              noneReady
                ? "problem.none"
                : offline && kind === "never"
                  ? "problem.needsInternet"
                  : `problem.${kind}Hint`,
            )}
          </button>
        ))}
        <button type="button" disabled={offline} onClick={onCancel}>
          <b>{t("bar.cancel")}</b>
          {t(offline ? "problem.needsInternet" : "problem.cancelHint")}
        </button>
      </div>
      <button type="button" className={outlineButton} onClick={onClose}>
        {t("cancel.close")}
      </button>
    </Sheet>
  );
}
