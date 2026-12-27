// The staff screens' buttons, and the tick of History.
export const staffButton =
  "inline-flex min-h-16 cursor-pointer items-center justify-center gap-2.5 rounded-pill border-0 px-[22px] text-[19px] font-semibold leading-none transition-transform duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60";
export const primaryButton = `${staffButton} bg-pearl text-ink`;
export const outlineButton = `${staffButton} border-2 border-solid border-control-border bg-transparent text-[17px] text-pearl`;

export function Tick({ className }: { className?: string }) {
  return (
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
      className={className}
    >
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}
