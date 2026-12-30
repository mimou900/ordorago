"use client";

// "How it works" (docs/design/staff-rush.html, decision 85): the same screen with made-up
// numbers, learned in four taps. Nothing is sent and no phone rings. The real orders keep
// arriving underneath, and their count stays in sight.
import { READY_UNDO_WINDOW_MS } from "@ordorago/shared/orders";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { Arrival, StaffOrder } from "@/staff/queue";
import { ArrivalTile, OrderTile } from "./OrderTile";
import { outlineButton, primaryButton } from "./parts";
import { SayLine, type Say } from "./SayLine";
import { Sheet } from "./Sheet";
import { StaffBar } from "./StaffBar";
import { TopBar } from "./StaffHeader";
import { StaffLists } from "./StaffLists";

const SEEN = "ordorago:staff-practice";

/** The first time on a device, the practice is offered by itself. */
export function practiceSeen(): boolean {
  try {
    return window.localStorage.getItem(SEEN) !== null;
  } catch {
    return true;
  }
}
export function rememberPractice() {
  try {
    window.localStorage.setItem(SEEN, "1");
  } catch {
    // offered again next time
  }
}

export function PracticeIntro({ onStart, onSkip }: { onStart(): void; onSkip(): void }) {
  const t = useTranslations("staff.practice");
  return (
    <Sheet label={t("title")} onClose={onSkip}>
      <h2>{t("title")}</h2>
      <p>{t("lede")}</p>
      <button type="button" data-first="" className={primaryButton} onClick={onStart}>
        {t("start")}
      </button>
      <button type="button" className={outlineButton} onClick={onSkip}>
        {t("skip")}
      </button>
    </Sheet>
  );
}

/** The food that is ready, the wrong number, and the order that is added. */
const [MINE, WRONG, NEW] = ["041", "042", "043"] as const;
/** Adding, the food is ready, its 3 seconds, the phone, the wrong number, the customer, done. */
type Step = "add" | "ready" | "wait" | "phone" | "wrong" | "give" | "end";
const LESSON: Record<Step, number> = {
  add: 1,
  ready: 2,
  wait: 2,
  phone: 2,
  wrong: 3,
  give: 4,
  end: 4,
};

export function Practice({
  waiting,
  first,
  onStop,
}: {
  waiting: number;
  /** Customers scan first (decision 93): the order comes from the phone they show. */
  first: boolean;
  onStop(): void;
}) {
  const t = useTranslations("staff");
  const [step, setStep] = useState<Step>("add");
  const [now] = useState(() => Date.now());
  useEffect(() => {
    if (step !== "wait") return;
    const timer = setTimeout(() => setStep("phone"), READY_UNDO_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [step]);

  const lesson = LESSON[step];
  const made = (number: string, minutes: number, pending = false, ready = false): StaffOrder => {
    const at = new Date(now - minutes * 60_000).toISOString();
    return {
      id: `practice-${number}`,
      number,
      status: ready ? "READY" : "WAITING",
      createdAt: at,
      readyPendingUntil: pending ? at : null,
      readyAt: ready ? at : null,
      acknowledgedAt: null,
      collectedAt: null,
      onTheWay: false,
      recalled: false,
      closedAt: null,
    };
  };
  const mineReady = lesson > 2 || step === "phone";
  const mine = made(MINE, 6, step === "wait", mineReady);
  const preparing = [
    ...(mineReady ? [] : [mine]),
    made(WRONG, 3, step === "wrong"),
    ...(step === "add" ? [] : [made(NEW, 0)]),
  ];
  const aim = step === "ready" || step === "give" ? MINE : step === "wrong" ? WRONG : null;
  const tile = (order: StaffOrder) => (
    <li key={order.id}>
      <OrderTile
        order={order}
        now={now}
        busy={false}
        late={false}
        aim={order.number === aim}
        onReady={() => setStep("wait")}
        onUndo={() => setStep("give")}
        onCollected={() => setStep("end")}
      />
    </li>
  );

  const atCounter: Arrival = {
    id: `practice-phone-${NEW}`,
    number: NEW,
    createdAt: new Date(now).toISOString(),
  };
  const b = (chunks: React.ReactNode) => <b>{chunks}</b>;
  const line: Say = {
    key: step,
    tone: "done",
    text:
      step === "add"
        ? t(first ? "practice.show" : "practice.add", { number: NEW })
        : step === "ready"
          ? t("practice.ready", { number: MINE })
          : step === "wait"
            ? t.rich("practice.wait", { number: MINE, b })
            : step === "phone"
              ? t.rich("practice.phone", { number: MINE, b })
              : step === "wrong"
                ? t("practice.wrong")
                : t("practice.give", { number: MINE }),
    ...(step === "phone"
      ? { action: { label: t("practice.next"), run: () => setStep("wrong") } }
      : step === "wrong"
        ? {
            action: {
              label: t("actions.undo"),
              run: () => setStep("give"),
              ms: READY_UNDO_WINDOW_MS,
              loop: true,
            },
          }
        : {}),
  };

  return (
    <div className="staff-screen" data-practice="">
      <TopBar
        name={t("practice.name")}
        status={
          waiting > 0 ? (
            <span className="staff-net">{t("practice.waiting", { count: waiting })}</span>
          ) : null
        }
      >
        <button type="button" className="staff-back" onClick={onStop}>
          {t("practice.stop")}
        </button>
      </TopBar>
      <main id="main" tabIndex={-1} className="staff-main">
        <StaffLists
          arrivals={
            first
              ? {
                  count: step === "add" ? 1 : 0,
                  places: 1,
                  tiles:
                    step === "add" ? (
                      <li>
                        <ArrivalTile
                          arrival={atCounter}
                          busy={false}
                          aim
                          onAccept={() => setStep("ready")}
                        />
                      </li>
                    ) : null,
                }
              : undefined
          }
          waiting={{ count: preparing.length, places: 3, tiles: preparing.map(tile) }}
          ready={{ count: mineReady ? 1 : 0, places: 1, tiles: mineReady ? tile(mine) : null }}
        >
          {step === "phone" ? (
            <div className="staff-phone" aria-hidden="true">
              <b>{MINE}</b>
              {t("lists.ready")}
            </div>
          ) : null}
        </StaffLists>
        <SayLine
          say={line}
          before={
            <span className="staff-dots" aria-hidden="true">
              {[1, 2, 3, 4].map((i) => (
                <i key={i} data-done={i <= lesson || undefined} />
              ))}
            </span>
          }
        />
        <StaffBar
          next={NEW}
          first={first}
          practice={{ add: step === "add" && !first }}
          onAdd={() => setStep("ready")}
          onOther={onStop}
          onProblem={onStop}
        />
      </main>
      <p className="sr-only" aria-live="polite">
        {line.text}
      </p>
      {step === "end" ? (
        <Sheet label={t("practice.done")} onClose={onStop}>
          <h2>{t("practice.done")}</h2>
          <ul>
            {(["early", "never", "offline", "callOut", "orange"] as const).map((tip) => (
              <li key={tip}>
                <b>{t(`practice.tips.${tip}.title`)}</b>
                {t(`practice.tips.${tip}.text`)}
              </li>
            ))}
          </ul>
          <button type="button" data-first="" className={primaryButton} onClick={onStop}>
            {t("practice.work")}
          </button>
          <button type="button" className={outlineButton} onClick={() => setStep("add")}>
            {t("practice.again")}
          </button>
        </Sheet>
      ) : null}
    </div>
  );
}
