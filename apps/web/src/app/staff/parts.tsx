// The staff screens' buttons and icons.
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

export function Walker({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="13" cy="4" r="2" />
      <path d="m9 21 2-6 3 3v3M7 12l3-4 4 1 3 3" />
    </svg>
  );
}

/** A phone follows this order, or (`off`) none does and the number has to be called. */
export function Phone({ off = false }: { off?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      {off ? <path d="M3 4l18 16" /> : <path d="M11 18h2" />}
    </svg>
  );
}

export function QrIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6" />
    </svg>
  );
}
