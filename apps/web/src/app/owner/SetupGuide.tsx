"use client";

// The setup guide on /owner (decision 50), frames 3 to 6 of docs/design/owner-setup-guide.html.
// Six steps, each done from real data only (rule 10): the business and location exist, the
// owner said the stand is printed, a tablet is set up, an order here reached READY, the
// owner said "We're live". While the test order step is open the page asks again every
// 10 s and when it comes back to the front.
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ErrorText, PrimaryButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";

export interface SetupState {
  reviewStatus: "pending" | "approved" | "rejected" | null;
  standPrintedAt: string | null;
  tablets: number;
  testOrderReady: boolean;
  liveAt: string | null;
}

type StepKey = "business" | "location" | "stand" | "tablet" | "test" | "live";
type StepState = "done" | "now" | "todo" | "locked";

const ORDER: readonly StepKey[] = ["business", "location", "stand", "tablet", "test", "live"];
const NEEDS_APPROVAL: ReadonlySet<StepKey> = new Set(["tablet", "test", "live"]);
export const POLL_MS = 10_000;

/** Each step's state: done from the data, locked until approved, the first open one is "now". */
export function stepStates(state: SetupState): Record<StepKey, StepState> {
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
    else if (!nowTaken) {
      result[key] = "now";
      nowTaken = true;
    } else result[key] = "todo";
  }
  return result;
}

function Dot({ state, label }: { state: StepState; label: string }) {
  const base =
    "row-span-2 flex size-7 items-center justify-center rounded-full border-2 border-solid";
  const look =
    state === "done"
      ? "border-pearl bg-pearl text-ink"
      : state === "now"
        ? "border-pearl"
        : state === "locked"
          ? "border-dashed border-muted-line text-text-tertiary"
          : "border-muted-line";
  return (
    <span role="img" aria-label={label} className={`${base} ${look}`}>
      {state === "done" ? (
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
        >
          <path d="m5 12 5 5 9-10" />
        </svg>
      ) : state === "locked" ? (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      ) : null}
    </span>
  );
}

const linkButton =
  "flex min-h-[58px] w-full items-center justify-center rounded-pill bg-pearl px-5 text-center text-lg font-semibold text-ink no-underline";

export function SetupGuide({
  orgName,
  branch,
  testNumber,
  initial,
}: {
  orgName: string;
  branch: { id: string; name: string };
  /** A number the location accepts, for the test order. */
  testNumber: string;
  initial: SetupState;
}) {
  const t = useTranslations("guide");
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState<"stand" | "live" | null>(null);
  const [failed, setFailed] = useState(false);
  const steps = stepStates(state);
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

  async function post(what: "stand" | "live") {
    setBusy(what);
    setFailed(false);
    try {
      await api(`/v1/branches/${branch.id}/${what === "stand" ? "stand-printed" : "live"}`, {
        method: "POST",
        body: {},
      });
      if (what === "live") router.refresh();
      else await refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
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
    stand: steps.stand === "done" ? t("stand.done") : t("stand.sub"),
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
      <div className="mt-3 flex flex-col gap-2.5">
        <a href={`/owner/locations/${branch.id}/stand`} className={linkButton}>
          {t("stand.open")}
        </a>
        <SecondaryButton type="button" disabled={busy !== null} onClick={() => post("stand")}>
          {t("stand.printed")}
        </SecondaryButton>
      </div>
    ),
    tablet: (
      <>
        <ol className="mt-2 mb-0 ps-[18px] text-[15px] text-text-secondary">
          <li className="mb-1.5">{t("tablet.how1")}</li>
          <li>{t("tablet.how2")}</li>
        </ol>
        <div className="mt-3">
          <a href="/staff/setup" className={linkButton}>
            {t("tablet.open")}
          </a>
        </div>
      </>
    ),
    test: (
      <>
        <ol className="mt-2 mb-0 ps-[18px] text-[15px] text-text-secondary">
          <li className="mb-1.5">{t("test.how1")}</li>
          <li className="mb-1.5">
            {t.rich("test.how2", { number: testNumber, b: (c) => <b dir="ltr">{c}</b> })}
          </li>
          <li className="mb-1.5">{t("test.how3", { number: testNumber })}</li>
          <li>{t("test.how4")}</li>
        </ol>
        <p className="mt-2 mb-0 flex items-center gap-2.5 text-[15px] text-text-secondary">
          <span aria-hidden="true" className="size-2.5 shrink-0 amber-dot rounded-full bg-amber" />
          {t("test.waiting")}
        </p>
      </>
    ),
    live: (
      <div className="mt-3">
        <PrimaryButton type="button" disabled={busy !== null} onClick={() => post("live")}>
          {t("live.go")}
        </PrimaryButton>
      </div>
    ),
  };

  return (
    <div className="flex flex-col gap-6">
      <h1 className="m-0 font-display text-[30px] leading-[1.1] font-bold [overflow-wrap:anywhere]">
        {t("title", { name: orgName })}
      </h1>
      <div className="flex items-center gap-3">
        <div aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-[3px] bg-divider">
          <i
            className="block h-full origin-left rounded-[3px] bg-pearl transition-transform duration-300 motion-reduce:transition-none rtl:origin-right"
            style={{ transform: `scaleX(${doneCount / ORDER.length})` }}
          />
        </div>
        <small
          className="text-sm font-semibold whitespace-nowrap text-text-secondary"
          aria-live="polite"
        >
          {t("count", { done: doneCount, total: ORDER.length })}
        </small>
      </div>
      {state.reviewStatus === "pending" ? (
        <div className="flex items-start gap-3 rounded-card bg-surface px-4 py-3.5">
          <svg
            className="mt-0.5 shrink-0 text-amber-text"
            width="18"
            height="18"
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
          <div>
            <b className="block">{t("review.title")}</b>
            <span className="text-text-secondary">{t("review.lede")}</span>
          </div>
        </div>
      ) : null}
      <ol className="m-0 flex list-none flex-col p-0">
        {ORDER.map((key) => {
          const s = steps[key];
          const now = s === "now";
          return (
            <li
              key={key}
              aria-current={now ? "step" : undefined}
              className={`grid grid-cols-[28px_1fr] gap-x-3.5 gap-y-1 ${
                now
                  ? "-mx-4 my-1.5 rounded-card bg-surface p-4"
                  : "border-t border-solid border-divider py-3.5 first:border-t-0"
              }`}
            >
              <Dot state={s} label={label(s)} />
              <b
                className={`text-base font-semibold ${s === "done" ? "text-text-secondary" : s === "locked" ? "text-text-tertiary" : ""}`}
              >
                {t(`${key}.title`)}
              </b>
              <p className="m-0 text-sm text-text-tertiary [overflow-wrap:anywhere]">
                {subtitle[key]}
              </p>
              {now && action[key] ? <div className="col-start-2">{action[key]}</div> : null}
            </li>
          );
        })}
      </ol>
      {failed ? <ErrorText alert>{t("failed")}</ErrorText> : null}
    </div>
  );
}
