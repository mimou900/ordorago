"use client";

// "Before your first customer" (decision 88, docs/design/owner-easy-start.html): what is left to
// do, in any order, with everything else open around it. What is done leaves the list, from real
// data only (rule 10); when all three are, the server says the place is live and the list goes
// away for good. The screen and the test order happen on other devices, so the list looks again.
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { FIRST_STEPS, isDone, type FirstStep, type SetupState } from "./first-steps";

export const LOOK_EVERY_MS = 10_000;
const ICONS: Record<FirstStep, string> = {
  code: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6",
  screen: "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 21h8M12 17v4",
  test: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
};

export function FirstSteps({ branchId, initial }: { branchId: string; initial: SetupState }) {
  const t = useTranslations("first");
  const router = useRouter();
  const [state, setState] = useState(initial);
  const done = isDone(state);
  const left = FIRST_STEPS.filter((step) => !done[step]);

  useEffect(() => {
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const now = await api<SetupState>(`/v1/branches/${branchId}/setup`);
        setState(now);
        // Today's orders take the list's place
        if (now.liveAt) router.refresh();
      } catch {
        // Keep what we know; the next look may work
      }
    };
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [branchId, router]);

  const href: Record<FirstStep, string> = {
    code: `/owner/locations/${branchId}/stand`,
    screen: `/owner/tablet?location=${branchId}`,
    test: `/owner/test?location=${branchId}`,
  };
  return (
    <section className="first" aria-labelledby="first-title">
      <header>
        <h2 id="first-title">{t("title")}</h2>
        <small role="status">
          {t("count", { done: FIRST_STEPS.length - left.length, total: FIRST_STEPS.length })}
        </small>
      </header>
      <ul>
        {left.map((step) => (
          <li key={step}>
            <a href={href[step]} className="first-row">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={ICONS[step]} />
              </svg>
              <span className="first-what">
                <b>{t(`${step}.title`)}</b>
                <small data-todo={step === "code" || undefined}>{t(`${step}.sub`)}</small>
              </span>
              {step === "code" ? <span className="first-go">{t("code.go")}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
