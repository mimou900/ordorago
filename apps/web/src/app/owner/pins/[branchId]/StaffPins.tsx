"use client";

// Frame S7: who has a staff PIN at this location, and adding or removing one. A PIN is only
// ever visible while it is typed here; the list says "PIN set". Remove has no dialog: no
// order changes, and the person can be added again.
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ErrorText, Hint, PrimaryButton, Screen, inputClass, labelClass } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

interface Pin {
  id: string;
  displayName: string;
}

type Problem = "nameRequired" | "pinFormat" | "taken" | "failed";

export function StaffPins({ branchId, branchName }: { branchId: string; branchName: string }) {
  const t = useTranslations("staff.pins");
  const [pins, setPins] = useState<Pin[] | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [listError, setListError] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const ids = { nameHint: useId(), nameError: useId(), pinError: useId() };

  useEffect(() => {
    api<Pin[]>(`/v1/branches/${branchId}/staff-pins`).then(setPins, (e: unknown) => {
      if (e instanceof ApiError && e.status === 403) setAllowed(false);
      else setListError(true);
    });
  }, [branchId]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setProblem("nameRequired");
      nameRef.current?.focus();
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setProblem("pinFormat");
      pinRef.current?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      const added = await api<Pin>(`/v1/branches/${branchId}/staff-pins`, {
        method: "POST",
        body: { displayName: name.trim(), pin },
      });
      setPins((list) =>
        [...(list ?? []), added].sort((a, b) => a.displayName.localeCompare(b.displayName)),
      );
      setStatus(t("added", { name: added.displayName }));
      setName("");
      setPin("");
      nameRef.current?.focus();
    } catch (e) {
      const taken = e instanceof ApiError && e.code === "pin_taken";
      setProblem(taken ? "taken" : "failed");
      if (taken) pinRef.current?.focus();
    } finally {
      setPending(false);
    }
  }

  async function remove(p: Pin) {
    try {
      await api(`/v1/staff-pins/${p.id}/remove`, { method: "POST" });
      setPins((list) => list?.filter((x) => x.id !== p.id) ?? null);
      setStatus(t("removed", { name: p.displayName }));
      // The row is gone: keep focus on the page instead of losing it
      heading.current?.focus();
    } catch {
      setStatus(t("failed"));
    }
  }

  const pinProblem = problem === "pinFormat" || problem === "taken" ? problem : null;

  return (
    <Screen
      top={
        <a
          href="/owner"
          className="-ms-2 inline-flex min-h-11 items-center gap-1.5 rounded-pill px-2 text-[15px] font-semibold text-pearl no-underline"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="rtl:-scale-x-100"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          {t("back")}
        </a>
      }
    >
      <div>
        <h1
          ref={heading}
          tabIndex={-1}
          className="m-0 font-display text-[34px] leading-[1.08] font-bold tracking-[-0.01em] outline-none"
        >
          {t("title")}
        </h1>
        <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{branchName}</p>
        <p className="mt-3 mb-0 text-[15px] text-text-secondary">{t("lede")}</p>
      </div>
      <p role="status" className="sr-only">
        {status}
      </p>
      {!allowed ? (
        <ErrorText alert>{t("notAllowed")}</ErrorText>
      ) : (
        <>
          {listError ? <ErrorText alert>{t("failed")}</ErrorText> : null}
          {pins && pins.length === 0 ? <Hint>{t("none")}</Hint> : null}
          {pins && pins.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {pins.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-card bg-surface py-2.5 ps-[18px] pe-2.5"
                >
                  <div className="min-w-0">
                    <p className="m-0 truncate text-lg font-semibold">{p.displayName}</p>
                    <p className="m-0 text-sm text-text-tertiary">{t("set")}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={t("removeLabel", { name: p.displayName })}
                    onClick={() => void remove(p)}
                    className="min-h-[52px] cursor-pointer rounded-pill border-2 border-solid border-control-border bg-transparent px-[18px] text-base font-semibold text-pearl"
                  >
                    {t("remove")}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <form
            noValidate
            onSubmit={onSubmit}
            className="flex flex-col gap-[18px] border-t border-solid border-divider pt-6"
          >
            <h2 className="m-0 font-display text-[22px] font-bold">{t("add")}</h2>
            <div className="flex flex-col gap-2">
              <label htmlFor="pin-name" className={labelClass}>
                {t("name")}
              </label>
              <input
                ref={nameRef}
                id="pin-name"
                value={name}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
                aria-invalid={problem === "nameRequired" || undefined}
                aria-describedby={
                  problem === "nameRequired" ? `${ids.nameError} ${ids.nameHint}` : ids.nameHint
                }
                className={inputClass}
              />
              {problem === "nameRequired" ? (
                <ErrorText id={ids.nameError}>{t("nameRequired")}</ErrorText>
              ) : null}
              <Hint id={ids.nameHint}>{t("nameHint")}</Hint>
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="pin-value" className={labelClass}>
                {t("pin")}
              </label>
              <input
                ref={pinRef}
                id="pin-value"
                value={pin}
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                aria-invalid={pinProblem !== null || undefined}
                aria-describedby={pinProblem ? ids.pinError : undefined}
                className={`${inputClass} font-display font-bold tracking-[0.3em]`}
              />
              {pinProblem ? <ErrorText id={ids.pinError}>{t(pinProblem)}</ErrorText> : null}
            </div>
            {problem === "failed" ? <ErrorText alert>{t("failed")}</ErrorText> : null}
            <PrimaryButton type="submit" disabled={pending}>
              {t("submit")}
            </PrimaryButton>
          </form>
        </>
      )}
    </Screen>
  );
}
