"use client";

// The one line of the staff screen (docs/design/staff-rush.html, decision 85). It always sits in
// the same place and says one thing: what just happened with its Undo, what waits for staff, or
// what to do.
import type { CSSProperties, ReactNode, Ref } from "react";

/** The real time left to undo, as a bar that shrinks. */
export function TimeLeft({ ms, loop }: { ms: number; loop?: boolean }) {
  return (
    <i
      aria-hidden="true"
      className="staff-time"
      data-loop={loop || undefined}
      style={{ "--time": `${ms}ms` } as CSSProperties}
    />
  );
}

export interface Say {
  /** A new key starts the bar again. */
  key: string;
  tone?: "done" | "waits" | "error";
  /** Names the strip for screen readers when it is about an order that waits for something. */
  label?: string;
  text: ReactNode;
  action?: {
    label: string;
    disabled?: boolean;
    run(): void;
    /** How long it can still be pressed. */
    ms?: number;
    loop?: boolean;
  };
}

export function SayLine({
  say,
  before,
  actionRef,
}: {
  say: Say;
  before?: ReactNode;
  actionRef?: Ref<HTMLButtonElement>;
}) {
  const { action } = say;
  return (
    <section
      className="staff-say"
      data-tone={say.tone}
      aria-label={say.label}
      role={say.tone === "error" ? "alert" : undefined}
    >
      {before}
      <p>{say.text}</p>
      {action ? (
        <button
          key={say.key}
          ref={actionRef}
          type="button"
          disabled={action.disabled}
          onClick={action.run}
        >
          {action.label}
          {action.ms ? <TimeLeft ms={action.ms} loop={action.loop ?? false} /> : null}
        </button>
      ) : null}
    </section>
  );
}
