// Shared building blocks for the owner screens (docs/design/owner-onboarding.html).
// Pearl-on-Ink primary buttons; lime is never used here (CLAUDE.md rule 8).
import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Screen({
  top,
  children,
  foot,
  align = "center",
}: {
  top?: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
  /** "start" for long pages (the setup guide), which read from the top. */
  align?: "center" | "start";
}) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col px-6 pt-7 pb-7">
      <div className="flex min-h-11 items-center justify-between gap-4">{top}</div>
      <main
        id="main"
        className={`flex flex-1 flex-col gap-7 py-6 ${align === "center" ? "justify-center" : "justify-start"}`}
      >
        {children}
      </main>
      {foot ? <div className="flex flex-col gap-3">{foot}</div> : null}
    </div>
  );
}

export function Heading({ title, lede }: { title: ReactNode; lede?: ReactNode }) {
  return (
    <div>
      <h1 className="m-0 font-display text-[34px] leading-[1.08] font-bold tracking-[-0.01em] [overflow-wrap:anywhere]">
        {title}
      </h1>
      {lede ? <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{lede}</p> : null}
    </div>
  );
}

export function Hint({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="m-0 text-sm text-text-tertiary">
      {children}
    </p>
  );
}

/** Coral text always comes with an icon and words, never colour alone (rule 6). */
export function ErrorText({
  id,
  children,
  alert,
}: {
  id?: string;
  children: ReactNode;
  alert?: boolean;
}) {
  return (
    <p
      id={id}
      role={alert ? "alert" : undefined}
      className="m-0 flex items-start gap-2 text-[14.5px] font-medium text-coral-text"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="mt-0.5 flex-none"
      >
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M8 4.5v4M8 11v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span>{children}</span>
    </p>
  );
}

export const inputClass =
  "h-14 w-full rounded-input border-[1.5px] border-control-border bg-surface px-[18px] text-[17px] font-medium text-pearl placeholder:text-text-tertiary aria-invalid:border-coral-text";

export const labelClass = "text-[15px] font-semibold";

export function PrimaryButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="min-h-[58px] w-full cursor-pointer rounded-pill border-0 bg-pearl text-lg font-semibold text-ink disabled:cursor-not-allowed disabled:bg-muted-line disabled:text-text-secondary"
    />
  );
}

export function SecondaryButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="min-h-[52px] w-full cursor-pointer rounded-pill border-[1.5px] border-control-border bg-transparent text-base font-semibold text-pearl disabled:cursor-not-allowed disabled:text-text-tertiary"
    />
  );
}
