"use client";

// The setup guide on /owner (decision 50), under the restaurant's own shop (decision 62): the next
// step is one big card with its picture, the others are a line each.
// Six steps, each done from real data only (rule 10): the business and location exist, the
// owner took their QR code (it is made when we approve them, decision 79), a tablet is set up, an order here reached READY, the
// owner said "We're live". While the test order step is open the page asks again every
// 10 s and when it comes back to the front.
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { OneCode } from "@/owner/CounterPictures";
import { ScreenPicture } from "@/owner/ScreenPictures";
import { GoButton } from "@/owner/ShopPage";
import { putOff as remember, type PutOff } from "./put-off";

export interface SetupState {
  reviewStatus: "pending" | "approved" | "rejected" | null;
  standPrintedAt: string | null;
  tablets: number;
  testOrderReady: boolean;
  liveAt: string | null;
}

type StepKey = "business" | "location" | "stand" | "tablet" | "test" | "live";
type StepState = "done" | "now" | "todo" | "later" | "locked";

const ORDER: readonly StepKey[] = ["business", "location", "stand", "tablet", "test", "live"];
const NEEDS_APPROVAL: ReadonlySet<StepKey> = new Set(["stand", "tablet", "test", "live"]);
export const POLL_MS = 10_000;

/**
 * Each step's state: done from the data, locked until approved, the first open one is "now".
 * One the owner put off is passed over, so it never stands in the way of the next (decision 78).
 */
export function stepStates(
  state: SetupState,
  putOff: readonly PutOff[] = [],
): Record<StepKey, StepState> {
  const done: Record<StepKey, boolean> = {
    business: true,
    location: true,
    stand: state.standPrintedAt !== null,
    tablet: state.tablets > 0,
    test: state.testOrderReady,
    live: state.liveAt !== null,
  };
  const approved = state.reviewStatus === "approved";
  let nowTaken = false;
  const result = {} as Record<StepKey, StepState>;
  for (const key of ORDER) {
    if (done[key]) result[key] = "done";
    else if (NEEDS_APPROVAL.has(key) && !approved) result[key] = "locked";
    else if ((putOff as readonly StepKey[]).includes(key)) result[key] = "later";
    else if (!nowTaken) {
      result[key] = "now";
      nowTaken = true;
    } else result[key] = "todo";
  }
  return result;
}

/** What each step looks like: the paper, the tablet, the phone that rings, the open door. */
const PICTURES: Partial<Record<StepKey, ReactNode>> = {
  stand: <OneCode scanMe="" />,
  tablet: <ScreenPicture of="queue" />,
  test: (
    <svg viewBox="0 0 150 120" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
        <path d="M36 40a34 34 0 0 0 0 44M20 26a56 56 0 0 0 0 72M114 40a34 34 0 0 1 0 44M130 26a56 56 0 0 1 0 72" />
      </g>
      <rect x="48" y="6" width="54" height="108" rx="12" fill="#0B0C12" />
      <rect x="52" y="10" width="46" height="100" rx="9" fill="#14161F" />
      <circle cx="75" cy="60" r="16" fill="#F6F4EE" />
      <path
        d="m67 60 6 6 11-12"
        fill="none"
        stroke="#14161F"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  live: (
    <svg viewBox="0 0 150 120" aria-hidden="true">
      <rect x="44" y="8" width="62" height="106" rx="6" fill="#0B0C12" />
      <rect x="52" y="16" width="46" height="90" rx="3" fill="#FFD98A" />
      <path d="M44 8l-22 12v88l22 6z" fill="#14161F" />
      <circle cx="28" cy="66" r="3.5" fill="#F6F4EE" />
      <path d="M8 114h134" stroke="#0B0C12" strokeWidth="5" strokeLinecap="round" />
    </svg>
  ),
};

function Dot({ state, label }: { state: StepState; label: string }) {
  return (
    <span role="img" aria-label={label} className="guide-dot">
      {state === "done" || state === "locked" ? (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={state === "done" ? 3 : 2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {state === "done" ? (
            <path d="m5 12 5 5 9-10" />
          ) : (
            <path d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3" />
          )}
        </svg>
      ) : null}
    </span>
  );
}

export function SetupGuide({
  orgName,
  branch,
  initial,
  putOff: before,
}: {
  orgName: string;
  branch: { id: string; name: string };
  initial: SetupState;
  putOff: readonly PutOff[];
}) {
  const t = useTranslations("guide");
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [putOff, setPutOff] = useState(before);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const steps = stepStates(state, putOff);
  // Kept for next time, also when only the address said so
  useEffect(() => {
    for (const step of before) remember(branch.id, step);
  }, [before, branch.id]);
  const doneCount = ORDER.filter((k) => steps[k] === "done").length;

  const refresh = useCallback(async () => {
    try {
      setState(await api<SetupState>(`/v1/branches/${branch.id}/setup`));
    } catch {
      // Keep what we know; the next try may work
    }
  }, [branch.id]);

  // Only the test order changes without the owner doing something on this page
  const waitingForTest = steps.test === "now";
  useEffect(() => {
    if (!waitingForTest) return;
    const timer = window.setInterval(refresh, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [waitingForTest, refresh]);

  async function goLive() {
    setBusy(true);
    setFailed(false);
    try {
      await api(`/v1/branches/${branch.id}/live`, { method: "POST", body: {} });
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const label = (s: StepState) =>
    t(
      s === "done"
        ? "state.done"
        : s === "now"
          ? "state.now"
          : s === "locked"
            ? "state.locked"
            : "state.todo",
    );

  const subtitle: Record<StepKey, ReactNode> = {
    business: orgName,
    location: branch.name,
    stand:
      steps.stand === "done"
        ? t("stand.done")
        : steps.stand === "locked"
          ? t("stand.locked")
          : t("stand.sub"),
    tablet:
      steps.tablet === "done"
        ? t("tablet.done", { count: state.tablets })
        : steps.tablet === "locked"
          ? t("tablet.locked")
          : t("tablet.sub"),
    test:
      steps.test === "done"
        ? t("test.done")
        : steps.test === "locked"
          ? t("locked")
          : t("test.sub"),
    live: steps.live === "locked" ? t("locked") : t("live.sub"),
  };

  const action: Partial<Record<StepKey, ReactNode>> = {
    stand: (
      <>
        <a href={`/owner/locations/${branch.id}/stand`} className="shop-go">
          {t("stand.open")}
        </a>
        <button
          type="button"
          className="shop-second"
          onClick={() => {
            remember(branch.id, "stand");
            setPutOff([...putOff, "stand"]);
          }}
        >
          {t("later")}
        </button>
      </>
    ),
    tablet: (
      <a href={`/owner/tablet?location=${branch.id}`} className="shop-go">
        {t("tablet.open")}
      </a>
    ),
    test: (
      <>
        <a href={`/owner/test?location=${branch.id}`} className="shop-go">
          {t("test.open")}
        </a>
        <p className="guide-wait">{t("test.waiting")}</p>
      </>
    ),
    live: (
      <GoButton type="button" disabled={busy} onClick={() => void goLive()}>
        {t("live.go")}
      </GoButton>
    ),
  };

  /** The way back to a step that was put off. */
  const comeBack: Partial<Record<StepKey, ReactNode>> = {
    stand: (
      <a href={`/owner/locations/${branch.id}/stand`} className="shop-second">
        {t("stand.open")}
      </a>
    ),
    tablet: (
      <a href={`/owner/tablet?location=${branch.id}`} className="shop-second">
        {t("tablet.open")}
      </a>
    ),
    test: (
      <a href={`/owner/test?location=${branch.id}`} className="shop-second">
        {t("test.open")}
      </a>
    ),
  };

  return (
    <>
      <h1>{t("title", { name: orgName })}</h1>
      <div className="guide-count">
        <div aria-hidden="true">
          {ORDER.map((key) => (
            <i key={key} data-done={steps[key] === "done" || undefined} />
          ))}
        </div>
        <small aria-live="polite">{t("count", { done: doneCount, total: ORDER.length })}</small>
      </div>
      {state.reviewStatus === "pending" ? (
        <div className="guide-check">
          <svg
            width="26"
            height="26"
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
          <p>
            <b>{t("review.title")}</b>
            {t("review.lede")}
          </p>
        </div>
      ) : null}
      <ol className="guide">
        {ORDER.map((key) => {
          const s = steps[key];
          const now = s === "now";
          return (
            <li key={key} aria-current={now ? "step" : undefined} data-state={s}>
              <Dot state={s} label={label(s)} />
              <div className="guide-what">
                <b>{t(`${key}.title`)}</b>
                <small>{subtitle[key]}</small>
              </div>
              {now ? PICTURES[key] : null}
              {now && action[key] ? <div className="guide-do">{action[key]}</div> : null}
              {s === "later" ? <div className="guide-do">{comeBack[key]}</div> : null}
            </li>
          );
        })}
      </ol>
      {failed ? <ErrorText alert>{t("failed")}</ErrorText> : null}
    </>
  );
}
